"""Build the Lion Grove's halls, pool crossings, boat and west bank in the historic gate's frame."""
import json
import math
from pathlib import Path

import bpy
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[2]
WORLD = ROOT / 'src/world'
layout = json.loads((WORLD / 'shizilinGarden.json').read_text())
bpy.ops.wm.read_factory_settings(use_empty=True)

colors = {
    'wall': (218, 208, 185), 'plinth': (139, 134, 119), 'step': (167, 158, 143),
    'tile': (66, 67, 65), 'ridge': (49, 49, 47), 'tileEdge': (85, 84, 78),
    'wood': (93, 62, 45), 'red': (126, 65, 45), 'dark': (59, 43, 36),
    'warm': (133, 103, 67), 'gold': (173, 130, 57), 'sill': (112, 103, 86),
    'floor': (157, 145, 122), 'inlay': (104, 100, 88), 'porcelain': (215, 215, 191),
    'stone': (109, 103, 91), 'archTrim': (193, 187, 169), 'stainedBlue': (68, 98, 117),
    'stainedAmber': (167, 131, 63), 'stainedGreen': (88, 110, 84), 'stainedRed': (132, 72, 58), 'waterfall': (154, 183, 172), 'foam': (201, 207, 193),
}

parts = {}
walls, roofs, platforms = [], [], []
origin = (0, 0)
angle = 0


def at(x, y):
    c, s = math.cos(angle), math.sin(angle)
    return (origin[0] + c*x - s*y, origin[1] + s*x + c*y)


def face(material, vertices, up=False):
    points, faces = parts.setdefault(material, ([], []))
    start = len(points)
    points.extend((*at(x,y), z) for x,y,z in vertices)
    ids = tuple(range(start, len(points)))
    if up:
        (a,b,_),(c,d,_),(e,f,_) = vertices[:3]
        if (c-a)*(f-b)-(d-b)*(e-a) < 0:
            ids = ids[::-1]
    faces.append(ids)


def prism(material, ring, low, high):
    face(material, [(x,y,low) for x,y in ring[::-1]])
    face(material, [(x,y,high) for x,y in ring], up=True)
    for (x,y),(X,Y) in zip(ring, ring[1:] + ring[:1]):
        face(material, [(x,y,low),(X,Y,low),(X,Y,high),(x,y,high)])


def rectangle(x0,x1,y0,y1):
    return [(x0,y0),(x1,y0),(x1,y1),(x0,y1)]


def box(material, x0,x1,y0,y1,low,high):
    if x1 > x0 and y1 > y0:
        prism(material, rectangle(x0,x1,y0,y1), low, high)


def bearing(a,b):
    edge = Vector(b) - Vector(a)
    return Vector((-edge.y,edge.x)).normalized()


def beam(material,a,b,width,low,high):
    a,b = Vector(a),Vector(b)
    n = bearing(a,b) * width/2
    prism(material, [a+n,a-n,b-n,b+n], low, high)


def solid(a,b,top):
    walls.append([*at(*a),*at(*b),top])


def support(ring,a,b,h0,h1=None):
    platforms.append({'ring':[list(at(*p)) for p in ring], 'a':list(at(*a)),
                      'b':list(at(*b)), 'h0':h0, 'h1':h0 if h1 is None else h1})


def post(x,y,bottom,top,mat='wood',r=.09):
    ring = [(x+r*math.cos(i*math.tau/10), y+r*math.sin(i*math.tau/10)) for i in range(10)]
    prism('plinth',[(x+(a-x)*1.4,y+(b-y)*1.4) for a,b in ring],bottom,bottom+.13)
    prism(mat,ring,bottom+.1,top)
    for a,b in zip(ring,ring[1:]+ring[:1]):
        solid(a,b,top)


