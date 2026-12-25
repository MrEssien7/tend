# python hand.py finger|stick out.png [--w 1440 --h 1800 --s 30]
# What you feel the soil with: a finger, in to its first joint, and a wooden stick for pots that must dry right out.
# Drawn at the size it would be beside the pots (a pot 1.0 across is about 14.5 cm, so 1 cm is 0.069).
import argparse, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lib import *
ap=argparse.ArgumentParser(); ap.add_argument('what'); ap.add_argument('out'); ap.add_argument('--w',type=int,default=1440); ap.add_argument('--h',type=int,default=1800); ap.add_argument('--s',type=int,default=30); ap.add_argument('--border',default=''); a=ap.parse_args()
CM=0.069; SOIL=0.735; reset()
# Both stand to the left of the stem and lean that way, clear of the button on the right of the card.
def finger(x=-0.40,y=-0.075):
    # half width and half depth along the finger, in cm from the tip: pad, first joint at 2.5, second at 5
    S=[0,.06,.18,.4,.75,1.2,1.8,2.35,2.6,3.1,3.9,4.6,5.0,5.5,6.3,7.4,8.6]
    W=[.0,.24,.42,.58,.70,.765,.79,.825,.825,.785,.80,.87,.915,.88,.86,.91,.98]
    D=[.0,.20,.36,.50,.60,.66,.685,.715,.715,.68,.70,.77,.81,.77,.75,.80,.86]
    n,m=260,96; s=np.concatenate([np.linspace(0,.5,40)**1.5/.5**.5,np.linspace(.51,8.6,n-40)]); w,d=pchip(S,W,s),pchip(S,D,s)
    # it leans a little and bends at each joint, as a finger does when it presses
    lean=-np.radians(4+4*(1/(1+np.exp(-(s-2.5)*4)))+6*(1/(1+np.exp(-(s-5.0)*3))))
    ds=np.gradient(s); cx,cz=np.cumsum(np.sin(lean)*ds),np.cumsum(np.cos(lean)*ds); i0=np.argmin(abs(s-2.5)); cx,cz=cx-cx[i0],cz-cz[i0]
    rng=np.random.default_rng(2); V=[];F=[];UV=[]
    for i in range(n):
        for k in range(m):
            f=TAU*k/m; ux,uy=math.cos(f),math.sin(f); front=max(0,-uy)   # -y looks at us: the back of the finger
            r=1.0
            for c,dep in ((2.28,.020),(2.5,.034),(2.72,.020),(4.62,.026),(4.86,.040),(5.12,.040),(5.38,.026)): r-=dep*math.exp(-((s[i]-c-.05*ux*ux)/.055)**2)*front**1.3
            r+=.020*math.exp(-((s[i]-2.39)/.09)**2)*front+.03*math.exp(-((s[i]-4.99)/.30)**2)*front
            px,py=w[i]*r*np.sign(ux)*abs(ux)**.92,d[i]*r*np.sign(uy)*abs(uy)**.92
            t=np.array([math.cos(lean[i]),0,-math.sin(lean[i])]); V.append((x+CM*(cx[i]+px*t[0]),y+CM*py,SOIL+CM*(cz[i]+px*t[2])))
    for i in range(n-1):
        for k in range(m): a_,b_=i*m+k,i*m+(k+1)%m; F.append((a_,a_+m,b_+m,b_))
    sk,nt,b=principled('skin',rough=.52,spec=.35,sss=.10,sss_color=(1.0,.35,.2)); noisy(nt,b,'#9c6540','#b67a52',scale=5.5,detail=4,lo=.3,hi=.7,bump=.10,bump_scale=95)
    add_mesh('finger',V,F,None,sk)
    # the nail: a patch of the same surface, lifted a hair, rounded at both ends
    g,h=44,30; NV=[];NF=[]
    for j in range(h+1):
        v=j/h; 
        for i in range(g+1):
            u=-1+2*i/g; lo=.16+.20*u*u; hi=1.38-.26*u*u; q=lo+(hi-lo)*v; ww,dd=np.interp(q,s,w),np.interp(q,s,d); f=-math.pi/2+u*.92; le=np.interp(q,s,lean)
            edge=min(1,6*min(v,1-v,(1-abs(u))/2+.0)); lift=.012+.030*edge
            px,py=(ww+lift*.6)*math.cos(f),(dd+lift)*math.sin(f); NV.append((x+CM*(np.interp(q,s,cx)+px*math.cos(le)),y+CM*py,SOIL+CM*(np.interp(q,s,cz)-px*math.sin(le))))
    for j in range(h):
        for i in range(g): a_=j*(g+1)+i; NF.append((a_,a_+1,a_+g+2,a_+g+1))
    nm=principled('nail','#cf9d80',rough=.28,coat=.35,coat_rough=.2,sss=.05,sss_color=(1,.5,.4))[0]; add_mesh('nail',NV,NF,None,nm)
def stick(x=-0.40,y=-0.06):
    m,nt,b=principled('wood',rough=.7,spec=.25); N,L=nt.nodes,nt.links
    tc=N.new('ShaderNodeTexCoord'); mp=N.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value=(60,60,2.2); nz=N.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value=1.6; nz.inputs['Detail'].default_value=5
    r=N.new('ShaderNodeValToRGB'); r.color_ramp.elements[0].position,r.color_ramp.elements[1].position=.30,.70; r.color_ramp.elements[0].color,r.color_ramp.elements[1].color=(*lin('#b98a55'),1),(*lin('#dcb884'),1)
    L.new(tc.outputs['Object'],mp.inputs[0]); L.new(mp.outputs[0],nz.inputs['Vector']); L.new(nz.outputs[0],r.inputs[0]); L.new(r.outputs[0],b.inputs['Base Color'])
    P=[np.array([x+.02-.10*t,y,.10+2.0*t]) for t in np.linspace(0,1,12)]
    tube('stick',P,[.012]+list(np.linspace(.015,.026,10))+[.026],m)
{'finger':finger,'stick':stick}[a.what]()
# the same window behind the plant that lights the cut-open pots
world(strength=0.50, top=(0.93,0.97,1.0), bottom=(0.70,0.68,0.64)); area('sky',(0.8,5.0,4.2),(0,0,1.0),5.5,820,(0.93,0.97,1.0)); area('sun',(-3.4,3.0,5.2),(0,0,1.0),1.6,420,(1.0,0.94,0.84)); area('room',(2.4,-5.4,3.0),(0,0,0.9),4.5,120,(1.0,0.97,0.93)); area('key',(-3.4,-3.2,4.4),(-.4,0,.8),1.3,190,(1.0,0.97,0.92))
camera((0,0,1.05),dist=9.4,elev=8,w=a.w,h=a.h,lens=85)
if a.border:
    x0,x1,y0,y1=map(float,a.border.split(',')); r_=bpy.context.scene.render; r_.use_border=True; r_.use_crop_to_border=True; r_.border_min_x,r_.border_max_x,r_.border_min_y,r_.border_max_y=x0,x1,1-y1,1-y0
render(a.out,samples=a.s)
