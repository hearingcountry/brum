import * as THREE from 'three';

// Overlapping sprays of leaves. Alpha clipping keeps depth writes and avoids
// sorting every tree each frame on mobile.
export function canopyMaterial() {
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=384;
  const ctx=canvas.getContext('2d')!;
  let seed=928;
  const random=()=> (seed=seed*16807%2147483647)/2147483647;
  for(let i=0;i<120;i++){
    const angle=random()*Math.PI*2, r=Math.sqrt(random())*150;
    const x=192+r*Math.cos(angle), y=192+r*Math.sin(angle);
    ctx.strokeStyle='#514636';
    ctx.lineWidth=2;
    ctx.beginPath(); ctx.moveTo(192,241); ctx.lineTo(x,y); ctx.stroke();
    for(let k=0;k<49;k++){
      const a=random()*Math.PI*2, d=random()*35;
      const tone=Math.round(105+random()*86+(192-y)*.33);
      ctx.fillStyle='rgb('+tone+','+tone+','+Math.round(tone*.88)+')';
      ctx.beginPath();
      ctx.ellipse(x+d*Math.cos(a),y+d*Math.sin(a),4+random()*6,2+random()*3,a,0,Math.PI*2);
      ctx.fill();
    }
  }
  const map=new THREE.CanvasTexture(canvas);
  map.colorSpace=THREE.SRGBColorSpace;
  return new THREE.MeshStandardMaterial({map,alphaTest:.38,side:THREE.DoubleSide,roughness:1});
}
