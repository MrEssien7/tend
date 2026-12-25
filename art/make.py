import os, sys, time, argparse
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from species import *
ap=argparse.ArgumentParser()
ap.add_argument('plant'); ap.add_argument('out'); ap.add_argument('--light',default='studio'); ap.add_argument('--layer',default='all')
ap.add_argument('--w',type=int,default=480); ap.add_argument('--h',type=int,default=600); ap.add_argument('--s',type=int,default=40)
ap.add_argument('--shadow',action='store_true'); ap.add_argument('--elev',type=float,default=8); ap.add_argument('--dist',type=float,default=9.4); ap.add_argument('--tz',type=float,default=1.05)
ap.add_argument('--border',default=''); ap.add_argument('--pct',type=int,default=100); ap.add_argument('--exp',type=float,default=0.0); ap.add_argument('--view',default='Khronos PBR Neutral'); ap.add_argument('--look',default=None)
a=ap.parse_args()
t=time.time(); reset()
POTS={
 'anthurium':dict(kind='glaze',R=0.50,H=0.82,taper=0.80,color='#d9d5ca',color2='#e4e0d6',rim=False),
 'pothos':dict(kind='terracotta',R=0.50,H=0.92),
 'spider':dict(kind='glaze',R=0.50,H=0.86,taper=0.82,color='#7b9cab',color2='#8aaab7',rim=False),
 'snake':dict(kind='stone',R=0.48,H=0.80,taper=0.86,color='#474b48',color2='#565a56',rim=False),
 'ficus':dict(kind='glaze',R=0.50,H=0.84,taper=0.84,color='#e8e5dc',color2='#f0ede5',rim=False),
 'aloe':dict(kind='terracotta',R=0.56,H=0.62,taper=0.74,color='#c27a54',color2='#cf8e69'),
 'cactus':dict(kind='stone',R=0.47,H=0.62,taper=0.90,color='#c9c1b4',color2='#d8d1c5',rim=False),
 'young':dict(kind='glaze',R=0.50,H=0.82,taper=0.80,color='#d9d5ca',color2='#e4e0d6',rim=False),
 'trad':dict(kind='glaze',R=0.44,H=0.80,taper=0.94,color='#e0ad45',color2='#e6b857',rim=False),
 'leafy':dict(kind='glaze',R=0.50,H=0.82,taper=0.82,color='#a9b79c',color2='#b6c3aa',rim=False),
}
if a.plant=='jar': jar_cutting()
elif a.plant=='empty': pot(**POTS['pothos'])
elif a.plant.startswith('cut'):
    moist='moist' in a.plant; sp=a.plant.split('_')[1] if '_' in a.plant else 'anthurium'
    CUT={'anthurium':(0.50,0.82,0.80,'#d9d5ca','#e4e0d6'),'pothos':(0.50,0.92,0.74,'#c27a54','#cf8e69'),'spider':(0.50,0.86,0.82,'#7b9cab','#8aaab7'),'snake':(0.48,0.80,0.86,'#474b48','#565a56'),'trad':(0.44,0.80,0.94,'#e0ad45','#e6b857'),'ficus':(0.50,0.84,0.84,'#e8e5dc','#f0ede5'),'aloe':(0.56,0.62,0.74,'#c27a54','#cf8e69'),'cactus':(0.47,0.62,0.90,'#c9c1b4','#d8d1c5'),'young':(0.50,0.82,0.80,'#d9d5ca','#e4e0d6'),'leafy':(0.50,0.82,0.82,'#a9b79c','#b6c3aa')}
    R_,H_,T_,c1,c2=CUT[sp]; z,r=cut_pot(R_,H_,T_,c1,c2,moist=moist,inch=0.62 if sp in ('snake','aloe','cactus') and a.border else 0.17)  # these want the whole pot dry
    before=set(bpy.data.objects); {'anthurium':anthurium,'pothos':pothos,'spider':spider,'snake':snake,'trad':trad,'ficus':ficus,'aloe':aloe,'cactus':cactus,'young':lambda z,r:anthurium(z,r,leaves=7,flowers=1,scale=0.74,seed=5),'leafy':lambda z,r:anthurium(z,r,leaves=10,flowers=0,scale=0.84,seed=23,yaw=0.55)}[sp](z,r)
    if sp=='anthurium':
        for i in (4,7,9,12): # low leaves would hide the soil
            for o in list(bpy.data.objects):
                if o.name.split('.')[0] in (f'leaf{i}',f'pet{i}'): bpy.data.objects.remove(o)
    else: # whatever hangs in front of the cut would hide the soil
        from mathutils import Vector
        bpy.context.view_layer.update()
        import re as _re
        def low(o): # points of it that hang below the rim, in front of the cut
            mw=o.matrix_world; pts=[mw@v.co for v in o.data.vertices] if o.type=='MESH' else [mw@Vector(p.co[:3]) for s_ in o.data.splines for p in s_.points]
            return [p for p in pts if p.z<H_-0.13]
        new=[o for o in bpy.data.objects if o not in before]; dead=set()
        for o in new:
            L=low(o)
            if any(abs(p.x)<R_*0.98 and p.y<0.04 for p in L): dead.add(o)
        for o in list(dead): # a stem that goes takes its leaves with it
            n=o.name.split('.')[0]
            for st,lf in (('ts',('tl',)),('vine',('pl','pp'))):
                if n.startswith(st): dead|={q for q in new if any(q.name.startswith(f'{x}{n[len(st):]}_') for x in lf)}
        print('cut away',sorted({o.name.split('.')[0] for o in dead})[:60])
        for o in dead: bpy.data.objects.remove(o)
