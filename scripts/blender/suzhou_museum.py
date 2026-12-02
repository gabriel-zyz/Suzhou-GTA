# 苏州博物馆新馆（贝聿铭，2006，东北街）：全馆 38 栋一个模型。白墙镶深灰花岗岩框（勒脚、压顶、墙角壁柱），
# 深灰石片坡顶、脊上玻璃天窗，西翼两座、中央大厅一座层叠屋顶顶上白方盒带菱形窗。
# 用 Blender 后台生成并导出 glb（照三清殿 B201 的做法）。
#   blender -b -P scripts/blender/suzhou_museum.py   -> public/models/museum.glb
#
# 占地读 public/data/suzhou-mini.json（只读）里样式 5 的房子：墙照各栋的 p 起，屋顶照各栋的 g（屋顶框）盖，
# 不出占地（屋顶只在墙顶出挑约 0.4 m）。坐标：X 往东、Y 往北、Z 上，原点在「中央大厅」g 的中心的地面；
# 导出 glTF（Y 上）后是游戏的 v3(x, 北, 高)，游戏里不转、原样放回中央大厅的 g 中心（buildings.ts「苏州博物馆」段）。
#
# 依据和尺寸见 docs/landmarks.md「一级清单：苏州博物馆（院外）」：整片照完整地图的 0.65 缩；高度没查到可靠数字，
# 照照片的比例分（沿街墙是 scenicGates.ts 的 4.6 m，墙后的屋顶要露得出来）：
#   走廊（h 4.5）檐口 4.0、展厅（h 6.8）5.0、西翼两层（h 7.5）5.6、中央大厅 6.0；
#   西翼塔楼方盒顶约 10.4，中央大厅方盒顶约 13（全馆最高，「不高不大不突出」）。
# 沿街墙、大门、排队的棚是 scenicGates.ts 的，模型不碰；水池、片石假山、亭在 landmarks.ts（院内），这次不做。
#
# 只导位置、UV（米）、材质名；法线由游戏按面重算，颜色取材质的底色（线性）。
# 材质名游戏这样认（buildings.ts MUSEUM_KINDS）：wall 白墙（粉墙图集，提白）、trim 深灰花岗岩框（细花岗岩图，压成深灰）、
# roof 石片坡顶（铺地图集，压成灰），别的是实色。lit 是中央大厅背面（朝水池）的玻璃，夜里亮暖光（_77），别的夜里不亮。
import bpy, bmesh, math, os, json
from mathutils import Vector

bpy.ops.wm.read_factory_settings(use_empty=True)

def lin(r, g, b):
    """照片取的 sRGB（0–255）换成线性。"""
    return tuple((c / 255) ** 2.2 for c in (r, g, b))

COL = {
    'wall': (0.80, 0.80, 0.80),    # 白墙：粉墙图集（WallPlain），游戏里提白
    'trim': (0.80, 0.80, 0.78),    # 勒脚、压顶、壁柱、檐口、方盒的框：细花岗岩图，压成深灰（「中国黑」，_31、_80）
    'roof': (0.80, 0.80, 0.78),    # 坡顶石片：铺地图集（石板缝），压成灰（_66、_67）
    'glass': lin(112, 120, 126),   # 天窗、山墙玻璃：游戏里走反光玻璃（映天），本色压暗，夜里不发亮（盲判第一轮：夜里屋面发蓝）
    'pane': lin(96, 106, 112),     # 竖着的大玻璃：比天窗暗，看得到里面（_31、_81）；不是黑洞
    'lit': lin(104, 110, 112),
    'front': lin(96, 106, 112),    # 大厅正面（入口）的玻璃墙和圆门：白天同 pane，夜里门厅留一点暗暖灯（盲判第二轮：整片漆黑像个洞）
    'canopy': lin(150, 154, 158),  # 大厅入口的三角雨棚：浅灰薄钢（_31；盲判第二轮：原来一块厚黑板）     # 大厅背面的玻璃（朝水池，_73）：白天同 pane，夜里亮暖光（_77）
    'steel': lin(92, 94, 96),      # 玻璃的竖梃、圆门的钢框：深灰
    'door': lin(120, 122, 122),    # 入口的钢门板（_31：灰钢板上一扇圆门）
    # 门厅里面（B203，_15）：里墙白，三角山墙下的斜面和天窗井白，木百叶暖褐、衬板深褐，天窗磨砂玻璃
    'inwall': lin(236, 235, 230),
    'ceil': lin(228, 227, 222),
    'wood': lin(150, 104, 66),
    'woodback': lin(70, 52, 38),
    'sky': lin(236, 240, 244),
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

UV_MATS = ('wall', 'trim', 'roof', 'glass', 'pane', 'lit', 'front')   # 玻璃的 UV 是米（沿面、离地高），夜里大厅背面的屋里明暗按它画（B202 盲判第一轮后）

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
        if HALL_CLIP and not IN_HALL[0]:
            # 别的楼伸进中央大厅门厅里的部分（西廊山墙头挑出的屋面、封檐板）切掉：门厅走得进去以后屋里看得见（B203）
            pts, uvs = clip_out_of_hall(pts, uvs)
            if len(pts) < 3: return None
        f = self.bm.faces.new([self.bm.verts.new(p) for p in pts])
        if self.uv is not None:
            for l, uv in zip(f.loops, uvs or [(0, 0)] * len(pts)): l[self.uv].uv = uv
        return f

PARTS = {}
HALL_CLIP = []                                  # 中央大厅占地往里收 5 cm 的一圈（下面「起」之前填）
IN_HALL = [False]                               # 正在起中央大厅自己
def clip_out_of_hall(pts, uvs):
    """一个面伸进中央大厅（占地往里收 5 cm 的凸包 HALL_CLIP，逆时针）的部分切掉：整个在里面的不要；穿过一面墙的，
    顺那面墙（里头那几个点离得最近的那条边）切，只留墙外那半。"""
    H = HALL_CLIP; n = len(H)
    def d(k, p):                                # 点在第 k 条边里侧多远（正：里侧）
        (ax, ay), (bx, by) = H[k], H[(k + 1) % n]
        ex, ey = bx - ax, by - ay; L = math.hypot(ex, ey)
        return (ex * (p.y - ay) - ey * (p.x - ax)) / L
    inside = [p for p in pts if min(d(k, p) for k in range(n)) > 0.0]
    if not inside: return pts, uvs
    if len(inside) == len(pts): return [], None
    votes = {}
    for p in inside:
        k = min(range(n), key=lambda k: d(k, p)); votes[k] = votes.get(k, 0) + 1
    k = max(votes, key=votes.get)
    out, ouv = [], []
    for i in range(len(pts)):
        p, q = pts[i], pts[(i + 1) % len(pts)]
        dp, dq = d(k, p), d(k, q)
        if dp <= 0: out.append(p); ouv.append(uvs[i] if uvs else None)
        if (dp <= 0) != (dq <= 0):
            t = dp / (dp - dq)
            out.append(p.lerp(q, t))
            if uvs:
                a, b = uvs[i], uvs[(i + 1) % len(pts)]
                ouv.append((a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t))
            else: ouv.append(None)
    return out, (ouv if uvs else None)
def P(m):
    if m not in PARTS: PARTS[m] = Part(m)
    return PARTS[m]

def planar_uv(pts, n):
    """图集材质的 UV（米）：竖面 u 沿面、v 是高；平面、斜面按它在地上的投影，v 顺坡。"""
    n = Vector(n).normalized()
    if abs(n.z) < 0.5:
        t = Vector((-n.y, n.x, 0)).normalized()
        return [(Vector(p).dot(t), p[2]) for p in pts]
    # 斜面：v 沿坡向（水平分量），u 沿等高线
    h = Vector((n.x, n.y, 0))
    if h.length < 1e-4: return [(p[0], p[1]) for p in pts]
    h.normalize()
    t = Vector((-h.y, h.x, 0))
    slope = 1 / max(0.3, abs(n.z))
    return [(Vector(p).dot(t), -Vector(p).dot(h) * slope) for p in pts]

def poly(m, pts, out):
    """一个平面多边形（凸），图集材质自动给米制 UV。"""
    pts = [tuple(p) for p in pts]
    uvs = planar_uv(pts, out) if m in UV_MATS else None
    P(m).face(pts, uvs, out=out)

# ---------- 读占地 ----------
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, '..', '..'))
W = json.load(open(os.path.join(ROOT, 'public', 'data', 'suzhou-mini.json'), encoding='utf-8'))
NAMES = W['names']
MUSEUM = 5                                   # BuildingStyle.Museum
BLD = [(i, b) for i, b in enumerate(W['buildings']) if b.get('s') == MUSEUM]
def name_of(b): return NAMES[b['n']] if b.get('n') is not None else ''
HALL = [b for _, b in BLD if name_of(b) == '中央大厅']
assert len(HALL) == 1, f'中央大厅 {len(HALL)} 栋'
AX, AY = HALL[0]['g'][0], HALL[0]['g'][1]
TURN = 0.258                                  # 全馆顺东北街转的角（各栋 g 的角都是它加 90° 的倍数）
# 西翼带白方盒的两座（第 369、361 栋，landmarks.md），368 层叠不带盒；按各栋 g 中心认，生成器重排了编号也认得出
TOWERS = {(130.3, 835.5): 'lantern', (125.7, 852.6): 'lantern', (128.0, 844.0): 'stepped'}

