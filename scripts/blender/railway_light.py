"""Diffuse irradiance in the two rail lobbies, waiting hall and B1.
blender -b --factory-startup --python-exit-code 1 --python scripts/blender/railway_light.py
The layered material uses these only for indirect light, leaving the sun, people
and moving reflections to the renderer. See src/world/railwayLight.ts.
"""
import os
import subprocess
from pathlib import Path
import runpy
import bpy
import numpy as np

atlas=bool(os.getenv('SZ_RAIL_ATLAS'))
source=runpy.run_path(str(Path(__file__).with_name('suzhou_station.py')),init_globals={'bake_only':True,'atlas_only':atlas})
scene=bpy.context.scene
scene.render.engine='CYCLES'
scene.cycles.samples=int(os.getenv('SZ_RAIL_SAMPLES','128'))
scene.cycles.sample_clamp_indirect=8.
scene.cycles.max_bounces=4
scene.cycles.diffuse_bounces=3
scene.cycles.use_adaptive_sampling=False
scene.cycles.use_denoising=True
scene.render.threads_mode='FIXED'
scene.render.threads=min(int(os.getenv('SZ_THREADS','5')),os.cpu_count() or 4)
scene.render.bake.margin=0
scene.render.bake.use_pass_color=False
scene.render.bake.use_pass_direct=scene.render.bake.use_pass_indirect=True
scene.view_settings.view_transform='Raw'
scene.world=bpy.data.worlds.new('Soft overcast daylight')
scene.world.color=(.41,.51,.62)
out=source['root']/'public/textures/metro'
raw=source['root']/'data/cache/metro/rail'
raw.mkdir(exist_ok=True,parents=True)
def export_data(tex,name):
    # Retain the 16-bit linear master outside Vite's public directory.
    dest=raw/('rail-'+name+'.png')
    tex.file_format='PNG'
    tex.filepath_raw=str(dest)
    tex.save()
    subprocess.run(['cwebp','-quiet','-mt','-sharp_yuv','-q','96','-m','6',
        str(dest),'-o',str(out/('rail-'+name+'.webp'))],check=True)
for material in bpy.data.materials:
    if not material.name.startswith('SZ_'): continue
    material.use_nodes=True
    nodes=material.node_tree.nodes
    b=nodes.get('Principled BSDF')
    rgb=b.inputs['Base Color'].default_value
    luminous=material.name in ['SZ_Light','SZ_Sky','SZ_LED']
    shader=nodes.new('ShaderNodeEmission' if luminous else 'ShaderNodeBsdfDiffuse')
    shader.inputs['Color'].default_value=(*[max(.03,x) for x in rgb[:3]],1)
    if luminous:
        shader.inputs['Strength'].default_value={'SZ_Sky':3.6,'SZ_Light':9,'SZ_LED':1.5}[material.name]
    material.node_tree.links.new(shader.outputs[0],nodes.get('Material Output').inputs[0])

for item in list(scene.objects):
    if item.name.endswith('_Glass') or (not atlas and item.name.startswith('B1North')):
        bpy.data.objects.remove(item,do_unlink=True)
    elif item.name.startswith('Bench'):
        # Curved, perforated banks are approximated by narrow diffuse solids for
        # the ground bounce. The real chair feet get separate contact shadows.
        bpy.data.objects.remove(item,do_unlink=True)

def make(name,points,faces,mat):
    mesh=bpy.data.meshes.new(name)
    mesh.from_pydata(points,[],faces)
    mesh.materials.append(mat)
    mesh.update()
    obj=bpy.data.objects.new(name,mesh)
    scene.collection.objects.link(obj)
    return obj

p,f=[],[]
for x,y,d in source['benches']:
    for h,w,a,b in ((.436,3.31,.55,.087),(.68,3.32,.086,.582)):
        n=len(p)
        p.extend([(x+i*w/2,y+d*(0 if h<.5 else -.235)+j*a/2,h+source['rise']+k*b/2)
                  for k in (-1,1) for i,j in source['xy']])
        f.extend([[n+j for j in face] for face in source['cube']])
make('Seats',p,f,source['rail']['Leather'])

