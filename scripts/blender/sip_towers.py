# 园区湖西 CBD 的地标楼（ISSUES B260）：东方之门、苏州中心和门周围的主要高楼，用 Blender 后台生成并导出 glb。
#   node scripts/sip-landmark-footprints.mjs          # OSM 轮廓 -> scripts/blender/sip_footprints.json（已提交）
#   blender -b -P scripts/blender/sip_towers.py        # -> public/models/sip-towers.glb
#   node scripts/compress-glb.mjs public/models/sip-towers.glb --no-normals
#
# 这是城外远景：从古城最近也在 2.8 km 外看（一个像素约 3 m），所以只做体量、收分、楼冠和夜里灯在哪儿；
# 竖梃、层线、窗格留给天际线着色器（src/world/skyline.ts skylineMaterial）画，做成几何在远处会闪。
#
# 坐标：X 东、Y 北、Z 上，米，原点是园区数据里东方之门的位置（skyline.json 的 gate，fetch-skyline.mjs 的投影，
# 足尺）；导出 glTF（Y 上）后是 three 的 (x, 高, −北)，skyline.ts 平移到门在游戏里的位置。
# 一栋楼一个对象，对象名是 sip_footprints.json 的键；材质名「类-日色-夜色」，skyline.ts 照名字认：
#   glass / stone / gate / plain：白天的立面（着色器画幕墙、石材窗），日色是底色；夜色 '-' 表示没有。
#   led：夜里亮的楼冠、轮廓线，白天是日色（金属、玻璃），夜里发夜色的光，到半夜关（skyline.ts 的灯类，SHOW_ON）。
#   cbd：同 led，但跟东方之门、苏州中心的媒体立面一起开关（天黑到 22:00，CBD_LIT）。
#   lines：苏州中心的玻璃幕墙，夜里每层一道白横线，演出时跟着门变色。
# UV 的 u 是沿墙的米数（着色器的竖梃、窗列照它排），v 不用。
import bpy, bmesh, json, math, os
from mathutils import Vector

bpy.ops.wm.read_factory_settings(use_empty=True)
HERE = os.path.dirname(os.path.abspath(__file__))
FOOT = json.load(open(os.path.join(HERE, 'sip_footprints.json')))
GATE0 = (5161.3, 819.4)   # public/data/skyline.json 的 gate（园区米）

MATS = {}
def mat(name):
    """'glass-4f6880-' 这类名字：类、日色、夜色（'-' 为无）。"""
    if name not in MATS:
        m = bpy.data.materials.new(name)
        day = name.split('-')[1]
        rgb = tuple(int(day[i:i + 2], 16) / 255 for i in (0, 2, 4))
        m.diffuse_color = (*rgb, 1)
        m.use_nodes = True
        b = m.node_tree.nodes.get('Principled BSDF')
        if b:
            b.inputs['Base Color'].default_value = (*rgb, 1)
        MATS[name] = m
    return MATS[name]

def local(p):
    return (p[0] - GATE0[0], p[1] - GATE0[1])

def ring_of(key, i=0):
    r = [local(p) for p in FOOT[key][i]['ring']]
    # 逆时针
    a = sum(r[k][0] * r[(k + 1) % len(r)][1] - r[(k + 1) % len(r)][0] * r[k][1] for k in range(len(r)))
    return r if a > 0 else r[::-1]

def centroid(r):
    return (sum(p[0] for p in r) / len(r), sum(p[1] for p in r) / len(r))

def simplify(r, tol=1.2):
    """去掉几乎共线的点（OSM 轮廓的碎点在 3 km 外看不见，只多面数）。"""
    out = list(r)
    changed = True
    while changed and len(out) > 4:
        changed = False
        for k in range(len(out)):
            a, b, c = out[k - 1], out[k], out[(k + 1) % len(out)]
            ab = math.hypot(c[0] - a[0], c[1] - a[1]) or 1e-9
            d = abs((c[0] - a[0]) * (a[1] - b[1]) - (a[0] - b[0]) * (c[1] - a[1])) / ab
            if d < tol:
                out.pop(k); changed = True; break
    return out


