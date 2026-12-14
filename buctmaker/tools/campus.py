"""BUCT Maker • three original study models + a starting track.
Numbers are proportional estimates from view, not surveying.
Plan x right, y toward the front; z above the ground. Units metres.
This data is shared between the interactive drawing and Blender.
No photographs in the models.
"""
import math, json
from pathlib import Path
from math import pi,cos,sin
root=Path(__file__).resolve().parent.parent
out={}
P=[]
def point(x): return [round(i,3) for i in x]
def face(col,*points):
    if len(points)<3:return
    P.append([col,*[point(x) for x in points]])
def ring(x,y,a,b,n=24,angle=0):
    return [(x+a*cos(angle+i*2*pi/n),y+b*sin(angle+i*2*pi/n)) for i in range(n)]
def wall(a,b,z,h,mat):
    face(mat,(*a,z),(*b,z),(*b,z+h),(*a,z+h))
def prism(poly,z,h,color,top=None):
    for j,p in enumerate(poly):wall(poly[j-1],p,z,h,color)
    face(top or color,*[(*p,z+h) for p in poly])
    if z>.10:face(color,*[(*p,z) for p in reversed(poly)])
def cube(x,y,z,w,d,h,col,top=None):
    l,r=x-w/2,x+w/2
    t,b=y-d/2,y+d/2
    prism([(l,t),(r,t),(r,b),(l,b)],z,h,col,top)
def push(n,span,desc):
    out[n]=dict(width=span,description=desc,faces=P[:])
    P.clear()
def stroke(a,b,w,z,h,mat,top=None):
    dx=b[0]-a[0];dy=b[1]-a[1]; l=math.hypot(dx,dy)
    if l<.001:return
    u=dy*w/(2*l);v=-dx*w/(2*l)
    prism([(a[0]+u,a[1]+v),(b[0]+u,b[1]+v),(b[0]-u,b[1]-v),(a[0]-u,a[1]-v)],z,h,mat,top)
