# python soil.py wet|dry out.png   a close-up of soil, for the two answers
import os, sys; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *
import bmesh, random, numpy as np
wet=sys.argv[1]=='wet'; out=sys.argv[2]; reset(); R=random.Random(5)
def mat(name,a,b,rough,spec):
    m,nt,bs=principled(name,rough=rough,spec=spec); noisy(nt,bs,a,b,scale=16,bump=0.9,bump_scale=70); return m
if wet: mats=[mat('s1','#33231a','#453022',0.6,0.35),mat('s2','#2b1d14','#3c291c',0.55,0.4),mat('s3','#3d2a1d','#523a29',0.62,0.3)]
else: mats=[mat('s1','#8f7052','#a78865',0.95,0.12),mat('s2','#806347','#987853',0.95,0.12),mat('s3','#9f8060','#b5966f',0.95,0.12)]
perl=principled('perl','#ece6d8' if not wet else '#cfc6b2',rough=0.8)[0]
n=120; rng=np.random.default_rng(3); h=value_noise(n,n,7,7,rng,4)*0.10; V=[];F=[]
for j in range(n):
    for i in range(n): V.append((-3+6*i/(n-1),-3+6*j/(n-1),h[j][i]))
for j in range(n-1):
    for i in range(n-1): a=j*n+i; F.append((a,a+1,a+n+1,a+n))
add_mesh('bed',V,F,None,mats[1])
protos=[]
for k in range(7):
    bm=bmesh.new(); bmesh.ops.create_icosphere(bm,subdivisions=3,radius=1)
    for v in bm.verts:
        c=v.co; f=1+0.24*math.sin(2.6*c.x+k)+0.2*math.sin(4.1*c.y+2*k)+0.14*math.sin(6.7*c.z+k*3)+0.09*math.sin(13*c.x+9*c.y+k)+0.07*math.sin(17*c.z-11*c.y+k*2)+R.uniform(-.035,.035); v.co=c*f
    me=bpy.data.meshes.new(f'l{k}'); bm.to_mesh(me); bm.free(); me.polygons.foreach_set('use_smooth',[True]*len(me.polygons)); me.materials.append(mats[0]); protos.append(me)
def put(x,y,s,m):
    me=protos[R.randrange(7)]; o=bpy.data.objects.new('lump',me); bpy.context.collection.objects.link(o); o.material_slots[0].link='OBJECT'; o.material_slots[0].material=m
    o.location=(x,y,0.05+s*R.uniform(.0,.5)); o.scale=(s,s*R.uniform(.7,1.2),s*R.uniform(.5,.9)); o.rotation_euler=(R.uniform(0,3),R.uniform(0,3),R.uniform(0,6))
for _ in range(9000): put(R.uniform(-1.6,1.6),R.uniform(-1.3,1.4),R.choice([.012,.015,.02,.02,.026,.03,.035,.045,.06]+([.085] if wet else [])),R.choice(mats))
fib=principled('fib','#6b4d33' if not wet else '#3b2719',rough=0.9)[0]
for i in range(170):
    x,y,a,L=R.uniform(-1.4,1.4),R.uniform(-1.1,1.2),R.uniform(0,6.28),R.uniform(.08,.3); d=np.array([math.cos(a),math.sin(a),0]); p=np.array([x,y,.075]); q=np.array([-d[1],d[0],0])*R.uniform(-.06,.06)
    tube(f'fib{i}',bez(p,p+d*L*.3+q+[0,0,.03],p+d*L*.7+q,p+d*L,8),R.uniform(.002,.0055),fib,res=4)
for _ in range(46): put(R.uniform(-1.6,1.6),R.uniform(-1.4,1.6),R.uniform(.018,.034),perl)
world(strength=0.55,top=(0.95,0.97,1),bottom=(.6,.55,.5)); area('k',(-2.4,2.2,2.6),(0,0,0),1.4,150 if not wet else 210,(1,.96,.9)); area('f',(2.5,-2.5,2.5),(0,0,0),3,35,(.95,.97,1))
camera((0,0.05,0.05),dist=5.2,elev=52,w=680,h=340,lens=85); render(out,samples=40,transparent=False,exposure=0.62 if not wet else 0.75)
