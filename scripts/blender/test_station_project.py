"""Reopen the packed scene and check actual mesh support & headroom."""
import bpy
from mathutils import Vector

scene=bpy.context.scene
deps=bpy.context.evaluated_depsgraph_get()
images=[i for i in bpy.data.images if i.source=='FILE']
assert len(images)>=95 and all(i.packed_file for i in images)
assert len(bpy.data.cameras)==9
for key,n in [('五人座椅',420),('扶梯踏板',208)]:
    assert len([o for o in scene.objects if o.instance_collection and o.instance_collection.name==key])==n
assert sum('display_type' in o for o in scene.objects)==252
print('Packed images',len(images),'absolute paths',sum(not i.filepath.startswith('//') for i in images),flush=True)

errors=[]
probes=0
def surface(x,y,z):
    global probes
    probes+=1
    hit,point,normal,_,obj,_=scene.ray_cast(deps,Vector((x,y,z+2.12)),Vector((0,0,-1)),distance=2.22)
    if not hit or abs(point.z-z)>.043 or normal.z<.64:
        errors.append((round(x,3),round(y,3),round(z,3),obj.name if hit else 'gap',round(point.z,3)))


for k in (-1,1):
    for x in (-.4,0,.4):
        for i in range(100):
            surface(x,150-k*(88.8-i*.22),0)
    for s in (-1,1):
        for dx in (-.94,0,.94):
            for i in range(36):
                surface(16*s+dx,150-k*(66-(i+.5)/3),-i/6)
                surface(7.5*s+dx,150-k*(14-(i+.5)/3),-6-i/6)
            for i in range(45):
                surface(16*s+dx,150-k*(66.05+i*.1),0)
            for i in range(81):
                surface(7.5*s+dx,150-k*(14.03+i*.1),-6)
                surface(16*s+dx,150-k*(53.97-i*.1),-6)
            for i in range(8):
                surface(7.5*s+dx,150-k*(1.97-i*.25),-12)
            for i in range(52):
                surface(4.93*s+dx*.72,150-k*(62-(i+.5)*18/52),8.7*(i+1)/52)
        for i in range(280):
            v=53.9-i*.127
            x=16 if v>=40 else 7.5 if v<=32 else 7.5+8.5*(v-32)/8
            surface(x*s,150-k*v,-6)
for i in range(862):
    surface(-1.1,106.3+i*.101,8.7)
print('Station surface probes',probes,'errors',len(errors),errors[:12],flush=True)
assert not errors
