/* Canvas renderer: neon boundary, glowing arms, rainbow balls, squeeze
   deformation, split sparks, cracks and shatter fragments. */
(function (SP) {
  'use strict';

  const TAU = SP.TAU;

  function pointAlongPolyline(pts, t) {
    let total = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      total += Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y);
    }
    let target = total * t;
    for (let i = 0; i < pts.length - 1; i++) {
      const d = Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y);
      if (target <= d) {
        const u = d > 0 ? target / d : 0;
        return {
          x: pts[i].x + (pts[i + 1].x - pts[i].x) * u,
          y: pts[i].y + (pts[i + 1].y - pts[i].y) * u
        };
      }
      target -= d;
    }
    return { x: pts[pts.length - 1].x, y: pts[pts.length - 1].y };
  }

  function Renderer(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.size = 800;
    this.dpr = Math.min(1.5, window.devicePixelRatio || 1);
    canvas.width = this.size * this.dpr;
    canvas.height = this.size * this.dpr;
    this.ctx.scale(this.dpr, this.dpr);
    this.bg = this.makeBackground();
    this.vignette = this.makeVignette();
    this.bodyTrails = [[], []];
    this.lastT = -1;
  }

  Renderer.prototype.makeBackground = function () {
    const cv = document.createElement('canvas');
    cv.width = this.size;
    cv.height = this.size;
    const ctx = cv.getContext('2d');
    const c = this.size / 2;

    const g = ctx.createRadialGradient(c, c * 0.9, 20, c, c, this.size * 0.72);
    g.addColorStop(0.00, '#0c1430');
    g.addColorStop(0.35, '#080d1e');
    g.addColorStop(0.72, '#04060f');
    g.addColorStop(1.00, '#010206');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, this.size, this.size);

    // faint nebula patches
    const patches = [
      { x: c - 180, y: c - 140, r: 230, h: 195, a: 0.045 },
      { x: c + 210, y: c + 120, r: 260, h: 315, a: 0.040 },
      { x: c + 40, y: c - 260, r: 180, h: 265, a: 0.030 }
    ];
    for (const p of patches) {
      const ng = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r);
      ng.addColorStop(0, 'hsla(' + p.h + ',100%,60%,' + p.a + ')');
      ng.addColorStop(1, 'hsla(' + p.h + ',100%,60%,0)');
      ctx.fillStyle = ng;
      ctx.fillRect(0, 0, this.size, this.size);
    }

    // concentric guide rings
    ctx.save();
    ctx.strokeStyle = 'rgba(120,160,220,0.045)';
    ctx.lineWidth = 1;
    for (const rr of [0.28, 0.52, 0.76, 0.94]) {
      ctx.beginPath();
      ctx.arc(c, c, 360 * rr, 0, TAU);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(120,160,220,0.025)';
    for (let i = 0; i < 24; i++) {
      const a = i / 24 * TAU;
      ctx.beginPath();
      ctx.moveTo(c + Math.cos(a) * 70, c + Math.sin(a) * 70);
      ctx.lineTo(c + Math.cos(a) * 350, c + Math.sin(a) * 350);
      ctx.stroke();
    }
    ctx.restore();

    // dust
    for (let i = 0; i < 160; i++) {
      const a = Math.random() * TAU;
      const r = Math.sqrt(Math.random()) * 380;
      const x = c + Math.cos(a) * r;
      const y = c + Math.sin(a) * r;
      const s = Math.random() * 1.4 + 0.3;
      const al = Math.random() * 0.28 + 0.04;
      ctx.fillStyle = 'rgba(170,210,255,' + al + ')';
      ctx.beginPath();
      ctx.arc(x, y, s, 0, TAU);
      ctx.fill();
    }

    return cv;
  };

  Renderer.prototype.reset = function () {
    this.bodyTrails = [[], []];
    this.lastT = -1;
  };

  Renderer.prototype.render = function (world, realTime) {
    const ctx = this.ctx;
    const W = this.size;
    if (world.t < this.lastT) this.reset();
    this.lastT = world.t;

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, W, W);
    ctx.drawImage(this.bg, 0, 0, W, W);

    const shake = world.shake || 0;
    const sx = shake ? (Math.random() * 2 - 1) * shake : 0;
    const sy = shake ? (Math.random() * 2 - 1) * shake : 0;
    ctx.save();
    ctx.translate(sx, sy);

    this.pushTrails(world);
    this.drawBodyTrails(ctx, world);
    this.drawBallTrails(ctx, world);
    this.drawBalls(ctx, world);
    this.drawBoundary(ctx, world, realTime);
    this.drawBodies(ctx, world);
    this.drawHub(ctx, world);
    this.drawParticles(ctx, world);
    this.drawFlashes(ctx, world);
    this.drawRings(ctx, world);

    ctx.restore();

    this.drawScreenFlash(ctx, world);
    this.drawVignette(ctx);
  };

  Renderer.prototype.pushTrails = function (world) {
    for (let i = 0; i < world.bodies.length; i++) {
      if (!this.bodyTrails[i]) this.bodyTrails[i] = [];
      this.bodyTrails[i].push(world.bodyPhase[i]);
      if (this.bodyTrails[i].length > 9) this.bodyTrails[i].shift();
    }
  };

  Renderer.prototype.drawBodyTrails = function (ctx, world) {
    if (world.state === 'BROKEN') return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < world.bodies.length; i++) {
      const body = world.bodies[i];
      const trail = this.bodyTrails[i] || [];
      for (let k = 0; k < trail.length; k++) {
        const alpha = (k / trail.length) * 0.06;
        this.drawBodyTrail(ctx, world, body, i, trail[k], alpha);
      }
    }
    ctx.restore();
  };

  Renderer.prototype.drawBodyTrail = function (ctx, world, body, i, phase, alpha) {
    const pts = world.getBodyWorldPoints(body, i, phase);
    if (pts.length < 2) return;
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = body.color;
    ctx.lineWidth = body.shape.halfWidth * 1.5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let k = 1; k < pts.length; k++) ctx.lineTo(pts[k].x, pts[k].y);
    ctx.stroke();
  };

  Renderer.prototype.drawBallTrails = function (ctx, world) {
    if (world.state === 'BROKEN' || world.balls.length > 420) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (let i = 0; i < world.balls.length; i++) {
      const b = world.balls[i];
      if (b.trail.length < 2) continue;
      const fade = b.fade == null ? 1 : b.fade;
      const alpha = 0.085 * fade;
      ctx.beginPath();
      ctx.moveTo(b.trail[0].x, b.trail[0].y);
      for (let k = 1; k < b.trail.length; k++) ctx.lineTo(b.trail[k].x, b.trail[k].y);
      ctx.lineTo(b.x, b.y);
      ctx.strokeStyle = SP.rgba(b.hue, alpha, 100, 65);
      ctx.lineWidth = Math.max(1, b.r * 0.55);
      ctx.stroke();
    }
    ctx.restore();
  };

  Renderer.prototype.drawBalls = function (ctx, world) {
    for (let i = 0; i < world.balls.length; i++) {
      const b = world.balls[i];
      const alpha = b.fade == null ? 1 : Math.max(0, b.fade);
      if (alpha <= 0) continue;
      if (b.state === 'SQUEEZED' && b.squeezeScale < 0.999) {
        SP.sprites.drawBall(ctx, b.x, b.y, b.r, b.hue, b.squeezeScale,
                            b.squeezeNx, b.squeezeNy, alpha);
        this.drawStress(ctx, b, alpha);
      } else {
        SP.sprites.drawBall(ctx, b.x, b.y, b.r, b.hue, 1, 1, 0, alpha);
      }
    }
  };

  Renderer.prototype.drawStress = function (ctx, b, alpha) {
    const stress = 1 - b.squeezeScale;
    if (stress < 0.18) return;
    const tx = -b.squeezeNy, ty = b.squeezeNx;
    const longR = b.r / Math.sqrt(Math.max(b.squeezeScale, 0.06));
    ctx.save();
    ctx.globalAlpha = alpha * stress * 0.75;
    ctx.strokeStyle = 'rgba(255,255,255,0.95)';
    ctx.lineWidth = 1.4;
    ctx.shadowColor = SP.rgba(b.hue, 0.9);
    ctx.shadowBlur = 8;
    for (let k = -1; k <= 1; k++) {
      const off = k * longR * 0.45;
      const cx = b.x + tx * off;
      const cy = b.y + ty * off;
      ctx.beginPath();
      ctx.moveTo(cx - b.squeezeNx * b.r * 0.45, cy - b.squeezeNy * b.r * 0.45);
      ctx.lineTo(cx + b.squeezeNx * b.r * 0.45, cy + b.squeezeNy * b.r * 0.45);
      ctx.stroke();
    }
    ctx.restore();
  };

  Renderer.prototype.drawBoundary = function (ctx, world, time) {
    if (world.state === 'BROKEN') {
      this.drawFragments(ctx, world);
      this.drawCracks(ctx, world);
      return;
    }
    const cfg = world.cfg;
    const C = world.center;
    const fill = SP.clamp(world.fillRatio, 0, 1);
    let hue = 190 - 190 * fill;
    if (world.state === 'CRACKING') hue = 8;
    const pulse = (0.5 + 0.5 * Math.sin(time * 6.5)) * Math.pow(fill, 3);
    const R = cfg.R + pulse * 3;

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    // wide glow
    ctx.strokeStyle = 'hsla(' + hue + ',100%,60%,' + (0.10 + pulse * 0.10) + ')';
    ctx.lineWidth = 14 + pulse * 12;
    ctx.shadowColor = 'hsl(' + hue + ',100%,60%)';
    ctx.shadowBlur = 22 + pulse * 40;
    ctx.beginPath();
    ctx.arc(C.x, C.y, R, 0, TAU);
    ctx.stroke();

    // main ring
    ctx.strokeStyle = 'hsla(' + hue + ',100%,72%,' + (0.82 + pulse * 0.18) + ')';
    ctx.lineWidth = 3.0 + pulse * 1.4;
    ctx.shadowBlur = 14 + pulse * 30;
    ctx.beginPath();
    ctx.arc(C.x, C.y, R, 0, TAU);
    ctx.stroke();

    // inner highlight
    ctx.strokeStyle = 'rgba(255,255,255,' + (0.30 + pulse * 0.30) + ')';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(C.x, C.y, R - 2.6, 0, TAU);
    ctx.stroke();
    ctx.restore();

    this.drawCracks(ctx, world);
  };

  Renderer.prototype.drawCracks = function (ctx, world) {
    if (world.state !== 'CRACKING' && world.state !== 'BROKEN') return;
    if (!world.cracks.length) return;
    const progress = world.crackProgress;
    let fade = 1;
    if (world.state === 'BROKEN') {
      fade = SP.clamp(1 - (world.t - world.breakStart) / 1.4, 0, 1);
    }
    if (fade <= 0) return;

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < world.cracks.length; i++) {
      const c = world.cracks[i];
      const local = SP.clamp((progress - c.delay) / (1 - c.delay), 0, 1);
      if (local <= 0) continue;
      const n = Math.max(2, Math.ceil(c.pts.length * local));
      ctx.beginPath();
      ctx.moveTo(c.pts[0].x, c.pts[0].y);
      for (let k = 1; k < n; k++) ctx.lineTo(c.pts[k].x, c.pts[k].y);
      ctx.strokeStyle = 'rgba(255,64,64,' + (0.45 + 0.55 * local) * fade + ')';
      ctx.lineWidth = c.width;
      ctx.shadowColor = '#ff3b3b';
      ctx.shadowBlur = 14;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(255,225,205,' + (0.65 * local * fade) + ')';
      ctx.lineWidth = c.width * 0.35;
      ctx.stroke();
    }
    ctx.restore();
  };

  Renderer.prototype.drawFragments = function (ctx, world) {
    for (let i = 0; i < world.fragments.length; i++) {
      const f = world.fragments[i];
      const alpha = SP.clamp(f.life / f.maxLife, 0, 1);
      if (alpha <= 0) continue;
      ctx.save();
      ctx.translate(f.x, f.y);
      ctx.rotate(f.angle);
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      ctx.moveTo(f.pts[0].x, f.pts[0].y);
      for (let k = 1; k < f.pts.length; k++) ctx.lineTo(f.pts[k].x, f.pts[k].y);
      ctx.closePath();
      const g = ctx.createLinearGradient(-24, -24, 24, 24);
      g.addColorStop(0, 'hsla(' + f.hue + ',100%,68%,0.92)');
      g.addColorStop(1, 'hsla(' + f.hue + ',100%,32%,0.92)');
      ctx.fillStyle = g;
      ctx.fill();
      ctx.strokeStyle = 'hsla(' + f.hue + ',100%,82%,' + alpha + ')';
      ctx.lineWidth = f.width;
      ctx.shadowColor = 'hsl(' + f.hue + ',100%,60%)';
      ctx.shadowBlur = 12;
      ctx.stroke();
      ctx.restore();
    }
  };

  Renderer.prototype.drawBodies = function (ctx, world) {
    if (world.state === 'BROKEN' && world.bodyFly) {
      for (let i = 0; i < world.bodies.length; i++) {
        const alpha = Math.max(0, world.bodyFly[i].alpha);
        if (alpha > 0) this.drawBody(ctx, world, world.bodies[i], i, alpha);
      }
      return;
    }
    for (let i = 0; i < world.bodies.length; i++) {
      this.drawBody(ctx, world, world.bodies[i], i, 1);
    }
  };

  Renderer.prototype.drawBody = function (ctx, world, body, i, alpha) {
    const pts = world.getBodyWorldPoints(body, i);
    if (pts.length < 2) return;
    const first = pts[0], last = pts[pts.length - 1];
    const grad = ctx.createLinearGradient(first.x, first.y, last.x, last.y);
    grad.addColorStop(0, body.color2);
    grad.addColorStop(1, body.color);

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    ctx.strokeStyle = grad;
    ctx.lineWidth = body.shape.halfWidth * 2;
    ctx.shadowColor = body.color;
    ctx.shadowBlur = 20;
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let k = 1; k < pts.length; k++) ctx.lineTo(pts[k].x, pts[k].y);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255,255,255,0.72)';
    ctx.lineWidth = 2;
    ctx.shadowBlur = 7;
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let k = 1; k < pts.length; k++) ctx.lineTo(pts[k].x, pts[k].y);
    ctx.stroke();

    for (let r = 1; r <= 3; r++) {
      const q = pointAlongPolyline(pts, r / 4);
      ctx.fillStyle = 'rgba(8,12,24,0.65)';
      ctx.beginPath();
      ctx.arc(q.x, q.y, 3.1, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.30)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    ctx.fillStyle = 'rgba(255,255,255,0.95)';
    ctx.shadowColor = body.color;
    ctx.shadowBlur = 22;
    ctx.beginPath();
    ctx.arc(last.x, last.y, 4.2, 0, TAU);
    ctx.fill();
    ctx.restore();
  };

  Renderer.prototype.drawHub = function (ctx, world) {
    if (!world.hubEnabled) return;
    const cfg = world.cfg;
    const C = world.center;
    const f = world.hubFly;
    const ox = f ? f.x : 0;
    const oy = f ? f.y : 0;
    const extra = f ? f.angle : 0;
    const alpha = f ? Math.max(0, f.alpha) : 1;
    if (alpha <= 0) return;
    const r = cfg.hubR;

    ctx.save();
    ctx.translate(C.x + ox, C.y + oy);
    ctx.rotate(world.getBodyTransform(world.bodies[0], 0).angle + extra);
    ctx.globalAlpha = alpha;

    const teeth = 14;
    ctx.beginPath();
    for (let i = 0; i < teeth * 2; i++) {
      const a = i * Math.PI / teeth;
      const rr = r * (i % 2 === 0 ? 1.0 : 0.82);
      const x = Math.cos(a) * rr;
      const y = Math.sin(a) * rr;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.closePath();
    const g = ctx.createRadialGradient(-r * 0.3, -r * 0.3, 2, 0, 0, r);
    g.addColorStop(0, '#46536f');
    g.addColorStop(0.55, '#1b2334');
    g.addColorStop(1, '#0a0f1a');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = '#a9bfe6';
    ctx.lineWidth = 2;
    ctx.shadowColor = '#22d3ee';
    ctx.shadowBlur = 18;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(0, 0, r * 0.58, 0, TAU);
    ctx.strokeStyle = 'rgba(190,215,255,0.65)';
    ctx.lineWidth = 2;
    ctx.shadowBlur = 10;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(0, 0, r * 0.22, 0, TAU);
    ctx.fillStyle = '#22d3ee';
    ctx.shadowColor = '#22d3ee';
    ctx.shadowBlur = 20;
    ctx.fill();
    ctx.restore();
  };

  Renderer.prototype.drawParticles = function (ctx, world) {
    if (!world.particles.length) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < world.particles.length; i++) {
      const p = world.particles[i];
      const a = SP.clamp(p.life / p.maxLife, 0, 1);
      if (a <= 0) continue;
      SP.sprites.drawSpark(ctx, p.x, p.y, p.size * (0.5 + 0.5 * a), p.hue, a);
    }
    ctx.restore();
  };

  Renderer.prototype.drawRings = function (ctx, world) {
    if (!world.rings.length) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < world.rings.length; i++) {
      const r = world.rings[i];
      const a = SP.clamp(r.life / r.maxLife, 0, 1);
      ctx.strokeStyle = SP.rgba(r.hue, a * 0.75, 100, 70);
      ctx.lineWidth = r.width * a + 0.5;
      ctx.shadowColor = SP.rgba(r.hue, 0.8);
      ctx.shadowBlur = 16;
      ctx.beginPath();
      ctx.arc(r.x, r.y, r.r, 0, TAU);
      ctx.stroke();
    }
    ctx.restore();
  };

  Renderer.prototype.drawFlashes = function (ctx, world) {
    if (!world.flashes.length) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < world.flashes.length; i++) {
      const f = world.flashes[i];
      const a = SP.clamp(f.life / f.maxLife, 0, 1);
      SP.sprites.drawFlash(ctx, f.x, f.y, f.r * (1.6 - a * 0.6), a * 0.8);
    }
    ctx.restore();
  };

  Renderer.prototype.drawScreenFlash = function (ctx, world) {
    if (!world.flash || world.flash <= 0.003) return;
    const c = this.size / 2;
    const g = ctx.createRadialGradient(c, c, 20, c, c, this.size * 0.7);
    g.addColorStop(0, 'rgba(255,255,255,' + (0.55 * world.flash) + ')');
    g.addColorStop(0.45, 'rgba(255,120,90,' + (0.22 * world.flash) + ')');
    g.addColorStop(1, 'rgba(255,60,60,0)');
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, this.size, this.size);
    ctx.restore();
  };

  Renderer.prototype.makeVignette = function () {
    const cv = document.createElement('canvas');
    cv.width = this.size;
    cv.height = this.size;
    const ctx = cv.getContext('2d');
    const c = this.size / 2;
    const g = ctx.createRadialGradient(c, c, this.size * 0.42, c, c, this.size * 0.72);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(0.72, 'rgba(0,0,0,0.18)');
    g.addColorStop(1, 'rgba(0,0,0,0.62)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, this.size, this.size);
    return cv;
  };

  Renderer.prototype.drawVignette = function (ctx) {
    ctx.drawImage(this.vignette, 0, 0, this.size, this.size);
  };

  SP.Renderer = Renderer;
})(window.SP);
