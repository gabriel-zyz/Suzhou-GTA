# 踏板电动车、外卖箱、头盔的精细模型（ISSUES V49）：Blender 后台生成并导出 glb。
#   /Applications/Blender.app/Contents/MacOS/Blender -b -P scripts/blender/ebike.py   -> public/models/ebike.glb
# 坐标按游戏里的车身坐标写（x 左右、y 向上、z 车头方向，米），导出时转成 glTF 的 y 向上，游戏里不用再转。
# 几个硬尺寸必须和 src/vehicles 里的一致（改了要两边一起改；脚本结尾会打印出来核对）：
#   轮子半径 0.23、轮心 z = ±0.6（models.ts WHEELS）；坐垫顶约 0.85、车把 (±0.31, 1.17, 0.38)、脚踏板顶 0.33
#   （figures.ts ridePose 照这些摆骑手）；后货架托板顶 0.92、中心 z = -0.8（cycles.ts 的 rack）；中撑另由游戏画。
# 物体名是「节点__材质」，游戏按节点拆开（src/vehicles/ebikeModel.ts）：
#   body 车身（不动）  steer 前叉下段和前挡泥板（跟前轮转向）  wheelf / wheelr 前后轮（轮心在原点，轴沿 x）
#   box 外卖箱（底面中心在原点，背面朝 -z）  boxmount 外卖箱的托架（装在没有货架托板的车上时用）
#   helmet 头盔（头心在原点，脸朝 +z）
# 材质名决定游戏里的材料：paint 车漆（跟车的颜色）、rubber 橡胶、lamp 大灯、drl 日行灯、tail 尾灯、amber 转向灯、
# chrome 镀铬、rim 轮毂、screen 仪表屏、其余是不发光的塑料和金属（颜色取材质的底色）。不烤光、不带法线和贴图。
import bpy, bmesh, math, os
from mathutils import Vector

bpy.ops.wm.read_factory_settings(use_empty=True)

WHEEL_R, AXLE_Z = 0.23, 0.6
BAR = (0.31, 1.17, 0.38)
FLOOR_Y, SEAT_Y = 0.33, 0.855
RACK = (0.92, -0.8)

COLORS = {
    'paint': (1, 1, 1), 'plastic': (0.012, 0.012, 0.014), 'seat': (0.014, 0.014, 0.016), 'metal': (0.22, 0.24, 0.26),
    'dark': (0.03, 0.032, 0.035), 'chrome': (0.56, 0.58, 0.6), 'rim': (0.06, 0.065, 0.07), 'rubber': (0.006, 0.006, 0.006),
    'lamp': (0.88, 0.85, 0.72), 'drl': (0.96, 0.95, 0.88), 'tail': (0.45, 0.01, 0.015), 'amber': (0.8, 0.28, 0.03),
    'screen': (0.005, 0.008, 0.012), 'mat': (0.02, 0.02, 0.022), 'spring': (0.45, 0.02, 0.02), 'plate': (0.82, 0.86, 0.8),
    'reflect': (0.36, 0.01, 0.012), 'strip': (0.8, 0.82, 0.78), 'strap': (0.012, 0.012, 0.014), 'visor': (0.01, 0.012, 0.016),
    'disc': (0.4, 0.42, 0.44), 'buckle': (0.05, 0.05, 0.055), 'foam': (0.02, 0.02, 0.022),
}
ACC = {}   # (node, material) -> bmesh


def G(p):
    """游戏坐标 (x, y, z) -> Blender (x, -z, y)。"""
    return Vector((p[0], -p[2], p[1]))


def add(node, mat, bm):
    """一个封闭的零件并进它的节点和材质；面朝外。"""
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new('tmp')
    bm.to_mesh(me)
    bm.free()
    key = (node, mat)
    if key not in ACC:
        ACC[key] = bmesh.new()
    ACC[key].from_mesh(me)
    bpy.data.meshes.remove(me)


def superellipse(a, b, n, e=2.5):
    """半轴 a、b 的超椭圆，n 个点，逆时针。e 越大越方。"""
    out = []
    for k in range(n):
        t = 2 * math.pi * k / n
        c, s = math.cos(t), math.sin(t)
        out.append((a * math.copysign(abs(c) ** (2 / e), c), b * math.copysign(abs(s) ** (2 / e), s)))
    return out


def loft(node, mat, stations, n=16, cap=True):
    """沿一串截面放样。每个截面：(中心, 第一轴方向, 第二轴方向, 半宽, 半高, 方度)，游戏坐标。"""
    bm = bmesh.new()
    rings = []
    for c, u, v, a, b, e in stations:
        c, u, v = Vector(c), Vector(u).normalized(), Vector(v).normalized()
        rings.append([bm.verts.new(G(c + u * x + v * y)) for x, y in superellipse(a, b, n, e)])
    for r0, r1 in zip(rings, rings[1:]):
        for k in range(n):
            bm.faces.new((r0[k], r0[(k + 1) % n], r1[(k + 1) % n], r1[k]))
    if cap:
        bm.faces.new(rings[0])
        bm.faces.new(list(reversed(rings[-1])))
    add(node, mat, bm)


