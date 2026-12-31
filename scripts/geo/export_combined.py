import json, math, sys
from pathlib import Path
import networkx as nx
from shapely.geometry import LineString, Polygon

root = Path(__file__).resolve().parents[2]
mode = sys.argv[1]  # 'vetkyt' or 'jkthi'

ORIGINS = {
    'vetkyt': (112.623, -7.966),
    'jkthi': (106.816, -6.210),
}
lon, lat = ORIGINS[mode]
phi = math.radians(lat)
e2 = 0.00669437999014
w = math.sqrt(1 - e2 * math.sin(phi) ** 2)
east = math.pi / 180 * 6378137 * math.cos(phi) / w
north = math.pi / 180 * 6378137 * (1 - e2) / w ** 3

def xy(o):
    return ((o['lon'] - lon) * east, (lat - o['lat']) * north)

data = json.load(open(Path(__file__).resolve().parent / f'{mode}.json', encoding='utf8'))['elements']
pts = {o['id']: xy(o) for o in data if o['type'] == 'node'}
ways = [o for o in data if o['type'] == 'way' and all(i in pts for i in o['nodes'])]

if mode == 'vetkyt':
    G = nx.Graph()
    for w_obj in ways:
        t = w_obj.get('tags', {})
        hw = t.get('highway', '')
        campus = hw == 'service' and t.get('name', '').startswith(('Jalan Kampus Universitas Brawijaya', 'Bundaran Tugu', 'Gerbang Veteran'))
        if not campus and hw not in ('trunk', 'primary', 'secondary', 'tertiary', 'trunk_link', 'primary_link', 'secondary_link', 'tertiary_link'):
            continue
        for a, b in zip(w_obj['nodes'], w_obj['nodes'][1:]):
            G.add_edge(a, b, d=math.dist(pts[a], pts[b]), name=t.get('name', '?'))

    def near_name(x, z, substr=''):
        cands = [n for n in G if any(substr.lower() in G[n][m]['name'].lower() for m in G[n])]
        return min(cands or G, key=lambda i: math.dist(pts[i], (x, z)))

    anchors = [
        near_name(-1061, -1080, 'Gerbang Veteran'),
        near_name(-953, -1502, 'Bundaran Tugu'),
        near_name(-828, -1772, 'Kampus Universitas Brawijaya'),
        near_name(-678, -1643, 'M. T. Haryono'),
        near_name(-84, -1031, 'Donald Isaac Panjaitan'),
        near_name(250, -500, 'Donald Isaac Panjaitan'),
        near_name(520, 400, 'Slamet Riyadi'),
        near_name(715, 1180, 'Basuki Rachmat'),
        near_name(835, 1680, 'Basuki Rachmat'),
        near_name(500, 1520, 'Jalan Kawi'),
        near_name(-250, 1080, 'Jalan Besar Ijen'),
        near_name(50, 300, 'Jalan Besar Ijen'),
        near_name(-153, -660, 'Jalan Bandung'),
        near_name(-720, -880, 'Jalan Veteran'),
    ]
    route = []
    for s, e in zip(anchors, anchors[1:] + anchors[:1]):
        free = nx.restricted_view(G, set(route) - {s, e}, [])
        p = nx.shortest_path(free, s, e, weight='d')
        route += p[:-1]
    line = LineString([pts[i] for i in route + [route[0]]])
