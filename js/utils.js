/* Small math helpers shared by physics and rendering. */
(function (SP) {
  'use strict';

  SP.clamp = function (v, a, b) { return v < a ? a : (v > b ? b : v); };
  SP.lerp = function (a, b, t) { return a + (b - a) * t; };
  SP.rand = function (a, b) { return a + Math.random() * (b - a); };
  SP.randInt = function (a, b) { return Math.floor(SP.rand(a, b + 1)); };
  SP.dist = function (ax, ay, bx, by) { return Math.hypot(bx - ax, by - ay); };
  SP.len = function (x, y) { return Math.hypot(x, y); };

  SP.closestPointOnSegment = function (px, py, ax, ay, bx, by) {
    const abx = bx - ax, aby = by - ay;
    const apx = px - ax, apy = py - ay;
    const len2 = abx * abx + aby * aby;
    let t = len2 > 1e-12 ? (apx * abx + apy * aby) / len2 : 0;
    t = SP.clamp(t, 0, 1);
    return { x: ax + abx * t, y: ay + aby * t, t: t };
  };

  SP.hueToRgb = function (h, s, l) {
    h = ((h % 360) + 360) % 360;
    s /= 100; l /= 100;
    const c = (1 - Math.abs(2 * l - 1)) * s;
    const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
    const m = l - c / 2;
    let r = 0, g = 0, b = 0;
    if (h < 60) { r = c; g = x; }
    else if (h < 120) { r = x; g = c; }
    else if (h < 180) { g = c; b = x; }
    else if (h < 240) { g = x; b = c; }
    else if (h < 300) { r = x; b = c; }
    else { r = c; b = x; }
    return {
      r: Math.round((r + m) * 255),
      g: Math.round((g + m) * 255),
      b: Math.round((b + m) * 255)
    };
  };

  SP.rgba = function (hue, alpha, s, l) {
    const c = SP.hueToRgb(hue, s == null ? 100 : s, l == null ? 60 : l);
    return 'rgba(' + c.r + ',' + c.g + ',' + c.b + ',' + alpha + ')';
  };

  SP.formatPct = function (v) {
    return (v * 100).toFixed(1) + '%';
  };

  SP.formatTime = function (v) {
    return v.toFixed(1) + 's';
  };

  SP.shuffle = function (arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    }
    return arr;
  };
})(window.SP);