def tube(node, mat, pts, r, n=8, r_end=None):
    """沿折线的圆管（两头封口），游戏坐标。r_end 给了就从 r 渐变到 r_end。"""
    pts = [Vector(p) for p in pts]
    bm = bmesh.new()
    rings = []
    up = Vector((0, 1, 0))
    for i, p in enumerate(pts):
        d = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
        a = d.cross(up)
        if a.length < 1e-4:
            a = d.cross(Vector((1, 0, 0)))
        a.normalize()
        b = d.cross(a).normalized()
        rr = r if r_end is None else r + (r_end - r) * i / max(1, len(pts) - 1)
        rings.append([bm.verts.new(G(p + a * (rr * math.cos(2 * math.pi * k / n)) + b * (rr * math.sin(2 * math.pi * k / n)))) for k in range(n)])
    for r0, r1 in zip(rings, rings[1:]):
        for k in range(n):
            bm.faces.new((r0[k], r0[(k + 1) % n], r1[(k + 1) % n], r1[k]))
    bm.faces.new(rings[0])
    bm.faces.new(list(reversed(rings[-1])))
    add(node, mat, bm)


def lathe(node, mat, prof, n=24, at=(0, 0, 0)):
    """绕 x 轴（车轴）旋转的截面：[(半径, x)]，首尾接上成封闭的环。"""
    bm = bmesh.new()
    rings = []
    for k in range(n):
        t = 2 * math.pi * k / n
        rings.append([bm.verts.new(G((at[0] + x, at[1] + r * math.sin(t), at[2] + r * math.cos(t)))) for r, x in prof])
    m = len(prof)
    for k in range(n):
        r0, r1 = rings[k], rings[(k + 1) % n]
        for j in range(m):
            bm.faces.new((r0[j], r0[(j + 1) % m], r1[(j + 1) % m], r1[j]))
    add(node, mat, bm)


def disc(node, mat, r, t, at=(0, 0, 0), n=20, r_in=0.0):
    """绕 x 轴的圆盘（厚 t）；r_in > 0 是圆环。"""
    if r_in > 0:
        lathe(node, mat, [(r_in, -t / 2), (r, -t / 2), (r, t / 2), (r_in, t / 2)], n, at)
    else:
        tube(node, mat, [(at[0] - t / 2, at[1], at[2]), (at[0] + t / 2, at[1], at[2])], r, n)


def rbox(node, mat, c, size, r, rot_x=0.0, corner=3, taper=1.0):
    """圆角盒子：中心 c、尺寸 (x, y, z)、圆角 r；rot_x 绕 x 轴转（弧度，绕中心）；taper 顶面相对底面的缩放。"""
    sx, sy, sz = size[0] / 2, size[1] / 2, size[2] / 2
    r = min(r, sx, sy, sz)
    bm = bmesh.new()
    rings = []
    steps = [(-1, k) for k in range(corner + 1)] + [(1, corner - k) for k in range(corner + 1)]
    for sgn, k in steps:
        th = (math.pi / 2) * k / corner          # 0 在盒子的顶/底面，pi/2 在侧面
        inset = r * (1 - math.sin(th))
        y = sgn * (sy - r + r * math.cos(th))
        f = 1 + (taper - 1) * (y + sy) / (2 * sy)
        hx, hz = (sx - inset) * f, (sz - inset) * f
        rc = max(1e-4, r - inset)
        ring = []
        for qx, qz, a0 in ((1, 1, 0), (-1, 1, 90), (-1, -1, 180), (1, -1, 270)):
            for j in range(corner + 1):
                a = math.radians(a0 + 90 * j / corner)
                ring.append(((hx - rc) * qx + rc * math.cos(a), y, (hz - rc) * qz + rc * math.sin(a)))
        rings.append(ring)
    cr, sr = math.cos(rot_x), math.sin(rot_x)
    def place(p):
        x, y, z = p
        return G((c[0] + x, c[1] + y * cr - z * sr, c[2] + y * sr + z * cr))
    vr = [[bm.verts.new(place(p)) for p in ring] for ring in rings]
    n = len(vr[0])
    for r0, r1 in zip(vr, vr[1:]):
        for k in range(n):
            bm.faces.new((r0[k], r0[(k + 1) % n], r1[(k + 1) % n], r1[k]))
    bm.faces.new(vr[0])
    bm.faces.new(list(reversed(vr[-1])))
    add(node, mat, bm)


