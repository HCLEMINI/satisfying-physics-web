/* Global namespace, default parameters and rigid-body presets.
   All lengths are in logical canvas pixels (800 x 800 scene). */
window.SP = window.SP || {};

SP.TAU = Math.PI * 2;

SP.DEFAULTS = {
  size: 800,
  R: 360,              // boundary radius
  hubR: 42,            // central gear / solid hub radius
  r0: 65,              // initial ball radius
  v0Min: 100,          // initial speed range, px/s
  v0Max: 160,
  restitution: 0.90,   // ball vs rigid body / hub
  wallRestitution: 0.96,
  friction: 0.10,      // tangential damping on rigid contacts
  g: 0.75,             // area gain per child (total area x 2g per split)
  children: 2,
  cooldown: 0.50,      // split immunity, seconds
  splitEpsilon: 0.02,  // squeeze ratio that triggers a split
  maxBalls: 600,       // hard cap, protects the browser
  captureProbability: 1.0,
  preset: 'dual-arm',
  periodA: 2.0,
  periodB: 3.5,
  speed: 1.0,          // ball speed multiplier
  simSpeed: 1.0,       // simulation speed multiplier
  sound: true,
  maxParticles: 600
};

/* A capsule chain: a polyline with a half-width.  This one shape can draw a
   straight arm, a curved blade, a piston paddle or any other rigid link. */
function curvePoints(rIn, rOut, sweep, n) {
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const a = sweep * t;
    const r = rIn + (rOut - rIn) * t;
    pts.push({ x: Math.cos(a) * r, y: Math.sin(a) * r });
  }
  return pts;
}

SP.PRESETS = {
  'dual-arm': {
    name: '双旋臂',
    hub: true,
    periodA: 2.0,
    periodB: 3.5,
    r0: 65,
    bodies: [
      {
        shape: { points: [{ x: 42, y: 0 }, { x: 334, y: 0 }], halfWidth: 26, color: '#22d3ee', color2: '#0ea5e9' },
        motion: { type: 'rotate', phase: 0, direction: 1 }
      },
      {
        shape: { points: [{ x: 42, y: 0 }, { x: 334, y: 0 }], halfWidth: 26, color: '#f472b6', color2: '#d946ef' },
        motion: { type: 'rotate', phase: Math.PI / 2, direction: 1 }
      }
    ]
  },

  'piston': {
    name: '对置活塞',
    hub: false,
    periodA: 2.0,
    periodB: 2.0,
    r0: 85,
    start: { x: 0, y: 0 },
    bodies: [
      {
        shape: { points: [{ x: 0, y: -220 }, { x: 0, y: 220 }], halfWidth: 18, color: '#22d3ee', color2: '#0ea5e9' },
        motion: { type: 'piston', axisAngle: 0, base: 120, amplitude: 110, phase: 0 }
      },
      {
        shape: { points: [{ x: 0, y: -220 }, { x: 0, y: 220 }], halfWidth: 18, color: '#f472b6', color2: '#d946ef' },
        motion: { type: 'piston', axisAngle: Math.PI, base: 120, amplitude: 110, phase: 0 }
      }
    ]
  },

  'curved': {
    name: '曲柄夹钳',
    hub: true,
    periodA: 5.0,
    periodB: 7.0,
    r0: 65,
    bodies: [
      {
        shape: { points: curvePoints(42, 334, 1.05, 12), halfWidth: 16, color: '#22d3ee', color2: '#0ea5e9' },
        motion: { type: 'rotate', phase: 0, direction: 1 }
      },
      {
        shape: { points: curvePoints(42, 334, -1.05, 12), halfWidth: 16, color: '#f472b6', color2: '#d946ef' },
        motion: { type: 'rotate', phase: Math.PI / 2, direction: -1 }
      }
    ]
  },

  'oscillate': {
    name: '摆动拍板',
    hub: true,
    periodA: 4.0,
    periodB: 4.0,
    r0: 65,
    bodies: [
      {
        shape: { points: [{ x: 42, y: 0 }, { x: 334, y: 0 }], halfWidth: 26, color: '#22d3ee', color2: '#0ea5e9' },
        motion: { type: 'oscillate', baseAngle: 0, amplitude: 1.45, sign: 1, phase: 0 }
      },
      {
        shape: { points: [{ x: 42, y: 0 }, { x: 334, y: 0 }], halfWidth: 26, color: '#f472b6', color2: '#d946ef' },
        motion: { type: 'oscillate', baseAngle: Math.PI, amplitude: 1.45, sign: -1, phase: 0 }
      }
    ]
  },

  'arm-piston': {
    name: '旋臂 + 活塞',
    hub: true,
    periodA: 4.0,
    periodB: 3.0,
    r0: 65,
    bodies: [
      {
        shape: { points: [{ x: 42, y: 0 }, { x: 334, y: 0 }], halfWidth: 26, color: '#22d3ee', color2: '#0ea5e9' },
        motion: { type: 'rotate', phase: 0, direction: 1 }
      },
      {
        shape: { points: [{ x: 0, y: -260 }, { x: 0, y: 260 }], halfWidth: 18, color: '#f472b6', color2: '#d946ef' },
        motion: { type: 'piston', axisAngle: 0, base: 160, amplitude: 80, phase: 0 }
      }
    ]
  }
};

SP.clone = function (obj) {
  return JSON.parse(JSON.stringify(obj));
};

SP.mergeConfig = function (base, patch) {
  const out = SP.clone(base);
  if (!patch) return out;
  Object.keys(patch).forEach(function (k) {
    const v = patch[k];
    if (v && typeof v === 'object' && !Array.isArray(v) && out[k] && typeof out[k] === 'object') {
      Object.assign(out[k], v);
    } else {
      out[k] = v;
    }
  });
  return out;
};
