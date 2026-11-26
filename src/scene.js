// 3D scene: bicycle drivetrain (Three.js 0.160). Units: mm. +x forward, +y up, +z drive side.
// Public API: update, render, resize, setCamera, setOption, setViewInsets, debugView.
function createScene3D(deps, Core, container) {
  const THREE = deps.THREE;
  const OrbitControls = deps.OrbitControls;
  const RoomEnvironment = deps.RoomEnvironment;
  const C = (Core && Core.CONST) || {};
  const PITCH = C.PITCH || 12.7;
  const FRONT = C.FRONT || [50, 34];
  const CASSETTE = C.CASSETTE || [11, 12, 13, 14, 15, 17, 19, 21, 23, 25, 28];
  const PULLEY_T = C.PULLEY_T || 11;
  const WHEEL_R = C.WHEEL_R || 335;
  const BB_X = C.BB ? C.BB.x : 405;
  const BB_Y = C.BB ? C.BB.y : -68;
  const SEAT_R = 3.9;
  const TIP_EXTRA = 3.0;   // tooth tip height (Rp + 3.0); at 3.5 there was 0.65 mm interference on engagement
  const TAU = Math.PI * 2;
  const DEF_COG_Z = CASSETTE.map((_, i) => 43.5 + (5 - i) * 3.74);
  const DEF_RING_Z = [47, 40];
  const CYAN = '#22d3ee', AMBER = '#ffb020', MAGENTA = '#e879f9';
  const COG_BASE = ['#c9d1db', '#98a3b1'];   // alternating cog shades
  const RING_BASE = '#a7b0bd';
  const COL_TOP = new THREE.Color('#ff8a2a');
  const COL_OTHER = new THREE.Color('#4f86c6');
  const COL_STEEL = new THREE.Color('#d8dee8');
  const COL_MASTER = '#ffd166';

  function pr(N) {
    return Core.pitchRadius ? Core.pitchRadius(N) : PITCH / (2 * Math.sin(Math.PI / N));
  }
  function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
  function clampR(v, a, b) { return v < a ? a : v > b ? b : v; }
  function easeIO(t) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }
  function num(v, d) { return typeof v === 'number' && isFinite(v) ? v : d; }

  // ---------- CSS (lbl- prefix) ----------
  if (!document.getElementById('lbl-style')) {
    const st = document.createElement('style');
    st.id = 'lbl-style';
    st.textContent =
      '.lbl-layer{position:absolute;left:0;top:0;right:0;bottom:0;pointer-events:none;overflow:hidden;font-family:system-ui,-apple-system,"Segoe UI",sans-serif;}' +
      '.lbl-svg{position:absolute;left:0;top:0;width:100%;height:100%;pointer-events:none;overflow:visible;}' +
      '.lbl-tag{position:absolute;left:0;top:0;width:max-content;max-width:230px;box-sizing:border-box;padding:7px 10px 8px 11px;border-radius:8px;background:rgba(10,12,18,.82);color:#e7ebf1;border:1px solid rgba(255,255,255,.14);border-left-width:3px;box-shadow:0 4px 14px rgba(0,0,0,.35);font-size:12px;line-height:1.4;white-space:normal;will-change:transform;}' +
      '.lbl-t{font-weight:650;letter-spacing:.1px;line-height:1.35;}' +
      '.lbl-d{opacity:.8;font-size:11px;line-height:1.4;margin-top:2px;}' +
      '.lbl-a{font-size:11px;line-height:1.4;font-weight:650;margin-top:3px;color:#ffd166;}' +
      '.lbl-narrow .lbl-tag{max-width:170px;padding:5px 7px 6px 8px;font-size:11px;}' +
      '.lbl-narrow .lbl-d{display:none;}';
    document.head.appendChild(st);
  }

  // ---------- renderer / scene / camera ----------
  if (getComputedStyle(container).position === 'static') container.style.position = 'relative';
  container.style.overflow = 'hidden';
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const canvas = renderer.domElement;
  canvas.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;display:block;';
  container.appendChild(canvas);

  const scene = new THREE.Scene();
  {
    const bc = document.createElement('canvas');
    bc.width = 4; bc.height = 512;
    const g = bc.getContext('2d');
    const gr = g.createLinearGradient(0, 0, 0, 512);
    gr.addColorStop(0, '#1d2433'); gr.addColorStop(0.55, '#0e1119'); gr.addColorStop(1, '#050608');
    g.fillStyle = gr; g.fillRect(0, 0, 4, 512);
    const bt = new THREE.CanvasTexture(bc);
    bt.colorSpace = THREE.SRGBColorSpace;
    scene.background = bt;
  }
  // Ground fades into fog with distance; parts stay readable in this range.
  scene.fog = new THREE.Fog(0x0c0f16, 1600, 4600);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

  scene.add(new THREE.HemisphereLight(0xdfe8ff, 0x1a1410, 0.4));
  const keyL = new THREE.DirectionalLight(0xffffff, 1.15); keyL.position.set(900, 1100, 1400); scene.add(keyL);
  const rimL = new THREE.DirectionalLight(0x9ac8ff, 0.8); rimL.position.set(-900, 500, -1000); scene.add(rimL);
  const fillL = new THREE.DirectionalLight(0xffe0c0, 0.35); fillL.position.set(200, -400, 900); scene.add(fillL);

  const camera = new THREE.PerspectiveCamera(32, 1, 2, 40000);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.minDistance = 12;
  controls.maxDistance = 9000;
  // Separate camera for measurement (fit math; does not affect the view)
  const fitCam = new THREE.PerspectiveCamera(32, 1, 2, 40000);

  // ---------- materials ----------
  const matCache = {};
  function MAT(key, color, metal, rough, extra) {
    if (matCache[key]) return matCache[key];
    const m = new THREE.MeshStandardMaterial(Object.assign({ color: color, metalness: metal, roughness: rough, envMapIntensity: 0.9 }, extra || {}));
    matCache[key] = m;
    return m;
  }
  const steel = MAT('steel', '#b7bfc9', 1, 0.3);
  const alu = MAT('alu', '#d9dfe7', 1, 0.22);
  const dimSteel = MAT('dimsteel', '#5a6270', 0.9, 0.42);
  const black = MAT('black', '#1b1d22', 0.3, 0.5);
  const brass = MAT('brass', '#e0b040', 1, 0.3);
  const valveMat = MAT('valve', '#ffd400', 0.4, 0.3, { emissive: '#ffb300', emissiveIntensity: 0.6 });
  const reflMat = MAT('refl', '#ff2d2d', 0.2, 0.3, { emissive: '#ff1a1a', emissiveIntensity: 0.7 });
  const dotMat = MAT('dot', '#fff2a8', 0.2, 0.3, { emissive: '#ffe066', emissiveIntensity: 1.2 });
  const frameMat = new THREE.MeshStandardMaterial({ color: '#9fb3c8', metalness: 0.2, roughness: 0.4, transparent: true, opacity: 0.3, depthWrite: false });
  const magentaMat = new THREE.MeshStandardMaterial({ color: '#c14fb8', metalness: 0.6, roughness: 0.34, envMapIntensity: 0.9 });
  const magentaGlass = new THREE.MeshStandardMaterial({ color: MAGENTA, metalness: 0.2, roughness: 0.2, transparent: true, opacity: 0.45, depthWrite: false });
  const plateMat = new THREE.MeshStandardMaterial({ color: '#ffffff', metalness: 0.35, roughness: 0.42, envMapIntensity: 1.0 });
  const rollerMat = new THREE.MeshStandardMaterial({ color: '#dfe5ec', metalness: 0.9, roughness: 0.22, envMapIntensity: 1.1 });
  const masterMat = new THREE.MeshStandardMaterial({ color: COL_MASTER, metalness: 0.7, roughness: 0.3, emissive: '#ffb703', emissiveIntensity: 0.45, envMapIntensity: 1.1 });
  const arrowMat = new THREE.MeshStandardMaterial({ color: '#ffd9a8', emissive: '#ff8a2a', emissiveIntensity: 0.6, metalness: 0.1, roughness: 0.4 });
  // Wheel materials kept separate so they can be transparent
  const tyreMat = new THREE.MeshStandardMaterial({ color: '#1a1d23', metalness: 0, roughness: 0.85, transparent: true, opacity: 1, depthWrite: false });
  const rimMat = new THREE.MeshStandardMaterial({ color: '#d9dfe7', metalness: 1, roughness: 0.22, envMapIntensity: 0.9, transparent: true, opacity: 1, depthWrite: false });
  const spokeMat = new THREE.MeshStandardMaterial({ color: '#7a8494', metalness: 0.9, roughness: 0.42, transparent: true, opacity: 1, depthWrite: false });
  const hubMat = new THREE.MeshStandardMaterial({ color: '#d9dfe7', metalness: 1, roughness: 0.22, transparent: true, opacity: 1, depthWrite: false });
  const axisMat = new THREE.LineDashedMaterial({ color: '#8fa3b8', dashSize: 6, gapSize: 5, transparent: true, opacity: 0 });
  const guideMat = new THREE.LineDashedMaterial({ color: '#e6edf5', dashSize: 9, gapSize: 6, transparent: true, opacity: 0 });

  // Active disc: opaque, true disc color (cyan/amber) with slight glow.
  // Passive disc: neutral light metal, semi-transparent; the active disc behind stays visible.
  function setAccent(material, on, hex, base) {
    if (on) {
      material.color.set(hex);
      material.emissive.set(hex);
      material.emissiveIntensity = 0.35;
      material.transparent = false;
      material.opacity = 1;
      material.depthWrite = true;
    } else {
      material.color.set(base);
      material.emissive.set('#000000');
      material.emissiveIntensity = 0;
      material.transparent = true;
      material.opacity = 0.42;
      material.depthWrite = false;
    }
  }

  // ---------- geometry helpers ----------
  const UNIT_CYL = new THREE.CylinderGeometry(1, 1, 1, 10);
  const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1);
  const Y_AXIS = new THREE.Vector3(0, 1, 0);
  const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3();
  const _q = new THREE.Quaternion();
  const _m = new THREE.Matrix4();
  const _v = new THREE.Vector3();
  const ONE_V = new THREE.Vector3(1, 1, 1);
  const _dl = new THREE.Vector3(), _dl2 = new THREE.Vector3();

  function placeTube(mesh, a, b, r) {
    _d.subVectors(b, a);
    const L = _d.length() || 1e-3;
    mesh.position.set((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
    mesh.quaternion.setFromUnitVectors(Y_AXIS, _d.multiplyScalar(1 / L));
    mesh.scale.set(r, L, r);
  }
  function placeBox(mesh, cx, cy, cz, angZ, sx, sy, sz) {
    mesh.position.set(cx, cy, cz);
    mesh.rotation.set(0, 0, angZ);
    mesh.scale.set(sx, sy, sz);
  }
  function tubeMesh(mat) { return new THREE.Mesh(UNIT_CYL, mat); }
  function boxMesh(mat) { return new THREE.Mesh(UNIT_BOX, mat); }

  // Hole contour: open point sequence (reliable triangulation with earcut)
  function circlePath(cx, cy, r) {
    const n = Math.max(64, Math.round(r * 2));
    const pts = [];
    for (let k = 0; k < n; k++) {
      const a = -k * TAU / n;
      pts.push(new THREE.Vector2(cx + r * Math.cos(a), cy + r * Math.sin(a)));
    }
    return new THREE.Path(pts);
  }

  // Tooth profile: tooth gap (roller seat) centers at pitch radius, at angle j*2PI/N.
  // Protrusion: each tooth gap is a circle (SEAT_R); tooth outer diameter R+TIP_EXTRA.
  // Tips are rounded by circumferential averaging (no sharp tooth tip).
  function discGeometry(N, thick, bore, lightening, tipExtra = TIP_EXTRA) {
    const R = pr(N);
    const Rt = R + tipExtra;
    const M = Math.max(1440, N * 60);
    const cx = new Array(N), cy = new Array(N);
    for (let j = 0; j < N; j++) {
      const a = j * TAU / N;
      cx[j] = R * Math.cos(a); cy[j] = R * Math.sin(a);
    }
    let rs = new Array(M);
    for (let m = 0; m < M; m++) {
      const f = m * TAU / M;
      const ux = Math.cos(f), uy = Math.sin(f);
      let r = Rt;
      for (let j = 0; j < N; j++) {
        const bdot = ux * cx[j] + uy * cy[j];
        const cc = cx[j] * cx[j] + cy[j] * cy[j] - SEAT_R * SEAT_R;
        const disc = bdot * bdot - cc;
        if (disc >= 0) {
          const t = bdot - Math.sqrt(disc);
          if (t > 0 && t < r) r = t;
        }
      }
      rs[m] = r;
    }
    // Two passes, +-3 sample average: only tooth tips (samples near Rt) are rounded.
    // Tooth-gap samples (roller seat, SEAT_R circle) stay as they are; otherwise
    // averaging fills the seat outward and the roller would enter the disc.
    const seatHit = new Array(M);
    for (let m = 0; m < M; m++) seatHit[m] = rs[m] < Rt - 1e-9;
    for (let pass = 0; pass < 2; pass++) {
      const nx = new Array(M);
      for (let m = 0; m < M; m++) {
        if (seatHit[m]) { nx[m] = rs[m]; continue; }
        let s = 0;
        for (let k = -3; k <= 3; k++) s += rs[(m + k + M) % M];
        nx[m] = s / 7;
      }
      rs = nx;
    }
    const pts = [];
    for (let m = 0; m < M; m++) {
      const f = m * TAU / M;
      pts.push(new THREE.Vector2(Math.cos(f) * rs[m], Math.sin(f) * rs[m]));
    }
    const shape = new THREE.Shape(pts);
    const profile = { rs: rs, M: M, bore: bore, holes: [], half: thick / 2 };   // for measurement (test/last)
    if (bore > 0) shape.holes.push(circlePath(0, 0, bore));
    if (lightening) {
      const Rl = 0.5 * (bore + (R - SEAT_R));
      const hl = 0.1 * R;
      for (let j = 0; j < N; j++) {
        const a = (j + 0.5) * TAU / N;
        shape.holes.push(circlePath(Rl * Math.cos(a), Rl * Math.sin(a), hl));
        profile.holes.push({ x: Rl * Math.cos(a), y: Rl * Math.sin(a), r: hl });
      }
    }
    const geo = new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: false, curveSegments: 1 });
    geo.translate(0, 0, -thick / 2);
    geo.userData.profile = profile;
    return geo;
  }

  function annulusGeometry(N, thick, holeR) {
    return discGeometry(N, thick, holeR, false);
  }

  // Ring sector (XY, centered at origin), z thickness thick; for the front derailleur cage.
  function annularSector(R1, R2, a0, a1, thick) {
    const s = new THREE.Shape();
    const n = 48;
    s.moveTo(R2 * Math.cos(a0), R2 * Math.sin(a0));
    for (let i = 1; i <= n; i++) {
      const a = a0 + (a1 - a0) * i / n;
      s.lineTo(R2 * Math.cos(a), R2 * Math.sin(a));
    }
    for (let i = n; i >= 0; i--) {
      const a = a0 + (a1 - a0) * i / n;
      s.lineTo(R1 * Math.cos(a), R1 * Math.sin(a));
    }
    const g = new THREE.ExtrudeGeometry(s, { depth: thick, bevelEnabled: false, curveSegments: 1 });
    g.translate(0, 0, -thick / 2);
    g.userData.sector = { R1: R1, R2: R2, a0: a0, a1: a1, half: thick / 2 };
    return g;
  }

  // Chain plate: figure-8 (two pin holes), in XY plane, Z thickness
  function plateGeometry() {
    const h = PITCH / 2;
    const s = new THREE.Shape();
    s.moveTo(-h, 3.6);
    s.quadraticCurveTo(0, 0, h, 3.6);
    s.absarc(h, 0, 3.6, Math.PI / 2, -Math.PI / 2, true);
    s.quadraticCurveTo(0, 0, -h, -3.6);
    s.absarc(-h, 0, 3.6, -Math.PI / 2, Math.PI / 2, true);
    const g = new THREE.ExtrudeGeometry(s, { depth: 0.5, bevelEnabled: false, curveSegments: 10 });
    g.translate(0, 0, -0.25);
    g.userData.outline = s.getPoints(12);
    return g;
  }

  // ---------- sprocket & wheel meshes ----------
  const root = new THREE.Group();
  scene.add(root);

  // Rear cassette: bare metal, alternating cog tones; active disc cyan
  const cogMats = [], cogMeshes = [], cogDots = [];
  CASSETTE.forEach((N, i) => {
    const mt = new THREE.MeshStandardMaterial({ color: COG_BASE[i % 2], metalness: 0.95, roughness: 0.3, envMapIntensity: 1.0 });
    cogMats.push(mt);
    const mesh = new THREE.Mesh(discGeometry(N, 1.8, 8, N >= 19), mt);
    scene.add(mesh);
    cogMeshes.push(mesh);
    // Fixed marker on the tooth: at tooth-center angle, follows wheel rotation
    const g = new THREE.Group();
    const dot = new THREE.Mesh(new THREE.SphereGeometry(1.5, 12, 10), dotMat);
    const rr = pr(N) + TIP_EXTRA - 1.2;
    const ang = Math.PI / N;
    dot.position.set(rr * Math.cos(ang), rr * Math.sin(ang), 0.2);
    g.add(dot);
    g.visible = false;
    scene.add(g);
    cogDots.push(g);
  });

  // Front chainrings
  const ringMeshes = [], ringSpiders = [], ringDots = [], ringMats = [];
  FRONT.forEach((N, j) => {
    const R = pr(N);
    const holeR = R * 0.46;
    const ringMat = new THREE.MeshStandardMaterial({ color: RING_BASE, metalness: 0.95, roughness: 0.3, envMapIntensity: 1.0 });
    ringMats.push(ringMat);
    const mesh = new THREE.Mesh(annulusGeometry(N, 1.8, holeR), ringMat);
    scene.add(mesh);
    ringMeshes.push(mesh);

    const sp = new THREE.Group();
    const armMat = dimSteel;
    for (let k = 0; k < 4; k++) {
      const arm = boxMesh(armMat);
      const ang = k * Math.PI / 2 + Math.PI / 4;
      const len = holeR - 22 + 6;
      arm.position.set(Math.cos(ang) * (22 + len / 2), Math.sin(ang) * (22 + len / 2), 0);
      arm.rotation.set(0, 0, ang);
      arm.scale.set(len, 9, 3.4);
      sp.add(arm);
      const bolt = new THREE.Mesh(UNIT_CYL, alu);
      bolt.position.set(Math.cos(ang) * (holeR - 6), Math.sin(ang) * (holeR - 6), 2.2);
      bolt.rotation.set(Math.PI / 2, 0, 0);
      bolt.scale.set(2.2, 1.6, 2.2);
      sp.add(bolt);
    }
    const hub = new THREE.Mesh(UNIT_CYL, brass);
    hub.rotation.set(Math.PI / 2, 0, 0);
    hub.scale.set(20, 3.4, 20);
    sp.add(hub);
    scene.add(sp);
    ringSpiders.push(sp);

    const g = new THREE.Group();
    const dot = new THREE.Mesh(new THREE.SphereGeometry(2.2, 12, 10), dotMat);
    const rr = R + TIP_EXTRA - 1.0;
    const ang = Math.PI / N;
    dot.position.set(rr * Math.cos(ang), rr * Math.sin(ang), 0.4);
    g.add(dot);
    g.visible = false;
    scene.add(g);
    ringDots.push(g);
  });

  // Crank arms + pedals (drive side = +z; left arm = -z)
  const crankR = new THREE.Group();
  const crankL = new THREE.Group();
  const pedalR = new THREE.Group();
  const pedalL = new THREE.Group();
  [crankR, crankL].forEach((cg, idx) => {
    scene.add(cg);
    const arm = boxMesh(alu);
    arm.position.set(88, 0, 0);
    arm.scale.set(176, 14, 16);
    cg.add(arm);
    const cap = new THREE.Mesh(UNIT_CYL, dimSteel);
    cap.rotation.set(Math.PI / 2, 0, 0);
    cap.scale.set(14, 7, 14);
    cg.add(cap);
    const pedal = idx === 0 ? pedalR : pedalL;
    pedal.position.set(176, 0, 0);
    cg.add(pedal);
    const plat = boxMesh(black);
    plat.position.set(0, -4, 0);
    plat.scale.set(96, 6, 40);
    pedal.add(plat);
    const spin = new THREE.Mesh(UNIT_CYL, steel);
    spin.rotation.set(0, 0, Math.PI / 2);
    spin.scale.set(4, 36, 4);
    pedal.add(spin);
  });
  const bbAxle = new THREE.Mesh(UNIT_CYL, steel);
  scene.add(bbAxle);
  const bbShell = new THREE.Mesh(UNIT_CYL, dimSteel);
  scene.add(bbShell);
  const rearAxle = new THREE.Mesh(UNIT_CYL, steel);
  scene.add(rearAxle);

  // Wheel (can become transparent)
  const wheelG = new THREE.Group();
  scene.add(wheelG);
  const tyre = new THREE.Mesh(new THREE.TorusGeometry(WHEEL_R - 16, 16, 20, 200), tyreMat);
  wheelG.add(tyre);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(WHEEL_R - 36, 4.5, 12, 200), rimMat);
  wheelG.add(rim);
  const hubBody = new THREE.Mesh(UNIT_CYL, hubMat);
  hubBody.rotation.set(Math.PI / 2, 0, 0);
  hubBody.scale.set(14, 34, 14);
  hubBody.position.set(0, 0, 4);
  wheelG.add(hubBody);
  const spokeMeshes = [];
  for (let k = 0; k < 24; k++) {
    const sm = tubeMesh(spokeMat);
    wheelG.add(sm);
    spokeMeshes.push(sm);
  }
  const valve = new THREE.Mesh(UNIT_CYL, valveMat);
  wheelG.add(valve);
  const refl = new THREE.Mesh(new THREE.SphereGeometry(6, 14, 10), reflMat);
  refl.position.set(-(WHEEL_R - 36), 0, 0);
  refl.scale.set(1, 1, 0.6);
  wheelG.add(refl);
  let wheelOp = 1;

  // Cassette lockring (rotates with the wheel)
  const lockG = new THREE.Group();
  scene.add(lockG);
  const lockring = new THREE.Mesh(new THREE.CylinderGeometry(20, 20, 3, 36), brass);
  lockring.rotation.set(Math.PI / 2, 0, 0);
  lockG.add(lockring);

  // ---------- chain ----------
  let chainN = 0;
  let chainGroup = null;
  let rollers = null, pinsM = null, plates = null, arrows = null, masterP = [], masterRoller = null, masterPin = null;
  const figureGeo = plateGeometry();
  const rollerGeo = new THREE.CylinderGeometry(3.875, 3.875, 1.3, 22); rollerGeo.rotateX(Math.PI / 2);
  const pinGeo = new THREE.CylinderGeometry(1.4, 1.4, 5.6, 10); pinGeo.rotateX(Math.PI / 2);
  const arrowGeo = new THREE.ConeGeometry(1.5, 4.5, 8);
  const TMP_M = new THREE.Matrix4();
  const TMP_X = new THREE.Vector3(), TMP_Y = new THREE.Vector3(), TMP_Z = new THREE.Vector3();
  const TMP_P = new THREE.Vector3(), TMP_MID = new THREE.Vector3();
  const ZERO_M = new THREE.Matrix4().makeScale(0, 0, 0);

  function ensureChain(n) {
    if (n === chainN && rollers) return;
    if (chainGroup) scene.remove(chainGroup);
    chainGroup = new THREE.Group();
    scene.add(chainGroup);
    chainN = n;
    rollers = new THREE.InstancedMesh(rollerGeo, rollerMat, n);
    pinsM = new THREE.InstancedMesh(pinGeo, steel, n);
    plates = new THREE.InstancedMesh(figureGeo, plateMat, 2 * n);
    arrows = new THREE.InstancedMesh(arrowGeo, arrowMat, n);
    [rollers, pinsM, plates, arrows].forEach((im) => { im.frustumCulled = false; chainGroup.add(im); });
    masterP = [0, 1].map(() => {
      const m = new THREE.Mesh(figureGeo, masterMat);
      m.frustumCulled = false;
      chainGroup.add(m);
      return m;
    });
    masterRoller = new THREE.Mesh(rollerGeo, masterMat);
    chainGroup.add(masterRoller);
    masterPin = new THREE.Mesh(pinGeo, masterMat);
    chainGroup.add(masterPin);
    const init = new THREE.Color('#ffffff');
    for (let i = 0; i < 2 * n; i++) plates.setColorAt(i, init);
    for (let i = 0; i < n; i++) { arrows.setMatrixAt(i, ZERO_M); }
    arrows.instanceMatrix.needsUpdate = true;
    arrows.count = n;
  }

  // ---------- rear derailleur ----------
  const derG = new THREE.Group();
  scene.add(derG);
  const hanger = boxMesh(black);
  derG.add(hanger);
  const armA = tubeMesh(dimSteel), armB = tubeMesh(dimSteel);
  derG.add(armA, armB);
  const knuckle = tubeMesh(alu);
  derG.add(knuckle);
  // Cage plates semi-transparent: pulley visibility is preserved
  const plateIn = boxMesh(magentaGlass);
  const plateOut = boxMesh(magentaGlass);
  derG.add(plateIn, plateOut);
  // Pulleys: toothed-edge (rounded-tip) jockey pulleys
  const pulleyGeo = discGeometry(PULLEY_T, 1.9, 4, false, 2.0);   // jockey: tooth tip Rp+2.0 (few pulley teeth, short tips)
  const pulleyMat = MAT('pulley', '#b9c2cd', 1, 0.3);
  const guideP = new THREE.Mesh(pulleyGeo, pulleyMat);
  const tensP = new THREE.Mesh(pulleyGeo, pulleyMat);
  derG.add(guideP, tensP);
  const boltG = tubeMesh(alu), boltT = tubeMesh(alu), boltK = tubeMesh(alu);
  derG.add(boltG, boltT, boltK);
  const cable = tubeMesh(new THREE.MeshStandardMaterial({ color: '#cfd6df', transparent: true, opacity: 0.35, depthWrite: false }));
  derG.add(cable);

  // ---------- front derailleur: two-plate cage ----------
  const RBIG = pr(FRONT[0]);
  const FC_A0 = 0.26, FC_A1 = 1.48;           // cage angle (rad): front-upper region
  // Cage: two thin dark metal plates (z = +-FC_HZ) with clearance for the chain and tooth edge;
  // small magenta bridges join the plates only at the upper-front (A1) and tail (A0) ends.
  const FC_R1 = RBIG + 5, FC_R2 = RBIG + 14;   // thin curved radial band
  const FC_HZ = 4.4;                           // plate centers at z=+-4.4 (plate 1.0 thick; outer chain plate +-2.8)
  const FC_RM = (FC_R1 + FC_R2) / 2;
  const FC_BR = 0.16;                          // bridge angular width (rad)
  const cageMat = MAT('cage', '#3b414d', 0.85, 0.36);
  const SEAT_DIR = new THREE.Vector2(-60, 500).normalize();   // seat tube direction (from BB)
  const frontG = new THREE.Group();   // center: (BB, zc), xy scaled (tooth size)
  scene.add(frontG);
  const fcIn = new THREE.Mesh(annularSector(FC_R1, FC_R2, FC_A0, FC_A1, 1.0), cageMat);
  fcIn.position.z = -FC_HZ;
  const fcOut = new THREE.Mesh(annularSector(FC_R1, FC_R2, FC_A0, FC_A1, 1.0), cageMat);
  fcOut.position.z = FC_HZ;
  const fcBrTop = new THREE.Mesh(annularSector(FC_R2 - 5, FC_R2, FC_A1 - FC_BR, FC_A1, 2 * FC_HZ), magentaMat);
  const fcBrTail = new THREE.Mesh(annularSector(FC_R2 - 5, FC_R2, FC_A0, FC_A0 + FC_BR, 2 * FC_HZ), magentaMat);
  frontG.add(fcIn, fcOut, fcBrTop, fcBrTail);
  // Pivot and clamp: parallelogram arms
  const fcPivA = tubeMesh(dimSteel), fcPivB = tubeMesh(dimSteel);
  const fcClamp = boxMesh(black);
  const fcBolt = tubeMesh(alu);
  scene.add(fcPivA, fcPivB, fcClamp, fcBolt);

  // ---------- frame (ghost) ----------
  const frameG = new THREE.Group();
  scene.add(frameG);
  const frameTubes = [];
  const FRAME_SEG = [
    [[0, 0, 14], [BB_X, BB_Y, 8], 9],
    [[0, 0, -14], [345, 400, -4], 7],
    [[BB_X, BB_Y, 0], [345, 432, 0], 12],
    [[345, 432, 0], [540, 400, 0], 10],
    [[540, 400, 0], [520, 330, 0], 11],
    [[520, 330, 0], [BB_X, BB_Y, 0], 13],
  ];
  FRAME_SEG.forEach((seg) => {
    const m = tubeMesh(frameMat);
    frameG.add(m);
    frameTubes.push({ mesh: m, a: new THREE.Vector3(...seg[0]), b: new THREE.Vector3(...seg[1]), r: seg[2] });
  });
  const bbShellFrame = new THREE.Mesh(UNIT_CYL, frameMat);
  frameG.add(bbShellFrame);

  // ---------- axis lines (exploded) ----------
  const axisG = new THREE.Group();
  scene.add(axisG);
  const axisLines = [0, 1].map((k) => {
    const x = k === 0 ? 0 : BB_X, y = k === 0 ? 0 : BB_Y;
    const geo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(x, y, -80), new THREE.Vector3(x, y, 200)]);
    const ln = new THREE.Line(geo, axisMat);
    ln.computeLineDistances();
    axisG.add(ln);
    return ln;
  });

  // ---------- top view: chain plane guides (dashed) ----------
  // Two fixed-length lines; only z position changes (no recompute per frame).
  const planeG = new THREE.Group();
  scene.add(planeG);
  // Thick dashed bands (along x). Parts sit at fixed x inside the group; group position is set every frame.
  const DASH_L = 10, DASH_GAP = 6, DASH_W = 4.2, DASH_H = 2.2;
  const dashGeo = new THREE.BoxGeometry(DASH_L, DASH_H, DASH_W);
  const cogDashMat = new THREE.MeshBasicMaterial({ color: CYAN, transparent: true, opacity: 1, depthWrite: false });
  const ringDashMat = new THREE.MeshBasicMaterial({ color: AMBER, transparent: true, opacity: 1, depthWrite: false });
  function planeDashes(mat, halfLen) {
    const grp = new THREE.Group();
    const step = DASH_L + DASH_GAP;
    const n = Math.floor((2 * halfLen) / step);
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(dashGeo, mat);
      m.position.x = -halfLen + i * step + DASH_L / 2;
      grp.add(m);
    }
    planeG.add(grp);
    return grp;
  }
  const cogPlaneLine = planeDashes(cogDashMat, 70);
  const ringPlaneLine = planeDashes(ringDashMat, 110);

  // ---------- ground ----------
  function canvasTex(w, h, draw) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    draw(c.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  }
  const GROUND_TILE = 240;
  // Ground: calm, low contrast; faint lines show motion
  const groundTex = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#171b23'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#1b2029'; g.fillRect(0, 0, w / 2, h);
    g.fillStyle = 'rgba(255,255,255,0.035)'; g.fillRect(0, h * 0.5 - 1, w, 2);
    g.fillStyle = 'rgba(255,255,255,0.03)'; g.fillRect(w * 0.5 - 1, 0, 2, h);
    g.fillStyle = 'rgba(255,255,255,0.025)';
    for (let y = 0; y < h; y += 32) g.fillRect(0, y, w, 1);
  });
  groundTex.wrapS = THREE.RepeatWrapping;
  groundTex.wrapT = THREE.RepeatWrapping;
  groundTex.repeat.set(3000 / GROUND_TILE, 1);
  const groundMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(3000, 900),
    new THREE.MeshStandardMaterial({ map: groundTex, roughness: 0.95, metalness: 0 })
  );
  groundMesh.rotation.x = -Math.PI / 2;
  groundMesh.position.set(0, -WHEEL_R - 0.6, 0);
  scene.add(groundMesh);
  const shadowTex = canvasTex(128, 128, (g, w, h) => {
    const gr = g.createRadialGradient(w / 2, h / 2, 2, w / 2, h / 2, w / 2);
    gr.addColorStop(0, 'rgba(0,0,0,0.6)');
    gr.addColorStop(0.6, 'rgba(0,0,0,0.25)');
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
  });
  const shadowMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(330, 130),
    new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false })
  );
  shadowMesh.rotation.x = -Math.PI / 2;
  shadowMesh.position.set(0, -WHEEL_R - 0.3, 0);
  scene.add(shadowMesh);
  let groundDist = 0;

  // ---------- label overlay ----------
  const layer = document.createElement('div');
  layer.className = 'lbl-layer';
  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('class', 'lbl-svg');
  layer.appendChild(svg);
  container.appendChild(layer);

  // Label list in priority order (on narrow screens only the first 4 are shown).
  // Keys match anch[].
  const LABELS = [
    { id: 'front', title: 'Chainrings (50/34)', desc: 'Turns with the crank; the engaged ring is active.', accent: AMBER, views: ['genel', 'yan', 'ust', 'aynakol'], count: 'front' },
    { id: 'chain', title: 'Chain', desc: 'Orange: pull run, carries power. Arrows show motion.', accent: '#ff8a2a', views: ['genel', 'yan', 'ust', 'aynakol', 'kaset', 'aktarici'] },
    { id: 'cassette', title: 'Cassette (11–28)', desc: 'Turns with the wheel; the active cog is cyan.', accent: CYAN, views: ['genel', 'yan', 'kaset', 'aktarici'], count: 'rear' },
    { id: 'rear', title: 'Rear derailleur', desc: 'Carries the chain between the cassette cogs.', accent: MAGENTA, views: ['genel', 'yan', 'kaset', 'aktarici'] },
    { id: 'crank', title: 'Crankset', desc: 'Crank arm and bottom bracket (BB). The pedal always stays level.', accent: '#e5e7eb', views: ['aynakol', 'yan'] },
    { id: 'guide', title: 'Guide pulley', desc: 'Guides the chain toward the cassette.', accent: MAGENTA, views: ['yan', 'kaset', 'aktarici'] },
    { id: 'tension', title: 'Tension pulley', desc: 'Keeps the chain taut with a spring.', accent: MAGENTA, views: ['yan', 'kaset', 'aktarici'] },
    { id: 'frontder', title: 'Front derailleur', desc: 'Shifts the chain between the chainrings.', accent: MAGENTA, views: ['ust', 'aynakol'] },
    { id: 'wheel', title: 'Rear wheel', desc: 'Valve and red reflector make counting revolutions easier.', accent: '#9aa3ad', views: ['genel', 'yan', 'ust'] },
  ];
  const labelEls = {};
  LABELS.forEach((L) => {
    const el = document.createElement('div');
    el.className = 'lbl-tag';
    el.style.borderLeftColor = L.accent;
    const t = document.createElement('div'); t.className = 'lbl-t'; t.textContent = L.title;
    const d = document.createElement('div'); d.className = 'lbl-d'; d.textContent = L.desc;
    el.appendChild(t); el.appendChild(d);
    let cnt = null;
    if (L.count) { cnt = document.createElement('div'); cnt.className = 'lbl-a'; el.appendChild(cnt); }
    layer.appendChild(el);
    const ln = document.createElementNS(svgNS, 'line');
    ln.setAttribute('stroke', L.accent);
    ln.setAttribute('stroke-width', '1.2');
    ln.setAttribute('stroke-opacity', '0.85');
    svg.appendChild(ln);
    const dotc = document.createElementNS(svgNS, 'circle');
    dotc.setAttribute('r', '3');
    dotc.setAttribute('fill', L.accent);
    svg.appendChild(dotc);
    labelEls[L.id] = { el, ln, dotc, cnt, cntText: '', def: L };
  });

  // Top view: in-scene chainline label (angle and cross warning); text is written only when it changes.
  const chainlineEl = document.createElement('div');
  chainlineEl.className = 'lbl-tag lbl-chain';
  chainlineEl.style.borderLeftColor = CYAN;
  chainlineEl.style.display = 'none';
  const chainlineT = document.createElement('div'); chainlineT.className = 'lbl-t';
  const chainlineW = document.createElement('div'); chainlineW.className = 'lbl-d';
  chainlineW.style.color = '#ffb4a8'; chainlineW.style.opacity = '1';
  chainlineEl.appendChild(chainlineT); chainlineEl.appendChild(chainlineW);
  layer.appendChild(chainlineEl);
  let chainlineKey = '';

  // ---------- state & options ----------
  const opts = { labels: true, frame: true, ground: true, chainColor: true };
  const insets = { left: 0, right: 0, top: 0, bottom: 0 };
  let cssW = 800, cssH = 600;
  let lastS = null;

  // ---------- camera presets ----------
  // Drag box (mm): rear axle -> BB and front rings, rear derailleur, guide; roughly 595 x 250 x 130.
  const DT_BOX = [-70, -185, -40, 530, 70, 90];
  function boxCorners(b) {
    const out = [];
    for (let i = 0; i < 8; i++) {
      out.push(new THREE.Vector3(i & 1 ? b[3] : b[0], i & 2 ? b[4] : b[1], i & 4 ? b[5] : b[2]));
    }
    return out;
  }
  const DT_CENTER = new THREE.Vector3((DT_BOX[0] + DT_BOX[3]) / 2, (DT_BOX[1] + DT_BOX[4]) / 2, (DT_BOX[2] + DT_BOX[5]) / 2);
  const PRESETS = {
    // genel: 3/4 view; drag box fills ~80% of the free area
    // dirP: oblique 3/4 view from higher up, used on portrait (phone) screens
    genel: { dir: [0.28, 0.30, 1], dirP: [0.34, 0.72, 0.9], box: DT_BOX, fill: 0.8, wheel: 0.42 },
    // yan: full side view (camera on +z axis)
    yan: { dir: [0, 0.01, 1], box: DT_BOX, fill: 0.82, wheel: 0.5 },
    // ust: chain alignment (camera above); ground and wheel fade
    ust: { dir: [0, 1, 0.035], box: DT_BOX, fill: 0.86, wheel: 0.08 },
    aynakol: { dir: [0.5, 0.35, 1], target: [BB_X, BB_Y, 40], ext: [430, 340], wheel: 0.12 },
    kaset: { dir: [0.3, 0.22, 1], target: [40, 0, 40], ext: [320, 280], wheel: 0.12 },
    aktarici: { dir: [-0.3, 0.22, 1], target: null, ext: [260, 230], wheel: 0.12 },
  };
  const AKT_DIR = new THREE.Vector3(PRESETS.aktarici.dir[0], PRESETS.aktarici.dir[1], PRESETS.aktarici.dir[2]).normalize();
  const DT_CORNERS = boxCorners(DT_BOX);
  let current = 'genel';
  let trans = null;

  function applyOffsetTo(cam) {
    const fw = cssW - insets.left - insets.right;
    const fh = cssH - insets.top - insets.bottom;
    const zero = !insets.left && !insets.right && !insets.top && !insets.bottom;
    if (zero || fw < 40 || fh < 40) { cam.clearViewOffset(); return; }
    const cx = insets.left + fw / 2, cy = insets.top + fh / 2;
    cam.setViewOffset(cssW, cssH, cssW / 2 - cx, cssH / 2 - cy, cssW, cssH);
  }

  // Box fit: the box's 8 corners, the shortest distance that keeps them within the 'fill' share of the free area.
  function fitsAt(corners, center, dir, d, fx, fy) {
    fitCam.aspect = camera.aspect;
    fitCam.fov = camera.fov;
    fitCam.position.copy(center).addScaledVector(dir, d);
    fitCam.lookAt(center);
    fitCam.updateMatrixWorld();
    fitCam.updateProjectionMatrix();
    applyOffsetTo(fitCam);
    fitCam.updateProjectionMatrix();
    for (let i = 0; i < corners.length; i++) {
      _v.copy(corners[i]).applyMatrix4(fitCam.matrixWorldInverse).applyMatrix4(fitCam.projectionMatrix);
      if (_v.z < -1 || _v.z > 1) return false;
      if (Math.abs(_v.x) > fx || Math.abs(_v.y) > fy) return false;
    }
    return true;
  }
  function fitBoxDist(box, dir, fill) {
    const fw = Math.max(60, cssW - insets.left - insets.right);
    const fh = Math.max(60, cssH - insets.top - insets.bottom);
    // Free area, centered in full-canvas NDC: half-width fw/cssW, half-height fh/cssH
    const fx = fill * fw / cssW, fy = fill * fh / cssH;
    const corners = boxCorners(box);
    const center = new THREE.Vector3((box[0] + box[3]) / 2, (box[1] + box[4]) / 2, (box[2] + box[5]) / 2);
    const dn = new THREE.Vector3(dir[0], dir[1], dir[2]).normalize();
    let lo = 150, hi = 60000;
    for (let i = 0; i < 40; i++) {
      const mid = Math.sqrt(lo * hi);
      if (fitsAt(corners, center, dn, mid, fx, fy)) hi = mid; else lo = mid;
    }
    return hi;
  }
  function fitExtDist(ext) {
    const H = Math.max(50, cssH);
    const fw = Math.max(60, cssW - insets.left - insets.right);
    const fh = Math.max(60, cssH - insets.top - insets.bottom);
    const t = Math.tan(camera.fov * Math.PI / 360);
    const dW = ext[0] * H / (2 * t * fw * 0.92);
    const dH = ext[1] * H / (2 * t * fh * 0.9);
    return Math.max(dW, dH, 120);
  }
  // On a portrait screen (height > 1.1 x width) dirP is used when present.
  function dirFor(name) {
    const p = PRESETS[name];
    return p.dirP && cssH > cssW * 1.1 ? p.dirP : p.dir;
  }
  function presetDist(name) {
    const p = PRESETS[name];
    if (p.box) return fitBoxDist(p.box, dirFor(name), p.fill);
    return fitExtDist(p.ext);
  }
  function presetTarget(name) {
    const p = PRESETS[name];
    if (p.box) return DT_CENTER.clone();
    if (p.target) return new THREE.Vector3(p.target[0], p.target[1], p.target[2]);
    const g = lastS && lastS.derailleur && lastS.derailleur.guide;
    return g ? new THREE.Vector3(g.x, g.y, g.z) : new THREE.Vector3(0, 0, 0);
  }
  function goalFor(name) {
    const p = PRESETS[name];
    const tgt = presetTarget(name);
    const dd = dirFor(name);
    const dir = new THREE.Vector3(dd[0], dd[1], dd[2]).normalize();
    const pos = tgt.clone().addScaledVector(dir, presetDist(name));
    return { tgt, pos };
  }
  function applyViewOffset() { applyOffsetTo(camera); }
  function refit() {
    if (trans) return;
    const p = PRESETS[current];
    if (!p) return;
    const tgt = controls.target.clone();
    const dir = camera.position.clone().sub(tgt);
    if (dir.lengthSq() < 1e-6) { const dd = dirFor(current); dir.set(dd[0], dd[1], dd[2]); }
    dir.normalize();
    camera.position.copy(tgt).addScaledVector(dir, presetDist(current));
  }

  // ---------- public: resize / insets / options / camera ----------
  function resize() {
    cssW = Math.max(2, container.clientWidth || 2);
    cssH = Math.max(2, container.clientHeight || 2);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(cssW, cssH, false);
    camera.aspect = cssW / cssH;
    applyViewOffset();
    camera.updateProjectionMatrix();
    measureDirty = true;
    svg.setAttribute('viewBox', '0 0 ' + cssW + ' ' + cssH);
    svg.setAttribute('width', cssW);
    svg.setAttribute('height', cssH);
    refit();
  }
  function setViewInsets(o) {
    insets.left = Math.max(0, num(o && o.left, 0));
    insets.right = Math.max(0, num(o && o.right, 0));
    insets.top = Math.max(0, num(o && o.top, 0));
    insets.bottom = Math.max(0, num(o && o.bottom, 0));
    applyViewOffset();
    camera.updateProjectionMatrix();
    refit();
  }
  function setOption(name, on) {
    if (name in opts) opts[name] = !!on;
    if (name === 'labels') layer.style.display = on ? '' : 'none';
    if (name === 'frame') frameG.visible = !!on;
    if (name === 'ground') { groundMesh.visible = !!on; shadowMesh.visible = !!on; }
  }
  function setCamera(name, instant) {
    if (!PRESETS[name]) return;
    current = name;
    const g = goalFor(name);
    if (instant || !lastS) {
      controls.target.copy(g.tgt);
      camera.position.copy(g.pos);
      trans = null;
    } else {
      trans = { t: 0, p0: camera.position.clone(), t0: controls.target.clone(), p1: g.pos, t1: g.tgt };
    }
  }
  // Debugging: places the camera at the given position (mm) immediately; labels are hidden.
  function debugView(pos, target) {
    current = 'debug';
    trans = null;
    controls.target.set(target[0], target[1], target[2]);
    camera.position.set(pos[0], pos[1], pos[2]);
    controls.update();
  }

  // ---------- drivetrain update ----------
  function rotOf(arr, i) { return arr && typeof arr[i] === 'number' ? arr[i] : 0; }

  function updateDrivetrain(state, e, cogZ, ringZ, crankZ, crankZL) {
    const rot = state.rot || {};
    const ri = state.ri | 0, fi = state.fi | 0;

    // Cassette: rot.cogs[i] applied directly; active disc cyan
    for (let i = 0; i < CASSETTE.length; i++) {
      const z = num(cogZ[i], DEF_COG_Z[i]) + e * (i - ri) * 3.5;
      cogMeshes[i].position.set(0, 0, z);
      cogMeshes[i].rotation.set(0, 0, rotOf(rot.cogs, i));
      setAccent(cogMats[i], i === ri, CYAN, COG_BASE[i % 2]);
      const g = cogDots[i];
      g.visible = i === ri;
      g.position.set(0, 0, z + 1.4);
      g.rotation.set(0, 0, rot.wheel || 0);
    }
    // Front chainrings
    const ringZE = [];
    for (let j = 0; j < FRONT.length; j++) {
      const z = num(ringZ[j], DEF_RING_Z[j]) + e * (j - fi) * 9.0;
      ringZE.push(z);
      ringMeshes[j].position.set(BB_X, BB_Y, z);
      ringMeshes[j].rotation.set(0, 0, rotOf(rot.chainrings, j));
      ringSpiders[j].position.set(BB_X, BB_Y, z + 0.9 + 0.8);
      ringSpiders[j].rotation.set(0, 0, rot.crank || 0);
      setAccent(ringMats[j], j === fi, AMBER, RING_BASE);
      const g = ringDots[j];
      g.visible = j === fi;
      g.position.set(BB_X, BB_Y, z + 1.4);
      g.rotation.set(0, 0, rot.crank || 0);
    }
    // Crank arms (drive arm + left arm; pedals level)
    crankR.position.set(BB_X, BB_Y, crankZ);
    crankR.rotation.set(0, 0, rot.crank || 0);
    crankL.position.set(BB_X, BB_Y, crankZL);
    crankL.rotation.set(0, 0, (rot.crank || 0) + Math.PI);
    pedalR.rotation.set(0, 0, -(rot.crank || 0));
    pedalL.rotation.set(0, 0, -((rot.crank || 0) + Math.PI));
    bbAxle.position.set(BB_X, BB_Y, (crankZ + crankZL) / 2);
    bbAxle.rotation.set(Math.PI / 2, 0, 0);
    bbAxle.scale.set(9, crankZ - crankZL + 40, 9);
    bbShell.position.set(BB_X, BB_Y, 0);
    bbShell.rotation.set(Math.PI / 2, 0, 0);
    bbShell.scale.set(17, 40, 17);
    rearAxle.position.set(0, 0, 30);
    rearAxle.rotation.set(Math.PI / 2, 0, 0);
    rearAxle.scale.set(5, 80, 5);
    return ringZE;
  }

  // No allocation per frame: temporary vectors come from a fixed pool (reset per call).
  const VP = []; for (let i = 0; i < 64; i++) VP.push(new THREE.Vector3());
  let vpi = 0;
  function vpReset() { vpi = 0; }
  function vp(x = 0, y = 0, z = 0) { const v = VP[vpi]; vpi = (vpi + 1) & 63; return v.set(x, y, z); }

  function updateWheel(state, wheelZ, cogZ0, e, ri) {
    vpReset();
    const rot = state.rot || {};
    wheelG.position.set(0, 0, wheelZ);
    wheelG.rotation.set(0, 0, rot.wheel || 0);
    lockG.rotation.set(0, 0, rot.wheel || 0);
    lockG.position.set(0, 0, num(cogZ0, DEF_COG_Z[0]) + 2.2 + e * (0 - ri) * 2.0);
    // Wheel transparency (per view; the 4 material opacities update each frame)
    tyreMat.opacity = wheelOp; rimMat.opacity = wheelOp; spokeMat.opacity = wheelOp; hubMat.opacity = wheelOp;
    // Spokes: hub (r=22) -> rim (WHEEL_R-36), crossed
    const rimR = WHEEL_R - 36;
    for (let k = 0; k < 24; k++) {
      const th = k * TAU / 24;
      const hub = vp(Math.cos(th) * 22, Math.sin(th) * 22, 4);
      const rimP = vp(Math.cos(th + 0.42) * rimR, Math.sin(th + 0.42) * rimR, 0);
      placeTube(spokeMeshes[k], hub, rimP, 0.45);
    }
    // Valve (+x direction) and reflector (-x)
    placeTube(valve, vp(rimR - 2, 0, 0), vp(rimR + 20, 0, 0), 2.1);
    refl.position.set(-(rimR + 2), 0, 0);
  }

  // Actual z of the nearest chain pin at the front (-> cage z position)
  // Cage: 2 plates relative to the chain pin; includes clearance from the outer chain plate, cross-chain and slip.
  function chainZNear(pins, x, y, fallback) {
    let best = Infinity, z = fallback;
    for (let k = 0; k < pins.length; k++) {
      const p = pins[k];
      const dx = p.x - x, dy = p.y - y;
      const d2 = dx * dx + dy * dy;
      if (d2 < best) { best = d2; z = p.z; }
    }
    return z;
  }

  let lastFrontPos = new THREE.Vector3(BB_X, BB_Y + 100, 40);
  function updateFrontDerailleur(state, ringZE) {
    vpReset();
    const fi = state.fi | 0;
    const ring = state.circles && state.circles.ring;
    const Rf = ring && ring.R > 0 ? ring.R : pr(FRONT[fi]);
    const s = clampR(Rf / RBIG, 0.6, 1.2);
    const midA = (FC_A0 + FC_A1) / 2;
    const pinX = BB_X + Math.cos(midA) * (Rf + 10), pinY = BB_Y + Math.sin(midA) * (Rf + 10);
    const zc = chainZNear(state.pins || [], pinX, pinY, num(ringZE[fi], DEF_RING_Z[fi]));
    frontG.position.set(BB_X, BB_Y, zc);
    frontG.scale.set(s, s, 1);
    // Clamp: on the seat tube (up from BB)
    const ux = SEAT_DIR.x, uy = SEAT_DIR.y;
    const c1 = vp(BB_X + ux * 125, BB_Y + uy * 125, 0);
    const c2 = vp(BB_X + ux * 105, BB_Y + uy * 105, 0);
    placeBox(fcClamp, (c1.x + c2.x) / 2, (c1.y + c2.y) / 2, 0, Math.atan2(uy, ux), 30, 10, 12);
    // Parallelogram: two arms from clamp to cage end pivots
    const p1 = vp(BB_X + Math.cos(FC_A1) * FC_RM * s, BB_Y + Math.sin(FC_A1) * FC_RM * s, zc);
    const p2 = vp(BB_X + Math.cos(FC_A0) * FC_RM * s, BB_Y + Math.sin(FC_A0) * FC_RM * s, zc);
    placeTube(fcPivA, c1, p1, 2.4);
    placeTube(fcPivB, c2, p2, 2.4);
    placeTube(fcBolt, vp(c1.x, c1.y, -6), vp(c1.x, c1.y, 6), 1.8);
    // Anchor z comes from the chainring position, not the chain pins (no jitter when pedaling)
    lastFrontPos.set(BB_X + Math.cos(midA) * (Rf + 10), BB_Y + Math.sin(midA) * (Rf + 10), num(ringZE[fi], DEF_RING_Z[fi]));
  }

  // Rear derailleur (mount, guide, tension)
  function updateDerailleur(state, e) {
    vpReset();
    const d = state.derailleur;
    if (!d || !d.mount || !d.guide || !d.tension) return;
    const mx = d.mount.x, my = d.mount.y;
    const mz = 0;
    const G = d.guide, T = d.tension;
    const dx = T.x - G.x, dy = T.y - G.y;
    const th = Math.atan2(dy, dx);
    const ca = Math.cos(th), sa = Math.sin(th);
    const cageLen = Math.hypot(dx, dy);
    const toW = (lx, ly) => vp(G.x + ca * lx - sa * ly, G.y + sa * lx + ca * ly, G.z);
    const Q1 = toW(-16, 10), Q2 = toW(-16, -8), BK = toW(-22, 1);
    const Hp1 = vp(mx, my + 10, mz);
    const Hp2 = vp(mx, my - 8, mz);
    // Hanger
    placeBox(hanger, mx, my, mz, 0, 12, 26, 10);
    // Arms (parallelogram)
    placeTube(armA, Hp1, Q1, 2.4);
    placeTube(armB, Hp2, Q2, 2.4);
    // B-knuckle (vertical, z axis)
    placeTube(knuckle, vp(BK.x, BK.y, G.z - 7), vp(BK.x, BK.y, G.z + 7), 4.2);
    // Cage plates: outside the pulleys (z = G.z, thickness 2.6), away from the chain outer plate
    const zc = (G.z + T.z) / 2;
    const off = 5.5 + e * 9;
    placeBox(plateIn, (G.x + T.x) / 2, (G.y + T.y) / 2, zc - off, th, cageLen + 10, 6.6, 1.2);
    placeBox(plateOut, (G.x + T.x) / 2, (G.y + T.y) / 2, zc + off, th, cageLen + 10, 6.6, 0.8);
    // Pulleys
    guideP.position.set(G.x, G.y, G.z);
    guideP.rotation.set(0, 0, num(state.rot && state.rot.guide, 0));
    tensP.position.set(T.x, T.y, T.z);
    tensP.rotation.set(0, 0, num(state.rot && state.rot.tension, 0));
    // Pivot bolts
    placeTube(boltG, vp(G.x, G.y, G.z - 8), vp(G.x, G.y, G.z + 8), 1.6);
    placeTube(boltT, vp(T.x, T.y, T.z - 8), vp(T.x, T.y, T.z + 8), 1.6);
    placeTube(boltK, vp(mx, my, mz - 6), vp(mx, my, mz + 6), 1.6);
    // Cable (thin, semi-transparent)
    placeTube(cable, vp(mx - 6, my + 14, mz), vp(mx - 40, my + 150, mz + 40), 0.35);
    anch.rear.set(mx, my, mz);
    anch.guide.set(G.x, G.y, G.z);
    anch.tension.set(T.x, T.y, T.z);
  }

  const anch = { crank: new THREE.Vector3(), front: new THREE.Vector3(), chain: new THREE.Vector3(),
    cassette: new THREE.Vector3(), rear: new THREE.Vector3(), guide: new THREE.Vector3(),
    tension: new THREE.Vector3(), frontder: new THREE.Vector3(), wheel: new THREE.Vector3() };

  // ---------- chain update ----------
  let segBuf = null;
  function updateChain(pins, state) {
    const n = pins.length;
    if (!n) return;
    ensureChain(n);
    let sx0 = 0, sy0 = 0, sz0 = 0, cnt = 0;
    if (!segBuf || segBuf.length !== n) segBuf = new Array(n);
    const seg = segBuf;
    for (let k = 0; k < n; k++) {
      const p0 = pins[k], p1 = pins[(k + 1) % n];
      seg[k] = p0.seg || '';
      _d.set(p1.x - p0.x, p1.y - p0.y, p1.z - p0.z);
      let len = _d.length();
      if (len < 1e-6) len = 1e-6;
      TMP_X.copy(_d).multiplyScalar(1 / len);
      TMP_Z.set(0, 0, 1);
      const dt = TMP_Z.dot(TMP_X);
      TMP_Z.addScaledVector(TMP_X, -dt);
      if (TMP_Z.lengthSq() < 1e-8) TMP_Z.set(1, 0, 0);
      TMP_Z.normalize();
      TMP_Y.copy(TMP_Z).cross(TMP_X).normalize();
      TMP_MID.set((p0.x + p1.x) / 2, (p0.y + p1.y) / 2, (p0.z + p1.z) / 2);
      TMP_P.set(p0.x, p0.y, p0.z);
      const sxl = len / PITCH;
      const outer = (k % 2 === 0);
      // Inner plates (0.95..1.45) stay outside the tooth thickness (1.8); outer plates are farther out.
      const hw = outer ? 2.55 : 1.2;
      for (let s = 0; s < 2; s++) {
        const sign = s === 0 ? -1 : 1;
        TMP_M.makeBasis(_a.copy(TMP_X).multiplyScalar(sxl), TMP_Y, TMP_Z);
        TMP_M.setPosition(TMP_MID.x + TMP_Z.x * sign * hw, TMP_MID.y + TMP_Z.y * sign * hw, TMP_MID.z + TMP_Z.z * sign * hw);
        plates.setMatrixAt(2 * k + s, TMP_M);
      }
      // Rollers and pins: at pins[k]
      TMP_M.makeBasis(TMP_X, TMP_Y, TMP_Z);
      TMP_M.setPosition(TMP_P);
      rollers.setMatrixAt(k, TMP_M);
      pinsM.setMatrixAt(k, TMP_M);
      // Color
      let col;
      if (!opts.chainColor) col = COL_STEEL;
      else if (seg[k] === 'topSpan') col = COL_TOP;
      else col = COL_OTHER;
      plates.setColorAt(2 * k, col);
      plates.setColorAt(2 * k + 1, col);
      // Direction arrow: topSpan from cassette to front (+x), bottomSpan from front to rear (-x).
      if (opts.chainColor && (seg[k] === 'topSpan' || seg[k] === 'bottomSpan') && k % 3 === 0) {
        const dir = seg[k] === 'topSpan' ? 1 : -1;
        _c.set(dir, 0, 0);
        _q.setFromUnitVectors(Y_AXIS, _c);
        _b.copy(TMP_MID).addScaledVector(TMP_Z, 7.5);
        _m.compose(_b, _q, ONE_V);
        arrows.setMatrixAt(k, _m);
      } else {
        arrows.setMatrixAt(k, ZERO_M);
      }
      if (k === 0) {
        // Master link: large, shiny part
        TMP_M.makeBasis(_a.copy(TMP_X).multiplyScalar(sxl * 1.1), _b.copy(TMP_Y).multiplyScalar(1.1), TMP_Z);
        for (let s = 0; s < 2; s++) {
          const sign = s === 0 ? -1 : 1;
          masterP[s].matrix.copy(TMP_M);
          masterP[s].matrix.setPosition(TMP_MID.x + TMP_Z.x * sign * 2.55, TMP_MID.y + TMP_Z.y * sign * 2.55, TMP_MID.z + TMP_Z.z * sign * 2.55);
          masterP[s].matrixAutoUpdate = false;
        }
        plates.setMatrixAt(0, ZERO_M);
        plates.setMatrixAt(1, ZERO_M);
        _m.makeBasis(_a.copy(TMP_X).multiplyScalar(1.1), _b.copy(TMP_Y).multiplyScalar(1.1), _c.copy(TMP_Z).multiplyScalar(1.1));
        _m.setPosition(TMP_P);
        masterRoller.matrixAutoUpdate = false;
        masterRoller.matrix.copy(_m);
        masterPin.matrixAutoUpdate = false;
        masterPin.matrix.copy(_m);
        rollers.setMatrixAt(0, ZERO_M);
        pinsM.setMatrixAt(0, ZERO_M);
      }
      if (seg[k] === 'topSpan') { sx0 += p0.x; sy0 += p0.y; sz0 += p0.z; cnt++; }
    }
    if (cnt) anch.chain.set(sx0 / cnt, sy0 / cnt, sz0 / cnt);
    else anch.chain.set(0, 0, 0);
    rollers.instanceMatrix.needsUpdate = true;
    pinsM.instanceMatrix.needsUpdate = true;
    plates.instanceMatrix.needsUpdate = true;
    if (plates.instanceColor) plates.instanceColor.needsUpdate = true;
    arrows.instanceMatrix.needsUpdate = true;
    arrows.visible = opts.chainColor;
    masterP.forEach((m) => { m.visible = true; });
    chainGroup.visible = true;
  }

  // ---------- ground ----------
  function updateGround(state, dt) {
    const sp = state.metrics && typeof state.metrics.speedKmh === 'number' ? state.metrics.speedKmh : 0;
    const v = sp / 3.6 * 1000;
    const run = state.paused ? 0 : num(state.timeScale, 1);
    groundDist += v * run * dt;
    groundTex.offset.x = (groundDist / GROUND_TILE) % 1;
    const showGround = opts.ground && current !== 'ust';
    groundMesh.visible = showGround;
    shadowMesh.visible = showGround;
  }

  // ---------- frame, axes, top-view planes ----------
  function updateFrame(e, state, ringZE) {
    frameTubes.forEach((t) => placeTube(t.mesh, t.a, t.b, t.r));
    bbShellFrame.position.set(BB_X, BB_Y, 0);
    bbShellFrame.rotation.set(Math.PI / 2, 0, 0);
    bbShellFrame.scale.set(18, 40, 18);
    frameG.visible = opts.frame;
    axisLines.forEach((ln) => { ln.material.opacity = 0.75 * e; ln.visible = e > 0.01; });
    // Top-view guides: plane of the engaged cog and engaged ring
    const showPlanes = current === 'ust';
    cogPlaneLine.visible = showPlanes;
    ringPlaneLine.visible = showPlanes;
    chainlineEl.style.display = showPlanes && opts.labels ? '' : 'none';
    const ri = state.ri | 0, fi = state.fi | 0;
    const zc = state.circles && state.circles.cog ? num(state.circles.cog.z, DEF_COG_Z[ri]) : DEF_COG_Z[ri];
    const zr = num(ringZE[fi], DEF_RING_Z[fi]);
    // Guide lines run along x; sit above the ring (visible from above)
    cogPlaneLine.position.set(0, 75, zc);
    ringPlaneLine.position.set(BB_X, BB_Y + 120, zr);
  }

  // ---------- main update ----------
  function update(state, realDt) {
    lastS = state;
    const dt = Math.min(Math.max(num(realDt, 0), 0), 0.1);
    const lay = state.layout || {};
    const e = clamp01(num(state.explode, 0));
    const cogZ = Array.isArray(lay.cogZ) && lay.cogZ.length ? lay.cogZ : DEF_COG_Z;
    const ringZ = Array.isArray(lay.ringZ) && lay.ringZ.length ? lay.ringZ : DEF_RING_Z;
    const wheelZ = num(lay.wheelOffset, 0);
    const crankOff = num(lay.crankOffset, 0);
    const maxRing = Math.max(ringZ[0], ringZ[1]);
    const crankZ = maxRing + 14 + e * 40 + crankOff;
    const crankZL = -22 - e * 30 + crankOff;
    lastE = e; lastCrankZ = crankZ; lastCrankZL = crankZL;
    const ringZE = updateDrivetrain(state, e, cogZ, ringZ, crankZ, crankZL);
    // Wheel transparency: smooth transition toward the view target
    const wTarget = PRESETS[current] && PRESETS[current].wheel !== undefined ? PRESETS[current].wheel : 0.12;
    wheelOp += (wTarget - wheelOp) * Math.min(1, dt * 6);
    updateWheel(state, wheelZ, cogZ[0], e, state.ri | 0);
    updateFrontDerailleur(state, ringZE);
    updateDerailleur(state, e);
    updateFrame(e, state, ringZE);
    updateGround(state, dt);
    updateChain(state.pins || [], state);
    // Label anchor points
    const ri = state.ri | 0, fi = state.fi | 0;
    anch.crank.set(BB_X, BB_Y, crankZ);
    anch.front.set(BB_X, BB_Y + pr(FRONT[fi]) + 2, ringZE[fi]);
    anch.cassette.set(0, pr(CASSETTE[ri]) + 2, num(cogZ[ri], DEF_COG_Z[ri]));
    // Chain line endpoint: midpoint of the upper run (from static tooth positions; does not move with pedaling)
    anch.chain.set(BB_X * 0.5, (pr(CASSETTE[ri]) + BB_Y + pr(FRONT[fi])) / 2, (num(cogZ[ri], DEF_COG_Z[ri]) + ringZE[fi]) / 2);
    anch.frontder.copy(lastFrontPos);
    // Camera tracking (rear derailleur): camera moves along with the target
    if (current === 'aktarici' && lastS.derailleur) {
      const gg = lastS.derailleur.guide;
      const g = _dl.set(gg.x, gg.y, gg.z);
      if (trans) {
        trans.t1.copy(g);
        trans.p1.copy(g).addScaledVector(AKT_DIR, presetDist('aktarici'));
      } else {
        const delta = _dl2.copy(g).sub(controls.target);
        controls.target.add(delta);
        camera.position.add(delta);
      }
    }
    // Transition
    if (trans) {
      trans.t = Math.min(1, trans.t + dt / 0.9);
      const k = easeIO(trans.t);
      camera.position.lerpVectors(trans.p0, trans.p1, k);
      controls.target.lerpVectors(trans.t0, trans.t1, k);
      if (trans.t >= 1) trans = null;
    }
  }

  // ---------- label placement ----------
  // Boxes are placed only on view events: camera preset (incl. tween), user orbit/zoom
  // (with hysteresis), window size, panels (insets), explode, label on/off.
  // Pedal turning and gear changes do NOT move the boxes: obstacles are static envelopes in world space
  // (full 360-degree crank/pedal sweep; all chainrings; chain and rear derailleur area for all gears).
  // Anchor endpoints sit at points that do not rotate with pedaling; they may drift slowly during a gear change.
  const KIND_DISC = 0, KIND_CRANK = 1, KIND_CHAIN = 2;
  const PAD_PX = [3, 5, 4];            // obstacle radius (px) per kind
  const GRID_C = 4;                    // izgara hucresi (px)
  const CRANK_LEN = 176, PEDAL_HX = 48, PEDAL_HZ = 20, PEDAL_HY = 3, PEDAL_Y = -4; // crank/pedal geometry (mm, same as the scene mesh)
  const INTERACT_MS = 1200;            // time after the last user interaction that still counts as 'moving'
  let lastE = 0, lastCrankZ = 0, lastCrankZL = 0;
  let envSig = null, envPts = null;    // world-space envelope (x,y,z,kind) - depends only on e, crank and rings
  let gridW = 0, gridH = 0, grid = null;
  let lastDiscSig = '', needEpoch = true, dragging = false, lastUserT = -1e9;
  let layEpochs = 0;                   // for tests: layout event counter
  let measureDirty = true;
  const _lp = new THREE.Vector3();
  const _lv = new THREE.Vector3();
  const _wp = new THREE.Vector3();
  const _wa = new THREE.Vector3();
  // Rear wheel label: fixed (world) point on the rim; the first candidate visible in free space.
  const WHEEL_CANDS = [135, 110, 160, 90, 180, 70, 200, 45, 225, 25, 250, 0];

  function projectBox(box) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const cs = box === DT_BOX ? DT_CORNERS : boxCorners(box);
    for (let i = 0; i < cs.length; i++) {
      _lp.copy(cs[i]).project(camera);
      const sx = (_lp.x + 1) / 2 * cssW, sy = (1 - _lp.y) / 2 * cssH;
      if (sx < x0) x0 = sx; if (sx > x1) x1 = sx;
      if (sy < y0) y0 = sy; if (sy > y1) y1 = sy;
    }
    return { x0, y0, x1, y1 };
  }
  function labelVisible(L) { return opts.labels && L.views.indexOf(current) >= 0; }
  function hideRec(rec) {
    rec.el.style.display = 'none'; rec.ln.style.display = 'none'; rec.dotc.style.display = 'none';
    rec.slot = null;
  }
  // Text change does not move or resize the box (fixed width): only the text is written.
  function countText(L, v) { return 'Active: ' + v + ' teeth'; }
  function setCountText(rec, L) {
    if (!rec.cnt || !lastS) return;
    const txt = L.count === 'front' ? countText(L, FRONT[lastS.fi | 0]) : countText(L, CASSETTE[lastS.ri | 0]);
    if (txt === rec.cntText) return;
    rec.cnt.textContent = txt; rec.cntText = txt;
  }
  function overlaps(a, b, m) {
    return a.x < b.x + b.w + m && a.x + a.w + m > b.x && a.y < b.y + b.h + m && a.y + a.h + m > b.y;
  }
  // Grid: envelope points (world -> screen) are painted into cells. A box touching a filled cell is invalid.
  function paintEnvelope(W, H) {
    const gw = Math.ceil(W / GRID_C) + 2, gh = Math.ceil(H / GRID_C) + 2;
    if (!grid || gridW !== gw || gridH !== gh) { gridW = gw; gridH = gh; grid = new Uint8Array(gw * gh); } else grid.fill(0);
    const P = envPts;
    for (let p = 0; p < P.length; p += 4) {
      _lv.set(P[p], P[p + 1], P[p + 2]).project(camera);
      if (_lv.z > 1 || _lv.z < -1) continue;
      const sx = (_lv.x + 1) / 2 * W, sy = (1 - _lv.y) / 2 * H;
      const r = Math.ceil(PAD_PX[P[p + 3]] / GRID_C);
      const cx = Math.floor(sx / GRID_C), cy = Math.floor(sy / GRID_C);
      for (let dy = -r; dy <= r; dy++) {
        const yy = cy + dy; if (yy < 0 || yy >= gh) continue;
        for (let dx = -r; dx <= r; dx++) {
          const xx = cx + dx; if (xx < 0 || xx >= gw) continue;
          grid[yy * gw + xx] = 1;
        }
      }
    }
  }
  function rectHitsGrid(rc) {
    if (!grid) return false;
    const x0 = Math.max(0, Math.floor((rc.x - 3) / GRID_C)), x1 = Math.min(gridW - 1, Math.floor((rc.x + rc.w + 3) / GRID_C));
    const y0 = Math.max(0, Math.floor((rc.y - 3) / GRID_C)), y1 = Math.min(gridH - 1, Math.floor((rc.y + rc.h + 3) / GRID_C));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (grid[y * gridW + x]) return true;
    return false;
  }
  function freeSlot(c, placed, fx0, fy0, fx1, fy1) {
    if (c.x < fx0 || c.y < fy0 || c.x + c.w > fx1 || c.y + c.h > fy1) return false;
    if (placed.some((p) => overlaps(p, c, 8))) return false;
    return !rectHitsGrid(c);
  }
  // Candidate positions: the four edges of the drag box (in the edge gaps).
  function findSlot(it, bb, placed, fx0, fy0, fx1, fy1) {
    const w = it.w, h = it.h, sx = it.sx, sy = it.sy, g = 14;
    const cx = (bb.x0 + bb.x1) / 2, cy = (bb.y0 + bb.y1) / 2;
    const sideOrder = sx < cx ? ['L', 'R'] : ['R', 'L'];
    const vertOrder = sy < cy ? ['T', 'B'] : ['B', 'T'];
    const order = [sideOrder[0], vertOrder[0], sideOrder[1], vertOrder[1]];
    const KS = [0, 1, -1, 2, -2, 3, -3];
    for (let o = 0; o < order.length; o++) {
      const side = order[o];
      if (side === 'L' || side === 'R') {
        const x = side === 'L' ? bb.x0 - g - w : bb.x1 + g;
        for (let k = 0; k < KS.length; k++) {
          const y = clampR(sy - h / 2 + KS[k] * (h + 8), fy0, fy1 - h);
          const cand = { x, y, w, h };
          if (freeSlot(cand, placed, fx0, fy0, fx1, fy1)) return cand;
        }
      } else {
        for (let row = 0; row < 2; row++) {
          const y = side === 'T' ? bb.y0 - g - h - row * (h + 8) : bb.y1 + g + row * (h + 8);
          for (let k = 0; k < KS.length; k++) {
            const x = clampR(sx - w / 2 + KS[k] * (w + 8), fx0, fx1 - w);
            const cand = { x, y, w, h };
            if (freeSlot(cand, placed, fx0, fy0, fx1, fy1)) return cand;
          }
        }
      }
    }
    // Fallback: corners of the free area
    const corners = [[fx0 + 4, fy0 + 4], [fx1 - w - 4, fy0 + 4], [fx0 + 4, fy1 - h - 4], [fx1 - w - 4, fy1 - h - 4]];
    for (let c = 0; c < corners.length; c++) {
      const cand = { x: corners[c][0], y: corners[c][1], w, h };
      if (freeSlot(cand, placed, fx0, fy0, fx1, fy1)) return cand;
    }
    return null;
  }
  // Once a candidate close to the part is found (perpendicular/cross directions, distance-graded).
  const NEAR_DIRS = [0, 180, -90, 90, 45, 135, -45, -135, 22, -22, 158, 202, 68, 112, -68, -112];
  function nearSlot(it, placed, fx0, fy0, fx1, fy1) {
    const w = it.w, h = it.h;
    for (const d of [14, 26, 40, 58, 80, 110]) {
      for (let di = 0; di < NEAR_DIRS.length; di++) {
        const ang = NEAR_DIRS[di] * Math.PI / 180;
        const ux = Math.cos(ang), uy = Math.sin(ang);
        const cx = it.sx + ux * (d + Math.max(Math.abs(ux) * w / 2, Math.abs(uy) * h / 2));
        const cy = it.sy + uy * (d + Math.max(Math.abs(ux) * w / 2, Math.abs(uy) * h / 2));
        const cand = { x: Math.round(cx - w / 2), y: Math.round(cy - h / 2), w, h };
        if (freeSlot(cand, placed, fx0, fy0, fx1, fy1)) return cand;
      }
    }
    return null;
  }
  // Static envelope: full crank/pedal sweep (360 degrees), all chainrings (z per gear), chain
  // runs (each gear pair, upper and lower run) and the rear derailleur link area (from mount to cogs).
  function buildEnvelope() {
    const lay = lastS.layout || {};
    const cogZ = Array.isArray(lay.cogZ) && lay.cogZ.length ? lay.cogZ : DEF_COG_Z;
    const ringZ = Array.isArray(lay.ringZ) && lay.ringZ.length ? lay.ringZ : DEF_RING_Z;
    const e = lastE;
    const out = [];
    const add = (x, y, z, k) => { out.push(x, y, z, k); };
    const disc = (cx, cy, cz, R, k) => {
      for (const fr of [0.4, 0.7, 0.9, 1.0]) {
        for (let q = 0; q < 24; q++) {
          const th = q * Math.PI / 12;
          add(cx + fr * R * Math.cos(th), cy + fr * R * Math.sin(th), cz, k);
        }
      }
    };
    // Cassette: each cog, possible z for each active gear (shift e*(i-r)*3.5)
    for (let i = 0; i < CASSETTE.length; i++) {
      for (let r = 0; r < CASSETTE.length; r++) {
        disc(0, 0, num(cogZ[i], DEF_COG_Z[i]) + e * (i - r) * 3.5, pr(CASSETTE[i]) + TIP_EXTRA, KIND_DISC);
      }
    }
    // Front chainrings: each ring, possible z for each active front gear (shift e*(j-f)*9)
    for (let j = 0; j < FRONT.length; j++) {
      for (let f = 0; f < FRONT.length; f++) {
        disc(BB_X, BB_Y, num(ringZ[j], DEF_RING_Z[j]) + e * (j - f) * 9.0, pr(FRONT[j]) + TIP_EXTRA, KIND_DISC);
      }
    }
    // Crank arms + pedals: full 360 degrees, two arms (right: th, left: th+pi). Pedal is level in world space.
    const NA = 90;
    for (let a = 0; a < NA; a++) {
      const th0 = a * TAU / NA;
      for (let side = 0; side < 2; side++) {
        const th = th0 + (side ? Math.PI : 0);
        const z0 = side ? lastCrankZL : lastCrankZ;
        const c = Math.cos(th), s = Math.sin(th);
        for (let x = 0; x <= CRANK_LEN; x += 8) {
          for (const dz of [-8, 0, 8]) add(BB_X + c * x, BB_Y + s * x, z0 + dz, KIND_CRANK);
        }
        const px = BB_X + c * CRANK_LEN, py = BB_Y + s * CRANK_LEN;
        for (let dx = -PEDAL_HX; dx <= PEDAL_HX; dx += 24) {
          for (let dz = -PEDAL_HZ; dz <= PEDAL_HZ; dz += 10) add(px + dx, py + PEDAL_Y, z0 + dz, KIND_CRANK);
        }
      }
    }
    // Chain runs: each (cassette cog, front ring) pair, upper and lower run (tangent approach, linear)
    for (let i = 0; i < CASSETTE.length; i++) {
      const zc = num(cogZ[i], DEF_COG_Z[i]), rc = pr(CASSETTE[i]);
      for (let j = 0; j < FRONT.length; j++) {
        const zr = num(ringZ[j], DEF_RING_Z[j]), rr = pr(FRONT[j]);
        for (let q = 0; q <= 16; q++) {
          const t = q / 16;
          const z = (1 - t) * zc + t * zr;
          add(t * BB_X, (1 - t) * rc + t * (BB_Y + rr), z, KIND_CHAIN);
          add(t * BB_X, -(1 - t) * rc + t * (BB_Y - rr), z, KIND_CHAIN);
        }
      }
    }
    // Rear derailleur: arm/pulley area between mount point and each cassette cog
    const d = lastS.derailleur;
    if (d && d.mount) {
      const mx = d.mount.x, my = d.mount.y;
      for (let i = 0; i < CASSETTE.length; i++) {
        const zc = num(cogZ[i], DEF_COG_Z[i]);
        for (let q = 0; q <= 10; q++) {
          const u = q / 10;
          const x = (1 - u) * mx, y = (1 - u) * my, z = u * zc;
          add(x, y, z, KIND_CHAIN);
          add(x, y + 22, z, KIND_CHAIN);
          add(x, y - 22, z, KIND_CHAIN);
        }
      }
    }
    return out;
  }
  function envelopeSig() {
    const lay = lastS.layout || {};
    const d = lastS.derailleur && lastS.derailleur.mount;
    return lastE.toFixed(4) + '|' + lastCrankZ.toFixed(3) + '|' + lastCrankZL.toFixed(3) + '|' +
      JSON.stringify([lay.cogZ || null, lay.ringZ || null]) + '|' + (d ? d.x + ',' + d.y : '');
  }
  function measureLabelSizes() {
    LABELS.forEach((L) => {
      const rec = labelEls[L.id];
      const was = rec.el.style.display;
      rec.el.style.display = '';
      rec.el.style.width = '';
      const keep = rec.cntText;
      if (rec.cnt) {
        // Longest possible count text: width is fixed to this text.
        const vals = L.count === 'front' ? FRONT : CASSETTE;
        let longest = vals[0];
        vals.forEach((v) => { if (String(v).length > String(longest).length) longest = v; });
        rec.cnt.textContent = countText(L, longest);
      }
      rec.w = rec.el.offsetWidth;
      rec.el.style.boxSizing = 'border-box';
      rec.el.style.width = rec.w + 'px';
      rec.h = rec.el.offsetHeight;
      if (rec.cnt) { rec.cnt.textContent = keep; }
      rec.el.style.display = was;
      rec.slot = null;
    });
    // Top-view chainline label: one fixed box for every text it can show. The texts are the
    // Core.crossWarningFor results for all gear pairs plus the no-warning state (blank line).
    // Width and height are the maxima over all of them, so the box does not change when a warning
    // appears, disappears or changes, and it is the same at every gear.
    const was = chainlineEl.style.display;
    const wasW = chainlineW.style.display;
    const narrowNow = layer.classList.contains('lbl-narrow');
    chainlineEl.style.display = '';
    chainlineEl.style.width = '';
    chainlineEl.style.height = '';
    chainlineEl.style.boxSizing = 'border-box';
    // Narrow: the warning line is hidden by CSS, so the box is the angle line alone, unclamped and
    // unwrapped. Wide: the box is the maximum over all warning texts (fixed, 230 px max-width).
    chainlineEl.style.maxWidth = narrowNow ? 'none' : '';
    chainlineEl.style.whiteSpace = narrowNow ? 'nowrap' : '';
    const warnTexts = [''];
    if (!narrowNow && Core && typeof Core.crossWarningFor === 'function' && C.FRONT && C.CASSETTE) {
      C.FRONT.forEach((_, fi) => C.CASSETTE.forEach((_c, ri) => {
        const t = Core.crossWarningFor(fi, ri);
        if (t && warnTexts.indexOf(t) < 0) warnTexts.push(t);
      }));
    }
    // Widest angle text ('8' is the widest digit), so the width covers every angle value.
    chainlineT.textContent = 'Chainline angle: -88.8°';
    let cw0 = 0, ch0 = 0;
    if (narrowNow) {
      chainlineW.style.display = 'none';
      cw0 = Math.ceil(chainlineEl.getBoundingClientRect().width);
      chainlineEl.style.width = cw0 + 'px';
      ch0 = chainlineEl.offsetHeight;
    } else {
      chainlineW.style.display = 'block';
      chainlineW.style.visibility = 'visible';
      warnTexts.forEach((t) => { chainlineW.textContent = t || ' '; cw0 = Math.max(cw0, chainlineEl.offsetWidth); });
      chainlineEl.style.width = cw0 + 'px';
      warnTexts.forEach((t) => { chainlineW.textContent = t || ' '; ch0 = Math.max(ch0, chainlineEl.offsetHeight); });
    }
    chainlineEl.dataset.w = cw0;
    chainlineEl.dataset.h = ch0;
    chainlineEl.style.height = ch0 + 'px';
    chainlineW.textContent = ' ';
    chainlineW.style.display = wasW;
    chainlineKey = '';
    chainlineEl.style.display = was;
    measureDirty = false;
  }
  function updateChainlineText() {
    const m = lastS.metrics || {};
    const deg = typeof m.chainlineDeg === 'number' ? m.chainlineDeg : 0;
    const cw = m.crossWarning || '';
    const key = deg.toFixed(1) + '|' + cw;
    if (key === chainlineKey) return;
    chainlineKey = key;
    chainlineT.textContent = 'Chainline angle: ' + deg.toFixed(1) + '°';
    chainlineW.textContent = cw || ' ';
    chainlineW.style.visibility = cw ? 'visible' : 'hidden';
  }
  function placeChainline(fx0, fy0, fx1, fy1, placed) {
    const zc = num(lastS.circles && lastS.circles.cog && lastS.circles.cog.z, DEF_COG_Z[lastS.ri | 0]);
    const zr = num(lastS.circles && lastS.circles.ring && lastS.circles.ring.z, DEF_RING_Z[lastS.fi | 0]);
    _lv.set(BB_X * 0.5, BB_Y + 190, (zc + zr) / 2).project(camera);
    const w = +chainlineEl.dataset.w || 0, h = +chainlineEl.dataset.h || 0;
    let sx = (_lv.x + 1) / 2 * cssW + 14, sy = (1 - _lv.y) / 2 * cssH - h / 2;
    sx = clampR(sx, fx0, Math.max(fx0, fx1 - w));
    sy = clampR(sy, fy0, Math.max(fy0, fy1 - h));
    const steps = [0, -(h + 12), h + 12, -2 * (h + 12), 2 * (h + 12)];
    let best = null;
    for (const dy of steps) {
      const rc = { x: Math.round(sx), y: Math.round(sy + dy), w: w, h: h };
      if (freeSlot(rc, placed, fx0, fy0, fx1, fy1)) { best = rc; break; }
    }
    if (!best) best = { x: Math.round(sx), y: Math.round(sy), w: w, h: h };
    chainlineEl.style.transform = 'translate(' + best.x + 'px,' + best.y + 'px)';
    placed.push(best);
  }
  function pickWheelAnchor(fx0, fy0, fx1, fy1) {
    const R = WHEEL_R - 36;
    const wz = lastS && lastS.layout ? num(lastS.layout.wheelOffset, 0) : 0;
    for (let i = 0; i < WHEEL_CANDS.length; i++) {
      const a = WHEEL_CANDS[i] * Math.PI / 180;
      _wp.set(Math.cos(a) * R, Math.sin(a) * R, wz + 4);
      _wa.copy(_wp).project(camera);
      if (_wa.z > 1 || _wa.z < -1) continue;
      const sx = (_wa.x + 1) / 2 * cssW, sy = (1 - _wa.y) / 2 * cssH;
      if (sx > fx0 + 24 && sx < fx1 - 24 && sy > fy0 + 24 && sy < fy1 - 24) { anch.wheel.copy(_wp); return; }
    }
  }
  // View event: re-places all boxes. hyst: prefers the previous placement if it is still valid and close.
  function computeLayout(hyst) {
    layEpochs++;
    const W = cssW, H = cssH;
    const fx0 = insets.left + 8, fy0 = insets.top + 8, fx1 = W - insets.right - 8, fy1 = H - insets.bottom - 8;
    const narrow = (fx1 - fx0) < 520;   // phone width: only the first 4 labels
    if (layer.classList.contains('lbl-narrow') !== narrow) { layer.classList.toggle('lbl-narrow', narrow); measureDirty = true; }
    if (measureDirty) measureLabelSizes();
    const es = envelopeSig();
    if (es !== envSig || !envPts) { envPts = buildEnvelope(); envSig = es; }
    paintEnvelope(W, H);
    pickWheelAnchor(fx0, fy0, fx1, fy1);
    const placed = [];
    if (current === 'ust') { chainlineEl.style.display = ''; placeChainline(fx0, fy0, fx1, fy1, placed); }
    const items = [];
    LABELS.forEach((L) => {
      const rec = labelEls[L.id];
      if (!labelVisible(L)) { hideRec(rec); return; }
      _lv.copy(anch[L.id]).project(camera);
      const sx = (_lv.x + 1) / 2 * W, sy = (1 - _lv.y) / 2 * H;
      if (_lv.z > 1 || _lv.z < -1 || sx < fx0 || sx > fx1 || sy < fy0 || sy > fy1) { hideRec(rec); return; }
      setCountText(rec, L);
      items.push({ rec, sx, sy, w: rec.w, h: rec.h, id: L.id });
    });
    if (!items.length) return;
    let bb = null;
    if (PRESETS[current] && PRESETS[current].box) bb = projectBox(PRESETS[current].box);
    if (!bb) {
      bb = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
      items.forEach((it) => {
        bb.x0 = Math.min(bb.x0, it.sx - 30); bb.x1 = Math.max(bb.x1, it.sx + 30);
        bb.y0 = Math.min(bb.y0, it.sy - 30); bb.y1 = Math.max(bb.y1, it.sy + 30);
      });
    }
    const maxN = narrow ? 4 : 99;
    items.forEach((it, idx) => {
      const rec = it.rec;
      if (idx >= maxN) { hideRec(rec); return; }
      let slot = null;
      if (hyst && rec.slot) {
        const c = rec.slot, mx = c.x + c.w / 2 - it.sx, my = c.y + c.h / 2 - it.sy;
        if (Math.hypot(mx, my) < 360 && freeSlot(c, placed, fx0, fy0, fx1, fy1)) slot = c;
      }
      if (!slot) slot = nearSlot(it, placed, fx0, fy0, fx1, fy1) || findSlot(it, bb, placed, fx0, fy0, fx1, fy1);
      if (!slot) { hideRec(rec); return; }
      placed.push(slot);
      rec.slot = slot;
      rec.on = true;
      rec.el.style.display = '';
      rec.el.style.transform = 'translate(' + Math.round(slot.x) + 'px,' + Math.round(slot.y) + 'px)';
    });
  }
  // Leader lines each frame: the endpoint comes from the anchor, the box from the placement.
  function drawLeaders() {
    const W = cssW, H = cssH;
    for (let i = 0; i < LABELS.length; i++) {
      const L = LABELS[i], rec = labelEls[L.id];
      if (!rec.on || !rec.slot) continue;
      _lv.copy(anch[L.id]).project(camera);
      const behind = _lv.z > 1 || _lv.z < -1;
      rec.ln.style.display = behind ? 'none' : ''; rec.dotc.style.display = behind ? 'none' : '';
      if (behind) continue;
      const sx = (_lv.x + 1) / 2 * W, sy = (1 - _lv.y) / 2 * H;
      const s = rec.slot;
      const px = clampR(sx, s.x, s.x + s.w), py = clampR(sy, s.y, s.y + s.h);
      rec.ln.setAttribute('x1', sx.toFixed(1)); rec.ln.setAttribute('y1', sy.toFixed(1));
      rec.ln.setAttribute('x2', px.toFixed(1)); rec.ln.setAttribute('y2', py.toFixed(1));
      rec.dotc.setAttribute('cx', sx.toFixed(1)); rec.dotc.setAttribute('cy', sy.toFixed(1));
    }
  }
  function layoutLabels() {
    if (!opts.labels || !lastS) return;
    updateChainlineText();
    const W = cssW, H = cssH;
    const fx0 = insets.left + 8, fy0 = insets.top + 8, fx1 = W - insets.right - 8, fy1 = H - insets.bottom - 8;
    const narrow = (fx1 - fx0) < 520;
    const lay = lastS.layout || {};
    const sig = [current, W, H, insets.left, insets.right, insets.top, insets.bottom, lastE.toFixed(4), narrow ? 1 : 0,
      JSON.stringify([lay.cogZ || null, lay.ringZ || null, lay.crankOffset || 0, lay.wheelOffset || 0])].join('|');
    const moving = !!trans || (performance.now() - lastUserT) < INTERACT_MS;
    if (moving) {
      computeLayout(true);
      needEpoch = true;
    } else if (needEpoch || sig !== lastDiscSig) {
      computeLayout(false);
      needEpoch = false;
    }
    lastDiscSig = sig;
    drawLeaders();
  }

  container.addEventListener('pointerdown', () => { dragging = true; lastUserT = performance.now(); });
  window.addEventListener('pointerup', () => { dragging = false; });
  container.addEventListener('pointermove', () => { if (dragging) lastUserT = performance.now(); });
  container.addEventListener('wheel', () => { lastUserT = performance.now(); }, { passive: true });
  container.addEventListener('touchmove', () => { lastUserT = performance.now(); }, { passive: true });

  // ---------- debugging (test harness only; not called by the UI) ----------
  const DBG_GROUPS = {
    cog: () => cogMeshes, ring: () => ringMeshes, spider: () => ringSpiders,
    dots: () => cogDots.concat(ringDots), guide: () => [guideP], tension: () => [tensP],
    derailleur: () => [derG], frontder: () => [frontG, fcPivA, fcPivB, fcClamp, fcBolt],
    chain: () => [chainGroup], wheel: () => [wheelG, lockG], frame: () => [frameG],
    crank: () => [crankR, crankL, bbAxle, bbShell], ground: () => [groundMesh, shadowMesh],
  };
  let dbgIso = null;
  function debugIsolate(names) {
    if (!names) {
      dbgIso = null;
      for (const k in DBG_GROUPS) DBG_GROUPS[k]().forEach((o) => { if (o) o.visible = true; });
      return;
    }
    dbgIso = new Set(names);
  }
  function applyIsolate() {
    if (!dbgIso) return;
    for (const k in DBG_GROUPS) DBG_GROUPS[k]().forEach((o) => { if (o) o.visible = dbgIso.has(k); });
    // Selector: 'cog#i' / 'ring#j' shows only that gear (while the group is on)
    const pick = (key, arr) => {
      const idx = [...dbgIso].filter((n) => n.indexOf(key + '#') === 0).map((n) => Number(n.split('#')[1]));
      if (!idx.length || !dbgIso.has(key)) return;
      arr.forEach((o, i) => { o.visible = idx.indexOf(i) >= 0; });
    };
    pick('cog', cogMeshes);
    pick('ring', ringMeshes);
  }
  function debugPlates(op) {
    plateMat.transparent = op < 1; plateMat.opacity = op; plateMat.depthWrite = op >= 1;
    masterMat.transparent = op < 1; masterMat.opacity = op; masterMat.depthWrite = op >= 1;
  }
  function debugMeshes() {
    return { cogs: cogMeshes, rings: ringMeshes, guide: guideP, tension: tensP, rollers: rollers, pins: pinsM, plates: plates,
      cage: [fcIn, fcOut, fcBrTop, fcBrTail], derPlates: [plateIn, plateOut], pulleys: [guideP, tensP] };
  }

  function render() {
    controls.update();
    applyIsolate();
    renderer.render(scene, camera);
    layoutLabels();
  }

  // ---------- init ----------
  resize();
  setCamera('genel', true);

  return { update, render, resize, setCamera, setOption, setViewInsets, debugView, debugIsolate, debugPlates, debugMeshes,
    debugAnchors: () => ({ wheel: anch.wheel.toArray(), crank: anch.crank.toArray(), front: anch.front.toArray(), insets: Object.assign({}, insets), cssW, cssH }),
    debugEpochs: () => layEpochs,
    debugAnchorAll: () => Object.fromEntries(Object.entries(anch).map(([k, v]) => [k, [v.x, v.y, v.z]])),
    // Test: world points of the pedal platform (mesh local points converted to world)
    debugPedals: () => {
      const out = [];
      [pedalR, pedalL].forEach((pd) => {
        pd.updateWorldMatrix(true, false);
        for (let dx = -PEDAL_HX; dx <= PEDAL_HX; dx += 12) for (let dz = -PEDAL_HZ; dz <= PEDAL_HZ; dz += 10) for (const dy of [-7, -4, -1]) {
          _wp.set(dx, dy, dz); pd.localToWorld(_wp); out.push([_wp.x, _wp.y, _wp.z]);
        }
      });
      return out;
    },
    debugProject: (v) => { const w = new THREE.Vector3(v[0], v[1], v[2]).project(camera); return [(w.x + 1) / 2 * cssW, (1 - w.y) / 2 * cssH, w.z]; } };
}