def local(x, y): return (x - AX, y - AY)

# 大门（scenicGates 种类 2）：街线 = 大门正面那条线，w 往馆里
_SG = W['scenicGates']
_G = [_SG[k:k + 7] for k in range(0, len(_SG), 7) if _SG[k + 3] == 2]
assert len(_G) == 1, '苏博大门要有一个'
GATE_X, GATE_Y, GATE_ANG = _G[0][0], _G[0][1], _G[0][2]
def street_w(x, y): return -(x - GATE_X) * math.sin(GATE_ANG) + (y - GATE_Y) * math.cos(GATE_ANG)
def street_front(b):
    p = b['p']
    return min(street_w(p[k], p[k + 1]) for k in range(0, len(p), 2)) < 1.5

def eave_of(b):
    if name_of(b) == '中央大厅': return 6.0
    return {4.5: 4.0, 6.8: 5.0, 7.5: 5.6}.get(round(b['h'], 1), min(5.6, b['h'] * 0.74))

# ---------- 墙：白墙、深灰勒脚、压顶、墙角壁柱 ----------
def ring_of(b):
    p = b['p']
    pts = [local(p[k], p[k + 1]) for k in range(0, len(p), 2)]
    # 去掉挨得太近的点（< 5 cm）
    out = []
    for q in pts:
        if not out or math.hypot(q[0] - out[-1][0], q[1] - out[-1][1]) > 0.05: out.append(q)
    if math.hypot(out[0][0] - out[-1][0], out[0][1] - out[-1][1]) <= 0.05: out.pop()
    area = sum(out[i][0] * out[(i + 1) % len(out)][1] - out[(i + 1) % len(out)][0] * out[i][1] for i in range(len(out)))
    if area < 0: out.reverse()                  # 逆时针：边 (dx, dy) 的外法线是 (dy, -dx)
    return out

def offset_ring(r, d):
    """往外推 d（斜接，尖角限三倍）。"""
    n = len(r); res = []
    for i in range(n):
        a, b, c = Vector((*r[i - 1], 0)), Vector((*r[i], 0)), Vector((*r[(i + 1) % n], 0))
        e0 = (b - a).normalized(); e1 = (c - b).normalized()
        n0 = Vector((e0.y, -e0.x, 0)); n1 = Vector((e1.y, -e1.x, 0))
        m = n0 + n1
        if m.length < 1e-3: m = n0
        m.normalize()
        k = d / max(m.dot(n0), 1 / 3)
        res.append((b.x + m.x * k, b.y + m.y * k))
    return res

def band(r, d, z0, z1, m='trim', top=True, skip=()):
    """沿一圈墙的一道带子：外推 d，z0 到 z1，顶上一条盖面把它和墙接上（不露缝）。skip：跳过的边（中央大厅的玻璃墙）。"""
    o = offset_ring(r, d); n = len(r); s = 0.0
    for i in range(n):
        j = (i + 1) % n
        (ax, ay), (bx, by) = o[i], o[j]
        L = math.hypot(bx - ax, by - ay)
        if L < 1e-3: continue
        if i in skip: s += L; continue
        out = (by - ay, -(bx - ax), 0)
        P(m).face([(ax, ay, z0), (bx, by, z0), (bx, by, z1), (ax, ay, z1)],
                  [(s, z0), (s + L, z0), (s + L, z1), (s, z1)] if m in UV_MATS else None, out=out)
        if top:
            (rx, ry), (qx, qy) = r[i], r[j]
            poly(m, [(rx, ry, z1), (qx, qy, z1), (bx, by, z1), (ax, ay, z1)], (0, 0, 1))
        s += L

def walls(b, E, skip=()):
    """skip：不起墙的边（中央大厅前后两面是整片玻璃墙，墙、勒脚、腰带都不要，门厅走得进去：B203）。"""
    r = ring_of(b); n = len(r); s = 0.0
    WALL_V0 = 3.4                               # 粉墙图集从上层那一行起：底层那行画着砖勒脚，这里勒脚是模型的花岗岩
    for i in range(n):
        j = (i + 1) % n
        (ax, ay), (bx, by) = r[i], r[j]
        L = math.hypot(bx - ax, by - ay)
        out = (by - ay, -(bx - ax), 0)
        if i in skip: s += L; continue
        P('wall').face([(ax, ay, -0.3), (bx, by, -0.3), (bx, by, E), (ax, ay, E)],
                       [(s, WALL_V0 - 0.3), (s + L, WALL_V0 - 0.3), (s + L, WALL_V0 + E), (s, WALL_V0 + E)], out=out)
        s += L
    band(r, 0.06, -0.3, 0.55, skip=skip)        # 勒脚
    band(r, 0.08, E - 0.42, E)                  # 压顶（玻璃墙顶上也有：横梁）
    # 压顶下一排小白格（_79、_80、东北街全景 324–355）：再下一道深灰腰带，中间深灰短柱隔开，每格约 1.3 m
    FZ0, FZ1 = E - 1.0, E - 0.86
    band(r, 0.05, FZ0, FZ1, skip=skip)
    for i in range(n):
        if i in skip: continue
        a, c = Vector((*r[i], 0)), Vector((*r[(i + 1) % n], 0))
        L = (c - a).length
        if L < 1.6: continue
        k = max(1, round(L / 1.3))
        e = (c - a) / L
        nn = Vector((e.y, -e.x, 0))
        for t in range(1, k):
            m = a + e * (L * t / k)
            q0, q1 = m - e * 0.07, m + e * 0.07
            for p_, q_, o_ in ((q0 + nn * 0.05, q1 + nn * 0.05, nn), (q0, q0 + nn * 0.05, -e), (q1 + nn * 0.05, q1, e)):
                P('trim').face([(p_.x, p_.y, FZ1), (q_.x, q_.y, FZ1), (q_.x, q_.y, E - 0.42), (p_.x, p_.y, E - 0.42)],
                               [(0, FZ1), ((q_ - p_).length, FZ1), ((q_ - p_).length, E - 0.42), (0, E - 0.42)], out=tuple(o_))
    # 壁柱：凸角两边各 0.32 m；长墙每 5–6 m 一根（_80、_31：白墙一块块镶在灰框里）
    for i in range(n):
        a, b_, c = Vector((*r[i - 1], 0)), Vector((*r[i], 0)), Vector((*r[(i + 1) % n], 0))
        e0, e1 = b_ - a, c - b_
        if e0.length < 0.6 or e1.length < 0.6: continue
        cross = e0.x * e1.y - e0.y * e1.x
        if cross <= 0.15 * e0.length * e1.length: continue     # 只凸角，拐得够
        pil_corner(b_, e0.normalized(), e1.normalized(), E)
    for i in range(n):
        a, c = Vector((*r[i], 0)), Vector((*r[(i + 1) % n], 0))
        L = (c - a).length
        if L < 9: continue
        k = max(2, round(L / 5.5))
        e = (c - a) / L
        for t in range(1, k):
            pil_mid(a + e * (L * t / k), e, E)
    return r