class Part:
    """一栋楼：按材质收面，u 写进 UV。"""
    def __init__(self, name):
        self.name = name
        self.bm = bmesh.new()
        self.uv = self.bm.loops.layers.uv.new('UVMap')
        self.mats = []

    def mi(self, m):
        if m not in self.mats: self.mats.append(m)
        return self.mats.index(m)

    def face(self, pts, m, us=None):
        vs = [self.bm.verts.new(p) for p in pts]
        try:
            f = self.bm.faces.new(vs)
        except ValueError:
            return
        f.material_index = self.mi(m)
        for k, l in enumerate(f.loops):
            l[self.uv].uv = ((us[k] if us else 0.0), 0.0)

    def band(self, lo, hi, m, u0=0.0):
        """lo、hi 两圈点（同数、逆时针，(x, y, z)）之间的墙，u 沿下圈累计。"""
        u = u0
        n = len(lo)
        for k in range(n):
            j = (k + 1) % n
            L = math.hypot(lo[j][0] - lo[k][0], lo[j][1] - lo[k][1])
            Lt = math.hypot(hi[j][0] - hi[k][0], hi[j][1] - hi[k][1])
            if L < 0.05 and Lt < 0.05: continue
            self.face([lo[k], lo[j], hi[j], hi[k]], m, [u, u + L, u + L, u])
            u += L
        return u

    def cap(self, ring3, m, down=False):
        pts = ring3[::-1] if down else ring3
        self.face(pts, m)

    def done(self):
        me = bpy.data.meshes.new(self.name)
        # 面是一块块单独加的：先把重合的点焊上，壳连成一体，「统一朝外」才认得出里外（不焊时门顶一半的面朝里，
        # 游戏里单面材质把它们剔掉，看进门肚子里一道道白条，B260 第一张图）。UV 在每个角上，焊点不动它。
        bmesh.ops.remove_doubles(self.bm, verts=self.bm.verts, dist=0.01)
        bmesh.ops.recalc_face_normals(self.bm, faces=self.bm.faces)
        self.bm.to_mesh(me); self.bm.free()
        for m in self.mats: me.materials.append(mat(m))
        o = bpy.data.objects.new(self.name, me)
        bpy.context.collection.objects.link(o)
        return o


def scaled(r, s, c=None):
    cx, cy = c or centroid(r)
    return [(cx + (x - cx) * s, cy + (y - cy) * s) for x, y in r]

def at(r, z):
    return [(x, y, z) for x, y in r]

def prism(p, r, z0, z1, m, s0=1.0, s1=1.0, top=None, bottom=False, c=None):
    """r（逆时针）从 z0 到 z1 的柱体，上下各按 s0、s1 绕形心缩；top 给材质就封顶。"""
    lo, hi = at(scaled(r, s0, c), z0), at(scaled(r, s1, c), z1)
    p.band(lo, hi, m)
    if top: p.cap(hi, top)
    if bottom: p.cap(lo, m, down=True)
    return hi

def rounded_rect(cx, cy, w, d, rad, ang=0.0, seg=4):
    """圆角矩形（逆时针）：中心、宽（沿 ang 方向）、进深、圆角半径。"""
    pts = []
    rad = min(rad, w / 2 - 0.01, d / 2 - 0.01)
    for qx, qy, a0 in ((1, 1, 0), (-1, 1, 90), (-1, -1, 180), (1, -1, 270)):
        ox, oy = qx * (w / 2 - rad), qy * (d / 2 - rad)
        for k in range(seg + 1):
            a = math.radians(a0 + 90 * k / seg)
            pts.append((ox + rad * math.cos(a), oy + rad * math.sin(a)))
    ca, sa = math.cos(ang), math.sin(ang)
    return [(cx + x * ca - y * sa, cy + x * sa + y * ca) for x, y in pts]

