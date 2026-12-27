import json,networkx as nx,math,sys
from shapely.geometry import LineString,Polygon
city=sys.argv[1]
j=city=='jkt'
# Projection origin (lon, lat) per district extract.
ORIGINS={'hi':(106.82294,-6.19514),'jkt':(106.809,-6.226),'sby':(112.74,-7.26),
 'kyt':(112.6305,-7.9775),'vet':(112.616,-7.955),'mlb':(110.3655,-7.7925)}
lon,lat=ORIGINS[city]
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
 # The UB campus boulevard is mapped as a service road.
 campus=city=='vet' and t.get('highway')=='service' and t.get('name','').startswith(('Jalan Kampus Universitas Brawijaya','Bundaran Tugu'))
 if not campus and t.get('highway') not in 'primary secondary tertiary residential unclassified trunk primary_link secondary_link tertiary_link'.split():continue
 for a,b in zip(w['nodes'],w['nodes'][1:]):
  G.add_edge(a,b,d=math.dist(pts[a],pts[b]),name=t.get('name','?'))
def near(x,z):return min(G,key=lambda i:math.dist(pts[i],(x,z)))
def p(i):return tuple(map(round,pts[i]))
if __name__=='__main__':
 for name in sorted(set(v['name'] for a,b,v in G.edges(data=True))):
  ls=[p(a) for a,b,v in G.edges(data=True) if v['name']==name and abs(pts[a][0])<730 and abs(pts[a][1])<780]
  if len(ls)>6:print(name,min(ls),max(ls))
