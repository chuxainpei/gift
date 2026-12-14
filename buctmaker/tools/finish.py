"""Add miniature roof seams, vents and field markings to original dual-campus BUCT models.
These details are illustrative, not surveyed. Coordinate order x, height, z.
"""
from pathlib import Path
import json,math,hashlib
base=Path(__file__).resolve().parent.parent
folder=base/'src/scene'
from campus import activity,library,canteen,field,mainBuilding,gymnasium,teachingOne,advanced,scienceTower,yifu,out
from teaching import teachingTwo
for create in [activity,library,canteen,field,mainBuilding,gymnasium,teachingOne,teachingTwo,advanced,scienceTower,yifu]:create()
names='track main-teaching yifu-library technology zizhu-dining advanced-innovation gym teaching-one teaching-two activities changping-library'.split()
source={}
for j,n in enumerate(names):
 faces=out[2**(j+1)]['faces']
 coords=[v for f in faces for v in f[1:]]
 (L,R),(A,B),(D,U)=[(min(a),max(a))for a in zip(*coords)]
 scale=1.46/max(R-L,B-A)
 def vertex(p):return [round(scale*q,6)for q in (p[0]-(R+L)/2,p[2]-D,p[1]-(B+A)/2)]
 source['buct-'+n]=[[mat,*map(vertex,ps)]for mat,*ps in faces]
report={}
for key,F in source.items():
 before=len(F)
 def face(c,*pts):F.append([c,*[[round(v,6)for v in p]for p in pts]])
 def rect(x,z,h,w,d,c):face(c,(x-w/2,h,z-d/2),(x+w/2,h,z-d/2),(x+w/2,h,z+d/2),(x-w/2,h,z+d/2))
 def box(x,z,h,w,d,t,c,top=None):
  p=[(x-w/2,h,z-d/2),(x+w/2,h,z-d/2),(x+w/2,h,z+d/2),(x-w/2,h,z+d/2)]
  for (a,b,e),(j,k,l) in zip(p,p[1:]+p[:1]):face(c,(a,b,e),(j,k,l),(j,h+t,l),(a,h+t,e))
  rect(x,z,h+t,w,d,top or c)
 def path(x1,z1,x2,z2,h,w,c):
  l=math.hypot(x1-x2,z1-z2)
  if l<.0001:return
  u,v=-(z1-z2)*w/(2*l),(x1-x2)*w/(2*l)
  face(c,(x1+u,h,z1+v),(x1-u,h,z1-v),(x2-u,h,z2-v),(x2+u,h,z2+v))
 if key=='buct-track':
  for x in (-.37,0,.37):rect(x,0,.007,.006,.32,'chalk')
  for z in (-.16,.16):rect(0,z,.007,.745,.005,'chalk')
  for i in range(32):
   a,b=i*math.pi/16,(i+1)*math.pi/16;path(.066*math.cos(a),.066*math.sin(a),.066*math.cos(b),.066*math.sin(b),.0075,.005,'chalk')
  for s in (-1,1):
   rect(.264*s,0,.007,.005,.184,'chalk')
   for z in (-.092,.092):rect(.317*s,z,.007,.11,.005,'chalk')
   for z in (-.052,.052):box(.374*s,z,.007,.008,.008,.041,'chalk')
   box(.374*s,0,.047,.008,.112,.007,'chalk')
 elif key=='buct-teaching-two':
  # Roof seam work and tower are modelled directly by teaching.py.
  pass
 else:
  roofs=[f[1:]for f in F if f[0]=='roof' and max(p[1]for p in f[1:])-min(p[1]for p in f[1:])<.0001]
  def area(p):return abs(sum(a[0]*b[2]-a[2]*b[0]for a,b in zip(p,p[1:]+p[:1])))/2
  cap=False
  for p in sorted(roofs,key=area,reverse=True):
   if area(p)<.018:continue
   h=p[0][1]+.0016
   for a,b in zip(p,p[1:]+p[:1]):path(a[0],a[2],b[0],b[2],h,.006,'eaves')
   xs=[a[0]for a in p]
   for i in range(1,24):
    x=min(xs)+.068*i
    if x>=max(xs):break
    zs=sorted(a[2]+(x-a[0])*(b[2]-a[2])/(b[0]-a[0])for a,b in zip(p,p[1:]+p[:1])if min(a[0],b[0])<=x<max(a[0],b[0]))
    for a,b in zip(zs[::2],zs[1::2]):
     if b-a>.021:path(x,a+.004,x,b-.004,h,.004,'join')
     if not cap and b-a>.095 and x<max(xs)-.055:
      cap=True;z=a+(b-a)*.27
      box(x,z,h,.07,.04,.021,'tin','skylight')
      for dx in [-.017,0,.017]:rect(x+dx,z,h+.022,.004,.044,'eaves')
 assert len(F)>=before
 report[key]={'base':before,'added':len(F)-before,'total':len(F),'hash':hashlib.sha256(str(F).encode()).hexdigest()[:14]}
print(json.dumps(source,separators=(',',':')))