def obb(r):
    """轮廓的最小外接矩形：中心、宽、进深、方向（宽沿的角）。"""
    best = None
    for k in range(len(r)):
        j = (k + 1) % len(r)
        a = math.atan2(r[j][1] - r[k][1], r[j][0] - r[k][0])
        ca, sa = math.cos(-a), math.sin(-a)
        xs = [x * ca - y * sa for x, y in r]; ys = [x * sa + y * ca for x, y in r]
        area = (max(xs) - min(xs)) * (max(ys) - min(ys))
        if not best or area < best[0]:
            ux, uy = (max(xs) + min(xs)) / 2, (max(ys) + min(ys)) / 2
            cb, sb = math.cos(a), math.sin(a)
            best = (area, (ux * cb - uy * sb, ux * sb + uy * cb), max(xs) - min(xs), max(ys) - min(ys), a)
    return best[1:]

# ======================================================================================================
# 下面各楼的尺寸、楼冠和灯，出处写在各段；清单和打分见 docs/landmarks.md「东方之门和湖西 CBD」。
# ======================================================================================================

# ---------------------------------------------------------------- 东方之门（301.8 m）
# 外形照 B6、B177 量过的（百度全景从苏州大道西顺轴线、星港街看侧面；OSM way 933819302–305）：
#   正面平顶直墙，宽 188 m；门洞尖拱，底宽 64 m，顶点 236 m（半宽 32·√(1−(h/236)^1.6)）；
#   侧面像笔尖：厚 55 m，120 m 以上按椭圆收到顶上约 6 m；门洞朝东偏北 10°（OSM 轮廓）。
#   裙楼照 OSM 933819302 的轮廓，约 18 m。
# 东方之门的顶：两条腿外上角是圆肩（Commons「Suzhou Gate to the East 2019」航拍、「从苏州金鸡湖景区看东方之门」），
# 半径约 22 m；外侧墙在这一段往里收。用 outer_w(h) 代替原来的常数 W。
GATE_SHOULDER = 22.0

GATE = {
    'glass': 'gate-4f6880-',          # 银蓝玻璃（B178 调过的深浅）；夜里整面是像素屏，着色器画（skyline.ts gate 一类）
    'soffit': 'cbd-3d5266-ffe9bf',    # 门洞里侧：夜里一圈暖白横肋（2024 夜景、金鸡湖西夜景）
    'edge': 'cbd-8fa3b4-5a74b8',
    'mast': 'plain-c8d0d6-',
    'podium': 'low-8d969c-',          # 裙楼：深灰屋面、玻璃带（2019 航拍）
    'podiumRoof': 'plain-5d666c-',
}
GATE['face'] = lambda k, side, h0, h1: GATE['glass']
GATE['outer'] = lambda h0, h1: GATE['glass']
GATE['arch'] = lambda steep, h0, h1: GATE['soffit'] if steep else GATE['edge']
GATE['ridge'] = GATE['glass']