PD, PW = 0.04, 0.32                             # 壁柱凸出、宽
def pil_corner(v, e0, e1, E):
    """凸角上的壁柱：沿两边各 PW，凸出 PD；上下夹在勒脚和压顶之间。"""
    n0 = Vector((e0.y, -e0.x, 0)); n1 = Vector((e1.y, -e1.x, 0))
    z0, z1 = 0.55, E - 0.42
    a0 = v - e0 * PW; c1 = v + e1 * PW
    corner = v + (n0 + n1) * PD                 # 两个外面的交点（近似，夹角接近直角）
    for p, q, out in ((a0 + n0 * PD, corner, n0), (corner, c1 + n1 * PD, n1)):
        P('trim').face([(p.x, p.y, z0), (q.x, q.y, z0), (q.x, q.y, z1), (p.x, p.y, z1)],
                       [(0, z0), ((q - p).length, z0), ((q - p).length, z1), (0, z1)], out=tuple(out))
    # 两头的侧面
    for p, nn, out in ((a0, n0, -e0), (c1, n1, e1)):
        q = p + nn * PD
        P('trim').face([(p.x, p.y, z0), (q.x, q.y, z0), (q.x, q.y, z1), (p.x, p.y, z1)],
                       [(0, z0), (PD, z0), (PD, z1), (0, z1)], out=tuple(out))

def pil_mid(m, e, E):
    n = Vector((e.y, -e.x, 0))
    z0, z1 = 0.55, E - 0.42
    a, b = m - e * (PW / 2), m + e * (PW / 2)
    pts = [a, b, b + n * PD, a + n * PD]
    for p, q, out in ((pts[3], pts[2], n), (pts[0], pts[3], -e), (pts[2], pts[1], e)):
        P('trim').face([(p.x, p.y, z0), (q.x, q.y, z0), (q.x, q.y, z1), (p.x, p.y, z1)],
                       [(0, z0), ((q - p).length, z0), ((q - p).length, z1), (0, z1)], out=tuple(out))

def flat_roof(r, z):
    """整块占地的平屋面（坡顶盖不到的地方、连廊）：多边形扇三角（bmesh 切凹多边形）。"""
    bm = P('roof').bm
    vs = [bm.verts.new((x, y, z)) for x, y in r]
    f = bm.faces.new(vs)
    if f.normal.z < 0: f.normal_flip()
    uvl = P('roof').uv
    for l in f.loops: l[uvl].uv = (l.vert.co.x, l.vert.co.y)
    bmesh.ops.triangulate(bm, faces=[f])

# ---------- 屋顶框里的坐标 ----------
class Frame:
    """g 框：u 沿 g 的角，v 垂直；P(u, v, z) 回到模型坐标。"""
    def __init__(self, g):
        self.cx, self.cy = local(g[0], g[1])
        self.a = g[2]; self.hl, self.hw = g[3], g[4]
        self.c, self.s = math.cos(self.a), math.sin(self.a)
    def P(self, u, v, z): return (self.cx + u * self.c - v * self.s, self.cy + u * self.s + v * self.c, z)
    def N(self, du, dv, dz=0): return (du * self.c - dv * self.s, du * self.s + dv * self.c, dz)

def fq(F, m, uvz, out):
    """框里的一个面：uvz 是 (u, v, z) 的点。"""
    pts = [F.P(*p) for p in uvz]
    poly(m, pts, F.N(*out))

def fbox(F, m, u0, u1, v0, v1, z0, z1, bottom=False):
    sides = [((u0, v0, z0), (u1, v0, z0), (u1, v0, z1), (u0, v0, z1), (0, -1, 0)),
             ((u1, v1, z0), (u0, v1, z0), (u0, v1, z1), (u1, v1, z1), (0, 1, 0)),
             ((u1, v0, z0), (u1, v1, z0), (u1, v1, z1), (u1, v0, z1), (1, 0, 0)),
             ((u0, v1, z0), (u0, v0, z0), (u0, v0, z1), (u0, v1, z1), (-1, 0, 0)),
             ((u0, v0, z1), (u1, v0, z1), (u1, v1, z1), (u0, v1, z1), (0, 0, 1))]
    if bottom: sides.append(((u0, v0, z0), (u1, v0, z0), (u1, v1, z0), (u0, v1, z0), (0, 0, -1)))
    for *pts, o in sides: fq(F, m, pts, o)

def fbar(F, m, a, b, w, t, up):
    """框里从 a 到 b 的一根扁条（宽 w、厚 t），贴在法线 up 的面上：檐口、山墙的搏风、脊。"""
    A, B = Vector(F.P(*a)), Vector(F.P(*b))
    d = (B - A).normalized()
    nu = Vector(F.N(*up)).normalized()
    side = d.cross(nu).normalized() * (w / 2)
    lift = nu * t
    q = [A - side, B - side, B + side, A + side]
    poly(m, [tuple(p + lift) for p in q], tuple(nu))
    poly(m, [tuple(q[0]), tuple(q[1]), tuple(q[1] + lift), tuple(q[0] + lift)], tuple(-side))
    poly(m, [tuple(q[3]), tuple(q[2]), tuple(q[2] + lift), tuple(q[3] + lift)], tuple(side))

