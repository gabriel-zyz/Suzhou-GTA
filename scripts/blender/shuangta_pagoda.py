# 双塔（罗汉院双塔，定慧寺巷）：两座一模一样的八角七层砖塔，用 Blender 后台生成并导出 glb（照瑞光塔 B196 的做法）。
#   blender -b -P scripts/blender/shuangta_pagoda.py   -> public/models/shuangta.glb
# 一个模型，游戏里摆两次（buildings.ts「双塔」段，东塔、西塔各一次）。
#
# 坐标：X 东、Y 北、Z 上，原点在塔心地面；导出 glTF（Y 上）后正好是游戏的 v3(x, 北, 高)。
# 八角的顶点在 22.5° + 45°k：直边朝东南西北，南面正中是门（照片 st_commons_08、_19、_24、_28）。游戏里不转。
#
# 尺寸（landmarks.md「清单：双塔（单体）」的依据；用户 11-30 的默认：塔高照真的，放不下的收进占地）：
#   全高 33.3 m 含刹，刹（覆钵到尖）约 7.8 m（约 1/4）。底层约 6.6 m 高，顶上一道叠涩线脚，没有瓦檐；
#   二至七层六道瓦檐（第七层的檐就是顶），层距 3.65 → 2.65 m，塔身边心距 2.15 → 1.36（顶层约底层的 0.59）。
#   占地是 OSM 的八边形，顶点半径 2.8–2.9 m，但顶点在东南西北；模型的角在 22.5°，那个方向占地只有约 2.68 m。
#   所以 6 m 以下（台基、底层塔身）都收在 2.68 m 以内：台基边心距 2.45（角 2.65），底层塔身边心距 2.3
#   （对边 4.6 m，真的约 5.5 m），不做踏步（放不下，待办 ②）。6 m 以上的线脚和檐不占地。
#
# 只导位置、瓦面和台基的 UV（米）、材质名；法线由游戏按面重算，颜色取材质的底色（线性）。
# 一面一层的部件做一份网格，用共享网格的对象转出来（glb 里只存一份）：一般转 8 次；门窗逐层错开的面转 4 次。
# 材质名游戏这样认：tile 瓦面、stone 台基（贴游戏的图集），别的是实色。没有夜里投光（没查到双塔有投光）。
import bpy, bmesh, math, os
from mathutils import Vector, Matrix

bpy.ops.wm.read_factory_settings(use_empty=True)

def lin(r, g, b):
    """照片取的 sRGB（0–255）换成线性。"""
    return tuple((c / 255) ** 2.2 for c in (r, g, b))

