// Core tests: node test/core.test.mjs  (exit code 1 on failure)
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const src = readFileSync(join(here, '..', 'src', 'core.js'), 'utf8');
const Core = new Function(src + '\nreturn Core;')();
const { CONST, solveStatic, createSim, metricsFor, layoutZ, pitchRadius } = Core;
const TAU = 2 * Math.PI;
const PITCH = CONST.PITCH;
const FRONT = CONST.FRONT;
const CAS = CONST.CASSETTE;

let failures = 0;
const report = [];
function check(name, cond, info = '') {
  if (!cond) failures++;
  report.push(`${cond ? 'OK  ' : 'FAIL'} ${name}${info ? ' :: ' + info : ''}`);
}
const wrapHalf = (x, per) => per / 2 - (((per / 2 - x) % per) + per) % per;
const combos = [];
for (let fi = 0; fi < FRONT.length; fi++) for (let ri = 0; ri < CAS.length; ri++) combos.push([fi, ri]);

// ---- 1. Static solution: 22 combinations ----
const statics = {};
let maxRes = 0, minCogW = 9, minRingW = 9, aMin = 9, aMax = -9;
for (const [fi, ri] of combos) {
  const s = solveStatic(fi, ri);
  statics[`${fi}-${ri}`] = s;
  maxRes = Math.max(maxRes, Math.abs(s.residual));
  minCogW = Math.min(minCogW, s.wraps.cog);
  minRingW = Math.min(minRingW, s.wraps.ring);
  aMin = Math.min(aMin, s.cageAngle); aMax = Math.max(aMax, s.cageAngle);
  check(`solve ${FRONT[fi]}x${CAS[ri]} residual`, s.solved && Math.abs(s.residual) < 1e-3, `res=${s.residual.toExponential(2)}`);
}
check('all 22 combos solve (residual < 0.001 mm)', maxRes < 1e-3, `max |res|=${maxRes.toExponential(2)}`);
check('cog wrap >= 90 deg for all', minCogW >= Math.PI / 2 - 1e-9, `min=${(minCogW * 180 / Math.PI).toFixed(1)} deg`);
check('ring wrap >= 150 deg for all', minRingW >= 150 * Math.PI / 180 - 1e-9, `min=${(minRingW * 180 / Math.PI).toFixed(1)} deg`);

// ---- 2. Constant length ----
let maxLenDev = 0;
for (const k in statics) maxLenDev = Math.max(maxLenDev, Math.abs(statics[k].pathLengthMm - CONST.CHAIN_LEN));
check('constant chain length (all combos)', maxLenDev < 1e-3, `max dev=${maxLenDev.toExponential(2)} mm, L=${CONST.CHAIN_LEN}`);

// monotonicity: smallest-smallest angle is more negative, big-big is more positive (per front gear)
let monoOk = true;
for (let fi = 0; fi < FRONT.length; fi++) for (let ri = 1; ri < CAS.length; ri++) {
  if (!(statics[`${fi}-${ri}`].cageAngle > statics[`${fi}-${ri - 1}`].cageAngle)) monoOk = false;
}
check('cage angle monotonic in cog index (per front)', monoOk);
report.push(`     cage angle range: ${(aMin * 180 / Math.PI).toFixed(1)} .. ${(aMax * 180 / Math.PI).toFixed(1)} deg`);
for (const fi of [0, 1]) report.push(`     front ${FRONT[fi]}T: ` + CAS.map((c, ri) => {
  const s = statics[`${fi}-${ri}`]; return `${c}T a=${(s.cageAngle * 180 / Math.PI).toFixed(1)} cw=${(s.wraps.cog * 180 / Math.PI).toFixed(0)} rw=${(s.wraps.ring * 180 / Math.PI).toFixed(0)}`;
}).join(' | '));

