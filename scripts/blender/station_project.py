"""Pack a self-contained, editable architectural master.

node scripts/metro-view.mjs --rail   # also draws the bilingual sign faces
blender -b --factory-startup --python-exit-code 1 --python scripts/blender/station_project.py

Keys, metres, fixture positions and finish scans are shared with the game.
Save to data/cache because the file includes copies of the public textures.
"""
from pathlib import Path
from runpy import run_path
from math import pi, sin, cos, radians
import json
import sys
import bpy
from mathutils import Vector


s = run_path(str(Path(__file__).with_name('suzhou_station.py')), init_globals={'native_only': True})
scene = bpy.context.scene
root = s['root']
cfg = s['cfg']
path = root/'data/cache/metro'
images = path/'rail/signs'
index = json.loads((images/'index.json').read_text())
assert len(s['signs']) == len(index)
assert s['signs'] == json.loads((root/'src/world/railway-parts.json').read_text())['signs']


def group(name, parent=None, template=False):
    child = bpy.data.collections.new(name)
    if not template:
        (parent or scene.collection).children.link(child)
    return child


def empty(c, name, pos, azimuth=0):
    o = bpy.data.objects.new(name, None)
    o.location = pos
    o.rotation_euler.z = azimuth
    o.empty_display_size = .045
    c.objects.link(o)
    return o


architect = {name: group(label) for name, label in [
    ('Plaza', '00   站前铺装  ·  Forecourt strip'),
    ('Skin', '01   站房外立面  ·  Facades'),
    ('Roof', '02   屋顶与桁架  ·  Roof'),
    ('South', '03   南进站厅  ·  South vestibule'),
    ('North', '04   北进站厅  ·  North vestibule'),
    ('Waiting', '05   高架候车厅  ·  Departures'),
    ('B1South', '06   南到达厅  ·  South arrivals'),
    ('B1North', '07   北到达厅  ·  North arrivals'),
    ('LinkSouth', '08   南换乘梯道  ·  South stairs'),
    ('LinkNorth', '09   北换乘梯道  ·  North stairs'),
    ('B2', '10   地铁接驳段  ·  Metro landing')
]}
lights = group('11   室内照明  ·  Lights')
cameras = group('12   旅客视点  ·  Cameras')
seats = group('座椅  ·  420 banks', architect['Waiting'])
seat = group('五人座椅', template=True)
tread = group('扶梯踏板', template=True)
architect.update(Bench=seat, Tread=tread, LeafL=architect['South'], LeafR=architect['South'])
frames = {
    'B1South': empty(architect['B1South'], '南到达厅原点', (32,162,-18), -pi/2),
    'B1North': empty(architect['B1North'], '北到达厅原点', (32,138,-18), -pi/2)
}
for k, label in ((-1,'LeafL'),(1,'LeafR')):
    o = frames[label] = empty(architect['South'], '感应门 '+label, (2.90*k,0,0))
    for t, x in ((1,.969), (34,2.9), (121,2.9), (159,.969)):
        o.location.x = x*k
        o.keyframe_insert(data_path='location', frame=t)
scene.frame_end = 160
scene.frame_set(64)
for obj in list(scene.collection.objects):
    section, key = obj.name.split('_',1)
    scene.collection.objects.unlink(obj)
    architect[section].objects.link(obj)
    obj.parent = frames.get(section)
    if key in ('Rail','Chrome','Steel','Honey','Basalt','Cedar','Spar','Leather','Quartz','Brass','Vermilion') and section!='Tread':
        bevel = obj.modifiers.new('边缘倒角', 'BEVEL')
        bevel.width = .003 if key in ('Rail','Chrome','Steel','Leather') else .009
        bevel.segments = 2
        bevel.limit_method = 'ANGLE'
        bevel.harden_normals = True
    obj['zone'] = section


def instance(c, template, name, loc, az):
    o = empty(c, name, loc, az)
    o.instance_type = 'COLLECTION'
    o.instance_collection = template


for j, (x,y,d) in enumerate(s['benches']):
    instance(seats, seat, '座椅 %03d'%(j+1), (x,y,cfg['rise']), pi if d>0 else 0)
for k in (-1,1):
    end = 'South' if k>0 else 'North'
    start = (cfg['front'] if k>0 else cfg['back'])+k*cfg['lobby']
    pitch = cfg['run']/cfg['steps']
    for d in (-1,1):
        lane = group('自动扶梯 '+str(d), architect[end])
        for j in range(cfg['steps']):
            loc = (d*cfg['track'], start+k*(j+.5)*pitch, cfg['rise']*(j+1)/cfg['steps'])
            instance(lane,tread,'踏板 %02d'%(j+1),loc,pi if k<0 else 0)


def load(p, data=False):
    img = bpy.data.images.load(str(p), check_existing=True)
    if data:
        img.colorspace_settings.name = 'Non-Color'
    return img


