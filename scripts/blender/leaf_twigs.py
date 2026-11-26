# 拟真树（?real=1，ISSUES B192）用的叶丛图集：用 Blender 后台渲染，2048 px、4×4 个 512 px 的格，出两张图：
#   public/textures/scans/tree-leaves.webp    颜色 + 透明度（透明处的颜色从叶子往外扩，非预乘）
#   public/textures/scans/tree-leaves-n.webp  法线（相机空间，RG = xy，朝相机的一面；游戏里按卡片的切线架转过去逐像素打光）
#   /Applications/Blender.app/Contents/MacOS/Blender -b -P scripts/blender/leaf_twigs.py && python3 scripts/blender/leaf_atlas_webp.py
#
# 每格是一丛叶：十来根小枝从格子中间往四周长，叶子沿枝互生、梢头成簇，边缘参差（卡片不再从格底的一点接到枝上，
# 游戏里卡片整张铺在树冠表面或顺着半径插着，见 src/world/realTrees.ts）。香樟、悬铃木、红枫的叶片是扫描的真叶
# （scripts/blender/leaf-scans/*.png，来源见 public/textures/scans/README.md，由 leaf_scans_cut.py 从原图裁出：
# 每片相对自己均值的颜色，0.5 = 均值，乘上调色板的颜色），每片有对折和卷曲、各自倾斜；银杏没有扫描，仍是网格扇形叶。
# 光是均匀天光加一盏顺着相机的平光，不带方向（太阳由游戏来照），所以颜色图里只有叶子互相遮出来的深浅。
#
# 格（列, 行，行 0 在上）；游戏里的取用见 realTrees.ts 的 CELL：
#   行 0：香樟 A B C、密叶 A（桂花、灌木、水杉）
#   行 1：悬铃木 A B C、红枫
#   行 2：银杏绿 A B、银杏金 A B
#   行 3：柳条 A B（垂着的细叶）、密叶 B、香樟 D
# （树皮不在图集里了：树干用扫描树皮，realTrees.ts BARK_SCAN。）
import bpy, bmesh, math, os, random
import numpy as np
from mathutils import Vector, Matrix

HERE = os.path.dirname(os.path.abspath(__file__))
OUT_DIR = os.path.join(HERE, '..', '..', 'public', 'textures', 'scans')
SCANS = os.path.join(HERE, 'leaf-scans')
PNG_DIR = os.path.join(HERE, '..', '..', 'data', 'cache', 'real-trees')
SIZE, N = 2048, 4
CELL = SIZE // N
MARGIN = 0.04  # 格边留空，mip 不串到隔壁格

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

def srgb(r, g, b):
    f = lambda c: ((c / 255 + 0.055) / 1.055) ** 2.4 if c / 255 > 0.04045 else c / 255 / 12.92
    return (f(r), f(g), f(b))
# ---- 叶形：轮廓点（叶柄接点在原点，叶尖朝 +y，长度 1） ----
def oval(width=0.22):
    pts = []
    n = 9
    for i in range(n + 1):
        t = i / n
        pts.append((-width * math.sin(math.pi * t ** 0.8) * (1 - t) ** 0.25 * 1.25, t))
    return pts + [(-x, y) for x, y in reversed(pts[1:-1])]

def lobed(lobes, sinus, teeth=0.0, base=0.3):
    """掌状叶：lobes 是 [(角度, 长度, 半宽角)]，角度从 +y 量。"""
    pts = []
    steps = 72
    for i in range(steps + 1):
        a = math.radians(-165 + 330 * i / steps)
        r = sinus
        for la, ll, lw in lobes:
            d = abs(a - math.radians(la)) / math.radians(lw)
            if d < 1:
                r = max(r, sinus + (ll - sinus) * (1 - d) ** 0.8)
        if teeth:
            r *= 1 + teeth * (abs((i * 0.5) % 1 - 0.5) * 2 - 0.5)
        if abs(a) > math.radians(125):
            r = min(r, base + (sinus - base) * (math.radians(165) - abs(a)) / math.radians(40))
        pts.append((math.sin(a) * r, 0.18 + math.cos(a) * r))
    return pts

PLANE_LEAF = lobed([(0, 0.82, 34), (52, 0.72, 30), (-52, 0.72, 30), (104, 0.5, 28), (-104, 0.5, 28)], 0.4, 0.1)
MAPLE_LEAF = lobed([(0, 0.82, 17), (38, 0.76, 16), (-38, 0.76, 16), (76, 0.62, 15), (-76, 0.62, 15), (114, 0.4, 14), (-114, 0.4, 14)], 0.18, 0.05, 0.12)

