"""Changping Teaching II. Building Office construction film (00:38, 00:47),
Visual BUCT VB20260927689785 / VB20260916427843. Diagrammatic, not surveyed.
x and z run along the two groups of wings; the vertical axis is h.
Use convex footprints; shared boundaries are allowed, overlapping volumes are not.
"""
from campus import face,prism,push,P,wall,cos,sin,pi
from itertools import combinations

def rect(l,r,t,b):
 return [(l,t),(r,t),(r,b),(l,b)]

def overlaps(a,b):
 # Separating axes in plan. Merely touching is not a collision.
 for p in (a,b):
  for (x,z),(u,v) in zip(p,p[1:]+p[:1]):
   nx,nz=z-v,u-x
   A=[x*nx+z*nz for x,z in a];B=[x*nx+z*nz for x,z in b]
   if max(min(A),min(B))>=min(max(A),max(B))-1e-6:return False
 return True

def campusPlan():
 bodies=[];rooms=[]
 def put(name,p,h0,h1,side='brick',top='terrace'):
  assert h1>h0>=0 and len(set(p))==len(p),name
  bodies.append((name,p,h0,h1,side,top))
 def box(name,l,r,t,b,h0,h1,*m):
  assert l<r and t<b,name
  put(name,rect(l,r,t,b),h0,h1,*m)
 def wing(name,l,r,t,b,h,f=4,h0=0,style='room'):
  box(name,l,r,t,b,h0,h,'brick','meadow' if style=='garden' else 'terrace')
  rooms.append((name,l,r,t,b,h0,h,f,style))
  if h0:
   for i,x in enumerate([l+1.3,r-1.3]):
    for j,z in enumerate([t+1.6,b-1.6]):box(name+'-pier-%d%d'%(i,j),x-.55,x+.55,z-.62,z+.62,0,h0,'clay')
 # Separate, edge-butted structures; the corner masses do not intersect the long bars.
 wing('west',-43,-30,-51,-10,20.4)
 wing('west-middle',-43,-30,-10,15,20)
 wing('west-end',-43,-30,28,34,19)
 wing('north',-30,22,-51,-39,19.7)
 wing('north-end',22,31,-51,-39,19.7)
 wing('east',31,42,-44,-9,19)
 wing('east-end',31,42,-9,-4,18.45)
 wing('south',-43,8,34,48,19.8)
 wing('south-bay',8,18,34,48,19.8,3,4.3,'frame')
 wing('west-hall',18,24,33,46,10.65,1,0,'hall')
 wing('east-hall',31,41,-4,18,10.6,1,0,'hall')
 # Two strings of short classrooms and separate, supported garden studios.
 wing('court-nw',-30,-16,-13,0,18.9)
 wing('court-central',-16,-3,-13,0,13.1,2,4.1,'garden')
 wing('court-sw',-30,-8,14,26,18.7)
 wing('court-south',-8,3,14,26,15.1,2,4.2,'garden')
 wing('court-ne',6,23,-39,-27,13.7,2,4.1,'garden')
 wing('court-east',17,29,-22,-8,12.9,2,4,'garden')
 def glasswalk(name,l,r,t,b,low,high):
  box(name,l,r,t,b,low,high,'glass','coping')
  if high-low>2:
   rooms.append((name,l,r,t,b,low,high,1,'link'))
 for k,h in enumerate([4.5,9.25,14]):glasswalk('west-link-'+str(k),-39,-32,15,28,h,h+3.7)
 glasswalk('court-link',-9,-4,0,14,8.2,12.3)
 glasswalk('east-link',29,31,-20,-11,7.7,11.4)
 glasswalk('studio-link',18,23,-27,-22,7.6,11.5)
 glasswalk('south-link',-5,1,26,34,7.8,11.3)
 # Frame at the pedestrian entrance; nothing protrudes into the two lecture halls.
 for i,(l,r,t,b)in enumerate([(24,39,18,20),(24,39,31,33),(24,26,20,31),(37,39,20,31),(26,37,24,25)]):
  box('porch-'+str(i),l,r,t,b,7.35,9.05,'clay','terrace')
 for i,(x,z)in enumerate([(25,19),(38,19),(25,32),(38,32)]):
  box('porch-pier-'+str(i),x-.72,x+.72,z-.79,z+.79,0,7.35,'brick')
 # The diagonal fits the entire gap between the two rows of studios. Edges cut flush
 # at the portal and rear wall instead of extending blindly through other buildings.
 def axis(z):return -10.5+(z+39)*37/57
 def lane(l,r,t,b):return [(axis(t)+l,t),(axis(t)+r,t),(axis(b)+r,b),(axis(b)+l,b)]
 put('diagonal',lane(-1.55,1.55,-39,18),7.35,8.86,'clay','terrace')
 put('diagonal-coping',lane(-1.55,1.55,-39,18),8.86,9.05,'brick','coping')
 for i,z in enumerate([-34,-22,-10,2,14]):
  put('diagonal-pier-'+str(i),lane(-.5,.5,z-.85,z+.85),0,7.35,'brick')
 put('paving',lane(-6.9,-1.72,-39,18),0,.078,'concrete','pave')
 # Square tower sits ON the roof. Trim + clock + roof blocks share only boundary planes.
 tx,tz=-21.8,-7.35
 for i,(a,l,h,s,c)in enumerate([(2.68,18.9,25.3,'clay','terrace'),(3,25.3,25.93,'copper','coping'),(2.39,25.93,28.1,'dark','brick'),(2.96,28.1,33.85,'clay','terrace'),(3.36,33.85,34.4,'copper','copper')]):
  box('clock-'+str(i),tx-a,tx+a,tz-a,tz+a,l,h,s,c)
 for j,(x,z,h) in enumerate([(-37,-39,20.4),(-37,-32,20.4),(-37,-25,20.4),(-37,-18,20.4),(-16,41,19.8),(-23,41,19.8),(-30,41,19.8),(36.5,-31,19),(36.5,-24,19),(36.5,-17,19),(-10,-44,19.7),(-4,-44,19.7)]):
  box('plant-'+str(j),x-1.96,x+1.96,z-1.52,z+1.52,h,h+1.21,'silver','ivory')
  box('grille-'+str(j),x-1.56,x+1.56,z-1.08,z+1.08,h+1.21,h+1.29,'metal','metal')
 for i,(x,z) in enumerate([(-24,-23),(-21,7),(-14,7),(-22,30),(7,-17),(4,8),(11,22),(26.5,-29)]):
  box('bed-'+str(i),x-1.94,x+1.94,z-2.3,z+2.3,0,.54,'coping','garden')
  box('trunk-'+str(i),x-.19,x+.19,z-.23,z+.23,.54,2.26,'shade')
  put('tree-'+str(i),[(x+1.65*cos(j*pi/4),z+2*sin(j*pi/4))for j in range(8)],2.26,4.72,'meadow','garden')
 for A,B in combinations(bodies,2):
  if min(A[3],B[3])-max(A[2],B[2])>1e-5 and overlaps(A[1],B[1]):
   raise ValueError('intersecting structure: '+A[0]+' / '+B[0])
 # Every tower tier, raised studio, pier or overhang needs a bearing.
 for n,p,lo,hi,*_ in bodies:
  if not lo or any(abs(lo-b[3])<1e-5 and overlaps(p,b[1]) for b in bodies):continue
  # Glazed links and the portal cross-beams rest on both end walls, not mid-air.
  def supported(axis,s):
   a,b=zip(*p);along,across=(a,b) if axis==0 else (b,a)
   for nn,pp,ll,hh,*_ in bodies:
    if n==nn or min(hh,hi)-max(ll,lo)<.45:continue
    c,d=zip(*pp);u,v=(c,d)if axis==0 else(d,c)
    if abs((max(u)-min(along))if s==0 else(min(u)-max(along)))<1e-5 and min(max(across),max(v))-max(min(across),min(v))>.3:return True
   return False
  assert any(supported(a,0) and supported(a,1) for a in (0,1)),('not supported',n)
 return bodies,rooms,(tx,tz)

