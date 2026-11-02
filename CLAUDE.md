# 地上苏E：开发须知

- 和用户用简体中文交流。
- 只在用户要求时才提交或推送。

## 原则

- **一切场景以现实生活为基础。** 街道、建筑、车辆、人物、绿化都照真实的苏州来做。不确定现实中长什么样，就去查百度全景，不要凭想象编。查法见 docs/ISSUES.md 的 T9。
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

- 动手修改之前，先看 [docs/ISSUES.md](docs/ISSUES.md) 里同一块的旧条目和「开发环境与工具的坑」，免得重复踩坑。
- 每修完一个问题，在 docs/ISSUES.md 对应分类下加一条，写清现象、原因、修法（文件和函数）、怎么检查有没有复发。用户提出的修复和优化建议、开发中自己发现的问题，都要记。
- 旧问题复发时，在原条目下加一行「复发」，并把它加进回归检查清单。
- 用户指出一处问题时，要全城扫一遍同类情况，并把扫描结果写进条目。
- 大改动之后、部署之前，按 docs/ISSUES.md 的回归检查清单过一遍，再更新「上次结果」一列。

## 常用命令

- 类型检查和打包：`npx tsc --noEmit`、`npm run build`
- 回归检查：`npm run check`（每次提交前跑；Claude Code 里要在沙箱外跑，见 ISSUES T12）
- 改了 `scripts/` 之后重新生成数据：`node scripts/build-world.mjs`，然后 `node scripts/build-mini.mjs`。生成的 `public/data/*.json` 要一起提交。
- 重新烤了人物贴图（`bake-avatars.mjs`）之后再跑 `node scripts/bake-ktx2.mjs`（编码器放 `data/cache/basis`，下载命令见 `scripts/lib/basisEncoder.mjs`；ISSUES F20）。
