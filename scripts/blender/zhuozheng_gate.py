# Blender in background: --python scripts/blender/zhuozheng_gate.py
# 拙政园 street gate and west ticket hall, Northeast Street panoramas 2017-05 (434, 1501; 462, 1515).
# u (along the street), w (into the garden), z (up), in game metres.
import math
import os
import random

import bpy

bpy.ops.wm.read_factory_settings(use_empty=True)
rng = random.Random(4341501)

palette = {
    'brick': (104, 99, 89), 'brick-light': (113, 107, 95),
    'brick-dark': (93, 90, 83), 'joint': (76, 73, 67),
    'stone': (146, 139, 126), 'base': (71, 70, 67),
    'timber': (55, 49, 44), 'door': (37, 36, 33),
    'door-edge': (54, 50, 44), 'iron': (98, 81, 56),
    'tile': (54, 56, 55), 'tile-high': (64, 66, 64),
    'tile-low': (43, 45, 45), 'ridge': (51, 52, 50),
    'plaster': (194, 190, 178), 'ticket-wood': (69, 49, 41),
    'ticket-rail': (55, 43, 38), 'window': (102, 115, 120),
}
parts = {}


def face(name, points):
    vertices, faces = parts.setdefault(name, ([], []))
    i = len(vertices)
    vertices.extend(points)
    faces.append(tuple(range(i, i + len(points))))


def box(name, x0, x1, y0, y1, z0, z1):
    p = [(x, y, z) for z in (z0, z1)
         for x, y in ((x0, y0), (x1, y0), (x1, y1), (x0, y1))]
    for indices in ((3, 2, 1, 0), (4, 5, 6, 7), (0, 1, 5, 4),
                    (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)):
        face(name, [p[i] for i in indices])


def clip(poly, axis, edge, sign):
    out = []
    for a, b in zip(poly, poly[1:] + poly[:1]):
        da, db = sign * (a[axis] - edge), sign * (b[axis] - edge)
        if da >= 0:
            out.append(a)
        if (da < 0) != (db < 0):
            t = da / (da - db)
            out.append(tuple(x + (y - x) * t for x, y in zip(a, b)))
    return out


def brickwork(u0, u1, z0, z1):
    pitch = 0.47
    for row in range(23):
        z = 0.43 + row * pitch / 2
        for col in range(-7, 8):
            x = (col + (row % 2) / 2) * pitch
            r = pitch / 2 - 0.009
            p = [(x - r, z), (x, z - r), (x + r, z), (x, z + r)]
            for axis, edge, sign in ((0, u0, 1), (0, u1, -1), (1, z0, 1), (1, z1, -1)):
                p = clip(p, axis, edge, sign)
            if len(p) >= 3:
                name = rng.choices(('brick', 'brick-light', 'brick-dark'), (7, 1, 2))[0]
                depth = -0.023 - rng.uniform(0, 0.005)
                face(name, [(u, depth, z) for u, z in p])


for x0, x1 in ((-3, -1.1), (1.1, 3)):
    box('brick', x0, x1, 0, 2.6, -0.03, 5.28)
    box('base', x0, x1, -0.065, 2.64, -0.03, 0.43)
box('brick', -1.1, 1.1, 0, 2.6, 3.0, 5.28)
box('joint', -3, 3, -0.014, 0, 3.27, 5.28)
for low, high in ((-3, -1.1), (1.1, 3)):
    box('joint', low, high, -0.014, 0, 0.43, 3.27)
    brickwork(low, high, 0.43, 3.27)
brickwork(-3, 3, 3.27, 5.28)

for x0, x1 in ((-1.42, -1.1), (1.1, 1.42)):
    box('stone', x0, x1, -0.087, 0.135, 0.0, 3.0)
    box('stone', x0, x1, 2.54, 2.66, 0.0, 3.0)
box('stone', -1.42, 1.42, -0.087, 0.135, 3.0, 3.27)
box('stone', -1.42, 1.42, 2.54, 2.66, 3.0, 3.27)
# Door leaves are folded against the jambs. The 2 m passage stays level and open.
for sign in (-1, 1):
    a, b = sorted((sign * 1.095, sign * 1.018))
    box('door', a, b, 0.28, 1.34, 0.07, 2.92)
    for w in (0.34, 0.60, 0.86, 1.12, 1.28):
        box('door-edge', a - 0.005, b + 0.005, w, w + 0.018, 0.12, 2.88)
    for z in (0.54, 1.55, 2.56):
        box('door-edge', a - 0.014, b + 0.014, 0.28, 1.34, z, z + 0.06)
    box('iron', a - 0.027, b + 0.027, 1.13, 1.19, 1.42, 1.51)

for x, y, z, h, name in ((3.03, 0.05, 5.02, 0.16, 'stone'),
                           (3.12, 0.15, 5.16, 0.12, 'brick-dark'),
                           (3.22, 0.23, 5.27, 0.15, 'timber')):
    box(name, -x, x, -y, 2.6 + y, z, z + h)

# Small dark double-pitched roof. The eaves rise farther at the corners than the ridge.
def roof_height(u, t):
    tip = min(1, abs(u) / 3.68) ** 5
    return 5.40 + 0.21 * t + 0.75 * t * t + tip * (0.33 - 0.16 * t)


