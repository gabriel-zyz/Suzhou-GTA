"""Water-worn Taihu limestone for the Humble Administrator's Garden."""
import math
from pathlib import Path
from random import Random

import bpy
import bmesh
from mathutils import Vector, noise

ROOT = Path(__file__).resolve().parents[2]
bpy.ops.wm.read_factory_settings(use_empty=True)


def select(obj):
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj


def apply(obj, modifier):
    select(obj)
    bpy.ops.object.modifier_apply(modifier=modifier.name)


def weathered_lobe(center, size, seed, profile=0, detail=32):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=detail, ring_count=detail // 2, radius=1)
    obj = bpy.context.object
    offset = Vector((seed*0.513, seed*0.231, seed*0.127))
    for v in obj.data.vertices:
        p = v.co.copy()
        N = noise.noise(p*2.1+offset)
        detail_noise = noise.fractal(p*4.1+offset, 0.82, 2.0, 3)
        # Vertical striations break the rim into soft ledges and leave a broad, rough bottom.
        crease = math.sin(p.z*12+p.x*4+N*2)*0.06
        mul = 1+0.22*N+0.11*detail_noise+crease
        taper = 1-profile*p.z
        v.co = (center[0] + size[0]*(p.x*mul*taper + p.z*0.13),
                center[1] + size[1]*(p.y*mul*taper + p.z*0.08),
                center[2] + size[2]*p.z*mul)
    return obj


def join_lobes(objects, voxel):
    bpy.ops.object.select_all(action='DESELECT')
    for obj in objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.object.join()
    obj = objects[0]
    obj.data.remesh_voxel_size = voxel
    bpy.ops.object.voxel_remesh()
    return obj


def pierce(obj, holes, seed):
    for i, (center, axes) in enumerate(holes):
        cutter = weathered_lobe(center, axes, seed+i*7, detail=24)
        before = obj.data.copy()
        mod = obj.modifiers.new('Eroded opening', 'BOOLEAN')
        mod.object, mod.operation, mod.solver = cutter, 'DIFFERENCE', 'EXACT'
        apply(obj, mod)
        bpy.data.objects.remove(cutter, do_unlink=True)
        if len(obj.data.polygons) < len(before.polygons)*0.7:
            # A tangential cutter can produce a degenerate result. Keep the sound surface for the next cut.
            broken = obj.data
            obj.data = before
            bpy.data.meshes.remove(broken)
        else:
            bpy.data.meshes.remove(before)
    # Weld boolean edges into the rock's continuous surface.
    select(obj)
    bpy.ops.object.voxel_remesh()
    mod = obj.modifiers.new('Water-rounded rims', 'SMOOTH')
    mod.factor, mod.iterations = 0.56, 3
    apply(obj, mod)


def finish(obj, name, budget, seed, radius, ledge=False):
    if len(obj.data.polygons)*2 > budget:
        mod = obj.modifiers.new('Game mesh', 'DECIMATE')
        mod.ratio = budget/(len(obj.data.polygons)*2)
        apply(obj, mod)
    mesh = obj.data
    bottom = min(v.co.z for v in mesh.vertices)
    top = max(v.co.z for v in mesh.vertices)
    spread = max(math.hypot(v.co.x,v.co.y) for v in mesh.vertices)
    for v in mesh.vertices:
        v.co.x *= radius/spread
        v.co.y *= radius/spread
        fraction = (v.co.z-bottom)/(top-bottom)
        v.co.z = max(0, (fraction-0.14)/0.86) if radius > 0.6 else fraction
    mesh.update()
    colors = mesh.color_attributes.new(name='Limestone', type='FLOAT_COLOR', domain='POINT')
    for v in mesh.vertices:
        p, normal = v.co, v.normal
        band = noise.fractal(Vector((p.x*5+seed,p.y*6,p.z*13)), 0.78, 2, 3)
        broad = noise.noise(Vector((p.x*2.8,p.y*2.7+seed,p.z*6.7)))
        if ledge:
            seam=math.sin((p.z+p.x*0.24)*29+broad*1.8)
            stone=max(0.038,min(0.27,0.112+band*0.105+broad*0.046+seam*0.014+p.z*0.036))
            moss=max(0,min(0.42,(broad-0.04)*0.84))*(0.42+0.58*max(0,normal.z))
            colors.data[v.index].color=(stone*(1-moss*0.49),stone*(0.88+moss*0.09),stone*(0.748-moss*0.31),1)
        else:
            stone = max(0.10,min(0.48,0.275 + band*0.16 + broad*0.08 + normal.z*0.025))
            moss = max(0,min(0.46,(broad-0.12)*0.8)) * max(0,normal.z) * (1-0.65*p.z)
            colors.data[v.index].color = (stone*(1-moss*0.39),stone*(0.98-moss*0.14),stone*(0.91-moss*0.65),1)
    for poly in mesh.polygons:
        poly.use_smooth = True
    obj.name = name