// ---- 3. Clearances and span-sprocket ----
function segDist(p, a, b) {
  const vx = b.x - a.x, vy = b.y - a.y;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * vx + (p.y - a.y) * vy) / (vx * vx + vy * vy)));
  return Math.hypot(a.x + t * vx - p.x, a.y + t * vy - p.y);
}
let minPulleyClr = 1e9, minSpanClr = 1e9;
for (const [fi, ri] of combos) {
  const s = statics[`${fi}-${ri}`];
  const c = s.circles;
  const list = [c.cog, c.ring, c.tension, c.guide];
  // circles: cog, ring, tension, guide (z ignored in 2D)
  for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) {
    const d = Math.hypot(list[i].x - list[j].x, list[i].y - list[j].y);
    minPulleyClr = Math.min(minPulleyClr, d - list[i].R - 4 - list[j].R - 4);
  }
  // span-sprocket: edge lines (top/bottom/mid/return in solveStatic) vs. centers of the other circles
  const pts = [{ x: 0, y: 0 }, { x: 405, y: -68 }, { x: c.tension.x, y: c.tension.y }, { x: c.guide.x, y: c.guide.y }];
  const rr = [c.cog.R, c.ring.R, c.tension.R, c.guide.R];
  // span end points: segment list (order: cog->ring, ring->tension, tension->guide, guide->cog)
  const pairs = [[0, 1], [1, 2], [2, 3], [3, 0]];
  for (const [a, b] of pairs) {
    const sp = s.spans[a];
    for (let k = 0; k < 4; k++) {
      if (k === a || k === b) continue;
      minSpanClr = Math.min(minSpanClr, segDist(pts[k], sp.p1, sp.p2) - rr[k] - 4);
    }
  }
}
check('pulley/sprocket clearance (tip R+4) >= 0', minPulleyClr >= 0, `min=${minPulleyClr.toFixed(2)} mm`);
check('chain spans do not cut sprockets', minSpanClr >= 0, `min=${minSpanClr.toFixed(2)} mm`);

// ---- 4. Helpers ----
function runSteps(sim, seconds, dt = 0.01) {
  const n = Math.round(seconds / dt);
  for (let i = 0; i < n; i++) sim.step(dt);
}
function idle(sim, maxSec = 60) {
  let t = 0;
  while (t < maxSec) {
    const st = sim.getState();
    if (st.queued === 0 && st.shifting === null) return true;
    sim.step(0.01); t += 0.01;
  }
  return false;
}

// Mesh error: are pin angles (relative to sprocket center) in the set rot + j*2PI/N?
function meshError(st) {
  let worst = 0, count = 0;
  const N = { cog: st.circles.cog.N, ring: st.circles.ring.N, p: CONST.PULLEY_T };
  const ctr = { cog: [0, 0], ring: [CONST.BB.x, CONST.BB.y], tension: [st.circles.tension.x, st.circles.tension.y], guide: [st.circles.guide.x, st.circles.guide.y] };
  const eng = { cogArc: { c: ctr.cog, rot: st.rot.cogs[st.ri], n: N.cog }, ringArc: { c: ctr.ring, rot: st.rot.chainrings[st.fi], n: N.ring },
    tensionArc: { c: ctr.tension, rot: st.rot.tension, n: N.p }, guideArc: { c: ctr.guide, rot: st.rot.guide, n: N.p } };
  for (const p of st.pins) {
    const e = eng[p.seg];
    if (!e) continue;
    const th = Math.atan2(p.y - e.c[1], p.x - e.c[0]);
    const per = TAU / e.n;
    const err = Math.abs(wrapHalf(th - e.rot, per));
    worst = Math.max(worst, err); count++;
  }
  return { worst, count };
}

// Pin error: mesh error and single-tooth ratio (frac = worst error / tooth step)
function meshErr(st) {
  const m = meshError(st);
  let frac = 0;
  const eng = { cogArc: TAU / st.circles.cog.N, ringArc: TAU / st.circles.ring.N, tensionArc: TAU / CONST.PULLEY_T, guideArc: TAU / CONST.PULLEY_T };
  for (const p of st.pins) {
    if (!eng[p.seg]) continue;
    const ctr = p.seg === 'cogArc' ? [0, 0] : p.seg === 'ringArc' ? [CONST.BB.x, CONST.BB.y]
      : p.seg === 'tensionArc' ? [st.circles.tension.x, st.circles.tension.y] : [st.circles.guide.x, st.circles.guide.y];
    const rot = p.seg === 'cogArc' ? st.rot.cogs[st.ri] : p.seg === 'ringArc' ? st.rot.chainrings[st.fi]
      : p.seg === 'tensionArc' ? st.rot.tension : st.rot.guide;
    const th = Math.atan2(p.y - ctr[1], p.x - ctr[0]);
    const per = eng[p.seg];
    const err = Math.abs(wrapHalf(th - rot, per));
    frac = Math.max(frac, err / per);
  }
  return { worst: m.worst, frac };
}
const pinSegs = ['cogArc', 'ringArc', 'tensionArc', 'guideArc'];
function pinsOnArcs(st) { return st.pins.filter(p => pinSegs.includes(p.seg)).length; }

