import * as THREE from 'three';

export interface PaperMaterialOptions {
  roughness?: number;
  metalness?: number;
  emissive?: string | number;
  emissiveIntensity?: number;
  emissiveMap?: THREE.Texture;
  envMapIntensity?: number;
  side?: THREE.Side;
  flatShading?: boolean;
  foil?: boolean;
  transparent?: boolean;
  opacity?: number;
  map?: THREE.Texture;
  bumpMap?: THREE.Texture;
  bumpScale?: number;
  roughnessMap?: THREE.Texture;
  alphaTest?: number;
}

export interface SignTextureOptions {
  bg?: string;
  fg?: string;
  accent?: string;
  border?: string;
  width?: number;
  height?: number;
  style?: 'rppj-green' | 'rppj-blue' | 'warung' | 'neon' | 'heritage' | 'warning';
}

export interface ArchitecturalFacadeTextures {
  map: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
}

let cachedPaperGrain: THREE.CanvasTexture | null = null;
let cachedAsphaltBump: THREE.CanvasTexture | null = null;
let cachedAsphaltNormal: THREE.DataTexture | null = null;
let cachedGritNoise: THREE.DataTexture | null = null;
const sharedTextures = new Set<THREE.Texture>();
const skyscraperFacadeCache = new Map<string, ArchitecturalFacadeTextures>();
const colonialFacadeCache = new Map<string, ArchitecturalFacadeTextures>();
const sheetImageCache = new Map<string, Promise<HTMLImageElement>>();

/** Returns true if the given texture belongs to the global material cache and must NOT be disposed on track switch. */
export function isSharedTexture(tex: THREE.Texture | null | undefined): boolean {
  if (!tex) return false;
  return (
    tex === cachedPaperGrain ||
    tex === cachedAsphaltBump ||
    tex === cachedAsphaltNormal ||
    tex === cachedGritNoise ||
    sharedTextures.has(tex)
  );
}

function createOffscreenCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

/** Deterministic PRNG so paper fiber grain looks consistent across reloads. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Procedural 256x256 fine matte 250-300gsm cardstock fiber bump texture with RepeatWrapping.
 * Shared across all papercraft materials to keep GPU memory tiny.
 */
