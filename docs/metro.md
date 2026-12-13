# 古城地铁试玩

按 M 找绿色 M，第三人称步行走入带站名牌的入口。WASD 或方向键移动，Shift 加快，鼠标转向。V 换跟随距离，滚轮缩放，按住 C 回望。进站后同一套操作继续生效，窄门、低梁和车厢会限制镜头距离。沿楼梯到站厅，找线路号和站台牌，穿过闸机，沿通道越过一条轨道，再走站台正中的楼梯下到岛式站台。站台两侧各停一个方向的列车，靠右行驶，屏蔽门上方的牌子写着开往哪个终点；要坐另一个方向就走到站台另一侧。开往城外的那一侧列车照常进出站，但不能上车。等两层门打开后，从黄色箭头处走上车。车厢里走到长凳边，空位按 F 坐下，再按 F 起身；有人坐着的位子坐不了。下车时走过屏蔽门，沿黄色出口牌走楼梯或搭上行扶梯到站厅，再走向街面。换乘要经站厅到对面线路。Esc 暂停。到古城最后一站时，列车开门等候玩家完全走出车门。方向牌写全线终点，实际可乘范围如下。

| 线路 | 城内可乘区间 |
| --- | --- |
| 1 | 养育巷 ↔ 乐桥 ↔ 临顿路 ↔ 相门 |
| 4 | 苏州火车站 ↔ 北寺塔 ↔ 察院场 ↔ 乐桥 ↔ 三元坊 ↔ 南门 |
| 5 | 南门 ↔ 南园北路 |
| 6 | 拙政园苏博 ↔ 悬桥巷 ↔ 临顿路 ↔ 望星桥苏大 |

从街面到车厢一直使用左下角的小地图、时钟、地点名和黄色地点标签。站名、出口、线路和方向在原来的地点栏显示，下一站、换乘和下车提醒沿用街上居中的按键提示。按 H 显示当前位置能用的操作。小地图在地面入口按实际落点定位，在站厅内向线路图的站点中心平滑过渡，行车时沿两站中心之间的连线移动。

## 从地铁走进苏州站

在北寺塔乘 4 号线往龙道浜方向，到苏州火车站下车。由月台上到站厅，走 4 号口，上楼穿过铁路到达厅，再上一层进入南站房。朝高架候车厅方向有楼梯和双向扶梯。穿过候车厅可以到北站房。朝南广场方向走过自动门，可以步行到游船码头，坐船回平门。

在南站房，3 号口和 4 号口都通往地铁。3 号口在到达厅往地铁站厅处单向通行。北到达厅的 1a、2a 对应北站房的 1b、2b。2 号线站台可步行参观，两侧下一站都在地图外，未开放乘车。不能进入铁路列车、站台或北广场外的街区。检票屏、时钟随游戏时间变化，车次和商铺为游戏内容。

按 M 打开地图。铁路站房与古城之间的路线优先使用地铁。船运行期间，南广场与古城之间仍优先引导乘船。在地铁内选目的地可以查看线路、换乘站和建议出口。例如，从苏州火车站去南园北路，先乘 4 号线，在南门站换乘 5 号线。右键可清除路线。到达边界站后须先走出车门，列车才会关门离开。