// ---- 5. Pins at gap angles (e=0 and e=1, all combinations) ----
let worstMesh = 0, meshFrames = 0;
for (const e of [0, 1]) {
  for (const [fi, ri] of combos) {
    const sim = createSim();
    sim.setExplode(e);
    sim.gotoGear(fi, ri);
    if (!idle(sim)) { check(`shift settle ${fi}-${ri}`, false); continue; }
    // ~1 crank revolution, every frame
    for (let f = 0; f < 120; f++) {
      sim.step(0.01);
      const st = sim.getState();
      const m = meshError(st);
      worstMesh = Math.max(worstMesh, m.worst); meshFrames++;
      if (m.count === 0 && f === 0) { check(`pins on arcs present ${fi}-${ri}`, false); }
    }
  }
}
check('pins on arcs coincide with gap angles (all combos, e=0,1)', worstMesh < 1e-6, `worst=${worstMesh.toExponential(2)} rad over ${meshFrames} frames`);

// ---- 6. Adjacent pin distance ----
function neighborDev(st) {
  let max2 = 0, max3 = 0, at2 = '', at3 = '';
  const n = st.pins.length;
  for (let k = 0; k < n; k++) {
    const a = st.pins[k], b = st.pins[(k + 1) % n];
    const d2 = Math.hypot(b.x - a.x, b.y - a.y);
    const d3 = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    const e2 = Math.abs(d2 - PITCH), e3 = Math.abs(d3 - PITCH);
    if (e2 > max2) { max2 = e2; at2 = `${a.seg}->${b.seg}`; }
    if (e3 > max3) { max3 = e3; at3 = `${a.seg}->${b.seg}`; }
  }
  return { max2, max3, at2, at3 };
}
let nb2 = 0, nb3 = 0, nbAt2 = '', nbAt3 = '';
for (const e of [0, 1]) for (const [fi, ri] of combos) {
  const sim = createSim(); sim.setExplode(e); sim.gotoGear(fi, ri); idle(sim);
  for (let f = 0; f < 10; f++) {
    sim.step(0.01);
    const d = neighborDev(sim.getState());
    if (d.max2 > nb2) { nb2 = d.max2; nbAt2 = `e=${e} ${FRONT[fi]}x${CAS[ri]} ${d.at2}`; }
    if (d.max3 > nb3) { nb3 = d.max3; nbAt3 = `e=${e} ${FRONT[fi]}x${CAS[ri]} ${d.at3}`; }
  }
}
report.push(`     neighbor pin distance deviation from 12.7: 2D max=${nb2.toFixed(3)} mm (${nbAt2}), 3D max=${nb3.toFixed(3)} mm (${nbAt3})`);
check('neighbor pin 2D deviation < 0.5 mm', nb2 < 0.5, `max=${nb2.toFixed(3)}`);

// ---- 7. Constant cog/ring delta (steady state) ----
{
  const sim = createSim(); sim.gotoGear(0, 5); idle(sim);
  const d0 = [];
  let maxDev = 0, maxDevR = 0;
  const st0 = sim.getState();
  const dRing0 = st0.rot.chainrings[0] - st0.rot.crank;
  const dCog0 = st0.rot.cogs[5] - st0.rot.wheel;
  for (let f = 0; f < 400; f++) {
    sim.step(0.01);
    const st = sim.getState();
    const dr = wrapHalf(st.rot.chainrings[0] - st.rot.crank - dRing0, TAU / st.NfEff);
    const dc = wrapHalf(st.rot.cogs[5] - st.rot.wheel - dCog0, TAU / st.NrEff);
    maxDevR = Math.max(maxDevR, Math.abs(dr)); maxDev = Math.max(maxDev, Math.abs(dc));
  }
  check('engaged ring delta constant (steady)', maxDevR < 1e-9, `dev=${maxDevR.toExponential(2)} rad`);
  check('engaged cog delta constant (steady)', maxDev < 1e-9, `dev=${maxDev.toExponential(2)} rad`);
  const dc = sim.getState().metrics.cogDelta;
  check('engaged ring visual delta within half tooth', Math.abs(dRing0) <= TAU / 50 / 2 + 1e-9, `${dRing0.toFixed(4)}`);
  report.push(`     steady cog delta=${dc.toFixed(4)} rad, ring delta=${dRing0.toFixed(4)} rad`);
}