def gate_v2(spec):
    """gate_to_the_east 加圆肩：外半宽随高度在顶上 GATE_SHOULDER 一段里收进去。"""
    p = Part('gate')
    # 真实高度（用户 12-15 定「降到真实高度」）：屋顶 281.1 m、天线顶 301.8 m（维基）。B6 的门洞顶点 236 m 和收薄起点
    # 120 m 是照全景按 301.8 m 的楼身量出来的比例，跟着楼身按 281.1/301.8 缩：219.8 m、111.8 m；宽 188 m 是 OSM 量的，不动。
    H, W, T = 281.1, 94.0, 27.5
    APEX, ARCH, TAPER = 236.0 * H / 301.8, 32.0, 120.0 * H / 301.8
    R = GATE_SHOULDER
    arch = lambda h: 0.0 if h >= APEX else ARCH * math.sqrt(max(0.0, 1 - (h / APEX) ** 1.6))
    thick = lambda h: T if h <= TAPER else max(3.0, T * math.sqrt(max(0.0, 1 - ((h - TAPER) / (H - TAPER + 6)) ** 2)))
    outer = lambda h: W if h <= H - R else W - R + math.sqrt(max(0.0, R * R - (h - (H - R)) ** 2))
    rows = set(float(r) for r in range(0, int(APEX - 30), 12))
    rows |= set(float(r) for r in range(int(APEX - 30), int(APEX), 4))
    rows |= set(float(r) for r in range(int(APEX), int(H - R), 6))
    rows |= set(H - R + R * math.sin(math.pi / 2 * k / 6) for k in range(7))
    rows = sorted(rows)
    P = lambda u, v, h: (u, v, h)
    COLS = 8
    for i in range(len(rows) - 1):
        h0, h1 = rows[i], rows[i + 1]
        t0, t1, a0, a1, w0, w1 = thick(h0), thick(h1), arch(h0), arch(h1), outer(h0), outer(h1)
        for side in (1, -1):
            for k in range(COLS):
                v00 = side * (a0 + (w0 - a0) * k / COLS); v01 = side * (a0 + (w0 - a0) * (k + 1) / COLS)
                v10 = side * (a1 + (w1 - a1) * k / COLS); v11 = side * (a1 + (w1 - a1) * (k + 1) / COLS)
                for u in (1, -1):
                    # u 是从外面看从左到右的米数（东面从外看北在右，西面南在右），门上的竖排字不会一面反着（B260）
                    p.face([P(u * t0, v00, h0), P(u * t0, v01, h0), P(u * t1, v11, h1), P(u * t1, v10, h1)], spec['glass'], [u * v00, u * v01, u * v11, u * v10])
            p.face([P(-t0, side * w0, h0), P(t0, side * w0, h0), P(t1, side * w1, h1), P(-t1, side * w1, h1)], spec['glass'], [-t0, t0, t1, -t1])
            if h0 < APEX:
                steep = a0 - a1 > 4 * (h1 - h0)
                p.face([P(-t0, side * a0, h0), P(t0, side * a0, h0), P(t1, side * a1, h1), P(-t1, side * a1, h1)], spec['soffit'] if steep else spec['edge'], [-t0, t0, t1, -t1])
    tt, wt = thick(H), outer(H)
    p.face([P(-tt, -wt, H), P(tt, -wt, H), P(tt, wt, H), P(-tt, wt, H)], spec['glass'])
    for side in (1, -1):     # 两根天线，在圆肩里侧，顶到 301.8 m
        v, r = side * (W - R - 4), 0.9
        for k in range(4):
            c0 = (r * math.cos(k * math.pi / 2), r * math.sin(k * math.pi / 2)); c1 = (r * math.cos((k + 1) * math.pi / 2), r * math.sin((k + 1) * math.pi / 2))
            p.face([P(c0[0], v + c0[1], H), P(c1[0], v + c1[1], H), P(c1[0] * 0.3, v + c1[1] * 0.3, 301.8), P(c0[0] * 0.3, v + c0[1] * 0.3, 301.8)], spec['mast'])
    o = p.done()
    o.rotation_euler = (0, 0, 0.17)
    q = Part('gateBase')
    prism(q, simplify(ring_of('gate', 0), 1.5), 0, 18, spec['podium'], top=spec['podiumRoof'])
    q.done()


# ---------------------------------------------------------------- 苏州中心
# 七栋塔照 OSM 轮廓（圆角、椭圆平面）和高度（CTBUH：222/195/170 W 酒店/160/133/108/108 m）。
# 夜里每层楼板一道白色横线，和东方之门联成一块媒体立面（Commons「苏州金鸡湖西」夜景；lightingchina 2019 报道）：
# 立面类 lines，着色器画横线。1、2 号楼顶是斜切的（「从苏州金鸡湖景区看东方之门」左边两栋），斜 10 m。
SZC_GLASS = 'lines-7d93a8-dff0ff'
SZC_CROWN = 'cbd-9fb1c0-e6f2ff'

