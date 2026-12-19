# BRUM — Technical Architecture

## 1. Monorepo Topology

```
brum/
├── packages/
│   └── shared/          # @brum/shared — 100% Pure TypeScript (ZERO Three.js / DOM / Rapier)
│       └── src/
│           ├── types.ts          # Plain serializable structs (CircuitDef, VehicleSimState, CombatEvent...)
│           ├── spline.ts         # Closed 3D Centripetal Catmull-Rom TrackSpline (N=1200 LUT)
│           ├── tracks/           # jakarta-scbd.ts, surabaya-tunjungan.ts, index.ts
│           ├── vehicles.ts       # 8 Indonesian vehicles, perks, & arcade physics tuning
│           ├── items.ts          # 7 battle items, GACOR upgrades, rank-weighted RNG
│           ├── gamification.ts   # Ranks, Daily Missions, Coins/XP/Stars/Medals/City Wars
│           ├── protocol.ts       # Exact 32-byte binary DO tick codec + JSON control messages
│           └── anticheat.ts      # Server-side time-trial & live spline-delta validators
├── apps/
│   ├── web/             # @brum/web — Vite + Three.js + Rapier3D + Web Audio + Paper-Comic HUD
│   └── worker/          # @brum/worker — Cloudflare Workers + Durable Objects + D1 + R2
└── docs/
    ├── ARCHITECTURE.md
    ├── GAMIFICATION.md
    └── ROADMAP.md
```

### Strict Shared-Boundary Invariant
`@brum/shared` MUST remain **100% pure ES2022 TypeScript** with zero browser DOM, Three.js, or WASM/Rapier imports. Both `@brum/web` (browser) and `@brum/worker` (Cloudflare Workers / Durable Objects V8 isolate) import the exact same `TrackSpline`, binary protocol, item tables, and anti-cheat validators.

---

## 2. Track Geometry & Spline Engine (`TrackSpline`)

Both circuits are defined as closed 3D control-point rings evaluated with **centripetal Catmull-Rom (`α = 0.5`)** interpolation (eliminating cusps and overshoot) and resampled into a **1,200-entry uniform arc-length lookup table (~2 m spacing)**:

| Circuit | Arc Length | Min Turn Radius | Max Grade | Elevation Range | Vertical Crossing |
|---|---:|---:|---:|---:|---|
| `jakarta-scbd` | `2,331 m` | `40.25 m` | `7.53%` | `-2.69 m` to `+9.41 m` | Semanggi RGB Flyover (`+9.30 m` vertical clearance over S1/S2!) |
| `surabaya-tunjungan` | `2,368 m` | `43.79 m` | `3.86%` | `-3.21 m` to `+4.80 m` | Clean non-self-intersecting loop (`-3.2 m` Alun-Alun tunnel, `+4.8 m` Jembatan Merah) |

### Flyover-Safe Spline Projection
`TrackSpline.projectWorldToSpline(pos, hintS)` searches a `±50` sample (~`±100 m`) local window around the racer's previous `splineS` with vertical separation weighted `2.25×`. This guarantees vehicles crossing over or under the **Simpang Susun Semanggi** flyover remain locked to their deck while still falling back to a full-loop scan after teleports or respawns.

---

## 3. Hybrid Rapier Client Physics Architecture

Rather than using raw sim-focused `DynamicRayCastVehicleController` defaults (which resist CTR power-slides and snag on trimesh seams) or running Rapier inside Cloudflare Durable Objects (where dynamic WASM instantiation is forbidden and 60 Hz physics per room is CPU-prohibitive), **Brum** uses a **Client-Hybrid / Edge-Authoritative split**:

1. **Client 60 Hz Fixed-Timestep Simulation (`@dimforge/rapier3d-compat`)**:
   - **Dynamic Chassis RigidBody**: Low center-of-mass rounded cuboid with `CCD` enabled (prevents tunneling at 260 km/h Shockwave / Blue Fire speeds) against smooth track colliders built with `TriMeshFlags.FIX_INTERNAL_EDGES`.
   - **Custom 4-Corner Ray/Shape Spring-Damper**: Smooth suspension squish and seamless transitions onto kicker, mega, and curved barrel-roll ramps.
   - **Arcade Grip & CTR Drift Layer**: Velocity decomposed into `forward` / `lateral` components. Normal driving cancels 88–95% lateral slip for razor-sharp response; holding Hop + Steer locks drift direction, relaxes lateral grip to 30–42%, and opens the 3-stage CTR Mini-Turbo timing bar with zero uncontrollable spinouts.
   - **Forgiving Rumble Stunt Air Rig**: Heavy grounded gravity keeps cars planted on flyovers; slightly lighter air gravity gives dramatic hang-time for front/backflips and barrel rolls that auto-level on release.
   - **Client-Only Destructible Props**: Gultik stools, Es Degan coconut stacks, traffic cones, planters, and café tables live in a non-blocking physics collision group—smashing them sends paper-cut debris flying with **zero vehicle deceleration** while refilling Nitro.
   - **Render Interpolation**: 60 Hz physics state interpolated (`alpha = accumulator / dt`) onto 120–144 Hz Three.js frames.