def roof(x,y,eave,rise,kind):
    if kind in ('hex','lake'):
        rim = [(x*math.cos(math.tau*i/6+math.pi/6), y*math.sin(math.tau*i/6+math.pi/6)) for i in range(6)]
        ridge = [(.035*u,.035*v) for u,v in rim]
    else:
        rim = rectangle(-x,x,-y,y)
        width = x*(.91 if kind in ('hall','study','tower','western','plum') else .58)
        ridge = rectangle(-width,width,-.035,.035)
    for side,(A,B) in enumerate(zip(rim,rim[1:]+rim[:1])):
        C,D = ridge[side],ridge[(side+1)%len(ridge)]
        count = max(6,round(math.dist(A,B)/.165))
        def point(s,t,offset=0):
            u=(A[0]+(B[0]-A[0])*s)*(1-t)+(C[0]+(D[0]-C[0])*s)*t
            v=(A[1]+(B[1]-A[1])*s)*(1-t)+(C[1]+(D[1]-C[1])*s)*t
            corner = (.21 if kind in ('imperial','lake','fan') else .12) * abs(2*s-1)**5
            return (u,v,eave+rise*(.35*t+.65*t*t)+corner*(1-t)+offset)
        for i in range(count):
            a,b=i/count,(i+1)/count
            face('tile',[point(a,0),point(b,0),point(b,.5),point(a,.5)],up=True)
            face('tile',[point(a,.5),point(b,.5),point(b,1),point(a,1)],up=True)
            c=(a+b)/2
            face('tileEdge',[point(a,0,.023),point(c,0,.064),point(c,.5,.064),point(a,.5,.023)],up=True)
            face('tileEdge',[point(a,.5,.023),point(c,.5,.064),point(c,1,.064),point(a,1,.023)],up=True)
            face('ridge',[point(a,0),point(a,0,-.082),point(b,0,-.082),point(b,0)])
    if len(ridge)==4:
        box('ridge',ridge[0][0],ridge[1][0],-.085,.085,eave+rise-.05,eave+rise+.13)
    else:
        box('ridge',-.09,.09,-.09,.09,eave+rise-.07,eave+rise+.2)


def lattice(a,b,base,top,backing=True):
    beam('dark',a,b,.105,base,base+.12)
    beam('wood',a,b,.08,top-.10,top)
    if backing:
        beam('warm',a,b,.045,base+.1,top-.1)
    n=max(2,round(math.dist(a,b)/.135))
    for i in range(n+1):
        t=i/n
        x,y=(a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t)
        box('wood',x-.018,x+.018,y-.025,y+.025,base,top)
    for z in (base+.23,base+.44,top-.23):
        if z<top:
            beam('wood',a,b,.082,z,z+.038)


def vessel_roof(x, y, eave):
    # The fixed stone boat reads as overlapping barrel-roof cabins with white frames over coloured windows.
    for k,(a,b,rise) in enumerate([(-y+.63,-1.40,.52),(-1.35,1.16,.64),(1.20,y-.53,.46)]):
        top=eave+.54
        for side in (-1,1):
            u=side*(x-.10)
            beam('archTrim',(u,a),(u,b),.095,eave-.12,eave+.02)
            for s in range(6):
                lo=a+(b-a)*s/6
                hi=a+(b-a)*(s+1)/6
                if s in (0,3,5):
                    box('archTrim',u-.041,u+.041,lo-.028,lo+.028,eave-.12,top+.09)
                beam('red',(u,lo),(u,hi),.05,eave+.02,top)
                mid=(lo+hi)/2
                color=('stainedBlue','stainedAmber','stainedGreen','stainedRed')[(s+k)%4]
                h=eave+.30
                v=u+side*.031
                pane=[(v,mid-.128,h),(v,mid,h+.16),(v,mid+.128,h),(v,mid,h-.16)]
                face(color,pane)
                face(color,pane[::-1])
        for i in range(12):
            v=a+(b-a)*i/12
            w=a+(b-a)*(i+1)/12
            z=top+rise*math.sin(math.pi*i/12)**.85
            Z=top+rise*math.sin(math.pi*(i+1)/12)**.85
            X=x+.24
            face('tile',[(-X,v,z),(X,v,z),(X,w,Z),(-X,w,Z)],up=True)
            for side in (-1,1):
                u=side*X
                face('archTrim',[(u,v,z+.047),(u,v,z-.10),(u,w,Z-.10),(u,w,Z+.047)])
                face('archTrim',[(u,w,Z+.047),(u,w,Z-.10),(u,v,z-.10),(u,v,z+.047)])


def vase(x, y, floor):
    heights=[(0,.080),(.08,.132),(.17,.101),(.23,.059),(.27,.071)]
    n=13
    rings=[[(x+r*math.cos(k*math.tau/n),y+r*math.sin(k*math.tau/n),floor+z)
            for k in range(n)] for z,r in heights]
    for A,B in zip(rings,rings[1:]):
        for k in range(n):
            j=(k+1)%n
            face('porcelain' if B!=rings[-1] else 'stainedBlue',[A[k],A[j],B[j],B[k]])