def eaves(F, U, V, z, fas=0.28, hole=None):
    """出挑的檐口：四边一道深灰封檐板，底下一块檐底（深灰）。
    hole：框里 (u, v) 的一圈（凸的，围着框心）：檐底只铺这圈外面那一环（中央大厅：屋里是吊顶，不能一块黑板封在檐口高，B203）。"""
    for (u0, v0, u1, v1, du, dv) in ((-U, -V, U, -V, 0, -1), (U, -V, U, V, 1, 0), (U, V, -U, V, 0, 1), (-U, V, -U, -V, -1, 0)):
        fq(F, 'trim', [(u0, v0, z - fas), (u1, v1, z - fas), (u1, v1, z + 0.04), (u0, v0, z + 0.04)], (du, dv, 0))
    if hole is None:
        fq(F, 'trim', [(-U, -V, z - fas), (U, -V, z - fas), (U, V, z - fas), (-U, V, z - fas)], (0, 0, -1))
        return
    # 从框心往外一圈射线：每个角度上，里头到那一圈、外头到檐口的长方形，两点之间铺一块
    angs = sorted({math.atan2(v, u) for u, v in hole} | {math.atan2(sv * V, su * U) for su in (-1, 1) for sv in (-1, 1)})
    def hit_ring(a):
        dx, dy = math.cos(a), math.sin(a); best = 0.0
        for k in range(len(hole)):
            (ax, ay), (bx, by) = hole[k], hole[(k + 1) % len(hole)]
            ex, ey = bx - ax, by - ay
            den = dx * ey - dy * ex
            if abs(den) < 1e-9: continue
            t = (ax * ey - ay * ex) / den
            w = (ax * dy - ay * dx) / den
            if t > 0 and -1e-6 <= w <= 1 + 1e-6: best = max(best, t)
        return (best * dx, best * dy)
    def hit_rect(a):
        dx, dy = math.cos(a), math.sin(a)
        t = min(U / max(abs(dx), 1e-9), V / max(abs(dy), 1e-9))
        return (t * dx, t * dy)
    for k in range(len(angs)):
        a0, a1 = angs[k], angs[(k + 1) % len(angs)]
        r0, r1, p0, p1 = hit_ring(a0), hit_ring(a1), hit_rect(a0), hit_rect(a1)
        fq(F, 'trim', [(*r0, z - fas), (*r1, z - fas), (*p1, z - fas), (*p0, z - fas)], (0, 0, -1))

def gable_roof(F, E, o=0.4, og=0.3):
    """展厅：顺长向两坡顶，坡缓，脊上一条玻璃天窗；两头白山墙三角，深灰搏风（_19、_66、_80）。"""
    L, H = F.hl, F.hw
    U, V = L + og, H + o
    # 墙顶和檐口之间一条高窗：长边一道暗玻璃，竖梃，两头白墙接上山墙（东北街全景 sb_strip_dbj：挑檐下一排玻璃）
    CL = 0.55
    for sv in (-1, 1):
        fq(F, 'pane', [(-L, sv * (H - 0.06), E), (L, sv * (H - 0.06), E), (L, sv * (H - 0.06), E + CL), (-L, sv * (H - 0.06), E + CL)], (0, sv, 0))
        k = max(2, round(2 * L / 1.4))
        for j in range(k + 1):
            u = -L + 2 * L * j / k
            fbox(F, 'steel', u - 0.04, u + 0.04, *sorted((sv * (H - 0.06), sv * (H - 0.02))), E, E + CL)
    for su in (-1, 1):
        fq(F, 'wall', [(su * L, -H, E - 0.02), (su * L, H, E - 0.02), (su * L, H, E + CL), (su * L, -H, E + CL)], (su, 0, 0))
    E = E + CL
    rise = max(0.7, min(1.9, H * 0.55))
    top = E + rise
    gl = 0.28                                   # 坡上靠脊那 28% 是玻璃
    zg = top - rise * gl; vg = V * gl
    eaves(F, U, V, E)
    for sv in (-1, 1):
        n = (0, sv * rise, V)
        fq(F, 'roof', [(-U, sv * V, E + 0.04), (U, sv * V, E + 0.04), (U, sv * vg, zg + 0.04), (-U, sv * vg, zg + 0.04)], n)
        fq(F, 'glass', [(-U, sv * vg, zg + 0.04), (U, sv * vg, zg + 0.04), (U, 0, top + 0.04), (-U, 0, top + 0.04)], n)
        fbar(F, 'trim', (-U, sv * vg, zg + 0.04), (U, sv * vg, zg + 0.04), 0.16, 0.05, n)   # 玻璃和石片的分界压条
    # 脊上一根深灰压脊
    fbar(F, 'trim', (-U, 0, top + 0.04), (U, 0, top + 0.04), 0.24, 0.1, (0, 0, 1))
    # 山墙三角：白，压在墙线上；出挑的两坡底下封口
    for su in (-1, 1):
        fq(F, 'wall', [(su * L, -H, E), (su * L, H, E), (su * L, 0, top)], (su, 0, 0))
        # 搏风：沿两坡的边一道深灰
        for sv in (-1, 1):
            a, b = (su * U, sv * V, E + 0.04), (su * U, 0, top + 0.04)
            A, B = Vector(F.P(*a)), Vector(F.P(*b))
            d = (B - A).normalized(); out = Vector(F.N(su, 0, 0))
            dn = d.cross(out).normalized()
            if dn.z < 0: dn = -dn
            q = [A - dn * 0.3, B - dn * 0.3, B + dn * 0.06, A + dn * 0.06]
            poly('trim', [tuple(p) for p in q], tuple(out))
            poly('trim', [tuple(q[2]), tuple(q[3]), tuple(q[3] - out * 0.4), tuple(q[2] - out * 0.4)], tuple(dn))
        # 檐下两坡的底面（山墙外出挑那 og）
        for sv in (-1, 1):
            fq(F, 'trim', [(su * L, sv * V, E), (su * U, sv * V, E), (su * U, 0, top), (su * L, 0, top)], (0, -sv * V, -rise))
    return top

def hip(F, U, V, z0, iu, iv, z1, m='roof', gap=None):
    """四坡：外框 (±U, ±V, z0) 收到内框 (±iu, ±iv, z1)。
    gap=(a, b)：南北两坡中间挖掉一块梯形（外沿 |u| < a 到内沿 |u| < b）：中央大厅插进去的两坡小屋顶底下那块，
    外面被小屋顶盖着看不见，屋里看得见（会挡住吊顶，B203）。"""
    for sv in (-1, 1):
        nrm = (0, sv, (V - iv) / max(z1 - z0, 0.1))
        if gap is None:
            q = [(-U, sv * V, z0), (U, sv * V, z0), (iu, sv * iv, z1), (-iu, sv * iv, z1)]
            fq(F, m, q if sv < 0 else [(x, y, z) for x, y, z in reversed(q)], nrm)
            continue
        a, b = gap
        for su in (-1, 1):
            fq(F, m, [(su * U, sv * V, z0), (su * a, sv * V, z0), (su * b, sv * iv, z1), (su * iu, sv * iv, z1)], nrm)
    fq(F, m, [(U, -V, z0), (U, V, z0), (iu, iv, z1), (iu, -iv, z1)], (1, 0, (U - iu) / max(z1 - z0, 0.1)))
    fq(F, m, [(-U, V, z0), (-U, -V, z0), (-iu, -iv, z1), (-iu, iv, z1)], (-1, 0, (U - iu) / max(z1 - z0, 0.1)))
    # 四条戗脊：深灰压条
    for su in (-1, 1):
        for sv in (-1, 1):
            a, b = Vector(F.P(su * U, sv * V, z0 + 0.03)), Vector(F.P(su * iu, sv * iv, z1 + 0.03))
            d = (b - a).normalized(); up = Vector((0, 0, 1))
            side = d.cross(up).normalized() * 0.08
            poly('trim', [tuple(a - side), tuple(b - side), tuple(b + side + Vector((0, 0, 0.0))), tuple(a + side)], (0, 0, 1))

