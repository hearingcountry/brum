import { RoadEffects } from './RoadEffects';
import { PropTree } from './PropTree';
import { renderRatio, TIER_WINDOW_SEC, TierGovernor } from './resolution';
import * as THREE from 'three';
import type {
  CircuitDef,
  CircuitId,
  RaceMode,
  TrackSpline,
  Vec3,
  VehicleId,
  VehicleSimState,
  WeatherId,
} from '@brum/shared';
import type {
  CameraMode,
  PopUpPiece,
  QualityPreset,
  RaceRuntimeState,
  WorldTrackBuild,
} from '../contracts';
import { buildGeographicCity } from './tracks/buildGeographicCity';
import { createWetStreak } from './materials/paperMaterials';
import { buildCockpit, type Cockpit } from './vehicles/buildCockpit';

import {
  buildVehicleMesh,
  createGhostVehicleMesh,
  type VehicleVisualRig,
} from './vehicles/buildVehicleMesh';
import {
  createDebrisMesh,
  createDestructibleMesh,
  createHazardMesh,
  createItemBoxMesh,
  createNpcVehicleMesh,
  createProjectileMesh,
  createTokenMesh,
  createTrapMesh,
} from './vehicles/buildItemAndNpcMeshes';
import { BrumPostShader } from './shaders/BrumPostShader';
import { CameraRig } from './CameraRig';
import { ParticleSystem } from './ParticleSystem';

type ConcreteTier = '1080p' | '720p' | '540p' | '360p';

const TIER_ORDER: readonly ConcreteTier[] = ['1080p', '720p', '540p', '360p'];
const TIER_MAX_HEIGHT: Record<ConcreteTier, number> = {
  '1080p': 1080,
  '720p': 720,
  '540p': 540,
  '360p': 360,
};

/** Volcanoes seen from each city as [compass bearing, height, half width]. Placement is approximate. */
const PEAKS: Partial<Record<CircuitDef['cityId'], [number, number, number][]>> = {
  // Arjuno, Semeru, Kawi, Tengger
  malang: [[340, 0.085, 34], [125, 0.075, 26], [265, 0.06, 40], [75, 0.035, 45]],
  // Merapi, Merbabu, Menoreh hills
  jogja: [[10, 0.09, 30], [345, 0.06, 28], [280, 0.028, 55]],
};

