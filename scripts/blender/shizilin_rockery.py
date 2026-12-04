"""Lion Grove limestone grottoes and an upper rock path, built in the garden gate's metres.

Run Blender headless with --python scripts/blender/shizilin_rockery.py. The exported wall segments,
roof zones and graded surfaces share the visible geometry's dimensions.
"""
import json
import math
from pathlib import Path
from random import Random

import bpy
from mathutils import Vector, noise

ROOT = Path(__file__).resolve().parents[2]
WORLD = ROOT / 'src/world'
layout = json.loads((WORLD / 'shizilinLayout.json').read_text())
whole_garden = json.loads((WORLD / 'shizilinGarden.json').read_text())
rng = Random(1776)
bpy.ops.wm.read_factory_settings(use_empty=True)


def linear(x):
    c = x / 255
    return c / 12.92 if c < 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def material(name, rgb):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    mat.node_tree.nodes.get('Principled BSDF').inputs['Base Color'].default_value = (*map(linear, rgb), 1)
    return mat


limestone = [material(f'limestone-{i}', rgb) for i, rgb in enumerate([
    (96, 95, 86), (112, 109, 99), (124, 121, 110), (136, 133, 122),
    (146, 143, 132), (156, 152, 138), (166, 163, 151), (175, 173, 160),
])]
paving = [material(f'stone-paving-{i}', rgb) for i, rgb in enumerate([
    (124, 116, 100), (142, 135, 118), (156, 149, 131), (168, 159, 144),
])]
walls, roofs, platforms = [], [], []


def mesh(name, verts, faces, palette, shade, smooth=False, recesses=None):
    data = bpy.data.meshes.new(name)
    data.from_pydata(verts, [], faces)
    data.update()
    obj = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(obj)
    for mat in palette:
        data.materials.append(mat)
    for face in data.polygons:
        face.use_smooth = smooth
        tone = shade(face.center, face.normal)
        if recesses is not None:
            depth = sum(recesses[v] for v in face.vertices) / len(face.vertices)
            tone -= round(depth * 8.5)
        face.material_index = max(0, min(len(palette)-1, tone))
    return obj


def rock_shading(point, normal):
    tone = noise.noise(point * 1.18) * 1.2 + noise.noise(point * 4.1) * 0.87
    damp = 1.1 if point.z < 0.43 else 0
    return round(4.6 + tone + max(-.75, min(.75, normal.z)) - damp)


def erosion(point):
    """Clusters of rounded pits interrupted by deep joints and intact shoulders."""
    drift = noise.noise_vector(point * 2.4) * .23
    warped = point + drift
    coarse, _ = noise.voronoi(warped * 4.15)
    small, _ = noise.voronoi(warped * 12.3)
    pocket = max(0, 1 - coarse[0] / .76)**1.5
    pores = max(0, 1 - small[0] / .83)**1.4
    joint = max(0, 1 - (coarse[1] - coarse[0]) / .105)**2
    seam_weight = max(0, min(1, .36 + noise.noise(point * 5.7) * 1.48))
    patch = max(.12, min(1, .69 + noise.noise(point * 1.85) * 1.18))
    return patch * (.33*pocket + .085*pores) + .14*joint*seam_weight


def sections(path, widths):
    out = []
    for i, p in enumerate(path):
        back = (p - path[i-1]).normalized() if i else (path[1]-p).normalized()
        ahead = (path[i+1]-p).normalized() if i+1 < len(path) else back
        normal = Vector((-ahead.y, ahead.x))
        miter = (Vector((-back.y, back.x)) + normal).normalized()
        offset = miter * (widths[i] / max(0.68, miter.dot(normal)))
        out.append((p + offset, p - offset))
    return out


def closest(p, line):
    projections = []
    for a, b in zip(line, line[1:]):
        edge = b-a
        t = max(0, min(1, (p-a).dot(edge)/edge.length_squared))
        q = a+t*edge
        projections.append(((p-q).length, q))
    return min(projections, key=lambda pair: pair[0])


upper_line = [Vector(row[:2]) for row in layout['upper']]
upper_rise = [row[2] for row in layout['upper']]