def finish(key, scan, repeat, strength):
    # All of these surfaces have a real-world metre UV set.
    tree = s['rail'][key].node_tree
    n = tree.nodes
    link = tree.links.new
    shader = n['Principled BSDF']
    coords = n.new('ShaderNodeTexCoord')
    coords.location = (-1430,250)
    scale = n.new('ShaderNodeVectorMath')
    scale.operation = 'SCALE'
    scale.inputs['Scale'].default_value = 1/repeat
    scale.location = (-1210,250)
    link(coords.outputs['UV'],scale.inputs[0])
    for i, role in enumerate(('diff','rough','nor_gl')):
        y = 580-i*340
        tex = n.new('ShaderNodeTexImage')
        tex.location=(-990,y)
        tex.image=load(root/'public/textures/metro'/(scan+'_'+role+'.jpg'),i>0)
        link(scale.outputs[0], tex.inputs['Vector'])
        if i == 0:
            tint = n.new('ShaderNodeMixRGB')
            tint.location=(-540,y)
            tint.blend_type='MULTIPLY'
            tint.inputs[0].default_value=.19 if key=='Pearl' else 1
            tint.inputs[1].default_value=shader.inputs['Base Color'].default_value
            link(tex.outputs['Color'],tint.inputs[2])
            lift=n.new('ShaderNodeVectorMath')
            lift.operation='SCALE'
            lift.inputs['Scale'].default_value=1.1 if key=='Pearl' else 1.92
            lift.location=(-310,y)
            link(tint.outputs[0],lift.inputs[0])
            link(lift.outputs[0],shader.inputs['Base Color'])
        elif i==1:
            strength_node=n.new('ShaderNodeMath')
            strength_node.location=(-470,y)
            strength_node.operation='MULTIPLY'
            strength_node.inputs[1].default_value=.44 if key=='Floor' else .75
            link(tex.outputs['Color'],strength_node.inputs[0])
            link(strength_node.outputs[0],shader.inputs['Roughness'])
        else:
            normal=n.new('ShaderNodeNormalMap')
            normal.location=(-470,y)
            normal.inputs['Strength'].default_value=strength
            link(tex.outputs['Color'],normal.inputs['Color'])
            link(normal.outputs[0],shader.inputs['Normal'])


finish('Floor','granite_tile_03',4,.063)
finish('Pearl','concrete_wall_004',4,.105)
for key in ('Quartz','Basalt','Tile'):
    finish(key,'granite_tile',3,.158)
glass = s['rail']['Glass']
bs = glass.node_tree.nodes['Principled BSDF']
bs.inputs['Transmission Weight'].default_value=.79
bs.inputs['Base Color'].default_value=(.78,.86,.91,1)
bs.inputs['Roughness'].default_value=.055
bs.inputs['Metallic'].default_value=.085
bs.inputs['Alpha'].default_value=.57
bs.inputs['IOR'].default_value=1.47
for m in s['rail'].values():
    shader=m.node_tree.nodes['Principled BSDF']
    m.diffuse_color=shader.inputs['Base Color'].default_value
    m.roughness=shader.inputs['Roughness'].default_value
    m.metallic=shader.inputs['Metallic'].default_value


decals={}
def decal(file, floor=False, lum=1.6):
    if file in decals:
        return decals[file]
    m=decals[file]=bpy.data.materials.new('导向 '+file)
    m.use_nodes=True
    n=m.node_tree.nodes
    link=m.node_tree.links.new
    tex=n.new('ShaderNodeTexImage')
    tex.image=load(images/file)
    tex.location=(-620,120)
    if floor:
        p=n['Principled BSDF']
        link(tex.outputs['Color'],p.inputs['Base Color'])
        link(tex.outputs['Alpha'],p.inputs['Alpha'])
        p.inputs['Roughness'].default_value=.39
    else:
        n.remove(n['Principled BSDF'])
        p=n.new('ShaderNodeEmission')
        p.inputs['Strength'].default_value=lum
        link(tex.outputs['Color'],p.inputs['Color'])
        link(p.outputs[0], n['Material Output'].inputs['Surface'])
    return m


boards={}
def plane(section, kind, name, pos, w,h,a,m, floor=False):
    if section not in boards:
        boards[section]=group('导向牌 '+section,architect[section])
    mesh=bpy.data.meshes.new(name)
    mesh.from_pydata([(i*w/2,j*h/2,0) for i,j in s['xy']],[],[(0,1,2,3)])
    mesh.update()
    uv=mesh.uv_layers.new(name='UVMap').data
    for loop,(i,j) in zip(uv,s['xy']):
        loop.uv=((1+i)*.5,(1+j)*.5)
    mesh.materials.append(m)
    o=bpy.data.objects.new(name,mesh)
    o.parent=frames.get(section)
    o.location=pos
    o.rotation_euler=(0 if floor else pi/2,0,a)
    o['display_type']=kind
    boards[section].objects.link(o)


