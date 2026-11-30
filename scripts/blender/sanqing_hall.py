# 三清殿（玄妙观主殿，观前街中段）：面阔九间、进深六间的重檐歇山大殿，灰石台基，殿前石级，南面两头石栏杆。
# 用 Blender 后台生成并导出 glb（照方塔 B200 的做法）。
#   blender -b -P scripts/blender/sanqing_hall.py   -> public/models/sanqing.glb
#
# 坐标：X 沿殿的长向（往东）、Y 往北、Z 上，原点在占地中心的地面；导出 glTF（Y 上）后是游戏的 v3(x, 北, 高)。
# 正面朝 -Y（南，对着山门）。游戏里按占地的长边转约 9°（buildings.ts「三清殿」段）。
#
# 尺寸（landmarks.md「一级清单：三清殿（单体）」；默认：高度照真的，放不下的收进占地）：
#   真的：面阔 45.6 m、进深 25.3 m，台基 49.6 × 29.5 m、高约 1 m，殿高至正脊约 26 m（澎湃新闻 27798499）。
#   缩小版占地 41.1 × 23.2 m（buildings 第 4 栋）：台基就是整块占地（|x| ≤ 20.5、|y| ≤ 11.55），殿身按柱网缩到
#   37.8 × 19.9 m（长向 0.83、进深 0.79），九间六间都在。高度按照片的比例分（殿看的是比例，常理优先，主线 12-01）：
#   _15、_12 正面中间从台面量到脊顶：殿身（到下檐口）约三成三、下檐屋面两成二、两檐之间一成一、上层屋面连脊三成四。
#   第一轮照真的（下檐口 8、上檐口 14、脊 26）上层太陡；第二轮上层收 0.79（脊 23.5），殿身和两檐之间仍偏高、屋顶
#   只占不到三成（盲判第二轮）。第三轮殿身还偏高（量出 36 / 20 / 12 / 31）：柱头 4.4、下檐口 5.6、上层墙脚 9.6、
#   上檐口 11.8、正脊瓦面 21.8、脊顶 23.2（上层平均约 47°；脊再高就比 _15 自己量的三成三高太多，也回到第一轮的陡）。
#   月台放不下（真的 27.2 × 16.3 m、高 1 m）：只在殿前地面上画出范围，石级伸出占地 1.2 m（待办 ②）。
#
# 只导位置、UV（米）、材质名；法线由游戏按面重算，颜色取材质的底色（线性）。
# 材质名游戏这样认（buildings.ts SANQING_KINDS）：tile 瓦面、stone 台基石壁、cap 台基压沿、paving 台面和月台、
# granite 石栏和石级垂带、column 八角石柱、wall 黄墙、door 格扇门（贴游戏的图集），别的是实色。
# 夜里有投光（_34），游戏里按种子只照殿本身（buildings.ts SANQING_FLOOD）。
import bpy, bmesh, math, os
from mathutils import Vector

bpy.ops.wm.read_factory_settings(use_empty=True)

def lin(r, g, b):
    """照片取的 sRGB（0–255）换成线性。"""
    return tuple((c / 255) ** 2.2 for c in (r, g, b))

COL = {
    'tile': (0.80, 0.80, 0.80),     # 瓦面：小青瓦图集
    'stone': (0.80, 0.80, 0.78),    # 台基石壁：条石图集
    'cap': (0.80, 0.80, 0.78),      # 台基顶上一道压沿石：同一张条石图，提亮
    'paving': (0.80, 0.80, 0.78),   # 台面、石级踏面、月台：铺地图集
    'granite': (0.80, 0.80, 0.78),  # 石栏、垂带、月台的边石：细花岗岩图，提成白（_12、_34）
    'column': (0.80, 0.80, 0.78),   # 外檐八角石柱：细花岗岩图，压成灰（_12、_33）
    'wall': (0.80, 0.80, 0.80),     # 黄墙：寺庙黄墙图（TempleSide）
    'door': (0.80, 0.80, 0.80),     # 格扇门：寺庙格扇图（TempleFront），只取门扇那一块
    'panel': lin(96, 54, 42),       # 次间的红褐木板（_15、_34：褐里带红，不是正红）
    'groove': lin(60, 34, 28),      # 木板一块块的拼缝
    'void': lin(58, 36, 28),        # 格窗里面：暗，但不是黑洞
    'bar': lin(140, 56, 40),        # 格窗的窗棂和窗框
    'beam': lin(146, 50, 36),       # 额枋：柱头上一道红
    'upwall': lin(84, 50, 38),      # 两檐之间的上层墙：深色木构（_12）
    'upcol': lin(132, 46, 34),      # 上层的红木柱
    'band': lin(146, 146, 140),     # 围脊的菱格、正脊花板的边框：浅灰（_15、_30 量的，不偏蓝；盲判第三轮：原来的浅蓝白太亮）
    'hole': lin(58, 56, 56),        # 镂空的孔
    'soffit': lin(150, 66, 48),     # 檐底：红（_22–_28 椽子、望板都是红的；在檐下的阴影里，原色压暗了会成一块黑板）
    'bracket': lin(140, 54, 42),    # 斗拱：暗红（_02、_40）
    'lip': lin(132, 44, 32),        # 檐口的红连檐、搏风板（_12、_40）
    'eaveedge': lin(70, 72, 76),    # 檐口瓦头一道：深灰
    'ridge': lin(76, 78, 82),       # 戗脊、垂脊、正脊的底和顶：深灰，比瓦面浅一点
    'redblock': lin(132, 64, 48),   # 正脊上的红褐小方块（_29–_31）
    'gable': lin(150, 54, 40),      # 歇山两侧的山花：红（_12、_21）
    'wen': lin(150, 152, 150),      # 正脊两头的龙吻：灰（_21；盲判第二轮：浅白太白）
    'wenline': lin(70, 72, 76),     # 龙吻两面的螺旋线、眼睛
    'moon': (0.80, 0.80, 0.78),     # 月台的石板面：铺地图集，游戏里压得比院子的铺地还浅一点
    'gourd': lin(96, 94, 92),       # 正脊正中的葫芦
    'iron': lin(44, 44, 46),        # 铁三叉戟
    'plaque': lin(36, 64, 132),     # 竖匾：蓝底（_12、_18）
    'gold': lin(206, 164, 72),      # 匾的金边金字、灯笼的箍
    'lantern': lin(206, 40, 30),    # 红灯笼
    'bell': lin(72, 62, 48),        # 翼角下的铃（_40）
}
MATS = {}
def mat(name):
    if name not in MATS:
        m = bpy.data.materials.new(name)
        rgb = COL[name]
        m.diffuse_color = (*rgb, 1)
        m.use_nodes = True
        b = m.node_tree.nodes.get('Principled BSDF')
        if b:
            b.inputs['Base Color'].default_value = (*rgb, 1)
            b.inputs['Roughness'].default_value = 0.9
        MATS[name] = m
    return MATS[name]

UV_MATS = ('tile', 'stone', 'cap', 'paving', 'granite', 'column', 'wall', 'door', 'moon')

class Part:
    """一种材质的一块网格。面按给的「朝外」方向自己摆正（法线由游戏按顶点顺序算）。"""
    def __init__(self, m):
        self.m, self.bm = m, bmesh.new()
        self.uv = self.bm.loops.layers.uv.new('UVMap') if m in UV_MATS else None
    def face(self, pts, uvs=None, out=None):
        pts = [Vector(p) for p in pts]
        if out is not None:
            n = Vector((0, 0, 0))
            for a, b in zip(pts, pts[1:] + pts[:1]):
                n += Vector(((a.y - b.y) * (a.z + b.z), (a.z - b.z) * (a.x + b.x), (a.x - b.x) * (a.y + b.y)))
            if n.dot(Vector(out)) < 0:
                pts = pts[::-1]
                if uvs: uvs = uvs[::-1]
        f = self.bm.faces.new([self.bm.verts.new(p) for p in pts])
        if self.uv is not None:
            for l, uv in zip(f.loops, uvs or [(0, 0)] * len(pts)): l[self.uv].uv = uv
        return f
    def quad(self, a, b, c, d, uvs=None, out=None): return self.face([a, b, c, d], uvs, out)
    def lathe(self, c, prof, seg, z0=0.0):
        """绕过 c 的竖轴车一圈：prof 是 (半径, 高) 由下往上。"""
        rings = []
        for r, z in prof:
            if r > 0: rings.append([self.bm.verts.new((c[0] + r * math.cos(2 * math.pi * k / seg), c[1] + r * math.sin(2 * math.pi * k / seg), z)) for k in range(seg)])
            else: rings.append([self.bm.verts.new((c[0], c[1], z))])
        for a, b in zip(rings, rings[1:]):
            if len(a) == 1:
                for k in range(seg): self.bm.faces.new((a[0], b[(k + 1) % seg], b[k]))
            elif len(b) == 1:
                for k in range(seg): self.bm.faces.new((a[k], a[(k + 1) % seg], b[0]))
            else:
                for k in range(seg): self.bm.faces.new((a[k], a[(k + 1) % seg], b[(k + 1) % seg], b[k]))