def upper_at(p):
    """How far p is from the upper stone path's line, and the path's tread height there."""
    best = (1e9, 0)
    for (a, b), (ha, hb) in zip(zip(upper_line, upper_line[1:]), zip(upper_rise, upper_rise[1:])):
        edge = b-a
        t = max(0, min(1, (p-a).dot(edge)/edge.length_squared))
        d = (p-(a+t*edge)).length
        if d < best[0]:
            best = (d, ha+(hb-ha)*t)
    return best
tunnel_line = [Vector(row[:2]) for row in layout['tunnel']]
HALLS = [(*b['center'], b['size'][0]/2, b['size'][1]/2) for b in whole_garden['buildings']]
DROPPED = []
# The paved walks on the ground round the mass (shizilinVisit.ts paves them 1.55–1.62 m wide): no stone stands in them.
ground_walks = [[Vector(row[:2]) for row in walk] for walk in (
    layout['entrance'], layout['pond'], layout['return'],
    *(whole_garden[k] for k in ('east', 'west', 'south', 'lake', 'halls', 'cypress', 'lotus', 'gallery', 'exit', 'caveApproach', 'branchReturn')))]
# Both caves' lines and their widest half-width: no stone's collision ring reaches into either.
CAVES = [([Vector(r[:2]) for r in rows], max(r[2] for r in rows)) for rows in (layout['tunnel'], whole_garden['branch'])]
branch_clear = [Vector(row[:2]) for row in [
    *whole_garden['caveApproach'][:-1], *whole_garden['branch'], *whole_garden['branchReturn'][1:3]
]]