const SKY_VERT = /* glsl */ `
  varying vec3 vLocalDir;
  varying vec2 vUv;
  void main() {
    vLocalDir = normalize(position);
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SKY_FRAG = /* glsl */ `
  precision highp float;

  uniform sampler2D uSkyTex;
  uniform float uHasTex;
  uniform vec3 uSkyTop;
  uniform vec3 uSkyMid;
  uniform vec3 uSkyHorizon;
  uniform vec3 uFogColor;
  uniform vec3 uSunColor;
  uniform vec3 uSunDir;
  uniform float uWeatherDarken;
  uniform float uWarmBoost;
  // Mountains on the horizon: compass bearing, height, half width. Zero height = none.
  uniform vec3 uPeaks[4];

  varying vec3 vLocalDir;
  varying vec2 vUv;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  float fbmClouds(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * vnoise(p);
      p = p * 2.03 + vec2(17.1, 31.7);
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec3 dir = normalize(vLocalDir);
    float h = clamp(dir.y, -0.2, 1.0);
    // Physically-inspired Rayleigh + horizon Mie sky gradient
    vec3 grad = mix(uSkyHorizon, uSkyMid, smoothstep(0.0, 0.28, max(0.0, h)));
    grad = mix(grad, uSkyTop, smoothstep(0.22, 0.85, max(0.0, h)));

    vec3 col = grad;
    if (uHasTex > 0.5) {
      // Gently blend sky artwork into upper dome without muddying horizon sunlight
      float az = atan(dir.x, dir.z) / (2.0 * 3.14159265) + 0.5;
      float uSeamless = abs(fract(az * 2.0) * 2.0 - 1.0);
      float vSky = clamp(0.18 + h * 0.85, 0.02, 0.98);
      vec3 texCol = texture2D(uSkyTex, vec2(uSeamless, vSky)).rgb;
      float texBlend = smoothstep(0.06, 0.30, h) * 0.28 * (1.0 - uWeatherDarken * 0.75);
      col = mix(grad, texCol, texBlend);
    }

    // High-altitude sunlit cirrus / cumulus cloud wisps for sky depth
    if (h > 0.02) {
      vec2 cloudUv = dir.xz / (h + 0.18) * 1.15;
      float c = fbmClouds(cloudUv);
      float cloudMask = smoothstep(0.50 - uWeatherDarken * 0.14, 0.78, c) * smoothstep(0.02, 0.18, h) * smoothstep(0.92, 0.35, h);
      float sunSide = max(dot(dir, normalize(uSunDir)), 0.0);
      vec3 cloudCol = mix(uSkyHorizon * 0.95 + vec3(0.18), uSunColor * 1.25, 0.32 + 0.45 * pow(sunSide, 3.0));
      cloudCol = mix(cloudCol, vec3(0.52, 0.58, 0.66), uWeatherDarken * 0.78);
      col = mix(col, cloudCol, cloudMask * (0.42 + uWeatherDarken * 0.32));
    }

    // Crisp golden solar disc + atmospheric Mie scatter glow (muted in overcast rain)
    float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
    float sunVisibility = 1.0 - uWeatherDarken * 0.85;
    float sunMie = pow(sunDot, 6.0) * 0.26 * sunVisibility;
    float sunHalo = pow(sunDot, 56.0) * 0.62 * sunVisibility;
    float sunDisc = smoothstep(0.9974, 0.9993, sunDot) * 2.1 * sunVisibility;
    col += uSunColor * (sunMie + sunHalo + sunDisc);

    // Subtle weather color modulation
    col = mix(col, col * vec3(0.76, 0.82, 0.90), uWeatherDarken * 0.55);
    col += vec3(0.10, 0.06, 0.015) * uWarmBoost * smoothstep(0.50, 0.02, max(0.0, h));

    // Seamless blend into warm atmospheric horizon fog
    float horizonFog = 1.0 - smoothstep(-0.02, 0.13, h);
    col = mix(col, uFogColor, horizonFog);

    // The dome sits 40 m low, so eye level is near h = 0.045.
    float bearing = atan(dir.x, -dir.z);
    float peak = 0.0;
    for (int i = 0; i < 4; i++) {
      float off = bearing - uPeaks[i].x;
      float d = abs(atan(sin(off), cos(off))) / max(uPeaks[i].z, 0.01);
      peak = max(peak, uPeaks[i].y * pow(max(0.0, 1.0 - d), 1.5));
    }
    if (peak > 0.0) {
      peak += (0.0025 * sin(bearing * 37.0) + 0.0015 * sin(bearing * 89.0)) * smoothstep(0.0, 0.02, peak);
      float rock = smoothstep(0.046 + peak, 0.043 + peak, h);
      col = mix(col, mix(uFogColor, vec3(0.16, 0.25, 0.40), 0.5 - 0.3 * uWeatherDarken), rock);
    }

    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const ENV_VERT = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const ENV_FRAG = /* glsl */ `
  precision highp float;
  uniform vec3 uSkyTop;
  uniform vec3 uSkyMid;
  uniform vec3 uSkyHorizon;
  uniform vec3 uSunColor;
  uniform vec3 uSunDir;
  uniform vec3 uGroundColor;
  uniform float uSunIntensity;
  varying vec3 vDir;
  void main() {
    vec3 d = normalize(vDir);
    float y = d.y;
    vec3 sky = mix(uSkyHorizon, uSkyMid, smoothstep(0.0, 0.30, max(0.0, y)));
    sky = mix(sky, uSkyTop * 1.15, smoothstep(0.24, 0.88, max(0.0, y)));
    // Soft bright cloud-belt bounce in upper hemisphere for rich automotive clearcoat & glass reflections
    float az = atan(d.x, d.z);
    float cloudBand = exp(-pow((y - 0.28) * 4.5, 2.0)) * (0.55 + 0.45 * sin(az * 5.0 + 1.2) * cos(az * 3.0));
    sky += (uSkyHorizon * 0.42 + vec3(0.22)) * cloudBand * (0.45 + 0.55 * uSunIntensity);
    // Grounded urban horizon silhouette & warm tarmac bounce below horizon
    float cityH = 0.03 + 0.045 * fract(sin(floor(az * 14.0) * 78.233) * 43758.5453);
    float inCity = step(0.0, y) * (1.0 - smoothstep(cityH, cityH + 0.015, y));
    sky = mix(sky, uGroundColor * 0.9 + uSkyHorizon * 0.22, inCity * 0.65);
    vec3 ground = mix(uSkyHorizon * 0.42, uGroundColor * 0.85, smoothstep(0.0, -0.32, y));
    vec3 col = y >= 0.0 ? sky : ground;
    float horizonGlow = exp(-abs(y) * 8.5) * 0.32;
    col += uSkyHorizon * horizonGlow;
    // High-dynamic-range solar disc & specular corona for crisp metallic & wet-asphalt speculars
    float sunDot = max(dot(d, normalize(uSunDir)), 0.0);
    col += uSunColor * (pow(sunDot, 8.0) * 0.85 + pow(sunDot, 72.0) * 4.8 + smoothstep(0.996, 0.999, sunDot) * 14.0) * uSunIntensity;
    gl_FragColor = vec4(col, 1.0);
  }
`;

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

/**
 * Master Three.js SceneRenderer for **Brum** ("Comic Pop-Up Diorama").
 * - Seamless Nano Banana sky dome + weather-adaptive lighting & fog
 * - Ding Shader-style Auto Adaptive Resolution (1080p / 720p / 540p / 360p)
 * - 1-pass WebGL2 BrumPostShader with smart bypass
 * - Pop-Up Papercraft Hinge Unfolding during countdown intro
 * - Full dynamic actor syncing: 8 vehicles, PB ghost, Paket COD, ⭐ tokens,
 *   destructibles, flying debris, hazards, projectiles, traps, NPC traffic, particles!
 */
export class SceneRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly cameraRig: CameraRig;
  private readonly postShader: BrumPostShader;
  private readonly roadEffects = new RoadEffects();
  private readonly particles: ParticleSystem;
  private readonly textureLoader = new THREE.TextureLoader();

  // Lighting, Sky & Procedural PMREM Environment Map
  private readonly pmremGenerator: THREE.PMREMGenerator;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private readonly sunDir = new THREE.Vector3(52, 78, 38).normalize();
  private readonly shadowAxisX = new THREE.Vector3();
  private readonly shadowAxisY = new THREE.Vector3();
  private readonly shadowTargetVec = new THREE.Vector3();
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly sunLight: THREE.DirectionalLight;
  private readonly rimLight: THREE.DirectionalLight;
  private readonly fog: THREE.FogExp2;
  private readonly skyMesh: THREE.Mesh;
  private readonly skyMat: THREE.ShaderMaterial;
  private skyTex: THREE.Texture | null = null;

  // World & Dynamic Entity Containers
  private worldTrack: WorldTrackBuild | null = null;
  private roadDeckMesh: THREE.Mesh | null = null;
  private currentCircuit: CircuitDef | null = null;
  private currentWeather: WeatherId = 'dusk';

  private readonly dynamicRoot = new THREE.Group();
  private readonly racerRigs = new Map<string, VehicleVisualRig>();
  private ghostRig: VehicleVisualRig | null = null;
  private ghostVehicleId: VehicleId | null = null;
  private cockpit: Cockpit | null = null;

  private readonly itemBoxMeshes = new Map<string, THREE.Group>();
  private readonly tokenMeshes = new Map<string, THREE.Group>();
  private readonly destructibleMeshes = new Map<string, THREE.Group>();
  private readonly debrisMeshes = new Map<string, THREE.Mesh>();
  private readonly hazardMeshes = new Map<string, THREE.Group>();
  private readonly projectileMeshes = new Map<string, THREE.Group>();
  private readonly trapMeshes = new Map<string, THREE.Group>();
  private readonly npcMeshes = new Map<string, THREE.Group>();

  // Quality & Adaptive Resolution state
  private qualityPreset: QualityPreset = 'auto';
  private activeTier: ConcreteTier = '1080p';
  private cssWidth = 1280;
  private cssHeight = 720;
  private effectiveFps = 60;
  private adaptiveTimerSec = 0;
  private adaptiveWarmupSec = 0;
  private readonly governor = new TierGovernor();
  private elapsedSec = 0;

  // Reusable scratch vectors (zero per-frame allocations)
  private readonly tempVec3 = new THREE.Vector3();
  private readonly tempCamDir = new THREE.Vector3();
  private readonly tempToTarget = new THREE.Vector3();
  private readonly playerVec = new THREE.Vector3();
  private readonly ghostSimState: VehicleSimState;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.cssWidth = Math.max(320, canvas.clientWidth || window.innerWidth || 1280);
    this.cssHeight = Math.max(180, canvas.clientHeight || window.innerHeight || 720);

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
      stencil: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene = new THREE.Scene();
    this.fog = new THREE.FogExp2('#E8B892', 0.00145);
    this.scene.fog = this.fog;

    // Precompute orthogonal light-view-plane axes for texel-snapped shadow stabilization
    this.shadowAxisX.crossVectors(this.sunDir, new THREE.Vector3(0, 1, 0)).normalize();
    this.shadowAxisY.crossVectors(this.sunDir, this.shadowAxisX).normalize();

    this.pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    this.pmremGenerator.compileEquirectangularShader();

    this.camera = new THREE.PerspectiveCamera(
      56,
      this.cssWidth / Math.max(1, this.cssHeight),
      0.35,
      1400,
    );
    this.cameraRig = new CameraRig(this.camera);
    this.scene.add(this.camera); // so the cockpit parented to it renders

    // Sky Dome
    const skyGeo = new THREE.SphereGeometry(960, 28, 18);
    this.skyMat = new THREE.ShaderMaterial({
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      uniforms: {
        uSkyTex: { value: null },
        uHasTex: { value: 0 },
        uSkyTop: { value: new THREE.Color('#243B6B') },
        uSkyMid: { value: new THREE.Color('#C87868') },
        uSkyHorizon: { value: new THREE.Color('#F9C482') },
        uFogColor: { value: new THREE.Color('#E8B892') },
        uSunColor: { value: new THREE.Color('#FFD49E') },
        uSunDir: { value: this.sunDir.clone() },
        uWeatherDarken: { value: 0 },
        uWarmBoost: { value: 0 },
        uPeaks: { value: Array.from({ length: 4 }, () => new THREE.Vector3()) },
      },
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    this.skyMesh = new THREE.Mesh(skyGeo, this.skyMat);
    this.skyMesh.frustumCulled = false;
    this.scene.add(this.skyMesh);

    // Grounded Warm Sunlit Atmospheric Lighting Rig
    this.hemiLight = new THREE.HemisphereLight('#9DB8E0', '#343A52', 1.05);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight('#FFD49E', 3.15);
    this.sunLight.position.set(52, 78, 38);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 260;
    const d = 44;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.00014;
    this.sunLight.shadow.normalBias = 0.024;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.rimLight = new THREE.DirectionalLight('#8DB9E8', 0.45);
    this.rimLight.position.set(-60, 42, -75);
    this.scene.add(this.rimLight);

    // Generate initial sky+sun+city PMREM environment reflections immediately
    this.rebuildEnvironmentMap(
      new THREE.Color('#243B6B'),
      new THREE.Color('#C87868'),
      new THREE.Color('#F9C482'),
      new THREE.Color('#FFD49E'),
      new THREE.Color('#343A52'),
      'dusk',
    );

    this.scene.add(this.dynamicRoot);

    this.particles = new ParticleSystem();
    this.scene.add(this.particles.root, this.roadEffects.root);

    this.postShader = new BrumPostShader(this.renderer, this.cssWidth, this.cssHeight);

    // Start at balanced high tier if high-DPI laptop/desktop
    this.activeTier = window.devicePixelRatio > 1.5 ? '720p' : '1080p';
    this.applyResolution();

    // Reusable dummy VehicleSimState for driving ghost rig smoothly
    this.ghostSimState = {
      id: '__pb_ghost',
      slot: 99,
      name: 'PB Ghost',
      vehicleId: 'bajaj-turbo',
      isPlayer: false,
      pos: { x: 0, y: 0, z: 0 },
      vel: { x: 0, y: 0, z: 0 },
      yaw: 0,
      pitch: 0,
      roll: 0,
      speedMs: 36,
      splineS: 0,
      lateralX: 0,
      lap: 1,
      lapProgress: 0,
      sectorIndex: 0,
      rank: 1,
      grounded: true,
      inTunnel: false,
      wrongWay: false,
      drifting: false,
      driftDir: 0,
      driftGauge: 0,
      driftStage: 0,
      fireTier: 0,
      reserveTimerMs: 0,
      nitro: 0,
      nitroMode: 'none',
      perfectWindowActive: false,
      airborneTimeMs: 0,
      stuntCombo: 0,
      stuntPitchAngle: 0,
      stuntRollAngle: 0,
      spin360TimerMs: 0,
      tokens: 0,
      heldItem: null,
      shieldTimerMs: 0,
      stunTimerMs: 0,
      emakCurseTimerMs: 0,
      jukirTimerMs: 0,
      heatLevel: 0,
      finished: false,
      finishTimeMs: 0,
      currentLapStartMs: 0,
      lapTimesMs: [],
      sectorBestMs: [],
      propsSmashed: 0,
      takedowns: 0,
      maxSpeedKmh: 0,
      blueFireTimeMs: 0,
      driftTier3Count: 0,
      buswayTimeMs: 0,
      fountainJumps: 0,
    };
  }

  // ==========================================================================
  // CIRCUIT & WEATHER MANAGEMENT
  // ==========================================================================

  public getLoadedCircuitId(): CircuitId | null {
    return this.currentCircuit?.id ?? null;
  }

  public loadCircuit(
    circuit: CircuitDef,
    spline: TrackSpline,
    weatherId: WeatherId,
    mode: RaceMode = 'arcade',
  ): void {
    this.clearDynamicEntities();

    if (this.worldTrack) {
      this.scene.remove(this.worldTrack.root);
      this.worldTrack.dispose();
      this.worldTrack = null;
      this.roadDeckMesh = null;
    }

    this.currentCircuit = circuit;
    this.adaptiveWarmupSec = 3;
    this.cameraRig.reset();
    this.particles.reset();
    this.roadEffects.reset();

    const builtTrack = buildGeographicCity(circuit, spline, mode);
    this.worldTrack = builtTrack;
    this.scene.add(builtTrack.root);
    this.roadDeckMesh = builtTrack.root.getObjectByName('track-road-deck') as THREE.Mesh | null;

    // Stand all buildings & landmarks solid at full architectural scale immediately (no pop-up toy folding!)
    this.standAllLandmarksFullScale();

    const peaks = PEAKS[circuit.cityId] ?? [];
    (this.skyMat.uniforms.uPeaks!.value as THREE.Vector3[]).forEach((v, i) => {
      const [bearing, height, halfWidth] = peaks[i] ?? [0, 0, 0];
      v.set(THREE.MathUtils.degToRad(bearing), height, THREE.MathUtils.degToRad(halfWidth));
    });

    // Load Sky Artwork onto seamless dome
    this.loadSkyTexture(circuit.skyImage);

    // Apply circuit palette, PMREM environment reflections, road wetness & weather atmosphere
    this.setWeather(weatherId);
  }

  private rebuildEnvironmentMap(
    skyTop: THREE.Color,
    skyMid: THREE.Color,
    skyHorizon: THREE.Color,
    sunCol: THREE.Color,
    groundCol: THREE.Color,
    weatherId: WeatherId,
  ): void {
    const envScene = new THREE.Scene();
    const envGeo = new THREE.SphereGeometry(20, 24, 16);
    const envMat = new THREE.ShaderMaterial({
      vertexShader: ENV_VERT,
      fragmentShader: ENV_FRAG,
      uniforms: {
        uSkyTop: { value: skyTop.clone() },
        uSkyMid: { value: skyMid.clone() },
        uSkyHorizon: { value: skyHorizon.clone() },
        uSunColor: { value: sunCol.clone() },
        uSunDir: { value: this.sunDir.clone() },
        uGroundColor: { value: groundCol.clone() },
        uSunIntensity: { value: weatherId === 'rain' ? 0.35 : weatherId === 'heat42' ? 1.25 : 1.0 },
      },
      side: THREE.BackSide,
      depthWrite: false,
    });
    const envSphere = new THREE.Mesh(envGeo, envMat);
    envScene.add(envSphere);

    const nextRT = this.pmremGenerator.fromScene(envScene, 0.04);
    envGeo.dispose();
    envMat.dispose();

    if (this.envRT) {
      this.envRT.dispose();
    }
    this.envRT = nextRT;
    this.scene.environment = nextRT.texture;
  }

  private applyRoadWetness(weatherId: WeatherId): void {
    if (!this.roadDeckMesh) return;
    const mats = Array.isArray(this.roadDeckMesh.material)
      ? this.roadDeckMesh.material
      : [this.roadDeckMesh.material];
    const isRain = weatherId === 'rain';
    for (let i = 0; i < mats.length; i++) {
      const m = mats[i];
      if (m instanceof THREE.MeshStandardMaterial) {
        const isCobble = i === 2;
        if (isRain) {
          m.roughness = isCobble ? 0.32 : 0.24;
          m.metalness = 0.18;
          m.envMapIntensity = 1.45;
        } else {
          m.roughness = isCobble ? 0.86 : 0.78;
          m.metalness = 0.06;
          m.envMapIntensity = 0.45;
        }
        m.needsUpdate = true;
      }
    }
  }

  private loadSkyTexture(url: string): void {
    if (this.skyTex) {
      this.skyTex.dispose();
      this.skyTex = null;
    }
    this.skyMat.uniforms.uHasTex!.value = 0;

    if (!url) return;
    this.textureLoader.load(
      url,
      (tex) => {
        // Ensure we didn't dispose or switch away
        if (this.currentCircuit && this.currentCircuit.skyImage !== url) {
          tex.dispose();
          return;
        }
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.wrapS = THREE.MirroredRepeatWrapping;
        tex.wrapT = THREE.ClampToEdgeWrapping;
        this.skyTex = tex;
        this.skyMat.uniforms.uSkyTex!.value = tex;
        this.skyMat.uniforms.uHasTex!.value = 1;
      },
      undefined,
      () => {
        // Graceful fallback: procedural palette gradient stays active
        this.skyMat.uniforms.uHasTex!.value = 0;
      },
    );
  }

  public setWeather(weatherId: WeatherId): void {
    this.currentWeather = weatherId;
    const pal = this.currentCircuit?.palette;

    const skyTop = new THREE.Color(pal?.skyTop ?? '#243B6B');
    const skyMid = new THREE.Color(pal?.skyMid ?? '#C87868');
    const skyHorizon = new THREE.Color(pal?.skyHorizon ?? '#F9C482');
    const fogCol = new THREE.Color(pal?.fogColor ?? '#E8B892');
    const sunCol = new THREE.Color(pal?.sunColor ?? '#FFD49E');
    const ambCol = new THREE.Color(pal?.ambientColor ?? '#9DB8E0');
    const shadowTint = new THREE.Color(pal?.shadowTint ?? '#343A52');

    let fogDensity = 0.00125;
    let sunIntensity = 3.1;
    let hemiIntensity = 1.05;
    let weatherDarken = 0;
    let warmBoost = 0;

    if (weatherId === 'rain') {
      // Moody cool overcast tropical downpour with gleaming wet asphalt
      skyTop.set('#27354A');
      skyMid.set('#475870');
      skyHorizon.set('#7A8BA3');
      fogCol.set('#64748B');
      sunCol.set('#C6D9F2');
      ambCol.set('#8CA6C8');
      shadowTint.set('#252F40');
      sunIntensity = 1.45;
      hemiIntensity = 1.25;
      fogDensity = 0.00245;
      weatherDarken = 0.72;
      this.renderer.toneMappingExposure = 1.02;
    } else if (weatherId === 'heat42') {
      // Crisp sunlit Mediterranean / tropical afternoon contrast (Monaco Astra inspired!)
      skyTop.lerp(new THREE.Color('#1E5EB0'), 0.72);
      skyMid.lerp(new THREE.Color('#6FAEE0'), 0.68);
      skyHorizon.lerp(new THREE.Color('#F7E3BE'), 0.72);
      fogCol.lerp(new THREE.Color('#D4DFEC'), 0.65);
      sunCol.set('#FFF2D4');
      ambCol.set('#C8E0FF');
      sunIntensity = 3.95;
      hemiIntensity = 0.98;
      fogDensity = 0.00095;
      warmBoost = 0.42;
      this.renderer.toneMappingExposure = 1.06;
    } else {
      // Golden-hour crisp sunlit dusk with rich warm key & cool sky fill
      fogDensity = 0.0012;
      this.renderer.toneMappingExposure = 1.04;
    }

    this.fog.color.copy(fogCol);
    this.fog.density = fogDensity;
    this.scene.background = fogCol;
    this.scene.environmentIntensity = weatherId === 'rain' ? 0.78 : 0.96;

    this.hemiLight.color.copy(ambCol);
    this.hemiLight.groundColor.copy(shadowTint);
    this.hemiLight.intensity = hemiIntensity;

    this.sunLight.color.copy(sunCol);
    this.sunLight.intensity = sunIntensity;

    this.skyMat.uniforms.uSkyTop!.value.copy(skyTop);
    this.skyMat.uniforms.uSkyMid!.value.copy(skyMid);
    this.skyMat.uniforms.uSkyHorizon!.value.copy(skyHorizon);
    this.skyMat.uniforms.uFogColor!.value.copy(fogCol);
    this.skyMat.uniforms.uSunColor!.value.copy(sunCol);
    this.skyMat.uniforms.uWeatherDarken!.value = weatherDarken;
    this.skyMat.uniforms.uWarmBoost!.value = warmBoost;

    // Regenerate procedural sky+sun+city PMREM environment map & update wet tarmac reflections!
    this.rebuildEnvironmentMap(skyTop, skyMid, skyHorizon, sunCol, shadowTint, weatherId);
    this.applyRoadWetness(weatherId);
  }

  // ==========================================================================
  // QUALITY PRESETS & AUTO ADAPTIVE RESOLUTION (Ding Shader-inspired)
  // ==========================================================================

  public setQuality(preset: QualityPreset): void {
    this.qualityPreset = preset;
    if (preset !== 'auto') {
      this.activeTier = preset;
    } else {
      this.adaptiveTimerSec = 0;
      this.governor.reset();
    }
    this.applyResolution();
  }

  public getQuality(): QualityPreset {
    return this.qualityPreset;
  }

  public getEffectiveFps(): number {
    return Math.round(this.effectiveFps);
  }

  private applyResolution(): void {
    const targetH = TIER_MAX_HEIGHT[this.activeTier];
    const effectiveRatio = renderRatio(this.cssWidth, this.cssHeight, window.devicePixelRatio, targetH);

    this.renderer.setPixelRatio(effectiveRatio);
    this.renderer.setSize(this.cssWidth, this.cssHeight, false);

    const pixelW = Math.max(1, Math.floor(this.cssWidth * effectiveRatio));
    const pixelH = Math.max(1, Math.floor(this.cssHeight * effectiveRatio));
    this.postShader.resize(pixelW, pixelH);

    // Crisp 2048x2048 shadows on 1080p & 720p tiers, 1024x1024 on 540p
    const wantShadows = this.activeTier !== '360p';
    if (this.renderer.shadowMap.enabled !== wantShadows) {
      this.renderer.shadowMap.enabled = wantShadows;
      this.sunLight.castShadow = wantShadows;
    }
    const desiredMapSize =
      this.activeTier === '1080p' || this.activeTier === '720p' ? 2048 : 1024;
    if (wantShadows && this.sunLight.shadow.mapSize.x !== desiredMapSize) {
      this.sunLight.shadow.mapSize.set(desiredMapSize, desiredMapSize);
      this.sunLight.shadow.map?.dispose();
      this.sunLight.shadow.map = null;
    }
  }

  private updateAdaptiveResolution(dt: number): void {
    // Pauses, hidden tabs and stalls are not GPU cost, so they must not drop the tier.
    if (dt > 0.25) {
      this.adaptiveTimerSec = 0;
      return;
    }
    const instantFps = clamp(1 / Math.max(0.004, dt), 10, 144);
    this.effectiveFps = this.effectiveFps * 0.92 + instantFps * 0.08;

    if (this.qualityPreset !== 'auto') return;
    // Shader compiles on the first frames of a circuit would read as a slow GPU.
    if (this.adaptiveWarmupSec > 0) {
      this.adaptiveWarmupSec -= dt;
      return;
    }

    this.adaptiveTimerSec += dt;
    if (this.adaptiveTimerSec < TIER_WINDOW_SEC) return;
    this.adaptiveTimerSec = 0;

    const current = TIER_ORDER.indexOf(this.activeTier);
    const next = this.governor.window(current, this.effectiveFps, TIER_ORDER.length - 1);
    if (next !== current) {
      this.activeTier = TIER_ORDER[next]!;
      this.applyResolution();
    }
  }

  // ==========================================================================
  // CAMERA & PROJECTION API
  // ==========================================================================

  public cycleCameraMode(): CameraMode {
    return this.cameraRig.cycleMode();
  }

  public toggleCinematicCamera(): CameraMode {
    return this.cameraRig.toggleCinematic();
  }

  public getCameraMode(): CameraMode {
    return this.cameraRig.getMode();
  }

  public getCamera(): THREE.PerspectiveCamera {
    return this.camera;
  }

  public projectToScreen(
    pos: Vec3,
    width: number,
    height: number,
  ): { x: number; y: number; visible: boolean; scale: number } {
    this.tempVec3.set(pos.x, pos.y, pos.z);
    this.camera.getWorldDirection(this.tempCamDir);
    this.tempToTarget.copy(this.tempVec3).sub(this.camera.position);
    const dist = this.tempToTarget.length();
    const inFront = this.tempToTarget.dot(this.tempCamDir) > 0.25;

    this.tempVec3.project(this.camera);
    const visible =
      inFront &&
      this.tempVec3.z >= -1 &&
      this.tempVec3.z <= 1 &&
      this.tempVec3.x >= -1.15 &&
      this.tempVec3.x <= 1.15 &&
      this.tempVec3.y >= -1.15 &&
      this.tempVec3.y <= 1.15;

    const x = (this.tempVec3.x * 0.5 + 0.5) * width;
    const y = (-this.tempVec3.y * 0.5 + 0.5) * height;
    const scale = clamp(24 / Math.max(4, dist), 0.35, 1.8);

    return { x, y, visible, scale };
  }

  // ==========================================================================
  // SOLID LANDMARK PLACEMENT (No toy pop-up unfolding!)
  // ==========================================================================

  private standAllLandmarksFullScale(): void {
    if (!this.worldTrack) return;
    const pieces: PopUpPiece[] = this.worldTrack.popUpPieces;
    for (let i = 0; i < pieces.length; i++) {
      const p = pieces[i]!;
      if (p.kind === 'rise') {
        p.object.scale.y = p.targetScaleY;
      } else {
        p.object.rotation.x = p.targetRotX;
      }
    }
  }

  // ==========================================================================
  // DYNAMIC ENTITY SYNCING (ZERO PER-FRAME ALLOCATIONS)
  // ==========================================================================

  private syncDynamicEntities(state: RaceRuntimeState, dt: number): void {
    const t = this.elapsedSec;

    // 1. Sync All 8 Racers
    const activeRacerIds = new Set<string>();
    for (const racer of state.racers) {
      activeRacerIds.add(racer.id);
      let rig = this.racerRigs.get(racer.id);
      if (!rig || rig.vehicleId !== racer.vehicleId) {
        if (rig) {
          this.dynamicRoot.remove(rig.root);
          rig.dispose();
        }
        rig = buildVehicleMesh(racer.vehicleId);
        const streak = createWetStreak('#ff3a26', 1.8, 6);
        streak.name = 'wet-streak';
        streak.position.z = -3.6;
        rig.root.add(streak);
        this.dynamicRoot.add(rig.root);
        this.racerRigs.set(racer.id, rig);
      }
      rig.updateRig(racer, dt, t);
      const streak = rig.root.getObjectByName('wet-streak')!;
      streak.visible = state.weatherId === 'rain' && racer.grounded;
      streak.position.y = 0.03 - rig.root.position.y;
    }
    for (const [id, rig] of this.racerRigs) {
      if (!activeRacerIds.has(id)) {
        this.dynamicRoot.remove(rig.root);
        rig.dispose();
        this.racerRigs.delete(id);
      }
    }

    // 2. Sync Optional PB Ghost Vehicle
    const player = state.racers[state.playerIndex] ?? state.racers[0];
    if (state.ghostEnabled && state.ghostFrame && player) {
      if (!this.ghostRig || this.ghostVehicleId !== player.vehicleId) {
        if (this.ghostRig) {
          this.dynamicRoot.remove(this.ghostRig.root);
          this.ghostRig.dispose();
        }
        this.ghostRig = createGhostVehicleMesh(player.vehicleId);
        this.ghostVehicleId = player.vehicleId;
        this.dynamicRoot.add(this.ghostRig.root);
      }
      this.ghostRig.root.visible = true;
      const gf = state.ghostFrame;
      this.ghostSimState.vehicleId = player.vehicleId;
      this.ghostSimState.pos = gf.pos;
      this.ghostSimState.yaw = gf.yaw;
      this.ghostSimState.pitch = gf.pitch;
      this.ghostSimState.roll = gf.roll;
      this.ghostSimState.splineS = gf.splineS;
      this.ghostSimState.fireTier = gf.fireTier;
      this.ghostSimState.nitroMode = gf.nitroMode;
      this.ghostSimState.drifting = gf.drifting;
      this.ghostRig.updateRig(this.ghostSimState, dt, t);
    } else if (this.ghostRig) {
      this.ghostRig.root.visible = false;
    }

    // 6. Sync Flying Active Debris
    const activeDebrisIds = new Set<string>();
    for (let i = 0; i < state.debris.length; i++) {
      const deb = state.debris[i]!;
      activeDebrisIds.add(deb.id);
      let mesh = this.debrisMeshes.get(deb.id);
      if (!mesh) {
        mesh = createDebrisMesh(deb.kind, deb.color);
        this.dynamicRoot.add(mesh);
        this.debrisMeshes.set(deb.id, mesh);
      }
      mesh.position.set(deb.pos.x, deb.pos.y, deb.pos.z);
      mesh.rotation.set(deb.rot.x, deb.rot.y, deb.rot.z);
      const remain01 = clamp(1 - deb.lifeMs / Math.max(1, deb.maxLifeMs), 0, 1);
      mesh.scale.setScalar(0.52 * Math.min(1, remain01 * 4));
    }
    for (const [id, mesh] of this.debrisMeshes) {
      if (!activeDebrisIds.has(id)) {
        this.drop(mesh);
        this.debrisMeshes.delete(id);
      }
    }

    // 7. Sync Road Hazards (animated blinking angkot, waving Pak Ogah, pothole "!", puddles!)
    for (let i = 0; i < state.hazards.length; i++) {
      const haz = state.hazards[i]!;
      let mesh = this.hazardMeshes.get(haz.id);
      if (!mesh) {
        mesh = createHazardMesh(haz.kind, haz.width, haz.length);
        mesh.position.set(haz.pos.x, haz.pos.y, haz.pos.z);
        mesh.rotation.y = haz.yaw;
        this.dynamicRoot.add(mesh);
        this.hazardMeshes.set(haz.id, mesh);
      }
      if (haz.kind === 'pothole') {
        const warn = mesh.getObjectByName('bobWarn');
        if (warn) {
          warn.position.y = 1.55 + Math.sin(t * 5.2 + i) * 0.16;
          warn.lookAt(this.camera.position);
        }
      } else if (haz.kind === 'angkot-ngetem') {
        const blink = mesh.getObjectByName('hazardBlinkers');
        if (blink) blink.visible = Math.sin(t * 14) > 0;
      } else if (haz.kind === 'pak-ogah') {
        const flag = mesh.getObjectByName('waveFlag');
        if (flag) flag.rotation.z = Math.sin(t * 7.5 + i) * 0.42;
      } else if (haz.kind === 'flood-puddle') {
        const rip = mesh.getObjectByName('puddleRipple');
        if (rip) {
          const cycle = (t * 0.85 + i * 0.37) % 1;
          const bx = (rip.userData.baseScaleX as number) || 2;
          const bz = (rip.userData.baseScaleZ as number) || 3;
          rip.scale.set(bx * (0.25 + cycle * 0.85), bz * (0.25 + cycle * 0.85), 1);
          const rMat = (rip as THREE.Mesh).material as THREE.MeshBasicMaterial;
          rMat.opacity = (1 - cycle) * 0.62;
        }
      }
    }

    // 8. Sync Battle Projectiles (Gas Melon, Tahu Bulat, Emak Curse rocket!)
    const activeProjIds = new Set<string>();
    for (let i = 0; i < state.projectiles.length; i++) {
      const proj = state.projectiles[i]!;
      activeProjIds.add(proj.id);
      let mesh = this.projectileMeshes.get(proj.id);
      if (!mesh) {
        mesh = createProjectileMesh(proj.itemId, proj.juiced);
        this.dynamicRoot.add(mesh);
        this.projectileMeshes.set(proj.id, mesh);
      }
      mesh.position.set(proj.pos.x, proj.pos.y + 0.6, proj.pos.z);
      mesh.rotation.y = proj.yaw;
      if (proj.itemId === 'gas-melon') {
        mesh.rotation.z = t * 14;
        const tail = mesh.getObjectByName('rocketTail');
        if (tail) tail.scale.z = 0.85 + Math.sin(t * 48) * 0.25;
      } else if (proj.itemId === 'tahu-bulat-shot') {
        mesh.rotation.x = t * 11;
      } else {
        const ring = mesh.getObjectByName('spinRing');
        if (ring) ring.rotation.z = t * 9;
      }
    }
    for (const [id, mesh] of this.projectileMeshes) {
      if (!activeProjIds.has(id)) {
        this.drop(mesh);
        this.projectileMeshes.delete(id);
      }
    }

    // 9. Sync Road Traps (Juru Parkir Gaib & Oil Slick)
    const activeTrapIds = new Set<string>();
    for (let i = 0; i < state.traps.length; i++) {
      const trap = state.traps[i]!;
      if (trap.triggered) continue;
      activeTrapIds.add(trap.id);
      let mesh = this.trapMeshes.get(trap.id);
      if (!mesh) {
        mesh = createTrapMesh(trap.kind, trap.radius);
        this.dynamicRoot.add(mesh);
        this.trapMeshes.set(trap.id, mesh);
      }
      mesh.position.set(trap.pos.x, trap.pos.y, trap.pos.z);
      if (trap.kind === 'jukir-gaib') {
        const avatar = mesh.getObjectByName('jukirFloat');
        if (avatar) {
          avatar.position.y = 0.88 + Math.sin(t * 6.5 + i) * 0.14;
          avatar.rotation.y = t * 3.2;
        }
        const ring = mesh.getObjectByName('trapRing');
        if (ring) {
          const p = 0.92 + Math.sin(t * 10) * 0.12;
          ring.scale.setScalar(p);
        }
      }
    }
    for (const [id, mesh] of this.trapMeshes) {
      if (!activeTrapIds.has(id)) {
        this.drop(mesh);
        this.trapMeshes.delete(id);
      }
    }

    // 10. Sync Moving NPC Traffic (TransJakarta, Suroboyo Bus, Angkot, Ojol)
    const activeNpcIds = new Set<string>();
    for (let i = 0; i < state.npcTraffic.length; i++) {
      const npc = state.npcTraffic[i]!;
      activeNpcIds.add(npc.id);
      let mesh = this.npcMeshes.get(npc.id);
      if (!mesh) {
        mesh = createNpcVehicleMesh(npc.kind, npc.color);
        this.dynamicRoot.add(mesh);
        this.npcMeshes.set(npc.id, mesh);
      }
      mesh.position.set(npc.pos.x, npc.pos.y, npc.pos.z);
      mesh.rotation.y = npc.yaw;
      const wheels = mesh.userData.wheels as THREE.Object3D[] | undefined;
      if (wheels) {
        const spin = npc.speedMs * dt * 2.2;
        for (const w of wheels) w.rotation.x += spin;
      }
    }
    for (const [id, mesh] of this.npcMeshes) {
      if (!activeNpcIds.has(id)) {
        this.drop(mesh);
        this.npcMeshes.delete(id);
      }
    }
  }

  /** The bumper camera is the driver's view: swap the player's model for its controls. */
  private syncCockpit(state: RaceRuntimeState): void {
    const player = state.racers[state.playerIndex];
    if (!player) return;
    const on = state.phase === 'racing' && this.cameraRig.getMode() === 'bumper';
    const rig = this.racerRigs.get(player.id);
    if (rig) rig.root.visible = !on;
    if (on && this.cockpit?.vehicleId !== player.vehicleId) {
      this.removeCockpit();
      this.cockpit = buildCockpit(player.vehicleId);
      this.camera.add(this.cockpit.root);
    }
    if (!this.cockpit) return;
    this.cockpit.root.visible = on;
    // Narrow portrait screens squeeze the frame instead of cropping it away.
    this.cockpit.root.scale.x = Math.min(1, this.camera.aspect / 1.7);
    this.cockpit.update(player.steerVisual ?? 0, player);
  }

  private removeCockpit(): void {
    if (!this.cockpit) return;
    this.camera.remove(this.cockpit.root);
    this.cockpit.dispose();
    this.cockpit = null;
  }

  private propTree?: PropTree;
  private propSource?: RaceRuntimeState['itemBoxes'];

  private syncRoadside(state: RaceRuntimeState): void {
    // Restart can replace the simulation objects without reloading the city.
    if (!this.propTree || this.propSource !== state.itemBoxes) {
      this.propSource = state.itemBoxes;
      const entries: ConstructorParameters<typeof PropTree>[0] = [];
      const register = (map: Map<string, THREE.Group>, id: string, make: () => THREE.Group, pos: Vec3) => {
        let mesh = map.get(id);
        if (!mesh) {
          mesh = make();
          this.dynamicRoot.add(mesh);
          map.set(id, mesh);
        }
        mesh.position.copy(pos);
        return mesh;
      };
      state.itemBoxes.forEach((box, i) => {
        const mesh = register(this.itemBoxMeshes, box.id, createItemBoxMesh, box.pos);
        const cube = mesh.getObjectByName('spinCube');
        entries.push({ mesh, pos: mesh.position.clone(), animate(t) {
          if (!box.active) return false;
          mesh.position.y = box.pos.y + 1.1 + Math.sin(t * 3.1 + i * 0.7) * 0.24;
          if (cube) cube.rotation.y = t * 1.9 + i * 0.6;
          return true;
        } });
      });
      state.tokens.forEach((tok, i) => {
        const mesh = register(this.tokenMeshes, tok.id, createTokenMesh, tok.pos);
        entries.push({ mesh, pos: mesh.position.clone(), animate(t) {
          if (!tok.active) return false;
          mesh.position.y = tok.pos.y + 0.95 + Math.sin(t * 4 + i * 0.55) * 0.18;
          mesh.rotation.y = t * 3.2 + i * 0.5;
          return true;
        } });
      });
      for (const d of state.destructibles) {
        const mesh = register(this.destructibleMeshes, d.id, () => createDestructibleMesh(d.kind), d.pos);
        mesh.rotation.y = d.yaw;
        entries.push({ mesh, pos: mesh.position.clone(), animate: () => d.intact });
      }
      this.propTree = new PropTree(entries);
    }
    this.propTree.update(this.camera, this.elapsedSec);
  }

  /** Also frees GPU buffers; a geometry still shared with a live mesh is simply uploaded again. */
  private drop(obj: THREE.Object3D): void {
    this.dynamicRoot.remove(obj);
    obj.traverse(o => { if (o instanceof THREE.Mesh) o.geometry.dispose(); });
  }

  private clearDynamicEntities(): void {
    this.removeCockpit();
    for (const rig of this.racerRigs.values()) {
      this.dynamicRoot.remove(rig.root);
      rig.dispose();
    }
    this.racerRigs.clear();

    if (this.ghostRig) {
      this.dynamicRoot.remove(this.ghostRig.root);
      this.ghostRig.dispose();
      this.ghostRig = null;
      this.ghostVehicleId = null;
    }

    const clearMap = (map: Map<string, THREE.Object3D>) => {
      for (const obj of map.values()) this.drop(obj);
      map.clear();
    };
    this.propTree = undefined;
    this.propSource = undefined;
    clearMap(this.itemBoxMeshes);
    clearMap(this.tokenMeshes);
    clearMap(this.destructibleMeshes);
    clearMap(this.debrisMeshes);
    clearMap(this.hazardMeshes);
    clearMap(this.projectileMeshes);
    clearMap(this.trapMeshes);
    clearMap(this.npcMeshes);
  }

  // ==========================================================================
  // MASTER RENDER FRAME
  // ==========================================================================

  public render(state: RaceRuntimeState, dt: number): void {
    const safeDt = clamp(dt, 0.001, 0.1);
    const isRunning = !state.paused && dt > 0;
    if (isRunning) {
      this.elapsedSec += safeDt;
      // Menu preview is deliberately capped at 30 FPS by main.ts.
      if (state.phase === 'racing') this.updateAdaptiveResolution(dt);
    }

    // Keep weather in sync if changed mid-race
    if (state.weatherId !== this.currentWeather) {
      this.setWeather(state.weatherId);
    }

    const animDt = isRunning ? safeDt : 0;

    // 1. Sync all vehicles, items, props, hazards, projectiles, traps, NPCs
    this.syncDynamicEntities(state, animDt);

    // 2. Update Dynamic Camera Rig
    const camFx = this.cameraRig.update(state, animDt, this.elapsedSec);
    this.syncCockpit(state);
    this.syncRoadside(state);

    // 3. Center sky dome & tight shadow frustum ahead of player, texel-snapped in light view plane (zero shadow shimmer!)
    const player = state.racers[state.playerIndex] ?? state.racers[0];
    if (player) {
      this.playerVec.set(player.pos.x, player.pos.y, player.pos.z);

      this.shadowTargetVec.set(
        player.pos.x + Math.sin(player.yaw) * 16,
        player.pos.y,
        player.pos.z + Math.cos(player.yaw) * 16,
      );
      const frustumW = this.sunLight.shadow.camera.right - this.sunLight.shadow.camera.left;
      const texelSize = frustumW / Math.max(512, this.sunLight.shadow.mapSize.x);
      const uX = this.shadowAxisX.dot(this.shadowTargetVec);
      this.shadowTargetVec.addScaledVector(this.shadowAxisX, Math.round(uX / texelSize) * texelSize - uX);
      const uY = this.shadowAxisY.dot(this.shadowTargetVec);
      this.shadowTargetVec.addScaledVector(this.shadowAxisY, Math.round(uY / texelSize) * texelSize - uY);

      this.sunLight.target.position.copy(this.shadowTargetVec);
      this.sunLight.position.copy(this.shadowTargetVec).addScaledVector(this.sunDir, 125);

      // Update world track animations (MRT train, fountains, Semanggi RGB, Tabebuya, flags)
      if (this.worldTrack) {
        this.worldTrack.update(
          animDt,
          this.elapsedSec,
          player.splineS,
          this.playerVec,
          state.weatherId,
        );
      }
    }

    this.skyMesh.position.set(this.camera.position.x, -40, this.camera.position.z);

    // 4. Update Particle System (drift sparks, nitro trails, BHOOM!, rain, Tabebuya petals)
    this.roadEffects.update(state, player && this.racerRigs.get(player.id), animDt, this.activeTier === "360p" || this.activeTier === "540p");
    this.particles.update(
      state,
      this.camera.position,
      animDt,
      this.elapsedSec,
    );

    // 5. Compute BrumPostShader Uniforms & Render Frame!
    const shockwaveAmt = player && player.nitroMode === 'shockwave' ? 1.0 : 0.0;
    const emakCurseAmt =
      player && player.emakCurseTimerMs > 0
        ? clamp(player.emakCurseTimerMs / 450, 0.25, 1.0)
        : 0.0;
    const heatShimmerAmt =
      state.weatherId === 'heat42' && !(player && player.inTunnel)
        ? 0.34 + (player ? clamp(player.heatLevel, 0, 1) * 0.42 : 0)
        : 0.0;

    // On lower adaptive tiers, bypass FBO blit when no dynamic post FX are active for peak 60 FPS!
    const allowDirectBypass = this.activeTier === '360p' || this.activeTier === '540p';
    const grainStrength = allowDirectBypass ? 0 : 0.004;

    this.postShader.render(
      this.renderer,
      this.scene,
      this.camera,
      {
        speedBlur: camFx.speedBlur,
        shockwave: shockwaveAmt,
        emakCurse: emakCurseAmt,
        heatShimmer: heatShimmerAmt,
        tiltShift: camFx.tiltShift,
        grainStrength,
        time: this.elapsedSec,
      },
      allowDirectBypass,
    );
  }

  public resize(width: number, height: number): void {
    this.cssWidth = Math.max(1, Math.floor(width));
    this.cssHeight = Math.max(1, Math.floor(height));
    this.camera.aspect = this.cssWidth / Math.max(1, this.cssHeight);
    this.camera.updateProjectionMatrix();
    this.applyResolution();
  }

  public dispose(): void {
    this.clearDynamicEntities();
    if (this.worldTrack) {
      this.scene.remove(this.worldTrack.root);
      this.worldTrack.dispose();
      this.worldTrack = null;
    }
    if (this.skyTex) {
      this.skyTex.dispose();
      this.skyTex = null;
    }
    if (this.envRT) {
      this.envRT.dispose();
      this.envRT = null;
    }
    this.scene.environment = null;
    this.pmremGenerator.dispose();
    this.skyMesh.geometry.dispose();
    this.skyMat.dispose();
    this.particles.dispose();
    this.roadEffects.dispose();
    this.postShader.dispose();
    this.renderer.dispose();
  }
}