def ellipsoid(node, mat, c, rad, nu=16, nv=10, v0=0.0, v1=1.0, rot_x=0.0):
    """椭球（或它从上往下 v0..v1 的一段，封口）：中心 c，半径 (x, y, z)。"""
    bm = bmesh.new()
    cr, sr = math.cos(rot_x), math.sin(rot_x)
    rings = []
    for j in range(nv + 1):
        ph = math.pi * (v0 + (v1 - v0) * j / nv)
        ring = []
        for k in range(nu):
            th = 2 * math.pi * k / nu
            x, y, z = rad[0] * math.sin(ph) * math.cos(th), rad[1] * math.cos(ph), rad[2] * math.sin(ph) * math.sin(th)
            ring.append(bm.verts.new(G((c[0] + x, c[1] + y * cr - z * sr, c[2] + y * sr + z * cr))))
        rings.append(ring)
    for r0, r1 in zip(rings, rings[1:]):
        for k in range(nu):
            bm.faces.new((r0[k], r0[(k + 1) % nu], r1[(k + 1) % nu], r1[k]))
    bm.faces.new(rings[0])
    bm.faces.new(list(reversed(rings[-1])))
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    for f in [f for f in bm.faces if f.calc_area() < 1e-9]:
        bm.faces.remove(f)
    add(node, mat, bm)


X, Y, Z = (1, 0, 0), (0, 1, 0), (0, 0, 1)
SIDES = (1, -1)

# =====================================================================================================================
# 车身
# =====================================================================================================================
B = 'body'

# ---- 前围板（护腿板）：从脚踏板前头往上到车头，弧面朝前鼓 ----
def shield_station(t):
    # t 0（脚下）..1（车头下沿）：中线在侧面里的位置，法向朝前上
    z = 0.26 + 0.27 * t - 0.05 * t * t
    y = 0.27 + 0.72 * t
    w = 0.2 + 0.035 * math.sin(math.pi * min(1, t * 1.15)) - 0.03 * t
    d = 0.075 - 0.02 * t
    tz, ty = 0.27 - 0.1 * t, 0.72
    l = math.hypot(tz, ty)
    nrm = (0, -tz / l, ty / l)      # 垂直于走向、朝前
    return ((0, y, z), X, nrm, w, d, 3.2)
loft(B, 'paint', [shield_station(k / 9) for k in range(10)], n=20)
# 围板里侧（朝骑手）的黑色内衬和挂钩、钥匙孔、充电口
loft(B, 'plastic', [((0, 0.36 + 0.5 * t, 0.262 + 0.2 * t - 0.03 * t * t), X, (0, -0.33, 0.94), 0.15 - 0.02 * t, 0.012, 4) for t in (0, 0.25, 0.5, 0.75, 1)], n=12)
tube(B, 'plastic', [(0, 0.72, 0.3), (0, 0.7, 0.262), (0, 0.735, 0.25), (0, 0.76, 0.262)], 0.007, 6)
tube(B, 'chrome', [(0.085, 0.86, 0.39), (0.085, 0.855, 0.375)], 0.014, 10)
tube(B, 'dark', [(-0.09, 0.56, 0.3), (-0.09, 0.555, 0.286)], 0.02, 10)

# ---- 车头罩：包着大灯和车把中段 ----
head = []
for k in range(9):
    t = k / 8
    z = 0.3 + 0.33 * t
    w = 0.2 * math.sin(math.pi * (0.2 + 0.62 * t)) ** 0.6 + 0.03
    h = 0.085 * math.sin(math.pi * (0.12 + 0.76 * t)) ** 0.7 + 0.012
    y = 1.085 - 0.03 * t * t + 0.012 * math.sin(math.pi * t)
    head.append(((0, y, z), X, Y, w, h, 2.6))
loft(B, 'paint', head, n=20)
# 大灯：罩前端的透镜和灯下的日行灯条
ellipsoid(B, 'lamp', (0, 1.062, 0.598), (0.105, 0.05, 0.04), 16, 8)
ellipsoid(B, 'chrome', (0, 1.062, 0.59), (0.118, 0.06, 0.035), 16, 6)
rbox(B, 'drl', (0, 1.004, 0.585), (0.15, 0.014, 0.02), 0.006, corner=2)
# 仪表：罩顶朝骑手斜着的屏
rbox(B, 'plastic', (0, 1.168, 0.4), (0.17, 0.03, 0.115), 0.012, rot_x=-0.35, corner=2)
rbox(B, 'screen', (0, 1.181, 0.396), (0.125, 0.008, 0.075), 0.003, rot_x=-0.35, corner=2)
# 前转向灯：罩两边
for s in SIDES:
    ellipsoid(B, 'amber', (s * 0.2, 1.065, 0.535), (0.03, 0.022, 0.045), 10, 6)