# Asymmetric silhouettes: low slabs carry separated upright stone peaks. Openings
# at varying heights cut all the way through, with shorter erosion pockets at the toes.
for variant, seed in enumerate((4, 1, 2, 3)):
    rng = Random(32719+seed*57)
    lobes = [
        ((-0.23,0.06,0.18), (0.55,0.53,0.32)),
        ((0.30,-0.12,0.11), (0.45,0.50,0.23)),
        ((-0.35,0.15,0.52), (0.34,0.39,0.52)),
        ((0.19,0.11,0.51), (0.30,0.33,0.55)),
        ((-0.04,0.10,0.80), (0.40,0.33,0.22)),
        ((0.28,0.17,0.95), (0.24,0.25,0.34)),
        ((0.53,-0.09,0.25), (0.28,0.29,0.36)),
        ((-0.52,-0.08,0.21), (0.30,0.25,0.32)),
    ]
    stones = []
    for i, ((x,y,z),(w,d,h)) in enumerate(lobes):
        stones.append(weathered_lobe((x+rng.uniform(-0.07,0.07),y+rng.uniform(-0.08,0.08),z+rng.uniform(-0.1,0.1)),
                                     (w*rng.uniform(0.82,1.19),d*rng.uniform(0.84,1.13),h*rng.uniform(0.79,1.25)),
                                     seed*47+i, 0.14 if i in (2,3,5) else 0))
    form = join_lobes(stones,0.027)
    pierce(form, [
        ((-0.02,0.03,0.52+rng.uniform(-0.08,0.09)),(0.126,0.58,0.209)),
        ((0.19,0.12,0.88+rng.uniform(-0.06,0.06)),(0.106,0.41,0.129)),
        ((-0.29,-0.34,0.23),(0.19,0.24,0.091)),
        ((0.48,-0.17,0.29),(0.13,0.38,0.102)),
    ], seed*47+17)
    if len(form.data.polygons) < 1200:
        raise RuntimeError(f'Rockeries need a continuous rock body after erosion, variant {variant}')
    finish(form,f'rockery-{variant}',3900,seed+57,0.80)


# Keep each recurring bank stone small enough to instance around the garden pools.
for seed in range(4):
    a = weathered_lobe((-0.12,0,0.32),(0.49,0.36,0.35),118+seed,detail=20)
    b = weathered_lobe((0.19,0.04,0.41),(0.31,0.34,0.40),173+seed,0.15,detail=20)
    form = join_lobes([a,b],0.075)
    if seed % 2:
        pierce(form,[((0.16,0.02,0.5),(0.11,0.51,0.105))],seed+391)
    finish(form,f'bank-{seed}',220,seed+21,0.51)

# The western footings are fractured bedding stones, with flat strata and broken corners.
for seed in range(4):
    rng=Random(455+seed)
    bm=bmesh.new()
    bmesh.ops.create_cube(bm,size=2)
    bmesh.ops.subdivide_edges(bm,edges=list(bm.edges),cuts=6,use_grid_fill=True)
    tilt=rng.uniform(-0.27,0.32)
    shift=Vector((0.41*seed,0.73*seed,0.23*seed))
    for vertex in bm.verts:
        p=vertex.co.copy()
        rounding=sum(abs(v)**5.5 for v in p)**(1/5.5)
        p/=rounding
        ripple=noise.fractal(p*3+shift,0.8,2,3)
        seam=math.sin(11*p.z+2.1*p.x+seed)*0.047
        vertex.co=(p.x*(1.03+0.16*ripple+seam)+0.10*p.z,
                   p.y*(0.76+0.18*ripple+seam)-0.08*p.z,
                   p.z*0.51+p.x*tilt+p.y*0.09+ripple*0.13)
    mesh=bpy.data.meshes.new('Western bank bedding')
    bm.to_mesh(mesh)
    bm.free()
    block=bpy.data.objects.new('Western bank bedding',mesh)
    bpy.context.collection.objects.link(block)
    finish(block,f'ledge-{seed}',550,seed+45,0.51,ledge=True)

bpy.ops.export_scene.gltf(filepath=str(ROOT/'public/models/zhuozheng-rocks.glb'),export_format='GLB')