for i,(section,kind,u,v,h,w,t,a,extra) in enumerate(s['signs']):
    m=decal(str(index[i])+'.png',lum=2.12 if kind in ('gate','departures','display') else 1.35)
    plane(section,kind,kind+' '+extra,(u+.074*sin(a),v-.074*cos(a),h),w,t,a,m)
for i,section in enumerate(('B1South','B1North')):
    plane(section,'floor','地面导向',(48*(1-2*i),-32,12.012),35.78,3.44,i*pi,decal('floor%d.png'%i,True),True)


def lamp(name,pos,energy,width,height,colour):
    obj=bpy.data.objects.new(name,bpy.data.lights.new(name,'AREA'))
    lights.objects.link(obj)
    obj.location=pos
    obj.data.energy=energy
    obj.data.shape='RECTANGLE'
    obj.data.size=width
    obj.data.size_y=height
    obj.data.color=colour
    obj.data.spread=2.2
    obj.hide_set(True)


for k in (-1,1):
    for x in (-36,-18,0,18,36):
        for v in (12,33):
            lamp('天窗漫射',(x,150+v*k,18.87),3950,14,15,(1,.96,.92))
    for x in (-15,0,15):
        lamp('进站厅',(x,150+74*k,8-1.5*abs(x)/15),1650,12,14,(1,.895,.79))
    for x in (-12,0,12):
        for d in (25,36,47):
            lamp('到达厅',(x,150+d*k,-1.82),433,9,8,(1,.973,.922))
    for x in (-7.5,7.5):
        lamp('换乘梯道',(x,150+8*k,-6.54),121,1.45,1.35,(1,.91,.83))
        lamp('接驳梯道',(x*16/7.5,150+60*k,-.54),121,1.45,1.35,(1,.91,.83))
lamp('站厅',(0,150,-8.91),777,23,2,(1,.95,.875))
scene.world=bpy.data.worlds.new('初冬天光')
scene.world.use_nodes=True
sky=scene.world.node_tree.nodes.new('ShaderNodeTexSky')
sky.location=(-600,240)
if hasattr(sky, 'sun_elevation'):
    sky.sun_elevation=radians(29)
    sky.sun_rotation=radians(-34)
    sky.sun_size=radians(1.6)
background=scene.world.node_tree.nodes['Background']
background.inputs['Strength'].default_value=.224
scene.world.node_tree.links.new(sky.outputs[0],background.inputs[0])
scene.render.engine='CYCLES'
scene.cycles.samples=96
scene.cycles.use_denoising=True
scene.cycles.sample_clamp_indirect=14
scene.render.resolution_x=1920
scene.render.resolution_y=1080
scene.render.resolution_percentage=100
scene.view_settings.view_transform='AgX'
scene.unit_settings.system='METRIC'
scene.render.fps=30


def camera(name,pos,aim,focal):
    o=bpy.data.objects.new(name,bpy.data.cameras.new(name))
    cameras.objects.link(o)
    o.location=pos
    o.rotation_euler=(Vector(aim)-Vector(pos)).to_track_quat('-Z','Y').to_euler()
    o.data.lens=focal
    o.data.clip_end=750
    o.data.display_size=.38
    return o


scene.camera=camera('01  南广场',(15,-20,3.7),(0,62,11),24)
camera('02  进站',(3.8,47,1.71),(0,62,3),25)
camera('03  问询',(-4.5,65,1.72),(4,87,4.16),22)
camera('04  检票',(-2.6,128.1,10.39),(28,135,12.59),27)
camera('05  候车厅',(-4.9,109,10.36),(0,151,12.98),24)
camera('06  地铁换乘',(16,77.5,1.7),(16,82,1.13),24)
camera('07  南到达厅',(1.43,100,-4.29),(-3.1,122,-4.12),25)
camera('08  北到达厅',(-2.58,195,-4.29),(6,172,-4.12),25)
camera('09  换乘梯道',(7.5,129,-4.29),(7.5,137,-5.6),24)
scene['说明']='地面 0 m ｜ 高架候车 8.7 m ｜ 到达 -6 m ｜ 地铁接驳 -12 m。场景尺度及装饰依公开资料近似。电子屏为虚构游戏班次。'
scene['source']='scripts/blender/station_project.py'
for screen in bpy.data.screens:
    for area in screen.areas:
        if area.type=='VIEW_3D':
            area.spaces.active.clip_end=1500
            area.spaces.active.overlay.show_overlays=False
            area.spaces.active.region_3d.view_perspective='CAMERA'
            area.spaces.active.shading.color_type='MATERIAL'
bpy.context.preferences.filepaths.save_version=0
bpy.ops.file.pack_all()
dest = root/'data/models' if '--publish-master' in sys.argv else path
dest.mkdir(parents=True,exist_ok=True)
bpy.ops.wm.save_as_mainfile(filepath=str(dest/'SuzhouStation.blend'),compress=True)
print('Suzhou Station',len(scene.objects),'objects',len(bpy.data.cameras),'cameras',len(decals),'packed sign textures')