# ---- 车把：横管、把套、刹车把和刹车线、短杆圆镜 ----
bar = [(-0.335, 1.168, 0.362), (-0.2, 1.172, 0.384), (-0.08, 1.16, 0.4), (0.08, 1.16, 0.4), (0.2, 1.172, 0.384), (0.335, 1.168, 0.362)]
tube(B, 'metal', bar, 0.0115, 8)
tube(B, 'metal', [(0, 1.16, 0.4), (0, 1.05, 0.43)], 0.016, 8)
for s in SIDES:
    # 把套（中段鼓一点）和两头的挡圈
    lathe_pts = [(s * 0.255, 1.171, 0.375), (s * 0.3, 1.169, 0.368), (s * 0.345, 1.167, 0.36)]
    tube(B, 'rubber', lathe_pts, 0.0195, 10)
    tube(B, 'rubber', [(s * 0.25, 1.171, 0.376), (s * 0.258, 1.171, 0.375)], 0.024, 10)
    tube(B, 'metal', [(s * 0.345, 1.167, 0.36), (s * 0.352, 1.167, 0.359)], 0.021, 10)
    # 刹车把座、刹车把
    rbox(B, 'plastic', (s * 0.215, 1.176, 0.4), (0.045, 0.03, 0.04), 0.008, corner=2)
    tube(B, 'metal', [(s * 0.225, 1.176, 0.425), (s * 0.29, 1.172, 0.432), (s * 0.355, 1.166, 0.418)], 0.0055, 6, r_end=0.0045)
    tube(B, 'metal', [(s * 0.355, 1.166, 0.418), (s * 0.362, 1.166, 0.416)], 0.008, 6)
    # 刹车线：从把座绕到车头罩下面
    tube(B, 'plastic', [(s * 0.2, 1.178, 0.42), (s * 0.17, 1.2, 0.5), (s * 0.12, 1.14, 0.575), (s * 0.08, 1.0, 0.57), (s * 0.07, 0.9, 0.53)], 0.0038, 5)
    # 后视镜：短杆、圆镜壳、镜片
    tube(B, 'plastic', [(s * 0.235, 1.18, 0.39), (s * 0.25, 1.25, 0.385), (s * 0.3, 1.32, 0.372)], 0.0065, 6)
    # 镜壳是一只朝后开口的浅碗（背面鼓、口沿平），镜片是嵌在口沿里的一片，比口沿小一圈、朝后（-z，对着骑手）。
    # 原来镜片比壳在那个截面上还大，从前面看是黑壳外套一圈亮环（像靶子），从侧面看镜片伸出壳外。
    mc = (s * 0.31, 1.345)
    loft(B, 'plastic', [((mc[0], mc[1], z), X, Y, a, b, 2.3) for z, a, b in ((0.388, 0.02, 0.018), (0.384, 0.04, 0.035), (0.376, 0.054, 0.048), (0.366, 0.058, 0.052), (0.36, 0.058, 0.052))], n=16)
    loft(B, 'chrome', [((mc[0], mc[1], z), X, Y, 0.051, 0.045, 2.3) for z in (0.3608, 0.3588)], n=16)

# ---- 脚踏板：车漆的裙边、黑色下护板、带防滑条的胶垫 ----
loft(B, 'paint', [((0, 0.272, z), X, Y, w, 0.058, 5) for z, w in ((-0.2, 0.17), (-0.1, 0.182), (0.1, 0.185), (0.24, 0.18), (0.31, 0.15))], n=16)
loft(B, 'plastic', [((0, 0.212, z), X, Y, w, 0.03, 4) for z, w in ((-0.24, 0.13), (0.0, 0.15), (0.26, 0.13))], n=12)
rbox(B, 'mat', (0, 0.328, 0.03), (0.29, 0.012, 0.44), 0.005, corner=2)
for k in range(7):
    rbox(B, 'mat', (0, 0.336, -0.15 + 0.06 * k), (0.25, 0.008, 0.016), 0.003, corner=1)
for s in SIDES:
    rbox(B, 'plastic', (s * 0.181, 0.262, 0.03), (0.012, 0.03, 0.4), 0.004, corner=1)

# ---- 坐垫下的车身：前头直立接脚踏板，往后收成翘起的尾 ----
rear = [
    (-0.085, 0.31, 0.6, 0.13), (-0.12, 0.3, 0.71, 0.168), (-0.22, 0.31, 0.77, 0.184), (-0.38, 0.36, 0.782, 0.19),
    (-0.52, 0.43, 0.78, 0.182), (-0.64, 0.5, 0.772, 0.16), (-0.73, 0.6, 0.762, 0.125), (-0.79, 0.68, 0.752, 0.085), (-0.815, 0.715, 0.747, 0.05),
]
loft(B, 'paint', [((0, (lo + hi) / 2, z), X, Y, w, (hi - lo) / 2, 3.4) for z, lo, hi, w in rear], n=20)
# 两侧的黑色装饰条和后脚踏
for s in SIDES:
    tube(B, 'metal', [(s * 0.15, 0.37, -0.31), (s * 0.235, 0.365, -0.33)], 0.011, 8)
    tube(B, 'rubber', [(s * 0.19, 0.366, -0.32), (s * 0.24, 0.365, -0.331)], 0.015, 8)

