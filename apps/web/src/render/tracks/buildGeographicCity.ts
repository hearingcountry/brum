import { shopGlass } from './shopGlass';
import { canopyMaterial } from './canopy';
import { addHiLandmarks } from './hiLandmarks';
import * as THREE from 'three';
import { formulaBrakeBoards, type CircuitDef, type CircuitId, type RaceMode, type TrackSpline } from '@brum/shared';
import type { WorldTrackBuild } from '../../contracts';
import { buildTrackRoadMesh, placeOnSpline } from './trackGeometry';
import { createAstraFacadeMaterial, createColonialFacadeTexture, createSkyscraperFacadeTexture, createSignTexture, createWetStreak, getGroundTexture, isSharedTexture } from '../materials/paperMaterials';
import hiCity from './hi-city';
import { buildBundaranHIFountain } from './buildJakartaSCBD';
import jakarta from './jkt-city';
import surabaya from './sby-city';
import { Kit, addTiled, type City, type Dressing, type Ring } from './kit';
import { buildTrackside } from './trackside';
import { KAYUTANGAN } from './landmarks/kayutangan';
import { VETERAN } from './landmarks/veteran';
import { MALIOBORO } from './landmarks/malioboro';
import { TUNJUNGAN } from './landmarks/tunjungan';
import { IJEN } from './landmarks/ijen';

const DRESSING: Partial<Record<CircuitId, Dressing>> = {
  'surabaya-tunjungan': TUNJUNGAN, 'malang-kayutangan': KAYUTANGAN,
  'malang-veteran': VETERAN, 'malang-vet-kyt': IJEN, 'jogja-malioboro': MALIOBORO,
};
import kayutangan from './kyt-city';
import veteran from './vet-city';
import vetkyt from './vetkyt-city';
import jkthi from './jkthi-city';
import malioboro from './mlb-city';

const SHOPS = ['KEDAI KOPI','APOTEK','SOTO AYAM','TOKO BUKU','BAKMI','ROTI BAKAR'];
const SHOP_COLORS = ['#65342b','#146049','#974228','#213649'];

// Batch by surface, never by building. Coordinates are local east / south metres.
class Batch {
  xyz: number[] = [];
  uv: number[] = [];
  point([x,z]: [number,number], y: number, u = 0, v = 0) {
    this.xyz.push(x,y,z);
    this.uv.push(u,v);
  }
  fill(ring: Ring, y: number, ridgeBoost = 0) {
    if (ridgeBoost > 0 && ring.length >= 3) {
      // Hipped/pitched roof converging to footprint centroid for authentic Indonesian roof silhouettes
      let cx = 0;
      let cz = 0;
      for (const [x, z] of ring) { cx += x; cz += z; }
      cx /= ring.length;
      cz /= ring.length;
      const apex: [number, number] = [cx, cz];
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i]!;
        const b = ring[(i + 1) % ring.length]!;
        this.point(a, y, 0, 0);
        this.point(b, y, 1, 0);
        this.point(apex, y + ridgeBoost, 0.5, 1);
      }
      return;
    }
    const points = ring.map(([x,z]) => new THREE.Vector2(x,z));
    for (const face of THREE.ShapeUtils.triangulateShape(points, [])) {
      for (const index of face.reverse()) this.point(ring[index]!, y);
    }
  }
  add(root: THREE.Group, material: THREE.MeshStandardMaterial) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.xyz, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    geo.computeVertexNormals();
    material.side = THREE.DoubleSide;
    const mesh = new THREE.Mesh(geo, material);
    mesh.receiveShadow = true;
    mesh.castShadow = !!material.map;
    root.add(mesh);
  }
}