def stone(x, y, base, a, b, h, seed, pierced=False, clearance=None, solid=False, cave=None):
    center = Vector((x,y))
    dist, nearest = closest(center, upper_line)
    width = max(a,b)
    keep = .76 + width*1.16
    if dist < keep:
        if dist < .12:
            return
        shifted = nearest + (center-nearest)*(keep/dist)
        cave_gap, _ = closest(shifted, tunnel_line)
        if cave_gap < 1.04 + width*.69:
            # The strip between the two routes is too thin for this boulder.
            return
        x,y = shifted
    if clearance and base < 2.36:
        center = Vector((x,y))
        dist, nearest = closest(center, clearance)
        keep = 1.04 + width*1.17
        if dist < keep:
            if dist < .16:
                return
            x,y = nearest + (center-nearest)*(keep/dist)
    count = max(28, min(44, round(2 * math.pi * width / .145)))
    n = max(20, min(36, round(h / .108)))
    if 0 < base < 2.36:
        # A summit set up on the mass runs down to the ground behind the stones in front of it, rather than standing
        # on a point in the air (szl q21; ISSUES B216). The random draws and the rings are the same as before.
        h += base + .12
        base = -.12
    theta = rng.uniform(-math.pi, math.pi)
    # (After the draw, so the stones after it keep their places: one on a paved walk is left out, szl q14.)
    if base < 2.36 and any(len(walk) > 1 and closest(Vector((x, y)), walk)[0] < .84 + width * .63 for walk in ground_walks):
        return
    # Nor one standing into a hall's walls (卧云室's floor was pierced by the mass's stones, szl woyun, ISSUES B221).
    if base < 2.36 and any(abs(x-hx) < sx+.15+.8*width and abs(y-hy) < sy+.15+.8*width for hx, hy, sx, sy in HALLS):
        DROPPED.append((round(x, 2), round(y, 2)))
        return
    cs, sn = math.cos(theta), math.sin(theta)
    off = Vector((seed * .27, seed * .177, seed * .31))
    verts, faces, recesses = [], [], []
    for i in range(n+1):
        t = i / n
        z = (t - .5) * 2
        heel = max(0, .57 - t*3.5) if base < 0 else .002
        shoulder = .70 + .27*math.sin(seed*.31)
        radius = max(.002, heel, math.sin(math.pi*t)**shoulder) * (1.08 - .26*t)
        for k in range(count):
            phi = k * 2*math.pi/count
            nx, ny = math.cos(phi), math.sin(phi)
            p = Vector((radius*nx, radius*ny, 1.6*z))
            forms = noise.noise(p*2.15 + off)
            detail = noise.fractal(p * 5.1 + off, .88, 2.0, 3)
            r = radius * (1 + .35*forms + .17*detail + .1*math.cos(z*12+3*nx+2*forms))
            px = a * (r*nx + .19*z + .09*math.sin(z*5 + seed))
            py = b * (r*ny + .12*z + .06*math.cos(z*3+seed))
            zz = base + h*t + min(.16, .07*h) * radius * (forms + .55*detail)
            vx, vy = x + cs*px - sn*py, y + sn*px + cs*py
            # Cut the pockets into the volume so they cannot take space away from either path.
            # (No deeper than a third of the stone's own radius there: a pit cut through the stone turns its face
            # inside out into a paper-thin fin, szl q14.)
            depth = min(erosion(Vector((vx, vy, zz))) * min(1, radius * 2.4), .34 * math.hypot(px, py))
            verts.append((vx - depth*(cs*nx - sn*ny), vy - depth*(sn*nx + cs*ny), zz))
            recesses.append(depth)
    # Nor into the upper stone path's walking width, between its tread and head height (the stone through the slab
    # walk at the fork, day-szl-fork; ISSUES B219). After every draw, so the stones after it keep their places.
    for vx, vy, vz in verts:
        gap, tread = upper_at(Vector((vx, vy)))
        # (Only along the walk's foot, the fork, where it leaves the ground: higher up the tall stones beside it are the
        # cave's outer wall.)
        if gap < .95 and tread < .7 and tread + .12 < vz < tread + 1.8:
            return
    if clearance:
        # Tight inside bends have two nearby legs. Reject a stone if any of its base cuts into either one.
        for vx,vy,vz in verts:
            if .13 < vz < 2.18 and closest(Vector((vx,vy)), clearance)[0] < .54:
                return
    faces.append(tuple(reversed(range(count))))
    for i in range(n):
        for k in range(count):
            j, l = i*count, (k+1) % count
            faces.append((j+k, j+l, j+l+count, j+k+count))
    faces.append(tuple(range(n*count, (n+1)*count)))
    obj = mesh('Water-eroded limestone', verts, faces, limestone, rock_shading, smooth=True, recesses=recesses)
    if pierced:
        bpy.ops.mesh.primitive_uv_sphere_add(segments=20, ring_count=12,
                                            location=(x, y, base + .62*h))
        cutter = bpy.context.object
        cutter.scale = (.48*a, 2.1*max(a,b), .15*h)
        cutter.rotation_euler.z = theta
        mod = obj.modifiers.new('Through-opening in the limestone', 'BOOLEAN')
        mod.operation, mod.object = 'DIFFERENCE', cutter
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.modifier_apply(modifier=mod.name)
        bpy.data.objects.remove(cutter, do_unlink=True)
    radius = width * .63
    cx, cy = x, y
    if cave and solid:
        # A cave's wall stone: solid all round outside the tunnel (no walking into it from the courts round the mass,
        # szl q14), its ring moved off the tunnel the rails already close rather than shrunk (ISSUES B216).
        for line, half in CAVES:
            gap, foot = closest(Vector((cx, cy)), line)
            need = half + .45 + radius
            if gap < need:
                away = (Vector((cx, cy)) - foot)
                away = away.normalized() if away.length > 1e-6 else Vector((0, 1))
                cx, cy = Vector((cx, cy)) + away * (need - gap)
    if solid:
        ring = [(cx+radius*math.cos(k*math.tau/9),cy+radius*math.sin(k*math.tau/9)) for k in range(9)]
        for A,B in zip(ring,ring[1:]+ring[:1]):
            walls.append([*A,*B,base+h])


def span(controls, i, t):
    return controls[i].lerp(controls[i+1], t)