def clerestory(F, U, V, z0, z1, glass_tri=True, big=False):
    """层叠屋顶之间的一圈白墙，上下深灰带；每面正中一块三角玻璃（_31）。"""
    for (u0, v0, u1, v1, du, dv) in ((-U, -V, U, -V, 0, -1), (U, -V, U, V, 1, 0), (U, V, -U, V, 0, 1), (-U, V, -U, -V, -1, 0)):
        fq(F, 'wall', [(u0, v0, z0), (u1, v1, z0), (u1, v1, z1), (u0, v0, z1)], (du, dv, 0))
        fq(F, 'trim', [(u0 + du * 0.05, v0 + dv * 0.05, z1 - 0.22), (u1 + du * 0.05, v1 + dv * 0.05, z1 - 0.22),
                       (u1 + du * 0.05, v1 + dv * 0.05, z1), (u0 + du * 0.05, v0 + dv * 0.05, z1)], (du, dv, 0))
        if glass_tri:
            mu, mv = (u0 + u1) / 2, (v0 + v1) / 2
            tu, tv = (u1 - u0), (v1 - v0)
            Ls = math.hypot(tu, tv); tu, tv = tu / Ls, tv / Ls
            # （大厅那圈：三角玻璃几乎占满一面，_31、_73；盲判第一轮嫌小）
            w, h = (Ls * 0.4, (z1 - 0.22 - z0) * 0.96) if big else (min(1.6, Ls * 0.3), (z1 - 0.22 - z0) * 0.85)
            e = 0.03
            fq(F, 'glass', [(mu - tu * w + du * e, mv - tv * w + dv * e, z0 + 0.05), (mu + tu * w + du * e, mv + tv * w + dv * e, z0 + 0.05),
                            (mu + du * e, mv + dv * e, z0 + 0.05 + h)], (du, dv, 0))

def lantern(F, cu, cv, half, z0, z1, rot45=False):
    """白方盒：四面白墙、深灰角柱和顶带，每面一个菱形小窗（_31、_73、_80）；顶上一块深灰压顶。"""
    if rot45:
        G = Frame([0, 0, 0, 0, 0]); G.cx, G.cy = F.P(cu, cv, 0)[:2]; G.a = F.a + math.pi / 4
        G.c, G.s = math.cos(G.a), math.sin(G.a)
        F, cu, cv = G, 0, 0
    h = half
    for (u0, v0, u1, v1, du, dv) in ((-h, -h, h, -h, 0, -1), (h, -h, h, h, 1, 0), (h, h, -h, h, 0, 1), (-h, h, -h, -h, -1, 0)):
        fq(F, 'wall', [(cu + u0, cv + v0, z0), (cu + u1, cv + v1, z0), (cu + u1, cv + v1, z1), (cu + u0, cv + v0, z1)], (du, dv, 0))
        # 菱形窗：一圈深灰框、里面暗灰玻璃（不是洞）
        mu, mv = cu + (u0 + u1) / 2 + du * 0.04, cv + (v0 + v1) / 2 + dv * 0.04
        tu, tv = (u1 - u0) / (2 * h), (v1 - v0) / (2 * h)
        zc = z0 + (z1 - z0) * 0.55; r = min(0.42, half * 0.28)
        fq(F, 'trim', [(mu - tu * (r + 0.1), mv - tv * (r + 0.1), zc), (mu, mv, zc - r - 0.1), (mu + tu * (r + 0.1), mv + tv * (r + 0.1), zc), (mu, mv, zc + r + 0.1)], (du, dv, 0))
        e = 0.015
        fq(F, 'pane', [(mu - tu * r + du * e, mv - tv * r + dv * e, zc), (mu + du * e, mv + dv * e, zc - r), (mu + tu * r + du * e, mv + tv * r + dv * e, zc), (mu + du * e, mv + dv * e, zc + r)], (du, dv, 0))
    # 角柱、顶带
    fbox(F, 'trim', cu - h - 0.05, cu + h + 0.05, cv - h - 0.05, cv + h + 0.05, z1 - 0.3, z1 + 0.06)
    for su in (-1, 1):
        for sv in (-1, 1):
            u, v = cu + su * h, cv + sv * h
            fbox(F, 'trim', u - 0.13, u + 0.13, v - 0.13, v + 0.13, z0, z1 - 0.3)
    fbox(F, 'trim', cu - h - 0.18, cu + h + 0.18, cv - h - 0.18, cv + h + 0.18, z1 + 0.06, z1 + 0.24)

def tower(F, E, with_lantern):
    """西翼的方楼：檐口出挑，两层坡顶中间夹一圈白墙；顶上白方盒（或玻璃小攒尖）。"""
    U, V = F.hl + 0.4, F.hw + 0.4
    eaves(F, U, V, E)
    i1u, i1v = F.hl * 0.62, F.hw * 0.62
    z1 = E + 1.3
    hip(F, U, V, E + 0.04, i1u, i1v, z1)
    z2 = z1 + 1.0
    clerestory(F, i1u, i1v, z1 - 0.3, z2)
    U2, V2 = i1u + 0.35, i1v + 0.35
    eaves(F, U2, V2, z2, 0.2)
    i2u, i2v = F.hl * 0.34, F.hw * 0.34
    z3 = z2 + 0.9
    hip(F, U2, V2, z2 + 0.04, i2u, i2v, z3)
    if with_lantern:
        lantern(F, 0, 0, min(i2u, i2v) - 0.05, z3 - 0.1, z3 + 1.7)
        return z3 + 1.94
    # 玻璃小攒尖
    ap = z3 + 0.9
    for (u0, v0, u1, v1, du, dv) in ((-i2u, -i2v, i2u, -i2v, 0, -1), (i2u, -i2v, i2u, i2v, 1, 0), (i2u, i2v, -i2u, i2v, 0, 1), (-i2u, i2v, -i2u, -i2v, -1, 0)):
        fq(F, 'glass', [(u0, v0, z3 + 0.04), (u1, v1, z3 + 0.04), (0, 0, ap)], (du, dv, 0.8))
    return ap

# ---------- 中央大厅 ----------
# 门洞（框里的 u 段）和门头高，同 src/world/museumHall.ts（B203）：正面（sv -1）圆门两边的玻璃门，背面（sv 1）正中推拉门
HALL_DOORS = {-1: [(-2.82, -1.41), (1.41, 2.82)], 1: [(-0.887, 0.887)]}
DOOR_TOP = 2.6
# 两坡小屋顶（坡 rise 2.5 / 半宽 2.9）和底层四坡（檐口 E+0.04 起，升 1.5 到内框 iv）的交线到内框时的 |u|：2.9 × (1 − 1.46 / 2.5)
HALL_GABLE_U1 = 2.9 * (1 - 1.46 / 2.5)

def hall_frame(b):
    F = Frame(b['g'])
    # g 的长向（hl，6.96）是南北；把框转成 u 往东（顺东北街）、v 往北
    if abs(math.cos(F.a - TURN)) < 0.5:
        F.a = TURN; F.hl, F.hw = b['g'][4], b['g'][3]
        F.c, F.s = math.cos(F.a), math.sin(F.a)
    return F

def hall_glass_edges(b):
    """中央大厅占地里前后两面玻璃墙那几条边（框里 |v| > 6.9、|u| < 3）：不起白墙（walls 的 skip）。"""
    F = hall_frame(b); r = ring_of(b); out = set()
    def uv(p): return (p[0] * F.c + p[1] * F.s, -p[0] * F.s + p[1] * F.c)
    for i in range(len(r)):
        (ua, va), (ub, vb) = uv(r[i]), uv(r[(i + 1) % len(r)])
        if abs(va) > 6.9 and abs(vb) > 6.9 and abs(ua) < 3 and abs(ub) < 3: out.add(i)
    assert len(out) == 3, f'中央大厅玻璃墙的边 {sorted(out)}（前面两条、后面一条）'
    return out

