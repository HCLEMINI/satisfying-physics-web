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
    this.el.exportBtn = this.$('export');
    this.el.exportOverlay = this.$('export-overlay');
    this.el.exportPreview = this.$('export-preview');
    this.el.exportProgress = this.$('export-progress');
    this.el.exportStatus = this.$('export-status');
    this.el.exportCancel = this.$('export-cancel');
    this.el.toast = this.$('toast');
    this.exportPreviewCtx = this.el.exportPreview.getContext('2d');
    this.exporting = false;
    this.exportAbort = null;
    this.exportSupported = !!(SP.exporter && SP.exporter.isSupported());
    if (!this.exportSupported) {
      this.el.exportBtn.disabled = true;
      this.el.exportBtn.title = '当前浏览器不支持视频导出，请用 Chrome 或 Edge 打开。';
    }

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
    this.el.exportBtn.addEventListener('click', function () { self.startExport(); });
    this.el.exportCancel.addEventListener('click', function () { self.cancelExport(); });

    document.addEventListener('pointerdown', function () { self.audio.unlock(); }, { passive: true });
    document.addEventListener('keydown', function (e) {
      if (self.exporting) return;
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

  UI.prototype.startExport = async function () {
    if (this.exporting) return;
    if (!this.exportSupported) {
      this.showToast('当前浏览器不支持视频导出，请用 Chrome 或 Edge 打开。');
      return;
    }

    // 保存对话框必须在点击手势内弹出；用户取消则不导出，其他失败退回浏览器下载
    let saveHandle = null;
    if (typeof window.showSaveFilePicker === 'function') {
      try {
        saveHandle = await window.showSaveFilePicker({
          suggestedName: SP.exporter.fileName(),
          types: [{ description: 'MP4 视频', accept: { 'video/mp4': ['.mp4'] } }]
        });
      } catch (e) {
        if (e && e.name === 'AbortError') return;
        saveHandle = null;
      }
    }
    let writable = null;
    if (saveHandle) {
      try {
        writable = await saveHandle.createWritable();
      } catch (e) {
        saveHandle = null;
      }
    }

    this.exporting = true;
    this.wasPaused = this.paused;
    if (!this.paused) this.togglePause();
    this.el.paused.classList.remove('show');
    this.el.exportBtn.disabled = true;
    this.el.exportOverlay.classList.add('show');
    this.setExportProgress(0, writable ? '准备中…' : '准备中…（完成后由浏览器下载）');
    const self = this;
    this.exportAbort = new AbortController();
    SP.exporter.start(SP.app.config, {
      onProgress: function (p, world) {
        self.setExportProgress(
          p,
          '编码中 ' + Math.round(p * 100) + '% · ' + world.t.toFixed(1) + 's · ' + world.balls.length + ' 球'
        );
      },
      onPreview: function (canvas) {
        self.exportPreviewCtx.drawImage(
          canvas, 0, 0, self.el.exportPreview.width, self.el.exportPreview.height
        );
      },
      onStatus: function (text) {
        self.el.exportStatus.textContent = text;
      },
      onWarning: function (msg) {
        self.showToast(msg);
      },
      onDone: async function () {
        self.finishExport();
        if (!saveHandle) {
          self.showToast('竖屏视频已导出，开始下载。');
          return;
        }
        let size = '';
        try {
          size = '（' + ((await saveHandle.getFile()).size / 1048576).toFixed(1) + ' MB）';
        } catch (e) {
          // 文件已保存，大小读不到也不影响结果
        }
        self.showToast('竖屏视频已保存到所选位置' + size + '。');
      },
      onCancel: function () {
        self.finishExport();
        self.showToast('已取消导出。');
      },
      onError: function (err) {
        self.finishExport();
        self.showToast('导出失败：' + (err && err.message ? err.message : err));
      }
    }, this.exportAbort.signal, writable).catch(function (err) {
      self.finishExport();
      self.showToast('导出失败：' + (err && err.message ? err.message : err));
    });
  };

  UI.prototype.cancelExport = function () {
    if (this.exportAbort) this.exportAbort.abort();
  };

  UI.prototype.setExportProgress = function (p, text) {
    this.el.exportProgress.style.width = (p * 100).toFixed(1) + '%';
    this.el.exportStatus.textContent = text;
  };

  UI.prototype.finishExport = function () {
    this.exporting = false;
    this.exportAbort = null;
    this.el.exportBtn.disabled = !this.exportSupported;
    this.el.exportOverlay.classList.remove('show');
    if (!this.wasPaused && this.paused) this.togglePause();
  };

  UI.prototype.showToast = function (msg) {
    this.el.toast.textContent = msg;
    this.el.toast.classList.add('show');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => this.el.toast.classList.remove('show'), 3500);
  };

  SP.UI = UI;
})(window.SP);