export function getPaperGrainTexture(): THREE.CanvasTexture {
  if (cachedPaperGrain) return cachedPaperGrain;

  const size = 256;
  const canvas = createOffscreenCanvas(size, size);
  const ctx = canvas.getContext('2d');

  if (ctx) {
    const rand = mulberry32(20260817);
    const img = ctx.createImageData(size, size);
    const data = img.data;

    // Fine speckled matte cellulose base
    for (let i = 0; i < size * size; i++) {
      const n = (rand() - 0.5) * 34 + (rand() - 0.5) * 18;
      const v = Math.max(0, Math.min(255, Math.round(128 + n)));
      const idx = i * 4;
      data[idx] = v;
      data[idx + 1] = v;
      data[idx + 2] = v;
      data[idx + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);

    // Subtle organic short paper fibers (tile-wrapped so seams stay invisible)
    ctx.lineCap = 'round';
    for (let i = 0; i < 420; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const angle = rand() * Math.PI * 2;
      const len = 4 + rand() * 14;
      const dx = Math.cos(angle) * len;
      const dy = Math.sin(angle) * len;
      const bright = rand() > 0.48;

      ctx.strokeStyle = bright ? 'rgba(182, 182, 182, 0.22)' : 'rgba(84, 84, 84, 0.2)';
      ctx.lineWidth = 0.6 + rand() * 0.9;

      for (const ox of [-size, 0, size]) {
        for (const oy of [-size, 0, size]) {
          if (x + ox < -20 || x + ox > size + 20 || y + oy < -20 || y + oy > size + 20) continue;
          ctx.beginPath();
          ctx.moveTo(x + ox, y + oy);
          ctx.lineTo(x + ox + dx, y + oy + dy);
          ctx.stroke();
        }
      }
    }

    // Gentle directional pulp tooth
    ctx.fillStyle = 'rgba(255, 255, 255, 0.03)';
    for (let y = 0; y < size; y += 4) {
      ctx.fillRect(0, y, size, 1);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  tex.needsUpdate = true;
  cachedPaperGrain = tex;
  sharedTextures.add(tex);
  return tex;
}

/**
 * Fine mineral-aggregate asphalt micro-bump texture (256x256, RepeatWrapping).
 * Replaces heavy cardstock grain on road decks & sidewalks for crisp grounded tarmac.
 */
export function getAsphaltMicroBumpTexture(): THREE.CanvasTexture {
  if (cachedAsphaltBump) return cachedAsphaltBump;

  const size = 256;
  const canvas = createOffscreenCanvas(size, size);
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const rand = mulberry32(80802026);
    const img = ctx.createImageData(size, size);
    const data = img.data;
    for (let i = 0; i < size * size; i++) {
      // Fine tight aggregate grit centered around neutral 128
      const grit = (rand() - 0.5) * 44 + (rand() - 0.5) * 22;
      const v = Math.max(0, Math.min(255, Math.round(128 + grit)));
      const idx = i * 4;
      data[idx] = v;
      data[idx + 1] = v;
      data[idx + 2] = v;
      data[idx + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 12);
  tex.needsUpdate = true;
  cachedAsphaltBump = tex;
  sharedTextures.add(tex);
  return tex;
}

/**
 * Procedural 256x256 tangent-space OpenGL normal map for mineral-aggregate racing asphalt.
 * Built from multi-scale aggregate heightfield derivatives so sunlight catches road grain cleanly.
 */
export function getAsphaltNormalTexture(): THREE.DataTexture {
  if (cachedAsphaltNormal) return cachedAsphaltNormal;
  const n = 256;
  const rand = mulberry32(80802031);
  const height = new Float32Array(n * n);
  for (let i = 0; i < n * n; i++) {
    // Aggregate pebbles + fine grit
    const coarse = rand() > 0.86 ? (rand() - 0.35) * 1.4 : 0;
    height[i] = (rand() - 0.5) * 0.7 + (rand() - 0.5) * 0.45 + coarse;
  }
  const data = new Uint8Array(n * n * 4);
  const hAt = (x: number, y: number) => height[((y + n) % n) * n + ((x + n) % n)]!;
  const strength = 2.1;
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const dx = (hAt(x + 1, y) - hAt(x - 1, y)) * strength;
      const dy = (hAt(x, y + 1) - hAt(x, y - 1)) * strength;
      const inv = 1 / Math.hypot(dx, dy, 1);
      const idx = (y * n + x) * 4;
      data[idx] = Math.round((-dx * inv * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round((-dy * inv * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round((inv * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 8;
  tex.repeat.set(6, 12);
  tex.needsUpdate = true;
  cachedAsphaltNormal = tex;
  sharedTextures.add(tex);
  return tex;
}

/**
 * Multi-channel seamless RGBA detail/patina noise (inspired by Monaco Astra's noiseTexture).
 * R: fine aggregate chip, G/B: smoothed gradient, A: broad organic bitumen/weathering field.
 */
export function getGritNoiseTexture(): THREE.DataTexture {
  if (cachedGritNoise) return cachedGritNoise;
  const n = 256;
  const rand = mulberry32(94547);
  const raw = new Float32Array(n * n);
  const broad = new Float32Array(n * n);
  for (let i = 0; i < n * n; i++) {
    raw[i] = rand();
    broad[i] = rand();
  }
  const pixels = new Uint8Array(n * n * 4);
  const at = (arr: Float32Array, x: number, y: number) => arr[((y + n) % n) * n + ((x + n) % n)]!;
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      let blur = 0;
      let dx = 0;
      let dy = 0;
      let wSum = 0;
      for (let v = -2; v <= 2; v++) {
        for (let u = -2; u <= 2; u++) {
          const w = Math.exp(-0.45 * (u * u + v * v));
          const val = at(broad, x + u, y + v);
          blur += val * w;
          dx += (val - 0.5) * u * w;
          dy += (val - 0.5) * v * w;
          wSum += w;
        }
      }
      const idx = (y * n + x) * 4;
      pixels[idx] = Math.round(raw[y * n + x]! * 255);
      pixels[idx + 1] = Math.max(0, Math.min(255, Math.round(128 + (dx / wSum) * 140)));
      pixels[idx + 2] = Math.max(0, Math.min(255, Math.round(128 + (dy / wSum) * 140)));
      pixels[idx + 3] = Math.max(0, Math.min(255, Math.round((blur / wSum) * 255)));
    }
  }
  const tex = new THREE.DataTexture(pixels, n, n, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  cachedGritNoise = tex;
  sharedTextures.add(tex);
  return tex;
}

/**
 * Creates a clean, grounded architectural PBR material:
 * - Default: smooth satin-matte architectural finish (`flatShading: false`, `roughness: 0.78`, `metalness: 0.04`, `envMapIntensity: 0.65`).
 * - When `foil: true`: reflective sky-catching architectural glass / metallic trim (`roughness: 0.14`, `metalness: 0.65`, `envMapIntensity: 1.4`).
 */
export function createPaperMaterial(
  color: string | number,
  options: PaperMaterialOptions = {},
): THREE.MeshStandardMaterial {
  const isFoil = options.foil === true;

  const params: THREE.MeshStandardMaterialParameters = {
    color: new THREE.Color(color),
    roughness: options.roughness ?? (isFoil ? 0.14 : 0.78),
    metalness: options.metalness ?? (isFoil ? 0.65 : 0.04),
    envMapIntensity: options.envMapIntensity ?? (isFoil ? 1.4 : 0.65),
    flatShading: options.flatShading ?? false,
    side: options.side ?? THREE.FrontSide,
    transparent: options.transparent ?? false,
    opacity: options.opacity ?? 1.0,
  };

  if (options.emissive !== undefined) {
    params.emissive = new THREE.Color(options.emissive);
    params.emissiveIntensity = options.emissiveIntensity ?? 1.0;
  }
  if (options.emissiveMap) {
    params.emissiveMap = options.emissiveMap;
  }
  if (options.map) {
    params.map = options.map;
  }
  if (options.bumpMap) {
    params.bumpMap = options.bumpMap;
    params.bumpScale = options.bumpScale ?? 0.008;
  }
  if (options.roughnessMap) {
    params.roughnessMap = options.roughnessMap;
  }
  if (options.alphaTest !== undefined) {
    params.alphaTest = options.alphaTest;
  }

  return new THREE.MeshStandardMaterial(params);
}

/**
 * Bakes smooth sunlit/sky-ambient architectural shading into vertex colors
 * so landmark buildings read sculpted and solid under dynamic directional sun & PMREM sky reflections.
 */
export function createBakedToonMesh(
  geometry: THREE.BufferGeometry,
  baseColor: string | number,
  shadowTint: string | number = '#343A52',
): THREE.Mesh {
  const geom = geometry.clone();
  if (!geom.getAttribute('normal')) {
    geom.computeVertexNormals();
  }

  const posAttr = geom.getAttribute('position');
  const normAttr = geom.getAttribute('normal');
  const count = posAttr.count;
  const colors = new Float32Array(count * 3);

  const base = new THREE.Color(baseColor);
  const tint = new THREE.Color(shadowTint);
  const warmSun = new THREE.Color('#FFF5E2');

  const shadowColor = base.clone().multiplyScalar(0.74).lerp(tint, 0.22);
  const litColor = base.clone();
  const topHighlight = base.clone().lerp(warmSun, 0.11);

  const keyLight = new THREE.Vector3(0.52, 0.78, 0.34).normalize();
  const normal = new THREE.Vector3();
  const out = new THREE.Color();

  for (let i = 0; i < count; i++) {
    normal.fromBufferAttribute(normAttr, i).normalize();
    const ndl = normal.dot(keyLight);
    const skyBias = normal.y * 0.16;
    const tone = Math.max(0, Math.min(1, (ndl * 0.72 + skyBias + 0.55) / 1.4));

    if (tone < 0.55) {
      out.copy(shadowColor).lerp(litColor, tone / 0.55);
    } else {
      out.copy(litColor).lerp(topHighlight, (tone - 0.55) / 0.45);
    }

    const idx = i * 3;
    colors[idx] = out.r;
    colors[idx + 1] = out.g;
    colors[idx + 2] = out.b;
  }

  geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.74,
    metalness: 0.04,
    envMapIntensity: 0.62,
    flatShading: false,
  });

  const mesh = new THREE.Mesh(geom, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Clean zero-overhead no-op replacing legacy cartoon wireframe edges.
 * Returns an invisible empty LineSegments (NOT attached to the mesh) so zero black wireframes pollute the world.
 */
export function addPaperCutEdge(
  _mesh: THREE.Mesh,
  _edgeColor: string | number = '#1E1A2B',
  _opacity: number = 0.0,
): THREE.LineSegments {
  const empty = new THREE.LineSegments();
  empty.visible = false;
  return empty;
}

/**
 * Procedural 512x512 realistic modern glass curtain-wall skyscraper facade texture (+ matching emissiveMap).
 * Features reflective sky-tinted glass panes, subtle aluminum mullions, darker floor spandrel bands,
 * interior depth blinds, and scattered warm lit interior office windows. Cached by parameters.
 */
export function createSkyscraperFacadeTexture(
  glassTint: string = '#3A6B8C',
  frameColor: string = '#8E9AA8',
  warmLightRatio: number = 0.28,
  seed: number = 1,
): ArchitecturalFacadeTextures {
  const key = `${glassTint}|${frameColor}|${warmLightRatio.toFixed(2)}|${seed}`;
  const cached = skyscraperFacadeCache.get(key);
  if (cached) return cached;

  const size = 1024;
  const mapCanvas = createOffscreenCanvas(size, size);
  const emCanvas = createOffscreenCanvas(size, size);
  const ctx = mapCanvas.getContext('2d');
  const emCtx = emCanvas.getContext('2d');

  if (ctx && emCtx) {
    const rand = mulberry32(seed * 9187 + 44123);
    const baseGlass = new THREE.Color(glassTint);
    const darkGlass = baseGlass.clone().multiplyScalar(0.46);
    const brightGlass = baseGlass.clone().lerp(new THREE.Color('#D8EEFF'), 0.34);
    const spandrel = baseGlass.clone().multiplyScalar(0.28).lerp(new THREE.Color('#19212E'), 0.58);

    ctx.fillStyle = `#${spandrel.getHexString()}`;
    ctx.fillRect(0, 0, size, size);

    emCtx.fillStyle = '#000000';
    emCtx.fillRect(0, 0, size, size);

    const floors = 16;
    const bays = 10;
    const floorH = size / floors;
    const bayW = size / bays;
    const spandrelH = Math.round(floorH * 0.24);
    const mullionW = 6;

    for (let f = 0; f < floors; f++) {
      const fy = f * floorH;
      const winY = fy + spandrelH;
      const winH = floorH - spandrelH - 3;

      // Structural floor spandrel band with beveled aluminum cap & underside shadow
      ctx.fillStyle = `#${spandrel.getHexString()}`;
      ctx.fillRect(0, fy, size, spandrelH);
      ctx.fillStyle = frameColor;
      ctx.globalAlpha = 0.65;
      ctx.fillRect(0, fy + spandrelH - 3, size, 3);
      ctx.globalAlpha = 1;
      ctx.fillStyle = 'rgba(10, 14, 20, 0.36)';
      ctx.fillRect(0, fy + spandrelH, size, 3);

      // Occasional mechanical louver floor
      const isMechFloor = (f === 7 || f === 14) && seed % 2 === 0;

      for (let b = 0; b < bays; b++) {
        const bx = b * bayW;
        const isPilaster = b % 2 === 0;
        const pad = isPilaster ? mullionW * 0.7 : mullionW * 0.45;
        const winX = bx + pad;
        const winW = bayW - pad * 2;

        if (isMechFloor) {
          ctx.fillStyle = '#212833';
          ctx.fillRect(winX, winY, winW, winH);
          ctx.fillStyle = 'rgba(255,255,255,0.09)';
          for (let ly = winY + 4; ly < winY + winH; ly += 5) {
            ctx.fillRect(winX, ly, winW, 2);
          }
          continue;
        }

        const rVal = rand();
        const isLitWarm = rVal < warmLightRatio;
        const isLitCool = !isLitWarm && rVal < warmLightRatio + 0.08;

        if (isLitWarm) {
          const warmth = rand();
          const topCol = warmth > 0.5 ? '#FFE7B3' : '#FFD488';
          const botCol = warmth > 0.5 ? '#C8924C' : '#A9783E';
          const g = ctx.createLinearGradient(winX, winY, winX, winY + winH);
          g.addColorStop(0, topCol);
          g.addColorStop(0.65, '#E4B168');
          g.addColorStop(1, botCol);
          ctx.fillStyle = g;
          ctx.fillRect(winX, winY, winW, winH);

          ctx.fillStyle = 'rgba(255, 250, 232, 0.78)';
          ctx.fillRect(winX + 5, winY + 3, winW - 10, 4);
          ctx.fillStyle = 'rgba(42, 34, 28, 0.28)';
          ctx.fillRect(winX + 4, winY + winH * 0.68, winW - 8, winH * 0.32);

          const eg = emCtx.createLinearGradient(winX, winY, winX, winY + winH);
          eg.addColorStop(0, warmth > 0.5 ? '#FFE5A3' : '#FFCC73');
          eg.addColorStop(1, '#9E6B2D');
          emCtx.fillStyle = eg;
          emCtx.fillRect(winX + 2, winY + 2, winW - 4, winH - 4);
        } else if (isLitCool) {
          const g = ctx.createLinearGradient(winX, winY, winX, winY + winH);
          g.addColorStop(0, '#D4F0FF');
          g.addColorStop(1, '#5A8CAE');
          ctx.fillStyle = g;
          ctx.fillRect(winX, winY, winW, winH);

          emCtx.fillStyle = '#6FB5DB';
          emCtx.fillRect(winX + 2, winY + 2, winW - 4, winH - 4);
        } else {
          const paneTone = rand();
          const cTop = brightGlass.clone().lerp(baseGlass, paneTone * 0.6);
          const cBot = darkGlass.clone().lerp(baseGlass, (1 - paneTone) * 0.35);
          const g = ctx.createLinearGradient(winX, winY, winX + winW * 0.4, winY + winH);
          g.addColorStop(0, `#${cTop.getHexString()}`);
          g.addColorStop(0.55, `#${baseGlass.getHexString()}`);
          g.addColorStop(1, `#${cBot.getHexString()}`);
          ctx.fillStyle = g;
          ctx.fillRect(winX, winY, winW, winH);

          // Venetian blinds slats (Astra-style varied interior depth)
          if (rand() < 0.42) {
            const blindH = winH * (0.28 + rand() * 0.42);
            ctx.fillStyle = 'rgba(224, 236, 248, 0.20)';
            for (let sy = winY + 2; sy < winY + blindH; sy += 4) {
              ctx.fillRect(winX + 2, sy, winW - 4, 2);
            }
          }

          if (rand() < 0.45) {
            ctx.fillStyle = 'rgba(255, 246, 228, 0.12)';
            ctx.beginPath();
            ctx.moveTo(winX, winY);
            ctx.lineTo(winX + winW * 0.55, winY);
            ctx.lineTo(winX + winW * 0.18, winY + winH);
            ctx.lineTo(winX, winY + winH);
            ctx.closePath();
            ctx.fill();
          }
        }

        // Recessed shadow border + crisp aluminum mullion / structural pilaster
        ctx.fillStyle = 'rgba(12, 18, 26, 0.42)';
        ctx.fillRect(winX, winY, winW, 3);
        ctx.fillRect(winX, winY, 2, winH);
        ctx.fillStyle = frameColor;
        ctx.fillRect(bx, fy, pad, floorH);
        ctx.fillRect(bx + bayW - pad, fy, pad, floorH);
        ctx.fillStyle = 'rgba(20, 28, 38, 0.35)';
        ctx.fillRect(winX, winY + Math.round(winH * 0.52), winW, 2);
      }
    }
  }

  const map = new THREE.CanvasTexture(mapCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 8;
  map.needsUpdate = true;

  const emissiveMap = new THREE.CanvasTexture(emCanvas);
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  emissiveMap.wrapS = THREE.RepeatWrapping;
  emissiveMap.wrapT = THREE.RepeatWrapping;
  emissiveMap.anisotropy = 4;
  emissiveMap.needsUpdate = true;

  sharedTextures.add(map);
  sharedTextures.add(emissiveMap);

  const result = { map, emissiveMap };
  skyscraperFacadeCache.set(key, result);
  return result;
}

/**
 * Procedural 512x512 warm plaster/stucco colonial heritage facade texture (+ matching emissiveMap)
 * for Surabaya Jl. Tunjungan Art Deco shophouses & heritage districts.
 * Features organic stucco variation, cornice moldings, recessed arched colonial windows with
 * dark timber louvered shutters (krepyak), and softly lit warm interior panes.
 */
export function createColonialFacadeTexture(
  wallColor: string = '#EDE0C8',
  shutterColor: string = '#2B4437',
  seed: number = 1,
): ArchitecturalFacadeTextures {
  const key = `${wallColor}|${shutterColor}|${seed}`;
  const cached = colonialFacadeCache.get(key);
  if (cached) return cached;

  const size = 1024;
  const mapCanvas = createOffscreenCanvas(size, size);
  const emCanvas = createOffscreenCanvas(size, size);
  const ctx = mapCanvas.getContext('2d');
  const emCtx = emCanvas.getContext('2d');

  if (ctx && emCtx) {
    const rand = mulberry32(seed * 6173 + 19451);
    const wall = new THREE.Color(wallColor);
    const plasterHi = wall.clone().lerp(new THREE.Color('#FFFBF0'), 0.24);
    const plasterLo = wall.clone().multiplyScalar(0.84);
    const shutter = new THREE.Color(shutterColor);
    const shutterDark = shutter.clone().multiplyScalar(0.62);

    // Base warm stucco gradient (slightly weathered darker near base)
    const wallGrad = ctx.createLinearGradient(0, 0, 0, size);
    wallGrad.addColorStop(0, `#${plasterHi.getHexString()}`);
    wallGrad.addColorStop(0.5, `#${wall.getHexString()}`);
    wallGrad.addColorStop(1, `#${plasterLo.getHexString()}`);
    ctx.fillStyle = wallGrad;
    ctx.fillRect(0, 0, size, size);

    emCtx.fillStyle = '#000000';
    emCtx.fillRect(0, 0, size, size);

    // Subtle organic stucco plaster micro-mottling (clean & painterly, zero cartoon noise)
    for (let i = 0; i < 650; i++) {
      const px = rand() * size;
      const py = rand() * size;
      const r = 4 + rand() * 14;
      ctx.fillStyle = rand() > 0.5 ? 'rgba(255, 250, 238, 0.045)' : 'rgba(92, 72, 54, 0.045)';
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Architectural cornice & Art Deco stringcourse moldings with soft underside drop shadows
    const moldings = [0, Math.round(size * 0.48), size - 18];
    for (const my of moldings) {
      ctx.fillStyle = `#${plasterHi.getHexString()}`;
      ctx.fillRect(0, my, size, 16);
      ctx.fillStyle = 'rgba(64, 48, 36, 0.22)';
      ctx.fillRect(0, my + 16, size, 6);
    }

    // 2 upper heritage stories x 4 recessed arched colonial window bays
    const rows = 2;
    const cols = 4;
    const cellW = size / cols;
    const cellH = size / rows;

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const cx = c * cellW + cellW * 0.5;
        const wy = r * cellH + cellH * 0.22;
        const winW = cellW * 0.54;
        const winH = cellH * 0.6;
        const archR = winW * 0.5;

        // Recessed shadow reveal around window opening
        ctx.fillStyle = 'rgba(58, 42, 30, 0.34)';
        ctx.beginPath();
        ctx.arc(cx, wy + archR * 0.55, archR + 4, Math.PI, 0);
        ctx.lineTo(cx + archR + 4, wy + winH + 4);
        ctx.lineTo(cx - archR - 4, wy + winH + 4);
        ctx.closePath();
        ctx.fill();

        // Warm lit interior glass OR reflective dusky glass
        const lit = rand() < 0.58;
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, wy + archR * 0.55, archR, Math.PI, 0);
        ctx.lineTo(cx + archR, wy + winH);
        ctx.lineTo(cx - archR, wy + winH);
        ctx.closePath();
        ctx.clip();

        if (lit) {
          const ig = ctx.createLinearGradient(cx, wy, cx, wy + winH);
          ig.addColorStop(0, '#FFF1C8');
          ig.addColorStop(0.7, '#E8B86A');
          ig.addColorStop(1, '#B38042');
          ctx.fillStyle = ig;
          ctx.fillRect(cx - archR, wy - 4, winW, winH + 8);

          emCtx.fillStyle = '#D99E4E';
          emCtx.fillRect(cx - archR * 0.42, wy + archR * 0.35, winW * 0.42, winH - archR * 0.45);
        } else {
          const gg = ctx.createLinearGradient(cx - archR, wy, cx + archR, wy + winH);
          gg.addColorStop(0, '#5A7B92');
          gg.addColorStop(1, '#263848');
          ctx.fillStyle = gg;
          ctx.fillRect(cx - archR, wy - 4, winW, winH + 8);
        }

        // Flanking louvered timber krepyak shutter leaves (partially open!)
        const leafW = winW * 0.27;
        for (const sx of [cx - archR, cx + archR - leafW]) {
          ctx.fillStyle = `#${shutter.getHexString()}`;
          ctx.fillRect(sx, wy + 2, leafW, winH);
          ctx.fillStyle = `#${shutterDark.getHexString()}`;
          for (let ly = wy + 8; ly < wy + winH - 4; ly += 6) {
            ctx.fillRect(sx + 2, ly, leafW - 4, 2);
          }
        }

        // Delicate white timber mullion crossbars inside glass
        ctx.fillStyle = '#F5EFE2';
        ctx.fillRect(cx - 1.5, wy, 3, winH);
        ctx.fillRect(cx - archR, wy + winH * 0.48, winW, 3);
        ctx.restore();

        // Carved cream plaster window sill ledge + soft underside shadow
        ctx.fillStyle = `#${plasterHi.getHexString()}`;
        ctx.fillRect(cx - archR - 6, wy + winH, winW + 12, 9);
        ctx.fillStyle = 'rgba(58, 42, 30, 0.26)';
        ctx.fillRect(cx - archR - 4, wy + winH + 9, winW + 8, 5);
      }
    }
  }

  const map = new THREE.CanvasTexture(mapCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 8;
  map.needsUpdate = true;

  const emissiveMap = new THREE.CanvasTexture(emCanvas);
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  emissiveMap.wrapS = THREE.RepeatWrapping;
  emissiveMap.wrapT = THREE.RepeatWrapping;
  emissiveMap.anisotropy = 4;
  emissiveMap.needsUpdate = true;

  sharedTextures.add(map);
  sharedTextures.add(emissiveMap);

  const result = { map, emissiveMap };
  colonialFacadeCache.set(key, result);
  return result;
}

let cachedAstraAtlas: THREE.CanvasTexture | null = null;

/**
 * Astra-style 1536x1536 (6x6 grid of 256x256) architectural facade atlas.
 * Rows 0..5 are distinct building families (classic arcade, balcony flats,
 * colonial shutters, modern 3-pane curtain wall, heritage olive shutters,
 * modern penthouse glass); columns 0..5 are per-bay interior/blind variations.
 */
function getAstraFacadeAtlas(): THREE.CanvasTexture {
  if (cachedAstraAtlas) return cachedAstraAtlas;

  const size = 1536;
  const canvas = createOffscreenCanvas(size, size);
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const rand = mulberry32(330991);
    const box = (x: number, y: number, w: number, h: number, fill: string) => {
      ctx.fillStyle = fill;
      ctx.fillRect(x, y, w, h);
    };
    const grad = (x: number, y: number, w: number, h: number, a: string, b: string) => {
      const g = ctx.createLinearGradient(x, y, x, y + h);
      g.addColorStop(0, a);
      g.addColorStop(1, b);
      box(x, y, w, h, g as unknown as string);
    };

    for (let row = 0; row < 6; row++) {
      for (let col = 0; col < 6; col++) {
        ctx.save();
        ctx.translate(col * 256, row * 256);
        ctx.beginPath();
        ctx.rect(0, 0, 256, 256);
        ctx.clip();

        const modern = row === 3 || row === 5;
        grad(0, 0, 256, 256, modern ? '#b4b8b9' : '#dbd8d1', '#fffefa');
        const y = modern ? 24 : 43;
        const h = modern ? 192 : 163;
        const w = [98, 135, 98, 200, 90, 239][row]!;
        const x = (256 - w) / 2;

        if (!modern) {
          for (let k = 0; k < 8; k++) {
            box(0, 32 * k, 256, 1, 'rgba(0,0,0,0.08)');
            box(0, 32 * k + 1, 256, 1, 'rgba(255,255,255,0.52)');
          }
          if (row === 2 || row === 4) {
            const sc = row === 2 ? ['#43665e', '#638074'] : ['#4a5d4d', '#526858'];
            for (const lx of [x - 50, x + w + 4]) {
              box(lx + 4, y + 6, 47, h, 'rgba(0,0,0,0.36)');
              box(lx, y, 46, h, sc[0]!);
              for (let ly = y + 8; ly < y + h - 6; ly += 5) {
                box(lx + 4, ly, 38, 3, sc[1]!);
                box(lx + 4, ly + 3, 38, 1, 'rgba(0,0,0,0.36)');
              }
            }
          }
          box(x - 9, y - 4, w + 27, h + 16, 'rgba(0,0,0,0.18)');
          box(x - 8, y - 9, w + 16, h + 17, '#f9f7f2');
          box(x - 3, y - 4, w + 8, h + 10, '#868582');
          if (row !== 1) {
            box(x - 18, y - 11, w + 36, 7, 'rgba(0,0,0,0.2)');
            box(x - 19, y - 16, w + 38, 8, '#fffefb');
            box(x - 18, y + h + 9, w + 41, 8, 'rgba(0,0,0,0.28)');
            box(x - 19, y + h + 3, w + 38, 7, '#fefef9');
          }
        }

        const panes = modern ? 3 : 2;
        for (let k = 0; k < panes; k++) {
          const xx = x + (k * w) / panes;
          const pw = w / panes;
          const bright = rand() > 0.56;
          grad(xx, y, pw, h, bright ? '#8394a1' : '#3c4d5d', rand() < 0.42 ? '#2f3d46' : '#12171b');
          for (let m = 0; m < 4; m++) {
            box(xx + rand() * pw, y + 40 + rand() * 95, pw * rand() * 0.55, 48 + rand() * 60, 'rgba(20,53,75,0.24)');
          }
          if (rand() > 0.49) {
            const curtain = rand() * 0.75 * pw;
            for (let m = 0; m < curtain; m += 3) {
              box(xx + m, y, 3, h, `rgba(227,217,197,${0.18 + rand() * 0.42})`);
            }
          }
          grad(xx, y, pw, h * 0.38, 'rgba(9,17,32,0.48)', 'rgba(16,41,60,0.02)');
          box(xx, y, 5, h, '#a4a49d');
          box(xx + 5, y, 3, h, '#13141a');
          if (!modern) box(xx, y + h * 0.34, pw, 4, '#b5b7b6');
        }

        if (col === 2 || col === 4) {
          const len = (col === 2 ? 0.68 : 0.26) * h;
          box(x, y, w, len + 8, 'rgba(0,0,0,0.42)');
          for (let sy = 0; sy < len; sy += 4) {
            box(x, y + sy, w, 3.2, col === 2 ? '#ccc9b9' : '#8f9694');
          }
        }

        if (modern || row === 1) {
          const railing = row === 1 ? '#444441' : '#74777a';
          box(0, 161, 256, 77, 'rgba(52,96,118,0.26)');
          for (let i = 0; i < 256; i += row === 1 ? 11 : 64) {
            box(i, 158, 2.8, 82, railing);
          }
          box(0, 156, 256, 3.8, railing);
          box(0, 155, 256, 1.3, '#fbf5ee');
          box(0, 232, 256, 10, '#585650');
          box(0, 242, 256, 12, '#fffef9');
          if (col % 2 === 0) {
            for (let n = 0; n < 56; n++) {
              box(35 + rand() * 76, 201 + rand() * 27, 6, 6, rand() < 0.78 ? '#36402a' : '#df6279');
            }
          }
        } else if (row === 0) {
          box(x - 11, 145, w + 22, 5, '#3a3933');
          for (let a = x - 10; a < x + w + 11; a += 10) {
            box(a, 148, 3, 67, '#323331');
          }
        }

        if (row === 5 && col === 5) {
          grad(0, 0, 256, 110, '#fff5e9', '#cbb9a1');
          box(0, 109, 256, 3, '#554847');
        }
        grad(0, 0, 256, modern ? 92 : 33, modern ? 'rgba(15,14,23,0.46)' : 'rgba(0,0,0,0.14)', 'rgba(32,32,44,0)');
        ctx.restore();
      }
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  sharedTextures.add(tex);
  cachedAstraAtlas = tex;
  return tex;
}

/**
 * Creates an Astra-style per-bay hashed facade material so adjacent windows and
 * floors never visibly tile, using `textureGrad` for crisp mipmapping.
 */
export function createAstraFacadeMaterial(
  familyRow: number,
  tintColor: string = '#ffffff',
  isGlass: boolean = false,
  bayScale: number = 4.0,
): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    map: getAstraFacadeAtlas(),
    color: new THREE.Color(tintColor),
    roughness: isGlass ? 0.24 : 0.78,
    metalness: isGlass ? 0.26 : 0.04,
    envMapIntensity: isGlass ? 1.15 : 0.55,
    side: THREE.DoubleSide,
  });
  const row = Math.max(0, Math.min(5, Math.floor(familyRow)));
  mat.customProgramCacheKey = () => `astra-facade-${row}-${bayScale.toFixed(1)}`;
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <map_fragment>',
      `
      #ifdef USE_MAP
        vec2 bayUv = vMapUv * ${bayScale.toFixed(2)};
        vec2 bayId = floor(bayUv);
        float cell = mod(bayId.x * 13.0 + bayId.y * 17.0 + bayId.x * bayId.y * 3.0 + floor(bayId.y * 0.4), 6.0);
        vec2 cellUv = vec2(cell, ${(5 - row).toFixed(1)}) + (fract(bayUv) * 0.99 + 0.005);
        vec4 sampledDiffuseColor = textureGrad(map, cellUv / 6.0, dFdx(bayUv) / 6.0, dFdy(bayUv) / 6.0);
        diffuseColor *= sampledDiffuseColor;
      #endif
      `,
    );
  };
  return mat;
}

function fitFontSize(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  startSize: number,
  minSize: number,
  weight: string,
  family: string,
): number {
  let size = startSize;
  while (size > minSize) {
    ctx.font = `${weight} ${size}px ${family}`;
    if (ctx.measureText(text).width <= maxWidth) break;
    size -= 2;
  }
  return size;
}

/**
 * Generates crisp high-contrast Indonesian road & landmark signage textures:
 * RPPJ green highway gantries, blue Busway plates, neon Little Tokyo boxes,
 * colonial heritage plaques, warung banners, and construction warning boards.
 */
export function createSignTexture(
  title: string,
  subtitle?: string,
  opts: SignTextureOptions = {},
): THREE.CanvasTexture {
  const style = opts.style ?? 'rppj-green';
  const width = opts.width ?? 512;
  const height = opts.height ?? 192;

  const canvas = createOffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d');

  if (ctx) {
    const defaults: Record<
      NonNullable<SignTextureOptions['style']>,
      { bg: string; fg: string; accent: string; border: string; font: string }
    > = {
      'rppj-green': {
        bg: '#006B3F',
        fg: '#FFFFFF',
        accent: '#FFD54F',
        border: '#FFFFFF',
        font: '"Arial Black", "Trebuchet MS", sans-serif',
      },
      'rppj-blue': {
        bg: '#0050A0',
        fg: '#FFFFFF',
        accent: '#00E5FF',
        border: '#FFFFFF',
        font: '"Arial Black", "Trebuchet MS", sans-serif',
      },
      warung: {
        bg: '#F7C931',
        fg: '#1D1418',
        accent: '#E2372A',
        border: '#1D1418',
        font: '"Impact", "Arial Black", sans-serif',
      },
      neon: {
        bg: '#120D24',
        fg: '#FFFFFF',
        accent: '#FF3D9A',
        border: '#00E5FF',
        font: '"Arial Black", "Segoe UI", sans-serif',
      },
      heritage: {
        bg: '#F4E9D2',
        fg: '#2B221D',
        accent: '#9B2226',
        border: '#3C2E24',
        font: '"Georgia", "Times New Roman", serif',
      },
      warning: {
        bg: '#F5C400',
        fg: '#18181E',
        accent: '#E03224',
        border: '#18181E',
        font: '"Arial Black", "Impact", sans-serif',
      },
    };

    const preset = defaults[style];
    const bg = opts.bg ?? preset.bg;
    const fg = opts.fg ?? preset.fg;
    const accent = opts.accent ?? preset.accent;
    const border = opts.border ?? preset.border;

    // Background fill
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);

    // Style-specific framing & motifs
    const pad = Math.round(Math.min(width, height) * 0.06);
    if (style === 'warning') {
      const stripeH = Math.round(height * 0.16);
      ctx.fillStyle = '#18181E';
      ctx.fillRect(0, 0, width, stripeH);
      ctx.fillRect(0, height - stripeH, width, stripeH);
      ctx.fillStyle = bg;
      for (let x = -height; x < width + height; x += 36) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x + 18, 0);
        ctx.lineTo(x + 6, stripeH);
        ctx.lineTo(x - 12, stripeH);
        ctx.closePath();
        ctx.fill();

        ctx.beginPath();
        ctx.moveTo(x, height - stripeH);
        ctx.lineTo(x + 18, height - stripeH);
        ctx.lineTo(x + 6, height);
        ctx.lineTo(x - 12, height);
        ctx.closePath();
        ctx.fill();
      }
      ctx.strokeStyle = border;
      ctx.lineWidth = 6;
      ctx.strokeRect(4, 4, width - 8, height - 8);
    } else if (style === 'neon') {
      // Subtle radial glow backdrop
      const grad = ctx.createRadialGradient(
        width * 0.5,
        height * 0.5,
        12,
        width * 0.5,
        height * 0.5,
        width * 0.62,
      );
      grad.addColorStop(0, 'rgba(255, 61, 154, 0.25)');
      grad.addColorStop(1, 'rgba(18, 13, 36, 0.0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);

      ctx.save();
      ctx.shadowColor = border;
      ctx.shadowBlur = 18;
      ctx.strokeStyle = border;
      ctx.lineWidth = 6;
      ctx.strokeRect(pad, pad, width - pad * 2, height - pad * 2);
      ctx.shadowColor = accent;
      ctx.shadowBlur = 12;
      ctx.strokeStyle = accent;
      ctx.lineWidth = 3;
      ctx.strokeRect(pad + 8, pad + 8, width - (pad + 8) * 2, height - (pad + 8) * 2);
      ctx.restore();
    } else if (style === 'warung') {
      // Comic warung red header/footer stripes + bold ink outline
      ctx.fillStyle = accent;
      ctx.fillRect(0, 0, width, Math.round(height * 0.14));
      ctx.fillRect(0, Math.round(height * 0.86), width, Math.round(height * 0.14));
      ctx.strokeStyle = border;
      ctx.lineWidth = 8;
      ctx.strokeRect(4, 4, width - 8, height - 8);
    } else if (style === 'heritage') {
      ctx.strokeStyle = border;
      ctx.lineWidth = 5;
      ctx.strokeRect(pad, pad, width - pad * 2, height - pad * 2);
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2.5;
      ctx.strokeRect(pad + 8, pad + 8, width - (pad + 8) * 2, height - (pad + 8) * 2);
      // Corner art-deco diamonds
      ctx.fillStyle = accent;
      const d = 7;
      for (const cx of [pad + 8, width - pad - 8]) {
        for (const cy of [pad + 8, height - pad - 8]) {
          ctx.beginPath();
          ctx.moveTo(cx, cy - d);
          ctx.lineTo(cx + d, cy);
          ctx.lineTo(cx, cy + d);
          ctx.lineTo(cx - d, cy);
          ctx.closePath();
          ctx.fill();
        }
      }
    } else {
      // RPPJ Green / Blue authentic highway plate with rounded white inner border
      ctx.strokeStyle = border;
      ctx.lineWidth = 6;
      const r = 14;
      const x0 = pad;
      const y0 = pad;
      const w0 = width - pad * 2;
      const h0 = height - pad * 2;
      ctx.beginPath();
      ctx.roundRect(x0, y0, w0, h0, r);
      ctx.stroke();

      // Subtle directional lane stripe at bottom of RPPJ plate
      ctx.fillStyle = accent;
      ctx.fillRect(x0 + 14, y0 + h0 - 16, w0 - 28, 5);
    }

    // Text rendering with auto-fit
    const maxTextWidth = width - pad * 4 - 16;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const titleStartSize = subtitle ? Math.round(height * 0.31) : Math.round(height * 0.42);
    const titleSize = fitFontSize(ctx, title, maxTextWidth, titleStartSize, 18, '900', preset.font);
    const titleY = subtitle ? height * 0.41 : height * 0.51;

    ctx.font = `900 ${titleSize}px ${preset.font}`;
    if (style === 'neon') {
      ctx.save();
      ctx.shadowColor = accent;
      ctx.shadowBlur = 18;
      ctx.fillStyle = fg;
      ctx.fillText(title, width * 0.5, titleY);
      ctx.restore();
    } else if (style === 'warung') {
      ctx.lineWidth = Math.max(4, Math.round(titleSize * 0.14));
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineJoin = 'round';
      ctx.strokeText(title, width * 0.5, titleY);
      ctx.fillStyle = fg;
      ctx.fillText(title, width * 0.5, titleY);
    } else {
      ctx.fillStyle = fg;
      ctx.fillText(title, width * 0.5, titleY);
    }

    if (subtitle) {
      const subSize = fitFontSize(
        ctx,
        subtitle,
        maxTextWidth,
        Math.round(height * 0.19),
        13,
        '700',
        preset.font,
      );
      ctx.font = `700 ${subSize}px ${preset.font}`;
      ctx.fillStyle = style === 'rppj-green' || style === 'rppj-blue' ? accent : accent;
      if (style === 'neon') {
        ctx.save();
        ctx.shadowColor = border;
        ctx.shadowBlur = 12;
        ctx.fillStyle = border;
        ctx.fillText(subtitle, width * 0.5, height * 0.72);
        ctx.restore();
      } else if (style === 'warning') {
        ctx.fillStyle = '#18181E';
        ctx.fillText(subtitle, width * 0.5, height * 0.7);
      } else {
        ctx.fillStyle = accent;
        ctx.fillText(subtitle, width * 0.5, height * 0.72);
      }
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function loadSheetImage(sheetUrl: string): Promise<HTMLImageElement> {
  const existing = sheetImageCache.get(sheetUrl);
  if (existing) return existing;

  const promise = new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err);
    img.src = sheetUrl;
  });

  sheetImageCache.set(sheetUrl, promise);
  return promise;
}

function drawBillboardOverlay(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  headline: string,
  subline?: string,
): void {
  // Crisp comic dark-ink outer frame
  ctx.strokeStyle = '#14111B';
  ctx.lineWidth = 14;
  ctx.strokeRect(7, 7, width - 14, height - 14);

  ctx.strokeStyle = '#FFF5D6';
  ctx.lineWidth = 3;
  ctx.strokeRect(16, 16, width - 32, height - 32);

  // Top comic headline ribbon banner
  const topBannerH = Math.round(height * 0.21);
  ctx.save();
  ctx.fillStyle = 'rgba(20, 16, 30, 0.88)';
  ctx.fillRect(14, 14, width - 28, topBannerH);
  ctx.fillStyle = '#FF5C2B';
  ctx.fillRect(14, 14 + topBannerH - 5, width - 28, 5);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const headSize = fitFontSize(
    ctx,
    headline,
    width - 64,
    Math.round(topBannerH * 0.54),
    18,
    '900',
    '"Arial Black", "Impact", sans-serif',
  );
  ctx.font = `900 ${headSize}px "Arial Black", "Impact", sans-serif`;
  ctx.lineJoin = 'round';
  ctx.lineWidth = 7;
  ctx.strokeStyle = '#120E1A';
  ctx.strokeText(headline, width * 0.5, 14 + topBannerH * 0.48);
  ctx.fillStyle = '#FFE44D';
  ctx.fillText(headline, width * 0.5, 14 + topBannerH * 0.48);
  ctx.restore();

  // Bottom comedy subline ribbon (if provided)
  if (subline) {
    const botH = Math.round(height * 0.155);
    const botY = height - 14 - botH;
    ctx.save();
    ctx.fillStyle = 'rgba(16, 14, 26, 0.9)';
    ctx.fillRect(14, botY, width - 28, botH);
    ctx.fillStyle = '#00E5FF';
    ctx.fillRect(14, botY, width - 28, 4);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const subSize = fitFontSize(
      ctx,
      subline,
      width - 64,
      Math.round(botH * 0.54),
      15,
      '800',
      '"Arial Black", "Trebuchet MS", sans-serif',
    );
    ctx.font = `800 ${subSize}px "Arial Black", "Trebuchet MS", sans-serif`;
    ctx.lineJoin = 'round';
    ctx.lineWidth = 5;
    ctx.strokeStyle = '#120E1A';
    ctx.strokeText(subline, width * 0.5, botY + botH * 0.54);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(subline, width * 0.5, botY + botH * 0.54);
    ctx.restore();
  }
}

/**
 * Draws a vivid stylized comic fallback immediately, then asynchronously loads the
 * Nano Banana sprite sheet (`sheetUrl`), crops `(col, row)` cleanly with divider trim,
 * overlays Indonesian comedy headline/subline ribbons, and flags `tex.needsUpdate = true`.
 */
export function createBillboardSliceTexture(
  sheetUrl: string,
  col: number,
  row: number,
  cols: number,
  rows: number,
  headline: string,
  subline?: string,
): THREE.CanvasTexture {
  const width = 768;
  const height = 448;
  const canvas = createOffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d');

  if (ctx) {
    // Immediate stylized comic sunburst fallback so billboard looks great from frame 0
    const grad = ctx.createLinearGradient(0, 0, width, height);
    grad.addColorStop(0, '#FF6B35');
    grad.addColorStop(0.5, '#F7B801');
    grad.addColorStop(1, '#3D2C8D');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);

    ctx.save();
    ctx.translate(width * 0.5, height * 0.55);
    ctx.fillStyle = 'rgba(255, 245, 214, 0.14)';
    const rays = 16;
    for (let i = 0; i < rays; i++) {
      const a0 = (i / rays) * Math.PI * 2;
      const a1 = ((i + 0.45) / rays) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, width * 0.75, a0, a1);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    drawBillboardOverlay(ctx, width, height, headline, subline);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;

  if (typeof Image !== 'undefined' && ctx) {
    loadSheetImage(sheetUrl)
      .then((img) => {
        const safeCols = Math.max(1, cols);
        const safeRows = Math.max(1, rows);
        const cellW = img.naturalWidth / safeCols;
        const cellH = img.naturalHeight / safeRows;

        // Trim ~2.2% inset per quadrant so sheet frame lines never bleed onto billboards
        const insetX = cellW * 0.022;
        const insetY = cellH * 0.022;
        const sx = col * cellW + insetX;
        const sy = row * cellH + insetY;
        const sw = Math.max(1, cellW - insetX * 2);
        const sh = Math.max(1, cellH - insetY * 2);

        ctx.clearRect(0, 0, width, height);
        ctx.drawImage(img, sx, sy, sw, sh, 12, 12, width - 24, height - 24);
        drawBillboardOverlay(ctx, width, height, headline, subline);
        tex.needsUpdate = true;
      })
      .catch(() => {
        // Keep stylized comic fallback if sheet fails to load
      });
  }

  return tex;
}

const wetStreaks = new Map<string, THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>>();

/** Additive smear of a lamp on wet asphalt, lying flat with its length along local Z. */
export function createWetStreak(color: string, width: number, length: number): THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial> {
  const key = `${color}|${width}|${length}`;
  let proto = wetStreaks.get(key);
  if (!proto) {
    const canvas = createOffscreenCanvas(64, 128);
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.translate(32, 64);
      ctx.scale(1, 2);
      const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, 32);
      glow.addColorStop(0, 'rgba(255,255,255,1)');
      glow.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(-32, -32, 64, 64);
      // Ripples break the smear the way standing water does.
      ctx.globalCompositeOperation = 'destination-out';
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      for (let y = -30; y < 30; y += 3.5) ctx.fillRect(-32, y + Math.sin(y * 7) * 1.2, 64, 1);
    }
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    sharedTextures.add(map);
    const geometry = new THREE.PlaneGeometry(width, length);
    geometry.rotateX(-Math.PI / 2);
    proto = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
      map, color, transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending,
      polygonOffset: true, polygonOffsetFactor: -2,
    }));
    wetStreaks.set(key, proto);
  }
  return proto.clone();
}

let cachedGround: THREE.CanvasTexture | null = null;

/** Near-white mottled paving, tiled every 16 m on the 4 km ground plane so open land is not one flat colour. */
export function getGroundTexture(): THREE.CanvasTexture {
  if (cachedGround) return cachedGround;
  const size = 256;
  const canvas = createOffscreenCanvas(size, size);
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const rand = mulberry32(20261227);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 700; i++) {
      // Kept inside the tile so no blotch is cut at a seam.
      const r = 2 + rand() * 14;
      ctx.fillStyle = `rgba(40,34,20,${0.03 + rand() * 0.05})`;
      ctx.beginPath();
      ctx.arc(r + rand() * (size - 2 * r), r + rand() * (size - 2 * r), r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(40,34,20,0.09)';
    for (let i = 0; i < size; i += 64) {
      ctx.fillRect(i, 0, 2, size);
      ctx.fillRect(0, i, size, 2);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(250, 250);
  tex.anisotropy = 4;
  cachedGround = tex;
  sharedTextures.add(tex);
  return tex;
}
