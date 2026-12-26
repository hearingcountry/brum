from geo import G, city, j, LineString, Polygon, near, nx, p, pts, ways, json, lon, lat, east, north
anchors=[(-4,128),(12,-189),(42,-263),(105,-303),(172,-224),(182,-39),(341,8),(373,51),(173,186),(123,376),(69,428)] if j else [(-322,-445),(116,296),(631,473),(724,85),(393,-30),(399,-272),(-331,-468)]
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
  path=nx.shortest_path(G,near(*a),near(*b),weight='d')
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
 h=num('height') or num('building:levels')*3.6 or (7 if poly.area<200 else 12)
 if dist>155 and h<16:continue
 buildings.append([round(h,1),outline,t.get('name','') if dist<95 else ''])
print('buildings',len(buildings))
def write(name,value):
 (root/name).write_text('// © OpenStreetMap contributors · ODbL 1.0 · see scripts/geo/README.md\nexport default '+json.dumps(value,separators=(',',':'))+';\n',encoding='utf8')
write('packages/shared/src/tracks/'+city+'-line.ts',dict(origin=[lon,lat],metresPerDegree=[east,north],track=track,raw=coords(line.coords)))
write('apps/web/src/render/tracks/'+city+'-city.ts',dict(buildings=buildings,roads=roads,green=green))