# ---- 坐垫：前低后高的一整条，前头收窄 ----
seat = [(-0.095, 0.79, 0.07, 0.02), (-0.14, 0.8, 0.115, 0.048), (-0.26, 0.803, 0.15, 0.054), (-0.42, 0.806, 0.158, 0.055), (-0.5, 0.816, 0.156, 0.058),
        (-0.62, 0.822, 0.148, 0.056), (-0.72, 0.822, 0.125, 0.046), (-0.765, 0.818, 0.085, 0.026)]
loft(B, 'seat', [((0, y, z), X, Y, w, h, 3) for z, y, w, h in seat], n=18)
# 坐垫边上一圈缝线似的压边

# ---- 后挡泥板：贴着后轮上方往后下去，尾上挂牌照和泥挡 ----
def arc(cz, cy, r, a0, a1, n):
    return [(cz + r * math.cos(math.radians(a0 + (a1 - a0) * k / n)), cy + r * math.sin(math.radians(a0 + (a1 - a0) * k / n)), math.radians(a0 + (a1 - a0) * k / n)) for k in range(n + 1)]
loft(B, 'plastic', [((0, y, z), X, (0, math.sin(a), math.cos(a)), 0.07 - 0.012 * abs(k - 5) / 5, 0.011, 3) for k, (z, y, a) in enumerate(arc(-AXLE_Z, WHEEL_R, 0.262, 62, 172, 10))], n=10)
# 牌照板和牌照、尾反光片、泥挡
rbox(B, 'plastic', (0, 0.5, -0.862), (0.17, 0.125, 0.012), 0.004, rot_x=0.2, corner=1)
rbox(B, 'plate', (0, 0.502, -0.87), (0.15, 0.1, 0.004), 0.001, rot_x=0.2, corner=1)
rbox(B, 'reflect', (0, 0.415, -0.868), (0.07, 0.024, 0.01), 0.003, rot_x=0.1, corner=1)
rbox(B, 'rubber', (0, 0.3, -0.872), (0.13, 0.13, 0.006), 0.002, rot_x=-0.08, corner=1)

# ---- 尾灯：尾巴上横着的一条，两头是转向灯 ----
ellipsoid(B, 'tail', (0, 0.722, -0.8), (0.09, 0.03, 0.03), 14, 6)
for s in SIDES:
    ellipsoid(B, 'amber', (s * 0.115, 0.72, -0.785), (0.034, 0.024, 0.03), 10, 6)

# ---- 后减震：两根带弹簧的筒，从轮轴到坐垫下 ----
for s in SIDES:
    lo, hi = Vector((s * 0.125, 0.25, -0.6)), Vector((s * 0.15, 0.6, -0.5))
    d = (hi - lo)
    tube(B, 'chrome', [lo + d * 0.1, lo + d * 0.95], 0.008, 8)
    tube(B, 'dark', [lo + d * 0.02, lo + d * 0.36], 0.018, 10)
    tube(B, 'dark', [lo + d * 0.92, lo + d * 1.0], 0.02, 10)
    tube(B, 'metal', [lo - Vector((s * 0.02, 0, 0)), lo + Vector((s * 0.02, 0, 0))], 0.014, 8)
    # 弹簧：绕着筒的螺旋
    dn = d.normalized()
    a = dn.cross(Vector((1, 0, 0))).normalized()
    b = dn.cross(a).normalized()
    coil = []
    turns, seg = 7, 10
    for k in range(turns * seg + 1):
        t = k / (turns * seg)
        p = lo + d * (0.38 + 0.52 * t)
        ang = 2 * math.pi * turns * t
        coil.append(p + a * (0.023 * math.cos(ang)) + b * (0.023 * math.sin(ang)))
    tube(B, 'spring', coil, 0.0045, 4)
    # 后平叉
    tube(B, 'dark', [(s * 0.105, 0.25, -0.6), (s * 0.1, 0.27, -0.4), (s * 0.085, 0.3, -0.2)], 0.017, 6)

# ---- 后货架：一圈管子、两根横档、托板，前后各两根撑到车身上 ----
RY = RACK[0] - 0.014
loop = [(0.135, RY, -0.6), (0.14, RY, -0.85), (0.11, RY, -0.905), (0, RY, -0.915), (-0.11, RY, -0.905), (-0.14, RY, -0.85), (-0.135, RY, -0.6)]
tube(B, 'dark', loop, 0.0095, 8)
for z in (-0.66, -0.78, -0.88):
    tube(B, 'dark', [(-0.138, RY, z), (0.138, RY, z)], 0.008, 6)