def hall(b, E):
    F = hall_frame(b)
    U0, V0 = F.hl, F.hw                           # 5.59（东西半宽）、6.96（南北半深）
    # 底层的坡顶：四坡，收到二层白墙
    U, V = U0 + 0.25, V0 + 0.25                  # 出挑收小（盲判第二轮：从门里看下层坡顶挑得太大）
    ring = [((x - F.cx) * F.c + (y - F.cy) * F.s, -(x - F.cx) * F.s + (y - F.cy) * F.c) for x, y in ring_of(b)]
    eaves(F, U, V, E, 0.2, hole=ring)            # 檐底只在墙外（屋里是吊顶，B203）
    iu, iv = 3.6, 4.5
    z1 = E + 1.5
    bw, rise = 2.9, 2.5
    hip(F, U, V, E + 0.04, iu, iv, z1, gap=(bw, HALL_GABLE_U1))
    # 南北两面正中的玻璃山墙（入口那面朝门前广场，背面朝水池）：两坡小屋顶插进四坡
    GF = 0.16                                    # 玻璃墙离 g 边线（6.96）往外的距离
    for sv, glass in ((-1, 'front'), (1, 'lit')):
        vf = sv * (V0 + GF)                      # 山墙面：墙线外一点（占地的墙在 6.98–7.03，玻璃要在它外面，不然被白墙盖住）
        vo = sv * V                              # 小屋顶出挑到檐口
        vb = sv * (iv - 0.3)                     # 往后插进四坡
        for su in (-1, 1):
            n = (su * rise, 0, bw)
            # 只铺四坡外面露着的那块（B203：伸进四坡底下那截从屋里看得见，挡住吊顶；外面本来就被四坡盖着）：外沿从脊到
            # bw（这里和四坡檐口一样高），里沿是和四坡的交线，到四坡内框 iv 以后顺着收进二层白墙（vb）
            fq(F, 'roof', [(su * bw, vo, E + 0.04), (su * HALL_GABLE_U1, sv * iv, z1), (su * HALL_GABLE_U1, vb, z1),
                           (0, vb, E + rise + 0.04), (0, vo, E + rise + 0.04)], n)
            fq(F, 'trim', [(su * (bw + 0.25), vo, E - 0.2 - 0.25 * rise / bw), (0, vo, E + rise - 0.2), (0, vo, E + rise + 0.06), (su * (bw + 0.25), vo, E + 0.06 - 0.25 * rise / bw)], (0, sv, 0))
        fbar(F, 'trim', (0, vo, E + rise + 0.04), (0, vb, E + rise + 0.04), 0.22, 0.08, (0, 0, 1))
        # 三角玻璃，深灰框，中间两道斜撑（_31、_73）
        fq(F, glass, [(-bw, vf, E), (bw, vf, E), (0, vf, E + rise)], (0, sv, 0))
        e = sv * 0.05
        for (a, c) in (((-bw, E), (0, E + rise)), ((bw, E), (0, E + rise)), ((-bw, E), (bw, E)), ((0, E), (0, E + rise))):
            A, C = Vector(F.P(a[0], vf + e, a[1])), Vector(F.P(c[0], vf + e, c[1]))
            d = (C - A).normalized(); out = Vector(F.N(0, sv, 0))
            side = d.cross(out).normalized() * 0.09
            poly('steel', [tuple(A - side), tuple(C - side), tuple(C + side), tuple(A + side)], tuple(out))
        # 下面整片玻璃墙（入口面、背面），竖梃，一道横梁
        # 门（B203，门厅走得进去）：正面圆门两边各一扇玻璃门（_31），背面正中推拉门（_15），都开着：门洞里没玻璃、
        # 竖梃只到门头（下面那道横梁 2.6）；尺寸同 src/world/museumHall.ts FRONT_DOORS、BACK_DOOR、DOOR_TOP，改要一起改
        gw = bw
        doors = HALL_DOORS[sv]
        cuts = sorted({-gw, gw, *[u for d in doors for u in d]})
        for u0, u1 in zip(cuts, cuts[1:]):
            z0 = DOOR_TOP + 0.14 if any(d[0] <= u0 and u1 <= d[1] for d in doors) else 0.0
            fq(F, glass, [(u0, vf, z0), (u1, vf, z0), (u1, vf, E - 0.42), (u0, vf, E - 0.42)], (0, sv, 0))
        for k in range(-3, 4):
            u = gw * k / 3
            z0 = DOOR_TOP if any(d[0] < u < d[1] for d in doors) else 0.0
            fbox(F, 'steel', u - 0.08, u + 0.08, *sorted((vf, vf + sv * 0.12)), z0, E - 0.42)
        for d in doors:                          # 门框：门洞两边不靠竖梃的那边立一根
            for u in d:
                if min(abs(u - gw * k / 3) for k in range(-3, 4)) > 0.1:
                    a = u - 0.08 if u == min(d) else u
                    fbox(F, 'steel', a, a + 0.08, *sorted((vf - sv * 0.04, vf + sv * 0.12)), 0.0, DOOR_TOP)
        for zt in (2.6, 4.4):
            fbox(F, 'steel', -gw, gw, *sorted((vf, vf + sv * 0.12)), zt, zt + 0.14)
        # 两边的深灰门框（玻璃墙外的花岗岩框）
        for su in (-1, 1):
            u0, u1 = (gw, gw + 0.34) if su > 0 else (-gw - 0.34, -gw)
            fbox(F, 'trim', u0, u1, *sorted((vf - sv * 0.02, vf + sv * 0.16)), -0.3, E)
    # 入口：灰钢门板上一扇圆门；前面斜挑的三角雨棚（_31）
    vf = -(V0 + GF)
    fq(F, 'door', [(-1.25, vf - 0.12, 0), (1.25, vf - 0.12, 0), (1.25, vf - 0.12, 2.75), (-1.25, vf - 0.12, 2.75)], (0, -1, 0))
    seg = 20
    ring = [(0.95 * math.cos(2 * math.pi * k / seg), 1.35 + 0.95 * math.sin(2 * math.pi * k / seg)) for k in range(seg)]
    fq(F, 'front', [(x, vf - 0.14, z) for x, z in ring], (0, -1, 0))
    for k in range(seg):
        (xa, za), (xb, zb) = ring[k], ring[(k + 1) % seg]
        fq(F, 'steel', [(xa, vf - 0.15, za), (xb, vf - 0.15, zb), (xb * 1.1, vf - 0.15, 1.35 + (zb - 1.35) * 1.1), (xa * 1.1, vf - 0.15, 1.35 + (za - 1.35) * 1.1)], (0, -1, 0))
    fbox(F, 'steel', -0.02, 0.02, vf - 0.17, vf - 0.13, 0.4, 2.3)
    # 雨棚（_31）：浅灰薄钢板，两坡，挑出 1.4 m；前沿一道细封边，两根细斜拉杆拉回墙上（盲判第二轮：原来一块厚黑板、挑得太大）
    cz, cr, cw, cd, t = 3.7, 0.75, 2.9, 1.4, 0.05
    v0, v1 = vf - cd, vf
    for su in (-1, 1):
        fq(F, 'canopy', [(su * cw, v0, cz), (su * cw, v1, cz), (0, v1, cz + cr), (0, v0, cz + cr)], (su * cr, 0, cw))
        fq(F, 'canopy', [(su * cw, v0, cz - t), (0, v0, cz + cr - t), (0, v1, cz + cr - t), (su * cw, v1, cz - t)], (-su * cr, 0, -cw))
        fq(F, 'steel', [(su * cw, v0, cz - t), (0, v0, cz + cr - t), (0, v0, cz + cr), (su * cw, v0, cz)], (0, -1, 0))
        fq(F, 'steel', [(su * cw, v0, cz - t), (su * cw, v0, cz), (su * cw, v1, cz), (su * cw, v1, cz - t)], (su, 0, 0))
        A, C = Vector(F.P(su * (cw - 0.3), v0 + 0.1, cz - t)), Vector(F.P(su * (cw - 0.3), v1, cz + 1.1))
        d = (C - A).normalized(); side = d.cross(Vector(F.N(0, -1, 0))).normalized() * 0.025
        poly('steel', [tuple(A - side), tuple(C - side), tuple(C + side), tuple(A + side)], tuple(F.N(0, -1, 0)))
    # 背面两扇六角窗（_73）
    # 背面两角是斜切的（占地 (±2.9, 7.0)–(±5.5, 4.35)，g 框里量的），六角窗贴在斜面上，不悬在 g 边线上
    for su in (-1, 1):
        Au, Av, Bu, Bv = su * 2.9, 7.0, su * 5.5, 4.35
        L = math.hypot(Bu - Au, Bv - Av)
        tu, tv = (Bu - Au) / L, (Bv - Av) / L
        nu, nv = (tv, -tu) if su > 0 else (-tv, tu)      # 朝外
        mu, mv = (Au + Bu) / 2, (Av + Bv) / 2
        zc = 2.9
        def on(sx, z, off): return (mu + tu * sx + nu * off, mv + tv * sx + nv * off, z)
        hexo = [(0.95 * math.sin(math.pi / 3 * k), zc + 0.95 * math.cos(math.pi / 3 * k)) for k in range(6)]
        hexi = [(0.72 * math.sin(math.pi / 3 * k), zc + 0.72 * math.cos(math.pi / 3 * k)) for k in range(6)]
        for k in range(6):
            (a, za), (c, zc_) = hexo[k], hexo[(k + 1) % 6]
            (ai, zai), (ci, zci) = hexi[k], hexi[(k + 1) % 6]
            q = [on(a, za, 0.1), on(c, zc_, 0.1), on(ci, zci, 0.1), on(ai, zai, 0.1)]
            if su < 0: q.reverse()
            fq(F, 'trim', q, (nu, nv, 0))
        q = [on(x, z, 0.08) for x, z in hexi]
        if su < 0: q.reverse()
        fq(F, 'pane', q, (nu, nv, 0))
    # 二层：白墙一圈（每面三角玻璃），再一层四坡收到方盒
    z2 = z1 + 1.5
    clerestory(F, iu, iv, z1 - 0.4, z2, big=True)
    U2, V2 = iu + 0.35, iv + 0.35
    eaves(F, U2, V2, z2, 0.2)
    top_half = 2.3
    z3 = z2 + 1.2
    hip(F, U2, V2, z2 + 0.04, top_half, top_half, z3)
    fq(F, 'roof', [(-top_half, -top_half, z3), (top_half, -top_half, z3), (top_half, top_half, z3), (-top_half, top_half, z3)], (0, 0, 1))
    # 顶上白方盒转 45°，角朝正面（_31、_73）
    lantern(F, 0, 0, 1.55, z3 - 0.05, z3 + 2.4, rot45=True)
    return z3 + 2.64

