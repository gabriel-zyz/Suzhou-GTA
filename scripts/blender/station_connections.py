"""Assemble the playable transitions in the cutaway .blend, in metres.

The runtime renders the landings twice, once on each side of the threshold.
Here the landings are shared. The B2 model ends at the common footbridge
between the stair banks. The rest of the metro is built in src/metro/hall.ts.
"""
def connect(src):
    box, beam, rect = (src[k] for k in ('box', 'beam', 'rect'))
    cfg, sides = src['cfg'], src['sides']
    # Two centred glass entrance leaves, slid apart as on approach.
    for k in sides:
        src['part'] = 'LeafR' if k>0 else 'LeafL'
        v=cfg['front']-.172
        def piece(m, x, h, w, height, depth):
            box(m, x, v, h, w, depth, height)
        piece('Glass',0,1.425,1.87,2.72,.039)
        for s in sides:
            piece('Rail',s*.944,1.412,.046,2.76,.076)
            piece('Rail',0,1.43+s*.142,1.92,.012,.045)
        piece('Black',-k*.964,1.413,.016,2.756,.086)
        piece('Rail',0,.106,1.926,.212,.081)
        piece('Rail',0,2.716,1.932,.16,.082)
        piece('Navy',0,1.43,1.921,.221,.046)

    def descent(u,start,h,k,lower):
        if lower:
            # Landing is already included in the vestibule slab upstairs.
            box('Floor',u,start-2*k,h-.08,3,4,.16)
            box('Black',u,start-2*k,h+2.92,3,4,.14)
            for s in sides:
                box('Pearl',u+1.5*s,start-2*k,h+1.45,.11,4,2.9)
                box('Chrome',u+1.32*s,start-2*k,h+.95,.065,4,.065)
                box('Light',u+s,start-2*k,h+2.79,.09,4,.04)
        for i in range(36):
            y=start+k*i/3
            top=h-i/6
            box('Floor',u,y+k/6,top-.104,2.999,.33333,.208)
            for offset in (.042,.08):
                box('Amber' if i in (0,17,35) else 'Black',u,y+k*(1/3-offset),top+.002,2.96,.018,.004)
        def run(m,x,z,d,t,n=4):
            beam(m,(x,start,h+z),(x,start+k*12,h-6+z),d,t,n)
        run('Pearl',u,2.95,3.08,.16)
        for s in sides:
            run('Quartz',u+1.5*s,1.31,.11,3.68)
            run('Basalt',u+1.44*s,.212,.044,.19)
            run('Chrome',u+1.315*s,.95,.062,.062,12)
            run('Light',u+1.15*s,2.825,.077,.045)
            for j in range(1,13):
                box('Rail',u+1.39*s,start+k*(j-.22),h+.98-.5*j,.174,.06,.047)
                box('Rail',u+1.439*s,start+k*(j-.22),h+1.542-.5*j,.012,.022,2.92)
        assert abs((start+k*12)-(150-k*(2 if lower else 54)))<.0001
    for k in sides:
        src['part']='LinkSouth' if k>0 else 'LinkNorth'
        street=(cfg['front'] if k>0 else cfg['back'])+k*(cfg['thresholdInset']+4)
        for s in sides:
            descent(cfg['thresholdSpan']*s,street,0,k,False)
            descent(7.5*s,150-14*k,-6,k,True)

    src['part']='B2'
    box('Floor',0,150,-12.105,30,4,.21)
    box('Steel',0,150,-8.396,30,4,.19)
    for i in range(24):
        box('Quartz',0,148.085+.166*i,-8.59,30,.088,.179)
    for k in sides:
        v=150-2*k
        for l,r in [(-15,-9),(-6,6),(9,15)]:
            rect('Pearl',l,r,v-.051,v+.051,-12,-8.47)
            rect('Tile',l,r,v-.08,v+.08,-12,-11.74)
        for u in (-7.5,7.5):
            box('Quartz',u,v,-8.955,3,.17,.89)
            for d in sides:
                box('Light',u+1.72*d,v+.124*k,-10.52,.06,.055,2.82)
        for j in range(15):
            box('Light',2*j-14,150+k*1.47,-8.738,1.948,.38,.08)
        # End of the model at the B2 interchange passage.
        for j in range(3):
            box('Inlay',0,150+(j*.066+.69)*k,-11.994,30,.035,.011)
    # Small strip of plaza for the architectural views. The full square, pier
    # and navigable canal belong to the outdoor city renderer.
    src['part']='Plaza'
    rect('Quartz',-72,72,-44,cfg['front'],-.26,-.008)
    # The game boundary is the north facade. Continue the paving under its
    # projecting canopy in the standalone model so the sill has a full reveal.
    rect('Quartz',-72,72,cfg['back'],cfg['back']+24,-.26,-.008)
    for k in sides:
        for i in range(5):
            box('Tile',k*(12+i*12),9,-.004,.45,106,.008)
        for j in range(9):
            box('Tile',k*36,-42+j*12,-.0072,72,.42,.008)
