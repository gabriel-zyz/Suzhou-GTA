"""Suzhou Railway Station, south and north vestibules, elevated waiting room and
two underground arrivals galleries. Units in metres. (u, v, h) in stationLayout's
frame relative to the plaza, or (x, -z, h) for the B1 galleries in metro/path.

blender -b --factory-startup --python-exit-code 1 --python scripts/blender/suzhou_station.py
node scripts/compress-glb.mjs public/models/suzhou-station.glb

The building and the five-seat bench are exported as separate groups. Repeated
benches, digital signage and passenger animation are instantiated in Three.
Dimensions shared by the model, collision and foot placement come from railway.json.
"""
from pathlib import Path
from math import sin, cos, pi
from collections import defaultdict
from runpy import run_path
import json
import bpy
from mathutils import Vector as V

root = Path(__file__).resolve().parents[2]
cfg = json.loads((root/'src/world/railway.json').read_text())
native_only = bool(globals().get('native_only'))
bpy.ops.wm.read_factory_settings(use_empty=True)
front, back, rise = (cfg[k] for k in ('front', 'back', 'rise'))
center = (front + back)*.5
sides = (-1, 1)
rail = {}
vertices = defaultdict(list)
faces = defaultdict(list)
part = 'Skin'
collisions = []
signs = []
benches = []


def mat(key, color, rough=.56, metal=0., glow=0.):
    m = bpy.data.materials.new('SZ_' + key)
    rgb = tuple((int(color[i:i+2], 16)/255)**2.2 for i in (0, 2, 4))
    m.use_nodes = True
    b = m.node_tree.nodes.get("Principled BSDF")
    b.inputs['Base Color'].default_value = (*rgb, 1)
    b.inputs['Metallic'].default_value = metal
    b.inputs['Roughness'].default_value = rough
    if glow:
        b.inputs['Emission Color'].default_value = (*rgb, 1)
        b.inputs['Emission Strength'].default_value = glow
    rail[key] = m


mat('Pearl', 'e3e0d7', .46)
mat('Floor', 'd6d6d1', .23)
mat('Quartz', 'c6c4bd', .34)
mat('Tile', '696663', .28)
mat('Basalt', '393937', .39)
mat('Roof', '484951', .52, .21)
mat('Spar', '613932', .38, .17)
mat('Cedar', '88503b', .38)
mat('Rail', 'b1b6bd', .27, .78)
mat('Chrome', 'd8e0e5', .17, .89)
mat('Steel', '363a40', .33, .48)
mat('Glass', '8ea2a4', .14, .33)
mat('Shade', '33464d', .18, .26)
mat('Light', 'fff3d9', .26, .06, 3.7)
mat('Sky', 'fffdf2', .24, .02, 1.5)
mat('Ochre', 'd3a455', .42, .28)
mat('Navy', '164678', .32, .2)
mat('Red', 'b1322e', .47)
mat('Leather', '304759', .58)
mat('Black', '171a21', .47)
mat('LED', '68f5bc', .21, .07, 2.)
mat('Jade', '5c847e', .44)
mat('Amber', 'e6aa39', .51)
mat('Rose', 'a64e87', .52)
mat('Blue', '3869b1', .5)
mat('Vermilion','813726',.38)
mat('Cream','ecdbc0',.4)
mat('Honey','ceb882',.33,.53)
mat('Chalk','fff9e6',.43,.04,.46)
mat('Lacquer','271c1b',.28,.27)
mat('Eave','222630',.47,.29)
mat('Frit','415260',.19,.29)
mat('Brass','c49e5c',.23,.67)
mat('Inlay','bfa453',.26,.27)
mat('Screen','27242b',.16,.33)


def solid(m, points, polys):
    key = part, m
    start = len(vertices[key])
    vertices[key].extend(points)
    faces[key].extend([tuple(start+i for i in poly) for poly in polys])


cube = [(3,2,1,0), (4,5,6,7), (0,1,5,4), (1,2,6,5), (2,3,7,6), (3,0,4,7)]
xy = [(-1,-1), (1,-1), (1,1), (-1,1)]


def box(m, u, v, h, w, d, t):
    solid(m, [(u+i*w/2,v+j*d/2,h+k*t/2) for k in sides for i,j in xy], cube)


def rect(m, lo, hi, a, b, y0, y1):
    box(m,(lo+hi)*.5,(a+b)*.5,(y0+y1)*.5,abs(hi-lo),abs(b-a),abs(y1-y0))


def quad(m, a, b, c, d):
    # These single-skin sheets have their lit side facing the occupied room.
    invert=m in ['Pearl','Sky'] and (V(b)-V(a)).cross(V(c)-V(a)).z>0
    solid(m,[a,b,c,d],[(0,3,2,1) if invert else (0,1,2,3)])


def beam(m, a, b, width, depth=None, n=4):
    axis = (V(b)-V(a)).normalized()
    w = axis.cross(V((0,0,1)) if abs(axis.z)<.97 else V((1,0,0))).normalized()
    d = axis.cross(w)
    frame = xy if n==4 else [(cos(i*2*pi/n),sin(i*2*pi/n)) for i in range(n)]
    p = [tuple(V(end)+w*(u*.5*width)+d*(v*.5*(depth or width))) for end in (a,b) for u,v in frame]
    poly = [tuple(reversed(range(n))), tuple(range(n,2*n))]
    poly += [(i,(i+1)%n,(i+1)%n+n,i+n) for i in range(n)]
    solid(m,p,poly)


def wall(a, b, c, d, top=19):
    # Colliders are local to the square. Height is measured above plaza paving.
    collisions.append([round(x,4) for x in (a,b,c,d,top)])


def blocker(u,v,w,d,top=19):
    corners = [(u+i*w/2,v+j*d/2) for i,j in xy]
    for i in range(4):
        wall(*corners[i-1],*corners[i],top)


def sign(kind, u, v, h, w, t, rotation=0, extra=''):
    # A physical slimline display with a canvas face added by the game.
    if abs(sin(rotation)) > .5:
        box('Black',u,v,h,.126,w+.055,t+.057)
    else:
        box('Black',u,v,h,w+.055,.126,t+.057)
    signs.append([part,kind,*[round(x,5) for x in (u,v,h,w,t,rotation)],extra])