else:
    z,r=pot(**POTS[a.plant])
    {'ficus':ficus,'aloe':aloe,'cactus':cactus,'young':lambda z,r:anthurium(z,r,leaves=7,flowers=1,scale=0.74,seed=5),'leafy':lambda z,r:anthurium(z,r,leaves=10,flowers=0,scale=0.84,seed=23,yaw=0.55),'anthurium':anthurium,'pothos':pothos,'spider':spider,'snake':snake,'trad':trad}[a.plant](z,r)
if a.light=='studio': studio()
elif a.light=='day':      # the window is behind the plant; the room gives a soft fill
    world(strength=0.50, top=(0.93,0.97,1.0), bottom=(0.70,0.68,0.64))
    area('sky',(0.8,5.0,4.2),(0,0,1.0),5.5,820,(0.93,0.97,1.0))
    area('sun',(-3.4,3.0,5.2),(0,0,1.0),1.6,420,(1.0,0.94,0.84))
    area('room',(2.4,-5.4,3.0),(0,0,0.9),4.5,190,(1.0,0.97,0.93))
elif a.light=='dusk':     # pink sky behind, a lamp on in the room
    world(strength=0.30, top=(0.86,0.80,0.95), bottom=(0.80,0.66,0.62))
    area('sky',(-0.6,5.0,3.6),(0,0,1.1),5.5,560,(1.0,0.76,0.70))
    area('rimL',(-3.8,2.4,3.0),(0,0,1.1),2.0,230,(0.98,0.62,0.52))
    area('lamp',(3.4,-3.9,3.6),(0,0,0.9),1.7,330,(1.0,0.84,0.66))
    area('room',(-2.8,-5.0,1.8),(0,0,0.9),4.0,85,(0.86,0.84,1.0))
elif a.light=='night':
    world(strength=0.16, top=(0.55,0.66,0.95), bottom=(0.45,0.42,0.50))
    area('sky',(0,5.0,3.6),(0,0,1.1),5.0,150,(0.55,0.68,1.0))
    area('lamp',(3.2,-3.9,3.9),(0,0,0.9),1.5,470,(1.0,0.82,0.60))
    area('room',(-3.2,-4.6,1.6),(0,0,0.9),3.0,60,(0.80,0.80,1.0))
if a.shadow: catcher()
potty=lambda o:o.name.split('.')[0] in('pot','soil','handle','jar','lip','water') or (o.name[0]=='c' and o.name[1:].split('.')[0].isdigit())
for o in bpy.data.objects:
    if o.type not in('MESH','CURVE'): continue
    p=potty(o)
    if a.layer=='leaves':
        if p: o.is_holdout=True
        if o.name=='floor': o.hide_render=True
    if a.layer=='pot' and not p and o.name!='floor': o.visible_camera=False
camera((0,0,a.tz),dist=a.dist,elev=a.elev,w=a.w,h=a.h,lens=85)
sc=bpy.context.scene
if a.border:
    x0,x1,y0,y1=map(float,a.border.split(',')); r_=sc.render; r_.use_border=True; r_.use_crop_to_border=True
    r_.border_min_x,r_.border_max_x,r_.border_min_y,r_.border_max_y=x0,x1,1-y1,1-y0
sc.render.resolution_percentage=a.pct
b=round(time.time()-t,1); t=time.time(); render(a.out,samples=a.s,exposure=a.exp,view=a.view,look=a.look); print(a.plant,a.light,a.layer,'built',b,'render',round(time.time()-t,1))
