# 方塔（文星阁，苏州大学天赐庄校区）：方形四层的砖阁，三级青石台基，一道大檐的四角攒尖，葫芦顶。
# 用 Blender 后台生成并导出 glb（照双塔 B199、瑞光塔 B196 的做法）。
#   blender -b -P scripts/blender/fangta_pagoda.py   -> public/models/fangta.glb
#
# 坐标：X 东、Y 北、Z 上，原点在塔心地面；导出 glTF（Y 上）后正好是游戏的 v3(x, 北, 高)。
# 方边朝东南西北，南面正中是门（石级在南）。游戏里按占地的边转约 8°（buildings.ts「方塔」段）。
#
# 尺寸（landmarks.md「清单：方塔（单体）」的依据；用户 11-30、12-01 的默认：塔高照真的，放不下的收进占地）：
#   通高 28 m：台基 6.5 m（三级），塔身 15.8 m（四层 5.2、4.35、3.25、3.0），攒尖约 3.4 m，葫芦约 1.3 m、铁尖约 0.95 m（_03_tower 平视量）。
#   占地是 10 m 见方的 OSM 方块（塔心到四边 5.00–5.10 m）：台基三级收进去，离塔心在 x、y 上都不超过 4.95 m
#   （真的底边 14.4 m，边心距 7.2 m）；塔身面宽 8.4 m（真的 8.6 m），台顶留一圈约 0.3 m。不做南面的八字石级（待办 ②）。
#   台基顶在 6.5 m，整个台基都量进占地（不只是 6 m 以下）。
#
# 只导位置、UV（米）、材质名；法线由游戏按面重算，颜色取材质的底色（线性）。
# 一面的部件做一份网格，用共享网格的对象转出来（glb 里只存一份）：一般转 4 次；底层南面的门单做一份。
# 材质名游戏这样认：tile 瓦面、stone 台基、paving 塔脚石板（贴游戏的图集），别的是实色。
# 没有夜里投光（没查到方塔有投光）；方塔是葫芦顶，没有相轮、刹链（不做 chain 材质）。
import bpy, bmesh, math, os
from mathutils import Vector, Matrix

bpy.ops.wm.read_factory_settings(use_empty=True)

def lin(r, g, b):
    """照片取的 sRGB（0–255）换成线性。"""
    return tuple((c / 255) ** 2.2 for c in (r, g, b))

