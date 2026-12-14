/* Boot and the fixed-step animation loop. */
(function (SP) {
  'use strict';

  const config = SP.mergeConfig(SP.DEFAULTS, {});
  const canvas = document.getElementById('stage');
  const world = new SP.World(config);
  const renderer = new SP.Renderer(canvas);
  const audio = new SP.AudioEngine();
  audio.enabled = config.sound;
  const ui = new SP.UI(world, renderer, audio);

  let paused = false;
  let last = performance.now();
  let accumulator = 0;
  const MAX_STEP = 1 / 180;
  const MAX_SUBSTEPS = 24;

  function frame(now) {
    const realDt = Math.min(0.06, Math.max(0, (now - last) / 1000));
    last = now;

    if (!paused) {
      const scaled = realDt * Math.max(0.1, config.simSpeed) * world.timeScale;
      let remaining = scaled;
      let steps = 0;
      while (remaining > 1e-6 && steps < MAX_SUBSTEPS) {
        const dt = Math.min(remaining, MAX_STEP);
        world.step(dt);
        remaining -= dt;
        steps++;
      }
      accumulator = remaining;
    }

    audio.update(world);
    renderer.render(world, now / 1000);
    ui.updateStats(false);

    requestAnimationFrame(frame);
  }

  // The UI owns the pause state through its button; expose a bridge so the
  // main loop and the UI never disagree.
  const origToggle = ui.togglePause.bind(ui);
  ui.togglePause = function () {
    origToggle();
    paused = ui.paused;
    if (!paused) last = performance.now();
  };
  const origReplay = ui.replay.bind(ui);
  ui.replay = function () {
    origReplay();
    paused = false;
    last = performance.now();
    accumulator = 0;
  };

  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) last = performance.now();
  });

  // Public handle for debugging and automated verification.
  window.SP.app = {
    world: world,
    renderer: renderer,
    ui: ui,
    audio: audio,
    config: config,
    reset: function () { ui.replay(); },
    pause: function () { if (!ui.paused) ui.togglePause(); },
    resume: function () { if (ui.paused) ui.togglePause(); },
    fastForward: function (seconds) {
      const wasPaused = paused;
      paused = true;
      const st = world.fastForward(seconds || 5);
      paused = wasPaused;
      renderer.render(world, performance.now() / 1000);
      ui.updateStats(true);
      return st;
    },
    getState: function () { return world.getState(); }
  };

  requestAnimationFrame(frame);
})(window.SP);
