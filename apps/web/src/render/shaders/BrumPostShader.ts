import * as THREE from 'three';
import { getPaperGrainTexture } from '../materials/paperMaterials';

export interface BrumPostParams {
  speedBlur: number;
  shockwave: number;
  emakCurse: number;
  heatShimmer: number;
  tiltShift: number;
  grainStrength: number;
  time: number;
  centerX?: number;
  centerY?: number;
}

const VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

/**
 * Ding Shader × Meter Down inspired 1-pass WebGL2 Post-Processing shader:
 * - Center-masked radial speed blur (keeps car & horizon tack-sharp at 250 km/h)
 * - Electric purple-cyan chromatic edge punch on Shockwave Nitro
 * - Psychedelic opposing sine warp + RGB ink split during Emak Curse
 * - Vertical heat-haze mirage near road horizon in Surabaya 42°C weather
 * - Smooth top/bottom miniature tilt-shift blur for pop-up intro & podium
 * - Ultra-subtle warm 250gsm cardstock film grain + soft vignette
 */
const FRAGMENT_SHADER = /* glsl */ `
  precision highp float;

  uniform sampler2D tDiffuse;
  uniform sampler2D uPaperGrain;
  uniform float uSpeedBlur;
  uniform float uShockwave;
  uniform float uEmakCurse;
  uniform float uHeatShimmer;
  uniform float uTiltShift;
  uniform float uTime;
  uniform float uAspect;
  uniform vec2 uCenter;
  uniform float uGrainStrength;

  varying vec2 vUv;

  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  void main() {
    vec2 uv = vUv;

    // 1. Surabaya 42°C Heat Shimmer (localized near road horizon band)
    if (uHeatShimmer > 0.001) {
      float horizonBand = smoothstep(0.18, 0.52, uv.y) * smoothstep(0.84, 0.52, uv.y);
      float waveX = sin(uv.y * 58.0 - uTime * 7.2 + uv.x * 11.0);
      float waveY = cos(uv.x * 42.0 + uTime * 5.8);
      uv.x += waveX * 0.0024 * horizonBand * uHeatShimmer;
      uv.y += waveY * 0.0014 * horizonBand * uHeatShimmer;
    }

    // 2. Emak-Emak Curse Psychedelic Opposing Wave Warp
    if (uEmakCurse > 0.001) {
      float warp = sin(uv.y * 18.0 + uTime * 8.5) * cos(uv.x * 9.0 - uTime * 5.2);
      uv.x += warp * 0.014 * uEmakCurse;
      uv.y += sin(uv.x * 16.0 - uTime * 7.0) * 0.008 * uEmakCurse;
    }

    vec2 toCenter = uv - uCenter;
    vec2 aspectDelta = vec2(toCenter.x * uAspect, toCenter.y);
    float dist = length(aspectDelta);

    // Protect wider center car & road horizon so cruising & high-speed driving stay tack-sharp
    float edgeMask = smoothstep(0.28, 0.90, dist);

    vec3 col;

    // 3. Clean Peripheral Radial Speed Blur (6-tap gather) OR Subtle Podium Tilt-Shift
    float blurStrength = uSpeedBlur * edgeMask;
    if (blurStrength > 0.005) {
      vec2 stepDir = toCenter * (0.042 * blurStrength);
      vec3 acc = texture2D(tDiffuse, uv).rgb * 0.32;
      acc += texture2D(tDiffuse, clamp(uv - stepDir * 0.35, 0.002, 0.998)).rgb * 0.22;
      acc += texture2D(tDiffuse, clamp(uv - stepDir * 0.72, 0.002, 0.998)).rgb * 0.18;
      acc += texture2D(tDiffuse, clamp(uv - stepDir * 1.15, 0.002, 0.998)).rgb * 0.13;
      acc += texture2D(tDiffuse, clamp(uv - stepDir * 1.60, 0.002, 0.998)).rgb * 0.09;
      acc += texture2D(tDiffuse, clamp(uv - stepDir * 2.05, 0.002, 0.998)).rgb * 0.06;
      col = acc;
    } else if (uTiltShift > 0.005) {
      float band = smoothstep(0.22, 0.50, abs(uv.y - 0.5)) * uTiltShift;
      if (band > 0.01) {
        vec2 off = vec2(0.0032 / max(uAspect, 0.5), 0.0038) * band;
        vec3 acc = texture2D(tDiffuse, uv).rgb * 0.28;
        acc += texture2D(tDiffuse, clamp(uv + vec2(off.x, off.y), 0.002, 0.998)).rgb * 0.18;
        acc += texture2D(tDiffuse, clamp(uv + vec2(-off.x, off.y), 0.002, 0.998)).rgb * 0.18;
        acc += texture2D(tDiffuse, clamp(uv + vec2(off.x, -off.y), 0.002, 0.998)).rgb * 0.18;
        acc += texture2D(tDiffuse, clamp(uv + vec2(-off.x, -off.y), 0.002, 0.998)).rgb * 0.18;
        col = acc;
      } else {
        col = texture2D(tDiffuse, uv).rgb;
      }
    } else {
      col = texture2D(tDiffuse, clamp(uv, 0.001, 0.999)).rgb;
    }

    // 4. Chromatic Aberration Punch (Shockwave Nitro + Emak Curse RGB ink split)
    float caAmount = uShockwave * edgeMask * 0.022 + uEmakCurse * (0.007 + edgeMask * 0.012);
    if (caAmount > 0.0005) {
      vec2 caDir = normalize(toCenter + vec2(0.0001)) * caAmount;
      float r = texture2D(tDiffuse, clamp(uv + caDir, 0.001, 0.999)).r;
      float b = texture2D(tDiffuse, clamp(uv - caDir, 0.001, 0.999)).b;
      col.r = mix(col.r, r, 0.78);
      col.b = mix(col.b, b, 0.78);
    }

    // 5. Electric Purple-Cyan Shockwave Edge Vignette Pulse
    if (uShockwave > 0.005) {
      float pulse = 0.75 + 0.25 * sin(uTime * 22.0 - dist * 14.0);
      vec3 shockTint = mix(vec3(0.75, 0.15, 0.95), vec3(0.0, 0.92, 1.0), 0.5 + 0.5 * sin(uTime * 11.0 + uv.x * 6.0));
      col += shockTint * (edgeMask * edgeMask * uShockwave * 0.34 * pulse);
    }

    // 6. Emak Curse Magenta-Amber Comic Vignette
    if (uEmakCurse > 0.005) {
      float cursePulse = 0.65 + 0.35 * sin(uTime * 14.0);
      vec3 curseTint = mix(vec3(1.0, 0.22, 0.52), vec3(1.0, 0.78, 0.05), 0.5 + 0.5 * sin(uTime * 9.0));
      col = mix(col, col * (0.85 + curseTint * 0.45), edgeMask * uEmakCurse * 0.55 * cursePulse);
    }

    // 7. Surabaya Heat42 Golden Glare Warmth near Horizon
    if (uHeatShimmer > 0.005) {
      float sunBand = smoothstep(0.28, 0.62, uv.y) * smoothstep(0.95, 0.62, uv.y);
      col += vec3(0.11, 0.065, 0.015) * sunBand * uHeatShimmer * 0.35;
    }

    // 8. Clean Filmic Contrast + Subtle HDR Highlight Bloom Lift + Micro-Film Grain
    float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
    // Soft sunlit highlight bloom lift (crisp Riviera/Monaco sunlit sheen without muddying shadows)
    float hiMask = smoothstep(0.62, 1.45, lum);
    col += col * (0.08 * hiMask) + vec3(0.026, 0.018, 0.006) * hiMask;
    // Crisp filmic micro-contrast
    col = max(vec3(0.0), (col - 0.012) * 1.04);

    if (uGrainStrength > 0.0005) {
      float grainCap = min(uGrainStrength, 0.004);
      float microGrain = (hash12(uv * vec2(960.0, 540.0) + fract(uTime * 17.3)) - 0.5);
      col += vec3(1.0, 0.98, 0.94) * (microGrain * grainCap);
      float vig = smoothstep(0.68, 1.38, dist);
      col *= 1.0 - vig * 0.08;
    }

    gl_FragColor = vec4(col, 1.0);

    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export class BrumPostShader {
  private target: THREE.WebGLRenderTarget;
  private postScene: THREE.Scene;
  private postCamera: THREE.OrthographicCamera;
  private quadGeo: THREE.PlaneGeometry;
  private material: THREE.ShaderMaterial;
  private width = 1280;
  private height = 720;

  constructor(renderer: THREE.WebGLRenderer, width: number, height: number) {
    this.width = Math.max(1, Math.floor(width));
    this.height = Math.max(1, Math.floor(height));

    const isWebGL2 = renderer.capabilities.isWebGL2;
    const type = isWebGL2
      ? THREE.HalfFloatType
      : THREE.UnsignedByteType;

    // Hardware 4x MSAA on WebGL2 renderbuffer keeps edges razor-sharp even when post FX are active
    const maxSamples = isWebGL2 ? Math.min(4, renderer.capabilities.maxSamples || 0) : 0;
    this.target = new THREE.WebGLRenderTarget(this.width, this.height, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      type,
      samples: maxSamples,
      depthBuffer: true,
      stencilBuffer: false,
    });

    this.postScene = new THREE.Scene();
    this.postCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    this.quadGeo = new THREE.PlaneGeometry(2, 2);
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: this.target.texture },
        uPaperGrain: { value: getPaperGrainTexture() },
        uSpeedBlur: { value: 0 },
        uShockwave: { value: 0 },
        uEmakCurse: { value: 0 },
        uHeatShimmer: { value: 0 },
        uTiltShift: { value: 0 },
        uTime: { value: 0 },
        uAspect: { value: this.width / Math.max(1, this.height) },
        uCenter: { value: new THREE.Vector2(0.5, 0.48) },
        uGrainStrength: { value: 0.004 },
      },
      vertexShader: VERTEX_SHADER,
      fragmentShader: FRAGMENT_SHADER,
      depthTest: false,
      depthWrite: false,
      toneMapped: true,
    });

    const quad = new THREE.Mesh(this.quadGeo, this.material);
    quad.frustumCulled = false;
    this.postScene.add(quad);
  }

  public resize(pixelWidth: number, pixelHeight: number): void {
    const w = Math.max(1, Math.floor(pixelWidth));
    const h = Math.max(1, Math.floor(pixelHeight));
    if (w === this.width && h === this.height) return;
    this.width = w;
    this.height = h;
    this.target.setSize(w, h);
    this.material.uniforms.uAspect!.value = w / Math.max(1, h);
  }

  public render(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.Camera,
    params: BrumPostParams,
    allowDirectBypass = false,
  ): void {
    const hasActiveEffect =
      params.speedBlur > 0.015 ||
      params.shockwave > 0.01 ||
      params.emakCurse > 0.01 ||
      params.heatShimmer > 0.01 ||
      params.tiltShift > 0.015;

    // Peak-60-FPS smart bypass: skip FBO blit completely when no FX & bypass allowed (or grain off)
    if (!hasActiveEffect && (allowDirectBypass || params.grainStrength <= 0.001)) {
      renderer.setRenderTarget(null);
      renderer.render(scene, camera);
      return;
    }

    const u = this.material.uniforms;
    u.uSpeedBlur!.value = params.speedBlur;
    u.uShockwave!.value = params.shockwave;
    u.uEmakCurse!.value = params.emakCurse;
    u.uHeatShimmer!.value = params.heatShimmer;
    u.uTiltShift!.value = params.tiltShift;
    u.uTime!.value = params.time;
    u.uGrainStrength!.value = params.grainStrength;
    if (params.centerX !== undefined && params.centerY !== undefined) {
      (u.uCenter!.value as THREE.Vector2).set(params.centerX, params.centerY);
    }

    renderer.setRenderTarget(this.target);
    renderer.render(scene, camera);

    renderer.setRenderTarget(null);
    renderer.render(this.postScene, this.postCamera);
  }

  public dispose(): void {
    this.target.dispose();
    this.quadGeo.dispose();
    this.material.dispose();
  }
}
