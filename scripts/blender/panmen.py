# 盘门城楼（盘门景区，一级地标，ISSUES B204）：瓮城西墙城楼台上的重檐歇山城楼（照真的 0.7 缩：真的 15.48 × 8.65 m、
# 高 11.3 m），连台身上的零碎：院子一面的「盤門」石匾框和两道斜撑扶壁、台脚一道花岗石、背面爬山虎、北头的旗杆。
# 用 Blender 后台生成并导出 glb（照三清殿 B201 的做法，帮手函数照抄 sanqing_hall.py）。
#   blender -b -P scripts/blender/panmen.py   -> public/models/panmen.glb
#
# 坐标（城楼的框）：X 沿城楼台的长向往北（游戏 ramparts 框的 -u），Y 往西（-w，城外），Z 上，原点在城楼台中心的地面；
# 院子一面（「水陆萦迴」，东）是 -Y，背面（「吴中锁钥」，西）是 +Y。游戏里转 90° 放（landmarkGates.ts「盘门」段）。
# 城楼台（ramparts.ts PAN_BASES 盘门）：半长 14、半宽 6.5、高 8.2；内陆门在 X = -2.6，半宽 2.1，起拱 3.2（拱顶 5.3）。
# 城楼（ramparts.ts PAN_TOWER，碰撞、能走的台面照它）：外圈柱线半长 5.4、半宽 3.0，台座 0.3 高、外出 1.2 m；
#   下层柱高 3.2，上层墙半长 4.4、半宽 2.2；檐口 3.55 / 6.35，正脊 7.9（真的 11.3 × 0.7）。照片 pm_commons_58（院子看
#   正面）、_07（城外看背面）、_05（瓮城东北角看）。
#
# 只导位置、UV（米）、材质名；法线由游戏按面重算，颜色取材质的底色（线性）。
# 材质名游戏这样认（buildings.ts PANMEN_KINDS）：tile 瓦面、stone 台座、granite 台脚花岗石和石匾、brick 扶壁和匾框，
# 别的是实色。夜里只照背面（buildings.ts PANMEN_FLOOD）。
import bpy, bmesh, math, os, random
from mathutils import Vector

bpy.ops.wm.read_factory_settings(use_empty=True)

def lin(r, g, b):
    """照片取的 sRGB（0–255）换成线性。"""
    return tuple((c / 255) ** 2.2 for c in (r, g, b))