def arch(tunnel, left, right, stations, first, last):
    """Two irregular arch surfaces enclose a solid limestone crown above the kept-open envelope."""
    rings, faces, recesses, n, divisions = [], [], [], 56, 24
    for i in range(first, last):
        a, b = left[i:i+2], right[i:i+2]
        for j in range(divisions + (i+1 == last)):
            t = j / divisions
            A, B = a[0].lerp(a[1], t), b[0].lerp(b[1], t)
            rim = stations[i][3]*(1-t) + stations[i+1][3]*t
            row = []
            cross_axis = (B - A).normalized()
            tangent = (tunnel[i+1] - tunnel[i]).normalized()
            for k in range(n):
                angle = 2*math.pi*k/n
                cross = (1-math.cos(angle)) / 2
                p = A.lerp(B, cross)
                if k <= n//2:
                    contour = max(0, math.sin(angle)) ** .61
                    z = .35 + contour*(rim-.35) + .20*contour*math.cos(angle*3.2+t*2.2+i)
                    z += .22 * noise.noise(Vector((p.x*2, p.y*2, z*2))) * contour
                else:
                    # The outer face swells and breaks into edges above the arch.
                    crest = max(0, -math.sin(angle))**.72
                    z = .35 + crest*(rim+.68)
                    p = p.lerp((A+B)/2, -.7*(1-crest))
                vertex = Vector((*p, z))
                depth = erosion(vertex)
                # Recess outward from the opening, with the most relief at the crown and springing.
                p -= cross_axis * depth * math.cos(angle)
                z += depth * math.sin(angle)
                front = max(0, 1-2*t) if i == first else 0
                rear = max(0, 2*t-1) if i+1 == last else 0
                portal = front + rear
                if portal:
                    lip = .22*math.sin(5*angle+.6*i) + .14*math.sin(9*angle)
                    chip = .26*noise.noise(vertex*6.0) + .22*noise.noise(vertex*2.0)
                    # Kept under 0.4 of the piece's length so the rings never pass each other: past that the
                    # surface folded back into paper-thin fins standing up at the portals (szl q14, ISSUES B216).
                    reach = .4 * (tunnel[i+1] - tunnel[i]).length
                    p += tangent * max(-reach, min(reach, lip + chip)) * portal
                row.append((*p, z))
                recesses.append(depth)
            rings.append(row)
        # Keep the same stone placements when changing the vault's mesh resolution.
        for _ in range((9 if i+1 == last else 8)*10):
            rng.random()
        # Clamp the camera to the crown, with mitered edges shared by both adjoining pieces.
        zone = [list(left[i]), list(right[i]), list(right[i+1]), list(left[i+1])]
        roofs.append({'ring': zone, 'h': min(stations[i][3], stations[i+1][3]) - .16})
    for i in range(len(rings)-1):
        for k in range(n):
            a, b = i*n, (k+1) % n
            faces.append((a+k, a+k+n, a+b+n, a+b))
    for index in (0, (len(rings)-1)*n):
        for k in range(n//2):
            cap = list(dict.fromkeys([index+k, index+k+1, index+(n-k-1)%n, index+(n-k)%n]))
            faces.append(tuple(cap))
    obj = mesh('Irregular cave vault', [v for row in rings for v in row], faces, limestone, rock_shading,
               smooth=True, recesses=recesses)
    # Recalculate front faces on the closed shell to keep the underside visible on foot.
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.object.mode_set(mode='OBJECT')
    obj.select_set(False)



def branch_ledge(a, b, inner_a, inner_b):
    count, height_steps = 18, 14
    verts, faces = [], []
    backward = (a-inner_a).lerp(b-inner_b,.5).normalized()
    for k in range(count+1):
        p = a.lerp(b,k/count)
        for i in range(height_steps+1):
            t = i/height_steps
            height = -.08 + t*(2.01 + .29*math.sin(k/count*4.3))
            cut = erosion(Vector((*p,height)))
            v = p+backward*(.06 + .30*t*t + cut)
            verts.append((*v,height))
    for k in range(count):
        for i in range(height_steps):
            a = k*(height_steps+1)+i
            b = a+height_steps+1
            faces.append((a,b,b+1,a+1))
    c = Vector(verts[1])-Vector(verts[0])
    d = Vector(verts[height_steps+1])-Vector(verts[0])
    if d.cross(c).dot(Vector((*backward,0)))>0:
        faces=[face[::-1] for face in faces]
    mesh('Layered branch wall',verts,faces,limestone,rock_shading,smooth=True)


def build_cave(stations, caps, clearance=None):
    tunnel = [Vector(row[:2]) for row in stations]
    left, right = (list(edge) for edge in zip(*sections(tunnel, [r[2] for r in stations])))
    for rail, sense in [(left, 1), (right, -1)]:
        for i in range(len(tunnel)-1):
            a, b = rail[i:i+2]
            walls.append([*a, *b, 3.4])
            if clearance:
                branch_ledge(a, b, tunnel[i], tunnel[i+1])
            for j in range(3):
                p = span(rail, i, (j+.5)/3)
                away = (p-span(tunnel, i, (j+.5)/3)).normalized()
                center = p + away * rng.uniform(.74, 1.02)
                peak = rng.uniform(1.85, 3.55)
                stone(*center, -.12, rng.uniform(.66, .98), rng.uniform(.62, .96), peak, rng.randrange(999), clearance=clearance,
                      solid=True, cave=(tunnel, max(r[2] for r in stations)))
                if (i+j+(sense == 1)) % 3 == 1:
                    # Slender pierced summits sit behind the foot of the wall and keep the path below clear.
                    high = center + away * rng.uniform(.18, .40)
                    stone(*high, 1.1, rng.uniform(.55, .81), rng.uniform(.49, .74),
                          rng.uniform(2.3, 3.65), rng.randrange(999), (i+j)%2 == 0, clearance=clearance,
                          solid=True, cave=(tunnel, max(r[2] for r in stations)))


    for first, last in caps:
        arch(tunnel, left, right, stations, first, last)
        # Crowns sit in overlapping layers like loose slabs pinned between the tall stones.
        for i, t in [(first, .12), (last-1, .83)]:
            p = span(tunnel, i, t)
            left_rim = span(left, i, t)
            skew = (left_rim-p).normalized()
            p += skew*rng.uniform(-.29, .29)
            stone(*p, 2.45, rng.uniform(.88, 1.18), rng.uniform(.57, .75),
                  rng.uniform(.82, 1.27), rng.randrange(999))

    # Continuous fitted flagstones beneath the arches, offset seams and heterogeneous slabs.
    for i in range(len(tunnel)-1):
        length = (tunnel[i+1]-tunnel[i]).length
        count = math.ceil(length/.59)
        for j in range(count):
            a, b = j/count+.004, (j+1)/count-.004
            edges = [span(left,i,a), span(right,i,a), span(left,i,b), span(right,i,b)]
            seam = rng.uniform(.32,.68)
            q = [edges[0].lerp(edges[1], seam-.007), edges[2].lerp(edges[3], seam+.007)]
            for slab in [[edges[0], q[0], q[1], edges[2]], [q[0], edges[1], edges[3],q[1]]]:
                color = rng.randrange(len(paving))
                v = [(*p, layout['caveFloor']) for p in slab]
                mesh('Fitted cave flagstone', v, [(0,1,2),(0,2,3)], paving, lambda *_: color)


build_cave(layout['tunnel'], layout['roofRuns'])

upper = [Vector(row[:2]) for row in layout['upper']]
heights = [row[2] for row in layout['upper']]
edges = sections(upper, [1.01]*len(upper))
for i in range(len(upper)-1):
    a,b = upper[i:i+2]
    l,r = edges[i]
    L,R = edges[i+1]
    outline = [l, r, R, L]
    h, H = heights[i:i+2]
    platforms.append({'ring': [list(p) for p in outline], 'a': list(a), 'b': list(b), 'h0': h, 'h1': H})
    count = math.ceil((b-a).length/.40)
    for j in range(count):
        f, g = j/count, (j+1)/count
        z, Z = h+(H-h)*f, h+(H-h)*g
        p,q,P,Q = l.lerp(L,f),r.lerp(R,f),l.lerp(L,g),r.lerp(R,g)
        v = [(*p,z),(*q,z),(*Q,Z),(*P,Z),(*p,-.15),(*q,-.15),(*Q,-.15),(*P,-.15)]
        color = rng.randint(1, 3)
        mesh('Climbing stone walk', v, [(0,1,2,3),(0,4,5,1),(1,5,6,2),(2,6,7,3),(3,7,4,0)],
             paving, lambda _, normal: color if normal.z > .65 else 0)
    if i not in (0, len(upper)-2):
        for A,B in [(l,L),(r,R)]:
            walls.append([*A, *B, max(h,H)+.68])
            # Low flanking stones flank the higher path and tie it into the mass below.
            for t in (.24,.72):
                p = A.lerp(B,t)
                away = (p-a.lerp(b,t)).normalized()
                p += away * .28
                stone(*p, -.12, .53, .53, (h+(H-h)*t)+rng.uniform(.4,.72), rng.randrange(999), solid=True)
    elif i == 0:
        # The first flight too: their bare slab sides over the ground read as a ramp floating up the hill
        # (szl-fork, judge A; ISSUES B220). Low stones along both sides, open at the ends, no rail wall. (The random
        # stream is put back after them, so every stone after keeps its shape.)
        kept = rng.getstate()
        for A,B in [(l,L),(r,R)]:
            for t in (.2,.5,.8):
                p = A.lerp(B,t)
                away = (p-a.lerp(b,t)).normalized()
                p += away * .26
                stone(*p, -.12, .42, .42, (h+(H-h)*t)+.12+.18*t, 9000+round(t*10)+(0 if A is l else 50)+i, solid=True)
        rng.setstate(kept)

# A few outlying footings and perforated crests continue the mass towards the little ponds.
for k, (x,y,a,b,h) in enumerate([
    (31.0,27.6,.64,.76,2.7),(32.5,28.3,.92,.85,3.0),(33.8,28.9,1.0,1.08,4.18),
    (34.55,29.25,.64,.64,4.70),(35.0,32.15,.53,.47,2.7),(38.5,32,.68,.55,2.6),
    (41.1,31.82,.52,.39,2.7),(42.78,29.21,.57,.45,2.45),(43.0,27.2,.85,.67,3.42),
    (40.62,25.43,.50,.46,3.2),(38.7,25.05,.57,.56,3.5),(34.7,23.9,.57,.48,2.56),
]):
    # (Free-standing by the walks: solid, so no one walks into one and sees inside it, szl q14; ISSUES B216.)
    stone(x,y,-.14,a,b,h,123+k,k in (2,3,8,9),solid=True)


# A smaller enclosed route in the central rock island. Its passages open towards 修竹阁.
rng.seed(8073)
build_cave(whole_garden['branch'], whole_garden['branchRoof'], branch_clear)
# 九狮峰 is read as a group of unfenced freestanding crags outside the hall approach.
for i, (x,y,h,a,b) in enumerate([
    (43.8,18.33,2.65,.56,.49),(44.85,18.67,3.03,.61,.50),(45.32,19.56,2.12,.64,.56),
    (46.25,19.41,3.66,.70,.58),(46.79,20.35,2.82,.66,.53),(45.78,20.75,2.3,.57,.47),
    (44.64,20.43,2.98,.60,.53),(43.91,19.68,2.34,.59,.49),(45.38,19.49,1.2,.79,.63),
]):
    stone(x-2.9,y-2.35,-.14,a,b,h,713+i,i in (1,3,6),solid=True)

def tidy(obj):
    if isinstance(obj, dict):
        return {key: tidy(value) for key, value in obj.items()}
    if isinstance(obj, list):
        return [tidy(v) for v in obj]
    if isinstance(obj, float):
        return round(obj, 5)
    return obj


(WORLD / 'shizilinSurfaces.json').write_text(json.dumps(
    {"walls": tidy(walls), "roofs": tidy(roofs), "platforms": tidy(platforms)},
    ensure_ascii=False, separators=(',', ':')) + '\n')
bpy.ops.export_scene.gltf(filepath=str(ROOT/'public/models/shizilin-rockery.glb'), export_format='GLB')
print("shizilin_rockery: stones left out inside halls:", DROPPED)
