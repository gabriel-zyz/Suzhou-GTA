"""Blender background export for the East, Central and West gardens of 拙政园."""
import json
import math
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
    'timber': (79, 55, 43), 'lacquer': (114, 53, 41), 'shade': (58, 44, 37),
    'plaster': (211, 207, 193), 'stone': (138, 134, 121), 'stoneDark': (99, 100, 92),
    'glass': (104, 125, 126), 'blue': (77, 96, 128), 'paper': (165, 151, 129),
    'roof': (59, 60, 57), 'tile': (71, 71, 67), 'ridge': (53, 54, 51),
    'lacquerBlack': (54, 43, 39), 'hallFloor': (111, 107, 98),
    'clearPane': (172, 188, 177), 'bluePane': (68, 97, 174), 'lacquerPanel': (107, 76, 42),
    'porcelain': (199, 206, 183), 'porcelainBlue': (70, 95, 128), 'stalk': (76, 113, 57),
    'blossom': (182, 100, 121),
    'tileGrey': (65, 66, 62), 'stoneLight': (157, 152, 137), 'earth': (92, 86, 64),
}
bpy.ops.wm.read_factory_settings(use_empty=True)
parts = {}
walkable = {}


def local(x, y):
    return (C*(x-OX) + S*(y-OY), -S*(x-OX) + C*(y-OY))


def face(material, points, up=False):
    vertices, faces = parts.setdefault((key, material), ([], []))
    i = len(vertices)
    vertices.extend((CX+TX*x-TY*y, CY+TY*x+TX*y, z) for x, y, z in points)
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


def roof(width, depth, eave, rise, hipped=True, n=4):
    """Swept eaves and raised cover tiles, with the roof slopes split at the ridge."""
    x,y=width/2,depth/2
    if n > 4:
        phase=math.pi/4
        outer=[(x*math.cos(i*math.tau/n+phase),y*math.sin(i*math.tau/n+phase)) for i in range(n)]
        inner=[(u*0.035,v*0.035) for u,v in outer]
    else:
        outer=[(-x,-y),(x,-y),(x,y),(-x,y)]
        h=x*(0.65 if hipped else 0.96)
        inner=[(-h,-0.035),(h,-0.035),(h,0.035),(-h,0.035)]
    for k in range(len(outer)):
        a,b=outer[k],outer[(k+1)%len(outer)]
        c,d=inner[k],inner[(k+1)%len(inner)]
        if not hipped and k%2:
            face('plaster', [(a[0],a[1],eave),(b[0],b[1],eave),(d[0],d[1],eave+rise),(c[0],c[1],eave+rise)])
            continue
        count=max(5,round(math.dist(a,b)/0.19))
        def point(s,t,lift=0):
            u=(a[0]*(1-s)+b[0]*s)*(1-t)+(c[0]*(1-s)+d[0]*s)*t
            v=(a[1]*(1-s)+b[1]*s)*(1-t)+(c[1]*(1-s)+d[1]*s)*t
            corner=0.19*abs(s*2-1)**4*(1-t)
            return (u,v,eave+rise*(0.28*t+0.72*t*t)+corner+lift)
        for i in range(count):
            f,g=i/count,(i+1)/count
            for j in range(4):
                t,u=j/4,(j+1)/4
                face('roof',[point(f,t),point(g,t),point(g,u),point(f,u)],up=True)
                m=(f+g)/2
                face('tile' if i%4==0 else 'ridge',[point(f,t),point(m,t,0.048),point(m,u,0.048),point(f,u)],up=True)
            front=[point(f,0),point(g,0),point(g,0,-0.09),point(f,0,-0.09)]
            face('ridge',front)
    if n>4:
        cap=[(0.13*math.cos(i*math.tau/n),0.13*math.sin(i*math.tau/n)) for i in range(n)]
        prism('ridge',cap,eave+rise-0.02,eave+rise+0.22)
    else:
        box('ridge',-h,h,-0.09,0.09,eave+rise-0.03,eave+rise+0.14)


def screen(x0,x1,y,z0,z1,material='glass'):
    box('shade',x0,x1,y-0.04,y+0.04,z0,z1)
    box(material,x0+0.04,x1-0.04,y-0.052,y+0.052,z0+0.06,z1-0.06)
    for s in (0.18,0.36,0.5,0.64,0.82):
        x=x0+(x1-x0)*s
        box('timber',x-0.021,x+0.021,y-0.064,y+0.064,z0,z1)
    for s in (0.33,0.67):
        z=z0+(z1-z0)*s
        box('timber',x0,x1,y-0.065,y+0.065,z-0.021,z+0.021)