PARTS = {}
def P(m):
    if m not in PARTS: PARTS[m] = Part(m)
    return PARTS[m]

def box(m, x0, x1, y0, y1, z0, z1, bottom=False, uvm=None):
    """轴向的方块（五面，bottom 再加底面）。uvm：图集材质的 UV 用米（u 沿面、v 是高）。"""
    r = P(m)
    def uv(face):
        if not uvm: return None
        return face
    c = Vector(((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2))
    def q(a, b, cc, d, uvs=None):
        n = (Vector(a) + Vector(b) + Vector(cc) + Vector(d)) / 4 - c
        r.quad(a, b, cc, d, uvs, out=n)
    q((x0, y0, z0), (x1, y0, z0), (x1, y0, z1), (x0, y0, z1), uv([(x0, z0), (x1, z0), (x1, z1), (x0, z1)]))
    q((x0, y1, z0), (x1, y1, z0), (x1, y1, z1), (x0, y1, z1), uv([(x0, z0), (x1, z0), (x1, z1), (x0, z1)]))
    q((x0, y0, z0), (x0, y1, z0), (x0, y1, z1), (x0, y0, z1), uv([(y0, z0), (y1, z0), (y1, z1), (y0, z1)]))
    q((x1, y0, z0), (x1, y1, z0), (x1, y1, z1), (x1, y0, z1), uv([(y0, z0), (y1, z0), (y1, z1), (y0, z1)]))
    q((x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1), uv([(x0, y0), (x1, y0), (x1, y1), (x0, y1)]))
    if bottom: q((x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0), uv([(x0, y0), (x1, y0), (x1, y1), (x0, y1)]))

def bar(m, p, q, w, h, wq=None, hq=None, bottom=False):
    """p 到 q 一根方条（宽 w、高 h，q 端宽 wq、高 hq）：两侧、顶、端头。"""
    r = P(m)
    p, q = Vector(p), Vector(q)
    d = q - p; d.z = 0
    if d.length < 1e-4: d = Vector((1, 0, 0))
    d.normalize()
    s = Vector((-d.y, d.x, 0)) * (w / 2)
    sq_ = s * ((wq or w) / w)
    up, uq = Vector((0, 0, h)), Vector((0, 0, hq or h))
    mid = (p + q) / 2 + Vector((0, 0, h / 2))
    def f(a, b, c, e): r.quad(a, b, c, e, out=(a + b + c + e) / 4 - mid)
    f(p - s, q - sq_, q - sq_ + uq, p - s + up)
    f(q + sq_, p + s, p + s + up, q + sq_ + uq)
    f(p - s + up, q - sq_ + uq, q + sq_ + uq, p + s + up)
    f(q - sq_, q + sq_, q + sq_ + uq, q - sq_ + uq)
    f(p + s, p - s, p - s + up, p + s + up)
    if bottom: f(p + s, q + sq_, q - sq_, p - s)

def octa(m, x, y, r, z0, z1):
    """八角柱（八个侧面，图集 UV：u 绕柱、v 是高）。"""
    pr = P(m)
    pts = [(x + r * math.cos(math.pi / 8 + k * math.pi / 4), y + r * math.sin(math.pi / 8 + k * math.pi / 4)) for k in range(9)]
    side = 2 * r * math.sin(math.pi / 8)
    for k in range(8):
        (ax, ay), (bx, by) = pts[k], pts[k + 1]
        u0 = 0.1 + k * side
        pr.quad((ax, ay, z0), (bx, by, z0), (bx, by, z1), (ax, ay, z1), [(u0, z0), (u0 + side, z0), (u0 + side, z1), (u0, z1)],
                out=((ax + bx) / 2 - x, (ay + by) / 2 - y, 0))

# ---------- 尺寸 ----------
LIM_X, LIM_Y = 20.5, 11.55                 # 台基（= 占地）的半长、半宽：占地 41.1 × 23.2 m，留 5 cm
PLAT = 1.0                                 # 台面高
BAYS_X = [3.4, 4.1, 4.3, 4.5, 5.2, 4.5, 4.3, 4.1, 3.4]   # 面阔九间（中间最宽，往两头渐窄），共 37.8
BAYS_Y = [3.4, 3.3, 3.25, 3.25, 3.3, 3.4]                # 进深六间，共 19.9
def lines(bays):
    t = sum(bays); xs = [-t / 2]
    for b in bays: xs.append(xs[-1] + b)
    return xs
CX, CY = lines(BAYS_X), lines(BAYS_Y)      # 柱网：外圈 30 根（真的外檐也是 30 根八角石柱）
OX, OY = CX[-1], CY[-1]                    # 外檐柱线 18.9、9.95
IX, IY = CX[-2], CY[-2]                    # 里圈（上层殿身）柱线 15.5、6.55
COL_TOP = 4.4                              # 外檐柱头（盲判第二轮：殿身偏高，照 _12、_15 量的比例压低，见文件头）
BEAM = (4.0, 4.4)                          # 额枋
# 下檐：檐口 6.4（瓦头上沿），从外檐柱线挑出 2.2 m；屋面往里收到上层墙脚 10.0（约 33°，照片里下檐屋面占全高两成多）；
# 望板贴柱线 5.8，柱头斗拱露在下面
LO = dict(ex=OX + 2.2, ey=OY + 2.2, ze=5.6, zt=9.6, a=0.8, Lc=5.0, U=1.1, E=0.6, lip=0.4, soff_in=5.2, wx=OX, wy=OY, p=1.7)
LO['run'] = LO['ex'] - IX                  # 5.6（前后、两山一样，戗脊在平面上走 45°）
assert abs((LO['ey'] - IY) - LO['run']) < 1e-6
# 上檐：檐口 12.4（围脊顶 10.55 上只隔 1.85 m，两檐之间那一层矮，照片也是），从里圈柱线挑出 2.6 m；歇山：两山的披檐
# 从檐口往里 5.0 m 到山花脚（_12、_15：山花小、缩在高处，下面一大片戗坡），正脊瓦面交在 21.6，脊顶 23.0（约 45°）
UP = dict(ex=IX + 2.6, ey=IY + 2.6, ze=11.8, zr=21.8, a=0.7, Lc=6.0, U=2.7, E=1.0, lip=0.45, soff_in=10.9, wx=IX, wy=IY, p=2.2, tip=(0.5, 0.5))
UB = UP['ze'] - 1.65                       # 上檐斗拱的底（额枋顶），在围脊顶上
SIDE = 5.0                                 # 山面披檐的进深（檐口到山花脚）
XG = UP['ex'] - SIDE                       # 山花所在的 x：13.1
OVH = 0.5                                  # 前后坡在山花外再出 0.5 m（出际），边上是搏风板
RIDGE_TOP = 23.2                           # 正脊顶（真的约 26 m；殿整个按照片的比例分高度，见文件头）

def lift(x, y, R):
    """翼角起翘：离角 Lc 以内往外出、往上翘（角上最多），中段直；u、v 是到两山、前后檐口线的距离。"""
    u, v = R['ex'] - abs(x), R['ey'] - abs(y)
    k = max(0.0, 1 - max(u, v, 0.0) / R['Lc']) ** R['p']
    e = R['E'] * k * 0.7071
    return Vector((math.copysign(e, x), math.copysign(e, y), R['U'] * k))

def lifted(p, R):
    return Vector(p) + lift(p[0], p[1], R)

def zlow(d):
    f = d / LO['run']
    return LO['ze'] + (LO['zt'] - LO['ze']) * (LO['a'] * f + (1 - LO['a']) * f * f)
def zup(d):
    f = d / UP['ey']
    return UP['ze'] + (UP['zr'] - UP['ze']) * (UP['a'] * f + (1 - UP['a']) * f * f)

def along(half, corner=5.0, fine=0.6, coarse=0.9):
    """从 -half 到 half 的分点：角上 corner 以内每 fine 一段（翼角弯得圆），中段每 coarse 一段。
    瓦的 u 用真的米数，一块瓦面的 u 不许跨 2 m 的图格：段长 + 上一行往里收的量 + 0.25 不过 1.6（tile_grid 的 assert）。"""
    out = []
    a = -half
    while a < half - 1e-6:
        out.append(a)
        near = min(a + half, half - a)
        a = min(half, a + (fine if near < corner else coarse))
    out.append(half)
    return out

# 四面：face(a, d) -> 平面上的点；a 沿檐口，d 是离檐口的距离
def face_pt(side, a, d, R):
    ex, ey = R['ex'], R['ey']
    return {'S': (a, -(ey - d)), 'N': (a, ey - d), 'E': (ex - d, a), 'W': (-(ex - d), a)}[side]
OUTS = {'S': (0, -1, 1.5), 'N': (0, 1, 1.5), 'E': (1, 0, 1.5), 'W': (-1, 0, 1.5)}

def tile_grid(rows, out):
    """瓦面一片：rows 是一行行的 (a, 平面 x, y, z 未起翘的, 起翘后的点)；瓦的 UV：u 沿檐口（米），v 顺坡（米）。
    每块瓦面的 u、v 都落在 2 m 的图格里面（照方塔：全城屋顶的图集在格子边上会亮出一道橙黄虚线）。"""
    t = P('tile')
    acc = 0.0
    for r0, r1 in zip(rows, rows[1:]):
        mid = len(r0) // 2
        sl = (r1[mid][2] - r0[mid][2]).length
        v0 = 0.25 + acc % 0.125
        assert v0 + sl <= 1.8, ('v', sl)
        for j in range(len(r0) - 1):
            a = [r0[j][0], r0[j + 1][0], r1[j + 1][0], r1[j][0]]
            ref = math.floor(min(a) / 0.25) * 0.25
            us = [0.2 + x - ref for x in a]
            assert max(us) <= 1.8, ('u', us)
            vs = [v0, v0, v0 + sl, v0 + sl]
            t.quad(r0[j][1], r0[j + 1][1], r1[j + 1][1], r1[j][1], list(zip(us, vs)), out=out)
        acc += sl

# ---------- 台基、石级、月台、石栏 ----------
def plinth():
    st, cp, pv = P('stone'), P('cap'), P('paving')
    z0, zc = -0.15, PLAT - 0.22
    X, Y = LIM_X - 0.04, LIM_Y - 0.04
    corners = [(-X, -Y), (X, -Y), (X, Y), (-X, Y)]
    for (ax, ay), (bx, by) in zip(corners, corners[1:] + corners[:1]):
        L = math.hypot(bx - ax, by - ay)
        o = ((ax + bx) / 2, (ay + by) / 2, 0)
        st.quad((ax, ay, z0), (bx, by, z0), (bx, by, zc), (ax, ay, zc), [(0, z0 + 0.15), (L, z0 + 0.15), (L, zc + 0.15), (0, zc + 0.15)], out=o)
    # 压沿石：出 4 cm 一圈，顶面就是台面边上一圈
    box('cap', -LIM_X, LIM_X, -LIM_Y, -LIM_Y + 0.5, zc, PLAT, bottom=True, uvm=True)
    box('cap', -LIM_X, LIM_X, LIM_Y - 0.5, LIM_Y, zc, PLAT, bottom=True, uvm=True)
    box('cap', -LIM_X, -LIM_X + 0.5, -LIM_Y + 0.5, LIM_Y - 0.5, zc, PLAT, bottom=True, uvm=True)
    box('cap', LIM_X - 0.5, LIM_X, -LIM_Y + 0.5, LIM_Y - 0.5, zc, PLAT, bottom=True, uvm=True)
    # 台面：压沿石里面到外檐柱线一圈石板（殿里面看不到，不铺）
    ix, iy, ox, oy = OX - 0.05, OY - 0.05, LIM_X - 0.5, LIM_Y - 0.5
    for q in [((-ox, -oy), (ox, -oy), (ix, -iy), (-ix, -iy)), ((ox, oy), (-ox, oy), (-ix, iy), (ix, iy)),
              ((ox, -oy), (ox, oy), (ix, iy), (ix, -iy)), ((-ox, oy), (-ox, -oy), (-ix, -iy), (-ix, iy))]:
        pv.face([(x, y, PLAT) for x, y in q], [(x, y) for x, y in q], out=(0, 0, 1))

STEP_W = 3.0                               # 石级半宽（正中三间里的中间一间多一点）
STEP_OUT = 1.2                             # 石级伸出台基（占地）的长度
MOON = (11.3, 4.9)                         # 月台：半宽（真的 27.2 m × 0.83）、伸出占地的深（地面上，只画范围）
MOON_Z = 0.1                               # 月台石板面：院子铺地（surfaceLevels.ts SURFACE_Y.plaza 0.05）上 5 cm
def steps():
    n = 4
    y_edge = -LIM_Y
    for i in range(n - 1):
        y0 = y_edge - STEP_OUT + i * STEP_OUT / (n - 1)
        top = PLAT * (i + 1) / n
        box('stone', -STEP_W, STEP_W, y0, y_edge + 0.1, 0.0, top - 0.06, uvm=True)
        box('paving', -STEP_W, STEP_W, y0, y_edge + 0.1, top - 0.06, top, uvm=True)
    # 最上一级就是台面：台边那一段压沿石前面再补一级的立面
    # 两边的垂带石：从地面斜上到台面
    for s in (-1, 1):
        x0, x1 = sorted((s * STEP_W, s * (STEP_W + 0.4)))
        g = P('granite')
        y0, y1 = y_edge - STEP_OUT - 0.05, y_edge + 0.05
        top0, top1 = 0.22, PLAT + 0.05
        # 斜顶、两侧（梯形）、前头
        g.quad((x0, y0, top0), (x1, y0, top0), (x1, y1, top1), (x0, y1, top1), [(x0, y0), (x1, y0), (x1, y1), (x0, y1)], out=(0, -0.6, 1))
        for x in (x0, x1):
            g.face([(x, y0, 0), (x, y1, 0), (x, y1, top1), (x, y0, top0)], [(y0, 0), (y1, 0), (y1, top1), (y0, top0)], out=(x - s * (STEP_W + 0.2), 0, 0))
        g.quad((x0, y0, 0), (x1, y0, 0), (x1, y0, top0), (x0, y0, top0), [(x0, 0), (x1, 0), (x1, top0), (x0, top0)], out=(0, -1, 0))
    # 月台：殿前地面上一块浅色石板，四边一道 0.4 m 宽的浅白边石，高出 0.2 m、外沿斜下（看得出是一块台），里面的
    # 石板比院子的铺地浅一点（盲判第一轮：深灰平板，夜里像个坑）。不真抬高：抬到 0.6–1 m 要在 Terrain.heightAt
    # 里给它台面和石级、给 collision 加三面台壁，是已锁第 1、2 阶段的代码，先交主线（待办 ②）。人走上去脚下按院子
    # 铺地 0.05 m 算，石板面 0.1 m、边石 0.2 m，陷进去最多 15 cm，只在边石那一道。
    mx, my = MOON
    y0, y1 = -LIM_Y - my, -LIM_Y
    K, KZ = 0.4, 0.2
    q = [(-mx + K, y0 + K), (mx - K, y0 + K), (mx - K, y1), (-mx + K, y1)]
    P('moon').face([(x, y, MOON_Z) for x, y in q], [(x, y) for x, y in q], out=(0, 0, 1))
    g = P('granite')
    # 边石：外沿一道斜面（地面到 KZ，宽 0.12）、平顶、里沿落到石板面
    ring_ = [(-mx, y1), (-mx, y0), (mx, y0), (mx, y1)]
    inner = [(-mx + K, y1), (-mx + K, y0 + K), (mx - K, y0 + K), (mx - K, y1)]
    def towards(p_, q_, f): return (p_[0] + (q_[0] - p_[0]) * f, p_[1] + (q_[1] - p_[1]) * f)
    for k in range(3):
        a0, a1 = ring_[k], ring_[k + 1]
        i0, i1 = inner[k], inner[k + 1]
        m0, m1 = towards(a0, i0, 0.3), towards(a1, i1, 0.3)
        n = (a0[1] - a1[1], a1[0] - a0[0])              # 朝外（ring_ 顺着走，外在右手）
        n = (-n[0], -n[1]) if (n[0] * ((a0[0] + a1[0]) / 2) + n[1] * ((a0[1] + a1[1]) / 2 + (LIM_Y + my / 2))) < 0 else n
        L = math.hypot(a1[0] - a0[0], a1[1] - a0[1])
        g.quad((*a0, -0.02), (*a1, -0.02), (*m1, KZ), (*m0, KZ), [(0, 0), (L, 0), (L, 0.25), (0, 0.25)], out=(n[0], n[1], 0.6))
        g.quad((*m0, KZ), (*m1, KZ), (*i1, KZ), (*i0, KZ), [(0, 0.25), (L, 0.25), (L, 0.55), (0, 0.55)], out=(0, 0, 1))
        g.quad((*i0, KZ), (*i1, KZ), (*i1, MOON_Z), (*i0, MOON_Z), [(0, 0.6), (L, 0.6), (L, 0.75), (0, 0.75)], out=(-n[0], -n[1], 0))

def balustrade():
    """台基南面两头的石栏（_12、_34）：月台边到尽间为止（次间、梢间前面）是莲苞头望柱的石栏；尽间前面只有一道
    矮的素面石栏板，到台角前 0.6 m 收住（盲判第三轮：原来望柱石栏一直拦到台角，斜着看像拐过了东南角）。"""
    y = -LIM_Y + 0.3
    for s in (-1, 1):
        xs = [s * (MOON[0] + k * (IX - MOON[0]) / 3) for k in range(4)]
        for x in xs:
            box('granite', x - 0.11, x + 0.11, y - 0.11, y + 0.11, PLAT, PLAT + 1.0, uvm=True)
            P('granite').lathe((x, y), [(0.0, PLAT + 0.98), (0.1, PLAT + 1.0), (0.14, PLAT + 1.12), (0.12, PLAT + 1.24), (0.06, PLAT + 1.33), (0.0, PLAT + 1.37)], 6)
        for a, b in zip(xs, xs[1:]):
            x0, x1 = sorted((a, b))
            x0 += 0.11; x1 -= 0.11
            box('granite', x0, x1, y - 0.12, y + 0.12, PLAT, PLAT + 0.14, uvm=True)          # 地栿
            box('granite', x0, x1, y - 0.05, y + 0.05, PLAT + 0.14, PLAT + 0.72, uvm=True)   # 栏板
            box('granite', x0, x1, y - 0.07, y + 0.07, PLAT + 0.72, PLAT + 0.84, uvm=True)   # 扶手
        x0, x1 = sorted((s * (IX + 0.11), s * (LIM_X - 0.6)))
        box('granite', x0, x1, y - 0.1, y + 0.1, PLAT, PLAT + 0.45, uvm=True)               # 尽间前的矮石栏板


# ---------- 殿身 ----------
# 正面（南）九间：两头尽间黄墙；往里各两间黄矮墙上红褐木板、中间一扇格窗；正中三间格扇门（_15、_12、_37）。
FRONT = ['wall', 'window', 'window', 'door', 'door', 'door', 'window', 'window', 'wall']
BACK = ['wall', 'wall', 'wall', 'door', 'door', 'door', 'wall', 'wall', 'wall']   # 背面没照片：正中三间开门，余下黄墙
SIDES = ['wall', 'sidedoor', 'wall', 'wall', 'wall', 'wall']   # 两山（南起）：_33 东山墙第二间开门；西山没照片，照东山对称
DOOR_TOP = BEAM[0]
TF_BAY, TF_CROP_U, TF_CROP_V = 3.8, (0.11, 0.89), 4.05   # TempleFront 一格 3.8 m 宽：两边的红柱、上面的梁不要，只取门扇

def bay_wall(kind, p0, p1, outv, k):
    """p0 到 p1（平面上，外檐柱线）一间：从台面到额枋底。k 是第几间（格扇门每间换一种花）。"""
    p0, p1 = Vector((*p0, 0)), Vector((*p1, 0))
    L = (p1 - p0).length
    d = (p1 - p0) / L
    o = Vector(outv)
    def pt(t, z, off=0.0): return p0 + d * t + o * off + Vector((0, 0, z))
    def wallq(t0, t1, z0, z1, off=0.0):
        P('wall').quad(pt(t0, z0, off), pt(t1, z0, off), pt(t1, z1, off), pt(t0, z1, off),
                       [(t0 + k * 7.6, z0 - PLAT), (t1 + k * 7.6, z0 - PLAT), (t1 + k * 7.6, z1 - PLAT), (t0 + k * 7.6, z1 - PLAT)], out=o)
    if kind == 'wall':
        wallq(0, L, PLAT, DOOR_TOP)
    elif kind == 'door':
        u0, u1 = (k * TF_BAY + TF_CROP_U[0] * TF_BAY, k * TF_BAY + TF_CROP_U[1] * TF_BAY)
        P('door').quad(pt(0, PLAT), pt(L, PLAT), pt(L, DOOR_TOP), pt(0, DOOR_TOP), [(u0, 0.02), (u1, 0.02), (u1, TF_CROP_V), (u0, TF_CROP_V)], out=o)
        # 门槛：一道低的红木槛
        box_along('panel', p0, p1, o, 0.0, L, -0.02, 0.08, PLAT, PLAT + 0.18)
    elif kind == 'sidedoor':
        # 山墙上一间开门（_33 东山墙南起第二间）：黄墙中间一扇红褐板门，比一间窄、约墙高六成，门框凸出
        wallq(0, L, PLAT, DOOR_TOP)
        w, zt_ = 1.6, PLAT + 2.5
        t0, t1 = (L - w) / 2, (L + w) / 2
        P('panel').quad(pt(t0, PLAT, 0.01), pt(t1, PLAT, 0.01), pt(t1, zt_, 0.01), pt(t0, zt_, 0.01), out=o)
        for i in range(1, 5):
            t = t0 + w * i / 5
            P('groove').quad(pt(t - 0.018, PLAT, 0.016), pt(t + 0.018, PLAT, 0.016), pt(t + 0.018, zt_, 0.016), pt(t - 0.018, zt_, 0.016), out=o)
        fw = 0.12
        for a, b, c, e in [(t0 - fw, t1 + fw, zt_, zt_ + fw), (t0 - fw, t0, PLAT, zt_), (t1, t1 + fw, PLAT, zt_)]:
            box_along('bar', p0, p1, o, a, b, 0.0, 0.07, c, e)
    else:
        sill = PLAT + 1.0
        wallq(0, L, PLAT, sill)
        P('panel').quad(pt(0, sill), pt(L, sill), pt(L, DOOR_TOP), pt(0, DOOR_TOP), out=o)
        # 竖拼的木板：每 0.32 m 一道暗缝（_15、_34）
        nb = int(L / 0.32)
        for i in range(1, nb):
            t = L * i / nb
            P('groove').quad(pt(t - 0.018, sill, 0.006), pt(t + 0.018, sill, 0.006), pt(t + 0.018, DOOR_TOP, 0.006), pt(t - 0.018, DOOR_TOP, 0.006), out=o)
        # 格窗：正中一扇，窗框和窗棂凸出 4 cm，里面暗
        w, z0, z1 = 1.7, PLAT + 1.2, PLAT + 2.7
        t0, t1 = (L - w) / 2, (L + w) / 2
        P('void').quad(pt(t0, z0, 0.015), pt(t1, z0, 0.015), pt(t1, z1, 0.015), pt(t0, z1, 0.015), out=o)
        fw = 0.1
        for a, b, c, e in [(t0 - fw, t1 + fw, z0 - fw, z0), (t0 - fw, t1 + fw, z1, z1 + fw), (t0 - fw, t0, z0, z1), (t1, t1 + fw, z0, z1)]:
            box_along('bar', p0, p1, o, a, b, 0.0, 0.06, c, e)
        for i in range(1, 7):
            t = t0 + w * i / 7
            box_along('bar', p0, p1, o, t - 0.025, t + 0.025, 0.0, 0.045, z0, z1)
        for i in range(1, 5):
            z = z0 + (z1 - z0) * i / 5
            box_along('bar', p0, p1, o, t0, t1, 0.0, 0.04, z - 0.025, z + 0.025)

def box_along(m, p0, p1, o, t0, t1, off0, off1, z0, z1, top=True):
    """沿 p0→p1 那面墙的一块（t 沿墙、off 往外），只做朝外、朝上、朝下和两端（top=False 不要朝上那面：斗拱压在望板底下看不到）。"""
    d = (p1 - p0).normalized()
    r = P(m)
    def pt(t, off, z): return p0 + d * t + o * off + Vector((0, 0, z))
    c = pt((t0 + t1) / 2, (off0 + off1) / 2, (z0 + z1) / 2)
    qs = [(pt(t0, off1, z0), pt(t1, off1, z0), pt(t1, off1, z1), pt(t0, off1, z1)),
          (pt(t0, off0, z0), pt(t1, off0, z0), pt(t1, off1, z0), pt(t0, off1, z0)),
          (pt(t0, off0, z0), pt(t0, off1, z0), pt(t0, off1, z1), pt(t0, off0, z1)),
          (pt(t1, off0, z0), pt(t1, off1, z0), pt(t1, off1, z1), pt(t1, off0, z1))]
    if top: qs.append((pt(t0, off0, z1), pt(t1, off0, z1), pt(t1, off1, z1), pt(t0, off1, z1)))
    for q in qs:
        r.quad(*q, out=sum(q, Vector()) / 4 - c)

def ring(xs, ys):
    """柱网外圈的四条边：(起点, 终点, 朝外, 这一边的间)。南边从西往东。"""
    X, Y = xs[-1], ys[-1]
    return [('S', [(x, -Y) for x in xs], (0, -1, 0)), ('N', [(x, Y) for x in xs], (0, 1, 0)),
            ('E', [(X, y) for y in ys], (1, 0, 0)), ('W', [(-X, y) for y in ys], (-1, 0, 0))]

def body():
    k = 0
    for side, pts, o in ring(CX, CY):
        kinds = FRONT if side == 'S' else BACK if side == 'N' else SIDES
        for i, (a, b) in enumerate(zip(pts, pts[1:])):
            bay_wall(kinds[i], a, b, o, k); k += 1
        # 额枋：一道红，凸出 6 cm；墙往上补到下檐望板里（看不到）
        a, b = Vector((*pts[0], 0)), Vector((*pts[-1], 0))
        box_along('beam', a, b, Vector(o), -0.3, (b - a).length + 0.3, 0.0, 0.06, BEAM[0], BEAM[1])
        P('upwall').quad(a + Vector((0, 0, BEAM[1])), b + Vector((0, 0, BEAM[1])), b + Vector((0, 0, LO['ze'] + 0.4)), a + Vector((0, 0, LO['ze'] + 0.4)), out=o)
    # 外檐 30 根八角石柱，半嵌在墙里
    for x in CX:
        for y in CY:
            if x in (CX[0], CX[-1]) or y in (CY[0], CY[-1]):
                octa('column', x, y, 0.3, PLAT - 0.02, COL_TOP)
                # 柱础：低的一圈石
                octa('granite', x, y, 0.4, PLAT - 0.02, PLAT + 0.12)
                P('granite').face([(x + 0.4 * math.cos(math.pi / 8 + j * math.pi / 4), y + 0.4 * math.sin(math.pi / 8 + j * math.pi / 4), PLAT + 0.12) for j in range(8)],
                                  [(x + 0.4 * math.cos(math.pi / 8 + j * math.pi / 4), y + 0.4 * math.sin(math.pi / 8 + j * math.pi / 4)) for j in range(8)], out=(0, 0, 1))
    # 上层殿身：里圈柱线上一圈深色木墙（从下檐屋面底下起，砌到上檐里面）；不露红柱（盲判第二轮：白方孔的围脊加红柱，
    # 读成二楼的外廊）
    zt = LO['zt']
    for side, pts, o in ring(CX[1:-1], CY[1:-1]):
        a, b = Vector((*pts[0], 0)), Vector((*pts[-1], 0))
        P('upwall').quad(a + Vector((0, 0, zt - 0.5)), b + Vector((0, 0, zt - 0.5)), b + Vector((0, 0, UP['ze'] + 1.4)), a + Vector((0, 0, UP['ze'] + 1.4)), out=o)
        L = (b - a).length
        box_along('beam', a, b, Vector(o), -0.25, L + 0.25, 0.0, 0.06, UB - 0.22, UB)
        # 围脊（_15、_33）：深灰的脊身，顶上一窄条透空的菱格花砖（浅灰的格条、里面露出深色），每隔几米一块浅灰实板，
        # 最上一道深灰压顶；整道只有半米高（盲判第三轮：原来 0.8 m 一整条浅蓝白的实板，夜里像横在正面的一根白梁）
        box_along('ridge', a, b, Vector(o), -0.12, L + 0.12, 0.0, 0.12, zt - 0.15, zt + 0.42)
        box_along('ridge', a, b, Vector(o), -0.16, L + 0.16, -0.02, 0.16, zt + 0.42, zt + 0.5)
        lat = P('band')
        z0_, z1_ = zt + 0.2, zt + 0.4
        dv = (b - a).normalized()
        ov = Vector(o)
        n = max(1, round(L / 0.24))
        cw = L / n
        for i in range(n):
            t = i * cw
            if i % 14 in (6, 7):                                   # 实板
                p0 = a + dv * t + ov * 0.125
                lat.quad(p0 + Vector((0, 0, z0_)), p0 + dv * cw + Vector((0, 0, z0_)), p0 + dv * cw + Vector((0, 0, z1_)), p0 + Vector((0, 0, z1_)), out=ov)
                continue
            for (ta, za), (tb, zb_) in (((0, z0_), (cw, z1_)), ((0, z1_), (cw, z0_))):   # 一格一个 X，连起来是菱格
                pa = a + dv * (t + ta) + ov * 0.125 + Vector((0, 0, za))
                pb = a + dv * (t + tb) + ov * 0.125 + Vector((0, 0, zb_))
                e = (pb - pa).normalized()
                nrm = e.cross(ov).normalized() * 0.022
                lat.quad(pa - nrm, pb - nrm, pb + nrm, pa + nrm, out=ov)

# ---------- 斗拱 ----------
def brackets(xs, ys, z0, reach, tiers, per):
    """柱线上一圈斗拱，每间 per 朵（柱头一朵、补间 per-1 朵）。一朵（_02、_18、_40）：底下一个栌斗；贴墙两层横拱
    （泥道拱、上面更长的慢拱）；往外一跳一跳的华拱（一跳比一跳长、高一层），每跳拱头一个散斗、横一道拱（里面几跳是
    瓜子拱、最外一跳是长的令拱）。横拱一层层排满一圈（盲判第二轮：每间两朵、只有细华拱，像一排红细杆，中间露黑底）；
    横拱的长不过朵距的一半，彼此不叠。"""
    for side, pts, o in ring(xs, ys):
        o = Vector(o)
        a, b = Vector((*pts[0], 0)), Vector((*pts[-1], 0))
        d = (b - a).normalized()
        L = (b - a).length
        sets = []
        for p, q in zip(pts, pts[1:]):
            t0 = (Vector((*p, 0)) - a).length; t1 = (Vector((*q, 0)) - a).length
            sets += [(t0 + (t1 - t0) * i / per, (t1 - t0) / per) for i in range(per)]
        sets.append((L, sets[-1][1]))
        for t, gap in sets:
            c = a + d * t
            hw = lambda want: min(want, gap * 0.47)
            def bx(t0_, t1_, o0, o1, za, zb): box_along('bracket', c, c + d, o, t0_, t1_, o0, o1, za, zb, top=False)
            bx(-0.2, 0.2, -0.08, 0.3, z0, z0 + 0.22)                                   # 栌斗
            h1 = hw(0.62)
            bx(-h1, h1, 0.0, 0.14, z0 + 0.22, z0 + 0.4)                                # 泥道拱
            h2 = hw(0.9)
            bx(-h2, h2, 0.0, 0.14, z0 + 0.46, z0 + 0.64)                               # 慢拱
            for k in range(tiers):
                zt = z0 + 0.22 + k * 0.24
                out = reach * (k + 1) / tiers
                bx(-0.075, 0.075, 0.0, out, zt, zt + 0.2)                               # 华拱
                bx(-0.15, 0.15, out - 0.25, out + 0.03, zt + 0.2, zt + 0.32)            # 散斗
                hk = hw(0.72 if k == tiers - 1 else 0.5)                                # 令拱 / 瓜子拱
                bx(-hk, hk, out - 0.19, out - 0.05, zt + 0.2, zt + 0.37)

# ---------- 屋面 ----------
def eave_ring(R, half_x_pts, half_y_pts):
    """一圈檐口：四面的分点（a 沿檐口），起翘后的点；檐口板（上一道深灰瓦头、下一道红连檐），檐底望板贴到柱线。"""
    rings = {}
    for side in 'SNEW':
        A = half_x_pts if side in 'SN' else half_y_pts
        pts = [lifted((*face_pt(side, a, 0, R), R['ze']), R) for a in A]
        rings[side] = (A, pts)
        o = OUTS[side]
        for j in range(len(A) - 1):
            e0, e1 = pts[j], pts[j + 1]
            m0, m1 = e0 - Vector((0, 0, 0.18)), e1 - Vector((0, 0, 0.18))
            b0, b1 = e0 - Vector((0, 0, R['lip'])), e1 - Vector((0, 0, R['lip']))
            P('eaveedge').quad(m0, m1, e1, e0, out=(o[0], o[1], 0))
            P('lip').quad(b0, b1, m1, m0, out=(o[0], o[1], 0))
            # 望板：从檐口板底贴回柱线；贴柱线那条边跟着翼角抬一半（方塔：角下不垂下一片黑鳍）
            def wall_pt(a, e):
                sx = R['wx'] / R['ex'] if side in 'SN' else R['wy'] / R['ey']
                fx, fy = face_pt(side, a * sx, 0, R)
                if side in 'SN': fy = math.copysign(R['wy'], fy)
                else: fx = math.copysign(R['wx'], fx)
                return Vector((fx, fy, R['soff_in'] + 0.5 * (e.z - R['ze'])))
            w0, w1 = wall_pt(A[j], e0), wall_pt(A[j + 1], e1)
            P('soffit').quad(b0, b1, w1, w0, out=(0, 0, -1))
    return rings

def corner_tip(R, sx, sy, size):
    """戗脊到檐角往外、往上挑一截收尖的翘头。"""
    c = lifted((sx * R['ex'], sy * R['ey'], R['ze']), R) + Vector((0, 0, 0.02))
    d = Vector((sx, sy, 0)).normalized()
    # 短短一翘（_21：戗脊顺着檐角的弧上去，头上只挑一小截；盲判第二轮：下檐的甩成一只往上的长钩，像牛角）
    # 上檐的翘头陡一些、尖一些（盲判第三轮：上檐角只缓缓抬一点、头是钝的，比 _15、_12 低得多），下檐的不变
    r1, r2 = R.get('tip', (0.18, 0.14))
    c1 = c + d * size * 0.45 + Vector((0, 0, size * r1))
    c2 = c1 + d * size * 0.22 + Vector((0, 0, size * r2))
    bar('ridge', c - d * 0.2, c1, 0.3, 0.3, wq=0.22, hq=0.22, bottom=True)
    bar('ridge', c1, c2, 0.22, 0.22, wq=0.1, hq=0.1, bottom=True)
    return c

def corner_beam(R, sx, sy, bell=False):
    """翼角底下的角梁：从墙角斜出到檐角，梁头露在檐角下面（_21）；上檐的梁头下挂一只铃。"""
    c = lifted((sx * R['ex'], sy * R['ey'], R['ze']), R) - Vector((0, 0, R['lip'] + 0.3))
    w = Vector((sx * R['wx'], sy * R['wy'], R['soff_in'] + 0.5 * R['U'] - 0.3))
    d = Vector((sx, sy, 0)).normalized()
    tip = c - d * 0.15
    bar('beam', w, tip, 0.26, 0.3, bottom=True)
    if bell:
        h = c - d * 0.05                           # 挂在梁头尽处、翼角尖底下，挂绳 0.3 m（盲判第三轮：挂在梁头往里，斜看像挂在山花底下）
        bar('bell', h - Vector((0, 0, 0.3)), h - Vector((0, 0, 0.3)) + d * 0.02, 0.03, 0.3)
        bz = h.z - 0.3
        P('bell').lathe((h.x, h.y), [(0.0, bz - 0.32), (0.14, bz - 0.32), (0.1, bz - 0.18), (0.08, bz - 0.05), (0.03, bz)], 8)

def lower_roof():
    R = LO
    AX, AY = along(R['ex'], corner=R['Lc']), along(R['ey'], corner=R['Lc'])
    NR = 10                                # 行距 0.56 m：披檐一行行往里收，靠角的瓦面是斜的，u 也不能跨图格
    ds = [R['run'] * k / NR for k in range(NR + 1)]
    for side in 'SNEW':
        A = AX if side in 'SN' else AY
        half = R['ex'] if side in 'SN' else R['ey']
        rows = []
        for d in ds:
            row = []
            for a in A:
                aa = a * (half - d) / half
                x, y = face_pt(side, aa, d, R)
                p = Vector((x, y, zlow(d)))
                row.append((aa, lifted(p, R), p))
            rows.append(row)
        tile_grid(rows, OUTS[side])
    eave_ring(R, AX, AY)
    # 戗脊：从檐角顺着 45° 的戗到上层墙角
    for sx in (-1, 1):
        for sy in (-1, 1):
            pts = [lifted((sx * (R['ex'] - d), sy * (R['ey'] - d), zlow(d)), R) for d in ds]
            for p, q in zip(pts, pts[1:]):
                bar('ridge', p - Vector((0, 0, 0.06)), q - Vector((0, 0, 0.06)), 0.3, 0.36)
            corner_tip(R, sx, sy, 0.6)
            corner_beam(R, sx, sy)

def upper_roof():
    R = UP
    ex, ey = R['ex'], R['ey']
    AX = along(ex, corner=R['Lc'])
    AY = along(ey, corner=R['Lc'])
    ds_skirt = [SIDE * k / 9 for k in range(10)]   # 披檐 5 m 深：9 行，靠角一行行往里收，瓦的 u 不跨图格
    ds_top = [SIDE + (ey - SIDE) * k / 9 for k in range(10)]
    xs_top = [a * XG / ex for a in AX]
    xs_top = [-(XG + OVH)] + xs_top + [XG + OVH]
    for side in 'SN':
        rows = []
        for d in ds_skirt:
            row = []
            for a in AX:
                aa = a * (ex - d) / ex
                x, y = face_pt(side, aa, d, R)
                p = Vector((x, y, zup(d)))
                row.append((aa, lifted(p, R), p))
            rows.append(row)
        tile_grid(rows, OUTS[side])
        # 山花脚以上：前后坡一直到正脊，两头在山花外再出 OVH（出际）；底下那一行和披檐最上一行的点一样（不留 T 字缝）
        rows = []
        for d in ds_top:
            row = []
            for a in xs_top:
                x, y = face_pt(side, a, d, R)
                p = Vector((x, y, zup(d)))
                row.append((a, lifted(p, R), p))
            rows.append(row)
        tile_grid(rows, OUTS[side])
        sy = -1 if side == 'S' else 1
        # 出际那一条的底面、搏风板（红），沿坡从山花脚到正脊
        for sx in (-1, 1):
            edge = [lifted((sx * (XG + OVH), sy * (ey - d), zup(d)), R) for d in ds_top]
            inner = [lifted((sx * XG, sy * (ey - d), zup(d)), R) for d in ds_top]
            for k in range(len(edge) - 1):
                P('soffit').quad(edge[k] - Vector((0, 0, 0.12)), edge[k + 1] - Vector((0, 0, 0.12)), inner[k + 1] - Vector((0, 0, 0.12)), inner[k] - Vector((0, 0, 0.12)), out=(0, 0, -1))
                P('lip').quad(edge[k], edge[k + 1], edge[k + 1] - Vector((0, 0, 0.45)), edge[k] - Vector((0, 0, 0.45)), out=(sx, 0, 0))
            # 垂脊：沿出际边往里 0.25 m，从正脊到山花脚
            vr = [lifted((sx * (XG + OVH - 0.25), sy * (ey - d), zup(d)), R) for d in ds_top]
            for p, q in zip(vr, vr[1:]):
                bar('ridge', p - Vector((0, 0, 0.05)), q - Vector((0, 0, 0.05)), 0.34, 0.42)
    for side in 'EW':
        rows = []
        for d in ds_skirt:
            row = []
            for a in AY:
                aa = a * (ey - d) / ey
                x, y = face_pt(side, aa, d, R)
                p = Vector((x, y, zup(d)))
                row.append((aa, lifted(p, R), p))
            rows.append(row)
        tile_grid(rows, OUTS[side])
        # 山花：x = ±XG 的红三角，底边插进披檐 0.2 m（不留缝），顶边贴着前后坡的底
        sx = 1 if side == 'E' else -1
        g = P('gable')
        zb = zup(SIDE) - 0.2
        ys = [-(ey - d) for d in ds_top] + [ey - d for d in reversed(ds_top[:-1])]
        top = [lifted((sx * XG, y, zup(ey - abs(y)) - 0.08), R) for y in ys]
        for p, q in zip(top, top[1:]):
            g.quad(Vector((p.x, p.y, zb)), Vector((q.x, q.y, zb)), q, p, out=(sx, 0, 0))
    eave_ring(R, AX, AY)
    # 戗脊：檐角到山花脚
    for sx in (-1, 1):
        for sy in (-1, 1):
            pts = [lifted((sx * (ex - d), sy * (ey - d), zup(d)), R) for d in ds_skirt]
            for p, q in zip(pts, pts[1:]):
                bar('ridge', p - Vector((0, 0, 0.06)), q - Vector((0, 0, 0.06)), 0.34, 0.42)
            corner_tip(R, sx, sy, 0.9)
            # 不挂铃：_21、_40 的铃挂在角梁下，可游戏里斜看檐角，前后檐在角上交成一个尖，铃怎么挪都像挂在山花底下
            # （盲判第二、三轮都挑了；挪到角尖底下也一样），删了
            corner_beam(R, sx, sy)

def main_ridge():
    """正脊：透空的花脊（_29–_31）：深灰的底、浅灰镂空板（暗孔、红褐小方块）、深灰的顶；两头卷尾龙吻，正中葫芦上一把铁三叉戟。"""
    zr = UP['zr']
    xe = XG + OVH - 0.1
    box('ridge', -xe, xe, -0.38, 0.38, zr - 0.8, zr + 0.25)
    box('band', -xe + 0.6, xe - 0.6, -0.2, 0.2, zr + 0.25, RIDGE_TOP - 0.35)
    box('ridge', -xe, xe, -0.3, 0.3, RIDGE_TOP - 0.35, RIDGE_TOP)
    # 脊身（_30）：一块块长的花板（深色边框，浅灰的板上一排深色团花），板和板之间嵌一块红褐小方砖（盲判第三轮：
    # 原来一排等距的小方孔，像窗或琴键）
    za, zb_ = zr + 0.4, RIDGE_TOP - 0.5
    PW, BW = 1.7, 0.5                               # 花板长、方砖宽
    span = 2 * xe - 1.2
    n = max(1, round((span - BW) / (PW + BW)))
    unit = (span - BW) / n
    pw = unit - BW
    def face_q(m, x0_, x1_, z0_, z1_, y):
        s_ = 1 if y > 0 else -1
        P(m).quad((x0_, y, z0_), (x1_, y, z0_), (x1_, y, z1_), (x0_, y, z1_), out=(0, s_, 0))
    for y in (-0.21, 0.21):
        for i in range(n + 1):
            xb = -xe + 0.6 + i * unit
            face_q('redblock', xb + 0.06, xb + BW - 0.06, za + 0.08, zb_ - 0.08, y)
            if i == n: break
            x0_, x1_ = xb + BW + 0.1, xb + BW + pw - 0.1
            z0_, z1_, f = za + 0.12, zb_ - 0.12, 0.06
            for a_, b_, c_, e_ in ((x0_, x1_, z0_, z0_ + f), (x0_, x1_, z1_ - f, z1_), (x0_, x0_ + f, z0_, z1_), (x1_ - f, x1_, z0_, z1_)):
                face_q('hole', a_, b_, c_, e_, y * 1.01)          # 花板的深色边框，里面是浅灰的板
            k = 4
            for j in range(k):
                cxp = x0_ + (x1_ - x0_) * (j + 0.5) / k
                cz = (za + zb_) / 2
                face_q('hole', cxp - 0.1, cxp + 0.1, cz - 0.1, cz + 0.1, y * 1.01)   # 板上一排深色团花
    # 龙吻（_12、_15、_21、_34）：灰色，底下一个龙头朝里张大嘴咬住正脊，头顶上立起一片卷尾：外沿一排锯齿鳍，顶上卷成
    # 一盘螺旋（盲判第二轮：只有一块白螺旋板，看不出龙头，比照片白）。龙头厚 0.96 m，卷尾厚 0.4 m，两面画深灰的
    # 螺旋线和眼睛。u 往外（脊头）为正，z 从 zb 起。
    # 盲判第三轮：从正面看像一只蹲着的灰兔：龙头比脊身还薄，下颚藏在脊里，只露出头顶和卷尾。现在龙头厚 0.96 m（比脊身
    # 宽），嘴张开：上颚压在脊顶上、下颚包在脊身外面，脊头含在嘴里；外轮廓多几点，圆一些。
    HEAD = [(0.5, -0.75), (-0.3, -0.75), (-0.85, -0.6), (-1.25, -0.35), (-1.5, -0.05), (-1.42, 0.12), (-1.15, 0.1),
            (-0.85, 0.22), (-0.55, 0.42), (-0.4, 0.62), (-0.75, 0.98), (-1.15, 1.08), (-1.5, 1.12), (-1.68, 1.28),
            (-1.62, 1.48), (-1.38, 1.6), (-1.05, 1.62), (-0.82, 1.82), (-0.5, 1.96), (-0.15, 1.98), (0.2, 1.88),
            (0.45, 1.62), (0.58, 1.2), (0.6, 0.4)]
    PLUME = [(-0.95, -0.55), (0.35, -0.55), (0.35, 0.2), (0.58, 0.32), (0.4, 0.48), (0.64, 0.66), (0.44, 0.82), (0.68, 1.02),
             (0.47, 1.17), (0.66, 1.4), (0.46, 1.52), (0.58, 1.72), (0.5, 1.98), (0.3, 2.22), (0.0, 2.32), (-0.32, 2.22),
             (-0.52, 1.98), (-0.52, 1.68), (-0.34, 1.46), (-0.4, 1.18), (-0.56, 0.9), (-0.6, 0.58), (-0.98, 0.42),
             (-1.02, 0.16), (-0.72, 0.08), (-1.0, -0.12)]
    PS, PZ = 1.05, 1.5                              # 卷尾放大 1.05，底落在龙头后脑里；龙头缩 0.72，嘴的中间对着脊顶
    HS, HZ = 0.72, 0.468                            # （_30：龙头只有脊高，身子和卷尾占了大半，盲判第三轮复看：头太大像鸟头）
    def slab(m, pts, T):
        front = [Vector((x, -T, z)) for x, z in pts]
        back = [Vector((x, T, z)) for x, z in pts]
        w = P(m)
        w.face(front, out=(0, -1, 0)); w.face(back, out=(0, 1, 0))
        n = len(front)
        area = sum(front[k].x * front[(k + 1) % n].z - front[(k + 1) % n].x * front[k].z for k in range(n))
        ccw = 1 if area > 0 else -1
        for k in range(n):
            a, b = front[k], front[(k + 1) % n]
            e = b - a
            w.quad(a, b, back[(k + 1) % n], back[k], out=Vector((e.z, 0, -e.x)) * ccw)   # 逆时针走的多边形，边的右手是外面
    for s_ in (-1, 1):
        x0 = s_ * (xe - 0.5)
        zb = RIDGE_TOP - 0.9                        # 正脊顶在龙头 z 0.9：下颚在脊顶下、上颚在上，脊头含在嘴里
        def place(pts, sc=1.0, dz=0.0):
            out = [(x0 + s_ * u * sc, zb + dz + z * sc) for u, z in pts]
            return out[::-1] if s_ < 0 else out
        slab('wen', place(HEAD, HS, HZ), 0.48)
        slab('wen', place(PLUME, PS, PZ), 0.2)
        # 两根龙须（_30）：从鼻头往里、往上弯出去的细铁丝
        for dy, pts in ((-0.25, [(-1.62, 1.45), (-1.9, 1.75), (-2.05, 1.7), (-2.3, 2.05), (-2.55, 2.15)]),
                        (0.25, [(-1.6, 1.5), (-1.8, 1.95), (-1.98, 1.92), (-2.1, 2.3), (-2.35, 2.45)])):
            q = [Vector((x0 + s_ * u * HS, dy, zb + HZ + z * HS)) for u, z in pts]
            for a_, b_ in zip(q, q[1:]):
                bar('iron', a_, b_, 0.035, 0.035, bottom=True)
        sp = P('wenline')
        for yy, oy in ((-0.49, -1), (0.49, 1)):     # 眼睛
            ex_, ez = x0 + s_ * -0.85 * HS, zb + HZ + 1.55 * HS
            sp.quad((ex_ - 0.09, yy, ez - 0.07), (ex_ + 0.09, yy, ez - 0.07), (ex_ + 0.09, yy, ez + 0.07), (ex_ - 0.09, yy, ez + 0.07), out=(0, oy, 0))
        # 螺旋线：圆心在卷尾顶上那盘的中间，1.5 圈从外往里
        cxs, czs = x0, zb + PZ + 1.78 * PS
        for yy, oy in ((-0.21, -1), (0.21, 1)):
            prev = None
            for m in range(0, 19):
                th = math.pi * 0.5 + s_ * m * (3 * math.pi / 18)
                r = (0.44 - 0.33 * m / 18) * PS
                q = (cxs + r * math.cos(th), czs + r * math.sin(th))
                if prev:
                    (xa, za), (xb, zb2) = prev, q
                    da = Vector((xa - cxs, 0, za - czs)).normalized(); db = Vector((xb - cxs, 0, zb2 - czs)).normalized()
                    sp.quad(Vector((xa, yy, za)) - da * 0.035, Vector((xb, yy, zb2)) - db * 0.035, Vector((xb, yy, zb2)) + db * 0.035, Vector((xa, yy, za)) + da * 0.035, out=(0, oy, 0))
                prev = q
    # 正中：座、葫芦、铁三叉戟（_29–_31：中间一股高、两边两股往外再往上弯；盲判第二轮：细得远看像十字架）
    z = RIDGE_TOP
    P('gourd').lathe((0, 0), [(0.0, z), (0.45, z), (0.4, z + 0.15), (0.22, z + 0.25), (0.38, z + 0.45), (0.4, z + 0.6), (0.3, z + 0.78), (0.15, z + 0.86),
                              (0.24, z + 0.98), (0.2, z + 1.1), (0.08, z + 1.18), (0.0, z + 1.2)], 10)
    z += 1.15
    def prong(pts, r):
        """xz 平面上的一串点，方截面（边长 2r）的一根铁条。"""
        pts = [Vector((x, 0, zz)) for x, zz in pts]
        for a, b in zip(pts, pts[1:]):
            dd = (b - a).normalized()
            n = Vector((dd.z, 0, -dd.x)) * r
            yv = Vector((0, r, 0))
            q = [a - n - yv, a + n - yv, b + n - yv, b - n - yv]
            q2 = [a - n + yv, a + n + yv, b + n + yv, b - n + yv]
            pr = P('iron')
            pr.quad(*q, out=(0, -1, 0)); pr.quad(*q2, out=(0, 1, 0))
            pr.quad(q[0], q[3], q2[3], q2[0], out=-n); pr.quad(q[1], q[2], q2[2], q2[1], out=n)
    box('iron', -0.08, 0.08, -0.08, 0.08, z, z + 1.0)                      # 杆
    box('iron', -0.52, 0.52, -0.08, 0.08, z + 0.88, z + 1.04, bottom=True)  # 横档
    prong([(0.0, z + 1.0), (0.0, z + 1.8)], 0.075)                          # 中股
    P('iron').lathe((0, 0), [(0.15, z + 1.8), (0.0, z + 2.15)], 4)
    for sx in (-1, 1):
        prong([(sx * 0.46, z + 0.96), (sx * 0.6, z + 1.18), (sx * 0.58, z + 1.42), (sx * 0.47, z + 1.62)], 0.07)
        P('iron').lathe((sx * 0.45, 0), [(0.11, z + 1.6), (0.0, z + 1.85)], 4)
    return z + 2.15

def plaque():
    """上下檐之间正中挂一块蓝底金边的竖匾，往前倾一点，下半挡在下檐屋面和围脊前面（_12、_18）；匾上竖写金字「三清殿」
    （盲判第二轮：三块浅色空块，像一扇窗）。字是一笔笔的金条，远看读得出笔画。"""
    y0 = -(IY + 2.0)                       # 在上檐斗拱（伸到 IY + 1.9）前面
    w, z0, z1, tilt = 1.3, 8.4, 11.1, 0.2
    def pt(x, z, off=0.0):
        f = (z - z0) / (z1 - z0)
        return Vector((x, y0 - tilt * f - off, z))
    P('plaque').quad(pt(-w / 2, z0), pt(w / 2, z0), pt(w / 2, z1), pt(-w / 2, z1), out=(0, -1, 0.3))
    g = P('gold')
    b = 0.1
    for xa, xb, za, zb in [(-w / 2, w / 2, z0, z0 + b), (-w / 2, w / 2, z1 - b, z1), (-w / 2, -w / 2 + b, z0, z1), (w / 2 - b, w / 2, z0, z1)]:
        g.quad(pt(xa, za, 0.02), pt(xb, za, 0.02), pt(xb, zb, 0.02), pt(xa, zb, 0.02), out=(0, -1, 0.3))
    # 三个字，各占 0.9 × 0.72 的一格（单位格 0–1，y 朝上），笔画是线段
    CH = [
        [((0.2, 0.86), (0.8, 0.86)), ((0.28, 0.52), (0.72, 0.52)), ((0.08, 0.14), (0.92, 0.14))],                          # 三
        [((0.08, 0.88), (0.2, 0.78)), ((0.04, 0.6), (0.17, 0.52)), ((0.05, 0.08), (0.2, 0.36)),                              # 清：氵
         ((0.36, 0.92), (0.9, 0.92)), ((0.4, 0.8), (0.86, 0.8)), ((0.3, 0.67), (0.96, 0.67)), ((0.63, 1.0), (0.63, 0.67)),    # 龶
         ((0.42, 0.56), (0.42, 0.04)), ((0.42, 0.56), (0.86, 0.56)), ((0.86, 0.56), (0.86, 0.04)), ((0.86, 0.04), (0.76, 0.08)),  # 月
         ((0.42, 0.4), (0.86, 0.4)), ((0.42, 0.25), (0.86, 0.25))],
        [((0.08, 0.92), (0.48, 0.92)), ((0.48, 0.92), (0.48, 0.78)), ((0.08, 0.78), (0.48, 0.78)), ((0.08, 0.92), (0.02, 0.04)),  # 殿：尸
         ((0.16, 0.62), (0.48, 0.62)), ((0.24, 0.7), (0.24, 0.42)), ((0.4, 0.7), (0.4, 0.42)), ((0.13, 0.42), (0.5, 0.42)),       # 共
         ((0.22, 0.32), (0.14, 0.16)), ((0.38, 0.32), (0.48, 0.16)),
         ((0.62, 0.92), (0.62, 0.66)), ((0.62, 0.92), (0.84, 0.92)), ((0.84, 0.92), (0.84, 0.66)), ((0.84, 0.66), (0.96, 0.66)),  # 殳：几
         ((0.58, 0.52), (0.9, 0.52)), ((0.9, 0.52), (0.6, 0.04)), ((0.66, 0.4), (0.96, 0.04))],                                  # 又
    ]
    cw, chh, sw = 0.9, 0.7, 0.075
    for k, strokes in enumerate(CH):
        bx_, bz_ = -cw / 2, z1 - 0.15 - (k + 1) * chh - k * 0.1
        for (ua, va), (ub, vb) in strokes:
            ax, az = bx_ + ua * cw, bz_ + va * chh
            bx2, bz2 = bx_ + ub * cw, bz_ + vb * chh
            dv = Vector((bx2 - ax, bz2 - az))
            if dv.length < 1e-6: continue
            dv.normalize()
            nx, nz = -dv.y * sw / 2, dv.x * sw / 2
            ax -= dv.x * sw / 2; az -= dv.y * sw / 2; bx2 += dv.x * sw / 2; bz2 += dv.y * sw / 2
            g.quad(pt(ax - nx, az - nz, 0.025), pt(bx2 - nx, bz2 - nz, 0.025), pt(bx2 + nx, bz2 + nz, 0.025), pt(ax + nx, az + nz, 0.025), out=(0, -1, 0.3))
    # 匾的厚和背后的挂杆
    box('plaque', -w / 2, w / 2, y0 + 0.02, y0 + 0.3, z1 - 0.12, z1 - 0.02)

def lanterns():
    """下檐正面挂一排红灯笼（_12、_15）：挂在两柱之间、檐下（盲判第一轮：挂在柱子正前方，和柱身叠在一起）；
    两边的格扇门间、格窗间各一盏，正中一间不挂（匾和正门的轴线）。"""
    y = -(OY + 0.9)
    mids = [(CX[i] + CX[i + 1]) / 2 for i in range(9)]
    for x in (mids[1], mids[2], mids[3], mids[5], mids[6], mids[7]):
        top = LO['soff_in'] - 0.2
        bar('iron', Vector((x, y, top)), Vector((x, y + 0.02, top)), 0.03, LO['soff_in'] + 0.3 - top)
        P('gold').lathe((x, y), [(0.0, top - 0.12), (0.18, top - 0.12), (0.18, top), (0.0, top)], 8)
        prof = [(0.17, top - 0.12)]
        for k in range(1, 6):
            th = math.pi * k / 6
            prof.append((0.17 + 0.25 * math.sin(th), top - 0.12 - 0.7 * (1 - math.cos(th)) / 2))
        prof.append((0.17, top - 0.82))
        P('lantern').lathe((x, y), prof, 10)
        P('gold').lathe((x, y), [(0.0, top - 0.82), (0.17, top - 0.82), (0.17, top - 0.92), (0.0, top - 0.92)], 8)
        P('lantern').lathe((x, y), [(0.05, top - 0.92), (0.07, top - 1.2), (0.0, top - 1.22)], 6)

plinth()
steps()
balustrade()
body()
brackets(CX, CY, COL_TOP, 0.95, 2, 2)
brackets(CX[1:-1], CY[1:-1], UB, 1.9, 3, 3)
lower_roof()
upper_roof()
zt = main_ridge()
plaque()
lanterns()

objs = []
for name, part in PARTS.items():
    if not part.bm.faces:
        part.bm.free(); continue
    bmesh.ops.remove_doubles(part.bm, verts=part.bm.verts, dist=1e-4)
    me = bpy.data.meshes.new(name)
    part.bm.to_mesh(me); part.bm.free()
    me.materials.append(mat(name))
    o = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(o)
    objs.append(o)

# ---------- 导出 ----------
out = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'public', 'models', 'sanqing.glb'))
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_yup=True, export_apply=False,
                          export_normals=False, export_tangents=False, export_texcoords=True,
                          export_materials='EXPORT', export_extras=False, export_cameras=False, export_lights=False)
tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in objs)
allv = [o.matrix_world @ v.co for o in objs for v in o.data.vertices]
top = max(v.z for v in allv)
low = [v for v in allv if v.z <= PLAT + 1e-3 and not (v.y < -LIM_Y - 1e-3)]       # 台基和它以下（月台、石级在占地前面，另算）
xy = (max(abs(v.x) for v in low), max(abs(v.y) for v in low))
front = min(v.y for v in allv)
wide = (max(abs(v.x) for v in allv), max(abs(v.y) for v in allv if v.z > 2))
ridge = max(v.co.z for o in objs if o.name == 'ridge' for v in o.data.vertices)
print(f'SANQING triangles {tris} objects {len(objs)} top {top:.2f} m, ridge {ridge:.2f} m, plinth |x| {xy[0]:.2f} |y| {xy[1]:.2f} (limit {LIM_X}, {LIM_Y}), '
      f'eaves |x| {wide[0]:.2f} |y| {wide[1]:.2f}, front {front:.2f}, size {os.path.getsize(out)} B')
print('SQ heights: lower eave', LO['ze'], 'upper eave', UP['ze'], 'gable foot', round(zup(SIDE), 2), 'ridge tiles', UP['zr'], 'ridge top', RIDGE_TOP,
      'upper pitch (mean)', round(math.degrees(math.atan((UP['zr'] - UP['ze']) / UP['ey'])), 1), 'deg')
assert xy[0] <= LIM_X + 1e-4 and xy[1] <= LIM_Y + 1e-4, f'台基伸出占地：{xy}'
assert abs(ridge - RIDGE_TOP) < 0.01, f'正脊顶 {ridge:.2f} 不是 {RIDGE_TOP}'
assert tris < 30000, f'三角形 {tris} 过 3 万'
print('SQ parts', sorted(((sum(len(p.vertices) - 2 for p in o.data.polygons), o.name) for o in objs), reverse=True)[:12])
