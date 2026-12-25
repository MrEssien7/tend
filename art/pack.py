# python3 pack.py <folder of renders> ../src/plants
# Finished renders -> the app's pictures: trimmed, in three sizes, plus one file saying where each one stands.
# Units: every render is a 480 wide frame with the floor at 470, so x is measured from the middle and y from the floor.
import cv2, json, os, sys
import numpy as np
A, D = sys.argv[1], sys.argv[2]; os.makedirs(D, exist_ok=True)
KINDS=['pothos','spider','snake','trad','anthurium','ficus','aloe','cactus','leafy']; sizes={}
def trim(im):
    ys,xs=np.where(im[...,3]>10); H,W=im.shape[:2]; return max(0,xs.min()-2),min(W,xs.max()+3),max(0,ys.min()-2),min(H,ys.max()+3)
def save(name,im,q): cv2.imwrite(f'{D}/{name}.webp',im,[cv2.IMWRITE_WEBP_QUALITY,q]); return os.path.getsize(f'{D}/{name}.webp')//1024
def small(im,k): # shrink with colour weighted by alpha, or the edges go dark
    a=im[...,3:].astype(np.float32)/255; p=np.dstack([im[...,:3].astype(np.float32)*a,a]); p=cv2.resize(p,None,fx=k,fy=k,interpolation=cv2.INTER_AREA); c=np.divide(p[...,:3],p[...,3:],out=np.zeros_like(p[...,:3]),where=p[...,3:]>1e-4); return np.dstack([np.clip(c,0,255),p[...,3]*255]).round().astype(np.uint8)
kb=0
for k in KINDS:
    f=f'{A}/{k}.png'; im=cv2.imread(f,cv2.IMREAD_UNCHANGED); u=im.shape[1]/480; x0,x1,y0,y1=trim(im); c=im[y0:y1,x0:x1]
    sizes[k]=[round((x1-x0)/u,1),round((y1-y0)/u,1),round((x0-im.shape[1]/2)/u,1),round(470-y1/u,1)]
    n=[save(k,c,84),save(k+'-m',small(c,1.35/u),82),save(k+'-t',small(c,.56/u),82)]
    for m in ('dry','moist'):
        im=cv2.imread(f'{A}/{k}_{m}.png',cv2.IMREAD_UNCHANGED); u,ox,oy=1440/480,round(.12*1440)/3,round(.25*1800)/3
        if m=='dry': box=trim(im)
        x0,x1,y0,y1=box; c=im[y0:y1,x0:x1]; n.append(save(f'{k}-{m}',c,80))
        sizes[k+'-cut']=[round((x1-x0)/u,1),round((y1-y0)/u,1),round(ox+x0/u-240,1),round(470-oy-y1/u,1)]
    kb+=sum(n); print(k,n,sizes[k],sizes[k+'-cut'])
f=f'{A}/empty.png'
if os.path.exists(f):
    im=cv2.imread(f,cv2.IMREAD_UNCHANGED); u=im.shape[1]/480; x0,x1,y0,y1=trim(im); k=1.6/u; print('empty',save('empty',small(im[y0:y1,x0:x1],k),84)); sizes['empty']=[round((x1-x0)/u,1),round((y1-y0)/u,1),round((x0-im.shape[1]/2)/u,1),round(470-y1/u,1)]
# What the soil is felt with. x is measured from its own place beside the stem; y from the soil's surface for the
# finger, and from the floor for the stick, which always goes to the bottom of the pot.
for k,(ox,oy,x_,y_) in {'finger':(.2,.3,-57,121.3),'stick':(.15,.05,-57,0)}.items():
    if not os.path.exists(f'{A}/{k}.png'): continue
    im=cv2.imread(f'{A}/{k}.png',cv2.IMREAD_UNCHANGED); u=6; x0,x1,y0,y1=trim(im); c=im[y0:y1,x0:x1].copy()
    if k=='finger': # it fades out where the hand would begin
        t=np.clip((np.arange(len(c))-.06*len(c))/(.42*len(c)),0,1); c[...,3]=(c[...,3]*(t*t*(3-2*t))[:,None]).astype(np.uint8)
    ox,oy=480*ox,600*oy; sizes[k]=[round((x1-x0)/u,1),round((y1-y0)/u,1),round(ox+x0/u-240-x_,1),round(470-oy-y1/u-y_,1)]; print(k,save(k,c,86),sizes[k])
for s in ('dry','wet'):
    im=cv2.imread(f'{A}/soil_{s}.png'); h,w=im.shape[:2]; print('soil',s,w,h,save('soil-'+('dry' if s=='dry' else 'moist'),cv2.resize(im,(720,round(h*720/w)),interpolation=cv2.INTER_AREA),78))
json.dump({k:[float(v) for v in x] for k,x in sizes.items()},open(f'{D}/sizes.json','w'),indent=0); print(kb,'KB in all')
