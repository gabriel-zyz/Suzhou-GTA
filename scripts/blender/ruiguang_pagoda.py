# 瑞光塔（瑞光寺塔）：八角七层砖身木檐楼阁式塔，用 Blender 后台生成并导出 glb（照北寺塔 B191 的做法）。
#   blender -b -P scripts/blender/ruiguang_pagoda.py   -> public/models/ruiguang.glb
#
# 坐标：X 东、Y 北、Z 上，原点在塔心地面；导出 glTF（Y 上）后正好是游戏的 v3(x, 北, 高)。
# 八角的顶点在 22.5° + 45°k：直边（正面）朝东南西北，游戏里不再转（卫星图 rg_sat_tower.png，buildings.ts「瑞光塔」）。
#
# 尺寸（landmarks.md「一级清单：瑞光塔」的依据；用户 11-30：副阶和台基收进现有占地，塔高照真的 53.6 m 含刹）：
#   全高 53.6 m，刹约 10 m（约 1/6）；二层塔身对边 9.0 m（全高 / 二层对边 6.0，对角 5.5），往上收到 0.68；腰檐出 2.0 m；层高 6.4 m 起每层减 0.3 m。
#   缩小版占地是 19 边近圆，塔心到边 7.92–8.08 m：6 m 以下（台基、副阶柱、副阶檐的大部分）都收在 7.9 m 以内；
#   副阶檐只在檐角起翘过了 6 m 以后才往外出到约 8.5 m（6 m 以上不占地）。底层塔身对边 9.8 m（真的 11.2 m，
#   缩一点好让副阶露出来）；真塔副阶离塔身 4.7 m、基台对边 23 m，这里副阶檐口只比塔身出 2 m，见 B196「放不下」。
#
# 只导位置、瓦面和台基的 UV（米）、材质名；法线由游戏按面重算，颜色取材质的底色（线性）。
# 一面一层的部件做一份网格，用共享网格的对象转出来（glb 里只存一份）：一般转 8 次；门、窗上下交错的面转 4 次。
# 材质名游戏这样认：tile 瓦面、stone 台基（贴游戏的图集），bracket、soffit 是檐底（夜里最亮），别的是实色。
import bpy, bmesh, math, os
from mathutils import Vector, Matrix

bpy.ops.wm.read_factory_settings(use_empty=True)

def lin(r, g, b):
    """照片取的 sRGB（0–255）换成线性。"""
    return tuple((c / 255) ** 2.2 for c in (r, g, b))