else:
    # Jakarta SCBD - Sudirman - Bundaran HI directed dual carriageway
    Gd = nx.DiGraph()
    for w_obj in ways:
        t = w_obj.get('tags', {})
        hw = t.get('highway', '')
        if hw != 'primary':
            continue
        ow = t.get('oneway', 'no')
        for a, b in zip(w_obj['nodes'], w_obj['nodes'][1:]):
            d = math.dist(pts[a], pts[b])
            if ow != '-1':
                Gd.add_edge(a, b, d=d, name=t.get('name', '?'))
            if ow not in ('yes', '1', 'true'):
                Gd.add_edge(b, a, d=d, name=t.get('name', '?'))

    G_sud = nx.DiGraph([(u, v, d) for u, v, d in Gd.edges(data=True) if 'Sudirman' in d['name']])
    nb_s = min([n for n in G_sud if abs(pts[n][1] - 1150) < 120 and any(nx.has_path(G_sud, n, e) for e in G_sud if abs(pts[e][1] + 1450) < 120)], key=lambda i: pts[i][0])
    nb_e = min([e for e in G_sud if abs(pts[e][1] + 1450) < 120 and nx.has_path(G_sud, nb_s, e)], key=lambda i: pts[i][0])
    up = nx.shortest_path(G_sud, nb_s, nb_e, weight='d')

    G_sud_dn = nx.restricted_view(G_sud, set(up), [])
    sb_s = max([n for n in G_sud_dn if abs(pts[n][1] + 1450) < 120 and any(nx.has_path(G_sud_dn, n, e) for e in G_sud_dn if abs(pts[e][1] - 1150) < 120)], key=lambda i: pts[i][0])
    sb_e = max([e for e in G_sud_dn if abs(pts[e][1] - 1150) < 120 and nx.has_path(G_sud_dn, sb_s, e)], key=lambda i: pts[i][0])
    down = nx.shortest_path(G_sud_dn, sb_s, sb_e, weight='d')

    def link(a, b):
        x, z = pts[a]
        u, v = pts[b]
        return [
            ((x + u) / 2 + (x - u) / 2 * math.cos(t) - (z - v) / 2 * math.sin(t),
             (z + v) / 2 + (z - v) / 2 * math.cos(t) + (x - u) / 2 * math.sin(t))
            for t in [math.pi * i / 16 for i in range(1, 17)]
        ]

    path = [pts[i] for i in up] + link(up[-1], down[0]) + [pts[i] for i in down[1:]] + link(down[-1], up[0])
    path[-1] = path[0]
    line = LineString(path)

assert line.is_simple, f'{mode} line is not simple!'
print(mode, 'length:', round(line.length, 2), 'simple:', line.is_simple)

def coords(seq):
    return [[round(x, 2), round(y, 2)] for x, y in seq]

n = round(line.length / 4)
samples = [line.interpolate(i * line.length / n) for i in range(n)]
track = coords([(s.x, s.y) for s in samples])

buildings = []
roads = []
green = []
for w_obj in ways:
    t = w_obj.get('tags', {})
    polygon = 'building' in t or t.get('leisure') == 'park' or t.get('landuse') in ('grass', 'forest') or t.get('natural') == 'water'
    if not polygon and 'highway' not in t:
        continue
    path_pts = [pts[i] for i in w_obj['nodes']]
    if len(path_pts) < 2:
        continue
    if not polygon:
        ls = LineString(path_pts)
        if ls.distance(line) < 180 and t['highway'] in ('primary', 'secondary', 'tertiary', 'residential', 'service', 'unclassified', 'trunk'):
            roads.append([4 if t['highway'] in ('service', 'residential') else 8, coords(ls.simplify(0.45).coords)])
        continue
    if len(path_pts) < 4 or path_pts[0] != path_pts[-1]:
        continue
    poly = Polygon(path_pts)
    if not poly.is_valid or poly.area < 14:
        continue
    dist = poly.distance(line)
    if dist > 360:
        continue
    outline = coords(poly.simplify(0.35).exterior.coords[:-1])
    if len(outline) < 3:
        continue
    if 'building' not in t:
        green.append([int(t.get('natural') == 'water'), outline])
        continue
    if dist < 7.5:
        continue
    def num(k):
        try:
            return float(t.get(k, '').split()[0])
        except (ValueError, IndexError):
            return 0
    h, levels = num('height'), num('building:levels')
    if mode == 'vetkyt' and h > max(48, levels * 5):
        h = 0
    h = h or levels * 3.6 or (7 if poly.area < 200 else 12)
    if dist > 155 and h < 16:
        continue
    buildings.append([round(h, 1), outline, t.get('name', '') if dist < 95 else ''])

print(mode, 'buildings:', len(buildings), 'roads:', len(roads), 'green:', len(green))

def write(name, value):
    (root / name).write_text('// © OpenStreetMap contributors · ODbL 1.0 · see scripts/geo/README.md\nexport default ' + json.dumps(value, separators=(',', ':')) + ';\n', encoding='utf8')

write(f'packages/shared/src/tracks/{mode}-line.ts', dict(origin=[lon, lat], metresPerDegree=[east, north], track=track, raw=coords(line.coords)))
write(f'apps/web/src/render/tracks/{mode}-city.ts', dict(buildings=buildings, roads=roads, green=green))
