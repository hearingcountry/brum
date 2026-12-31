import * as THREE from 'three';
import type { Dressing, Kit } from '../kit';

// Jalan Besar Ijen (Idjen Boulevard) & Simpang Balapan, Malang.
// Styled after the real boulevard: twin-verge green-white curbs, manicured
// median gardens with maroon border hedges, tall royal palms (palem raja),
// white Dutch-Indische colonial villas with terracotta roofs, and the iconic
// IDJEN BOULEVARD monument sign at Simpang Balapan.

const PALM_TRUNK = '#b5afa2';
const PALM_BASE = '#8b8477';
const PALM_SHAFT = '#4e7e32';
const PALM_FROND_DARK = '#2a5a23';
const PALM_FROND_MID = '#3c752d';
const PALM_FROND_LIGHT = '#4f8c39';

const CURB_GREEN = '#2b7a40';
const CURB_WHITE = '#f2f1ec';
const GRASS_MEDIAN = '#4c8b2a';
const HEDGE_MAROON = '#5d1f30';
const SHRUB_GREEN = '#2b5e24';

const COLONIAL_WALL = '#f4f0e6';
const COLONIAL_TRIM = '#e2ddd0';
const TERRACOTTA = '#b44928';
const TERRACOTTA_DARK = '#8e371d';

function isIjenCorridor(x: number, z: number): boolean {
  return x >= -275 && x <= 35 && z >= 395 && z <= 1095;
}

/** Places a tall slender royal palm (palem raja) with ringed trunk, green crownshaft, and radiating fronds. */
function placeRoyalPalm(kit: Kit, x: number, y: number, z: number, height: number, yawSeed: number) {
  // Lower slightly thicker trunk base + tall slender upper trunk
  kit.cylinder(x, y + 1.1, z, 0.34, 2.2, PALM_BASE);
  kit.cylinder(x, y + 2.2 + (height - 2.2) * 0.5, z, 0.25, height - 2.2, PALM_TRUNK);
  // Characteristic smooth green crownshaft at the top of palem raja
  const shaftY = y + height + 0.7;
  kit.cylinder(x, shaftY, z, 0.28, 1.5, PALM_SHAFT);

  // Radiating feather-frond crown (6 angled fronds + upper tuft)
  const crownY = shaftY + 0.75;
  for (let i = 0; i < 6; i++) {
    const a = yawSeed + (i * Math.PI) / 3;
    const dx = Math.sin(a);
    const dz = Math.cos(a);
    const frondCol = i % 3 === 0 ? PALM_FROND_DARK : i % 3 === 1 ? PALM_FROND_MID : PALM_FROND_LIGHT;
    // Inner arched frond segment
    kit.box(x + dx * 1.15, crownY + 0.25, z + dz * 1.15, 0.65, 0.14, 2.3, frondCol, a, 0.22);
    // Outer drooping frond tip
    kit.box(x + dx * 2.45, crownY - 0.18, z + dz * 2.45, 0.48, 0.11, 1.4, frondCol, a, 0.52);
  }
  // Central upright spear
  kit.cone(x, crownY + 0.9, z, 0.55, 1.6, PALM_FROND_LIGHT);
}