rbox(B, 'plastic', (0, RACK[0] - 0.005, -0.755), (0.25, 0.01, 0.29), 0.004, corner=1)
# 靠背垫（和中档的一样高、一样靠后；带外卖箱时在箱子里面，看不见）
for s in SIDES:
    tube(B, 'dark', [(s * 0.1, RY, -0.86), (s * 0.1, 1.04, -0.885)], 0.0085, 6)
rbox(B, 'seat', (0, 1.06, -0.883), (0.26, 0.125, 0.05), 0.018, corner=2)
for s in SIDES:
    tube(B, 'dark', [(s * 0.135, RY, -0.6), (s * 0.132, 0.85, -0.585), (s * 0.12, 0.78, -0.56)], 0.0095, 8)
    tube(B, 'dark', [(s * 0.14, RY, -0.85), (s * 0.132, 0.8, -0.78), (s * 0.115, 0.71, -0.72)], 0.0095, 8)
    tube(B, 'dark', [(s * 0.132, 0.8, -0.78), (s * 0.133, 0.86, -0.64)], 0.007, 6)

# =====================================================================================================================
# 前叉下段和前挡泥板（跟前轮转向；原点在前轮轮心）
# =====================================================================================================================
S = 'steer'
for s in SIDES:
    lo, hi = Vector((s * 0.078, 0.0, 0.0)), Vector((s * 0.066, 0.4, -0.115))
    d = hi - lo
    tube(S, 'dark', [lo - d * 0.04, lo + d * 0.5], 0.021, 10)
    tube(S, 'dark', [lo + d * 0.5, lo + d * 0.53], 0.024, 10)
    tube(S, 'chrome', [lo + d * 0.5, hi], 0.015, 8)
    tube(S, 'metal', [(s * 0.05, 0, 0), (s * 0.1, 0, 0)], 0.012, 8)
    # 叉腿到挡泥板的支杆
    tube(S, 'metal', [lo + d * 0.3, (s * 0.062, 0.262, 0.07)], 0.005, 5)
# 挡泥板：盖着前轮上半圈，前头翘出一点
loft(S, 'paint', [((0, y, z), X, (0, math.sin(a), math.cos(a)), 0.066 - 0.016 * abs(k - 5) / 6, 0.012, 3) for k, (z, y, a) in enumerate(arc(0, 0, 0.263, 18, 150, 12))], n=12)
# 前碟刹：左边的卡钳（碟在轮子上）
rbox(S, 'dark', (0.062, -0.075, -0.06), (0.03, 0.06, 0.045), 0.008, corner=1)

# =====================================================================================================================
# 轮子（轮心在原点，轴沿 x）
# =====================================================================================================================
def tyre(node, w):
    R, h, rr = WHEEL_R, w / 2, WHEEL_R * 0.7
    wall = R - rr
    side = [(rr, 0.72), (rr + wall * 0.25, 0.96), (rr + wall * 0.55, 1.0), (R - wall * 0.2, 0.88), (R - 0.004, 0.66)]
    prof = [(r, -k * h) for r, k in side] + [(R, -0.5 * h)]
    for x in (-0.3 * h, 0.0, 0.3 * h):                          # 三道花纹沟
        prof += [(R, x - 0.006), (R - 0.006, x - 0.003), (R - 0.006, x + 0.003), (R, x + 0.006)]
    prof += [(R, 0.5 * h)] + [(r, k * h) for r, k in reversed(side)]
    prof += [(rr - 0.004, 0.6 * h), (rr - 0.004, -0.6 * h)]      # 内圈封上
    lathe(node, 'rubber', prof, 32)
    # 胎肩的横沟：一圈小块
    for k in range(24):
        a = 2 * math.pi * (k + 0.5) / 24
        for s in SIDES:
            c = (s * h * 0.8, (R - 0.011) * math.sin(a), (R - 0.011) * math.cos(a))
            loft(node, 'rubber', [((c[0] - s * 0.012, c[1], c[2]), (0, math.cos(a), -math.sin(a)), (0, math.sin(a), math.cos(a)), 0.011, 0.012, 4),
                                  ((c[0] + s * 0.01, c[1] - 0.004 * math.sin(a), c[2] - 0.004 * math.cos(a)), (0, math.cos(a), -math.sin(a)), (0, math.sin(a), math.cos(a)), 0.011, 0.009, 4)], n=4)

def rim(node, w, spokes=True):
    R, h, rr = WHEEL_R, w / 2, WHEEL_R * 0.7
    lathe(node, 'rim', [(rr + 0.004, -h * 0.74), (rr + 0.004, h * 0.74), (rr - 0.012, h * 0.7), (rr - 0.02, h * 0.45), (rr - 0.02, -h * 0.45), (rr - 0.012, -h * 0.7)], 28)
    if spokes:
        for k in range(5):
            a = 2 * math.pi * k / 5
            u, v = (0, math.cos(a), -math.sin(a)), X
            loft(node, 'rim', [((0, r * math.sin(a), r * math.cos(a)), u, v, wd, 0.02 + 0.012 * (1 - t), 3.5) for t, r, wd in ((0, 0.04, 0.03), (0.5, 0.09, 0.02), (1, rr - 0.012, 0.016))], n=8)

