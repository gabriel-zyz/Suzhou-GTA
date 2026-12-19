// npm run check: the regression checklist (docs/ISSUES.md 回归检查清单) in one command.
//
//   1. Type check and production build.
//   2. On the generated map data: shop names against the rules (scripts/lib); no building inside the
//      moat standing on a street or its pavement.
//   3. The game in headless Chrome with ?check: the page runs src/dev/checks.ts against the built
//      town (roads, railings, stone balls, trees, doors, a few minutes of traffic and crowds...)
//      and leaves the numbers on window.__checks. Also: no errors while loading, the phone notice.
//   4. Each number against scripts/check-baseline.json: a count may not go above its baseline.
//
// Options: --quick skips the build; --only=id,id runs just those checks; --update writes the
// current numbers into the baseline (do this only after looking at why they changed, and say so
// in ISSUES); --headed shows the browser; --detail prints every check's places, passing ones too;
// --seeds=5,6,7,8 runs the traffic and crowd simulation from other seeds than 1–4 (telling noise
// from a real change, T20; don't --update from it); --fresh draws every surface-diff tile again, not from its cache
// (checkpoints: before a commit or a round's verdict, B143 复发).
//
// 审关 11-19 (ISSUES 审关条目, data/cache/baseline/batchD/check-audit.md):
//   --only takes groups as well as ids (@sim, @plaus …, see GROUPS and --help), mixed freely: --only=@plaus,shop-names.
//   --seeds without --only runs @sim alone (the only items the seeds change); --only=@all --seeds=… for everything.
//   Each page item's own seconds are printed ([check] <id> 页内 n s) and kept in --json.
//   --json=<file> writes every item's value, status, seconds and, for the simulation's items, the people or cars by 10 m
//   cell and seed. --diff=<old.json> <new.json> compares two such files (same seeds, same --only): a signal is only a
//   cell new in the new run (nothing in it or the 8 round it before) in two seeds or more, or a total up by more than
//   2√(new + old). traffic-blocked, ped-stuck and car-turns' eight-junction traffic are only printed now (their cells always shown; car-turns' single-car probes still count, R88); traffic-in-belts
//   still counts (11-19's experiment: the 丁2 rise was not the parked cars' array).

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { createServer } from 'vite';
import { BANNED, SOFTENED } from './lib/shopfronts.mjs';
import { NOT_SUZHOU, REPEATABLE, MAX_REPEAT } from './lib/shopNames.mjs';
import { walkOf } from './lib/roadStandard.mjs';

const args = process.argv.slice(2);
const quick = args.includes('--quick');
const update = args.includes('--update');
const headed = args.includes('--headed');
const detailAll = args.includes('--detail');
const onlyArg = args.find((a) => a.startsWith('--only='))?.slice(7).split(',').filter(Boolean);
const seeds = args.find((a) => a.startsWith('--seeds='))?.slice(8);
const jsonOut = args.find((a) => a.startsWith('--json='))?.slice(7);
const diffOld = args.find((a) => a.startsWith('--diff='))?.slice(7);
// (Unknown flags stop here: `--diff 旧 新` used to fall through and rerun the whole check, B240.)
{
  const flags = ['--quick', '--update', '--headed', '--detail', '--help', '-h', '--kill-stale', '--fresh'];
  const bad = args.filter((a) => a.startsWith('-') ? !flags.includes(a) && !/^--(only|seeds|json|diff)=/.test(a) : !diffOld);
  if (bad.length) { console.error(`[check] 不认识的参数：${bad.join(' ')}。比两次结果要写 --diff=旧.json 新.json；--help 列全部参数。`); process.exit(2); }
}
const BASELINE = 'scripts/check-baseline.json';
/**
 * MAP=<file>: check another compact map than public/data's (a trial's, e.g. try-step's data/cache/try/<tag>/map.json): the
 * scripts it runs read it (invariants.mjs, surface-diff.mjs, topDown.mjs take MAP too) and the game is served it. Its
 * results are set against the baseline as usual, but never written into it (--update is refused).
 */
const DATA_FILE = process.env.MAP ?? 'public/data/suzhou-mini.json';
if (process.env.MAP && args.includes('--update')) { console.error('[check] MAP= 换了地图时不改基线（--update 不收）'); process.exit(2); }
import { CHROME, gpuFlags, launchChrome, cdp } from './lib/chrome.mjs';

/**
 * Every check: its name in the checklist, the ISSUES entries it guards, the roadmap phase it
 * belongs to (docs/ROADMAP.md), and `info` for numbers that are only recorded (they depend on
 * the machine), not compared.
 */