def fan():
    pts = [(0, 0)]
    n = 16
    for i in range(n + 1):
        a = math.radians(-58 + 116 * i / n)
        r = 1 - 0.1 * math.exp(-((i - n / 2) / 1.2) ** 2) + 0.025 * math.sin(i * 2.3)
        pts.append((math.sin(a) * r, math.cos(a) * r))
    return pts

OVAL, OVAL_SLIM, FAN = oval(0.23), oval(0.17), fan()

# ---- 扫描叶的条图：(文件, 片数, 槽宽/槽高) ----
SHEETS = {'camphor': ('camphor.png', 8, 96 / 192), 'plane': ('plane.png', 4, 192 / 224), 'maple': ('maple.png', 8, 128 / 176)}

# ---- 一格的叶丛 ----
class Twig:
    def __init__(self, col, row, seed):
        self.ox, self.oy = col, N - 1 - row
        self.r = random.Random(seed)
        self.parts = {}

    def part(self, key):
        if key not in self.parts:
            bm = bmesh.new()
            self.parts[key] = (bm, bm.loops.layers.float_color.new('Col'), bm.loops.layers.uv.new('UVMap'))
        return self.parts[key]

    def inside(self, pts):
        return all(MARGIN < x < 1 - MARGIN and MARGIN < y < 1 - MARGIN for x, y in pts)

    def poly(self, pts3, colour, key='plain', uvs=None, smooth=False):
        bm, layer, uv = self.part(key)
        vs = [bm.verts.new((self.ox + x, self.oy + y, z)) for x, y, z in pts3]
        try:
            f = bm.faces.new(vs)
        except ValueError:
            return
        f.smooth = smooth
        for i, l in enumerate(f.loops):
            l[layer] = (*colour, 1)
            l[uv].uv = uvs[i] if uvs else (0.5, 0.5)

    def stem(self, a, b, w0, w1, colour, z=0.0):
        d = Vector((b[0] - a[0], b[1] - a[1]))
        if d.length < 1e-6:
            return
        n = Vector((-d.y, d.x)).normalized()
        self.poly([(a[0] + n.x * w0, a[1] + n.y * w0, z), (a[0] - n.x * w0, a[1] - n.y * w0, z), (b[0] - n.x * w1, b[1] - n.y * w1, z), (b[0] + n.x * w1, b[1] + n.y * w1, z)], colour)

    def place(self, r, at, angle, length, tilt):
        """一片叶的摆法：返回把叶内坐标 (x 横, y 沿叶长, z) 变到格内坐标的函数。"""
        ca, sa = math.cos(angle), math.sin(angle)
        roll, pitch = (r.random() - 0.5) * 2 * tilt, (r.random() - 0.5) * 1.4 * tilt
        z0 = 0.03 + r.random() * 0.3
        def to(x, y, z):
            # 先绕叶的长轴滚、再前后仰，然后转到 angle。
            px, pz = x * math.cos(roll) - z * math.sin(roll), x * math.sin(roll) + z * math.cos(roll)
            py, pz = y * math.cos(pitch) - pz * math.sin(pitch), y * math.sin(pitch) + pz * math.cos(pitch)
            return (at[0] + (px * ca + py * sa) * length, at[1] + (-px * sa + py * ca) * length, z0 + pz * length)
        return to

    def leaf(self, shape, at, angle, length, colour, rib=None, tilt=0.5, petiole=0.0, stalk=None):
        """一片网格叶（银杏）：at 是叶柄接到枝上的点，angle 从 +y 顺时针，petiole 是叶柄长（占叶长的份数）。"""
        to = self.place(self.r, at, angle, length, tilt)
        out = [to(x, y + petiole, 0.0) for x, y in shape]
        if not self.inside([(x, y) for x, y, _ in out]):
            return False
        if petiole:
            a, b = to(0, 0, 0), to(0, petiole, 0)
            self.stem(a[:2], b[:2], 0.002, 0.0015, stalk or colour, min(a[2], b[2]) - 0.004)
        # 扇面从叶柄接点分成一瓣瓣三角，中间一道浅折，法线才不是一整片一个朝向。
        for i in range(1, len(shape) - 1):
            self.poly([out[0], out[i], out[i + 1]], tuple(min(1, v * (0.92 + 0.16 * ((i * 7) % 5) / 4)) for v in colour), smooth=False)
        return True

    def scan(self, sheet, at, angle, length, colour, tilt=0.5):
        """一片扫描叶：条图里随机取一片，贴在 2×4 的小网上，沿中脉对折一点、顺叶长卷一点。"""
        r = self.r
        _, count, aspect = SHEETS[sheet]
        k = int(r.random() * count) % count
        mirror = r.random() < 0.5
        to = self.place(r, at, angle, length, tilt)
        fold, curl = 0.15 + r.random() * 0.45, (r.random() - 0.35) * 0.5
        rows, half = 4, aspect / 2
        grid = []
        for j in range(rows + 1):
            y = j / rows
            line = []
            for i, x in enumerate((-half, 0.0, half)):
                z = abs(x) * math.tan(fold) + curl * (y - 0.4) ** 2
                u = (k + 0.5 + (x / aspect) * (-1 if mirror else 1)) / count
                line.append((to(x, y, z), (u, y)))
            grid.append(line)
        if not self.inside([(p[0], p[1]) for line in grid for p, _ in line]):
            return False
        for j in range(rows):
            for i in range(2):
                q = [grid[j][i], grid[j][i + 1], grid[j + 1][i + 1], grid[j + 1][i]]
                self.poly([p for p, _ in q], colour, sheet, [uv for _, uv in q], smooth=True)
        return True

    def meshes(self, name, materials):
        for key, (bm, _, _) in self.parts.items():
            me = bpy.data.meshes.new(f'{name}-{key}')
            bm.to_mesh(me)
            bm.free()
            ob = bpy.data.objects.new(f'{name}-{key}', me)
            ob['sheet'] = key
            me.materials.append(materials[key])
            scene.collection.objects.link(ob)