---

## 4. Visual & Audio Pipeline ("Comic Pop-Up Diorama")

- **Tactile Papercraft Architecture (`xikhar/papercraft` inspired)**: Dead-matte 250–300 gsm cardstock materials (`roughness ~0.95`, `metalness: 0`), subtle fiber grain, flat-shaded folded prisms, world-tinted soft shadows (indigo-violet in Jakarta Dusk; warm terracotta in Surabaya Heat 42°C), and sparse metallic-foil window accents.
- **Selective Comic Ink Outlines (*Meter Down* inspired)**: Bold inverted-hull black ink outlines applied **only** to dynamic gameplay actors (player vehicle, rivals, traffic, homing items, destructible props) so silhouettes pop at 240 km/h without cluttering distant skyscrapers.
- **Dynamic Weather Coupling**:
  - `dusk` (*Golden Dusk → Neon Twilight*): Balanced grip, glowing Semanggi RGB / Little Tokyo neon / vintage Tunjungan lamps.
  - `rain` (*Hujan Deras Jakarta*): Lower lateral friction (longer CTR drift chains), splash particles, wet street sheen.
  - `heat42` (*Panas Surabaya 42°C*): Crisp high grip + engine heat gauge that cools rapidly inside **Tunnel Zones** (`TrackSpline.isInTunnel(s)`) and water-jet jumps.
- **Procedural Web Audio + Zone Acoustics**: Synthesized RPM-reactive engines (Bajaj 2-stroke buzz vs Sound Horeg deep sub-bass), Telolet Basuri horn melodies, cardstock fold SFX, and automatic tunnel reverb/echo triggered via `TrackSpline.getTunnelAt(s)`.

---

## 5. Cloudflare Workers, Durable Objects, D1 & R2

```
  Browser Clients (60 Hz Hybrid Rapier)
        │  ▲
        │  │ 20 Hz Binary WebSocket (32 B/car/tick -> ~5.1 KB/s for 8 cars)
        │  │ + JSON Control Events (RoomJoin, RoomStart, CombatEventMsg, RaceFinishMsg)
        ▼  │
  Cloudflare Durable Object (1 Room = 1 DO, Pure TS @brum/shared)
        ├── WebSocket Hibernation in Lobby (zero idle cost)
        ├── Authoritative Clock, Item Rolls (rollItemForRank), & Combat Resolution
        └── Live Anti-Teleport Check (validateSplineDelta)

  Browser Client ── HTTPS REST ──> Cloudflare Worker API
                                       ├── /api/runs/finish  ──> validateTimeTrialRun() ──> D1 (Leaderboard/Profile)
                                       ├── /api/ghost/:id    ──> R2 (Compressed GhostFrame[] blobs)
                                       └── /api/city-wars    ──> D1 (Jakarta vs Surabaya seasonal totals)
```

### 32-Byte Binary Wire Format (`@brum/shared/protocol`)
Each racer's live state packs into **exactly 32 bytes** (`PLAYER_TICK_BYTE_LENGTH = 32`) via big-endian `DataView`:
- `pos` (`3 × i16`, 0.05 m precision), `rot` (`3 × i16`, 0.0001 rad precision), `vel` (`3 × i16`, 0.01 m/s precision)
- `splineS` (`u16`, 0.1 m precision), `flags` (`u16` bitmask for FireTier, NitroMode, Drift, Air, Shield, 360, Stun, Finish), `seq` (`u16`)
- `slot` (`u8`), `item` (`u8` code 0..7), `lap` (`u8`), `tokens` (`u8`), `nitro` (`u8`), `rank` (`u8`), `timestampOffsetMs` (`u16`)

Room broadcasts bundle all racers with a 4-byte header (`version`, `count`, `serverTick`), yielding **260 bytes/tick** for an 8-car lobby (~**5.1 KB/s** at 20 Hz — silky even over Indonesian 4G cellular networks).

### Anti-Cheat Verification (`@brum/shared/anticheat`)
- **Time Trials (`/api/runs/finish`)**: `validateTimeTrialRun(circuit, lapMs, sectorMs, maxSpeedKmh)` checks physical minimum lap/sector durations (derived from `circuit.lengthMeters` and theoretical max Blue Fire + Shockwave ceiling), peak speed plausibility (`<= 330 km/h`), average-vs-peak consistency, and sector-sum integrity.
- **Live Multiplayer**: `validateSplineDelta(spline, prevS, nextS, dt)` flags spline teleports or speed hacks in real time inside the Durable Object.
