"""Cut the painting into animated layers.

Reads assets/painting.png and writes:
  assets/plate.webp  - the background with the moving parts painted out (inpainted)
  assets/atlas.webp  - the moving parts as feathered sprites, packed into one image
  assets/atlas.json  - where each sprite sits in the atlas and in the painting, and its pivot

Region outlines for the inpainting mask are in tools/regions.json; sprite shapes and pivots are in the
add(...) calls below. Only needed if the painting or the cut-outs change. Requires opencv-python, numpy.
"""
import cv2, numpy as np, json
from pathlib import Path
HERE = Path(__file__).resolve().parent
ROOT = HERE.parent

# ---- 1. the plate: painting with moving parts removed ----
im=cv2.imread(str(ROOT/'assets/painting.png'), cv2.IMREAD_COLOR)
H,W=im.shape[:2]
mask=np.zeros((H,W),np.uint8)
P=json.load(open(HERE/'regions.json'))
for name,r in P.items():
    if r['type']=='poly': cv2.fillPoly(mask,[np.array(r['pts'],np.int32)],255)
    elif r['type']=='circle': cv2.circle(mask,tuple(r['c']),r['r'],255,-1)
    elif r['type']=='ellipse': cv2.ellipse(mask,tuple(r['c']),tuple(r['ax']),r['ang'],0,360,255,-1)
    elif r['type']=='rect': x0,y0,x1,y1=r['box']; cv2.rectangle(mask,(x0,y0),(x1,y1),255,-1)
mask=cv2.dilate(mask,np.ones((9,9),np.uint8))
gray=cv2.cvtColor(im,cv2.COLOR_BGR2GRAY)
ring=cv2.dilate(mask,np.ones((31,31),np.uint8))
dark=((gray<110)&(ring>0)).astype(np.uint8)*255
# exclude legs and wire area from dark-capture so they stay
keep=np.zeros_like(mask); cv2.rectangle(keep,(200,648),(420,780),255,-1); cv2.rectangle(keep,(430,590),(640,615),255,-1)
dark[keep>0]=0
mask=cv2.dilate(mask|dark,np.ones((7,7),np.uint8))
out=cv2.inpaint(im,mask,12,cv2.INPAINT_TELEA)
# soften inpainted zones with blur for watercolour feel
bl=cv2.GaussianBlur(out,(0,0),9)
m=cv2.GaussianBlur(mask,(0,0),4)[...,None]/255.0
out=(out*(1-m)+bl*m).astype(np.uint8)
plate=out

# ---- 2. the sprites ----
src=im
H,W=src.shape[:2]
def m_poly(pts):
    m=np.zeros((H,W),np.uint8); cv2.fillPoly(m,[np.array(pts,np.int32)],255); return m
def m_circle(c,r):
    m=np.zeros((H,W),np.uint8); cv2.circle(m,tuple(c),r,255,-1); return m
def m_ellipse(c,ax,ang):
    m=np.zeros((H,W),np.uint8); cv2.ellipse(m,tuple(c),tuple(ax),ang,0,360,255,-1); return m
def m_rect(b):
    m=np.zeros((H,W),np.uint8); cv2.rectangle(m,(b[0],b[1]),(b[2],b[3]),255,-1); return m
def ink_alpha(b):
    x0,y0,x1,y1=b; crop=src[y0:y1,x0:x1].astype(np.float32)
    border=np.concatenate([crop[0],crop[-1],crop[:,0],crop[:,-1]])
    med=np.median(border,axis=0)
    d=np.sqrt(((crop-med)**2).sum(-1))
    a=np.clip((d-18)/30,0,1)
    a=cv2.dilate(a,np.ones((3,3),np.float32))
    a=cv2.GaussianBlur(a,(0,0),0.8)
    m=np.zeros((H,W),np.float32); m[y0:y1,x0:x1]=a; return (m*255).astype(np.uint8)
S={}
def add(name,mask,pivot,feather=2.5,dil=3):
    if dil: mask=cv2.dilate(mask,np.ones((dil*2+1,dil*2+1),np.uint8))
    if feather: mask=cv2.GaussianBlur(mask,(0,0),feather)
    S[name]=(mask,pivot)
add('sun', m_circle((30,165),142), (30,165), 3, 0)
add('ray1', m_poly([[160,112],[310,152],[155,184]]), (30,165))
add('ray2', m_poly([[113,256],[152,205],[240,303]]), (30,165))
add('ray3', m_poly([[44,306],[104,276],[150,414]]), (30,165))
add('head', m_circle((423,406),48), (400,470))
add('upperBeak', m_poly([[446,370],[532,322],[541,330],[472,401],[456,398]]), (462,398))
add('lowerBeak', m_poly([[458,396],[554,422],[550,429],[460,434]]), (462,398))
add('neck', m_poly([[405,446],[424,450],[392,510],[376,503]]), (384,506))
body=m_ellipse((325,580),(104,66),-20)|m_poly([[224,522],[252,522],[256,590],[240,590]])|m_poly([[405,594],[445,594],[445,608],[405,608]])|m_poly([[285,630],[340,630],[340,664],[285,664]])
add('body', body, (325,645))
add('gearY', m_circle((301,552),31), (301,552), 1.2, 0)
add('gearG', m_circle((270,605),26), (270,605), 1.2, 0)
add('gearR', m_circle((303,624),19), (303,624), 1.0, 0)
add('globe', m_ellipse((200,1010),(186,180),0), (200,1010), 3, 2)
notes=[[523,270,552,312],[558,273,590,327],[600,250,632,297],[618,298,655,347],[622,178,660,232],[694,158,740,207],[675,230,710,277],[698,293,732,340],[750,218,787,272]]
for i,b in enumerate(notes):
    S['n%d'%(i+1)]=(ink_alpha(b),((b[0]+b[2])//2,(b[1]+b[3])//2))
# pack
items=[]
for k,(m,p) in S.items():
    ys,xs=np.where(m>2); x0,x1,y0,y1=xs.min(),xs.max()+1,ys.min(),ys.max()+1
    items.append((k,x0,y0,x1,y1,p))
items.sort(key=lambda t:-(t[4]-t[2]))
AW=1024; x=y=sh=0; meta={}; placed=[]
for k,x0,y0,x1,y1,p in items:
    w,h=x1-x0,y1-y0
    if x+w>AW: x=0;y+=sh+2;sh=0
    placed.append((k,x,y,x0,y0,w,h,p)); x+=w+2; sh=max(sh,h)
AH=y+sh
atlas=np.zeros((AH,AW,4),np.uint8)
for k,ax,ay,x0,y0,w,h,p in placed:
    m,_=S[k]
    rgba=np.dstack([src[y0:y0+h,x0:x0+w],m[y0:y0+h,x0:x0+w]])
    atlas[ay:ay+h,ax:ax+w]=rgba
    meta[k]=dict(ax=int(ax),ay=int(ay),w=int(w),h=int(h),x=int(x0),y=int(y0),px=int(p[0]),py=int(p[1]))
cv2.imwrite(str(ROOT/'assets/atlas.webp'),atlas,[cv2.IMWRITE_WEBP_QUALITY,88])
cv2.imwrite(str(ROOT/'assets/plate.webp'),plate,[cv2.IMWRITE_WEBP_QUALITY,82])
json.dump(meta,open(ROOT/'assets/atlas.json','w'))
print('wrote assets/plate.webp, assets/atlas.webp, assets/atlas.json')