COL = {
    'tile': (0.80, 0.80, 0.80),     # 瓦面：游戏里换成小青瓦图集
    'tile_f': (0.80, 0.80, 0.80),   # 副阶瓦面：同一张图集，游戏里另给一个偏暖的底色（第三轮：缓坡迎天光偏蓝灰）
    'stone': (0.80, 0.80, 0.78),    # 台基（须弥座、踏步）：游戏里换成浅色细石图集
    'paving': (0.80, 0.80, 0.78),   # 踏步前的铺地：游戏里换成青石板图集
    'ridge': lin(138, 134, 126),    # 戗脊、翘角：浅灰（第三轮略压暗、偏暖，不发白发蓝）
    'lip': lin(126, 122, 114),      # 檐口线：细的浅灰（第三轮：0.26 厚的白带像飘带，rg_commons_08_top 是一道细灰线）
    'wall': lin(206, 150, 108),     # 柱间粉墙：浅赭（rg_commons_08_mid；B196 第二轮从米白往赭靠）
    'column': lin(104, 38, 30),     # 柱、额枋：深红褐
    'bracket': lin(124, 46, 34),    # 斗拱：暗红褐
    'soffit': lin(96, 36, 28),      # 檐底望板：椽子中间的暗面（第四轮压暗，好让椽子一根根亮出来）
    'rafter': lin(140, 64, 48),     # 檐椽、翼角椽（第四轮：檐底原来是一整块光滑的弯面，像帐篷布）
    'door': lin(26, 20, 18),        # 壸门、窗里
    'rail': lin(128, 50, 38),       # 栏杆：红褐（第二轮压暗，不要亮红）
    'panel': lin(108, 40, 32),      # 栏杆华板
    'floor': lin(120, 44, 34),      # 平座檐板
    'iron': lin(30, 28, 26),        # 铁刹、风铎
    'chain': lin(72, 68, 62),       # 刹链（第四轮：细一点、浅一点，远处读成一根细线或看不见，不碎成黑点）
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
T8 = math.tan(math.pi / 8)
PL = 1.2                     # 须弥座高（第二轮 1.0 → 1.2，看着太矮）
PL_A = 7.2                   # 须弥座边心距（角 7.79，占地 7.92 以内）
A0 = 4.9                     # 底层塔身边心距
FA, FZ = 6.9, 5.4            # 副阶檐口边心距、檐口高
FCOL = 6.35                  # 副阶柱列边心距
FSL = 0.65                   # 副阶檐坡（第二轮 0.5 → 0.65：缓坡迎着天光发蓝灰，和上面各层不一样）
FOUT, FUP = 0.85, 1.3       # 副阶檐角出翘、起翘（6 m 以下仍在 7.9 m 以内，过了 6 m 才出去）
N = 6                        # 二至七层
# 收分（第三轮：远看仍像直筒）。rg_commons_08 量的：二层到七层，相邻两道腰檐的间距 6.7 → 3.7（约 0.55），檐角宽 405 → 258 px
# （0.64，仰拍上面还要再显小一点）。这里层高 7.2 → 4.1（0.57），塔身边心距 4.6 → 2.75、出檐 2.2 → 1.35，
# 檐角外缘（边心距 + 出檐）6.8 → 4.1（0.60）；塔身往上越收越快（卷杀）。全高仍是 53.6。
A = [4.6 - 1.85 * (i / (N - 1)) ** 1.2 for i in range(N)]   # 塔身边心距
H = [7.2, 6.4, 5.6, 4.8, 4.3, 4.1]                            # 层高（平座面到上一层平座面）
HW = [3.4, 3.1, 2.8, 2.55, 2.3, 2.3]                          # 各层塔身墙高（平座面到斗拱下）
BH = [1.0 - 0.25 * i / (N - 1) for i in range(N)]            # 斗拱层高，往上变矮
Z = [8.0 + sum(H[:i]) for i in range(N)]                 # 各层地面
D0, D1 = 2.2, 1.35            # 腰檐出檐：二层 2.2（6 m 以上，不受占地和售票厅限）往上收到 1.35
def Dk(i): return D0 + (D1 - D0) * i / (N - 1)
SLOPE = 0.65                 # 檐坡（檐面微凹）
OUT, UP = 0.85, 1.1          # 腰檐檐角出翘、起翘（二层；往上跟出檐一起收）
def Sk(i): return 0.45 + 0.55 * Dk(i) / D0                   # 第 i 层檐角出翘、起翘、钩头的比例
BAL = 0.8                    # 平座栏杆离塔身
APEX = 44.0                  # 攒尖顶尖（刹 9.6 m）
TOP = 53.6                   # 刹尖

def wall_top(i): return Z[i] + HW[i]
def lip_z(i): return wall_top(i) + BH[i] + 0.05
for _i in range(N - 1):
    _zin = lip_z(_i) + Dk(_i) * SLOPE
    assert _zin < Z[_i + 1] - 0.05, f'第 {_i + 2} 层檐顶 {_zin:.2f} 顶到上一层平座 {Z[_i + 1]:.2f}'
assert lip_z(N - 1) < APEX - 3.0

# ---------- 小工具 ----------
class Part:
    """一种材质的一块网格（一面），最后做成转开的共享网格对象。"""
    def __init__(self, name, m, uv=False):
        self.name, self.m, self.bm = name, m, bmesh.new()
        self.uv = self.bm.loops.layers.uv.new('UVMap') if uv else None
    def face(self, pts, uvs=None):
        vs = [self.bm.verts.new(p) for p in pts]
        f = self.bm.faces.new(vs)
        if self.uv is not None:
            for l, uv in zip(f.loops, uvs or [(0, 0)] * len(pts)): l[self.uv].uv = uv
        return f
    def quad(self, a, b, c, d, uvs=None): return self.face([a, b, c, d], uvs)
    def box(self, c, sx, sy, sz, rot=0.0, bottom=True, back=True):
        """轴向盒子，绕 Z 转 rot，面朝外；back=False 不做贴墙的 -x 面。"""
        sz2 = sz / 2
        R = Matrix.Rotation(rot, 3, 'Z')
        def P(x, y, z): return tuple(Vector(c) + R @ Vector((x * sx / 2, y * sy / 2, z * sz2)))
        fs = [((-1,-1,1),(1,-1,1),(1,1,1),(-1,1,1)),
              ((-1,-1,-1),(1,-1,-1),(1,-1,1),(-1,-1,1)), ((1,1,-1),(-1,1,-1),(-1,1,1),(1,1,1)),
              ((1,-1,-1),(1,1,-1),(1,1,1),(1,-1,1))]
        if back: fs.append(((-1,1,-1),(-1,-1,-1),(-1,-1,1),(-1,1,1)))
        if bottom: fs.append(((-1,-1,-1),(-1,1,-1),(1,1,-1),(1,-1,-1)))
        for f in fs: self.face([P(*v) for v in f])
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
    def done(self, copies=8, step=math.pi / 4, offset=0.0):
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

UV_MATS = ('tile', 'tile_f', 'stone', 'paving')
def parts(prefix, names=COL.keys()):
    return {m: Part(f'{prefix}_{m}', m, uv=(m in UV_MATS)) for m in names}

def done_all(P, **kw):
    for p in P.values(): p.done(**kw)

def ring_pt(a, t, z):
    """边心距 a 的八角朝东那一面上的点：t 从 -1（-22.5° 角）到 1（+22.5° 角）。"""
    return (a, a * T8 * t, z)

def eave_pt(a, t, z, out, up):
    """檐口线：直边 a 处，往两角出翘 out、起翘 up，角上的点仍在角线上。"""
    k = abs(t) ** 2.2
    n = Vector((1, T8 * t)).normalized()
    return (a + n.x * out * k, a * T8 * t + n.y * out * k, z + up * k)

TS = [-1 + 2 * i / 10 for i in range(11)]   # 檐口沿面分 10 段

def eave(P, a_in, z_in, a_out, z_out, out, up, soffit_to, thick=0.12, sag=0.18):
    """一面的檐：瓦面分两段、中间下凹（檐面微凹），细的浅灰檐口线，檐底到斗拱外沿；返回檐口点、下凹的中线和内沿点。"""
    tile, lip, sof = P['tile'], P['lip'], P['soffit']
    edge = [eave_pt(a_out, t, z_out, out, up) for t in TS]
    inner = [ring_pt(a_in, t, z_in) for t in TS]
    mid = []
    for e, n in zip(edge, inner):
        m = [(e[j] + n[j]) / 2 for j in range(3)]
        m[2] -= sag
        mid.append(tuple(m))
    for i in range(10):
        u0, u1 = (TS[i] + 1) * a_out * T8, (TS[i + 1] + 1) * a_out * T8
        acc = 0.0
        for r0, r1 in ((edge, mid), (mid, inner)):
            sl = math.dist(r0[i], r1[i])
            tile.quad(r0[i], r0[i + 1], r1[i + 1], r1[i], [(u0, acc), (u1, acc), (u1, acc + sl), (u0, acc + sl)])
            acc += sl
        e0, e1 = edge[i], edge[i + 1]
        lip.quad((e0[0], e0[1], e0[2] - thick), (e1[0], e1[1], e1[2] - thick), e1, e0)
        sa, sz = soffit_to
        s0, s1 = ring_pt(sa, TS[i], sz), ring_pt(sa, TS[i + 1], sz)
        sof.quad((e1[0], e1[1], e1[2] - thick), (e0[0], e0[1], e0[2] - thick), s0, s1)
    rafters(P, a_out, z_out, out, up, thick, soffit_to)
    return edge, mid, inner

def rafter(r, p, q, w=0.1, h=0.1):
    """一根椽子：贴在檐底 p→q 下面，两侧、底面（顶藏在望板里，不做）。"""
    p, q = Vector(p), Vector(q)
    d = q - p; d.z = 0
    if d.length < 1e-4: return
    d.normalize()
    sd = Vector((-d.y, d.x, 0)) * (w / 2)
    dn = Vector((0, 0, -h))
    r.quad(p - sd, q - sd, q - sd + dn, p - sd + dn)
    r.quad(q + sd, p + sd, p + sd + dn, q + sd + dn)
    r.quad(p - sd + dn, q - sd + dn, q + sd + dn, p + sd + dn)

RAFTER_T = [-1 + (2 * k + 1) / 10 for k in range(10)]   # 一面十根，越往角越顺着起翘散开（翼角椽）
def rafters(P, a_out, z_out, out, up, thick, soffit_to):
    sa, sz = soffit_to
    for t in RAFTER_T:
        e = eave_pt(a_out, t, z_out, out, up)
        rafter(P['rafter'], ring_pt(sa, t, sz), (e[0], e[1], e[2] - thick + 0.01))

def bar(r, p, q, w, h, wq=None, bottom=False):
    """p 到 q 一根方条（宽 w、高 h，q 端宽 wq）：两侧、顶、端头。"""
    p, q = Vector(p), Vector(q)
    d = q - p; d.z = 0
    if d.length < 1e-4: return
    d.normalize()
    s = Vector((-d.y, d.x, 0)) * (w / 2)
    sq = s * ((wq or w) / w)
    up = Vector((0, 0, h))
    r.quad(p - s, q - sq, q - sq + up, p - s + up)
    r.quad(q + sq, p + s, p + s + up, q + sq + up)
    r.quad(p - s + up, q - sq + up, q + sq + up, p + s + up)
    r.quad(q - sq, q + sq, q + sq + up, q - sq + up)
    if bottom: r.quad(p + s, q + sq, q - sq, p - s)

def corner_ridge(P, inner_c, tip, w=0.24, h=0.2, horn=0.75, hook=0.14, mid=None):
    """戗脊：从内角顺着下凹的瓦面（mid）到檐角，再挑起一截往上弯的钩头；角下挂一只风铎（一面只做 +22.5° 那个角）。
    第三轮：原来是内角到檐角一根直条，中间比下凹的瓦面高出 0.18 m，侧面露成一块淡蓝白的板；现在两段贴着瓦、底下压进瓦里。"""
    r = P['ridge']
    a, b = Vector(inner_c), Vector(tip)
    d = (b - a); d.z = 0; d.normalize()
    sink = Vector((0, 0, 0.06))
    if mid is not None:
        m = Vector(mid)
        bar(r, a - sink, m - sink, w, h)
        bar(r, m - sink, b - sink, w, h)
    else:
        bar(r, a - sink, b - sink, w, h)
    b = b - sink
    # 钩头：两段，越往上越细，尖往上挑
    c1 = b + d * horn * 0.55 + Vector((0, 0, horn * 0.45))
    c2 = c1 + d * horn * 0.25 + Vector((0, 0, horn * 0.6))
    bar(r, b, c1, w * 0.85, h * 0.9, w * 0.6, bottom=True)
    bar(r, c1, c2, w * 0.6, h * 0.6, w * 0.3, bottom=True)
    # 风铎：挂在翘头下面、檐口线底下，一根铁钩连着（第二轮：原来挂在翘头外 0.25 m，和檐角脱开悬空）
    top = b.z + 0.06 - 0.14
    at = b - d * 0.1
    if hook > 0:
        P['iron'].box((at.x, at.y, top - hook / 2 + 0.03), 0.05, 0.05, hook + 0.06, bottom=False)
    bz = top - hook
    P['iron'].lathe((at.x, at.y), [(0.03, bz), (0.08, bz - 0.12), (0.1, bz - 0.36), (0, bz - 0.36)], 5)

def opening(P, a, z0, z1, kind, dw=1.05, dh=2.3, wz=(1.0, 2.3)):
    """当心间：kind 'door' 壸门（门洞，上沿尖拱，往里 0.35 m 黑）；'window' 直棂窗。返回中间一间墙要补的洞（y0,y1,za,zb）。
    门窗高跟着墙高收（第三轮收分后上面几层墙矮了），上沿离额枋底至少 0.45 m。"""
    hw = z1 - z0
    dh = min(dh, hw - 0.45)
    wz = (min(wz[0], 0.35 * hw), min(wz[1], hw - 0.5))
    if kind == 'door':
        top, spring = z0 + dh, z0 + dh - 0.55
        arc = []
        for k in range(7):
            th = math.pi / 2 * k / 6
            arc.append((dw / 2 * math.cos(th) ** 1.25, spring + (top - spring) * math.sin(th)))
        arc += [(-y, z) for y, z in reversed(arc[:-1])]          # 从 +dw/2 走到 -dw/2
        w = P['wall']
        for k in range(len(arc) - 1):
            (y0, zz0), (y1, zz1) = arc[k], arc[k + 1]
            w.quad((a, y1, zz1), (a, y0, zz0), (a, y0, z1), (a, y1, z1))
        pts = [(dw / 2, z0)] + arc + [(-dw / 2, z0)]
        inset = a - 0.35
        for k in range(len(pts) - 1):
            (y0, zz0), (y1, zz1) = pts[k], pts[k + 1]
            P['column'].quad((a, y0, zz0), (a, y1, zz1), (inset, y1, zz1), (inset, y0, zz0))
        P['door'].face([(inset, y, z) for y, z in reversed(pts)])
        return (-dw / 2, dw / 2)
    # 直棂窗：隐出的，墙上一个深红方框、几根粗竖棂，后面是墙不是黑洞（第二轮：原来里面黑，远看和壸门一样，
    # 看不出四至七层门窗上下交错；rg_commons_08_mid 里门是黑的尖拱洞，窗是浅墙上的红棂）
    wz0, wz1 = z0 + wz[0], z0 + wz[1]
    ww = dw + 0.1
    c = P['column']
    for z_a, z_b in ((wz0 - 0.1, wz0), (wz1, wz1 + 0.1)):
        c.quad((a + 0.06, -ww / 2 - 0.1, z_a), (a + 0.06, ww / 2 + 0.1, z_a), (a + 0.06, ww / 2 + 0.1, z_b), (a + 0.06, -ww / 2 - 0.1, z_b))
    for y_a, y_b in ((-ww / 2 - 0.1, -ww / 2), (ww / 2, ww / 2 + 0.1)):
        c.quad((a + 0.06, y_a, wz0), (a + 0.06, y_b, wz0), (a + 0.06, y_b, wz1), (a + 0.06, y_a, wz1))
    for k in range(5):
        y = -ww / 2 + ww * (k + 1) / 6
        c.quad((a + 0.07, y - 0.06, wz0), (a + 0.07, y + 0.06, wz0), (a + 0.07, y + 0.06, wz1), (a + 0.07, y - 0.06, wz1))
    return None

def body_face(P, a, z0, z1, centre, sides=None):
    """一面塔身：三间，转角柱和两根间柱（深红褐），柱间粉墙；当心间开门或窗，两次间 sides 可开直棂窗。"""
    half = a * T8
    b = half / 3                    # 间柱位置
    hole = opening(P, a, z0, z1, centre) if centre else None
    w = P['wall']
    # 当心间两边到间柱、次间
    if hole:
        w.quad((a, -b, z0), (a, hole[0], z0), (a, hole[0], z1), (a, -b, z1))
        w.quad((a, hole[1], z0), (a, b, z0), (a, b, z1), (a, hole[1], z1))
    else:
        w.quad((a, -b, z0), (a, b, z0), (a, b, z1), (a, -b, z1))
    w.quad((a, -half, z0), (a, -b, z0), (a, -b, z1), (a, -half, z1))
    w.quad((a, b, z0), (a, half, z0), (a, half, z1), (a, b, z1))
    if sides:
        for y in (-2 * b, 2 * b):
            # 次间的直棂窗：挪到 y 处画
            mark = len(P['column'].bm.verts), len(P['door'].bm.verts)
            opening(P, a, z0, z1, 'window', dw=min(0.9, b * 1.2))
            for name, start in (('column', mark[0]), ('door', mark[1])):
                bm = P[name].bm
                bm.verts.ensure_lookup_table()
                for j in range(start, len(bm.verts)): bm.verts[j].co.y += y
    # 柱：间柱两根，转角柱一根（+22.5° 角）
    c = P['column']
    for y in (-b, b):
        c.box((a + 0.08, y, (z0 + z1) / 2), 0.26, 0.3, z1 - z0, bottom=False)
    c.box((a + 0.02, half - 0.04, (z0 + z1) / 2), 0.34, 0.34, z1 - z0, rot=math.pi / 8, bottom=False)
    # 额枋：柱头一道深红褐横枋
    c.quad(ring_pt(a + 0.14, -1, z1 - 0.32), ring_pt(a + 0.14, 1, z1 - 0.32), ring_pt(a + 0.14, 1, z1), ring_pt(a + 0.14, -1, z1))
    c.quad(ring_pt(a + 0.14, -1, z1 - 0.32), ring_pt(a, -1, z1 - 0.32), ring_pt(a, 1, z1 - 0.32), ring_pt(a + 0.14, 1, z1 - 0.32))

def bracket_band(P, a, z0, z1, out, per_bay=True):
    """檐下斗拱：一圈浅色拱眼壁上排着暗红褐斗拱（柱头、补间），一朵：栌斗、横拱、出跳的昂。"""
    half = a * T8
    P['wall'].quad(ring_pt(a, -1, z0), ring_pt(a, 1, z0), ring_pt(a, 1, z1), ring_pt(a, -1, z1))
    h = z1 - z0
    ts = [-2 / 3, -1 / 3, 0, 1 / 3, 2 / 3] if per_bay else [-1 / 3, 1 / 3]
    br = P['bracket']
    for t in ts + [1.0]:
        y = half * t
        rot = math.pi / 8 if t == 1.0 else 0.0
        x = a if t != 1.0 else a
        R = Matrix.Rotation(rot, 3, 'Z')
        def at(dx, dy, dz): return tuple(Vector((x, y, z0)) + R @ Vector((dx, dy, dz)))
        # 第三轮改细（原来 0.44×0.34 的栌斗、0.28 宽的出跳偏方偏粗）
        br.box(at(0.15, 0, h * 0.18), 0.3, 0.24, h * 0.36, rot=rot, back=False, bottom=False)   # 栌斗
        br.box(at(0.14, 0, h * 0.47), 0.2, 0.9 if t != 1.0 else 0.46, h * 0.14, rot=rot, back=False)  # 横拱
        br.box(at(out * 0.55, 0, h * 0.8), out * 1.1, 0.16, h * 0.2, rot=rot, back=False)    # 出跳（昂）
    # 檐底在斗拱外沿收口（深色椽子面）
    P['soffit'].quad(ring_pt(a, -1, z1), ring_pt(a, 1, z1), ring_pt(a + out, 1, z1), ring_pt(a + out, -1, z1))

def railing(P, r, z0, gaps=()):
    """红褐栏杆：寻杖、华板（深一点的红）、地栿、望柱；gaps 是 t 的空档（门口）。"""
    rail, pan = P['rail'], P['panel']
    segs = [(-1.0, 1.0)]
    for g0, g1 in gaps:
        segs = [s for seg in segs for s in ((seg[0], min(seg[1], g0)), (max(seg[0], g1), seg[1])) if s[1] - s[0] > 0.01]
    for t0, t1 in segs:
        def q(z_a, z_b, rr, col):
            col.quad(ring_pt(rr, t0, z_a), ring_pt(rr, t1, z_a), ring_pt(rr, t1, z_b), ring_pt(rr, t0, z_b))
        q(z0 + 0.92, z0 + 1.05, r, rail)                    # 寻杖外
        rail.quad(ring_pt(r - 0.08, t0, z0 + 1.05), ring_pt(r, t0, z0 + 1.05), ring_pt(r, t1, z0 + 1.05), ring_pt(r - 0.08, t1, z0 + 1.05))
        q(z0 + 0.0, z0 + 0.12, r, rail)                     # 地栿
        q(z0 + 0.12, z0 + 0.55, r - 0.03, pan)              # 华板
        q(z0 + 0.55, z0 + 0.62, r, rail)                    # 盆唇
        rail.quad(ring_pt(r - 0.08, t1, z0 + 0.92), ring_pt(r - 0.08, t0, z0 + 0.92), ring_pt(r - 0.08, t0, z0 + 1.05), ring_pt(r - 0.08, t1, z0 + 1.05))
        rail.quad(ring_pt(r - 0.06, t1, z0 + 0.12), ring_pt(r - 0.06, t0, z0 + 0.12), ring_pt(r - 0.06, t0, z0 + 0.62), ring_pt(r - 0.06, t1, z0 + 0.62))
        n = max(2, round((t1 - t0) * r * T8 / 1.05))
        for k in range(n + 1):
            t = t0 + (t1 - t0) * k / n
            x, y, _ = ring_pt(r - 0.04, t, 0)
            rail.box((x, y, z0 + 0.58), 0.1, 0.1, 1.16, bottom=False)
    # 栏杆在华板上的瘿项（细竖条）
    x0 = ring_pt(r, 1, 0)
    rail.box((x0[0] - 0.04, x0[1], z0 + 0.6), 0.16, 0.16, 1.2, rot=math.pi / 8, bottom=False)

# ---------- 须弥座、踏步 ----------
STEP_W = 0.7                 # 踏步半宽（副阶正面当心间两根柱之间）
STEP_IN = 6.0                # 踏步切进台基到这里（副阶柱列 6.35 以内）
STEP_OUT = PL_A + 0.55       # 伸出台基到这里（占地在面中 7.92 以内）
STEP_N = 6

def plinth():
    """须弥座：上下枭混线脚、中间束腰；东南西北四面正中切进去一道踏步（第二轮：原来踏步全在台基外，矮，看不见）。"""
    # 须弥座（第四轮加深线脚）：下枋、下枭（往里收的弧）、束腰、上枭（往外放的弧）、上枋
    prof = [(PL_A, 0), (PL_A, 0.16), (PL_A - 0.06, 0.16), (PL_A - 0.06, 0.2), (PL_A - 0.2, 0.26), (PL_A - 0.31, 0.34),
            (PL_A - 0.38, 0.4), (PL_A - 0.38, 0.8), (PL_A - 0.31, 0.86), (PL_A - 0.2, 0.94), (PL_A - 0.06, 1.0),
            (PL_A - 0.06, 1.04), (PL_A, 1.04), (PL_A, PL)]
    ha = PL_A * T8
    for name, front, off in (('plinth_main', True, 0.0), ('plinth_diag', False, math.pi / 4)):
        P = parts(name, ('stone',))
        st = P['stone']
        v = 0.0
        for (r0, z0), (r1, z1) in zip(prof, prof[1:]):
            sl = math.hypot(r1 - r0, z1 - z0)
            h0, h1 = r0 * T8, r1 * T8
            if front:
                st.quad((r0, -h0, z0), (r0, -STEP_W, z0), (r1, -STEP_W, z1), (r1, -h1, z1), [(0, v), (ha - STEP_W, v), (ha - STEP_W, v + sl), (0, v + sl)])
                st.quad((r0, STEP_W, z0), (r0, h0, z0), (r1, h1, z1), (r1, STEP_W, z1), [(ha + STEP_W, v), (2 * ha, v), (2 * ha, v + sl), (ha + STEP_W, v + sl)])
            else:
                st.quad((r0, -h0, z0), (r0, h0, z0), (r1, h1, z1), (r1, -h1, z1), [(0, v), (2 * ha, v), (2 * ha, v + sl), (0, v + sl)])
            v += sl
        O = (0, 0, PL)
        if front:
            ring = [ring_pt(PL_A, -1, PL), (PL_A, -STEP_W, PL), (STEP_IN, -STEP_W, PL), (STEP_IN, STEP_W, PL), (PL_A, STEP_W, PL), ring_pt(PL_A, 1, PL)]
        else:
            ring = [ring_pt(PL_A, -1, PL), ring_pt(PL_A, 1, PL)]
        for p0, p1 in zip(ring, ring[1:]):
            st.face([O, p0, p1], [(ha, PL_A), (p0[1] + ha, PL_A - p0[0]), (p1[1] + ha, PL_A - p1[0])])
        if front:
            run, rise = (STEP_OUT - STEP_IN) / STEP_N, PL / STEP_N
            for k in range(STEP_N):
                xf, xb, zt = STEP_OUT - run * k, STEP_OUT - run * (k + 1), rise * (k + 1)
                if k == STEP_N - 1: xb = STEP_IN
                w = STEP_W
                st.quad((xf, -w, zt), (xf, w, zt), (xb, w, zt), (xb, -w, zt), [(0, 0), (2 * w, 0), (2 * w, xf - xb), (0, xf - xb)])                 # 踏面
                st.quad((xf, -w, zt - rise), (xf, w, zt - rise), (xf, w, zt), (xf, -w, zt), [(0, zt - rise), (2 * w, zt - rise), (2 * w, zt), (0, zt)])  # 踢面
                for sgn in (-1, 1):
                    y = sgn * w
                    # 伸出台基那一截的侧面（垂带）
                    x0, x1 = max(xb, PL_A), xf
                    if x1 > x0 + 1e-3:
                        pts = [(x0, y, 0), (x1, y, 0), (x1, y, zt), (x0, y, zt)]
                        st.face(pts if sgn < 0 else list(reversed(pts)), [(x0, 0), (x1, 0), (x1, zt), (x0, zt)])
                    # 切进台基的那一截：两边的台基壁，从这级踏面到台基面
                    x0, x1 = xb, min(xf, PL_A)
                    if x1 > x0 + 1e-3 and zt < PL - 1e-3:
                        pts = [(x0, y, zt), (x1, y, zt), (x1, y, PL), (x0, y, PL)]
                        st.face(list(reversed(pts)) if sgn < 0 else pts, [(x0, zt), (x1, zt), (x1, PL), (x0, PL)])
        done_all(P, copies=4, step=math.pi / 2, offset=off)

# ---------- 底层和副阶 ----------
def ground():
    # 四正面：门 + 两边直棂窗；四斜面：当心直棂窗
    wt = 5.1
    for name, centre, sides, off in (('g_main', 'door', True, 0.0), ('g_diag', 'window', False, math.pi / 4)):
        P = parts(name)
        body_face(P, A0, PL, wt, centre, sides)
        done_all(P, copies=4, step=math.pi / 2, offset=off)
    P = parts('fujie')
    P['tile'] = Part('fujie_tile_f', 'tile_f', uv=True)
    # 底层塔身在副阶顶以上到平座：浅墙
    zin = FZ + (FA - A0) * FSL
    P['wall'].quad(ring_pt(A0, -1, wt), ring_pt(A0, 1, wt), ring_pt(A0, 1, zin + 0.2), ring_pt(A0, -1, zin + 0.2))
    # 副阶柱：每面转角一根、两根间柱，共 24 根
    half = FCOL * T8
    c = P['column']
    colh = FZ - 0.85 - PL
    for y in (-half / 3, half / 3):
        c.box((FCOL, y, PL + colh / 2), 0.3, 0.3, colh, bottom=False)
    x, y, _ = ring_pt(FCOL, 1, 0)
    c.box((x, y, PL + colh / 2), 0.34, 0.34, colh, rot=math.pi / 8, bottom=False)
    # 柱头额枋、斗拱、檐底（副阶顶棚）
    za = PL + colh
    c.quad(ring_pt(FCOL + 0.16, -1, za - 0.3), ring_pt(FCOL + 0.16, 1, za - 0.3), ring_pt(FCOL + 0.16, 1, za), ring_pt(FCOL + 0.16, -1, za))
    c.quad(ring_pt(FCOL + 0.16, -1, za - 0.3), ring_pt(FCOL - 0.16, -1, za - 0.3), ring_pt(FCOL - 0.16, 1, za - 0.3), ring_pt(FCOL + 0.16, 1, za - 0.3))
    bz = za + 0.6
    bracket_band(P, FCOL - 0.05, za, bz, FA - FCOL - 0.05 + 0.05, per_bay=True)
    # 副阶顶棚：柱列到塔身
    P['soffit'].quad(ring_pt(A0, -1, bz), ring_pt(A0, 1, bz), ring_pt(FCOL - 0.05, 1, bz), ring_pt(FCOL - 0.05, -1, bz))
    # 副阶檐：缓坡，檐口收在占地以内，檐角过了 6 m 才往外出
    edge, mid, inner = eave(P, A0, zin, FA, FZ, FOUT, FUP, soffit_to=(FA - 0.05, bz), sag=0.12)
    corner_ridge(P, inner[-1], edge[-1], horn=0.6, hook=0.0, mid=mid[-1])
    # 副阶栏杆：柱间，正面当心间留门口
    railing(P, FCOL + 0.05, PL, gaps=())
    done_all(P, copies=4, step=math.pi / 2, offset=math.pi / 4)
    # 正面（东南西北）栏杆在当心间断开，另做
    Q = parts('fujie_front')
    Q['tile'] = Part('fujie_front_tile_f', 'tile_f', uv=True)
    zin = FZ + (FA - A0) * FSL
    Q['wall'].quad(ring_pt(A0, -1, wt), ring_pt(A0, 1, wt), ring_pt(A0, 1, zin + 0.2), ring_pt(A0, -1, zin + 0.2))
    for y in (-half / 3, half / 3):
        Q['column'].box((FCOL, y, PL + colh / 2), 0.3, 0.3, colh, bottom=False)
    x, y, _ = ring_pt(FCOL, 1, 0)
    Q['column'].box((x, y, PL + colh / 2), 0.34, 0.34, colh, rot=math.pi / 8, bottom=False)
    Q['column'].quad(ring_pt(FCOL + 0.16, -1, za - 0.3), ring_pt(FCOL + 0.16, 1, za - 0.3), ring_pt(FCOL + 0.16, 1, za), ring_pt(FCOL + 0.16, -1, za))
    Q['column'].quad(ring_pt(FCOL + 0.16, -1, za - 0.3), ring_pt(FCOL - 0.16, -1, za - 0.3), ring_pt(FCOL - 0.16, 1, za - 0.3), ring_pt(FCOL + 0.16, 1, za - 0.3))
    bracket_band(Q, FCOL - 0.05, za, bz, FA - FCOL, per_bay=True)
    Q['soffit'].quad(ring_pt(A0, -1, bz), ring_pt(A0, 1, bz), ring_pt(FCOL - 0.05, 1, bz), ring_pt(FCOL - 0.05, -1, bz))
    edge, mid, inner = eave(Q, A0, zin, FA, FZ, FOUT, FUP, soffit_to=(FA - 0.05, bz), sag=0.12)
    corner_ridge(Q, inner[-1], edge[-1], horn=0.6, hook=0.0, mid=mid[-1])
    railing(Q, FCOL + 0.05, PL, gaps=((-1 / 3 + 0.03, 1 / 3 - 0.03),))
    done_all(Q, copies=4, step=math.pi / 2)
    return edge, zin

# ---------- 二至七层 ----------
def storey(i, kinds):
    """kinds: (正面的当心间, 斜面的当心间)，'door' 或 'window'。"""
    a, z0 = A[i], Z[i]
    wt = wall_top(i)
    bt = wt + BH[i]
    ez = lip_z(i)
    bo = 0.45 * Dk(i)                       # 斗拱出跳（跟出檐收）
    for name, centre, off in ((f's{i}_main', kinds[0], 0.0), (f's{i}_diag', kinds[1], math.pi / 4)):
        if kinds[0] == kinds[1] and off: continue
        P = parts(name)
        body_face(P, a, z0, wt, centre)
        done_all(P, **({'copies': 8} if kinds[0] == kinds[1] else {'copies': 4, 'step': math.pi / 2, 'offset': off}))
    P = parts(f's{i}')
    bracket_band(P, a + 0.02, wt, bt, bo)
    if i < N - 1:
        zin = ez + Dk(i) * SLOPE
        s = Sk(i)
        edge, mid, inner = eave(P, a, zin, a + Dk(i), ez, OUT * s, UP * s, soffit_to=(a + bo + 0.02, bt))
        corner_ridge(P, inner[-1], edge[-1], horn=0.75 * s, mid=mid[-1])
        # 檐上到上一层平座之间的塔身
        P['wall'].quad(ring_pt(a, -1, zin), ring_pt(a, 1, zin), ring_pt(a, 1, Z[i + 1]), ring_pt(a, -1, Z[i + 1]))
    else:
        roof(P, a, ez, bt, bo)
    # 本层平座：坐在下面的檐上，暗红斗拱座、红褐檐板、地面、栏杆（没有白带）
    r = a + BAL
    if i == 0: pa, pz, pout, sl = A0, FZ, FA, FSL
    else: pa, pz, pout, sl = A[i - 1], lip_z(i - 1), A[i - 1] + Dk(i - 1), SLOPE
    base = pz + (pout - r) * sl - 0.2           # 下面那层檐在 r 处的瓦面（落到瓦里，不留缝）
    fl = z0 - 0.3
    assert base < fl, f'第 {i + 2} 层平座 {base:.2f} 高过平座底 {fl:.2f}'
    P['bracket'].quad(ring_pt(r - 0.15, -1, base), ring_pt(r - 0.15, 1, base), ring_pt(r - 0.15, 1, fl), ring_pt(r - 0.15, -1, fl))
    half = (r - 0.15) * T8
    # 平座斗拱（第四轮：原来一排方块）：栌斗、横拱、往外挑的一跳托着平座檐板，一面三朵（两朵补间、一朵转角）
    for t in (-1 / 3, 1 / 3, 1.0):
        y = half * t
        rot = math.pi / 8 if t == 1.0 else 0.0
        R = Matrix.Rotation(rot, 3, 'Z')
        def at(dx, dz): v = Vector((r - 0.15, y, 0)) + R @ Vector((dx, 0, 0)); return (v.x, v.y, dz)
        P['column'].box(at(0.08, fl - 0.5), 0.16, 0.2, 0.16, rot=rot, back=False, bottom=False)                   # 栌斗
        P['column'].box(at(0.07, fl - 0.37), 0.14, 0.7 if t != 1.0 else 0.36, 0.1, rot=rot, back=False)        # 横拱
        P['column'].box(at(0.1, fl - 0.12), 0.2, 0.12, 0.24, rot=rot, back=False)                                # 一跳
    P['floor'].quad(ring_pt(r + 0.02, -1, fl), ring_pt(r + 0.02, 1, fl), ring_pt(r + 0.02, 1, z0), ring_pt(r + 0.02, -1, z0))
    P['floor'].quad(ring_pt(a, -1, z0), ring_pt(a, 1, z0), ring_pt(r + 0.02, 1, z0), ring_pt(r + 0.02, -1, z0))
    P['floor'].quad(ring_pt(r + 0.02, 1, fl), ring_pt(r + 0.02, -1, fl), ring_pt(r - 0.15, -1, fl), ring_pt(r - 0.15, 1, fl))
    railing(P, r, z0)
    done_all(P)

def roof(P, a, ez, bt, bo):
    """顶层：八角攒尖，凹曲，深灰瓦、浅灰戗脊、角大起翘，挂风铎。"""
    prof = []
    for k in range(8):
        s = k / 7
        r = (a + Dk(N - 1)) * (1 - s) ** 1.5
        prof.append((r, ez + (APEX - ez) * (s ** 1.1)))
    rows = []
    for k, (r, z) in enumerate(prof):
        s = Sk(N - 1)
        fo, fu = (OUT * s, UP * s) if k == 0 else (OUT * s * 0.4 * (1 - k / 7), UP * s * 0.4 * (1 - k / 7))
        rows.append([eave_pt(max(r, 0.2), t, z, fo, fu) for t in TS])
    acc = 0.0
    for k in range(7):
        sl = math.dist(rows[k][5], rows[k + 1][5])
        for j in range(10):
            u0, u1 = (TS[j] + 1) * prof[k][0] * T8, (TS[j + 1] + 1) * prof[k][0] * T8
            P['tile'].quad(rows[k][j], rows[k][j + 1], rows[k + 1][j + 1], rows[k + 1][j], [(u0, acc), (u1, acc), (u1, acc + sl), (u0, acc + sl)])
        acc += sl
    e = rows[0]
    for j in range(10):
        e0, e1 = e[j], e[j + 1]
        P['lip'].quad((e0[0], e0[1], e0[2] - 0.12), (e1[0], e1[1], e1[2] - 0.12), e1, e0)
        s0, s1 = ring_pt(a + bo + 0.02, TS[j], bt), ring_pt(a + bo + 0.02, TS[j + 1], bt)
        P['soffit'].quad((e1[0], e1[1], e1[2] - 0.12), (e0[0], e0[1], e0[2] - 0.12), s0, s1)
    rafters(P, a + Dk(N - 1), ez, OUT * Sk(N - 1), UP * Sk(N - 1), 0.12, (a + bo + 0.02, bt))
    for k in range(1, 7):
        bar(P['ridge'], Vector(rows[k + 1][-1]) - Vector((0, 0, 0.06)), Vector(rows[k][-1]) - Vector((0, 0, 0.06)), 0.22, 0.22)
    corner_ridge(P, rows[1][-1], rows[0][-1], horn=0.85 * Sk(N - 1))

def spire():
    """铁刹：刹座、覆钵、纺锤状一串相轮、带辐条的宝盖、刹杆、圆环、宝珠；八条刹链到顶檐八角。"""
    sp = Part('spire', 'iron')
    z = APEX - 0.6
    sp.lathe((0, 0), [(0, z), (0.6, z), (0.64, z + 0.4), (0.42, z + 0.6)], 20)                     # 刹座
    z += 0.6
    # 覆钵（第三轮：原来半径 1.05、12 面，太大、看得出棱面；rg_commons_08_top 里只比刹座略宽，是个扁圆钵）
    sp.lathe((0, 0), [(0.42, z)] + [(0.42 + 0.24 * math.sin(math.pi * k / 8), z + 0.55 * (1 - math.cos(math.pi * k / 8))) for k in range(1, 8)] + [(0.2, z + 1.15)], 24)
    z += 1.15
    sp.lathe((0, 0), [(0.11, z - 0.2), (0.11, TOP - 1.0), (0.06, TOP - 0.3), (0, TOP - 0.2)], 6)          # 刹杆
    # 相轮（第四轮：原来是一片片分开、上下一样粗的圆盘，像散热片）：九道轮挤成一个纺锤，轮与轮之间只有一道浅槽
    # （rg_commons_08_top：两头细、中间粗，黑铁）
    n = 9
    prof = [(0.12, z)]
    for k in range(n):
        s = (k + 0.5) / n
        r = 0.2 + 0.36 * math.sin(math.pi * s) ** 0.9
        zz = z + 0.33 * k
        prof += [(r - 0.07, zz + 0.02), (r, zz + 0.08), (r, zz + 0.25), (r - 0.07, zz + 0.31)]
    prof += [(0.12, z + 0.33 * n)]
    sp.lathe((0, 0), prof, 14)
    zg = z + 0.33 * n + 0.83                                                              # 宝盖：一圈环、八根辐条
    sp.lathe((0, 0), [(0.1, zg - 0.3), (0.3, zg - 0.1), (0.1, zg + 0.1)], 8)
    ring = []
    for k in range(16):
        th = 2 * math.pi * k / 16
        ring.append((1.25 * math.cos(th), 1.25 * math.sin(th)))
    for k in range(16):
        (x0, y0), (x1, y1) = ring[k], ring[(k + 1) % 16]
        sp.quad((x0, y0, zg + 0.25), (x1, y1, zg + 0.25), (x1, y1, zg + 0.37), (x0, y0, zg + 0.37))
        sp.quad((x1 * 0.96, y1 * 0.96, zg + 0.25), (x0 * 0.96, y0 * 0.96, zg + 0.25), (x0 * 0.96, y0 * 0.96, zg + 0.37), (x1 * 0.96, y1 * 0.96, zg + 0.37))
    for k in range(8):
        th = 2 * math.pi * (k + 0.5) / 8
        tip = Vector((1.25 * math.cos(th), 1.25 * math.sin(th), zg + 0.25))
        bar(sp, Vector((0, 0, zg - 0.15)), tip, 0.07, 0.07)
        bar(sp, Vector((0, 0, zg + 0.9)), tip + Vector((0, 0, 0.1)), 0.06, 0.06)      # 上一层斜撑，宝盖成架子
        hang = tip + Vector((0, 0, -0.35))
        sp.lathe((hang.x, hang.y), [(0.02, hang.z + 0.35), (0.08, hang.z + 0.12), (0.12, hang.z), (0, hang.z)], 5)   # 垂铎
    # 圆环：竖着的一个小环（两道十字交叉，从哪边看都是环；第二轮：原来是一片平圆盘，侧看像十字的横杠）
    zr = TOP - 0.85
    for ang in (0.0, math.pi / 2):
        ca, sa = math.cos(ang), math.sin(ang)
        rr, seg, hw = 0.3, 14, 0.035
        for k in range(seg):
            t0, t1 = 2 * math.pi * k / seg, 2 * math.pi * (k + 1) / seg
            p0 = (rr * math.cos(t0), zr + rr * math.sin(t0)); p1 = (rr * math.cos(t1), zr + rr * math.sin(t1))
            def P3(p, o): return (p[0] * ca - o * sa, p[0] * sa + o * ca, p[1])
            sp.quad(P3(p0, -hw), P3(p1, -hw), P3(p1, hw), P3(p0, hw))
            q0 = (p0[0] * 0.8, zr + (p0[1] - zr) * 0.8); q1 = (p1[0] * 0.8, zr + (p1[1] - zr) * 0.8)
            sp.quad(P3(q1, -hw), P3(q0, -hw), P3(q0, hw), P3(q1, hw))
    zb = TOP - 0.22                                                                        # 宝珠
    sp.lathe((0, 0), [(0, zb - 0.22)] + [(0.22 * math.sin(math.pi * k / 6), zb - 0.22 * math.cos(math.pi * k / 6)) for k in range(1, 6)] + [(0, zb + 0.22)], 8)
    sp.done(copies=1)
    # 刹链：宝盖环到顶檐八角翘角，一条做一份、转 8 次
    ch = Part('chain', 'chain')
    a = A[-1]
    tip = Vector(eave_pt(a + Dk(N - 1), 1, lip_z(N - 1), OUT * Sk(N - 1), UP * Sk(N - 1))) + Vector((0, 0, 0.3))
    g = Vector((1.25 * math.cos(math.pi / 8), 1.25 * math.sin(math.pi / 8), zg + 0.3))
    steps = 14
    pts = []
    for k in range(steps + 1):
        s = k / steps
        p = g.lerp(tip, s); p.z -= 0.5 * math.sin(math.pi * s)
        pts.append(p)
    for p, q in zip(pts, pts[1:]):
        ch.quad(p + Vector((0, 0, -0.025)), q + Vector((0, 0, -0.025)), q + Vector((0, 0, 0.025)), p + Vector((0, 0, 0.025)))
    ch.done()

# ---------- 踏步前的铺地 ----------
# 第三轮（盲判 07、29：踏步直接落在草地上，和园路没接上）：四面踏步前各铺一条条石路，接到塔四周那圈园路
# （生成器画的一圈斜着的方形，四个角差不多正对四面踏步：铺到踏步轴线和园路中线相交处再过 0.3 m，北 13.96、西 12.54、
# 南 12.13；东面园路的角在售票厅里（ISSUES 待办），只铺到售票厅后墙（轴线上约 10.9 m）前 1 m）。
# 高出地面 0.1 m 的条石路（两边有侧面）：比草地（0.03）、园路（0.07）高，地面层在深度上往镜头拉，0.05 时被草地盖掉了大半。
WALK_W, WALK_Z = 1.0, 0.1
WALKS = ((0.0, 9.9), (math.pi / 2, 14.26), (math.pi, 12.84), (-math.pi / 2, 12.43))   # 东、北、西、南：到多远
def walks():
    wk = Part('walk', 'paving', uv=True)
    for ang, far in WALKS:
        R = Matrix.Rotation(ang, 3, 'Z')
        x0 = STEP_OUT - 0.02
        pts = [R @ Vector(p) for p in ((x0, -WALK_W, WALK_Z), (far, -WALK_W, WALK_Z), (far, WALK_W, WALK_Z), (x0, WALK_W, WALK_Z))]
        wk.face([tuple(p) for p in pts], [(0, 0), (far - x0, 0), (far - x0, 2 * WALK_W), (0, 2 * WALK_W)])
        for sgn in (-1, 1):
            q = [R @ Vector(p) for p in ((x0, sgn * WALK_W, 0), (far, sgn * WALK_W, 0), (far, sgn * WALK_W, WALK_Z), (x0, sgn * WALK_W, WALK_Z))]
            if sgn > 0: q = list(reversed(q))
            wk.face([tuple(p) for p in q], [(0, 0), (far - x0, 0), (far - x0, WALK_Z), (0, WALK_Z)] if sgn < 0 else [(0, WALK_Z), (far - x0, WALK_Z), (far - x0, 0), (0, 0)])
    wk.done(copies=1)

plinth()
walks()
ground()
# 门窗：二三层八面门；四至七层上下交错，四、六层正面直棂窗、斜面门，五、七层正面门、斜面直棂窗（rg_commons_08_mid）
KINDS = [('door', 'door'), ('door', 'door'), ('window', 'door'), ('door', 'window'), ('window', 'door'), ('door', 'window')]
for i in range(N): storey(i, KINDS[i])
spire()

# ---------- 导出 ----------
out = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'public', 'models', 'ruiguang.glb'))
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_yup=True, export_apply=False,
                          export_normals=False, export_tangents=False, export_texcoords=True,
                          export_materials='EXPORT', export_extras=False, export_cameras=False, export_lights=False)