COL = {
    'tile': (0.80, 0.80, 0.80),     # 瓦面：小青瓦图集
    'stone': (0.80, 0.80, 0.78),    # 城楼的石台座：条石图集
    'granite': (0.80, 0.80, 0.78),  # 台脚一道花岗石、石匾（_07、_58）
    'brick': (0.80, 0.80, 0.80),    # 扶壁、匾框：城砖（条石图压灰，同城墙）
    'column': lin(128, 40, 30),     # 红柱（_58：暗红）
    'plaster': lin(112, 116, 120),  # 下层的墙：灰（_58、_07 都是青灰的墙）
    'void': lin(40, 30, 26),        # 格窗里面
    'bar': lin(92, 44, 32),         # 格窗的框和棂：深褐红
    'couplet': lin(26, 24, 24),     # 柱上的黑楹联板
    'beam': lin(132, 44, 32),       # 额枋、角梁：红
    'upwall': lin(96, 40, 32),      # 上层的木墙：深红褐（_58）
    'soffit': lin(120, 50, 38),     # 檐底：暗红
    'bracket': lin(120, 46, 36),    # 檐下斗拱
    'lip': lin(110, 38, 28),        # 连檐、搏风板：红
    'eaveedge': lin(60, 62, 66),    # 檐口瓦头：深灰
    'ridge': lin(70, 72, 76),       # 脊：深灰
    'gable': lin(120, 44, 32),      # 山花：红
    'wen': lin(120, 122, 124),      # 正脊两头的卷尾、正中的圆盘：灰
    'lantern': lin(200, 36, 28),    # 红灯笼
    'gold': lin(196, 150, 60),      # 灯笼的箍
    'ivy': lin(70, 96, 46),         # 爬山虎（_07 背面一大片）：三种绿
    'ivy2': lin(96, 124, 58),
    'ivy3': lin(52, 74, 38),
    'pole': lin(56, 46, 40),        # 旗杆：深褐
    'flag': lin(210, 120, 40),      # 杏黄旗（_05）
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

UV_MATS = ('tile', 'stone', 'granite', 'brick', 'column')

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


# ---------- 尺寸（城楼本身，原点在城楼台顶面；最后整个抬到 H） ----------
H = 8.2                                    # 城楼台顶（ramparts.ts CITY_WALL.height）
PLAT = 0.3                                 # 城楼台座高（PAN_TOWER.plinth）
PAD = 1.2                                  # 台座比外圈柱线外出（TOWER_PLINTH_PAD）
OX, OY = 5.4, 3.0                          # 外圈柱线（PAN_TOWER hl、hw）
IX, IY = 4.4, 2.2                          # 里圈墙线（上层墙，PAN_TOWER upHl、upHw）
CX = [-5.4, -4.4, -1.5, 1.5, 4.4, 5.4]     # 面阔三间加两头回廊（_58：两头各两根靠得近）
CY = [-3.0, -2.2, 2.2, 3.0]
COL_TOP = PLAT + 3.2                       # 下层柱头（PAN_TOWER low）
BEAM = (COL_TOP - 0.3, COL_TOP)
LO = dict(ex=OX + 1.1, ey=0.0, ze=COL_TOP + 0.05, zt=COL_TOP + 1.0, a=0.8, Lc=2.4, U=0.5, E=0.3, lip=0.3, soff_in=COL_TOP - 0.1, wx=OX, wy=OY, p=1.7)
LO['run'] = LO['ex'] - IX                  # 2.1
LO['ey'] = IY + LO['run']                  # 4.3（前后、两山一样，戗脊在平面上走 45°）
UP = dict(ex=IX + 1.3, ey=IY + 1.3, ze=6.35, zr=7.45, a=0.6, Lc=2.2, U=0.7, E=0.45, lip=0.25, soff_in=6.05, wx=IX, wy=IY, p=2.0, tip=(0.3, 0.25))
SIDE = 1.5                                 # 山面披檐的进深
XG = UP['ex'] - SIDE                       # 山花所在的 x：4.2
OVH = 0.3
RIDGE_TOP = 7.9                            # 真的 11.3 × 0.7
UPWALL_TOP = 6.6                           # 上层墙砌进上檐里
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


# ---------- 城楼身（原点在城楼台顶面） ----------
def plat():
    """城楼的石台座：外圈柱线外出 PAD，0.3 高（碰撞、台面照 ramparts.ts PAN_TOWER）。"""
    box('stone', -(OX + PAD), OX + PAD, -(OY + PAD), OY + PAD, 0, PLAT, uvm=True)

def lattice(x0, x1, y, z0, z1, o, step=0.28):
    """一片格窗（格扇）：里面一层暗、外面方框加竖棂和两道横棂；o 是朝外的 y 号。"""
    P('void').quad((x0, y, z0), (x1, y, z0), (x1, y, z1), (x0, y, z1), out=(0, o, 0))
    yo = y + o * 0.04
    w = 0.08
    box('bar', x0, x1, min(y, yo), max(y, yo), z1 - w, z1)
    box('bar', x0, x1, min(y, yo), max(y, yo), z0, z0 + w)
    box('bar', x0, x0 + w, min(y, yo), max(y, yo), z0, z1)
    box('bar', x1 - w, x1, min(y, yo), max(y, yo), z0, z1)
    n = max(2, round((x1 - x0) / step))
    for k in range(1, n):
        x = x0 + (x1 - x0) * k / n
        box('bar', x - 0.025, x + 0.025, min(y, yo), max(y, yo), z0, z1)
    for z in (z0 + (z1 - z0) * 0.35, z0 + (z1 - z0) * 0.7):
        box('bar', x0, x1, min(y, yo), max(y, yo), z - 0.025, z + 0.025)

def body():
    t = 0.2
    zw0, zw1 = PLAT, BEAM[0]
    # 下层：外圈红柱（回廊），里圈青灰墙，正中一间前后都是格扇
    for x in CX:
        for y in (-OY, OY):
            octa('column', x, y, 0.15, PLAT, COL_TOP)
    for y in CY[1:-1]:
        for x in (-OX, OX):
            octa('column', x, y, 0.15, PLAT, COL_TOP)
    for sy in (-1, 1):
        y = sy * IY
        box('plaster', -IX, -1.5, y - t / 2, y + t / 2, zw0, zw1)
        box('plaster', 1.5, IX, y - t / 2, y + t / 2, zw0, zw1)
        box('plaster', -1.5, 1.5, y - t / 2, y + t / 2, zw0 + 2.6, zw1)
        lattice(-1.4, 1.4, y + sy * t / 2, zw0, zw0 + 2.6, sy)
        # 两边各一扇小格窗
        for xa in (-3.6, 2.4):
            lattice(xa, xa + 1.2, y + sy * (t / 2 + 0.01), zw0 + 1.0, zw0 + 2.2, sy)
    for sx in (-1, 1):
        box('plaster', sx * IX - t / 2, sx * IX + t / 2, -IY, IY, zw0, zw1)
    # 楹联：正中两柱前后各一对黑板
    for sy in (-1, 1):
        for x in (-1.5, 1.5):
            y = sy * (OY + 0.16)
            box('couplet', x - 0.13, x + 0.13, min(y, y + sy * 0.03), max(y, y + sy * 0.03), PLAT + 0.5, PLAT + 2.7)
    # 额枋：外圈柱头一道红梁
    for sy in (-1, 1):
        box('beam', -OX - 0.12, OX + 0.12, sy * OY - 0.12, sy * OY + 0.12, BEAM[0], BEAM[1])
    for sx in (-1, 1):
        box('beam', sx * OX - 0.12, sx * OX + 0.12, -OY, OY, BEAM[0], BEAM[1])
    # 檐下一排斗拱（红，小块），压在额枋上
    for sy in (-1, 1):
        for k in range(13):
            x = -OX + 2 * OX * k / 12
            box('bracket', x - 0.12, x + 0.12, sy * OY - 0.18, sy * OY + 0.18, BEAM[1], BEAM[1] + 0.14)
    # 上层：深红木墙，前后一长溜格窗（_58），两山各一扇
    z0, z1 = zlow(LO['run']) - 0.25, UPWALL_TOP
    for sy in (-1, 1):
        y = sy * IY
        box('upwall', -IX, IX, y - t / 2, y + t / 2, z0, z1)
        lattice(-3.4, 3.4, y + sy * (t / 2 + 0.01), 5.0, 6.05, sy, step=0.32)
    for sx in (-1, 1):
        box('upwall', sx * IX - t / 2, sx * IX + t / 2, -IY, IY, z0, z1)
        P('void').quad((sx * (IX + t / 2 + 0.01), -0.6, 5.0), (sx * (IX + t / 2 + 0.01), 0.6, 5.0), (sx * (IX + t / 2 + 0.01), 0.6, 6.0), (sx * (IX + t / 2 + 0.01), -0.6, 6.0), out=(sx, 0, 0))
    # 上层柱头一道梁
    for sy in (-1, 1):
        box('beam', -IX - 0.1, IX + 0.1, sy * IY - 0.12, sy * IY + 0.12, 6.05, 6.3)

def main_ridge():
    """正脊：两山花之间，顶 RIDGE_TOP；两头卷尾（灰），正中一只圆盘（_58）。"""
    L = XG + OVH
    zb = UP['zr'] - 0.15
    box('ridge', -L, L, -0.22, 0.22, zb, RIDGE_TOP - 0.06)
    box('ridge', -L - 0.05, L + 0.05, -0.26, 0.26, RIDGE_TOP - 0.06, RIDGE_TOP)
    for sx in (-1, 1):
        # 卷尾：脊头往上翘起、往里卷
        base = Vector((sx * (L - 0.1), 0, RIDGE_TOP - 0.1))
        p1 = base + Vector((sx * 0.25, 0, 0.45))
        p2 = p1 + Vector((-sx * 0.25, 0, 0.3))
        p3 = p2 + Vector((-sx * 0.3, 0, -0.05))
        bar('wen', base, p1, 0.3, 0.3, wq=0.26, hq=0.26, bottom=True)
        bar('wen', p1, p2, 0.26, 0.26, wq=0.22, hq=0.22, bottom=True)
        bar('wen', p2, p3, 0.22, 0.22, wq=0.12, hq=0.12, bottom=True)
    # 正中圆盘（宝镜），两面
    r, zc = 0.42, RIDGE_TOP + 0.4
    for sy in (-1, 1):
        pts = [(r * math.cos(2 * math.pi * k / 12), sy * 0.06, zc + r * math.sin(2 * math.pi * k / 12)) for k in range(12)]
        P('wen').face(pts, out=(0, sy, 0))
    for k in range(12):
        a0, a1 = 2 * math.pi * k / 12, 2 * math.pi * (k + 1) / 12
        P('wen').quad((r * math.cos(a0), -0.06, zc + r * math.sin(a0)), (r * math.cos(a1), -0.06, zc + r * math.sin(a1)),
                      (r * math.cos(a1), 0.06, zc + r * math.sin(a1)), (r * math.cos(a0), 0.06, zc + r * math.sin(a0)),
                      out=(math.cos(a0 + math.pi / 12), 0, math.sin(a0 + math.pi / 12)))
    box('wen', -0.12, 0.12, -0.08, 0.08, RIDGE_TOP, zc - r + 0.05)

def lantern(x, y, top, s=1.0):
    """一盏红灯笼：顶上金箍，鼓肚，底下金箍和穗子（灯笼不亮，夜里不发光）。"""
    P('gold').lathe((x, y), [(0.0, top - 0.08 * s), (0.12 * s, top - 0.08 * s), (0.12 * s, top), (0.0, top)], 8)
    prof = [(0.11 * s, top - 0.08 * s)]
    for k in range(1, 6):
        th = math.pi * k / 6
        prof.append(((0.11 + 0.17 * math.sin(th)) * s, top - (0.08 + 0.46 * (1 - math.cos(th)) / 2) * s))
    prof.append((0.11 * s, top - 0.54 * s))
    P('lantern').lathe((x, y), prof, 10)
    P('gold').lathe((x, y), [(0.0, top - 0.54 * s), (0.11 * s, top - 0.54 * s), (0.11 * s, top - 0.6 * s), (0.0, top - 0.6 * s)], 8)
    P('lantern').lathe((x, y), [(0.03 * s, top - 0.6 * s), (0.05 * s, top - 0.8 * s), (0.0, top - 0.82 * s)], 6)

def lanterns():
    """下檐前后各挂四盏红灯笼（_58、_07）：两柱之间、檐下，正中一间不挂。"""
    for sy in (-1, 1):
        y = sy * (OY + 0.35)
        for x in (-4.9, -3.0, 3.0, 4.9):
            top = LO['soff_in'] - 0.12
            bar('pole', Vector((x, y, top)), Vector((x, y + 0.02, top)), 0.025, 0.15)
            lantern(x, y, top)

plat()
body()
lower_roof()
upper_roof()
main_ridge()
lanterns()

# 城楼整个抬到城楼台顶
for part in PARTS.values():
    for v in part.bm.verts: v.co.z += H
TOWER_PARTS = set(PARTS)

# ---------- 城楼台身上的零碎（原点在地面） ----------
BH, BW = 14.0, 6.5                          # 城楼台半长、半宽（PAN_BASES 盘门）
DOOR = (-2.6, 2.1, 3.2)                     # 内陆门：X、半宽、起拱（ramparts doors [2.6, 2.1, 3.2]，u = -X）
CROWN = DOOR[2] + DOOR[1]                   # 拱顶 5.3

def granite_band():
    """台脚一道花岗石（_07、_58：城墙脚一米多高的条石），前后两面，门洞让开。"""
    for sy in (-1, 1):
        y0, y1 = sy * BW, sy * (BW + 0.06)
        for xa, xb in ((-BH, DOOR[0] - DOOR[1] - 0.05), (DOOR[0] + DOOR[1] + 0.05, BH)):
            box('granite', xa, xb, min(y0, y1), max(y0, y1), -0.3, 1.0, uvm=True)

def buttress(x):
    """院子一面的斜撑扶壁（_58）：脚下伸出 1.6 m，往上收，5.5 m 高，城砖。"""
    w, d0, d1, h = 0.6, 1.6, 0.35, 5.5
    y0 = -BW
    pts = lambda xx, d, z: (xx, y0 - d, z)
    r = P('brick')
    c = Vector((x, y0 - 0.8, h / 2))
    def q(a, b, cc, dd, uvs):
        r.quad(a, b, cc, dd, uvs, out=(Vector(a) + Vector(b) + Vector(cc) + Vector(dd)) / 4 - c)
    # 前坡面、两侧、顶
    q(pts(x - w, d0, -0.3), pts(x + w, d0, -0.3), pts(x + w, d1, h), pts(x - w, d1, h), [(x - w, 0), (x + w, 0), (x + w, h), (x - w, h)])
    for sx in (-1, 1):
        xx = x + sx * w
        q((xx, y0, -0.3), (xx, y0 - d0, -0.3), (xx, y0 - d1, h), (xx, y0, h), [(0, 0), (d0, 0), (d1, h), (0, h)])
    q(pts(x - w, d1, h), pts(x + w, d1, h), (x + w, y0, h), (x - w, y0, h), [(x - w, 0), (x + w, 0), (x + w, d1), (x - w, d1)])

def stone_plaque():
    """院子一面拱门上面的「盤門」石匾框（城砖框、花岗石心；字由游戏的招牌画，landmarkGates.ts「盘门」段）。"""
    x, y = DOOR[0], -BW
    box('brick', x - 0.75, x + 0.75, y - 0.12, y, CROWN + 0.8, CROWN + 2.5, uvm=True)
    box('granite', x - 0.55, x + 0.55, y - 0.16, y - 0.12, CROWN + 1.0, CROWN + 2.3, uvm=True)

def ivy():
    """背面（西）几片爬山虎（_07）：一片是几百块歪斜的小叶团，三种绿，离墙 3–15 cm，边上稀、中间密，
    不画成一整块平的绿（平的一块远看像墙上的洞）。"""
    rnd = random.Random(7)
    for cx, cz, rx, rz, n in ((-10.5, 4.5, 2.6, 3.6, 560), (6.5, 3.8, 3.2, 3.0, 560), (11.2, 5.6, 2.0, 2.4, 340)):
        for _ in range(n):
            a = rnd.uniform(0, 2 * math.pi)
            f = 0.8 + 0.12 * math.sin(3 * a + cx) + 0.08 * math.sin(7 * a + cz)
            r = math.sqrt(rnd.random()) * f * 1.1
            x = cx + rx * r * math.cos(a)
            z = cz + rz * r * math.sin(a)
            if not (0.9 < z < H - 0.3) or (r > f * 0.85 and rnd.random() < 0.6):
                continue
            s = rnd.uniform(0.13, 0.27)
            y = BW + rnd.uniform(0.03, 0.15)
            t = rnd.uniform(0, math.pi)
            dx, dz = s * math.cos(t), s * math.sin(t)
            k = rnd.random()
            name = 'ivy' if k < 0.5 else 'ivy2' if k < 0.82 else 'ivy3'
            tilt = rnd.uniform(-0.12, 0.12)
            P(name).face([(x - dx, y + tilt, z - dz), (x - dz, y, z + dx), (x + dx, y - tilt, z + dz), (x + dz, y, z - dx)], out=(0, 1, 0))

def flagpole():
    """北头城楼台上的旗杆（_05；旗面游戏画），一串红灯笼从杆上斜拉到下檐角（不亮）。"""
    x, y = 10.0, -5.0
    bar('pole', Vector((x, y, H)), Vector((x, y + 0.01, H)), 0.12, 10.0)
    # 旗面带「吴」字，由游戏画成两块招牌（landmarkGates.ts「盘门」段，盲判第一轮后）；这里只留旗杆。
    a = Vector((x, y, H + 8.0))
    b = Vector((OX + 1.1, -(OY + 1.3), H + PLAT + LO['ze'] + 0.4))
    bar('pole', a, b, 0.02, 0.02, bottom=True)
    for k in range(1, 6):
        p = a + (b - a) * (k / 6)
        sag = 0.6 * math.sin(math.pi * k / 6)
        lantern(p.x, p.y, p.z - sag - 0.02, s=0.6)

granite_band()
# 两道斜撑夹着内陆门、离门一样远（_58；盲判第一轮后：原来两道都在门的一边）。
for x in (1.5, -6.7):
    buttress(x)
stone_plaque()
# 爬山虎改由游戏画成挂下来的一片片（landmarkGates.ts「盘门」段，盲判第一轮后：这里的方叶片看着像贴的砖）。
flagpole()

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
out = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'public', 'models', 'panmen.glb'))
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_yup=True, export_apply=False,
                          export_normals=False, export_tangents=False, export_texcoords=True,
                          export_materials='EXPORT', export_extras=False, export_cameras=False, export_lights=False)
tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in objs)
allv = [o.matrix_world @ v.co for o in objs for v in o.data.vertices]
ridge = max(v.co.z for o in objs if o.name == 'ridge' for v in o.data.vertices)
tower = [o.matrix_world @ v.co for o in objs if o.name in ('stone',) for v in o.data.vertices]
print(f'PANMEN triangles {tris} objects {len(objs)} top {max(v.z for v in allv):.2f} m, ridge {ridge:.2f} m (above base {ridge - H:.2f}), '
      f'plinth |x| {max(abs(v.x) for v in tower):.2f} |y| {max(abs(v.y) for v in tower):.2f}, size {os.path.getsize(out)} B')
assert abs(ridge - H - RIDGE_TOP) < 0.01, f'最高的脊 {ridge - H:.2f} 不是正脊顶 {RIDGE_TOP}（翼角翘头不许高过正脊）'
assert tris < 30000, f'三角形 {tris} 过 3 万'
print('PM parts', sorted(((sum(len(p.vertices) - 2 for p in o.data.polygons), o.name) for o in objs), reverse=True)[:12])
