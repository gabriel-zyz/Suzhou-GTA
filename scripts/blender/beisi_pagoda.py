# 北寺塔（报恩寺塔，ISSUES B191）：八角九层楼阁式塔，用 Blender 后台生成并导出 glb。
#   blender -b -P scripts/blender/beisi_pagoda.py   -> public/models/beisi.glb
#
# 坐标：X 东、Y 北、Z 上，原点在塔心地面；导出 glTF（Y 上）后正好是游戏的 v3(x, 北, 高)。
# 八角的顶点在 22.5° + 45°k（四个正面朝东南西北），游戏照占地多边形再转（buildings.ts beisiModel）。
#
# 尺寸（landmarks.md「一级清单：北寺塔」的依据）：
#   全高 76 m 含刹；底层塔身对边 18.8 m，往上收到约 0.78；层高 7.6 m 起每层减 0.3 m；顶和刹约 19 m。
#   真塔的副阶约 30 m、台基对边 34.3 m，缩小版的占地对边只有 25.6 m（顶点半径 13.87 m），
#   台基和副阶收在占地以内（台基对边 25.5 m、副阶檐口对边 25 m），没有照真的做，见 B191「放不下」。
#
# 只导位置、瓦面和台基的 UV（米）、材质名；法线由游戏按面重算，颜色取材质的底色。
# 不烤光、不烤 AO：模型吃游戏的光（buildings.ts 的外立面材质）。
# 一面一层的部件做一份网格，8 个面用共享网格的对象转出来（glb 里只存一份），不合并。
# 材质名游戏这样认：tile 瓦面、stone 台基（贴游戏的图集），别的是实色。
import bpy, bmesh, math, os
from mathutils import Vector, Matrix

bpy.ops.wm.read_factory_settings(use_empty=True)