def pick(r, palette):
    """调色板 [(权重, 颜色)]，取一种再抖一点明暗。"""
    x = r.random() * sum(w for w, _ in palette)
    for w, c in palette:
        x -= w
        if x <= 0:
            break
    k = 0.8 + r.random() * 0.4
    return tuple(min(1, v * k) for v in c)

def shoots(t, r, n, length, wood, centre=(0.5, 0.5), droop=0.0):
    """从格子中间往四周长的小枝：返回每条枝上的点列 [(x, y, 方向角)]，并画出茎。droop：枝往下垂的劲（柳）。"""
    out = []
    turn = r.random() * 6.28
    for k in range(n):
        a = turn + (k + (r.random() - 0.5) * 0.7) * math.pi * 2 / n
        x, y = centre[0] + (r.random() - 0.5) * 0.16, centre[1] + (r.random() - 0.5) * 0.16
        ln = length[0] + r.random() * (length[1] - length[0])
        pts = [(x, y, a)]
        d = 0
        while d < ln:
            a += (r.random() - 0.5) * 0.35
            if droop:
                a += droop * math.sin(math.pi - a)
            nx, ny = x + math.sin(a) * 0.03, y + math.cos(a) * 0.03
            if not (MARGIN < nx < 1 - MARGIN and MARGIN < ny < 1 - MARGIN):
                break
            w = 0.0045 * (1 - 0.6 * d / ln)
            t.stem((x, y), (nx, ny), w, w, wood, 0.01)
            x, y = nx, ny
            d += 0.03
            pts.append((x, y, a))
        out.append(pts)
    return out

def clump(col, row, seed, put, n_shoots, step, size, length=(0.24, 0.44), spread=(0.5, 1.2), end=4, fill=30, per=2, droop=0.0, centre=(0.5, 0.5)):
    """一丛互生叶：put(t, 接点, 角度, 叶长) 放一片叶。叶沿枝左右交替，枝梢一簇，中间再随机补 fill 片。"""
    t = Twig(col, row, seed)
    r = t.r
    for pts in shoots(t, r, n_shoots, length, WOOD, centre, droop):
        side, acc = 1, 0.0
        for x, y, a in pts[1:]:
            acc += 0.03
            if acc < step:
                continue
            acc = 0
            side = -side
            for _ in range(per if r.random() < 0.8 else 1):
                put(t, (x, y), a + side * (spread[0] + r.random() * (spread[1] - spread[0])), size * (0.7 + r.random() * 0.55))
        x, y, a = pts[-1]
        for _ in range(end):
            put(t, (x, y), a + (r.random() - 0.5) * 2.4, size * (0.7 + r.random() * 0.5))
    for _ in range(fill):
        d, a = 0.3 * math.sqrt(r.random()), r.random() * 6.28
        put(t, (centre[0] + math.cos(a) * d, centre[1] + math.sin(a) * d), math.pi * (0.5 + r.random()) if droop else r.random() * 6.28, size * (0.7 + r.random() * 0.5))
    return t