// ---- 8. Independent measurement (drawn pins only): 22 gears, tight tolerance ----
// The measurement does not use crank/wheel angle or the integrator; it is derived from the drawn pin positions.
const MEAS_TOL = 1e-6; // relative
let worstMeasRatio = 0, worstMeasSpeed = 0, worstMeasWhere = '';
{
  // Measurement must be null while a gear shift is in progress
  const sim = createSim(); sim.setTimeScale(1); sim.gotoGear(0, 5); idle(sim);
  sim.requestShift('rear', 1);
  const during = sim.getState();
  check('measurement null during shift', during.shifting !== null && during.metrics.measuredRatio === null && during.metrics.measuredChainSpeed === null,
    `shifting=${!!during.shifting} info=${JSON.stringify(during.metrics.measureInfo)}`);
}
// Exact comparison for 22 gears in steady state (cadence constant until measurement ends)
for (const [fi, ri] of combos) {
  const sim = createSim(); sim.setTimeScale(1); sim.gotoGear(fi, ri); idle(sim);
  let m = null;
  for (let f = 0; f < 600 && !(m && m.measuredRatio !== null); f++) { sim.step(0.01); m = sim.getState().metrics; }
  const exact = FRONT[fi] / CAS[ri];
  const th = FRONT[fi] * PITCH * 70 / 60 / 1000;
  const eR = m.measuredRatio === null ? Infinity : Math.abs(m.measuredRatio - exact) / exact;
  const eS = m.measuredChainSpeed === null ? Infinity : Math.abs(m.measuredChainSpeed - th) / th;
  if (eR > worstMeasRatio) { worstMeasRatio = eR; worstMeasWhere = `${FRONT[fi]}x${CAS[ri]} ratio`; }
  if (eS > worstMeasSpeed) { worstMeasSpeed = eS; worstMeasWhere = `${FRONT[fi]}x${CAS[ri]} speed`; }
}
check(`measured ratio = Nf/Nr for all 22 gears (rel err <= ${MEAS_TOL})`, worstMeasRatio <= MEAS_TOL,
  `worst rel err=${worstMeasRatio.toExponential(2)}`);
check(`measured chain speed = theory for all 22 gears (rel err <= ${MEAS_TOL})`, worstMeasSpeed <= MEAS_TOL,
  `worst rel err=${worstMeasSpeed.toExponential(2)}`);
report.push(`     measurement worst rel err: ratio=${worstMeasRatio.toExponential(2)}, speed=${worstMeasSpeed.toExponential(2)}`);

// ---- 9. Gear shifts: all steps, no teleport, exact mesh afterwards ----
{
  let maxDisp = 0, maxDispAt = '', maxMeshAfter = 0, solveFails = 0, maxLenErr = 0;
  const dt = 1 / 240;
  const tryPath = [[0, 0], [1, 0], [1, 10], [0, 10], [0, 5], [1, 5]];
  for (const [fi, ri] of tryPath) {
    const sim = createSim(); sim.setTimeScale(1);
    sim.gotoGear(0, 5); idle(sim, 30);
    sim.gotoGear(fi, ri);
    let prev = sim.getState().pins.map(p => ({ x: p.x, y: p.y }));
    let guard = 0;
    while ((sim.getState().queued > 0 || sim.getState().shifting) && guard++ < 20000) {
      sim.step(dt);
      const st = sim.getState();
      maxLenErr = Math.max(maxLenErr, Math.abs(st.metrics.pathLengthMm - CONST.CHAIN_LEN));
      for (let k = 0; k < st.pins.length; k++) {
        const d = Math.hypot(st.pins[k].x - prev[k].x, st.pins[k].y - prev[k].y);
        if (d > maxDisp) { maxDisp = d; maxDispAt = `${FRONT[fi]}x${CAS[ri]} pin${k} ${st.pins[k].seg} ${st.shifting ? st.shifting.which : '-'}`; }
        prev[k] = { x: st.pins[k].x, y: st.pins[k].y };
      }
    }
    // after mesh (full gears): run briefly and check
    const st0 = sim.getState();
    if (st0.shifting) solveFails++;
    for (let f = 0; f < 60; f++) { sim.step(dt); }
    maxMeshAfter = Math.max(maxMeshAfter, meshError(sim.getState()).worst);
  }
  // Per frame: at most one crank revolution / 240 frames * max gear * pitch ~ 0.0 (short frame); limit 3 mm
  // Expected largest chain motion / substep: Nf_max * p * (cadence*2PI/60*dt)/(2PI) = 50*12.7*70/60*dt
  const expTravel = 50 * PITCH * 70 / 60 * dt;
  check('no pin teleport during shifts (disp <= 2x chain travel + 0.5 mm per 1/240 s)', maxDisp < 2 * expTravel + 0.5,
    `max=${maxDisp.toFixed(3)} mm (expected travel ${expTravel.toFixed(3)} mm) at ${maxDispAt}`);
  check('no solve failure / shifts complete', solveFails === 0, `fails=${solveFails}`);
  check('chain length holds during blends (|path - L| < 1e-6 mm)', maxLenErr < 1e-6, `max=${maxLenErr.toExponential(2)} mm`);
  check('meshing exact after shift end', maxMeshAfter < 1e-6, `worst=${maxMeshAfter.toExponential(2)} rad`);
  report.push(`     shift per-substep max pin displacement=${maxDisp.toFixed(3)} mm (steady-state travel per 1/240 s = ${(50*PITCH*70/60*dt).toFixed(3)} mm at 50T)`);
}

