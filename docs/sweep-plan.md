# 验证和扫街流程改进：任务单（2026-11-08 定，待实施）

给接手的 agent 看的。开工前先读 CLAUDE.md、docs/PROGRESS.md、docs/sweep.md，再读这里。按「任务顺序」一节一项一项做，每项做完在 PROGRESS.md 记一条、ISSUES.md 加条目，然后把这里对应的项打勾。全部做完后把定下的规矩并进 docs/sweep.md「扫一格的步骤」和 CLAUDE.md「规矩和谁来管」，删掉本文。

## 一、问题是什么

用户的反馈：检查跑了很久，低级错误还是反复出现，比如路面上突然一块和周边不一样的贴层、人行道伸到马路上、物件放在路中间挡路。用户不要求街景和全景一模一样，大致一致即可，但地标要精细；验证不能跑很久。

11-08 对着 `scripts/check.mjs`、`src/dev/checks.ts`、`scripts/check-baseline.json` 和 ISSUES 核出的五个原因：

1. **检查查的是数据，错出在画面。** 83 项检查里除 `surface-scan` 全是算坐标。数据对画面错在本项目出过：路口补底 `carryJoints` 从没生效（R42 复发）、全城电线合并网格时被并掉。唯一看画面的 `surface-scan.mjs`（T19）要 3 分钟、不在 `npm run check` 里，10-12 之后没再跑过。
2. **一个症状一条检查。** 每条检查都是出过一次事才加的。人行道压沥青车道没有检查（只有 `pavements-on-paving` 查压铺装街）；物件挡路的 `fixtures-on-carriageways` 只认 `SWEEP_FINDS` 和街道设施两个名单，而 `build-mini.mjs` 一万多行里有 67 处手工名单，每个都是一条把东西放进路里的路径。
3. **基线不为零，只比数量不比位置。** 15 项基线非零（车道上有房子 7、人行道压铺装 5、铺装缺口 7、斑马线歪 4、对向车道重叠 9 m、车被挡停 61 等）。旧的一处修好、新的一处冒出来，数字不变，检查全绿。
4. **检查跑在提交前，错产生在生成时。** 几何检查其实只需要 `suzhou-mini.json`，Node 里一秒能算，却放在要开无头 Chrome 的 `checks.ts` 里，子代理只在收尾跑一次，变差了先归噪声。
5. **随机骰子按楼的序号摇（怀疑，要验证）。** `src/world/buildings.ts` 的 `rand(b.i, k)` 决定屋顶坡平、白墙、卷帘等；扫街删一栋楼，后面所有楼序号前移、骰子全换。能解释验收过的街过几天「突然」变样。

扫街本身的瓶颈（11-07 实测）：生成数据 2 分 08 秒，`frontage-check` 一条街 0.4 秒，拍一格游戏图 5–8 分钟；B3 结论表 248 行里验收「不对」195 行，说明列中位 330 字、最长 2058 字，叠了最多 7 轮旧判断；`grid-sweep B3 gate` 的 204 条里 196 条是旧抽查没写「处理：」。慢在每改一次都拍图、几条街的特例挤在 `build-mini.mjs` 一个文件里、结论表叠着历史。

## 二、解决的形状：三层

- **硬规矩层**：不变量而不是症状，零容忍，按位置白名单，生成数据那一刻用 Node 算完。
- **画面层**：俯视像素核对，把画出来的面和数据里该画的面逐像素比，只跑数据变过的块。
- **像不像层**：只抽样、只看近处、照现实表三选一；精细度预算只给地标。

## 三、已定的决定（用户 11-08）

1. B3 旧抽查结论作废：验收列和说明里的「验收：」段落归档到 `data/cache/sweep/B3/verdicts-old.tsv`，只留初看，按新规则重抽。不逐条写「处理：」。
2. 设施进表只管新扫的街；桃花坞大街已写进 `SWEEP_FINDS` 代码的留着。
3. 先做工具，B3 当试车，不用手动版规则硬推。
4. 窄巷换算只改 8 m 以下的街（现实点离街中线的距离按半宽加 5 m，大街仍 14 m），先在前新街试。桃花坞大街 75 行全过不能被弄坏。
5. 这轮抽查三选一只覆盖楼 1–楼 5；路 1、路 2、设施等路面表做完再改。
6. 旧格不重扫：硬错误靠不变量全城抓；像不像重拍对照图后每格盲抽 20 镜头打分，分低的再按新流程记表；43 条旧留项顺着抽样清，基线只许降。
7. 工具先于 B3，B3 先于旧格。
8. CLAUDE.md 的规矩改一条：复发的问题先问哪条不变量漏了它，补不变量，不补症状检查；几何项不许有非零基线。