# ---------- 中央大厅里面（门厅，B203） ----------
# 照片：_15 门厅里朝北看（白墙、深色地砖、背面玻璃墙上头一块三角玻璃，两角是斜的木百叶，玻璃墙正中推拉门），_73、_20
# 从池对面看。没拍到的（吊顶的具体分格、天窗的样子）照常理推：吊顶顺外面的四坡往上收，前后两面顺三角玻璃山墙的两坡
# 往里收（「隧道」），中间一块平吊顶开天窗，见 docs/ISSUES.md B203。地坪是游戏画的（buildings.ts，高度从 surfaceLevels 取）。
IN_EB, IN_ZT, IN_RI = None, 7.3, 2.45          # 吊顶：靠墙那圈的高（檐口下 5 cm，下面算）、中间平吊顶、三角山墙「隧道」的升高
SKY = 1.5                                       # 天窗洞半宽
def hall_inside(b, E):
    F = hall_frame(b)
    U0, V0 = F.hl, F.hw
    iu, iv, bw, GF = 3.6, 4.5, 2.9, 0.16        # 同 hall()：二层白墙圈、玻璃山墙半宽、玻璃离 g 边线
    Eb, Zt, Ri = E - 0.05, IN_ZT, IN_RI
    VF = V0 + GF
    uval = bw * (1 - (Zt - Eb) / Ri)            # 「隧道」斜面和四坡斜面的交线到内圈时的 |u|
    def ceil_h(u, v):
        tu, tv = (abs(u) - iu) / (U0 - iu), (abs(v) - iv) / (V0 - iv)
        t = max(tu, tv)
        if t <= 0: return Zt
        h = Zt - (Zt - Eb) * min(1.0, t)
        if abs(u) < bw and abs(v) > iv: h = max(h, Eb + Ri * (1 - abs(u) / bw))
        return h
    def uv(p): return (p[0] * F.c + p[1] * F.s, -p[0] * F.s + p[1] * F.c)
    # 里墙：每条不是玻璃的边，往里 12 cm（盖过东西廊共用墙上往外 8 cm 的压顶、腰带、壁柱）一面白墙从地到檐口，檐口以上补到吊顶（斜切的角上吊顶比檐口高）
    r = ring_of(b); skip = hall_glass_edges(b); o = offset_ring(r, -0.12); n = len(r)
    for i in range(n):
        if i in skip: continue
        (ax, ay), (bx, by) = o[i], o[(i + 1) % n]
        if math.hypot(bx - ax, by - ay) < 1e-3: continue
        inward = (-(by - ay), bx - ax, 0)
        poly('inwall', [(ax, ay, 0.0), (bx, by, 0.0), (bx, by, E), (ax, ay, E)], inward)
        K = 8
        for k in range(K):
            p0 = (ax + (bx - ax) * k / K, ay + (by - ay) * k / K)
            p1 = (ax + (bx - ax) * (k + 1) / K, ay + (by - ay) * (k + 1) / K)
            h0, h1 = ceil_h(*uv(p0)) + 0.02, ceil_h(*uv(p1)) + 0.02
            if max(h0, h1) > E + 0.01:
                poly('inwall', [(p0[0], p0[1], E), (p1[0], p1[1], E), (p1[0], p1[1], max(E, h1)), (p0[0], p0[1], max(E, h0))], inward)
    def louvres(q, along):
        """一块斜吊顶 q（四个角，框里 (u, v, z)，顺序：外沿两点、内沿两点）：深色衬板，下面挂一排顺等高线的木条（_15 两角）。"""
        (a0, a1, b1, b0) = [Vector(F.P(*p)) for p in q]   # a 外沿，b 内沿
        nrm = (a1 - a0).cross(b0 - a0).normalized()
        if nrm.z > 0: nrm = -nrm                  # 朝下（朝屋里）
        poly('woodback', [tuple(a0), tuple(a1), tuple(b1), tuple(b0)], tuple(nrm))
        L = ((a0 + a1) / 2 - (b0 + b1) / 2).length
        k = max(3, round(L / along))
        for j in range(k):
            t = (j + 0.5) / k; w = 0.045 / L
            def at(tt, side): return (a0 + (b0 - a0) * tt) if side == 0 else (a1 + (b1 - a1) * tt)
            p00, p01, p10, p11 = at(t - w, 0), at(t - w, 1), at(t + w, 0), at(t + w, 1)
            d = nrm * 0.08
            poly('wood', [tuple(p00 + d), tuple(p01 + d), tuple(p11 + d), tuple(p10 + d)], tuple(nrm))
            sl = (b0 - a0).normalized()
            poly('wood', [tuple(p00), tuple(p01), tuple(p01 + d), tuple(p00 + d)], tuple(-sl))
            poly('wood', [tuple(p10), tuple(p11), tuple(p11 + d), tuple(p10 + d)], tuple(sl))
    # 四坡：东西两面整块；南北两面中间让给三角山墙的「隧道」，剩左右两块
    for su in (-1, 1):
        louvres([(su * U0, -V0, Eb), (su * U0, V0, Eb), (su * iu, iv, Zt), (su * iu, -iv, Zt)], 0.2)
    for sv in (-1, 1):
        for su in (-1, 1):
            louvres([(su * U0, sv * V0, Eb), (su * bw, sv * V0, Eb), (su * uval, sv * iv, Zt), (su * iu, sv * iv, Zt)], 0.2)
            # 「隧道」：三角玻璃山墙下面两坡，白，往里收到内圈；脊下一根深灰钢梁
            fq(F, 'ceil', [(su * bw, sv * VF, Eb), (0, sv * VF, Eb + Ri), (0, sv * iv, Eb + Ri), (su * uval, sv * iv, Zt), (su * bw, sv * V0, Eb)], (su * Ri, 0, -bw))
        fq(F, 'ceil', [(-uval, sv * iv, Zt), (uval, sv * iv, Zt), (0, sv * iv, Eb + Ri)], (0, sv, 0))
        fbox(F, 'steel', -0.09, 0.09, *sorted((sv * iv, sv * VF)), Eb + Ri - 0.22, Eb + Ri - 0.02, bottom=True)
    # 中间平吊顶：木条顺东西，正中天窗洞，洞里四面白墙往上 1.3 m，顶上一块磨砂玻璃（白天亮，夜里灯）
    for (u0, u1, v0, v1) in ((-iu, iu, -iv, -SKY), (-iu, iu, SKY, iv), (-iu, -SKY, -SKY, SKY), (SKY, iu, -SKY, SKY)):
        fq(F, 'woodback', [(u0, v0, Zt), (u1, v0, Zt), (u1, v1, Zt), (u0, v1, Zt)], (0, 0, -1))
    v = -iv + 0.1
    while v < iv - 0.05:
        segs = [(-iu, iu)] if abs(v) > SKY + 0.05 else [(-iu, -SKY), (SKY, iu)]
        for u0, u1 in segs:
            fbox(F, 'wood', u0, u1, v - 0.045, v + 0.045, Zt - 0.08, Zt - 0.001, bottom=True)
        v += 0.2
    wz = Zt + 1.3
    for (u0, v0, u1, v1, du, dv) in ((-SKY, -SKY, SKY, -SKY, 0, 1), (SKY, -SKY, SKY, SKY, -1, 0), (SKY, SKY, -SKY, SKY, 0, -1), (-SKY, SKY, -SKY, -SKY, 1, 0)):
        fq(F, 'ceil', [(u0, v0, Zt), (u1, v1, Zt), (u1, v1, wz), (u0, v0, wz)], (du, dv, 0))
    fq(F, 'sky', [(-SKY, -SKY, wz), (SKY, -SKY, wz), (SKY, SKY, wz), (-SKY, SKY, wz)], (0, 0, -1))
    for k in (-1, 0, 1):                        # 天窗玻璃下的钢格
        fbox(F, 'steel', k * SKY * 0.66 - 0.04, k * SKY * 0.66 + 0.04, -SKY, SKY, wz - 0.1, wz - 0.01, bottom=True)
        fbox(F, 'steel', -SKY, SKY, k * SKY * 0.66 - 0.04, k * SKY * 0.66 + 0.04, wz - 0.1, wz - 0.01, bottom=True)