def hall(w,d,h,style):
    eave=h*0.70
    x,y=w/2,d/2
    box('stoneDark',-x,x,-y,y,-1.6 if style in ('waterside','boat') else -0.28,0.11)
    box('stone',-x,x,-y,y,0.10,0.24)
    col='lacquer' if style in ('boat','tower','waterside') else 'timber'
    bays=5 if style in ('fragrance','hall','mandarin','camellia') else 3
    span=(w-0.22)/bays
    for side in (-1,1):
        front=side*(y-0.11)
        for i in range(bays+1):
            u=-x+0.11+i*span
            box(col,u-0.075,u+0.075,front-0.083,front+0.083,0.24,eave+0.04)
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
        for side in (-1,1):
            screen(-x*0.67,x*0.67,side*y*0.8,eave+0.1,eave+0.8)
        roof(w+0.76,d+0.72,eave-0.08,0.45)
        roof(w*0.94,d*0.95,eave+0.9,max(0.48,h-eave-0.58))
    else:
        roof(w+0.76,d+0.84,eave,max(0.7,h-eave),style not in ('camellia','mandarin','study'))


def pavilion(w,d,h,n):
    ring=[((w/2)*math.cos(math.tau*i/n+math.pi/4),(d/2)*math.sin(math.tau*i/n+math.pi/4)) for i in range(n)]
    if n==4:
        ring=[(-w/2,-d/2),(w/2,-d/2),(w/2,d/2),(-w/2,d/2)]
    prism('stone',ring,-0.24,0.17)
    eave=max(2.55,h*0.73)
    walls=[]
    for x,y in ring:
        x,y=x*0.83,y*0.83
        box('stone',x-0.115,x+0.115,y-0.115,y+0.115,0.17,0.30)
        box('lacquer',x-0.062,x+0.062,y-0.062,y+0.062,0.28,eave)
        corners=[(x-0.07,y-0.07),(x+0.07,y-0.07),(x+0.07,y+0.07),(x-0.07,y+0.07)]
        walls.extend((a,b,eave) for a,b in zip(corners,corners[1:]+corners[:1]))
    crossing_surface(ring,0.17,walls)
    roof(w+0.58,d+0.58,eave,max(0.65,h-eave),n=n)
    if key=='天泉亭':
        roof(w*0.72,d*0.72,eave+0.62,0.83,n=8)


def moon_pavilion(w,d,h):
    # The four round openings are cut into the surrounding white panels.
    box('stone',-w/2,w/2,-d/2,d/2,-0.2,0.10)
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
            face('tile' if i%5==0 else 'tileGrey',
                 [point(u,s),point(m,s,0.044),point(m,t,0.044),point(u,t)],up=True)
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
        h=eave+0.70*(1-(1-t)**1.9)+0.26*abs(2*u-1)**5*(1-t)**2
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
                    lift=0.10+0.31*(1-t)**5+0.12*t**3
                    return (x+across,y,z+lift+rise)
                t,s=i/12,(i+1)/12
                for across,mat in ((-0.047,'stoneDark'),(0.047,'stone')):
                    face(mat,[crest(t,across,-0.10),crest(s,across,-0.10),crest(s,across,0),crest(t,across,0)])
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