## 四、任务顺序

每项写明：做什么、改哪里、怎么算做完、怎么检查。「子代理」指派给只做这一件事的新子代理，做完就结束，不续用；简报只给它这一节加它要读的文件。

### 第 1 步 验证骰子（约 20 分钟）

- 做什么：`node scripts/build-mini.mjs` 生成一次，把 `public/data/suzhou-mini.json` 存副本；在 `build-mini.mjs` 里临时把任意一栋城内普通楼标成 `gone`（或删掉一条 `GAP_FILLS`），再生成一次；用一个小脚本按位置（楼轮廓中心取整）配对两份数据的楼，比对 `frontage-check.mjs` 的 `looks()` 算出的屋顶、墙、卷帘，统计变了多少栋、离被删的楼多远。
- 做完：有数字。变了的楼不止删除点附近 → 怀疑成立。
- 成立就改：`src/world/buildings.ts` 和所有 `rand(index, k)` 的地方改成按位置哈希（楼中心坐标取 0.5 m），`frontage-check.mjs` 的 `rand` 同步改；重跑 `node scripts/frontage-check.mjs B3 桃花坞大街` 仍 75/75；ISSUES 加条目，回归清单加「删一栋楼别处的楼不变」。
- 不成立：记进 ISSUES，第 2 步照做。

### 第 2 步 不变量脚本和位置白名单（约 1 天）

- 新 `scripts/invariants.mjs`：只读 `public/data/suzhou-mini.json`（和 `src/world/load.ts` 展开小屋的方式一致，参考 `frontage-check.mjs` 开头），Node 里跑，目标几秒。查：
  1. 车行道多边形（路宽 `r.w`，按 `roadStandard.mjs` 的 `walkOf`/`frontOf` 算人行道）里，除了路面和标线，没有任何东西：楼、小屋、`finds`、树、非沥青广场、小区门、电线杆、停着的车、单车桩、桥栏杆、花箱。所有放东西的列表合成一个集合查，不按来源分。
  2. 人行道段（`pavements` 的 pieces）不跨进任何车道。
  3. 每个点只有一种面：广场、巷子铺砖、路口补底、车道、步行街铺装两两不重叠（接缝 0.3 m 内不算）。
  4. 人行道上的东西留得出 0.6 m（把 `checks.ts` 的 `fixtures-block-pavements` 搬过来）。
  5. 现有 `checks.ts` 里只靠坐标就能算的几何项都搬过来（`buildings-on-streets`、`walls-on-carriageways`、`trees-on-carriageways`、`bridge-rails`、`planter-rails`、`median-rails`、`lamps-in-streets`、`balls-on-carriageways`、`archway-posts`、`shelters-on-carriageways`、`furniture-on-carriageways`、`fixtures-on-carriageways`、`pavements-on-paving`、`paving-gaps`、`zebra-square`、`carriageway-overlap`、`carriageway-wiggle`）；`checks.ts` 只留要渲染器和物理的。搬一项核一项：新旧两边在当前数据上报的位置要一致。
- 输出：每处一行，带坐标、类别、是什么压了什么。
- 位置白名单 `scripts/known-spots.json`：一处一条，坐标（取整到 1 m）、类别、原因、ISSUES 号。不在名单里的任何一处都算失败。几何项不再用数字基线：`check-baseline.json` 里这些项删掉。
- 接进 `build-mini.mjs` 结尾自动跑并打印汇总；`check.mjs` 加一项 `invariants`，为 0 才过。
- 第一次对现有数据跑：把全城现状列出来给用户看，能修的当场修（照 CLAUDE.md「能当场修的当场修」），修不了的进白名单写明原因。15 项非零基线按这个清。
- 做完：`node scripts/invariants.mjs` 0 处新问题；`npm run check` 全过；`build-mini` 日志末尾有「不变量：0 处」。
- ISSUES 加条目，CLAUDE.md「规矩和谁来管」加一行（第三节第 8 条）。

### 第 3 步 B3 的 8 张现实表（可和第 1、2 步并行，子代理）

