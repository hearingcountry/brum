import json,networkx as nx,math,sys
from shapely.geometry import LineString,Polygon
city=sys.argv[1]
j=city=='jkt'
lon,lat=(106.82294,-6.19514) if city=='hi' else (106.809,-6.226) if j else (112.74,-7.26)
# WGS84 radii of curvature evaluated at the district origin.
phi=math.radians(lat)
e2=0.00669437999014
w=math.sqrt(1-e2*math.sin(phi)**2)
east=math.pi/180*6378137*math.cos(phi)/w
north=math.pi/180*6378137*(1-e2)/w**3
def xy(o):return ((o['lon']-lon)*east,(lat-o['lat'])*north)
data=json.load(open(city+'.json',encoding='utf8'))['elements']
pts={o['id']:xy(o) for o in data if o['type']=='node'}
ways=[o for o in data if o['type']=='way' and all(i in pts for i in o['nodes'])]
G=nx.Graph()
for w in ways:
 t=w.get('tags',{})
 if t.get('highway') not in 'primary secondary tertiary residential unclassified trunk primary_link secondary_link tertiary_link'.split():continue
 for a,b in zip(w['nodes'],w['nodes'][1:]):
  G.add_edge(a,b,d=math.dist(pts[a],pts[b]),name=t.get('name','?'))
def near(x,z):return min(G,key=lambda i:math.dist(pts[i],(x,z)))
def p(i):return tuple(map(round,pts[i]))
if __name__=='__main__':
 for name in sorted(set(v['name'] for a,b,v in G.edges(data=True))):
  ls=[p(a) for a,b,v in G.edges(data=True) if v['name']==name and abs(pts[a][0])<730 and abs(pts[a][1])<780]
  if len(ls)>6:print(name,min(ls),max(ls))