# ---- 颜色（sRGB 0–255，量参考帧的树冠得来：受光处约 (53,52,34)、亮的 (78,75,49)；这里是叶子的底色，游戏的光再乘上去） ----
WOOD = srgb(74, 62, 50)
CAMPHOR = [(6, srgb(58, 78, 34)), (3, srgb(72, 92, 40)), (2, srgb(46, 64, 30)), (1.2, srgb(104, 122, 52)), (0.5, srgb(128, 134, 74))]
DENSE = [(6, srgb(48, 68, 32)), (3, srgb(60, 80, 36)), (2, srgb(38, 54, 28)), (0.8, srgb(88, 106, 48))]
PLANE = [(6, srgb(76, 96, 40)), (3, srgb(92, 110, 46)), (2, srgb(60, 80, 34)), (1, srgb(124, 132, 60)), (0.4, srgb(140, 124, 62))]
MAPLE = [(5, srgb(150, 52, 32)), (3, srgb(176, 70, 36)), (2, srgb(118, 38, 28)), (1, srgb(196, 104, 46))]
GINKGO = [(6, srgb(98, 118, 44)), (3, srgb(116, 132, 50)), (2, srgb(80, 100, 38)), (1, srgb(142, 148, 62))]
GOLD = [(6, srgb(222, 170, 24)), (3, srgb(238, 192, 40)), (2, srgb(196, 140, 18)), (1, srgb(244, 212, 76)), (0.5, srgb(166, 112, 26))]

def leaf_material(name, sheet):
    """颜色那一遍的材质：顶点色 ×（扫描叶相对均值的颜色 × 2），透明度取扫描叶的。"""
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    attr = nt.nodes.new('ShaderNodeVertexColor')
    attr.layer_name = 'Col'
    bsdf.inputs['Roughness'].default_value = 0.7
    for nm in ('Specular IOR Level', 'Specular'):
        if nm in bsdf.inputs:
            bsdf.inputs[nm].default_value = 0.15
    if sheet:
        tex = nt.nodes.new('ShaderNodeTexImage')
        tex.image = sheet
        tex.extension = 'CLIP'
        mul = nt.nodes.new('ShaderNodeVectorMath')
        mul.operation = 'MULTIPLY'
        nt.links.new(attr.outputs['Color'], mul.inputs[0])
        nt.links.new(tex.outputs['Color'], mul.inputs[1])
        two = nt.nodes.new('ShaderNodeVectorMath')
        two.operation = 'SCALE'
        two.inputs['Scale'].default_value = 2.0
        nt.links.new(mul.outputs['Vector'], two.inputs[0])
        nt.links.new(two.outputs['Vector'], bsdf.inputs['Base Color'])
        nt.links.new(tex.outputs['Alpha'], bsdf.inputs['Alpha'])
    else:
        nt.links.new(attr.outputs['Color'], bsdf.inputs['Base Color'])
    return mat

def normal_material(name, sheet):
    """法线那一遍的材质：发光 = 朝相机一面的法线 × 0.5 + 0.5。"""
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    geo = nt.nodes.new('ShaderNodeNewGeometry')
    flip = nt.nodes.new('ShaderNodeMath')  # 1 - 2 × 背面
    flip.operation = 'MULTIPLY_ADD'
    flip.inputs[1].default_value = -2.0
    flip.inputs[2].default_value = 1.0
    nt.links.new(geo.outputs['Backfacing'], flip.inputs[0])
    front = nt.nodes.new('ShaderNodeVectorMath')
    front.operation = 'SCALE'
    nt.links.new(geo.outputs['Normal'], front.inputs[0])
    nt.links.new(flip.outputs['Value'], front.inputs['Scale'])
    half = nt.nodes.new('ShaderNodeVectorMath')
    half.operation = 'MULTIPLY_ADD'
    half.inputs[1].default_value = (0.5, 0.5, 0.5)
    half.inputs[2].default_value = (0.5, 0.5, 0.5)
    nt.links.new(front.outputs['Vector'], half.inputs[0])
    em = nt.nodes.new('ShaderNodeEmission')
    nt.links.new(half.outputs['Vector'], em.inputs['Color'])
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    if sheet:
        tex = nt.nodes.new('ShaderNodeTexImage')
        tex.image = sheet
        tex.extension = 'CLIP'
        clear = nt.nodes.new('ShaderNodeBsdfTransparent')
        mix = nt.nodes.new('ShaderNodeMixShader')
        nt.links.new(tex.outputs['Alpha'], mix.inputs['Fac'])
        nt.links.new(clear.outputs['BSDF'], mix.inputs[1])
        nt.links.new(em.outputs['Emission'], mix.inputs[2])
        nt.links.new(mix.outputs['Shader'], out.inputs['Surface'])
    else:
        nt.links.new(em.outputs['Emission'], out.inputs['Surface'])
    return mat

