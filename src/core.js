/*
 * Core: pure JS chain/gear geometry, cage-angle solution, mechanical simulation.
 * THREE, no DOM. Units mm, angles in radians.
 *
 * Side view: +x forward, +y up, +z drive side.
 * Forward pedaling = clockwise (viewed from +z) = angle decreases.
 *
 * Chain path (in order of motion, 8 segments):
 *   0 cogArc (on the cassette)   -> 1 topSpan (cassette->chainring, upper run, +x)
 *   -> 2 ringArc (chainring)     -> 3 bottomSpan (chainring->tension pulley)
 *   -> 4 tensionArc (tension)    -> 5 midSpan (tension->guide)
 *   -> 6 guideArc (guide)        -> 7 returnSpan (guide->cassette) -> 0
 *
 * Pins: u_k = (T + k*p) mod L, pin k+1 is one step (p) ahead of pin k (in the direction of motion).
 * T is chain travel (unit: chain mm), integrated by the front chainring.
 * pins[0] is the master link and keeps its identity.
 *
 * Disc alignment (gear shift):
 *   Each cassette cog and chainring draws its rotation as "rigid body + constant offset"
 *   (rot = rigid + off_i). In steady state off_i is the mesh phase the chain requires.
 *   During a gear shift:
 *     t < BLEND_END (0.75): neither the disc nor the offset changes (relative rotation = 0).
 *       Z motion and gear diameter (N_eff) finish during this time; path geometry is fixed at t=0.75.
 *     t in [0.75, 1]: the required mesh phase is fixed. The two discs in use (the post-shift
 *       chainring and cog) slide their offsets to the new phase by the shortest route
 *       (in tooth-step mode, at most half a tooth) using smoothstep. The outgoing disc never rotates relatively.
 *   A queued step does not start until the current shift (including alignment) has finished.
 *
 * Independent measurement (createObserver): uses only the drawn pin positions
 * (pin x/y and seg label, fixed centers (0,0) and BB). Crank, wheel angle and the integrator
 * do not enter this measurement; only the clock (simTime) is used.
 */