def hall(spec):
    global origin, angle
    origin, angle = spec['center'], 0
    x,y = (n*.5 for n in spec['size'])
    kind, top, floor = spec['style'], spec['eave'], spec['floor']
    footprint=rectangle(-x,x,-y,y)
    boat = kind=='boat'
    if boat:
        footprint=[(-x,-y+.7),(0,-y),(x,-y+.7),(x,y-.82),(.45*x,y),(-.73*x,y),(-x,y-.75)]
        prism('plinth',footprint,-1.58,.09)
        prism('step',footprint,.09,floor)
        for yy in (-2.0,.65,3.05):
            box('red',-x+.08,x-.08,yy-.08,yy+.08,2.17,2.32)
    else:
        prism('plinth', footprint,-.18,floor-.065)
        prism('step',footprint,floor-.065,floor)
    support(footprint,(-x,0),(x,0),floor)
    roofs.append({'ring':[list(at(*p)) for p in footprint],'h':top-.1})
    # Tile seams and the broad single steps worn at the doors.
    for j in range(1,math.ceil(2*y/.46)):
        v=-y+j*.46
        if v<y-.10:
            box('inlay',-x+.11,x-.11,v,v+.012,floor,floor+.003)
    post_mat = 'archTrim' if boat else 'red' if kind in ('lotus','imperial','lake','hex') else 'wood'
    ax, ay = x-.14,y-.14
    for u in (-ax,ax):
        for v in (-ay,ay):
            post(u,v,floor,top-.17,post_mat,r=min(.12,x*.12))
    sides = {'s':((-ax,-ay),(ax,-ay)), 'n':((-ax,ay),(ax,ay)),
             'w':((-ax,-ay),(-ax,ay)), 'e':((ax,-ay),(ax,ay))}
    for side,(a,b) in sides.items():
        a,b=Vector(a),Vector(b)
        length=(b-a).length
        cuts=[(0,1)]
        if side in spec['open']:
            radius=min(length*.49, .85 if length<4.0 else 1.13)
            half=radius/length
            cuts=[(0,.5-half),(.5+half,1)]
        for t,s in cuts:
            if (s-t)*length < .16:
                continue
            A,B=a.lerp(b,t),a.lerp(b,s)
            if kind in ('imperial','hex','lake','fan','stele'):
                lounge=floor+.58
                beam(post_mat,A,B,.16,lounge-.20,lounge)
                beam('dark',A,B,.08,floor+.19,floor+.28)
                solid(A,B,lounge)
            else:
                beam('wall' if kind in ('square','study','plum') and side in ('e','w') else 'sill',
                     A,B,.15,floor,floor+.57)
                lattice(A,B,floor+.55,top-.54,backing=not boat)
                solid(A,B,top)
        beam(post_mat,a,b,.18,top-.42,top-.25)
        if kind=='imperial':
            beam('gold',a,b,.15,top-.35,top-.315)
    high = kind in ('tower','western','plum')
    if high:
        box('wall',-x+.1,x-.1,-y+.13,y-.13,top+.10,top+1.19)
        for s in (-1,1):
            v=s*(y-.095)
            for k in (-.54,0,.54):
                u=k*x
                lattice((u-.22,v),(u+.22,v),top+.35,top+1.06)
        roof(x+.49,y+.50,top+1.22,.85,kind)
    if boat:
        vessel_roof(x,y,top)
    else:
        overhang=.58 if kind=='lake' else .39
        rise={'lake':1.17,'hall':.98,'imperial':.76}.get(kind,.63)
        roof(x+overhang,y+overhang,top,rise,kind)
    if kind=='hall':
        for v in (-.56*y,0,.56*y):
            beam('dark',(-ax,v),(ax,v),.21,top-.57,top-.35)
            beam('red',(-ax,v),(ax,v),.17,top-.39,top-.22)
            for u in (-.55*x,.55*x):
                box('wood',u-.17,u+.17,v-.15,v+.15,top-.6,top-.19)
                box('gold',u-.13,u+.13,v-.154,v+.154,top-.44,top-.40)

    if kind in ('hall','square','plum','lotus','study') and x>1.45 and y>1.5:
        for side in (-1,1):
            u=side*(x-.57)
            v0=side*1.38 if kind=='lotus' else 0
            box('dark',u-.27,u+.27,v0-.42,v0+.42,floor,floor+.09)
            box('wood',u-.28,u+.28,v0-.44,v0+.44,floor+.63,floor+.72)
            for v in (v0-.33,v0+.33):
                box('wood',u-.22,u+.22,v-.036,v+.036,floor+.08,floor+.63)
            vase(u,v0,floor+.72)
            for v in (v0-.44,v0+.44):
                solid((u-.28,v),(u+.28,v),floor+.74)
            for V in (u-.28,u+.28):
                solid((V,v0-.44),(V,v0+.44),floor+.74)
    if kind=='stele':
        # The tablet sits on the wall side, facing the open public passage.
        u=x-.42
        box('step',u-.20,u+.20,-.34,.34,floor,floor+.11)
        box('plinth',u-.09,u+.09,-.27,.27,floor+.11,floor+1.49)
        solid((u,-.31),(u,.31),floor+1.49)


for spec in layout['buildings']:
    hall(spec)

origin,angle=(0,0),0


