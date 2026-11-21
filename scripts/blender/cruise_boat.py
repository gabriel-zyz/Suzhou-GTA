# 护城河画舫（ISSUES B187）：单层、低矮（水面以上约 3.3 m），用 Blender 后台生成并导出 glb。
#   blender -b -P scripts/blender/cruise_boat.py   -> public/models/cruise.glb
# 船长沿 +X，Z 朝上，原点在船中、水线上。材质按名字分：hull deck post dado roof ridge lantern rail
# 是普通颜色；strip（屋檐灯带）、glass（窗）、blue（船舷灯带）由游戏在夜里点亮（src/world/cruise.ts）。
import bpy, bmesh, math, os

bpy.ops.wm.read_factory_settings(use_empty=True)
MATS = {}
def mat(name, rgb):
    if name not in MATS:
        m = bpy.data.materials.new(name)
        m.diffuse_color = (*rgb, 1)
        m.use_nodes = True
        b = m.node_tree.nodes.get('Principled BSDF')
        if b:
            b.inputs['Base Color'].default_value = (*rgb, 1)
            b.inputs['Roughness'].default_value = 0.85
        MATS[name] = m
    return MATS[name]
C = {
    'hull': (0.20, 0.06, 0.04), 'deck': (0.35, 0.24, 0.15), 'post': (0.33, 0.05, 0.03), 'dado': (0.62, 0.58, 0.50),
    'roof': (0.13, 0.14, 0.15), 'ridge': (0.09, 0.09, 0.10), 'lantern': (0.75, 0.08, 0.05), 'rail': (0.30, 0.07, 0.04),
    'strip': (0.35, 0.27, 0.20), 'glass': (0.05, 0.07, 0.08), 'blue': (0.06, 0.08, 0.12),
}
def obj_from(bm, name, m):
    me = bpy.data.meshes.new(name)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(o)
    me.materials.append(mat(m, C[m]))
    return o
def box(name, m, sx, sy, sz, x, y, z, rot=(0, 0, 0)):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    for v in bm.verts: v.co.x *= sx; v.co.y *= sy; v.co.z *= sz
    o = obj_from(bm, name, m)
    o.location = (x, y, z); o.rotation_euler = rot
    return o
def cyl(name, m, r, h, x, y, z, seg=10):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r, radius2=r, depth=h)
    o = obj_from(bm, name, m); o.location = (x, y, z); return o

L, B = 14.0, 3.7           # 船长、船宽
# ---- 船身：沿长度放样，两头收窄、上翘 ----
N = 28
def half_beam(t): return (B / 2) * (1 - abs(t) ** 2.6) ** 0.55 + 0.12
def sheer(t): return 0.55 + 0.55 * abs(t) ** 2.4
bm = bmesh.new()
rows = []
for i in range(N + 1):
    t = -1 + 2 * i / N
    x, b, d = t * L / 2, half_beam(t), sheer(t)
    prof = [(-b, d), (-b * 0.96, d * 0.35), (-b * 0.62, -0.38), (0, -0.5), (b * 0.62, -0.38), (b * 0.96, d * 0.35), (b, d)]
    rows.append([bm.verts.new((x, y, z)) for y, z in prof])
for i in range(N):
    for j in range(6): bm.faces.new((rows[i][j], rows[i + 1][j], rows[i + 1][j + 1], rows[i][j + 1]))
for r in (rows[0], rows[-1]): bm.faces.new(r)
obj_from(bm, 'hull', 'hull')
# 甲板
bm = bmesh.new()
dk = []
for i in range(N + 1):
    t = -1 + 2 * i / N
    b, d = half_beam(t) - 0.05, sheer(t) - 0.04
    dk.append((bm.verts.new((t * L / 2, -b, d)), bm.verts.new((t * L / 2, b, d))))
for i in range(N): bm.faces.new((dk[i][0], dk[i + 1][0], dk[i + 1][1], dk[i][1]))
obj_from(bm, 'deck', 'deck')
# 船舷灯带和护舷木
for s in (1, -1):
    bm = bmesh.new(); pts = []
    for i in range(3, N - 2):
        t = -1 + 2 * i / N
        y, z = s * (half_beam(t) + 0.02), sheer(t) - 0.16
        pts.append((bm.verts.new((t * L / 2, y, z)), bm.verts.new((t * L / 2, y, z + 0.07))))
    for i in range(len(pts) - 1): bm.faces.new((pts[i][0], pts[i + 1][0], pts[i + 1][1], pts[i][1]))
    obj_from(bm, 'blue', 'blue')

# ---- 船舱：柱子、裙板、花格窗 ----
Z0 = 0.58                 # 舱里甲板的高度
CL, CB, CH = 8.4, 2.9, 1.95
BAYS = 7
for i in range(BAYS + 1):
    x = -CL / 2 + CL * i / BAYS
    for s in (1, -1): cyl('post', 'post', 0.075, CH, x, s * CB / 2, Z0 + CH / 2)