def activity():
    # A notched, folding pair of volumes. Variations in skirt and crown
    # follow the two visible spans in VB20260927435733.
    corners=[(-41,-21),(-9,-27),(3,-12),(15,-27),(37,-25),(40,5),(32,25),(10,29),(-9,14),(-39,21)]
    def soft(poly):
        ans=[]
        for p,q in zip(poly,poly[1:]+poly[:1]):
            ans += [(p[0]*(1-t)+q[0]*t,p[1]*(1-t)+q[1]*t) for t in (.08,.92)]
        return ans
    plan=soft(corners)
    inner=[(x*.9,y*.89) for x,y in plan]
    prism(inner,.12,16.5,"glass","roof")
    for h in [3.6,7.55,11.3,15.4]:
        prism([(x*.912,y*.9) for x,y in plan],h,.28,"steel")
    for p,q in zip(inner,inner[1:]+inner[:1]):
        count=int(math.dist(p,q)//3.3)+1
        for j in range(count):
            r=j/count
            x=(p[0]*(1-r)+q[0]*r)*1.004
            y=(p[1]*(1-r)+q[1]*r)*1.004
            cube(x,y,.01,.20,.20,15.7,"dark")
    segments=[]
    travelled=0
    for p,q in zip(plan,plan[1:]+plan[:1]):
        n=max(2,round(math.dist(p,q)/2.3))
        for j in range(n):
            t=j/n
            x=p[0]*(1-t)+q[0]*t;y=p[1]*(1-t)+q[1]*t
            foot=3.6+1.40*sin(travelled*.196-.68)+1.07*cos(travelled*.213+1.25)
            crown=17.65+.3*cos(travelled*.225)
            segments.append(((x,y,crown),(x*.976,y*.976,foot)))
            travelled+=math.dist(p,q)/n
    for j,(t,b) in enumerate(segments):
        nt,nb=segments[(j+1)%len(segments)]
        face("screen",b,nb,nt,t)
        face("ivory",t,nt,(nt[0]*.88,nt[1]*.88,16.55),(t[0]*.88,t[1]*.88,16.55))
        face("white",b,nb,(nb[0]*.952,nb[1]*.952,nb[2]-.1),(b[0]*.952,b[1]*.952,b[2]-.1))
    # Roof terraces, service boxes, two light wells and ribbon skylight.
    for x,y,w,d in [(-21,-8,17,10),(20,-6,17,5),(-27,7,7,2.7),(18,14,9,5)]:
        cube(x,y,16.62,w+.75,d+.75,.31,"white")
        cube(x,y,16.96,w,d,.29,"roofglass")
        for i in [-.32,0,.32]:cube(x+w*i,y,17.24,.20,d,.15,"ivory")
    for i,(x,y) in enumerate([(-28,3),(-22,2),(25,4),(29,5),(10,-5),(-8,-4)]):
        cube(x,y,16.65,3.4,2.1,.82,"steel","roof")
    for k in range(3):cube(4,17+k*1.3,.04,13,3.2,.45-k*.135,"pave")
    push(1024,86,"双层幕墙、悬垂波浪裙边、内凹折角与屋顶采光带。17.95 m 取自施工资料，宽深由照片推断。")
def library():
    # Split stepped facade with a concave glass arc facing the lake.
    front=[(-48,27),(-24,27)]
    for i in range(1,15):
        a=i*pi/28
        front.append((-24+24*(1-cos(a)),27-23*sin(a)))
    front.extend([(22,4),(45,12)])
    foot=[(-48,-24),(45,-24),*reversed(front)]
    def scale(p,s):return [(x*s,y*s) for x,y in p]
    prism(scale(foot,.924),.12,13.8,"glass","roof")
    prism(foot,14,21.4,"glass","roof")
    for j,h in enumerate([.4,4.7,9.2,13.76,18.0,22.5,27.,31.55,35.25]):
        s=.94 if j<3 else 1.009
        thick=.53 if j<3 else 1.02 if j<8 else 1.60
        prism(scale(foot,s),h,thick,"brick","roof" if j==8 else "copper")
    # The broad terracotta spandrels deliberately stop before the central atrium.
    for sign in [1,-1]:
        x=45 if sign>0 else -48
        fronty=12 if sign==1 else 27
        for j in range(7):
            z=1.35+j*4.48;s=1.013 if j>=3 else .944
            cube(x*s,(-24+fronty)*.5*s,z,.44,(fronty+24)*s,2.64 if j%2 else 2.15,"brick")
            if j>2:
                for step in (.0,.72,1.42):cube(x*s,-8,z+step,.55,25,.12,"clay")
        for i in range(13):
            t=i/12
            for s,z,hh in [(.931,.15,13.86),(1.002,14,21.64)]:
                cube(s*x,(-24+t*(fronty+24))*s,z,.17,.21,hh,"dark")
    for a,b in zip(front,front[1:]):
        dist=math.dist(a,b);n=max(1,int(dist//2.75))
        for i in range(n):
            x=a[0]+(b[0]-a[0])*i/n;y=a[1]+(b[1]-a[1])*i/n
            for s,z,h in [(.929,.45,13.45),(1.004,14,21.55)]:
                cube(x*s,y*s,z,.18,.20,h,"steel")
        for j in range(7):
            level=1.20+4.5*j;s=.95 if j<3 else 1.018
            if (a[0]<=-26 and j>=3) or (a[0]>=0 and j<3) or (a[0]>15 and j>=3 and j%2):
                aa,bb=scale([a,b],s)
                stroke(aa,bb,.44,level,2.45,"brick")
                stroke(aa,bb,.48,level+1.0,.09,"copper")
    for i in range(3):cube(0,-24.16,16.33+i*6.45,90,.54,3.3,"brick")
    for k in range(4):cube(0,8+k*.96,.01,24,4.2,.85-k*.2,"pave")
    for i in range(5):cube(-10+i*5,6,.7,.32,.4,7.45,"steel")
    for x,y,w,d,h in [(-34,-1,14,18,1.28),(-33,17,15,7,1.85),(22,-13,22,9,1.23),(0,-10,16,9,.8)]:
        cube(x,y,36.86,w,d,h,"concrete","roof")
        cube(x,y,36.86+h,w*.86,d*.75,.18,"roofglass")
    push(2048,101,"两翼错台、弧形中庭、横向陶板与玻璃带。参考南侧实拍；背面与屋面体量待另角度核对。")
def canteen():
    cube(0,0,.1,56,31,4.67,"glass")
    cube(0,-2,4.85,60,31,10.65,"brick","roof")
    # Deep stair bay separating a narrow block from the main dining hall.
    cube(-20,2,.1,17,31.7,15.5,"brick","roof")
    cube(-9.95,1,.1,4.6,30,14.9,"glass","roofglass")
    cube(11.55,.5,5.33,37,30.9,10.18,"clay","roof")
    cube(11.55,16.1,5.25,38,2.6,.44,"concrete","ivory")
    for x0,y0,n,w,z0,h in [(-27.1,17.91,6,2.4,6.4,8.25),(-5.22,16.02,15,2.35,6.44,8.28),(-27.1,17.91,6,2.4,.76,4.54)]:
        for i in range(n):
            x=x0+w*i
            cube(x,y0,z0,1.11,.15,h,"dark")
            cube(x+.09,y0+.11,z0+.26,.78,.12,h-.48,"glass")
            cube(x,y0+.22,z0+h*.5,1.01,.1,.14,"steel")
    for k in range(10):
        x=-7.6+k*3.92
        cube(x,15.63,.08,.19,.23,5.22,"steel")
        if k%3==0:cube(x,16.6,.08,.48,.52,5.28,"concrete")
    for k in range(8):
        y=-14+k*3.70
        cube(30.11,y,6.55,.25,1.48,7.97,"glass")
        cube(-30.12,y,6.5,.27,1.14,8.0,"glass")
        cube(30.19,y,10.11,.28,1.68,.12,"dark")
    for i in range(3):cube(6,16.55+i*1.34,.03,20,3.1,.51-i*.16,"pave")
    for x in [-20,-12,6,13,21]:cube(x,-6,15.63,5.6,3.54,.88,"concrete","roof")
    cube(12,4.5,15.56,18,4,.34,"roofglass")
    push(32,66,"东南转角、左短右长两组竖窗、通高入口槽、灰色雨篷。背立面、屋面设备布置为推断。")
def field():
    def oval(r):return [(49+r*cos((i-8)*pi/16),r*sin((i-8)*pi/16)) for i in range(17)]+[(-49+r*cos((i+8)*pi/16),r*sin((i+8)*pi/16)) for i in range(17)]
    prism(oval(43),.18,.41,"track")
    for i in range(5):
        r=42.3-i*2.48
        inner=oval(r-.46);outer=oval(r)
        for j in range(len(inner)):face("trackline",(*outer[j-1],.64),(*outer[j],.64),(*inner[j],.64),(*inner[j-1],.64))
    prism(oval(31.1),.62,.17,"turf")
    for i in [-1,1]:
        cube(i*46.5,0,.83,.68,52,.1,"white")
        cube(0,i*26,.83,94,.68,.1,"white")
        cube(i*40.5,0,.84,.68,23,.12,"white")
        for j in [-1,1]:cube(i*43.7,11.5*j,.84,6.4,.68,.1,"white")
    cube(0,0,.86,.68,52,.1,"white")
    a=ring(0,0,9,9);b=ring(0,0,8.2,8.2)
    for j in range(len(a)):face("white",(*a[j-1],1),(*a[j],1),(*b[j],1),(*b[j-1],1))
    for i in range(5):
        cube(0,-44.3-i*2.2,.04,97,2.15,1.8+i*1.55,"concrete","stand" if i%2 else "ivory")
    for i in range(7):cube(-44+i*14.5,-54,.02,1.18,1.18,14.9,"steel")
    cube(0,-50,14.92,101,15,.76,"steel","ivory")
    for i in [-1,1]:
        cube(i*49,-46,1,.94,.94,19,"steel")
        cube(i*49,-45,19,8,1.0,3.5,"white")
    push(2,193,"蓝色跑道、白色看台和操场草坪。暂作开局标识，待真机验收后完善。")
def interpolate(a,b,t):
    return (a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t)
def post(p,w,z,h,c='dark'):cube(*p,z,w,w,h,c)
def strip(a,b,z,h,count,c='steel',w=.17):
    for i in range(count+1):post(interpolate(a,b,i/count),w,z,h,c)
def mullions(a,b,z,floors,count,pitch=4,shade='brick',rate=.7):
    wall(a,b,z,pitch*floors,'glass')
    strip(a,b,z,pitch*floors,count,shade,rate)
    for j in range(floors):
        stroke(a,b,.50,j*pitch+z,pitch*.28,shade)
def plinth(x,y,w,depth,stair=.19,steps=5):
    for j in range(steps):
        cube(x,y+j*depth*.65,0,w,depth,stair*(steps-j),'concrete','pave')
def lantern(x,y,z,w,d):
    cube(x,y,z,w,d,.72,'metal','roofglass')
    for j in [-.3,-.1,.1,.3]:cube(x+w*j,y,z+.72,.12,d,.16,'ivory')
def roofUnit(x,y,z,w,d,h=1):
    cube(x,y,z,w,d,h,'concrete','roof')
    cube(x,y,z+h,w*.78,d*.68,.12,'metal')
def gymnasium():
    # Changping. Photo 45: tall red fins, recessed glazed lobby, entrance one.
    # The 53 roof view confirms the open rectangular roof well on the rounded side.
    path=[(-44,-29),(43,-29),(50,-22),(50,23),(43,30),(11,30),(11,23),(-11,23),(-11,30),(-42,30)]
    path.extend([(-42+12*cos(pi/2+i*pi/12),.5+29.5*sin(pi/2+i*pi/12)) for i in range(1,13)])
    prism(path,.20,16.4,'shadowglass','roof')
    for a,b in zip(path,path[1:]+path[:1]):
        if math.dist(a,b)<.2:continue
        stroke(a,b,1.07,16.6,.8,'concrete','ivory')
    for i in [-1,1]:
        for k in range(6):
            x=i*(12.4+5.55*k)
            cube(x,30.35,.08,3.00+(k%3)*.35,1.85,17.25,'brick','copper')
            cube(x+i*2.52,30.07,.42,1.70,.29,16.0,'glass')
            cube(x+i*2.5,30.30,.41,.22,.18,16.1,'metal')
            cube(i*49.98,-18+7.0*k,.12,.65,3.08,16.4,'brick')
        for k in range(2):
            x=i*(21+15*k)
            cube(x,-30,4,13,3,10.5,'brick','roof')
            cube(x,-31.6,4.6,11.8,.29,8.9,'glass')
            strip((x-5.8,-31.76),(x+5.8,-31.76),4.6,8.8,8,'metal',.24)
        # Inner edge of the entrance.
        cube(i*10.65,26.5,.01,.70,7.1,16.1,'brick')
    for a,b in zip(path[9:],path[10:]):
        if math.dist(a,b)>.5:
            post(a,.85,.1,16.5,'brick')
            stroke(a,b,.44,8.2,.4,'metal')
    cube(0,23.3,1.12,20.8,1.2,12.5,'glass')
    strip((-10,23.97),(10,23.97),1,12.2,10,'metal',.19)
    for z in (4.1,8.2,12.2):cube(0,23.98,z,20.5,.24,.19,'metal')
    cube(0,25.2,14.0,21.6,9.9,2.07,'dark','roof')
    plinth(0,25.8,20,1.85,.22,6)
    # North light, louvred well and shallow mechanical strip.
    for x,w in [(-31,18.8),(31,15)]:
        cube(x,-1,16.63,w+1.8,41.5,.64,'pave','dark')
        for sign in (-1,1):
            cube(x+sign*(w/2+.5),-1,17.27,.83,41.6,2.09,'concrete','ivory')
            cube(x,-1+sign*20.3,17.27,w,.91,2.10,'concrete','ivory')
        for i in range(7):cube(x,-17+i*5.2,17.35,w-.55,1.45,.56,'roofglass','metal')
    for i in range(8):
        roofUnit(-14,-20+i*5.5,16.65,2.0,2.8,.97);roofUnit(13,-20+i*5.5,16.65,2.0,2.8,.97)
    for a in range(4):
        for b in range(5):cube(-5+a*3.2,-7+b*3.1,16.64,1.19,1.19,.4,'ivory','roofglass')
    push(128,114,'圆端场馆、两组绛红竖肋，内退的玻璃门厅与屋面长天井。按一号门和冬季航拍估算。')
def teachingOne():
    # Long arc is a genuine pair of curved wings with an open breezeway.
    def arc(a,r=1):return (82*sin(a)*r,-17+53*cos(a)*r)
    for side in (-1,1):
        angles=[side*(.115+i*(1.347-.115)/16) for i in range(17)]
        outer=[arc(a) for a in angles];inner=[arc(a,.805) for a in angles]
        poly=outer+list(reversed(inner))
        prism(poly,.06,19.72,'glass','roof')
        for k,(a,b) in enumerate(zip(outer,outer[1:])):
            stroke(a,b,1.56,19.7,.82,'concrete','ivory')
            for j in range(5):stroke(a,b,.75,.22+3.95*j,1.07,'clay')
            for t in [0,.5]:
                p=interpolate(a,b,t)
                post(p,1.19,.01,19.9,'maroon')
                post(interpolate(a,b,t+.26),.32,.4,19.1,'metal')
            ai,bi=inner[k],inner[k+1];stroke(ai,bi,.82,19.65,.77,'pave','ivory')
            if k%4==2:
                mid=interpolate(a,ai,.5);roofUnit(*mid,19.8,2.3,4.3,.72)
        post(outer[-1],1.26,.1,19.8,'maroon')
        # Long rear bar and two deep transverse bars form three open courts.
        cube(side*36,-18,.12,56,13.4,19.78,'brick','roof')
        cube(side*36,-17,19.9,53.,9.2,.63,'pave','garden')
        mullions((side*8,-24.97),(side*63,-24.97),.12,5,17,3.87,'clay',.64)
        mullions((side*8,-11.09),(side*63,-11.09),.12,5,17,3.87,'brick',.63)
        cube(side*16.3,6.5,.11,13.6,40.7,19.8,'brick','roof')
        for sign in (-1,1):
            x=side*16.3+sign*6.95
            mullions((x,-11.25),(x,24),.14,5,10,3.87,'brick',.64)
        roofUnit(side*16.2,4.8,20,6,12,.61);lantern(side*16,19.0,20,6,4.4)
        for x in [9.3,22.6]: cube(side*x,5.6,19.96,.66,43,.53,'concrete','ivory')
    for y in (31,-18):
        cube(0,y,13.45,20,6.5,3.9,'glass','roof')
        cube(0,y,13,20,7,.46,'steel','pave')
        for x in range(-9,10,2):
            cube(x,y+3.34,13.62,.15,.23,3.55,'dark')
            cube(x,y,19.9,.48,9.1,.40,'ivory')
        for u in [-4.5,4.5]:cube(0,y+u,19.88,21,.72,.75,'concrete','ivory')
    for side in [-1,1]:cube(side*9.3,32,.1,.97,7.8,19.9,'maroon')
    plinth(0,-6.4,15,1.36,.28,7)
    push(256,169,'弧形长翼、中央穿堂和双连桥，透过入口可以看见后一道横桥。屋面用航拍校准，跨距为估算。')
def advanced():
    # Completion report, 2021. Independent of the older twin-bay science tower.
    cube(0,-.94,.15,57.3,22,8.57,'shadowglass')
    cube(0,-.15,8.7,61,26.9,27.85,'blueglass','roof')
    for k in range(8):
        h=8.65+k*3.92
        cube(0,0,h,61.35,27.22,1.05,'cream','silver')
        cube(0,13.93,h+2.66,62.04,.44,.18,'steel')
        for side in [-1,1]:cube(side*30.8,0,h+2.53,.27,25.91,.16,'metal')
    # External brise-soleil: thin grid extending above the actual roof.
    for j in range(16):
        x=-31.54+j*4.2
        cube(x,14.63,8.36,.22,.31,31.82,'silver')
        if j%2==0:cube(x,-13.75,8.58,.29,.56,28.12,'silver')
    for j in range(14):cube(0,14.72,9.71+j*2.35,63.45,.35,.20,'silver')
    for side in [-1,1]:
        cube(side*30.91,-4.2,0,1.63,3.22,37.5,'sandstone')
        for j in range(9):
            cube(side*30.62,-11.8+j*3.03,8.78,.26,.15,27.63,'steel')
            cube(side*31.75,9.45,j*4.1,1.23,2.9,4.0,'sandstone')
    # Rectangular projecting volume to the right, with a glazed reveal.
    cube(12.34,16.15,24.26,28.15,3.66,10.82,'blueglass','steel')
    for sign in [-1,1]:
        cube(12.34+sign*14.42,16.51,23.76,.83,5.2,11.75,'ivory')
        cube(12.34,16.75,29.6+sign*5.49,29.48,6.28,.84,'ivory','cream')
    for j in range(19):
        cube(-1.02+j*1.48,18.39,24.59,.24,.88,10.05,'metal')
    cube(12.17,19.03,25.96,27.96,.12,.11,'silver')
    for i in range(7):prism(ring(-27+9*i,11.75,.76,.76,12),0,8.68,'silver')
    cube(4.5,13.21,5.85,44.5,7.53,.49,'ivory','silver')
    plinth(5,13.5,28,1.72,.16,5)
    lantern(-15,-4.5,37.22,14,6);roofUnit(11,-2,37.25,18,7.44,1.86)
    for i in range(4):roofUnit(-21+3.42*i,6.44,37.25,2.55,3,.81)
    push(64,74,'立面白色方框挑出玻璃幕墙，金属格架越过屋面，底层用圆柱撑起。东侧与背面为估算。')
def scienceTower():
    # March blossoms in front of two half-cylindrical bays, new 2026 catalog.
    cube(0,-4,0,72,22.7,44.4,'glass','roof')
    for i in range(10):
        cube(0,-4,5.66+i*3.86,72.5,23.22,1.62,'cream','silver')
    for side in [-1,1]:
        x=side*33.51
        cube(x,-2.4,.07,4,26.59,47.2,'cream','roof')
        cube(x+side*1.83,2.15,.68,.5,2.35,44.88,'blueglass')
        cube(x,11.04,4.88,1.12,.15,41.5,'steel')
        for k in range(6):
            cube(side*(19+k*2.07),7.98,6.5,.43,.67,37.5,'ivory')
            cube(side*(18.1+k*2.72),7,44.4,.37,3,1.34,'silver')
        cube(side*24.8,7.5,45.86,14.2,1.25,.59,'cream','ivory')
    cube(0,1,43.,39.6,11.0,6.34,'shade','roof')
    cube(0,6.85,45.65,40.2,1.12,5.9,'silver','cream')
    # The upper plaque is intentionally geometric; no copied image or seal.
    for i in range(25):cube(-19.15+i*1.595,7.52,45.98,.14,.26,5.2,'ivory')
    cube(0,10.2,5.8,6.25,6.65,39.6,'shadowglass','roof')
    for side in [-1,1]:
        c=side*10.13
        arc=[(c+7.6*cos(j*pi/14),7.11+8.62*sin(j*pi/14)) for j in range(15)]
        prism(arc,6.12,40.12,'glass','roof')
        for j in range(12):
            z=6.11+j*3.49
            wide=[(c+(x-c)*1.018,7.07+(y-7.07)*1.034) for x,y in arc]
            prism(wide,z,1.24,'cream','silver')
            if side==1:cube(0,13.68,z,6.1,.66,1.25,'cream')
        for i,p in enumerate(arc):
            post(p,.54 if i%2==0 else .31,6.2,41.52,'silver' if i%2 else 'ivory')
    cube(0,9.3,0,42.9,7.4,6.03,'shadowglass','roof')
    for i in range(7):prism(ring(-18+i*6,12.9,.4,.4,8),0,6.26,'steel')
    cube(0,15.5,5.72,38.6,6.7,.64,'silver','pave')
    plinth(0,14.5,17.9,1.5,.14,5)
    for side in [-1,1]:roofUnit(25.2*side,-3.7,44.48,8,5.5,1.61)
    push(16,91,'双弧形凸窗、向上延伸的白色细肋和横向门楣。实拍下部被树遮挡，首层及楼后为推断。')
def yifu():
    # A broad glazed hall with a warm stone bookend, roof arcade and sun shades.
    cube(-3.6,-1.8,0,52.5,24.1,18.56,'glass','roof')
    for j in range(5):
        z=.83+j*4.35
        cube(-3.7,10.63,z,52.9,1.68,.72,'silver')
        for i in range(2):cube(-3.77,11.73,z+.57+i*.38,53.81,.70,.14,'metal')
        cube(-3.66,-14.09,z,52.7,.76,1.3,'sandstone','shade')
    for j in range(23):
        x=-29.3+j*2.32
        cube(x,10.36,.45,.17,.31,17.83,'silver')
        if j%3==1:
            for i in range(4):cube(x,10.49,3+i*4.35,1.67,.24,.16,'cream')
    for x in (-32.0,26.8):
        cube(x,-.97,.02,6.4,28.1,24.71,'sandstone','roof')
        sign=-1 if x<0 else 1
        for j in range(5):
            zz=1.11+j*4.55
            cube(x,13.19,zz,6.57,.31,.37,'shade')
            cube(x+sign*3.23,-.97,zz,.27,28.2,.4,'shade')
            for k in range(3):
                cube(x+sign*3.27,-9.51+k*3.4,zz+1.05,.18,1.46,2.35,'shadowglass')
        cube(x+sign*3.30,5.9,.56,.22,1.23,23.33,'roofglass')
    for i in range(10):prism(ring(-27.3+i*5.2,8.76,.44,.44,10),18.3,3.36,'silver')
    cube(-3,-3,18.52,48,18.57,3.24,'dark','roof')
    cube(-3.7,-1.3,21.80,53.19,25.05,.92,'silver','cream')
    cube(-2.5,1.3,22.78,28,6.3,1.11,'pave','roofglass')
    # Lower cross-wing, connecting colonnade and side entry.
    cube(-14,-18,0,38,11.5,11.23,'sandstone','roof')
    cube(8,-16,0,10.7,10.76,11.18,'shadowglass')
    for i in range(5):prism(ring(2+i*3.37,-21.7,.39,.39,8),0,11.4,'silver')
    cube(10,-17.4,11.4,17,10.8,.76,'cream','roof')
    plinth(0,11.4,19.5,1.53,.16,5)
    push(8,77,'横向遮阳片、顶层柱廊、米色端墙及竖向玻璃缝。参考逸夫馆校方分类照和历史照片，附翼及屋面为推断。')
def mainBuilding():
    # White Main Teaching Building on the Chaoyang campus.
    cube(0,-2.8,.01,88.5,16.1,24.14,'ivory','roof')
    cube(0,5.13,.11,89,1.21,5.29,'sandstone','cream')
    for sign in [-1,1]:
        y=5.43 if sign==1 else -10.93
        for j in range(5):
            z=6.37+3.56*j
            wall((-44,y),(44,y),z,2.34,'shadowglass')
            cube(0,y,z-.44,88,.42,.60,'cream','cream')
        for k in range(29):
            x=-43.4+k*3.1
            cube(x,y+.28*sign,5.16,.88,1.27,18.66,'ivory')
            if k<28:
                cube(x+1.55,y+.037*sign,5.65,.09,.135,17.85,'steel')
                if abs(x+1.55)>9.74:
                    cube(x+1.55,y+.52*sign,1.27,1.75,.23,2.52,'shadowglass')
                    cube(x+1.55,y+.64*sign,3.14,1.75,.19,.11,'silver')
        cube(0,y,23.82,89.98,1.61,.79,'cream','ivory')
    # Rear returns with five vertical bays.
    for side in [-1,1]:
        x=side*39.4
        cube(x,-15,0,9.5,14.5,19.92,'cream','roof')
        for f in range(5):
            z=1.29+f*3.61
            for j in range(4):cube(x+side*4.78,-19.92+j*3.22,z,.27,1.74,2.22,'glass')
        cube(x,-16,20,7.32,7.58,.84,'concrete','pave')
        for j in range(5):
            cube(side*44.34,-2.38,6.45+j*3.52,.22,10.3,2.1,'shadowglass')
            cube(side*44.43,-2.40+j*1.9-3.8,5.47,.31,.67,18.29,'cream')
    # Projecting entrance canopy and four broad stone pilasters.
    cube(0,6.06,.02,17.12,2.02,5.50,'shadowglass')
    for x in [-8.3,-4.86,4.86,8.3]:cube(x,10.03,.22,1.59,2.37,5.71,'sandstone')
    for i in range(3):cube(0,8.67,5.58+i*.35,19.12+i*.65,9.11+i*.28,.40,'sandstone' if i<2 else 'cream')
    cube(0,11.8,6.79,14.3,.42,.67,'maroon')
    for i in range(2):roofUnit(-28+i*56,-2.3,24.24,8.8,7.2,1.18)
    plinth(0,10,20.85,1.80,.21,6)
    push(4,101,'米白立柱向上贯穿五排窗格，石色门廊向前挑出。按朝阳校区雪景与星轨正面重建，后翼未实测。')
