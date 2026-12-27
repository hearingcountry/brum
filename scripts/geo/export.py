from geo import G, city, j, LineString, Polygon, near, nx, p, pts, ways, json, lon, lat, east, north
# Junctions the loop passes, in driving order.
ANCHORS={
 'jkt':[(-4,128),(12,-189),(42,-263),(105,-303),(172,-224),(182,-39),(341,8),(373,51),(173,186),(123,376),(69,428)],
 'sby':[(-322,-445),(116,296),(631,473),(724,85),(393,-30),(399,-272),(-331,-468)],
 # Basuki Rahmat south, around Alun-Alun Merdeka, back by Majapahit and Tugu.
 'kyt':[(-113,-111),(-17,457),(-67,634),(90,678),(130,479),(33,312),(352,16),(325,-56)],
 # Veteran gate, through the UB campus to the Suhat side, back by Panjaitan.
 'vet':[(-289,137),(-181,-285),(-56,-555),(94,-426),(688,186),(393,358),(71,167)],
 # Malioboro to Titik Nol, returning by Suryotomo, Mataram and Abu Bakar Ali.
 'mlb':[(73,-262),(-56,773),(-82,981),(416,996),(397,461),(207,-262)],
}
anchors=ANCHORS.get(city,[])
if city == 'hi':
 import math
 # Join opposite carriageways with two closed-course hairpins.
 def link(a,b):
  x,z=pts[a];u,v=pts[b]
  return [((x+u)/2+(x-u)/2*math.cos(t)-(z-v)/2*math.sin(t),
           (z+v)/2+(z-v)/2*math.cos(t)+(x-u)/2*math.sin(t))
          for t in [math.pi*i/16 for i in range(1,17)]]
 up=nx.shortest_path(G,near(12,376),near(-8,-471),weight='d')
 down=nx.shortest_path(G,near(13,-469),near(36,385),weight='d')
 path=[pts[i] for i in up]+link(up[-1],down[0])+[pts[i] for i in down[1:]]+link(down[-1],up[0])
 path[-1]=path[0]
 line=LineString(path)
 route=[]
else:
 route=[]
 for a,b in zip(anchors,anchors[1:]+anchors[:1]):
  # A later leg may not reuse an earlier one, so the loop cannot cross itself.
  start,end=near(*a),near(*b)
  free=G if city in ('jkt','sby') else nx.restricted_view(G,set(route)-{start,end},[])
  path=nx.shortest_path(free,start,end,weight='d')
  print(p(path[0]),round(nx.path_weight(G,path,'d')),list(dict.fromkeys(G[u][v]['name'].replace('Sudirman Central Business District ','') for u,v in zip(path,path[1:]))))
  route+=path[:-1]
 line=LineString([pts[i] for i in route+[route[0]]])
print(line.length,line.is_simple,[p(i) for i in set(route) if route.count(i)>1][:10])


from pathlib import Path
root=Path(__file__).resolve().parents[2]
assert line.is_simple
def coords(seq):return [[round(x,2),round(y,2)] for x,y in seq]
# Local metre grid. Keep raw OSM centerline separately for comparison.
n=round(line.length/4)
samples=[line.interpolate(i*line.length/n) for i in range(n)]
track=coords([(s.x,s.y) for s in samples])
buildings=[]
roads=[]
green=[]
for w in ways:
 t=w.get('tags',{})
 polygon='building' in t or t.get('leisure')=='park' or t.get('landuse') in ('grass','forest') or t.get('natural')=='water'
 if not polygon and 'highway' not in t:continue
 path=[pts[i] for i in w['nodes']]
 if len(path)<2:continue
 if not polygon:
  ls=LineString(path)
  if ls.distance(line)<180 and t['highway'] in ('primary','secondary','tertiary','residential','service','unclassified','trunk'):
   roads.append([4 if t['highway'] in ('service','residential') else 8,coords(ls.simplify(.45).coords)])
  continue
 if len(path)<4 or path[0]!=path[-1]:continue
 poly=Polygon(path)
 if not poly.is_valid or poly.area<14:continue
 dist=poly.distance(line)
 if dist>360:continue
 outline=coords(poly.simplify(.35).exterior.coords[:-1])
 if len(outline)<3:continue
 if 'building' not in t:
  green.append([int(t.get('natural')=='water'),outline])
  continue
 if dist<7.5:continue
 def num(k):
  try:return float(t.get(k,'').split()[0])
  except (ValueError,IndexError):return 0
 h,levels=num('height'),num('building:levels')
 # A few height tags in the newer areas are impossible (75 m for six floors): trust the floors there.
 if city in ('kyt','vet','mlb') and h>max(48,levels*5):h=0
 h=h or levels*3.6 or (7 if poly.area<200 else 12)
 if dist>155 and h<16:continue
 buildings.append([round(h,1),outline,t.get('name','') if dist<95 else ''])
print('buildings',len(buildings))
def write(name,value):
 (root/name).write_text('// © OpenStreetMap contributors · ODbL 1.0 · see scripts/geo/README.md\nexport default '+json.dumps(value,separators=(',',':'))+';\n',encoding='utf8')
write('packages/shared/src/tracks/'+city+'-line.ts',dict(origin=[lon,lat],metresPerDegree=[east,north],track=track,raw=coords(line.coords)))
write('apps/web/src/render/tracks/'+city+'-city.ts',dict(buildings=buildings,roads=roads,green=green))