export function buildGeographicCity(circuit: CircuitDef, spline: TrackSpline, mode: RaceMode = 'arcade'): WorldTrackBuild {
  const root = new THREE.Group();
  const j = circuit.cityId === 'jakarta';
  const hi = circuit.id === 'jakarta-hi';
  const isJkthi = circuit.id === 'jakarta-scbd-hi';
  const isIjenTrack = circuit.id === 'malang-vet-kyt';
  const inIjenZone = (x: number, z: number) =>
    isIjenTrack && x >= -275 && x <= 35 && z >= 395 && z <= 1095;
  const fountain = (hi || isJkthi) ? buildBundaranHIFountain('#45576c') : null;
  if (fountain) {
    if (isJkthi) fountain.group.position.set(779.1, 0, -1660.3);
    else fountain.group.position.set(11, 0, -17);
    root.add(fountain.group);
  }
  // Fictional circuits have no OSM city: an empty City leaves only the road, ground and trackside.
  const city = (({ 'jakarta-hi': hiCity, 'jakarta-scbd': jakarta, 'jakarta-scbd-hi': jkthi, 'surabaya-tunjungan': surabaya,
    'malang-kayutangan': kayutangan, 'malang-veteran': veteran, 'malang-vet-kyt': vetkyt, 'jogja-malioboro': malioboro }) as Partial<Record<CircuitId, unknown>>)[circuit.id] as City | undefined
    ?? { buildings: [], roads: [], green: [] };
  root.add(buildTrackRoadMesh(circuit, spline).group);
  const solid = (color: string) => new THREE.MeshStandardMaterial({ color });
  // Malang and Yogyakarta: warmer ground, painted ruko at every height, no glass curtain walls.
  const district = circuit.cityId === 'malang' || circuit.cityId === 'jogja';
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(4000,4000),
    solid(j ? '#718479' : circuit.id === 'malang-veteran' ? '#8c9474' : district ? '#978a76' : '#aca390'));
  (ground.material as THREE.MeshStandardMaterial).map = getGroundTexture();
  ground.rotation.x = -Math.PI/2;
  ground.receiveShadow = true;
  ground.position.y = -0.42;
  root.add(ground);
  const park = new Batch(), water = new Batch(), streets = new Batch();
  for (const [wet, ring] of city.green) (wet ? water : park).fill(ring, wet ? -0.32 : -0.36);
  park.add(root,solid('#527849'));
  water.add(root,solid('#437987'));
  for (const [width,path] of city.roads) {
    for (let i=1; i<path.length; i++) {
      const [x,z]=path[i-1]!, [a,b]=path[i]!;
      const scale=width/2/(Math.hypot(a-x,b-z)||1);
      const dx=(b-z)*scale, dz=(x-a)*scale;
      streets.fill([[x+dx,z+dz],[a+dx,b+dz],[a-dx,b-dz],[x-dx,z-dz]], -0.25);
    }
  }
  streets.add(root,solid('#565b5f'));
  const roofs = [new Batch(),new Batch(),new Batch(),new Batch()];
  const finishes = [
    createSkyscraperFacadeTexture('#39617A','#92ADBE',0.2,2),
    createSkyscraperFacadeTexture('#274F5A','#CDB794',0.18,4),
    createColonialFacadeTexture('#F3E3CD','#284937',2),
    createColonialFacadeTexture('#D7BA98','#50413C',3),
    createSkyscraperFacadeTexture('#507989','#5d7483',0.05,11),
    createSkyscraperFacadeTexture('#738997','#e5e0d4',0.07,13),
    ...(district ? [['#CFE0D8','#2F5B52'],['#F0C3AC','#6B3B34'],['#BFD3E6','#2C4A6B'],['#EBD590','#4D5A33']]
      .map(([wall,shutter],i)=>createColonialFacadeTexture(wall!,shutter!,i+4)) : []),
  ];
  const walls = finishes.map(()=>new Batch());
  // Sample a sparse spatial index once. Only detail frontages visible from the road.
  const cells = new Map<string, THREE.Vector2[]>();
  for (let i = 0; i < spline.length; i += 12) {
    const {pos} = spline.sample(i);
    const key = Math.floor(pos.x / 48) + ',' + Math.floor(pos.z / 48);
    const points = cells.get(key) ?? [];
    points.push(new THREE.Vector2(pos.x, pos.z));
    cells.set(key, points);
  }
  const details: [THREE.Matrix4, string][] = [];
  const fixture = new THREE.Object3D();
  const windows = new Batch();
  // One instanced board per shop variant: hundreds of facades share a handful of textures.
  const shopBoards = new Map<string, THREE.Matrix4[]>();
  function frontage(a: [number,number], b: [number,number], h: number, id: number, tower: boolean, isLandmark: boolean) {
    const x = (a[0]+b[0])/2, z = (a[1]+b[1])/2;
    const width = Math.hypot(b[0]-a[0],b[1]-a[1]);
    if (width < 4 || h < 4) return;
    const tx = (b[0]-a[0])/width, tz = (b[1]-a[1])/width;
    let distance = 46, side = 0;
    for (let i=-1;i<=1;i++) for (let k=-1;k<=1;k++) {
      const key = (Math.floor(x/48)+i)+','+(Math.floor(z/48)+k);
      for (const point of cells.get(key) ?? []) {
        const dx=point.x-x, dz=point.y-z, d=Math.hypot(dx,dz);
        const normal=dx*tz-dz*tx;
        if (d<distance && Math.abs(normal)>d*0.72) {
          distance=d; side=Math.sign(normal);
        }
      }
    }
    if (!side) return;
    fixture.rotation.y = Math.atan2(-tz,tx);
    const box = (u:number,y:number,offset:number,w:number,height:number,depth:number,color:string) => {
      fixture.position.set(x+tx*u+tz*offset*side,y,z+tz*u-tx*offset*side);
      fixture.scale.set(w,height,depth);
      fixture.updateMatrix();
      details.push([fixture.matrix.clone(),color]);
    };
    const accent = tower ? '#c6d2d9' : '#f2e4c9';
    // Street-level commercial strips: only on non-landmark low/mid-rise buildings in Arcade mode (never on Ijen colonial boulevard)
    if (!tower && !isLandmark && !inIjenZone(x, z) && mode !== 'formula' && h <= 18 && width > 8 && distance < 30 && id % 3 === 0 && h > 6) {
      const idx=(id+Math.floor(width))%SHOPS.length;
      fixture.rotation.y=Math.atan2(tz*side,-tx*side);
      fixture.position.set(x+tz*side*.62,4.72,z-tx*side*.62);
      fixture.scale.set(1,1,1);
      fixture.updateMatrix();
      const key=idx+'|'+SHOP_COLORS[idx%4];
      const boards=shopBoards.get(key) ?? [];
      boards.push(fixture.matrix.clone());
      shopBoards.set(key,boards);
      fixture.rotation.y=Math.atan2(-tz,tx);
      box(0,4.72,.32,6.15,1.6,.53,'#273137');
    }
    if (!isLandmark && !tower) {
      // Recessed glazing, piers and rain canopies for shophouses / low-rise buildings
      box(0,1.74,0.06,width,3.52,0.12,'#48382e');
      const bays = Math.ceil(width/3.2);
      for(let i=0;i<=bays;i++){
        const u=width*(i/bays-0.5);
        box(u,1.87,0.19,0.28,3.74,0.32,accent);
        if(i===bays) continue;
        const span=width/bays;
        const mid=u+span/2;
        const tile=(id*7+Math.floor(i/2)*3)%4;
        const edge=(along:number):[number,number]=>[
          x+tx*along+tz*.16*side,z+tz*along-tx*.16*side
        ];
        const left=edge(mid-side*(span/2-.12)), right=edge(mid+side*(span/2-.12));
        const lo=(tile+.01)/4, hi=(tile+.99)/4;
        windows.point(left,.26,lo,0); windows.point(right,.26,hi,0); windows.point(right,3.23,hi,1);
        windows.point(left,.26,lo,0); windows.point(right,3.23,hi,1); windows.point(left,3.23,lo,1);
        box(mid,.28,.26,span-.22,.19,.48,accent);
        box(mid,3.31,.24,span-.22,.1,.38,'#e4c49a');
      }
      box(0,3.77,0.68,width,0.24,1.35,['#994936','#325b51','#b78338'][id%3]!);
    } else if (tower) {
      // Clean podium glass + sun-breaker canopy (like Sudirman / Bundaran HI towers)
      box(0,2.2,0.08,width,4.2,0.14,'#183545');
      box(0,4.55,0.65,width,0.28,1.3,'#4a5c68');
    }
    box(0,h,0.12,width,0.38,0.48,accent);
    if(tower){
      for(let level=14;level<h-3;level+=14) box(0,level,0.08,width,0.42,0.30,'#7e95a0');
      if(h>30) for(const u of [-0.48,0.48]) box(width*u,h/2+2,0.17,0.42,h-4,0.42,accent);
    } else {
      box(0,h-0.55,0.18,width,0.18,0.44,accent);
    }
  }
  const landmarks = /^(Pacific Place Mall|Equity Tower|Bursa Efek Jakarta|Gedung Artha Graha|Pacific Century Place|Tunjungan Hotel|Gedung Grahadi|Museum Surabaya|Balai Pemuda|Pasar Tunjungan|DoubleTree)/;
  if (hi) addHiLandmarks(details);
  const dressing = DRESSING[circuit.id];
  city.buildings.forEach(([height,ring,name],id) => {
    if (name && dressing?.replaces?.test(name)) return;
    if (hi && name === 'Wisma Nusantara') return;
    if (hi && name === 'Grand Hyatt Jakarta') height = 22;
    // Attach a sign to an actual long facade facing the closest racing street.
    const hotel = name === 'Hotel Indonesia Kempinski';
    if (hotel) {
      // South-facing canopy aligned with the south wing on the Sudirman approach.
      const sign=createSignTexture('HOTEL INDONESIA','KEMPINSKI · JAKARTA',{
        style:'heritage',bg:'#172b3c',fg:'#ffe1a4',width:1024,height:224});
      const panel=new THREE.Mesh(new THREE.PlaneGeometry(32,7),new THREE.MeshBasicMaterial({map:sign}));
      panel.position.set(-47,11,76.2);
      const canopy=new THREE.Mesh(new THREE.BoxGeometry(36,0.65,8),solid('#ded3b9'));
      canopy.position.set(-47,6.5,79);
      root.add(panel,canopy);
      for(let x=-63;x<=-31;x+=8){
        const column=new THREE.Mesh(new THREE.CylinderGeometry(.32,.45,7,10),solid('#d7cabc'));
        column.position.set(x,3,82);
        root.add(column);
      }
      return;
    }
    if (landmarks.test(name)) {
      let best = Infinity;
      let face: { x:number; z:number; yaw:number; width:number } | undefined;
      ring.forEach(([x,z],i)=>{
        const [bx,bz]=ring[(i+1)%ring.length]!;
        const width=Math.hypot(bx-x,bz-z);
        if(width<6)return;
        const mx=(x+bx)/2, mz=(z+bz)/2;
        for(const {pos} of spline.samples){
          const dx=pos.x-mx,dz=pos.z-mz;
          const distance=Math.hypot(dx,dz);
          if(distance>=best)continue;
          const facing=((bz-z)*dx-(bx-x)*dz)/width;
          if(Math.abs(facing)<distance*0.85)continue;
          best=distance;
          const sign=Math.sign(facing);
          face={x:mx,z:mz,yaw:Math.atan2(sign*(bz-z),sign*(x-bx)),width:Math.min(16,width*0.92)};
        }
      });
      if(face){
        const title=name.startsWith('Museum Surabaya')?'SIOLA':name.split(' (')[0]!;
        const map=createSignTexture(title.toUpperCase(),circuit.city.toUpperCase(),{
          style:'heritage',bg:'#172736',fg:'#fff4da',width:768,height:144});
        const board=new THREE.Mesh(new THREE.PlaneGeometry(face.width,face.width*144/768),new THREE.MeshBasicMaterial({map}));
        board.rotation.y=face.yaw;
        board.position.set(face.x+0.2*Math.sin(face.yaw),Math.min(9,height-1.7),face.z+0.2*Math.cos(face.yaw));
        root.add(board);
      }
    }
    // Break uniform 7 m / 12 m OSM fallback blocks into realistic varied skyline heights
    let h = height;
    if (h === 7 || h === 12) {
      const hRand = ((id * 2654435761) >>> 0) / 4294967296;
      if (j && h === 12) h = 18 + Math.round(hRand * 44);
      else if (h === 12) h = 10.5 + Math.round(hRand * 9 * 2) / 2;
      else h = 6.2 + Math.round(hRand * 4.5 * 2) / 2;
    }
    const isLandmark = Boolean(name && landmarks.test(name));
    const ijenBuilding = ring.length > 0 && inIjenZone(ring[0]![0], ring[0]![1]);
    const tower = h >= 24 || j;
    const finish = hi && name === 'Menara BCA' ? 0 : hi && name === 'The Plaza' ? 1 :
      hi && name === 'Mandarin Oriental' ? 4 : ijenBuilding ? 2 + (id % 2) :
      district ? [2,3,6,7,8,9][id%6]! :
      tower ? (id%4<2?id%2:4+id%2) : 2+id%2;
    const wall=walls[finish]!;
    // Hipped/pitched terracotta & slate roofs on low/mid-rise buildings; flat + mechanical penthouse on towers
    const ridgeBoost = tower ? 0 : Math.min(2.6, 1.1 + (id % 4) * 0.42);
    roofs[tower?0:district?[1,2,1,3][id%4]!:1]!.fill(ring, h, ridgeBoost);
    if (tower && ring.length >= 3) {
      let cx = 0; let cz = 0;
      for (const [rx, rz] of ring) { cx += rx; cz += rz; }
      cx /= ring.length; cz /= ring.length;
      fixture.position.set(cx, h + 1.4, cz);
      fixture.rotation.set(0, (id % 4) * 0.4, 0);
      fixture.scale.set(6 + (id % 5) * 1.4, 2.8, 5 + (id % 3) * 1.2);
      fixture.updateMatrix();
      details.push([fixture.matrix.clone(), '#6d7a84']);
    }
    for(let i=0;i<ring.length;i++){
      const a=ring[i]!, b=ring[(i+1)%ring.length]!;
      frontage(a, b, h, id, tower, isLandmark);
      const u=Math.hypot(a[0]-b[0],a[1]-b[1])/(tower?24:14);
      const v=h/(tower?42:10);
      wall.point(a,-0.5); wall.point(b,-0.5,u); wall.point(b,h,u,v);
      wall.point(a,-0.5); wall.point(b,h,u,v); wall.point(a,h,0,v);
    }
  });
  if(windows.xyz.length) windows.add(root,shopGlass());
  for (const [key,boards] of shopBoards) {
    const [idx,bg]=key.split('|');
    const map=createSignTexture(SHOPS[Number(idx)]!,circuit.city.toUpperCase(),{
      style:'heritage',bg:bg!,fg:'#ffefca',width:512,height:128});
    const signs=new THREE.InstancedMesh(new THREE.PlaneGeometry(6,1.5),new THREE.MeshBasicMaterial({map}),boards.length);
    boards.forEach((matrix,i)=>signs.setMatrixAt(i,matrix));
    root.add(signs);
  }
  addTiled(root,new THREE.BoxGeometry(),solid('#ffffff'),details,false,true);
  const astraSpecs: [number, string, boolean, number][] = [
    [3, '#d7e9f5', true, 5.5],   // 0: modern blue glass tower
    [5, '#efe4d0', true, 5.5],   // 1: warm champagne glass tower
    [2, '#f7ead6', false, 3.6],  // 2: cream colonial shuttered
    [4, '#e7d0b3', false, 3.6],  // 3: warm ochre colonial
    [3, '#c7dde8', true, 5.5],   // 4: cool silver-blue tower
    [5, '#e8eef2', true, 5.5],   // 5: bright penthouse tower
    ...(district ? [
      [1, '#e1efe8', false, 3.6] as [number, string, boolean, number], // 6: mint balcony flats
      [0, '#f3d3c2', false, 3.6] as [number, string, boolean, number], // 7: coral classic
      [2, '#d5e4f0', false, 3.6] as [number, string, boolean, number], // 8: sky colonial
      [4, '#f0e0aa', false, 3.6] as [number, string, boolean, number], // 9: butter heritage
    ] : []),
  ];
  walls.forEach((wall, i) => {
    const [row, tint, isGlass, bayScale] = astraSpecs[i] ?? [0, '#ffffff', false, 4.0];
    wall.add(root, createAstraFacadeMaterial(row, tint, isGlass, bayScale));
  });
  roofs[0]!.add(root,solid('#899196'));
  ['#a65d48','#874536','#8d9391'].forEach((color,i)=>{
    if(roofs[i+1]!.xyz.length) roofs[i+1]!.add(root,solid(color));
  });

  const kit = new Kit(root, circuit, spline, city);
  // A verge offset from one stretch can land on another at corners and roundabouts.
  const onRoad=(obj:THREE.Object3D,margin=8.4)=>kit.distanceToTrack(obj.position.x,obj.position.z)<margin;
  // Verge furniture follows actual chainage, independently of the map origin.
  const count=Math.floor(spline.length/25);
  const dummy=new THREE.Object3D();
  // Multi-lobed crowns, staggered on opposite verges. All instances are deterministic.
  const foliage = new THREE.InstancedMesh(new THREE.PlaneGeometry(4.9,3.7),canopyMaterial(),count*10);
  const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.14,0.24,4.6,7),solid('#62513d'),count*2);
  const poles = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.065,0.14,6.4,7),solid('#34414a'),count*2);
  const lamp = new THREE.MeshStandardMaterial({color:0xffebbc,emissive:0xffc579,emissiveIntensity:1.6});
  const lights = new THREE.InstancedMesh(j ? new THREE.BoxGeometry(.42,.2,1.3) : new THREE.SphereGeometry(.36,10,8), lamp,count*2);
  const palette = ['#547644','#759651','#acb758','#879e51','#648449'];
  for(let i=0;i<count*2;i++){
    const side = i%2 ? 1 : -1;
    const s = (i+.5)*spline.length/(2*count);
    const center=spline.sample(s+10).pos;
    const clearPlaza=(hi && Math.hypot(center.x-11,center.z+17)<118) || inIjenZone(center.x, center.z);
    dummy.scale.setScalar(1);
    placeOnSpline(dummy,spline,s,side*9.15,3.2);
    if(onRoad(dummy) || inIjenZone(dummy.position.x, dummy.position.z)) dummy.scale.setScalar(0);
    dummy.updateMatrix(); poles.setMatrixAt(i,dummy.matrix);
    dummy.position.y+=3.2; dummy.updateMatrix(); lights.setMatrixAt(i,dummy.matrix);
    const size=0.85+0.36*Math.sin(i*17.3)**2;
    placeOnSpline(dummy,spline,s+10,side*9.8,2.13);
    const hideTree=clearPlaza || onRoad(dummy);
    dummy.scale.setScalar(hideTree?0:1);
    dummy.updateMatrix(); trunks.setMatrixAt(i,dummy.matrix);
    const origin=dummy.position.clone();
    for(let k=0;k<5;k++){
      const angle=i*2.39+k*1.23;
      const radius=k===4?0:size*1.2;
      dummy.position.copy(origin).add(new THREE.Vector3(radius*Math.cos(angle),2.5+(k===4?1.35:0.38*Math.sin(angle)),radius*Math.sin(angle)));
      dummy.rotation.set(0.13,angle,0.17);
      dummy.scale.set(size,size,size);
      if(hideTree) dummy.scale.setScalar(0);
      dummy.updateMatrix();
      foliage.setMatrixAt(i*5+k,dummy.matrix);
      foliage.setColorAt(i*5+k,new THREE.Color(!j && i%6===0 ? ['#cc7c97','#edacc0','#df8c99'][k%3]! : palette[(i+k)%5]!));
    }
  }
  foliage.castShadow=true;
  foliage.receiveShadow=true;
  root.add(foliage,trunks,poles,lights);
  // Each street lamp smears across the near lane while the road is wet.
  const streak=createWetStreak('#ffbd6e',1.5,9);
  const wet=new THREE.InstancedMesh(streak.geometry,streak.material,count*2);
  for(let i=0;i<count*2;i++){
    placeOnSpline(dummy,spline,(i+.5)*spline.length/(2*count)-3,(i%2?1:-1)*5.4,.03);
    dummy.scale.setScalar(1);
    dummy.updateMatrix(); wet.setMatrixAt(i,dummy.matrix);
  }
  wet.visible=false;
  root.add(wet);
  // Trackside marshals, spectators and alternating safety panels at braking zones.
  const crowd: [THREE.Matrix4,string][]=[];
  const rail: [THREE.Matrix4,string][]=[];
  function furniture(batch: typeof rail, s:number, lateral:number, height:number,
      w:number,h:number,d:number,color:string){
    dummy.scale.set(w,h,d);
    placeOnSpline(dummy,spline,s,lateral,height);
    // Long straight segments cut the inside of tight bends, so test both ends too.
    for(const end of [-d/2,0,d/2]){
      const x=dummy.position.x+Math.sin(dummy.rotation.y)*end, z=dummy.position.z+Math.cos(dummy.rotation.y)*end;
      if(kit.distanceToTrack(x,z)<7.6) return;
    }
    dummy.updateMatrix();
    batch.push([dummy.matrix.clone(),color]);
  }
  // One countdown per distinct turn, placed upstream on the outside verge.
  let lastTurn=-180;
  for(let s=0;s<spline.length;s+=8){
    const entry=spline.sample(s), exit=spline.sample(s+36);
    const dot=entry.tangent.x*exit.tangent.x+entry.tangent.z*exit.tangent.z;
    if(dot>0.83 || s-lastTurn<135) continue;
    lastTurn=s;
    const outside=entry.right.x*exit.tangent.x+entry.right.z*exit.tangent.z>0?-1:1;
    for(let k=0;k<18;k++){
      const station=s-40+k*2.5;
      furniture(rail,station,outside*7.85,.55,.38,1.1,2.49,k%6<3?'#b52c27':'#e6e4de');
      furniture(rail,station,outside*7.85,1.17,.12,.08,2.51,'#394654');
      for(let u=0;u<2;u++){
        const at=station+u*1.14;
        const lateral=outside*(9.65+.48*Math.sin(at));
        const scale=.94+.1*Math.sin(4*at);
        furniture(crowd,at,lateral,1.23*scale,.49,.75*scale,.48,
          ['#e67722','#1c4960','#f5eed9','#98383b','#36434c'][(k+u)%5]!);
        furniture(crowd,at,lateral,1.74*scale,.33,.39,.34,k%3?'#bb8057':'#8f573b');
        furniture(rail,at,lateral,.54*scale,.27,.95*scale,.35,'#263043');
      }
    }
    for(const distance of [100,50]){
      const map=createSignTexture(String(distance),outside>0?'◀ ◀':'▶ ▶',{
        style:'heritage',width:256,height:192,bg:'#ffda42',fg:'#111927'});
      const marker=new THREE.Mesh(new THREE.PlaneGeometry(2.25,1.65),new THREE.MeshBasicMaterial({map}));
      placeOnSpline(marker,spline,s+18-distance,outside*8.25,1.45,Math.PI);
      if(!onRoad(marker,7.6)) root.add(marker);
    }
  }
  // Formula only (P3-09): calibrated boards before each corner entry, outside the Formula wall (8.8 m).
  for (const board of formulaBrakeBoards(circuit.id, mode, spline)) {
    const entry=spline.sample(board.cornerS), exit=spline.sample(board.cornerS+36);
    const outside=entry.right.x*exit.tangent.x+entry.right.z*exit.tangent.z>0?-1:1;
    const map=createSignTexture(String(board.distanceM),outside>0?'◀ ◀':'▶ ▶',{
      style:'heritage',width:256,height:192,bg:'#ffda42',fg:'#111927'});
    const marker=new THREE.Mesh(new THREE.PlaneGeometry(2.25,1.65),new THREE.MeshBasicMaterial({map}));
    placeOnSpline(marker,spline,board.s,outside*9.6,1.45,Math.PI);
    root.add(marker);
  }
  // Planter edges, low hedges and steel pedestrian fences.
  for(let i=0;i<count;i++){
    const at=i*spline.length/count;
    const side=i%2?1:-1;
    if(i%3===0){
      furniture(rail,at,side*10.65,.43,.96,.58,6,'#938c7c');
      for(let k=-4;k<=4;k++)
        furniture(crowd,at+k*.61,side*10.65,.91,1.05,.78,1.12,k%2?'#526e34':'#426238');
    }else{
      for(const y of [.47,1.12]) furniture(rail,at,side*8.48,y,.065,.07,7,'#435953');
      for(let k=-6;k<=6;k++) furniture(rail,at+k*.58,side*8.48,.68,.065,1,.065,'#355853');
    }
  }
  addTiled(root,new THREE.BoxGeometry(),solid('#ffffff'),rail);
  addTiled(root,new THREE.SphereGeometry(.5,7,5),solid('#ffffff'),crowd);
  for(const sector of circuit.sectors){
    const s=sector.sStart+36;
    const sign=createSignTexture(sector.name.toUpperCase(),circuit.city.toUpperCase(),{style:'rppj-green',width:512,height:144});
    const board=new THREE.Mesh(new THREE.PlaneGeometry(7,1.9),new THREE.MeshBasicMaterial({map:sign}));
    const pole=new THREE.Mesh(new THREE.CylinderGeometry(.1,.14,6.3,8),solid('#626d71'));
    placeOnSpline(board,spline,s,-5.2,6.5,Math.PI);
    placeOnSpline(pole,spline,s,-8.5,3.15);
    // The overhead board stays; a post that would stand in another lane is dropped.
    root.add(board);
    if(!onRoad(pole)) root.add(pole);
  }
  const animate = [dressing?.build(kit), buildTrackside(kit)];
  kit.flush();
  return {root,popUpPieces:[],update(_dt,_elapsed,_s,_pos,weather){
    for (const tick of animate) tick?.(_elapsed);
    fountain?.anim.jets.forEach((jet,i)=>{
      jet.scale.y=(jet.userData.baseScaleY ?? 1)*(0.8+0.27*Math.sin(_elapsed*3+i*0.6));
    });
    lamp.emissiveIntensity=weather==='heat42'?0.22:1.6;
    wet.visible=weather==='rain';
  },dispose(){
    root.traverse(obj=>{
      if(!(obj instanceof THREE.Mesh))return;
      if(obj instanceof THREE.InstancedMesh)obj.dispose();
      obj.geometry.dispose();
      for(const m of [obj.material].flat()){
        for(const t of [m.map,m.emissiveMap,m.bumpMap]) if(t&&!isSharedTexture(t))t.dispose();
        m.dispose();
      }
    });
  }};
}
