function createUI(Core, sim, scene, root) {
  const C = Core.CONST;
  const FRONT = C.FRONT;
  const CASS = C.CASSETTE;
  const PITCH = C.PITCH;
  const WHEEL_M = C.WHEEL_CIRC / 1000;
  const NARROW_MQ = '(max-width: 799px)';

  const TIME_SCALES = [
    { v: 1, label: '1×' },
    { v: 0.5, label: '0.5×' },
    { v: 0.25, label: '0.25×' },
    { v: 0.1, label: '0.1×' },
    { v: 0.02, label: '0.02×' },
  ];
  const CAMERAS = [
    { id: 'genel', label: 'General', key: '1' },
    { id: 'yan', label: 'Side view', key: '2' },
    { id: 'ust', label: 'Top view', key: '3' },
    { id: 'aynakol', label: 'Crankset', key: '4' },
    { id: 'kaset', label: 'Cassette', key: '5' },
    { id: 'aktarici', label: 'Derailleur', key: '6' },
  ];
  const TOUR = [
    {
      title: 'Pedal and crank', cam: 'aynakol',
      text: 'The pedal is attached to the crank arm. Force applied to the pedal turns the crank and therefore the chainring; the chainring turns at the same speed as the crank. Cadence (pedal revolutions per minute) sets this rotation speed.',
    },
    {
      title: 'Chain and master link', cam: 'yan',
      text: 'The chain connects the chainring to the rear cassette. Links are spaced 12.7 mm (pitch) apart. The two ends of the chain are joined with a master link; the chain length is set by the number of links.',
    },
    {
      title: 'Cassette and gear ratio', cam: 'kaset',
      text: 'Ratio = front chainring teeth ÷ rear cog teeth. As the rear cog gets smaller, the ratio increases: the wheel turns more with each pedal revolution. Speed goes up, but pedaling gets harder.',
    },
    {
      title: 'Rear derailleur and cage', cam: 'aktarici',
      text: 'Chain length is fixed. On a real bicycle, the cage spring takes up slack in the chain. Here the spring is not simulated: the chain length is held constant and the cage angle is solved geometrically. This angle changes as the gear changes.',
    },
    {
      title: 'Changing gears', cam: 'genel', demo: true,
      text: 'A gear change happens when the chain moves from one cog to another, and it requires pedaling. This step shows a slow-motion rear gear change. When the guide closes, the gear returns to its previous setting.',
    },
    {
      title: 'Wheel and speed', cam: 'genel',
      text: 'The rear wheel turns on the same axle as the cassette. With each pedal revolution, the wheel advances ratio × 2.105 m. Speed = cadence × ratio × 2.105 m × 60 / 1000 km/h. This calculation assumes ideal conditions: there is no slip and no power loss.',
    },
  ];
  const TOUR_TS = 0.1;

  // ---------- helpers ----------
  const fmt = (x, d) => {
    if (typeof x !== 'number' || !isFinite(x)) return '–';
    return x.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
  };
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const deg = (r) => (r * 180) / Math.PI;
  const setText = (el, s) => {
    if (el && el.__t !== s) { el.textContent = s; el.__t = s; }
  };
  const setPressed = (el, on) => {
    el.classList.toggle('on', !!on);
    el.setAttribute('aria-pressed', on ? 'true' : 'false');
  };
  const pitchR = (N) => (Core.pitchRadius ? Core.pitchRadius(N) : PITCH / (2 * Math.sin(Math.PI / N)));
  const mark = (ok) => (ok ? '<span class="ok">✓</span>' : '<span class="bad">✗</span>');

  // Cross-chain: same rule as Core.crossWarningFor (big-big and small-small).
  const isCross = (f, r) => Core.crossWarningFor(f, r) !== null;
  const CROSS = FRONT.map((_, f) => CASS.map((__, r) => isCross(f, r)));

  // ---------- styles ----------
  if (!document.getElementById('ui-style')) {
    const st = document.createElement('style');
    st.id = 'ui-style';
    st.textContent = `
[hidden]{display:none !important}
#ui.ui-root{font-size:13px;color:#e6e9ef;line-height:1.4}
.ui-root *{box-sizing:border-box}
.ui-root button{font:inherit;color:inherit;cursor:pointer}
.ui-root kbd{font:inherit;font-size:11px;color:#9aa6bd;border:1px solid rgba(255,255,255,.14);border-bottom-width:2px;border-radius:5px;padding:0 5px;margin-left:4px}
.ui-root :focus-visible{outline:2px solid #60a5fa;outline-offset:2px}
.panel{position:absolute;top:12px;bottom:12px;width:clamp(248px,24vw,312px);display:flex;flex-direction:column;background:rgba(14,17,23,.88);border:1px solid rgba(255,255,255,.08);border-radius:14px;backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);box-shadow:0 12px 32px rgba(0,0,0,.4);pointer-events:auto;overflow:hidden}
.panel-left{left:12px}
.panel-right{right:12px}
.panel.collapsed{display:none}
.ph{display:flex;align-items:center;justify-content:space-between;padding:11px 14px;border-bottom:1px solid rgba(255,255,255,.07);flex:none}
.ph h2{margin:0;font-size:14px;font-weight:650;letter-spacing:.2px}
.pc{background:transparent;border:1px solid rgba(255,255,255,.14);border-radius:8px;width:28px;height:28px;color:#aab3c5;font-size:16px;line-height:1;padding:0}
.pc:hover{background:rgba(255,255,255,.06)}
.pb{overflow:auto;padding:4px 14px 16px;flex:1 1 auto;overscroll-behavior:contain;scrollbar-width:thin}
.pb h3{margin:16px 0 8px;font-size:11px;text-transform:uppercase;letter-spacing:.9px;color:#8f9ab0;font-weight:600;display:flex;justify-content:space-between;align-items:baseline;gap:8px}
.pb h3:first-child{margin-top:12px}
.btn{background:#1a2130;border:1px solid rgba(255,255,255,.1);border-radius:9px;padding:7px 10px;color:#dfe5f0;transition:background .15s,border-color .15s,color .15s,box-shadow .15s}
.btn:hover{background:#243044}
.btn.on{background:#2563eb;border-color:#3b82f6;color:#fff}
.btn.pend{box-shadow:inset 0 0 0 1px #f59e0b}
.btn.primary{background:#2563eb;border-color:#3b82f6;color:#fff}
.btn.primary:hover{background:#1d4ed8}
.btn.wide{width:100%}
.btn.grow{flex:1}
.btn:disabled{opacity:.4;cursor:default}
.seg{display:flex;gap:6px;flex-wrap:wrap}
.seg .btn{flex:1 1 auto;text-align:center;font-variant-numeric:tabular-nums}
.cass{display:grid;grid-template-columns:repeat(6,1fr);gap:5px}
.cass .btn{padding:7px 0;text-align:center;font-variant-numeric:tabular-nums}
.row{display:flex;align-items:center;gap:8px}
.row+.row{margin-top:8px}
.grow{flex:1}
.muted{color:#8f9ab0;font-size:12px;line-height:1.5;margin:8px 0 0}
.val{font-variant-numeric:tabular-nums;color:#c8d1e3;font-size:12px;text-transform:none;letter-spacing:0;font-weight:500}
input[type=range]{width:100%;accent-color:#3b82f6;margin:0}
.toggles label{display:flex;align-items:center;gap:9px;padding:4px 0;cursor:pointer;color:#d5dbe7}
.toggles input{accent-color:#3b82f6;width:15px;height:15px;margin:0}
.legend{display:flex;flex-direction:column;gap:6px;margin-top:8px;font-size:12px;color:#b6bfd0}
.sw{display:inline-block;width:22px;height:6px;border-radius:3px;margin-right:8px;vertical-align:middle}
.cams{display:grid;grid-template-columns:1fr 1fr;gap:6px}
.cams .btn{text-align:left;font-size:12px;padding:7px 9px}
.speed{display:flex;align-items:baseline;gap:8px;margin:10px 0 2px}
.speed-v{font-size:54px;font-weight:700;letter-spacing:-1.5px;font-variant-numeric:tabular-nums;line-height:1;color:#fff}
.speed-u{font-size:15px;color:#8f9ab0}
.gearline{color:#aab3c5;font-size:12px;font-variant-numeric:tabular-nums}
.status{margin-top:8px;font-size:12px;padding:6px 10px;border-radius:8px;background:rgba(74,222,128,.08);color:#86efac;border:1px solid rgba(74,222,128,.22)}
.status.busy{background:rgba(96,165,250,.1);color:#93c5fd;border-color:rgba(96,165,250,.3)}
.status.wait{background:rgba(245,158,11,.12);color:#fcd34d;border-color:rgba(245,158,11,.35)}
.flow{list-style:none;margin:6px 0 0;padding:0}
.fstep{background:#151b27;border:1px solid rgba(255,255,255,.07);border-radius:10px;padding:7px 10px}
.fstep .k{font-size:10.5px;color:#8f9ab0;text-transform:uppercase;letter-spacing:.6px}
.fstep .v{font-size:16px;font-weight:650;font-variant-numeric:tabular-nums}
.fstep .d{font-size:12px;color:#aab3c5;font-variant-numeric:tabular-nums}
.farrow{text-align:center;color:#f5b74a;font-size:12px;font-weight:600;line-height:20px;font-variant-numeric:tabular-nums}
.metrics{display:grid;grid-template-columns:auto 1fr;gap:6px 12px;margin:0}
.metrics dt{color:#8f9ab0}
.metrics dd{margin:0;text-align:right;font-variant-numeric:tabular-nums;color:#e3e8f2}
.warn{background:rgba(245,158,11,.12);border:1px solid rgba(245,158,11,.35);color:#fcd34d;border-radius:8px;padding:6px 9px;font-size:12px;margin-top:10px}
.gt-wrap{margin:0 -2px;padding-bottom:2px}
.gtable{border-collapse:separate;border-spacing:2px;width:100%;table-layout:fixed}
.gtable td{padding:0}
.gtable th{font-size:9.5px;color:#8f9ab0;font-weight:600;padding:0;text-align:center;font-variant-numeric:tabular-nums;overflow:hidden}
.gc{width:100%;min-width:0;background:#151b27;border:1px solid rgba(255,255,255,.08);border-radius:6px;padding:4px 0;display:flex;flex-direction:column;align-items:center;gap:1px;color:#cfd7e6;overflow:hidden}
.gc .gr{font-size:8.5px;color:#7f8aa3;font-variant-numeric:tabular-nums;white-space:nowrap}
.gc .gk{font-size:10.5px;font-weight:650;font-variant-numeric:tabular-nums;white-space:nowrap}
.gc:hover{background:#243044}
.gc.cross{border-style:dashed;border-color:rgba(245,158,11,.6)}
.gc.cur{background:#2563eb;border-color:#3b82f6;color:#fff}
.gc.cur .gr{color:#dbeafe}
.verify summary{cursor:pointer;font-size:13px;font-weight:600;color:#dfe5f0;padding:10px 0 6px;list-style:none}
.verify summary::-webkit-details-marker{display:none}
.verify summary::before{content:'▸ ';color:#8f9ab0}
.verify[open] summary::before{content:'▾ '}
.vbody{font-size:12px;color:#c3cbda;line-height:1.5}
.vbody h4{margin:12px 0 4px;font-size:11px;text-transform:uppercase;letter-spacing:.8px;color:#8f9ab0}
.fx{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:11.5px;background:#0d1219;border-radius:7px;padding:6px 8px;margin:4px 0;word-break:break-word;color:#d5dcea}
.ok{color:#4ade80;font-weight:700}
.bad{color:#f87171;font-weight:700}
.vbody ul{margin:4px 0 0;padding-left:18px}
.reopen{position:absolute;top:12px;display:none;pointer-events:auto;background:rgba(14,17,23,.9);box-shadow:0 8px 20px rgba(0,0,0,.35)}
.reopen.show{display:block}
.reopen-left{left:12px}
.reopen-right{right:12px}
.tabbar{display:none}
.tour{position:absolute;left:50%;top:12px;bottom:auto;transform:translateX(-50%);width:min(520px,calc(100vw - 2*clamp(248px,24vw,312px) - 40px));min-width:260px;background:rgba(14,17,23,.94);border:1px solid rgba(255,255,255,.1);border-radius:14px;padding:12px 14px;box-shadow:0 14px 36px rgba(0,0,0,.45);pointer-events:auto;backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px)}
.tour-top{display:flex;justify-content:space-between;align-items:center;font-size:11px;color:#8f9ab0;text-transform:uppercase;letter-spacing:.8px}
.tour-title{margin:6px 0 4px;font-size:16px;font-weight:650;color:#fff;text-transform:none;letter-spacing:0}
.tour-text{margin:0;font-size:13px;color:#c9d1df;line-height:1.55}
.tour .row{margin-top:12px}
.ui-root.narrow .panel{top:auto;bottom:66px;left:8px;right:8px;width:auto;max-height:40vh;display:none;border-radius:14px}
.ui-root.narrow .panel.open{display:flex}
.ui-root.narrow .panel.collapsed{display:none}
.ui-root.narrow .reopen{display:none !important}
.ui-root.narrow .tabbar{display:flex;position:absolute;left:8px;right:8px;bottom:8px;gap:6px;background:rgba(14,17,23,.94);border:1px solid rgba(255,255,255,.08);border-radius:12px;padding:6px;pointer-events:auto}
.ui-root.narrow .tabbar .btn{flex:1;font-size:12px;padding:8px 4px;text-align:center}
.ui-root.narrow .tour{left:8px;right:8px;top:8px;bottom:auto;transform:none;width:auto;min-width:0}
.ui-root.narrow .pb{padding-bottom:20px}
`;
    document.head.appendChild(st);
  }

  // ---------- skeleton ----------
  root.classList.add('ui-root');
  root.innerHTML = `
<aside class="panel panel-left" data-panel="left" aria-label="Controls">
  <header class="ph"><h2>Controls</h2><button class="pc" type="button" data-collapse="left" aria-label="Hide controls" title="Hide">‹</button></header>
  <div class="pb">
    <h3>Front chainring (crank)</h3>
    <div class="seg" data-g="front">${FRONT.map((n, i) => `<button type="button" class="btn" data-front="${i}">${n} teeth</button>`).join('')}</div>

    <h3>Rear cog (cassette)</h3>
    <div class="cass" data-g="rear">${CASS.map((n, i) => `<button type="button" class="btn" data-rear="${i}" title="${n} teeth">${n}</button>`).join('')}</div>
    <div class="row" style="margin-top:10px">
      <button type="button" class="btn grow" data-harder title="Rear cog gets smaller (↑)">Harder</button>
      <button type="button" class="btn grow" data-easier title="Rear cog gets larger (↓)">Easier</button>
    </div>
    <p class="muted">Harder: the rear cog gets smaller. Easier: the rear cog gets larger. Use the left and right arrow keys for the front chainring.</p>

    <h3>Pedal (cadence) <span class="val" data-cadv></span></h3>
    <div class="row"><input type="range" min="0" max="120" step="1" value="70" data-cad aria-label="Cadence, pedal revolutions per minute"></div>
    <div class="row">
      <button type="button" class="btn" data-cadm title="Decrease cadence by 5 (−)">−5</button>
      <button type="button" class="btn" data-cadp title="Increase cadence by 5 (+)">+5</button>
      <span class="grow"></span>
      <button type="button" class="btn" data-pause title="Pause (Space)">Pause</button>
    </div>

    <h3>Time scale</h3>
    <div class="seg" data-g="ts">${TIME_SCALES.map((t) => `<button type="button" class="btn" data-ts="${t.v}">${t.label}</button>`).join('')}</div>
    <p class="muted">Only the animation is slowed; the physical values shown are real. At 1× speed, wheel spokes may appear to flicker due to the stroboscopic effect.</p>

    <h3>Exploded view <span class="val" data-exv></span></h3>
    <div class="row">
      <input type="range" min="0" max="100" step="1" value="0" data-explode aria-label="Exploded view percentage">
    </div>
    <div class="row"><button type="button" class="btn wide" data-explbtn title="Toggle animation (E)">Toggle animation</button></div>

    <h3>View</h3>
    <div class="toggles">
      <label><input type="checkbox" data-opt="labels"> Labels <kbd>L</kbd></label>
      <label><input type="checkbox" data-opt="frame"> Frame (bicycle frame)</label>
      <label><input type="checkbox" data-opt="ground"> Ground</label>
      <label><input type="checkbox" data-opt="chainColor"> Chain run colors (schematic)</label>
    </div>
    <div class="legend">
      <span><i class="sw" style="background:#f97316"></i>Orange: pull run (carries the pedal force; schematic color)</span>
      <span><i class="sw" style="background:#3b82f6"></i>Blue: return run</span>
      <span><i class="sw" style="background:#fde68a"></i>Bright: marked link</span>
    </div>

    <h3>Camera</h3>
    <div class="cams">${CAMERAS.map((c) => `<button type="button" class="btn" data-cam="${c.id}">${c.label}<kbd>${c.key}</kbd></button>`).join('')}</div>

    <h3>Guide</h3>
    <button type="button" class="btn primary wide" data-tour>How it works (step by step)</button>

    <h3>Shortcuts</h3>
    <p class="muted">↑ / ↓ rear gear · ← / → front gear · + / − cadence · Space pause · E exploded view · L labels · 1–6 camera · Esc close guide</p>
  </div>
</aside>

<aside class="panel panel-right" data-panel="right" aria-label="Readouts">
  <header class="ph"><h2>Readouts</h2><button class="pc" type="button" data-collapse="right" aria-label="Hide readouts" title="Hide">›</button></header>
  <div class="pb">
    <div class="speed"><span class="speed-v" data-spd>–</span><span class="speed-u">km/h</span></div>
    <div class="gearline" data-gearline></div>
    <div class="status" data-status></div>

    <h3>Calculation flow</h3>
    <ol class="flow">
      <li class="fstep"><div class="k">Pedal</div><div class="v" data-f-cad>–</div></li>
      <li class="farrow" data-fa1></li>
      <li class="fstep"><div class="k">Chain</div><div class="v" data-f-links>–</div><div class="d" data-f-chain></div></li>
      <li class="farrow" data-fa2></li>
      <li class="fstep"><div class="k">Rear wheel</div><div class="v" data-f-wheel>–</div></li>
      <li class="farrow" data-fa3></li>
      <li class="fstep"><div class="k">Speed</div><div class="v" data-f-kmh>–</div></li>
    </ol>

    <h3>Ratio and geometry</h3>
    <dl class="metrics">
      <dt>Gear ratio (Nf / Nr)</dt><dd data-m-ratio>–</dd>
      <dt>Development</dt><dd data-m-dev>–</dd>
      <dt>Chainline angle</dt><dd data-m-cl>–</dd>
      <dt>Derailleur cage angle</dt><dd data-m-cage>–</dd>
      <dt>Chain</dt><dd data-m-links>–</dd>
      <dt>Chain length</dt><dd data-m-clen>–</dd>
      <dt>Path length</dt><dd data-m-plen>–</dd>
    </dl>
    <div class="warn" data-cross hidden></div>

    <h3>Gear table <span class="val" data-tcad></span></h3>
    <div class="gt-wrap">
      <table class="gtable">
        <thead><tr><th></th>${CASS.map((n) => `<th>${n}</th>`).join('')}</tr></thead>
        <tbody>${FRONT.map((nf, f) => `<tr><th>${nf}</th>${CASS.map((nr, r) => `<td><button type="button" class="gc${CROSS[f][r] ? ' cross' : ''}" data-gf="${f}" data-gr="${r}" title="${nf} teeth front, ${nr} teeth rear${CROSS[f][r] ? ' (cross-chained)' : ''}"><span class="gr"></span><span class="gk"></span></button></td>`).join('')}</tr>`).join('')}</tbody>
      </table>
    </div>
    <p class="muted">Rows: front chainring. Columns: rear cog. Each cell shows the gear ratio and speed in km/h at the current cadence. Dashed border: cross-chained (the chain runs at a steep angle; friction and wear increase).</p>

    <details class="verify" data-verify>
      <summary>Calculation / Verification</summary>
      <div class="vbody" data-vbody></div>
      <div class="row" style="margin-top:10px"><button type="button" class="btn" data-reset>Reset measurement</button></div>
    </details>
  </div>
</aside>

<button type="button" class="btn reopen reopen-left" data-open="left">Controls ›</button>
<button type="button" class="btn reopen reopen-right" data-open="right">‹ Readouts</button>

<nav class="tabbar" aria-label="Panels">
  <button type="button" class="btn" data-tab="left">Controls</button>
  <button type="button" class="btn" data-tab="right">Readouts</button>
  <button type="button" class="btn" data-tour-open>How it works</button>
</nav>

<div class="tour" data-tour-card hidden role="dialog" aria-label="How it works guide">
  <div class="tour-top"><span data-tcount></span><button type="button" class="pc" data-tclose aria-label="Close guide" title="Close (Esc)">×</button></div>
  <h3 class="tour-title" data-ttitle></h3>
  <p class="tour-text" data-ttext></p>
  <div class="row">
    <button type="button" class="btn" data-tprev>Back</button>
    <span class="grow"></span>
    <button type="button" class="btn primary" data-tnext>Next</button>
  </div>
</div>
`;

  const q = (sel) => root.querySelector(sel);
  const qa = (sel) => Array.from(root.querySelectorAll(sel));
  const leftEl = q('[data-panel="left"]');
  const rightEl = q('[data-panel="right"]');
  const tourEl = q('[data-tour-card]');
  const tabbarEl = q('.tabbar');
  const frontBtns = qa('[data-front]');
  const rearBtns = qa('[data-rear]');
  const tsBtns = qa('[data-ts]');
  const camBtns = qa('[data-cam]');
  const cadEl = q('[data-cad]');
  const cadV = q('[data-cadv]');
  const pauseBtn = q('[data-pause]');
  const explEl = q('[data-explode]');
  const explV = q('[data-exv]');
  const optEls = qa('[data-opt]');
  const spd = q('[data-spd]');
  const gearline = q('[data-gearline]');
  const statusEl = q('[data-status]');
  const fCad = q('[data-f-cad]');
  const fLinks = q('[data-f-links]');
  const fChain = q('[data-f-chain]');
  const fWheel = q('[data-f-wheel]');
  const fKmh = q('[data-f-kmh]');
  const fa1 = q('[data-fa1]');
  const fa2 = q('[data-fa2]');
  const fa3 = q('[data-fa3]');
  const mRatio = q('[data-m-ratio]');
  const mDev = q('[data-m-dev]');
  const mCl = q('[data-m-cl]');
  const mCage = q('[data-m-cage]');
  const mLinks = q('[data-m-links]');
  const mClen = q('[data-m-clen]');
  const mPlen = q('[data-m-plen]');
  const crossEl = q('[data-cross]');
  const tcad = q('[data-tcad]');
  const gcells = qa('.gc').map((el) => ({ el, f: +el.dataset.gf, r: +el.dataset.gr, gr: el.querySelector('.gr'), gk: el.querySelector('.gk') }));
  const verifyEl = q('[data-verify]');
  const vbody = q('[data-vbody]');
  const tcount = q('[data-tcount]');
  const ttitle = q('[data-ttitle]');
  const ttext = q('[data-ttext]');
  const tprev = q('[data-tprev]');
  const tnext = q('[data-tnext]');

  // ---------- local state ----------
  const opts = { labels: true, frame: true, ground: true, chainColor: true };
  let leftCollapsed = false;
  let rightCollapsed = false;
  let narrowTab = null; // 'left' | 'right' | null (dar ekranda)
  let lastCam = 'genel';
  let tourOpen = false;
  let tourIdx = 0;
  let tourSaved = null;
  let tourDemoDone = false;
  let exAnim = null;
  let exRaf = 0;
  let lastVerify = '';
  let lastState = null;
  const mq = window.matchMedia ? window.matchMedia(NARROW_MQ) : { matches: false };

  // ---------- layout state ----------
  function isNarrow() { return root.classList.contains('narrow'); }

  function applyLayout() {
    const narrow = mq.matches;
    root.classList.toggle('narrow', narrow);
    if (!narrow) narrowTab = null;
    leftEl.classList.toggle('open', narrow && narrowTab === 'left');
    rightEl.classList.toggle('open', narrow && narrowTab === 'right');
    leftEl.classList.toggle('collapsed', !narrow && leftCollapsed);
    rightEl.classList.toggle('collapsed', !narrow && rightCollapsed);
    q('[data-open="left"]').classList.toggle('show', !narrow && leftCollapsed);
    q('[data-open="right"]').classList.toggle('show', !narrow && rightCollapsed);
    tabbarEl.querySelectorAll('[data-tab]').forEach((b) => setPressed(b, b.dataset.tab === narrowTab));
    computeInsets();
  }

  function computeInsets() {
    const ins = { left: 0, right: 0, top: 0, bottom: 0 };
    const visible = (el) => el && el.getClientRects().length > 0;
    const W = window.innerWidth;
    const H = window.innerHeight;
    if (isNarrow()) {
      const tabH = visible(tabbarEl) ? tabbarEl.getBoundingClientRect().height : 0;
      const drawerH = (visible(leftEl) || visible(rightEl))
        ? Math.max(visible(leftEl) ? leftEl.getBoundingClientRect().height : 0, visible(rightEl) ? rightEl.getBoundingClientRect().height : 0)
        : 0;
      // Guide card is on top: bottom spacing covers only the drawer + tab bar
      ins.bottom = Math.round(drawerH + 66);
      if (tourOpen && visible(tourEl)) ins.top = Math.round(tourEl.getBoundingClientRect().bottom + 8);
    } else {
      if (visible(leftEl)) ins.left = Math.round(leftEl.getBoundingClientRect().right + 12);
      if (visible(rightEl)) ins.right = Math.round(W - rightEl.getBoundingClientRect().left + 12);
      if (tourOpen && visible(tourEl)) ins.top = Math.round(tourEl.getBoundingClientRect().bottom + 12);
    }
    if (scene && scene.setViewInsets) scene.setViewInsets(ins);
  }

  function togglePanel(which) {
    if (isNarrow()) {
      narrowTab = narrowTab === which ? null : which;
    } else if (which === 'left') {
      leftCollapsed = !leftCollapsed;
    } else {
      rightCollapsed = !rightCollapsed;
    }
    applyLayout();
  }

  // ---------- camera ----------
  function setCam(name, instant) {
    lastCam = name;
    scene.setCamera(name, !!instant);
    camBtns.forEach((b) => setPressed(b, b.dataset.cam === name));
  }

  // ---------- explode animation ----------
  function exStep(now) {
    exRaf = 0;
    if (!exAnim) return;
    const k = Math.min(1, (now - exAnim.t0) / exAnim.dur);
    const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
    sim.setExplode(exAnim.from + (exAnim.to - exAnim.from) * e);
    if (k < 1) exRaf = requestAnimationFrame(exStep);
    else exAnim = null;
  }
  function animateExplode(to) {
    const s = sim.getState();
    exAnim = { from: s.explode, to: to, t0: performance.now(), dur: 700 };
    if (!exRaf) exRaf = requestAnimationFrame(exStep);
  }
  function stopExplodeAnim() {
    exAnim = null;
  }

  // ---------- actions ----------
  function setCadence(v) {
    sim.setCadence(clamp(Math.round(v), 0, 120));
  }
  function togglePause() {
    sim.setPaused(!sim.getState().paused);
  }
  function toggleExplode() {
    const s = sim.getState();
    animateExplode(s.explode > 0.5 ? 0 : 1);
  }
  function setOpt(name, on) {
    opts[name] = !!on;
    scene.setOption(name, !!on);
    optEls.forEach((el) => { if (el.dataset.opt === name) el.checked = !!on; });
  }

  // ---------- guide ----------
  function renderTour() {
    const step = TOUR[tourIdx];
    setText(tcount, `Guide · ${tourIdx + 1} / ${TOUR.length}`);
    setText(ttitle, step.title);
    setText(ttext, step.text);
    tprev.disabled = tourIdx === 0;
    tnext.textContent = tourIdx === TOUR.length - 1 ? 'Finish' : 'Next';
  }
  function goTour(i) {
    tourIdx = clamp(i, 0, TOUR.length - 1);
    const step = TOUR[tourIdx];
    setCam(step.cam, false);
    sim.setTimeScale(TOUR_TS);
    if (step.demo && !tourDemoDone) {
      tourDemoDone = true;
      sim.requestShift('rear', 1);
    }
    renderTour();
  }
  function openTour() {
    if (tourOpen) return;
    const s = sim.getState();
    tourSaved = { ts: s.timeScale, paused: s.paused, fi: s.targetFi, ri: s.targetRi, cam: lastCam };
    tourOpen = true;
    tourDemoDone = false;
    tourEl.hidden = false;
    if (isNarrow()) { narrowTab = null; applyLayout(); }
    goTour(0);
    computeInsets();
  }
  function closeTour() {
    if (!tourOpen) return;
    tourOpen = false;
    tourEl.hidden = true;
    const saved = tourSaved;
    tourSaved = null;
    if (saved) {
      sim.setTimeScale(saved.ts);
      sim.setPaused(saved.paused);
      if (tourDemoDone) sim.gotoGear(saved.fi, saved.ri);
      setCam(saved.cam, false);
    }
    tourDemoDone = false;
    computeInsets();
  }

  // ---------- events ----------
  frontBtns.forEach((b) => b.addEventListener('click', () => {
    sim.gotoGear(+b.dataset.front, sim.getState().targetRi);
  }));
  rearBtns.forEach((b) => b.addEventListener('click', () => {
    sim.gotoGear(sim.getState().targetFi, +b.dataset.rear);
  }));
  q('[data-harder]').addEventListener('click', () => sim.requestShift('rear', -1));
  q('[data-easier]').addEventListener('click', () => sim.requestShift('rear', 1));

  cadEl.addEventListener('input', () => { setCadence(+cadEl.value); });
  q('[data-cadm]').addEventListener('click', () => setCadence(sim.getState().targetCadence - 5));
  q('[data-cadp]').addEventListener('click', () => setCadence(sim.getState().targetCadence + 5));
  pauseBtn.addEventListener('click', togglePause);

  tsBtns.forEach((b) => b.addEventListener('click', () => sim.setTimeScale(+b.dataset.ts)));

  explEl.addEventListener('input', () => {
    stopExplodeAnim();
    sim.setExplode(+explEl.value / 100);
  });
  q('[data-explbtn]').addEventListener('click', toggleExplode);

  optEls.forEach((el) => el.addEventListener('change', () => setOpt(el.dataset.opt, el.checked)));
  camBtns.forEach((b) => b.addEventListener('click', () => setCam(b.dataset.cam, false)));

  q('[data-tour]').addEventListener('click', openTour);
  q('[data-tour-open]').addEventListener('click', openTour);
  tprev.addEventListener('click', () => goTour(tourIdx - 1));
  tnext.addEventListener('click', () => {
    if (tourIdx >= TOUR.length - 1) closeTour();
    else goTour(tourIdx + 1);
  });
  q('[data-tclose]').addEventListener('click', closeTour);

  q('[data-reset]').addEventListener('click', () => sim.resetCounters()); // counters + independent measurement

  qa('[data-collapse]').forEach((b) => b.addEventListener('click', () => togglePanel(b.dataset.collapse)));
  qa('[data-open]').forEach((b) => b.addEventListener('click', () => togglePanel(b.dataset.open)));
  tabbarEl.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => togglePanel(b.dataset.tab)));

  gcells.forEach((c) => c.el.addEventListener('click', () => sim.gotoGear(c.f, c.r)));

  // Keyboard shortcuts. When focus is on a button, slider or checkbox, conflicting keys fall back to native behavior.
  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target;
    const tag = t && t.tagName;
    const type = tag === 'INPUT' ? (t.type || '') : '';
    if (tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (tag === 'INPUT' && !['range', 'checkbox', 'radio', 'button'].includes(type)) return;
    const isSlider = type === 'range';
    const isControl = tag === 'BUTTON' || type === 'checkbox' || type === 'radio' || isSlider;
    const k = e.key;

    // Arrow keys always shift gears (even when a slider has focus); the handled key's default action is prevented.
    switch (k) {
      case 'ArrowUp': e.preventDefault(); sim.requestShift('rear', -1); return;
      case 'ArrowDown': e.preventDefault(); sim.requestShift('rear', 1); return;
      case 'ArrowLeft': e.preventDefault(); sim.requestShift('front', 1); return;
      case 'ArrowRight': e.preventDefault(); sim.requestShift('front', -1); return;
      case '+': case '=': setCadence(sim.getState().targetCadence + 5); return;
      case '-': case '_': setCadence(sim.getState().targetCadence - 5); return;
      case ' ':
        if (isControl) return;
        e.preventDefault();
        if (!e.repeat) togglePause();
        return;
      case 'e': case 'E':
        if (!e.repeat) toggleExplode();
        return;
      case 'l': case 'L':
        if (!e.repeat) setOpt('labels', !opts.labels);
        return;
      case 'Escape':
        if (tourOpen) closeTour();
        return;
      default:
        break;
    }
    if (k >= '1' && k <= '6' && k.length === 1) {
      const cam = CAMERAS[+k - 1];
      if (cam) setCam(cam.id, false);
    }
  });

  window.addEventListener('resize', () => applyLayout());
  if (mq.addEventListener) mq.addEventListener('change', () => applyLayout());
  else if (mq.addListener) mq.addListener(() => applyLayout());
  if (window.ResizeObserver) {
    const ro = new ResizeObserver(() => computeInsets());
    [leftEl, rightEl, tourEl, tabbarEl].forEach((el) => ro.observe(el));
  }

  // ---------- startup ----------
  setCam('genel', true);
  Object.keys(opts).forEach((k) => setOpt(k, opts[k]));
  applyLayout();

  // ---------- update ----------
  function verifyHtml(st) {
    const m = st.metrics || {};
    // During a gear shift, the displayed values use the same effective (blended) tooth counts as the metrics.
    const shifting = !!st.shifting;
    const Nf = shifting ? st.NfEff : FRONT[st.fi];
    const Nr = shifting ? st.NrEff : CASS[st.ri];
    const ratio = Nf / Nr;
    const shiftNote = shifting
      ? `<div class="fx"><b>Gear shift in progress</b> · target gear: ${FRONT[st.targetFi]} front × ${CASS[st.targetRi]} rear · instantaneous effective Nf = ${fmt(Nf, 2)}, Nr = ${fmt(Nr, 2)}</div>`
      : '';
    const cad = st.cadence;
    const lps = (cad / 60) * Nf;
    const vch = (lps * PITCH) / 1000;
    const wrpm = cad * ratio;
    const kmh = (wrpm * WHEEL_M * 60) / 1000;
    const rf = pitchR(Nf);
    const rr = pitchR(Nr);

    const MEAS_TOL = 0.5; // percent: maximum accepted deviation between measurement and theory
    const info = m.measureInfo || {};
    const measLine = (label, meas, teo, unit, dec) => {
      if (typeof meas !== 'number' || typeof teo !== 'number') {
        return `<div class="fx">${label}: <b>measuring…</b> <span class="muted">(${info.reason || 'waiting'})</span></div>`;
      }
      const err = ((meas - teo) / teo) * 100;
      const within = Math.abs(err) <= MEAS_TOL;
      return `<div class="fx">${label}: ${fmt(meas, dec)}${unit} · theoretical ${fmt(teo, dec)}${unit} · deviation ${fmt(err, 3)}% ${within ? '<span class="ok">✓</span>' : '<span class="bad">✗</span>'}</div>`;
    };
    const qLine = measLine('Ratio (rear angular velocity / front angular velocity)', m.measuredRatio, ratio, '', 4);
    const vLine = measLine('Chain speed', m.measuredChainSpeed, m.chainSpeed, ' m/s', 4);
    const winLine = `<div class="fx">Measurement window: ${fmt(info.span || 0, 2)} s · ${info.crossings || 0} link crossings</div>`;

    const lenDiff = (typeof m.chainLengthMm === 'number' && typeof m.pathLengthMm === 'number')
      ? m.chainLengthMm - m.pathLengthMm : NaN;

    return `
<h4>Formulas (with instantaneous values)</h4>
${shiftNote}
<div class="fx">Ratio = Nf / Nr = ${Nf} / ${Nr} = ${fmt(ratio, 3)}</div>
<div class="fx">Development = ratio × ${fmt(WHEEL_M, 3)} m = ${fmt(ratio, 3)} × ${fmt(WHEEL_M, 3)} = ${fmt(m.devM, 3)} m/rev</div>
<div class="fx">Link rate = cadence/60 × Nf = ${fmt(cad, 0)}/60 × ${Nf} = ${fmt(lps, 2)} links/s</div>
<div class="fx">Chain speed = links/s × ${fmt(PITCH, 1)} mm = ${fmt(vch, 3)} m/s</div>
<div class="fx">Wheel rpm = cadence × ratio = ${fmt(cad, 0)} × ${fmt(ratio, 3)} = ${fmt(wrpm, 1)} rpm</div>
<div class="fx">Speed = wheel rpm × ${fmt(WHEEL_M, 3)} m × 60 / 1000 = ${fmt(kmh, 2)} km/h</div>
<div class="fx">Pitch radius R = p / (2 · sin(π/N)); front R = ${fmt(rf, 2)} mm (N = ${Nf}), rear R = ${fmt(rr, 2)} mm (N = ${Nr}) [p = ${fmt(PITCH, 1)} mm]</div>
<div class="fx">Chain length = link count × ${fmt(PITCH, 1)} mm = ${m.nLinks ?? '–'} × ${fmt(PITCH, 1)} = ${fmt(m.chainLengthMm, 1)} mm</div>
<p class="muted" style="margin-top:6px">Path length: the sum of the straight segments and the arcs around the sprockets and pulleys. Each pitch arc spans an angle of 2π/N, and its chord is p = 12.7 mm. Arc length per chain unit is calculated as N·p·(wrap angle)/2π. This value is smaller than the product of the true pin radius R = p/(2·sin(π/N)) and the angle (about 1.4% for an 11-tooth gear). Chain length is constant; the difference (currently ${fmt(lenDiff, 1)} mm) only shows solver consistency. Tension or spring is not simulated in this model.</p>

<h4>Independent measurement (drawn pins only)</h4>
${winLine}
${vLine}
${qLine}
<p class="muted" style="margin-top:6px">What is measured: the positions of the chain pins drawn on screen. Chain speed is found from the number of pins crossing a fixed vertical line on the upper run (each crossing is 12.7 mm) and the time between crossings. The ratio is found from the angular velocities of the pins around the cassette center (0,0) and the rear hub (BB); the rear/front ratio must equal Nf/Nr. Crank and wheel angles, which come from the integrator, are not used in this measurement. This is not a measurement of a real bicycle: it checks the consistency of the shape the simulation draws. During a gear shift, while cadence is changing, and while cadence is ~0, the measurement stops and restarts automatically. Tolerance: ${MEAS_TOL}%.</p>
<p class="muted" style="margin-top:6px">Simulation counters (not evidence): crank revs ${fmt(m.crankRevs, 2)}, wheel revs ${fmt(m.wheelRevs, 2)}.</p>

<h4>Assumptions</h4>
<ul>
  <li>The wheel is always tied to the pedals; there is no coasting.</li>
  <li>There is no slip at the tire.</li>
  <li>The transmission is ideal and lossless; friction and chain stretch are ignored.</li>
</ul>`;
  }

  function update(state) {
    const st = state || {};
    const m = st.metrics || {};
    const Nf = FRONT[st.fi];
    const Nr = CASS[st.ri];

    // Gear buttons
    frontBtns.forEach((b) => setPressed(b, +b.dataset.front === st.targetFi));
    rearBtns.forEach((b) => setPressed(b, +b.dataset.rear === st.targetRi));
    setText(gearline, `Front ${FRONT[st.targetFi]} teeth · Rear ${CASS[st.targetRi]} teeth`);

    // Cadence and time
    if (document.activeElement !== cadEl) cadEl.value = String(Math.round(st.targetCadence || 0));
    setText(cadV, `${fmt(st.targetCadence, 0)} rpm`);
    tsBtns.forEach((b) => setPressed(b, Math.abs(+b.dataset.ts - st.timeScale) < 1e-6));

    // Pause
    const paused = !!st.paused;
    setText(pauseBtn, paused ? 'Resume' : 'Pause');
    pauseBtn.classList.toggle('on', paused);
    pauseBtn.setAttribute('aria-pressed', paused ? 'true' : 'false');

    // Exploded view
    const ex = clamp(st.explode || 0, 0, 1);
    if (document.activeElement !== explEl) explEl.value = String(Math.round(ex * 100));
    setText(explV, `${Math.round(ex * 100)}%`);

    // Camera and options
    camBtns.forEach((b) => setPressed(b, b.dataset.cam === lastCam));

    // Readout
    setText(spd, fmt(m.speedKmh, 1));

    // Status line
    let sCls = 'status';
    let sTxt = 'Gear ready';
    if (st.shifting) {
      sCls = 'status busy';
      sTxt = `Shifting… (${st.shifting.which === 'front' ? 'front chainring' : 'rear cog'})`;
    } else if (st.waitingForPedal) {
      sCls = 'status wait';
      sTxt = 'Pedal to shift';
    }
    const qn = Array.isArray(st.queued) ? st.queued.length : (Number(st.queued) || 0);
    if (qn > 0) sTxt += ' · gear queued';
    if (statusEl.className !== sCls) statusEl.className = sCls;
    setText(statusEl, sTxt);

    // Calculation flow
    setText(fCad, `${fmt(st.cadence, 0)} rpm`);
    setText(fa1, `× ${Nf} teeth (front chainring)`);
    setText(fLinks, `${fmt(m.linksPerSec, 2)} links/s`);
    setText(fChain, `${fmt(m.chainSpeed, 3)} m/s chain speed`);
    setText(fa2, `÷ ${Nr} teeth (rear cog)`);
    setText(fWheel, `${fmt(m.wheelRpm, 1)} rpm`);
    setText(fa3, `× ${fmt(WHEEL_M, 3)} m (wheel circumference)`);
    setText(fKmh, `${fmt(m.speedKmh, 1)} km/h`);

    // Ratio and geometry
    setText(mRatio, `${fmt(m.ratio, 3)} (${Nf}/${Nr})`);
    setText(mDev, `${fmt(m.devM, 3)} m/rev`);
    setText(mCl, `${fmt(m.chainlineDeg, 2)}°`);
    const d = st.derailleur || {};
    setText(mCage, typeof d.cageAngle === 'number' ? `${fmt(deg(d.cageAngle), 1)}°` : '–');
    setText(mLinks, `${m.nLinks ?? '–'} links`);
    setText(mClen, `${fmt(m.chainLengthMm, 1)} mm`);
    const diff = (typeof m.chainLengthMm === 'number' && typeof m.pathLengthMm === 'number')
      ? m.chainLengthMm - m.pathLengthMm : NaN;
    setText(mPlen, `${fmt(m.pathLengthMm, 1)} mm (diff ${fmt(diff, 1)} mm)`);
    const cw = m.crossWarning || '';
    crossEl.hidden = !cw;
    setText(crossEl, cw);

    // Gear table
    setText(tcad, `${fmt(st.cadence, 0)} rpm`);
    gcells.forEach((c) => {
      const nf = FRONT[c.f];
      const nr = CASS[c.r];
      const kmh = Core.metricsFor(nf, nr, st.cadence || 0).speedKmh;
      setText(c.gr, fmt(nf / nr, 2));
      setText(c.gk, fmt(kmh, 1));
      const cur = c.f === st.targetFi && c.r === st.targetRi;
      c.el.classList.toggle('cur', cur);
      c.el.setAttribute('aria-pressed', cur ? 'true' : 'false');
    });

    // Verification (only when open)
    if (verifyEl.open) {
      const html = verifyHtml(st);
      if (html !== lastVerify) { vbody.innerHTML = html; lastVerify = html; }
    }
  }

  // Keep the last state so the verification panel can fill in immediately when opened.
  verifyEl.addEventListener('toggle', () => {
    lastVerify = '';
    if (verifyEl.open && lastState) update(lastState);
  });

  return {
    update: (state) => {
      lastState = state;
      update(state);
    },
  };
}
