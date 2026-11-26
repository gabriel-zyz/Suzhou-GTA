# 扫描贴图（只在 `?real=1` 下用，ISSUES B192）

都是 CC0（Poly Haven、ambientCG 的全部资产均为 CC0 1.0，可任意使用，不需署名）。2026-11-26 下载，只取了 1K 的漫反射图。
这里放的不是原图：每张都转成了「相对自身均值的细节图」（线性亮度 ÷ 均值 × 0.5，0.5 表示不变，和 `src/world/surfaceDetail.ts` 的 `toDetail` 同一种编码），
所以面的颜色仍是游戏原来的色值，扫描图只给纹理和明暗。载入和用法见 `src/world/realScans.ts`。

| 文件 | 大小 | 资产名 | 来源网址 | 授权 | 用在哪 |
|---|---|---|---|---|---|
| facade-pack.webp（无损，三张的亮度分放 R、G、B） | 2.36 MB | R：concrete_floor_worn_001 | https://polyhaven.com/a/concrete_floor_worn_001 （https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/concrete_floor_worn_001/concrete_floor_worn_001_diff_1k.jpg） | CC0 | 墙面的细颗粒（原来是程序画的） |
| 同上 | | G：Granite001B | https://ambientcg.com/view?id=Granite001B （https://ambientcg.com/get?file=Granite001B_1K-JPG.zip 里的 `_Color.jpg`） | CC0 | 步行广场花岗岩板（`Facade.PedTiles`） |
| 同上 | | B：worn_brick_wall | https://polyhaven.com/a/worn_brick_wall （…/worn_brick_wall/worn_brick_wall_diff_1k.jpg） | CC0 | 城墙砖 |
| bark-plane.jpg | 0.52 MB | bark_platanus | https://polyhaven.com/a/bark_platanus （…/bark_platanus/bark_platanus_diff_1k.jpg） | CC0 | 悬铃木树皮 |
| bark-camphor.jpg | 0.51 MB | japanese_camphor_bark | https://polyhaven.com/a/japanese_camphor_bark （…/japanese_camphor_bark/japanese_camphor_bark_diff_1k.jpg） | CC0 | 其余树的树皮、刷白树干下面的纹 |
| grass.jpg | 0.62 MB | Grass004 | https://ambientcg.com/view?id=Grass004 （https://ambientcg.com/get?file=Grass004_1K-JPG.zip 里的 `_Color.jpg`） | CC0 | 草地（`ground.ts` 的 lawn 层） |
| sand.jpg | 0.32 MB | sandy_gravel | https://polyhaven.com/a/sandy_gravel （…/sandy_gravel/sandy_gravel_diff_1k.jpg） | CC0 | 空地的沙土地（`ground.ts` 的底面） |
| concrete.jpg | 0.17 MB | concrete_floor_worn_001 | 同 facade-pack 的 R | CC0 | 水泥硬地（`ground.ts` 的 hard 层） |

合计约 4.5 MB。转换用的是两个小的 Python 脚本（PIL + numpy，没进仓库）：单张的按通道除以均值存 jpg（质量 85）；三合一的取亮度除以均值、三张分放 R、G、B 存无损 webp（jpg 会让通道互相串）。

## 树叶（2026-11-26，B192 第四轮「集中做树」）

拟真树（`src/world/realTrees.ts`）的叶丛图集。原图只取 1K 的颜色图和透明度图（ambientCG 的 zip 只解出这两张 jpg），原图不进仓库。
`scripts/blender/leaf_scans_cut.py` 把每片叶子单独裁出来（相对自身均值的颜色，0.5 = 均值；透明度照原图），存成 `scripts/blender/leaf-scans/*.png`；
`scripts/blender/leaf_twigs.py` 用 Blender 把这些叶片排成一丛丛小枝渲成图集，`scripts/blender/leaf_atlas_webp.py` 转成 webp。银杏和柳没有合适的扫描叶，仍是网格叶。

