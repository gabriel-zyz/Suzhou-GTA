"""Blender background export for the East, Central and West gardens of 拙政园."""
import json
import math, random
from pathlib import Path

import bpy

ROOT = Path(__file__).resolve().parents[2]
WORLD = json.loads((ROOT / 'public/data/suzhou-mini.json').read_text())
WEST = json.loads((ROOT / 'src/world/zhuozhengWest.json').read_text())
OX, OY, ANG = WORLD['scenicGates'][:3]
C, S = math.cos(ANG), math.sin(ANG)

# The extant buildings stay on their compact-map footprints. Detail cues are from the
# 苏州园林局 description and the named buildings' Wikimedia Commons photographs.
SPECS = {
    '天泉亭': 'octagon', '秫香馆': 'hall', '芙蓉榭': 'waterside',
    '听雨轩': 'study', '远香堂': 'fragrance', '梧竹幽居': 'moon',
    '香洲': 'boat', '雪香云蔚亭': 'pavilion', '待霜亭': 'pavilion',
    '倚虹亭': 'pavilion', '绿漪亭': 'pavilion', '得真亭': 'pavilion',
    '见山阁': 'tower', '卅六鸳鸯馆': 'mandarin', '十八曼陀罗花馆': 'camellia',
    '留听阁': 'study', '倒影楼': 'tower', '浮翠阁': 'tower', '塔影亭': 'octagon',
    '宜两亭': 'octagon', '兰雪堂': 'hall', '海棠春坞': 'study', '玲珑馆': 'study',
    '小沧浪': 'waterside', '倚玉轩': 'study', '绣绮亭': 'pavilion', '玉兰堂': 'hall',
    '澈观楼': 'tower', '嘉实亭': 'pavilion', '志清意远': 'study',
}

COLOURS = {
    'timber': (79, 55, 43), 'lacquer': (88, 54, 40), 'shade': (58, 44, 37),
    'plaster': (211, 207, 193), 'stone': (138, 134, 121), 'stoneDark': (99, 100, 92),
    'glass': (66, 78, 78), 'blue': (77, 96, 128), 'paper': (104, 92, 76),
    'roof': (59, 60, 57), 'tile': (71, 71, 67), 'ridge': (53, 54, 51),
    'lacquerBlack': (54, 43, 39), 'hallFloor': (111, 107, 98),
    'clearPane': (172, 188, 177), 'bluePane': (68, 97, 174), 'lacquerPanel': (107, 76, 42),
    'porcelain': (199, 206, 183), 'porcelainBlue': (70, 95, 128), 'stalk': (76, 113, 57),
    'blossom': (182, 100, 121), 'lattice': (255, 255, 255), 'pebble': (255, 255, 255),
    'tileGrey': (65, 66, 62), 'redLattice': (128, 50, 38), 'whitePaper': (214, 208, 190), 'stoneOld': (121, 116, 101), 'stoneMoss': (96, 99, 84), 'stoneLight': (157, 152, 137), 'earth': (92, 86, 64),
}
bpy.ops.wm.read_factory_settings(use_empty=True)
parts = {}
WATER = [list(zip(w['p'][::2], w['p'][1::2])) for w in WORLD['water']['polys']]


def in_ring(x, y, ring):
    inside = False
    for (ax, ay), (bx, by) in zip(ring, ring[1:] + ring[:1]):
        if (ay > y) != (by > y) and x < ax + (y - ay) * (bx - ax) / (by - ay):
            inside = not inside
    return inside


def over_water(points):
    """Any corner or the middle of a map footprint over a pond: its base goes down to the pond's bed (见山楼, zz q20)."""
    xs, ys = [p[0] for p in points], [p[1] for p in points]
    probes = points + [(sum(xs) / len(xs), sum(ys) / len(ys))]
    return any(in_ring(x, y, ring) for x, y in probes for ring in WATER)


FOOT = -1.6
wet = False
walkable = {}
frames = {}


def local(x, y):
    return (C*(x-OX) + S*(y-OY), -S*(x-OX) + C*(y-OY))


UVS = {}


def face(material, points, up=False, uv=None):
    """uv: the face's corners' picture coordinates (the hall windows' lattice, ISSUES B220), in the order of points."""
    vertices, faces = parts.setdefault((key, material), ([], []))
    i = len(vertices)
    vertices.extend((CX+TX*x-TY*y, CY+TY*x+TX*y, z) for x, y, z in points)
    if uv is not None:
        UVS.setdefault((key, material), {}).update({i+k: tuple(t) for k, t in enumerate(uv)})
    if up and len(points) >= 3:
        (a,b,_),(c,d,_),(e,f,_) = points[:3]
        if (c-a)*(f-b)-(d-b)*(e-a) < 0:
            points = points[::-1]
            faces.append(tuple(range(i+len(points)-1, i-1, -1)))
            return
    faces.append(tuple(range(i, i+len(points))))


def at(x,y):
    return [round(CX+TX*x-TY*y,3),round(CY+TY*x+TX*y,3)]


def crossing_surface(ring, y, walls):
    walkable[key]={'ring':[at(x,z) for x,z in ring], 'y':y,
                   'walls':[[*at(x,z),*at(a,b),h] for (x,z),(a,b),h in walls]}


def box(material, x0, x1, y0, y1, z0, z1):
    points = [(x,y,z) for z in (z0,z1) for x,y in ((x0,y0),(x1,y0),(x1,y1),(x0,y1))]
    for ids in ((3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)):
        face(material,[points[i] for i in ids])


def prism(material, ring, z0, z1):
    face(material, [(x,y,z0) for x,y in ring[::-1]])
    face(material, [(x,y,z1) for x,y in ring], up=True)
    for (x,y),(a,b) in zip(ring,ring[1:]+ring[:1]):
        face(material,[(x,y,z0),(a,b,z0),(a,b,z1),(x,y,z1)])


def hip_gable(width, depth, eave, rise, sweep_up=None, gable_mat='lacquer', break_t=0.45):
    """A true 歇山 (hip-and-gable): the front and back slopes run out to the gable plane above the break, the end slopes stop
    at the break, a vertical gable (山花) fills the end between the break and the ridge, and the ridge runs gable to gable
    with its ends turned up (吻). Before, roof(xieshan=True) was a hip with a white triangle stood out past the ridge's
    end, so from the long side it read as a plain hip (远香堂, both judges 第五轮 12; ISSUES B221).
    Each slope is laid row by row, so the corners sweep up (发戗) as in roof()."""
    x, y = width/2, depth/2
    crest = 0.035
    lift = sweep_up if sweep_up is not None else min(0.5, 0.11*max(x, y)+0.16)
    gx = x - min(y*0.55, x*0.42)          # the gable plane, in from the end eave
    def profile(t):
        return rise*(0.28*t+0.72*t*t)
    t0 = break_t
    yg = y*(1-t0) + crest*t0              # the break line's distance from the ridge
    zg = eave + profile(t0)
    top = eave + profile(1)
    def sweep(s, t):
        c = max(0.0, abs(s*2-1)-0.30)/0.70
        return c**2.0*(1-t)**1.5
    rows = [0, t0*0.34, t0*0.68, t0, t0+(1-t0)*0.34, t0+(1-t0)*0.68, 1]
    # Front and back slopes: half length L(t) from the eave's x to the gable's gx at the break, then gx to the ridge.
    def long_pt(sg, s, t, extra=0.0):
        L = x + (gx - x)*min(t/t0, 1.0)
        v = sg*(y*(1-t) + crest*t)
        w = sweep(s, t) if t < t0 else 0.0
        u = (-L + 2*L*s)*(1+0.06*w)
        return (u, v*(1+0.06*w), eave + profile(t) + lift*w + extra)
    count = max(8, round(2*x/0.45))
    for sg in (-1, 1):
        for i in range(count):
            f, g = i/count, (i+1)/count
            for t, u in zip(rows, rows[1:]):
                q = [long_pt(sg, f, t), long_pt(sg, g, t), long_pt(sg, g, u), long_pt(sg, f, u)]
                face('roof', q if sg < 0 else q[::-1], up=True)
            face('ridge', [long_pt(sg, f, 0), long_pt(sg, g, 0), long_pt(sg, g, 0, -0.1), long_pt(sg, f, 0, -0.1)])
    # End slopes: from the end eave up to the break line under the gable.
    def end_pt(se, s, t, extra=0.0):
        k = t/t0
        X = x*(1-k) + gx*k
        W = y*(1-k) + yg*k
        w = sweep(s, t)
        v = (-W + 2*W*s)*(1+0.06*w)
        return (se*X*(1+0.06*w), v, eave + profile(t) + lift*w + extra)
    ecount = max(6, round(2*y/0.45))
    erows = [0, t0*0.34, t0*0.68, t0]
    for se in (-1, 1):
        for i in range(ecount):
            f, g = i/ecount, (i+1)/ecount
            for t, u in zip(erows, erows[1:]):
                q = [end_pt(se, f, t), end_pt(se, g, t), end_pt(se, g, u), end_pt(se, f, u)]
                face('roof', q if se > 0 else q[::-1], up=True)
            face('ridge', [end_pt(se, f, 0), end_pt(se, g, 0), end_pt(se, g, 0, -0.1), end_pt(se, f, 0, -0.1)])
        # 山花: the gable, both faces, with a dark board (博风) along its two rakes.
        tri = [(se*gx, -yg, zg), (se*gx, yg, zg), (se*gx, 0, top+0.02)]
        face(gable_mat, tri)
        face(gable_mat, tri[::-1])
        for sg in (-1, 1):
            a, b = (se*(gx+0.03), sg*yg, zg), (se*(gx+0.03), 0, top+0.04)
            face('ridge', [a, b, (b[0], b[1], b[2]+0.16), (a[0], a[1], a[2]+0.16)])
            face('ridge', [(a[0], a[1], a[2]+0.16), (b[0], b[1], b[2]+0.16), b, a])
        box('ridge', se*gx-0.06, se*gx+0.06, -yg-0.05, yg+0.05, zg-0.04, zg+0.06)
        # Hip ribs (戗脊) from each corner up to the break, turning up at the tip.
        for sg in (-1, 1):
            rib = [end_pt(se, 0 if sg < 0 else 1, t, 0.06+0.14*(1-t/t0)**3) for t in [t0*i/6 for i in range(7)]]
            for p, q in zip(rib, rib[1:]):
                du, dv = q[0]-p[0], q[1]-p[1]
                L = math.hypot(du, dv) or 1
                nx, ny = -dv/L*0.06, du/L*0.06
                face('ridge', [(p[0]+nx, p[1]+ny, p[2]+0.05), (q[0]+nx, q[1]+ny, q[2]+0.05), (q[0]-nx, q[1]-ny, q[2]+0.05), (p[0]-nx, p[1]-ny, p[2]+0.05)], up=True)
                face('ridge', [(p[0]+nx, p[1]+ny, p[2]-0.04), (q[0]+nx, q[1]+ny, q[2]-0.04), (q[0]+nx, q[1]+ny, q[2]+0.05), (p[0]+nx, p[1]+ny, p[2]+0.05)])
                face('ridge', [(q[0]-nx, q[1]-ny, q[2]-0.04), (p[0]-nx, p[1]-ny, p[2]-0.04), (p[0]-nx, p[1]-ny, p[2]+0.05), (q[0]-nx, q[1]-ny, q[2]+0.05)])
    # The main ridge from gable to gable, its two ends turned up (吻).
    box('ridge', -gx-0.12, gx+0.12, -0.1, 0.1, top-0.03, top+0.2)
    for se in (-1, 1):
        # Each end a curled tail (哺鸡/纹头脊), one flat piece standing on the ridge, not stepped blocks.
        tail = [(-0.42, 0.2), (0.12, 0.2), (0.2, 0.36), (0.16, 0.56), (0.04, 0.66), (-0.04, 0.58), (0.04, 0.46), (-0.12, 0.34)]
        pts = [(se*(gx+u), top+z) for u, z in tail]
        for yy in (-0.06, 0.06):
            ring = [(u, yy, z) for u, z in pts]
            face('ridge', ring if (yy > 0) == (se > 0) else ring[::-1])
        for (u0, z0), (u1, z1) in zip(pts, pts[1:]+pts[:1]):
            face('ridge', [(u0, -0.06, z0), (u1, -0.06, z1), (u1, 0.06, z1), (u0, 0.06, z0)])


