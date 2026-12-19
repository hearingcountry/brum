import * as THREE from 'three';

export interface PaperMaterialOptions {
  roughness?: number;
  metalness?: number;
  emissive?: string | number;
  emissiveIntensity?: number;
  side?: THREE.Side;
  flatShading?: boolean;
  foil?: boolean;
  transparent?: boolean;
  opacity?: number;
  map?: THREE.Texture;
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

let cachedPaperGrain: THREE.CanvasTexture | null = null;
const sheetImageCache = new Map<string, Promise<HTMLImageElement>>();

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
  return tex;
}

/**
 * Creates a stylized Comic Pop-Up Diorama material:
 * - Default: dead-matte 250-300gsm cardstock (roughness 0.94, metalness 0.0, fine paper grain bump, flatShading).
 * - When `foil: true`: reflective metallic-acetate foil for SCBD glass bands & neon accents.
 */
export function createPaperMaterial(
  color: string | number,
  options: PaperMaterialOptions = {},
): THREE.MeshStandardMaterial {
  const isFoil = options.foil === true;
  const grain = getPaperGrainTexture();

  const params: THREE.MeshStandardMaterialParameters = {
    color: new THREE.Color(color),
    roughness: options.roughness ?? (isFoil ? 0.24 : 0.94),
    metalness: options.metalness ?? (isFoil ? 0.72 : 0.0),
    flatShading: options.flatShading ?? true,
    bumpMap: grain,
    bumpScale: isFoil ? 0.004 : 0.018,
    side: options.side ?? THREE.FrontSide,
    transparent: options.transparent ?? false,
    opacity: options.opacity ?? 1.0,
  };

  if (options.emissive !== undefined) {
    params.emissive = new THREE.Color(options.emissive);
    params.emissiveIntensity = options.emissiveIntensity ?? 1.0;
  }
  if (options.map) {
    params.map = options.map;
  }
  if (options.alphaTest !== undefined) {
    params.alphaTest = options.alphaTest;
  }

  return new THREE.MeshStandardMaterial(params);
}

/**
 * Bakes 4-step quantized toon lighting directly into vertex colors tinted by `shadowTint`
 * (inspired by Meter Down + xikhar/papercraft world-tinted shadows) for ultra-fast crisp shading.
 */
export function createBakedToonMesh(
  geometry: THREE.BufferGeometry,
  baseColor: string | number,
  shadowTint: string | number = '#36285A',
): THREE.Mesh {
  const geom = geometry.index ? geometry.toNonIndexed() : geometry.clone();
  geom.computeVertexNormals();

  const posAttr = geom.getAttribute('position');
  const normAttr = geom.getAttribute('normal');
  const count = posAttr.count;
  const colors = new Float32Array(count * 3);

  const base = new THREE.Color(baseColor);
  const tint = new THREE.Color(shadowTint);

  // World-tinted shadow tone (never muddy grey!) and crisp sunlit highlight
  const shadowColor = base.clone().multiplyScalar(0.54).lerp(tint, 0.44);
  const midShadowColor = base.clone().multiplyScalar(0.78).lerp(tint, 0.2);
  const litColor = base.clone();
  const topHighlight = base.clone().lerp(new THREE.Color('#FFF6E6'), 0.16);

  const keyLight = new THREE.Vector3(0.52, 0.78, 0.34).normalize();
  const normal = new THREE.Vector3();
  const out = new THREE.Color();

  for (let i = 0; i < count; i++) {
    normal.fromBufferAttribute(normAttr, i).normalize();
    const ndl = normal.dot(keyLight);
    const skyBias = normal.y * 0.14;
    const tone = ndl * 0.86 + skyBias;

    if (tone > 0.56) {
      out.copy(topHighlight);
    } else if (tone > 0.18) {
      out.copy(litColor);
    } else if (tone > -0.22) {
      out.copy(midShadowColor);
    } else {
      out.copy(shadowColor);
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
    roughness: 0.94,
    metalness: 0.0,
    flatShading: true,
    bumpMap: getPaperGrainTexture(),
    bumpScale: 0.014,
  });

  const mesh = new THREE.Mesh(geom, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Adds crisp thin cardstock cut-edge / fold crease lines via EdgesGeometry(geometry, 26).
 */
export function addPaperCutEdge(
  mesh: THREE.Mesh,
  edgeColor: string | number = '#1E1A2B',
  opacity: number = 0.42,
): THREE.LineSegments {
  const edges = new THREE.EdgesGeometry(mesh.geometry, 26);
  const mat = new THREE.LineBasicMaterial({
    color: new THREE.Color(edgeColor),
    transparent: opacity < 0.999,
    opacity,
    depthWrite: false,
  });
  const lines = new THREE.LineSegments(edges, mat);
  lines.renderOrder = 1;
  mesh.add(lines);
  return lines;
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