W = 'wheelf'
tyre(W, 0.1)
rim(W, 0.1)
tube(W, 'metal', [(-0.05, 0, 0), (0.05, 0, 0)], 0.036, 12)
disc(W, 'disc', 0.092, 0.004, (0.052, 0, 0), 20, r_in=0.045)
W = 'wheelr'
tyre(W, 0.105)
rim(W, 0.105, spokes=False)
# 轮毂电机：两面鼓出来的壳，中间一圈散热筋
lathe(W, 'metal', [(0.03, -0.075), (0.085, -0.07), (0.118, -0.045), (0.125, 0.0), (0.118, 0.045), (0.085, 0.07), (0.03, 0.075)], 24)
lathe(W, 'rim', [(0.118, -0.03), (0.15, -0.02), (0.15, 0.02), (0.118, 0.03)], 24)
for k in range(12):
    a = 2 * math.pi * k / 12
    for s in SIDES:
        tube(W, 'dark', [(s * 0.072, 0.045 * math.sin(a), 0.045 * math.cos(a)), (s * 0.058, 0.105 * math.sin(a), 0.105 * math.cos(a))], 0.004, 4)
tube(W, 'dark', [(-0.085, 0, 0), (0.085, 0, 0)], 0.016, 8)

# =====================================================================================================================
# 外卖箱（底面中心在原点，背面朝 -z）：45 x 40 x 45 cm 的软保温箱
# =====================================================================================================================
K = 'box'
BW, BH, BD = 0.46, 0.385, 0.45
rbox(K, 'paint', (0, 0.012 + (BH - 0.07) / 2, 0), (BW, BH - 0.07, BD), 0.022, corner=3)
# 盖子：比箱身大一圈，盖缝是一道黑色的拉链边
rbox(K, 'strap', (0, BH - 0.06, 0), (BW - 0.006, 0.014, BD - 0.006), 0.004, corner=2)
rbox(K, 'paint', (0, BH - 0.018, 0), (BW + 0.014, 0.07, BD + 0.014), 0.024, corner=3)
# 四条竖棱的包边
for sx in SIDES:
    for sz in SIDES:
        tube(K, 'strap', [(sx * (BW / 2 - 0.012), 0.03, sz * (BD / 2 - 0.012)), (sx * (BW / 2 - 0.012), BH - 0.07, sz * (BD / 2 - 0.012))], 0.0085, 6)
# 拉链头、盖子前后的搭扣
rbox(K, 'buckle', (BW / 2 - 0.06, BH - 0.06, -BD / 2 - 0.004), (0.03, 0.016, 0.01), 0.003, corner=1)
for sx in (-0.11, 0.11):
    rbox(K, 'buckle', (sx, BH - 0.075, -BD / 2 - 0.007), (0.042, 0.05, 0.014), 0.004, corner=1)
    rbox(K, 'strap', (sx, BH - 0.03, -BD / 2 - 0.009), (0.03, 0.06, 0.005), 0.002, corner=1)
# 反光条：围着箱脚一圈，背面再一条
for z, w, d in ((-BD / 2 - 0.002, BW - 0.06, 0.005), (BD / 2 + 0.002, BW - 0.06, 0.005)):
    rbox(K, 'strip', (0, 0.075, z), (w, 0.04, d), 0.002, corner=1)
for sx in SIDES:
    rbox(K, 'strip', (sx * (BW / 2 + 0.002), 0.075, 0), (0.005, 0.04, BD - 0.06), 0.002, corner=1)
# 顶上的提手
tube(K, 'strap', [(-0.09, BH + 0.016, 0), (-0.07, BH + 0.034, 0), (0.07, BH + 0.034, 0), (0.09, BH + 0.016, 0)], 0.008, 6)
# 固定带：两条从底下兜上来、勒过盖子
for sx in (-0.15, 0.15):
    pts = [(sx, -0.004, BD / 2 + 0.006), (sx, BH - 0.07, BD / 2 + 0.008), (sx, BH + 0.02, BD / 2 - 0.02), (sx, BH + 0.021, -BD / 2 + 0.02), (sx, BH - 0.07, -BD / 2 - 0.008), (sx, -0.004, -BD / 2 - 0.006)]
    for p, q in zip(pts, pts[1:]):
        mid = [(p[i] + q[i]) / 2 for i in range(3)]
        ln = math.dist(p, q)
        ang = math.atan2(q[1] - p[1], q[2] - p[2])
        rbox(K, 'strap', mid, (0.028, 0.005, ln + 0.004), 0.002, rot_x=ang, corner=1)
    rbox(K, 'buckle', (sx, BH * 0.5, BD / 2 + 0.01), (0.036, 0.03, 0.008), 0.002, corner=1)