def teachingTwo():
 bodies,rooms,(tx,tz)=campusPlan()
 for n,p,lo,hi,c,k in bodies:prism(p,lo,hi-lo,c,k)
 def surface(l,r,t,b,h,col):
  face(col,*[(x,z,h)for x,z in rect(l,r,t,b)])
 def roof(l,r,t,b,h,grass):
  # Flush inlaid roof joints. No intersecting roof boxes or doubled eaves.
  f=.46
  for x in [l+.15,r-.4]:surface(x,x+.25,t+.12,b-.12,h+.036,'coping')
  for z in [t+.15,b-.4]:surface(l+.4,r-.4,z,z+.25,h+.036,'coping')
  if grass:return
  for i in range(1,round((r-l)/6)):
   x=l+i*(r-l)/round((r-l)/6);surface(x-.066,x+.066,t+f,b-f,h+.025,'seam')
  for i in range(1,round((b-t)/7)):
   z=t+i*(b-t)/round((b-t)/7);surface(l+f,r-f,z-.08,z+.08,h+.025,'seam')
 def apertures(name,axis,sgn,coord,start,end,lo,hi,f,style):
  # Trim complete window strips at adjacent walls. No windows through a return,
  # no red dividers spanning a gap between two otherwise disconnected rooms.
  def point(x,d):
   return (coord+sgn*d,x) if axis==0 else (x,coord+sgn*d)
  def strip(a,b,y,H,col,depth):
   if a<b:wall(point(a,depth),point(b,depth),y,H,col)
  spans=[(start,end)]
  for nn,poly,ll,hh,*_ in bodies:
   if nn==name or min(hi,hh)-max(lo,ll)<.1:continue
   perp=[p[axis]for p in poly];edge=coord+sgn*.065
   if not min(perp)<=edge<=max(perp):continue
   # All architectural neighbours are rectangles except the lane. For the
   # diagonal, intersect with this wall instead of excluding its whole bounds.
   hits=[]
   for A,B in zip(poly,poly[1:]+poly[:1]):
    if abs(A[axis]-B[axis])<1e-7:continue
    u=(edge-A[axis])/(B[axis]-A[axis])
    if 0<=u<=1:hits.append(A[1-axis]+u*(B[1-axis]-A[1-axis]))
   if not hits:continue
   q,r=min(hits)-.1,max(hits)+.1
   spans=[(a,b)for l,h in spans for a,b in [(l,min(q,h)),(max(l,r),h)]if b-a>2.35]
  for start,end in spans:
   if end-start<2.35:continue
   w=end-start;d=(hi-lo)/f
   if style=='frame' and axis==0 and sgn==1 and w>8:
    strip(start+.72,end-.72,lo+1,hi-lo-2.25,'dark',.03)
    strip(start+1.5,end-1.5,lo+1.85,hi-lo-4,'shadowglass',.07)
    for j in range(1,3):strip(start+1.5,end-1.5,lo+1.85+j*(hi-lo-4)/3,.28,'metal',.095)
    for j in range(1,5):
     x=start+1.5+j*(w-3)/5;strip(x-.08,x+.08,lo+1.85,hi-lo-4,'dark',.11)
    continue
   if style=='link':
    strip(start,end,lo,.62,'clay',.04)
    for i in range(1,round(w/1.38)):
     x=start+w*i/round(w/1.38);strip(x-.075,x+.075,lo+.62,d-.62,'dark',.052)
    continue
   gap=.64 if style=='hall' else .9
   pitch=3.12 if style=='hall' else 2.34
   count=max(1,round((w-2*gap)/pitch));pitch=(w-2*gap)/count
   divider=pitch*(.32 if style=='hall' else .163)
   a,b=start+gap+divider,end-gap-divider
   for i in range(f):
    height=d-(3.15 if style=='hall' else 1.48);hh=lo+i*d+(1.71 if style=='hall' else .82)
    strip(a,b,hh,height,'shadowglass',.028)
    strip(a,b,hh+height*.53,.13,'metal',.058)
   for i in range(1,count):
    u=start+gap+pitch*i
    strip(u-divider,u+divider,lo+.16,hi-lo-.39,'brick',.084)
    if i%4==0 and style!='hall':strip(u-divider-.14,u+divider+.14,lo+.4,hi-lo-.86,'clay',.11)
 for name,l,r,t,b,lo,hi,f,style in rooms:
  if style!='link':roof(l,r,t,b,hi,style=='garden')
  for s in (-1,1):
   apertures(name,0,s,(l if s<0 else r),t,b,lo,hi,f,style)
   apertures(name,1,s,(t if s<0 else b),l,r,lo,hi,f,style)
 # Tower roof and clock faces are surface details on the structural tiers.
 for i in range(4):
  a,b=cos(i*pi/2),sin(i*pi/2)
  def pt(h,j,k):return (tx+h*a-j*b,tz+h*b+j*a,k)
  face('maroon' if i%2 else 'brick',pt(3.36,-3.36,34.4),pt(3.36,3.36,34.4),(tx,tz,39.16))
  face('blueglass',pt(2.73,-.53,19),pt(2.73,.53,19),pt(2.73,.53,25.2),pt(2.73,-.53,25.2))
  for radius,depth,col in [(2.5,3.01,'dark'),(2.28,3.12,'white')]:
   face(col,*[pt(depth,radius*cos(k*pi/10),31+radius*sin(k*pi/10)) for k in range(20)])
  for t in range(12):
   q=t*pi/6;dx,dz=cos(q),sin(q)
   face('dark',*[pt(3.22,R*dx-U*dz,31+R*dz+U*dx)for R,U in [(1.83,-.1),(2.13,-.1),(2.13,.1),(1.83,.1)]])
  for q,ll in [(pi/6,1.81),(5*pi/6,1.45)]:
   dx,dz=cos(q),sin(q)
   face('dark',*[pt(3.3,R*dx-U*dz,31+R*dz+U*dx)for R,U in [(-.19,-.17),(ll,-.13),(ll,.13),(-.19,.17)]])
 # Fit the deep plan to the same miniature plinth as the other ten landmarks.
 # This affine fit preserves all separating planes and attachment points.
 for F in P:
  for v in F[1:]:
   v[0]=round(v[0]*1.1,4);v[1]=round(v[1]*.70,4)
 push(512,112,'二教：红砖楼翼、错台内庭、架空连廊和钟塔。')