- 8 条街各派一个只看全景、不看游戏不看代码的子代理：桃花桥路、韩衙庄、中街路、大营弄、宝城桥街、廖家巷、前新街、阊门西街。格式见 `scripts/lib/frontageTable.mjs` 文件头，做法见 docs/sweep.md 第 3 步，样本 `docs/sweep/B3-桃花坞大街.tsv`。
- 阊门西街只有 2014–15 的全景：表头写「最新全景 2014–15」，只写一行，类填「无资料」（第 4 步会让脚本认这个类）。
- 表先放着不盖，等第 4 步的表检就位再过。
- 做完：8 个文件在 `docs/sweep/`。

### 第 4 步 扫街第一批工具（约半天）

1. **表检** `scripts/frontage-lint.mjs <格> <路>`：每侧连续、不重叠、不留空档；侧和街走向对得上；坐标在格内；类、墙、沿街、屋顶取值合法；依据非空带年月；每行映到缩小版后的长度（不到 2.5 m 提示开不了店）；楼行会不会压路或撞地标、civic 楼（粗判即可，准的交给核对）；新增类「无资料」，`readFrontageTable` 的 `KINDS` 加上，`frontage-check` 和 `build-mini` 对它跳过，`sweepGate` 认有这类行的表为有表。
2. **生成完自动核对**：`frontage-check.mjs` 的判定抽成 `scripts/lib/frontageCheck.mjs`（导出 `checkTable(mini, core, cell, road)`），`build-mini` 写完 json 后对每张表打印「对 x 行、不对 y 行」和明细；命令行脚本保留。
3. **核对能失败的自测**：`check.mjs` 加一项，把桃花坞大街的表复制到临时文件，改一行层数、改一行屋顶、删一行，分别跑核对，三次都要报出对应的「不对」。
4. **抽查带表看** `grid-sweep.mjs <格> rows`：按 `points.json` 每点的现实坐标和朝向，算出每个方向镜头近 30 m 内左右两侧对应的表行（侧和 x 范围），写进结论表新列「表行」（`sweepGate.mjs` 的 `HEAD` 加列，`readTable` 兼容没有这列的旧表）。
5. **判决带数据哈希**：抽查片段 tsv 每行多两列：`suzhou-mini.json` 的 sha1 前 8 位、截图时间；`sweep-verdicts.mjs` 合并时写进结论表；`gateCell` 逐行比，哈希和当前数据不同的判决算失效。原来整格一个「游戏拍于」的检查保留。
6. **拍图互斥和清场**：锁文件 `data/cache/sweep/.shooting`（写 pid，第二个拍图进程按 pid 等，`kill -0`，最多等 20 分钟）；`grid-sweep.mjs <格> doctor`：按 pid 文件清残留 `suzhou-shot-*` 和无头 Chrome（不用 `pkill -f`）、找 `until (grep|! pgrep)` 空转循环（T33）、确认拍图起的 vite 关了 HMR；`game`/`both` 开拍前自动跑 doctor；Chrome 用 `detached: true` 放进独立进程组，退出钩子杀整组。
7. **简报和交接**：`docs/sweep/roles/记现实表.md`、`改到核对过.md`、`抽查.md` 三份，每份只写这个角色要读的文件、做什么、交付物、禁止事项（抽查：只拿对照图加表行，不看旧说明列；判「不对」必须写项号和表行号；「全对」是合法结论）。`gateCell` 顺带生成 `data/cache/sweep/<格>/state.md`：哪条街有表、表检几错、核对对几行、拍于何时、抽查进度、空白镜头。
8. **B3 旧结论归档**：小脚本把 `docs/sweep/B3.tsv` 的验收列清空、说明里「验收：」及之后的段落移到 `data/cache/sweep/B3/verdicts-old.tsv`，初看保留。
- 做完：以上命令各自能跑；`npm run check` 新项全过；ISSUES 加条目（可以合一条）。

### 第 5 步 用 B3 试车（约 2.5 小时，记录实际用时）

1. 8 张表过表检（记表的子代理自己跑到零错再交）。
2. `node scripts/build-mini.mjs` 一次，看日志末尾的不变量和九张表的核对。
3. 没过的交一个子代理统一改，只跑「生成 + 核对」，不拍图；改 `build-mini` 只许改通用逻辑，不许为一条街写特殊代码，不许改表去凑。
4. 全过后 `grid-sweep.mjs B3 game`、`rows`，再派两个抽查子代理各抽三分之一镜头，盲判，片段 tsv 合并；只处理两人都判「不对」的行，三选一：表错（回看全景改表，记 decisions）、核对漏判（补核对规则）、核过无误。
5. `grid-sweep.mjs B3 gate` 过，`npm run check` 过，`empty-frontage.mjs --sheets B3`，`grid-sweep.mjs B3 ground`。
6. 写 ISSUES、PROGRESS、sweep.md 进度表；对照估时（记 8 张表 40 分、表检 10 分、生成核对 3 分、改 20–30 分、拍图 8 分、抽查 20 分、处理 30 分、记录 15 分）写实际数。