for side in (-1, 1):
    def point(u, t, lift=0):
        return (u, 1.3 + side * 1.99 * (1 - t), roof_height(u, t) + lift)

    for i in range(18):
        u, v = -3.68 + i * 7.36 / 18, -3.68 + (i + 1) * 7.36 / 18
        for j in range(8):
            t, q = j / 8, (j + 1) / 8
            top = [point(u, t), point(v, t), point(v, q), point(u, q)]
            bottom = [point(u, t, -0.12), point(v, t, -0.12),
                      point(v, q, -0.12), point(u, q, -0.12)]
            face('tile-low', top[::-1] if side > 0 else top)
            face('timber', bottom if side > 0 else bottom[::-1])
            if j == 0:
                edge = [top[0], bottom[0], bottom[1], top[1]]
                face('ridge', edge[::-1] if side > 0 else edge)
            if i in (0, 17):
                n = 0 if i == 0 else 1
                edge = [top[n], top[3 - n], bottom[3 - n], bottom[n]]
                face('ridge', edge if (i == 0) == (side > 0) else edge[::-1])
    for i in range(43):
        x = -3.62 + i * 7.24 / 42
        name = rng.choice(('tile', 'tile', 'tile', 'tile-high', 'tile-low'))
        for j in range(8):
            a, b = j / 8, (j + 1) / 8
            for k in range(4):
                s0, s1 = math.pi * k / 4, math.pi * (k + 1) / 4
                d0, d1 = math.cos(s0) * 0.076, math.cos(s1) * 0.076
                h0, h1 = math.sin(s0) * 0.065, math.sin(s1) * 0.065
                strip = [point(x+d0, a, h0), point(x+d1, a, h1),
                         point(x+d1, b, h1), point(x+d0, b, h0)]
                face(name, strip if side > 0 else strip[::-1])
                if j == 0:
                    tip = [point(x, a), strip[1], strip[0]]
                    face('ridge', tip[::-1] if side > 0 else tip)
for i in range(24):
    x, x1 = -3.71 + i * 7.42 / 24, -3.71 + (i + 1) * 7.42 / 24
    z, z1 = roof_height(x, 1), roof_height(x1, 1)
    face('ridge', [(x, 1.17, z), (x1, 1.17, z1), (x1, 1.3, z1+0.18), (x, 1.3, z+0.18)])
    face('ridge', [(x, 1.3, z+0.18), (x1, 1.3, z1+0.18), (x1, 1.43, z1), (x, 1.43, z)])

# The ticket hall's closed dark timber frontage, glazed upper lattice and thin white belt above the pent eave.
box('timber', 17, 27, 0.07, 8, 0.13, 3.5)
box('plaster', 17.25, 26.75, 0.65, 8, 3.5, 6.6)
box('stone', 17.0, 27.0, -0.20, 8.02, -0.02, 0.13)
for i in range(5):
    a = 17.06 + i * 1.99
    for j in range(5):
        x = a + 0.12 + j * 0.35
        box('ticket-wood', x, x + 0.34, -0.04, 0.09, 0.16, 2.36)
    box('ticket-rail', a, a + 0.095, -0.075, 0.09, 0.13, 3.28)
for z in (0.15, 2.35, 3.18):
    box('ticket-rail', 17, 27, -0.078, 0.08, z, z + 0.11)
box('plaster', 17.11, 26.89, 0.5, 0.67, 3.58, 3.75)
box('timber', 17.24, 26.76, 0.54, 0.69, 3.75, 6.58)
for i in range(4):
    a = 17.52 + i * 2.34
    box('window', a, a + 2.0, 0.53, 0.55, 3.94, 6.28)
    for j in range(5):
        x = a + 0.5 * j
        box('ticket-rail', x - 0.045, x + 0.045, 0.48, 0.55, 3.9, 6.32)
    for j in range(6):
        z = 3.94 + 0.468 * j
        box('ticket-rail', a, a + 2.0, 0.48, 0.55, z - 0.04, z + 0.04)
for x in (17, 26.78):
    box('plaster', x, x + 0.22, 0.47, 8.1, 3.5, 6.6)

# Roof faces with discretely raised cover tiles, as on the main gate.
def ticket_slope(w0, z0, w1, z1):
    lo, hi = 16.65, 27.35
    face('tile-low', [(lo, w0, z0), (hi, w0, z0), (hi, w1, z1), (lo, w1, z1)])
    for i in range(61):
        x = lo + 0.12 + i * (hi - lo - 0.24) / 60
        name = rng.choice(('tile', 'tile', 'tile-high', 'tile-low'))
        face(name, [(x - 0.05, w0, z0), (x, w0, z0 + 0.054),
                    (x, w1, z1 + 0.054), (x - 0.05, w1, z1)])
        face(name, [(x, w0, z0 + 0.054), (x + 0.05, w0, z0),
                    (x + 0.05, w1, z1), (x, w1, z1 + 0.054)])
    for w, z in ((w0, z0), (w1, z1)):
        box('ridge', lo, hi, w - 0.05, w + 0.05, z - 0.1, z + 0.035)

ticket_slope(-0.75, 3.22, 0.68, 3.72)
ticket_slope(-0.03, 6.57, 4.05, 7.82)
ticket_slope(4.05, 7.82, 8.6, 6.45)

for name, (vertices, faces) in parts.items():
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(vertices, [], faces)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    shader = mat.node_tree.nodes.get('Principled BSDF')
    shader.inputs['Base Color'].default_value = tuple((x / 255) ** 2.2 for x in palette[name]) + (1,)
    shader.inputs['Roughness'].default_value = 0.91
    mesh.materials.append(mat)

output = os.path.join(os.path.dirname(__file__), '../../public/models/zhuozheng-gate.glb')
bpy.ops.export_scene.gltf(filepath=os.path.abspath(output), export_format='GLB')