def gate_reader(x,y,h,k=1):
    # Incoming side faces -V. Recessed touch pad and steel ticket chute.
    box('Black',x,y,h+.065,.327,2.272,.13)
    box('Rail',x,y,h+.54,.331,2.216,.862)
    box('Steel',x,y,h+.976,.36,2.265,.112)
    box('Rail',x,y-.54*k,h+1.045,.256,.424,.041)
    box('Black',x,y-.537*k,h+1.071,.231,.392,.016)
    box('Blue',x,y-.518*k,h+1.081,.167,.24,.007)
    box('Black',x,y-1.125*k,h+.52,.306,.041,.876)
    for j in (-1,1):
        beam('LED',(x,y-1.152*k,h+.729),(x+j*.085,y-1.152*k,h+.64),.022)
    box('Steel',x,y+.43*k,h+1.231,.265,.136,.403)
    box('Black',x,y+.35*k,h+1.231,.243,.033,.35)
    box('LED',x,y+.33*k,h+1.245,.189,.016,.219)
    box('Black',x,y+.33*k,h+1.164,.176,.019,.035)
    box('LED',x,y-1.093*k,h+1.042,.328,.052,.016)


def food_stall(x,v,h,j):
    # A glazed serving counter let into the B1 wall. Keep the shop back at
    # the same depth as the 2 m walk exclusion in metro/path.ts.
    finish=['Vermilion','Cedar','Navy','Jade'][j]
    box('Lacquer',x,v+1.72,h+1.68,5.99,.16,3.36)
    box('Steel',x,v+.845,h+.074,5.99,1.832,.148)
    box('Quartz',x,v+.85,h+2.62,5.99,2.27,.17)
    for u in sides:
        box('Cedar',x+u*2.93,v+.77,h+1.52,.122,1.98,3.01)
        box('Honey',x+u*2.813,v-.14,h+1.46,.036,.079,2.916)
        box('Light',x+u*1.47,v+.026,h+2.521,2.672,.136,.046)
    for n in range(3):
        z=h+.72+n*.467
        box('Cedar',x,v+1.358,z,5.8,.433,.066)
        box('Light',x,v+1.197,z-.04,5.73,.031,.018)
        for c in range(16):
            tone=['Cream','Jade','Rose','Vermilion','Navy','Ochre','Pearl','Light'][(c*17+n*3+j*5)%7]
            w=.123+.028*((c*n+c)%5)
            box(tone,x-2.638+.347*c,v+1.345,z+.166,w,.19,.267)
            box('Cream',x-2.638+.347*c,v+1.244,z+.135,w,.011,.064)
    box(finish,x,v+.197,h+.436,5.79,.583,.892)
    box('Basalt',x,v+.146,h+.902,5.819,.796,.073)
    box('Light',x,v-.104,h+.805,5.71,.021,.022)
    for n in range(-9,10):
        box('Lacquer',x+n*.3,v-.113,h+.42,.029,.04,.71)
    for n in (-1,0,1):
        box('Glass',x+1.92*n,v-.104,h+1.483,1.897,.048,1.069)
        box('Honey',x+1.92*n+.95,v-.12,h+1.473,.053,.062,1.105)
    box('Steel',x+.98,v+.093,h+1.17,.131,.15,.426)
    box('Black',x+.98,v+.093,h+1.434,.457,.135,.357)
    box('Blue',x+.98,v+.02,h+1.439,.394,.014,.291)
    sign('menu',x,v+.265,h+2.248,5.62,.43,0,str(j))
    box(finish,x,v+.825,h+3.013,5.975,2.07,.905)
    sign('service',x,v-.279,h+3.01,5.85,.713,0,str(j+1))


# The seven-platform train shed extends into the existing low wings.
# Roofing fold lines sit on a 12 m grid. High and low seams show as a
# full-depth diamond fret at the projecting eaves of both facades.
# Long flanks of the raised hall, with an illuminated glazing strip over
# the railway sheds. The piers hide the return of the north wall.
for side in sides:
    box('Shade',side*52,center,13.55,.54,126,12.9)
    box('Pearl',side*51.7,center,12.48,.38,126,10.6)
    for v in range(90,212,6):
        box('Sky',side*51.45,v,18.52,.074,5.79,1.32)
        box('Steel',side*51.27,v+2.94,15.67,.4,.2,8.88)
for x in (-114,114):
    box('Roof',x,center,23,1,210,4)