images = {}
for key, (file, _, _) in SHEETS.items():
    images[key] = bpy.data.images.load(os.path.join(SCANS, file))
    images[key].colorspace_settings.name = 'Non-Color'
    images[key].alpha_mode = 'STRAIGHT'
colour_mats = {'plain': leaf_material('plain', None), **{k: leaf_material(k, im) for k, im in images.items()}}
normal_mats = {'plain': normal_material('plain-n', None), **{k: normal_material(k + '-n', im) for k, im in images.items()}}

def scanned(sheet, palette, tilt=0.55):
    return lambda t, at, a, size: t.scan(sheet, at, a, size, pick(t.r, palette), tilt)
def fans(palette):
    return lambda t, at, a, size: t.leaf(FAN, at, a, size, pick(t.r, palette), None, 0.6, 0.5 + t.r.random() * 0.3, palette[0][1])
def slim(palette):
    return lambda t, at, a, size: t.leaf(OVAL_SLIM, at, a, size, pick(t.r, palette), None, 0.5)

WILLOW = [(6, srgb(98, 122, 44)), (3, srgb(116, 138, 52)), (2, srgb(80, 104, 40)), (1, srgb(140, 152, 66))]
camphor = lambda c, r, seed, size: clump(c, r, seed, scanned('camphor', CAMPHOR), 16, 0.03, size * 0.74, per=3, fill=120)
plane = lambda c, r, seed, size: clump(c, r, seed, scanned('plane', PLANE, 0.5), 12, 0.045, size * 0.78, spread=(0.4, 1.5), end=3, fill=44)
ginkgo = lambda c, r, seed, pal: clump(c, r, seed, fans(pal), 14, 0.03, 0.05, per=3, spread=(0.3, 2.6), end=4, fill=90)
dense = lambda c, r, seed: clump(c, r, seed, scanned('camphor', DENSE), 18, 0.03, 0.06, per=3, end=5, fill=150)
willow = lambda c, r, seed: clump(c, r, seed, slim(WILLOW), 9, 0.03, 0.085, length=(0.5, 0.85), spread=(0.25, 0.6), end=2, fill=0, droop=0.25, centre=(0.5, 0.86))
twigs = [
    camphor(0, 0, 11, 0.105), camphor(1, 0, 12, 0.1), camphor(2, 0, 13, 0.11), dense(3, 0, 14),
    plane(0, 1, 21, 0.2), plane(1, 1, 22, 0.21), plane(2, 1, 23, 0.19),
    clump(3, 1, 24, scanned('maple', MAPLE, 0.5), 12, 0.04, 0.11, spread=(0.4, 1.5), end=3, fill=50),
    ginkgo(0, 2, 31, GINKGO), ginkgo(1, 2, 32, GINKGO), ginkgo(2, 2, 33, GOLD), ginkgo(3, 2, 34, GOLD),
    willow(0, 3, 41), willow(1, 3, 42), dense(2, 3, 43), camphor(3, 3, 44, 0.1),
]
for i, t in enumerate(twigs):
    t.meshes(f'twig{i}', colour_mats)