objs = list(bpy.context.collection.objects)
tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in objs)
uniq = sum(sum(len(p.vertices) - 2 for p in me.polygons) for me in bpy.data.meshes if me.users)
top = max((o.matrix_world @ v.co).z for o in objs for v in o.data.vertices)
tower = [o for o in objs if not o.name.startswith('walk')]
rmax = max(math.hypot(*(o.matrix_world @ v.co).xy) for o in tower for v in o.data.vertices if (o.matrix_world @ v.co).z < 6)
rall = max(math.hypot(*(o.matrix_world @ v.co).xy) for o in tower for v in o.data.vertices)
print(f'RUIGUANG triangles {tris} (unique {uniq}) objects {len(objs)} top {top:.2f} m, radius below 6 m {rmax:.2f} m, widest {rall:.2f} m, size {os.path.getsize(out)} B')
# 各层地面（buildings.ts 瑞光塔段落里夜景逐层明暗照抄这一行）和二至七层檐角外缘（塔心到檐角）
print('RG floors', [PL] + [round(z, 2) for z in Z] + [round(APEX, 2)])
print('RG eave corners', [round(math.hypot(*eave_pt(A[i] + Dk(i), 1, lip_z(i), OUT * Sk(i), UP * Sk(i))[:2]), 2) for i in range(N)], 'lip z', [round(lip_z(i), 2) for i in range(N)])
if os.environ.get('RG_DEBUG'):
    from collections import Counter
    cnt = Counter()
    for o in objs: cnt[o.data.materials[0].name] += sum(len(p.vertices) - 2 for p in o.data.polygons)
    print('RG by material', dict(cnt))
    bad = [(round(math.hypot(*(o.matrix_world @ v.co).xy), 2), round((o.matrix_world @ v.co).z, 2), o.name) for o in tower for v in o.data.vertices if (o.matrix_world @ v.co).z < 6 and math.hypot(*(o.matrix_world @ v.co).xy) > 7.9]
    print('RG outside', sorted(bad)[-8:])
