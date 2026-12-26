import * as THREE from 'three';

// Street-facing elevations in local east/south metres. Roof and floor
// dimensions are visual estimates, independent of the OSM racing line.
export function addHiLandmarks(details: [THREE.Matrix4, string][]) {
  const part = new THREE.Object3D();
  function wing(x:number,z:number,yaw:number,w:number,d:number,base:number,
                floors:number,pitch:number,bays:number,glass:string,trim:string,
                pier:string,fin:number) {
    const h = floors*pitch, c = Math.cos(yaw), s = Math.sin(yaw);
    function box(u:number,y:number,v:number,width:number,height:number,depth:number,color:string) {
      part.position.set(x+c*u+s*v,base+y,z-s*u+c*v);
      part.rotation.y=yaw;
      part.scale.set(width,height,depth);
      part.updateMatrix();
      details.push([part.matrix.clone(),color]);
    }
    box(0,h/2,0,w,h,d,glass);
    box(0,h+.45,0,w+.8,.9,d+.9,trim);
    box(-w*.15,h+1.6,-d*.15,w*.38,2.4,d*.45,pier);
    for(const side of [-1,1]) {
      box(side*(w/2-.65),h/2,0,1.4,h+.8,d+1.1,pier);
      // Glazed returns are visible almost head-on from Sudirman.
      box(side*(w/2+.09),h/2,0,.12,h,d*.72,glass);
      for(let k=-2;k<=2;k++)
        box(side*(w/2+.2),h/2,k*d*.12,.24,h,.18,pier);
      for(let i=1;i<bays;i++) {
        const u=w*(i/bays-.5);
        box(u,h/2,side*d/2,i%4===0?fin*1.7:fin,h,1.05,pier);
        box(u+w/bays*.5,h/2,side*d/2,.075,h,.3,'#192f37');
      }
    }
    for(let i=0;i<floors;i++) {
      // Recessed blinds break up the repeated dark window strips.
      for(let k=0;k<bays;k++) {
        const seed=(i*31+k*17+i*k*3)%23;
        if(seed>5) continue;
        const drop=(pitch-1.4)*(.3+seed*.12);
        box(w*((k+.5)/bays-.5),(i+1)*pitch-.4-drop/2,0,
          w/bays-.4,drop,d+.06,seed===0?'#e6c591':'#70878a');
      }
      box(0,i*pitch+.46,0,w+.35,.95,d+1.36,trim);
      box(0,i*pitch+1,0,w+.45,.13,d+1.48,'#dae0d9');
      box(0,i*pitch+pitch-.21,0,w,.37,d+.25,'#213943');
    }
  }
  // Hotel Indonesia: turquoise sunshades on the high wing, a lower
  // limestone grid along the west side of the roundabout.
  wing(-88,66,0,126,18,0,14,3.55,36,'#264d52','#48afac','#bfaf99',.14);
  wing(-93,10,Math.PI/2,94,21,0,8,3.8,26,'#49605c','#e7d9c8','#f4e8d7',.43);
  wing(-121,11,Math.PI/2,91,34,0,5,3.7,19,'#455052','#b4a38e','#d4c6ae',.38);
  // Mandarin Oriental: two angled room blocks over the low mapped podium.
  wing(66,95,-1.57,42,19,8,22,3.55,11,'#273f50','#daceba','#f2e6d0',.52);
  wing(89,115,-.51,44,19,8,22,3.55,12,'#273f50','#daceba','#f2e6d0',.52);
  // Set back the Hyatt above its retail base. Keep the mall at street level.
  wing(-65,-135,0,70,44,22,26,3.8,18,'#37434b','#bba18c','#ead9c5',.82);
  wing(-46,-137,Math.PI/2,56,27,22,24,3.8,15,'#37434b','#bba18c','#ead9c5',.82);
  wing(93,-134,0,62,23,0,30,3.9,22,'#233843','#e0ddd3','#6b7876',.13);
}