for i in range(BAYS):
    x = -CL / 2 + CL * (i + 0.5) / BAYS
    w = CL / BAYS - 0.15
    for s in (1, -1):
        y = s * CB / 2
        box('dado', 'dado', w, 0.05, 0.62, x, y, Z0 + 0.31)
        box('glass', 'glass', w, 0.03, 0.95, x, y, Z0 + 0.62 + 0.475)
        # 花格：两横三竖
        for k in (0.33, 0.66): box('lattice', 'post', w, 0.045, 0.03, x, y, Z0 + 0.62 + 0.95 * k)
        for k in (0.25, 0.5, 0.75): box('lattice', 'post', 0.03, 0.045, 0.95, x - w / 2 + w * k, y, Z0 + 0.62 + 0.475)
        box('lintel', 'post', w, 0.06, 0.22, x, y, Z0 + CH - 0.21)
        # 檐下的红灯笼
        if i % 2 == 0: cyl('lantern', 'lantern', 0.11, 0.26, x, s * (CB / 2 + 0.38), Z0 + CH - 0.28, 8)
for e in (1, -1):      # 两头的门框
    box('endbeam', 'post', 0.08, CB, 0.22, e * CL / 2, 0, Z0 + CH - 0.21)
    for s in (1, -1): box('endpanel', 'dado', 0.05, CB / 2 - 0.5, CH - 0.3, e * CL / 2, s * (CB / 4 + 0.25), Z0 + (CH - 0.3) / 2)

# ---- 屋顶：歇山式的曲面，檐口下垂、四角起翘 ----
RL, RB = CL / 2 + 0.75, CB / 2 + 0.62
EAVE, RIDGE = Z0 + CH + 0.02, Z0 + CH + 0.72
def roof_z(u, v):
    a = abs(v)
    z = RIDGE - (RIDGE - EAVE) * a ** 1.35          # 凹曲的坡
    z += 0.34 * (abs(u) ** 5) * (a ** 2.2)          # 翘角
    return z
NU, NV = 24, 12
bm = bmesh.new(); grid = []
for i in range(NU + 1):
    u = -1 + 2 * i / NU; row = []
    for j in range(NV + 1):
        v = -1 + 2 * j / NV
        xs = RL * (u * (1 - 0.10 * (1 - abs(v)) ** 2))     # 屋脊比檐口短一点
        row.append(bm.verts.new((xs, v * RB, roof_z(u, v))))
    grid.append(row)
for i in range(NU):
    for j in range(NV): bm.faces.new((grid[i][j], grid[i + 1][j], grid[i + 1][j + 1], grid[i][j + 1]))
roof = obj_from(bm, 'roof', 'roof')
sol = roof.modifiers.new('s', 'SOLIDIFY'); sol.thickness = 0.09; sol.offset = -1
# 正脊和两头的脊饰
box('ridge', 'ridge', RL * 1.72, 0.16, 0.2, 0, 0, RIDGE + 0.1)
for e in (1, -1):
    box('ridge_end', 'ridge', 0.5, 0.14, 0.14, e * (RL * 0.86 + 0.16), 0, RIDGE + 0.3, (0, -e * 0.7, 0))
# 屋檐灯带：沿四条檐口和屋脊
def strip_along(pts, name='strip'):
    bm = bmesh.new(); vs = []
    for (x, y, z) in pts: vs.append((bm.verts.new((x, y, z - 0.02)), bm.verts.new((x, y, z + 0.05))))
    for i in range(len(vs) - 1): bm.faces.new((vs[i][0], vs[i + 1][0], vs[i + 1][1], vs[i][1]))
    obj_from(bm, name, 'strip')
for s in (1, -1):
    strip_along([(RL * u, s * (RB + 0.02), roof_z(u, 1)) for u in [-1 + 2 * i / NU for i in range(NU + 1)]])
    strip_along([(s * (RL + 0.02), RB * v, roof_z(1, v)) for v in [-1 + 2 * j / NV for j in range(NV + 1)]])
strip_along([(x, 0.09, RIDGE + 0.2) for x in (-RL * 0.86, RL * 0.86)])
strip_along([(x, -0.09, RIDGE + 0.2) for x in (-RL * 0.86, RL * 0.86)])

# ---- 船头船尾的栏杆 ----
for e in (1, -1):
    for i in range(5):
        t = e * (0.66 + 0.07 * i)
        for s in (1, -1):
            cyl('railpost', 'rail', 0.035, 0.75, t * L / 2, s * (half_beam(t) - 0.12), sheer(t) + 0.36, 6)
    for s in (1, -1):
        for h in (0.4, 0.72):
            bm = bmesh.new(); vs = []
            for i in range(5):
                t = e * (0.66 + 0.07 * i)
                x, y, z = t * L / 2, s * (half_beam(t) - 0.12), sheer(t) + h
                vs.append((bm.verts.new((x, y, z)), bm.verts.new((x, y, z + 0.05))))
            for i in range(4): bm.faces.new((vs[i][0], vs[i + 1][0], vs[i + 1][1], vs[i][1]))
            obj_from(bm, 'railbar', 'rail')

# ---- 合并同材质、导出 ----
bpy.ops.object.select_all(action='SELECT')
bpy.context.view_layer.objects.active = roof
bpy.ops.object.convert(target='MESH')
by = {}
for o in list(bpy.context.collection.objects): by.setdefault(o.data.materials[0].name, []).append(o)
for name, objs in by.items():
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1: bpy.ops.object.join()
    objs[0].name = name
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'public', 'models', 'cruise.glb')
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=os.path.normpath(out), export_format='GLB', export_apply=True, export_yup=True)
tris = sum(len(o.data.polygons) for o in bpy.context.collection.objects)
top = max((o.matrix_world @ v.co).z for o in bpy.context.collection.objects for v in o.data.vertices)
print(f'CRUISE faces {tris} top {top:.2f} m parts {sorted(by)}')
