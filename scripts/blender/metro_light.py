"""BAKE_SECTIONS=1 node scripts/metro-view.mjs
blender -b --factory-startup --python scripts/blender/metro_light.py
Cycles diffuse irradiance from the game's own geometry, in Three coordinates.
"""
from pathlib import Path
import bpy
import json
import numpy as np
import os

root = Path(__file__).resolve().parents[2]
data = json.loads((root / 'data/cache/shots/metro-sections.json').read_text())
out = root / 'public/textures/metro'
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = 'CYCLES'
scene.cycles.samples = int(os.environ.get('METRO_SAMPLES', '48'))
scene.cycles.max_bounces = 5
scene.cycles.diffuse_bounces = 4
scene.cycles.use_denoising = True
scene.cycles.use_adaptive_sampling = False
scene.render.bake.use_pass_direct = True
scene.render.bake.use_pass_indirect = True
scene.render.bake.use_pass_color = False
scene.render.bake.margin = 0
scene.view_settings.view_transform = 'Raw'
scene.world = bpy.data.worlds.new('Dim surroundings')
scene.world.color = (.012, .015, .019)

def material(rgb, light=False):
    mat = bpy.data.materials.new('Strip' if light else 'Diffuse')
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    node = nodes.new('ShaderNodeEmission' if light else 'ShaderNodeBsdfDiffuse')
    node.inputs['Color'].default_value = (*rgb, 1)
    if light:
        node.inputs['Strength'].default_value = 1.8
    mat.node_tree.links.new(node.outputs[0], nodes.get('Material Output').inputs[0])
    return mat

def obj(name, vertices, faces, mat):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(vertices, [], faces)
    mesh.update()
    mesh.materials.append(mat)
    item = bpy.data.objects.new(name,mesh)
    scene.collection.objects.link(item)
    return item

def assemble(section):
    batches = {}
    for part in data[section]:
        m = np.array(part['matrix']).reshape(4,4).T
        shape = data['meshes'][part['geometry']]
        p = np.array(shape['p']).reshape(-1,3) @ m[:3,:3].T + m[:3,3]
        f = np.array(shape['t']).reshape(-1,3)
        color = np.array(part['color'])
        if not part['lit']:
            color = np.clip(color, .025,.75)
            if color[0] > color[1]*2:
                color = np.array([.31,.29,.28]) # line colour changes at runtime
        if section == 'station' and m[1,3] < .02 and m[1,3] > -.05 and m[0,0] == 3:
            color = [.31,.31,.30]
        if section not in ['car','station'] and 5.8<m[1,3]<6.0:
            color = [.33,.32,.30]
        verts,faces = batches.setdefault((tuple(color),part['lit']),([],[]))
        faces.extend((f+len(verts)).tolist())
        verts.extend(p.tolist())
    for (rgb,lit),(v,f) in batches.items():
        obj(section,v,f,material(rgb,lit))

def bake(name, corners, w, h):
    # The receiver does not block bouncing light on its way to a different surface.
    image = bpy.data.images.new(name,width=w,height=h,alpha=False,float_buffer=True)
    image.colorspace_settings.name = 'Non-Color'
    mat = material([1.,1.,1.])
    tex = mat.node_tree.nodes.new('ShaderNodeTexImage')
    tex.image=image
    mat.node_tree.nodes.active=tex
    mesh = obj(name,corners,[(0,1,2,3)],mat)
    mesh.visible_shadow=False
    mesh.visible_diffuse=False
    uv=mesh.data.uv_layers.new(name='Section')
    for i,coord in enumerate([(0,0),(1,0),(1,1),(0,1)]):
        uv.data[i].uv=coord
    bpy.context.view_layer.objects.active=mesh
    mesh.select_set(True)
    bpy.ops.object.bake(type='DIFFUSE',pass_filter={'DIRECT','INDIRECT'})
    # Filter the linear irradiance before 8-bit encoding. Leave the side edges
    # periodic to match the repeating geometry, preserve the two opposite walls.
    pixels=np.asarray(image.pixels[:]).reshape(h,w,4)
    if name.startswith('car'):
        pixels=.5*(pixels+pixels[:,::-1])
    if name=='car-floor':
        pixels=.5*(pixels+pixels[::-1])
    for _ in range(4):
        pixels=.5*pixels+.25*(np.roll(pixels,1,axis=1)+np.roll(pixels,-1,axis=1))
        pixels[1:-1]=.5*pixels[1:-1]+.25*(pixels[:-2]+pixels[2:])
    if name.startswith('hall-'):
        pixels[:,:,:3]*=.39/max(.001,np.median(pixels[:,:,1]))
    else:
        pixels[:,:,:3]*=.52 if name=='platform-floor' else .31
    pixels[:,:,3]=1.
    image.pixels.foreach_set(pixels.astype('f').ravel())
    image.filepath_raw=str(out/(name+'.png'))
    image.file_format='PNG'
    image.save()
    pixels=np.asarray(image.pixels[:]).reshape(h,w,4)
    print(name, np.percentile(pixels[:,:,1],[5,25,50,75,95]),flush=True)
    bpy.data.objects.remove(mesh,do_unlink=True)

if os.getenv('BAKE_HALLS'):
    for station in data:
        if station in ('car','station','meshes'):continue
        assemble(station)
        bake('hall-'+station,[(-14,6.016,42),(14,6.016,42),(14,6.016,22),(-14,6.016,22)],560,400)
        for item in list(scene.objects):
            bpy.data.objects.remove(item,do_unlink=True)
    raise SystemExit(0)

assemble('car')
bake('car-floor',[(0,.003,1.41),(5,.003,1.41),(5,.003,-1.41),(0,.003,-1.41)],512,288)
bake('car-wall',[(0,0,-1.342),(5,0,-1.342),(5,2.1,-1.342),(0,2.1,-1.342)],512,216)
for item in list(scene.objects):
    bpy.data.objects.remove(item,do_unlink=True)
assemble('station')
bake('platform-floor',[(-5,.017,9.6),(5,.017,9.6),(5,.017,1.6),(-5,.017,1.6)],768,614)