def roof(width, depth, eave, rise, hipped=True, n=4, gable=None, xieshan=False, juan=False, sweep_up=None, skirt=0.035, gable_mat='plaster', half=False):
    """Swept eaves and raised cover tiles, with the roof slopes split at the ridge. A roof that isn't hipped runs its
    slopes out past the end walls, and the white gable stands on the end wall (gable: the wall's (half width, half
    depth)), not out at the eaves wider than the wall (海棠春坞, zz q19; ISSUES B216).
    The corners sweep up and out (发戗): the eave rises along its last third to a lifted corner and the corner stands out
    past the eave line, and each hip carries a rib (戗脊) that turns up at its tip; before this the eaves read flat (ISSUES
    B218, 建筑通用 25). juan: a rolled ridge (卷棚), the two slopes meeting over a round crest, no ridge box (芙蓉榭 etc.)."""
    x,y=width/2,depth/2
    crest=min(0.24,y*0.16) if juan else 0.035
    lift=sweep_up if sweep_up is not None else min(0.42,0.11*max(x,y)+0.12)
    if n > 4:
        phase=math.pi/4
        outer=[(x*math.cos(i*math.tau/n+phase),y*math.sin(i*math.tau/n+phase)) for i in range(n)]
        inner=[(u*skirt,v*skirt) for u,v in outer]
    else:
        outer=[(-x,-y),(x,-y),(x,y),(-x,y)]
        h=x*0.65 if hipped else x
        if juan: h=max(h,x-y*0.55) if hipped else h
        inner=[(-h,-crest),(h,-crest),(h,crest),(-h,crest)]
    def sweep(s,t):
        # How far a point of a slope's eave (s along it, t up the slope) is lifted and pushed out by the corner's sweep.
        c=max(0.0,abs(s*2-1)-0.34)/0.66
        return c**2.2*(1-t)**1.6
    def profile(t):
        return rise*(0.28*t+0.72*t*t) if not juan else rise*(0.36*t+0.64*t*t)-0.06*rise*t**6
    for k in range(len(outer)):
        a,b=outer[k],outer[(k+1)%len(outer)]
        c,d=inner[k],inner[(k+1)%len(inner)]
        # half: only the front half (x < 0) of a hipped roof, its ridge against a wall at x = 0 (涵青亭, a 半亭: the whole
        # roof pressed flat into the wall left torn slopes and ribs sticking out, zz q26, ISSUES B220).
        if half and k==1:
            continue
        if not hipped and k%2:
            gx,gy=gable or (x-0.38,y-0.42)
            g=gx if a[0]>0 else -gx
            s0=(g+x)/(2*x)
            # Up the underside of the near slope from the wall's face to the ridge, and down the far one.
            edge=[]
            for sign in (-1,1):
                t0=(y-gy)/(y-crest)
                ts=[t0+(1-t0)*i/6 for i in range(7)]
                run=[(g,sign*(y*(1-t)+crest*t),eave+profile(t)-0.05) for t in ts]
                edge+=run if sign<0 else run[::-1]
            outline=[(g,-gy,eave-0.12)]+edge+[(g,gy,eave-0.12)]
            face('plaster',outline)
            face('plaster',outline[::-1])
            continue
        count=max(6,round(math.dist(a,b)/0.45))
        span=(0,count)
        if half and k in (0,2):
            span=(0,count//2) if k==0 else (count-count//2,count)
        def point(s,t,lift_=0):
            u=(a[0]*(1-s)+b[0]*s)*(1-t)+(c[0]*(1-s)+d[0]*s)*t
            v=(a[1]*(1-s)+b[1]*s)*(1-t)+(c[1]*(1-s)+d[1]*s)*t
            w=sweep(s,t) if hipped or n>4 else 0
            out=1+0.07*w
            return (u*out,v*out,eave+profile(t)+lift*w+lift_)
        for i in range(*span):
            f,g=i/count,(i+1)/count
            for j in range(4):
                t,u=j/4,(j+1)/4
                # The tiles are the town's 小青瓦 picture, laid by the game along each slope (gardenRoofs.ts): the raised
                # strips that were here read as corrugated sheet and fanned out from the corners (ISSUES B220).
                face('roof',[point(f,t),point(g,t),point(g,u),point(f,u)],up=True)
            front=[point(f,0),point(g,0),point(g,0,-0.09),point(f,0,-0.09)]
            face('ridge',front)
        if (hipped or n>4) and not (half and k in (1,2)):
            # The hip rib from the corner up to the ridge, turning up a little more at its tip.
            ts=[i/6 for i in range(7)]
            rib=[point(0,t,0.05+0.10*(1-t)**3) for t in ts]
            for p,q in zip(rib,rib[1:]):
                du,dv=q[0]-p[0],q[1]-p[1]
                L=math.hypot(du,dv) or 1
                nx,ny=-dv/L*0.055,du/L*0.055
                face('ridge',[(p[0]+nx,p[1]+ny,p[2]+0.05),(q[0]+nx,q[1]+ny,q[2]+0.05),(q[0]-nx,q[1]-ny,q[2]+0.05),(p[0]-nx,p[1]-ny,p[2]+0.05)],up=True)
                face('ridge',[(p[0]+nx,p[1]+ny,p[2]-0.03),(q[0]+nx,q[1]+ny,q[2]-0.03),(q[0]+nx,q[1]+ny,q[2]+0.05),(p[0]+nx,p[1]+ny,p[2]+0.05)])
                face('ridge',[(q[0]-nx,q[1]-ny,q[2]-0.03),(p[0]-nx,p[1]-ny,p[2]-0.03),(p[0]-nx,p[1]-ny,p[2]+0.05),(q[0]-nx,q[1]-ny,q[2]+0.05)])
    if xieshan and hipped and n==4:
        # 歇山: a white gable (山花) standing on each hipped end below the ridge, so the roof reads as hip-and-gable, not a
        # plain hip (远香堂 etc., zz q14: "屋顶平，看不出歇山"; ISSUES B217).
        t0=0.5
        zg=eave+profile(t0)
        yg=y*(1-t0)+crest*t0
        for sg in (-1,1):
            gx=sg*(h+0.3*(x-h))
            top=[(gx,0,eave+rise+0.03)] if not juan else [(gx,crest*0.9,eave+rise+0.02),(gx,0,eave+rise+0.06),(gx,-crest*0.9,eave+rise+0.02)]
            tri=[(gx,-yg,zg),(gx,yg,zg)]+top[::-1]
            face(gable_mat,tri)
            face(gable_mat,tri[::-1])
            box('ridge',gx-0.05,gx+0.05,-yg-0.04,yg+0.04,zg-0.03,zg+0.05)
    if n>4:
        cap=[(0.13*math.cos(i*math.tau/n),0.13*math.sin(i*math.tau/n)) for i in range(n)]
        if skirt<0.2: prism('ridge',cap,eave+rise-0.02,eave+rise+0.22)
    elif juan:
        # The rolled crest: tiles carried over the ridge on a half round between the two slopes' tops.
        z0=eave+profile(1)
        arc=[(crest*math.cos(a),z0+crest*0.55*math.sin(a)) for a in [math.pi*i/6 for i in range(7)]]
        for (v0,z1),(v1,z2) in zip(arc,arc[1:]):
            face('roof',[(-h,v1,z2),(h,v1,z2),(h,v0,z1),(-h,v0,z1)],up=True)
            face('roof',[(-h,v0,z1),(h,v0,z1),(h,v1,z2),(-h,v1,z2)])
        for e in (-h,h):
            face('ridge',[(e,v,z) for v,z in arc]+[(e,-crest,z0-0.06),(e,crest,z0-0.06)][::-1])
    else:
        box('ridge',-h,0 if half else h,-0.09,0.09,eave+rise-0.03,eave+rise+0.14)


def courses(x0,x1,y0,y1,z0,z1):
    """A base of old irregular stone down to the pond bed, not one plain block or modern square bricks (见山楼、香洲,
    ISSUES B217, B219): courses of uneven height, blocks of uneven length in three weathered greys, a little proud of
    each other, dark joints between."""
    rnd=random.Random(round(x0*7+y0*13+z0*29))
    greys=('stone','stoneOld','stoneDark','stoneMoss')
    z,k=z0,0
    while z<z1-0.01:
        top=min(z1,z+rnd.uniform(0.22,0.36))
        box('shade',x0+0.01,x1-0.01,y0+0.01,y1-0.01,z,top)
        for a,b,c,horizontal in ((x0,x1,y0,True),(x0,x1,y1,True),(y0,y1,x0,False),(y0,y1,x1,False)):
            j=a
            while j<b-0.05:
                J=min(b,j+rnd.uniform(0.38,0.95))
                if b-J<0.25: J=b
                e=rnd.uniform(0.0,0.03)
                g=greys[rnd.randrange(4)]
                lo,hi=z+0.018,top-0.018
                o=0.012+e
                if horizontal: box(g,j+0.014,J-0.014,c-o,c+o,lo,hi)
                else: box(g,c-o,c+o,j+0.014,J-0.014,lo,hi)
                j=J
        z,k=top,k+1


def screen(x0,x1,y,z0,z1,material='glass',lattice='timber'):
    if material=='glass':
        # 长窗: the garden halls' lattice picture (dark timber over paper, a little glass), two leaves each 0.87 m,
        # both faces, on a dark frame; before, five bars over a dark pane read as a modern window (ISSUES B220).
        box('shade',x0,x1,y-0.03,y+0.03,z0,z1)
        k=max(1,round((x1-x0)/0.87))
        for i in range(k):
            a,b=x0+(x1-x0)*i/k,x0+(x1-x0)*(i+1)/k
            for side in (-1,1):
                q=[(a,y+side*0.034,z0),(b,y+side*0.034,z0),(b,y+side*0.034,z1),(a,y+side*0.034,z1)]
                uv=[(0.086,0.42),(0.5,0.42),(0.5,2.81),(0.086,2.81)]
                face('lattice',q if side<0 else q[::-1],uv=uv if side<0 else uv[::-1])
        return
    box('shade' if lattice=='timber' else lattice,x0,x1,y-0.04,y+0.04,z0,z1)
    box(material,x0+0.04,x1-0.04,y-0.052,y+0.052,z0+0.06,z1-0.06)
    for s in ((0.12,0.25,0.38,0.5,0.62,0.75,0.88) if material in ('paper','whitePaper') else (0.18,0.36,0.5,0.64,0.82)):
        x=x0+(x1-x0)*s
        box(lattice,x-0.021,x+0.021,y-0.064,y+0.064,z0,z1)
    # 拙政园: window lattice (长窗) across the pane in rows as well, so a hall front reads as leaves of lattice over
    # glass, not a curtain wall (zz q14 q43, ISSUES B216).
    for s in (0.16,0.33,0.5,0.67,0.84):
        z=z0+(z1-z0)*s
        box(lattice,x0,x1,y-0.065,y+0.065,z-0.021,z+0.021)


def hall(w,d,h,style):
    eave=h*0.70
    x,y=w/2,d/2
    if style=='tower' and wet:
        # A tower standing in the pond (见山楼) comes down to the water as its own white wall over a low dark stone band at
        # the waterline (zz_ylj_06), not a 1.6 m plinth of masonry (第五轮 16 B: 坐在一大块砖石台上; ISSUES B221).
        box('stoneDark',-x,x,-y,y,FOOT,-1.2)
        courses(-x,x,-y,y,-1.2,-0.95)
        box('plaster',-x+0.03,x-0.03,-y+0.03,y-0.03,-0.95,0.11)
        box('shade',-x,x,-y,y,0.03,0.11)
    elif style in ('waterside','boat') or wet:
        courses(-x,x,-y,y,FOOT,0.11)
    else:
        box('stoneDark',-x,x,-y,y,-0.28,0.11)
    box('stone',-x,x,-y,y,0.10,0.24)
    col='lacquer' if style in ('boat','tower','waterside') else 'timber'
    bays=5 if style in ('fragrance','hall','mandarin','camellia') else 3
    span=(w-0.22)/bays
    for side in (-1,1):
        front=side*(y-0.11)
        for i in range(bays+1):
            u=-x+0.11+i*span
            box(col,u-0.075,u+0.075,front-0.083,front+0.083,-0.95 if style=='tower' and wet else 0.24,eave+0.04)
        if style not in ('waterside','boat'):
            for i in range(bays):
                u=-x+0.11+i*span
                box('timber',u+0.08,u+span-0.08,front-0.053,front+0.053,0.25,1.08)
                screen(u+0.09,u+span-0.09,front,1.08,eave-0.35,
                       'blue' if style in ('mandarin','camellia') else 'paper' if style=='hall' else 'glass')
        else:
            box(col,-x+0.1,x-0.1,front-0.05,front+0.05,0.73,0.81)
            for i in range(max(2,round(w/0.35))):
                u=-x+0.2+i*(w-0.4)/max(2,round(w/0.35))
                box(col,u-0.019,u+0.019,front-0.036,front+0.036,0.25,0.75)
        box('shade',-x,x,front-0.1,front+0.1,eave-0.26,eave)
    for side in (-1,1):
        u=side*(x-0.08)
        if style not in ('waterside','boat'):
            box('plaster',u-0.07,u+0.07,-y+0.12,y-0.12,0.27,eave-0.1)
        box(col,u-0.085,u+0.085,-y,y,eave-0.24,eave)
    if style in ('tower','boat'):
        box('plaster',-x*0.84,x*0.84,-y*0.78,y*0.78,eave-0.08,eave+0.9)
        # Upper floor: red lattice over white paper all round (见山楼 zz_ylj, 倒影楼; zz q16: dark glass grid, q22: a
        # white box from the sides; ISSUES B219).
        for side in (-1,1):
            screen(-x*0.67,x*0.67,side*y*0.8,eave+0.1,eave+0.8,'whitePaper','redLattice')
            turned(lambda: screen(-y*0.6,y*0.6,-side*x*0.86,eave+0.1,eave+0.8,'whitePaper','redLattice'))
        roof(w+0.76,d+0.72,eave-0.08,0.45)
        roof(w*0.94,d*0.95,eave+0.9,max(0.48,h-eave-0.58),xieshan=True)
    else:
        # 卅六鸳鸯馆 and 十八曼陀罗花馆 (its south half) are under a hip-and-gable roof (zz_ylj; zz q21: its plain gable read as a big white triangle, B219).
        if style in ('waterside','fragrance','mandarin','camellia') or key=='倚玉轩':
            # (倚玉轩 too: its plain gabled roof read as corrugated sheet with straight eaves, 第五轮 B 25; ISSUES B221.)
            hip_gable(w+0.76,d+0.84,eave,max(0.7,h-eave))
        else:
            roof(w+0.76,d+0.84,eave,max(0.7,h-eave),style!='study',gable=(x-0.08,y-0.12))


def pavilion(w,d,h,n):
    ring=[((w/2)*math.cos(math.tau*i/n+math.pi/4),(d/2)*math.sin(math.tau*i/n+math.pi/4)) for i in range(n)]
    if n==4:
        ring=[(-w/2,-d/2),(w/2,-d/2),(w/2,d/2),(-w/2,d/2)]
    prism('stone',ring,FOOT if wet else -0.24,0.17)
    eave=max(2.55,h*0.73)
    walls=[]
    for x,y in ring:
        x,y=x*0.83,y*0.83
        box('stone',x-0.115,x+0.115,y-0.115,y+0.115,0.17,0.30)
        box('lacquer',x-0.062,x+0.062,y-0.062,y+0.062,0.28,eave)
        corners=[(x-0.07,y-0.07),(x+0.07,y-0.07),(x+0.07,y+0.07),(x-0.07,y+0.07)]
        walls.extend((a,b,eave) for a,b in zip(corners,corners[1:]+corners[:1]))
    crossing_surface(ring,0.17,walls)
    if key=='天泉亭':
        # 重檐: the lower eave is a skirt round a short eight-sided upper storey, the upper roof over that (zz q10: the
        # lower roof was a whole cone whose top came through the upper one, a crumpled look; ISSUES B219).
        k=0.6
        roof(w+0.58,d+0.58,eave,0.5,n=n,skirt=k)
        drum=[(x*k*1.0,y*k*1.0) for x,y in [((w+0.58)/2*math.cos(math.tau*i/n+math.pi/4),(d+0.58)/2*math.sin(math.tau*i/n+math.pi/4)) for i in range(n)]]
        prism('lacquer',drum,eave+0.3,eave+0.5)
        prism('plaster',[(x*0.97,y*0.97) for x,y in drum],eave+0.5,eave+0.95)
        for x,y in drum:
            box('lacquer',x-0.05,x+0.05,y-0.05,y+0.05,eave+0.45,eave+1.0)
        roof(w*0.78,d*0.78,eave+0.95,0.85,n=8)
    else:
        roof(w+0.58,d+0.58,eave,max(0.65,h-eave),n=n)


def moon_pavilion(w,d,h):
    # The four round openings are cut into the surrounding white panels.
    box('stone',-w/2,w/2,-d/2,d/2,FOOT if wet else -0.2,0.10)
    walls=[]
    for k in range(4):
        width,depth=(w,d) if k%2==0 else (d,w)
        y=-depth/2+0.07; eave=2.65; r=min(0.88,width*0.32); zc=r+0.12
        def turn(u,v,z):
            for _ in range(k): u,v=-v,u
            return (u,v,z)
        for a,b in ((-width/2,-r*0.68),(r*0.68,width/2)):
            walls.append((turn(a,y,0)[:2],turn(b,y,0)[:2],eave))
        for j in range(32):
            a,b=math.tau*j/32,math.tau*(j+1)/32
            def c(a): return (r*math.cos(a),zc+r*math.sin(a))
            def edge(a):
                x,z=math.cos(a),math.sin(a)
                t=min((width/2)/max(1e-6,abs(x)),(eave-zc)/max(1e-6,z) if z>0 else zc/max(1e-6,-z))
                return (x*t,zc+z*t)
            p,q,c0,d0=c(a),c(b),edge(a),edge(b)
            for v in (y-0.045,y+0.045):
                f=[turn(u,v,z) for u,z in (p,c0,d0,q)]
                face('plaster',f if v<y else f[::-1])
            face('stone',[turn(p[0],y-0.045,p[1]),turn(q[0],y-0.045,q[1]),turn(q[0],y+0.045,q[1]),turn(p[0],y+0.045,p[1])])
    roof(w+0.71,d+0.71,2.62,max(0.7,h-2.62))
    crossing_surface([(-w/2,-d/2),(w/2,-d/2),(w/2,d/2),(-w/2,d/2)],0.10,walls)


def frame(points):
    i=max(range(len(points)),key=lambda i:math.dist(points[i-1],points[i]))
    a,b=points[i-1],points[i]
    ux,uy=((b[j]-a[j])/math.dist(a,b) for j in (0,1))
    if ux < 0: ux,uy=-ux,-uy
    u=[x*ux+y*uy for x,y in points];v=[y*ux-x*uy for x,y in points]
    px,py=(min(u)+max(u))/2,(min(v)+max(v))/2
    return px*ux-py*uy,px*uy+py*ux,ux,uy,max(u)-min(u),max(v)-min(v)


def mix(a, b, t):
    return tuple(x+(y-x)*t for x,y in zip(a,b))


def unit(a, b):
    length=math.dist(a,b)
    return tuple((y-x)/length for x,y in zip(a,b))


def beam(material, a, b, width, z0, z1):
    dx,dy=unit(a,b)
    x,y=-dy*width/2,dx*width/2
    prism(material,[(a[0]+x,a[1]+y),(a[0]-x,a[1]-y),(b[0]-x,b[1]-y),(b[0]+x,b[1]+y)],z0,z1)


def circle(x,y,r,n=16):
    return [(x+r*math.cos(a*math.tau/n),y+r*math.sin(a*math.tau/n)) for a in range(n)]


def post(x,y,bottom,top,walls,r=0.09):
    prism('stoneDark',circle(x,y,r*1.46,8),bottom,bottom+0.16)
    ring=circle(x,y,r,8)
    prism('timber',ring,bottom+0.16,top)
    walls.extend((a,b,top) for a,b in zip(ring,ring[1:]+ring[:1]))


def tiled_slope(point,tiles,rows=6):
    for i in range(tiles):
        u,v=i/tiles,(i+1)/tiles
        m=u+(v-u)*0.42
        for j in range(rows):
            s,t=j/rows,(j+1)/rows
            face('roof',[point(u,s),point(v,s),point(v,t),point(u,t)],up=True)
        face('ridge',[point(u,0),point(v,0),point(v,0,-0.10),point(u,0,-0.10)])


def fan_window(a,b,z0,z1):
    # The opening widens toward its curved upper edge, edged in dressed stone.
    width=math.dist(a,b)
    def point(t,z):
        return (*mix(a,b,t),z)
    def band(lo,hi,z0,z1):
        beam('plaster',mix(a,b,lo),mix(a,b,hi),0.17,z0,z1)
    def lining(t,r,z,Z):
        p,q=mix(a,b,t),mix(a,b,r)
        dx,dy=unit(a,b)
        return [(p[0]+dy*0.09,p[1]-dx*0.09,z),(q[0]+dy*0.09,q[1]-dx*0.09,Z),
                (q[0]-dy*0.09,q[1]+dx*0.09,Z),(p[0]-dy*0.09,p[1]+dx*0.09,z)]
    # The head bows up between the two radiating jambs.
    bottom,top=1.02,1.94
    lower,upper=min(0.23,0.34/width), min(0.42,0.68/width)
    left=[(0.5-lower,bottom),(0.5-upper,top-0.15)]
    right=[(0.5+lower,bottom),(0.5+upper,top-0.15)]
    def shell(q):
        dx,dy=unit(a,b)
        for sign in (-1,1):
            f=[(x+sign*dy*0.085,y-sign*dx*0.085,z) for t,z in q for x,y,_ in [point(t,z)]]
            face('plaster',f if sign<0 else f[::-1])
    shell([(0,bottom),(0,top),(left[1][0],top),left[1],left[0]])
    shell([right[0],right[1],(right[1][0],top),(1,top),(1,bottom)])
    for i in range(12):
        t,r=i/12,(i+1)/12
        u,v=0.5-upper+2*upper*t,0.5-upper+2*upper*r
        h,H=top-0.15*(2*t-1)**2,top-0.15*(2*r-1)**2
        if max(top-h,top-H)>0.0001:
            shell([(u,h),(u,top),(v,top),(v,H)])
        face('stoneLight',lining(u,v,h,H))
        u,v=0.5-lower+2*lower*t,0.5-lower+2*lower*r
        h,H=bottom+0.16*(1-(2*t-1)**2),bottom+0.16*(1-(2*r-1)**2)
        shell([(u,bottom),(u,h),(v,H),(v,bottom)])
        face('stoneLight',lining(u,v,h,H))
    face('stoneLight',lining(*[p[0] for p in left],bottom,top-0.15))
    face('stoneLight',lining(*[p[0] for p in right],bottom,top-0.15))
    band(0,1,z0,bottom)
    band(0,1,top,z1)


def lifted(L, draw):
    """Draws with everything of this key raised by L (the parts, its walkable floor and wall tops)."""
    before = {k: len(v[0]) for k, v in parts.items() if k[0] == key}
    draw()
    for k, (verts, _) in parts.items():
        if k[0] != key:
            continue
        for i in range(before.get(k, 0), len(verts)):
            x, y, z = verts[i]
            verts[i] = (x, y, z + L)
    spec = walkable[key]
    spec['y'] = round(spec['y'] + L, 3)
    spec['walls'] = [[*w[:4], round(w[4] + L, 3)] for w in spec['walls']]


# (0.75: up on a rockery, not a kerb's height over the lawn: 第五轮 20 A, 坐在平地草坪上; ISSUES B221.)
FAN_LIFT = 0.75


def fan_seat():
    """与谁同坐轩 seated up on a whitewashed plinth over the rocks by the water (zz_commons_03, zz_ylj_07; zz q20: it stood
    on the flat lawn, ISSUES B220): the pavilion raised FAN_LIFT, its plinth under it, two steps up at its landward door."""
    global key
    angle=math.radians(34)
    def radial(a,r):
        return (r*math.sin(a),-2.5+r*math.cos(a))
    front=[radial(-angle+2*angle*i/18,4.12) for i in range(19)]
    ring=list(reversed(front+[radial(a,1.19) for a in (angle,-angle)]))
    cx_,cy_=sum(x for x,_ in ring)/len(ring),sum(y for _,y in ring)/len(ring)
    # (A little wider than the pavilion's walls, so no corner of them stands out over nothing: gardenModels 墙悬空.)
    prism('stoneDark',[(cx_+(x-cx_)*1.05,cy_+(y-cy_)*1.05) for x,y in ring],-0.3,0.06)
    prism('plaster',[(cx_+(x-cx_)*1.04,cy_+(y-cy_)*1.04) for x,y in ring],0.06,0.14+FAN_LIFT-0.08)
    # The landward door's two steps, out from the door's middle (the side from the back's left corner to the front's first).
    d=(-math.cos(angle),-math.sin(angle))
    mid=radial(-angle,2.655)
    along=(math.sin(-angle),math.cos(-angle))
    name=key
    for k,(y,o) in enumerate(((0.14+FAN_LIFT*0.75,0.0),(0.14+FAN_LIFT*0.5,0.42),(0.14+FAN_LIFT*0.25,0.84))):
        c=(mid[0]+d[0]*(o+0.21),mid[1]+d[1]*(o+0.21))
        q=[(c[0]+sa*along[0]*0.72+sd*d[0]*0.21,c[1]+sa*along[1]*0.72+sd*d[1]*0.21) for sa,sd in ((-1,-1),(1,-1),(1,1),(-1,1))]
        prism('stoneLight',q,-0.1,y)
        walkable[f'{name}#{k+1}']={'ring':[at(x,y_) for x,y_ in q],'y':round(y,3),'walls':[]}


def fan_pavilion():
    base,foot,eave=0.14,-2.5,2.48
    angle=math.radians(34)
    def radial(a,r,z=0):
        return (r*math.sin(a),foot+r*math.cos(a),z)
    front=[radial(-angle+2*angle*i/18,4.12)[:2] for i in range(19)]
    back=[radial(a,1.19)[:2] for a in (angle,-angle)]
    ring=list(reversed(front+back))
    walls=[]
    prism('stoneDark',ring,-0.16,0.05)
    prism('stoneLight',ring,0.05,base)
    for a,b in zip(front,front[1:]):
        beam('timber',a,b,0.24,0.46,0.54)
        beam('lacquer',a,b,0.075,0.79,0.86)
        beam('timber',a,b,0.14,2.13,2.27)
        p=mix(a,b,0.5)
        beam('lacquer',mix(a,p,0.8),mix(p,b,0.2),0.04,0.54,0.79)
        walls.append((a,b,0.86))
    for i in (0,5,13,18):
        post(*front[i],base,2.43,walls)

    # The landward side is the entrance. Both closed faces carry fan-shaped openings.
    right, left=back
    fan_window(right,front[-1],base,2.50)
    fan_window(left,right,base,2.50)
    walls.extend([(right,front[-1],2.50),(left,right,2.50)])
    side_a,side_b=mix(left,front[0],0.18),mix(left,front[0],0.82)
    for a,b in ((left,side_a),(side_b,front[0])):
        beam('plaster',a,b,0.17,base,2.50)
        walls.append((a,b,2.50))
    for x,y in (side_a,side_b):
        post(x,y,base,2.42,walls,0.075)
    beam('timber',left,front[0],0.18,2.12,2.50)
    prism('timber',ring,2.46,2.50)

    # Carved stone tea table and two drum stools sit clear of the door and water-facing aisle.
    for x,y,r,h in [(0,-1.0,0.38,0.63),(0.71,-0.68,0.18,0.34),(-0.60,-0.77,0.18,0.34)]:
        prism('stoneDark',circle(x,y,r*0.61),base,base+h-0.075)
        rim=circle(x,y,r)
        prism('stoneLight',rim,base+h-0.075,base+h)
        walls.extend((a,b,base+h) for a,b in zip(rim,rim[1:]+rim[:1]))
    crossing_surface(ring,base,walls)

    # Fan-shaped juanpeng roof: the rounded spine follows the arc. Cover tiles radiate out to the eaves.
    def roof_point(u,t,lift=0,front=True):
        outer_angle=38 if front else 64
        a=math.radians(outer_angle+(42-outer_angle)*t)*(2*u-1)
        outer=4.62 if front else 0.83
        r=outer+(2.62-outer)*t
        # Both ends of the eave swept well up (发戗, zz_commons_03; zz q20: a flat round lid, ISSUES B220).
        h=eave+0.70*(1-(1-t)**1.9)+0.62*abs(2*u-1)**3.2*(1-t)**1.5
        return radial(a,r,h+lift)
    tiled_slope(roof_point,34)
    tiled_slope(lambda u,t,lift=0: roof_point(u,t,lift,False),29)
    for i in range(20):
        a=roof_point(i/20,1)
        b=roof_point((i+1)/20,1)
        beam('ridge',a[:2],b[:2],0.13,a[2]-0.025,a[2]+0.068)
    for u in (0,1):
        for front_slope in (True,False):
            for i in range(12):
                def crest(t,across,rise):
                    x,y,z=roof_point(u,t,0,front_slope)
                    lift=0.08+0.18*(1-t)**4+0.10*t**3
                    return (x+across,y,z+lift+rise)
                t,s=i/12,(i+1)/12
                # The crest stands on the roof all the way to its tip (a solid fin down to the tiles): before, a thin strip
                # lifted with the tip floated 0.5 m over the roof, two loose horns (day-zz-fan, 第五轮 A; ISSUES B221).
                def on_roof(t,across):
                    x,y,z=roof_point(u,t,0,front_slope)
                    return (x+across,y,z-0.03)
                for across,mat in ((-0.047,'stoneDark'),(0.047,'stone')):
                    face(mat,[on_roof(t,across),on_roof(s,across),crest(s,across,0),crest(t,across,0)])
                face('stoneDark',[crest(t,-0.047,0),crest(s,-0.047,0),crest(s,0.047,0),crest(t,0.047,0)],up=True)


def hat_pavilion():
    base,eave=0.35,2.48
    # Two shallow rings lead up to the round, five-column pavilion.
    for radius,height in ((1.91,0.17),(1.59,base)):
        ring=circle(0,0,radius,30)
        prism('stone',ring,-0.2,height)
        if height < base:
            walkable['笠亭踏步']={'ring':[at(x,y) for x,y in ring],'y':height,'walls':[]}
    supports=circle(0,0,1.14,5)
    walls=[]
    for x,y in supports:
        post(x,y,base,eave,walls,0.083)
    for a,b in zip(supports,supports[1:]+supports[:1]):
        beam('timber',a,b,0.13,2.21,2.40)
    crossing_surface(ring,base,walls)

    def roof_point(u,t,lift=0):
        a=u*math.tau
        r=1.89*(1-t)+0.075*t
        return (r*math.cos(a),r*math.sin(a),eave+1.00*t**1.36+lift)
    tiled_slope(roof_point,62)
    for radius,bottom,height in ((0.16,3.41,0.09),(0.098,3.50,0.17),(0.052,3.67,0.10)):
        prism('ridge',circle(0,0,radius,12),bottom,bottom+height)


def west_moon_gate():
    half,depth,top=2.94,0.36,2.85
    r,zc=1.11,1.20
    sill,chord=0.09,0.39
    angles=[math.tau*i/64 for i in range(64)]
    angles+= [math.atan2(z-zc,x)%math.tau for x in (-half,half) for z in (0,top)]
    for radius in (r,r+0.14):
        half_open=math.sqrt(radius**2-(chord-zc)**2)
        angles += [math.atan2(z-zc,x)%math.tau for z in (sill,chord) for x in (-half_open,half_open)]
    angles=sorted(angles)
    for i,a in enumerate(angles):
        b=angles[(i+1)%len(angles)]
        def section(angle,rad):
            x,z=math.cos(angle),math.sin(angle)
            l=min(half/max(abs(x),1e-6),((top-zc) if z>0 else zc)/max(abs(z),1e-6))
            if rad is not None:
                l=rad
                if zc+z*rad<chord:
                    half_open=math.sqrt(rad**2-(chord-zc)**2)
                    l=min(half_open/max(abs(x),1e-6),(zc-sill)/-z)
            return (x*l,zc+z*l)
        p,q=section(a,r),section(b,r)
        e,f=section(a,r+0.14),section(b,r+0.14)
        side='stoneLight' if i%5==0 else 'stone'
        for y in (-depth,depth):
            for mat,A,B,C,D in (('plaster',e,section(a,None),section(b,None),f),(side,p,e,f,q)):
                edge=[(x,y,z) for x,z in (A,B,C,D)]
                face(mat,edge if y<0 else edge[::-1])
        face(side,[(p[0],-depth,p[1]),(q[0],-depth,q[1]),(q[0],depth,q[1]),(p[0],depth,p[1])])
    for x in (-half,half):
        face('plaster',[(x,-depth,0),(x,depth,0),(x,depth,top),(x,-depth,top)])
    box('stoneLight',-0.78,0.78,-depth-0.2,depth+0.2,-0.10,sill)
    roof(2*half+0.28,1.02,top-0.055,0.35)
    crossing_surface([(-0.66,-0.56),(0.66,-0.56),(0.66,0.56),(-0.66,0.56)],0.09,
                     [((-half,0),(-0.90,0),top),((0.90,0),(half,0),top)])


def corridor_stations(line):
    # Fillet each survey corner with a quadratic arc before sampling rafters and floor slabs.
    stations=[tuple(line[0])]
    for before,p,after in zip(line,line[1:],line[2:]):
        d=min(0.62,math.dist(before,p)/3,math.dist(after,p)/3)
        a=mix(p,before,d/math.dist(before,p))
        b=mix(p,after,d/math.dist(after,p))
        stations.extend(mix(mix(a,p,i/4),mix(p,b,i/4),i/4) for i in range(5))
    stations.append(tuple(line[-1]))
    return stations


def water_corridor(line=None, rises=None, bench=False, wave=True, walled=True, gaps=(), skip=()):
    """水廊 (zz_ylj_08, zz_commons_04; landmarks.md 拙政园 19): the long gallery hugging the West Garden's water, bending with
    the shore and rising and falling over it (波形廊): its floor climbs over two humps (RISES) and the whole section, rail,
    walls, posts and roof with it, the eave line waving more besides. Walked as one ramp per piece, each exported under
    '水廊' or '水廊#k' (ISSUES B218; flat before).
    The 中部's galleries the same way (ISSUES B223): `line` their axis in the gate frame, the white wall with lattice windows
    on the right of the way the line runs (the 水廊's land side), `rises` their humps, `bench` a timber seat rail (坐槛) all
    along the open side instead of the low white parapet the 水廊 has over the water; `wave` False: a level eave (a straight
    gallery on land); `walled` False: open both sides (空廊), a seat rail on each; `gaps`: (from, to, side) stretches of a side
    left open to step in (a bridge or a court door meeting it; side 1 the open side, -1 the wall's); `skip`: (from, to)
    stretches where a pavilion of its own stands in the gallery (倚虹亭): nothing drawn there, the walk carried on."""
    global key
    RISES_=RISES if rises is None else rises
    axis=corridor_stations(WEST['corridor'] if line is None else line)
    width,floor=0.96,0.18
    lengths=[0]
    for a,b in zip(axis,axis[1:]):
        lengths.append(lengths[-1]+math.dist(a,b))
    total=lengths[-1]
    def off(d):
        rise=0.0
        for a,b,hgt in RISES_:
            if a<d<b: rise+=hgt*(0.5-0.5*math.cos(math.tau*(d-a)/(b-a)))
        return rise
    # Interpolate section positions by distance, so posts and covering tiles keep an even spacing.
    def section(distance,across,z):
        i=next((i for i,s in enumerate(lengths[1:]) if s>=distance),len(axis)-2)
        p=mix(axis[i],axis[i+1],(distance-lengths[i])/(lengths[i+1]-lengths[i]))
        normals=[]
        for j in (i,i+1):
            dx,dy=unit(axis[max(0,j-1)],axis[min(len(axis)-1,j+1)])
            normals.append((-dy,dx))
        vx,vy=mix(*normals,(distance-lengths[i])/(lengths[i+1]-lengths[i]))
        return (p[0]+vx*across,p[1]+vy*across,z+off(distance))

    def eave(d):
        if not wave: return 2.50+off(d)
        return 2.50+off(d)+0.22*math.sin(math.tau*d/19)+0.1*math.sin(math.tau*d/9.5)
    def skipped(d,margin=0.0):
        return any(a-margin<d<b+margin for a,b in skip)
    def outside(d,D,holes):
        """The parts of [d, D] outside the holes."""
        out=[(d,D)]
        for a,b in holes:
            out=[q for x,y in out for q in ((x,min(y,a)),(max(x,b),y)) if q[1]-q[0]>0.05]
        return out
    pieces=math.ceil(total/0.17)
    # Finer stations along the floor than the survey's, so the humps are smooth underfoot.
    cuts=sorted(set([0,total]+[a+(b-a)*j/8 for a,b,_ in RISES_ for j in range(9)]))
    ds=sorted(set(lengths+cuts+[total*i/48 for i in range(49)]))
    walls=[]
    for d,D in zip(ds,ds[1:]):
        if skipped((d+D)/2): continue
        for side in (-1,1):
            a,b=section(d,side*width,floor),section(D,side*width,floor)
            # (The footing runs down into the pond along its whole length, the posts' piers with it.)
            f=[(a[0],a[1],FOOT),(b[0],b[1],FOOT),(b[0],b[1],b[2]-0.09),(a[0],a[1],a[2]-0.09)]
            face('stoneDark',f if side>0 else f[::-1])
            f=[(a[0],a[1],a[2]-0.09),(b[0],b[1],b[2]-0.09),b,a]
            face('stone',f if side>0 else f[::-1])
        face('stoneLight',[section(d,-width,floor),section(D,-width,floor),section(D,width,floor),section(d,width,floor)],up=True)
    for i in range(1,math.ceil(total/0.76)):
        d=i*0.76
        if d+0.013 >= total: break
        if skipped(d): continue
        face('stone',[section(d,-width,floor+0.003),section(d+0.013,-width,floor+0.003),
                      section(d+0.013,width,floor+0.003),section(d,width,floor+0.003)],up=True)
    for i in range(len(lengths)-1):
        for side in (-1,1):
            if side==1 or 0<i<len(lengths)-2 or not walled:
              holes=list(skip)+[(a_,b_) for a_,b_,s_ in gaps if s_==side]
              for d_,D_ in outside(lengths[i],lengths[i+1],holes):
                lo=off((d_+D_)/2)
                a,b=section(d_,side*0.86,floor)[:2],section(D_,side*0.86,floor)[:2]
                if not walled and side==-1:
                    beam('timber',a,b,0.08,0.76+lo,0.83+lo)
                    beam('lacquer',a,b,0.055,0.43+lo,0.48+lo)
                elif side==1:
                    centre=(lengths[i]+lengths[i+1])/2
                    if bench or 13<centre<19:
                        beam('timber',a,b,0.08,0.76+lo,0.83+lo)
                        beam('lacquer',a,b,0.055,0.43+lo,0.48+lo)
                    else:
                        # The low white parapet on the water side, its stone cap following the floor up and down.
                        n=max(1,round((D_-d_)/0.5))
                        for k in range(n):
                            d0,d1=d_+(D_-d_)*k/n,d_+(D_-d_)*(k+1)/n
                            # Sloping with the floor, not in steps.
                            for half,z0,z1,mat in ((0.07,0,0.68,'plaster'),(0.085,0.68,0.75,'stone')):
                                P=[section(d0,0.86-half,floor),section(d1,0.86-half,floor),section(d1,0.86+half,floor),section(d0,0.86+half,floor)]
                                face(mat,[(x,y,z+z1-floor) for x,y,z in P],up=True)
                                for (a_,b_) in ((P[0],P[1]),(P[2],P[3])):
                                    face(mat,[(a_[0],a_[1],a_[2]+z0-floor),(b_[0],b_[1],b_[2]+z0-floor),(b_[0],b_[1],b_[2]+z1-floor),(a_[0],a_[1],a_[2]+z1-floor)])
                                    face(mat,[(a_[0],a_[1],a_[2]+z1-floor),(b_[0],b_[1],b_[2]+z1-floor),(b_[0],b_[1],b_[2]+z0-floor),(a_[0],a_[1],a_[2]+z0-floor)])
                walls.append((a,b,0.86+lo))
    for side in (-1,1):
        for r0,r1 in outside(0,total,skip):
            def slope(u,t,lift=0,r0=r0,r1=r1):
                d=r0+u*(r1-r0)
                return section(d,side*1.27*(1-t),eave(d)-off(d)+0.54*t**1.7+lift)
            tiled_slope(slope,pieces if not skip else math.ceil((r1-r0)/0.17),5)
    bays=math.ceil(total/2.16)
    # Powdered lime walls on the land side, with stone lattice windows between the posts.
    def wall(d,D,z,Z,material):
        # Sloping with the floor (a flat piece per bay stood in steps, r5).
        A=[section(d,-0.89+s_,floor) for s_ in (-0.065,0.065)]
        B=[section(D,-0.89+s_,floor) for s_ in (-0.065,0.065)]
        lo,LO=off(d),off(D)
        ring=[(A[0],lo),(B[0],LO),(B[1],LO),(A[1],lo)]
        bottom=[(p_[0],p_[1],z+h) for p_,h in ring]
        top=[(p_[0],p_[1],Z+h) for p_,h in ring]
        face(material,bottom[::-1])
        face(material,top,up=True)
        for i in range(4):
            j=(i+1)%4
            face(material,[bottom[i],bottom[j],top[j],top[i]])
    for k in range(1,bays-1) if walled else ():
        d,D=total*k/bays,total*(k+1)/bays
        a,b=(d+D)/2-0.38,(d+D)/2+0.38
        e=min(eave(d),eave(D))-0.07-off((d+D)/2)
        if any(x<D and d<y for x,y in skip):
            # A bay the pavilion cuts into: plain wall up to it, no window.
            for q0,q1 in outside(d,D,skip):
                wall(q0,q1,FOOT,0.36,'stoneDark')
                wall(q0,q1,0.36,e,'plaster')
                walls.append((section(q0,-0.89,floor)[:2],section(q1,-0.89,floor)[:2],e+off((q0+q1)/2)))
            continue
        for q0,q1 in ((d,a),(a,b),(b,D)):
            # (Its footing goes down under the floor, so the wall stands on something all along the humps.)
            wall(q0,q1,FOOT,0.36,'stoneDark')
            wall(q0,q1,0.36,1.16,'plaster')
            wall(q0,q1,1.87,e,'plaster')
        wall(d,a,1.16,1.87,'plaster')
        wall(b,D,1.16,1.87,'plaster')
        for h in (1.16,1.82):
            wall(a,b,h,h+0.045,'stoneLight')
        for q in (a,b-0.045):
            wall(q,q+0.045,1.16,1.87,'stoneLight')
        for i in range(4):
            q=a+(b-a)*(i+0.5)/4
            for j in range(3):
                z=1.29+j*0.225
                for y in (-0.94,-0.84):
                    diamond=[section(q-0.10,y,z),section(q,y,z+0.11),section(q+0.10,y,z),section(q,y,z-0.11)]
                    inner=[section(q-0.063,y,z),section(q,y,z+0.073),section(q+0.063,y,z),section(q,y,z-0.073)]
                    for n in range(4):
                        m=(n+1)%4
                        points=[diamond[n],diamond[m],inner[m],inner[n]]
                        face('stone',points if y>-0.9 else points[::-1])
        walls.append((section(d,-0.89,floor)[:2],section(D,-0.89,floor)[:2],e+off((d+D)/2)))
    for k in range(bays+1):
        d=0.19+(total-0.38)*k/bays
        if skipped(d,0.12): continue
        beam('shade',section(d,-1.12,floor)[:2],section(d,1.12,floor)[:2],0.10,eave(d)-0.20,eave(d)-0.07)
        for side in (-1,1):
            p=section(d,side*0.86,floor)
            post(*p[:2],p[2],eave(d),walls,0.069)
            if k%2==0:
                box('stoneDark',p[0]-0.16,p[0]+0.16,p[1]-0.16,p[1]+0.16,-1.73,0.00)
    for i in range(pieces):
        a,b=total*i/pieces,total*(i+1)/pieces
        if skipped((a+b)/2): continue
        face('ridge',[section(a,-0.055,eave(a)-off(a)+0.57),section(b,-0.055,eave(b)-off(b)+0.57),
                      section(b,0.055,eave(b)-off(b)+0.57),section(a,0.055,eave(a)-off(a)+0.57)],up=True)
        if (bench or 13<a<19) and i%3==0:
            for side in ((1,) if walled else (1,-1)):
                if skipped(a) or any(x<a<y and s_==side for x,y,s_ in gaps): continue
                p=section(a,side*0.86,0.48)
                box('timber',p[0]-0.024,p[0]+0.024,p[1]-0.024,p[1]+0.024,p[2],p[2]+0.28)
    # Walked as ramps: one piece per stretch of floor, its two ends' heights, the walls all on the first.
    first=key
    for n,(d,D) in enumerate(zip(cuts,cuts[1:])):
        key=first if n==0 else f'{first}#{n+1}'
        ring=[section(x,-width,floor)[:2] for x in ds if d<=x<=D]+[section(x,width,floor)[:2] for x in reversed(ds) if d<=x<=D]
        crossing_surface(ring,floor+off(d),walls if n==0 else [])
        A,B=section(d,0,floor),section(D,0,floor)
        walkable[key]['landing']=True
        walkable[key]['ramp']=[*at(*A[:2]),*at(*B[:2]),round(A[2],3),round(B[2],3)]
    key=first


RISES=((4.5,13.0,0.38),(17.0,26.0,0.45))


# The public rooms follow the original compact-map bounds. Geometry, furniture
# colliders and access points all use this same building frame.
PUBLIC_HALLS = {
    '兰雪堂': 'lan',
    '秫香馆': 'shuxiang',
    '远香堂': 'yuanxiang',
    '卅六鸳鸯馆': 'summer',
    '十八曼陀罗花馆': 'winter',
}


PAIRED_EAVE = 3.3
PAIRED_RISE = 2.9


def paired_roof():
    """One roof over both halves of the 鸳鸯厅: hip-and-gable, its gables dark timber boarding, not white (zz_commons_07)."""
    global CX, CY, TX, TY, key
    key = '卅六鸳鸯馆'
    CX, CY, TX, TY = frames[key][:4]
    pts = []
    for name in ('卅六鸳鸯馆', '十八曼陀罗花馆'):
        cx, cy, tx, ty, w, d = frames[name]
        for sx in (-1, 1):
            for sy in (-1, 1):
                gx, gy = cx + tx*sx*w/2 - ty*sy*d/2, cy + ty*sx*w/2 + tx*sy*d/2
                pts.append(((gx-CX)*TX + (gy-CY)*TY, -(gx-CX)*TY + (gy-CY)*TX))
    u0, u1 = min(p[0] for p in pts), max(p[0] for p in pts)
    v0, v1 = min(p[1] for p in pts), max(p[1] for p in pts)
    CX, CY = CX + TX*(u0+u1)/2 - TY*(v0+v1)/2, CY + TY*(u0+u1)/2 + TX*(v0+v1)/2
    w, d = u1-u0, v1-v0
    # Steep enough to stand over the West Garden's other roofs: the old 1.55 m over a 13 m depth read as a flat lid
    # (wip shot 12-04, ISSUES B220).
    # (Eaves 0.15 m out past the gable ends, 0.4 m along the sides: at 0.65 the swept west corners hung 1.5 m past the
    # deep footing over the pond, invariants 模型悬在水上.)
    roof(w + 0.3, d + 0.8, PAIRED_EAVE, PAIRED_RISE, hipped=True, gable=(w/2-0.15, d/2-0.15), xieshan=True, gable_mat='shade',
         sweep_up=0.62)
    # The ridge's ornament, a little raised at each end.
    for e in (-1, 1):
        u = e*(w/2*0.78)
        box('ridge', u-0.09, u+0.09, -0.1, 0.1, PAIRED_EAVE+PAIRED_RISE+0.1, PAIRED_EAVE+PAIRED_RISE+0.5)


def public_hall(width, depth, height, room):
    x, y = width / 2, depth / 2
    floor = 0.20
    four_sided = room in ('yuanxiang', 'shuxiang')
    paired = room in ('summer', 'winter')
    # The 鸳鸯厅 the West Garden's main hall, the tallest of the halls (landmarks.md 拙政园 21).
    eave = PAIRED_EAVE if paired else max(2.74, height * 0.62)
    inset = min(0.82, depth * 0.17) if four_sided else 0.15
    a, b = x - inset, y - inset
    material = 'lacquerBlack' if room == 'yuanxiang' else 'timber'
    tint = 'bluePane' if paired else 'clearPane'
    walls = []
    entries = []
    hall_bounds = [(-a, -b), (a, -b), (a, b), (-a, b)]
    footprint = [(-x, -y), (x, -y), (x, y), (-x, y)]
    box('stoneDark', -x, x, -y, y, FOOT if wet else -0.30, 0.13)
    box('stone', -x, x, -y, y, 0.13, floor - 0.015)

    def floor_tile(cx, cy, X, Y, z):
        face('hallFloor', [(cx, cy, z), (X, cy, z), (X, Y, z), (cx, Y, z)], up=True)

    # Straight, offset joints make the dark paving read from inside the hall.
    nx, ny = math.ceil(width / 0.65), math.ceil(depth / 0.56)
    for row in range(ny):
        cy, Y = -y + depth * row / ny, -y + depth * (row + 1) / ny
        for col in range(nx):
            cx, X = -x + width * col / nx, -x + width * (col + 1) / nx
            floor_tile(cx + 0.004, cy + 0.004, X - 0.004, Y - 0.004, floor)

    # The inner frame is separate from the eave posts in the two halls with peristyles.
    for side, (start, end) in enumerate(zip(hall_bounds, hall_bounds[1:] + hall_bounds[:1])):
        across = side % 2 == 1
        by_door = across if paired else not across
        if room == 'lan':
            by_door = side == 2
        length = math.dist(start, end)
        opening = min(0.95, length * 0.24)
        intervals = [0.0, 0.5 - opening / length, 0.5 + opening / length, 1.0] if by_door else [0.0, 1.0]
        for idx, (left, right) in enumerate(zip(intervals, intervals[1:])):
            p, q = mix(start, end, left), mix(start, end, right)
            if by_door and idx == 1:
                pt = mix(p, q, 0.5)
                du, dv = unit(start, end)
                outer = ((y if not across else x) - (b if not across else a)) + 0.58
                entries.append([at(pt[0] + dv * outer, pt[1] - du * outer), at(*pt),
                                at(pt[0] - dv * 0.65, pt[1] + du * 0.65)])
                for j, pos in enumerate((p, q)):
                    # The shutters fold in along the door jambs.
                    sign = 1 if j == 0 else -1
                    box(material, pos[0] - 0.075, pos[0] + 0.075, pos[1] - 0.075, pos[1] + 0.075, floor, eave)
                    beam(material, pos, (pos[0] - dv * 0.37 - du * sign * 0.06, pos[1] + du * 0.37 - dv * sign * 0.06),
                         0.044, floor + 0.10, eave - 0.53)
                continue

            partition = paired and side == (0 if room == 'summer' else 2)
            solid = partition or across and room in ('lan', 'shuxiang')
            walls.append((p, q, eave))
            beam(material if partition else 'plaster' if solid else material,
                 p, q, 0.13, floor, eave - 0.10 if solid else floor + 0.58)
            if solid:
                continue
            bays = max(1, round(math.dist(p, q) / 0.87))
            for bay in range(bays):
                l, r = mix(p, q, bay / bays), mix(p, q, (bay + 1) / bays)
                beam(material, l, r, 0.075, floor + 0.55, floor + 0.62)
                beam(material, l, r, 0.065, eave - 0.46, eave - 0.39)
                # 拙政园 public halls: each bay two leaves of 长窗, dark timber lattice over paper and a little glass
                # (the game lays the garden halls' lattice picture on 'lattice', both faces); 卅六鸳鸯馆's halves keep
                # their blue glass in diamond lattice (zz_commons_07; the game's lattice over the tint). Before, a
                # black frame round one big pane each bay read as modern glazing (both judges, ISSUES B220).
                for t in (0.02, 0.5, 0.98):
                    u, v = mix(l, r, t)
                    box(material, u - 0.031, u + 0.031, v - 0.031, v + 0.031, floor + 0.57, eave - 0.41)
                L, R = mix(l, r, 0.035), mix(l, r, 0.965)
                z0, z1 = floor + 0.61, eave - 0.46
                pane = [(*L, z0), (*R, z0), (*R, z1), (*L, z1)]
                if paired:
                    w_ = math.dist(L, R)
                    face(tint, pane, uv=[(0, 0), (w_, 0), (w_, z1 - z0), (0, z1 - z0)])
                elif room == 'yuanxiang':
                    # 远香堂's four sides of 长窗 are glazed (四面厅): the lattice is a few slender bars round clear glass, so
                    # one looks through the hall to the garden beyond (zz_commons_06; 第五轮 12, both judges: dark lattice,
                    # not 通透; ISSUES B221). Open between the bars (the model has no see-through glass).
                    for k in range(5):
                        u, v = mix(L, R, k / 4)
                        box(material, u - 0.018, u + 0.018, v - 0.018, v + 0.018, z0, z1)
                    for z in (z0, z0 + 0.55, z1 - 0.9, z1 - 0.45, z1):
                        beam(material, L, R, 0.036, z - 0.018, z + 0.018)
                    # The lower panel (裙板) under the glass.
                    beam(material, L, R, 0.03, floor + 0.62, z0 + 0.5)
                else:
                    # Two leaves of the picture's four (its leaves between its dark posts: 0.086–0.5 of a tile), the panel
                    # and lattice (0.42–2.81 m of its height).
                    uvs = [(0.086, 0.42), (0.5, 0.42), (0.5, 2.81), (0.086, 2.81)]
                    face('lattice', pane, uv=uvs)
                    face('lattice', pane[::-1], uv=uvs[::-1])
        beam(material, start, end, 0.16, eave - 0.40, eave)

    if four_sided:
        for u, v in footprint:
            post(u * 0.94, v * 0.94, floor, eave, walls, 0.10)
        for side in (-1, 1):
            for k in (-0.52, 0.52):
                post(k * x, y * side * 0.94, floor, eave, walls, 0.084)
            for offset in (-0.74, 0.74):
                box('stone', x * offset - x * 0.15, x * offset + x * 0.15, y * side - 0.14, y * side + 0.02, floor, floor + 0.32)

    # Overhead rafters stay visible from inside. The seating leaves an uninterrupted aisle.
    for t in range(1, 12):
        u = -a + 2 * a * t / 12
        box(material, u - 0.048, u + 0.048, -b, b, eave - 0.11, eave + 0.07)
    if room == 'lan':
        w = min(a - 0.73, 1.90)
        back = -b + 0.44
        box('shade', -w, w, back - 0.09, back + 0.09, 0.37, 2.33)
        for i in range(5):
            u = -w + (i + 0.5) * 2 * w / 5
            box('lacquerPanel', u - w / 5 + 0.019, u + w / 5 - 0.019, back, back + 0.11, 0.51, 2.22)
        walls.append(((-w, back + 0.11), (w, back + 0.11), 2.33))
    else:
        for side in (-1, 1):
            furniture_x = a * 0.62 * side
            furniture_y = 0.70 * b if paired else 0.12
            display_furniture(furniture_x, furniture_y, floor, walls, paired, room == 'shuxiang')
    # 卅六鸳鸯馆 and 十八曼陀罗花馆 are the two halves of one hall (鸳鸯厅) under one hip-and-gable roof, drawn after both
    # (paired_roof): two gabled roofs side by side read as two small houses with big white gable ends (zz q21, ISSUES B220).
    if not paired:
        if room in ('yuanxiang', 'shuxiang', 'lan'):
            hip_gable(width + 1.15, depth + 1.08, eave, max(0.65, height - eave))
        else:
            roof(width + 1.15, depth + 1.08, eave, max(0.65, height - eave), hipped=True, gable=(a, b))
    crossing_surface(footprint, floor, walls)
    walkable[key]['ceiling'] = eave - 0.13
    walkable[key]['room'] = [at(u, v) for u, v in hall_bounds]
    walkable[key]['entries'] = entries
    if room == 'summer':
        # This half of the double hall has a foundation and a narrow west landing over the pond.
        walkable[key]['landing'] = True
        threshold = [(-x - 1.18, -0.80), (-x + 0.05, -0.80), (-x + 0.05, 0.80), (-x - 1.18, 0.80)]
        prism('stone', threshold, FOOT if wet else -0.24, floor)
        walkable['卅六鸳鸯馆西台'] = {'ring': [at(u, v) for u, v in threshold], 'y': floor, 'walls': [], 'landing': True}



def display_furniture(x, y, floor, walls, paired, exhibit):
    half_w, half_d = (0.60, 0.29) if paired else (0.58, 0.39)
    top = floor + (0.84 if paired else 0.78)
    wood = 'timber' if exhibit else 'shade'
    for dx in (-half_w + 0.09, half_w - 0.09):
        for dy in (-half_d + 0.07, half_d - 0.07):
            box(wood, x + dx - 0.034, x + dx + 0.034, y + dy - 0.035, y + dy + 0.035, floor, top - 0.04)
    box(wood, x - half_w, x + half_w, y - half_d, y + half_d, top - 0.07, top)
    rim = [(x - half_w, y - half_d), (x + half_w, y - half_d),
           (x + half_w, y + half_d), (x - half_w, y + half_d)]
    walls.extend((a, b, top) for a, b in zip(rim, rim[1:] + rim[:1]))
    for radius, z, high, mat in ((0.10, top, 0.11, 'porcelain'),
                                 (0.145, top + 0.08, 0.20, 'porcelain'),
                                 (0.074, top + 0.26, 0.08, 'porcelainBlue')):
        prism(mat, circle(x, y, radius, 14), z, z + high)
    if not exhibit:
        stalk(x, y, top + 0.30)


def stalk(x, y, z):
    for i in range(6):
        phase = math.tau * i / 6
        px, py = x + 0.105 * math.cos(phase), y + 0.09 * math.sin(phase)
        prism('stalk', circle(px, py, 0.013, 5), z, z + 0.29 + 0.045 * i)
        prism('blossom', circle(px, py, 0.067, 7), z + 0.27 + 0.045 * i, z + 0.345 + 0.045 * i)


def shifted(dx, dy, draw):
    """Draw with the local origin moved to (dx, dy) of the current frame."""
    global CX, CY
    keep=(CX, CY)
    CX, CY = CX+TX*dx-TY*dy, CY+TY*dx+TX*dy
    try:
        draw()
    finally:
        CX, CY = keep


def balustrade(a, b, low, material='stone', top=0.52, every=0.7, panel=False):
    """A low rail: square posts, a top rail and a bottom rail between; panel: solid carved panels (栏板) between the posts,
    so the rail reads as one run of stone, not loose posts (远香堂月台, ISSUES B221)."""
    n=max(1, round(math.dist(a, b)/every))
    for i in range(n+1):
        u, v = mix(a, b, i/n)
        box(material, u-0.08, u+0.08, v-0.08, v+0.08, low, low+top+0.1)
        box(material, u-0.06, u+0.06, v-0.06, v+0.06, low+top+0.1, low+top+0.16)
    beam(material, a, b, 0.12 if panel else 0.09, low+top-0.08, low+top)
    beam(material, a, b, 0.07, low+0.08, low+0.16)
    if panel:
        beam('stoneLight', a, b, 0.07, low, low+top-0.08)
        for i in range(n):
            p, q = mix(a, b, (i+0.2)/n), mix(a, b, (i+0.8)/n)
            beam('stoneDark', p, q, 0.08, low+0.16, low+top-0.18)


def turned(draw):
    """Draw with the local axes turned a quarter: the frame's x along its old y (a roof's ridge along the other side)."""
    global TX, TY
    keep=(TX, TY)
    TX, TY = -keep[1], keep[0]
    try:
        draw()
    finally:
        TX, TY = keep


BOW = 2.35


def boat(w, d, h):
    """香洲, the stone boat (旱船, zz_ylj_05, zz_commons_08; landmarks.md 拙政园 13), its three parts stepping up from bow to
    stern: a square stone bow deck out over the water past the map's footprint (三面临水: the pond north, the channel east
    and south of the bow), railed in stone posts and slabs with a stone bench; the front pavilion under a hip-and-gable
    roof swept up hard at the corners; the low cabin under a rolled roof; and the two-storey 澂观楼 (its own map building,
    chengguan()) at the stern. The hull is dressed stone in courses down to the pond bed all along. Before this (B217) the
    bow stopped on the bank and the boat read as a railed hut on land (ISSUES B218)."""
    x, y = w/2, d/2
    bow = x+BOW
    walls = []
    courses(-x, bow, -y, y, FOOT, 0.10)
    box('stone', -x, bow, -y, y, 0.10, 0.24)
    for i in range(int((bow-x+2.6)/0.55)):
        u = x-2.6+0.27+i*0.55
        box('stoneLight', u-0.26, u+0.26, -y+0.03, y-0.03, 0.24, 0.25)
    # The bow deck's stone rail: square posts with capped tops, a slab rail between, open on the land (south) side by the
    # pavilion where the plank comes aboard.
    rail = [((x, y-0.1), (bow-0.1, y-0.1)), ((bow-0.1, y-0.1), (bow-0.1, -y+0.1)), ((bow-0.1, -y+0.1), (x+0.9, -y+0.1))]
    for a, b in rail:
        n = max(1, round(math.dist(a, b)/0.95))
        for i in range(n+1):
            u, v = mix(a, b, i/n)
            box('stoneLight', u-0.1, u+0.1, v-0.1, v+0.1, 0.25, 0.92)
            box('stone', u-0.12, u+0.12, v-0.12, v+0.12, 0.92, 0.98)
        beam('stoneLight', a, b, 0.13, 0.7, 0.82)
        beam('stone', a, b, 0.1, 0.3, 0.38)
        walls.append((a, b, 0.98))
    # A stone bench on the bow.
    for u in (bow-1.35, bow-0.55):
        box('stone', u-0.12, u+0.12, -0.3, 0.3, 0.25, 0.62)
    box('stoneLight', bow-1.6, bow-0.3, -0.42, 0.42, 0.62, 0.72)
    # Front pavilion.
    p0, p1 = x-2.55, x+0.05
    eave = 2.6
    for u in (p0+0.16, p1-0.16):
        for v in (-y+0.2, y-0.2):
            box('lacquer', u-0.075, u+0.075, v-0.075, v+0.075, 0.24, eave)
    for v in (-y+0.2, y-0.2):
        box('lacquer', p0+0.1, p1-0.1, v-0.05, v+0.05, 0.58, 0.66)
        for i in range(9):
            u = p0+0.3+i*(p1-p0-0.6)/8
            box('lacquer', u-0.018, u+0.018, v-0.03, v+0.03, 0.24, 0.6)
        box('shade', p0, p1, v-0.09, v+0.09, eave-0.3, eave)
        # Carved hanging lattice (挂落) under the eave beam.
        box('lacquer', p0+0.2, p1-0.2, v-0.03, v+0.03, eave-0.52, eave-0.48)
        for i in range(12):
            u = p0+0.25+i*(p1-p0-0.5)/11
            box('lacquer', u-0.015, u+0.015, v-0.03, v+0.03, eave-0.52, eave-0.3)
    for u in (p0+0.16, p1-0.16):
        box('shade', u-0.09, u+0.09, -y+0.12, y-0.12, eave-0.3, eave)
    # The cabin's front wall in the pavilion's back: lattice doors round an octagonal doorway.
    box('lacquer', p0+0.02, p0+0.14, -y+0.2, y-0.2, 0.24, 0.42)
    for v0, v1 in ((-y+0.2, -0.5), (0.5, y-0.2)):
        box('lacquer', p0+0.03, p0+0.13, v0, v1, 0.42, eave-0.3)
        for i in range(6):
            v = v0+0.05+i*(v1-v0-0.1)/5
            box('shade', p0+0.12, p0+0.15, v-0.02, v+0.02, 0.5, eave-0.4)
    box('lacquer', p0+0.03, p0+0.13, -0.5, 0.5, 2.0, eave-0.3)
    shifted((p0+p1)/2, 0, lambda: roof(p1-p0+0.8, d+0.75, eave, 1.1, xieshan=True, sweep_up=0.72))
    # Cabin (舱): lattice windows down both sides under a lower rolled roof.
    c0, c1 = -x, p0
    ce = 2.25
    for v in (-y+0.14, y-0.14):
        box('plaster', c0+0.05, c1, v-0.06, v+0.06, 0.24, 0.72)
        screen(c0+0.1, c1-0.05, v, 0.72, ce-0.2)
        box('shade', c0, c1, v-0.09, v+0.09, ce-0.22, ce)
    for u in (c0+0.12, c1):
        for v in (-y+0.14, y-0.14):
            box('lacquer', u-0.07, u+0.07, v-0.07, v+0.07, 0.24, ce)
    box('plaster', c0, c0+0.14, -y+0.14, y-0.14, 0.24, ce)
    shifted((c0+c1)/2, 0, lambda: roof(c1-c0+0.5, d+0.62, ce, 0.55, hipped=False, gable=((c1-c0)/2, y-0.14), juan=True))
    # Not boarded: its whole hull is a wall all round (the map's footprint no longer is, the bow being out past it).
    hull = [(-x, -y), (bow, -y), (bow, y), (-x, y)]
    walls.extend((a, b, 2.2) for a, b in zip(hull, hull[1:]+hull[:1]))
    crossing_surface(hull, 0.24, walls)


def chengguan(w, d, h):
    """澂观楼, 香洲's stern (zz_ylj_05: the white two-storey block behind the pavilion): white walls, a round window below,
    lattice windows in the upper storey, a lean-to eave between the storeys and a swept hip-and-gable roof on top, the
    highest of the boat's three parts (ISSUES B218)."""
    x, y = w/2, d/2
    courses(-x, x, -y, y, FOOT, 0.10)
    box('stone', -x, x, -y, y, 0.10, 0.24)
    box('stoneDark', -x+0.05, x-0.05, -y+0.05, y-0.05, 0.24, 0.55)
    box('plaster', -x+0.08, x-0.08, -y+0.08, y-0.08, 0.55, 2.7)
    for v in (-y+0.06, y-0.06):
        box('shade', -0.42, 0.42, v-0.035, v+0.035, 1.15, 1.95)
        for i in range(5):
            box('stoneLight', -0.42+i*0.21-0.02, -0.42+i*0.21+0.02, v-0.05, v+0.05, 1.15, 1.95)
        for z in (1.35, 1.55, 1.75):
            box('stoneLight', -0.42, 0.42, v-0.05, v+0.05, z-0.02, z+0.02)
    # The storey eave (腰檐) round the building, then the upper storey set in a little.
    roof(w+0.7, d+0.7, 2.65, 0.32, sweep_up=0.25)
    box('plaster', -x+0.25, x-0.25, -y+0.25, y-0.25, 2.65, 4.85)
    for side in (-1, 1):
        screen(-x+0.45, x-0.45, side*(y-0.24), 3.25, 4.45)
        box('lacquer', -x+0.4, x-0.4, side*(y-0.24)-0.07, side*(y-0.24)+0.07, 3.1, 3.25)
    box('shade', -x+0.2, x-0.2, -y+0.2, y-0.2, 4.6, 4.85)
    roof(w+0.55, d+0.55, 4.85, 1.0, xieshan=True, sweep_up=0.5)


FURONG_OUT = 3.0


def furong(w, d, h):
    """芙蓉榭 (zz_ylj_02, landmarks.md 拙政园 9): a waterside 榭 under a rolled hip-and-gable roof (卷棚歇山) swept up at
    the corners, its front half out over the pond on stone piers (the map's footprint ends at the water; the half over the
    water is drawn out past it, FURONG_OUT m), red posts, a lattice seat-rail (美人靠) round the water sides, lattice
    windows on the land side and a round carved frame (圆光罩) between the room and the water. Before this (B217) it was a
    red-posted pavilion with a plain hipped roof standing on the bank (ISSUES B218). Local x runs north, y west (the water)."""
    x, y = w/2, d/2
    y0, y1 = -y, y+FURONG_OUT
    walls = []
    courses(-x, x, y0, y, FOOT, 0.10)
    box('stone', -x, x, y0, y1, 0.02, 0.24)
    box('stoneDark', -x-0.03, x+0.03, y, y1+0.03, -0.14, 0.02)
    # Granite piers, eight-sided, weathered and darker at the waterline (zz q9: square cement-grey posts; B219).
    for u in (-x+0.25, 0, x-0.25):
        for v in (y1-0.25, (y1+y)/2):
            ring8 = [(u+0.17*math.cos(k*math.tau/8+math.pi/8), v+0.17*math.sin(k*math.tau/8+math.pi/8)) for k in range(8)]
            prism('stoneMoss', ring8, FOOT, -1.2)
            prism('stoneOld', ring8, -1.2, -0.2)
            box('stoneOld', u-0.23, u+0.23, v-0.23, v+0.23, -0.2, -0.14)
    eave = 2.6
    us = [-x+0.12+i*(2*x-0.24)/3 for i in range(4)]
    vs = [y0+0.12+i*(y1-y0-0.24)/4 for i in range(5)]
    for u in us:
        for v in (vs[0], vs[-1]):
            box('lacquer', u-0.075, u+0.075, v-0.075, v+0.075, 0.24, eave)
    for v in vs[1:-1]:
        for u in (us[0], us[-1]):
            box('lacquer', u-0.075, u+0.075, v-0.075, v+0.075, 0.24, eave)
    # The eave beams and hanging lattice round all four sides.
    for (a, b) in (((us[0], vs[0]), (us[-1], vs[0])), ((us[0], vs[-1]), (us[-1], vs[-1])), ((us[0], vs[0]), (us[0], vs[-1])), ((us[-1], vs[0]), (us[-1], vs[-1]))):
        beam('shade', a, b, 0.17, eave-0.3, eave)
        beam('lacquer', a, b, 0.06, eave-0.52, eave-0.47)
    def seat(a, b):
        # 美人靠: a plank seat on the low wall and a lattice back leaning out over the water.
        beam('lacquer', a, b, 0.16, 0.24, 0.48)
        beam('lacquer', a, b, 0.34, 0.48, 0.54)
        du, dv = unit(a, b)
        nx, ny = dv, -du
        n = max(2, round(math.dist(a, b)/0.16))
        for i in range(n+1):
            p = mix(a, b, i/n)
            q = (p[0]+nx*0.2, p[1]+ny*0.2)
            face('lacquer', [(p[0]-du*0.02, p[1]-dv*0.02, 0.54), (p[0]+du*0.02, p[1]+dv*0.02, 0.54),
                             (q[0]+du*0.02, q[1]+dv*0.02, 0.95), (q[0]-du*0.02, q[1]-dv*0.02, 0.95)])
            face('lacquer', [(q[0]-du*0.02, q[1]-dv*0.02, 0.95), (q[0]+du*0.02, q[1]+dv*0.02, 0.95),
                             (p[0]+du*0.02, p[1]+dv*0.02, 0.54), (p[0]-du*0.02, p[1]-dv*0.02, 0.54)])
        beam('lacquer', (a[0]+nx*0.2, a[1]+ny*0.2), (b[0]+nx*0.2, b[1]+ny*0.2), 0.06, 0.92, 0.98)
        walls.append((a, b, 0.98))
    # Water sides: the front and the two ends as far as the bank.
    seat((us[-1], vs[-1]), (us[0], vs[-1]))
    seat((us[-1], y), (us[-1], vs[-1]))
    seat((us[0], vs[-1]), (us[0], y))
    # Land sides: a low wall and lattice windows to the eave.
    for a, b in (((us[0], y), (us[0], vs[0])), ((us[0], vs[0]), (us[-1], vs[0])), ((us[-1], vs[0]), (us[-1], y))):
        beam('plaster', a, b, 0.14, 0.24, 0.85)
        beam('lacquer', a, b, 0.18, 0.85, 0.92)
        walls.append((a, b, eave))
        n = max(1, round(math.dist(a, b)/1.1))
        for i in range(n):
            p, q = mix(a, b, i/n), mix(a, b, (i+1)/n)
            if abs(p[0]-q[0]) > abs(p[1]-q[1]):
                screen(min(p[0], q[0])+0.06, max(p[0], q[0])-0.06, p[1], 0.92, eave-0.32, 'paper')
            else:
                turned(lambda: screen(min(p[1], q[1])+0.06, max(p[1], q[1])-0.06, -p[0], 0.92, eave-0.32, 'paper'))
    # 圆光罩: a carved round frame across the room where the bank was.
    v = y-0.1
    r, zc = 1.0, 1.32
    for k in range(28):
        a0, a1 = k*math.tau/28, (k+1)*math.tau/28
        P = [(r*math.cos(a0), zc+r*math.sin(a0)), (r*math.cos(a1), zc+r*math.sin(a1))]
        Q = [((r+0.14)*math.cos(a0), zc+(r+0.14)*math.sin(a0)), ((r+0.14)*math.cos(a1), zc+(r+0.14)*math.sin(a1))]
        for side, flip in ((v-0.05, False), (v+0.05, True)):
            quad = [(P[0][0], side, P[0][1]), (P[1][0], side, P[1][1]), (Q[1][0], side, Q[1][1]), (Q[0][0], side, Q[0][1])]
            face('lacquer', quad[::-1] if flip else quad)
        face('lacquer', [(P[0][0], v-0.05, P[0][1]), (P[1][0], v-0.05, P[1][1]), (P[1][0], v+0.05, P[1][1]), (P[0][0], v+0.05, P[0][1])])
    for u0, u1 in ((-x+0.2, -r-0.14), (r+0.14, x-0.2)):
        box('lacquer', u0, u1, v-0.04, v+0.04, 0.24, eave-0.3)
        for i in range(4):
            z = 0.5+i*0.5
            box('shade', u0, u1, v-0.05, v+0.05, z-0.02, z+0.02)
    box('lacquer', -r-0.14, r+0.14, v-0.04, v+0.04, zc+r+0.1, eave-0.3)
    shifted(0, (y0+y1)/2, lambda: turned(lambda: roof(y1-y0+0.85, 2*x+0.85, eave, 1.15, xieshan=True, juan=True, sweep_up=0.8)))
    ring = [(us[0]-0.1, y0), (us[-1]+0.1, y0), (us[-1]+0.1, y1), (us[0]-0.1, y1)]
    crossing_surface(ring, 0.24, walls)


def fucui(w, d, h):
    """浮翠阁 (zz_ylj_07: the octagonal two-storey pavilion high on the hill behind 与谁同坐轩; landmarks.md 拙政园 20): an
    octagon on a stone plinth raised to the hilltop (the hill's rocks are the garden's rockery stones, landmarks.ts), a
    lattice ground storey under an octagonal skirt roof, a white upper storey with windows all round and a swept octagonal
    roof on top. It was a flat-roofed two-storey block before (ISSUES B218)."""
    r = min(w, d)/2*0.98
    top = FUCUI_HILL
    ring8 = [(r*math.cos(i*math.tau/8+math.pi/8), r*math.sin(i*math.tau/8+math.pi/8)) for i in range(8)]
    prism('stoneDark', [(x*1.08, y*1.08) for x, y in ring8], -0.3, top-0.12)
    prism('stone', [(x*1.04, y*1.04) for x, y in ring8], top-0.12, top)
    e1 = top+2.45
    inner = [(x*0.86, y*0.86) for x, y in ring8]
    for (x, y), (X, Y) in zip(inner, inner[1:]+inner[:1]):
        box('lacquer', x-0.07, x+0.07, y-0.07, y+0.07, top, e1)
        beam('lacquer', (x, y), (X, Y), 0.1, top, top+0.55)
        beam('paper', (x, y), (X, Y), 0.05, top+0.55, e1-0.4)
        for k in range(1, 6):
            p = mix((x, y), (X, Y), k/6)
            box('timber', p[0]-0.02, p[0]+0.02, p[1]-0.02, p[1]+0.02, top+0.55, e1-0.4)
        beam('shade', (x, y), (X, Y), 0.16, e1-0.4, e1)
    roof(2*r+0.9, 2*r+0.9, e1-0.05, 0.45, n=8, sweep_up=0.3)
    e2 = e1+1.95
    upper = [(x*0.72, y*0.72) for x, y in ring8]
    prism('plaster', upper, e1-0.05, e2)
    for (x, y), (X, Y) in zip(upper, upper[1:]+upper[:1]):
        m = mix((x, y), (X, Y), 0.5)
        nx, ny = m[0]*0.06, m[1]*0.06
        a, b = mix((x, y), (X, Y), 0.22), mix((x, y), (X, Y), 0.78)
        beam('glass', (a[0]+nx, a[1]+ny), (b[0]+nx, b[1]+ny), 0.03, e1+0.55, e2-0.35)
        for k in range(5):
            p = mix(a, b, k/4)
            box('lacquer', p[0]+nx-0.025, p[0]+nx+0.025, p[1]+ny-0.025, p[1]+ny+0.025, e1+0.55, e2-0.35)
        for z in (e1+0.55, (e1+e2)/2-0.1, e2-0.35):
            beam('lacquer', (a[0]+nx, a[1]+ny), (b[0]+nx, b[1]+ny), 0.05, z-0.025, z+0.025)
    roof(2*r*0.72+1.0, 2*r*0.72+1.0, e2, 1.35, n=8, sweep_up=0.45)


FUCUI_HILL = 1.35


def garden_house(w, d, h, kind):
    """The garden's pavilions the map has no name for (程序建筑: the town's generic pavilion, blade-cornered; ISSUES B218),
    drawn with the garden's own pavilion. (Its unnamed garden halls, style 7, stay the town's.)"""
    pavilion(w, d, h, 4)


GARDEN = WORLD['green'][[WORLD['names'][g['n']] if g.get('n', -1) >= 0 else '' for g in WORLD['green']].index('拙政园')]['p']
GARDEN = list(zip(GARDEN[::2], GARDEN[1::2]))
# 34 stands in the street wall at the garden's east end: the east gatehouse (scenicGates.ts) takes its place.
STREET_GATEHOUSE = 34


for index,obj in enumerate(WORLD['buildings']):
    key=WORLD['names'][obj['n']] if 'n' in obj and obj['n']>=0 else ''
    style=SPECS.get(key)
    xs,ys=obj['p'][::2],obj['p'][1::2]
    if not key and obj.get('s')==8 and index!=STREET_GATEHOUSE and in_ring(sum(xs)/len(xs),sum(ys)/len(ys),GARDEN):
        key,style=f'园内{index}','generic'
    if not style or key=='倚虹亭': continue  # 倚虹亭: drawn on its gallery (中部的廊, ISSUES B223)
    points=[local(x,y) for x,y in zip(xs,ys)]
    CX,CY,TX,TY,w,d=frame(points)
    if style!='generic' and not (-108<CX<125 and 13<CY<145): continue
    h=obj['h']
    wet=over_water(list(zip(xs,ys)))
    if style=='generic':
        garden_house(w,d,h,obj['s'])
    elif key=='浮翠阁':
        fucui(w,d,h)
    elif key in PUBLIC_HALLS:
        public_hall(w,d,h,PUBLIC_HALLS[key])
    elif style in ('pavilion','octagon'):
        pavilion(w,d,h,8 if style=='octagon' else 4)
    elif style=='moon':
        moon_pavilion(w,d,h)
    elif style=='boat':
        boat(w,d,h)
    elif key=='澈观楼':
        chengguan(w,d,h)
    elif key=='芙蓉榭':
        furong(w,d,h)
    else:
        hall(w,d,h,style)
    frames[key]=(CX,CY,TX,TY,w,d)

if '卅六鸳鸯馆' in frames and '十八曼陀罗花馆' in frames:
    paired_roof()
    # The round doorway in the white wall by the hall (zz_commons_07): the east wall of a small court before the hall's
    # east doors, its two ends returning to the hall, so the hall is seen through it and no wall stands loose in the lawn
    # (zz q21: no round doorway near it; wip shot 12-04: a free-standing slab; ISSUES B220). Laid in the summer hall's
    # frame (u east, v north); the gate's own frame: x along the wall (north), y across it (west, toward the hall).
    key = '鸳鸯馆洞门'
    hx, hy, htx, hty = frames['卅六鸳鸯馆'][:4]
    COURT_E, GATE_V = 8.3, -0.7
    CX, CY = hx + htx*COURT_E - hty*0.0 + (-hty)*GATE_V, hy + hty*COURT_E + htx*GATE_V
    TX, TY = -hty, htx
    MOON_GATE = (CX, CY)
    west_moon_gate()
    court = [((2.94, 0.0), (2.94, COURT_E-5.2)), ((-6.05, 0.0), (-6.05, COURT_E-5.65)), ((-6.05, 0.0), (-2.94, 0.0))]
    for (a0, b0), (a1, b1) in court:
        x0, x1, y0, y1 = min(a0, a1)-0.18, max(a0, a1)+0.18, min(b0, b1)-0.18, max(b0, b1)+0.18
        if a0 == a1:
            y0, y1 = (y0+0.18 if b0 == 0.0 else y0), y1
        box('plaster', x0, x1, y0, y1, -0.05, 2.7)
        box('stoneDark', x0-0.01, x1+0.01, y0-0.01, y1+0.01, -0.05, 0.3)
        along = a0 != a1
        for sgn in (-1, 1):
            if along:
                face('roof', [(x0-0.08, sgn*0.36, 2.66), (x1+0.08, sgn*0.36, 2.66), (x1+0.08, 0, 2.86), (x0-0.08, 0, 2.86)][::(1 if sgn < 0 else -1)], up=True)
            else:
                face('roof', [(sgn*0.36+a0, y0-0.08, 2.66), (sgn*0.36+a0, y1+0.08, 2.66), (a0, y1+0.08, 2.86), (a0, y0-0.08, 2.86)][::(-1 if sgn < 0 else 1)], up=True)
        # A 漏窗 in the middle of each stretch, both faces: from across the lawn the court's back read as a blank white
        # box (day-zz-liuting, ISSUES B220).
        uv = [(0.086, 1.0), (0.5, 1.0), (0.5, 1.69), (0.086, 1.69)]
        mid = ((x0+x1)/2, (y0+y1)/2)
        for off in (-0.195, 0.195):
            d = off + (0.013 if off > 0 else -0.013)
            if along:
                box('stoneLight', mid[0]-0.42, mid[0]+0.42, off-0.01, off+0.01, 1.22, 2.06)
                q = [(mid[0]-0.34, d, 1.3), (mid[0]+0.34, d, 1.3), (mid[0]+0.34, d, 1.98), (mid[0]-0.34, d, 1.98)]
            else:
                box('stoneLight', a0+off-0.01, a0+off+0.01, mid[1]-0.42, mid[1]+0.42, 1.22, 2.06)
                q = [(a0+d, mid[1]-0.34, 1.3), (a0+d, mid[1]+0.34, 1.3), (a0+d, mid[1]+0.34, 1.98), (a0+d, mid[1]-0.34, 1.98)]
            face('lattice', q, uv=uv)
            face('lattice', q[::-1], uv=uv[::-1])
        if along:
            box('ridge', x0-0.08, x1+0.08, -0.05, 0.05, 2.82, 2.93)
            box('tileGrey', x0-0.04, x1+0.04, -0.3, 0.3, 2.6, 2.68)
        else:
            box('ridge', a0-0.05, a0+0.05, y0-0.08, y1+0.08, 2.82, 2.93)
            box('tileGrey', a0-0.3, a0+0.3, y0-0.04, y1+0.04, 2.6, 2.68)
    walkable[key]['walls'] += [[*at(a0, b0), *at(a1, b1), 2.7] for (a0, b0), (a1, b1) in court]
    print('MOON_GATE', MOON_GATE, TX, TY)

# The old map has the tip of the central promontory and its path. Set the six-sided 荷风四面亭 there.
wet=False
key='荷风四面亭'
CX,CY,TX,TY=-25.15,107.35,1,0
pavilion(2.6,2.25,3.3,6)

# ISSUES B217: the pieces the blind judges missed or misread round the central pond (landmarks.md 拙政园 checklist).
wet=False


def use_frame(name):
    global CX, CY, TX, TY
    CX, CY, TX, TY = frames[name][:4]
    return frames[name][4]/2, frames[name][5]/2


def slab_bridge(name, points, width=1.15, deck=0.2, rails=False):
    """A flat zigzag of stone slabs on stone piers down to the pond bed, each leg its own walkable deck. rails: a low timber
    rail each side of each leg, stopping short of the turns so no rail crosses the next leg (见山楼, zz_ylj_06), and at
    each turn, on both sides, the two legs' rails carried on to where their lines meet, so the rail runs round the corner
    (an open gap there read as a lone post and let one step off into the pond, B223 盲看; a straight chord between the
    rail ends instead cut across the walk at the outside of a turn)."""
    global key
    ends = {}
    for i, (a, b) in enumerate(zip(points, points[1:])):
        key = name if i == 0 else f'{name}{i+1}'
        du, dv = unit(a, b)
        a2, b2 = (a[0]-du*width/2, a[1]-dv*width/2), (b[0]+du*width/2, b[1]+dv*width/2)
        beam('stoneLight', a2, b2, width, deck-0.16, deck)
        beam('stoneDark', a2, b2, width+0.04, deck-0.2, deck-0.16)
        for p in (a, b):
            box('stone', p[0]-0.32, p[0]+0.32, p[1]-0.32, p[1]+0.32, FOOT, deck-0.2)
        # A leg over 3 m (亭西曲桥, B223) stands on piers between as well.
        between = max(0, math.ceil(math.dist(a, b)/3.0)-1)
        for k in range(1, between+1):
            p = mix(a, b, k/(between+1))
            box('stone', p[0]-0.26, p[0]+0.26, p[1]-0.26, p[1]+0.26, FOOT, deck-0.2)
        nx, ny = -dv*width/2, du*width/2
        walls = []
        if rails:
            first, last = i == 0, i == len(points)-2
            s0 = 0.15 if first else width/2+0.35
            s1 = math.dist(a, b)-(0.15 if last else width/2+0.35)
            for side in (-1, 1):
                o = side*(width/2-0.06)
                p0 = (a[0]+du*s0-dv*o, a[1]+dv*s0+du*o)
                p1 = (a[0]+du*s1-dv*o, a[1]+dv*s1+du*o)
                if s1 > s0+0.3:
                    balustrade(p0, p1, deck, material='timber', top=0.5, every=0.8)
                    walls.append((p0, p1, deck+0.6))
                pu, pv = unit(points[i-1], a) if i else (du, dv)
                if side in ends and math.dist(ends[side], p0) > 0.05:
                    # Round the corner by where the two rail lines meet.
                    n1, n2 = (-pv*side, pu*side), (-dv*side, du*side)
                    k = (width/2-0.06)/(1+n1[0]*n2[0]+n1[1]*n2[1])
                    corner = (a[0]+(n1[0]+n2[0])*k, a[1]+(n1[1]+n2[1])*k)
                    for q0, q1 in ((ends[side], corner), (corner, p0)):
                        balustrade(q0, q1, deck, material='timber', top=0.5, every=0.8)
                        walls.append((q0, q1, deck+0.6))
                ends[side] = p1
        crossing_surface([(a2[0]+nx, a2[1]+ny), (a2[0]-nx, a2[1]-ny), (b2[0]-nx, b2[1]-ny), (b2[0]+nx, b2[1]+ny)], deck, walls)
        # Walked as a level ramp along the leg, as the galleries are: the pond's bank wall opens where the leg lands and
        # the bank stones keep off it (as a plain floor the 0.8 m bank closed both ends, B223).
        walkable[key]['landing'] = True
        walkable[key]['ramp'] = [*at(*a2), *at(*b2), deck, deck]


def map_to_frame(x, y):
    """A map point in the frame set last (use_frame): x along the building's width, y along its depth."""
    lx, ly = local(x, y)
    return ((lx-CX)*TX + (ly-CY)*TY, -(lx-CX)*TY + (ly-CY)*TX)


# 见山楼: reached over a flat stone bridge from the west bank (zz_ylj_08; the judges read the tower as cut off in the pond).
# (12-04 第五轮: it lay on the west bank's grass, its piers in a dry ditch, so it read as a slab on the lawn (16, A); now it
# leaves the tip of the west bank and turns twice over open water to the tower's west side, with low timber rails as in
# zz_ylj_06; map points, each leg's middle over the pond. ISSUES B221.)
use_frame('见山阁')
slab_bridge('见山楼桥', [map_to_frame(*p) for p in ((166.0, 958.7), (168.3, 960.6), (170.4, 959.3), (172.6, 959.9))], rails=True)

# 远香堂: the stone terrace (月台) on the pond side, railed in stone, with the walk along it (zz q14).
key = '远香堂月台'
x, y = use_frame('远香堂')
# A wide stone terrace (月台) out to the pond, one stone balustrade of posts and panels all along its pond edge and down
# its two ends (zz_commons_06; 第五轮 12: a narrow strip of slabs with a few loose stone posts, ISSUES B221). Its west end
# stands in the pond, so its base goes down to the pond bed.
t0, t1 = y, y+3.7
box('stoneDark', -x-0.35, x+0.35, t0, t1, FOOT, 0.07)
courses(-x-0.35, x+0.35, t1-0.3, t1, FOOT, 0.07)
box('stone', -x-0.35, x+0.35, t0, t1, 0.07, 0.17)
for i in range(int((2*x+0.7)/0.62)):
    u = -x-0.35+0.31+i*0.62
    for j in range(5):
        box('stoneLight', u-0.3, u+0.3, t0+0.02+j*(t1-t0)/5, t0-0.02+(j+1)*(t1-t0)/5, 0.17, 0.18)
rails = []
# Its two ends open by the hall for the steps down to the walk on either side (zz_commons_06: the step at the hall's
# corner, the rail beyond it); the rail ran on to 0.5 m off the hall and the south-bank walk went through it (B224).
edge = [(-x-0.22, t0+1.3), (-x-0.22, t1-0.13), (x+0.22, t1-0.13), (x+0.22, t0+1.3)]
for a, b in zip(edge, edge[1:]):
    balustrade(a, b, 0.17, every=0.9, panel=True)
    rails.append((a, b, 0.75))
crossing_surface([(-x-0.35, t0), (x+0.35, t0), (x+0.35, t1), (-x-0.35, t1)], 0.17, rails)
# One stone step outside each opening, half the terrace's height (zz_commons_06; B224 盲看: the opening was a bare edge).
for side, name in ((-1, '西'), (1, '东')):
    lo, hi = sorted((side*(x+0.35), side*(x+0.71)))
    box('stone', lo, hi, t0+0.05, t0+1.25, -0.05, 0.085)
    key = '远香堂月台踏步' + name
    crossing_surface([(lo, t0+0.05), (hi, t0+0.05), (hi, t0+1.25), (lo, t0+1.25)], 0.085, [])

# 海棠春坞: the small walled court in front, white walls with a tiled coping, a doorway under a scroll-shaped (书卷)
# plaque, crabapple-flower pebble paving and a rockery flower bed (zz q19, landmarks.md 拙政园 海棠春坞).
key = '海棠春坞庭院'
CX, CY, TX, TY = 0, 0, 1, 0
u0, u1, w0, w1 = 25.1, 29.9, 81.4, 85.6
H = 2.35
court_walls = []


def white_wall(a, b, gap=None):
    du, dv = unit(a, b)
    L = math.dist(a, b)
    spans = [(0, L)] if gap is None else [(0, gap-0.55), (gap+0.55, L)]
    for s0, s1 in spans:
        p, q = (a[0]+du*s0, a[1]+dv*s0), (a[0]+du*s1, a[1]+dv*s1)
        beam('plaster', p, q, 0.24, -0.1, H)
        beam('stoneDark', p, q, 0.28, -0.1, 0.3)
        beam('tileGrey', (p[0]-du*0.05, p[1]-dv*0.05), (q[0]+du*0.05, q[1]+dv*0.05), 0.46, H, H+0.1)
        beam('ridge', p, q, 0.14, H+0.1, H+0.24)
        court_walls.append((p, q, H+0.2))
    if gap is not None:
        g = (a[0]+du*gap, a[1]+dv*gap)
        beam('plaster', (g[0]-du*0.55, g[1]-dv*0.55), (g[0]+du*0.55, g[1]+dv*0.55), 0.24, 2.15, H)
        beam('stoneDark', (g[0]-du*0.55, g[1]-dv*0.55), (g[0]+du*0.55, g[1]+dv*0.55), 0.3, 2.07, 2.15)
        for s in (-1, 1):
            beam('stoneDark', (g[0]+du*s*0.5, g[1]+dv*s*0.5), (g[0]+du*s*0.55, g[1]+dv*s*0.55), 0.3, 0, 2.15)
        # 书卷额: a grey brick plaque over the door, its ends rolled like a scroll.
        nx, ny = -dv, du
        for side in (-1, 1):
            c = (g[0]+nx*side*0.14, g[1]+ny*side*0.14)
            beam('stoneLight', (c[0]-du*0.42, c[1]-dv*0.42), (c[0]+du*0.42, c[1]+dv*0.42), 0.04, 2.25, 2.55)
            for e in (-1, 1):
                r = (c[0]+du*e*0.45, c[1]+dv*e*0.45)
                prism('stone', circle(r[0], r[1], 0.06, 8), 2.22, 2.58)


white_wall((u0, w0), (u1, w0))
white_wall((u0, w0), (u0, w1))
white_wall((u1, w0), (u1, w1), gap=2.1)
box('stoneDark', u0+0.12, u1-0.12, w0+0.12, w1, -0.05, 0.035)
# 花街铺地: the pebble mosaic with its crabapple flowers is a picture the game lays on 'pebble' (zhuozhengVisit.ts
# pebbleMosaic; uvs in metres). The raised white five-lobed slabs and coloured discs here before read as giant flat
# decals (both judges, ISSUES B220).
pv = [(u0+0.12, w0+0.12, 0.037), (u1-0.12, w0+0.12, 0.037), (u1-0.12, w1, 0.037), (u0+0.12, w1, 0.037)]
face('pebble', pv, up=True, uv=[(x, y) for x, y, _ in pv])
# The rockery flower bed (湖石花台): a low kerb of old stone; its lake stones are the garden's rockery shapes, set by
# landmarks.ts (zhuozhengHaitangBed), with flowering shrubs among them (zz q17: seven-sided prisms read as blocks; B219).
bed = [(u0+0.15, w0+0.15), (u0+2.3, w0+0.15), (u0+2.0, w0+1.0), (u0+0.15, w0+1.25)]
prism('stoneOld', bed, 0.03, 0.42)
prism('earth', [(x+(0.06 if x < u0+1 else -0.06), y+(0.06 if y < w0+0.5 else -0.06)) for x, y in bed], 0.42, 0.45)
# (The flat coloured discs that stood for flowers are gone; the crabapple and shrubs are the game's planting,
# zhuozhengVisit.ts, ISSUES B220.)
crossing_surface([(u0+0.12, w0+0.12), (u1-0.12, w0+0.12), (u1-0.12, w1), (u0+0.12, w1)], 0.04, court_walls)

# 枇杷园: the wavy-topped cloud wall (云墙) with its moon gate (晚翠) north of 玲珑馆 (zz q19).
key = '枇杷园云墙'
CX, CY, TX, TY = 0, 0, 1, 0
wy, ua, ub, mg, mr = 82.5, 10.2, 24.0, 17.3, 1.05
cloud = []
n = 72
zc = mr+0.08


def under(s):
    # The wall's foot along it: up over the moon gate's round opening.
    return zc+math.sqrt(mr*mr-(s-mg)**2) if abs(s-mg) < mr else -0.1


for i in range(n):
    s0, s1 = ua+(ub-ua)*i/n, ua+(ub-ua)*(i+1)/n
    if s0 < mg-mr < s1: s1 = mg-mr
    if s0 < mg+mr < s1: s0 = mg+mr
    top0 = 2.2+0.55*math.sin((s0-ua)/(ub-ua)*math.tau*2.2)
    top1 = 2.2+0.55*math.sin((s1-ua)/(ub-ua)*math.tau*2.2)
    for v, flip in ((wy-0.12, False), (wy+0.12, True)):
        quad = [(s0, v, under(s0)), (s1, v, under(s1)), (s1, v, top1), (s0, v, top0)]
        if abs((s0+s1)/2-mg) < mr:
            # The wall below the round opening's middle, outside the circle (the lower corners).
            low = [(s0, v, -0.1), (s1, v, -0.1), (s1, v, zc-math.sqrt(max(0, mr*mr-(s1-mg)**2))), (s0, v, zc-math.sqrt(max(0, mr*mr-(s0-mg)**2)))]
            face('plaster', low[::-1] if flip else low)
        face('plaster', quad[::-1] if flip else quad)
    face('tileGrey', [(s0, wy-0.24, top0), (s1, wy-0.24, top1), (s1, wy+0.24, top1), (s0, wy+0.24, top0)], up=True)
    face('ridge', [(s0, wy-0.08, top0+0.12), (s1, wy-0.08, top1+0.12), (s1, wy+0.08, top1+0.12), (s0, wy+0.08, top0+0.12)], up=True)
    for v in (wy-0.24, wy+0.24):
        face('ridge', [(s0, v, top0-0.05), (s1, v, top1-0.05), (s1, v, top1), (s0, v, top0)])
        face('ridge', [(s0, v, top0), (s1, v, top1), (s1, v, top1-0.05), (s0, v, top0-0.05)])
# The wall's pieces stop at the gate's edges and rise over its round top above, so the opening is real; a grey stone
# ring frames it on both faces and lines its reveal.
for j in range(28):
    a0, a1 = j*math.tau/28, (j+1)*math.tau/28
    face('stone', [(mg+mr*math.cos(a0), wy-0.125, zc+mr*math.sin(a0)), (mg+mr*math.cos(a1), wy-0.125, zc+mr*math.sin(a1)),
                   (mg+mr*math.cos(a1), wy+0.125, zc+mr*math.sin(a1)), (mg+mr*math.cos(a0), wy+0.125, zc+mr*math.sin(a0))])
for v in (wy-0.125, wy+0.125):
    for j in range(28):
        a0, a1 = j*math.tau/28, (j+1)*math.tau/28
        ring = [(mg+mr*math.cos(a0), v, zc+mr*math.sin(a0)), (mg+mr*math.cos(a1), v, zc+mr*math.sin(a1)),
                (mg+(mr+0.12)*math.cos(a1), v, zc+(mr+0.12)*math.sin(a1)), (mg+(mr+0.12)*math.cos(a0), v, zc+(mr+0.12)*math.sin(a0))]
        face('stone', ring if v < wy else ring[::-1])
walls_cloud = [((ua, wy), (mg-mr, wy), 2.2), ((mg+mr, wy), (ub, wy), 2.2)]
crossing_surface([(mg-mr, wy-0.3), (mg+mr, wy-0.3), (mg+mr, wy+0.3), (mg-mr, wy+0.3)], 0.02, walls_cloud)

# 涵青亭: the half pavilion against the east wall at the far end of the central pond, open to the water (zz q22).
key = '涵青亭'
CX, CY, TX, TY = 30.6, 97.3, 1, 0
box('stone', -0.95, 0.85, -1.5, 1.5, -0.3, 0.17)
hq = []
for v in (-1.32, 1.32):
    box('stone', -0.88, -0.66, v-0.11, v+0.11, 0.17, 0.3)
    box('lacquer', -0.83, -0.71, v-0.06, v+0.06, 0.28, 2.55)
    hq.append(((-0.83, v-0.06), (-0.71, v+0.06), 2.55))
box('lacquer', -0.83, 0.8, -1.38, -1.26, 2.3, 2.5)
box('lacquer', -0.83, 0.8, 1.26, 1.38, 2.3, 2.5)
box('lacquer', -0.85, -0.69, -1.32, 1.32, 2.3, 2.5)
# The two side seats (坐槛): a low plastered base under a timber board, not a lone rail from post to wall that read as a
# stick poking out of the post (day-zz-hanqing2, 第五轮 A; ISSUES B221).
for v in (-1.32, 1.32):
    box('plaster', -0.76, 0.82, v-0.1, v+0.1, 0.17, 0.42)
    box('lacquer', -0.8, 0.82, v-0.15, v+0.15, 0.42, 0.5)
    hq.append(((-0.8, v), (0.82, v), 0.5))
# The wall it leans on runs on either side, a stretch of garden wall under a tiled coping with a lattice window each
# side, not a lone board (zz q26, ISSUES B220).
# (As tall as the garden's east wall, 4.3 m, so the half roof's ridge (3.55 m) meets the wall's face below its coping; at
# 3.55 m the ridge ran into the coping and read as the roof stuck through the wall's top, 第五轮 A; ISSUES B221.)
HQ_TOP = 4.3
box('plaster', 0.82, 1.06, -3.0, 3.6, -0.1, HQ_TOP)
box('stoneDark', 0.8, 1.08, -3.0, 3.6, -0.1, 0.35)
for sgn in (-1, 1):
    face('roof', [(0.94+sgn*0.36, -3.05, HQ_TOP-0.05), (0.94+sgn*0.36, 3.65, HQ_TOP-0.05), (0.94, 3.65, HQ_TOP+0.17), (0.94, -3.05, HQ_TOP+0.17)], up=True)
    face('ridge', [(0.94+sgn*0.36, -3.05, HQ_TOP-0.13), (0.94+sgn*0.36, 3.65, HQ_TOP-0.13), (0.94+sgn*0.36, 3.65, HQ_TOP-0.05), (0.94+sgn*0.36, -3.05, HQ_TOP-0.05)][::sgn])
box('tileGrey', 0.8, 1.08, -3.05, 3.65, HQ_TOP-0.13, HQ_TOP-0.05)
box('ridge', 0.88, 1.0, -3.05, 3.65, HQ_TOP+0.15, HQ_TOP+0.25)
for v in (-2.2, 2.7):
    for side in (0.81, 1.07):
        box('stoneLight', side-0.01, side+0.01, v-0.42, v+0.42, 1.25, 2.1)
        box('shade', side-0.006, side+0.006, v-0.34, v+0.34, 1.33, 2.02)
        # 漏窗: the halls' lattice picture on both faces, not a black hole in the wall (wip shot 12-04, ISSUES B220).
        d = -0.013 if side < 0.9 else 0.013
        q = [(side+d, v-0.34, 1.33), (side+d, v+0.34, 1.33), (side+d, v+0.34, 2.02), (side+d, v-0.34, 2.02)]
        uv = [(0.086, 1.0), (0.5, 1.0), (0.5, 1.69), (0.086, 1.69)]
        face('lattice', q, uv=uv)
        face('lattice', q[::-1], uv=uv[::-1])
shifted(0.82, 0, lambda: roof(3.6, 3.6, 2.55, 0.85, n=4, half=True, sweep_up=0.16))
crossing_surface([(-0.95, -1.5), (0.82, -1.5), (0.82, 1.5), (-0.95, 1.5)], 0.17, hq+[((0.82, -3.0), (0.82, 3.6), HQ_TOP), ((1.06, -3.0), (1.06, 3.6), HQ_TOP)])

# ---------- 中部的廊 (ISSUES B223, 用户 12-04: the halls stood apart, no gallery joining them) ----------
# Two galleries of the real garden's 中部, drawn with the 水廊's builder (water_corridor): 
#  · 倚虹亭的直廊: the straight gallery on the wall between the 中部 and the 东部, from the bridge head over the 东部's
#    pond north past 海棠春坞's court door to by 涵青亭, 倚虹亭 a half pavilion on it facing west (游记: 倚虹亭「在复廊西面的
#    直廊上，坐东朝西」). Its wall on the east, a level eave, a seat rail on the open west side, left open at the court's
#    door and the court path's end. The map's 倚虹亭 stood beside the path, apart; it is drawn here instead.
#  · 柳阴路曲: the open zigzag gallery (空廊) on the strip east of the 水廊's wall, from by 别有洞天 north to the head of the
#    见山楼 bridge, met by the 亭西曲桥 from 荷风四面亭 (中文维基: 「亭西曲桥通向柳荫路曲，自此折向北，经爬山廊，至见山楼」).
#    The 爬山廊 that climbs to 见山楼's upper floor is not drawn: the game's 见山楼 has no floor up there to reach.
CX, CY, TX, TY = 0, 0, 1, 0
YIHONG = (32.4, 88.8)
key = '倚虹亭直廊'
water_corridor(line=[(32.4, 74.0), (32.4, 93.2)], rises=(), bench=True, wave=False,
               gaps=((8.8, 11.0, 1),), skip=((YIHONG[1]-1.8-74.0, YIHONG[1]+1.8-74.0),))
# 倚虹亭: the 涵青亭 half pavilion again, its back the gallery's wall, a seat across its open west front.
key = '倚虹亭'
CX, CY, TX, TY = YIHONG[0], YIHONG[1], 1, 0
box('stone', -0.95, 0.85, -1.8, 1.8, -0.3, 0.17)
yh = []
for v in (-1.32, 1.32):
    box('stone', -0.88, -0.66, v-0.11, v+0.11, 0.17, 0.3)
    box('lacquer', -0.83, -0.71, v-0.06, v+0.06, 0.28, 2.55)
    yh.append(((-0.83, v-0.06), (-0.71, v+0.06), 2.55))
box('lacquer', -0.85, -0.69, -1.32, 1.32, 2.3, 2.5)
box('plaster', -0.86, -0.68, -1.26, 1.26, 0.17, 0.42)
box('lacquer', -0.9, -0.64, -1.26, 1.26, 0.42, 0.5)
yh.append(((-0.77, -1.26), (-0.77, 1.26), 0.5))
YH_TOP = 3.95
box('plaster', 0.82, 1.06, -1.85, 1.85, -0.1, YH_TOP)
box('stoneDark', 0.8, 1.08, -1.85, 1.85, -0.1, 0.35)
box('tileGrey', 0.78, 1.1, -1.9, 1.9, YH_TOP-0.08, YH_TOP)
box('ridge', 0.88, 1.0, -1.9, 1.9, YH_TOP, YH_TOP+0.1)
for side in (0.81, 1.07):
    d = -0.013 if side < 0.9 else 0.013
    box('stoneLight', side-0.01, side+0.01, -0.42, 0.42, 1.25, 2.1)
    box('shade', side-0.006, side+0.006, -0.34, 0.34, 1.33, 2.02)
    q = [(side+d, -0.34, 1.33), (side+d, 0.34, 1.33), (side+d, 0.34, 2.02), (side+d, -0.34, 2.02)]
    uv = [(0.086, 1.0), (0.5, 1.0), (0.5, 1.69), (0.086, 1.69)]
    face('lattice', q, uv=uv)
    face('lattice', q[::-1], uv=uv[::-1])
shifted(0.82, 0, lambda: roof(3.6, 3.6, 2.55, 0.85, n=4, half=True, sweep_up=0.16))
crossing_surface([(-0.95, -1.8), (0.82, -1.8), (0.82, 1.8), (-0.95, 1.8)], 0.17, yh+[((0.82, -1.85), (0.82, 1.85), YH_TOP), ((1.06, -1.85), (1.06, 1.85), YH_TOP)])

# 柳阴路曲 and the 亭西曲桥 (map points, turned into the gate frame).
CX, CY, TX, TY = 0, 0, 1, 0
LIUYIN = [local(*p) for p in ((164.95, 933.3), (165.0, 938.5), (166.3, 943.3), (168.9, 946.4), (168.7, 951.0), (167.3, 955.0), (165.8, 957.5))]
TINGXI = [local(*p) for p in ((181.9, 944.82), (177.5, 946.2), (174.0, 944.8), (170.1, 946.4))]
stations = corridor_stations(LIUYIN)
run = [0.0]
for a, b in zip(stations, stations[1:]):
    run.append(run[-1]+math.dist(a, b))
meet = run[min(range(len(stations)), key=lambda i: math.dist(stations[i], TINGXI[-1]))]
key = '柳阴路曲'
water_corridor(line=LIUYIN, rises=(), bench=True, wave=False, walled=False, gaps=((meet-0.75, meet+0.75, -1),))
slab_bridge('亭西曲桥', TINGXI, rails=True)

# 小飞虹: a covered timber bridge, red-brown lattice rails and posts that ride the arched stone deck the town draws
# (zz q14 both judges: the rails stood at fixed heights and sank into the hump, so it read as a dry stone crossing;
# ISSUES B219). DECK is the town's walking height along the bridge line, every 0.05 of its length from its SW end
# (Terrain.heightAt sampled 12-04; the deck runs on 1.35 lengths, past the NE end of the road line).
key='小飞虹桥'
obj=next(o for o in WORLD['roads'] if o.get('n',-1)>=0 and WORLD['names'][o['n']]==key)
a,b=[local(x,y) for x,y in zip(obj['p'][::2],obj['p'][1::2])]
CX,CY=(a[0]+b[0])/2,(a[1]+b[1])/2
w=math.dist(a,b);TX,TY=(b[0]-a[0])/w,(b[1]-a[1])/w
DECK=[0.18,0.198,0.251,0.335,0.441,0.56,0.681,0.793,0.887,0.953,0.986,0.987,0.973,0.946,0.907,0.859,0.801,0.736,
      0.666,0.594,0.521,0.451,0.385,0.325,0.274,0.232,0.202,0.185]
def deck(t):
    f=min(max((t/w+0.5)/0.05,0),len(DECK)-1.001)
    i=int(f)
    return DECK[i]+(DECK[i+1]-DECK[i])*(f-i)
def strip(material,t0,t1,y,half,lo0,hi0,lo1,hi1):
    """A board along the bridge between t0 and t1, its bottom and top rising with the deck."""
    A,B=(t0,deck(t0)),(t1,deck(t1))
    q=lambda t,z,dy:(t,y+dy,z)
    for dy in (-half,half):
        pts=[q(t0,A[1]+lo0,dy),q(t1,B[1]+lo1,dy),q(t1,B[1]+hi1,dy),q(t0,A[1]+hi0,dy)]
        face(material,pts if dy>0 else pts[::-1])
    face(material,[q(t0,A[1]+hi0,-half),q(t0,A[1]+hi0,half),q(t1,B[1]+hi1,half),q(t1,B[1]+hi1,-half)][::-1])
    face(material,[q(t0,A[1]+lo0,-half),q(t1,B[1]+lo1,-half),q(t1,B[1]+lo1,half),q(t0,A[1]+lo0,half)][::-1])
T0,T1=-w/2+0.25,w/2+0.85*w*0.25
EAVE=3.15
for y in (-1.11,1.11):
    bays=6
    for i in range(bays+1):
        t=T0+(T1-T0)*i/bays
        box('lacquer',t-0.065,t+0.065,y-0.065,y+0.065,deck(t)-0.05,EAVE+0.03)
    n=max(2,round((T1-T0)/0.34))
    for i in range(n):
        t0,t1=T0+(T1-T0)*i/n,T0+(T1-T0)*(i+1)/n
        strip('lacquer',t0,t1,y,0.075,0.84,0.97,0.84,0.97)
        strip('lacquer',t0,t1,y,0.06,0.05,0.16,0.05,0.16)
        strip('lacquer',t0,t1,y,0.04,0.48,0.53,0.48,0.53)
        # the deck's timber facing: a red-brown fascia over the stone deck's edge and its low kerb (canals.ts
        # XIAOFEIHONG_KERB), just outside the deck's side wall (hw 1.25 + 0.26)
        strip('lacquer',t0,t1,1.53 if y>0 else -1.53,0.025,-0.36,0.14,-0.36,0.14)
        for k in (0.25,0.75):
            t=t0+(t1-t0)*k
            box('lacquer',t-0.024,t+0.024,y-0.04,y+0.04,deck(t)+0.16,deck(t)+0.84)
    # a beam and hanging lattice frieze (挂落) under the eave between the posts
    box('lacquer',T0,T1,y-0.07,y+0.07,EAVE-0.26,EAVE-0.12)
    for i in range(int((T1-T0)/0.22)):
        t=T0+0.11+i*0.22
        box('lacquer',t-0.014,t+0.014,y-0.03,y+0.03,EAVE-0.5,EAVE-0.26)
    box('lacquer',T0,T1,y-0.03,y+0.03,EAVE-0.52,EAVE-0.48)
shifted((T0+T1)/2,0,lambda: roof(T1-T0+0.64,2.83,EAVE,0.74))

key='与谁同坐轩'
CX,CY=WEST['fan']['center']
outward=math.radians(WEST['fan']['outwardDegrees'])
TX,TY=math.sin(outward),-math.cos(outward)
lifted(FAN_LIFT,fan_pavilion)
fan_seat()
key='笠亭'
CX,CY=WEST['hat']['center']
TX,TY=1,0
hat_pavilion()
key='别有洞天'
CX,CY=WEST['gate']['center']
west_moon_gate()
key='水廊'
CX,CY=0,0
water_corridor()

for (key,material),(verts,polys) in parts.items():
    mesh=bpy.data.meshes.new(key)
    mesh.from_pydata(verts,[],polys)
    if (key,material) in UVS:
        layer=mesh.uv_layers.new(name='UVMap')
        table=UVS[(key,material)]
        for loop in mesh.loops:
            layer.data[loop.index].uv=table.get(loop.vertex_index,(0,0))
    mesh.update()
    obj=bpy.data.objects.new(key,mesh)
    bpy.context.collection.objects.link(obj)
    mat=bpy.data.materials.new(key+'|'+material)
    mat.use_nodes=True
    mat.node_tree.nodes.get('Principled BSDF').inputs['Base Color'].default_value=tuple((v/255)**2.2 for v in COLOURS[material])+(1,)
    mesh.materials.append(mat)

bpy.ops.export_scene.gltf(filepath=str(ROOT/'public/models/zhuozheng-garden.glb'),export_format='GLB')
# Floors that reach from the bank out over the pond are walked as platforms, so the pond's bank wall opens under them: as
# plain floors the 0.8 m bank ran across the middle and the water half could not be walked into (invariants 园林模型
# 「廊桥跨岸不通」, B223).
for name in ('芙蓉榭', '园内33'):
    walkable[name]['landing'] = True
out=ROOT/'src/world/zhuozhengStructures.json'
out.write_text('{\n'+',\n'.join('  '+json.dumps(k,ensure_ascii=False)+': '+json.dumps(v,separators=(',',':')) for k,v in walkable.items())+'\n}\n')