def slanted_top(p, r, z0, h, drop, m, ang):
    """r 从 z0 起，顶面沿 ang 方向斜：高处 h，低处 h − drop。"""
    d = (math.cos(ang), math.sin(ang))
    proj = [x * d[0] + y * d[1] for x, y in r]
    lo_, hi_ = min(proj), max(proj)
    top = [(x, y, h - drop * (hi_ - (x * d[0] + y * d[1])) / max(1e-6, hi_ - lo_)) for x, y in r]
    p.band(at(r, z0), top, m)
    p.cap(top, SZC_CROWN)

def szc_tower(key, h, slant=0.0, ang=0.0):
    p = Part(key)
    # OSM 只有十来个点；圆角照 OSM 轮廓的填充率（0.85–0.94，介于椭圆 0.79 和矩形 1 之间）换成圆角矩形。
    (cx, cy), w, d, a = obb(ring_of(key))
    r = rounded_rect(cx, cy, w, d, 0.32 * min(w, d), a, seg=5)
    if slant:
        slanted_top(p, r, 0, h, slant, SZC_GLASS, ang)
    else:
        prism(p, r, 0, h - 4, SZC_GLASS)
        prism(p, r, h - 4, h, SZC_CROWN, s0=0.97, s1=0.97, top=SZC_CROWN)
    p.done()

def szc_all():
    szc_tower('szc1', 221.6, slant=10, ang=math.radians(200))
    szc_tower('szc2', 194.7, slant=10, ang=math.radians(200))
    for key, h in (('szc3', 170.4), ('szc4', 160.3), ('szc5', 132.9), ('szc6', 107.8), ('szc7', 107.8)):
        szc_tower(key, h)
    # 商场和两块裙楼（OSM），约 28 m、24 m
    for key, h in (('szcMall', 28.0), ('szcSouth', 24.0), ('szcNorth', 24.0)):
        p = Part(key)
        prism(p, simplify(ring_of(key), 2.0), 0, h, 'low-b9c0c4-', top='plain-8a9298-')
        p.done()
    # 「未来之翼」：商场上的自由曲面玻璃屋面，长约 600 m、宽约 110 m（sbp），夜里整片全彩（Traxon，lightaz），
    # 远看是一片紫蓝的光（2024 夜景门脚下）。照 OSM 的屋面轮廓，高 36 m，起伏在 3 km 外看不出，做平。
    p = Part('szcWing')
    prism(p, simplify(ring_of('szcWing'), 2.0), 28, 36, 'cbd-c9d3d8-c8bcf0', top='cbd-c9d3d8-c8bcf0')
    p.done()


# ---------------------------------------------------------------- 环球188
# A 座 282 m、B 座 240 m（维基 Global 188），都含尖顶。方形平面、四角内凹的竖槽，金色反光玻璃带深色窗槛横带；
# 顶上三级退台的金字塔形楼冠，再一根细尖顶约占全高的一成三（Commons「Global 188 (6514954853)」2011）。
# 夜里楼冠金色（2024 夜景右边两栋）。
G188_GLASS = 'glass-9c8862-'
G188_CROWN = 'flood-8c7a58-f2c860'   # 夜里整面泛光金色（2024 夜景）

def notched(r, n):
    """方形轮廓四角各挖一个 n 米见方的槽（逆时针）。"""
    c = centroid(r)
    (cx, cy), w, d, a = obb(r)
    ca, sa = math.cos(a), math.sin(a)
    hw, hd = w / 2, d / 2
    pts = []
    for qx, qy in ((1, 1), (-1, 1), (-1, -1), (1, -1)):
        if qx * qy > 0:
            pts += [(qx * hw, qy * (hd - n)), (qx * (hw - n), qy * (hd - n)), (qx * (hw - n), qy * hd)]
        else:
            pts += [(qx * (hw - n), qy * hd), (qx * (hw - n), qy * (hd - n)), (qx * hw, qy * (hd - n))]
    return [(cx + x * ca - y * sa, cy + x * sa + y * ca) for x, y in pts]