| 文件 | 大小 | 资产名 | 来源网址 | 授权 | 用在哪 |
|---|---|---|---|---|---|
| tree-leaves.webp（2048，4×4 格，颜色 + 透明度） | 1.11 MB | 由下面三种扫描叶渲出的派生图 | 见下 | CC0 | 所有新画法的树、灌木球的叶丛 |
| tree-leaves-n.webp（同上各格的法线） | 0.68 MB | 同上（Blender 渲的法线，不含原图像素） | | | 逐叶打光 |
| scripts/blender/leaf-scans/camphor.png | 0.19 MB | island_tree_01（叶片图 `leaves_diff`、`leaves_alpha`，8 片） | https://polyhaven.com/a/island_tree_01 （https://dl.polyhaven.org/file/ph-assets/Models/jpg/1k/island_tree_01/island_tree_01_leaves_diff_1k.jpg、…_leaves_alpha_1k.jpg） | CC0 | 香樟、桂花、灌木、水杉的叶片 |
| scripts/blender/leaf-scans/plane.png | 0.18 MB | LeafSet010（4 片掌状叶） | https://ambientcg.com/view?id=LeafSet010 （https://ambientcg.com/get?file=LeafSet010_1K-JPG.zip 里的 `_Color.jpg`、`_Opacity.jpg`） | CC0 | 悬铃木的叶片 |
| scripts/blender/leaf-scans/maple.png | 0.20 MB | LeafSet021（8 片槭叶） | https://ambientcg.com/view?id=LeafSet021 （https://ambientcg.com/get?file=LeafSet021_1K-JPG.zip 里的 `_Color.jpg`、`_Opacity.jpg`） | CC0 | 红枫的叶片（颜色换成游戏的红） |

这一轮新增合计约 2.4 MB（图集 1.8 MB + 裁好的叶片 0.6 MB）。原来的 `public/textures/real-trees.png`（1.26 MB，Blender 画的叶子和树皮）不再用，已删。


## 老墙（2026-11-26，B192 第十一轮「墙面用扫描图做底」）

三张老墙的 1K 漫反射图，原图不进仓库。每张取线性亮度，除以自己的第 85 百分位（当作「干净的灰泥」）并截到 1：1 = 干净，越暗越脏，
和上面「0.5 = 不变」的编码不同。三张分放 R、G、B 存成无损 webp。立面着色器没有多余的贴图单元，载入时把它和 `facade-pack.webp` 拼成一张两层的数组贴图
（`src/world/realScans.ts` `facadeScans`，第 0 层 facade-pack、第 1 层这张），怎么铺见 `src/world/realWalls.ts` `REAL_DIRT_GLSL`。只在 `?real=1` 下请求。

| 文件 | 大小 | 资产名 | 来源网址 | 授权 | 用在哪 |
|---|---|---|---|---|---|
| wall-pack.webp（无损，三张分放 R、G、B） | 2.52 MB | R：worn_mossy_plasterwall | https://polyhaven.com/a/worn_mossy_plasterwall （https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/worn_mossy_plasterwall/worn_mossy_plasterwall_diff_1k.jpg） | CC0 | 白粉墙、涂料墙、水泥墙、院墙、街头矮墙的底：霉、青苔、往下挂的水渍（一张图盖 3.4 m） |
| 同上 | | G：concrete_wall_003 | https://polyhaven.com/a/concrete_wall_003 （…/concrete_wall_003/concrete_wall_003_diff_1k.jpg） | CC0 | 成片的黑霉斑（6 m 一张）；放大到 26 m 当「墙上哪一片脏」的权重 |
| 同上 | | B：white_rough_plaster | https://polyhaven.com/a/white_rough_plaster （…/white_rough_plaster/white_rough_plaster_diff_1k.jpg） | CC0 | 白粉墙局部剥落露出灰底（2.3 m 一张，只在白墙） |

这一轮新增 2.52 MB，`public/textures/scans/` 合计 8.83 MB（十进制）。转换用两个小 Python 脚本（PIL + numpy，没进仓库）。
