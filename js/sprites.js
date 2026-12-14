/* Pre-rendered neon ball sprites.  One sprite per 15 degrees of hue,
   with a soft glow, a shaded body and a specular highlight. */
(function (SP) {
  'use strict';

  const SPRITE_SIZE = 128;
  const BALL_R = 40;          // radius of the solid ball inside the sprite
  const GLOW_R = 64;          // glow reaches the sprite edge
  const HUE_STEP = 15;
  const HUE_COUNT = 360 / HUE_STEP;

  let sprites = null;
  let flashSprite = null;
  let sparkSprite = null;

  function makeBall(hue) {
    const cv = document.createElement('canvas');
    cv.width = SPRITE_SIZE;
    cv.height = SPRITE_SIZE;
    const ctx = cv.getContext('2d');
    const c = SPRITE_SIZE / 2;

    // soft outer glow
    const glow = ctx.createRadialGradient(c, c, BALL_R * 0.45, c, c, GLOW_R);
    glow.addColorStop(0.00, 'hsla(' + hue + ',100%,70%,0.50)');
    glow.addColorStop(0.45, 'hsla(' + hue + ',100%,60%,0.22)');
    glow.addColorStop(0.75, 'hsla(' + hue + ',100%,55%,0.07)');
    glow.addColorStop(1.00, 'hsla(' + hue + ',100%,50%,0.00)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(c, c, GLOW_R, 0, SP.TAU);
    ctx.fill();

    // body with a lit upper-left
    ctx.save();
    ctx.beginPath();
    ctx.arc(c, c, BALL_R, 0, SP.TAU);
    ctx.clip();

    const body = ctx.createRadialGradient(c - BALL_R * 0.28, c - BALL_R * 0.32, BALL_R * 0.05,
                                          c, c, BALL_R * 1.05);
    body.addColorStop(0.00, 'hsl(' + hue + ',100%,96%)');
    body.addColorStop(0.18, 'hsl(' + hue + ',100%,78%)');
    body.addColorStop(0.58, 'hsl(' + hue + ',100%,58%)');
    body.addColorStop(0.88, 'hsl(' + hue + ',100%,42%)');
    body.addColorStop(1.00, 'hsl(' + hue + ',100%,24%)');
    ctx.fillStyle = body;
    ctx.fillRect(0, 0, SPRITE_SIZE, SPRITE_SIZE);

    // specular hotspot
    const spec = ctx.createRadialGradient(c - BALL_R * 0.30, c - BALL_R * 0.36, 0,
                                          c - BALL_R * 0.30, c - BALL_R * 0.36, BALL_R * 0.34);
    spec.addColorStop(0.00, 'rgba(255,255,255,0.95)');
    spec.addColorStop(0.35, 'rgba(255,255,255,0.35)');
    spec.addColorStop(1.00, 'rgba(255,255,255,0.00)');
    ctx.fillStyle = spec;
    ctx.fillRect(0, 0, SPRITE_SIZE, SPRITE_SIZE);

    // dark lower-right rim for volume
    const shade = ctx.createRadialGradient(c + BALL_R * 0.35, c + BALL_R * 0.38, BALL_R * 0.1,
                                           c + BALL_R * 0.20, c + BALL_R * 0.24, BALL_R * 0.95);
    shade.addColorStop(0.00, 'rgba(0,0,0,0.00)');
    shade.addColorStop(0.70, 'rgba(0,0,0,0.00)');
    shade.addColorStop(1.00, 'rgba(0,0,0,0.45)');
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, SPRITE_SIZE, SPRITE_SIZE);
    ctx.restore();

    // crisp rim
    ctx.beginPath();
    ctx.arc(c, c, BALL_R - 0.7, 0, SP.TAU);
    ctx.strokeStyle = 'hsla(' + hue + ',100%,85%,0.85)';
    ctx.lineWidth = 1.6;
    ctx.stroke();

    return cv;
  }

  function makeFlash() {
    const cv = document.createElement('canvas');
    cv.width = SPRITE_SIZE;
    cv.height = SPRITE_SIZE;
    const ctx = cv.getContext('2d');
    const c = SPRITE_SIZE / 2;
    const g = ctx.createRadialGradient(c, c, 0, c, c, c);
    g.addColorStop(0.00, 'rgba(255,255,255,1.0)');
    g.addColorStop(0.18, 'rgba(255,255,255,0.85)');
    g.addColorStop(0.45, 'rgba(180,230,255,0.30)');
    g.addColorStop(1.00, 'rgba(120,200,255,0.00)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, SPRITE_SIZE, SPRITE_SIZE);
    return cv;
  }

  function makeSpark() {
    const cv = document.createElement('canvas');
    cv.width = 32;
    cv.height = 32;
    const ctx = cv.getContext('2d');
    const g = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
    g.addColorStop(0.00, 'rgba(255,255,255,1.0)');
    g.addColorStop(0.25, 'rgba(255,255,255,0.75)');
    g.addColorStop(0.60, 'rgba(160,220,255,0.20)');
    g.addColorStop(1.00, 'rgba(120,200,255,0.00)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 32, 32);
    return cv;
  }

  function ensure() {
    if (sprites) return;
    sprites = [];
    for (let i = 0; i < HUE_COUNT; i++) {
      sprites.push(makeBall(i * HUE_STEP));
    }
    flashSprite = makeFlash();
    sparkSprite = makeSpark();
  }

  SP.sprites = {
    ball: function (hue) {
      ensure();
      const idx = Math.round((((hue % 360) + 360) % 360) / HUE_STEP) % HUE_COUNT;
      return sprites[idx];
    },
    flash: function () { ensure(); return flashSprite; },
    spark: function () { ensure(); return sparkSprite; },
    // Draw a ball of radius r at (x,y).  Optional squash: short axis = r*scale,
    // long axis = r/sqrt(scale), rotated so the short axis follows (nx,ny).
    drawBall: function (ctx, x, y, r, hue, scale, nx, ny, alpha) {
      const spr = SP.sprites.ball(hue);
      const s = scale == null ? 1 : SP.clamp(scale, 0.015, 1);
      const a = alpha == null ? 1 : alpha;
      if (s >= 0.999 && a >= 0.999) {
        const drawR = GLOW_R * r / BALL_R;
        ctx.drawImage(spr, x - drawR, y - drawR, drawR * 2, drawR * 2);
        return;
      }
      ctx.save();
      ctx.globalAlpha = a;
      if (s < 0.999) {
        const angle = Math.atan2(ny || 0, nx || 1) - Math.PI / 2;
        ctx.translate(x, y);
        ctx.rotate(angle);
        ctx.scale(1 / Math.sqrt(s), s);
        ctx.drawImage(spr, -GLOW_R * r / BALL_R, -GLOW_R * r / BALL_R,
                      GLOW_R * 2 * r / BALL_R, GLOW_R * 2 * r / BALL_R);
      } else {
        const drawR = GLOW_R * r / BALL_R;
        ctx.drawImage(spr, x - drawR, y - drawR, drawR * 2, drawR * 2);
      }
      ctx.restore();
    },
    drawFlash: function (ctx, x, y, radius, alpha) {
      const spr = SP.sprites.flash();
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.globalCompositeOperation = 'lighter';
      ctx.drawImage(spr, x - radius, y - radius, radius * 2, radius * 2);
      ctx.restore();
    },
    drawSpark: function (ctx, x, y, radius, hue, alpha) {
      const spr = SP.sprites.spark();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = SP.rgba(hue, alpha, 100, 70);
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, SP.TAU);
      ctx.fill();
      ctx.drawImage(spr, x - radius * 2, y - radius * 2, radius * 4, radius * 4);
    }
  };
})(window.SP);
