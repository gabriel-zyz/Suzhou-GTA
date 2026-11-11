# 地上苏E：开发须知

- 和用户用简体中文交流。
- 只在用户要求时才提交或推送。

## 原则

- **一切场景以现实生活为基础。** 街道、建筑、车辆、人物、绿化都照真实的苏州来做。不确定现实中长什么样，就去查百度全景，不要凭想象编。查法见 docs/ISSUES.md 的 T9。
- **规范管不住全景。** 道路规范、美术设计稿、店面规范都以百度全景为准：全景和规范对不上，照全景做；全景里有、规范里没写的东西，照样做进游戏，做完把它补进对应的规范。不要因为「规范里没有」就不做或留进待办。
- **任何物件的移动都要符合物理规律。** 车、人、动物、被撞飞的东西都要有质量、惯性、动量、重力和摩擦。不能瞬间停下或瞬间转向，碰撞时要交换动量，飞起来的东西要落地。

## 进度记录

- 开工前先读 [docs/PROGRESS.md](docs/PROGRESS.md)，看当前状态和下一步。
- 每次任务做完，都在 docs/PROGRESS.md 更新「当前状态」，并在「记录」最上面加一条：做了什么、停在哪、下一步。要简洁，细节写进 ISSUES。

## 开发阶段

- 按 [docs/ROADMAP.md](docs/ROADMAP.md) 一个阶段一个阶段做：当前阶段没验收不碰下一阶段，已锁住的阶段要改先问用户。只开发缩小版地图。

## 规范

- 改路面、人行道、标线、沿街房子退后之前，先看 [docs/road-standard.md](docs/road-standard.md)。
- 每条路属于哪一类由 `scripts/lib/roadStandard.mjs` 决定（道路数据的 `s`）。归错了就改那里的名单，不要在渲染代码里单独处理某条路。
- 改画面（材质、贴图、灯光、人物、车辆、树和绿化、新道具）之前，先看美术设计稿 [docs/art-style.html](docs/art-style.html)（`npm run dev` 后打开 `/docs/art-style.html`）和 docs/ISSUES.md 的 B19。全游戏照圣安地列斯的画法：模型面数低，明暗、脏旧、褶皱画在贴图上；材质用 Lambert（只有车漆带高光）；颜色沿用现有色值，只往上加颗粒和明暗。各步的做法见 ISSUES 的 B20、B21、G6、P6、V6。
- 各层路面画出来的高度统一放在 `src/world/surfaceLevels.ts`。新加的面要画在哪一层就从这里取，人和车站的高度（`Terrain.heightAt`）跟着走，否则脚和车轮会陷进去或悬空（ISSUES R18）。

## 问题记录

- **能当场修的当场修，不要记进待办了事。** 在当前阶段范围内、不用等用户决定、不缺实景资料的问题，当场修完再收尾，包括做功能时剩下的零碎、检查脚本本身的毛病、顺手发现的 bug。只有这四类才进 ISSUES「待办」：① 按 ROADMAP 属于以后阶段的；② 要等用户决定或给位置的；③ 缺全景、照片等实景资料、做了就得凭想象的；④ 在城外，或会和另一个会话改的文件撞车的。进待办的条目写明属于哪一类。
- 动手修改之前，先看 [docs/ISSUES.md](docs/ISSUES.md) 里同一块的旧条目和「开发环境与工具的坑」，免得重复踩坑。
- 每修完一个问题，在 docs/ISSUES.md 对应分类下加一条，写清现象、原因、修法（文件和函数）、怎么检查有没有复发。用户提出的修复和优化建议、开发中自己发现的问题，都要记。
- 旧问题复发时，在原条目下加一行「复发」，并把它加进回归检查清单。先问是哪条不变量（`scripts/invariants.mjs`）漏了它，补不变量，不补只管这一个症状的检查。
- 用户指出一处问题时，要全城扫一遍同类情况，并把扫描结果写进条目。
- 大改动之后、部署之前，按 docs/ISSUES.md 的回归检查清单过一遍，再更新「上次结果」一列。

## 规矩和谁来管

光写在文档里的规矩，agent 跳过了也不会有任何报错。下面这些规矩都有脚本拦着；被用户纠正过两次的错，也照这样补一道检查，再加进表里。

| 规矩 | 谁来拦 |
|---|---|
| 扫街每条有名的街先由只看全景的子代理记现实表和路面表，照表盖到 `frontage-check` 全过；盖完由没参与改的子代理抽样看 20 个镜头找画法毛病；两人盲判的抽查一圈做一次，不拿重判当回归检查 | `grid-sweep.mjs <格> gate`、`<格> final`，`npm run check` 的 `sweep-gate`（T31、T32、T42、T43） |
| 扫街条目不写「没做」，进待办的每条标 ①–④ 类 | `npm run check` 的 `sweep-gate`（T31） |
| 车行道上没东西、人行道不压车道、一点一种路面；几何项不许有非零基线，修不了的按位置进 `scripts/known-spots.json` 写原因 | `npm run check` 的 `invariants`，`build-mini` 结尾也跑（T34） |
| 楼和门面的随机样子按位置摇，删一栋楼别处不变 | `npm run check` 的 `dice-by-position`（B134） |
| 现实表交之前表检零错；照表盖完逐行核对全对，核对本身能报错；拍图一次一个 | `frontage-lint.mjs`，`build-mini` 结尾的核对，`npm run check` 的 `frontage-tables`、`frontage-selftest`，拍图锁（T35） |
| 抽查判决按楼、路、设施三类分开记，各带数据哈希，哪一类的数据变了哪一类过期；过期不拦过关，圈末重判过期的类 | `sweep-verdicts.mjs 合判`、`待判`，`grid-sweep.mjs <格> final`（T42） |
| 抽查判出的毛病改了游戏，要写明以后哪条脚本规则管它复发，没有就先补规则 | `sweep-verdicts.mjs 处理`（「游戏改了」不写「核对：」不收），`grid-sweep.mjs <格> gate`（T42） |

## 常用命令

- 类型检查和打包：`npx tsc --noEmit`、`npm run build`
- 回归检查：`npm run check`（每次提交前跑；Claude Code 里要在沙箱外跑，见 ISSUES T12）
- 改了 `scripts/` 之后重新生成数据：`node scripts/build-world.mjs`，然后 `node scripts/build-mini.mjs`。生成的 `public/data/*.json` 要一起提交。
- 重新烤了人物贴图（`bake-avatars.mjs`）之后再跑 `node scripts/bake-ktx2.mjs`（编码器放 `data/cache/basis`，下载命令见 `scripts/lib/basisEncoder.mjs`；ISSUES F20）。