### 第 6 步 俯视像素核对（约 1 天）

- 新 `scripts/surface-diff.mjs`，复用 `surface-scan.mjs` 的俯视渲染（正交、2 m 裁剪、藏车人树牌）。每 200 m 一块：把画出来的像素按颜色归类（沥青、砖、石板、步行街铺装、人行道、绿化带、水、裸地），和数据里该画的面（路、广场、铺装、人行道、绿化带、水）逐像素比；不一致的连成片，一片超过阈值（先定 2 m²）就报，带坐标和「画的是什么、该是什么」。
- 只跑数据变过的块：按块把 `suzhou-mini.json` 里落在块内的内容算哈希存 `data/cache/surface-diff/hashes.json`，没变的块跳过。一格扫街几秒，全城约 3 分钟。
- 接进 `npm run check`（全城）和 `grid-sweep.mjs <格> gate`（只这一格的块）。
- 第一次全城跑，现状给用户看，能修的修，修不了的进白名单。
- 做完：`node scripts/surface-diff.mjs` 0 片新问题；ISSUES 加条目，回归清单「路面不露地」那行换成这个。

### 第 7 步 扫街第二批工具

1. 设施进表：`KINDS` 新增 电线杆、路灯、指路牌、信号灯、公交站、自行车桩、岗亭、消防栓、桩、配电箱；一行一处，x从 = x到 为点；`build-mini` 从表生成 `SWEEP_FINDS` 条目，`frontageCheck` 查有无。只管新扫的街。
2. 窄巷换算：`frontageTable.mjs` 的 `OFF` 改成按街宽（8 m 以下：半宽 + 5 m），先在前新街试，`frontage-check B3 桃花坞大街` 仍 75/75。
3. 全景年份：表头「年份: 2022」，`grid-sweep both` 读它当 `YEAR` 默认；行里可写「年 2020」，抽查用同年的图。
4. 全城性毛病汇总：`sweep-verdicts.mjs show` 加「按项号汇总」，某项在 40% 以上镜头判不对就报「疑是全城画法」；处理时先在两条街复现，改完两条街都重拍验收。
5. 对照图按点名命名（`对照-桃花坞大街-01+02.jpg`），`ONLY=` 不再覆盖编号。
6. 每格一张 `data/cache/sweep/<格>/decisions.tsv`（时间、阶段、决定、理由、证据、结果），只追加；表改了、游戏改了、核过无误各记一行；结论表说明列只放当前判决。

### 第 8 步 旧格补课（B3 试车之后）

- 顺序按圈从 D5、E5 往外。每格：`grid-sweep.mjs <格> game` 重拍（视角已修）、`rows`，盲抽 20 镜头两人判，得分写进 sweep.md 进度表备注「旧法扫、抽样 x/20」。
- 分低（先定两人都判对不到 12/20）的格按新流程记表、照表盖。
- 该格条目里写了「没做」的旧留项（`sweep-gate` 基线 43 条）顺手处理：当场修或标 ①–④，基线只许降。

### 第 9 步 路面表（第三批）

- `docs/sweep/<格>-<路>-路面.tsv`：x从、x到、车道数、中线、机非分隔、停车格、黄网格、路面材料、铺法、行道树、路灯型。先做到能记、能核，再做能盖。做完后抽查的路 1、路 2、设施三项也改三选一。

## 五、估时

| 步 | 估时 |
|---|---|
| 1 验证骰子 | 20 分钟（成立则改种子再加 1–2 小时） |
| 2 不变量和白名单 | 1 天 |
| 3 B3 现实表 | 并行，40 分钟墙上时间 |
| 4 扫街第一批工具 | 半天 |
| 5 B3 试车 | 2.5 小时 |
| 6 俯视像素核对 | 1 天 |
| 7 第二批工具 | 半天 |
| 8 旧格补课 | 18 格约 9 小时重拍加抽样，另加分低格的重做 |
| 9 路面表 | 待定 |

## 六、谁来拦

每步做完把规矩加进 CLAUDE.md「规矩和谁来管」的表：不变量 0 处新问题（`invariants`）、像素核对 0 片新问题（`surface-diff`）、表检零错、核对能失败的自测、判决哈希、`state.md`、拍图锁，都挂到 `npm run check` 下。
