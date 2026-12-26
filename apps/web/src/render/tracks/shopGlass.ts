import * as THREE from 'three';

// Four shop interiors in one atlas. Keep glass reflections separate from
// illuminated shelves so the pavement stays dark beneath each awning.
export function shopGlass() {
  const canvas=document.createElement('canvas');
  canvas.width=1024;
  canvas.height=256;
  const c=canvas.getContext('2d')!;
  const goods=['#ba6141','#b8c7b2','#b89049','#e4dabc','#607f73'];
  for(let i=0;i<4;i++){
    c.save();
    c.translate(256*i,0);
    const room=c.createLinearGradient(0,0,0,256);
    room.addColorStop(0,'#161f26');
    room.addColorStop(.32,['#9d6334','#39535e','#5e4332','#304147'][i]!);
    room.addColorStop(1,'#11191f');
    c.fillStyle=room;
    c.fillRect(0,0,256,256);
    for(const x of [48,128,208]){
      c.fillStyle='#253139';
      c.fillRect(x,0,2,32);
      c.fillStyle=i%2?'#e3f5ff':'#ffdfa3';
      c.shadowColor=c.fillStyle;
      c.shadowBlur=15;
      c.fillRect(x-21,31,42,5);
      c.shadowBlur=0;
    }
    if(i===2){
      // Closed rolling shutter with a vented top strip.
      for(let y=0;y<210;y+=6){
        c.fillStyle=y<48?'#364149':'#596267';
        c.fillRect(0,y,256,5);
        c.fillStyle='#899297';
        c.fillRect(0,y,256,1);
      }
      c.fillStyle='#192732';
      for(let x=4;x<250;x+=18) c.fillRect(x,24,13,5);
    }else if(i===3){
      // Coffee bar with hanging fixtures, menu and counter stools.
      c.fillStyle='#372921';
      c.fillRect(28,49,200,73);
      c.fillStyle='#e8ca94';
      c.font='bold 18px sans-serif';
      c.fillText('KOPI',47,76);
      c.fillText('TEH',158,76);
      for(let y=86;y<116;y+=9) for(const x of [44,148]) c.fillRect(x,y,65,2);
      c.fillStyle='#ae6b37';
      c.fillRect(0,142,256,14);
      for(const x of [38,93,160,215]){
        c.fillStyle='#37251c';
        c.fillRect(x,177,6,30);
        c.fillStyle='#b17c55';
        c.fillRect(x-15,171,36,8);
      }
    }else if(i===0){
      for(let row=0;row<4;row++){
        const y=88+row*32;
        for(let k=0;k<20;k++){
          const h=9+(k*17+row*7+i)%17;
          c.fillStyle=goods[(k*3+row+i)%goods.length]!;
          c.fillRect(10+k*12,y-h,9,h);
          c.fillStyle='#eee0c7';
          c.fillRect(10+k*12,y-h/2,9,3);
        }
        c.fillStyle='#231d1c';
        c.fillRect(4,y,248,6);
        c.fillStyle='#e5b675';
        c.fillRect(4,y,248,1);
      }
    }else{
      for(let k=0;k<6;k++){
        c.fillStyle='#18252b';
        c.fillRect(k*46,52,4,150);
        c.fillStyle='#738c91';
        c.fillRect(k*46+4,52,1,150);
      }
      c.fillStyle='#99795c';
      c.fillRect(25,160,206,46);
      c.fillStyle='#f1d3a0';
      c.fillRect(21,157,214,4);
    }
    c.fillStyle='#10191e';
    c.fillRect(0,205,256,51);
    c.fillRect(125,0,6,256);
    c.fillStyle='rgba(178,217,231,.12)';
    c.beginPath(); c.moveTo(0,0); c.lineTo(242,0); c.lineTo(64,224); c.lineTo(0,224); c.fill();
    c.restore();
  }
  const map=new THREE.CanvasTexture(canvas);
  map.colorSpace=THREE.SRGBColorSpace;
  return new THREE.MeshStandardMaterial({map,emissiveMap:map,emissive:0xffffff,
    emissiveIntensity:.54,roughness:.32});
}