COL = {
    'tile': (0.80, 0.80, 0.80),     # 瓦面：游戏里换成小青瓦图集
    'stone': (0.80, 0.80, 0.78),    # 台基各级的立面：游戏里换成条石图集（塔段里压暗一点）
    'cap': (0.80, 0.80, 0.78),      # 台基各级的压沿石和台面：同一张条石图，塔段里提亮（俯拍数得清三级，盲判第一轮）
    'paving': (0.80, 0.80, 0.78),   # 塔脚一圈石板：游戏里换成铺地图集
    'wall': (0.80, 0.80, 0.80),     # 灰白粉墙：游戏里换成全城的粉墙图（风化、雨痕、斑驳），塔段里压成灰白（_04_tower 向阳 209,191,181）
    'stain': (0.80, 0.80, 0.80),    # 线脚下面雨水冲出的一段：同一张粉墙图，塔段里压暗（_03_tower、_04_tower）
    'ledge': (0.80, 0.80, 0.80),    # 层间线脚：游戏里用粉墙图、压成灰（盲判第二轮：纯色的线脚朝天那面映出天光，成一道亮的浅蓝白边）
    'reveal': lin(160, 155, 146),   # 窗洞里的墙厚：比墙暗一点（灰白墙在游戏里压暗了）
    'frame': lin(112, 52, 40),      # 窗里的暗红褐木框（_02_tower 窗里看得到）
    'void': lin(30, 24, 22),        # 窗洞里面
    'door': lin(78, 50, 36),        # 底层南门的木门
    'sill': lin(150, 146, 136),     # 门槛石
    'hole': lin(44, 40, 38),        # 顶上两层的小方孔
    'lip': lin(52, 50, 50),         # 檐口板：深灰
    'soffit': lin(46, 42, 40),      # 檐底望板：暗（_04_tower 椽子之间是暗的）
    'rafter': lin(74, 68, 62),      # 椽子：深灰褐，比暗望板浅一档还读得出一根根（盲判第二轮：浅米色椽头像一排牙齿）
    'ridge': lin(66, 66, 68),       # 戗脊、翘角：深灰，比瓦面浅一点，脊顶读得出
    'finial': lin(84, 80, 78),      # 葫芦：深灰（_04_tower 87,83,83）
    'iron': lin(40, 40, 42),        # 铁尖
    'bell': lin(66, 58, 46),        # 檐角下挂的小铃：暗铜色（_04_tower 左角下）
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

# ---------- 尺寸 ----------
LIMIT = 4.95                               # 台基（0–6.5 m）在 x、y 上离塔心都不超过它
TIERS = [(0.0, 2.3, 4.90), (2.3, 4.4, 4.66), (4.4, 6.5, 4.43)]   # 三级台基：(底, 顶, 边心距)，逐级往上收约 0.24 m；压沿石再出 5 cm，最底一级外沿正好 4.95
CAP = 0.22                                 # 每级顶上一道压沿石，出 0.05 m
BASE = 6.5                                 # 台顶 = 塔身地面
STOREYS = [5.2, 4.35, 3.25, 3.0]           # 四层层高（照 _03_tower 的比例压到通高 28 m）
FLOORS = [BASE]
for h in STOREYS: FLOORS.append(FLOORS[-1] + h)        # 6.5, 11.7, 16.05, 19.3, 22.3
TOP = FLOORS[-1]                           # 塔身顶（檐下）
A_BOT, A_TOP = 4.2, 3.9                    # 塔身边心距：底 4.2（面宽 8.4），直线收到 0.93；第四层再退 STEP，顶约 0.87（盲判第一轮：远看像直筒；_03_tower 量底层面宽 163 px、顶层 148 px，仰拍看着约 0.91，实际收得比这还少一点，取 0.87 让远看读得出）
STEP = 0.25                                # 第三、四层之间塔身往里退一截（_03_tower 约 0.27 m、_04_tower 约 0.4 m）
def half(z):
    """塔身在高 z 处的边心距：直线收分，第四层再退 STEP。"""
    a = A_BOT + (A_TOP + STEP - A_BOT) * (z - BASE) / (TOP - BASE)
    return a - (STEP if z >= FLOORS[3] - 1e-6 else 0.0)
EAVE_D = 1.75                              # 檐出（塔身顶到檐口，面中）：塔顶收进去了，檐口离塔心仍约 5.3 m
EAVE_Z = TOP + 0.05                        # 檐口上沿（面中）
LIP = 0.3                                  # 檐口板高
OUT, UP = 0.6, 1.4                         # 翼角往外出、往上翘：只在靠角近三成（中段直）。盲判第一轮嫌俯拍看不出翘提到 2.0，第二轮嫌正面看像月牙加牛角：
                                           # _04_tower 平看量，角尖比檐口中段高约 1.3–1.7 m（含钩头 0.5 m），面宽三成以内才起翘
K0 = 0.72                                  # 从 |t| = K0 起翘（中段 ±0.72 直）
APEX = 25.75                               # 攒尖顶（葫芦从这里起）：檐口到顶约 3.4 m（_03_tower 平视量的，顶在面后 4 m 再补一点）
SPIRE = 28.0                               # 铁尖顶 = 通高
WALL_UP = TOP + 0.25                       # 墙一直砌到檐底里面（被望板挡住）

# ---------- 小工具（照 shuangta_pagoda.py） ----------
class Part:
    """一种材质的一块网格（一面），最后做成转开的共享网格对象。"""
    def __init__(self, name, m, uv=False, uvf=None):
        self.name, self.m, self.bm, self.uvf = name, m, bmesh.new(), uvf
        self.uv = self.bm.loops.layers.uv.new('UVMap') if uv or uvf else None
    def face(self, pts, uvs=None):
        vs = [self.bm.verts.new(p) for p in pts]
        if uvs is None and self.uvf: uvs = [self.uvf(p) for p in pts]
        f = self.bm.faces.new(vs)
        if self.uv is not None:
            for l, uv in zip(f.loops, uvs or [(0, 0)] * len(pts)): l[self.uv].uv = uv
        return f
    def quad(self, a, b, c, d, uvs=None): return self.face([a, b, c, d], uvs)
    def lathe(self, c, prof, seg):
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
    def done(self, copies=4, step=math.pi / 2, offset=0.0):
        if not self.bm.faces:
            self.bm.free(); return
        bmesh.ops.remove_doubles(self.bm, verts=self.bm.verts, dist=1e-4)
        me = bpy.data.meshes.new(self.name)
        self.bm.to_mesh(me); self.bm.free()
        me.materials.append(mat(self.m))
        for k in range(copies):
            o = bpy.data.objects.new(f'{self.name}.{k}', me)
            o.rotation_euler = (0, 0, offset + k * step)
            bpy.context.collection.objects.link(o)

UV_MATS = ('tile', 'stone', 'cap', 'paving')
# 粉墙的 UV：u 沿面（米，往正里挪开）、v 就是高（台顶 6.5 m 以上，全在粉墙图的上排，不出墙脚那一排）
WALL_UV = lambda p: (p[1] + 5.0, p[2])
def parts(prefix, names=COL.keys()):
    return {m: Part(f'{prefix}_{m}', m, uv=(m in UV_MATS), uvf=WALL_UV if m in ('wall', 'stain', 'ledge') else None) for m in names}

def done_all(P, **kw):
    for p in P.values(): p.done(**kw)

def sq(a, t, z):
    """边心距 a 的方形朝东那一面上的点：t 从 -1（东南角）到 1（东北角）。"""
    return (a, a * t, z)

def bar(r, p, q, w, h, wq=None, hq=None, bottom=False):
    """p 到 q 一根方条（宽 w、高 h，q 端宽 wq、高 hq）：两侧、顶、端头。"""
    p, q = Vector(p), Vector(q)
    d = q - p; d.z = 0
    if d.length < 1e-4: return
    d.normalize()
    s = Vector((-d.y, d.x, 0)) * (w / 2)
    sq_ = s * ((wq or w) / w)
    up, uq = Vector((0, 0, h)), Vector((0, 0, hq or h))
    r.quad(p - s, q - sq_, q - sq_ + uq, p - s + up)
    r.quad(q + sq_, p + s, p + s + up, q + sq_ + uq)
    r.quad(p - s + up, q - sq_ + uq, q + sq_ + uq, p + s + up)
    r.quad(q - sq_, q + sq_, q + sq_ + uq, q - sq_ + uq)
    if bottom: r.quad(p + s, q + sq_, q - sq_, p - s)

# ---------- 台基 ----------
def plinth():
    """三级青石方台：每级一道直壁，顶上一道出 5 cm 的压沿石，台面收到上一级（顶级收到塔身）。"""
    P = parts('plinth', ('stone', 'cap'))
    st, cp = P['stone'], P['cap']
    def face(a0, a1, z0, z1, v0):
        # 一圈的一面：底边 a0、顶边 a1，UV：u 沿面、v 往上（米）
        st.quad(sq(a0, -1, z0), sq(a0, 1, z0), sq(a1, 1, z1), sq(a1, -1, z1),
                [(0, v0), (2 * a0, v0), (2 * a1, v0 + z1 - z0), (0, v0 + z1 - z0)])
    def under(a_in, a_out, z):
        # 朝下的一圈（压沿石底面）
        cp.quad(sq(a_in, 1, z), sq(a_out, 1, z), sq(a_out, -1, z), sq(a_in, -1, z),
                [(2 * a_in, 0), (2 * a_out, a_out - a_in), (0, a_out - a_in), (0, 0)])
    for k, (z0, z1, a) in enumerate(TIERS):
        nxt = TIERS[k + 1][2] if k + 1 < len(TIERS) else A_BOT
        face(a, a, z0, z1 - CAP, z0)
        ac = a + 0.05
        under(a, ac, z1 - CAP)                    # 压沿石底面
        cp.quad(sq(ac, -1, z1 - CAP), sq(ac, 1, z1 - CAP), sq(ac, 1, z1), sq(ac, -1, z1),
                [(0, z1 - CAP), (2 * ac, z1 - CAP), (2 * ac, z1), (0, z1)])
        cp.quad(sq(nxt, -1, z1), sq(ac, -1, z1), sq(ac, 1, z1), sq(nxt, 1, z1),
                [(0, 0), (0, ac - nxt), (2 * ac, ac - nxt), (2 * nxt, 0)])
    done_all(P)


# ---------- 塔身 ----------
def wall_face(P, z0, z1, hole=None, stain=0.55, holes=()):
    """一层的一面：z0 到 z1 的墙（带收分），正中开 hole = (宽, 窗台高, 窗高, 深, 'window'|'door')；
    上沿 stain 一段换流痕色；holes 是小方孔 (y 的比例, 高, 边长)。"""
    w = P['wall']
    zs_ = z1 - stain
    # 流痕的下沿不是一条直线：一面分 16 段，每个点往下挂 0–0.4 m 不等，像雨水从线脚往下冲出来的一道道（盲判第二轮：
    # 原来一刀齐的下沿看着是一道笔直的接缝）。墙和流痕在这条边上用同一串点。
    def drip(k, n=16):
        if k in (0, n) or not stain: return 0.0
        r = math.sin(k * 12.9898 + z1 * 78.233) * 43758.5453
        r -= math.floor(r)
        return 0.04 + 0.36 * r * r
    edge = [(-half(zs_) + 2 * half(zs_) * k / 16, zs_ - drip(k)) for k in range(17)]
    def ept(y, z): return (half(z), y, z)
    def pt(y, z, d=0.0): return (half(z) - d, y, z)
    def strip(m, y0, y1, za, zb, full=False):
        # y0..y1（full：整面宽）从 za 到 zb 的墙
        if full:
            m.quad((half(za), -half(za), za), (half(za), half(za), za), (half(zb), half(zb), zb), (half(zb), -half(zb), zb))
        else:
            m.quad(pt(y0, za), pt(y1, za), pt(y1, zb), pt(y0, zb))
    if not hole:
        strip(w, 0, 0, z0, zs_, full=True)
    else:
        hw, sill, hh, depth, kind = hole
        zb, zt = z0 + sill, z0 + sill + hh
        spring = zt - hw / 2
        # 墙一块块拼，但拼缝上不许有 T 字接头（一条边的中间点只在一边有，另一边没有）：游戏里那种地方会漏出一道
        # 细亮缝（盲判第二轮：墙上笔直的细接缝，横在窗台、拱顶高，竖在窗边）。所以每块都把邻块在这条边上的点带上。
        def c(z, sgn): return (half(z), sgn * half(z), z)
        arc = [(hw / 2 * math.cos(math.pi * k / 8), spring + hw / 2 * math.sin(math.pi * k / 8)) for k in range(9)]
        if zb > z0 + 1e-4:
            w.face([c(z0, -1), c(z0, 1), c(zb, 1), pt(hw / 2, zb), pt(-hw / 2, zb), c(zb, -1)])
        # 两边的墙：从窗台到拱顶，洞边那条带上起拱点
        w.face([c(zb, -1), pt(-hw / 2, zb), pt(-hw / 2, spring), pt(-hw / 2, zt), c(zt, -1)])
        w.face([pt(hw / 2, zb), c(zb, 1), c(zt, 1), pt(hw / 2, zt), pt(hw / 2, spring)])
        # 拱：半圆，8 段；拱上的墙一段段补到 zt
        for (y0, a0), (y1, a1) in zip(arc, arc[1:]):
            w.quad(pt(y1, a1), pt(y0, a0), pt(y0, zt), pt(y1, zt))
        # 拱顶以上到流痕：底边带上拱上每一段的点
        w.face([c(zt, -1)] + [pt(y, zt) for y, _ in reversed(arc)] + [c(zt, 1)] + [ept(y, z) for y, z in reversed(edge)])
        # 洞口：两侧和拱顶是墙厚（reveal），往里 depth；窗台（或门槛）
        outline = [(hw / 2, zb)] + arc + [(-hw / 2, zb)]
        rv = P['reveal']
        for (y0, a0), (y1, a1) in zip(outline, outline[1:]):
            rv.quad(pt(y0, a0), pt(y1, a1), pt(y1, a1, depth), pt(y0, a0, depth))
        floor = P['sill'] if kind == 'door' else rv
        floor.quad(pt(hw / 2, zb), pt(hw / 2, zb, depth), pt(-hw / 2, zb, depth), pt(-hw / 2, zb))
        back = outline                 # 洞底朝外（outline 从外面看是逆时针）
        if kind == 'door':
            # 木门两扇，中间一道暗缝
            P['door'].face([pt(y, z, depth) for y, z in back])
            P['void'].quad(pt(-0.025, zb + 0.02, depth - 0.01), pt(0.025, zb + 0.02, depth - 0.01), pt(0.025, zt - 0.05, depth - 0.01), pt(-0.025, zt - 0.05, depth - 0.01))
            # 门前一道门槛石，伸出墙面 0.1
            P['sill'].quad(pt(-hw / 2 - 0.1, zb + 0.12, -0.1), pt(hw / 2 + 0.1, zb + 0.12, -0.1), pt(hw / 2 + 0.1, zb + 0.12), pt(-hw / 2 - 0.1, zb + 0.12))
            P['sill'].quad(pt(-hw / 2 - 0.1, zb, -0.1), pt(hw / 2 + 0.1, zb, -0.1), pt(hw / 2 + 0.1, zb + 0.12, -0.1), pt(-hw / 2 - 0.1, zb + 0.12, -0.1))
        else:
            # 窗：里面暗，靠外 0.06 一圈暗红褐木框（宽 7 cm）
            P['void'].face([pt(y, z, depth) for y, z in back])
            fd, fw = depth - 0.06, 0.07
            fr = P['frame']
            inner = [(y * (hw / 2 - fw) / (hw / 2), zb + fw + (z - zb) * (hh - 2 * fw) / hh) for y, z in outline]
            for (o0, o1), (i0, i1) in zip(zip(outline, outline[1:]), zip(inner, inner[1:])):
                fr.quad(pt(o0[0], o0[1], fd), pt(o1[0], o1[1], fd), pt(i1[0], i1[1], fd), pt(i0[0], i0[1], fd))
            fr.quad(pt(outline[-1][0], outline[-1][1], fd), pt(outline[0][0], outline[0][1], fd), pt(inner[0][0], inner[0][1], fd), pt(inner[-1][0], inner[-1][1], fd))
            # 中间一根竖档
            fr.quad(pt(-0.03, zb, fd), pt(0.03, zb, fd), pt(0.03, spring, fd), pt(-0.03, spring, fd))
    # 流痕：上沿一段暗一点的墙
    if stain: P['stain'].face([ept(y, z) for y, z in edge] + [(half(z1), half(z1), z1), (half(z1), -half(z1), z1)])
    # 小方孔：贴在墙面外 2 cm 的暗方块，四边有一点墙厚
    for fy, hz, s in holes:
        a = half(hz) + 0.02
        y = fy * half(hz)
        P['hole'].quad((a, y - s / 2, hz - s / 2), (a, y + s / 2, hz - s / 2), (a, y + s / 2, hz + s / 2), (a, y - s / 2, hz + s / 2))

def ledge(P, z, a_below, a_above, out=0.05, h=0.09):
    """层间线脚：一道 9 cm 高、出 5 cm 的细凸条（盲判第二轮：原来 12/7 cm 比照片粗）；底面朝下，顶面斜回上一层的墙。"""
    lg = P['ledge']
    ao = a_below + out
    lg.quad(sq(ao, -1, z - h), sq(a_below, -1, z - h), sq(a_below, 1, z - h), sq(ao, 1, z - h))      # 底面
    lg.quad(sq(ao, -1, z - h), sq(ao, 1, z - h), sq(ao, 1, z), sq(ao, -1, z))                         # 立面
    lg.quad(sq(ao, -1, z), sq(ao, 1, z), sq(a_above, 1, z + 0.08), sq(a_above, -1, z + 0.08))           # 顶面：陡一点斜回墙（平的朝天那面映天光，成一道亮边）
    # 方角：立面到角上要接住相邻那面的立面（一面做到 t=±1，转 4 次就封住了；底面同）

# 每层的窗：(宽, 窗台离地, 窗高, 深)。窗都在一层的下半截，上面三层窗台只比下面的线脚高 0.3 m 上下（_03_tower、_04_tower）。
WIN = [(0.7, 0.9, 1.4, 0.4), (0.66, 0.35, 1.35, 0.35), (0.64, 0.3, 1.3, 0.35), (0.62, 0.3, 1.25, 0.3)]
# 小方孔：(面上的位置 y/边心距, 高, 边长)；第三层一个、顶层两个（_03_tower、_04_tower）
HOLES = [((-0.85, 10.1, 0.16),), (), ((0.62, 18.3, 0.16),), ((-0.55, 21.0, 0.15), (0.6, 20.7, 0.15))]

def body():
    for i in range(4):
        z0, z1 = FLOORS[i], FLOORS[i + 1]
        top = WALL_UP if i == 3 else z1
        if i == 0:
            # 底层：东、北、西三面窗；南面是门（石级在南）
            P = parts('s0_win')
            wall_face(P, z0, top, hole=(*WIN[0], 'window'), holes=HOLES[0])
            done_all(P, copies=3)
            P = parts('s0_door')
            wall_face(P, z0, top, hole=(1.1, 0.0, 2.4, 0.6, 'door'), holes=HOLES[0])
            done_all(P, copies=1, offset=-math.pi / 2)
        else:
            P = parts(f's{i}')
            wall_face(P, z0, top, hole=(*WIN[i], 'window'), holes=HOLES[i], stain=0.0 if i == 3 else 0.55)
            done_all(P)
        if i < 3:
            P = parts(f'l{i}', ('ledge',))
            ledge(P, z1, half(z1 - 1e-4), half(z1 + 1e-4))
            done_all(P)

# ---------- 檐和攒尖顶 ----------
def eave_pt(a, t, z, out, up):
    """檐口线：方形面上 a 处，只在靠角三成半往外出 out、往上翘 up（角上沿对角线出）；中段直（盲判第一轮：
    原来从五成起翘，俯看两角之间近乎一弯月牙；第二轮：正面看还像月牙，起翘再往角上收）。"""
    k = max(0.0, (abs(t) - K0) / (1 - K0)) ** 2
    n = Vector((1, t)).normalized()
    return (a + n.x * out * k, a * t + n.y * out * k, z + up * k)

TS = [-1, -0.95, -0.9, -0.84, -0.78, -0.72, -0.54, -0.36, -0.18, 0.0, 0.18, 0.36, 0.54, 0.72, 0.78, 0.84, 0.9, 0.95, 1]   # 檐口沿面分 18 段：中段直，靠角密；中段每段不过 1 m，瓦的 u 不跨 2 m 的图格（见 roof() 瓦的 UV）
NS = len(TS) - 1
def corner_k(t): return max(0.0, (abs(t) - K0) / (1 - K0)) ** 2
AE = half(TOP) + EAVE_D                      # 檐口边心距（面中）

def roof():
    """一道大檐的四角攒尖：瓦面从檐口凹着收到顶，四条深灰戗脊，翼角细尖高挑；檐口深灰板，檐底暗望板和一排椽子。"""
    P = parts('roof', ('tile', 'lip', 'soffit', 'rafter', 'ridge', 'wall', 'bell'))
    H = APEX - EAVE_Z
    rows = []
    NR = 8
    for k in range(NR + 1):
        f = k / NR
        r = AE * (1 - f) + 0.3 * f
        z = EAVE_Z + H * (0.6 * f + 0.4 * f * f)            # 凹曲面：檐口缓、到顶陡，凹得浅（盲判第二轮：0.35/0.65 凹得像帐篷；_04_tower 坡面近乎直、只檐口一段缓）
        fade = (1 - f) ** 2.2                                # 翘只在檐口附近，往上很快收平（不成牛角）
        rows.append([eave_pt(r, t, z, OUT * fade, UP * fade) for t in TS])
    # 瓦的 UV：每一行、每一列各自从图的格子里面起（v 起在 0.25 m + 行距的零头，u 起在 0.2 m + 列距的零头；小青瓦
    # 8 列 16 行一格，列距 0.25 m、行距 0.125 m，所以花纹接得上），一块瓦面永远碰不到格子边。全城屋顶的图集在格子边上
    # 瓦面跨过图格边（u 过 2 m、游戏里 fract 折回）的地方，上午太阳下会亮出一道橙黄虚线（盲判第一轮；全城房顶的同一毛病
    # 进了待办 ⑤）。12-01 对照：把 u 全压进格子中间，虚线就没了，所以塔上让每块瓦面的 u 都落在格子里面（下面的 assert）。
    acc = 0.0
    mid = NS // 2
    for k in range(NR):
        sl = math.dist(rows[k][mid], rows[k + 1][mid])
        v0 = 0.25 + acc % 0.125
        for j in range(NS):
            U0, U1 = (TS[j] + 1) * AE, (TS[j + 1] + 1) * AE
            u0 = 0.2 + U0 % 0.25
            u1 = u0 + U1 - U0
            assert u1 <= 1.8, (j, u1)
            P['tile'].quad(rows[k][j], rows[k][j + 1], rows[k + 1][j + 1], rows[k + 1][j], [(u0, v0), (u1, v0), (u1, v0 + sl), (u0, v0 + sl)])
        acc += sl
    e = rows[0]
    aw = half(TOP)
    # 望板贴墙那条边跟着翼角往上抬六成（盲判第一轮：角下的望板从下面看是一大片垂下来的黑鳍），墙补到它下面。
    inner = lambda t: sq(aw, t, WALL_UP + UP * 0.6 * corner_k(t))
    for j in range(NS):
        e0, e1 = e[j], e[j + 1]
        b0, b1 = (e0[0], e0[1], e0[2] - LIP), (e1[0], e1[1], e1[2] - LIP)
        P['lip'].quad(b0, b1, e1, e0)
        # 望板：檐口板底到墙（墙在檐下里面砌到 WALL_UP）
        P['soffit'].quad(b1, b0, inner(TS[j]), inner(TS[j + 1]))
        if corner_k(TS[j]) > 0 or corner_k(TS[j + 1]) > 0:
            P['wall'].quad(sq(aw, TS[j], WALL_UP - 0.05), sq(aw, TS[j + 1], WALL_UP - 0.05), inner(TS[j + 1]), inner(TS[j]))
    # 椽子：一面 21 根浅灰的，从墙到檐口板底，贴在暗望板下，一根根读得出；到角上顺着翼角散开
    for t in [-0.95 + 1.9 * k / 20 for k in range(21)]:
        e0 = eave_pt(AE, t, EAVE_Z, OUT, UP)
        w0 = Vector(inner(t)); w1 = Vector((e0[0], e0[1], e0[2] - LIP))
        dz = Vector((0, 0, -0.1))
        bar(P['rafter'], w0 + dz + Vector((0, 0, -0.005)), w1 + dz, 0.1, 0.1, hq=0.1, bottom=True)
    # 戗脊：顺着角上那一列从檐角到顶，压在瓦上
    corner = [Vector(r[-1]) for r in rows]
    for p, q in zip(corner, corner[1:]):
        # （盲判第二轮：原来只高出瓦面 16 cm，看着只是瓦面的一道折痕；_04_tower 的戗脊是高出瓦面的一道脊）
        bar(P['ridge'], p - Vector((0, 0, 0.05)), q - Vector((0, 0, 0.05)), 0.26, 0.38)   # 一样粗（原来每段从粗收细，接头处一级级像锯齿）
    # 翼角尖：从檐角往外、往上挑一截细尖（_04_tower：角尖细而高挑），两段收成尖
    tip = corner[0] - Vector((0, 0, 0.04))
    d = Vector((tip.x, tip.y, 0)).normalized()
    c1 = tip + d * 0.3 + Vector((0, 0, 0.18))
    c2 = c1 + d * 0.1 + Vector((0, 0, 0.3))
    bar(P['ridge'], tip - d * 0.1, c1, 0.2, 0.2, wq=0.13, hq=0.13, bottom=True)
    bar(P['ridge'], c1, c2, 0.13, 0.13, wq=0.04, hq=0.04, bottom=True)
    # 角下挂一个小铃（_04_tower 左角下看得到一个，盲判第一轮指出；另三个角照样挂）：短吊杆、钟形铃
    hang = Vector(corner[0]) - d * 0.25 - Vector((0, 0, LIP))
    bar(P['bell'], hang - Vector((0, 0, 0.22)) - d * 0.01, hang - Vector((0, 0, 0.22)) + d * 0.01, 0.025, 0.22)
    bz = hang.z - 0.22
    P['bell'].lathe((hang.x, hang.y), [(0.0, bz - 0.27), (0.12, bz - 0.27), (0.09, bz - 0.15), (0.07, bz - 0.04), (0.03, bz)], 10)
    done_all(P)

def finial():
    """葫芦顶：座、下面大的一节、箍、上面小的一节，再一根细铁尖（_04_tower）。没有相轮、刹链。"""
    f = Part('finial', 'finial')
    z = APEX - 0.15
    f.lathe((0, 0), [(0.0, z), (0.42, z), (0.45, z + 0.12), (0.3, z + 0.3)], 16)                   # 座
    z += 0.3
    prof = [(0.2, z)]
    for k in range(1, 8):
        th = math.pi * k / 8
        prof.append((0.2 + 0.3 * math.sin(th), z + 0.6 * (1 - math.cos(th)) / 2))
    prof.append((0.14, z + 0.62))
    f.lathe((0, 0), prof, 16)                                                                    # 下面大的一节
    z += 0.62
    f.lathe((0, 0), [(0.14, z), (0.26, z + 0.02), (0.26, z + 0.1), (0.12, z + 0.12)], 16)          # 箍
    z += 0.12
    prof = [(0.12, z)]
    for k in range(1, 8):
        th = math.pi * k / 8
        prof.append((0.12 + 0.2 * math.sin(th), z + 0.45 * (1 - math.cos(th)) / 2))
    prof.append((0.06, z + 0.48))
    f.lathe((0, 0), prof, 14)                                                                    # 上面小的一节
    z += 0.48
    f.done(copies=1)
    sp = Part('spire', 'iron')
    sp.lathe((0, 0), [(0.05, z - 0.05), (0.04, z + 0.4), (0.0, SPIRE)], 6)
    sp.done(copies=1)
    return z

# ---------- 塔脚一圈石板 ----------
# 台基脚下一圈 0.9 m 宽的石板（门、石级在南，但石级放不下，没做）。地面上的东西，不算占地（不量它）。
WALK_Z, APRON = 0.08, 5.85
def walks():
    wk = Part('walk', 'paving', uv=True)
    a0 = TIERS[0][2] - 0.02
    q = [sq(a0, -1, WALK_Z), sq(APRON, -1, WALK_Z), sq(APRON, 1, WALK_Z), sq(a0, 1, WALK_Z)]
    wk.face(q, [(p[1], p[0]) for p in q])
    side = [sq(APRON, -1, 0), sq(APRON, 1, 0), sq(APRON, 1, WALK_Z), sq(APRON, -1, WALK_Z)]
    wk.face(side, [(p[1], p[2]) for p in side])
    wk.done()

plinth()
walks()
body()
roof()
zf = finial()

# ---------- 导出 ----------
out = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'public', 'models', 'fangta.glb'))
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_yup=True, export_apply=False,
                          export_normals=False, export_tangents=False, export_texcoords=True,
                          export_materials='EXPORT', export_extras=False, export_cameras=False, export_lights=False)