/** Builds a white Dutch-Indische colonial villa with terracotta pitched roof & portico. */
function buildColonialVilla(kit: Kit, x: number, y: number, z: number, yaw: number, w: number, d: number, h: number) {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const at = (u: number, ly: number, v: number): [number, number, number] => [
    x + u * c + v * s,
    y + ly,
    z - u * s + v * c,
  ];
  // Main white stucco body
  kit.box(...at(0, h * 0.5, 0), w, h, d, COLONIAL_WALL, yaw);
  // Subtle plinth & cornice trim
  kit.box(...at(0, 0.35, 0), w + 0.3, 0.7, d + 0.3, COLONIAL_TRIM, yaw);
  kit.box(...at(0, h - 0.2, 0), w + 0.4, 0.4, d + 0.4, COLONIAL_TRIM, yaw);
  // Stepped terracotta hipped roof
  kit.box(...at(0, h + 0.7, 0), w + 0.9, 1.4, d + 0.9, TERRACOTTA, yaw);
  kit.box(...at(0, h + 1.75, 0), w * 0.68, 0.9, d * 0.68, TERRACOTTA_DARK, yaw);
  // Front colonial portico with 4 white pillars
  const portV = d * 0.5 + 1.2;
  kit.box(...at(0, h * 0.62, portV), Math.min(w * 0.55, 7.5), 0.35, 2.5, COLONIAL_TRIM, yaw);
  kit.box(...at(0, h * 0.62 + 0.55, portV), Math.min(w * 0.58, 7.8), 0.75, 2.7, TERRACOTTA, yaw);
  const span = Math.min(w * 0.44, 6.2);
  for (const u of [-span * 0.5, -span * 0.17, span * 0.17, span * 0.5]) {
    kit.cylinder(...at(u, h * 0.31, portV + 0.8), 0.22, h * 0.62, COLONIAL_WALL, yaw);
  }
}

