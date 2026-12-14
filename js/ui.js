/* UI wiring: sliders, stats, pause, replay, sound, fullscreen and the
   end-of-run overlay. */
(function (SP) {
  'use strict';

  function UI(world, renderer, audio) {
    this.world = world;
    this.renderer = renderer;
    this.audio = audio;
    this.paused = false;
    this.lastStats = 0;
    this.overlayShown = false;
    this.el = {};
    this.bind();
    this.syncControls();
  }

  UI.prototype.$ = function (id) {
    return document.getElementById(id);
  };

  UI.prototype.bind = function () {
    const self = this;
    const w = this.world;

    this.el.preset = this.$('preset');
    this.el.g = this.$('g');
    this.el.gOut = this.$('g-out');
    this.el.r0 = this.$('r0');
    this.el.r0Out = this.$('r0-out');
    this.el.periodA = this.$('period-a');
    this.el.periodAOut = this.$('period-a-out');
    this.el.periodB = this.$('period-b');
    this.el.periodBOut = this.$('period-b-out');
    this.el.speed = this.$('speed');
    this.el.speedOut = this.$('speed-out');
    this.el.maxBalls = this.$('max-balls');
    this.el.maxBallsOut = this.$('max-balls-out');
    this.el.simSpeed = this.$('sim-speed');
    this.el.simSpeedOut = this.$('sim-speed-out');
    this.el.statBalls = this.$('stat-balls');
    this.el.statFill = this.$('stat-fill');
    this.el.statSplits = this.$('stat-splits');
    this.el.statState = this.$('stat-state');
    this.el.progressFill = this.$('progress-fill');
    this.el.progressText = this.$('progress-text');
    this.el.paused = this.$('paused');
    this.el.overlay = this.$('break-overlay');
    this.el.breakSplits = this.$('break-splits');
    this.el.breakBalls = this.$('break-balls');
    this.el.breakFill = this.$('break-fill');
    this.el.breakTime = this.$('break-time');
    this.el.warning = this.$('warning');
    this.el.pauseBtn = this.$('pause');
    this.el.replayBtn = this.$('replay');
    this.el.breakReplayBtn = this.$('break-replay');
    this.el.soundBtn = this.$('sound');
    this.el.fullscreenBtn = this.$('fullscreen');

    this.el.preset.addEventListener('change', function () {
      const name = this.value;
      w.cfg.preset = name;
      const preset = SP.PRESETS[name];
      if (preset) {
        if (preset.periodA != null) w.cfg.periodA = preset.periodA;
        if (preset.periodB != null) w.cfg.periodB = preset.periodB;
        if (preset.r0 != null) w.cfg.r0 = preset.r0;
      }
      self.replay();
    });
    this.el.g.addEventListener('input', function () {
      const v = parseFloat(this.value);
      w.cfg.g = v;
      self.el.gOut.textContent = v.toFixed(2);
    });
    this.el.r0.addEventListener('input', function () {
      const v = parseFloat(this.value);
      w.cfg.r0 = v;
      self.el.r0Out.textContent = String(Math.round(v));
    });
    this.el.periodA.addEventListener('input', function () {
      const v = parseFloat(this.value);
      w.cfg.periodA = v;
      self.el.periodAOut.textContent = v.toFixed(1) + 's';
    });
    this.el.periodB.addEventListener('input', function () {
      const v = parseFloat(this.value);
      w.cfg.periodB = v;
      self.el.periodBOut.textContent = v.toFixed(1) + 's';
    });
    this.el.speed.addEventListener('input', function () {
      const v = parseFloat(this.value);
      w.setSpeed(v);
      self.el.speedOut.textContent = v.toFixed(2) + 'x';
    });
    this.el.maxBalls.addEventListener('input', function () {
      const v = parseInt(this.value, 10);
      w.cfg.maxBalls = v;
      self.el.maxBallsOut.textContent = String(v);
    });
    this.el.simSpeed.addEventListener('input', function () {
      const v = parseFloat(this.value);
      w.cfg.simSpeed = v;
      self.el.simSpeedOut.textContent = v.toFixed(2) + 'x';
    });

    this.el.pauseBtn.addEventListener('click', function () { self.togglePause(); });
    this.el.replayBtn.addEventListener('click', function () { self.replay(); });
    this.el.breakReplayBtn.addEventListener('click', function () { self.replay(); });
    this.el.soundBtn.addEventListener('click', function () {
      self.audio.unlock();
      self.audio.setEnabled(!self.audio.enabled);
      self.syncSound();
    });
    this.el.fullscreenBtn.addEventListener('click', function () { self.toggleFullscreen(); });

    document.addEventListener('pointerdown', function () { self.audio.unlock(); }, { passive: true });
    document.addEventListener('keydown', function (e) {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'BUTTON')) return;
      if (e.code === 'Space') { e.preventDefault(); self.togglePause(); }
      else if (e.key === 'r' || e.key === 'R') { self.replay(); }
      else if (e.key === 'f' || e.key === 'F') { self.toggleFullscreen(); }
      else if (e.key === 's' || e.key === 'S') {
        self.audio.unlock();
        self.audio.setEnabled(!self.audio.enabled);
        self.syncSound();
      }
    });
    document.addEventListener('fullscreenchange', function () { self.syncFullscreen(); });
  };

  UI.prototype.syncControls = function () {
    const cfg = this.world.cfg;
    this.el.g.value = cfg.g;
    this.el.gOut.textContent = cfg.g.toFixed(2);
    this.el.r0.value = cfg.r0;
    this.el.r0Out.textContent = String(Math.round(cfg.r0));
    this.el.preset.value = cfg.preset;
    this.el.periodA.value = cfg.periodA;
    this.el.periodAOut.textContent = cfg.periodA.toFixed(1) + 's';
    this.el.periodB.value = cfg.periodB;
    this.el.periodBOut.textContent = cfg.periodB.toFixed(1) + 's';
    this.el.speed.value = cfg.speed;
    this.el.speedOut.textContent = cfg.speed.toFixed(2) + 'x';
    this.el.maxBalls.value = cfg.maxBalls;
    this.el.maxBallsOut.textContent = String(cfg.maxBalls);
    this.el.simSpeed.value = cfg.simSpeed;
    this.el.simSpeedOut.textContent = cfg.simSpeed.toFixed(2) + 'x';
    this.syncSound();
    this.syncFullscreen();
  };

  UI.prototype.syncSound = function () {
    this.el.soundBtn.textContent = this.audio.enabled ? '声音：开' : '声音：关';
    this.el.soundBtn.classList.toggle('off', !this.audio.enabled);
  };

  UI.prototype.syncFullscreen = function () {
    const on = !!document.fullscreenElement;
    this.el.fullscreenBtn.textContent = on ? '退出全屏' : '全屏';
  };

  UI.prototype.togglePause = function () {
    this.paused = !this.paused;
    this.el.pauseBtn.textContent = this.paused ? '继续' : '暂停';
    this.el.paused.classList.toggle('show', this.paused);
  };

  UI.prototype.toggleFullscreen = function () {
    if (!document.fullscreenElement) {
      const el = document.documentElement;
      if (el.requestFullscreen) el.requestFullscreen().catch(function () {});
    } else {
      if (document.exitFullscreen) document.exitFullscreen().catch(function () {});
    }
  };

  UI.prototype.replay = function () {
    this.world.reset();
    this.renderer.reset();
    this.overlayShown = false;
    this.el.overlay.classList.remove('show');
    this.el.warning.classList.remove('show');
    this.paused = false;
    this.el.pauseBtn.textContent = '暂停';
    this.el.paused.classList.remove('show');
    this.syncControls();
    this.updateStats(true);
  };

  UI.prototype.updateStats = function (force) {
    const now = performance.now();
    if (!force && now - this.lastStats < 90) return;
    this.lastStats = now;

    const w = this.world;
    const st = w.getState();
    const balls = st.balls;
    const maxBalls = st.maxBalls;
    this.el.statBalls.textContent = balls + ' / ' + maxBalls;
    this.el.statFill.textContent = SP.formatPct(st.fill);
    this.el.statSplits.textContent = String(st.splits);

    let stateLabel = '运行';
    if (st.state === 'CRACKING') stateLabel = '开裂';
    else if (st.state === 'BROKEN') stateLabel = '破碎';
    else {
      let squeezed = false;
      for (let i = 0; i < w.balls.length; i++) {
        if (w.balls[i].state === 'SQUEEZED') { squeezed = true; break; }
      }
      if (squeezed) stateLabel = '挤压';
    }
    this.el.statState.textContent = stateLabel;
    this.el.statState.dataset.state = st.state;

    const pct = Math.min(100, st.fill * 100);
    this.el.progressFill.style.width = pct.toFixed(2) + '%';
    this.el.progressText.textContent = SP.formatPct(st.fill);

    if (st.maxBallsHit) this.el.warning.classList.add('show');
    else this.el.warning.classList.remove('show');

    if (st.showStats && !this.overlayShown) {
      this.overlayShown = true;
      this.el.breakSplits.textContent = String(st.splits);
      this.el.breakBalls.textContent = String(st.brokenBallCount || st.balls);
      this.el.breakFill.textContent = SP.formatPct(st.maxFill);
      this.el.breakTime.textContent = SP.formatTime(st.breakTime - st.startTime);
      this.el.overlay.classList.add('show');
      this.el.paused.classList.remove('show');
    }
    if (!st.showStats && this.overlayShown) {
      this.overlayShown = false;
      this.el.overlay.classList.remove('show');
    }
  };

  SP.UI = UI;
})(window.SP);