# ---------- 起 ----------
tops = {}
def _hull(ps):
    ps = sorted(set(ps))
    def cr(o, a, b): return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
    lo, hi = [], []
    for p in ps:
        while len(lo) >= 2 and cr(lo[-2], lo[-1], p) <= 0: lo.pop()
        lo.append(p)
    for p in reversed(ps):
        while len(hi) >= 2 and cr(hi[-2], hi[-1], p) <= 0: hi.pop()
        hi.append(p)
    return lo[:-1] + hi[:-1]                    # 逆时针
HALL_CLIP[:] = _hull(offset_ring(ring_of(HALL[0]), -0.05))
for i, b in BLD:
    E = eave_of(b)
    nm = name_of(b)
    IN_HALL[0] = nm == '中央大厅'
    if nm == '中央大厅':
        # 门厅走得进去（B203）：前后玻璃墙那几条边不起白墙，不盖平屋面（里面是吊顶）
        walls(b, E, skip=hall_glass_edges(b))
        hall_inside(b, E)
        tops[i] = hall(b, E); continue
    r = walls(b, E)
    flat_roof(r, E - 0.03)
    g = b.get('g')
    if not g or min(g[3], g[4]) < 1.0:
        tops[i] = E; continue
    key = min(TOWERS, key=lambda k: math.hypot(k[0] - g[0], k[1] - g[1]))
    if math.hypot(key[0] - g[0], key[1] - g[1]) < 1.0:
        tops[i] = tower(Frame(g), E, TOWERS[key] == 'lantern'); continue
    F = Frame(g)
    if street_front(b):
        # 临东北街的：脊顺着街，檐口朝街，山墙在两头（东北街全景 324–355；盲判第一轮：山花三角直冲街）
        if abs(math.cos(F.a - GATE_ANG)) < 0.5: F.hl, F.hw = F.hw, F.hl; F.a += math.pi / 2; F.c, F.s = math.cos(F.a), math.sin(F.a)
    elif F.hw > F.hl: F.hl, F.hw = F.hw, F.hl; F.a += math.pi / 2; F.c, F.s = math.cos(F.a), math.sin(F.a)
    tops[i] = gable_roof(F, E)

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
out = os.path.join(ROOT, 'public', 'models', 'museum.glb')
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_yup=True, export_apply=False,
                          export_normals=False, export_tangents=False, export_texcoords=True,
                          export_materials='EXPORT', export_extras=False, export_cameras=False, export_lights=False)
tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in objs)
hall_top = max(v for i, v in tops.items() if name_of(W['buildings'][i]) == '中央大厅')
others = max(v for i, v in tops.items() if name_of(W['buildings'][i]) != '中央大厅')
print(f'MUSEUM buildings {len(BLD)} triangles {tris} objects {len(objs)} anchor {AX},{AY} hall top {hall_top:.2f} m, others top {others:.2f} m, size {os.path.getsize(out)} B')
print('MUSEUM parts', sorted(((sum(len(p.vertices) - 2 for p in o.data.polygons), o.name) for o in objs), reverse=True))
assert tris < 30000, f'三角形 {tris} 过 3 万'
assert hall_top > others, '中央大厅要是全馆最高'