const Core = (() => {
  'use strict';

  const TAU = 2 * Math.PI;
  const PITCH = 12.7;
  const FRONT = [50, 34];
  const CASSETTE = [11, 12, 13, 14, 15, 17, 19, 21, 23, 25, 28];
  const PULLEY_T = 11;
  const WHEEL_CIRC = 2105;
  const WHEEL_R = WHEEL_CIRC / TAU;
  const AXLE = { x: 0, y: 0 };
  const BB = { x: 405, y: -68 };
  const COG_Z = CASSETTE.map((_, i) => 43.5 + (5 - i) * 3.74);
  const RING_Z = [47, 40];

  // Tuned constants (found with scratch/tune, see test report).
  const NLINKS = 108;
  const CHAIN_LEN = NLINKS * PITCH;
  const GUIDE_PSI = -1.22;     // guide center angle (rad, ~-70°): below the axle, slightly forward
  const GUIDE_GAP = 18;        // guide center = R(cog) + R(11) + GUIDE_GAP
  const CAGE_LEN = 85;         // guide -> tension center length (mm)
  const CAGE_RANGE = [-3.0, 0.0]; // cage angle search range (rad); solution ~[-2.46, -0.60]
  const MOUNT = { x: -30, y: -20 }; // rear hanger: behind and below the axle (fixed point for visual purposes)
  const TIP = 4;               // gear tip radius allowance (mm)
  const MAX_H = 0.002;         // substep: at most 2 ms of simulated time
  const SHIFT_SPAN = Math.PI;  // crank angle for a single gear shift (rad)
  const QUEUED_SPAN = 0.6 * Math.PI; // short shift when another step is queued
  const BLEND_END = 0.75;      // N_eff and gear diameter reach the target fully at this t
  const Z_END = 0.6;           // chainline (z) motion ends at this t
  const MEAS_MIN_TIME = 1.0;   // minimum simulated time for a measurement (s)
  const MEAS_MIN_CROSS = 8;    // minimum link crossings for a measurement (topSpan line)
  const MEAS_MIN_CADENCE = 5;  // no measurement below this cadence (rpm)

  const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
  const clamp01 = x => clamp(x, 0, 1);
  const lerp = (a, b, t) => a + (b - a) * t;
  const mod = (x, m) => ((x % m) + m) % m;
  // wraps into the (-per/2, per/2] range
  const wrapHalf = (x, per) => per / 2 - mod(per / 2 - x, per);
  const wrapPi = x => wrapHalf(x, TAU);
  const smooth = x => { const t = clamp01(x); return t * t * (3 - 2 * t); };
  // Tension arm timing: z moves first, gear diameter afterwards
  const zW = t => smooth(t / Z_END);
  const nW = t => smooth(t / BLEND_END);

  function pitchRadius(N) {
    return PITCH / (2 * Math.sin(Math.PI / N));
  }
  const R_PULLEY = pitchRadius(PULLEY_T);

  function guideCenter(Nc, out) {
    const g = pitchRadius(Nc) + R_PULLEY + GUIDE_GAP;
    out.x = g * Math.cos(GUIDE_PSI);
    out.y = g * Math.sin(GUIDE_PSI);
    return out;
  }

  function layoutZ(e) {
    const ee = clamp01(e);
    const f = 1 + 2 * ee;
    return {
      cogZ: COG_Z.map(z => 43.5 + (z - 43.5) * f),
      ringZ: RING_Z.map(z => 43.5 + (z - 43.5) * f),
      wheelOffset: -110 * ee,
      crankOffset: 25 * ee,
    };
  }

  // ---- Geometry (reusable objects) ----
  function makeGeom() {
    const mkC = () => ({ x: 0, y: 0, R: 0, s: -1, N: 0 });
    const mkS = () => ({ p1x: 0, p1y: 0, p2x: 0, p2y: 0, tx: 1, ty: 0, len: 0 });
    const g = {
      C: [mkC(), mkC(), mkC(), mkC()],
      S: [mkS(), mkS(), mkS(), mkS()],
      arcW: [0, 0, 0, 0],
      arcLen: [0, 0, 0, 0],
      arcA0: [0, 0, 0, 0],
      seg: [],
      total: 0,
    };
    const names = ['cogArc', 'topSpan', 'ringArc', 'bottomSpan', 'tensionArc', 'midSpan', 'guideArc', 'returnSpan'];
    const zmodes = ['c', 'cr', 'r', 'rc', 'c', 'c', 'c', 'c'];
    for (let k = 0; k < 8; k++) {
      g.seg.push({ name: names[k], isArc: k % 2 === 0, ci: k >> 1, start: 0, len: 0, zmode: zmodes[k],
        cx: 0, cy: 0, R: 0, s: 1, a0: 0, N: 0, p1x: 0, p1y: 0, tx: 1, ty: 0 });
    }
    return g;
  }

  function tangentInto(c1, c2, out) {
    const dx = c2.x - c1.x, dy = c2.y - c1.y;
    const D = Math.hypot(dx, dy);
    const phi = Math.atan2(dy, dx);
    const k = c2.s * c2.R - c1.s * c1.R;
    const th = phi - Math.asin(k / D);
    const tx = Math.cos(th), ty = Math.sin(th);
    const nx = -ty, ny = tx;
    out.p1x = c1.x - c1.s * c1.R * nx;
    out.p1y = c1.y - c1.s * c1.R * ny;
    out.p2x = c2.x - c2.s * c2.R * nx;
    out.p2y = c2.y - c2.s * c2.R * ny;
    out.tx = tx;
    out.ty = ty;
    out.len = Math.sqrt(D * D - k * k);
    return out;
  }

  // Fills g with the chain path for the given (Nf, Nc, a). N values may be fractional.
  function computeGeom(g, Nf, Nc, a) {
    const Rf = pitchRadius(Nf), Rc = pitchRadius(Nc);
    const G = guideCenter(Nc, computeGeom._tmp);
    const C = g.C;
    C[0].x = 0; C[0].y = 0; C[0].R = Rc; C[0].s = -1; C[0].N = Nc;
    C[1].x = BB.x; C[1].y = BB.y; C[1].R = Rf; C[1].s = -1; C[1].N = Nf;
    C[2].x = G.x + CAGE_LEN * Math.cos(a); C[2].y = G.y + CAGE_LEN * Math.sin(a);
    C[2].R = R_PULLEY; C[2].s = -1; C[2].N = PULLEY_T;
    C[3].x = G.x; C[3].y = G.y; C[3].R = R_PULLEY; C[3].s = 1; C[3].N = PULLEY_T;
    for (let i = 0; i < 4; i++) tangentInto(C[i], C[(i + 1) % 4], g.S[i]);
    // arc i: entry = S[i-1].p2 (on circle i), exit = S[i].p1
    for (let i = 0; i < 4; i++) {
      const prev = g.S[(i + 3) % 4], nxt = g.S[i];
      const ain = Math.atan2(prev.p2y - C[i].y, prev.p2x - C[i].x);
      const aout = Math.atan2(nxt.p1y - C[i].y, nxt.p1x - C[i].x);
      const w = mod(C[i].s * (aout - ain), TAU);
      g.arcW[i] = w;
      g.arcLen[i] = w * C[i].N * PITCH / TAU;
      g.arcA0[i] = ain;
    }
    // segments
    let U = 0;
    for (let k = 0; k < 8; k++) {
      const sg = g.seg[k];
      sg.start = U;
      if (sg.isArc) {
        const i = sg.ci;
        sg.cx = C[i].x; sg.cy = C[i].y; sg.R = C[i].R; sg.s = C[i].s; sg.N = C[i].N;
        sg.a0 = g.arcA0[i]; sg.len = g.arcLen[i];
      } else {
        const sp = g.S[(k - 1) / 2];
        sg.p1x = sp.p1x; sg.p1y = sp.p1y; sg.tx = sp.tx; sg.ty = sp.ty; sg.len = sp.len;
      }
      U += sg.len;
    }
    g.total = U;
    return g;
  }
  computeGeom._tmp = { x: 0, y: 0 };

  // One shared buffer for the coarse solve (the solver only looks at total length)
  const SCRATCH = makeGeom();

  // Finds the cage angle so that total length = CHAIN_LEN (bisection).
  // Total length decreases monotonically in a; if the root is not inside the range, ok=false.
  function solveCage(Nf, Nc) {
    let lo = CAGE_RANGE[0], hi = CAGE_RANGE[1];
    let flo = (computeGeom(SCRATCH, Nf, Nc, lo).total - CHAIN_LEN);
    let fhi = (computeGeom(SCRATCH, Nf, Nc, hi).total - CHAIN_LEN);
    if (flo * fhi > 0) {
      return { a: Math.abs(flo) < Math.abs(fhi) ? lo : hi, ok: false };
    }
    for (let it = 0; it < 200 && hi - lo > 1e-13; it++) {
      const m = (lo + hi) / 2;
      const fm = computeGeom(SCRATCH, Nf, Nc, m).total - CHAIN_LEN;
      if ((fm > 0) === (flo > 0)) { lo = m; flo = fm; } else { hi = m; fhi = fm; }
    }
    return { a: (lo + hi) / 2, ok: true };
  }

  // A pin at path position u: pos and z. z is constant on arcs, linear on spans.
  function placePin(g, u, cogZ, ringZ, out) {
    const segs = g.seg;
    let k = 7;
    for (let j = 0; j < 8; j++) {
      const sg = segs[j];
      if (u < sg.start + sg.len || j === 7) { k = j; break; }
    }
    const sg = segs[k];
    const d = u - sg.start;
    const frac = sg.len > 0 ? clamp01(d / sg.len) : 0;
    if (sg.isArc) {
      const ang = sg.a0 + sg.s * d * TAU / (sg.N * PITCH);
      out.x = sg.cx + sg.R * Math.cos(ang);
      out.y = sg.cy + sg.R * Math.sin(ang);
    } else {
      out.x = sg.p1x + d * sg.tx;
      out.y = sg.p1y + d * sg.ty;
    }
    // At span ends z stays fixed for 3 pitches, until the link has left gear contact and passed the
    // gear outer diameter (Rp+3); otherwise the first links leaving would enter the gear teeth (1.8 mm).
    // The middle section slides linearly.
    const D0 = Math.min(3 * PITCH, sg.len * 0.25);
    const fz = sg.len > 0 ? clamp01((d - D0) / (sg.len - 2 * D0)) : 0;
    switch (sg.zmode) {
      case 'c': out.z = cogZ; break;
      case 'r': out.z = ringZ; break;
      case 'cr': out.z = lerp(cogZ, ringZ, fz); break;
      default: out.z = lerp(ringZ, cogZ, fz); break; // 'rc'
    }
    out.seg = sg.name;
    return out;
  }

  // Main metrics (accepts fractional N). Units: Nf, Nr teeth, cadence rpm.
  // These are theoretical values; measured values are produced separately by createObserver.
  function metricsFor(Nf, Nr, cadence) {
    const ratio = Nf / Nr;
    const wheelRpm = cadence * ratio;
    const chainSpeed = Nf * PITCH * cadence / 60 / 1000; // m/s
    return {
      ratio,
      devM: ratio * WHEEL_CIRC / 1000,
      chainSpeed,
      linksPerSec: Nf * cadence / 60,
      wheelRpm,
      speedKmh: wheelRpm * WHEEL_CIRC * 60 / 1e6,
    };
  }

  function crossWarningFor(fi, ri) {
    if (fi === 0 && ri >= 9) return 'Big-big cross position: chain is extremely angled, wear and noise increase.';
    if (fi === 0 && ri === 8) return 'Caution: 50 front, 23 rear, cross position close to the big-big position.';
    if (fi === 1 && ri === 0) return 'Small-small cross position: chain bends sharply, wear increases.';
    if (fi === 1 && ri === 1) return 'Caution: 34 front, 12 rear, cross position close to the small-small position.';
    return null;
  }

  // Static solution (e=0, full gears)
  function solveStatic(fi, ri) {
    const Nf = FRONT[fi], Nc = CASSETTE[ri];
    const s = solveCage(Nf, Nc);
    const g = computeGeom(makeGeom(), Nf, Nc, s.a);
    const zc = COG_Z[ri], zr = RING_Z[fi];
    const G = guideCenter(Nc, { x: 0, y: 0 });
    const ca = Math.cos(s.a), sa = Math.sin(s.a);
    const tx = G.x + CAGE_LEN * ca, ty = G.y + CAGE_LEN * sa;
    const Rc = pitchRadius(Nc), Rf = pitchRadius(Nf);
    return {
      pathLengthMm: g.total,
      residual: g.total - CHAIN_LEN,
      solved: s.ok,
      cageAngle: s.a,
      wraps: { cog: g.arcW[0], ring: g.arcW[1], tension: g.arcW[2], guide: g.arcW[3] },
      circles: {
        cog: { x: 0, y: 0, z: zc, N: Nc, R: Rc },
        ring: { x: BB.x, y: BB.y, z: zr, N: Nf, R: Rf },
        tension: { x: tx, y: ty, z: zc, N: PULLEY_T, R: R_PULLEY },
        guide: { x: G.x, y: G.y, z: zc, N: PULLEY_T, R: R_PULLEY },
      },
      guide: { x: G.x, y: G.y, z: zc },
      tension: { x: tx, y: ty, z: zc },
      chainlineDeg: Math.atan2(zr - zc, g.S[0].len) * 180 / Math.PI,
      // Edges for drawing: spans[i] circle i -> circle i+1 (0:cog->ring, 1:ring->tension, 2:tension->guide, 3:guide->cog)
      spans: g.S.map(sp => ({ p1: { x: sp.p1x, y: sp.p1y }, p2: { x: sp.p2x, y: sp.p2y } })),
    };
  }

  // ---- Independent observer: uses only the drawn pins ----
  // feed(pins, t, h): called after each substep; t = simulation time at the end of that substep.
  //  - Chain speed: on topSpan, the pins crossing a vertical line chosen at the start of measurement.
  //    (n-1) p / time between the first and last crossing times (linear interpolation within the substep)
  //    = chain speed (mm/s).
  //  - Ratio: angle change of the pins around the cog center (0,0) (cogArc) and around BB (ringArc),
  //    per pin index; total angle / total time = angular speed.
  //    Ratio = ω_rear / ω_front (expected = Nf/Nr).
  function createObserver() {
    const px = new Float64Array(NLINKS), py = new Float64Array(NLINKS);
    const ps = new Array(NLINKS).fill('');
    let primed = false, xLine = null;
    let nCross = 0, nRev = 0, tFirst = 0, tLast = 0;
    let angCog = 0, durCog = 0, angRing = 0, durRing = 0, span = 0;

    function reset() {
      primed = false; xLine = null;
      nCross = 0; nRev = 0; tFirst = 0; tLast = 0;
      angCog = 0; durCog = 0; angRing = 0; durRing = 0; span = 0;
    }

    function feed(pins, t, h) {
      if (!primed) {
        let lo = Infinity, hi = -Infinity, cnt = 0;
        for (let k = 0; k < NLINKS; k++) {
          const p = pins[k];
          px[k] = p.x; py[k] = p.y; ps[k] = p.seg;
          if (p.seg === 'topSpan') { if (p.x < lo) lo = p.x; if (p.x > hi) hi = p.x; cnt++; }
        }
        xLine = cnt >= 2 ? (lo + hi) / 2 : null;
        primed = true;
        return;
      }
      span += h;
      for (let k = 0; k < NLINKS; k++) {
        const p = pins[k];
        const x0 = px[k], y0 = py[k], s0 = ps[k];
        if (xLine !== null && s0 === 'topSpan' && p.seg === 'topSpan') {
          const a = x0 - xLine, b = p.x - xLine;
          if ((a < 0 && b >= 0) || (a >= 0 && b < 0)) {
            const tc = (t - h) + (-a / (b - a)) * h;
            if (b > a) {
              if (nCross === 0) { tFirst = tc; tLast = tc; }
              else { if (tc < tFirst) tFirst = tc; if (tc > tLast) tLast = tc; }
              nCross++;
            } else {
              nRev++;
            }
          }
        }
        if (s0 === p.seg) {
          if (p.seg === 'cogArc') {
            angCog += wrapPi(Math.atan2(p.y, p.x) - Math.atan2(y0, x0));
            durCog += h;
          } else if (p.seg === 'ringArc') {
            angRing += wrapPi(Math.atan2(p.y - BB.y, p.x - BB.x) - Math.atan2(y0 - BB.y, x0 - BB.x));
            durRing += h;
          }
        }
        px[k] = p.x; py[k] = p.y; ps[k] = p.seg;
      }
    }

    // If ok=false the measurement is insufficient; values are meaningful only when ok=true.
    function read() {
      const base = { span, nCross, nRev };
      if (!(span >= MEAS_MIN_TIME && nCross >= MEAS_MIN_CROSS && nRev === 0 &&
            durCog > 0 && durRing > 0 && tLast > tFirst && angRing !== 0)) {
        return Object.assign(base, { ok: false });
      }
      const wCog = angCog / durCog, wRing = angRing / durRing;
      return Object.assign(base, {
        ok: true,
        chainSpeed: (nCross - 1) * PITCH / (tLast - tFirst), // mm/s
        ratio: wCog / wRing,
        omegaCog: wCog, omegaRing: wRing,
      });
    }

    return { reset, feed, read };
  }

  // ---- Simulation ----
  function createSim() {
    let fi = 0, ri = 5;            // current gears / target ("to" during a shift)
    let tFi = 0, tRi = 5;          // target after the queue
    let shift = null;              // {which, t, from, to, span, ...}
    const queue = [];              // {which:'front'|'rear', dir:±1}
    let cadence = 70, targetCadence = 70, timeScale = 0.5;
    let paused = false, explode = 0;
    let crankAngle = 0, wheelAngle = 0, simTime = 0, T = 0;
    let crankRevs = 0, wheelRevs = 0; // simulation counters (not evidence)

    const G = makeGeom();
    const lay = { cogZ: [], ringZ: [], wheelOffset: 0, crankOffset: 0 };
    const pins = [];
    for (let k = 0; k < NLINKS; k++) pins.push({ x: 0, y: 0, z: 0, seg: 'cogArc' });
    const rot = { crank: 0, wheel: 0, chainrings: [0, 0], cogs: CASSETTE.map(() => 0), guide: 0, tension: 0 };
    const circles = {
      cog: { x: 0, y: 0, z: 0, N: 0, R: 0 }, ring: { x: BB.x, y: BB.y, z: 0, N: 0, R: 0 },
      tension: { x: 0, y: 0, z: 0, N: PULLEY_T, R: R_PULLEY }, guide: { x: 0, y: 0, z: 0, N: PULLEY_T, R: R_PULLEY },
    };
    const derailleur = { mount: { x: MOUNT.x, y: MOUNT.y }, guide: { x: 0, y: 0, z: 0 }, tension: { x: 0, y: 0, z: 0 }, cageAngle: 0 };
    const eff = { NfEff: 50, NrEff: 11, cogZE: 0, ringZE: 0 };
    let cageA = 0, residual = 0, solved = true;
    // Disc offsets (rad): drawn rotation = rigid body + offset. When steady, offset = mesh phase.
    const offRing = [0, 0], offCog = CASSETTE.map(() => 0);
    const obs = createObserver();
    const metrics = {};
    const pinTmp = { x: 0, y: 0, z: 0, seg: '' };

    function idxOf(which) { return which === 'front' ? fi : ri; }

    function computeEffective() {
      if (shift && shift.which === 'front') {
        const nw = nW(shift.t), zw = zW(shift.t);
        eff.NfEff = lerp(FRONT[shift.from], FRONT[shift.to], nw);
        eff.NrEff = CASSETTE[ri];
        eff.cogZE = lay.cogZ[ri];
        eff.ringZE = lerp(lay.ringZ[shift.from], lay.ringZ[shift.to], zw);
      } else if (shift && shift.which === 'rear') {
        const nw = nW(shift.t), zw = zW(shift.t);
        eff.NrEff = lerp(CASSETTE[shift.from], CASSETTE[shift.to], nw);
        eff.NfEff = FRONT[fi];
        eff.cogZE = lerp(lay.cogZ[shift.from], lay.cogZ[shift.to], zw);
        eff.ringZE = lay.ringZ[fi];
      } else {
        eff.NfEff = FRONT[fi];
        eff.NrEff = CASSETTE[ri];
        eff.cogZE = lay.cogZ[ri];
        eff.ringZE = lay.ringZ[fi];
      }
    }

    // Effective gears during a shift (for integration)
    function currentN() {
      if (shift && shift.which === 'front') {
        return { nf: lerp(FRONT[shift.from], FRONT[shift.to], nW(shift.t)), nr: CASSETTE[ri] };
      }
      if (shift && shift.which === 'rear') {
        return { nf: FRONT[fi], nr: lerp(CASSETTE[shift.from], CASSETTE[shift.to], nW(shift.t)) };
      }
      return { nf: FRONT[fi], nr: CASSETTE[ri] };
    }

    // Raw mesh phase: pin angle on the arc - (rigid disc rotation). Modulus is TAU/N.
    // Constant over time when steady (dT and dWheel are computed with the same N values).
    function rawRing(j) {
      const sg = G.seg[2];
      return sg.a0 + sg.s * ((T - sg.start) / PITCH) * TAU / FRONT[j] + crankAngle;
    }
    function rawCog(j) {
      const sg = G.seg[0];
      return sg.a0 + sg.s * ((T - sg.start) / PITCH) * TAU / CASSETTE[j] + wheelAngle;
    }
    // moves off to the nearest representative such that it equals raw modulo per.
    const nearOff = (off, raw, per) => off + wrapHalf(raw - off, per);

    // In steady state (no gear shift) the two engaged gears are held in exact mesh with the chain.
    function alignSteady() {
      if (shift) return;
      offRing[fi] = nearOff(offRing[fi], rawRing(fi), TAU / FRONT[fi]);
      offCog[ri] = nearOff(offCog[ri], rawCog(ri), TAU / CASSETTE[ri]);
    }

    // Final part of a gear shift (t >= BLEND_END): after the shift, the two discs slide to the new phase.
    function advanceEase() {
      if (!shift.eased) {
        shift.eased = true;
        shift.ringIdx = fi; shift.cogIdx = ri;
        shift.ringA = offRing[fi];
        shift.ringB = nearOff(offRing[fi], rawRing(fi), TAU / FRONT[fi]);
        shift.cogA = offCog[ri];
        shift.cogB = nearOff(offCog[ri], rawCog(ri), TAU / CASSETTE[ri]);
      }
      const t = shift.t;
      const e = t >= 1 ? 1 : smooth((t - BLEND_END) / (1 - BLEND_END));
      offRing[shift.ringIdx] = e === 1 ? shift.ringB : shift.ringA + (shift.ringB - shift.ringA) * e;
      offCog[shift.cogIdx] = e === 1 ? shift.cogB : shift.cogA + (shift.cogB - shift.cogA) * e;
    }

    function refresh() {
      Object.assign(lay, layoutZ(explode));
      computeEffective();
      const s = solveCage(eff.NfEff, eff.NrEff);
      cageA = s.a; solved = s.ok;
      computeGeom(G, eff.NfEff, eff.NrEff, cageA);
      residual = G.total - CHAIN_LEN;

      if (shift) { if (shift.t >= BLEND_END) advanceEase(); } else alignSteady();
      rot.crank = -crankAngle;
      rot.wheel = -wheelAngle;
      for (let j = 0; j < 2; j++) rot.chainrings[j] = rot.crank + offRing[j];
      for (let j = 0; j < CASSETTE.length; j++) rot.cogs[j] = rot.wheel + offCog[j];
      const tenS = G.seg[4], guS = G.seg[6];
      rot.tension = tenS.a0 + tenS.s * (T - tenS.start) * TAU / (PULLEY_T * PITCH);
      rot.guide = guS.a0 + guS.s * (T - guS.start) * TAU / (PULLEY_T * PITCH);

      for (let k = 0; k < NLINKS; k++) {
        placePin(G, mod(T + k * PITCH, CHAIN_LEN), eff.cogZE, eff.ringZE, pinTmp);
        const p = pins[k];
        p.x = pinTmp.x; p.y = pinTmp.y; p.z = pinTmp.z; p.seg = pinTmp.seg;
      }

      circles.cog.x = 0; circles.cog.y = 0; circles.cog.z = eff.cogZE; circles.cog.N = eff.NrEff; circles.cog.R = pitchRadius(eff.NrEff);
      circles.ring.x = BB.x; circles.ring.y = BB.y; circles.ring.z = eff.ringZE; circles.ring.N = eff.NfEff; circles.ring.R = pitchRadius(eff.NfEff);
      const C2 = G.C[2], C3 = G.C[3];
      circles.tension.x = C2.x; circles.tension.y = C2.y; circles.tension.z = eff.cogZE;
      circles.guide.x = C3.x; circles.guide.y = C3.y; circles.guide.z = eff.cogZE;
      derailleur.guide.x = C3.x; derailleur.guide.y = C3.y; derailleur.guide.z = eff.cogZE;
      derailleur.tension.x = C2.x; derailleur.tension.y = C2.y; derailleur.tension.z = eff.cogZE;
      derailleur.cageAngle = cageA;

      const m = metricsFor(eff.NfEff, eff.NrEff, cadence);
      metrics.ratio = m.ratio; metrics.devM = m.devM; metrics.chainSpeed = m.chainSpeed;
      metrics.linksPerSec = m.linksPerSec; metrics.wheelRpm = m.wheelRpm; metrics.speedKmh = m.speedKmh;
      metrics.chainlineDeg = Math.atan2(eff.ringZE - eff.cogZE, G.S[0].len) * 180 / Math.PI;
      metrics.crossWarning = crossWarningFor(fi, ri);
      metrics.pathLengthMm = G.total;
      metrics.chainLengthMm = CHAIN_LEN;
      metrics.nLinks = NLINKS;
      metrics.crankRevs = crankRevs;
      metrics.wheelRevs = wheelRevs;
      metrics.cogDelta = offCog[ri];
    }

    // Measurement: observer only; returns the reading and the validity reason.
    function measureNow() {
      let reason = '';
      let r = null;
      if (shift) reason = 'gear shift in progress';
      else if (Math.abs(targetCadence - cadence) > 1e-9) reason = 'cadence changing';
      else if (cadence < MEAS_MIN_CADENCE) reason = 'cadence ~0';
      else {
        r = obs.read();
        reason = r.ok ? '' : (r.nRev > 0 ? 'chain moved backwards' : 'measurement accumulating');
      }
      const ok = r !== null && r.ok;
      return {
        measuredChainSpeed: ok ? r.chainSpeed / 1000 : null, // m/s
        measuredRatio: ok ? r.ratio : null,
        measureInfo: { valid: ok, reason, span: r ? r.span : 0, crossings: r ? r.nCross : 0 },
      };
    }

    function resetCounters() {
      crankRevs = 0; wheelRevs = 0;
      obs.reset();
    }

    function startNext() {
      if (shift || queue.length === 0 || cadence <= 0.5 || paused) return;
      const e = queue.shift();
      const from = idxOf(e.which);
      const to = from + e.dir;
      if (e.which === 'front') fi = to; else ri = to;
      // If another step is queued, the shift is shortened (alignment is still fully performed)
      shift = { which: e.which, t: 0, from, to, span: queue.length > 0 ? QUEUED_SPAN : SHIFT_SPAN,
        eased: false, ringIdx: 0, cogIdx: 0, ringA: 0, ringB: 0, cogA: 0, cogB: 0 };
      resetCounters();
    }

    // Fixed substep (h seconds of simulated time)
    function substep(h) {
      // cadence ramp
      const dc = clamp(targetCadence - cadence, -60 * h, 60 * h);
      const cadBefore = cadence;
      cadence += dc;
      if (cadence < 0) cadence = 0;

      const dCrank = cadBefore * TAU / 60 * h;
      const n = currentN();
      const dWheel = dCrank * n.nf / n.nr;
      const dT = dCrank * n.nf * PITCH / TAU;
      crankAngle += dCrank;
      wheelAngle += dWheel;
      T += dT;
      crankRevs += dCrank / TAU;
      wheelRevs += dWheel / TAU;
      simTime += h;

      if (shift) shift.t = Math.min(1, shift.t + Math.abs(dCrank) / shift.span);
      // Alignment (ease) is done inside refresh, with fresh geometry.
      refresh();
      if (shift && shift.t >= 1) {
        shift = null;
        resetCounters();
        startNext();
        refresh();
      } else if (!shift && queue.length > 0) {
        startNext();
        refresh();
      }
      // Independent measurement: no data is taken during a gear shift, while cadence is changing, or while ~0.
      const ramping = Math.abs(targetCadence - cadence) > 1e-9;
      if (shift || ramping || cadence < MEAS_MIN_CADENCE) obs.reset();
      else obs.feed(pins, simTime, h);
    }

    // Start: T is chosen so that the front chainring is in exact mesh at the start (delta = 0)
    refresh();
    {
      const ringSeg = G.seg[2];
      T = ringSeg.start + ringSeg.a0 * (eff.NfEff * PITCH) / TAU;
      refresh();
    }
    for (let j = 0; j < 2; j++) offRing[j] = wrapHalf(rawRing(j), TAU / FRONT[j]);
    for (let j = 0; j < CASSETTE.length; j++) offCog[j] = wrapHalf(rawCog(j), TAU / CASSETTE[j]);
    refresh();

    return {
      requestShift(which, step) {
        const st = Math.round(Number(step) || 0);
        if (st === 0) return;
        const cur = which === 'front' ? tFi : tRi;
        const max = which === 'front' ? FRONT.length - 1 : CASSETTE.length - 1;
        const target = clamp(cur + st, 0, max);
        const n = Math.abs(target - cur);
        const dir = Math.sign(target - cur);
        for (let i = 0; i < n; i++) queue.push({ which, dir });
        if (which === 'front') tFi = target; else tRi = target;
        if (!shift) startNext();
        if (!shift) refresh();
      },
      gotoGear(f, r) {
        const tf = clamp(Math.round(f), 0, FRONT.length - 1);
        const tr = clamp(Math.round(r), 0, CASSETTE.length - 1);
        const df = tf - tFi, dr = tr - tRi;
        for (let i = 0; i < Math.abs(df); i++) queue.push({ which: 'front', dir: Math.sign(df) });
        for (let i = 0; i < Math.abs(dr); i++) queue.push({ which: 'rear', dir: Math.sign(dr) });
        tFi = tf; tRi = tr;
        if (!shift) startNext();
        if (!shift) refresh();
      },
      setCadence(rpm) { targetCadence = clamp(Number(rpm) || 0, 0, 120); },
      setTimeScale(x) { timeScale = clamp(Number(x) || 0, 0, 10); },
      setPaused(b) { paused = !!b; refresh(); },
      setExplode(e) { explode = clamp01(Number(e) || 0); refresh(); },
      resetCounters() { resetCounters(); },
      step(realDt) {
        const dtR = Number.isFinite(realDt) ? clamp(realDt, 0, 0.1) : 0;
        const simDt = paused ? 0 : dtR * timeScale;
        if (simDt <= 0) { refresh(); return; }
        const n = Math.max(1, Math.ceil(simDt / MAX_H));
        const h = simDt / n;
        for (let i = 0; i < n; i++) substep(h);
      },
      getState() {
        const shiftOut = shift ? { which: shift.which, t: shift.t, from: shift.from, to: shift.to } : null;
        const meas = measureNow();
        return {
          fi, ri, targetFi: tFi, targetRi: tRi,
          NfEff: eff.NfEff, NrEff: eff.NrEff,
          cadence, targetCadence, timeScale, paused, explode,
          shifting: shiftOut,
          queued: queue.length,
          waitingForPedal: (queue.length > 0 || shift !== null) && cadence <= 0.5,
          crankAngle, wheelAngle, simTime,
          rot,
          pins,
          circles,
          derailleur,
          layout: lay,
          metrics: Object.assign({}, metrics, meas),
        };
      },
    };
  }

  return {
    CONST: {
      PITCH, FRONT, CASSETTE, PULLEY_T, WHEEL_CIRC, WHEEL_R, AXLE, BB,
      COG_Z, RING_Z, NLINKS, CHAIN_LEN, CAGE_LEN, GUIDE_PSI, GUIDE_GAP,
      CAGE_RANGE, MOUNT, TIP, BLEND_END,
      MEAS: { minTime: MEAS_MIN_TIME, minCross: MEAS_MIN_CROSS, minCadence: MEAS_MIN_CADENCE },
    },
    pitchRadius,
    layoutZ,
    metricsFor,
    crossWarningFor,
    solveStatic,
    createSim,
    createObserver,
  };
})();