const CHECKS = {
  'typecheck': ['类型检查和打包', '—', 0],
  'load-errors': ['载入无报错：载入、跑完检查、再在城里十处转一圈，控制台没有报错（含着色器编译错误）', 'B169', 0],
  'shop-names': ['店名不违规', 'B13 B14 B17', 3],
  'buildings-on-streets': ['城内房子不压车道、人行道（栋）', 'R5 B28', 3],
  'phone-notice': ['手机提示', 'F5', 8],
  'sweep-gate': ['扫街留项合规矩、新扫的格过关、过完关的圈做了圈末抽查、已过关格不回退（条；回退或数据不是同一次生成的直接算变差）', 'T31 T45', 0],
  'gen-code-selftest': ['生成、核对两组代码分开算哈希：改核对文件生成哈希不变、改生成文件会变、生成 import 核对报漏（没报的次数）', 'T54', 0],
  'gen-code': ['缩小版是现在的生成代码生成的（build-mini 的 import 闭包哈希对不上算 1；改过的表只打印）', 'T52', 0],
  'kerb-band-src': ['路缘带排位在现在的 src 上不改盘上数据：生成时经 nodeWorld 读的 src 改了不该改数据（动的处数；自测加一辆车停车道正中，没报算 1）', 'T61', 0],
  'gate-regress-selftest': ['已过关格回退比对能报错：拿掉一侧的楼（沿街空了）报回退，加高两层（软项）不报、在地标范围里报，表改了重定基线不报，数据不是同一次生成的拒绝比对（没报的次数）', 'T45 T57', 0],
  'invariants': ['不变量：车行道上没东西、人行道不压车道、一点一种路面，不在 known-spots.json 里的（处）', 'T34', 0],
  'tree-invariants': ['行道树：不挡人行道上人走的那条线、不压设施电线杆路灯，不在 known-spots.json 里的（处）', 'R77', 0],
  'rail-pairs': ['同侧并排两道栏：一处路边只有一道栏杆；河岸栏杆不横过爬梯（P63）；平江河挨街的岸有栏、条石凳或桥栏（B237），不在 known-spots.json 里的（处）', 'R80 P63 B237', 0],
  // (合理性四项先只打印，T59：到 0 或每处写明原因后改成拦，T48。全表在 data/cache/invariants/plausibility.json。)
  'things-in-water': ['合理性：设施、灯、电线杆、树、停着的车不在水里（一圈 1 m 全是水）、不在楼里；桥面和桥上人行道不算水（城内处）', 'T59 B164', 0, 'info'],
  'buildings-overlap': ['合理性：楼不压水（深处 ≥1 m² 且占 ≥20%，园林水榭、枕河后墙不算）、填空屋不压楼（城内处；墙穿楼只列）', 'T59', 0, 'info'],
  'kerb-band': ['合理性：路缘带（栏穿杆穿树、设施卡栏线、栏挡斑马线口、口子净宽不到 2 m、杆叠杆、设施压人线、两轮车横栏、慢行路步道中间摆东西、断头接铺装没挡车物，城内处）', 'T59 R82', 0, 'info'],
  'frontage-empty': ['合理性：沿街空地（空 ≥15 m、量回真实坐标 12 m 内有 CMAB 楼占 ≥30%，城内段）', 'T59 B119', 0, 'info'],
  'surface-diff': ['俯视像素核对：画出来的路面和数据该画的一致，不在 known-spots.json 里的（片）', 'T38', 0],
  'dice-by-position': ['删一栋楼别处的楼不变：楼和门面的骰子按位置摇（处）', 'B134', 0],
  'frontage-selftest': ['现实表核对能失败：改层数、改屋顶、改墙为石材、改檐、删一行，去掉门窗、拉开两栋、巷口横墙、坡顶压成一条线都报不对；新口径软项不拦、地标范围里拦、硬项拦（没报的次数）', 'T35 T57', 0],
  'frontage-tables': ['现实表过表检、照表核对：比 check-tables-baseline.json 新坏的行（新口径只算硬项，T57）、表检错、读不了的表（行）', 'T35 T54 T57', 0],
  'road-selftest': ['路面表核对能失败：照游戏写的表全对，改中线、改白虚、路面、车道数、行道树、路灯、停车格、边线、删一行、加减速带都报不对（没报的次数）', 'T41 R65 R66', 0],
  'road-tables': ['路面表过表检、逐行核对：比 check-tables-baseline.json 新坏的行、表检错、读不了的表（行）', 'T41 R65 T54', 0],
  'one-ways': ['单行名单（oneWays.mjs）和路的数据对得上：单行的街游戏里也单行、方向对（行）', 'T57', 0],
  'car-network': ['汽车开得进也开得出（不连通的方向数）', 'R2', 1],
  'carriageway-overlap': ['对向车道不重叠（m）', 'R1 R21', 1],
  'carriageway-wiggle': ['大马路车道不扭（S 弯数）', 'R21', 1],
  'car-road-into-paved': ['车行路面不伸进步行街', 'R4', 1],
  'surface-heights': ['人和车不陷进路面、平桥桥头不起坎', 'R18 R93', 2],
  'paving-gaps': ['步行街、石板路的铺装不断（缺口点数）', 'R38', 2],
  'pavements-on-paving': ['人行道不伸进步行街、石板路的铺装（段数）', 'R38', 2],
  'paint-on-paving': ['铺装街上不画斑马线、停止线', 'R38', 2],
  'zebra-square': ['斑马线和所过的路垂直、不横在小巷口（段数）', 'R46 R8', 2],
  'walls-on-carriageways': ['车行道上没有房子（汽车走不了的路段）', 'R5', 3],
  'doors': ['门只在门洞能进', 'B18', 3],
  'sign-cells': ['招牌贴图（出生点格数）', 'B17', 3, 'info'],
  'bridge-rails': ['车行道上没有桥栏杆', 'R6 R13', 4],
  'planter-rails': ['花箱护栏不伸进车行道', 'R11 R17 R20', 4],
  'median-rails': ['中央护栏不伸进别的车道', 'R17', 4],
  'trees-on-carriageways': ['树不长在车道上', 'G4 R11 R17', 4],
  'furniture-on-carriageways': ['路名灯箱、指示牌、消防栓等街道设施和电线杆不立在车行道和路口中间', 'R52', 4],
  'fixtures-on-carriageways': ['街道设施和扫街补的东西整个占地不伸进车行道和路口中间（件）', 'B118', 4],
  'fixtures-block-pavements': ['街道设施和扫街补的东西在人行道上留得出 0.6 m 让人走（件）', 'B118', 4],
  'shelters-on-carriageways': ['公交候车亭不立在车行道和路口中间（个）', 'R53', 4],
  'belts-drawn':['绿化带画出来了（路口间中段没有的段数）', 'B58', 4],
  'lamps-in-streets': ['路灯不立在路中间', 'R38', 4],
  'balls-on-carriageways': ['石球不挡车行道', 'R14 B12 R19', 4],
  'tj-bj-clear': ['太监弄和北局的件互相让开：电梯塔占地圈里没有招牌、店门洞和雨篷、店家摆的东西、停的车，塔挡人；东段红灯笼离杆 1 m、离竖招牌 1 m；竖招牌离灯杆 1.8 m；东段高杆灯不穿披檐、灯头不在屋顶上不碰竖招牌；塔后是石材、北局面挨塔的墙有店、雨篷离塔 0.2 m；人民商场不挂竖招牌；宫巷口翘角屋顶；石球一排最多拐一次（处）', 'B244', 4],
  'gx-clear': ['宫巷二级地标的件互相让开、别处不变：牌坊六柱两墙不压房子招牌杆树、不在车行道；教堂塔门廊不碰别家楼和招牌、台阶停在栏杆前；北段外廊不穿招牌、不碰别家楼和杆；只有一座宫巷牌坊、一栋粉教堂两座粉塔、外廊只在 E5 宫巷 20、33；第二批：平顶塔 2 座、粉小店 1 栋、翘檐只北段两栋且不伸到别家、南段东边停车在车位里不压东西、单行线牌和菱形嵌石不进车道和干将路、指路牌不写路名牌的字、每栋卷檐至少一个翘角、教堂侧窗不开进别家楼；带十二项自测（处）', 'B245', 4],
  'yy-clear': ['怡园二级地标沿人民路的件互相让开、别处不变：门屋里没有园墙、长墙接到门屋南头；怡园一带园墙不叠画；只有人民路 40 那栋表楼让给门屋；长墙、南头转角、北边矮墙、黑铁花栏、路缘绿篱和绿铁栏不碰别家楼、招牌、杆树设施，不在车行道；绿篱后人行道留 1.8 m、绿篱里没有停的车；漏窗花格各不同、至少 6 扇，中距和窗宽照现实比例、最北一扇让出门牌；别的园墙顶头接到长墙不穿出压顶；卡萨帝招牌带和退进三楼不碰别家、不出自家地界，前面不再挂招牌（第二批）；带九项自测和漏窗量法自测（处）', 'B246', 4],
  'ws-clear': ['网师园二级地标（量画图用的 wsParts、wsNorthParts）：门厅一长排、石额门洞墙、东山墙和接墙、轿厅、北门不碰园墙（顶头接上的不算）、不碰别家楼、不压车行道、没有路穿进去；东南角、西头、石额墙北头、北门两头接上；件和门前地坪里没有树灯杆设施停车招牌；运行时清掉的只在件旁、不超过 12 件；阔家头巷门洞以东走车人字砖没人行道宽 4.5 m、以西步行段、走车的路不穿过门洞墙、门洞墙南头接巷南的墙，网师巷人字砖、天薇巷不跟着变；北门跨在步道上、园墙头不穿出北门墙；管理处白粉墙两层只这一栋、门牌在露出的山墙上；后进屋脊从巷里看得见、屋脊分段、苏铁离抱鼓石、灯笼不挡对联；新件不碰别家楼和招牌；巷边路灯在墙脚；北门以东的墙净白；门厅屋面收进东高墙；带二十六项自测', 'B248、B249', 4],
  'cl-clear': ['沧浪亭二级地标沿水的件互相让开、别处不变：门墙里没有园墙；复廊和观鱼处不压水（观鱼处石台除外）、不进山（台基高过底下山顶一掌）；廊、亭、门前树和黄杨不碰别家楼、招牌、杆树设施，不在车行道；门前树和黄杨不在桥上、不挡门；漏窗花格各不同；白勒脚、驳岸乱石、沿水栏、门前平台各只在自己那一处；带八项自测。第二批：门罩坐门框、砖檐在上、顶上留白，门厅屋面街上看不到；驳岸石块块落在下一层上、长短不匀；沿水路灯不在桥上、水里、栏外、车行道；斜坡板躺在踏步上不出边；圆洞门墙接墩子；亭顶高过柱、翘角起高；西头民居单层临水没门；夜里不亮的框只罩那几栋；带十三项自测。第三批：西头民居屋脊顺水、白墙、墙角离水 0.35 m；门墙两头矮墙落在台面上、顶一路往水边低、压顶连续；踏步正对门、斜坡板脚在最下一级前、头和桥面平；沧浪亭街路灯是矮杆短弯钩、光圈小、只这几盏；门前平台和桥南头底下不画整齐石墙、门西民居前都是乱石；面水轩翘角不过半米；乱石背衬拐角不留缝；带十三项自测。收尾（量画图用的 clGateParts）：矮墙墙身顶跟曲线、压顶底线贴墙身顶（≤2 cm）、压顶截面封口底边落在墙面上不露缝、不出台面前沿；矮墙前脸近到顶（离前沿 0.15 m 处 ≥ 整高 0.82）、压顶是细边（截面 ≤ 7 cm）、墙身顶不高过 L+low、不出台面两头；台面前的墙垛、勒脚底不低于台面 2 cm 以上、不出台面两头和前沿；台面两头是乱石面；带九项自测', 'B247', 4],
  'ball-gaps': ['电动车钻得过石球，汽车过不去', 'R19', 4],
  'archway-posts': ['牌坊立柱不挡车行道', 'B12', 4],
  'bikes-parked': ['单车只停在人行道上', 'V6', 4],
  'no-minors': ['没有未成年人', 'P7', 5],
  'ped-crossings': ['行人只走斑马线过大路（人）', 'R8 R16 B12 R20', 5],
  'ped-in-shops': ['行人不进店（人）', 'B9 R14 P5 B12', 5],
  'traffic-in-belts': ['车不开进绿化带（辆）', 'R10 R12 R13 R16 R20', 5],
  'cars-on-paved': ['汽车不开上步行街、石板路（辆）', 'R14 R15 B12', 5],
  'ped-at-posts': ['行人不穿牌坊立柱（人）', 'B12', 5],
  'ped-at-props': ['行人不碰门口摆设（人）', 'B18', 5],
  // (Only printed since 审关 11-19: baseline 4, 3–6 group to group with the data unchanged.)
  'ped-stuck': ['行人卡住或原地打转（人，只打印，按格比）', 'P8 P54', 5, 'info'],
  // (Only printed since 审关 11-19: baseline 61, 27–40 in every run, never stopped anything; the cars held are at the same
  // few kerbside parked cars, T34. Read it by place, --json and --diff.)
  'traffic-blocked': ['车被障碍挡停（辆，只打印，按格比）', 'V7', 5, 'info'],
  'ride-over-balls': ['骑车的压石球（辆）', 'V7 R19', 5],
  'car-turns': ['车不原地转：断头的车开到头靠边停，掉头角速度不超过 v/4.5，看得见时不消失（不对的辆次）', 'V45', 5],
  'car-corners-paved': ['汽车四个角不压步行街、石板路、平江路（辆，只打印）', 'V45 T59', 5, 'info'],
  'lane-turns': ['车按导向箭头选车道：到停止线时所在车道的箭头不含它要走的方向，或有方向没车道（辆 / 处）', 'R49', 5],
  'bus-riders': ['公交到站有人上下车、不久停、人不站在车道上（不对的次数）', 'V32', 5],
  'crash-trunks': ['撞大树不穿过去（次）', 'V14', 5],
  'crash-lamps': ['撞路灯撞得断、车不停死（次）', 'V14', 5],
  'ragdolls-up': ['被撞倒的人爬得起来、不落水卡墙（人）', 'P25', 5],
  'hurt-or-argue': ['被主角撞：重的倒地不起，轻的爬起来找主角理论（不对的次数）', 'P39', 5],
  'crowd-watch': ['有人被撞倒，旁人在人行道上围过来看、起来后散开（不对的街口）', 'P40', 5],
  'bail-out': ['跳车摔倒再爬起、车继续溜（次）', 'P26', 5],
  'crash-momentum': ['撞停着的车动量守恒（次）', 'V13', 5],
  'rollover': ['横滑撞路缘快的翻、慢的不翻（次）', 'V15', 5],
  'glass-doors': ['侧撞车窗碎车门松、慢碰不坏（次）', 'V16', 5],
  'traffic-knocks': ['车流里的车连挨几下合起来算一次撞，照样碎窗松门；挨一下不坏（不对的次数）', 'V33', 5],
  'explosion': ['车况到零着火爆炸、冲倒人推开车（次）', 'V16', 5],
  'bus-glass': ['公交车窗一块块碎、轻碰不坏、中门撞掉，车流里的公交被撞出车流碎窗（不对的次数）', 'V35', 5],
  'fire-spread': ['火蔓延：旁边的车和电动车着、远的不着，路人躲开、贴着的衣服着火（不对的次数）', 'V36', 5],
  'ebike-fire': ['电动车电池着火：冒烟、喷火、烧完烧黑、不爆炸（不对的次数）', 'V36', 5],
  'swim-out': ['落水的人浮起来游到河埠头或爬梯上岸，接着走（不对的人数）', 'P41 P42', 5],
  'post-falls-on': ['路灯倒在车上架住、砸倒路人（次）', 'V17 P27', 5],
  'body-bowls': ['被撞飞的人撞倒别人（次）', 'P27', 5],
  'bodies-apart': ['两个倒地的人不互相穿过、撞了会推动（次）', 'P37', 5],
  'rider-tumble': ['骑电动车的人被侧撞会翻倒，不直挺挺往上飞（次）', 'P38', 5],
  'pedal-feet': ['骑单车脚踩在踏板上（脚踝和踏板对不上的次数，曲柄偏离中轴另算一次）', 'V8 P29', 5],
  'green-pipe': ['绿牌车没有排气管（车型数）', 'V19', 5],
  'car-budget': ['每种车和公交的面数不超预算（超的车型数）', 'V21 V27', 5],
  'car-budget-fine': ['精细档（离镜头最近的一两辆车、两轮车）的面数不超它自己的预算，外轮廓和中档对得上；切到高画质镜头旁的车画成精细档、切回中画质换回、不报错（不对的项数）', 'V49', 5],
  'boot-pops': ['追尾时轿车后备厢盖弹开、慢碰不开（次）', 'V21', 5],
  'board-in-out': ['停着的车上下车：走过去不站着等、开门坐进、关门、下来（次）', 'P29 P31', 6],
  'kickstand': ['单车骑着脚撑收起、停下脚撑放下（不对的次数）', 'V20', 6],
  'lift-fallen': ['倒地的单车电动车扶起来骑（次）', 'P32', 6],
  'jack-still': ['抢停着的车：拽人下车、自己坐进去（次）', 'P29', 6],
  'cycle-back': ['单车电动车按 S 一下一下往后挪（次）', 'P30', 6],
  'cycle-bail': ['骑车跳车：慢的跑几步不倒、快的绊倒爬起（次）', 'P30', 6],
  'station-square': ['南广场：广场、台阶、浮码头站得上，出不去，步道不穿墙（不对的处数）', 'B74', 4],
  'city-walls': ['城墙走得上去：马道上墙、顺墙走到头、撞垛墙不掉、车开不上马道（不对的次数）', 'B75', 4],
  'vault-land': ['翻越护栏花箱翻得过去、落地贴地不穿顶；高处落地蹲下、翻滚、摔倒（不对的次数）', 'P43', 6],
  'stagger-breath': ['撞墙走路没事、慢跑踉跄、冲刺摔倒；冲刺约 13 秒累了只能慢跑、歇了恢复；撞人踉跄或倒（不对的次数）', 'P43', 6],
  'fists': ['推人挥拳：直拳打得着、组合拳跟得上，上勾拳和跑着推把人打倒、站着推只踉跄；有人还手打得到主角，挨多了主角倒（不对的次数）', 'P44', 6],
  'unstuck': ['卡住复位：翻车按 A / D 晃回来，窄巷卡车挪出来开得走，人掉到地下、卡进房子送回人行道；走路的地方不误判（不对的次数）', 'P45', 6],
  'camera': ['镜头：跟进乐桥下穿、城门洞、桥底，不跑到桥面上、不钻进拱里；小巷里镜头偏开也不贴到人；车头视角在车前、往后看从前面看回来（不对的次数）', 'P46', 6],
  'map-route': ['地图：医院派出所消防站码头公交站图标都在；路线连着贴着路，开车不逆行单行道、不进开不进去的路，去南广场经码头；开快了小地图拉远；大地图点图标选中（不对的次数）', 'P47', 6],
  'ride-skip': ['坐车：副驾驶爬到驾驶座不顶车顶；走到公交前门上车坐好、跳到下一站停在站上、下车站在路上；抢公交拽下司机坐上去；渡船直接到对岸；打车到目的地（不对的次数）', 'P49', 6],
  'hud-keys': ['界面：提示的键画成键帽；H 才弹操作说明、只弹眼下用得上的；暂停菜单开得了关得掉、设置生效；对着栏杆花箱提示翻过去、空地不提示，游泳近爬梯河埠头有提示（不对的次数）', 'P48', 6],
  'two-wheels': ['两轮车手感：单车一圈蹬两下劲、站起来蹬更快喘不上气坐下；电动车急刹翘尾落回、慢刹不翘；照离心力压弯；单车跳起落回（不对的次数）', 'V37', 6],
  'cobble-rattle': ['两轮车在石砖路上抖、外卖箱随车速晃：小方石上抖得比沥青明显、箱子晃不过绑带上限、单车也抖、停下不抖（不对的次数）', 'V41', 8],
  'ferry-round': ['摆渡船来回：两船靠得上两个码头、不上岸不相撞，平门上船南广场下船（不对的次数）', 'B74', 6],
  'walk-routes': ['走路不卡：八对地点之间照步行路线跑过去，不卡住、不摔、不掉水（不对的次数）', 'ROADMAP 6', 6],
  'ring-drive': ['环城开车：沿城边汽车路开一圈不翻车、不卡墙、不下水（不对的次数）', 'ROADMAP 6', 6],
  'key-latency': ['按键延迟：走路、跳、开车、骑电动车按下键到画面开始动不超过 100 ms（超的次数）', 'ROADMAP 6', 6],
  'day-night': ['昼夜：日出日落照设计稿、正午太阳在南；光一分钟一分钟变不跳；夜里路灯亮照地、窗户六成亮，十点后关店、后半夜窗户少；摆渡船 9:00–17:30 开（不对的项数）', 'B80', 8],
  'weather': ['天气：晴阴雨雾几小时一换、慢慢过渡，雾只在冬天早上，梅雨季雨多，雨停路慢慢干；阴天没影子，雨天雾拉近有雨丝车开灯，大雾几十米（不对的项数）', 'B81', 8],
  'rain-details': ['雨天细节：街上人少、骑车的少、车慢；打伞的伞握在手里、罩住头、伞柄竖直；店里屋檐下桥底不下雨；雨夜招牌在湿地上有倒影；街景立方图六个相机朝向各不相同（B271）（不对的项数）', 'B82', 8],
  'frame-ms': ['帧率（出生点单帧 ms）', 'F4 F7', 8, 'info'],
  'heap-mb': ['内存（JS 堆 MB，跑完检查后）', 'F5 F6', 8, 'info'],
};

/** The traffic and crowd simulation (checks.ts SPOTS × SEEDS): people and cars, summed over seeds 1–4. */
const SIM = ['ped-crossings', 'ped-in-shops', 'traffic-in-belts', 'cars-on-paved', 'ped-at-posts', 'ped-at-props', 'ped-stuck', 'traffic-blocked', 'ride-over-balls', 'car-corners-paved', 'car-turns'];
/** Printed with every 10 m cell whatever their status (审关 11-19). */
const BY_PLACE = ['traffic-in-belts', 'traffic-blocked', 'ped-stuck'];

