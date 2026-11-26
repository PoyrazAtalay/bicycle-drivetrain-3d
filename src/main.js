function main() {
  const sceneEl = document.getElementById('scene');
  const uiEl = document.getElementById('ui');

  const sim = Core.createSim();
  const scene = createScene3D({ THREE: THREE, OrbitControls: OrbitControls, RoomEnvironment: RoomEnvironment }, Core, sceneEl);
  const ui = createUI(Core, sim, scene, uiEl);

  window.addEventListener('resize', () => scene.resize());

  window.__sim = {
    getState: () => sim.getState(),
    setGear: (fi, ri) => sim.gotoGear(fi, ri),
    setCadence: (v) => sim.setCadence(v),
    setTimeScale: (x) => sim.setTimeScale(x),
    setExplode: (v) => sim.setExplode(v),
    setCamera: (name, instant) => scene.setCamera(name, instant),
    step(dt) {
      // Split large steps into 0.02 s sub-steps for stability.
      let left = dt;
      while (left > 1e-9) {
        const h = Math.min(0.02, left);
        sim.step(h);
        left -= h;
      }
      scene.update(sim.getState(), dt);
      scene.render();
    },
    scene: scene,
  };

  scene.render();
  const boot = document.getElementById('boot');
  if (boot) boot.remove();
  window.__ready = true;

  let last = performance.now();
  let uiAcc = 0;
  function frame(now) {
    let dt = (now - last) / 1000;
    last = now;
    if (!(dt > 0)) dt = 0;
    if (dt > 0.1) dt = 0.1;

    sim.step(dt);
    const state = sim.getState();
    scene.update(state, dt);
    scene.render();

    // DOM text is updated at roughly 12 Hz.
    uiAcc += dt;
    if (uiAcc >= 1 / 12) {
      uiAcc = 0;
      ui.update(state);
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

main();