objs = list(bpy.context.collection.objects)
tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in objs)
uniq = sum(sum(len(p.vertices) - 2 for p in me.polygons) for me in bpy.data.meshes if me.users)
top = max((o.matrix_world @ v.co).z for o in objs for v in o.data.vertices)
tower = [o for o in objs if not o.name.startswith('walk')]
low = [(o.matrix_world @ v.co) for o in tower for v in o.data.vertices if (o.matrix_world @ v.co).z <= BASE + 1e-3]
xy = max(max(abs(p.x), abs(p.y)) for p in low)
reach = max(math.hypot(*(o.matrix_world @ v.co).xy) for o in tower for v in o.data.vertices)
print(f'FANGTA triangles {tris} (unique {uniq}) objects {len(objs)} top {top:.2f} m, plinth |x|,|y| up to {BASE} m {xy:.2f} m (limit {LIMIT}), widest {reach:.2f} m, size {os.path.getsize(out)} B')
print('FT floors', [round(z, 2) for z in FLOORS], 'apex', APEX, 'gourd top', round(zf, 2), 'eave corner', [round(c, 2) for c in eave_pt(AE, 1, EAVE_Z, OUT, UP)])
assert xy <= LIMIT + 1e-4, f'台基伸出占地：{xy:.2f} > {LIMIT}'
assert abs(top - SPIRE) < 0.01, f'通高 {top:.2f} 不是 {SPIRE}'