站房立面、天窗、斜撑、檐下格栅、站名牌和候车厅按[苏州站资料](https://zh.wikipedia.org/wiki/苏州站)、[南广场照片](https://news.2500sz.com/doc/2024/03/25/1072040.shtml)和[站房实景](https://www.shanghainavi.com/special/5056861)近似建模。旅客流线参考[苏州市政府出行指南](https://www.suzhou.gov.cn/szsrmzf/mszx/202604/568a4eac0636443c968cfc195b9a3e29.shtml)、[到达厅地面导向](https://www.suzhou.gov.cn/szsrmzf/szyw/202505/3c0550e5aa894f04b1c04b17b5674b63.shtml)和[地铁站层级及出入口](https://zh.wikipedia.org/wiki/苏州火车站_%28地铁%29)。进站口、地铁接驳位置、楼层标高、检票口、座位与设备排列均待实测。实际旅行请以现场指示为准。

## 出入口资料

[高德苏州地铁](https://amap.com/ssr/subway/suzhou-3205)核对站序和方向。[地铁通苏州车站](https://www.metroman.cn/cities/suzhou/stations)各站周边图用于核对编号和估计相对位置。地图节点 © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright)，ODbL 1.0。src/metro/exits.json 每项依次为缩小版东向米、北向米、OSM 节点编号。编号为 0 表示按站中心和街区图估位。坐标从 WGS84 以 120.6205、31.3115 为原点转本地米，再经 scripts/lib/miniWarp.mjs 的 warp 投影。缩小地图变形有改变时应重新核对。

| 站名 | 有节点的出口 | 按图估位的出口 |
| --- | --- | --- |
| [养育巷](https://www.metroman.cn/cities/suzhou/stations/yangyuxiang/guide) | — | 1、2、3 |
| [乐桥](https://www.metroman.cn/cities/suzhou/stations/leqiao/guide) | 1、4、5、6、7、8 | 2、3 |
| [临顿路](https://www.metroman.cn/cities/suzhou/stations/lindunlu/guide) | 1、2、3、4 | 5 |
| [相门](https://www.metroman.cn/cities/suzhou/stations/xiangmen/guide) | 1、3 | 2 |
| [北寺塔](https://www.metroman.cn/cities/suzhou/stations/beisita/guide) | — | 1、3、4、5 |
| [察院场](https://www.metroman.cn/cities/suzhou/stations/chayuanchang/guide) | 1A、1B、2、3、4、5 | — |
| [三元坊](https://www.metroman.cn/cities/suzhou/stations/sanyuanfang/guide) | 1、2、3、4 | — |
| [南门](https://www.metroman.cn/cities/suzhou/stations/nanmen/guide) | 1、3 | 2、4、5、6、7、8 |
| [南园北路](https://www.metroman.cn/cities/suzhou/stations/nanyuanbeilu/guide) | — | 1、2、3、4 |
| [拙政园苏博](https://www.metroman.cn/cities/suzhou/stations/humble-administrator-s-garden-suzhou-museum/guide) | — | 1、2、3 |
| [悬桥巷](https://www.metroman.cn/cities/suzhou/stations/xuanqiaoxiang/guide) | — | 1、2 |
| [望星桥苏大](https://www.metroman.cn/cities/suzhou/stations/wangxingqiao-soochow-university/guide) | — | 2、3、4 |

53 个车站街面口中有 24 个带 OSM 节点，29 个按图估位。另有 10 个通道街面口和苏州站站房内 4 个上层口，共 67 个可走入口。全部均需核实实际开放状态、朝向和地面街景。临顿路 2 号口有过封闭标注。[苏州市政府 6 号线开通时出入口表](https://www.suzhou.gov.cn/678ktzt/gdjtgzdt/202407/cff057bec92345f1886867fe4b64b494.shtml)与后来街区图的标号并不完全相同，例如望星桥苏大 3 号口。试玩按图开放。

- [察乐通道](https://doss.xhby.net/zpaper/yzwb/pad/att/202209/09/5567995a-aba4-490f-ba04-9edb07b14b2d.pdf#page=1)连通察院场与乐桥，设 1、3、4、6、7A、7B 号口。
- [悬临通道](https://news.2500sz.com/doc/2024/10/14/1111733.shtml)连通悬桥巷与临顿路，设 1、2、4、5 号口。两条通道的位置、长度、楼梯方向和装饰按资料近似。
- 南门 4 号口和望星桥苏大 2 号口使用电梯，走到轿厢内等门打开再前进。22 处街面口有扶梯，北寺塔 3、4 号口可站上扶梯上下楼。
- 入口让开车道，并在部分店铺底层开口，保留上层结构和两侧店面。入口构件有碰撞。定位、原始照片和缺资料的部分见[站口参考](metro-refs.md)和[逐口落点偏差](metro-placements.md)。
- 和实景的偏差（B253）。乐桥 7、临顿路 1、相门 3、南门 2、南园北路 2、拙政园苏博 2、3 这 7 个口在缩小版的人行道上放不下实景朝向，被转了 60–90°。扶梯少于实景的：察院场 1A、1B（实景 2 部，游戏 0）、南园北路 1（2 部，游戏 1）、拙政园苏博 3（1 部，游戏 0）、悬临通道 2（2 部，通道口不支持扶梯）；养育巷 2、南园北路 3 为保朝向挪窄后没有扶梯。三元坊 1 朝向照实景（口朝西），但仍在书院巷南侧白墙后的院子里，现实贴着白墙立在巷边人行道上（那段人行道被公交候车亭占着）；现实是仿古廊亭，游戏是院墙格栅。三元坊 4 现实是人民路人行道上的独立棚，缩小版那段人行道只有约 3 m 宽，游戏把口收进临街楼底层、整条东立面底层挖成 7 m 深的骑楼，口朝北、从人民路看得见。南门 5 口在新市路北侧那栋楼背后的夹弄里、口前 2.3 m 就是楼的后墙，现实在这栋楼临新市路的底层（待办）。临顿路 2 号口现实已封闭，游戏仍开放。

## 画面与待补内容

进出站沿用街上的第三人称跟随镜头。站口两侧都能看到同一段楼梯，栏杆、行人和地面按实际视线和深度遮挡。跨过入口时，镜头、人物朝向和步态一起换算到门内坐标。进站后地面时间、天气、行人和车流继续运行。按上表各站导览图近似安排出口分组。各站站厅压缩到统一尺度，通道长度和朝向未经实测。换乘站两端楼梯分别连接两条线，按所在端加载月台。地面和地下复用角色外观和步行动画，站内乘客独立活动，有上下楼、上下车、站立和坐姿，目前不追踪每个路人的跨站行程。站内行人按动线单程走（B254）：下车的从车门出来坐扶梯上、出闸、从某个出口出站；进站的从出口下来、进闸、走楼梯下到站台在车门旁排队，那一侧开门后上车；站间通道的人从一个街面楼梯走到另一个。小地图在站台、车上和站厅里按线路实际走向转（B254），只在出站通道最后一段转到出口的街面朝向。月台为岛式两线（B253）：站厅仍在站台一侧而不在正上方，各线站台深度、换乘节点的十字或 T 形关系未建，乐桥 4 号线现实是两座侧式站台加中间存车线，游戏里暂按岛式。站台从一头端墙到另一头都能走，整列车的每个门都能上下（1 号线 4 节编组，车外那几樘屏蔽门不开，B254），区间统一 22 秒，按相对运动呈现隧道和站台。列车按线路改变车头轮廓、灯组、编组与配色，按站更换标牌、装饰色和地标图案。地板和隧道采用 [Poly Haven 花岗岩](https://polyhaven.com/a/granite_tile)和[预制混凝土](https://polyhaven.com/a/concrete_wall_004)的颜色、法线与粗糙度贴图。街道与车站仍有各自的场景坐标。站口处先合成两边的线性 HDR 颜色与深度，再和全城共用一次曝光、接触阴影、调色和抗锯齿。人物受街面日光影响的程度随进深递减。地面和左右侧车窗使用镜像相机，金属反光来自载入时采样的车内环境。隧道灯经过侧窗时改变车内照明，窗外景物的模糊量取决于相对速度和摄像机朝向。

造型参考包括[南门站 4 号线站台](https://commons.wikimedia.org/wiki/File:The_Line_4_Platform_of_Nanmen_Station_in_Suzhou_2025.jpg)、[乐桥 1 号线站台](https://commons.wikimedia.org/wiki/File:Platform_of_Leqiao_Station_(Line_1,_towards_Zhongnan_Jie)-20180717.jpg)、[拙政园苏博站](https://news.2500sz.com/doc/2024/07/15/1094632.shtml)、[5 号线车厢](https://commons.wikimedia.org/wiki/File:Train_interior_of_Line_5,_Suzhou_Rail_Transit-20211030.jpg)和[5 号线车头](https://wenhui.whb.cn/u/cms/www/202007/31174138bk9c.jpg)。图片仅作对照，不进游戏。参考[苏州 6 号线文化特色站](https://www.suzhou.gov.cn/szsrmzf/szyw/202406/58002d6e41b545d39cbf3d7d5c052709.shtml)及[5 号线列车介绍](https://jsnews.jschina.com.cn/jsyw/202004/t20200409_2525501.shtml)。

待按实拍逐站还原入口、站厅、扶梯、闸机、换乘通道、站台布局、壁画和装修，逐车型核实车头、外壳、门窗间距与座椅。隧道为重复管片，未复原实测轨迹、坡度和弯道。各线车体主体仍共用，站台主体仍共用，局部按实拍区分。玻璃映像不含二次反射，车头材质与动态照明仍为近似。尚不能认定全线达到照片级。

站厅设计参考[苏州轨道交通建筑研究](https://umt1998.tongji.edu.cn/cn/article/pdf/preview/10.16037/j.1007-869x.2024.06.002.pdf#page=3)、[望星桥苏大等 6 号线车站](https://news.2500sz.com/doc/2024/06/21/1089839.shtml)和[拙政园苏博站](https://news.2500sz.com/doc/2026/01/11/1190751.shtml)。红砖拱窗、天窗和浮雕均为游戏近似造型。每站有独立的 Cycles 地面光照贴图，运行时叠加反射和动态照明。

## 编辑苏州站

下载或打开 [SuzhouStation.blend](../data/models/SuzhouStation.blend)。建模单位为米，场景按立面、屋盖、南北入口、高架候车、两座到达厅、换乘梯道和地铁接驳段分组。9 个相机覆盖旅客视角。关闭屋盖与上层集合可检查下层。玻璃门带开合关键帧，踏板和座椅为集合实例，导向牌使用游戏时间 10 点 38 分的固定画面。

Blender 文件止于两侧楼梯共用的地铁接驳段。游戏中的剩余地铁空间、客流与动态信息由 Three.js 生成。游戏把街面和地下分在两套局部坐标中，跨门槛时保持行走方向、相对位置、速度与角色外观。独立工程把两侧接驳段接到同一块平台上，并仅保留站前铺装。完整广场、河道及码头在游戏地图中。

在项目根目录运行下列命令可以另存到缓存并复查。已验证的版本为 Blender 5.3。末尾加 `-- --publish-master` 运行建模脚本会重写仓库中的可编辑文件。重建游戏 GLB 和光照贴图见[贴图说明](../public/textures/metro/README.md)。

```sh
BLENDER=/Applications/Blender.app/Contents/MacOS/Blender
node scripts/metro-view.mjs --rail
"$BLENDER" -b --factory-startup --python-exit-code 1 --python scripts/blender/station_project.py
"$BLENDER" -b data/cache/metro/SuzhouStation.blend --python-exit-code 1 --python scripts/blender/test_station_project.py
```

## 验证

- `node scripts/metro-view.mjs` 在独立渲染环境中检查 25 个固定机位，覆盖 13 个站厅和 4 种车头。包括车头、站台、车厢侧窗、车门和行驶中的隧道。捕捉 WebGL 编译错误及脚本异常，最后输出单独场景连续 45 帧平均间隔（毫秒）。不代表整城帧率，也不能据此判定照片级。
- `node scripts/metro-view.mjs --rail` 检查站房昼夜机位并导出标牌。`--people` 检查站内乘客、步态、扶梯和车厢。`--stair` 拍岛台楼梯、过轨通道、长凳和盲道拐角 15 张。
- `node scripts/metro-smoke.mjs --seam` 在正常游戏帧里按住前进键进南门 1 号口，再转身走回街上。逐帧检查玩家、HUD、小地图、镜头位置、朝向、视角、提示与最终画面。如果跨过门槛的七帧窗口内新编译着色程序，检查会报错。另记过门最慢帧和整段帧时间。采样是两次游戏帧结束之间的时间，包含浏览器调度，不能当成纯 GPU 耗时。结果在 `data/cache/shots/metro-seam.json`。
- `--seam --deep` 从街面一直走到站厅再折返，核对街景曾经离开视野且在出门前重新出现，另记街景恢复后十帧中最慢的帧。加 `--repeat` 在街上转身再走一轮，第一轮结果保留在 `metro-seam-first.json`。加 `QUERY=prof` 可在每帧的 `laps` 里看主线程各环节耗时。`--run` 持续按 Shift 一秒后会加速冲刺，单帧行程超过 24 厘米时额外核对实际速度、步长、地图位移与镜头跟随误差。
- 在 `--seam` 后加 `--access`、`--hub` 或 `--lift` 可改测北寺塔 3 号口、苏州火车站 4 号口或南门 4 号口电梯。加 `--approach` 从未缓存车站外的通行路段开始。加 `--back` 倒退离开，`--near` 用近景，`--arrows` 用方向键，`--run` 按住 Shift。用 `ENTRY=悬临通道4口 node scripts/metro-smoke.mjs --seam` 指定入口。加 `--photos` 抓取楼梯两侧的连续视角，截图会阻塞绘制，这一轮只用来核对画面。
- `node scripts/metro-smoke.mjs --hub` 控制测试角色往返苏州火车站和北寺塔，走过铁路到达厅、高架候车厅、双向扶梯和北站房，检查地图选站、换乘提示、路线清除、边界停车、下车发车、屋盖避雨和两线连接。
- `node scripts/metro-smoke.mjs --audit` 逐口步行往返第一段楼梯或乘电梯，核对 67 个入口两侧的镜头位移、转角和视野变化。再用 `node scripts/metro-placements.mjs` 更新入站位置清单。`node scripts/metro-smoke.mjs --access` 检查地面站亭、双向扶梯、无障碍电梯和两条站间通道，也在楼梯口测试 H、C、V、滚轮、M 和 Esc，核对暂停画面与恢复后的站位。

- node scripts/test-metro.mjs（Node 24）检查城内出口、换乘、双向站序和八个方向的边界停车，并用 0.25 米网格验证每个站台到各出口的步行连通性。另查两面车厢和门槛高度、长凳在两柱正中、过轨通道的盲道首尾相接并停在楼梯口的提示砖上、不穿墙不过栏杆。
- node scripts/metro-smoke.mjs 使用项目的 Chrome 测试环境，检查入口可定位。从南门 1 号口步行进站，经站厅到 5 号线至南园北路，经过轨通道和站台中央楼梯下到岛式站台，走到对面一侧上车，验证边界等候、下车、绕回楼梯口松开方向键搭上行扶梯并走到 2 号口，同时检查地下期间街面时钟和行人更新。站内加速执行移动输入和列车时钟。截图写入 data/cache/shots/metro-*.jpg。每张截图另查画面：上部 70%（避开 HUD）亮度方差低于 12（镜头卡在墙里，画面一片同色）或 16 × 7 格中纯黑格达到 13 格（镜头出了站体）即失败，并打出人物和镜头位置。