// All gear steps: all front and rear steps, shift solution without failure
{
  let fails = 0, steps = 0;
  for (let fi = 0; fi < FRONT.length; fi++) for (let ri = 0; ri < CAS.length; ri++) {
    const sim = createSim(); sim.gotoGear(0, 5); idle(sim);
    sim.gotoGear(fi, ri); // step by step
    if (!idle(sim, 120)) fails++;
    steps++;
  }
  // in a full sweep, all metrics of every step are finite
  let finite = true;
  const sim = createSim(); sim.requestShift('rear', 1); sim.requestShift('rear', 1);
  for (let f = 0; f < 3000; f++) {
    sim.step(0.01);
    const st = sim.getState();
    for (const p of st.pins) if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) finite = false;
  }
  check('all gear pairs reachable without failure', fails === 0, `fails=${fails}/${steps}`);
  check('pins finite during shifting', finite);
}

// ---- 10. Pause and zero cadence ----
// getState() returns reused objects; we copy the values for comparison.
function snap(st) {
  return {
    crank: st.crankAngle, wheel: st.wheelAngle, cadence: st.cadence,
    pins: st.pins.map(p => ({ x: p.x, y: p.y, z: p.z })),
    layoutRing0: st.layout.ringZ[0], ringZ: st.circles.ring.z, ri: st.ri, queued: st.queued,
  };
}
{
  const sim = createSim(); sim.setTimeScale(1);
  sim.setPaused(true);
  const before = snap(sim.getState());
  sim.step(1);
  const after = snap(sim.getState());
  const moved = after.pins.some((p, k) => Math.hypot(p.x - before.pins[k].x, p.y - before.pins[k].y) > 1e-12);
  check('paused: no crank/pin motion', after.crank === before.crank && !moved);
  sim.setExplode(1); sim.step(0.01);
  const ex = snap(sim.getState());
  check('paused: explode still updates geometry (layout, ring z, pin z)',
    ex.layoutRing0 !== before.layoutRing0 && ex.ringZ !== before.ringZ &&
    ex.pins.some((p, k) => p.z !== before.pins[k].z));
  check('paused: explode does not move chain in plane', ex.pins.every((p, k) => p.x === before.pins[k].x && p.y === before.pins[k].y));
}
{
  // Zero cadence: crank and pins stop when the ramp ends (~1.2 s)
  const sim = createSim(); sim.setTimeScale(1);
  sim.setCadence(0);
  for (let i = 0; i < 300; i++) sim.step(0.01);
  const c0 = snap(sim.getState());
  for (let i = 0; i < 100; i++) sim.step(0.01);
  const c1 = snap(sim.getState());
  check('zero cadence: cadence reaches 0, no crank/pin motion',
    c0.cadence === 0 && c1.crank === c0.crank && c1.wheel === c0.wheel &&
    c1.pins.every((p, k) => p.x === c0.pins[k].x && p.y === c0.pins[k].y));
  // Queue at zero cadence: gear shift must wait
  sim.requestShift('rear', 1);
  const q = sim.getState();
  check('shift queued at 0 cadence (queued=1, waitingForPedal, no shift yet)',
    q.queued === 1 && q.waitingForPedal === true && q.shifting === null && q.ri === 5,
    `queued=${q.queued} waiting=${q.waitingForPedal} ri=${q.ri}`);
  for (let i = 0; i < 100; i++) sim.step(0.01);
  const w = sim.getState();
  check('queued shift stays pending without pedal', w.shifting === null && w.ri === 5 && w.queued === 1);
  sim.setCadence(70);
  let started = false;
  for (let i = 0; i < 100 && !started; i++) { sim.step(0.01); if (sim.getState().shifting) started = true; }
  check('queued shift starts once pedalling', started);
  idle(sim, 30);
  check('queued shift completes (ri = 6)', sim.getState().ri === 6 && sim.getState().queued === 0);
}

