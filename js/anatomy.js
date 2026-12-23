/*
 * anatomy.js: the horse's body as a signed distance field, polygonised once at load.
 *
 * Units are metres. +x is forward, +y is up, +z is the horse's right side.
 * The trunk, head and legs are lofts (splined cross-sections); muscles and bony
 * landmarks are blended in or carved out as separate operations. The field is
 * symmetrical, so only z >= 0 is described and the mesher mirrors it.
 */
(function () {
  'use strict';
  const E = (window.Equus = window.Equus || {});

  // ------------------------------------------------------------------ helpers
  const { min, max, abs, sqrt, hypot, pow, sin, cos, PI } = Math;
  const RAD = PI / 180;
  const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  E.math = { clamp, lerp, smooth };

  // Head space: s runs from the poll towards the muzzle, f towards the face.
  const HEAD = { x: 1.205, y: 1.945, ang: -53.5 * RAD };
  HEAD.ax = cos(HEAD.ang); HEAD.ay = sin(HEAD.ang);
  HEAD.nx = -HEAD.ay; HEAD.ny = HEAD.ax;
  const H = (s, f, z = 0) => [HEAD.x + HEAD.ax * s + HEAD.nx * f, HEAD.y + HEAD.ay * s + HEAD.ny * f, z];
  const HD = HEAD.ang / RAD;
  E.HEAD = HEAD; E.headPoint = H;
  E.toHead = (x, y) => {
    const dx = x - HEAD.x, dy = y - HEAD.y;
    return [dx * HEAD.ax + dy * HEAD.ay, dx * HEAD.nx + dy * HEAD.ny];
  };

  // The eyeball: centre, radius and an outward-facing local frame.
  const EYE = { c: H(0.205, 0.034, 0.0790), r: 0.0275 };
  (() => {
    const out = [0.30, 0.10, 0.95], l = hypot(...out);
    EYE.o = out.map(v => v / l);                       // out of the socket
    const a = [HEAD.ax * 0.93 + HEAD.nx * 0.34, HEAD.ay * 0.93 + HEAD.ny * 0.34, 0];
    const d = a[0] * EYE.o[0] + a[1] * EYE.o[1] + a[2] * EYE.o[2];
    const t = a.map((v, i) => v - d * EYE.o[i]), tl = hypot(...t);
    EYE.t = t.map(v => v / tl);                        // towards the inner corner (muzzle side)
    EYE.u = [                                          // up, towards the brow
      EYE.o[1] * EYE.t[2] - EYE.o[2] * EYE.t[1],
      EYE.o[2] * EYE.t[0] - EYE.o[0] * EYE.t[2],
      EYE.o[0] * EYE.t[1] - EYE.o[1] * EYE.t[0]];
    if (EYE.u[0] * HEAD.nx + EYE.u[1] * HEAD.ny < 0) EYE.u = EYE.u.map(v => -v);
  })();
  E.EYE = EYE;

  // ------------------------------------------------------------------- lofts
  /* A key is {t:[x,y], b:[x,y], w, z, m, p, qt, qb}: the section runs from b to t in
     side view; w is its half-width, z its lateral centre, m where along b..t it is
     widest. p squares it off vertically; q < 2 gives a ridge, q > 2 a flat top. */
  const F = ['tx', 'ty', 'bx', 'by', 'w', 'z', 'm', 'p', 'qt', 'qb'];
  function loft(keys, perKey = 24) {
    const K = keys.map(k => [k.t[0], k.t[1], k.b[0], k.b[1], k.w, k.z || 0, k.m ?? 0.5, k.p || 2, k.qt || 2, k.qb || 2]);
    const n = (K.length - 1) * perKey + 1, L = { n, keys: K.length };
    const v = F.map(() => new Float64Array(n));
    for (let i = 0; i < n; i++) {
      const g = i / perKey, j = min(K.length - 2, Math.floor(g)), t = g - j;
      const a = K[max(0, j - 1)], b = K[j], c = K[j + 1], d = K[min(K.length - 1, j + 2)];
      for (let f = 0; f < F.length; f++) {
        // Cardinal spline, a little tighter than Catmull-Rom so widths don't overshoot.
        const m0 = (c[f] - a[f]) * 0.46, m1 = (d[f] - b[f]) * 0.46, t2 = t * t, t3 = t2 * t;
        v[f][i] = (2 * t3 - 3 * t2 + 1) * b[f] + (t3 - 2 * t2 + t) * m0 + (3 * t2 - 2 * t3) * c[f] + (t3 - t2) * m1;
      }
    }
    const A = () => new Float64Array(n);
    Object.assign(L, { cx: A(), cy: A(), cz: v[5], ux: A(), uy: A(), nx: A(), ny: A(), at: A(), ab: A(), w: v[4], p: v[7], qt: v[8], qb: v[9] });
    for (let i = 0; i < n; i++) {
      const [tx, ty, bx, by, , , m] = v.map(a => a[i]);
      const len = hypot(tx - bx, ty - by);
      L.ux[i] = (tx - bx) / len; L.uy[i] = (ty - by) / len;
      L.cx[i] = lerp(bx, tx, m); L.cy[i] = lerp(by, ty, m);
      L.at[i] = len * (1 - m); L.ab[i] = len * m;
    }
    for (let i = 0; i < n; i++) {
      const a = max(0, i - 1), b = min(n - 1, i + 1);
      let nx = L.uy[i], ny = -L.ux[i];
      const mx = (v[0][b] + v[2][b] - v[0][a] - v[2][a]), my = (v[1][b] + v[3][b] - v[1][a] - v[3][a]);
      if (nx * mx + ny * my < 0) { nx = -nx; ny = -ny; }
      L.nx[i] = nx; L.ny[i] = ny;
    }
    return L;
  }

  // Where the last loft query landed: section (in key units), offsets within it, radii.
  let hitKey = 0, hitU = 0, hitV = 0, hitA = 1, hitB = 1;
  function loftDist(L, x, y, z) {
    const { n, cx, cy, nx, ny } = L;
    let lo = 0, hi = n - 1, over = 0, f = 0;
    const s0 = (x - cx[0]) * nx[0] + (y - cy[0]) * ny[0];
    const s1 = (x - cx[hi]) * nx[hi] + (y - cy[hi]) * ny[hi];
    if (s0 <= 0) { over = -s0; hi = 1; }
    else if (s1 >= 0) { over = s1; lo = hi - 1; f = 1; }
    else {
      let a = s0, b = s1;
      while (hi - lo > 1) {
        const m = (lo + hi) >> 1, s = (x - cx[m]) * nx[m] + (y - cy[m]) * ny[m];
        if (s > 0) { lo = m; a = s; } else { hi = m; b = s; }
      }
      f = a / (a - b);
    }
    hitKey = (lo + f) * (L.keys - 1) / (n - 1);
    const g = 1 - f;
    const u = (x - cx[lo] * g - cx[hi] * f) * (L.ux[lo] * g + L.ux[hi] * f) + (y - cy[lo] * g - cy[hi] * f) * (L.uy[lo] * g + L.uy[hi] * f);
    const v = z - L.cz[lo] * g - L.cz[hi] * f;
    const top = u > 0;
    const a = max(0.002, top ? L.at[lo] * g + L.at[hi] * f : L.ab[lo] * g + L.ab[hi] * f);
    const b = max(0.002, L.w[lo] * g + L.w[hi] * f);
    const p = L.p[lo] * g + L.p[hi] * f;
    const q = top ? L.qt[lo] * g + L.qt[hi] * f : L.qb[lo] * g + L.qb[hi] * f;
    hitU = u; hitV = v; hitA = a; hitB = b;
    const r = sqrt(u * u + v * v), A = abs(u) / a, B = abs(v) / b;
    let d;
    if (r < 1e-6) d = -min(a, b);
    else {
      // Newton on the logarithm of the scale, which needs no powers and settles in two or three steps.
      const la = p * Math.log(A + 1e-12), lb = q * Math.log(B + 1e-12); let t = -0.5 * Math.log(A * A + B * B);
      for (let i = 0; i < 4; i++) {
        const P = Math.exp(la + p * t), Q = Math.exp(lb + q * t), step = (P + Q - 1) / (p * P + q * Q);
        t -= step; if (step < 1e-4 && step > -1e-4) break;
      }
      d = r * (1 - Math.exp(t));
    }
    return over > 0 ? (d > 0 ? sqrt(d * d + over * over) : over) : d;
  }

  // -------------------------------------------------------- the horse, in keys
  const TRUNK = loft([
    { t: [-0.835, 1.400], b: [-0.835, 1.220], w: 0.050 },
    { t: [-0.775, 1.510], b: [-0.785, 1.080], w: 0.135, m: 0.55 },
    { t: [-0.660, 1.572], b: [-0.660, 0.990], w: 0.205, m: 0.58, qt: 1.9 },
    { t: [-0.500, 1.612], b: [-0.500, 0.970], w: 0.240, m: 0.58, qt: 1.8 },
    { t: [-0.330, 1.612], b: [-0.320, 0.968], w: 0.252, m: 0.55, qt: 1.75 },
    { t: [-0.150, 1.580], b: [-0.150, 0.925], w: 0.272, m: 0.52, qt: 1.8, qb: 2.1 },
    { t: [0.020, 1.552], b: [0.020, 0.880], w: 0.292, m: 0.49, qt: 1.8, qb: 2.15 },
    { t: [0.170, 1.550], b: [0.180, 0.858], w: 0.290, m: 0.46, qt: 1.65, qb: 2.1 },
    { t: [0.300, 1.590], b: [0.320, 0.850], w: 0.262, m: 0.43, qt: 1.45, qb: 2.0 },
    { t: [0.415, 1.632], b: [0.470, 0.868], w: 0.228, m: 0.42, qt: 1.38, qb: 2.0 },
    { t: [0.520, 1.655], b: [0.645, 0.930], w: 0.208, m: 0.42, qt: 1.42, qb: 2.2 },
    { t: [0.620, 1.700], b: [0.770, 1.060], w: 0.186, m: 0.42, qt: 1.50, qb: 2.3 },
    { t: [0.710, 1.752], b: [0.838, 1.205], w: 0.152, m: 0.43, qt: 1.55, qb: 2.1 },
    { t: [0.805, 1.806], b: [0.880, 1.345], w: 0.119, m: 0.46, qt: 1.60, qb: 1.9 },
    { t: [0.915, 1.862], b: [0.955, 1.460], w: 0.099, m: 0.50, qt: 1.65, qb: 1.8 },
    { t: [1.030, 1.912], b: [1.042, 1.555], w: 0.088, m: 0.53, qt: 1.70, qb: 1.8 },
    { t: [1.130, 1.932], b: [1.130, 1.640], w: 0.081, m: 0.56, qt: 1.80, qb: 1.9 },
    { t: [1.198, 1.926], b: [1.200, 1.720], w: 0.066, m: 0.56 },
    { t: [1.240, 1.890], b: [1.240, 1.790], w: 0.030, m: 0.56 }
  ]);
  const hk = (s, f, b, w, o = {}) => ({ t: H(s, f).slice(0, 2), b: H(s + (o.sb || 0), b).slice(0, 2), w, ...o });
  const HEADL = loft([
    hk(-0.040, -0.022, -0.075, 0.026),
    hk(0.005, 0.022, -0.115, 0.058, { m: 0.62 }),
    hk(0.070, 0.058, -0.168, 0.080, { m: 0.66, qt: 2.3 }),
    hk(0.140, 0.076, -0.208, 0.090, { m: 0.70, qt: 2.6, qb: 1.8 }),
    hk(0.210, 0.083, -0.222, 0.090, { m: 0.70, qt: 2.8, qb: 1.7 }),
    hk(0.280, 0.080, -0.204, 0.077, { m: 0.70, qt: 2.7, qb: 1.6 }),
    hk(0.350, 0.069, -0.164, 0.062, { m: 0.66, qt: 2.4, qb: 1.6 }),
    hk(0.420, 0.058, -0.134, 0.052, { m: 0.60, qt: 2.3, qb: 1.8 }),
    hk(0.490, 0.051, -0.114, 0.048, { m: 0.56, qt: 2.2, qb: 2.0 }),
    hk(0.545, 0.050, -0.106, 0.050, { m: 0.56, qt: 2.2, qb: 2.0 }),
    hk(0.595, 0.043, -0.094, 0.050, { m: 0.55, qt: 2.2, qb: 2.1 }),
    hk(0.632, 0.018, -0.084, 0.041, { m: 0.55 }),
    hk(0.653, -0.010, -0.062, 0.020, { m: 0.5 })
  ]);

  // Legs: t is the front of the limb, b the back.
  const FORE = loft([
    { t: [0.700, 1.190], b: [0.440, 1.090], w: 0.055, z: 0.150 },
    { t: [0.655, 1.040], b: [0.380, 0.985], w: 0.074, z: 0.158, m: 0.50 },
    { t: [0.625, 0.915], b: [0.388, 0.895], w: 0.072, z: 0.160, m: 0.52, p: 2.1 },
    { t: [0.608, 0.810], b: [0.414, 0.800], w: 0.064, z: 0.157, m: 0.54 },
    { t: [0.594, 0.700], b: [0.444, 0.695], w: 0.052, z: 0.152, m: 0.55 },
    { t: [0.580, 0.600], b: [0.470, 0.598], w: 0.042, z: 0.147, m: 0.55 },
    { t: [0.578, 0.545], b: [0.469, 0.545], w: 0.0425, z: 0.145, m: 0.55, p: 2.2, qt: 2.4 },
    { t: [0.579, 0.490], b: [0.468, 0.494], w: 0.0445, z: 0.144, m: 0.60, p: 2.3, qt: 2.8 },
    { t: [0.571, 0.435], b: [0.480, 0.435], w: 0.0385, z: 0.143, m: 0.58, p: 2.2, qt: 2.5 },
    { t: [0.561, 0.380], b: [0.482, 0.380], w: 0.0300, z: 0.142, m: 0.56 },
    { t: [0.557, 0.300], b: [0.479, 0.300], w: 0.0270, z: 0.141, m: 0.58 },
    { t: [0.559, 0.252], b: [0.473, 0.246], w: 0.0300, z: 0.140, m: 0.58 },
    { t: [0.569, 0.216], b: [0.467, 0.194], w: 0.0365, z: 0.140, m: 0.58 },
    { t: [0.590, 0.170], b: [0.505, 0.126], w: 0.0310, z: 0.140, m: 0.55 },
    { t: [0.616, 0.130], b: [0.531, 0.082], w: 0.0350, z: 0.140, m: 0.52 },
    { t: [0.640, 0.096], b: [0.545, 0.044], w: 0.0430, z: 0.140, m: 0.50 }
  ]);
  const HIND = loft([
    { t: [-0.380, 1.380], b: [-0.640, 1.440], w: 0.020, z: 0.140 },
    { t: [-0.300, 1.260], b: [-0.720, 1.330], w: 0.070, z: 0.150 },
    { t: [-0.300, 1.120], b: [-0.800, 1.190], w: 0.100, z: 0.152, m: 0.5 },
    { t: [-0.338, 0.990], b: [-0.812, 1.050], w: 0.101, z: 0.156, m: 0.55, p: 2.2 },
    { t: [-0.408, 0.880], b: [-0.795, 0.930], w: 0.083, z: 0.160, m: 0.56, p: 2.1 },
    { t: [-0.492, 0.780], b: [-0.770, 0.835], w: 0.062, z: 0.160, m: 0.56 },
    { t: [-0.578, 0.690], b: [-0.768, 0.750], w: 0.048, z: 0.157, m: 0.58 },
    { t: [-0.638, 0.618], b: [-0.796, 0.675], w: 0.0415, z: 0.153, m: 0.62, qb: 1.7 },
    { t: [-0.668, 0.560], b: [-0.810, 0.600], w: 0.0435, z: 0.150, m: 0.62, p: 2.2, qt: 2.4, qb: 1.8 },
    { t: [-0.684, 0.500], b: [-0.800, 0.510], w: 0.0395, z: 0.148, m: 0.60, p: 2.1, qt: 2.3 },
    { t: [-0.694, 0.430], b: [-0.787, 0.430], w: 0.0325, z: 0.146, m: 0.58 },
    { t: [-0.698, 0.330], b: [-0.780, 0.330], w: 0.0290, z: 0.144, m: 0.58 },
    { t: [-0.696, 0.258], b: [-0.787, 0.254], w: 0.0310, z: 0.143, m: 0.58 },
    { t: [-0.685, 0.216], b: [-0.790, 0.198], w: 0.0365, z: 0.142, m: 0.58 },
    { t: [-0.664, 0.170], b: [-0.752, 0.130], w: 0.0310, z: 0.142, m: 0.55 },
    { t: [-0.638, 0.130], b: [-0.728, 0.086], w: 0.0345, z: 0.142, m: 0.52 },
    { t: [-0.614, 0.096], b: [-0.714, 0.046], w: 0.0415, z: 0.142, m: 0.50 }
  ]);
  // Hooves: horizontal sections, toe in front, sole on the ground.
  const hoof = (x, z, toe, heel, w) => loft([
    { t: [x + toe * 0.22, 0.106], b: [x - heel * 0.62, 0.062], w: w * 0.72, z, m: 0.48, p: 2.1 },
    { t: [x + toe * 0.40, 0.080], b: [x - heel * 0.78, 0.044], w: w * 0.82, z, m: 0.48, p: 2.2 },
    { t: [x + toe * 0.70, 0.040], b: [x - heel * 0.92, 0.020], w: w * 0.93, z, m: 0.47, p: 2.4 },
    { t: [x + toe, -0.006], b: [x - heel * 1.02, -0.006], w, z, m: 0.46, p: 2.5 }
  ], 10);
  const FHOOF = hoof(0.608, 0.140, 0.092, 0.076, 0.0640);
  const HHOOF = hoof(-0.645, 0.142, 0.088, 0.076, 0.0595);

  // Root of the tail. The dock itself is a separate tube so it can lift freely.
  const DOCK = loft([
    { t: [-0.690, 1.560], b: [-0.700, 1.475], w: 0.042 },
    { t: [-0.780, 1.534], b: [-0.765, 1.462], w: 0.034 },
    { t: [-0.832, 1.500], b: [-0.800, 1.446], w: 0.024 }
  ]);
  E.lofts = { TRUNK, HEADL, FORE, HIND, FHOOF, HHOOF, DOCK };

  // Ears: where they root, and which way they stand.
  const EAR = (() => {
    const unit = v => v.map(c => c / hypot(...v)), up = unit([0.46, 0.86, 0.20]), o = [0.80, -0.30, 0.62], d = o[0] * up[0] + o[1] * up[1] + o[2] * up[2];
    return { base: H(0.030, 0.040, 0.053), up, open: unit(o.map((c, i) => c - d * up[i])) };   // open: the way the hollow faces
  })();
  E.EAR = EAR;

  // -------------------------------------------------------------- operations
  const ops = [];
  const add = o => { ops.push(o); return o; };
  function loftBounds(L, pad) {
    const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    for (let i = 0; i < L.n; i++) for (const e of [L.at[i], -L.ab[i]]) {
      const x = L.cx[i] + L.ux[i] * e, y = L.cy[i] + L.uy[i] * e;
      lo[0] = min(lo[0], x); hi[0] = max(hi[0], x); lo[1] = min(lo[1], y); hi[1] = max(hi[1], y);
      lo[2] = min(lo[2], L.cz[i] - L.w[i]); hi[2] = max(hi[2], L.cz[i] + L.w[i]);
    }
    return { lo: lo.map(v => v - pad), hi: hi.map(v => v + pad) };
  }
  const addLoft = (L, k) => add({ L, k, sub: false, box: loftBounds(L, k + 0.03), f: (x, y, z) => loftDist(L, x, y, z) });

  /* Ellipsoid: c centre, r radii along (long axis, across it in side view, lateral),
     a = angle of the long axis in side view, y = yaw outwards, both in degrees. */
  function ell(c, r, a, k, o = {}) {
    const ca = cos(a * RAD), sa = sin(a * RAD), cy = cos((o.y || 0) * RAD), sy = sin((o.y || 0) * RAD);
    const cr = cos((o.roll || 0) * RAD), sr = sin((o.roll || 0) * RAD);
    // Rows: long axis, across, lateral.
    const e1 = [ca * cy, sa * cy, sy];
    const n0 = [-sa, ca, 0], l0 = [-ca * sy, -sa * sy, cy];
    const e2 = n0.map((v, i) => v * cr + l0[i] * sr), e3 = n0.map((v, i) => -v * sr + l0[i] * cr);
    const [rx, ry, rz] = r, R = max(rx, ry, rz) + k + 0.03;
    return add({
      k, sub: !!o.sub, box: { lo: c.map(v => v - R), hi: c.map(v => v + R) }, axes: [e1, e2, e3],
      f(x, y, z) {
        const dx = x - c[0], dy = y - c[1], dz = z - c[2];
        const a1 = (dx * e1[0] + dy * e1[1] + dz * e1[2]) / rx, a2 = (dx * e2[0] + dy * e2[1] + dz * e2[2]) / ry, a3 = (dx * e3[0] + dy * e3[1] + dz * e3[2]) / rz;
        const k0 = sqrt(a1 * a1 + a2 * a2 + a3 * a3);
        if (k0 < 1e-6) return -min(rx, ry, rz);
        const b1 = a1 / rx, b2 = a2 / ry, b3 = a3 / rz;
        return k0 * (k0 - 1) / sqrt(b1 * b1 + b2 * b2 + b3 * b3);
      }
    });
  }
  // A chain of round cones through pts [[x,y,z,r],...]: tendons, veins, grooves, ridges.
  function cord(pts, k, o = {}) {
    const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    for (const p of pts) for (let i = 0; i < 3; i++) { lo[i] = min(lo[i], p[i] - p[3] - k - 0.03); hi[i] = max(hi[i], p[i] + p[3] + k + 0.03); }
    return add({
      k, sub: !!o.sub, box: { lo, hi },
      f(x, y, z) {
        let best = 1e9;
        for (let i = 0; i + 1 < pts.length; i++) {
          const a = pts[i], b = pts[i + 1], ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
          const t = clamp(((x - a[0]) * ux + (y - a[1]) * uy + (z - a[2]) * uz) / (ux * ux + uy * uy + uz * uz), 0, 1);
          const px = x - a[0] - ux * t, py = y - a[1] - uy * t, pz = z - a[2] - uz * t;
          const d = sqrt(px * px + py * py + pz * pz) - lerp(a[3], b[3], t);
          if (d < best) best = d;
        }
        return best;
      }
    });
  }
  const cut = { sub: true };
  /* Reliefs move the skin by a few millimetres with a soft falloff. A swell is an
     ellipsoidal patch (flat = how much of it is plateau); a crease follows a line.
     Positive amounts raise the surface, negative ones press it in. */
  function swell(c, r, a, amt, o = {}) {
    const e = ell(c, r, a, 0, o), flat = o.flat || 0, [e1, e2, e3] = e.axes;
    // The box hugs the tilted ellipsoid, so few points pay for a patch they are not on.
    const R = c.map((_, i) => hypot(r[0] * e1[i], r[1] * e2[i], r[2] * e3[i]));
    e.rel = true; e.box = { lo: c.map((v, i) => v - R[i]), hi: c.map((v, i) => v + R[i]) };
    const [a1, a2, a3] = e1.map(v => v / r[0]), [b1, b2, b3] = e2.map(v => v / r[1]), [g1, g2, g3] = e3.map(v => v / r[2]), [cx, cy, cz] = c;
    e.f = (x, y, z) => {
      x -= cx; y -= cy; z -= cz;
      const p = x * a1 + y * a2 + z * a3, q = x * b1 + y * b2 + z * b3, w = x * g1 + y * g2 + z * g3, t2 = p * p + q * q + w * w;
      if (t2 >= 1) return 0;
      const t = sqrt(t2), u = t <= flat ? 0 : (t - flat) / (1 - flat), v = 1 - u * u; return -amt * v * v;
    };
    return e;
  }
  function crease(pts, width, amt, taper = 0.3) {
    const lens = [0];
    for (let i = 1; i < pts.length; i++) lens.push(lens[i - 1] + hypot(...pts[i].map((v, k) => v - pts[i - 1][k])));
    const total = lens[lens.length - 1];
    return add({
      rel: true, k: 0, sub: false,
      box: { lo: [0, 1, 2].map(i => min(...pts.map(p => p[i])) - width), hi: [0, 1, 2].map(i => max(...pts.map(p => p[i])) + width) },
      f(x, y, z) {
        let best = width * width, at = 0;
        for (let i = 0; i + 1 < pts.length; i++) {
          const a = pts[i], b = pts[i + 1], ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
          const t = clamp(((x - a[0]) * ux + (y - a[1]) * uy + (z - a[2]) * uz) / (ux * ux + uy * uy + uz * uz), 0, 1);
          const px = x - a[0] - ux * t, py = y - a[1] - uy * t, pz = z - a[2] - uz * t, d = px * px + py * py + pz * pz;
          if (d < best) { best = d; at = (lens[i] + (lens[i + 1] - lens[i]) * t) / total; }
        }
        const v = 1 - best / (width * width); if (v <= 0) return 0;
        const e = taper > 0 ? smooth(0, taper, at) * smooth(0, taper, 1 - at) : 1;
        return amt * v * v * e;
      }
    });
  }

  /* Where two muscles meet: a narrow V between rounded shoulders, drawn in side view
     (points are [x, y]) on the outside of the body, from depth zmin outwards. */
  function seam(pts, width, amt, o = {}) {
    const lens = [0], taper = o.taper ?? 0.28, zmin = o.z ?? 0.05;
    for (let i = 1; i < pts.length; i++) lens.push(lens[i - 1] + hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const total = lens[lens.length - 1];
    return add({
      rel: true, k: 0, sub: false,
      box: { lo: [min(...pts.map(p => p[0])) - width, min(...pts.map(p => p[1])) - width, 0], hi: [max(...pts.map(p => p[0])) + width, max(...pts.map(p => p[1])) + width, 0.4] },
      f(x, y, z) {
        if (z < zmin) return 0;
        let best = width * width, at = 0;
        for (let i = 0; i + 1 < pts.length; i++) {
          const a = pts[i], b = pts[i + 1], ux = b[0] - a[0], uy = b[1] - a[1], t = clamp(((x - a[0]) * ux + (y - a[1]) * uy) / (ux * ux + uy * uy), 0, 1);
          const px = x - a[0] - ux * t, py = y - a[1] - uy * t, d = px * px + py * py;
          if (d < best) { best = d; at = (lens[i] + (lens[i + 1] - lens[i]) * t) / total; }
        }
        const u = sqrt(best + 8e-5) / width; if (u >= 1) return 0;
        // Pressed in along the line, with the muscle bellies standing a little proud on either side.
        const v = (1 - u) * (1 - u), belly = u * u * (1 - u) * (1 - u) * 6.0;
        return amt * (v - belly * 0.55) * smooth(0, taper, at) * smooth(0, taper, 1 - at) * smooth(zmin, zmin + 0.05, z);
      }
    });
  }

  addLoft(TRUNK, 0);
  // Hindquarters
  ell([-0.455, 1.430, 0.110], [0.260, 0.150, 0.125], -8, 0.10);                 // gluteals
  ell([-0.690, 1.200, 0.115], [0.235, 0.135, 0.100], 78, 0.09);                 // hamstrings
  addLoft(HIND, 0.08);
  swell([-0.318, 1.485, 0.225], [0.125, 0.080, 0.120], -30, 0.017);             // point of hip
  swell([-0.400, 1.130, 0.235], [0.210, 0.120, 0.120], 62, 0.015, { flat: 0.3 });   // quadriceps
  swell([-0.352, 0.975, 0.190], [0.070, 0.055, 0.090], 60, 0.013);              // stifle
  swell([-0.620, 1.180, 0.255], [0.260, 0.110, 0.120], 76, 0.010, { flat: 0.4 });   // biceps femoris
  swell([-0.545, 0.850, 0.215], [0.160, 0.070, 0.080], 54, 0.014, { flat: 0.2 });   // gaskin
  crease([[-0.330, 0.985, 0.170], [-0.262, 1.080, 0.215], [-0.205, 1.180, 0.250]], 0.050, -0.012, 0.35);                          // fold of the flank
  // Shoulder and forehand
  addLoft(FORE, 0.07);
  ell([0.728, 1.155, 0.108], [0.105, 0.078, 0.078], -62, 0.09);                 // point of shoulder
  ell([0.715, 1.065, 0.072], [0.110, 0.070, 0.062], 66, 0.07);                  // pectorals
  swell([0.520, 1.380, 0.215], [0.260, 0.080, 0.130], -52, 0.017, { flat: 0.25 });  // scapular muscles
  swell([0.460, 1.130, 0.235], [0.190, 0.130, 0.110], 44, 0.020, { flat: 0.10 });   // triceps
  swell([0.600, 0.880, 0.205], [0.150, 0.055, 0.070], 98, 0.016, { flat: 0.2 });    // extensor of the forearm
  swell([0.430, 0.865, 0.190], [0.130, 0.048, 0.070], 82, 0.010);               // flexors
  swell([0.388, 0.955, 0.180], [0.055, 0.042, 0.060], 60, 0.015);               // point of elbow
  crease([[0.660, 0.960, 0.140], [0.625, 0.880, 0.110]], 0.050, 0.010);                                                      // chest meets forearm
  // Neck
  ell([0.930, 1.480, 0.030], [0.300, 0.060, 0.062], 53, 0.09);                  // sternocephalicus and windpipe
  crease([[1.090, 1.660, 0.085], [0.965, 1.500, 0.100], [0.875, 1.350, 0.122], [0.825, 1.230, 0.140]], 0.046, 0.016, 0.4);         // jugular groove
  crease([[0.885, 1.200, 0.000], [0.860, 1.090, 0.000], [0.760, 0.960, 0.000]], 0.050, 0.018);                               // between the pectorals
  // Belly, flank and ribs
  swell([-0.230, 1.330, 0.280], [0.170, 0.120, 0.140], 75, -0.020);             // hollow of the flank
  swell([0.330, 0.990, 0.250], [0.200, 0.090, 0.140], 78, -0.012);              // girth, behind the elbow
  for (let i = 0; i < 5; i++) crease([[0.060 - i * 0.062, 1.330, 0.300], [0.035 - i * 0.068, 1.180, 0.310], [0.030 - i * 0.070, 1.060, 0.290]], 0.030, 0.0016);  // a hint of rib

  // The muscle bellies, full and round, then the valleys between them
  swell([-0.505, 1.405, 0.255], [0.190, 0.105, 0.120], 62, 0.012, { flat: 0.15 });  // gluteus medius
  swell([-0.655, 1.190, 0.250], [0.230, 0.070, 0.110], 82, 0.010, { flat: 0.20 });  // biceps femoris
  swell([-0.330, 1.235, 0.275], [0.140, 0.080, 0.110], 66, 0.009, { flat: 0.15 });  // tensor of the thigh
  swell([0.385, 1.215, 0.275], [0.165, 0.080, 0.110], 64, 0.012, { flat: 0.10 });   // long head of the triceps
  swell([0.560, 1.130, 0.250], [0.095, 0.065, 0.090], 40, 0.010, { flat: 0.10 });   // lateral head
  swell([0.720, 1.255, 0.200], [0.130, 0.060, 0.090], -58, 0.010, { flat: 0.15 });  // over the point of the shoulder
  swell([0.850, 1.790, 0.000], [0.310, 0.115, 0.085], 27, 0.024, { flat: 0.15 });   // crest of the neck
  seam([[0.480, 1.560], [0.585, 1.400], [0.690, 1.235]], 0.085, 0.0080);                                  // spine of the scapula
  seam([[0.540, 1.610], [0.670, 1.455], [0.765, 1.310], [0.805, 1.200]], 0.100, 0.0165);                  // front of the shoulder
  seam([[0.390, 1.490], [0.500, 1.335], [0.610, 1.205], [0.675, 1.140]], 0.088, 0.0110, { taper: 0.42 });                  // deltoid | triceps
  seam([[0.270, 1.430], [0.268, 1.260], [0.300, 1.110], [0.360, 0.985]], 0.100, 0.0145);                  // triceps | ribs
  seam([[0.375, 1.330], [0.430, 1.190], [0.465, 1.050]], 0.075, 0.0070);                                  // the two heads of the triceps
  seam([[0.690, 1.085], [0.590, 1.015], [0.450, 0.955]], 0.066, 0.0110, { taper: 0.42 });                                  // triceps | forearm
  seam([[1.110, 1.830], [0.960, 1.675], [0.820, 1.535], [0.690, 1.420]], 0.090, 0.0105, { z: 0.02 });     // top of the brachiocephalicus
  seam([[1.010, 1.862], [0.860, 1.735], [0.720, 1.630], [0.570, 1.585]], 0.085, 0.0075, { z: 0.02 });     // splenius | trapezius
  seam([[0.930, 1.625], [0.800, 1.550], [0.660, 1.515]], 0.050, 0.0055, { z: 0.03 });                     // serratus, fanning from the shoulder
  seam([[0.240, 1.500], [0.000, 1.462], [-0.230, 1.485]], 0.095, 0.0065, { taper: 0.4 });                 // under the long muscle of the back
  seam([[0.180, 1.000], [-0.010, 1.055], [-0.150, 1.170], [-0.225, 1.310]], 0.110, 0.0085, { taper: 0.4 });   // last ribs
  seam([[-0.345, 1.430], [-0.460, 1.345], [-0.520, 1.270]], 0.095, 0.0065, { taper: 0.4 });                               // tensor of the thigh | gluteal
  seam([[-0.505, 1.565], [-0.580, 1.430], [-0.575, 1.280], [-0.515, 1.130], [-0.440, 1.005]], 0.105, 0.0135);   // gluteal and quadriceps | biceps femoris
  seam([[-0.665, 1.510], [-0.722, 1.340], [-0.735, 1.160], [-0.712, 0.990], [-0.668, 0.880]], 0.080, 0.0145);   // biceps femoris | semitendinosus
  seam([[-0.455, 0.965], [-0.560, 0.858], [-0.665, 0.725]], 0.055, 0.0090);                               // down the gaskin
  seam([[-0.405, 0.920], [-0.510, 0.800], [-0.620, 0.680]], 0.036, 0.0050);
  seam([[0.590, 0.985], [0.567, 0.800], [0.550, 0.620]], 0.036, 0.0075);                                  // extensors of the forearm
  seam([[0.505, 0.950], [0.502, 0.800], [0.500, 0.620]], 0.036, 0.0080);                                  // extensors | flexors

  // Joints, tendons and feet
  swell([0.470, 0.520, 0.146], [0.036, 0.024, 0.045], 88, 0.013);               // accessory carpal
  swell([0.580, 0.508, 0.144], [0.048, 0.036, 0.050], 90, 0.010, { flat: 0.55 });   // carpus, square in front
  crease([[0.590, 0.462, 0.110], [0.598, 0.458, 0.144], [0.590, 0.462, 0.178]], 0.018, 0.003, 0);                                 // step below it
  for (const z of [0.104, 0.186]) { swell([0.530, 0.555, z], [0.032, 0.024, 0.022], 90, 0.008, { flat: 0.2 }); crease([[0.560, 0.520, z], [0.520, 0.512, z], [0.488, 0.520, z]], 0.016, 0.0035, 0.2); }   // ends of the radius, and the joint
  for (const z of [0.112, 0.170]) crease([[0.507, 0.452, z], [0.510, 0.340, z], [0.508, 0.235, z]], 0.021, 0.0115, 0.32);    // groove, bone | tendon
  crease([[0.482, 0.425, 0.142], [0.481, 0.330, 0.141], [0.478, 0.250, 0.140]], 0.013, -0.003, 0.3);                       // flexor tendon
  swell([0.468, 0.203, 0.140], [0.036, 0.034, 0.055], 100, 0.014, { flat: 0.25 });   // sesamoids
  swell([0.535, 0.212, 0.140], [0.040, 0.030, 0.050], 100, 0.005, { flat: 0.3 });   // fetlock
  ell([-0.806, 0.642, 0.150], [0.050, 0.016, 0.016], 74, 0.024);                // point of hock
  cord([[-0.790, 0.705, 0.152, 0.011], [-0.770, 0.800, 0.156, 0.011], [-0.754, 0.900, 0.158, 0.008]], 0.024);                // Achilles tendon
  for (const z of [0.106, 0.208]) crease([[-0.722, 0.820, z], [-0.750, 0.720, z], [-0.760, 0.650, z]], 0.036, 0.018, 0.3);    // hollow in front of it
  for (const z of [0.106, 0.196]) swell([-0.712, 0.590, z], [0.050, 0.034, 0.026], 100, 0.007, { flat: 0.2 });             // sides of the hock
  crease([[-0.700, 0.655, 0.120], [-0.664, 0.640, 0.152], [-0.700, 0.655, 0.186]], 0.030, 0.005, 0.2);                      // bend of the hock
  for (const z of [0.113, 0.175]) crease([[-0.752, 0.490, z], [-0.748, 0.360, z], [-0.752, 0.240, z]], 0.021, 0.0115, 0.32);
  crease([[-0.784, 0.470, 0.146], [-0.780, 0.360, 0.144], [-0.784, 0.260, 0.143]], 0.013, -0.003, 0.3);
  swell([-0.790, 0.206, 0.142], [0.036, 0.034, 0.055], 100, 0.014, { flat: 0.25 });
  swell([-0.728, 0.214, 0.142], [0.040, 0.030, 0.050], 100, 0.005, { flat: 0.3 });
  for (const [x, y, z] of [[0.553, 0.150, 0.140], [-0.700, 0.152, 0.142]]) for (const s of [-1, 1]) swell([x, y, z + s * 0.030], [0.050, 0.026, 0.020], -56, -0.004);
  addLoft(FHOOF, 0.013);
  addLoft(HHOOF, 0.013);

  ell([-0.795, 1.270, 0.000], [0.190, 0.050, 0.055], 86, 0.07);                 // fills between the buttocks
  addLoft(DOCK, 0.04);

  // Head
  addLoft(HEADL, 0.036);
  swell(H(0.180, -0.110, 0.088), [0.140, 0.120, 0.085], HD - 10, 0.013, { flat: 0.58 });  // masseter, a flat disc
  crease([H(0.030, -0.030, 0.080), H(0.028, -0.095, 0.074), H(0.055, -0.155, 0.064), H(0.110, -0.200, 0.050)], 0.034, 0.014, 0.25);     // behind the jaw
  swell(H(0.100, 0.030, 0.085), [0.070, 0.042, 0.060], HD, 0.008);              // temple
  crease([H(0.258, -0.012, 0.087), H(0.330, -0.026, 0.074), H(0.425, -0.038, 0.057)], 0.021, -0.0095, 0.4);                        // facial crest
  crease([H(0.310, -0.075, 0.072), H(0.380, -0.078, 0.060), H(0.460, -0.066, 0.052)], 0.040, 0.0090, 0.4);                         // hollow of the cheek below it
  crease([H(0.158, 0.046, 0.090), H(0.190, 0.068, 0.088), H(0.228, 0.068, 0.081), H(0.258, 0.050, 0.076)], 0.022, -0.0100, 0.35);  // brow
  crease([H(0.168, 0.022, 0.095), H(0.110, 0.010, 0.090), H(0.050, 0.004, 0.078)], 0.020, -0.0065, 0.3);                           // zygomatic arch
  swell(H(0.128, 0.050, 0.088), [0.036, 0.022, 0.040], HD + 14, -0.013);        // hollow above the eye
  crease([H(0.250, 0.012, 0.084), H(0.310, 0.014, 0.074), H(0.400, 0.010, 0.061), H(0.500, 0.010, 0.052)], 0.030, 0.0075, 0.3);     // beside the nasal bone
  crease([H(0.330, -0.180, 0.000), H(0.240, -0.232, 0.000), H(0.140, -0.225, 0.000)], 0.045, 0.020, 0.45);                         // between the jaws
  cord([-0.034, 0.010].map((t, i) => [...EAR.base.map((c, k) => c + EAR.up[k] * t + EAR.open[k] * 0.009), i ? 0.0255 : 0.036]), 0.032);                      // stump of the ear

  // Muzzle: nostrils, lips and chin
  swell(H(0.584, 0.004, 0.054), [0.060, 0.046, 0.048], HD + 20, 0.013, { flat: 0.35 });  // nostril flare
  swell(H(0.512, 0.004, 0.054), [0.040, 0.030, 0.040], HD, -0.006);             // hollow behind it
  ell(H(0.614, -0.026, 0.016), [0.035, 0.037, 0.034], HD, 0.032);               // upper lip
  ell(H(0.626, 0.004, 0.000), [0.036, 0.040, 0.036], HD, 0.030);               // the round front of the nose
  ell(H(0.594, -0.090, 0.000), [0.036, 0.022, 0.033], HD - 6, 0.018);           // lower lip and chin
  swell(H(0.535, -0.106, 0.000), [0.040, 0.030, 0.060], HD, -0.008);            // the curb groove behind the chin
  ell(H(0.589, 0.002, 0.069), [0.0290, 0.0170, 0.024], HD + 50, 0.015, { sub: true, y: 26 });   // nostril opening
  ell(H(0.576, 0.008, 0.044), [0.024, 0.013, 0.020], HD + 30, 0.010, cut);      // its inner passage
  crease([H(0.492, -0.078, 0.057), H(0.535, -0.074, 0.056), H(0.580, -0.068, 0.052), H(0.615, -0.063, 0.042), H(0.642, -0.059, 0.024), H(0.654, -0.057, 0.000)], 0.0105, 0.0095, 0.10);   // mouth

  // Eye: a lid bulge around the eyeball, opened along an almond.
  ell(EYE.c, [EYE.r + 0.0065, EYE.r + 0.0060, EYE.r + 0.0045], HD, 0.018);
  // Folds of the lids, one above the eye and two softer ones below.
  const lidLine = (up, k) => Array.from({ length: 9 }, (_, i) => { const e = -1 + i / 4, a = e * 0.0243 * (k * 0.5 + 0.55), b = (up ? 0.0150 : -0.0120) * k * (1 - e * e * 0.85); return EYE.c.map((c, j) => c + EYE.t[j] * a + EYE.u[j] * b + EYE.o[j] * (EYE.r * 0.93 - 0.006 * (k - 1) * 2)); });
  crease(lidLine(true, 1.62), 0.0075, 0.0034, 0.25); crease(lidLine(false, 1.62), 0.0070, 0.0026, 0.3); crease(lidLine(false, 2.25), 0.0080, 0.0022, 0.35);
  const almond = (a, b) => {
    const e = clamp(a / 0.0245, -1, 1);
    const up = 0.0146 * (1 - e * e) + 0.0005, dn = 0.0112 * (1 - e * e * 0.98) + 0.0003;
    return b > 0 ? b - up : -b - dn;
  };
  E.almond = almond;
  add({
    k: 0.0050, sub: true, box: { lo: EYE.c.map(v => v - 0.05), hi: EYE.c.map(v => v + 0.05) },
    f(x, y, z) {
      const dx = x - EYE.c[0], dy = y - EYE.c[1], dz = z - EYE.c[2];
      const a = dx * EYE.t[0] + dy * EYE.t[1] + dz * EYE.t[2], b = dx * EYE.u[0] + dy * EYE.u[1] + dz * EYE.u[2], c = dx * EYE.o[0] + dy * EYE.o[1] + dz * EYE.o[2];
      return max(almond(a, b) * 0.8, 0.004 - c, abs(a) - 0.0245);
    }
  });

  /* What tells a mare from a stallion, at its natural, resting size: a small udder between
     the thighs, or a sheath along the belly with the scrotum behind it. Kept apart from the
     body, so that the two can be swapped without building the horse again. */
  const apart = shape => { const n = ops.length; shape(); return ops.splice(n); };
  const PARTS = {
    mare: apart(() => {
      ell([-0.455, 0.962, 0.031], [0.076, 0.031, 0.035], -4, 0.042);
      cord([[-0.440, 0.939, 0.032, 0.0105], [-0.436, 0.923, 0.034, 0.0070]], 0.014);
    }),
    stallion: apart(() => {
      cord([[-0.440, 0.962, 0, 0.020], [-0.370, 0.940, 0, 0.029], [-0.315, 0.924, 0, 0.031], [-0.284, 0.922, 0, 0.026]], 0.045);   // a pouch of loose skin, slung lowest near the front,
      ell([-0.238, 0.934, 0], [0.018, 0.008, 0.026], -20, 0.020, { sub: true });     // and the crease that parts its lip from the belly
      cord([[-0.505, 0.955, 0.014, 0.018], [-0.508, 0.925, 0.020, 0.020]], 0.030);
      ell([-0.510, 0.908, 0.024], [0.046, 0.040, 0.028], 10, 0.022);
    })
  };
  E.SEXES = { mare: { name: 'Mare' }, stallion: { name: 'Stallion' } };

  // --------------------------------------------------------------- evaluation
  const smin = (a, b, k) => { if (k <= 0) return min(a, b); const h = max(k - abs(a - b), 0) / k; return min(a, b) - h * h * k * 0.25; };
  function evalOps(list, x, y, z) {
    z = abs(z);
    let d = 1e3;
    for (let i = 0; i < list.length; i++) {
      const o = list[i], e = o.f(x, y, z);
      if (o.rel) d += e; else d = o.sub ? -smin(-d, e, o.k) : smin(d, e, o.k);
    }
    return -smin(-d, y - 0.001, 0.007);     // flat soles, edges just rounded
  }
  const inBox = (b, x, y, z, r) => x > b.lo[0] - r && x < b.hi[0] + r && y > b.lo[1] - r && y < b.hi[1] + r && abs(z) > b.lo[2] - r && abs(z) < b.hi[2] + r;
  const active = (all, x, y, z, r) => all.filter(o => inBox(o.box, x, y, z, r));
  /* Of a list, the ops that can still shape the surface within r of a point: a part that
     is further off than the nearest one by more than any blend reaches has no say there. */
  const BLEND = max(...ops.map(o => o.k || 0));
  const relevant = (list, x, y, z, r) => {
    let best = 1e3; const e = list.map(o => o.rel || o.sub ? 0 : o.f(x, y, abs(z)));
    list.forEach((o, i) => { if (!o.rel && !o.sub) best = min(best, e[i]); });
    return list.filter((o, i) => o.rel || o.sub || e[i] < best + BLEND + 3.5 * r + 0.01);
  };
  E.field = (x, y, z) => evalOps(ops, x, y, z);
  // Height of the skin at (x, z), looking down from above: where the mane and forelock root.
  E.skinTop = (x, z) => { let lo = 1.4; for (let y = 1.45; y < 2.2; y += 0.05) if (E.field(x, y, z) < 0) lo = y; let hi = lo + 0.05; for (let i = 0; i < 11; i++) { const m = (lo + hi) / 2; if (E.field(x, m, z) < 0) lo = m; else hi = m; } return lo; };
  // Single lofts: cheap colliders for the hair.
  E.trunkDist = (x, y, z) => loftDist(TRUNK, x, y, z);
  E.headDist = (x, y, z) => loftDist(HEADL, x, y, z);
  E.hindDist = (x, y, z) => loftDist(HIND, x, y, z);

  // ------------------------------------------------------------------ mesher
  // Grid lines: finer where the head, hooves and face need it.
  function lines(spans) {
    const out = [spans[0][0]];
    for (const [a, b, h] of spans) { const n = max(1, Math.round((b - a) / h)); for (let i = 1; i <= n; i++) out.push(a + (b - a) * i / n); }
    return Float64Array.from(out);
  }

  E.buildBody = async function (quality, onProgress) {
    const [b, q] = quality === 'low' ? [1.8, 1.3] : [1, 1];   // for phones, wider cells: more so on body and legs than on the head
    const eye = EYE.c, nos = H(0.588, 0, 0);
    const X = lines([[-0.99, -0.83, 0.0135 * b], [-0.83, -0.56, 0.0085 * b], [-0.56, 0.43, 0.0115 * b], [0.43, 0.70, 0.0085 * b], [0.70, 0.95, 0.0095 * b], [0.95, 1.12, 0.0095 * q], [1.12, eye[0] - 0.036, 0.0064 * q], [eye[0] - 0.036, eye[0] + 0.036, 0.0030 * q], [eye[0] + 0.036, nos[0] - 0.045, 0.0060 * q], [nos[0] - 0.045, 1.625, 0.0036 * q]]);
    const Y = lines([[-0.02, 0.10, 0.0070 * q], [0.10, 0.74, 0.0090 * b], [0.74, 1.36, 0.0125 * b], [1.36, nos[1] + 0.045, 0.0040 * q], [nos[1] + 0.045, eye[1] - 0.032, 0.0066 * q], [eye[1] - 0.032, eye[1] + 0.032, 0.0030 * q], [eye[1] + 0.032, 2.04, 0.0070 * q]]);
    const half = lines([[0.0025, 0.036, 0.0052 * q], [0.036, 0.073, 0.0037 * q], [0.073, 0.125, 0.0052 * q], [0.125, 0.21, 0.0080 * q], [0.21, 0.36, 0.0130 * q]]);
    let tick = performance.now();
    const pipe = new MessageChannel();     // yields without the browser's timer throttling
    const breathe = async p => {
      if (performance.now() - tick < 50) return;
      onProgress && onProgress(p);
      await new Promise(r => { pipe.port1.onmessage = r; pipe.port2.postMessage(0); });
      tick = performance.now();
    };

    return net(ops, X, Y, half, breathe);
  };

  /* A mare's or stallion's own parts: the body with them on, cut back to where they show.
     lift is how far each vertex stands off the plain body. */
  E.buildParts = async function (sex, quality) {
    const q = quality === 'low' ? 1.45 : 1, full = await net([...ops, ...PARTS[sex]], lines([[-0.68, -0.14, 0.0065 * q]]), lines([[0.84, 1.03, 0.0060 * q]]), lines([[0.0025, 0.115, 0.0055 * q]]), async () => {});
    const at = v => [full.position[v * 3], full.position[v * 3 + 1], full.position[v * 3 + 2]], lift = Float32Array.from({ length: full.count }, (_, v) => Math.max(0, E.field(...at(v))));
    const kept = [], to = new Int32Array(full.count).fill(-1), index = [];
    for (let i = 0; i < full.index.length; i += 3) {
      const t = full.index.subarray(i, i + 3); if (Math.max(lift[t[0]], lift[t[1]], lift[t[2]]) < 0.0004) continue;
      for (const v of t) { if (to[v] < 0) { to[v] = kept.length; kept.push(v); } index.push(to[v]); }
    }
    const take = (a, n) => Float32Array.from({ length: kept.length * n }, (_, i) => a[kept[Math.floor(i / n)] * n + i % n]);
    return { sex, position: take(full.position, 3), normal: take(full.normal, 3), ao: take(full.ao, 1), curve: take(full.curve, 1), lift: take(lift, 1), index: new Uint32Array(index), count: kept.length };
  };

  /* Surface nets on a rectilinear grid, symmetrical about z = 0. Blocks far from the surface are
     skipped after one sample; the vertices are then pulled onto the exact surface with Newton steps. */
  async function net(all, X, Y, half, breathe) {
    const Z = new Float64Array(half.length * 2);
    for (let i = 0; i < half.length; i++) { Z[half.length + i] = half[i]; Z[half.length - 1 - i] = -half[i]; }
    const nx = X.length, ny = Y.length, nz = Z.length, mid = half.length;
    const id = (i, j, k) => (i * ny + j) * nz + k;
    const val = new Float32Array(nx * ny * nz).fill(1);
    const B = 8;
    /* Sample in blocks of 8, then 4: one probe at the centre rules most of them out.
       Only z > 0 is evaluated; the far side is its mirror image. */
    const live = [];
    const visit = (bi, bj, bk, size, list) => {
      const i1 = min(nx, bi + size), j1 = min(ny, bj + size), k1 = min(nz, bk + size);
      const i2 = min(nx - 1, i1), j2 = min(ny - 1, j1), k2 = min(nz - 1, k1);
      const x = (X[bi] + X[i2]) / 2, y = (Y[bj] + Y[j2]) / 2, z = (Z[bk] + Z[k2]) / 2;
      const ex = X[i2] - X[bi], ey = Y[j2] - Y[bj], ez = Z[k2] - Z[bk], r = sqrt(ex * ex + ey * ey + ez * ez) / 2;
      const sub = relevant(list.filter(o => inBox(o.box, x, y, z, r)), x, y, z, r);
      if (!sub.length) return;
      const d = evalOps(sub, x, y, z);
      if (abs(d) > r * 2.2 + 0.02) {
        if (d < 0) for (let i = bi; i < i1; i++) for (let j = bj; j < j1; j++) for (let k = bk; k < k1; k++) val[id(i, j, k)] = val[id(i, j, nz - 1 - k)] = -1;
        return;
      }
      if (size > 4) {
        const h = size / 2;
        for (let a = bi; a < i1; a += h) for (let b = bj; b < j1; b += h) for (let c = bk; c < k1; c += h) visit(a, b, c, h, sub);
        return;
      }
      live.push(bi, bj, bk);
      for (let i = bi; i < i1; i++) for (let j = bj; j < j1; j++) for (let k = bk; k < k1; k++) val[id(i, j, k)] = val[id(i, j, nz - 1 - k)] = evalOps(sub, X[i], Y[j], Z[k]);
    };
    for (let bi = 0; bi < nx; bi += B) {
      for (let bj = 0; bj < ny; bj += B) for (let bk = mid; bk < nz; bk += B) visit(bi, bj, bk, B, all);
      await breathe(0.5 * bi / nx);
    }

    // One vertex per cell the surface crosses, near side first and mirrored after.
    const cell = new Int32Array(nx * ny * nz).fill(-1);
    const pos = [], idx = [], twin = [];
    const c8 = new Float64Array(8);
    const place = (i, j, k) => {
      if (i < 0 || j < 0 || i > nx - 2 || j > ny - 2 || k > nz - 2 || cell[id(i, j, k)] >= 0) return;
      let m = 0;
      for (let c = 0; c < 8; c++) { const v = val[id(i + (c & 1), j + (c >> 1 & 1), k + (c >> 2))]; c8[c] = v; if (v < 0) m |= 1 << c; }
      if (m === 0 || m === 255) return;
      let x = 0, y = 0, z = 0, n = 0;
      for (let a = 0; a < 8; a++) for (let s = 1; s < 8; s <<= 1) {
        const b = a | s; if (b === a || (m >> a & 1) === (m >> b & 1)) continue;
        const t = c8[a] / (c8[a] - c8[b]);
        x += (a & 1) + (s === 1 ? t : 0); y += (a >> 1 & 1) + (s === 2 ? t : 0); z += (a >> 2) + (s === 4 ? t : 0); n++;
      }
      const v = pos.length / 3, w = nz - 2 - k;
      cell[id(i, j, k)] = v; twin.push(v);
      const px = lerp(X[i], X[i + 1], x / n), py = lerp(Y[j], Y[j + 1], y / n), pz = w === k ? 0 : lerp(Z[k], Z[k + 1], z / n);
      pos.push(px, py, pz);
      if (w !== k) { cell[id(i, j, w)] = v + 1; twin.push(v); pos.push(px, py, -pz); }
    };
    // Cells can straddle a live block and its lower neighbour, hence the -1.
    for (let b = 0; b < live.length; b += 3)
      for (let i = live[b] - 1; i < live[b] + 4; i++) for (let j = live[b + 1] - 1; j < live[b + 1] + 4; j++) for (let k = live[b + 2] - 1; k < live[b + 2] + 4; k++) place(i, j, k);
    const quad = (a, b, c, d, flip) => {
      if (a < 0 || b < 0 || c < 0 || d < 0) return;
      flip ? idx.push(a, c, b, a, d, c) : idx.push(a, b, c, a, c, d);
    };
    for (let b = 0; b < live.length; b += 3) for (let i = max(1, live[b]); i < min(nx - 1, live[b] + 4); i++) for (let j = max(1, live[b + 1]); j < min(ny - 1, live[b + 1] + 4); j++) for (let kk = live[b + 2]; kk < min(nz - 1, live[b + 2] + 4); kk++) for (const k of [kk, nz - 1 - kk]) {
      if (k < 1 || k > nz - 2) continue;
      const v = val[id(i, j, k)] < 0;
      if (v !== val[id(i + 1, j, k)] < 0) quad(cell[id(i, j - 1, k - 1)], cell[id(i, j, k - 1)], cell[id(i, j, k)], cell[id(i, j - 1, k)], !v);
      if (v !== val[id(i, j + 1, k)] < 0) quad(cell[id(i - 1, j, k - 1)], cell[id(i - 1, j, k)], cell[id(i, j, k)], cell[id(i, j, k - 1)], !v);
      if (k > kk - 1 || k === nz - 1 - kk) if (v !== val[id(i, j, k + 1)] < 0) quad(cell[id(i - 1, j - 1, k)], cell[id(i, j - 1, k)], cell[id(i, j, k)], cell[id(i - 1, j, k)], !v);
    }
    // Edges that cross between a live block and a neighbour that was ruled out cannot
    // change sign, so every quad has been emitted exactly once above.

    const N = pos.length / 3, P = new Float32Array(pos), NRM = new Float32Array(N * 3), AO = new Float32Array(N), CV = new Float32Array(N);
    const cache = new Map();   // op lists for small cubes of space
    const near = (x, y, z) => {
      const i = Math.floor(x * 20), j = Math.floor(y * 20), k = Math.floor(abs(z) * 20), key = (i + 50) * 4e4 + (j + 50) * 200 + k;
      let l = cache.get(key);
      if (!l) { const cx = (i + 0.5) / 20, cy = (j + 0.5) / 20, cz = (k + 0.5) / 20; cache.set(key, l = relevant(active(all, cx, cy, cz, 0.052), cx, cy, cz, 0.052)); }
      return l;
    };
    const TRI = [1, 0, -0.5, 0.8660254, -0.5, -0.8660254];   // three ways round, evenly spaced
    const g = [0, 0, 0];
    const grad = (l, x, y, z, e) => {
      const a = evalOps(l, x + e, y - e, z - e), b = evalOps(l, x - e, y - e, z + e), c = evalOps(l, x - e, y + e, z - e), d = evalOps(l, x + e, y + e, z + e);
      g[0] = (a - b - c + d) / (4 * e); g[1] = (-a - b + c + d) / (4 * e); g[2] = (-a + b - c + d) / (4 * e);
      return sqrt(g[0] * g[0] + g[1] * g[1] + g[2] * g[2]) || 1;
    };
    for (let v = 0; v < N; v++) {
      const w = twin[v];
      if (w !== v) {                    // the mirrored half
        P[v * 3] = P[w * 3]; P[v * 3 + 1] = P[w * 3 + 1]; P[v * 3 + 2] = -P[w * 3 + 2];
        NRM[v * 3] = NRM[w * 3]; NRM[v * 3 + 1] = NRM[w * 3 + 1]; NRM[v * 3 + 2] = -NRM[w * 3 + 2];
        AO[v] = AO[w]; CV[v] = CV[w];
        continue;
      }
      let x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2];
      const fine = x > 1.08 || y < 0.12, e = fine ? 0.0012 : 0.003, lim = fine ? 0.003 : 0.007;
      const onMid = z === 0;
      const l = near(x, y, z);
      for (let s = 0, len = 1; s < 4; s++) {
        const d = evalOps(l, x, y, z); if (abs(d) < 2e-5) break;
        if (s === 0 || s === 2) len = grad(l, x, y, z, e);
        const st = clamp(d / len, -lim, lim) / len;
        x -= g[0] * st; y -= g[1] * st; if (!onMid) z -= g[2] * st;
      }
      const len = grad(l, x, y, z, fine ? 0.0016 : 0.005);
      P[v * 3] = x; P[v * 3 + 1] = y; P[v * 3 + 2] = z;
      const X0 = g[0] / len, Y0 = g[1] / len, Z0 = g[2] / len;
      NRM[v * 3] = X0; NRM[v * 3 + 1] = Y0; NRM[v * 3 + 2] = Z0;
      // Occlusion: how much closer the surface is than open air would allow.
      let occ = 0, wgt = 0;
      for (const [h, w] of [[0.007, 1.1], [0.018, 1.2], [0.045, 1], [0.11, 0.7]]) {
        const qx = x + X0 * h, qy = y + Y0 * h, qz = z + Z0 * h;
        occ += w * clamp((h - evalOps(near(qx, qy, qz), qx, qy, qz)) / h, 0, 1); wgt += w;
      }
      AO[v] = clamp(1 - 1.25 * occ / wgt, 0, 1);
      // Curvature across a couple of centimetres: positive on ridges, negative in hollows.
      const tl = hypot(Y0, X0) || 1, ax = -Y0 / tl, ay = X0 / tl, bx = -Z0 * ay, by = Z0 * ax, bz = X0 * ay - Y0 * ax; let cv = 0;
      for (const h of [0.009, 0.022, 0.050]) { let m = 0; for (let i = 0; i < 3; i++) { const p = h * TRI[i * 2], q = h * TRI[i * 2 + 1], sx = x + ax * p + bx * q, sy = y + ay * p + by * q, sz = z + bz * q; m += evalOps(near(sx, sy, sz), sx, sy, sz); } cv += m / (3 * h * h) * (h > 0.04 ? 2.2 : 1); }
      CV[v] = cv / 3;
      if ((v & 510) === 0) await breathe(0.5 + 0.5 * v / N);
    }
    return { position: P, normal: NRM, ao: AO, curve: CV, index: new Uint32Array(idx), count: N };
  }

  /* Where a surface point sits on each loft. along/around are distances in metres,
     used to lay the coat's hair texture; dir is the loft's own direction there. */
  for (const L of [TRUNK, HEADL, FORE, HIND, DOCK]) {
    L.len = new Float64Array(L.n);
    for (let i = 1; i < L.n; i++) L.len[i] = L.len[i - 1] + hypot(L.cx[i] - L.cx[i - 1], L.cy[i] - L.cy[i - 1]);
  }
  const spot = (L, x, y, z) => {
    const d = loftDist(L, x, y, z), i = hitKey * (L.n - 1) / (L.keys - 1), a = min(L.n - 2, Math.floor(i)), f = i - a;
    return {
      d, k: hitKey, along: lerp(L.len[a], L.len[a + 1], f),
      around: Math.atan2(abs(hitV) / hitB, hitU / hitA) * sqrt((hitA * hitA + hitB * hitB) / 2),
      dir: [lerp(L.nx[a], L.nx[a + 1], f), lerp(L.ny[a], L.ny[a + 1], f), 0]
    };
  };
  E.locate = (x, y, z) => {
    z = abs(z);
    return { trunk: spot(TRUNK, x, y, z), head: spot(HEADL, x, y, z), fore: spot(FORE, x, y, z), hind: spot(HIND, x, y, z), dock: spot(DOCK, x, y, z) };
  };

  // -------------------------------------------------------------------- dock
  E.DOCK_PATH = [[-0.735, 1.512, 0.040], [-0.800, 1.485, 0.034], [-0.855, 1.425, 0.029], [-0.878, 1.340, 0.025], [-0.886, 1.240, 0.020], [-0.886, 1.150, 0.013], [-0.884, 1.110, 0.003]];
  E.buildDock = function () {
    const path = E.DOCK_PATH, rows = 33, cols = 24, P = [], N = [], along = [], idx = [];
    const at = u => { const g = u * (path.length - 1), i = min(path.length - 2, Math.floor(g)), t = g - i; return [0, 1, 2].map(k => { const a = path[max(0, i - 1)][k], b = path[i][k], c = path[i + 1][k], d = path[min(path.length - 1, i + 2)][k]; return 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t); }); };
    for (let r = 0; r < rows; r++) {
      const v = r / (rows - 1), u = v * 0.72, c = at(u), a = at(max(0, u - 0.02)), b = at(min(1, u + 0.02)), l = hypot(b[0] - a[0], b[1] - a[1]), nx = -(b[1] - a[1]) / l, ny = (b[0] - a[0]) / l;
      for (let k = 0; k < cols; k++) {
        const q = k / cols * PI * 2, cu = cos(q), su = sin(q);
        const w = c[2] * sqrt(max(0, 1 - pow(v, 4)));          // only the upper part is drawn: lower down, hair hides it
        P.push(c[0] + nx * cu * w, c[1] + ny * cu * w, su * w); N.push(nx * cu, ny * cu, su); along.push(u * (path.length - 1));
      }
    }
    for (let r = 0; r + 1 < rows; r++) for (let k = 0; k < cols; k++) {
      const a = r * cols + k, b = r * cols + (k + 1) % cols, d = a + cols, e = b + cols;
      idx.push(a, b, d, b, e, d);
    }
    return { position: Float32Array.from(P), normal: Float32Array.from(N), along, index: idx, count: along.length };
  };

  // -------------------------------------------------------------------- ears
  /* A rolled leaf: nearly a tube at the root, opening forwards and outwards, with the
     tip curving in. Built directly, since the shell is thinner than the mesher's grid. */
  E.buildEar = function (side) {
    const norm = v => { const l = hypot(...v); return v.map(c => c / l); };
    const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const up = EAR.up;
    const open = EAR.open, across = cross(up, open);
    const rows = 26, half = 14, cols = half * 2 + 2, LEN = 0.172, thick = 0.0030;
    const prof = [[0, 0.0130], [0.10, 0.0190], [0.22, 0.0268], [0.36, 0.0328], [0.50, 0.0335], [0.67, 0.0272], [0.83, 0.0172], [0.93, 0.0085], [1, 0.0012]];
    const width = u => { let i = 0; while (i < prof.length - 2 && u > prof[i + 1][0]) i++; const [a, b] = [prof[i], prof[i + 1]]; return lerp(a[1], b[1], smooth(a[0], b[0], u) * 0.5 + 0.5 * (u - a[0]) / (b[0] - a[0])); };
    const P = [], inside = [], ao = [], idx = [];
    for (let r = 0; r < rows; r++) {
      const u = r / (rows - 1), w = width(u), roll = lerp(179, 62, smooth(0.20, 0.74, u)) * RAD;
      const rad = roll > PI / 2 ? w : w / sin(roll);
      // Centre line: leans back a little, then the tip hooks forwards and in.
      const lift = u * (LEN + 0.018) - 0.030, bend = 0.016 * sin(u * PI) - 0.010 * u * u, tipIn = -0.017 * u * u * u;
      for (let c = 0; c < cols; c++) {
        const inner = c > half, t = inner ? 1 - 2 * (c - half - 1) / half : -1 + 2 * c / half;
        const a = t * roll, q = max(0.0004, rad - (inner ? min(thick, rad * 0.45) * (1 - pow(abs(t), 6)) : 0));
        const dx = q * sin(a), dy = -q * cos(a) + w * 0.55 - bend;
        for (let i = 0; i < 3; i++) P.push((EAR.base[i] + up[i] * lift + across[i] * dx + open[i] * dy + (i === 2 ? tipIn : 0)) * (i === 2 ? side : 1));
        inside.push(inner ? 1 : 0);
        ao.push(inner ? clamp(0.25 + 0.75 * smooth(0.05, 0.85, u) + 0.25 * pow(abs(t), 3), 0, 1) : smooth(-0.1, 0.22, u) * 0.5 + 0.5);
      }
    }
    for (let r = 0; r + 1 < rows; r++) for (let c = 0; c < cols; c++) {
      const a = r * cols + c, b = r * cols + (c + 1) % cols, d = a + cols, e = b + cols;
      side > 0 ? idx.push(a, b, d, b, e, d) : idx.push(a, d, b, b, d, e);
    }
    const N = new Float32Array(P.length);
    for (let i = 0; i < idx.length; i += 3) {
      const [a, b, c] = [idx[i] * 3, idx[i + 1] * 3, idx[i + 2] * 3];
      const n = cross([P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]]);
      for (const v of [a, b, c]) for (let k = 0; k < 3; k++) N[v + k] += n[k];
    }
    for (let v = 0; v < N.length; v += 3) { const l = hypot(N[v], N[v + 1], N[v + 2]) || 1; N[v] /= l; N[v + 1] /= l; N[v + 2] /= l; }
    return { position: Float32Array.from(P), normal: N, ao, inside, index: idx, count: P.length / 3, up: [up[0], up[1], up[2] * side] };
  };
})();