COL = {
    'tile': (0.80, 0.80, 0.80),     # 瓦面：游戏里换成小青瓦图集
    'stone': (0.80, 0.80, 0.78),    # 台基：游戏里换成石材图集
    'wall': lin(194, 164, 56),      # 土黄墙（「红黄两色粉饰」，st_commons_14、_28）
    'column': lin(196, 124, 114),   # 柱、额枋、地栿、腰线：粉红（偏橙的砖红）
    'bracket': lin(190, 116, 106),   # 斗拱：粉红，略暗一点
    'soffit': lin(172, 152, 98),    # 檐底叠涩：橄榄黄（st_commons_14 近景；第二轮：原来太暗，仰看一片黑）
    'corbel': lin(222, 206, 150),   # 叠涩一层层的浅线（第二轮加亮加宽）
    'ridge': lin(46, 48, 49),       # 戗脊、翘头：深灰，和瓦一样深（不是瑞光塔的浅灰）
    'lip': lin(84, 82, 76),         # 檐口、线脚的边：深灰
    'door': lin(108, 90, 66),       # 壸门里的后墙（第二轮：不再全黑，看得出进深）
    'lattice': lin(150, 122, 44),   # 直棂窗棂条后面的底板：暗一点的黄
    'sill': lin(150, 146, 136),     # 门槛石、门洞里的地
    'paving': (0.80, 0.80, 0.78),   # 塔周和门前的石板：游戏里换成铺地图集
    'iron': lin(36, 35, 33),        # 铁刹
    'chain': lin(72, 68, 62),       # 刹链（照瑞光塔第四轮：5 cm 竖细带，浅一点）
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
LIMIT = 2.68                 # 6 m 以下塔心到最远点不超过它（占地在 22.5° 方向的边心距）
PL, PL_A = 0.35, 2.45        # 石台基高、边心距（角 2.65）
A0 = 2.3                     # 底层塔身边心距（下半截）
A0T = 2.22                   # 底层上半截素墙到顶收到这里（侧脚，st_commons_24 下宽上窄）
G_DOOR = 3.1                 # 底层下半截（门、柱）到这里，上面一道腰线
G_BAND = 3.5                 # 腰线顶
G_TOP = 5.85                 # 素墙顶，上面额枋、叠涩线脚
CORNICE = 6.6                # 线脚顶 = 二层地面
N = 6                        # 二至七层
Z = [6.6, 10.25, 13.5, 16.5, 19.3, 21.95]          # 各层地面
A = [2.12, 1.94, 1.76, 1.58, 1.42, 1.26]           # 第二轮：再收一点（顶层约底层 0.55）           # 塔身边心距
HW = [2.1, 1.9, 1.72, 1.6, 1.48, 1.4]            # 墙高（地面到斗拱下）
BH = [0.55, 0.52, 0.48, 0.45, 0.42, 0.4]          # 斗拱层高
D = [0.95, 0.88, 0.82, 0.76, 0.7, 0.64]           # 第二轮：远看要读得出一道道檐，出檐加回一点            # 出檐（塔身到檐口）
SLOPE = 0.42                 # 檐坡
OUT, UP = 0.25, 0.4          # 檐角出翘、起翘（二层；往上跟出檐一起收）
def Sk(i): return 0.5 + 0.5 * D[i] / D[0]
APEX = 25.7                  # 顶的尖（覆钵从这里起）
TOP = 33.3                   # 刹尖

def wall_top(i): return Z[i] + HW[i]
def lip_z(i): return wall_top(i) + BH[i] + 0.04
def eave_in(i):
    # 第二轮（盲判：远看檐缩成细刺）：瓦面一直铺到上一层平座脚下（st_commons_28 航拍：每道檐是一条很宽的深灰瓦带），
    # 坡度由层距定（约 0.6–0.7），不再按固定的 SLOPE
    return Z[i + 1] - 0.28 if i < N - 1 else lip_z(i) + D[i] * SLOPE
for _i in range(N - 1):
    assert eave_in(_i) < Z[_i + 1] - 0.25, f'第 {_i + 2} 层檐顶 {eave_in(_i):.2f} 顶到上一层地面 {Z[_i + 1]:.2f}'
assert lip_z(N - 1) < APEX - 1.5

# ---------- 小工具（照 ruiguang_pagoda.py） ----------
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
    def lathe(self, c, prof, seg, top_cap=False):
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

UV_MATS = ('tile', 'stone', 'paving')
def parts(prefix, names=COL.keys()):
    return {m: Part(f'{prefix}_{m}', m, uv=(m in UV_MATS)) for m in names}

def done_all(P, **kw):
    for p in P.values(): p.done(**kw)

def ring_pt(a, t, z):
    """边心距 a 的八角朝东那一面上的点：t 从 -1（-22.5° 角）到 1（+22.5° 角）。"""
    return (a, a * T8 * t, z)

def eave_pt(a, t, z, out, up):
    """檐口线：直边 a 处，往两角出翘 out、起翘 up，角上的点仍在角线上。双塔的角翘得陡：起翘集中在靠角的一段。"""
    # 第二轮：檐口基本平直，只在靠角的四成起翘（原来 |t|³ 一路翘，两角之间看着像月牙）
    k = max(0.0, (abs(t) - 0.6) / 0.4) ** 2
    n = Vector((1, T8 * t)).normalized()
    return (a + n.x * out * k, a * T8 * t + n.y * out * k, z + up * k)

TS = [-1 + 2 * i / 10 for i in range(11)]   # 檐口沿面分 10 段

def band(r, a0, a1, z0, z1):
    """一圈面上的一条横带：底边边心距 a0、顶边 a1（可以斜），朝外。"""
    r.quad(ring_pt(a0, -1, z0), ring_pt(a0, 1, z0), ring_pt(a1, 1, z1), ring_pt(a1, -1, z1))

def ledge(r, a_in, a_out, z):
    """水平的一圈面：a_in 到 a_out，朝上（z 是高）或朝下（a_in > a_out 时翻过来）。"""
    r.quad(ring_pt(a_in, -1, z), ring_pt(a_out, -1, z), ring_pt(a_out, 1, z), ring_pt(a_in, 1, z))

def eave(P, a_in, z_in, a_out, z_out, out, up, soffit_to, thick=0.22, sag=0.06):
    """一面的檐：瓦面分两段、中间微凹，深灰檐口线；檐底是叠涩（橄榄褐斜面上三道浅线），没有椽子。
    返回檐口点、下凹的中线和内沿点。"""
    tile, lip, sof = P['tile'], P['lip'], P['soffit']
    edge = [eave_pt(a_out, t, z_out, out, up) for t in TS]
    inner = [ring_pt(a_in, t, z_in) for t in TS]
    mid = []
    for e, n in zip(edge, inner):
        m = [(e[j] + n[j]) / 2 for j in range(3)]
        m[2] -= sag
        mid.append(tuple(m))
    sa, sz = soffit_to
    for i in range(10):
        u0, u1 = (TS[i] + 1) * a_out * T8, (TS[i + 1] + 1) * a_out * T8
        acc = 0.0
        for r0, r1 in ((edge, mid), (mid, inner)):
            sl = math.dist(r0[i], r1[i])
            tile.quad(r0[i], r0[i + 1], r1[i + 1], r1[i], [(u0, acc), (u1, acc), (u1, acc + sl), (u0, acc + sl)])
            acc += sl
        e0, e1 = edge[i], edge[i + 1]
        lip.quad((e0[0], e0[1], e0[2] - thick), (e1[0], e1[1], e1[2] - thick), e1, e0)
        s0, s1 = ring_pt(sa, TS[i], sz), ring_pt(sa, TS[i + 1], sz)
        b0, b1 = Vector((e0[0], e0[1], e0[2] - thick)), Vector((e1[0], e1[1], e1[2] - thick))
        sof.quad(tuple(b1), tuple(b0), s0, s1)
        # 叠涩：檐底三道往外叠出的浅线（贴在斜面下 1 cm），两段并一段
        if i % 2: continue
        e1 = edge[i + 2]; s1 = ring_pt(sa, TS[i + 2], sz); b1 = Vector((e1[0], e1[1], e1[2] - thick))
        for f in (0.15, 0.36, 0.57, 0.78):
            w = 0.09
            p0 = Vector(s0).lerp(b0, f); p1 = Vector(s1).lerp(b1, f)
            q0 = Vector(s0).lerp(b0, f + w); q1 = Vector(s1).lerp(b1, f + w)
            dn = Vector((0, 0, -0.012))
            P['corbel'].quad(tuple(q1 + dn), tuple(q0 + dn), tuple(p0 + dn), tuple(p1 + dn))
    return edge, mid, inner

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

def corner_ridge(P, inner_c, tip, w=0.2, h=0.18, horn=0.4, mid=None):
    """戗脊：从内角顺着微凹的瓦面到檐角，再挑起一截往上弯的深灰钩头。双塔檐角下不挂铃（近景照片里没有）。"""
    r = P['ridge']
    a, b = Vector(inner_c), Vector(tip)
    d = (b - a); d.z = 0; d.normalize()
    sink = Vector((0, 0, 0.05))
    if mid is not None:
        m = Vector(mid)
        bar(r, a - sink, m - sink, w, h)
        bar(r, m - sink, b - sink, w, h)
    else:
        bar(r, a - sink, b - sink, w, h)
    b = b - sink
    # 钩头：粗短的一钩（第二轮：原来三段细长像牛角）。从翘角往回一点起，把瓦角的尖包在里面，不再多出一根小刺
    b0 = b - d * 0.12 - Vector((0, 0, 0.06))
    c1 = b + d * horn * 0.4 + Vector((0, 0, horn * 0.45))
    c2 = c1 + d * horn * 0.05 + Vector((0, 0, horn * 0.4))
    bar(r, b0, c1, w * 1.1, h * 1.1, w * 0.9, bottom=True)
    bar(r, c1, c2, w * 0.9, h, w * 0.6, bottom=True)
    return c2

def opening(P, a, z0, z1, kind, dw=0.8, dh=1.6, wz=(0.35, 1.45), depth=0.3):
    """当心间：kind 'door' 壸门（黑洞，上沿是带三道弧的拱，往里 0.3 m）；'window' 直棂窗（黄墙上红框红竖棂）。
    返回门洞的左右（门），窗返回 None。"""
    hw = z1 - z0
    dh = min(dh, hw - 0.3)
    if kind == 'door':
        top, spring = z0 + dh, z0 + dh - 0.45 * dw
        arc = []
        for k in range(7):
            th = math.pi / 2 * k / 6
            # 壸门：拱上有起伏的弧（st_commons_14、_19 的门上沿是几道小弧连起来的）
            lobe = 0.05 * abs(math.sin(3 * th)) * (1 if k < 6 else 0)
            arc.append((dw / 2 * math.cos(th), spring + (top - spring) * math.sin(th) - lobe))
        arc += [(-y, z) for y, z in reversed(arc[:-1])]
        w = P['wall']
        for k in range(len(arc) - 1):
            (y0, zz0), (y1, zz1) = arc[k], arc[k + 1]
            w.quad((a, y1, zz1), (a, y0, zz0), (a, y0, z1), (a, y1, z1))
        pts = [(dw / 2, z0)] + arc + [(-dw / 2, z0)]
        # 门洞：往里 depth，两侧和拱顶是墙厚（粉红），地上一道浅色门槛石和门洞里的地，后面是暗土色的里墙，
        # 看得出进深（第二轮：原来后面一片全黑）
        inset = a - depth
        for k in range(len(pts) - 1):
            (y0, zz0), (y1, zz1) = pts[k], pts[k + 1]
            if zz0 <= z0 + 1e-4 and zz1 <= z0 + 1e-4: continue
            P['column'].quad((a, y0, zz0), (a, y1, zz1), (inset, y1, zz1), (inset, y0, zz0))
        P['door'].face([(inset, y, z) for y, z in reversed(pts)])
        P['sill'].quad((inset, dw / 2, z0), (a + 0.08, dw / 2, z0), (a + 0.08, -dw / 2, z0), (inset, -dw / 2, z0))
        P['sill'].quad((a + 0.08, -dw / 2, z0), (a + 0.08, dw / 2, z0), (a + 0.08, dw / 2, z0 - 0.12), (a + 0.08, -dw / 2, z0 - 0.12))
        # 门框：门洞外一圈粉红细边
        c = P['column']
        for (y0, zz0), (y1, zz1) in zip(pts, pts[1:]):
            n0, n1 = Vector((y0, zz0 - spring)), Vector((y1, zz1 - spring))
            o0 = Vector((y0 * 1.14, zz0 + (0.08 if zz0 > spring else 0))); o1 = Vector((y1 * 1.14, zz1 + (0.08 if zz1 > spring else 0)))
            if zz0 <= z0 + 1e-4 and zz1 <= z0 + 1e-4: continue
            c.quad((a + 0.02, y1, zz1), (a + 0.02, y0, zz0), (a + 0.02, o0.x, o0.y), (a + 0.02, o1.x, o1.y))
        return (-dw / 2, dw / 2)
    wz0, wz1 = z0 + min(wz[0], 0.25 * hw), z0 + min(wz[1], hw - 0.3)
    ww = dw + 0.1
    c = P['column']
    for z_a, z_b in ((wz0 - 0.08, wz0), (wz1, wz1 + 0.08)):
        c.quad((a + 0.05, -ww / 2 - 0.08, z_a), (a + 0.05, ww / 2 + 0.08, z_a), (a + 0.05, ww / 2 + 0.08, z_b), (a + 0.05, -ww / 2 - 0.08, z_b))
    for y_a, y_b in ((-ww / 2 - 0.08, -ww / 2), (ww / 2, ww / 2 + 0.08)):
        c.quad((a + 0.05, y_a, wz0), (a + 0.05, y_b, wz0), (a + 0.05, y_b, wz1), (a + 0.05, y_a, wz1))
    # 第二轮（盲判：远看摩尔纹）：棂条和后面的底板同是黄的、只差一点深浅（真窗是黄棂条，st_commons_19、_24），
    # 远处混成一块略暗的黄板，不再粉红黄相间地闪
    P['lattice'].quad((a + 0.03, -ww / 2, wz0), (a + 0.03, ww / 2, wz0), (a + 0.03, ww / 2, wz1), (a + 0.03, -ww / 2, wz1))
    for k in range(5):
        y = -ww / 2 + ww * (k + 1) / 6
        P['wall'].quad((a + 0.06, y - 0.03, wz0), (a + 0.06, y + 0.03, wz0), (a + 0.06, y + 0.03, wz1), (a + 0.06, y - 0.03, wz1))
    return None

def body_face(P, a, z0, z1, centre, lintel=0.16, sill=0.08, dw=0.8, dh=1.6, wz=(0.35, 1.45), mid_cols=True, depth=0.3):
    """一面塔身：三间，转角柱和两根间柱（粉红），柱间黄墙；柱头额枋、墙脚地栿（粉红）；当心间开门或直棂窗。"""
    half = a * T8
    b = half / 3
    zt = z1 - lintel
    hole = opening(P, a, z0 + sill, zt, centre, dw, dh, wz, depth) if centre else None
    w = P['wall']
    zs = z0 + sill
    if hole:
        w.quad((a, -b, zs), (a, hole[0], zs), (a, hole[0], zt), (a, -b, zt))
        w.quad((a, hole[1], zs), (a, b, zs), (a, b, zt), (a, hole[1], zt))
    else:
        w.quad((a, -b, zs), (a, b, zs), (a, b, zt), (a, -b, zt))
    w.quad((a, -half, zs), (a, -b, zs), (a, -b, zt), (a, -half, zt))
    w.quad((a, b, zs), (a, half, zs), (a, half, zt), (a, b, zt))
    c = P['column']
    # 柱子细（st_commons_19：粉红细条，墙面大半是黄的）；底层只有转角柱
    for y in ((-b, b) if mid_cols else ()):
        c.box((a + 0.03, y, (zs + zt) / 2), 0.06, 0.11, zt - zs, bottom=False, back=False)
    c.box((a + 0.0, half - 0.02, (zs + zt) / 2), 0.14, 0.14, zt - zs, rot=math.pi / 8, bottom=False, back=False)
    # 额枋、地栿：一圈粉红横带，略凸出
    band(c, a + 0.06, a + 0.06, zt, z1)
    ledge(c, a + 0.06, a, zt)
    band(c, a + 0.04, a + 0.04, z0, zs)
    ledge(c, a, a + 0.04, zs)

def bracket_band(P, a, z0, z1, out):
    """檐下斗拱：一圈黄色拱眼壁上排着粉红斗拱（柱头两朵、转角一朵），栌斗、横拱、出跳；檐底在斗拱外沿收口。"""
    half = a * T8
    P['wall'].quad(ring_pt(a, -1, z0), ring_pt(a, 1, z0), ring_pt(a, 1, z1), ring_pt(a, -1, z1))
    h = z1 - z0
    br = P['bracket']
    for t in (-1 / 3, 1 / 3, 1.0):
        y = half * t
        rot = math.pi / 8 if t == 1.0 else 0.0
        R = Matrix.Rotation(rot, 3, 'Z')
        def at(dx, dy, dz): return tuple(Vector((a, y, z0)) + R @ Vector((dx, dy, dz)))
        br.box(at(0.1, 0, h * 0.2), 0.2, 0.2, h * 0.4, rot=rot, back=False, bottom=False)                      # 栌斗
        br.box(at(0.09, 0, h * 0.5), 0.18, 0.7 if t != 1.0 else 0.36, h * 0.18, rot=rot, back=False)          # 横拱
        br.box(at(out * 0.5, 0, h * 0.8), out, 0.16, h * 0.22, rot=rot, back=False)                           # 出跳
    ledge(P['soffit'], a + out, a, z1)

# ---------- 台基 ----------
def plinth():
    """石砌八角低台：一圈直壁、上沿一道小抹角。踏步放不下（占地边心距只有约 2.68 m），没做（待办 ②）。"""
    P = parts('plinth', ('stone',))
    st = P['stone']
    prof = [(PL_A, 0.0), (PL_A, PL - 0.06), (PL_A - 0.06, PL)]
    v = 0.0
    ha = PL_A * T8
    for (r0, z0), (r1, z1) in zip(prof, prof[1:]):
        sl = math.hypot(r1 - r0, z1 - z0)
        st.quad((r0, -r0 * T8, z0), (r0, r0 * T8, z0), (r1, r1 * T8, z1), (r1, -r1 * T8, z1), [(0, v), (2 * ha, v), (2 * ha, v + sl), (0, v + sl)])
        v += sl
    r = PL_A - 0.06
    st.quad(ring_pt(A0, -1, PL), ring_pt(r, -1, PL), ring_pt(r, 1, PL), ring_pt(A0, 1, PL), [(0, 0), (0, r - A0), (2 * r * T8, r - A0), (2 * r * T8, 0)])
    done_all(P)

# ---------- 底层 ----------
def ground():
    """底层（约 6.6 m）：下半截门（正面）或直棂窗（斜面）、粉红柱额；一道粉红腰线带如意头；上半截素黄墙（侧脚）；
    顶上额枋和三级叠涩线脚（深灰边），没有瓦檐。"""
    for name, centre, off in (('g_main', 'door', 0.0), ('g_diag', 'window', math.pi / 4)):
        P = parts(name)
        body_face(P, A0, PL, G_DOOR, centre, lintel=0.22, sill=0.25, dw=0.95, dh=2.15, wz=(0.6, 2.1), mid_cols=False, depth=0.8)
        done_all(P, copies=4, step=math.pi / 2, offset=off)
    P = parts('g_up')
    c, w = P['column'], P['wall']
    # 腰线：一道粉红带，下沿挂几朵如意头（st_commons_19：门上那道带花边的红带）
    band(c, A0 + 0.05, A0 + 0.05, G_DOOR, G_BAND)
    ledge(c, A0 + 0.05, A0, G_DOOR)
    ledge(c, A0, A0 + 0.05, G_BAND)
    half = A0 * T8
    for t in (-2 / 3, 0.0, 2 / 3):
        y = half * t
        c.box((A0 + 0.08, y, G_DOOR - 0.12), 0.06, 0.42, 0.24, bottom=True, back=False)
    # 上半截素墙，下宽上窄
    band(w, A0, A0T, G_BAND, G_TOP)
    # 额枋（两道粉红）和叠涩线脚
    band(c, A0T + 0.04, A0T + 0.04, G_TOP, G_TOP + 0.25)
    ledge(c, A0T, A0T + 0.04, G_TOP)
    steps = [(A0T + 0.04, G_TOP + 0.25), (A0T + 0.14, G_TOP + 0.35), (A0T + 0.24, G_TOP + 0.45), (A0T + 0.36, G_TOP + 0.6)]
    for (a0, z0), (a1, z1) in zip(steps, steps[1:]):
        ledge(c if a1 < A0T + 0.3 else P['lip'], a1, a0, z0)          # 底面
        band(c if a1 < A0T + 0.3 else P['lip'], a1, a1, z0, z1)       # 立面
    # 线脚顶：深灰一圈斜面收回二层塔身
    band(P['lip'], A0T + 0.36, A[0], G_TOP + 0.6, CORNICE)
    done_all(P)

# ---------- 二至七层 ----------
def storey(i, kinds):
    """kinds: (正面的当心间, 斜面的当心间)，'door' 或 'window'。"""
    a, z0 = A[i], Z[i]
    wt = wall_top(i)
    bt = wt + BH[i]
    ez = lip_z(i)
    bo = 0.32 * D[i]
    dw = 0.62 - 0.04 * i
    dh = HW[i] - 0.45
    for name, centre, off in ((f's{i}_main', kinds[0], 0.0), (f's{i}_diag', kinds[1], math.pi / 4)):
        P = parts(name)
        body_face(P, a, z0, wt, centre, lintel=0.14, sill=0.07, dw=dw, dh=dh, wz=(0.3, HW[i] - 0.45))
        done_all(P, copies=4, step=math.pi / 2, offset=off)
    P = parts(f's{i}')
    bracket_band(P, a + 0.06, wt, bt, bo)
    s = Sk(i)
    if i < N - 1:
        zin = eave_in(i)
        edge, mid, inner = eave(P, a, zin, a + D[i], ez, OUT * s, UP * s, soffit_to=(a + 0.06 + bo, bt))
        corner_ridge(P, inner[-1], edge[-1], horn=0.45 * s, mid=mid[-1])
        # 檐上的平座带：一圈粉红小斗拱托一道深灰线脚，没有栏杆（st_commons_14、_19）
        z1 = Z[i + 1]
        an = A[i + 1]
        P['wall'].quad(ring_pt(a, -1, zin - 0.05), ring_pt(a, 1, zin - 0.05), ring_pt(an, 1, z1 - 0.18), ring_pt(an, -1, z1 - 0.18))
        half = an * T8
        for t in (-2 / 3, 0.0, 2 / 3, 1.0):
            rot = math.pi / 8 if t == 1.0 else 0.0
            R = Matrix.Rotation(rot, 3, 'Z')
            p = Vector((an, half * t, 0)) + R @ Vector((0.06, 0, 0))
            P['bracket'].box((p.x, p.y, z1 - 0.3), 0.12, 0.18, 0.24, rot=rot, bottom=True, back=False)
        band(P['column'], an + 0.12, an + 0.12, z1 - 0.18, z1 - 0.08)
        ledge(P['column'], an + 0.12, an, z1 - 0.18)
        band(P['lip'], an + 0.2, an + 0.2, z1 - 0.08, z1)
        ledge(P['lip'], an + 0.2, an + 0.12, z1 - 0.08)
        ledge(P['lip'], an, an + 0.2, z1)
    else:
        roof(P, a, ez, bt, bo)
    done_all(P)

def roof(P, a, ez, bt, bo):
    """顶层：矮的八角攒尖，深灰瓦、深灰戗脊、角大起翘，顶上直接托着覆钵。"""
    s = Sk(N - 1)
    prof = []
    for k in range(7):
        f = k / 6
        r = (a + D[N - 1]) * (1 - f) ** 1.3 + 0.55 * f          # 收到覆钵脚（半径 0.55）
        prof.append((r, ez + (APEX - ez) * (f ** 0.9)))
    rows = []
    for k, (r, z) in enumerate(prof):
        fo, fu = (OUT * s, UP * s) if k == 0 else (OUT * s * 0.5 * (1 - k / 6), UP * s * 0.5 * (1 - k / 6))
        rows.append([eave_pt(r, t, z, fo, fu) for t in TS])
    acc = 0.0
    for k in range(6):
        sl = math.dist(rows[k][5], rows[k + 1][5])
        for j in range(10):
            u0, u1 = (TS[j] + 1) * prof[k][0] * T8, (TS[j + 1] + 1) * prof[k][0] * T8
            P['tile'].quad(rows[k][j], rows[k][j + 1], rows[k + 1][j + 1], rows[k + 1][j], [(u0, acc), (u1, acc), (u1, acc + sl), (u0, acc + sl)])
        acc += sl
    e = rows[0]
    sa, sz = a + 0.06 + bo, bt
    for j in range(10):
        e0, e1 = e[j], e[j + 1]
        P['lip'].quad((e0[0], e0[1], e0[2] - 0.22), (e1[0], e1[1], e1[2] - 0.22), e1, e0)
        s0, s1 = ring_pt(sa, TS[j], sz), ring_pt(sa, TS[j + 1], sz)
        b0, b1 = Vector((e0[0], e0[1], e0[2] - 0.22)), Vector((e1[0], e1[1], e1[2] - 0.22))
        P['soffit'].quad(tuple(b1), tuple(b0), s0, s1)
        for f in (0.2, 0.45, 0.7):
            p0 = Vector(s0).lerp(b0, f); p1 = Vector(s1).lerp(b1, f)
            q0 = Vector(s0).lerp(b0, f + 0.09); q1 = Vector(s1).lerp(b1, f + 0.09)
            dn = Vector((0, 0, -0.012))
            P['corbel'].quad(tuple(q1 + dn), tuple(q0 + dn), tuple(p0 + dn), tuple(p1 + dn))
    for k in range(1, 6):
        bar(P['ridge'], Vector(rows[k + 1][-1]) - Vector((0, 0, 0.05)), Vector(rows[k][-1]) - Vector((0, 0, 0.05)), 0.15, 0.14)
    corner_ridge(P, rows[1][-1], rows[0][-1], horn=0.5 * s)

def spire():
    """铁刹（约 7.6 m）：覆钵、八重分开的相轮（往上变小）、刹杆、八角带钩的宝盖架（露盘）、两颗宝葫芦、细尖；
    八条刹链从宝盖八角拉到顶檐八角（st_commons_24、_15）。"""
    sp = Part('spire', 'iron')
    z = APEX - 0.3
    # 覆钵：大，钟形（st_commons_24：比相轮宽得多）
    sp.lathe((0, 0), [(0.55, z), (0.72, z + 0.25), (0.78, z + 0.55), (0.7, z + 0.85), (0.48, z + 1.05), (0.2, z + 1.15)], 20)
    z += 1.15
    sp.lathe((0, 0), [(0.09, z - 0.1), (0.09, TOP - 1.2), (0.05, TOP - 0.4), (0.0, TOP - 0.35)], 6)   # 刹杆
    # 相轮：八重分开的环，一圈比一圈小
    # （st_commons_19、_24：相轮叠得密，远看是一根深色的锥）
    n, pitch = 9, 0.36
    for k in range(n):
        r = 0.56 - 0.26 * k / (n - 1)
        zz = z + 0.08 + pitch * k
        sp.lathe((0, 0), [(0.1, zz), (r - 0.06, zz + 0.02), (r, zz + 0.1), (r, zz + 0.2), (r - 0.06, zz + 0.27), (0.1, zz + 0.29)], 14)
    zg = z + 0.08 + pitch * n + 0.35                                   # 宝盖：八角框，八角上翘的钩
    sp.lathe((0, 0), [(0.1, zg - 0.25), (0.28, zg - 0.05), (0.1, zg + 0.12)], 8)
    RG = 0.58
    corners = []
    for k in range(8):
        th = 2 * math.pi * k / 8 + math.pi / 8
        corners.append(Vector((RG * math.cos(th), RG * math.sin(th), zg)))
    for k in range(8):
        p, q = corners[k], corners[(k + 1) % 8]
        bar(sp, p, q, 0.06, 0.1, bottom=True)
        bar(sp, Vector((0, 0, zg - 0.02)), p, 0.03, 0.03, bottom=True)
        d = Vector((p.x, p.y, 0)).normalized()
        h1 = p + d * 0.18 + Vector((0, 0, 0.12))
        h2 = h1 + d * 0.06 + Vector((0, 0, 0.22))
        bar(sp, p, h1, 0.06, 0.06, 0.05, bottom=True)
        bar(sp, h1, h2, 0.05, 0.05, 0.03, bottom=True)
    zb = zg + 0.55                                                     # 宝葫芦两颗
    for r, h in ((0.26, 0.5), (0.18, 0.36)):
        sp.lathe((0, 0), [(0, zb)] + [(r * math.sin(math.pi * k / 6), zb + h * (1 - math.cos(math.pi * k / 6)) / 2) for k in range(1, 6)] + [(0, zb + h)], 10)
        zb += h + 0.06
    # 刹尖上的小叉（st_commons_14 顶上的三叉）
    tip = TOP - 0.35
    for sgn in (-1, 1):
        bar(sp, Vector((0, 0, tip)), Vector((0.16 * sgn, 0, tip + 0.25)), 0.03, 0.03, bottom=True)
    sp.lathe((0, 0), [(0.025, tip), (0.0, TOP)], 4)
    sp.done(copies=1)
    # 刹链：宝盖八角到顶檐八角的翘头，一条做一份、转 8 次
    ch = Part('chain', 'chain')
    a = A[-1]
    e = Vector(eave_pt(a + D[N - 1], 1, lip_z(N - 1), OUT * Sk(N - 1), UP * Sk(N - 1))) + Vector((0, 0, 0.3))
    g = corners[0]
    steps = 14
    pts = []
    for k in range(steps + 1):
        f = k / steps
        p = g.lerp(e, f); p.z -= 0.4 * math.sin(math.pi * f)
        pts.append(p)
    # 一条 5 cm 的竖细带（照瑞光塔第四轮）
    for p, q in zip(pts, pts[1:]):
        ch.quad(p + Vector((0, 0, -0.025)), q + Vector((0, 0, -0.025)), q + Vector((0, 0, 0.025)), p + Vector((0, 0, 0.025)))
    ch.done()
    return zg

# ---------- 塔周和门前的石板 ----------
# 第二轮（盲判：门直接开在草地上）：塔四周一圈石板（st_commons_19：塔脚一圈铺地），南门前再铺一条接出去。
# 附近没有园路（生成器没画），条石路铺到南边约 7 m 为止。地面上的东西，不算占地（radius below 6 m 不量它）。
WALK_Z, APRON, WALK_W, WALK_FAR = 0.08, 3.3, 0.7, 7.0
def walks():
    wk = Part('walk', 'paving', uv=True)
    # 一圈八角环：内边贴台基（边心距 PL_A），外边 APRON；一面做一块，转 8 次
    q = [ring_pt(PL_A - 0.02, -1, WALK_Z), ring_pt(APRON, -1, WALK_Z), ring_pt(APRON, 1, WALK_Z), ring_pt(PL_A - 0.02, 1, WALK_Z)]
    wk.face(q, [(p[1], p[0]) for p in q])
    side = [ring_pt(APRON, -1, 0), ring_pt(APRON, 1, 0), ring_pt(APRON, 1, WALK_Z), ring_pt(APRON, -1, WALK_Z)]
    wk.face(side, [(p[1], p[2]) for p in side])
    wk.done()
    # 南门前一条（-y 方向），两边有侧面
    st = Part('walk_s', 'paving', uv=True)
    y0, y1 = -APRON + 0.02, -WALK_FAR
    top = [(-WALK_W, y1, WALK_Z), (WALK_W, y1, WALK_Z), (WALK_W, y0, WALK_Z), (-WALK_W, y0, WALK_Z)]
    st.face(top, [(p[0], p[1]) for p in top])
    for sx in (-1, 1):
        f = [(sx * WALK_W, y1, 0), (sx * WALK_W, y0, 0), (sx * WALK_W, y0, WALK_Z), (sx * WALK_W, y1, WALK_Z)]
        if sx < 0: f = list(reversed(f))
        st.face(f, [(p[1], p[2]) for p in f])
    st.face([(-WALK_W, y1, 0), (WALK_W, y1, 0), (WALK_W, y1, WALK_Z), (-WALK_W, y1, WALK_Z)], [(0, 0), (1.4, 0), (1.4, WALK_Z), (0, WALK_Z)])
    st.done(copies=1)

plinth()
walks()
ground()
# 门窗逐层错开：底层正面（东南西北）门、斜面窗；二层正面窗、斜面门；三层正面门……（st_commons_19、_24）
KINDS = [('window', 'door'), ('door', 'window'), ('window', 'door'), ('door', 'window'), ('window', 'door'), ('door', 'window')]
for i in range(N): storey(i, KINDS[i])
zg = spire()

# ---------- 导出 ----------
out = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'public', 'models', 'shuangta.glb'))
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
print(f'SHUANGTA triangles {tris} (unique {uniq}) objects {len(objs)} top {top:.2f} m, radius below 6 m {rmax:.2f} m (limit {LIMIT}), widest {rall:.2f} m, size {os.path.getsize(out)} B')
print('ST floors', [PL, CORNICE] + [round(z, 2) for z in Z[1:]] + [APEX], 'lip z', [round(lip_z(i), 2) for i in range(N)], 'baogai', round(zg, 2))
print('ST eave corners', [round(math.hypot(*eave_pt(A[i] + D[i], 1, lip_z(i), OUT * Sk(i), UP * Sk(i))[:2]), 2) for i in range(N)])
assert rmax <= LIMIT, f'6 m 以下伸出占地：{rmax:.2f} > {LIMIT}'
