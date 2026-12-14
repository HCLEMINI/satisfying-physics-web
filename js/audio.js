/* Tiny WebAudio synth for collisions, splits, cracks and the final boom.
   The synthesis is exposed as SP.synth so the offline video exporter can
   render the same sounds into an OfflineAudioContext. */
(function (SP) {
  'use strict';

  function env(gainNode, t0, peak, attack, decay) {
    const g = gainNode.gain;
    g.setValueAtTime(0.0001, t0);
    g.exponentialRampToValueAtTime(Math.max(0.0002, peak), t0 + attack);
    g.exponentialRampToValueAtTime(0.0001, t0 + attack + decay);
  }

  function makeNoise(ctx) {
    const len = Math.floor(ctx.sampleRate * 1.0);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    return buf;
  }

  const synth = {
    makeNoise: makeNoise,

    click: function (ctx, dest, noise, t, strength, hue) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      const f = 260 + (hue / 360) * 520 + Math.min(500, strength) * 0.9;
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, t);
      osc.frequency.exponentialRampToValueAtTime(f * 0.62, t + 0.045);
      env(g, t, 0.055 + Math.min(0.10, strength / 2500), 0.002, 0.045);
      osc.connect(g);
      g.connect(dest);
      osc.start(t);
      osc.stop(t + 0.08);

      const src = ctx.createBufferSource();
      src.buffer = noise;
      const ng = ctx.createGain();
      env(ng, t, 0.018, 0.001, 0.018);
      src.connect(ng);
      ng.connect(dest);
      src.start(t);
      src.stop(t + 0.03);
    },

    pop: function (ctx, dest, noise, t, r, hue) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      const f0 = 420 + (hue / 360) * 260;
      const f1 = 130 + (hue / 360) * 90;
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f0, t);
      osc.frequency.exponentialRampToValueAtTime(f1, t + 0.10);
      env(g, t, 0.16, 0.004, 0.12);
      osc.connect(g);
      g.connect(dest);
      osc.start(t);
      osc.stop(t + 0.16);

      const src = ctx.createBufferSource();
      src.buffer = noise;
      const ng = ctx.createGain();
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 1800;
      env(ng, t, 0.08, 0.002, 0.06);
      src.connect(lp);
      lp.connect(ng);
      ng.connect(dest);
      src.start(t);
      src.stop(t + 0.09);
    },

    crack: function (ctx, dest, noise, t) {
      const src = ctx.createBufferSource();
      src.buffer = noise;
      const g = ctx.createGain();
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 700;
      bp.Q.value = 0.8;
      env(g, t, 0.22, 0.005, 0.35);
      src.connect(bp);
      bp.connect(g);
      g.connect(dest);
      src.start(t);
      src.stop(t + 0.45);

      const osc = ctx.createOscillator();
      const og = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(110, t);
      osc.frequency.exponentialRampToValueAtTime(40, t + 0.4);
      env(og, t, 0.10, 0.01, 0.4);
      osc.connect(og);
      og.connect(dest);
      osc.start(t);
      osc.stop(t + 0.5);
    },

    boom: function (ctx, dest, noise, t) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(95, t);
      osc.frequency.exponentialRampToValueAtTime(28, t + 0.9);
      env(g, t, 0.55, 0.01, 0.9);
      osc.connect(g);
      g.connect(dest);
      osc.start(t);
      osc.stop(t + 1.0);

      const src = ctx.createBufferSource();
      src.buffer = noise;
      const ng = ctx.createGain();
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(900, t);
      lp.frequency.exponentialRampToValueAtTime(120, t + 0.8);
      env(ng, t, 0.32, 0.01, 0.8);
      src.connect(lp);
      lp.connect(ng);
      ng.connect(dest);
      src.start(t);
      src.stop(t + 1.0);
    }
  };

  function AudioEngine() {
    this.ctx = null;
    this.master = null;
    this.noise = null;
    this.enabled = true;
    this.lastHit = 0;
    this.hitBudget = 0;
  }

  AudioEngine.prototype.unlock = function () {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.enabled ? 0.55 : 0;
      this.master.connect(this.ctx.destination);
      this.noise = makeNoise(this.ctx);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  };

  AudioEngine.prototype.setEnabled = function (on) {
    this.enabled = !!on;
    if (this.master) {
      this.master.gain.setTargetAtTime(this.enabled ? 0.55 : 0, this.ctx.currentTime, 0.02);
    }
    if (this.enabled) this.unlock();
  };

  AudioEngine.prototype.now = function () {
    return this.ctx ? this.ctx.currentTime : 0;
  };

  AudioEngine.prototype.click = function (strength, hue) {
    if (!this.ctx || !this.enabled) return;
    const t = this.now();
    if (t - this.lastHit < 0.010) return;
    this.lastHit = t;
    synth.click(this.ctx, this.master, this.noise, t, strength, hue);
  };

  AudioEngine.prototype.pop = function (r, hue) {
    if (!this.ctx || !this.enabled) return;
    synth.pop(this.ctx, this.master, this.noise, this.now(), r, hue);
  };

  AudioEngine.prototype.crack = function () {
    if (!this.ctx || !this.enabled) return;
    synth.crack(this.ctx, this.master, this.noise, this.now());
  };

  AudioEngine.prototype.boom = function () {
    if (!this.ctx || !this.enabled) return;
    synth.boom(this.ctx, this.master, this.noise, this.now());
  };

  AudioEngine.prototype.update = function (world) {
    if (!world.audioEvents || !world.audioEvents.length) return;
    if (!this.ctx || !this.enabled) {
      world.audioEvents.length = 0;
      return;
    }
    this.hitBudget = 0;
    for (let i = 0; i < world.audioEvents.length; i++) {
      const ev = world.audioEvents[i];
      if (ev.type === 'hit') {
        if (this.hitBudget >= 6) continue;
        this.click(ev.strength || 100, ev.hue || 200);
        this.hitBudget++;
      } else if (ev.type === 'split') {
        this.pop(ev.r || 20, ev.hue || 200);
      } else if (ev.type === 'crack') {
        this.crack();
      } else if (ev.type === 'boom') {
        this.boom();
      }
    }
    world.audioEvents.length = 0;
  };

  SP.synth = synth;
  SP.AudioEngine = AudioEngine;
})(window.SP);