def bake(name,x0,y0,x1,y1,h,res):
    w=int((x1-x0)*res)
    height=int((y1-y0)*res)
    tex=bpy.data.images.new(name,width=w,height=height,float_buffer=True,alpha=False)
    tex.colorspace_settings.name='Non-Color'
    mat=bpy.data.materials.new('receiver')
    mat.use_nodes=True
    nodes=mat.node_tree.nodes
    sampler=nodes.new('ShaderNodeTexImage')
    sampler.image=tex
    nodes.active=sampler
    obj=make(name,[(x0,y0,h),(x1,y0,h),(x1,y1,h),(x0,y1,h)],[(0,1,2,3)],mat)
    obj.visible_shadow=False
    obj.visible_diffuse=False
    uv=obj.data.uv_layers.new().data
    for j,a in enumerate([(0,0),(1,0),(1,1),(0,1)]):uv[j].uv=a
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active=obj
    bpy.ops.object.bake(type='DIFFUSE',pass_filter={'DIRECT','INDIRECT'})
    data=np.asarray(tex.pixels[:]).reshape(height,w,4)
    data=.5*(data+data[:,::-1]) if name!='arrivals' else data
    # Only the ground bounce is low-pass filtered. Specular reflections,
    # contact shadows and stone relief are evaluated separately in game.
    for j in range(17):
        data[1:-1]=.5*data[1:-1]+.25*(data[2:]+data[:-2])
        data[:,1:-1]=.5*data[:,1:-1]+.25*(data[:,2:]+data[:,:-2])
    print(name,w,height,np.percentile(data[:,:,1],[5,25,50,75,95]),flush=True)
    data[:,:,:3]*=.465/max(.001,np.percentile(data[:,:,1],61))
    data[:,:,3]=1.
    tex.pixels.foreach_set(data.astype('f').ravel())
    export_data(tex,name)
    bpy.data.objects.remove(obj,do_unlink=True)

def bake_walls():
    uv=runpy.run_path(str(Path(__file__).with_name('railway_uv.py')))
    size=uv['SIZE']
    tex=bpy.data.images.new('Indirect',width=size,height=size,float_buffer=True,alpha=False)
    tex.colorspace_settings.name='Non-Color'
    bpy.ops.object.select_all(action='DESELECT')
    take=[]
    for o in list(scene.objects):
        if o.type!='MESH' or 'Indirect' not in o.data.uv_layers:continue
        o.data.uv_layers.active_index=1
        o.select_set(True)
        take.append(o)
    bpy.context.view_layer.objects.active=take[0]
    bpy.ops.object.join()
    recipient=bpy.context.view_layer.objects.active
    for material in recipient.data.materials:
        nodes=material.node_tree.nodes
        sampler=nodes.new('ShaderNodeTexImage')
        sampler.image=tex
        nodes.active=sampler
    scene.render.bake.margin_type='EXTEND'
    scene.render.bake.margin=uv['GAP']-1
    print('Baking station skin',len(recipient.data.polygons),'faces',scene.cycles.samples,'samples',flush=True)
    bpy.ops.object.bake(type='DIFFUSE',pass_filter={'DIRECT','INDIRECT'},uv_layer='Indirect')
    data=np.zeros(size*size*4,dtype='f')
    tex.pixels.foreach_get(data)
    data=data.reshape(size,size,4)
    # Monte Carlo noise should never be filtered across a UV seam. Compute
    # the irradiance estimate per chart, with edge extension to its gutter.
    margin=uv['GAP']-1
    for x0,y0,w,h in source['charts']:
        core=data[y0:y0+h,x0:x0+w,:3]
        field=np.sqrt(np.clip(core,0,4))
        for j in range(4):
            field[1:-1]=.25*(field[2:]+field[:-2])+.5*field[1:-1]
            field[:,1:-1]=.25*(field[:,2:]+field[:,:-2])+.5*field[:,1:-1]
            field[0]=.45*field[1]+.55*field[0]
            field[-1]=.45*field[-2]+.55*field[-1]
            field[:,0]=.45*field[:,1]+.55*field[:,0]
            field[:,-1]=.45*field[:,-2]+.55*field[:,-1]
        core[:]=field**2
        data[y0-margin:y0+h+margin,x0-margin:x0+w+margin,:3]=np.pad(core,((margin,margin),(margin,margin),(0,0)),mode='edge')
    y=data[:,:,1]
    print('Directional irradiance (nonzero)',np.percentile(y[y>.005],[1,10,25,50,75,90,99]),flush=True)
    # Compress highlights with a square root. The shader decodes in linear
    # space. Never sample the atlas if the island was intentionally left out.
    data[:,:,:3]=np.clip(.25*np.maximum(data[:,:,:3],0),0,1)**.5
    data[:,:,3]=1.
    tex.pixels.foreach_set(data.ravel())
    export_data(tex,'walls')

if atlas:
    bake_walls()
else:
    bake('arrivals',30,-52,66,-12,12.026,14)
    bake('lobby',-30,62,30,88,.03,14)
    bake('waiting',-48,106,48,194,source['rise']+.029,12)
