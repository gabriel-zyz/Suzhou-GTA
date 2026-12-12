"""A deterministic second UV layer in the station GLB for Cycles irradiance.
Keep smaller trim on analytic shading. A black gutter at x=0 marks unmapped faces.
"""
import math

SIZE=3072
GAP=4
MATERIALS={'Pearl','Quartz','Tile','Basalt','Cedar','Spar','Steel','Shade','Roof','Rail','Chrome','Lacquer'}


def assign_uv(objects):
    charts=[]
    regions=[]
    for obj in sorted(objects,key=lambda o:o.name):
        part,m=obj.name.split('_',1)
        if m not in MATERIALS: continue
        mesh=obj.data
        dest=mesh.uv_layers.new(name='Indirect',do_init=False)
        mesh.uv_layers.active_index=0
        if part in ('Tread','Bench'):continue
        for face in mesh.polygons:
            if len(face.vertices)!=4 or face.area<.18:continue
            a,b,c,d=[mesh.vertices[i].co for i in face.vertices]
            w,h=(b-a).length,(d-a).length
            if min(w,h)<.084:continue
            pos=face.center
            if part=='Roof' and (abs(pos.x)>57 or pos.z>25):continue
            if face.normal.z<-.99 and pos.z<.02:continue
            if m=='Roof' and face.normal.z>.8:continue
            priority=1 if m in ('Pearl','Quartz','Shade','Tile') else .64
            if pos.z>16:priority*=.65
            if part.startswith('B1'):priority=1.25
            if 6<=abs(pos.x)<=6.42 and pos.z<10:priority*=1.4
            x,y=sorted((w*priority,h*priority),reverse=True)
            charts.append((x,y,dest,face.index,mesh,w<h))

    charts.sort(key=lambda c:(-c[1],-c[0]))
    def place(scale,write=False):
        x=y=2*GAP
        shelf=0
        for width,height,uv,index,mesh,transpose in charts:
            w=max(3,math.ceil(width*scale))
            h=max(3,math.ceil(height*scale))
            if w>SIZE-GAP*4:return False
            if x+w+2*GAP>SIZE:
                y+=shelf+2*GAP
                x=2*GAP
                shelf=0
            if y+h+2*GAP>SIZE:return False
            shelf=max(shelf,h)
            if write:
                regions.append((x,y,w,h))
                for n,(u,v) in zip(mesh.polygons[index].loop_indices,((0,0),(1,0),(1,1),(0,1))):
                    if transpose:u,v=v,1-u
                    uv.data[n].uv=((x+.5+(w-1)*u)/SIZE,(y+.5+(h-1)*v)/SIZE)
            x+=w+2*GAP
        return True
    lo,hi=0,28
    for _ in range(16):
        scale=(lo+hi)*.5
        if place(scale):lo=scale
        else:hi=scale
    assert lo>0 and place(lo,True)
    print('Station atlas',len(charts),'faces',SIZE,'pixels, nominal density',lo,flush=True)
    return regions