for k in sides:
    e = (front-16) if k>0 else (back+16)
    f = e+16*k
    box('Eave',0,e+k*1.1,23.97,229,2.24,4.46)
    # Dark standing seams above the sign. The projecting edge slopes back
    # into a grid of cream panels and red timber ribs, visible from below.
    for j in range(-380,381):
        box('Roof',j*.3,e-k*.055,23.97,.044,.085,4.42)
    box('Steel',0,e-k*.07,21.765,229,.18,.127)
    box('Spar',0,e+1.8*k,19.234,228.2,.37,.363)
    box('Spar',0,e-k*.074,21.648,228.9,.237,.19)
    for j in range(-76,76):
        x=j*1.5
        quad('Pearl',(x,e,21.63),(x+1.5,e,21.63),(x+1.5,e+k*1.8,19.31),(x,e+k*1.8,19.31))
        beam('Spar',(x,e-.02*k,21.61),(x,e+k*1.77,19.28),.142,.241)
    for j in range(1,9):
        box('Chrome',0,e+k*(1.8*j/9-.008),21.63-j*2.32/9,228,.026,.013)
    # Deep grid of longitudinal panels and transverse grid members.
    for i in range(-19,19):
        x = i*6
        quad('Pearl',(x,e+k*1.72,19.49),(x+6,e+k*1.72,19.49),(x+6,f,19.49),(x,f,19.49))
        for j in range(4):
            box('Spar',x+j*1.5,e+k*8.94,19.294,.14,14.15,.295)
        for j in range(4):
            a=e+k*(1.8+j*3.53)
            box('Spar',x+3,a,19.111,6.02,.254,.442)
        for j in range(5):
            box('Light',x+2.25,e+k*(2.69+3*j),19.437,.25,.491,.09)
    for j in range(1,56):
        box('Rail',0,e+k*(1.84+j*.25),19.461,227.99,.016,.028)
    box('Spar',0,e+1.55*k,20.409,17.137,2.93,2.46)
    box('Brass',0,e-.063*k,20.421,16.91,.155,2.366)
    sign('name',0,e-.213*k,20.42,16.662,2.229,0 if k>0 else pi,'南' if k>0 else '北')
    # The two giant Y-shaped tree columns are set well outside the entrances.
    for side in sides:
        for x in (side*71,side*96):
            box('Quartz',x,f-k*6,1.82,2.7,2.7,3.64)
            for q in sides:
                a=(x,f-k*6,3.4)
                b=(x+q*14,f-k*12.4,19.55)
                beam('Spar',a,b,1.37,1.24)
                beam('Cedar',(x,f-k*6.78,3.4),(x+q*14,f-k*13.18,19.55),.66,.43)
            if k>0 and abs(x)<100:
                blocker(x,f-k*6,2.8,2.8)
    # The plaster side wings, cladding piers, glazing, door side screens.
    for side in sides:
        box('Pearl',71*side,f+4*k,8.07,82,8,16.14)
        box('Tile',71*side,f-.16*k,.63,82,.39,1.26)
        for x in range(34,110,5):
            box('Shade',side*x,f-k*.085,5.9,4.6,.26,6.14)
            for j in range(-6,7):
                box('Cedar',side*(x+j*.35),f-k*.28,5.9,.065,.093,6.16)
            for j in range(7):
                box('Spar',side*x,f-k*.31,2.96+j*.98,4.63,.085,.075)
        box('Spar',side*71,f,14.82,82,.8,.51)
        for x in range(30,113,8):
            box('Quartz',x*side,f-.21*k,7.5,.74,1.3,15)
            beam('Spar',(x*side,f-.78*k,13.72),(x*side,f-k*5.4,19.69),.57,.55)
    # Bronze and wood lattice screens with glass between.
    for x in range(-30,30,2):
        box('Steel',x,f,12.15,.1,.24,15.94)
        box('Glass',x+1,f,11.92,1.94,.044,15.6)
        if x<-12 or x>=12:
            box('Shade',x+1,f,2.05,1.99,.21,4.1)
            if k<0 or abs(x+1)>26:
                for j in range(6):
                    box('Cedar',x+(j+.5)/3,f-k*.18,6.4,.086,.21,12.8)
            if k>0:
                wall(x,f,x+2,f)
    for h in [4.2,7.2,10.2,13.2,16.2,19.2]:
        box('Steel',0,f,h,60.1,.28,.121)
    for x in (-24,-12,0,12,24):
        for q in sides:
            beam('Spar',(x,f+k*.43,12.1),(x+q*5.85,f+k*.43,19.45),.36,.54)
    for sx in (-12,12):
        box('Pearl',sx,f-k*1.7,2.2,1.1,4.6,4.4)
        if k>0: blocker(sx,f-k*1.7,1.13,4.65)
    if k>0:
        wall(-112,f,-30,f)
        wall(30,f,112,f)
        # Street-facing white spandrel under the upper glazing. A second
        # balustrade and visible transom line give the reveal its true depth.
        box('Pearl',0,f-.318,6.577,54.8,.308,5.07)
        for side in sides:
            box('Pearl',side*19.615,f-.342,2.062,15.31,.392,4.124)
            box('Tile',side*19.615,f-.565,.25,15.31,.136,.5)
            box('Quartz',side*26.79,f-2.38,4.532,1.5,4.75,9.064)
            blocker(side*26.79,f-2.38,1.5,4.75,9.1)
            for x in (14,21.5):
                box('Basalt',side*x,f-.608,2.035,3.61,.222,2.333)
                box('Frit',side*x,f-.727,2.033,3.32,.06,2.096)
                for j in range(-6,7):
                    box('Spar',side*x+j*.245,f-.783,2.023,.065,.089,2.128)
        box('Quartz',0,f-1.395,9.063,53.15,2.78,.22)
        box('Spar',0,f-2.841,9.158,53.21,.128,.22)
        for n in range(-13,13):
            box('Glass',n*2+1,f-2.673,9.735,1.977,.069,1.083)
            box('Chrome',n*2,f-2.721,9.756,.061,.099,1.172)
        box('Steel',0,f-2.715,10.335,52.627,.14,.088)
        for j in range(-6,7):
            box('Light',j*1.68,f-2.073,8.93,.203,.218,.056)
        # The original pair of stopped flights is visible at the sides
        # of the south frontage. The active passenger entrance is at 1F.
        for s in sides:
            x=18.46*s
            p0,p1=43.83,59.24
            blocker(x,(p0+p1)/2,4.81,p1-p0+.35,9.43)
            for lane in sides:
                u=x+1.164*lane
                beam('Basalt',(u,p0,-.41),(u,p1,8.713),2.168,.82)
                for j in range(51):
                    h=9.128*(j+1)/51
                    q=p0+(p1-p0)*(j+.5)/51
                    box('Steel',u,q,h-.094,1.878,.306,.212)
                    box('Inlay',u,q-.115,h+.014,1.865,.036,.005)
                for r in sides:
                    a=u+r*1.001
                    beam('Chrome',(a,p0,.156),(a,p1,9.284),.166,.398)
                    beam('Glass',(a,p0,.574),(a,p1,9.702),.079,.834)
                    beam('Black',(a,p0,1.102),(a,p1,10.23),.126,.091)
            for j in range(7):
                q=p0+(j+.5)*2.11
                h=(j+.5)*1.25
                box('Pearl',x,q,h*.48,4.46,2.135,max(.21,h-.34))
            for j in range(5):
                u=x+j-2
                box('Steel',u,p0-.226,.627,.048,.071,1.254)
            for h in (.12,.381,1.21):
                box('Rail',x,p0-.25,h,4.718,.069,.082)
            sign('southway',x,p0-.344,.772,4.342,.632,0,'东' if s>0 else '西')
    else:
        # The north plaza is outside this map. An unbroken glazed wall bounds
        # the north vestibule without shutting off the train and metro stairs.
        wall(-30,f,30,f)
        box('Shade',0,f,2,24,.14,4)
    box('Rail',0,f-k*1.69,4.08,25.6,4.99,.32)
    sign('entry',0,f-k*4.22,3.58,24.84,1.03,0 if k>0 else pi,'南' if k>0 else '北')
    sign('plaza',0,f+k*.84,3.58,24.2,.86,pi if k>0 else 0,'南' if k>0 else '北')
    for x in (-11,-6,6,11):
        box('Steel',x,f,1.57,.14,.26,3.14)
        if k>0: blocker(x,f,.18,.31)
    for x in (-9.6,-7.4,-4.73,4.73,7.4,9.6):
        box('Glass',x,f,1.51,1.77,.04,3.02)
        box('Rail',x,f,.13,1.77,.08,.25)
        box('Navy',x,f,1.43,1.77,.08,.22)
        if k>0: wall(x-.9,f,x+.9,f)
    for x in range(-10,11,2):
        box('Light',x,f-1.93*k,3.89,.41,1.89,.05)
    if k>0:
        for side in sides:
            sign('notice',side*10.012,f-.134,1.741,1.189,1.463,0)
            box('Rail',side*10.012,f-.105,2.869,2.04,.134,.274)
            for j in range(6):
                box('Chrome',side*(3.952+1.367*j),f-.093,1.476,.06,.08,2.979)
        for u in (-10.16,-6.24,6.24,10.16):
            box('Spar',u,f-2.164,3.73,.087,3.994,.216)
        box('Steel',0,f-.171,2.932,7.703,.243,.245)
        box('Black',0,f-.31,2.852,.366,.088,.103)
        box('Chrome',0,f,.016,7.691,.218,.031)
        for s in sides:
            box('Glass',s*2.881,f,1.405,1.883,.071,2.796)
            for u in (1.954,3.804):
                box('Chrome',u*s,f,1.417,.074,.101,2.793)
            box('Rail',s*2.88,f,.135,1.875,.135,.27)
            box('Navy',s*2.88,f,1.43,1.877,.081,.218)
            wall(s*1.94,f,s*3.84,f,2.96)