# ---- 相机和光 ----
cam = bpy.data.cameras.new('cam')
cam.type = 'ORTHO'
cam.ortho_scale = N
cam_ob = bpy.data.objects.new('cam', cam)
cam_ob.location = (N / 2, N / 2, 10)
scene.collection.objects.link(cam_ob)
scene.camera = cam_ob
sun = bpy.data.lights.new('sun', 'SUN')
sun.energy = 0.45
sun.angle = math.radians(20)
sun_ob = bpy.data.objects.new('sun', sun)
scene.collection.objects.link(sun_ob)
world = bpy.data.worlds.new('world')
world.use_nodes = True
bg = next(n for n in world.node_tree.nodes if n.type == 'BACKGROUND')
bg.inputs['Color'].default_value = (1, 1, 1, 1)
bg.inputs['Strength'].default_value = 0.6
scene.world = world

scene.render.engine = 'CYCLES'
scene.cycles.device = 'CPU'
scene.cycles.samples = 48
scene.cycles.use_denoising = False
scene.cycles.seed = 1
scene.cycles.transparent_max_bounces = 16
scene.render.film_transparent = True
scene.render.resolution_x = scene.render.resolution_y = SIZE
scene.render.resolution_percentage = 100
scene.view_settings.look = 'None'
scene.render.image_settings.file_format = 'PNG'
scene.render.image_settings.color_mode = 'RGBA'
scene.render.image_settings.color_depth = '8'

def shoot(name, transform):
    scene.view_settings.view_transform = transform
    path = os.path.join(bpy.app.tempdir, name)
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    img = bpy.data.images.load(path)
    img.alpha_mode = 'STRAIGHT'
    px = np.empty(SIZE * SIZE * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    return px.reshape(SIZE, SIZE, 4)[::-1].copy()  # 行 0 在上

px = shoot('tree-leaves-raw.png', 'Standard')
for ob in scene.collection.objects:
    if ob.type == 'MESH':
        ob.data.materials[0] = normal_mats[ob['sheet']]
sun.energy = 0
bg.inputs['Strength'].default_value = 0
scene.cycles.samples = 16
nx = shoot('tree-leaves-n-raw.png', 'Raw')

# ---- 后处理：颜色往透明处外扩（不然线性过滤和 mip 之后叶缘是黑边），存盘 ----
def bleed(cell, fill):
    rgb, a = cell[..., :3], cell[..., 3]
    filled = a > 0.02
    mean = rgb[a > 0.5].mean(0) if fill is None and (a > 0.5).any() else np.array(fill or (0, 0, 0), dtype=np.float32)
    out = np.where(filled[..., None], rgb, 0)
    for _ in range(24):
        if filled.all():
            break
        acc, cnt = np.zeros_like(out), np.zeros(filled.shape, dtype=np.float32)
        for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0), (1, 1), (1, -1), (-1, 1), (-1, -1)):
            acc += np.roll(np.where(filled[..., None], out, 0), (dy, dx), (0, 1))
            cnt += np.roll(filled, (dy, dx), (0, 1))
        grow = (~filled) & (cnt > 0)
        out[grow] = acc[grow] / cnt[grow][:, None]
        filled = filled | grow
    out[~filled] = mean
    cell[..., :3] = out

for row in range(N):
    for col in range(N):
        sl = (slice(row * CELL, (row + 1) * CELL), slice(col * CELL, (col + 1) * CELL))
        bleed(px[sl], None)
        bleed(nx[sl], (0.5, 0.5, 1.0))
nx[..., 3] = 1
# 左下角一小块不透明：树干树枝的 uv 都落在这里（realTrees.ts WOOD_UV），阴影那一遍只认图集的透明度，木头才留得住影子。
px[SIZE - 24:, :24] = (0.3, 0.26, 0.22, 1.0)

def save(arr, name, alpha):
    img = bpy.data.images.new(name, SIZE, SIZE, alpha=True)
    img.alpha_mode = 'STRAIGHT'
    img.pixels.foreach_set(arr[::-1].ravel())
    path = os.path.join(PNG_DIR, name + '.png')
    img.filepath_raw = path
    img.file_format = 'PNG'
    img.save()
    return path

os.makedirs(PNG_DIR, exist_ok=True)
a, b = save(px, 'tree-leaves', True), save(nx, 'tree-leaves-n', False)
cover = [round(float((px[r * CELL:(r + 1) * CELL, c * CELL:(c + 1) * CELL, 3] > 0.5).mean()), 2) for r in range(N) for c in range(N)]
print('PNG', a, b, '每格盖住的份额', cover)
# （Blender 存不了带质量档的 webp：两张 png 存在 data/cache/real-trees/，再跑 scripts/blender/leaf_atlas_webp.py 转进 public/textures/scans/。）
