// Offline design study. No entry in CIRCUITS, no OSM or race records.
const { buildSync } = require('esbuild');
const bundle = buildSync({ entryPoints: ['packages/shared/src/index.ts'], bundle: true, write: false, platform: 'node' });
const shared = {};
new Function('module', bundle.outputFiles[0].text)(shared);
const { TrackSpline, getTrackSpline, CIRCUITS } = shared.exports;

// Check the wrap across start/finish. Keep the longest window for each
// straight, rejecting overlapping sub-windows of the same avenue.
function audit(spline) {
  const count = Math.ceil(spline.length / 5);
  const stride = spline.length / count;
  const yaw = Array.from({ length: count }, (_, i) => spline.sample(i * stride).yaw);
  const windows = [];
  for (let start = 0; start < count; start++) {
    let min = 0, max = 0, steps = 0;
    for (let k = 1; k < count; k++) {
      const delta = yaw[(start + k) % count] - yaw[start];
      const angle = Math.atan2(Math.sin(delta), Math.cos(delta));
      min = Math.min(min, angle);
      max = Math.max(max, angle);
      if (max - min > Math.PI / 22.5) break;
      steps = k;
    }
    if (steps * stride >= 300) windows.push({ start, steps });
  }
  const used = new Set();
  const straights = [];
  for (const {start, steps} of windows.sort((a,b) => b.steps - a.steps)) {
    const indices = Array.from({length: steps + 1}, (_, k) => (start + k) % count);
    if (indices.some(i => used.has(i))) continue;
    indices.forEach(i => used.add(i));
    straights.push({ from: Math.round(start * stride), length: Math.round(steps * stride) });
  }
  return { lap: Math.round(spline.length), straights, eligible: spline.length >= 4000 && straights.length >= 2 };
}

function concept() {
  const points = [
    [0,0],[350,0],[700,0],[1050,0],[1250,0],[1380,45],[1430,150],
    [1370,275],[1230,320],[1090,290],[970,340],[940,470],[1040,590],
    [1160,660],[1180,790],[1100,890],[940,920],[650,920],[350,920],
    [50,920],[-110,920],[-240,860],[-270,740],[-210,610],[-70,520],
    [10,400],[-45,290],[-150,210],[-170,100],[-110,25],
  ];
  return new TrackSpline({ id: 'formula-study', controlPoints: points.map(([x,z]) =>
    ({ x, y: 0, z, halfWidth: 8, bank: 0, surface: 'asphalt' })) });
}

if (require.main === module) {
  for (const c of CIRCUITS) console.log(c.id, JSON.stringify(audit(getTrackSpline(c.id))));
  const draft = concept();
  const metrics = draft.computeMetrics();
  console.log('formula-study', JSON.stringify(audit(draft)), 'min radius', metrics.minCurvatureRadiusM,
    'close approaches', metrics.closeApproaches.length);
}
module.exports = { audit, concept };