# Main roof. The central daylight strip is a lattice of white welded steel,
# with thin diagonal sunshades below it. Flanking bays are folded roof shells.
part = 'Roof'
for i in range(-19,19):
    x = i*6
    h, q = (20.3,24.86) if i%2==0 else (24.86,20.3)
    quad('Roof',(x,46,h+1),(x+6,46,q+1),(x+6,254,q+1),(x,254,h+1))
    if abs(x+3)>12:
        quad('Pearl',(x,60,h),(x+6,60,q),(x+6,240,q),(x,240,h))
    else:
        quad('Sky',(x,60,h+.3),(x+6,60,q+.3),(x+6,240,q+.3),(x,240,h+.3))
    box('Spar',x,150,h-.11,.42,180,.48)
    if abs(x+3)<54:
        for v in range(62,239,6):
            beam('Spar',(x,v,h-.18),(x+6,v,q-.18),.27,.34)
    for j in range(1,4):
        box('Steel',x+1.5*j,150,h+(q-h)*j/4+1.04,.08,208,.09)
for v in (62,88,106,128,150,172,194,212,238):
    for s in sides:
        box('Spar',s*34,v,19.77,44,.5,.58)
        x=s*34
        if v not in (62,88,212,238):
            box('Quartz',x,v,rise+1.5,1.56,1.56,3)
            box('Steel',x,v,rise+.19,1.6,1.6,.38)
            if 106<v<194: blocker(x,v,1.61,1.61)
            for j in sides:
                beam('Spar',(x,v,rise+3),(x+j*8.47,v,19.84),.76,.9)
                beam('Cedar',(x,v-.49,rise+3),(x+j*8.47,v-.49,19.84),.35,.12)
                box('Light',x+6.4*j,v,19.61,.61,.61,.2)
            # Four-sided lightbox anchored at the foot of each bifurcating column.
            for orient in (0,pi,pi/2,-pi/2):
                sign('postcard',x+.865*sin(orient),v-.865*cos(orient),rise+2.009,1.56,2.296,orient,str((v//22)%3))
box('Sky',0,150,24.4,23.97,175.8,.11)
for v in range(64,238,4):
    for s in sides:
        beam('Pearl',(s*12,v,20.32),(0,v,24.38),.165,.24)
        beam('Pearl',(s*12,v,20.13),(0,v,19.97),.149,.156)
        for j in range(6):
            a, b = 2*j*s, 2*(j+1)*s
            beam('Pearl',(a,v,20.12 if j%2 else 24.29-abs(a)/3),
                 (b,v,20.12 if j%2==0 else 24.29-abs(b)/3),.094,.11)
    for j in range(10):
        # A staggered lower screen reveals the truss web and lets the
        # daylight penetrate between the louvres.
        box('Pearl',0,v+j*.4,19.91,24,.052,.072)
    if v%8==0:
        for u in (-8,8):
            box('Light',u,v,19.82,.79,.104,.076)
for x in range(-12,13,3):
    box('Pearl',x,150,19.94,.1,174,.1)
for s in sides:
    box('Spar',s*12.18,150,19.64,.45,178,.58)
    box('Light',s*12.18,150,19.33,.18,178,.04)
    for x in range(18,48,6):
        for v in range(110,194,6):
            box('Light',s*x,v,19.41,.45,.45,.14)
    # The sloping fields of acoustic panels have a much finer pitch than
    # the main trusses. The metal returns catch daylight from the ridge.
    for x in range(12,48,6):
        h,q=(20.3,24.86) if x%12==0 else (24.86,20.3)
        for j in range(1,12):
            box('Rail',s*(x+.5*j),center,h+(q-h)*j/12-.052,.03,175,.036)
        for v in range(65,238,6):
            beam('Steel',(s*x,v,h-.089),(s*(x+6),v,q-.089),.071,.1)

for k in (1,-1):
    part = 'South' if k>0 else 'North'
    f = front if k>0 else back
    end = f + k*cfg['lobby']
    w = cfg['halfLobby']
    stairs = cfg['halfStairs']
    if native_only:
        # Cut out the four shafts in the assembled .blend. In the game the
        # descending flight is in the local frame of the underground scene.
        stop=end-k*4
        rect('Floor',-w,w,f,stop,-.36,0)
        for left,right in ((-w,-17.5),(-14.5,14.5),(17.5,w)):
            rect('Floor',left,right,stop,end,-.36,0)
    else:
        box('Floor',0,(f+end)*.5,-.18,w*2,cfg['lobby'],.36)
    for s in sides:
        x = s*w
        wall(x,f,x,end)
        box('Pearl',x,(f+end)/2,10,.36,cfg['lobby'],20)
        box('Basalt',x-s*.19,(f+end)/2,.24,.06,cfg['lobby'],.48)
        box('Cedar',x-s*.19,(f+end)/2,8.15,.38,cfg['lobby'],.24)
        # Upper corridor screen on both sides of the staircase.
        if native_only:
            for left,right in ((stairs+.34,14.5),(17.5,w)):
                rect('Pearl',s*left,s*right,end-.245,end+.245,0,8.7)
            rect('Pearl',s*14.5,s*17.5,end-.245,end+.245,1.26,8.7)
        else:
            box('Pearl',s*(w+stairs+.34)/2,end,4.35,w-stairs-.34,.49,8.7)
        wall(s*stairs,end,s*w,end)
        box('Cedar',s*(w+stairs)/2,end-k*.28,8.55,w-stairs,.3,.45)
        for n in range(46):
            box('Spar',s*(6.3+n*.514),end-k*.29,5.64,.083,.27,4.92)
        for i in (6.2,23.5):
            box('Tile',s*i,(f+end)/2,.006,.44,cfg['lobby'],.012)
        # Ticket office with counter, call windows and self-service terminals.
        v=f+k*11
        box('Quartz',s*27,v,1.98,5.8,12.4,3.96)
        blocker(s*27,v,5.8,12.4)
        box('Shade',s*24.03,v,2.02,.108,12.13,1.91)
        box('Basalt',s*23.87,v,1.02,.52,12.51,.139)
        sign('ticket',s*23.98,v,3.47,12.24,.75,-pi/2*s)
        for i in range(6):
            y=v+(i-2.5)*2
            box('Steel',s*23.94,y+1,2.03,.076,.081,1.93)
            box('Rail',s*23.77,y,1.19,.21,.51,.067)
            box('Black',s*23.948,y,2.69,.101,1.57,.37)
            box('LED',s*23.886,y,2.69,.013,.51,.055)
        # Built-in metro vestibules. Their aperture, not the back wall, is
        # the origin that both the city camera and the B1 camera use.
        x=s*cfg['thresholdSpan']
        v=f+k*cfg['thresholdInset']
        box('Pearl',x,v+k*4,4.65,6.76,8,3.44)
        if not native_only:
            box('Steel',x,v+k*4.13,1.47,3.04,.17,2.98)
        for t in sides:
            box('Quartz',x+t*2.44,v+k*4,1.47,1.88,8,2.94)
            box('Basalt',x+t*2.44,v+k*4,.18,1.9,8,.36)
            box('Rail',x+t*1.51,v+k*1.98,1.45,.132,4.06,2.9)
            box('Chrome',x+t*1.32,v+k*2,.96,.074,3.99,.066)
            box('Light',x+t*1.11,v+k*2,2.878,.094,4,.045)
            blocker(x+t*2.44,v+k*4,1.88,8)
        wall(x-1.52,v+k*4.09,x+1.52,v+k*4.09)
        box('Tile',x,v+2*k,2.966,3.05,4.05,.102)
        sign('metro',x,v-k*.112,3.39,6.54,.827,0 if k>0 else pi,('4' if s>0 else '3') if k>0 else ('1b' if s<0 else '2b'))
        sign('arrive',x,v-k*.11,5.04,5.92,1.02,0 if k>0 else pi)
        for j in range(-4,5):
            box('Rail',x+j*.76,v-k*.022,4.561,.027,.072,3.108)
        for t in sides:
            box('Light',x+t*1.589,v-.08*k,1.586,.047,.061,2.541)
            box('Chrome',x+t*3.227,v-.036*k,1.601,.112,.102,2.659)
            sign('notice',x+2.368*t,v-.081*k,1.722,1.045,1.368,0 if k>0 else pi)
        for d in range(4):
            box('Amber',x+(d-1.5)*.056,v-4*k,.01,.033,7.99,.017)
        # Self-service kiosks in the foreground of the glazed ticket counters.
        for j in range(3):
            u=s*(15.45+j*1.314)
            v=f+k*3.16
            box('Steel',u,v,.088,.961,.79,.176)
            box('Pearl',u,v,.604,.972,.803,.912)
            box('Navy',u,v-k*.405,.91,.947,.027,.165)
            box('Navy',u,v,1.497,.913,.576,.995)
            box('Chrome',u,v-k*.297,1.411,.804,.064,.511)
            box('Black',u,v-k*.337,1.411,.758,.043,.468)
            box('Cedar',u,v-k*.407,.68,.31,.045,.064)
            box('Rail',u,v-k*.467,1.021,.961,.312,.064)
            sign('machine',u,v-k*.457,1.415,.693,.389,0 if k>0 else pi)
            sign('kiosk',u,v-k*.352,1.847,.857,.24,0 if k>0 else pi)
            blocker(u,v,1.04,1.29,2.13)
        # Powder-coated bollards and lane dividers near the checkpoint.
        x=3.06*s
        for j in range(6):
            y=f+(5+j*1.47)*k
            beam('Chrome',(x,y,0),(x,y,1.04),.084,n=10)
            beam('Steel',(x,y,.01),(x,y,.091),.39,n=12)
            if j<5:
                box('Red',x,y+.735*k,.91,.044,1.47,.083)
        wall(x,f+k*5,x,f+k*12.35,2.55)
        for x in (1.62*s,5.12*s):
            y=f+k*8
            gate_reader(x,y,0,k)
            blocker(x,y,.47,2.72,2.6)
        box('Spar',s*9.4,f+10*k,9.65,.59,.62,19.3)
        box('Quartz',s*9.4,f+10*k,2.7,1.04,1.06,5.4)
        blocker(s*9.4,f+10*k,1.04,1.06)
    sign('platforms',0,end-k*1.6,6.2,11.3,1.13,0 if k>0 else pi)
    for s in sides:
        box('Steel',s*4.65,end-k*1.6,13.36,.074,.074,13.29)
    # Full-width stair, central baluster and two moving walks to +8.70 m.
    for d in (-1,1):
        box('Light',d*5.46,end+k*8.5,18.9,.44,19.29,.126)
        box('Light',d*8.81,f+k*13,19.08,.47,23.68,.12)
    N, length = cfg['steps'], cfg['run']
    landing = end+k*length
    for j in range(N):
        h=(j+1)*rise/N
        v=end+k*length*j/N
        box('Quartz',0,v+k*length/N*.5,h-.126,7.32,length/N,.252)
        box('Basalt',0,v+k*.046,h+.003,7.24,.027,.006)
        box('Basalt',0,v+k*.102,h+.004,7.24,.021,.008)
    for s in sides:
        wall(stairs*s,end,stairs*s,landing)
        wall(stairs*s,landing,cfg['halfWaiting']*s,landing)
        box('Pearl',s*(stairs+1.88),(end+landing)*.5,4.35,3.08,length,8.7)
        if native_only:
            for left,right in ((8.39,14.5),(17.5,47.33)):
                rect('Pearl',s*left,s*right,end,landing,0,8.7)
            rect('Pearl',s*14.5,s*17.5,end,landing,1.26,8.7)
        else:
            box('Pearl',s*27.86,(end+landing)*.5,4.35,38.94,length,8.7)
        # The triple nosing on the side panels, slim light across the pitch,
        # and the actual glass guard at the edge of the upper balcony.
        for a0,width,depth,m in ((.66,.047,.086,'Light'),(.54,.104,.148,'Cedar'),(1.73,.062,.08,'Rail')):
            x=s*6.234
            beam(m,(x,end,a0),(x,landing,rise+a0),width,depth)
        for j in range(15):
            v=end+k*(j+.5)*1.2
            box('Quartz',6.279*s,v,4.435,.091,1.192,8.62)
            box('Rail',s*6.227,v+k*.598,4.42,.043,.012,8.56)
        box('Basalt',s*6.248,(end+landing)*.5,rise+.08,.36,length,.16)
        for j in range(12):
            v=end+k*(j+.5)*1.5
            box('Glass',s*6.25,v,rise+.661,.048,1.472,1.136)
            box('Rail',s*6.25,v+.728,rise+.676,.066,.069,1.124)
        box('Cedar',s*6.25,(end+landing)*.5,rise+1.25,.095,length,.084)
        box('Tile',s*18.13,end,rise+.12,23.87,.427,.24)
        box('Glass',s*18.13,end,rise+.721,23.84,.078,1.127)
        for j in range(17):
            box('Chrome',s*(6.25+1.478*j),end,rise+.735,.077,.117,1.181)
        box('Cedar',s*18.13,end,rise+1.31,23.87,.11,.087)
        # Coloured back-lit relief between granite piers on the upper landing.
        box('Pearl',s*20.83,landing,rise+2.36,29.05,.27,4.72)
        box('Spar',s*20.83,landing,rise+4.73,29.48,.49,.326)
        box('Basalt',s*20.83,landing+k*.137,rise+.168,29.03,.157,.336)
        box('Light',s*20.83,landing+k*.211,rise+4.51,28.81,.034,.046)
        for j in range(23):
            u=s*(6.352+j*1.303)
            box('Quartz',u,landing+k*.155,rise+2.44,.033,.039,4.044)
            box('Honey',u,landing+k*.185,rise+4.02,.391,.03,.391)
            beam('Lacquer',(u,landing+k*.206,rise+4.02),(u,landing+k*.232,rise+4.02),.319,n=16)
            beam('Light',(u,landing+k*.231,rise+4.02),(u,landing+k*.236,rise+4.02),.162,n=16)
        for j in range(4):
            u=s*(10.12+j*6.96)
            sign('display',u,landing+k*.261,rise+1.74,6.246,1.876,pi if k>0 else 0,str((j+1)%3))
        sign('lobby',s*16,landing+k*.19,rise+3.18,9.16,.78,pi if k>0 else 0,'南' if k>0 else '北')
        for x in (s*3.91,s*5.95):
            beam('Rail',(x,end,.25),(x,landing,rise+.25),.29,.49)
            beam('Glass',(x,end,.676),(x,landing,rise+.676),.142,.92)
            beam('Black',(x,end,1.1),(x,landing,rise+1.1),.162,.102)
            wall(x,end,x,landing)
            beam('Light',(x,end,.154),(x,landing,rise+.154),.298,.044)
            # Radiused end of the balustrade, from comb plate to handrail.
            for a,y0,z0 in ((-k,end,0),(k,landing,rise)):
                box('Rail',x,y0+a*.23,z0+.187,.3,.46,.374)
                box('Glass',x,y0+a*.23,z0+.67,.115,.46,.87)
                box('Black',x,y0+a*.23,z0+1.1,.164,.46,.095)
                for j in range(10):
                    def nose(t):
                        return (x,y0+a*(.46+.366*sin(t)),z0+.734+.366*cos(t))
                    beam('Black',nose(pi*j/10),nose(pi*(j+1)/10),.158,.088)
                box('Steel',x,y0+a*.473,z0+.499,.23,.155,.262)
                box('LED',x,y0+a*.562,z0+.526,.122,.023,.071)
                wall(x,y0,x,y0+a*.658)
        for y0,z0,d in ((end,0,-k),(landing,rise,k)):
            box('Rail',s*cfg['track'],y0+d*.444,z0+.015,1.785,.891,.026)
            for j in range(4):
                box('Black',s*cfg['track'],y0+d*(.27+j*.15),z0+.03,1.71,.012,.007)
        for x in (s*3.58,):
            beam('Chrome',(x,end,.94),(x,landing,rise+.94),.094,n=8)
            for j in range(14):
                y=end+k*j*length/13
                h=j*rise/13
                beam('Rail',(x,y,h),(x,y,h+.96),.05,n=8)
    sign('down',0,landing+1.95*k,rise+4.12,10.1,.93,pi if k>0 else 0,'南' if k>0 else '北')
    sign('platforms',0,landing+1.79*k,rise+4.12,10.1,.93,0 if k>0 else pi)
    for s in sides:
        box('Steel',s*4.26,landing+1.95*k,16.57,.056,.056,6.95)
    # Warm downlights on the underside of the deep lintel. An additional
    # panel over each side office breaks up the white station plaster.
    for side in sides:
        for n in range(9):
            x=side*(7+n*2.77)
            box('Lacquer',x,end-k*.77,8.047,.29,.29,.149)
            box('Light',x,end-k*.77,7.952,.218,.218,.05)
        box('Spar',side*18.415,end-1.02*k,8.435,22.86,1.638,.273)
        box('Light',side*18.415,end-1.739*k,8.277,22.69,.087,.049)
        sign('display',side*10.066,end-.42*k,2.078,5.086,1.637,0 if k>0 else pi,'0' if side>0 else '1')
        sign('display',side*24.54,end-.42*k,2.078,7.516,1.637,0 if k>0 else pi,'2')

part = 'Waiting'
w = cfg['halfWaiting']
a = front+cfg['lobby']+cfg['run']
b = back-cfg['lobby']-cfg['run']
box('Floor',0,center,rise-.24,w*2,b-a,.48)
if native_only:
    box('Basalt',0,center,rise-.89,w*2,b-a,.82)
else:
    box('Basalt',0,center,1,w*2,b-a,13)
# Semi-transparent drum clock below the ridge and the main departure boards.
for v in (118,182):
    for j in sides:
        box('Rail',j*.625,v,18.86,.046,.068,2.27)
    box('Steel',0,v,16.26,2.141,.484,3.33)
    for j in sides:
        sign('clock',0,v+.312*j,16.774,1.913,1.917,pi if j>0 else 0)
        sign('time',0,v+.312*j,15.147,1.921,.885,pi if j>0 else 0)
# Broad beams of indirect daylight over each bank of seats.
for section in (1,-1):
    for d in (19,31,43):
        box('Light',section*d,center,19.241,.185,83,.093)
for s in sides:
    wall(w*s,a,w*s,b)
    box('Glass',s*w,center,14.32,.17,b-a,11.21)
    box('Tile',s*10,center,rise+.009,1,b-a,.018)
    for x in (9.35,10.65):
        box('Basalt',s*x,center,rise+.007,.11,b-a,.014)
    for i in range(166):
        v=a+.39+i*.527
        box('Inlay',s*9.304,v,rise+.016,.069,.334,.009)
        box('Brass',s*10.713,v,rise+.016,.012,.505,.008)
    box('Tile',s*32,center,rise+.009,.58,b-a,.018)
    for i in range(23):
        v=a+i*4
        box('Steel',w*s,v,14.32,.24,.14,11.22)
    for h in (rise+.21,rise+3,rise+6,rise+9):
        box('Rail',w*s,center,h,.23,b-a,.122)
    for i in range(7):
        v=114+12*i
        if i in (0,6):
            # Street-front tea shops and restaurants flank the banks of gates.
            box('Pearl',s*43.19,v,rise+2.94,9.25,11.95,5.88)
            box('Tile',s*38.49,v,rise+.283,.19,11.82,.566)
            box('Cedar',s*38.408,v,rise+4.13,.24,11.9,.28)
            for d in (-4.2,-1.4,1.4,4.2):
                box('Shade',s*38.496,v+d,rise+1.707,.15,2.61,2.3)
                box('Light',s*38.377,v+d,rise+2.765,.138,2.48,.049)
                for j in range(5):
                    box('Cedar',s*38.344,v+d+(j-2)*.513,rise+1.72,.07,.039,2.224)
            for j in range(18):
                box('Glass',s*38.45,v-5.456+j*.64,rise+6.464,.112,.621,1.226)
                box('Chrome',s*38.45,v-5.764+j*.64,rise+6.464,.102,.052,1.226)
            box('Rail',s*38.45,v,rise+7.126,.131,11.95,.086)
            for j in (-1,1):
                sign('service',s*38.259,v+2.91*j,rise+3.392,5.61,.87,-pi/2*s,str((1 if j>0 else 2)+(2 if i else 0)))
        else:
            # Through the glazing the platform sheds remain visible.
            box('Tile',s*44.053,v,rise+3.216,8.32,11.933,.48)
            box('Glass',s*40.033,v,rise+1.552,.092,11.89,3.071)
            box('Rail',s*40.01,v,rise+.164,.118,11.82,.328)
            for offset in range(-5,6):
                box('Steel',s*40.01,v+offset,rise+1.584,.148,.081,3.156)
                box('Light',s*39.882,v+offset,rise+3.027,.23,.456,.063)
                box('Chrome',s*39.928,v+offset+.093,rise+1.324,.051,.05,.676)
            for j in range(8):
                z=v-4.503+1.286*j
                box('Rail',s*37.94,z,rise+.47,2.16,.31,.94)
                box('Steel',s*37.94,z,rise+.99,2.16,.35,.104)
                box('LED',s*36.91,z,rise+1.05,.13,.28,.05)
                box('Black',s*36.855,z,rise+.5,.059,.29,.916)
                box('Black',s*37.11,z,rise+1.054,.303,.247,.042)
                box('Blue',s*37.09,z,rise+1.081,.212,.143,.015)
                box('Rail',s*37.105,z,rise+1.225,.167,.185,.287)
                box('Black',s*37.073,z,rise+1.451,.124,.292,.268)
                box('Glass',s*36.997,z,rise+1.457,.046,.264,.246)
                box('LED',s*36.967,z,rise+1.542,.027,.193,.033)
                if j<7:box('Glass',s*38.176,z+.643,rise+.701,.087,.945,.69)
            # Header channels and the recessed band above each gate bank.
            for off in (-5.76,5.76):
                box('Spar',s*39.838,v+off,rise+5.39,.407,.327,10.8)
            box('Steel',s*39.83,v,rise+5.943,.244,11.535,.14)
            box('Light',s*39.766,v,rise+3.148,.34,11.421,.089)
            for j in range(-4,5):
                beam('Lacquer',(s*39.831,v+.91*j,rise+6.207),(s*39.647,v+.91*j,rise+6.207),.268,n=12)
                beam('Rail',(s*39.64,v+.91*j,rise+6.207),(s*39.615,v+.91*j,rise+6.207),.205,n=12)
            number=str(6-i)+('A' if s<0 else 'B')
            sign('gate',s*39.794,v+3.085*s,rise+4.543,5.621,2.569,-pi/2*s,number)
            sign('display',s*39.794,v-2.895*s,rise+4.543,6.16,2.569,-pi/2*s,str(i%3))
            for j in sides:
                box('Steel',s*39.876,v+5.351*j,rise+8.206,.085,.086,4.856)
        blocker(s*42.33,v,11.84,11.98)
        for x in (14.3,20.25,26.2):
            for j in range(5):
                y=v-3.94+j*1.98
                for r in sides:
                    benches.append([s*x,y+r*.31,r])
                blocker(s*x,y,3.52,1.27,rise+1.58)
    # Paired departure displays hung from the central roof lattice.
    for v in (126,174):
        x=6.71*s
        for p in sides:
            box('Rail',x+p*2.83,v,17.17,.068,.068,5.34)
        sign('departures',x,v,rise+4.85,7.64,2.92,0)
        sign('departures',x,v+.165,rise+4.85,7.64,2.92,pi,'back')
    # Central lane stainless steel information islands with backlit caps.
    x=s*5.65
    for v in (133,167):
        box('Basalt',x,v,rise+.48,3.62,1.42,.96)
        box('Quartz',x,v,rise+.61,3.73,1.47,.81)
        box('Cedar',x,v,rise+1.06,3.94,1.65,.101)
        box('Steel',x,v,rise+1.95,1.58,.56,2.02)
        sign('info',x,v-.312,rise+2.19,2.72,.75)
        sign('info',x,v+.312,rise+2.19,2.72,.75,pi)
        blocker(x,v,3.94,1.66,rise+3.08)
    for v in (106,194):
        box('Glass',s*41.5,v,rise+5.61,12.94,.19,11.22)
        box('Shade',s*41.5,v,rise+1.51,12.94,.32,3.02)
        for x in range(36,49,2):
            box('Steel',s*x,v,14.31,.124,.26,11.24)
    for v in (133,167):
        x=s*5.65
        for j in sides:
            box('Chrome',x+j*1.707,v,rise+.082,.125,1.623,.164)
            box('Light',x,v+j*.767,rise+.941,3.715,.036,.021)
            box('Black',x+j*1.27,v,rise+1.135,.449,.273,.049)
            box('Steel',x+j*1.27,v,rise+1.277,.051,.075,.274)
            box('Black',x+j*1.27,v,rise+1.47,.51,.066,.322)
    for v in (110,190):
        # Backlit longitudinal wayfinding below the high gable.
        u=s*21.16
        for q in sides:
            box('Rail',u+q*5.32,v,rise+8.21,.076,.081,5.18)
        sign('banks',u,v,rise+5.367,12.494,.911,0,'A' if s<0 else 'B')
        sign('banks',u,v+.168,rise+5.367,12.494,.911,pi,'A' if s<0 else 'B')
# Portrait cultural lightboxes occupy the centre of the hall high above
# the through route. Keep the avenue under them clear for passengers.
for d in sides:
    sign('postcard',0,150+.419*d,rise+6.52,3.125,5.725,pi if d>0 else 0,'1' if d>0 else '0')
    box('Rail',1.29*d,150,18.666,.081,.115,2.44)
box('Lacquer',0,150,rise+6.52,3.246,.752,5.866)
# The instanced carrier's origin is the centre of the walking surface. Both
# repeated tread positions and the player's support plane share a single phase.
if not globals().get('bake_only'):
    part='Tread'
    pitch=cfg['run']/cfg['steps']
    box('Steel',0,0,-.096,1.815,pitch-.004,.192)
    for n in range(-60,61):
        box('Rail',n*.0148,0,-.0005,.0084,pitch-.032,.005)
    for s in sides:
        box('Amber',s*.89,0,.002,.031,pitch-.007,.005)
    box('Amber',0,-pitch/2+.014,.002,1.809,.021,.006)
# Contoured five-seat perforated metal banks, instanced on both sides of the aisle.
part = 'Bench'
for s in sides:
    for v in (-.21,.15):
        beam('Chrome',(s*1.14,v,.03),(s*1.14,0,.33),.055,.063)
        box('Steel',s*1.14,v,.027,.13,.15,.054)
box('Steel',0,0,.31,3.09,.08,.1)
for j in range(-2,3):
    x=j*.675
    profile=[(-.278,.409),(-.256,.459),(-.192,.469),(.081,.436),(.152,.449),(.21,.51),(.238,.669),(.309,.948),(.29,.981)]
    for (v0,h0),(v1,h1) in zip(profile,profile[1:]):
        beam('Leather',(x,v0,h0),(x,v1,h1),.596,.041)
        for s in sides:
            beam('Rail',(x+s*.307,v0,h0),(x+s*.307,v1,h1),.027,.055)
    for s in sides:
        box('Rail',x+s*.192,0,.372,.034,.332,.09)
for j in range(6):
    x=(j-2.5)*.675
    beam('Chrome',(x,.08,.375),(x,-.128,.644),.046,n=8)
    beam('Chrome',(x,-.13,.644),(x,.24,.682),.047,n=8)
    box('Black',x,.019,.683,.072,.334,.035)

# Arrivals is a true intermediate storey between city and metro levels.
# The ticket hall flights and the second pair up to the vestibule use
# the same treads as all other branches. The corridors meet at x=30/66.
for s in sides:
    part = 'B1South' if s>0 else 'B1North'
    base=12
    x=48*s
    v=-32
    box('Floor',x,v,11.89,36,40,.22)
    box('Black',x,v,16.75,36,40,.152)
    for j in range(144):
        box('Quartz',s*(30.125+j*.25),v,16.553,.146,40,.226)
    for j in range(9):
        y=s*(32+4*j)
        box('Steel',y,v,16.386,.48,40,.07)
        for n in range(20):
            box('Light',y,-13-2*n,16.339,.32,1.947,.039)
    for d in sides:
        box('Pearl',x,v+20*d,14.36,36,.13,4.72)
        box('Basalt',x,v+19.935*d,12.21,36,.085,.42)
        for j in range(4):
            y=s*(39+j*6)
            if d>0:
                food_stall(y,v+18,base,j)
            else:
                box('Shade',y,v-19.91,13.62,5.92,.052,3.24)
                box('Rail',y-2.963,v-18.82,13.618,.106,1.978,3.236)
                box('Tile',y,v-18.92,15.085,6,2.125,.935)
                for m in range(5):
                    gate_reader(y+1.174*(m-2),v-18.989,12,-1)
                    box('Light',y+1.174*(m-2),v-19.04,14.583,.071,1.735,.033)
                for m in range(4):
                    box('Glass',y+1.174*(m-1.5),v-18.32,12.66,.883,.084,.739)
                sign('arrivalGate',y,v-17.772,15.043,5.89,.686,pi,str(j+1))
        for i in (39,55):
            y=s*i
            box('Quartz',y,v+d*10,14.36,1.18,1.18,4.72)
            box('Tile',y,v+d*10,12.21,1.207,1.207,.42)
            for h in (14.8,16.17):
                box('Rail',y,v+d*10,h,1.23,1.23,.09)
            for face in sides:
                sign('postcard',y+face*.623,v+d*10,13.641,1.074,1.987,face*pi/2,str((i//4+(d+1))%3))
        box('Tile',x,v+6*d,12.004,36,.48,.008)
    # Directional floor graphics applied after load, including bilingual arrows.
    for y,lanes in ((30,(24.5,39.5)),(66,(16,48))):
        intervals=[12,lanes[0]-1.5,lanes[0]+1.5,lanes[1]-1.5,lanes[1]+1.5,52]
        for a,b in zip(intervals[::2],intervals[1::2]):
            box('Pearl',y*s,-.5*(b+a),14.36,.14,b-a,4.72)
            box('Tile',y*s,-.5*(b+a),12.21,.19,b-a,.42)
        for lane in lanes:
            box('Quartz',y*s,-lane,15.78,.3,3,1.88)
            num=(('4' if s>0 else '2a') if lane<32 else ('3' if s>0 else '1a'))
            towards=1 if (y==30)==(s>0) else -1
            entry='metro' if y==30 else 'up'
            sign(entry,y*s+towards*.21,-lane,14.61,5.65,.788,towards*pi/2,num)
            for side in sides:
                box('Tile',y*s+towards*.094,-lane+side*1.675,13.44,.178,.314,2.88)
                box('Light',y*s+towards*.188,-lane+side*1.791,13.43,.041,.046,2.745)
        sign('display',y*s+towards*.14,v,13.975,7.46,1.915,towards*pi/2,'0' if s>0 else '1')
    for d in sides:
        for j in (42,54):
            sign('way' if d==s else 'subway',j*s+d*.095,-32,15.34,9.46,.934,d*pi/2,'南' if s>0 else '北')
            for off in sides:
                box('Rail',j*s,-32+off*3.56,16.15,.068,.068,.92)
        for j in range(18):
            u=s*(31+2*j)
            box('Tile',u,v+2.41*d,12.009,1.99,.111,.018)
            for a in (-.12,0,.12):
                box('Inlay',u,v+(4.112+a)*d,12.012,1.99,.046,.022)


def export_geometry():
    # metre UVs. Orient long runs along their dominant in-plane axes.
    for (section,key),points in vertices.items():
        name=section+'_'+key
        mesh=bpy.data.meshes.new(name)
        mesh.from_pydata(points,[],faces[section,key])
        mesh.update()
        mesh.materials.append(rail[key])
        uv=mesh.uv_layers.new(name='UVMap').data
        for face in mesh.polygons:
            a,b,c=map(abs,face.normal)
            i,j=(0,1) if c>=max(a,b) else ((1,2) if a>b else (0,2))
            for index in face.loop_indices:
                p=points[mesh.loops[index].vertex_index]
                uv[index].uv=(p[i],p[j])
        obj=bpy.data.objects.new(name,mesh)
        bpy.context.collection.objects.link(obj)
    if native_only:
        return
    if not globals().get('bake_only') or globals().get('atlas_only'):
        global charts
        charts=run_path(str(root/'scripts/blender/railway_uv.py'))['assign_uv'](list(bpy.context.scene.objects))
    if globals().get('bake_only'):return
    out=root/'public/models/suzhou-station.glb'
    bpy.ops.export_scene.gltf(filepath=str(out),export_format='GLB',export_yup=True,export_animations=False,export_cameras=False)
    print('Suzhou Station',out.stat().st_size,'bytes',len(collisions),'colliders',len(benches),'benches',len(signs),'displays')
    info = dict(walls=collisions,benches=[[round(u,4),round(v,4),s] for u,v,s in benches],signs=signs)
    (root/'src/world/railway-parts.json').write_text(json.dumps(info,ensure_ascii=False,separators=(',',':'))+'\n')


if native_only:
    run_path(str(root/'scripts/blender/station_connections.py'))['connect'](globals())
export_geometry()