// ---- 11. Range and metric limits ----
{
  const sim = createSim();
  sim.requestShift('rear', 1000);
  sim.requestShift('rear', -1000);
  check('requestShift clamps to cassette', sim.getState().targetRi === 0, `targetRi=${sim.getState().targetRi}`);
  sim.gotoGear(0, 0);
  check('gotoGear to bounds', sim.getState().targetRi === 0 && sim.getState().targetFi === 0);
}

// ---- 12. Disc alignment during gear shifts: rigid body + constant offset ----
// All single-step shifts (62 of them), cadence 30/90/120, timeScale 1/0.5/0.25.
// Each step() call is exactly one substep (realDt = 2 ms, simDt = 2 ms * ts <= MAX_H).
// Checks, per cassette and chainring:
//  - t < 0.75: relative rotation (rot - rigid) does not change at all (<= 1e-12 rad).
//  - Only the two discs after the shift (fEnd, rEnd) rotate within t in [0.75,1]; the others never rotate.
//  - Total relative rotation <= half a tooth step.
//  - Substep change at the smoothstep limit: |dl| <= 6 |D| dt (e' max = 1.5 / 0.25).
//  - After the shift, pins overlap the gaps within 1e-9 rad and the offset is constant.
// Extra: count of jumps and reverse steps for tension/guide pulleys during the shift (reported).
{
  const RD = 0.002;
  const TB = CONST.BLEND_END;
  const SAMPLE = 60;
  const DISC_N = [...FRONT, ...CAS];
  const nD = DISC_N.length;
  const jobs = [];
  for (const fi0 of [0, 1]) for (let ri0 = 0; ri0 < CAS.length; ri0++) {
    if (ri0 < CAS.length - 1) jobs.push(['rear', +1, fi0, ri0]);
    if (ri0 > 0) jobs.push(['rear', -1, fi0, ri0]);
    jobs.push(['front', fi0 === 0 ? 1 : -1, fi0, ri0]);
  }
  const relOf = (s) => {
    const r = new Array(nD);
    for (let j = 0; j < 2; j++) r[j] = s.rot.chainrings[j] - s.rot.crank;
    for (let j = 0; j < CAS.length; j++) r[2 + j] = s.rot.cogs[j] - s.rot.wheel;
    return r;
  };
  let worstZeroT = 0, worstZeroLbl = '';
  let worstNonAff = 0, worstNonAffLbl = '';
  let worstTotalFrac = 0, worstTotalLbl = '';
  let worstExcess = -Infinity, worstExcessLbl = '';
  let worstMeshEnd = 0, worstMeshEndLbl = '';
  let worstDriftEnd = 0;
  let worstMeshBlendFrac = 0, worstMeshBlendLbl = '';
  let worstPulleyRatio = 0, pulleyBack = 0, pulleyBackLbl = '', pulleyN = 0;
  let sweepN = 0;
  const DT_MAX_CHECK = 1e-12;
  for (const cad of [30, 90, 120]) for (const ts of [1, 0.5, 0.25]) for (const [which, dir, fi0, ri0] of jobs) {
    sweepN++;
    const lbl = `${FRONT[fi0]}x${CAS[ri0]} ${which}${dir > 0 ? '+' : '-'}1 cad${cad} ts${ts}`;
    const sim = createSim();
    sim.setTimeScale(ts);
    sim.setCadence(cad);
    sim.gotoGear(fi0, ri0);
    let s = null;
    for (let g = 0; g < 2000000; g++) {
      sim.step(RD); s = sim.getState();
      if (!s.shifting && s.queued === 0 && Math.abs(s.cadence - cad) < 1e-9) break;
    }
    sim.requestShift(which, dir);
    const rec = [];
    const push = (st) => {
      const mm = meshErr(st);
      rec.push({ t: st.shifting ? st.shifting.t : 1, shifting: !!st.shifting, rel: relOf(st),
        tension: st.rot.tension, guide: st.rot.guide, crank: st.crankAngle, frac: mm.frac, worst: mm.worst });
    };
    s = sim.getState();
    push(s);
    for (let g = 0; g < 2000000; g++) {
      sim.step(RD); s = sim.getState();
      push(s);
      if (!s.shifting && s.queued === 0) break;
    }
    const fEnd = s.fi, rEnd = s.ri;
    const L = rec.length;
    const endRel = rec[L - 1].rel;
    for (let d = 0; d < nD; d++) {
      const per = TAU / DISC_N[d];
      const affected = d < 2 ? d === fEnd : (d - 2) === rEnd;
      const D = endRel[d] - rec[0].rel[d];
      for (let k = 1; k < L; k++) {
        const dl = rec[k].rel[d] - rec[k - 1].rel[d];
        if (rec[k].t < TB && Math.abs(dl) > worstZeroT) { worstZeroT = Math.abs(dl); worstZeroLbl = `${lbl} disc${d} k${k}`; }
        if (!affected) {
          if (Math.abs(dl) > worstNonAff) { worstNonAff = Math.abs(dl); worstNonAffLbl = `${lbl} disc${d} k${k}`; }
        } else {
          const dt = rec[k].t - rec[k - 1].t;
          const excess = Math.abs(dl) - (6 * Math.abs(D) * dt + DT_MAX_CHECK);
          if (excess > worstExcess) { worstExcess = excess; worstExcessLbl = `${lbl} disc${d} k${k}`; }
        }
      }
      if (affected) {
        const frac = Math.abs(D) / (per / 2);
        if (frac > worstTotalFrac) { worstTotalFrac = frac; worstTotalLbl = `${lbl} disc${d} D=${(D * 180 / Math.PI).toFixed(3)}deg`; }
      } else if (Math.abs(D) > worstNonAff) { worstNonAff = Math.abs(D); worstNonAffLbl = `${lbl} disc${d} total`; }
    }
    for (let k = 0; k < L; k++) {
      if (rec[k].shifting && rec[k].frac > worstMeshBlendFrac) { worstMeshBlendFrac = rec[k].frac; worstMeshBlendLbl = `${lbl} k${k} t=${rec[k].t.toFixed(3)}`; }
    }
    // Pulleys (tension, guide): count of jumps and reverse steps. Expected largest rotation for one frame:
    // (50/11)*dCrank (nf at most 50, dT = dCrank nf P / 2pi, pulley 11 teeth).
    for (let k = 1; k < L; k++) {
      const dC = Math.abs(rec[k].crank - rec[k - 1].crank);
      const bound = (50 / 11) * dC * 1.05 + 1e-9;
      for (const [name, sig] of [['tension', -1], ['guide', +1]]) {
        const dl = rec[k][name] - rec[k - 1][name];
        pulleyN++;
        const ratio = Math.abs(dl) / bound;
        if (ratio > worstPulleyRatio) worstPulleyRatio = ratio;
        if (sig * dl < -1e-9) { pulleyBack++; if (!pulleyBackLbl) pulleyBackLbl = `${lbl} ${name} k${k}`; }
      }
    }
    // After the shift: pins at gaps and offsets constant
    for (let g = 0; g < SAMPLE; g++) {
      sim.step(RD); s = sim.getState();
      const mm = meshErr(s);
      if (mm.worst > worstMeshEnd) { worstMeshEnd = mm.worst; worstMeshEndLbl = `${lbl} +${g}`; }
      const r = relOf(s);
      for (let d = 0; d < nD; d++) {
        const dd = Math.abs(r[d] - endRel[d]);
        if (dd > worstDriftEnd) worstDriftEnd = dd;
      }
    }
  }
  check(`disc t<0.75: relative rotation exactly 0 (${sweepN} shifts, all cassettes and chainrings)`, worstZeroT <= DT_MAX_CHECK,
    `worst=${worstZeroT.toExponential(2)} rad (${worstZeroLbl})`);
  check('disc: discs not involved after the shift never rotate (including the outgoing disc)', worstNonAff <= DT_MAX_CHECK,
    `worst=${worstNonAff.toExponential(2)} rad (${worstNonAffLbl})`);
  check('disc total relative rotation <= half a tooth step', worstTotalFrac <= 1 + 1e-9,
    `worst=${worstTotalFrac.toFixed(6)} half teeth (${worstTotalLbl})`);
  // Tolerance 1e-10: rot = rotation + offset, rotations ~10^3 rad; floating point noise ~1e-12.
  check('disc substep change at smoothstep limit (|dl| <= 6|D|dt, tol 1e-10)', worstExcess <= 1e-10,
    `worst excess=${worstExcess.toExponential(2)} rad (${worstExcessLbl})`);
  check('after shift, pins overlap gaps (<= 1e-9 rad)', worstMeshEnd <= 1e-9,
    `worst=${worstMeshEnd.toExponential(2)} rad (${worstMeshEndLbl})`);
  check('after shift, offset stays constant (<= 1e-12 rad)', worstDriftEnd <= DT_MAX_CHECK,
    `worst=${worstDriftEnd.toExponential(2)} rad`);
  report.push(`     worst roller-gap error during shift = ${(worstMeshBlendFrac * 100).toFixed(1)} % tooth step (${worstMeshBlendLbl}); half step = 50 %`);
  check('roller-gap error during shift <= half a tooth step', worstMeshBlendFrac <= 0.5 + 1e-9,
    `worst=${(worstMeshBlendFrac * 100).toFixed(2)} %`);
  report.push(`     tension/guide pulley: largest step/expected ratio=${worstPulleyRatio.toFixed(3)} (above 1 means a jump), reverse steps=${pulleyBack}/${pulleyN}${pulleyBackLbl ? ' (first: ' + pulleyBackLbl + ')' : ''}`);
  // Pulley rotation: drawn angle = arc start + travel. Because the arc start moves during the shift,
  // the pulley only adds an extra rotation on top of the travel (expected ~1.14 x); no jumps or reverse.
  check('pulleys do not jump or reverse (step <= 1.25 x expected, no reverse)', worstPulleyRatio <= 1.25 && pulleyBack === 0,
    `ratio=${worstPulleyRatio.toFixed(3)}, reverse=${pulleyBack}`);
}