# 箱底的硬托盘
rbox(K, 'strap', (0, 0.008, 0), (BW - 0.03, 0.016, BD - 0.03), 0.005, corner=1)

# 外卖箱的托架：没有货架托板的车型上，垫在箱底、两根撑杆斜下去撑到车尾
M = 'boxmount'
rbox(M, 'dark', (0, -0.008, 0), (0.3, 0.012, 0.34), 0.004, corner=1)
for s in SIDES:
    tube(M, 'dark', [(s * 0.13, -0.012, 0.15), (s * 0.13, -0.012, -0.16)], 0.009, 6)
    tube(M, 'dark', [(s * 0.13, -0.012, -0.1), (s * 0.12, -0.11, 0.02), (s * 0.11, -0.2, 0.12)], 0.009, 6)
    tube(M, 'dark', [(s * 0.13, -0.012, 0.14), (s * 0.12, -0.09, 0.2)], 0.009, 6)

# =====================================================================================================================
# 头盔（头心在原点，脸朝 +z）：电动车半盔，短帽檐、透明护目镜、耳侧的带子
# =====================================================================================================================
H = 'helmet'
ellipsoid(H, 'paint', (0, 0.035, -0.008), (0.118, 0.118, 0.135), 20, 9, 0.0, 0.6, rot_x=-0.14)
ellipsoid(H, 'foam', (0, 0.03, -0.008), (0.108, 0.108, 0.125), 14, 5, 0.0, 0.62, rot_x=-0.14)
# 盔沿一圈黑色包边
rim_pts = []
for k in range(21):
    a = 2 * math.pi * k / 20
    rim_pts.append((0.113 * math.cos(a), 0.0 + 0.02 * math.sin(a), -0.008 + 0.13 * math.sin(a)))
tube(H, 'strap', rim_pts, 0.006, 5)
# 帽檐和护目镜
rbox(H, 'strap', (0, 0.03, 0.128), (0.15, 0.008, 0.05), 0.003, rot_x=0.18, corner=1)
ellipsoid(H, 'visor', (0, 0.04, 0.082), (0.1, 0.034, 0.062), 14, 6, 0.0, 1.0, rot_x=0.25)   # 护目镜掀在额头上，不挡眼睛
# 下巴带：两边从耳侧下去
for s in SIDES:
    tube(H, 'strap', [(s * 0.105, -0.005, 0.0), (s * 0.096, -0.08, 0.02), (s * 0.06, -0.125, 0.045), (0, -0.14, 0.055)], 0.0045, 4)

# =====================================================================================================================
# 导出
# =====================================================================================================================
def material(name):
    m = bpy.data.materials.new(name)
    m.diffuse_color = (*COLORS[name], 1)
    m.use_nodes = True
    b = m.node_tree.nodes.get('Principled BSDF')
    if b:
        b.inputs['Base Color'].default_value = (*COLORS[name], 1)
    return m
MAT = {}
count = {}
box3 = {}
for (node, mat), bm in ACC.items():
    bmesh.ops.triangulate(bm, faces=bm.faces)
    me = bpy.data.meshes.new(f'{node}__{mat}')
    bm.to_mesh(me)
    bm.free()
    MAT.setdefault(mat, material(mat))
    me.materials.append(MAT[mat])
    o = bpy.data.objects.new(f'{node}__{mat}', me)
    bpy.context.collection.objects.link(o)
    count[node] = count.get(node, 0) + len(me.polygons)
    for v in me.vertices:
        g = (v.co.x, v.co.z, -v.co.y)
        lo, hi = box3.setdefault(node, ([9, 9, 9], [-9, -9, -9]))
        for i in range(3):
            lo[i] = min(lo[i], g[i]); hi[i] = max(hi[i], g[i])
out = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'public', 'models', 'ebike.glb'))
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_yup=True, export_apply=False,
                          export_normals=False, export_tangents=False, export_texcoords=False,
                          export_materials='EXPORT', export_extras=False, export_cameras=False, export_lights=False)
print('EBIKE triangles ' + ' '.join(f'{k} {v}' for k, v in count.items()) + f' | scooter {count["body"] + count["steer"] + count["wheelf"] + count["wheelr"]} + box {count["box"]} = {count["body"] + count["steer"] + count["wheelf"] + count["wheelr"] + count["box"]} | size {os.path.getsize(out)} B')
for k, (lo, hi) in box3.items():
    print(f'EBIKE {k} x {lo[0]:.3f}..{hi[0]:.3f} y {lo[1]:.3f}..{hi[1]:.3f} z {lo[2]:.3f}..{hi[2]:.3f}')
print(f'EBIKE hard points: wheel r {WHEEL_R} at z ±{AXLE_Z}; bars {BAR}; floor {FLOOR_Y}; seat {SEAT_Y}; rack top {RACK[0]} at z {RACK[1]}')