COL = {
    'tile': (0.80, 0.80, 0.80),      # 瓦面：游戏里换成小青瓦图集，这是底色
    'stone': (0.80, 0.80, 0.78),     # 台基：游戏里换成条石图集
    'ridge': (0.055, 0.058, 0.062),  # 戗脊、翘角、檐口
    'wall': (0.22, 0.055, 0.032),    # 红褐木构墙面（人民路 2016 近景）
    'panel': (0.20, 0.12, 0.05),     # 门两边的土黄格扇（盲判：太亮像亮灯的窗，压暗、加格条）
    'column': (0.17, 0.035, 0.022),  # 柱
    'door': (0.03, 0.02, 0.018),     # 壸门里
    'bracket': (0.12, 0.06, 0.04),   # 斗拱带、檐下
    'beam': (0.30, 0.19, 0.08),      # 额枋，土黄偏暗
    'band': (0.80, 0.78, 0.72),      # 平座白色檐板
    'rail': (0.30, 0.05, 0.03),      # 红栏杆
    'floor': (0.30, 0.27, 0.24),     # 平座地面
    'iron': (0.07, 0.065, 0.06),     # 铁刹、刹链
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
PLINTH = 1.2                 # 台基高
PLINTH_A = 12.75             # 台基边心距（占地 12.81 以内）
N = 9
H = [7.6 - 0.3 * i for i in range(N)]                    # 层高
A = [9.4 - (9.4 - 9.4 * 0.78) * i / (N - 1) for i in range(N)]  # 塔身边心距
Y0 = [PLINTH + sum(H[:i]) for i in range(N)]               # 各层地面
D = 2.7                      # 腰檐出檐
SLOPE = 0.42                 # 檐坡
FLARE_OUT, FLARE_UP = 1.0, 1.0   # 檐角出翘、起翘
FUJIE_A = 12.3               # 副阶檐口边心距（真的约 15 m，放不下）
BAL = 1.25                   # 平座栏杆离塔身

# ---------- 小工具 ----------
class Part:
    """一种材质的一块网格（一面），最后做成 8 个转开的共享网格对象。"""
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
    def box(self, c, sx, sy, sz, rot=0.0):
        """轴向盒子，绕 Z 转 rot，六面朝外。"""
        cz, sz2 = c[2], sz / 2
        R = Matrix.Rotation(rot, 3, 'Z')
        def P(x, y, z): return tuple(Vector(c) + R @ Vector((x * sx / 2, y * sy / 2, z * sz2)))
        for f in [((-1,-1,-1),(-1,1,-1),(1,1,-1),(1,-1,-1)), ((-1,-1,1),(1,-1,1),(1,1,1),(-1,1,1)),
                  ((-1,-1,-1),(1,-1,-1),(1,-1,1),(-1,-1,1)), ((1,1,-1),(-1,1,-1),(-1,1,1),(1,1,1)),
                  ((1,-1,-1),(1,1,-1),(1,1,1),(1,-1,1)), ((-1,1,-1),(-1,-1,-1),(-1,-1,1),(-1,1,1))]:
            self.face([P(*v) for v in f])
    def done(self, copies=8):
        if not self.bm.faces:
            self.bm.free(); return
        bmesh.ops.remove_doubles(self.bm, verts=self.bm.verts, dist=1e-4)
        me = bpy.data.meshes.new(self.name)
        self.bm.to_mesh(me); self.bm.free()
        me.materials.append(mat(self.m))
        for k in range(copies):
            o = bpy.data.objects.new(f'{self.name}.{k}', me)
            o.rotation_euler = (0, 0, k * math.pi / 4)
            bpy.context.collection.objects.link(o)

def ring_pt(a, t, z):
    """边心距 a 的八角一面上的点：t 从 -1（右手 -22.5° 角）到 1（22.5° 角）。"""
    return (a, a * T8 * t, z)

def eave_pt(a, t, z, out, up):
    """檐口线：直边 a 处，往两角出翘 out、起翘 up（|t|³），角上的点仍在角线上。"""
    x, y = a, a * T8 * t
    k = abs(t) ** 2.2   # 起翘从面中就慢慢起，到角上连成一道弧
    n = Vector((1, T8 * t)).normalized()
    return (x + n.x * out * k, y + n.y * out * k, z + up * k)

TS = [-1 + 2 * i / 10 for i in range(11)]   # 檐口沿面分 10 段

def eave(parts, a_in, z_in, a_out, z_out, out, up, thick=0.28, soffit_to=None):
    """一面的腰檐：瓦面（内高外低）、檐口板、檐底；返回檐口点（给戗脊用）。"""
    tile, ridge, brk = parts['tile'], parts['ridge'], parts['bracket']
    edge = [eave_pt(a_out, t, z_out, out, up) for t in TS]
    inner = [ring_pt(a_in, t, z_in) for t in TS]
    for i in range(10):
        e0, e1, i0, i1 = edge[i], edge[i + 1], inner[i], inner[i + 1]
        u0, u1 = (TS[i] + 1) * a_out * T8, (TS[i + 1] + 1) * a_out * T8
        sl = math.dist(e0, i0)
        tile.quad(e0, e1, i1, i0, [(u0, 0), (u1, 0), (u1, sl), (u0, sl)])
        # 檐口板
        ridge.quad((e0[0], e0[1], e0[2] - thick), (e1[0], e1[1], e1[2] - thick), e1, e0)
        # 檐底：檐口板下沿到斗拱外沿
        if soffit_to:
            sa, sz = soffit_to
            s0, s1 = ring_pt(sa, TS[i], sz), ring_pt(sa, TS[i + 1], sz)
            brk.quad((e1[0], e1[1], e1[2] - thick), (e0[0], e0[1], e0[2] - thick), s0, s1)
    return edge, inner

def corner_ridge(parts, inner_c, tip, w=0.32, hgt=0.32, horn=0.55):
    """戗脊：从内角顺角线到檐角，再挑起一截翘角（一面只做 +22.5° 那个角）。"""
    r = parts['ridge']
    a, b = Vector(inner_c), Vector(tip)
    d = (b - a); d.z = 0; d.normalize()
    side = Vector((-d.y, d.x, 0)) * (w / 2)
    up = Vector((0, 0, hgt))
    c = b + d * horn * 0.9 + Vector((0, 0, horn))   # 翘角尖：短、根粗，接着檐口那道弧（盲判：原来细长像插上去的刺）
    for p, q, ws in ((a, b, 1.0), (b, c, 0.8)):
        s2 = side * ws
        r.quad(p - s2, q - s2, q - s2 + up * ws, p - s2 + up)
        r.quad(q + s2, p + s2, p + s2 + up, q + s2 + up * ws)
        r.quad(p - s2 + up, q - s2 + up * ws, q + s2 + up * ws, p + s2 + up)
    r.quad(c - side * 0.8, c + side * 0.8, c + side * 0.8 + up * 0.8, c - side * 0.8 + up * 0.8)

def wall_with_door(parts, a, z0, z1, dw=1.7, dh=2.7):
    """一面墙：正中一个圆顶壸门，门洞往里 0.45 m，里面黑。"""
    w, door = parts['wall'], parts['door']
    half = a * T8
    top = z0 + dh
    arc = [(dw / 2 * math.cos(math.pi * k / 8), z0 + dh - dw / 2 + dw / 2 * math.sin(math.pi * k / 8)) for k in range(9)]
    # 门两边
    w.quad((a, -half, z0), (a, -dw / 2, z0), (a, -dw / 2, z1), (a, -half, z1))
    w.quad((a, dw / 2, z0), (a, half, z0), (a, half, z1), (a, dw / 2, z1))
    # 门上（弧线到墙顶）
    for k in range(8):
        y0, zz0 = arc[k]; y1, zz1 = arc[k + 1]
        # arc 从 +dw/2 走到 -dw/2
        w.quad((a, y1, zz1), (a, y0, zz0), (a, y0, z1), (a, y1, z1))
    # 门洞侧面和顶
    inset = a - 0.45
    pts = [(dw / 2, z0)] + arc + [(-dw / 2, z0)]
    for k in range(len(pts) - 1):
        (y0, zz0), (y1, zz1) = pts[k], pts[k + 1]
        door.quad((a, y0, zz0), (a, y1, zz1), (inset, y1, zz1), (inset, y0, zz0))
    door.face([(inset, y, z) for y, z in reversed(pts)])

def storey(i):
    a, z0, h = A[i], Y0[i], H[i]
    P = {m: Part(f's{i}_{m}', m, uv=(m == 'tile')) for m in ('tile', 'ridge', 'bracket', 'wall', 'door', 'column', 'beam', 'band', 'rail', 'floor', 'panel')}
    wall_top = z0 + 0.58 * h
    wall_with_door(P, a, z0, wall_top)
    half = a * T8
    # 柱：转角一根（+22.5° 角上），门两边各一根
    P['column'].box(((a + 0.02) , half - 0.05, (z0 + wall_top) / 2), 0.42, 0.42, wall_top - z0, rot=math.pi / 8)
    for y in (-1.25, 1.25):
        P['column'].box((a + 0.1, y, (z0 + wall_top) / 2), 0.3, 0.34, wall_top - z0)
    # 门两边各两扇土黄方格扇，略凸出墙面
    pz0, pz1 = z0 + 0.9, z0 + min(2.6, 0.58 * h - 0.7)
    for y0, y1 in ((-half + 0.45, -1.6), (1.6, half - 0.45)):
        if y1 - y0 < 0.6: continue
        mid = (y0 + y1) / 2
        for ya, yb in ((y0, mid - 0.08), (mid + 0.08, y1)):
            P['panel'].quad((a + 0.04, ya, pz0), (a + 0.04, yb, pz0), (a + 0.04, yb, pz1), (a + 0.04, ya, pz1))
            for f in (0.25, 0.5, 0.75):          # 竖格条
                y = ya + (yb - ya) * f
                P['column'].quad((a + 0.06, y - 0.035, pz0), (a + 0.06, y + 0.035, pz0), (a + 0.06, y + 0.035, pz1), (a + 0.06, y - 0.035, pz1))
            for f in (0.33, 0.66):               # 横格条
                z = pz0 + (pz1 - pz0) * f
                P['column'].quad((a + 0.06, ya, z - 0.035), (a + 0.06, yb, z - 0.035), (a + 0.06, yb, z + 0.035), (a + 0.06, ya, z + 0.035))
    # 额枋：浅色横带
    P['beam'].quad(ring_pt(a + 0.12, -1, wall_top - 0.42), ring_pt(a + 0.12, 1, wall_top - 0.42), ring_pt(a + 0.12, 1, wall_top), ring_pt(a + 0.12, -1, wall_top))
    # 斗拱带：往外挑出
    bt = wall_top + 0.55
    P['bracket'].quad(ring_pt(a + 0.12, -1, wall_top), ring_pt(a + 0.12, 1, wall_top), ring_pt(a + 0.85, 1, bt), ring_pt(a + 0.85, -1, bt))
    for t in (-0.7, -0.35, 0.0, 0.35, 0.7):      # 一朵朵斗拱
        y = ring_pt(a, t, 0)[1]
        P['bracket'].box((a + 0.45, y, wall_top + 0.22), 0.55, 0.36, 0.42)
    if i == 0:
        # 副阶：一圈廊柱和大檐（檐口收在占地里）
        ez = PLINTH + 3.6
        edge, inner = eave(P, a, wall_top + 1.0, FUJIE_A, ez, 0.25, 0.8, soffit_to=(a + 0.85, bt))
        for t in (-1, -0.5, 0, 0.5):
            if t == -1: continue
            x, y, _ = ring_pt(FUJIE_A - 0.7, t, 0)
            P['column'].box((x, y, (PLINTH + ez - 0.3) / 2), 0.36, 0.36, ez - 0.3 - PLINTH)
        x, y, _ = ring_pt(FUJIE_A - 0.7, 1, 0)
        P['column'].box((x, y, (PLINTH + ez - 0.3) / 2), 0.4, 0.4, ez - 0.3 - PLINTH)
        # 副阶额枋
        P['beam'].quad(ring_pt(FUJIE_A - 0.55, -1, ez - 0.75), ring_pt(FUJIE_A - 0.55, 1, ez - 0.75), ring_pt(FUJIE_A - 0.55, 1, ez - 0.4), ring_pt(FUJIE_A - 0.55, -1, ez - 0.4))
        corner_ridge(P, inner[-1], edge[-1], horn=0.6)
        # 副阶檐上到上层平座之间的塔身
        P['wall'].quad(ring_pt(a, -1, wall_top), ring_pt(a, 1, wall_top), ring_pt(a, 1, z0 + h), ring_pt(a, -1, z0 + h))
    elif i < N - 1:
        ez = wall_top + 0.35
        edge, inner = eave(P, a, ez + D * SLOPE, a + D, ez, FLARE_OUT, FLARE_UP, soffit_to=(a + 0.85, bt))
        corner_ridge(P, inner[-1], edge[-1])
    else:
        # 顶层：攒尖顶，凹曲面
        ez = wall_top + 0.35
        apex = 64.0
        prof = []
        for k in range(7):
            s = k / 6
            r = (a + D) * (1 - s) ** 1.35            # 边心距
            prof.append((r, ez + (apex - ez) * (s ** 1.15)))
        rows = []
        for k, (r, z) in enumerate(prof):
            fo, fu = (FLARE_OUT, FLARE_UP) if k == 0 else (FLARE_OUT * 0.4 * (1 - k / 6), FLARE_UP * 0.5 * (1 - k / 6))
            rows.append([eave_pt(max(r, 0.25), t, z, fo, fu) for t in TS])
        acc = 0.0
        for k in range(6):
            sl = math.dist(rows[k][5], rows[k + 1][5])
            for j in range(10):
                u0, u1 = (TS[j] + 1) * prof[k][0] * T8, (TS[j + 1] + 1) * prof[k][0] * T8
                P['tile'].quad(rows[k][j], rows[k][j + 1], rows[k + 1][j + 1], rows[k + 1][j], [(u0, acc), (u1, acc), (u1, acc + sl), (u0, acc + sl)])
            acc += sl
        e = rows[0]
        for j in range(10):
            e0, e1 = e[j], e[j + 1]
            P['ridge'].quad((e0[0], e0[1], e0[2] - 0.28), (e1[0], e1[1], e1[2] - 0.28), e1, e0)
            s0, s1 = ring_pt(a + 0.85, TS[j], bt), ring_pt(a + 0.85, TS[j + 1], bt)
            P['bracket'].quad((e1[0], e1[1], e1[2] - 0.28), (e0[0], e0[1], e0[2] - 0.28), s0, s1)
        # 戗脊顺着最上一圈角线
        rr = P['ridge']
        for k in range(6):
            p, q = Vector(rows[k][-1]), Vector(rows[k + 1][-1])
            d = (q - p); d.z = 0
            if d.length < 1e-3: continue
            d.normalize(); s = Vector((-d.y, d.x, 0)) * 0.14; up = Vector((0, 0, 0.3))
            rr.quad(p - s, q - s, q - s + up, p - s + up); rr.quad(q + s, p + s, p + s + up, q + s + up); rr.quad(p - s + up, q - s + up, q + s + up, p + s + up)
        tip = Vector(rows[0][-1]); d = tip.copy(); d.z = 0; d.normalize()
        horn = tip + d * 0.5 + Vector((0, 0, 0.55))
        s = Vector((-d.y, d.x, 0)) * 0.13; up = Vector((0, 0, 0.2))
        rr.quad(tip - s, horn - s, horn - s + up, tip - s + up); rr.quad(horn + s, tip + s, tip + s + up, horn + s + up); rr.quad(tip - s + up, horn - s + up, horn + s + up, tip + s + up)
    if i > 0:
        # 本层平座：坐在下一层檐上，斗拱带、白檐板、地面、红栏杆
        r = a + BAL
        below = Y0[i] - 0.4
        # 斗拱带一直落到下面那层檐的瓦面上，不留缝
        pa, pzt = A[i - 1], Y0[i - 1] + 0.58 * H[i - 1]
        if i == 1: zin, zout, aout = pzt + 1.0, PLINTH + 3.6, FUJIE_A
        else: zin, zout, aout = pzt + 0.35 + D * SLOPE, pzt + 0.35, pa + D
        base = zin - (zin - zout) * (r - pa) / (aout - pa) - 0.15
        P['bracket'].quad(ring_pt(r, -1, base), ring_pt(r, 1, base), ring_pt(r, 1, below), ring_pt(r, -1, below))
        P['band'].quad(ring_pt(r + 0.05, -1, below), ring_pt(r + 0.05, 1, below), ring_pt(r + 0.05, 1, z0), ring_pt(r + 0.05, -1, z0))
        for t in (-0.75, -0.5, -0.25, 0.0, 0.25, 0.5, 0.75):     # 平座下一朵朵白色斗拱
            x, y, _ = ring_pt(r - 0.1, t, 0)
            P['band'].box((x, y, below - 0.4), 0.3, 0.22, 0.75)
        P['floor'].quad(ring_pt(a, -1, z0), ring_pt(a, 1, z0), ring_pt(r, 1, z0), ring_pt(r, -1, z0))
        rail = P['rail']
        rail.quad(ring_pt(r, -1, z0 + 0.95), ring_pt(r, 1, z0 + 0.95), ring_pt(r, 1, z0 + 1.08), ring_pt(r, -1, z0 + 1.08))   # 扶手外
        rail.quad(ring_pt(r - 0.08, 1, z0 + 0.95), ring_pt(r - 0.08, -1, z0 + 0.95), ring_pt(r - 0.08, -1, z0 + 1.08), ring_pt(r - 0.08, 1, z0 + 1.08))
        rail.quad(ring_pt(r - 0.08, -1, z0 + 1.08), ring_pt(r - 0.08, 1, z0 + 1.08), ring_pt(r, 1, z0 + 1.08), ring_pt(r, -1, z0 + 1.08))
        rail.quad(ring_pt(r, -1, z0 + 0.1), ring_pt(r, 1, z0 + 0.1), ring_pt(r, 1, z0 + 0.3), ring_pt(r, -1, z0 + 0.3))      # 地栿
        rail.quad(ring_pt(r, -1, z0 + 0.55), ring_pt(r, 1, z0 + 0.55), ring_pt(r, 1, z0 + 0.62), ring_pt(r, -1, z0 + 0.62))  # 中枋
        n = max(6, round(2 * r * T8 / 0.75))
        for k in range(n):
            t = -1 + (2 * k + 1) / n
            x, y, _ = ring_pt(r - 0.04, t, 0)
            rail.box((x, y, z0 + 0.52), 0.09, 0.09, 0.85)
        x, y, _ = ring_pt(r - 0.04, 1, 0)
        rail.box((x, y, z0 + 0.55), 0.16, 0.16, 1.1, rot=math.pi / 8)
    for p in P.values(): p.done()
    return P

# ---------- 台基 ----------
st = Part('plinth', 'stone', uv=True)
ha = PLINTH_A * T8
st.quad(ring_pt(PLINTH_A, -1, 0), ring_pt(PLINTH_A, 1, 0), ring_pt(PLINTH_A, 1, PLINTH), ring_pt(PLINTH_A, -1, PLINTH),
        [(0, 0), (2 * ha, 0), (2 * ha, PLINTH), (0, PLINTH)])
st.face([(0, 0, PLINTH), ring_pt(PLINTH_A, -1, PLINTH), ring_pt(PLINTH_A, 1, PLINTH)],
        [(ha, PLINTH_A), (0, 0), (2 * ha, 0)])
st.done()
for i in range(N): storey(i)

# ---------- 塔刹 ----------
sp = bmesh.new()
def lathe(prof, seg=12):
    """绕 Z 轴车一圈：prof 是 (半径, 高) 由下往上。"""
    rings = []
    for r, z in prof:
        rings.append([sp.verts.new((r * math.cos(2 * math.pi * k / seg), r * math.sin(2 * math.pi * k / seg), z)) for k in range(seg)] if r > 0 else [sp.verts.new((0, 0, z))])
    for a, b in zip(rings, rings[1:]):
        if len(a) == 1:
            for k in range(seg): sp.faces.new((a[0], b[(k + 1) % seg], b[k]))
        elif len(b) == 1:
            for k in range(seg): sp.faces.new((a[k], a[(k + 1) % seg], b[0]))
        else:
            for k in range(seg): sp.faces.new((a[k], a[(k + 1) % seg], b[(k + 1) % seg], b[k]))
z = 63.4
prof = [(0, z), (1.15, z), (1.3, z + 0.4), (1.25, z + 0.9), (0.9, z + 1.4), (0.3, z + 1.6)]   # 覆钵
lathe(prof)
z += 1.6
lathe([(0.18, z), (0.18, 74.0), (0, 74.0)], seg=8)        # 刹杆
for k in range(7):                                      # 七重相轮
    r = 0.95 - 0.05 * k; zz = z + 0.3 + 0.72 * k
    lathe([(0, zz), (r, zz), (r + 0.06, zz + 0.12), (r, zz + 0.24), (0, zz + 0.24)], seg=12)
zg = z + 0.3 + 0.72 * 7 + 0.3                           # 宝盖
lathe([(0, zg), (1.35, zg), (1.25, zg + 0.25), (0.4, zg + 0.6), (0, zg + 0.62)], seg=16)
zb = zg + 0.9                                           # 宝珠两颗、尖
for c, r in ((zb + 0.45, 0.45), (zb + 1.45, 0.38)):
    lathe([(0, c - r)] + [(r * math.sin(math.pi * k / 6), c - r * math.cos(math.pi * k / 6)) for k in range(1, 6)] + [(0, c + r)], seg=10)
lathe([(0.12, zb + 1.8), (0, 76.0)], seg=6)
me = bpy.data.meshes.new('spire'); sp.to_mesh(me); sp.free(); me.materials.append(mat('iron'))
o = bpy.data.objects.new('spire', me); bpy.context.collection.objects.link(o)

# 刹链：宝盖边到顶檐八角翘角，一条做一份、转 8 次
ch = Part('chain', 'iron')
tip = Vector(eave_pt(A[-1] + D, 1, Y0[-1] + 0.58 * H[-1] + 0.35, FLARE_OUT, FLARE_UP))
g = Vector((1.3 * math.cos(math.pi / 8), 1.3 * math.sin(math.pi / 8), zg + 0.1))
steps = 8
pts = []
for k in range(steps + 1):
    s = k / steps
    p = g.lerp(tip, s); p.z -= 1.2 * math.sin(math.pi * s)   # 下垂
    pts.append(p)
for p, q in zip(pts, pts[1:]):
    d = (q - p).normalized(); side = d.cross(Vector((0, 0, 1))).normalized() * 0.05
    ch.quad(p - side, q - side, q + side, p + side)
    ch.quad(p + Vector((0, 0, -0.05)), q + Vector((0, 0, -0.05)), q + Vector((0, 0, 0.05)), p + Vector((0, 0, 0.05)))
ch.done()

# ---------- 导出 ----------
out = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'public', 'models', 'beisi.glb'))
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_yup=True, export_apply=False,
                          export_normals=False, export_tangents=False, export_texcoords=True,
                          export_materials='EXPORT', export_extras=False, export_cameras=False, export_lights=False)
objs = list(bpy.context.collection.objects)
tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in objs)
uniq = sum(sum(len(p.vertices) - 2 for p in me.polygons) for me in bpy.data.meshes if me.users)
top = max((o.matrix_world @ v.co).z for o in objs for v in o.data.vertices)
rmax = max(math.hypot(*(o.matrix_world @ v.co).xy) for o in objs for v in o.data.vertices if (o.matrix_world @ v.co).z < 6)
print(f'BEISI triangles {tris} (unique {uniq}) objects {len(objs)} top {top:.2f} m, radius below 6 m {rmax:.2f} m, size {os.path.getsize(out)} B')