def walk_deck(path,width,height,rail=True):
    # Miter the corners so the bridge's rail and both surfaces share each bend.
    points=[Vector(p) for p in path]
    rims=[]
    for i,p in enumerate(points):
        before=bearing(points[max(0,i-1)],points[i] if i else points[1])
        after=bearing(points[i] if i+1<len(points) else points[i-1],points[min(len(points)-1,i+1)])
        n=(before+after).normalized()
        offset=n*(width*.5/max(.52,n.dot(after)))
        rims.append((p+offset,p-offset))
    for i,(a,b) in enumerate(zip(points,points[1:])):
        L,R=rims[i]; M,N=rims[i+1]
        ring=[L,R,N,M]
        prism('step',ring,height-.17,height)
        support(ring,a,b,height)
        for t in range(1,math.ceil((b-a).length/.55)):
            k=t*.55/(b-a).length
            beam('sill',L.lerp(M,k),R.lerp(N,k),.015,height,height+.004)
        if not rail:
            continue
        for A,B in ((L,M),(R,N)):
            beam('stone',A,B,.075,height+.53,height+.60)
            beam('stone',A,B,.047,height+.18,height+.22)
            count=max(1,math.ceil((B-A).length/1.18))
            for j in range(count+1):
                x,y=A.lerp(B,j/count)
                box('plinth',x-.072,x+.072,y-.072,y+.072,height,height+.65)
                box('step',x-.088,x+.088,y-.088,y+.088,height+.62,height+.68)
            solid(A,B,height+.64)
        if i%2==0:
            for t in (.24,.76):
                x,y=a.lerp(b,t)
                box('plinth',x-.16,x+.16,y-.15,y+.15,-1.63,height-.16)


walk_deck(layout['lake'][2:15],1.52,.155)
walk_deck(layout['boat'][1:6],1.52,.17,rail=False)
walk_deck(layout['east'][12:16],1.36,.18,rail=False)
walk_deck(layout['west'][7:10],1.48,.135)

#  Five Pines courtyard and the entry to the existing Panru Lane door.
for w in (41.28,43.53):
    for u in (61.52,63.43,65.35,67.31):
        post(u,w,.07,2.55,'wood',r=.075)
    beam('wood',(61.2,w),(67.85,w),.18,2.35,2.6)
origin=(64.5,42.41)
roof(3.46,1.43,2.65,.56,'study')
origin=(0,0)
roofs.append({'ring':rectangle(61.15,67.85,41.25,43.52),'h':2.31})

# Rock and flowing water at the folded end of the pond.
for x,y,w,h,z in [(48.0,72.1,.94,1.9,-1.5),(48.8,72.28,.98,2.21,-1.5),
                  (48.48,71.93,1.23,1.15,-1.28),(48.71,72.48,.66,2.5,-1.5),(48.3,71.69,.7,.78,-1.5)]:
    ring=[(x-w*.59,y-.33),(x-w*.42,y-.65),(x+w*.39,y-.56),(x+w*.62,y-.08),
          (x+w*.38,y+.44),(x-w*.30,y+.47)]
    prism('stone',ring,z,z+h)
for x0,x1,y,z,Z in [(48.30,48.76,72.20,.09,.53),(48.21,48.72,71.97,-.46,.1),
                    (48.23,48.76,71.51,-1.46,-.44)]:
    for i in range(6):
        a=x0+(x1-x0)*i/6
        b=a+(x1-x0)/5.9
        face('waterfall' if i%3 else 'foam',[(a,y,Z),(a+.032,y-.25,z),
             (b-.024,y-.27,z),(b,y+.021,Z)])
        face('waterfall' if i%3 else 'foam',[(b,y+.021,Z),(b-.024,y-.27,z),
             (a+.032,y-.25,z),(a,y,Z)])


def channel(c):
    f=c/255
    return f/12.92 if f<.04045 else ((f+.055)/1.055)**2.4


for name,(verts,polys) in parts.items():
    data=bpy.data.meshes.new(name)
    data.from_pydata(verts,[],polys)
    data.update()
    material=bpy.data.materials.new(name)
    material.use_nodes=True
    material.node_tree.nodes.get('Principled BSDF').inputs['Base Color'].default_value=(*map(channel,colors[name]),1)
    data.materials.append(material)
    bpy.context.collection.objects.link(bpy.data.objects.new(name,data))

def rounded(obj):
    if isinstance(obj,dict):
        return {key:rounded(value) for key,value in obj.items()}
    if isinstance(obj,(list,tuple)):
        return [rounded(p) for p in obj]
    return round(obj,5) if isinstance(obj,float) else obj

(WORLD/'shizilinGardenSurfaces.json').write_text(json.dumps(rounded(
    {'walls':walls,'roofs':roofs,'platforms':platforms}), separators=(',',':'))+'\n')
bpy.ops.export_scene.gltf(filepath=str(ROOT/'public/models/shizilin-garden.glb'),export_format='GLB')