def global188(key, H):
    p = Part(key)
    r = ring_of(key)
    spire = 0.13 * H
    roof = H - spire
    shaft = roof - 0.11 * H
    body = notched(r, 3.0)
    prism(p, body, 0, shaft, G188_GLASS)
    # 三级退台，各级是金色楼冠
    z = shaft
    for s0, s1, dz in ((1.0, 0.86, 0.045), (0.80, 0.66, 0.04), (0.58, 0.40, 0.025)):
        prism(p, body, z, z + dz * H, G188_CROWN, s0=s0, s1=s1, top=G188_CROWN)
        z += dz * H
    # 尖顶：四棱细锥
    c = centroid(body)
    base = [(c[0] + dx, c[1] + dy) for dx, dy in ((1.6, 0), (0, 1.6), (-1.6, 0), (0, -1.6))]
    tip = (c[0], c[1], H)
    for k in range(4):
        a, b = base[k], base[(k + 1) % 4]
        p.face([(a[0], a[1], z), (b[0], b[1], z), tip], 'flood-b8b0a0-f0dcb0')
    p.done()


# ---------------------------------------------------------------- 门周围别的高楼
# 外形、楼冠查不到（ISSUES B260「没资料的」）：照 OSM 轮廓直上，顶上两成收进一圈机房；夜里顶上一圈白色冠灯
# （2016、2024 夜景里多数楼只有窗灯和一圈顶灯）。高度：OSM、CTBUH（兆润 A 230，凤凰 200/145），东吴证券 222、
# 尼盛 188、宏海 151 照 fetch-skyline.mjs 的 NAMED（中文维基）。东吴证券是三角形平面（gpchicago），OSM 轮廓就是。
OTHERS = {
    'zhaorunA': (230, 'glass-8ea3b3-'), 'zhaorunB': (169, 'glass-8ea3b3-'),
    'phoenixE': (200, 'glass-9fb1be-'), 'phoenixW': (145, 'glass-9fb1be-'),
    'dongwu': (222, 'glass-7b8f9c-'), 'nisheng': (188, 'glass-88a0ad-'),
    'honghaiA': (151, 'glass-a7b6c0-'), 'jiaotong': (100, 'stone-cfc6b6-'),
}
CROWN_LINE = 'led-b0bcc4-c8d4e6'

def plain_tower(key, H, m):
    p = Part(key)
    r = simplify(ring_of(key), 1.0)
    c = min(14.0, H * 0.06)
    prism(p, r, 0, H - c, m)
    prism(p, r, H - c, H - c + 2.5, CROWN_LINE, s0=0.9, s1=0.9)
    prism(p, r, H - c + 2.5, H, m, s0=0.84, s1=0.84, top='plain-8a949c-')
    p.done()


gate_v2(GATE)
szc_all()
global188('global188a', 282.0)
global188('global188b', 240.0)
p = Part('global188mall')
prism(p, simplify(ring_of('global188mall'), 1.5), 0, 30, 'stone-cfc6b6-', top='plain-8a9298-')
p.done()
for key, (H, m) in OTHERS.items():
    plain_tower(key, H, m)

# ---------- 导出 ----------
out = os.path.normpath(os.path.join(HERE, '..', '..', 'public', 'models', 'sip-towers.glb'))
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_yup=True, export_apply=True,
                          export_normals=False, export_tangents=False, export_texcoords=True,
                          export_materials='EXPORT', export_extras=False, export_cameras=False, export_lights=False)
objs = list(bpy.context.collection.objects)
tris = sum(sum(len(f.vertices) - 2 for f in o.data.polygons) for o in objs)
print(f'SIP objects {len(objs)} triangles {tris} materials {len(MATS)} size {os.path.getsize(out)} B')
for o in objs:
    zs = [(o.matrix_world @ v.co).z for v in o.data.vertices]
    print(f'  {o.name:14s} top {max(zs):6.1f} m  faces {len(o.data.polygons)}')
