/* Physics world: two periodic rigid bodies, a circular boundary, balls that
   get pinched between the two bodies, split, and eventually burst the boundary.
   Rigid bodies are capsule chains with configurable motion (rotation, piston,
   oscillation).  Only a pinch between two rigid bodies can split a ball. */
(function (SP) {
  'use strict';

  const TAU = SP.TAU;

  function World(config) {
    this.cfg = config;
    this.center = { x: config.size / 2, y: config.size / 2 };
    this.reset();
  }

  World.prototype.reset = function () {
    const cfg = this.cfg;
    this.t = 0;
    this.state = 'NORMAL';
    this.preset = SP.PRESETS[cfg.preset] || SP.PRESETS['dual-arm'];
    this.bodies = this.buildBodies();
    this.bodyPhase = this.bodies.map(function () { return 0; });
    this.hubEnabled = this.preset.hub !== false;
    this.balls = [];
    this.particles = [];
    this.rings = [];
    this.flashes = [];
    this.fragments = [];
    this.cracks = [];
    this.audioEvents = [];
    this.splits = 0;
    this.totalArea = 0;
    this.fillRatio = 0;
    this.maxFill = 0;
    this.startTime = 0;
    this.breakTime = 0;
    this.crackStart = 0;
    this.crackProgress = 0;
    this.timeScale = 1;
    this.shake = 0;
    this.flash = 0;
    this.showStats = false;
    this.brokenBallCount = 0;
    this.maxBallsHit = false;
    this.bodyFly = null;
    this.hubFly = null;
    this._grid = new Map();

    let pos;
    if (this.preset.start) {
      pos = this.clampBallPosition(
        this.center.x + this.preset.start.x,
        this.center.y + this.preset.start.y,
        cfg.r0
      );
    } else {
      const ang = Math.PI * 0.25;
      const rad = cfg.R * 0.60;
      pos = this.clampBallPosition(
        this.center.x + Math.cos(ang) * rad,
        this.center.y + Math.sin(ang) * rad,
        cfg.r0
      );
    }
    const speed = SP.rand(cfg.v0Min, cfg.v0Max) * cfg.speed;
    const va = SP.rand(0, TAU);
    this.balls.push(this.createBall(
      pos.x, pos.y,
      Math.cos(va) * speed,
      Math.sin(va) * speed,
      cfg.r0,
      SP.rand(0, 360),
      {}
    ));
  };

  World.prototype.buildBodies = function () {
    return this.preset.bodies.map(function (def, i) {
      return {
        index: i,
        shape: def.shape,
        motion: def.motion,
        color: def.shape.color,
        color2: def.shape.color2
      };
    });
  };

  World.prototype.createBall = function (x, y, vx, vy, r, hue, opts) {
    opts = opts || {};
    return {
      x: x, y: y, vx: vx, vy: vy,
      r: r, hue: hue,
      state: 'NORMAL',
      cooldown: opts.cooldown || 0,
      age: 0,
      fade: 1,
      squeezeScale: 1,
      squeezeNx: 1,
      squeezeNy: 0,
      squeezeCx: x,
      squeezeCy: y,
      squeezeTime: 0,
      squeezeMin: 1,
      squeezeHold: 0,
      squeezeStartScale: 1,
      bodyImmunity: opts.bodyImmunity || 0,
      trail: [],
      trailTimer: 0
    };
  };

  World.prototype.clampBallPosition = function (x, y, r) {
    const C = this.center;
    const cfg = this.cfg;
    let dx = x - C.x, dy = y - C.y;
    let d = Math.hypot(dx, dy);
    if (d < 1e-6) { dx = 1; dy = 0; d = 1; }
    const maxD = cfg.R - r - 1;
    const minD = this.hubEnabled ? cfg.hubR + r + 1 : r + 1;
    if (d > maxD) {
      const k = maxD / d;
      return { x: C.x + dx * k, y: C.y + dy * k };
    }
    if (d < minD) {
      const k = minD / d;
      return { x: C.x + dx * k, y: C.y + dy * k };
    }
    return { x: x, y: y };
  };

  World.prototype.getPeriod = function (i) {
    return i === 0 ? this.cfg.periodA : this.cfg.periodB;
  };

  World.prototype.getBodyTransform = function (body, i, phaseOverride) {
    const m = body.motion;
    const ph = phaseOverride == null ? this.bodyPhase[i] : phaseOverride;
    let tr;
    if (m.type === 'piston') {
      const d = m.base + m.amplitude * Math.sin(ph + (m.phase || 0));
      tr = { x: Math.cos(m.axisAngle) * d, y: Math.sin(m.axisAngle) * d, angle: 0 };
    } else if (m.type === 'oscillate') {
      tr = {
        x: 0, y: 0,
        angle: (m.phase || 0) + m.baseAngle + (m.sign || 1) * m.amplitude * Math.sin(ph)
      };
    } else {
      tr = { x: 0, y: 0, angle: (m.phase || 0) + (m.direction || 1) * ph };
    }
    if (this.state === 'BROKEN' && this.bodyFly && this.bodyFly[i]) {
      const f = this.bodyFly[i];
      tr.x += f.x;
      tr.y += f.y;
      tr.angle += f.angle;
    }
    return tr;
  };

  World.prototype.transformLocal = function (body, i, local, phaseOverride) {
    const tr = this.getBodyTransform(body, i, phaseOverride);
    const c = Math.cos(tr.angle), s = Math.sin(tr.angle);
    return {
      x: this.center.x + tr.x + local.x * c - local.y * s,
      y: this.center.y + tr.y + local.x * s + local.y * c
    };
  };

  World.prototype.getBodyWorldPoints = function (body, i, phaseOverride) {
    const tr = this.getBodyTransform(body, i, phaseOverride);
    const c = Math.cos(tr.angle), s = Math.sin(tr.angle);
    const C = this.center;
    return body.shape.points.map(function (p) {
      return {
        x: C.x + tr.x + p.x * c - p.y * s,
        y: C.y + tr.y + p.x * s + p.y * c
      };
    });
  };

  /* Closest approach between a ball and a capsule chain, computed in the
     body's local frame.  Returns local + world contact data and the surface
     velocity at the contact (numeric derivative of the transform). */
  World.prototype.bodyContact = function (ball, body, i) {
    const tr = this.getBodyTransform(body, i);
    const cos = Math.cos(tr.angle), sin = Math.sin(tr.angle);
    const rx = ball.x - this.center.x - tr.x;
    const ry = ball.y - this.center.y - tr.y;
    const lx = rx * cos + ry * sin;
    const ly = -rx * sin + ry * cos;
    const pts = body.shape.points;
    let best = null;
    for (let k = 0; k < pts.length - 1; k++) {
      const q = SP.closestPointOnSegment(lx, ly, pts[k].x, pts[k].y, pts[k + 1].x, pts[k + 1].y);
      const d = Math.hypot(lx - q.x, ly - q.y);
      if (!best || d < best.d) best = { x: q.x, y: q.y, d: d };
    }
    const minD = ball.r + body.shape.halfWidth;
    let nx, ny;
    if (best.d < 1e-6) {
      const l = Math.hypot(lx, ly) || 1;
      nx = lx / l; ny = ly / l;
    } else {
      nx = (lx - best.x) / best.d;
      ny = (ly - best.y) / best.d;
    }
    const localContact = {
      x: best.x + nx * body.shape.halfWidth,
      y: best.y + ny * body.shape.halfWidth
    };
    const eps = 1 / 240;
    const p1 = this.transformLocal(body, i, localContact);
    const p2 = this.transformLocal(body, i, localContact, this.bodyPhase[i] + eps);
    const svx = (p2.x - p1.x) / eps;
    const svy = (p2.y - p1.y) / eps;
    const wnx = nx * cos - ny * sin;
    const wny = nx * sin + ny * cos;
    return {
      hit: best.d < minD,
      near: best.d <= minD + 2.5,
      d: best.d,
      minD: minD,
      nx: nx, ny: ny,
      wnx: wnx, wny: wny,
      x: p1.x, y: p1.y,
      vx: svx, vy: svy,
      lx: lx, ly: ly,
      qx: best.x, qy: best.y,
      tr: tr
    };
  };

  World.prototype.step = function (dt) {
    if (!(dt > 0)) return;
    this.t += dt;
    this.updateBodies(dt);

    if (this.state === 'BROKEN') {
      this.updateBroken(dt);
      this.updateEffects(dt);
      return;
    }

    if (this.state === 'CRACKING') {
      this.crackProgress = SP.clamp((this.t - this.crackStart) / 0.42, 0, 1);
      if (this.crackProgress >= 1) {
        this.finishBreak();
        this.updateEffects(dt);
        return;
      }
    }

    this.updateBalls(dt);
    this.updateEffects(dt);
    this.updateFill();
  };

  World.prototype.updateBodies = function (dt) {
    for (let i = 0; i < this.bodies.length; i++) {
      this.bodyPhase[i] += TAU / Math.max(0.1, this.getPeriod(i)) * dt;
    }
    if (this.state === 'BROKEN' && this.bodyFly) {
      for (let i = 0; i < this.bodyFly.length; i++) {
        const f = this.bodyFly[i];
        f.x += f.vx * dt;
        f.y += f.vy * dt;
        f.angle += f.spin * dt;
        f.alpha -= dt / 2.4;
      }
      if (this.hubFly) {
        this.hubFly.x += this.hubFly.vx * dt;
        this.hubFly.y += this.hubFly.vy * dt;
        this.hubFly.angle += this.hubFly.spin * dt;
        this.hubFly.alpha -= dt / 2.4;
      }
    }
  };

  World.prototype.updateBalls = function (dt) {
    const cfg = this.cfg;

    for (let i = 0; i < this.balls.length; i++) {
      const b = this.balls[i];
      b.age += dt;
      if (b.cooldown > 0) b.cooldown -= dt;
      if (b.bodyImmunity > 0) b.bodyImmunity -= dt;
      if (b.state === 'SQUEEZED') continue;

      b.x += b.vx * dt;
      b.y += b.vy * dt;

      const damp = 1 - 0.06 * dt;
      b.vx *= damp; b.vy *= damp;
      const sp = Math.hypot(b.vx, b.vy);
      const maxSp = 360 * Math.max(0.2, cfg.speed);
      if (sp > maxSp) {
        const k = maxSp / sp;
        b.vx *= k; b.vy *= k;
      }

      b.trailTimer -= dt;
      if (b.trailTimer <= 0) {
        b.trailTimer = 1 / 45;
        let tx = b.x, ty = b.y;
        const tdx = tx - this.center.x, tdy = ty - this.center.y;
        const td = Math.hypot(tdx, tdy);
        const maxD = cfg.R - 2;
        if (td > maxD) {
          tx = this.center.x + tdx / td * maxD;
          ty = this.center.y + tdy / td * maxD;
        }
        b.trail.push({ x: tx, y: ty });
        if (b.trail.length > 5) b.trail.shift();
      }
    }

    for (let i = 0; i < this.balls.length; i++) {
      const b = this.balls[i];
      if (b.state === 'SQUEEZED') continue;
      this.resolveBoundary(b);
      if (this.hubEnabled) this.resolveHub(b);
      if (b.bodyImmunity <= 0) {
        for (let k = 0; k < this.bodies.length; k++) {
          this.resolveBody(b, this.bodies[k], k);
        }
      }
    }

    this.resolveBallBall();

    for (let i = 0; i < this.balls.length; i++) {
      const b = this.balls[i];
      if (b.state === 'SQUEEZED') continue;
      this.resolveBoundary(b);
      if (this.hubEnabled) this.resolveHub(b);
      if (b.bodyImmunity <= 0) {
        for (let k = 0; k < this.bodies.length; k++) {
          this.resolveBody(b, this.bodies[k], k);
        }
      }
    }

    for (let i = this.balls.length - 1; i >= 0; i--) {
      const b = this.balls[i];
      if (b.state === 'SQUEEZED') this.updateSqueezed(b, dt);
    }

    this.detectSqueezes();

    const maxSp = 360 * Math.max(0.2, cfg.speed);
    for (let i = 0; i < this.balls.length; i++) {
      const b = this.balls[i];
      if (b.state === 'SQUEEZED') continue;
      const sp = Math.hypot(b.vx, b.vy);
      if (sp > maxSp) {
        const k = maxSp / sp;
        b.vx *= k; b.vy *= k;
      }
    }
  };

  World.prototype.resolveBoundary = function (b) {
    const cfg = this.cfg;
    const C = this.center;
    const dx = b.x - C.x, dy = b.y - C.y;
    const d = Math.hypot(dx, dy);
    if (d < 1e-9) return;
    const maxD = cfg.R - b.r;
    if (d <= maxD) return;
    const nx = dx / d, ny = dy / d;
    b.x = C.x + nx * maxD;
    b.y = C.y + ny * maxD;
    const vn = b.vx * nx + b.vy * ny;
    if (vn > 0) {
      b.vx -= (1 + cfg.wallRestitution) * vn * nx;
      b.vy -= (1 + cfg.wallRestitution) * vn * ny;
      const vn2 = b.vx * nx + b.vy * ny;
      const tvx = b.vx - vn2 * nx;
      const tvy = b.vy - vn2 * ny;
      b.vx -= tvx * cfg.friction * 0.5;
      b.vy -= tvy * cfg.friction * 0.5;
      if (vn > 55) {
        this.pushAudio({ type: 'hit', strength: vn, hue: b.hue });
        if (vn > 140) this.spawnHitSparks(b.x, b.y, nx, ny, b.hue, vn);
      }
    }
  };

  World.prototype.resolveHub = function (b) {
    if (!this.hubEnabled) return;
    const cfg = this.cfg;
    const C = this.center;
    const dx = b.x - C.x, dy = b.y - C.y;
    const d = Math.hypot(dx, dy);
    if (d < 1e-9) return;
    const minD = cfg.hubR + b.r;
    if (d >= minD) return;
    const nx = dx / d, ny = dy / d;
    b.x = C.x + nx * minD;
    b.y = C.y + ny * minD;
    const vn = b.vx * nx + b.vy * ny;
    if (vn < 0) {
      b.vx -= (1 + cfg.restitution) * vn * nx;
      b.vy -= (1 + cfg.restitution) * vn * ny;
      if (-vn > 55) this.pushAudio({ type: 'hit', strength: -vn, hue: b.hue });
    }
  };

  World.prototype.resolveBody = function (b, body, i) {
    const cfg = this.cfg;
    const c = this.bodyContact(b, body, i);
    if (!c.hit) return;

    const tr = c.tr;
    const cos = Math.cos(tr.angle), sin = Math.sin(tr.angle);
    const push = c.minD - c.d;
    const nlx = c.lx + c.nx * push;
    const nly = c.ly + c.ny * push;
    b.x = this.center.x + tr.x + nlx * cos - nly * sin;
    b.y = this.center.y + tr.y + nlx * sin + nly * cos;

    const rvx = b.vx - c.vx;
    const rvy = b.vy - c.vy;
    const vn = rvx * c.wnx + rvy * c.wny;
    if (vn < 0) {
      b.vx += -(1 + cfg.restitution) * vn * c.wnx;
      b.vy += -(1 + cfg.restitution) * vn * c.wny;
      const rvx2 = b.vx - c.vx, rvy2 = b.vy - c.vy;
      const vn2 = rvx2 * c.wnx + rvy2 * c.wny;
      const tvx = rvx2 - vn2 * c.wnx;
      const tvy = rvy2 - vn2 * c.wny;
      b.vx -= tvx * cfg.friction;
      b.vy -= tvy * cfg.friction;
      if (-vn > 55) this.pushAudio({ type: 'hit', strength: -vn, hue: b.hue });
    }
  };

  World.prototype.resolveBallBall = function () {
    const n = this.balls.length;
    if (n < 2) return;
    let maxR = 0;
    for (let i = 0; i < n; i++) if (this.balls[i].r > maxR) maxR = this.balls[i].r;
    const cell = Math.max(8, maxR * 2 + 4);
    const grid = this._grid;
    grid.clear();

    for (let i = 0; i < n; i++) {
      const b = this.balls[i];
      if (b.state === 'SQUEEZED') continue;
      const key = Math.floor(b.x / cell) + ',' + Math.floor(b.y / cell);
      let arr = grid.get(key);
      if (!arr) { arr = []; grid.set(key, arr); }
      arr.push(i);
    }

    for (let i = 0; i < n; i++) {
      const a = this.balls[i];
      if (a.state === 'SQUEEZED') continue;
      const cx = Math.floor(a.x / cell), cy = Math.floor(a.y / cell);
      for (let ox = -1; ox <= 1; ox++) {
        for (let oy = -1; oy <= 1; oy++) {
          const arr = grid.get((cx + ox) + ',' + (cy + oy));
          if (!arr) continue;
          for (let k = 0; k < arr.length; k++) {
            const j = arr[k];
            if (j <= i) continue;
            const b = this.balls[j];
            if (b.state === 'SQUEEZED') continue;
            const dx = b.x - a.x, dy = b.y - a.y;
            const minD = a.r + b.r;
            const d2 = dx * dx + dy * dy;
            if (d2 >= minD * minD || d2 < 1e-12) continue;
            const d = Math.sqrt(d2);
            const nx = dx / d, ny = dy / d;
            const overlap = minD - d;
            const ma = a.r * a.r, mb = b.r * b.r;
            const total = ma + mb;
            a.x -= nx * overlap * (mb / total);
            a.y -= ny * overlap * (mb / total);
            b.x += nx * overlap * (ma / total);
            b.y += ny * overlap * (ma / total);
            const rvx = b.vx - a.vx, rvy = b.vy - a.vy;
            const vn = rvx * nx + rvy * ny;
            if (vn < 0) {
              const e = 0.90;
              const jimp = -(1 + e) * vn / (1 / ma + 1 / mb);
              a.vx -= nx * (jimp / ma);
              a.vy -= ny * (jimp / ma);
              b.vx += nx * (jimp / mb);
              b.vy += ny * (jimp / mb);
              if (-vn > 90 && Math.random() < 0.25) {
                this.pushAudio({ type: 'hit', strength: -vn * 0.45, hue: a.hue });
              }
            }
          }
        }
      }
    }
  };

  World.prototype.getContacts = function (ball) {
    const contacts = [];
    for (let i = 0; i < this.bodies.length; i++) {
      const c = this.bodyContact(ball, this.bodies[i], i);
      if (!c.near) continue;
      contacts.push({
        type: 'body',
        bodyIndex: i,
        x: c.x, y: c.y,
        nx: c.wnx, ny: c.wny,
        vx: c.vx, vy: c.vy
      });
    }
    return contacts;
  };

  World.prototype.findPinch = function (b, contacts) {
    let best = null;
    for (let i = 0; i < contacts.length; i++) {
      for (let j = i + 1; j < contacts.length; j++) {
        const p = contacts[i], q = contacts[j];
        if (p.type !== 'body' || q.type !== 'body') continue;
        if (p.bodyIndex === q.bodyIndex) continue;
        // Two rigid bodies only.  A single arm against the boundary or hub
        // must never split a ball.
        if (p.nx * q.nx + p.ny * q.ny > 0.25) continue;
        const dx = q.x - p.x, dy = q.y - p.y;
        const len2 = dx * dx + dy * dy;
        let gap, nx, ny;
        if (len2 < 1e-6) {
          gap = 0;
          let ax = Math.abs(p.nx) + Math.abs(q.nx);
          let ay = Math.abs(p.ny) + Math.abs(q.ny);
          const al = Math.hypot(ax, ay) || 1;
          nx = ax / al; ny = ay / al;
        } else {
          gap = Math.sqrt(len2);
          const t = ((b.x - p.x) * dx + (b.y - p.y) * dy) / len2;
          if (t < -0.08 || t > 1.08) continue;
          nx = dx / gap; ny = dy / gap;
        }
        if (gap > b.r * 2 * 1.08) continue;
        if (!best || gap < best.gap) best = { a: p, b: q, gap: gap, nx: nx, ny: ny };
      }
    }
    return best;
  };

  World.prototype.detectSqueezes = function () {
    const cfg = this.cfg;
    for (let i = 0; i < this.balls.length; i++) {
      const b = this.balls[i];
      if (b.state !== 'NORMAL' || b.cooldown > 0 || b.bodyImmunity > 0) continue;
      const contacts = this.getContacts(b);
      if (contacts.length < 2) continue;
      const best = this.findPinch(b, contacts);
      if (best && Math.random() <= cfg.captureProbability) {
        this.enterSqueeze(b, best);
      }
    }
  };

  World.prototype.enterSqueeze = function (b, best) {
    b.state = 'SQUEEZED';
    b.squeezeNx = best.nx;
    b.squeezeNy = best.ny;
    b.squeezeCx = (best.a.x + best.b.x) * 0.5;
    b.squeezeCy = (best.a.y + best.b.y) * 0.5;
    b.squeezeScale = SP.clamp(best.gap / (2 * b.r), 0, 1);
    b.squeezeStartScale = b.squeezeScale;
    b.squeezeMin = b.squeezeScale;
    b.squeezeTime = 0;
    b.squeezeHold = 0.45;
    b.x = b.squeezeCx;
    b.y = b.squeezeCy;
    b.vx = (best.a.vx + best.b.vx) * 0.5;
    b.vy = (best.a.vy + best.b.vy) * 0.5;
  };

  World.prototype.updateSqueezed = function (b, dt) {
    const cfg = this.cfg;
    b.squeezeTime += dt;
    if (b.squeezeHold > 0) b.squeezeHold -= dt;

    const contacts = this.getContacts(b);
    const best = this.findPinch(b, contacts);

    if (best) {
      const actualScale = SP.clamp(best.gap / (2 * b.r), 0, 1);
      b.squeezeNx = best.nx;
      b.squeezeNy = best.ny;
      b.squeezeCx = (best.a.x + best.b.x) * 0.5;
      b.squeezeCy = (best.a.y + best.b.y) * 0.5;
      b.x = SP.lerp(b.x, b.squeezeCx, 0.55);
      b.y = SP.lerp(b.y, b.squeezeCy, 0.55);
      b.vx = (best.a.vx + best.b.vx) * 0.5;
      b.vy = (best.a.vy + best.b.vy) * 0.5;
      b.squeezeScale = Math.min(b.squeezeScale, actualScale);
      b.squeezeMin = Math.min(b.squeezeMin, actualScale);
      b.squeezeHold = Math.max(b.squeezeHold, 0.10);
    } else if (b.squeezeHold <= 0) {
      this.releaseSqueeze(b);
      return;
    }

    const forcedScale = SP.clamp(b.squeezeStartScale * (1 - b.squeezeTime / 0.38), 0, 1);
    b.squeezeScale = Math.min(b.squeezeScale, forcedScale);

    if (b.squeezeTime > 0.85 && b.squeezeScale > 0.55) {
      this.releaseSqueeze(b);
      return;
    }

    if (b.squeezeScale < cfg.splitEpsilon) {
      if (this.state !== 'NORMAL') {
        this.releaseSqueeze(b);
        return;
      }
      if (this.balls.length + 1 > cfg.maxBalls) {
        this.maxBallsHit = true;
        this.releaseSqueeze(b, true);
        return;
      }
      this.splitBall(b);
    }
  };

  World.prototype.releaseSqueeze = function (b, maxed) {
    b.state = 'NORMAL';
    b.squeezeScale = 1;
    b.cooldown = 0.12;
    const tx = -b.squeezeNy, ty = b.squeezeNx;
    const sign = Math.random() < 0.5 ? 1 : -1;
    const kick = maxed ? 180 : 120;
    b.vx = tx * sign * kick + SP.rand(-35, 35);
    b.vy = ty * sign * kick + SP.rand(-35, 35);
    b.x = SP.lerp(b.x, b.squeezeCx, 0.5);
    b.y = SP.lerp(b.y, b.squeezeCy, 0.5);
  };

  World.prototype.splitBall = function (b) {
    const cfg = this.cfg;
    const r0 = b.r;
    const rc = r0 * Math.sqrt(cfg.g);
    const nx = b.squeezeNx, ny = b.squeezeNy;
    const tx = -ny, ty = nx;
    const hueBase = (b.hue + 38 + SP.rand(-18, 18) + 360) % 360;
    const baseVx = b.vx * 0.35;
    const baseVy = b.vy * 0.35;
    const sep = 150 + SP.rand(-25, 55);

    for (let k = 0; k < 2; k++) {
      const sign = k === 0 ? 1 : -1;
      const off = rc + 3;
      const jitter = SP.rand(-4, 4);
      // Eject the children along the gap (the tangent to the squeeze axis),
      // not across it.  Across the axis is where the two rigid bodies are;
      // a child placed there is pushed outside the clamp and can never be
      // squeezed again (the opposed-piston preset exposed this).
      let x = b.x + tx * sign * off + nx * jitter;
      let y = b.y + ty * sign * off + ny * jitter;
      const pos = this.clampBallPosition(x, y, rc);
      x = pos.x; y = pos.y;
      const vx = baseVx + tx * sign * sep * 0.55 + nx * SP.rand(-70, 70);
      const vy = baseVy + ty * sign * sep * 0.55 + ny * SP.rand(-70, 70);
      const hue = (hueBase + k * 14 + 360) % 360;
      this.balls.push(this.createBall(x, y, vx, vy, rc, hue, { cooldown: cfg.cooldown, bodyImmunity: 1.0 }));
    }

    const idx = this.balls.indexOf(b);
    if (idx >= 0) this.balls.splice(idx, 1);
    this.splits++;
    this.spawnSplitFx(b.x, b.y, nx, ny, hueBase, r0);
    this.pushAudio({ type: 'split', x: b.x, y: b.y, hue: hueBase, r: r0 });
    this.shake = Math.max(this.shake, 1.1);
  };

  World.prototype.spawnHitSparks = function (x, y, nx, ny, hue, strength) {
    if (this.particles.length > this.cfg.maxParticles) return;
    const count = Math.min(6, Math.floor(strength / 60));
    for (let i = 0; i < count; i++) {
      const a = Math.atan2(ny, nx) + Math.PI + SP.rand(-1.1, 1.1);
      const sp = SP.rand(40, 140);
      this.particles.push({
        x: x + SP.rand(-2, 2), y: y + SP.rand(-2, 2),
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        life: SP.rand(0.15, 0.35), maxLife: 0.35,
        size: SP.rand(1, 2.5), hue: hue, drag: 0.9
      });
    }
  };

  World.prototype.spawnSplitFx = function (x, y, nx, ny, hue, r) {
    this.flashes.push({ x: x, y: y, r: r * 0.9, life: 0.26, maxLife: 0.26, hue: hue });
    this.rings.push({ x: x, y: y, r: r * 0.25, vr: 330, life: 0.36, maxLife: 0.36, hue: hue, width: 3 });
    const count = 12;
    for (let i = 0; i < count; i++) {
      const a = Math.atan2(ny, nx) + Math.PI / 2 + SP.rand(-1.0, 1.0);
      const sp = SP.rand(70, 280);
      this.particles.push({
        x: x + SP.rand(-3, 3), y: y + SP.rand(-3, 3),
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        life: SP.rand(0.25, 0.65), maxLife: 0.65,
        size: SP.rand(1.2, 3.8), hue: hue + SP.rand(-25, 25), drag: 0.9
      });
    }
    if (this.particles.length > this.cfg.maxParticles) {
      this.particles.splice(0, this.particles.length - this.cfg.maxParticles);
    }
  };

  World.prototype.updateEffects = function (dt) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      const drag = Math.pow(p.drag == null ? 0.92 : p.drag, dt * 60);
      p.vx *= drag; p.vy *= drag;
      p.life -= dt;
      if (p.life <= 0) this.particles.splice(i, 1);
    }
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.r += r.vr * dt;
      r.life -= dt;
      if (r.life <= 0) this.rings.splice(i, 1);
    }
    for (let i = this.flashes.length - 1; i >= 0; i--) {
      const f = this.flashes[i];
      f.life -= dt;
      if (f.life <= 0) this.flashes.splice(i, 1);
    }
    this.shake *= Math.exp(-5.5 * dt);
    if (this.shake < 0.04) this.shake = 0;
    this.flash *= Math.exp(-7 * dt);
    if (this.flash < 0.004) this.flash = 0;
  };

  World.prototype.updateBroken = function (dt) {
    for (let i = this.balls.length - 1; i >= 0; i--) {
      const b = this.balls[i];
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.vx *= (1 - 0.18 * dt);
      b.vy *= (1 - 0.18 * dt);
      b.fade -= dt / 2.2;
      if (b.fade <= 0) this.balls.splice(i, 1);
    }
    for (let i = this.fragments.length - 1; i >= 0; i--) {
      const f = this.fragments[i];
      f.x += f.vx * dt;
      f.y += f.vy * dt;
      f.angle += f.spin * dt;
      f.vx *= (1 - 0.28 * dt);
      f.vy *= (1 - 0.28 * dt);
      f.life -= dt;
      if (f.life <= 0) this.fragments.splice(i, 1);
    }
    this.timeScale = SP.lerp(this.timeScale, 1, Math.min(1, dt * 2.2));
  };

  World.prototype.getAvailableArea = function () {
    const cfg = this.cfg;
    let bodyArea = 0;
    for (let i = 0; i < this.bodies.length; i++) {
      const body = this.bodies[i];
      const pts = body.shape.points;
      let length = 0;
      for (let k = 0; k < pts.length - 1; k++) {
        length += Math.hypot(pts[k + 1].x - pts[k].x, pts[k + 1].y - pts[k].y);
      }
      bodyArea += 2 * body.shape.halfWidth * length +
                  Math.PI * body.shape.halfWidth * body.shape.halfWidth;
    }
    const circle = Math.PI * cfg.R * cfg.R;
    const hub = this.hubEnabled ? Math.PI * cfg.hubR * cfg.hubR : 0;
    return Math.max(1, circle - hub - bodyArea);
  };

  World.prototype.updateFill = function () {
    let total = 0;
    for (let i = 0; i < this.balls.length; i++) {
      const b = this.balls[i];
      total += Math.PI * b.r * b.r;
    }
    this.totalArea = total;
    this.fillRatio = total / this.getAvailableArea();
    if (this.fillRatio > this.maxFill) this.maxFill = this.fillRatio;
    if (this.state === 'NORMAL' && this.fillRatio >= 1) {
      this.startCracking();
    }
  };

  World.prototype.startCracking = function () {
    if (this.state !== 'NORMAL') return;
    this.state = 'CRACKING';
    this.crackStart = this.t;
    this.crackProgress = 0;
    this.timeScale = 0.30;
    this.shake = 7;
    this.flash = 0.7;
    this.generateCracks();
    this.spawnCrackSparks();
    this.pushAudio({ type: 'crack' });
  };

  World.prototype.generateCracks = function () {
    this.cracks = [];
    const C = this.center;
    const N = 18;
    for (let i = 0; i < N; i++) {
      let a = (i / N) * TAU + SP.rand(-0.06, 0.06);
      let r = this.cfg.R;
      const pts = [];
      const steps = 4 + SP.randInt(0, 3);
      for (let s = 0; s < steps; s++) {
        pts.push({ x: C.x + Math.cos(a) * r, y: C.y + Math.sin(a) * r });
        a += SP.rand(-0.20, 0.20);
        r -= SP.rand(18, 58);
      }
      pts.push({ x: C.x + Math.cos(a) * r, y: C.y + Math.sin(a) * r });
      this.cracks.push({
        pts: pts,
        delay: SP.rand(0, 0.35),
        width: SP.rand(1.2, 2.8)
      });
    }
  };

  World.prototype.spawnCrackSparks = function () {
    const C = this.center;
    const R = this.cfg.R;
    for (let i = 0; i < 70; i++) {
      const a = SP.rand(0, TAU);
      const sp = SP.rand(40, 260);
      const hue = SP.rand(0, 45) + 350;
      this.particles.push({
        x: C.x + Math.cos(a) * R,
        y: C.y + Math.sin(a) * R,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        life: SP.rand(0.3, 0.9),
        maxLife: 0.9,
        size: SP.rand(1.2, 3.5),
        hue: hue,
        drag: 0.93
      });
    }
  };

  World.prototype.finishBreak = function () {
    if (this.state === 'BROKEN') return;
    this.state = 'BROKEN';
    this.breakStart = this.t;
    this.breakTime = this.t;
    this.timeScale = 0.55;
    this.shake = 14;
    this.flash = 1.0;
    this.spawnFragments();
    this.spawnBreakParticles();
    this.brokenBallCount = this.balls.length;
    this.showStats = true;

    const C = this.center;
    for (let i = 0; i < this.balls.length; i++) {
      const b = this.balls[i];
      const dx = b.x - C.x, dy = b.y - C.y;
      const d = Math.hypot(dx, dy) || 1;
      b.vx += (dx / d) * SP.rand(180, 340);
      b.vy += (dy / d) * SP.rand(180, 340);
      b.fade = 1;
      b.state = 'NORMAL';
      b.squeezeScale = 1;
    }

    this.bodyFly = this.bodies.map((body, i) => {
      const tr = this.getBodyTransform(body, i);
      const a = tr.angle + i * Math.PI;
      return {
        x: 0, y: 0, angle: 0,
        vx: Math.cos(a) * 150,
        vy: Math.sin(a) * 150,
        spin: SP.rand(-2.6, 2.6),
        alpha: 1
      };
    });
    this.hubFly = this.hubEnabled ? {
      x: 0, y: 0, angle: 0,
      vx: SP.rand(-80, 80),
      vy: SP.rand(-80, 80),
      spin: SP.rand(-1.4, 1.4),
      alpha: 1
    } : null;
    this.pushAudio({ type: 'boom' });
  };

  World.prototype.spawnFragments = function () {
    this.fragments = [];
    const C = this.center;
    const R = this.cfg.R;
    const N = 30;
    for (let i = 0; i < N; i++) {
      const a0 = (i / N) * TAU + SP.rand(-0.03, 0.03);
      const a1 = ((i + 1) / N) * TAU - SP.rand(0.01, 0.05);
      const mid = (a0 + a1) / 2;
      const rIn = R - SP.rand(6, 15);
      const rOut = R + SP.rand(4, 15);
      const ox = C.x + Math.cos(mid) * R;
      const oy = C.y + Math.sin(mid) * R;
      const pts = [];
      const steps = 4;
      for (let s = 0; s <= steps; s++) {
        const a = a0 + (a1 - a0) * s / steps;
        pts.push({
          x: Math.cos(a) * rIn - Math.cos(mid) * R,
          y: Math.sin(a) * rIn - Math.sin(mid) * R
        });
      }
      for (let s = steps; s >= 0; s--) {
        const a = a0 + (a1 - a0) * s / steps;
        const rr = rOut + (s % 2 === 0 ? SP.rand(0, 9) : 0);
        pts.push({
          x: Math.cos(a) * rr - Math.cos(mid) * R,
          y: Math.sin(a) * rr - Math.sin(mid) * R
        });
      }
      const speed = SP.rand(110, 380);
      const tang = SP.rand(-130, 130);
      this.fragments.push({
        x: ox, y: oy, pts: pts,
        vx: Math.cos(mid) * speed - Math.sin(mid) * tang,
        vy: Math.sin(mid) * speed + Math.cos(mid) * tang,
        angle: 0, spin: SP.rand(-3.2, 3.2),
        life: SP.rand(2.2, 3.6), maxLife: 3.6,
        hue: SP.rand(350, 420), width: SP.rand(1.4, 3.0)
      });
    }
  };

  World.prototype.spawnBreakParticles = function () {
    const C = this.center;
    const R = this.cfg.R;
    for (let i = 0; i < 130; i++) {
      const a = SP.rand(0, TAU);
      const sp = SP.rand(80, 420);
      const hue = SP.rand(0, 60) + 340;
      this.particles.push({
        x: C.x + Math.cos(a) * R,
        y: C.y + Math.sin(a) * R,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        life: SP.rand(0.4, 1.3),
        maxLife: 1.3,
        size: SP.rand(1.2, 4.2),
        hue: hue,
        drag: 0.94
      });
    }
  };

  World.prototype.pushAudio = function (ev) {
    if (this.audioEvents.length > 70) this.audioEvents.shift();
    this.audioEvents.push(ev);
  };

  World.prototype.setSpeed = function (newSpeed) {
    const old = this.cfg.speed;
    if (old > 0 && Math.abs(newSpeed - old) > 1e-6) {
      const k = newSpeed / old;
      for (let i = 0; i < this.balls.length; i++) {
        this.balls[i].vx *= k;
        this.balls[i].vy *= k;
      }
    }
    this.cfg.speed = newSpeed;
  };

  World.prototype.fastForward = function (seconds) {
    const dt = 1 / 60;
    const steps = Math.ceil(seconds / dt);
    for (let i = 0; i < steps; i++) {
      this.step(dt);
      this.audioEvents.length = 0;
      if (this.state === 'BROKEN') break;
    }
    return this.getState();
  };

  World.prototype.getState = function () {
    return {
      state: this.state,
      preset: this.cfg.preset,
      hub: this.hubEnabled,
      bodies: this.bodies.length,
      balls: this.balls.length,
      splits: this.splits,
      fill: this.fillRatio,
      maxFill: this.maxFill,
      totalArea: this.totalArea,
      available: this.getAvailableArea(),
      t: this.t,
      startTime: this.startTime,
      breakTime: this.breakTime,
      maxBalls: this.cfg.maxBalls,
      maxBallsHit: this.maxBallsHit,
      brokenBallCount: this.brokenBallCount,
      showStats: this.showStats,
      timeScale: this.timeScale
    };
  };

  SP.World = World;
})(window.SP);