export const IJEN: Dressing = {
  replaces: /^(Rumah Dinas Walikota Malang|Dinas Perpustakaan|Kertanegara|Holland Bakery|RSIA Melati)/,
  build(kit) {
    const spline = kit.spline;
    const len = spline.length;

    // 1. Walk the spline along Jalan Besar Ijen and place royal palms,
    // green-white painted curbs, landscaped median gardens, and colonial villas.
    let curbIndex = 0;
    let lastPalmS = -100;
    let lastLampS = -100;
    let lastVillaS = -100;
    let simpaBalapanCenter: { x: number; y: number; z: number; yaw: number } | null = null;

    for (let s = 0; s < len; s += 2.8) {
      const smp = spline.sample(s);
      const { x, y, z } = smp.pos;
      if (!isIjenCorridor(x, z)) continue;

      // Capture Simpang Balapan north entrance (around z ~ 415..435)
      if (!simpaBalapanCenter && z >= 412 && z <= 440) {
        simpaBalapanCenter = { x, y, z, yaw: smp.yaw };
      }

      const hw = smp.halfWidth;
      const rightX = -smp.tangent.z;
      const rightZ = smp.tangent.x;
      const norm = Math.hypot(rightX, rightZ) || 1;
      const rx = rightX / norm;
      const rz = rightZ / norm;

      // Green-white alternating painted curb blocks along outer verges
      const curbColor = curbIndex % 2 === 0 ? CURB_GREEN : CURB_WHITE;
      curbIndex++;
      for (const side of [-1, 1]) {
        const cx = x + rx * side * (hw + 0.7);
        const cz = z + rz * side * (hw + 0.7);
        kit.box(cx, y + 0.12, cz, 0.45, 0.24, 2.7, curbColor, smp.yaw);
      }

      // Landscaped green central median strip on the east/left side where clear of the track
      // (Jalan Besar Ijen has a wide median garden between the twin carriageways)
      const medLat = -(hw + 4.4);
      const mx = x + rx * medLat;
      const mz = z + rz * medLat;
      if (kit.clear(mx, mz, 2.6)) {
        // Grass bed + green-white inner curb + maroon ornamental border hedge
        kit.box(mx, y + 0.08, mz, 4.4, 0.16, 2.9, GRASS_MEDIAN, smp.yaw);
        kit.box(mx - rx * 2.2, y + 0.14, mz - rz * 2.2, 0.35, 0.28, 2.8, curbColor, smp.yaw);
        if (curbIndex % 3 === 0) {
          kit.box(mx, y + 0.32, mz, 1.8, 0.36, 2.2, HEDGE_MAROON, smp.yaw);
        }
        if (curbIndex % 5 === 0) {
          kit.sphere(mx, y + 0.75, mz, 0.75, 0.65, 0.75, SHRUB_GREEN);
        }
      }

      // Tall Royal Palms (palem raja) every ~14 m along both sidewalks + median
      if (s - lastPalmS >= 14) {
        lastPalmS = s;
        for (const side of [-1, 1]) {
          const px = x + rx * side * (hw + 2.5);
          const pz = z + rz * side * (hw + 2.5);
          if (kit.clear(px, pz, 1.2)) {
            const h = 11.2 + ((curbIndex * 17 + (side > 0 ? 5 : 0)) % 5) * 0.65;
            placeRoyalPalm(kit, px, y, pz, h, s * 0.37 + side);
          }
        }
        // Median royal palms every ~28 m
        if (curbIndex % 2 === 0 && kit.clear(mx, mz, 1.6)) {
          placeRoyalPalm(kit, mx, y + 0.15, mz, 10.8 + (curbIndex % 3) * 0.8, s * 0.51);
        }
      }

      // Boulevard heritage streetlamps every ~28 m
      if (s - lastLampS >= 28) {
        lastLampS = s;
        for (const side of [-1, 1]) {
          const lx = x + rx * side * (hw + 1.8);
          const lz = z + rz * side * (hw + 1.8);
          if (kit.clear(lx, lz, 0.8)) {
            kit.cylinder(lx, y + 3.2, lz, 0.11, 6.4, '#364148');
            kit.glow(lx - rx * side * 0.7, y + 6.3, lz - rz * side * 0.7, 0.9, 0.2, 0.4, '#ffe5b4', smp.yaw);
          }
        }
      }

      // White Dutch-Indische colonial villas with terracotta roofs set back behind the palms
      if (s - lastVillaS >= 36) {
        lastVillaS = s;
        for (const side of [-1, 1]) {
          const offset = side < 0 ? hw + 14.5 : hw + 11.5;
          const vx = x + rx * side * offset;
          const vz = z + rz * side * offset;
          if (kit.clear(vx, vz, 7.5)) {
            const faceYaw = smp.yaw + (side > 0 ? -Math.PI / 2 : Math.PI / 2);
            buildColonialVilla(kit, vx, y, vz, faceYaw, 15, 11, 6.2);
          }
        }
      }
    }

    // 2. Iconic IDJEN BOULEVARD monument sign & Simpang Balapan roundabout obelisk
    if (simpaBalapanCenter) {
      const { x, y, z, yaw } = simpaBalapanCenter;
      const rightX = -Math.sin(yaw + Math.PI / 2);
      const rightZ = Math.cos(yaw + Math.PI / 2);
      // Place on the clear inner island / median north of Ijen straight
      const signX = x - rightX * 14.5;
      const signZ = z - rightZ * 14.5;
      if (kit.clear(signX, signZ, 4.5)) {
        // Green-white stepped roundabout island + stone plinth
        kit.cylinder(signX, y + 0.15, signZ, 6.2, 0.3, GRASS_MEDIAN);
        kit.cylinder(signX, y + 0.18, signZ, 6.5, 0.24, CURB_WHITE);
        kit.box(signX, y + 1.0, signZ, 9.4, 1.3, 1.4, '#4e5459', yaw);
        kit.sign('IDJEN BOULEVARD', 'MALANG HERITAGE', {
          x: signX,
          y: y + 2.3,
          z: signZ,
          yaw: yaw + Math.PI,
          width: 9.0,
          height: 1.85,
        }, {
          style: 'heritage',
          bg: '#1b3b24',
          fg: '#43d158',
          border: '#c92a2a',
        });
        kit.sign('IDJEN BOULEVARD', 'MALANG HERITAGE', {
          x: signX,
          y: y + 2.3,
          z: signZ,
          yaw,
          width: 9.0,
          height: 1.85,
        }, {
          style: 'heritage',
          bg: '#1b3b24',
          fg: '#43d158',
          border: '#c92a2a',
        });
      }

      // Simpang Balapan obelisk + fountain pool nearby
      const monX = x - rightX * 19.5;
      const monZ = z - rightZ * 19.5;
      if (kit.clear(monX, monZ, 4.5)) {
        kit.cylinder(monX, y + 0.25, monZ, 4.2, 0.5, '#3b7d8c');
        kit.cylinder(monX, y + 0.4, monZ, 4.5, 0.35, '#d6cfc0');
        kit.box(monX, y + 3.6, monZ, 1.8, 6.4, 1.8, '#ebe6da', yaw);
        kit.sphere(monX, y + 7.2, monZ, 0.95, 1.15, 0.95, '#c9933b');
      }
    }

    // 3. Reconstruct Rumah Dinas Walikota Malang (and named colonial mansions) as grander villas
    for (const b of kit.find(/^(Rumah Dinas Walikota Malang|Dinas Perpustakaan|Kertanegara)/)) {
      const face = kit.frontage(b.ring, 5);
      const yaw = face ? face.yaw : 0;
      if (kit.clear(b.x, b.z, 8)) {
        buildColonialVilla(kit, b.x, 0, b.z, yaw, 22, 14, Math.max(7.2, b.height));
      }
    }

    // 4. Universitas Brawijaya: Bundaran Tugu UB & Gedung Rektorat UB (from Street View)
    // Bundaran Tugu center in vetkyt: (-943.3, -1481.6); Rektorat UB: (-1089.8, -1492.6)
    const ubX = -943.3;
    const ubZ = -1481.6;
    if (kit.clear(ubX, ubZ, 6.5)) {
      // Dark stone circular fountain pool & octagonal terrace rim
      kit.cylinder(ubX, 0.25, ubZ, 8.2, 0.5, '#42484e');
      kit.cylinder(ubX, 0.35, ubZ, 7.2, 0.45, '#2b6f82');
      // Central Tugu Jam Rektorat obelisk + clock faces + golden crown
      kit.box(ubX, 5.4, ubZ, 2.6, 10.2, 2.6, '#d9d3c6', 0);
      kit.box(ubX, 9.2, ubZ, 2.8, 1.8, 2.8, '#233240', 0);
      kit.cone(ubX, 11.4, ubZ, 1.9, 2.2, '#c89238');
      // 6 perimeter stone posts with bronze cage lanterns around the fountain
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3;
        const lx = ubX + Math.cos(a) * 9.2;
        const lz = ubZ + Math.sin(a) * 9.2;
        if (kit.clear(lx, lz, 1.0)) {
          kit.box(lx, 0.9, lz, 0.65, 1.8, 0.65, '#4e545a');
          kit.glow(lx, 2.1, lz, 0.42, 0.55, 0.42, '#ffdba0');
        }
      }
      kit.sign('UNIVERSITAS BRAWIJAYA', 'TUGU REKTORAT · MALANG', {
        x: ubX + 8.5,
        y: 1.5,
        z: ubZ + 4.5,
        yaw: 0.45,
        width: 7.5,
        height: 1.5,
      }, { style: 'heritage', bg: '#132b4f', fg: '#f6d165', border: '#c4452b' });
    }

    const rekX = -1089.8;
    const rekZ = -1492.6;
    if (kit.clear(rekX, rekZ, 12)) {
      // Iconic UB Rektorat tower: terracotta brick frame + cream window grid + pitched roof
      kit.box(rekX, 16, rekZ, 26, 32, 18, '#b55637', 0.12);
      kit.box(rekX, 16.5, rekZ, 23.5, 29, 18.4, '#efe7d6', 0.12);
      kit.box(rekX, 33.2, rekZ, 27.5, 2.4, 19.5, '#3b424c', 0.12);
      kit.cone(rekX, 36.4, rekZ, 15, 4.2, '#8e3b24');
    }
  },
};