// The invariants and the coordinate checks moved out of src/dev/checks.ts (scripts/invariants.mjs, src/dev/geoChecks.ts,
// sweep-plan 第 2 步): on the game's geometry built in Node, a few seconds. `invariants` counts the places not in
// scripts/known-spots.json; the moved checks keep their ids and numbers.
const GEO_IDS = ['carriageway-overlap', 'carriageway-wiggle', 'paving-gaps', 'pavements-on-paving', 'zebra-square', 'walls-on-carriageways', 'bridge-rails', 'planter-rails', 'median-rails', 'trees-on-carriageways', 'furniture-on-carriageways', 'fixtures-on-carriageways', 'fixtures-block-pavements', 'shelters-on-carriageways', 'lamps-in-streets', 'balls-on-carriageways', 'tj-bj-clear', 'gx-clear', 'yy-clear', 'cl-clear', 'ws-clear', 'archway-posts'];
// T59: the plausibility rows (scripts/plausibility.mjs).
const PLAUS_IDS = ['things-in-water', 'buildings-overlap', 'kerb-band', 'frontage-empty'];
/** The items worked out in Node (no game page, no Chrome; surface-diff starts its own). */
const NODE_IDS = ['typecheck', 'shop-names', 'buildings-on-streets', 'surface-diff', 'gen-code', 'gen-code-selftest', 'sweep-gate', 'gate-regress-selftest', 'invariants', 'tree-invariants', 'rail-pairs', ...GEO_IDS, ...PLAUS_IDS, 'kerb-band-src', 'dice-by-position', 'frontage-selftest', 'frontage-tables', 'road-selftest', 'road-tables', 'one-ways'];
/** The items in the game page (src/dev/checks.ts), load-errors, phone-notice and heap-mb with them. */
const pageIds = Object.keys(CHECKS).filter((id) => !NODE_IDS.includes(id));
const phaseOf = (id) => CHECKS[id][2];
/**
 * --only's groups (审关 11-19, check-audit.md 第 4 节). What changed → what to run:
 *   填空屋、院墙、院门                     @plaus
 *   临街楼、门面、门洞、门口摆设           @plaus（招牌加 shop-names），@sim，doors
 *   路面、铺装、标线、路宽、巷子铺面       @plaus，surface-diff，@roads，@sim
 *   路缘带上的东西（树灯杆设施栏杆停车）   @plaus，kerb-band-src；动了停车或栏杆加 @sim
 *   车流、行人代码（traffic、crowd）       @traffic，@phys
 *   画面、材质、着色器、灯光、天气         @render（改了地面着色加 surface-diff）
 *   玩法、操作、界面                       @play
 *   核对代码（CHECK_ONLY 里的文件）        @self，@tables，@geo
 *   只改现实表、路面表（还没生成）         @tables
 *   提交前一次                             不带 --only 全套一遍，再加 --seeds=5,…,12（只跑 @sim）一遍
 * (A generation's own end, build-mini, already ran the invariants, both tables' checks and the 回退 on that data:
 * between generations @geo and @tables add nothing unless the tables or the checks' code changed.)
 */
const GROUPS = {
  '@sim': SIM,
  '@traffic': [...SIM, 'lane-turns', 'bus-riders', 'crowd-watch', 'walk-routes', 'ring-drive'],
  '@phys': pageIds.filter((id) => phaseOf(id) === 5 && !SIM.includes(id) && !['no-minors', 'lane-turns', 'bus-riders'].includes(id)),
  '@play': [...pageIds.filter((id) => phaseOf(id) === 6), 'phone-notice'],
  '@render': ['typecheck', 'load-errors', 'day-night', 'weather', 'rain-details', 'cobble-rattle', 'frame-ms', 'heap-mb'],
  '@roads': pageIds.filter((id) => phaseOf(id) >= 1 && phaseOf(id) <= 4),
  '@plaus': [...PLAUS_IDS, 'buildings-on-streets'],
  '@geo': ['invariants', 'tree-invariants', 'rail-pairs', ...GEO_IDS],
  '@tables': ['frontage-tables', 'road-tables', 'one-ways', 'surface-diff', 'sweep-gate'], // (surface-diff first: sweep-gate reads the tiles it leaves, 修B)
  '@self': ['gen-code-selftest', 'gate-regress-selftest', 'frontage-selftest', 'road-selftest', 'kerb-band-src'],
  '@cheap': ['typecheck', 'shop-names', 'gen-code', 'dice-by-position', 'buildings-on-streets'],
  '@node': NODE_IDS,
  '@page': pageIds,
  '@all': Object.keys(CHECKS),
};
if (args.includes('--help') || args.includes('-h')) {
  console.log('node scripts/check.mjs [--quick] [--only=id|@组,…] [--seeds=1,2,3,4] [--json=文件] [--detail] [--fresh] [--update] [--headed] [--kill-stale]');
  console.log('--kill-stale：上一次 check 留下的无头 Chrome（父进程已是 launchd）先清掉再跑；不加就拒绝开始（T63）。--diff=旧 [--diff=旧2 …] 新 [新2 …]：几组种子一起按格比。');
  console.log('node scripts/check.mjs --diff=旧.json 新.json   （两次 --json，同样的种子和 --only；只报新冒出、两个种子以上都有的 10 m 格，和总数超出 2√(新+旧)）');
  console.log('--seeds 不带 --only：只跑 @sim。改了什么 → 跑哪几组，见本文件 GROUPS 上面的注释。组：');
  for (const [g, ids] of Object.entries(GROUPS)) console.log(`  ${g}：${g === '@all' ? '全部' : ids.join('、')}`);
  process.exit(0);
}
const unknown = (onlyArg ?? []).filter((x) => !(x in GROUPS) && !(x in CHECKS));
if (unknown.length) { console.error(`--only 里不认得：${unknown.join('、')}（--help 看组名）`); process.exit(2); }
const expanded = onlyArg ? [...new Set(onlyArg.flatMap((x) => GROUPS[x] ?? [x]))] : null;
// (The seeds change the simulation's items only: --seeds alone runs those, 审关 11-19.)
const only = expanded ?? (seeds && !diffOld ? GROUPS['@sim'] : null);
if (seeds && !onlyArg && !diffOld) console.log(`给了 --seeds 没给 --only：只跑 @sim（${GROUPS['@sim'].length} 项）。要全套加 --only=@all。`);

/** 10 m cells: the 8 round a cell too (a hot spot moving a metre over a cell's edge is no new place). */
const near9 = (k) => { const [x, y] = k.split(',').map(Number); const out = []; for (const dx of [-10, 0, 10]) for (const dy of [-10, 0, 10]) out.push(`${x + dx},${y + dy}`); return out; };
if (diffOld) {
  // --diff=<old.json> <new.json>: the simulation's items place by place (审关 11-19). Several groups of seeds at once:
  // --diff=旧1 --diff=旧2 … 新1 新2 …, paired by their seeds — each group is a page of its own, so its seeds are
  // independent of the other groups' and are put side by side (齐门路's 4 cars in the belts were seed 2's in one group
  // and seed 7's in another, and no one file showed two seeds, T63).
  const olds = args.filter((a) => a.startsWith('--diff=')).map((a) => a.slice(7)), news = args.filter((a) => !a.startsWith('--'));
  if (!news.length || news.length !== olds.length) { console.error('--diff=旧.json [--diff=旧2.json …] 新.json [新2.json …]（旧新一样多，按种子配对）'); process.exit(2); }
  const load = (f) => JSON.parse(readFileSync(f, 'utf8'));
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const As = olds.map(load), Bs = news.map(load), pairs = [];
  for (const [bi, B] of Bs.entries()) {
    const ai = As.findIndex((A, k) => same(A.seeds, B.seeds) && !pairs.some((p) => p[0] === k));
    const A = As[ai];
    if (!A || !same([...(A.only ?? ['全套'])].sort(), [...(B.only ?? ['全套'])].sort())) {
      console.error(`跑法不一样，不比（T20：同一页里的种子不独立，只能同样的种子、同样的 --only 互比）：新 ${news[bi]} 种子 ${B.seeds} 项 ${B.only ?? '全套'}，旧的里没有同样种子、同样 --only 的`);
      process.exit(2);
    }
    pairs.push([ai, bi]);
    console.log(`旧 ${olds[ai]}（数据 ${A.data?.slice(0, 10)}，${A.at}）→ 新 ${news[bi]}（数据 ${B.data?.slice(0, 10)}，${B.at}）；种子 ${B.seeds.join(',')}`);
  }
  const allSeeds = pairs.flatMap(([, bi]) => Bs[bi].seeds);
  if (new Set(allSeeds).size !== allSeeds.length) { console.error(`种子重复：${allSeeds.join(',')}`); process.exit(2); }
  /** One item over all the groups: total, and cell → counts per seed (all groups' seeds side by side). */
  const merged = (files, id) => {
    let value = 0, any = false;
    const cells = new Map();
    let off = 0;
    for (const f of files) {
      // (`id/name`: a part of an item counted by place on its own, its `sub`; 丙4 P62.)
      const [main, part] = id.split('/'), r = part ? f.results[main]?.sub?.[part] : f.results[id], w = f.seeds.length;
      if (r) { any = true; value += r.value; }
      for (const [k, c] of Object.entries(r?.cells ?? {})) {
        if (!cells.has(k)) cells.set(k, allSeeds.map(() => 0));
        c.forEach((v, q) => { cells.get(k)[off + q] += v; });
      }
      off += w;
    }
    return any ? { value, cells, hasCells: files.some((f) => (id.includes('/') ? f.results[id.split('/')[0]]?.sub?.[id.split('/')[1]] : f.results[id])?.cells) } : null;
  };
  const oldFiles = pairs.map(([ai]) => As[ai]), newFiles = pairs.map(([, bi]) => Bs[bi]);
  const cellXY = (k) => k.split(',').map(Number);
  /** New cells (nothing in the old run in it or the 8 round it) whose 3×3 in the new run has hits in two seeds or more,
   *  neighbours joined into one place: [centre, per-seed counts over the place and its ring, cells]. */
  const freshPlaces = (b, a) => {
    const hit = (m, k) => (m.get(k) ?? []).some((v) => v > 0);
    const sig = [...b.keys()].filter((k) => hit(b, k) && near9(k).every((q) => !hit(a, q)) && allSeeds.filter((_, s) => near9(k).some((q) => (b.get(q)?.[s] ?? 0) > 0)).length >= 2);
    const left = new Set(sig), places = [];
    for (const k0 of sig) {
      if (!left.has(k0)) continue;
      left.delete(k0);
      const group = [k0];
      for (let g = 0; g < group.length; g++) for (const q of near9(group[g])) if (left.has(q)) { left.delete(q); group.push(q); }
      const ring = new Set(group.flatMap(near9));
      const per = allSeeds.map((_, s) => [...ring].reduce((n, q) => n + (b.get(q)?.[s] ?? 0), 0));
      let wx = 0, wy = 0, w = 0;
      for (const q of ring) { const n = (b.get(q) ?? []).reduce((x, y) => x + y, 0); if (!n) continue; const [x, y] = cellXY(q); wx += x * n; wy += y * n; w += n; }
      places.push([`${Math.round(wx / w)},${Math.round(wy / w)}`, per, group]);
    }
    return places;
  };
  const show = (per) => per.map((v, s) => (v ? `种子${allSeeds[s]}×${v}` : '')).filter(Boolean).join(' ');
  let signals = 0;
  for (const id of Object.entries(newFiles[0].results).flatMap(([k, r]) => [k, ...Object.keys(r.sub ?? {}).map((q) => `${k}/${q}`)])) {
    const b = merged(newFiles, id), a = merged(oldFiles, id);
    if (!a || !b || !b.hasCells || !a.hasCells) continue;
    const o = a.value, n = b.value, up = n - o, bar = 2 * Math.sqrt(n + o);
    const fresh = freshPlaces(b.cells, a.cells), gone = freshPlaces(a.cells, b.cells);
    const sig = up > bar || fresh.length > 0;
    if (sig) signals++;
    console.log(`${sig ? '信号' : '    '} ${id}：${o} → ${n}（差 ${up >= 0 ? '+' : ''}${up}，门槛 ${bar.toFixed(1)}${up > bar ? '，总数超了' : ''}）；新冒出、周围九格两个种子以上的地方 ${fresh.length}${fresh.length ? '：' + fresh.map(([c, per, g]) => `(${c}) ${show(per)}（${g.length} 格）`).join('；') : ''}${gone.length ? `；消失的 ${gone.length}：${gone.map(([c, per]) => `(${c}) ${show(per)}`).join('；')}` : ''}`);
  }
  console.log(signals ? `${signals} 项有信号。` : '没有信号（新冒出的格连周围八格要在两个种子以上出现、或总数要超 2√(新+旧)）。');
  process.exit(signals ? 1 : 0);
}