// ---- 13. Independent observer: must deviate if drawn pins are distorted (negative control) ----
{
  const sim = createSim(); sim.setTimeScale(1); sim.setCadence(70); sim.gotoGear(0, 0); idle(sim);
  const honest = Core.createObserver();
  const skewRing = Core.createObserver();
  const skewChain = Core.createObserver();
  const DH = 0.002;
  const transform = (pins, mode) => pins.map(p => {
    if (mode === 'ring' && p.seg === 'ringArc') {
      const a = Math.atan2(p.y - CONST.BB.y, p.x - CONST.BB.x), r = Math.hypot(p.x - CONST.BB.x, p.y - CONST.BB.y);
      return { x: CONST.BB.x + r * Math.cos(a * 1.02), y: CONST.BB.y + r * Math.sin(a * 1.02), seg: p.seg };
    }
    return { x: p.x, y: p.y, seg: p.seg };
  });
  // Chain speed control: drawn pins move 1 % faster (timeScale 1.01), while the clock is wall clock.
  // If pins were scaled in x, the spacing would scale too and the count would not change; that is why a time scale is used.
  const warp = createSim(); warp.setTimeScale(1.01); warp.setCadence(70); warp.gotoGear(0, 0); idle(warp);
  let fed = 0, wPrev = warp.getState().simTime;
  for (let f = 0; f < 1500; f++) {
    sim.step(DH);
    const s = sim.getState();
    if (!s.shifting && s.cadence >= 5) {
      honest.feed(s.pins, s.simTime, DH);
      skewRing.feed(transform(s.pins, 'ring'), s.simTime, DH);
      fed++;
    }
    warp.step(0.00198);
    const w = warp.getState();
    if (!w.shifting && w.cadence >= 5) skewChain.feed(w.pins, w.simTime / 1.01, (w.simTime - wPrev) / 1.01);
    wPrev = w.simTime;
  }
  const exactR = 50 / 11, exactV = 50 * PITCH * 70 / 60;
  const rH = honest.read(), rR = skewRing.read(), rC = skewChain.read();
  const sm = sim.getState().metrics;
  check('control: honest observer ratio = Nf/Nr (1e-6)', rH.ok && Math.abs(rH.ratio / exactR - 1) < 1e-6,
    `ratio=${rH.ratio}, ok=${rH.ok}, fed=${fed}`);
  check('control: honest observer chain speed = theory (1e-6)', rH.ok && Math.abs(rH.chainSpeed / exactV - 1) < 1e-6,
    `speed=${rH.chainSpeed}, theory=${exactV}`);
  check('control: simulation measurement matches honest observer (1e-9)', sm.measuredRatio !== null && Math.abs(sm.measuredRatio - rH.ratio) < 1e-9,
    `sim=${sm.measuredRatio}`);
  check('control: ratio deviates when ring pin angle is enlarged by 2% (~ -2%)', rR.ok && Math.abs(rR.ratio / exactR - 1 / 1.02) < 1e-6 && Math.abs(rR.ratio / exactR - 1) > 0.015,
    `ratio/theory=${rR.ok ? (rR.ratio / exactR).toFixed(6) : 'none'} (expected ${(1 / 1.02).toFixed(6)})`);
  check('control: chain speed deviates +1% when pins are drawn 1% fast', rC.ok && Math.abs(rC.chainSpeed / exactV - 1.01) < 1e-6,
    `speed/theory=${rC.ok ? (rC.chainSpeed / exactV).toFixed(6) : 'none'} (expected 1.010000)`);
}

// Result
console.log(report.join('\n'));
console.log(failures === 0 ? '\nALL TESTS PASSED' : `\n${failures} TESTS FAILED`);
process.exit(failures === 0 ? 0 : 1);