def water_corridor():
    axis=corridor_stations(WEST['corridor'])
    width,floor=0.96,0.18
    lengths=[0]
    for a,b in zip(axis,axis[1:]):
        lengths.append(lengths[-1]+math.dist(a,b))
    # Interpolate section positions by distance, so posts and covering tiles keep an even spacing.
    def section(distance,across,z):
        i=next((i for i,s in enumerate(lengths[1:]) if s>=distance),len(axis)-2)
        p=mix(axis[i],axis[i+1],(distance-lengths[i])/(lengths[i+1]-lengths[i]))
        normals=[]
        for j in (i,i+1):
            dx,dy=unit(axis[max(0,j-1)],axis[min(len(axis)-1,j+1)])
            normals.append((-dy,dx))
        vx,vy=mix(*normals,(distance-lengths[i])/(lengths[i+1]-lengths[i]))
        return (p[0]+vx*across,p[1]+vy*across,z)

    total=lengths[-1]
    def eave(d):
        return 2.50+0.18*math.sin(math.tau*d/19)+0.09*math.sin(math.tau*d/9.5)
    pieces=math.ceil(total/0.17)
    ring=[section(d,-width,floor)[:2] for d in lengths]+[section(d,width,floor)[:2] for d in reversed(lengths)]
    walls=[]
    prism('stoneDark',ring,-0.35,floor-0.09)
    face('stoneLight',[(x,y,floor) for x,y in ring],up=True)
    for i in range(1,math.ceil(total/0.76)):
        d=i*0.76
        if d+0.013 >= total: break
        face('stone',[section(d,-width,floor+0.003),section(d+0.013,-width,floor+0.003),
                      section(d+0.013,width,floor+0.003),section(d,width,floor+0.003)],up=True)
    for i in range(len(lengths)-1):
        for side in (-1,1):
            a=section(lengths[i],side*width,floor)
            b=section(lengths[i+1],side*width,floor)
            face('stone',[(a[0],a[1],floor-0.09),(b[0],b[1],floor-0.09),b,a])
            if side==1 or 0<i<len(lengths)-2:
                a,b=section(lengths[i],side*0.86,floor)[:2],section(lengths[i+1],side*0.86,floor)[:2]
                if side==1:
                    centre=(lengths[i]+lengths[i+1])/2
                    if 13<centre<19:
                        beam('timber',a,b,0.08,0.76,0.83)
                        beam('lacquer',a,b,0.055,0.43,0.48)
                    else:
                        beam('plaster',a,b,0.14,floor,0.68)
                        beam('stone',a,b,0.17,0.68,0.75)
                walls.append((a,b,0.86))
    for side in (-1,1):
        def slope(u,t,lift=0):
            d=u*total
            return section(d,side*1.27*(1-t),eave(d)+0.54*t**1.7+lift)
        tiled_slope(slope,pieces,5)
    bays=math.ceil(total/2.16)
    # Powdered lime walls on the land side, with stone lattice windows between the posts.
    def wall(d,D,z,Z,material):
        a,b=section(d,-0.89,floor)[:2],section(D,-0.89,floor)[:2]
        beam(material,a,b,0.13,z,Z)
    for k in range(1,bays-1):
        d,D=total*k/bays,total*(k+1)/bays
        a,b=(d+D)/2-0.38,(d+D)/2+0.38
        e=min(eave(d),eave(D))-0.07
        wall(d,D,floor,0.36,'stoneDark')
        wall(d,D,0.36,1.16,'plaster')
        wall(d,D,1.87,e,'plaster')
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
        walls.append((section(d,-0.89,floor)[:2],section(D,-0.89,floor)[:2],e))
    for k in range(bays+1):
        d=0.19+(total-0.38)*k/bays
        beam('shade',section(d,-1.12,floor)[:2],section(d,1.12,floor)[:2],0.10,eave(d)-0.20,eave(d)-0.07)
        for side in (-1,1):
            p=section(d,side*0.86,floor)
            post(*p[:2],floor,eave(d),walls,0.069)
            if k%2==0:
                box('stoneDark',p[0]-0.16,p[0]+0.16,p[1]-0.16,p[1]+0.16,-1.73,0.00)
    for i in range(pieces):
        a,b=total*i/pieces,total*(i+1)/pieces
        face('ridge',[section(a,-0.055,eave(a)+0.57),section(b,-0.055,eave(b)+0.57),
                      section(b,0.055,eave(b)+0.57),section(a,0.055,eave(a)+0.57)],up=True)
        if 13<a<19 and i%3==0:
            p=section(a,0.86,0.48)
            box('timber',p[0]-0.024,p[0]+0.024,p[1]-0.024,p[1]+0.024,0.48,0.76)
    crossing_surface(ring,floor,walls)
    walkable[key]['landing']=True


# The public rooms follow the original compact-map bounds. Geometry, furniture
# colliders and access points all use this same building frame.
PUBLIC_HALLS = {
    '兰雪堂': 'lan',
    '秫香馆': 'shuxiang',
    '远香堂': 'yuanxiang',
    '卅六鸳鸯馆': 'summer',
    '十八曼陀罗花馆': 'winter',
}