// A headless Chrome an earlier check left running (its node killed, the browser handed to launchd) eats the GPU and
// skews every frame-time and shot after it: found one two hours old on 11-19. Refuse to start while one runs; --kill-stale
// ends it and removes its profile (T63).
{
  const ps = spawnSync('ps', ['-axo', 'pid=,ppid=,etime=,command='], { encoding: 'utf8' }).stdout ?? '';
  const found = ps.split('\n').map((l) => l.trim().match(/^(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/)).filter((m) => m && /--user-data-dir=\S*suzhou-check-/.test(m[4]) && !/--type=/.test(m[4]));
  // (One whose check is still alive is another check running now, not left over: never killed, only waited for.)
  const stale = found.filter((m) => m[2] === '1').map(([, pid, , etime, cmd]) => [, pid, etime, cmd]);
  for (const [, pid, ppid, etime] of found.filter((m) => m[2] !== '1')) console.error(`[check] 另一个 check 正在跑：Chrome pid ${pid}（开它的进程 ${ppid}），已运行 ${etime}；同一时间只开一个浏览器，等它跑完`);
  if (found.length > stale.length) process.exit(2);
  if (stale.length) {
    for (const [, pid, etime, cmd] of stale) console.error(`[check] 有上一次 check 留下的 Chrome：pid ${pid}，已运行 ${etime}（${cmd.match(/--user-data-dir=(\S+)/)[1]}）`);
    if (!args.includes('--kill-stale')) { console.error('[check] 它开着会拖慢帧率、拍图，先关掉：加 --kill-stale 由 check 清掉再跑。'); process.exit(2); }
    for (const [, pid] of stale) { try { process.kill(+pid, 'SIGTERM'); } catch {} }
    await sleep(3000);
    for (const [, pid, , cmd] of stale) {
      try { process.kill(+pid, 0); process.kill(+pid, 'SIGKILL'); } catch {}
      rmSync(cmd.match(/--user-data-dir=(\S+)/)[1], { recursive: true, force: true });
    }
    console.error(`[check] 清掉了 ${stale.length} 个。`);
  }
}

/** Checks a person still has to look at (screenshots, feel). */
const MANUAL = [
  ['东方之门像真的', 'B6', '从门西 800 m 顺轴线、北 800 m 看侧面各截一张，和百度全景比'],
];

const results = new Map();
// (Each 现实表 and 路面表 checked once on this map: sweep-gate's 回退 check leaves its results here for frontage-tables
// and road-tables, keyed <格>-<路> and <格>-<路>-路面 as lib/sweepGate.mjs tableNow, T50.)
const tableReps = new Map();
// (frontage-tables and road-tables count the rows wrong now that scripts/check-tables-baseline.json doesn't have, by
// content key: lib/sweepGate.mjs badRowKeys, T54. --update writes the lists of the tables checked this run.)
const TABLES_BASELINE_FILE = 'scripts/check-tables-baseline.json';
const tablesBase = existsSync(TABLES_BASELINE_FILE) ? JSON.parse(readFileSync(TABLES_BASELINE_FILE, 'utf8')) : null;
const tablesNow = new Map();
const tableSha = (f) => createHash('sha1').update(readFileSync(join('docs/sweep', f))).digest('hex');
// (fail: worse whatever the count's baseline, as a passed cell's 回退 in sweep-gate, T45.)
// (Each item as it finishes, with the seconds since the one before — the items run one after another — to stderr: a
// slow item shows which, not three items all «still running» till the table at the end, T49.)
let lastRecord = Date.now();
/** Lines printed after the table whatever the result. */
const alwaysNotes = [];
// (A page item's own seconds come from checks.ts, `time`: printed as 页内, the interval since the item before meaning
// nothing there; 审关 11-19.)
const record = (id, value, detail = [], { fail = false, time, cells, sub } = {}) => {
  const now = Date.now();
  process.stderr.write(time == null ? `[check] ${id} ${((now - lastRecord) / 1000).toFixed(1)} s\n` : `[check] ${id} 页内 ${time.toFixed(1)} s\n`);
  lastRecord = now;
  results.set(id, { value, detail, fail, time: time ?? null, cells, sub });
};

// ---------- 1. types and build ----------

const run = (cmd, argv) => spawnSync(cmd, argv, { encoding: 'utf8', shell: false });
if (!only || only.includes('typecheck')) {
  const tsc = run('npx', ['tsc', '--noEmit']);
  let ok = tsc.status === 0, detail = ok ? [] : (tsc.stdout + tsc.stderr).trim().split('\n').slice(0, 8);
  if (ok && !quick) {
    const build = run('npx', ['vite', 'build', '--logLevel', 'error']);
    ok = build.status === 0;
    if (!ok) detail = (build.stdout + build.stderr).trim().split('\n').slice(0, 8);
  }
  record('typecheck', ok ? 0 : 1, quick ? ['（--quick：没打包）', ...detail] : detail);
}

// ---------- 2. shop names ----------

if (!only || only.includes('shop-names')) {
  const world = JSON.parse(readFileSync(DATA_FILE, 'utf8'));
  const counts = new Map(), at = new Map();
  for (let i = 7; i < world.signs.length; i += 8) {
    // (A shop's blade sign repeats its name on two faces: not another use of the name. ISSUES B96. The rooftop
    // names are companies', not shops', B101.)
    const look = world.signLooks?.[world.signs[i - 1]];
    if (look?.blade || look?.roof) continue;
    const t = world.signTexts[world.signs[i]];
    // (A corner shop has the same board on both its faces: one shop, one use of the name. ISSUES B130.)
    const s = world.signs, x = (s[i - 7] + s[i - 5]) / 2, y = (s[i - 6] + s[i - 4]) / 2;
    if (!at.has(t)) at.set(t, []);
    if (at.get(t).some(([px, py]) => Math.hypot(px - x, py - y) < 10)) continue;
    at.get(t).push([x, y]);
    counts.set(t, (counts.get(t) ?? 0) + 1);
  }
  const used = new Set(counts.keys());
  const bad = [];
  for (const t of used) {
    if (!t) continue;
    if (BANNED.test(t) || /[()（）【】[\]]/.test(t)) bad.push(t);
    else if (NOT_SUZHOU.some((w) => t.replace(/吴侬/g, '').includes(w))) bad.push(`${t}（上海话）`);
    else if (SOFTENED[t]) bad.push(`${t}（损真店的旧名，B30）`);
    else if (REPEATABLE.includes(t) && counts.get(t) > MAX_REPEAT) bad.push(`${t}（${counts.get(t)} 次）`);
  }
  record('shop-names', bad.length, [`用上的店名 ${used.size} 种`, ...bad.slice(0, 10)]);
}

// T38: the town drawn from above set against the data's surfaces (scripts/surface-diff.mjs; only the tiles whose data
// or code changed are drawn again, the whole town about 5 minutes). Counts the patches not in known-spots.json. (Before the sweep
// gate, which reads the tiles it leaves in the cache.)
if (!only || only.includes('surface-diff')) {
  // (--fresh: every tile drawn again, not from the cache; checkpoints run with it, B143 复发 r10.)
  const r = spawnSync('node', ['scripts/surface-diff.mjs', '--json', ...(args.includes('--fresh') ? ['--all'] : [])], { encoding: 'utf8', maxBuffer: 1 << 26 });
  let rep = null;
  try { rep = JSON.parse(r.stdout.trim().split('\n').pop()); } catch { /* reported below */ }
  if (!rep) record('surface-diff', NaN, [`surface-diff.mjs 没跑完：${(r.stderr || r.stdout).slice(-400)}`]);
  else record('surface-diff', rep.fresh, [`${rep.tiles} 块，重画 ${rep.ran} 块；不一致 ${rep.found} 片，白名单外 ${rep.fresh} 片`, ...rep.list]);
}

// ---------- 2a. the grid sweep's two gates (ISSUES T31) ----------

// R9 T52: the compact map made by the generator's code as it is now (meta.build.code, buildStamp.mjs generatorCode); the
// tables edited since only listed, the recorders editing them while the town is checked.
if (!only || only.includes('gen-code')) {
  const { checkCodeChanged, codeMismatch, mini, tablesChanged } = await import('./lib/miniWarp.mjs');
  const m = mini(), why = codeMismatch(m), tc = tablesChanged(m), cc = checkCodeChanged(m);
  record('gen-code', why ? 1 : 0, [...(why ? [why] : [`生成代码 ${m.meta.build.code.hash.slice(0, 12)}（${Object.keys(m.meta.build.code.files).length} 个文件）`]),
    ...(cc.length ? [`核对代码比生成时新（只打印，不拦，T54）：${cc.join('、')}`] : []),
    ...(tc.length ? [`生成以后改过的表 ${tc.length} 张（只打印）：${tc.slice(0, 8).join('、')}${tc.length > 8 ? '……' : ''}`] : [])], { fail: !!why });
}

// T54: the split of the generator's code from the checks' must hold. In a scratch root with the closure's files: a check's
// file edited leaves the generator's hash alone (and changes the checks'); a generator file edited changes it; a generator
// file importing a check's file is a leak.
if (!only || only.includes('gen-code-selftest')) {
  const { generatorCode, CHECK_ONLY } = await import('./lib/buildStamp.mjs');
  const { mkdirSync, copyFileSync, appendFileSync } = await import('node:fs');
  const { dirname: dn } = await import('node:path');
  const bad = [], now = generatorCode('.');
  const tmp = mkdtempSync(join(tmpdir(), 'gen-code-'));
  try {
    for (const f of [...Object.keys(now.files), ...Object.keys(now.checks)]) { mkdirSync(join(tmp, dn(f)), { recursive: true }); copyFileSync(f, join(tmp, f)); }
    const base = generatorCode(tmp);
    if (base.hash !== now.hash) bad.push('副本的生成哈希和仓库的不一样');
    if (now.leaks.length) bad.push(`仓库里生成代码 import 了核对的文件：${now.leaks.join('、')}`);
    const chk = [...CHECK_ONLY].find((f) => f in now.checks);
    appendFileSync(join(tmp, chk), '\nexport const __genCodeSelftest = 1;\n');
    const a = generatorCode(tmp);
    if (a.hash !== base.hash) bad.push(`改核对文件 ${chk}，生成哈希变了`);
    if (a.checkHash === base.checkHash) bad.push(`改核对文件 ${chk}，核对哈希没变`);
    appendFileSync(join(tmp, 'scripts/lib/geometry.mjs'), '\nexport const __genCodeSelftest = 1;\n');
    const b = generatorCode(tmp);
    if (b.hash === a.hash) bad.push('改生成文件 scripts/lib/geometry.mjs，生成哈希没变');
    appendFileSync(join(tmp, 'scripts/lib/geometry.mjs'), `import { cellBox as __x } from './sweepGate.mjs';\n`);
    const c = generatorCode(tmp);
    if (!c.leaks.some((l) => l.includes('geometry.mjs'))) bad.push('生成文件 import 核对文件，没报漏');
  } finally { rmSync(tmp, { recursive: true, force: true }); }
  record('gen-code-selftest', bad.length, bad.length ? bad : [`生成 ${Object.keys(now.files).length} 个文件、核对 ${Object.keys(now.checks).length} 个文件分开算哈希`]);
}

if (!only || only.includes('sweep-gate')) {
  const { gateRegressions, leftovers, ringsDue, ungated } = await import('./lib/sweepGate.mjs');
  const root = new URL('..', import.meta.url).pathname;
  // (A cell's gate is what scripts can tell; a ring whose cells are all through it owes its spot check, sweep-plan 四.
  // A passed cell with a gate baseline is held to it, T45: a row right at the gate and wrong now with the table
  // unchanged is a 回退 and fails the check outright; tables a stricter rule asks for are listed apart, not counted.)
  const missing = [];
  const reg = gateRegressions(root, { needs: false, reps: tableReps });
  const oldLeft = [];
  // (新口径 T57: the entries' leftovers are printed only, like the old cells'; the 回退 count is the hard rows', the old
  // count's printed beside.)
  const left = leftovers(root, { old: oldLeft });
  const bad = [...ungated(root, { missing }), ...ringsDue(root)];
  const regress = reg.mixed ? [`已过关格回退比对没做：${reg.mixed}`] : reg.regress.map((r) => `回退：${r}`);
  record('sweep-gate', bad.length + regress.length, [
    ...regress.slice(0, 20),
    ...(reg.cells.length && !reg.mixed ? [`已过关格（${reg.cells.join('、')}）回退 ${reg.regress.length} 行（硬）、旧口径 ${reg.regressAll.length} 行${reg.regressAll.length ? `：${reg.regressAll.slice(0, 4).join('；')}` : ''}${reg.rebased.length ? `；重定基线 ${reg.rebased.length} 张：${reg.rebased.slice(0, 4).join('；')}` : ''}`] : []),
    ...bad.slice(0, 12),
    ...(left.length ? [`扫街条目留项 ${left.length} 条（只打印，T57）：${left.slice(0, 4).join('；')}${left.length > 4 ? '……' : ''}`] : []),
    ...(oldLeft.length ? [`11-07 以前过关的旧格留项 ${oldLeft.length} 条（只列不计，T54）：${oldLeft.slice(0, 4).join('；')}${oldLeft.length > 4 ? '……' : ''}`] : []),
    ...(missing.length ? [`缺表（规矩变严，T44，不算回退、不计数）${missing.length} 条：${missing.slice(0, 6).join('；')}${missing.length > 6 ? '……' : ''}`] : []),
  ], { fail: regress.length > 0 });
  // The old cells' leftovers don't count (T54) but must stay in sight, on a passing run too.
  if (oldLeft.length) alwaysNotes.push(`11-07 以前过关的旧格留项 ${oldLeft.length} 条（只列不计，T54）：`, ...oldLeft.map((l) => `  ${l}`));
  if (left.length) alwaysNotes.push(`扫街条目留项 ${left.length} 条（只打印，T57）：`, ...left.map((l) => `  ${l}`));
  if (reg.regressAll?.length) alwaysNotes.push(`已过关格旧口径回退 ${reg.regressAll.length} 行（只打印，T57）：`, ...reg.regressAll.map((l) => `  ${l}`));
}

// T45: the 回退 check must be able to fail. In a scratch root with B3's 桃花坞大街 tables: a baseline taken on the map
// now, then a copy of the map without the house of one of its 楼 rows must come back 回退 on that row; the table edited
// (its sha1 changed) takes the baseline again and isn't 回退; a map stamped of another run is refused, nothing judged.
if (!only || only.includes('gate-regress-selftest')) {
  const { gateRegressions, writeBaseline } = await import('./lib/sweepGate.mjs');
  const { checkTable } = await import('./lib/frontageCheck.mjs');
  const { core: realCore } = await import('./lib/baiduPano.mjs');
  const { mkdirSync, copyFileSync, appendFileSync } = await import('node:fs');
  const world = JSON.parse(readFileSync(DATA_FILE, 'utf8'));
  const bad = [];
  const tmp = mkdtempSync(join(tmpdir(), 'gate-regress-'));
  mkdirSync(join(tmp, 'docs/sweep'), { recursive: true });
  for (const f of ['B3-桃花坞大街.tsv', 'B3-桃花坞大街-路面.tsv']) copyFileSync(join('docs/sweep', f), join(tmp, 'docs/sweep', f));
  const opts = { cells: ['B3'], needs: false };
  const why = writeBaseline(tmp, 'B3', { m: world });
  if (why) bad.push(`写不了基线：${why}`);
  else {
    const same = gateRegressions(tmp, { ...opts, m: world });
    if (same.mixed || same.regress.length) bad.push(`同一份数据报了回退：${same.mixed ?? same.regress.slice(0, 2).join('；')}`);
    const base = checkTable(world, realCore, 'B3', '桃花坞大街', { table: join(tmp, 'docs/sweep/B3-桃花坞大街.tsv') });
    const row = base.results?.find((x) => x.ok && x.类 === '楼' && x.buildings.length === 1 && !x.buildings[0].infill);
    if (!row) bad.push('桃花坞大街表里找不到能试的楼行');
    else {
      // (新口径 T57: a house gone is hard where it leaves the street empty, so the row's side of the street is cleared of
      // every 楼 row's houses, and every other house or infill house standing behind the row's pavement within 20 m
      // along (one left standing keeps the street built: soft, B3 line 9 has a house of no row's behind it): a run of
      // empty frontage over the row.)
      const copy = JSON.parse(JSON.stringify(world));
      const { F: RF, u0: ru0, u1: ru1 } = row.geo;
      const behind = (x, y) => { const [u, w] = RF.uw(x, y); return u >= ru0 - 20 && u <= ru1 + 20 && Math.sign(w) === Math.sign(RF.w0) && Math.abs(w) <= Math.abs(RF.w0) + 14; };
      const gone = new Set(base.results.filter((x) => x.侧 === row.侧 && x.类 === '楼').flatMap((x) => x.buildings.filter((d) => !d.infill).map((d) => d.i)));
      copy.buildings = copy.buildings.filter((b, i) => !gone.has(i) && !b.p.some((v, k) => k % 2 === 0 && behind(v, b.p[k + 1])));
      const inf = [];
      for (let k = 0; k + 6 < world.infill.length; k += 7) if (!behind(world.infill[k], world.infill[k + 1])) inf.push(...world.infill.slice(k, k + 7));
      copy.infill = inf;
      const r1 = gateRegressions(tmp, { ...opts, m: copy, write: false });
      if (!r1.regress.some((x) => x.includes(`第 ${row.line} 行`))) bad.push(`拿掉第 ${row.line} 行这一侧的楼（沿街空了）没报回退：${r1.mixed ?? (r1.regress.join('；') || '0 行')}`);
      // A soft item (the house two storeys higher): not a 回退 under the new count, one under the old; and a 回退 again
      // where the row lies in a landmark's range (one put there for the test).
      const taller = JSON.parse(JSON.stringify(world));
      taller.buildings[row.buildings[0].i].h += 6;
      const rs = gateRegressions(tmp, { ...opts, m: taller, write: false, landmarks: [] });
      if (rs.regress.some((x) => x.includes(`第 ${row.line} 行`))) bad.push(`第 ${row.line} 行的楼加高两层（软项）报了回退：${rs.regress.join('；')}`);
      if (!rs.regressAll.some((x) => x.includes(`第 ${row.line} 行`))) bad.push(`第 ${row.line} 行的楼加高两层，旧口径没报回退（试不出软项）`);
      const { F, u0, u1 } = row.geo, [lx, ly] = F.at((u0 + u1) / 2, F.w0);
      const rl = gateRegressions(tmp, { ...opts, m: taller, write: false, landmarks: [{ name: '自测地标', tier: 1, at: [[lx, ly, 30]] }] });
      if (!rl.regress.some((x) => x.includes(`第 ${row.line} 行`))) bad.push(`第 ${row.line} 行在地标范围里加高两层没报回退：${rl.regress.join('；') || '0 行'}`);
      appendFileSync(join(tmp, 'docs/sweep/B3-桃花坞大街.tsv'), '# 自测：表改了\n');
      const r2 = gateRegressions(tmp, { ...opts, m: copy });
      if (r2.regress.length || !r2.rebased.some((x) => x.includes('桃花坞大街：表改了'))) bad.push(`表改了没重定基线：回退 ${r2.regress.length}，重定 ${r2.rebased.length}`);
      const r3 = gateRegressions(tmp, { ...opts, m: { ...copy, meta: { ...copy.meta, build: { ...copy.meta.build, warpKey: 'x' } } } });
      if (!r3.mixed || r3.regress.length) bad.push('变形对不上的数据没拒绝比对');
    }
  }
  rmSync(tmp, { recursive: true, force: true });
  record('gate-regress-selftest', bad.length, bad);
}

// (GEO_IDS, the invariants' moved checks, and PLAUS_IDS are declared with the groups at the top.)
// The street trees' check 7 is its own item (R77 r12): it came in with 135 places to work through, and the other six
// keep the count they had.
const TREE_CATS = ['行道树挡人行道', '行道树压着设施'];
// (So is the railings' check 8, R80 r13: baseline 0 from the start.)
const RAIL_CATS = ['同侧并排两道栏', '栏杆段跨过爬梯', '水边没栏没凳'];
if (!only || only.includes('invariants') || only.includes('tree-invariants') || only.includes('rail-pairs') || GEO_IDS.some((id) => only.includes(id))) {
  // --only naming just coordinate checks (a landmark's ws-clear, cl-clear …) runs only those, not the whole
  // invariants (11–15 min, B248).
  const geoOnly = only && !['invariants', 'tree-invariants', 'rail-pairs'].some((id) => only.includes(id));
  const r = spawnSync('node', ['scripts/invariants.mjs', '--json', ...(geoOnly ? [`--geo=${GEO_IDS.filter((id) => only.includes(id)).join(',')}`] : [])], { encoding: 'utf8', maxBuffer: 1 << 28 });
  let rep = null;
  try { rep = JSON.parse(r.stdout.trim().split('\n').pop()); } catch { /* reported below */ }
  if (geoOnly && rep) { for (const g of rep.results) record(g.id, Number.isNaN(g.value) ? NaN : rep.byCat[g.id]?.new ?? 0, [`共 ${g.value} 处，白名单 ${rep.byCat[g.id]?.known ?? 0}`, ...g.detail]); }
  else if (geoOnly) { for (const id of GEO_IDS.filter((id) => only.includes(id))) record(id, NaN, [`invariants.mjs 没跑完：${(r.stderr || r.stdout).slice(-400)}`]); }
  else if (!rep) { record('invariants', NaN, [`invariants.mjs 没跑完：${(r.stderr || r.stdout).slice(-400)}`]); record('tree-invariants', NaN, ['invariants.mjs 没跑完']); record('rail-pairs', NaN, ['invariants.mjs 没跑完']); }
  else {
    const own = (c) => TREE_CATS.includes(c) || RAIL_CATS.includes(c);
    const fresh = rep.spots.filter((s) => !s.known && !own(s.cat)), trees = rep.spots.filter((s) => !s.known && TREE_CATS.includes(s.cat));
    const rails = rep.spots.filter((s) => !s.known && RAIL_CATS.includes(s.cat));
    const cats = Object.entries(rep.byCat);
    record('rail-pairs', rails.length, [...cats.filter(([c]) => RAIL_CATS.includes(c)).map(([c, n]) => `${c}：新 ${n.new}、已知 ${n.known}`), ...rails.slice(0, 12).map((s) => `${s.cat} ${s.at} ${s.what}`)]);
    // (Its self-test, red7 批一: a narrowed measure that misses a bad case made on purpose is a fresh place, 检查自测没报.)
    record('invariants', fresh.length, [`${rep.seconds} 秒；白名单 ${rep.known} 处`, ...cats.filter(([c]) => !own(c)).map(([c, n]) => `${c}：新 ${n.new}、已知 ${n.known}`), ...fresh.slice(0, 12).map((s) => `${s.cat} ${s.at} ${s.what}`), ...(rep.selftest ?? []).map((l) => `自测：${l}`)]);
    record('tree-invariants', trees.length, [...cats.filter(([c]) => TREE_CATS.includes(c)).map(([c, n]) => `${c}：新 ${n.new}、已知 ${n.known}`), ...trees.slice(0, 12).map((s) => `${s.cat} ${s.at} ${s.what}`)]);
    // (Each moved check counts its places not in known-spots.json: no number to stay under, T34.)
    for (const g of rep.results) if (!only || only.includes(g.id)) record(g.id, Number.isNaN(g.value) ? NaN : rep.byCat[g.id]?.new ?? 0, [`共 ${g.value} 处，白名单 ${rep.byCat[g.id]?.known ?? 0}`, ...g.detail]);
  }
}

// T59: the plausibility rows (scripts/plausibility.mjs, the diagnostics 3A–3D's censuses on the game's own geometry):
// printed only, each with its value; the full lists go to data/cache/invariants/plausibility.json.
if (!only || PLAUS_IDS.some((id) => only.includes(id))) {
  const r = spawnSync('node', ['scripts/plausibility.mjs', '--json'], { encoding: 'utf8', maxBuffer: 1 << 26 });
  let rep = null;
  try { rep = JSON.parse(r.stdout.trim().split('\n').pop()); } catch { /* reported below */ }
  for (const id of PLAUS_IDS) {
    if (only && !only.includes(id)) continue;
    const g = rep?.results.find((x) => x.id === id);
    if (!g) { record(id, NaN, [`plausibility.mjs 没跑完：${(r.stderr || r.stdout).slice(-400)}`]); continue; }
    record(id, g.value, Object.entries(g.byCat).map(([c, v]) => `${c}：城内 ${v.城内}、全城 ${v.全城}${v.counted ? '' : '（只列）'}`));
  }
}

// T61: gen-code hashes scripts/ only, but the generator's last pass (lib/kerbBand.mjs) moves trees and cars by the game's
// own geometry through Vite (src/dev/nodeWorld.ts). The pass again on the map on disk with today's src: it should move
// nothing. And it can fail: a car parked across a 大马路's lanes has to be taken out.
if (!only || only.includes('kerb-band-src')) {
  const run1 = (args) => { const r = spawnSync('node', ['scripts/kerb-band-src.mjs', '--json', ...args], { encoding: 'utf8', maxBuffer: 1 << 26 }); try { return JSON.parse(r.stdout.trim().split('\n').pop()); } catch { return { err: (r.stderr || r.stdout).slice(-400) }; } };
  const now = run1([]), self = run1(['--selftest']);
  if (now.err) record('kerb-band-src', NaN, [`kerb-band-src.mjs 没跑完：${now.err}`]);
  else record('kerb-band-src', now.value + (self.value > 0 ? 0 : 1), [`用现在的 src 重跑排位动了 ${now.value} 处（${now.seconds.toFixed(1)} 秒）${now.diffs.length ? '：' + now.diffs.join('；') : ''}`, ...now.log.slice(0, 6), `自测（车道正中加一辆车）：${self.value > 0 ? `报了 ${self.value} 处` : `没报${self.err ? '：' + self.err : ''}`}`, '（局限：拿排位后的数据当输入，证的是不动点，T61）']);
}

// B134: a building's dice (roof, walls, shutters, balconies) and its shop slots' seeds come from where it stands, not
// its place in the list, so building or clearing one house in build-mini can't re-roll the rest of the town. The game
// (buildings.ts), the frontage check's copy and the shop slots must all take positionSeed, and its two copies agree.
if (!only || only.includes('dice-by-position')) {
  const bad = [];
  const ts = readFileSync('src/world/buildings.ts', 'utf8'), fc = readFileSync('scripts/lib/frontageCheck.mjs', 'utf8');
  const ss = readFileSync('scripts/lib/streetscape.mjs', 'utf8'), geo = readFileSync('scripts/lib/geometry.mjs', 'utf8');
  const head = ts.slice(ts.indexOf('function addBuilding('), ts.indexOf('function addBuilding(') + 400);
  if (!/\n\s*const index = positionSeed\(b\.p\);/.test(head)) bad.push('buildings.ts addBuilding 的骰子不是 positionSeed(b.p)');
  if (/rand\(b\.i\b/.test(fc) || !/positionSeed\(b\.p\)/.test(fc)) bad.push('lib/frontageCheck.mjs 的 rand 不按 positionSeed');
  if (/hash01\(s\.bi \*/.test(ss)) bad.push('streetscape.mjs 楼顶大字的骰子按楼的 id（s.bi），B268');
  if (/seed: b\.id \*|hash01\(b\.id/.test(ss) || !/seed: \(positionSeed\(/.test(ss)) bad.push('streetscape.mjs 门面槽的 seed 不按 positionSeed');
  const body = (src) => src.match(/function positionSeed\(p[^)]*\)[^{]*\{([\s\S]*?)\n\}/)?.[1].replace(/\s+/g, '');
  if (!body(ts) || body(ts) !== body(geo)) bad.push('buildings.ts 和 lib/geometry.mjs 的 positionSeed 不一样');
  // (r11: the street things too — trees, lamps, parked cars, shared bikes by the road's ends (roadSeed) and each point by
  // where its segment starts; the belts' trees by their edge's ends, not its id in the graph. ISSUES B134.)
  const street = ss.slice(ss.indexOf("treeSource = 'roads'"), ss.indexOf('const ebikeEnd'));
  for (const [re, what] of [[/\bidx \+ (1|7777)\b/, '行道树、路灯的种子按路的下标（idx）'], [/\bri \+ 300000\b/, '停车的种子按路的下标（ri）'], [/\bri \* (17|131)\b/, '共享单车的种子按路的下标（ri）'], [/seed \* 31 \+ i \* 7\b/, 'alongLine 每点的种子按顶点下标']]) if (re.test(re.source.startsWith('seed') ? ss : street)) bad.push(`streetscape.mjs ${what}`);
  if (!/const roadSeed = \(r\) => positionSeed\(/.test(ss)) bad.push('streetscape.mjs 的 roadSeed 不按 positionSeed');
  // (丁3: the estates' sheds, e-bikes, bins and substations by where the estate is, not its place in the list.)
  if (/hash01\(ei \*/.test(readFileSync('scripts/gen/streetFurniture.mjs', 'utf8'))) bad.push('streetFurniture.mjs 老新村设施的种子按小区的下标（ei）');
  const gb = readFileSync('src/world/greenBelts.ts', 'utf8');
  if (/edge\.id \* 78\.233/.test(gb)) bad.push('greenBelts.ts 绿化带树的种子按 edge.id');
  record('dice-by-position', bad.length, bad);
}

// T35: the frontage check must be able to fail. 桃花坞大街's table copied three times, one change each: a 楼 row's 层数
// one more, another's 屋顶 turned over, a row deleted; each copy must come back with that row (or the hole) 不对.
if (!only || only.includes('frontage-selftest') || only.includes('frontage-tables')) {
  const { checkTable, tableFile } = await import('./lib/frontageCheck.mjs');
  const { lintTable } = await import('./lib/frontageLint.mjs');
  const { core: realCore } = await import('./lib/baiduPano.mjs');
  const world = JSON.parse(readFileSync(DATA_FILE, 'utf8'));
  if (!only || only.includes('frontage-selftest')) {
    const bad = [];
    const src = tableFile('B3', '桃花坞大街');
    const base = checkTable(world, realCore, 'B3', '桃花坞大街');
    // (The sample only has to pass as the gate judges it, T57: hard items. A soft row it has gone off on — 第 56 行's 3 storeys
    // a house B262 brought down to 2, 巡检 T74 12-17 — is left out of the trials, which take rows right in every item.)
    const { gradeReport: gradeBase } = await import('./lib/rowGrade.mjs');
    const hardBad = base.error ? 0 : (gradeBase(base, false, world, realCore, { landmarks: [] }).results ?? []).filter((x) => !x.ok).length;
    if (base.error || hardBad) bad.push(`原表就没过：${base.error ?? `硬项不对 ${hardBad} 行`}`);
    else {
      const lines = readFileSync(src, 'utf8').split('\n');
      const head = lines.find((l) => l.startsWith('侧\t')).split('\t');
      const col = (c) => head.indexOf(c);
      const withHouse = base.results.filter((x) => x.类 === '楼' && x.buildings.length && x.ok);
      const dir = mkdtempSync(join(tmpdir(), 'frontage-selftest-'));
      const trial = (what, line, item, edit) => {
        const copy = lines.slice();
        edit(copy, line - 1);
        const f = join(dir, `${what}.tsv`);
        writeFileSync(f, copy.join('\n'));
        const rep = checkTable(world, realCore, 'B3', '桃花坞大街', { table: f });
        const caught = !rep.error && rep.results.some((x) => x.problems.some((p) => p.项 === item) && (item === '空档' || x.line === line));
        if (!caught) bad.push(`${what}（第 ${line} 行）没报不对：${rep.error ?? `对 ${rep.ok}、不对 ${rep.bad}`}`);
      };
      const setCell = (c, f) => (copy, i) => { const cells = copy[i].split('\t'); cells[col(c)] = f(cells[col(c)]); copy[i] = cells.join('\t'); };
      const a = withHouse[0], b = withHouse.find((x) => x.line !== a.line) ?? a;
      trial('改层数', a.line, '层数', setCell('层数', (v) => String(+v + 1)));
      trial('改屋顶', b.line, '屋顶', setCell('屋顶', (v) => (v === '坡' ? '平' : '坡')));
      // (The clad walls, B143: a white or tiled house written as stone, and the other way round.)
      const c = withHouse.find((x) => x.line !== a.line && x.line !== b.line) ?? a;
      trial('改墙为石材', c.line, '墙', setCell('墙', (v) => (v === '石材米' ? '瓷砖' : '石材米')));
      // (The tiled pent eaves, B144: every floor's written where the game has none, or the other way round.)
      const e = withHouse.find((x) => ![a.line, b.line, c.line].includes(x.line)) ?? a;
      trial('改檐', e.line, '檐', setCell('檐', (v) => (v === '每层' ? '无' : '每层')));
      // A row between two others on its side, so deleting it leaves a hole.
      const mid = base.results.find((x, i, all) => i > 0 && i + 1 < all.length && all[i - 1].侧 === x.侧 && all[i + 1].侧 === x.侧);
      trial('删一行', mid.line, '空档', (copy, i) => copy.splice(i, 1));
      // 新口径 (T57, lib/rowGrade.mjs): a soft item (层数) leaves its row 对 but is still printed; the same in a landmark's
      // range (one put there for the test) makes it 不对; a hard one (空档, a row deleted) stays 不对.
      {
        const { gradeReport } = await import('./lib/rowGrade.mjs');
        const graded = (what, line, edit, landmarks) => {
          const copy = lines.slice();
          edit(copy, line - 1);
          const f = join(dir, `${what}.tsv`);
          writeFileSync(f, copy.join('\n'));
          return gradeReport(checkTable(world, realCore, 'B3', '桃花坞大街', { table: f }), false, world, realCore, { landmarks });
        };
        const storeys = setCell('层数', (v) => String(+v + 1));
        const soft = graded('软项', a.line, storeys, []), sr = soft.results?.find((x) => x.line === a.line);
        if (!sr || !sr.ok || sr.okAll || !sr.problems.some((p) => p.项 === '层数' && p.软)) bad.push(`新口径：改层数（第 ${a.line} 行）该是只有软项、行算对：${sr ? `ok ${sr.ok}、okAll ${sr.okAll}` : soft.error}`);
        const { F, u0, u1 } = a.geo, [lx, ly] = F.at((u0 + u1) / 2, F.w0);
        const inLm = graded('地标里软项', a.line, storeys, [{ name: '自测地标', tier: 1, at: [[lx, ly, 30]] }]), lr = inLm.results?.find((x) => x.line === a.line);
        if (!lr || lr.ok) bad.push(`新口径：地标范围里改层数（第 ${a.line} 行）没报不对`);
        const hard = graded('硬项', mid.line, (copy, i) => copy.splice(i, 1), []);
        if (!hard.results?.some((x) => !x.ok && x.problems.some((p) => p.项 === '空档' && p.硬))) bad.push('新口径：删一行（空档，硬项）没报不对');
      }
      // The rules the spot checks' finds were turned into (B141, T42), tried on a changed map: a house's street front
      // taken away, two houses standing wall to wall pulled apart, a low wall put across a lane's mouth.
      const mapTrial = (what, line, item, change) => {
        const copy = structuredClone(world);
        if (change(copy) === false) { bad.push(`${what}：表里找不到能试的行`); return; }
        const rep = checkTable(copy, realCore, 'B3', '桃花坞大街');
        if (rep.error || !rep.results.some((x) => [line].flat().includes(x.line) && x.problems.some((p) => p.项 === item))) bad.push(`${what}（第 ${line} 行）没报不对：${rep.error ?? `对 ${rep.ok}、不对 ${rep.bad}`}`);
      };
      const own = (x) => x.buildings.length === 1 && !x.buildings[0].infill && x.buildings[0].占 >= 3;
      const home = withHouse.find((x) => own(x) && ['住家', '店开'].includes(x.沿街) && world.buildings[x.buildings[0].i].fr && !world.buildings[x.buildings[0].i].bw && !world.buildings[x.buildings[0].i].vc);
      mapTrial('去掉临街的门窗', home?.line, '沿街', (w) => home ? void delete w.buildings[home.buildings[0].i].fr : false);
      // (A two-storey pitched roof squeezed flat, B145: its rise under what shows from the street.)
      const pitched = withHouse.find((x) => x.屋顶 === '坡' && +x.层数 >= 2 && x.buildings.length && world.buildings[x.buildings[0].i].g);
      mapTrial('坡顶压成一条线', pitched?.line, '屋顶', (w) => { if (!pitched) return false; const q = w.buildings[pitched.buildings[0].i]; q.g = [...q.g.slice(0, 4), 0.4, q.g[5]]; q.h = 5.9; });
      const pair = base.results.map((x, i, all) => [all[i - 1], x]).find(([p, x]) => p && p.侧 === x.侧 && p.ext && x.ext && own(p) && own(x) && x.ext.b - x.ext.a >= 7 && p.ext.road < 0.5 && x.ext.road < 0.5 && Math.abs(p.ext.back - x.ext.back) < 2 && Math.abs(p.ext.tback - x.ext.tback) < 2 && Math.abs((+p.x到) - (+x.x从)) <= 0.5);
      // (A house long enough to stay in its own row when moved 2.5 m. Told on whichever of the two comes later along the axis.)
      mapTrial('把挨着的两栋拉开', pair?.map((x) => x.line), '相接', (w) => {
        if (!pair) return false;
        const [p, x] = pair, F = x.geo.F, dir = F.uw(...p.ext.pa)[0] <= x.ext.a ? 1 : -1, o = F.at(0, 0), e = F.at(1, 0), q = w.buildings[x.buildings[0].i];
        const move = (arr, n) => { for (let i = 0; i + 1 < n; i += 2) { arr[i] += (e[0] - o[0]) * 2.5 * dir; arr[i + 1] += (e[1] - o[1]) * 2.5 * dir; } };
        move(q.p, q.p.length);
        if (q.g) move(q.g, 2);
      });
      const mouth = base.results.find((x) => x.类 === '巷口' && x.ok && x.geo.u1 - x.geo.u0 >= 2.5);
      mapTrial('巷口横一道矮墙', mouth?.line, '巷口', (w) => {
        if (!mouth) return false;
        const { F, u0, u1 } = mouth.geo;
        w.finds.push(...F.at(u0, F.w0 + 0.3), ...F.at(u1, F.w0 + 0.3), 14, 0, 0);
      });
      // (墙后楼免检, B152: a temple hall wholly behind a 矮墙 row's wall passes; the same hall with its front before the
      // wall's line is still in the way.)
      const walled = base.results.find((x) => x.类 === '矮墙' && x.ok && x.geo.u1 - x.geo.u0 >= 4);
      const hall = (w, front) => {
        const { F, u0, u1 } = walled.geo, a = u0 + 0.8, z = u1 - 0.8;
        w.buildings.push({ p: [...F.at(a, F.w0 + front), ...F.at(z, F.w0 + front), ...F.at(z, F.w0 + front + 4), ...F.at(a, F.w0 + front + 4)], h: 6, s: 2, civic: true });
      };
      if (!walled) bad.push('墙后楼免检：表里找不到能试的矮墙行');
      else {
        const pass = structuredClone(world);
        hall(pass, 1.5);
        const rep = checkTable(pass, realCore, 'B3', '桃花坞大街'), row = rep.results?.find((x) => x.line === walled.line);
        if (!row || !row.ok) bad.push(`墙后的庙殿（第 ${walled.line} 行）报了不对：${row ? row.problems.map((p) => p.项).join('、') : rep.error}`);
        mapTrial('墙前的庙殿', walled.line, '不能有楼', (w) => hall(w, 0.1));
      }
      rmSync(dir, { recursive: true, force: true });
    }
    record('frontage-selftest', bad.length, bad);
  }
  // Every 现实表 in docs/sweep/ passes the lint and its check (what build-mini built from it, the game has).
  if (!only || only.includes('frontage-tables')) {
    const { readdirSync } = await import('node:fs');
    const { FRONTAGE_TABLE_RE } = await import('./lib/frontageTable.mjs');
    const { badRowKeys, diffBad } = await import('./lib/sweepGate.mjs');
    const { gradeReport } = await import('./lib/rowGrade.mjs');
    const bad = [], seen = [];
    let n = 0, all = 0, freshAll = 0, soft = 0;
    for (const f of readdirSync('docs/sweep')) {
      const m = f.match(FRONTAGE_TABLE_RE);
      if (!m) continue;
      const key = `${m[1]}-${m[2]}`;
      const lint = lintTable(world, realCore, m[1], m[2], { rep: tableReps.get(key) }), rep = lint.rep ?? checkTable(world, realCore, m[1], m[2]);
      // (新口径 T57: the hard rows count; the old count, every row with a problem, is printed.)
      gradeReport(rep, false, world, realCore);
      const keys = rep.error ? [] : badRowKeys(rep, false), fresh = rep.error ? [] : diffBad(tablesBase?.tables?.[key]?.bad, keys);
      if (!rep.error) { all += rep.badAll; soft += rep.soft; freshAll += diffBad(tablesBase?.tables?.[key]?.bad, badRowKeys(rep, false, { all: true })).length; }
      if (!rep.error) tablesNow.set(key, { hash: tableSha(f), bad: keys });
      seen.push(`${key}：表检 ${lint.errors.length} 错，核对 ${rep.error ? '读不了' : `对 ${rep.ok}、不对 ${rep.bad}（硬；新坏 ${fresh.length}）、旧口径不对 ${rep.badAll}`}`);
      n += lint.errors.length + (rep.error ? 1 : 0) + fresh.length;
      if (lint.errors.length || rep.error || fresh.length) bad.push(seen[seen.length - 1] + (lint.errors[0] ? `（${lint.errors[0]}）` : fresh.length ? `（${fresh.slice(0, 4).join('；')}）` : ''));
    }
    record('frontage-tables', n, [`旧口径（有一项不对就算）：不对 ${all} 行，比基线新坏 ${freshAll} 行；只有软项的 ${soft} 行（T57）`, ...(tablesBase ? [] : [`没有 ${TABLES_BASELINE_FILE}：不对行全算新坏，用 --only=frontage-tables,road-tables --update 初始化`]), ...bad, ...seen.filter((x) => !bad.some((b) => b.startsWith(x)))]);
  }
}

// sweep-plan 第 9 步 (T41): the 路面表 check must be able to fail. A table written from the game itself (roadCheck.mjs
// gameTable) for 桃花桥路 and 桃花坞大街 in B3 must pass whole; copies with one cell wrong (中线, 路面, 车道数, 行道树,
// 路灯), a row deleted, a 减速带 added must each come back 不对 on that row.
if (!only || only.includes('road-selftest') || only.includes('road-tables') || only.includes('one-ways')) {
  const { checkRoadTable, gameTable, roadAt, roadTableParts, streetAxis } = await import('./lib/roadCheck.mjs');
  const { lintRoadTable } = await import('./lib/roadLint.mjs');
  const { core: realCore } = await import('./lib/baiduPano.mjs');
  const world = JSON.parse(readFileSync(DATA_FILE, 'utf8'));
  if (!only || only.includes('road-selftest')) {
    const bad = [];
    const dir = mkdtempSync(join(tmpdir(), 'road-selftest-'));
    for (const [road, lo, hi] of [['桃花桥路', 1064, 1450], ['桃花坞大街', -1400, -940]]) {
      const g = gameTable(world, realCore, road, streetAxis(realCore, road), lo, hi);
      if (g.error) { bad.push(`${road}：${g.error}`); continue; }
      const lines = g.text.trimEnd().split('\n'), head = lines[1].split('\t'), col = (c) => head.indexOf(c);
      const f0 = join(dir, `${road}.tsv`);
      writeFileSync(f0, g.text);
      const base = checkRoadTable(world, realCore, 'B3', road, { table: f0 });
      if (base.error || base.bad) { bad.push(`${road} 照游戏写的表就没过：${base.error ?? base.results.filter((x) => !x.ok).map((x) => `第 ${x.line} 行 ${x.problems.map((p) => p.项).join('、')}`).join('；')}`); continue; }
      // The longest row: the one changed.
      const segRows = lines.map((l, i) => [l.split('\t'), i]).filter(([c]) => c[0] === '段');
      const [cells, at] = segRows.reduce((p, q) => (+q[0][2] - +q[0][1] > +p[0][2] - +p[0][1] ? q : p));
      const other = (c, vals) => vals.find((v) => v !== cells[col(c)]);
      const trial = (what, item, edit, line = at + 1) => {
        const copy = lines.slice();
        edit(copy);
        const f = join(dir, `${road}-${what}.tsv`);
        writeFileSync(f, copy.join('\n'));
        const rep = checkRoadTable(world, realCore, 'B3', road, { table: f });
        const caught = !rep.error && rep.results.some((x) => x.problems.some((p) => p.项 === item) && (item === '空档' || x.line === line));
        if (!caught) bad.push(`${road} ${what}（第 ${line} 行）没报不对：${rep.error ?? `对 ${rep.ok}、不对 ${rep.bad}`}`);
      };
      const set = (c, v) => (copy) => { const cs = copy[at].split('\t'); cs[col(c)] = v; copy[at] = cs.join('\t'); };
      trial('改中线', '中线', set('中线', other('中线', ['护栏', '单黄实', '无'])));
      // (R66: a white dashed middle line is told from the yellow one and from none.)
      trial('改白虚', '中线', set('中线', cells[col('中线')] === '白虚' ? '单黄虚' : '白虚'));
      trial('改路面', '路面', set('路面', other('路面', ['水泥', '沥青'])));
      trial('改车道数', '车道数', set('车道数', String(+cells[col('车道数')] + 1)));
      trial('改行道树', '行道树', set('行道树', cells[col('行道树')] === '无' ? '法桐' : '无'));
      trial('改路灯', '路灯', set('路灯', cells[col('路灯')] === '无' ? '灯笼' : '无'));
      // (R65: bays read per half and left out at junction mouths, edge lines likewise: still caught along a row.)
      trial('改停车格', '停车格', set('停车格', cells[col('停车格')] === '无' ? '两侧' : '无'));
      trial('改边线', '边线', set('边线', other('边线', ['黄实', '白实'])));
      // (Two rows only: the first one cut 5 m short leaves the hole.)
      if (segRows.length >= 3) trial('删一行', '空档', (copy) => copy.splice(segRows[1][1], 1));
      else trial('短一截', '空档', (copy) => { const cs = copy[segRows[0][1]].split('\t'); cs[2] = String(+cs[2] - 5); copy[segRows[0][1]] = cs.join('\t'); });
      trial('加减速带', '有无', (copy) => copy.push(['减速带', cells[1], cells[1], '', '', '', '', '', '', '', '', '', '', '游戏 2026-11', ''].join('\t')), lines.length + 1);
    }
    rmSync(dir, { recursive: true, force: true });
    // (Every look of every 路面表 every 5 m: its N within 30° of the normal of the nearest way's nearest segment, measured
    // here from m.roads, not from the look's own W.dir. The warp's square had been 50–76° off in 463 looks, and lamps and
    // poles put out along it went into the street's own carriageway, R65 复发.)
    {
      const { readdirSync } = await import('node:fs');
      const cp = (px, py, ax, ay, bx, by) => { const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L)); return [Math.hypot(px - ax - dx * t, py - ay - dy * t), dx, dy]; };
      let skew = 0;
      const where = [];
      for (const f of readdirSync('docs/sweep').filter((f) => f.endsWith('-路面.tsv'))) {
        const [cell, road] = f.replace('-路面.tsv', '').split('-');
        const T = roadTableParts(realCore, road, `docs/sweep/${f}`);
        if (T.error) continue;
        for (const part of T.parts) {
          const G = roadAt(world, realCore, road, part.axis, { along: part.mixed, sunk: true, cell });
          if (G.error) continue;
          for (const r of part.rows) for (let t = Math.min(+r.x从, +r.x到); t <= Math.max(+r.x从, +r.x到); t += 5) {
            const L = G.look(t);
            if (!L) continue;
            const w = L.W[0].r;
            let best = [Infinity];
            for (let j = 0; j + 3 < w.p.length; j += 2) { const c = cp(L.P[0], L.P[1], ...w.p.slice(j, j + 4)); if (c[0] < best[0]) best = c; }
            const l = Math.hypot(best[1], best[2]) || 1, ang = (Math.acos(Math.min(1, Math.abs((-best[2] * L.N[0] + best[1] * L.N[1]) / l))) * 180) / Math.PI;
            if (ang > 30) { skew++; if (where.length < 5) where.push(`${cell}-${road} t${t} ${ang.toFixed(0)}°`); }
          }
        }
      }
      if (skew) bad.push(`路面表取样点的 N 和路法向差过 30°：${skew} 个（${where.join('，')}）`);
    }
    record('road-selftest', bad.length, bad);
  }
  // Every 路面表 passes its lint and its check row by row (R65: the road data is built from them since 第 9 步's second
  // half, so a row going wrong is a regression).
  if (!only || only.includes('road-tables') || only.includes('one-ways')) {
    const { readdirSync } = await import('node:fs');
    const { ROAD_TABLE_RE } = await import('./lib/frontageTable.mjs');
    const { badRowKeys, diffBad } = await import('./lib/sweepGate.mjs');
    const { gradeReport } = await import('./lib/rowGrade.mjs');
    const bad = [], seen = [], ways = [];
    let n = 0, all = 0, freshAll = 0, soft = 0;
    for (const f of readdirSync('docs/sweep')) {
      const m = f.match(ROAD_TABLE_RE);
      if (!m) continue;
      const key = `${m[1]}-${m[2]}-路面`;
      const lint = lintRoadTable(realCore, m[1], m[2]), rep = tableReps.get(key) ?? checkRoadTable(world, realCore, m[1], m[2]);
      // (新口径 T57, as frontage-tables; the one-way rows the map has wrong are their own item, one-ways.)
      gradeReport(rep, true, world, realCore);
      for (const w of rep.oneWays ?? []) ways.push(`${key} 单行 ${w.from}..${w.to} 往${w.dir}：游戏${w.game}`);
      const keys = rep.error ? [] : badRowKeys(rep, true), fresh = rep.error ? [] : diffBad(tablesBase?.tables?.[key]?.bad, keys);
      if (!rep.error) { all += rep.badAll; soft += rep.soft; freshAll += diffBad(tablesBase?.tables?.[key]?.bad, badRowKeys(rep, true, { all: true })).length; }
      if (!rep.error) tablesNow.set(key, { hash: tableSha(f), bad: keys });
      seen.push(`${key}：表检 ${lint.errors.length} 错，核对 ${rep.error ? '读不了' : `对 ${rep.ok}、不对 ${rep.bad}（硬；新坏 ${fresh.length}）、旧口径不对 ${rep.badAll}`}`);
      n += lint.errors.length + (rep.error ? 1 : 0) + fresh.length;
      if (lint.errors.length || rep.error || fresh.length) bad.push(seen[seen.length - 1] + (lint.errors[0] ? `（${lint.errors[0]}）` : fresh.length ? `（${rep.results.filter((x) => !x.ok).map((x) => `第 ${x.line} 行 ${x.problems.map((q) => q.项).join('、')}`).join('；')}）` : ''));
    }
    record('road-tables', n, [`旧口径（有一项不对就算）：不对 ${all} 行，比基线新坏 ${freshAll} 行；只有软项的 ${soft} 行（T57）`, ...(tablesBase ? [] : [`没有 ${TABLES_BASELINE_FILE}：不对行全算新坏，用 --only=frontage-tables,road-tables --update 初始化`]), ...bad, ...seen.filter((x) => !bad.some((b) => b.startsWith(x)))]);
    record('one-ways', ways.length, ways);
  }
}

// ---------- 2b. buildings on the streets ----------

// R5 B28: inside the moat, no building or house reaches more than 0.3 m into a carriageway (or a paved
// street) or 0.5 m into a pavement (scripts/lib/roadStandard.mjs walkOf). Stricter than
// walls-on-carriageways, which only sees what a car's lanes run into. 阊门's base is no building.
if (!only || only.includes('buildings-on-streets')) {
  const world = JSON.parse(readFileSync(DATA_FILE, 'utf8'));
  const inRing = (x, y, r) => { let c = false; for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) if ((r[i + 1] > y) !== (r[j + 1] > y) && x < ((r[j] - r[i]) * (y - r[i + 1])) / (r[j + 1] - r[i + 1]) + r[i]) c = !c; return c; };
  const dist = (px, py, ax, ay, bx, by) => { const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy, t = l ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l)) : 0; return Math.hypot(px - ax - dx * t, py - ay - dy * t); };
  const cells = new Map(), key = (x, y) => `${Math.floor(x / 30)},${Math.floor(y / 30)}`;
  for (const r of world.roads) {
    if ((r.k === 4 && r.s === undefined) || r.u) continue;
    const reach = r.w / 2 + walkOf(r) + 1;
    for (let i = 0; i + 3 < r.p.length; i += 2) {
      const [ax, ay, bx, by] = r.p.slice(i, i + 4);
      for (let gx = Math.floor((Math.min(ax, bx) - reach) / 30); gx <= Math.floor((Math.max(ax, bx) + reach) / 30); gx++)
        for (let gy = Math.floor((Math.min(ay, by) - reach) / 30); gy <= Math.floor((Math.max(ay, by) + reach) / 30); gy++) {
          const k = `${gx},${gy}`;
          if (!cells.has(k)) cells.set(k, []);
          cells.get(k).push([r, ax, ay, bx, by]);
        }
    }
  }
  /** How deep a ring's outline reaches into a carriageway and into a pavement, and which streets. */
  const depth = (p) => {
    const o = { car: 0, pave: 0, carRoad: null, paveRoad: null }, n = p.length / 2;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, L = Math.hypot(p[2 * j] - p[2 * i], p[2 * j + 1] - p[2 * i + 1]), steps = Math.max(1, Math.ceil(L / 0.5));
      for (let k = 0; k < steps; k++) {
        const x = p[2 * i] + ((p[2 * j] - p[2 * i]) * k) / steps, y = p[2 * i + 1] + ((p[2 * j + 1] - p[2 * i + 1]) * k) / steps;
        for (const [r, ax, ay, bx, by] of cells.get(key(x, y)) ?? []) {
          const d = dist(x, y, ax, ay, bx, by), walk = walkOf(r);
          if (r.w / 2 - d > o.car) { o.car = r.w / 2 - d; o.carRoad = r; }
          if (walk && r.w / 2 + walk - d > o.pave) { o.pave = r.w / 2 + walk - d; o.paveRoad = r; }
        }
      }
    }
    return o;
  };
  // (A block bridging a lane, b.lf, stands over it on purpose: ISSUES B103.)
  const rings = world.buildings.filter((b) => !b.lf).map((b) => ({ p: b.p, name: b.n != null ? world.names[b.n] : '' }));
  const f = world.infill;
  for (let i = 0; i + 6 < f.length; i += 7) {
    const [cx, cy, a, hl, hw] = f.slice(i, i + 5), c = Math.cos(a), sn = Math.sin(a), p = [];
    for (const [u, v] of [[-hl, -hw], [hl, -hw], [hl, hw], [-hl, hw]]) p.push(cx + u * c - v * sn, cy + u * sn + v * c);
    rings.push({ p, name: '' });
  }
  const bad = [];
  let n = 0;
  for (const b of rings) {
    if (!inRing(b.p[0], b.p[1], world.boundary)) continue;
    n++;
    const d = depth(b.p);
    const street = (r) => world.names[r.n] ?? '无名路';
    if (d.car > 0.3) bad.push([d.car, `${b.name || '房子'} (${Math.round(b.p[0])},${Math.round(b.p[1])}) 压进 ${street(d.carRoad)} 车道 ${d.car.toFixed(1)} m`]);
    else if (d.pave > 0.5) bad.push([d.pave, `${b.name || '房子'} (${Math.round(b.p[0])},${Math.round(b.p[1])}) 压进 ${street(d.paveRoad)} 人行道 ${d.pave.toFixed(1)} m`]);
  }
  bad.sort((a, b) => b[0] - a[0]);
  record('buildings-on-streets', bad.length, [`城内房子 ${n} 栋`, ...bad.slice(0, 10).map((x) => x[1])]);
}

// ---------- 3. the game in headless Chrome ----------

// (pageIds is declared with the groups at the top: every item not worked out in Node, 审关 11-19.)
if (!only || only.some((id) => pageIds.includes(id))) {
  if (!existsSync(CHROME)) {
    console.error(`找不到 Chrome：${CHROME}（可以用环境变量 CHROME 指定）`);
    process.exit(2);
  }
  const server = await createServer({
    server: { port: 5190, strictPort: false }, logLevel: 'error', clearScreen: false,
    // (MAP=: the game is served that map in place of public/data's.)
    plugins: process.env.MAP ? [{ name: 'check-map', configureServer(sv) { sv.middlewares.use((req, res, next) => { if ((req.url ?? '').split('?')[0].endsWith('/data/suzhou-mini.json')) { res.setHeader('content-type', 'application/json'); res.end(readFileSync(DATA_FILE)); } else next(); }); } }] : [],
  });
  await server.listen();
  const base = server.resolvedUrls.local[0];
  // The browser and its profile go with this run however it ends (T63, T16): launchChrome kills Chrome's whole
  // process group and removes the profile on close, on exit, on ^C or kill, and from a watcher for a kill -9.
  const { profile, close: closeChrome } = launchChrome('suzhou-check-', [
    ...(headed ? [] : ['--headless=new']),
    '--remote-debugging-port=0', '--no-first-run', '--no-default-browser-check',
    // The real GPU: software rendering is slow and speckles the textures (ISSUES T11).
    ...gpuFlags(), '--window-size=1280,720',
    '--js-flags=--expose-gc', 'about:blank',
  ]);
  try {
    let port;
    for (let i = 0; i < 100 && !port; i++) {
      await sleep(100);
      const f = join(profile, 'DevToolsActivePort');
      if (existsSync(f)) port = readFileSync(f, 'utf8').split('\n')[0];
    }
    if (!port) throw new Error('Chrome 没有打开调试端口');
    const { webSocketDebuggerUrl } = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
    const browser = await cdp(webSocketDebuggerUrl);

    const openPage = async (url, phone = false) => {
      const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank' });
      const { sessionId } = await browser.send('Target.attachToTarget', { targetId, flatten: true });
      const send = (m, p) => browser.send(m, p, sessionId);
      const errors = [];
      browser.on((msg) => {
        if (msg.sessionId !== sessionId) return;
        if (msg.method === 'Runtime.exceptionThrown') errors.push(msg.params.exceptionDetails.exception?.description ?? msg.params.exceptionDetails.text);
        if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') errors.push(msg.params.args.map((a) => a.value ?? a.description).join(' '));
      });
      await send('Runtime.enable');
      await send('Page.enable');
      if (phone) {
        await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 3, mobile: true });
        await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
        await send('Emulation.setUserAgentOverride', { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' });
      }
      await send('Page.navigate', { url });
      const evaluate = async (expression) => (await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result.value;
      return { send, evaluate, errors, close: () => browser.send('Target.closeTarget', { targetId }) };
    };

    // The phone notice: a phone gets told up front, with a button to load anyway.
    if (!only || only.includes('phone-notice')) {
      const phone = await openPage(`${base}?lang=zh`, true);
      let text = '';
      for (let i = 0; i < 60 && !text.includes('暂不支持手机'); i++) { await sleep(500); text = (await phone.evaluate('document.body?.innerText ?? ""')) ?? ''; }
      const button = await phone.evaluate('[...document.querySelectorAll("button")].some((b) => b.innerText.includes("仍然尝试载入"))');
      record('phone-notice', text.includes('暂不支持手机') && button ? 0 : 1, [text.includes('暂不支持手机') ? (button ? '提示和按钮都在' : '有提示，没有按钮') : '没有出现提示']);
      await phone.close();
    }

    const want = only ? only.filter((id) => pageIds.includes(id) && !['load-errors', 'phone-notice', 'heap-mb'].includes(id)) : [];
    // (phone-notice alone opens no game page; load-errors or heap-mb alone load the town and run no check, `check=none`:
    // a bare `check` ran them all, 审关 11-19.)
    if (!only || only.some((id) => pageIds.includes(id) && id !== 'phone-notice')) {
    const page = await openPage(`${base}?force&check${want.length ? `=${want.join(',')}` : only ? '=none' : ''}${seeds ? `&seeds=${seeds}` : ''}`);
    const t0 = Date.now();
    let out = null;
    process.stdout.write('游戏载入、跑检查');
    // A hang guard, not a speed gate: under load (other headless Chrome) the page run took >10 min, 12-02; CHECK_PAGE_MIN=25 widens it.
    const pageMin = Number(process.env.CHECK_PAGE_MIN) || 10;
    while (Date.now() - t0 < pageMin * 60 * 1000) {
      await sleep(2000);
      process.stdout.write('.');
      // A busy page can miss one poll. A disconnected browser can never
      // deliver its console events or a trustworthy result (ISSUES T71).
      try {
        out = await page.evaluate('window.__checks ?? null');
      } catch (error) {
        if (!browser.connected) throw error;
        console.warn('[check] 等待页面结果时未收到响应', error.message);
      }
      if (out) break;
    }
    console.log(` ${Math.round((Date.now() - t0) / 1000)} 秒`);
    if (!out) throw new Error(`${pageMin} 分钟内没跑完（机器忙时可设 CHECK_PAGE_MIN=25）`);
    if (out.error) throw new Error(`检查脚本出错：${out.error}`);
    for (const r of out) record(r.id, r.value, r.detail, { time: r.time, cells: r.cells, sub: r.sub });
    const pageTimes = out.filter((r) => r.time != null).sort((a, b) => b.time - a.time);
    if (pageTimes.length) alwaysNotes.push(`页内各项耗时（共 ${pageTimes.reduce((s, r) => s + r.time, 0).toFixed(0)} s，载入不在内）：${pageTimes.slice(0, 15).map((r) => `${r.id} ${r.time.toFixed(1)}`).join('、')}${pageTimes.length > 15 ? ' …' : ''}`);
    if (!only || only.includes('load-errors')) {
      // A walk round town first (ISSUES B169): a material compiles the first time something drawn with it comes into
      // view, and the house details stream in by the camera, so an error that only shows somewhere (an empty detail
      // chunk drawn flat-shaded, the facade shader's vNormal missing) never showed at the spawn. Ten points over the
      // old town and (237,1038), where that one was; at each the player stands, the view turns round once.
      const WALK = [[237.2, 1038.2], [547.5, -97], [543.4, -966.2], [-635.8, 994.6], [-94.9, -208], [-430, -375], [-339.1, -530.5], [-426.8, -1350], [-1008.6, 63.4], [814, -28]];
      for (const [x, y] of WALK) {
        await page.evaluate(`(() => { const g = window.__game; g.player.teleport(${x}, ${y}); return true; })()`);
        for (let k = 0; k < 4; k++) {
          await page.evaluate(`(() => { const g = window.__game, c = g.camera, a = ${k} * Math.PI / 2, h = g.player.position.y + 1.6; g.view.update = () => {}; c.position.set(${x} - Math.cos(a), h, -${y} + Math.sin(a)); c.lookAt(${x} + Math.cos(a) * 40, h - 0.4, -${y} - Math.sin(a) * 40); c.updateMatrixWorld(); g.houseDetails.update(${x}, ${y}, Infinity); g.renderer.render(g.scene, c); return true; })()`);
          await sleep(600);
        }
        // Everything shown here compiled too, in view or not (that empty chunk's bounds sat at the origin, so it only
        // drew looking that way).
        await page.evaluate('(() => { const g = window.__game; g.renderer.compile(g.scene, g.camera); return true; })()');
      }
      // A program's compile log is only read the first time it's used: read them all, so a broken one says so.
      await page.evaluate('(() => { for (const p of window.__game.renderer.info.programs) p.getUniforms(); return true; })()');
      await sleep(500);
      // The pointer-lock refusal only happens in a browser nobody is looking at.
      const errors = page.errors.filter((e) => !/pointer ?lock/i.test(e ?? ''));
      record('load-errors', errors.length, errors.slice(0, 5).map((e) => String(e).split('\n')[0]));
    }
    if (!only || only.includes('heap-mb')) {
      await page.send('HeapProfiler.collectGarbage');
      const heap = await page.evaluate('performance.memory.usedJSHeapSize');
      record('heap-mb', Math.round(heap / 1048576), []);
    }
    await page.close();
    }
    browser.close();
  } finally {
    await closeChrome();
    await server.close();
  }
}

// ---------- 4. against the baseline ----------

const baseline = existsSync(BASELINE) ? JSON.parse(readFileSync(BASELINE, 'utf8')) : {};
if (only) {
  const missing = only.filter((id) => !results.has(id));
  if (missing.length) alwaysNotes.push(`要跑却没出数的项（这种跑法跑不了，如 T56 的 bus-riders、traffic-knocks 不能单跑）：${missing.join('、')}`);
}
/** Items a full run has twice failed and a run alone passed (ISSUES T70): run again alone before they count. */
const ALONE_AGAIN = ['rider-tumble', 'rain-details'];
let failed = 0;
const rows = [];
for (const [id, [name, refs, phase, info]] of Object.entries(CHECKS)) {
  if (!results.has(id)) continue;
  const { value, detail, fail } = results.get(id);
  const max = baseline[id]?.max ?? 0;
  let status;
  if (Number.isNaN(value) || value === null) status = '出错';
  else if (info) status = '记录';
  else if (fail) status = '变差';
  else if (value > max) status = '变差';
  else if (value < max) status = '变好';
  else status = '通过';
  if (status === '出错' || status === '变差') failed++;
  rows.push({ id, name, refs, phase, value, max: info ? '—' : max, status, detail });
}
const pad = (s, n) => { s = String(s); const w = [...s].reduce((a, c) => a + (c.charCodeAt(0) > 0x2e80 ? 2 : 1), 0); return s + ' '.repeat(Math.max(0, n - w)); };
console.log('');
console.log(`${pad('阶段', 5)}${pad('检查项', 44)}${pad('结果', 8)}${pad('基线', 8)}状态`);
for (const r of rows.sort((a, b) => a.phase - b.phase)) {
  console.log(`${pad(r.phase, 5)}${pad(r.name, 44)}${pad(r.value, 8)}${pad(r.max, 8)}${r.status}`);
  if (detailAll || (r.status !== '通过' && r.status !== '记录')) for (const d of detailAll ? r.detail : r.detail.slice(0, 6)) console.log(`${' '.repeat(7)}${d}`);
  // (The simulation's three noisiest items: every 10 m cell, per seed, whatever the status; 审关 11-19.)
  const cells = results.get(r.id).cells;
  if (BY_PLACE.includes(r.id) && cells) {
    const list = Object.entries(cells).sort((a, b) => b[1].reduce((s, v) => s + v, 0) - a[1].reduce((s, v) => s + v, 0)).map(([k, c]) => `(${k}) ${c.join('/')}`);
    if (!detailAll && (r.status === '记录' || r.status === '通过')) for (const d of r.detail.slice(1, 2)) console.log(`${' '.repeat(7)}${d}`);
    console.log(`${' '.repeat(7)}10 m 格 ${list.length} 个（各种子）：`);
    for (let i = 0; i < list.length; i += 8) console.log(`${' '.repeat(9)}${list.slice(i, i + 8).join('  ')}`);
    for (const [q, part] of Object.entries(results.get(r.id).sub ?? {})) {
      const top = Object.entries(part.cells).sort((a, b) => b[1].reduce((s, v) => s + v, 0) - a[1].reduce((s, v) => s + v, 0)).map(([k, c]) => `(${k}) ${c.join('/')}`);
      console.log(`${' '.repeat(7)}（只打印）${q} ${part.value}，10 m 格 ${top.length} 个，最多的：${top.slice(0, 8).join('  ')}`);
    }
  }
}
if (alwaysNotes.length) { console.log(''); for (const l of alwaysNotes) console.log(l); }
console.log('');
console.log('还要人看的：');
for (const [name, refs, how] of MANUAL) console.log(`  ${name}（${refs}）：${how}`);
console.log('');

if (jsonOut) {
  // (--json: for --diff, and for comparing runs by hand; 审关 11-19.)
  const data = createHash('sha1').update(readFileSync(DATA_FILE)).digest('hex');
  writeFileSync(jsonOut, `${JSON.stringify({ at: new Date().toISOString(), argv: args, seeds: (seeds ?? '1,2,3,4').split(',').map(Number), only: only ?? null, data, results: Object.fromEntries(rows.map((r) => [r.id, { value: r.value, max: r.max, status: r.status, time: results.get(r.id).time, detail: r.detail, ...(results.get(r.id).cells ? { cells: results.get(r.id).cells } : {}), ...(results.get(r.id).sub ? { sub: results.get(r.id).sub } : {}) }])) })}\n`);
  console.log(`结果写进 ${jsonOut}`);
}
if (update) {
  const next = { ...baseline };
  for (const r of rows) if (CHECKS[r.id][3] !== 'info' && !Number.isNaN(r.value)) next[r.id] = { max: r.value, since: new Date().toLocaleDateString('sv') };
  writeFileSync(BASELINE, `${JSON.stringify(next, null, 2)}\n`);
  if (tablesNow.size) {
    const tables = { ...(tablesBase?.tables ?? {}) };
    for (const [k, v] of tablesNow) tables[k] = v;
    writeFileSync(TABLES_BASELINE_FILE, `${JSON.stringify({ at: new Date().toISOString(), build: JSON.parse(readFileSync(DATA_FILE, 'utf8')).meta?.build?.warpKey ?? null, tables: Object.fromEntries(Object.entries(tables).sort(([a], [b]) => a.localeCompare(b))) }, null, 1)}\n`);
    console.log(`不对行清单已更新：${TABLES_BASELINE_FILE}（${tablesNow.size} 张表）`);
  }
  console.log(`基线已更新：${BASELINE}`);
} else if (failed && !onlyArg && !seeds && rows.filter((r) => r.status === '出错' || r.status === '变差').every((r) => ALONE_AGAIN.includes(r.id))
  && spawnSync(process.execPath, [process.argv[1], '--quick', `--only=${rows.filter((r) => r.status === '变差' || r.status === '出错').map((r) => r.id).join(',')}`], { stdio: 'inherit' }).status === 0) {
  // (Two items that come out 1 in a full run and 0 alone, twice running: run again alone before they fail the run.
  // Only when nothing else failed; the first result stays printed above. The user, 11-28, ISSUES T70.)
  console.log(`全部不比基线差（${failed} 项在全套里变差、单独重跑通过：${ALONE_AGAIN.filter((id) => rows.some((r) => r.id === id && r.status !== '通过' && r.status !== '变好' && r.status !== '记录')).join('、')}，T70）。`);
} else if (failed) {
  console.log(`${failed} 项变差或出错。变差的要么修好，要么查明原因后用 --update 改基线，并在 ISSUES 里写明。`);
  if (rows.some((r) => r.status === '变差' && SIM.includes(r.id))) console.log('车流人流几项：拿改动前后的数据各跑一遍同样的种子和 --only（如 --seeds=1,…,12 --json=…），用 --diff 按格比；只有新冒出、两个种子以上都有的格，或总数超出 2√(新+旧)，才算信号（审关 11-19，不再看「几组都高」）。');
  process.exit(1);
} else console.log('全部不比基线差。');
