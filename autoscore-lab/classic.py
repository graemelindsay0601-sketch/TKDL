import cv2, numpy as np, math, sys, glob
ORDER=[20,1,18,4,13,6,10,15,2,17,3,19,7,16,8,11,14,9,12,5]
PX=1.25; HALF=200; TS=int(2*HALF*PX)  # template: 1.25 px per mm, ±200 mm
def template():
    """Face-on board signal: red = +1, green = -1, else 0 (doubles, trebles, bull rings)."""
    T=np.zeros((TS,TS),np.float32); yy,xx=np.mgrid[0:TS,0:TS]; x=(xx+0.5)/PX-HALF; y=(yy+0.5)/PX-HALF
    r=np.hypot(x,y); a=(np.degrees(np.arctan2(x,-y))+360)%360; seg=((a+9)%360//18).astype(int)
    red=(seg%2==0)  # 20 (index 0) red in the double/treble
    ring=((r>=162)&(r<=170))|((r>=99)&(r<=107))
    T[ring&red]=1; T[ring&~red]=-1
    T[r<=6.35]=1; T[(r>6.35)&(r<=15.9)]=-1
    return T
TPL=template()
def signal(img):
    hsv=cv2.cvtColor(img,cv2.COLOR_BGR2HSV); h,s,v=[hsv[:,:,i].astype(np.int32) for i in range(3)]
    red=((h<=10)|(h>=165))&(s>=90)&(v>=50); green=(h>=38)&(h<=95)&(s>=60)&(v>=35)
    return red, green
def find(img, dbg=None):
    red,green=signal(img); m=(red|green).astype(np.uint8)*255
    m2=cv2.morphologyEx(m,cv2.MORPH_CLOSE,np.ones((9,9),np.uint8))
    cs,_=cv2.findContours(m2,cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_NONE)
    if not cs: return None
    c=max(cs,key=cv2.contourArea)
    if len(c)<20: return None
    pts=c[:,0,:].astype(np.float64)
    if len(pts)>600: pts=pts[np.linspace(0,len(pts)-1,600).astype(int)]
    rng=np.random.default_rng(1); best_e=None
    for _ in range(400):
        sub=pts[rng.choice(len(pts),6,replace=False)]
        try: (ex,ey),(e1,e2),ea=cv2.fitEllipse(sub.astype(np.float32))
        except cv2.error: continue
        if not (e1>20 and e2>20) or max(e1,e2)/min(e1,e2)>4: continue
        t=math.radians(ea); d=pts-[ex,ey]; u=(d[:,0]*math.cos(t)+d[:,1]*math.sin(t))/(e1/2); v=(-d[:,0]*math.sin(t)+d[:,1]*math.cos(t))/(e2/2)
        inl=np.abs(np.hypot(u,v)-1)<0.03
        if best_e is None or inl.sum()>best_e[0]: best_e=(inl.sum(),inl)
    if best_e is None: return None
    (cx,cy),(d1,d2),ang=cv2.fitEllipse(pts[best_e[1]].astype(np.float32))
    t=math.radians(ang); Rm=np.array([[math.cos(t),-math.sin(t)],[math.sin(t),math.cos(t)]]); Sm=np.diag([d1/340,d2/340])
    A=Rm@Sm
    sig=(red.astype(np.float32)-green.astype(np.float32))
    sig=cv2.GaussianBlur(sig,(0,0),1.0)
    K=np.array([[1/PX,0,0.5/PX-HALF],[0,1/PX,0.5/PX-HALF],[0,0,1.]])
    cands=[]
    for k in range(20):
        phi=math.radians(k*18); Rb=np.array([[math.cos(phi),-math.sin(phi)],[math.sin(phi),math.cos(phi)]])
        M=A@Rb; H=np.array([[M[0,0],M[0,1],cx],[M[1,0],M[1,1],cy],[0,0,1.]])
        top=H@np.array([0,-170,1.]); tx,ty=top[:2]/top[2]
        cands.append((math.degrees(math.atan2(tx-cx,-(ty-cy))),H))
    cands=[c for c in cands if abs(c[0])<=60]
    best=None
    for _,H in cands:
        W=(H@K).astype(np.float32); W/=W[2,2]
        try: cc,W=cv2.findTransformECC(TPL,sig.astype(np.float32),W,cv2.MOTION_HOMOGRAPHY,(cv2.TERM_CRITERIA_EPS|cv2.TERM_CRITERIA_COUNT,60,1e-5),None,5)
        except cv2.error: continue
        Hf=W.astype(np.float64)@np.linalg.inv(K); Hf/=Hf[2,2]
        top=Hf@np.array([0,-170,1.]); c0=Hf@np.array([0,0,1.]); up=-(top[1]/top[2]-c0[1]/c0[2])
        if best is None or cc>best[0]+0.03 or (abs(cc-best[0])<=0.03 and up>best[2]): best=(cc,Hf,up)
    if best is None: return None
    H=best[1]; score=best[0]
    # Refine the full homography with ECC (template board -> picture).
    K=np.array([[1/PX,0,0.5/PX-HALF],[0,1/PX,0.5/PX-HALF],[0,0,1.]])
    W=(H@K).astype(np.float32); W/=W[2,2]
    try:
        cc,W=cv2.findTransformECC(TPL,sig.astype(np.float32),W,cv2.MOTION_HOMOGRAPHY,(cv2.TERM_CRITERIA_EPS|cv2.TERM_CRITERIA_COUNT,200,1e-6),None,5)
    except cv2.error as e:
        cc=-1
    Hf=W.astype(np.float64)@np.linalg.inv(K)
    return Hf/Hf[2,2], cc, score
def draw(img,H,out):
    im=cv2.resize(img,None,fx=2,fy=2)
    ap=lambda p:(lambda q:q[:2]/q[2])(H@np.array([p[0],p[1],1.]))*2
    for r in (170,162,107,99,16):
        poly=np.array([ap((r*math.sin(a),-r*math.cos(a))) for a in np.linspace(0,2*math.pi,120)])
        cv2.polylines(im,[poly.astype(np.int32)],True,(0,255,255),1,cv2.LINE_AA)
    for kk in range(20):
        a=math.radians(kk*18+9); cv2.line(im,tuple(ap((16*math.sin(a),-16*math.cos(a))).astype(int)),tuple(ap((170*math.sin(a),-170*math.cos(a))).astype(int)),(0,255,255),1,cv2.LINE_AA)
    cv2.putText(im,"20",tuple(ap((0,-190)).astype(int)),cv2.FONT_HERSHEY_SIMPLEX,0.8,(0,0,255),2)
    cv2.imwrite(out,im)
if __name__=="__main__" and False:
    ims=[]
    for fn in sorted(glob.glob("/tmp/raw/*.jpg")):
        img=cv2.imread(fn); r=find(img)
        if r is None: print(fn,"none"); continue
        H,cc,sc=r; print(fn.split('/')[-1],"ecc",round(cc,3),"colour",round(sc,3))
        draw(img,H,"/tmp/cv/o.jpg"); ims.append(cv2.resize(cv2.imread("/tmp/cv/o.jpg"),(300,int(300*img.shape[0]/img.shape[1]))))
    hmax=max(i.shape[0] for i in ims); ims=[cv2.copyMakeBorder(i,0,hmax-i.shape[0],0,0,cv2.BORDER_CONSTANT) for i in ims]
    while len(ims)<8: ims.append(np.zeros_like(ims[0]))
    cv2.imwrite("/tmp/ach/classic.jpg",np.vstack([np.hstack(ims[:4]),np.hstack(ims[4:8])]))