def public_hall(width, depth, height, room):
    x, y = width / 2, depth / 2
    floor = 0.20
    eave = max(2.74, height * 0.62)
    four_sided = room in ('yuanxiang', 'shuxiang')
    paired = room in ('summer', 'winter')
    inset = min(0.82, depth * 0.17) if four_sided else 0.15
    a, b = x - inset, y - inset
    material = 'lacquerBlack' if room == 'yuanxiang' else 'timber'
    tint = 'bluePane' if paired else 'clearPane'
    walls = []
    entries = []
    hall_bounds = [(-a, -b), (a, -b), (a, b), (-a, b)]
    footprint = [(-x, -y), (x, -y), (x, y), (-x, y)]
    box('stoneDark', -x, x, -y, y, -0.30, 0.13)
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
                for t in (0.02, 0.5, 0.98):
                    u, v = mix(l, r, t)
                    box(material, u - 0.031, u + 0.031, v - 0.031, v + 0.031, floor + 0.57, eave - 0.41)
                for f in (0.22, 0.48, 0.75):
                    z = floor + 0.58 + f * (eave - floor - 1.0)
                    beam(material, l, r, 0.038, z, z + 0.026)
                L, R = mix(l, r, 0.035), mix(l, r, 0.965)
                face(tint, [(*L, floor + 0.61), (*R, floor + 0.61), (*R, eave - 0.46), (*L, eave - 0.46)])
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
    roof(width + 1.15, depth + 1.08, eave, max(0.65, height - eave), hipped=not paired)
    crossing_surface(footprint, floor, walls)
    walkable[key]['ceiling'] = eave - 0.13
    walkable[key]['room'] = [at(u, v) for u, v in hall_bounds]
    walkable[key]['entries'] = entries
    if room == 'summer':
        # This half of the double hall has a foundation and a narrow west landing over the pond.
        walkable[key]['landing'] = True
        threshold = [(-x - 1.18, -0.80), (-x + 0.05, -0.80), (-x + 0.05, 0.80), (-x - 1.18, 0.80)]
        prism('stone', threshold, -0.24, floor)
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


for obj in WORLD['buildings']:
    key=WORLD['names'][obj['n']] if 'n' in obj and obj['n']>=0 else ''
    style=SPECS.get(key)
    if not style: continue
    points=[local(x,y) for x,y in zip(obj['p'][::2],obj['p'][1::2])]
    CX,CY,TX,TY,w,d=frame(points)
    if not (-108<CX<125 and 13<CY<145): continue
    h=obj['h']
    if key in PUBLIC_HALLS:
        public_hall(w,d,h,PUBLIC_HALLS[key])
    elif style in ('pavilion','octagon'):
        pavilion(w,d,h,8 if style=='octagon' else 4)
    elif style=='moon':
        moon_pavilion(w,d,h)
    else:
        hall(w,d,h,style)

# The old map has the tip of the central promontory and its path. Set the six-sided 荷风四面亭 there.
key='荷风四面亭'
CX,CY,TX,TY=-25.15,107.35,1,0
pavilion(2.6,2.25,3.3,6)

# 小飞虹: red lattice guardrails and the four timber bays over the existing stone bridge.
key='小飞虹桥'
obj=next(o for o in WORLD['roads'] if o.get('n',-1)>=0 and WORLD['names'][o['n']]==key)
a,b=[local(x,y) for x,y in zip(obj['p'][::2],obj['p'][1::2])]
CX,CY=(a[0]+b[0])/2,(a[1]+b[1])/2
w=math.dist(a,b);TX,TY=(b[0]-a[0])/w,(b[1]-a[1])/w
for y in (-1.11,1.11):
    for i in range(5):
        t=-w/2+0.22+(w-0.44)*i/4
        box('lacquer',t-0.061,t+0.061,y-0.061,y+0.061,0.2,2.65)
    box('lacquer',-w/2,w/2,y-0.048,y+0.048,0.86,0.93)
    box('lacquer',-w/2,w/2,y-0.038,y+0.038,0.46,0.51)
    for i in range(17):
        t=-w/2+0.15+i*(w-0.3)/16
        box('lacquer',t-0.019,t+0.019,y-0.032,y+0.032,0.48,0.87)
roof(w+0.64,2.83,2.62,0.74)

key='与谁同坐轩'
CX,CY=WEST['fan']['center']
outward=math.radians(WEST['fan']['outwardDegrees'])
TX,TY=math.sin(outward),-math.cos(outward)
fan_pavilion()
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
    mesh.update()
    obj=bpy.data.objects.new(key,mesh)
    bpy.context.collection.objects.link(obj)
    mat=bpy.data.materials.new(key+'|'+material)
    mat.use_nodes=True
    mat.node_tree.nodes.get('Principled BSDF').inputs['Base Color'].default_value=tuple((v/255)**2.2 for v in COLOURS[material])+(1,)
    mesh.materials.append(mat)

bpy.ops.export_scene.gltf(filepath=str(ROOT/'public/models/zhuozheng-garden.glb'),export_format='GLB')
out=ROOT/'src/world/zhuozhengStructures.json'
out.write_text('{\n'+',\n'.join('  '+json.dumps(k,ensure_ascii=False)+': '+json.dumps(v,separators=(',',':')) for k,v in walkable.items())+'\n}\n')
