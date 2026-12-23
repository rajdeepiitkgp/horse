/*
 * rig.js: skeleton, skin weights and the final skinned geometry.
 *
 * Every bone is bound with no rotation, so its axes match the horse's: rotating
 * about z bends a joint in side view, about y turns it, about x rolls it.
 */
(function () {
  'use strict';
  const E = window.Equus, { clamp, lerp, smooth } = E.math, H = E.headPoint;

  // name, parent, joint position (right-hand side for paired bones)
  const CORE = [
    ['root', null, [0.05, 1.35, 0]],
    ['loin', 'root', [-0.12, 1.42, 0]],
    ['pelvis', 'loin', [-0.34, 1.46, 0]],
    ['chest', 'root', [0.25, 1.40, 0]],
    ['neck1', 'chest', [0.56, 1.36, 0]],
    ['neck2', 'neck1', [0.70, 1.47, 0]],
    ['neck3', 'neck2', [0.83, 1.60, 0]],
    ['neck4', 'neck3', [0.96, 1.715, 0]],
    ['neck5', 'neck4', [1.07, 1.80, 0]],
    ['head', 'neck5', [1.155, 1.855, 0]],
    ['jaw', 'head', H(0.10, -0.07)],
    ['tail1', 'pelvis', [-0.72, 1.515, 0]],
    ['tail2', 'tail1', [-0.80, 1.485, 0]],
    ['tail3', 'tail2', [-0.855, 1.425, 0]],
    ['tail4', 'tail3', [-0.878, 1.340, 0]],
    ['tail5', 'tail4', [-0.886, 1.240, 0]]
  ];
  const PAIRED = [
    ['ear', 'head', E.EAR.base],
    ['scapula', 'chest', [0.47, 1.47, 0.130]],
    ['humerus', 'scapula', [0.745, 1.13, 0.155]],
    ['radius', 'humerus', [0.455, 0.945, 0.160]],
    ['fcannon', 'radius', [0.522, 0.495, 0.144]],
    ['fpastern', 'fcannon', [0.517, 0.205, 0.140]],
    ['fhoof', 'fpastern', [0.587, 0.085, 0.140]],
    ['femur', 'pelvis', [-0.545, 1.255, 0.120]],
    ['tibia', 'femur', [-0.365, 0.985, 0.155]],
    ['hcannon', 'tibia', [-0.735, 0.585, 0.150]],
    ['hpastern', 'hcannon', [-0.738, 0.207, 0.142]],
    ['hhoof', 'hpastern', [-0.668, 0.085, 0.142]]
  ];
  const JOINTS = CORE.map(([n, p, at]) => ({ n, p, at }));
  for (const [sfx, s] of [['R', 1], ['L', -1]]) for (const [n, p, at] of PAIRED) {
    const parent = PAIRED.some(q => q[0] === p) ? p + sfx : p;
    JOINTS.push({ n: n + sfx, p: parent, at: [at[0], at[1], at[2] * s] });
  }
  const BONE = {}; JOINTS.forEach((j, i) => { BONE[j.n] = i; });
  E.JOINTS = JOINTS; E.BONE = BONE;

  // Splits weight 1 along a chain of bones; joints are [position, half-width] on a loft.
  function chain(out, scale, k, bones, joints) {
    let left = scale;
    for (let i = 0; i < bones.length; i++) {
      const s = i < joints.length ? smooth(joints[i][0] - joints[i][1], joints[i][0] + joints[i][1], k) : 0;
      out[bones[i]] = (out[bones[i]] || 0) + left * (1 - s);
      left *= s;
    }
  }
  const SPINE = ['pelvis', 'loin', 'root', 'chest', 'neck1', 'neck2', 'neck3', 'neck4', 'neck5', 'head'];
  const SPINE_J = [[4.1, 0.9], [5.5, 0.8], [7.6, 1.1], [10.1, 1.5], [11.4, 0.9], [12.9, 0.9], [14.2, 0.8], [15.4, 0.7], [16.5, 0.6]];

  // The topline from withers to forehead, tabulated once.
  let topline = null;
  const topAt = x => {
    if (!topline) topline = Array.from({ length: 97 }, (_, i) => E.skinTop(0.35 + i * 0.01, 0));
    const f = clamp((x - 0.35) * 100, 0, 95.999), i = Math.floor(f); return lerp(topline[i], topline[i + 1], f - i);
  };
  E.topAt = topAt;

  function weights(x, y, z, S) {
    const w = {}, side = z >= 0 ? 'R' : 'L', az = Math.abs(z), L = E.locate(x, y, z), t = L.trunk;

    let head = smooth(-0.035, 0.035, t.d - L.head.d);
    const off = smooth(0.0, 0.06, az);              // the midline belongs to the trunk
    let fore = x > 0.1 && x < 1 ? smooth(-0.080, 0.070, t.d - L.fore.d) * off : 0;
    let hind = x < 0 ? smooth(-0.065, 0.065, t.d - L.hind.d) * off : 0;
    if (y < 0.82) { fore = x > 0 ? 1 : 0; hind = x > 0 ? 0 : 1; head = 0; }

    // Skin over the shoulder blade and the thigh rides on them, fading into the trunk.
    const blade = Math.hypot(((x - 0.60) * 0.62 + (y - 1.27) * -0.78) / 0.30, ((x - 0.60) * 0.78 + (y - 1.27) * 0.62) / 0.19);
    const shoulder = smooth(1.15, 0.35, blade) * smooth(0.04, 0.15, az) * 0.92;
    const thighR = Math.hypot((x + 0.56) / 0.31, (y - 1.10) / 0.33);
    const thigh = smooth(1.15, 0.45, thighR) * smooth(0.03, 0.13, az) * 0.92;
    /* The loose skin behind the elbow and in front of the stifle slides with the joint it
       is slung from, over a hand's breadth or two. */
    const girth = smooth(0.34, 0.03, Math.hypot((x - 0.42) * (x < 0.42 ? 0.92 : 1.3), (y - 0.96) * 0.95)) * smooth(0.03, 0.15, az) * 0.42;
    const flank = smooth(0.36, 0.04, Math.hypot((x + 0.37) * (x > -0.37 ? 0.95 : 1.3), (y - 1.02) * 0.90)) * smooth(0.03, 0.15, az) * 0.40;
    const upperF = Math.max(fore, x > 0 ? Math.max(shoulder, girth) : 0), upperH = Math.max(hind, x < 0.1 ? Math.max(thigh, flank) : 0);

    const rest = Math.max(0, 1 - head);
    const trunk = rest * (1 - upperF) * (1 - upperH);
    chain(w, trunk, t.k, SPINE, SPINE_J);
    if (head > 0) w.head = (w.head || 0) + head;
    if (rest > 0 && upperF > 0) {
      const f = rest * upperF, hum = smooth(1.30, 1.08, y), arm = fore / Math.max(upperF, 1e-6);
      const kk = Math.max(L.fore.k, y < 0.82 ? 2.9 : 0) * arm + (1 - arm) * 0;
      w['scapula' + side] = (w['scapula' + side] || 0) + f * (1 - hum);
      chain(w, f * hum, kk, ['humerus', 'radius', 'fcannon', 'fpastern', 'fhoof'].map(b => b + side), [[2.0, 0.85], [7.0, 0.75], [12.05, 0.55], [14.35, 0.45]]);
    }
    if (rest > 0 && upperH > 0) {
      const h = rest * upperH, leg = hind / Math.max(upperH, 1e-6);
      chain(w, h, Math.max(L.hind.k, y < 0.82 ? 3.5 : 0) * leg, ['femur', 'tibia', 'hcannon', 'hpastern', 'hhoof'].map(b => b + side), [[3.70, 1.90], [7.95, 0.75], [13.05, 0.55], [15.35, 0.45]]);
    }
    // The stump each ear grows from follows the ear about halfway.
    let pit = 0;                                    // floor of the ear's hollow
    if (w.head > 0 && y > 1.93 && az > 0.02) {
      const up = E.EAR.up, dx = x - E.EAR.base[0], dy = y - E.EAR.base[1], dz = az - E.EAR.base[2], t = dx * up[0] + dy * up[1] + dz * up[2];
      const off2 = Math.sqrt(Math.max(0, dx * dx + dy * dy + dz * dz - t * t)), e = smooth(-0.012, 0.030, t) * smooth(0.050, 0.030, off2) * 0.9 * w.head;
      if (e > 0) { w['ear' + side] = e; w.head -= e; }
      const o = E.EAR.open; pit = smooth(0.006, 0.022, t) * smooth(-0.022, -0.004, dx * o[0] + dy * o[1] + dz * o[2]) * smooth(0.040, 0.030, off2);
    }
    // Lower jaw: a clean line at the lips, softening towards the cheek.
    if (w.head > 0) {
      const [s, f] = E.toHead(x, y), line = -0.064 - 0.10 * smooth(0.54, 0.25, s), soft = 0.004 + 0.045 * smooth(0.56, 0.30, s);
      const j = smooth(line + soft, line - soft, f) * smooth(0.12, 0.34, s) * w.head;
      w.jaw = j; w.head -= j;
    }

    const list = Object.entries(w).filter(e => e[1] > 0.004).sort((a, b) => b[1] - a[1]).slice(0, 4);
    const sum = list.reduce((a, e) => a + e[1], 0) || 1;
    for (let i = 0; i < 4; i++) { S.i[i] = i < list.length ? BONE[list[i][0]] : 0; S.w[i] = i < list.length ? list[i][1] / sum : 0; }

    // Which way the hair lies, and texture coordinates that follow it.
    const limb = Math.max(fore, hind), q = fore >= hind ? L.fore : L.hind;
    const lay = Math.max(limb, x > 1 ? smooth(-0.11, 0.10, t.d - L.head.d) : 0);   // softer than the skinning blend
    // Below zero: skin the mane and forelock grow from, coloured like them.
    const crest = az < 0.05 && x > 0.36 && x < 1.30 ? smooth(-0.022, -0.008, z) * smooth(0.038, 0.018, z) * smooth(0.36, 0.44, x) * smooth(1.285, 1.262, x) * smooth(-0.04, -0.02, y - topAt(x)) : 0;
    S.leg = limb; S.head = head; S.pit = pit > 0 ? pit : -crest;
    const tilt = 0.42, ct = Math.cos(tilt), st = Math.sin(tilt);
    S.uvA = [-t.along * ct + t.around * st, t.along * st + t.around * ct];
    const o = x > 1 && y > 1.2 ? L.head : q;
    S.uvB = [o.along, o.around + (o === L.head ? 1.7 : 0)];
    S.mix = lay;
    const back = [-t.dir[0], -t.dir[1] - 0.45, 0], d = o.dir;
    S.flow = [0, 1, 2].map(i => back[i] * (1 - S.mix) + d[i] * S.mix);
  }

  E.weightsAt = weights;
  // Bones along the dock, k counting its joints from the root. Skin and tail hair both use this, so they move as one.
  E.dockWeights = (k, S) => {
    const t = {}; chain(t, 1, k, ['pelvis', 'tail1', 'tail2', 'tail3', 'tail4', 'tail5'], [[0.0, 0.5], [1.0, 0.5], [2.0, 0.5], [3.0, 0.5], [4.0, 0.5]]);
    const l = Object.entries(t).filter(e => e[1] > 0.004).sort((a, b) => b[1] - a[1]).slice(0, 4), sum = l.reduce((a, e) => a + e[1], 0);
    for (let i = 0; i < 4; i++) { S.i[i] = i < l.length ? BONE[l[i][0]] : 0; S.w[i] = i < l.length ? l[i][1] / sum : 0; }
  };

  /* Where a limb leaves the trunk the skin is loose, and a leg swinging through its whole
     stride must draw on a wide patch of it. Weights set by distance alone change too fast
     there and the skin folds under itself, so they are let spread along the surface: each
     vertex settles between its own weights and its neighbours', w - reach^2 * laplacian(w) = w0.
     That is solved on cells two centimetres wide first, then finished on the vertices. */
  const LOOSE = [[0.420, 0.960, 0.42, 0.120], [-0.480, 0.980, 0.48, 0.100]];   // x, y, radius, reach
  const CELL = 0.02;

  // A graph in rows: the neighbours of i are to[row[i]] up to to[row[i + 1]], with weights that add up to 1.
  function graph(n, from, into, count) {
    const row = new Uint32Array(n + 1), total = new Float64Array(n), to = new Uint32Array(from.length), part = new Float32Array(from.length);
    for (let e = 0; e < from.length; e++) { row[from[e] + 1]++; total[from[e]] += count ? count[e] : 1; }
    for (let i = 0; i < n; i++) row[i + 1] += row[i];
    const at = row.slice();
    for (let e = 0; e < from.length; e++) { const i = from[e], k = at[i]++; to[k] = into[e]; part[k] = (count ? count[e] : 1) / total[i]; }
    return { n, row, to, part };
  }
  function settle({ n, row, to, part }, P, reach2, W0, W, B, passes, over) {
    const gain = new Float32Array(n), sum = new Float64Array(B);
    for (let i = 0; i < n; i++) {                        // reach over the spacing of the neighbours, both squared
      let h = 0; for (let j = row[i]; j < row[i + 1]; j++) { const m = to[j] * 3; h += part[j] * ((P[i * 3] - P[m]) ** 2 + (P[i * 3 + 1] - P[m + 1]) ** 2 + (P[i * 3 + 2] - P[m + 2]) ** 2); }
      gain[i] = h > 0 ? 4 * reach2[i] / h : 0;
    }
    for (let pass = 0; pass < passes; pass++) for (let q = 0; q < n; q++) {
      const i = pass & 1 ? n - 1 - q : q, g = gain[i], o = i * B; if (g === 0) continue;
      sum.fill(0);
      for (let j = row[i]; j < row[i + 1]; j++) { const m = to[j] * B, p = part[j]; for (let k = 0; k < B; k++) sum[k] += p * W[m + k]; }
      for (let k = 0; k < B; k++) W[o + k] += over * ((W0[o + k] + g * sum[k]) / (1 + g) - W[o + k]);
    }
  }

  const OTHER = JOINTS.map(j => BONE[/R$/.test(j.n) ? j.n.slice(0, -1) + 'L' : /L$/.test(j.n) ? j.n.slice(0, -1) + 'R' : j.n]);

  // Gives the left of a patch the weights of the right. False if the two do not match vertex for vertex.
  function mirror(pos, count, si, sw, [cx, cy, r]) {
    const place = v => (Math.round(pos[v * 3] * 4e3) * 16384 + Math.round(pos[v * 3 + 1] * 4e3)) * 16384 + Math.round(Math.abs(pos[v * 3 + 2]) * 4e3);
    const right = new Map(), pairs = [];
    for (const side of [1, -1]) for (let v = 0; v < count; v++) {
      if (pos[v * 3 + 2] * side <= 0.01 || (pos[v * 3] - cx) ** 2 + (pos[v * 3 + 1] - cy) ** 2 >= r * r) continue;
      if (side > 0) right.set(place(v), v); else pairs.push(v, right.get(place(v)));
    }
    if (pairs.includes(undefined)) return false;
    for (let i = 0; i < pairs.length; i += 2) for (let k = 0; k < 4; k++) { const a = pairs[i] * 4 + k, b = pairs[i + 1] * 4 + k; sw[a] = sw[b]; si[a] = sw[b] ? OTHER[si[b]] : 0; }
    return true;
  }

  function loosen(pos, nor, index, count, si, sw) {
    for (const patch of LOOSE) for (const side of [1, -1]) {
      const [cx, cy, r, reach] = patch;
      if (side < 0 && mirror(pos, count, si, sw, patch)) continue;
      // The patch, then the rim of vertices around it, which stay as they are.
      const local = new Int32Array(count).fill(-1), verts = [], reach2 = [];
      for (let v = 0; v < count; v++) {
        const x = pos[v * 3] - cx, y = pos[v * 3 + 1] - cy, z = pos[v * 3 + 2] * side; if (z <= 0.01 || x * x + y * y >= r * r) continue;
        local[v] = verts.length; verts.push(v); reach2.push((reach * smooth(r, r * 0.30, Math.hypot(x, y)) * smooth(0.01, 0.09, z)) ** 2);
      }
      const inside = verts.length, from = [], into = [];
      for (let i = 0; i < index.length; i += 3) for (let e = 0; e < 3; e++) {    // a closed mesh meets each edge once from either end
        const a = local[index[i + e]], v = index[i + (e + 1) % 3]; if (a < 0 || a >= inside) continue;
        if (local[v] < 0) { local[v] = verts.length; verts.push(v); reach2.push(0); }
        from.push(a); into.push(local[v]);
      }
      const n = verts.length, bones = [], slot = new Int16Array(JOINTS.length).fill(-1), P = new Float32Array(n * 3);
      for (const v of verts) for (let k = v * 4; k < v * 4 + 4; k++) if (sw[k] > 0 && slot[si[k]] < 0) { slot[si[k]] = bones.length; bones.push(si[k]); }
      const B = bones.length, W0 = new Float32Array(n * B), W = new Float32Array(n * B);
      verts.forEach((v, i) => { for (let k = 0; k < 3; k++) P[i * 3 + k] = pos[v * 3 + k]; for (let k = v * 4; k < v * 4 + 4; k++) if (sw[k] > 0) W0[i * B + slot[si[k]]] = sw[k]; });

      // The same on cells. Skin facing in and skin facing out never share one, so leg and belly stay apart.
      const ids = new Map(), cell = new Uint32Array(n), links = new Map();
      verts.forEach((v, i) => {
        const key = ((Math.floor(P[i * 3] / CELL) + 128) * 256 + Math.floor(P[i * 3 + 1] / CELL)) * 128 + Math.floor(P[i * 3 + 2] * side / CELL) * 2 + (nor[v * 3 + 2] * side > 0 ? 1 : 0);
        if (!ids.has(key)) ids.set(key, ids.size); cell[i] = ids.get(key);
      });
      const C = ids.size, size = new Float32Array(C), cP = new Float32Array(C * 3), cR = new Float32Array(C), c0 = new Float32Array(C * B);
      for (let i = 0; i < n; i++) size[cell[i]]++;
      for (let i = 0; i < n; i++) { const c = cell[i], f = 1 / size[c]; cR[c] += reach2[i] * f; for (let k = 0; k < 3; k++) cP[c * 3 + k] += P[i * 3 + k] * f; for (let k = 0; k < B; k++) c0[c * B + k] += W0[i * B + k] * f; }
      for (let e = 0; e < from.length; e++) { const a = cell[from[e]], b = cell[into[e]]; if (a !== b) links.set(a * C + b, (links.get(a * C + b) || 0) + 1); }
      const keys = [...links.keys()], cW = c0.slice();
      settle(graph(C, keys.map(k => Math.floor(k / C)), keys.map(k => k % C), [...links.values()]), cP, cR, c0, cW, B, 80, 1.7);
      for (let i = 0; i < n; i++) for (let k = 0; k < B; k++) W[i * B + k] = i < inside ? cW[cell[i] * B + k] : W0[i * B + k];
      settle(graph(n, from, into), P, reach2, W0, W, B, 12, 1.3);

      const order = bones.map((_, k) => k);
      for (let i = 0; i < inside; i++) {
        const o = i * B, v = verts[i] * 4; order.sort((p, q) => W[o + q] - W[o + p]);
        const fifth = B > 4 ? Math.max(0, W[o + order[4]]) : 0; let t = 0;   // taken off the rest, so no bone drops out with a jump
        for (let k = 0; k < 4 && k < B; k++) t += Math.max(0, W[o + order[k]] - fifth);
        for (let k = 0; k < 4; k++) { const w = k < B ? Math.max(0, W[o + order[k]] - fifth) / t : 0; sw[v + k] = w; si[v + k] = w ? bones[order[k]] : 0; }
      }
    }
  }

  /* Joins the body and ears into one geometry with skinning, hair direction and
     per-vertex coat data: aCoat = (occlusion, leg, head, inside of ear). */
  E.buildGeometry = function (THREE, body) {
    const ears = [E.buildEar(1), E.buildEar(-1)], dock = E.buildDock();
    const N = body.count + ears[0].count + ears[1].count + dock.count;
    const pos = new Float32Array(N * 3), nor = new Float32Array(N * 3), tan = new Float32Array(N * 4);
    const curve = new Float32Array(N); curve.set(body.curve);
    const uv = new Float32Array(N * 2), uvB = new Float32Array(N * 3), coat = new Float32Array(N * 4);
    const si = new Uint8Array(N * 4), sw = new Float32Array(N * 4);
    const S = { i: [0, 0, 0, 0], w: [0, 0, 0, 0] };
    const put = (v, flow) => {
      const n = [nor[v * 3], nor[v * 3 + 1], nor[v * 3 + 2]], d = flow[0] * n[0] + flow[1] * n[1] + flow[2] * n[2];
      let t = flow.map((f, i) => f - d * n[i]), l = Math.hypot(...t);
      if (l < 1e-3) { t = [n[1], -n[0], 0]; l = Math.hypot(...t) || 1; }
      tan.set([t[0] / l, t[1] / l, t[2] / l, 1], v * 4);
    };
    pos.set(body.position); nor.set(body.normal);
    for (let v = 0; v < body.count; v++) {
      weights(pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2], S);
      si.set(S.i, v * 4); sw.set(S.w, v * 4);
      uv.set(S.uvA, v * 2); uvB.set([S.uvB[0], S.uvB[1], S.mix], v * 3);
      coat.set([body.ao[v] * (1 - 0.8 * Math.max(0, S.pit)), S.leg, S.head, S.pit], v * 4);
      put(v, S.flow);
    }
    loosen(pos, nor, body.index, body.count, si, sw);
    const index = Array.from(body.index);
    let o = body.count;
    ears.forEach((e, k) => {
      pos.set(e.position, o * 3); nor.set(e.normal, o * 3);
      for (let v = 0; v < e.count; v++) {
        const w = o + v;
        si[w * 4] = BONE[k ? 'earL' : 'earR']; sw[w * 4] = 1;
        const a = e.position[v * 3] * 1.0 + e.position[v * 3 + 2], b = e.position[v * 3 + 1];
        uv.set([b, a], w * 2); uvB.set([b, a, 1], w * 3);
        coat.set([e.ao[v], 0, 1, e.inside[v] ? 1 : 0.35], w * 4);
        put(w, e.up);
      }
      for (const i of e.index) index.push(i + o);
      o += e.count;
    });
    pos.set(dock.position, o * 3); nor.set(dock.normal, o * 3);
    for (let v = 0; v < dock.count; v++) {
      const w = o + v, k = dock.along[v]; E.dockWeights(k, S); si.set(S.i, w * 4); sw.set(S.w, w * 4);
      uv.set([k * 0.07, pos[w * 3 + 2]], w * 2); uvB.set([k * 0.07, pos[w * 3 + 2], 1], w * 3);
      const under = smooth(0.15, 0.95, k); coat.set([lerp(0.95, 0.6, under), 0, 0, 1 + under], w * 4); put(w, [-0.3, -1, 0]);   // above 1: turning into tail hair
    }
    for (const i of dock.index) index.push(i + o);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setAttribute('tangent', new THREE.BufferAttribute(tan, 4));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setAttribute('aHair', new THREE.BufferAttribute(uvB, 3));
    g.setAttribute('aCoat', new THREE.BufferAttribute(coat, 4));
    g.setAttribute('aCurve', new THREE.BufferAttribute(curve, 1));
    g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
    g.setIndex(new THREE.BufferAttribute(new Uint32Array(index), 1));
    return g;
  };

  /* Geometry for E.buildParts, to go on the same skeleton with the same coat. Each vertex
     moves with the skin it hangs from. aCoat's last value runs from 3 to 4 as hair gives way to bare skin. */
  E.buildPartGeometry = function (THREE, part, body) {
    const N = part.count, P = part.position, tan = new Float32Array(N * 4), uv = new Float32Array(N * 2), hair = new Float32Array(N * 3), coat = new Float32Array(N * 4), si = new Uint8Array(N * 4), sw = new Float32Array(N * 4);
    const curve = new Float32Array(N), bc = body.attributes.aCoat.array, bv = body.attributes.aCurve.array, bp = body.attributes.position.array, bi = body.attributes.skinIndex.array, bw = body.attributes.skinWeight.array, near = [], S = { i: [0, 0, 0, 0], w: [0, 0, 0, 0] };
    for (let v = 0; v < bp.length / 3; v++) if (bp[v * 3] > -0.72 && bp[v * 3] < -0.10 && bp[v * 3 + 1] > 0.84 && bp[v * 3 + 1] < 1.08 && Math.abs(bp[v * 3 + 2]) < 0.16) near.push(v);
    const sheath = x => part.sex === 'stallion' && x > -0.455;   // coated down its sides, and bare only about the lip
    for (let v = 0; v < N; v++) {
      const x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2], lift = part.lift[v], n = [0, 1, 2].map(k => part.normal[v * 3 + k]);
      weights(x, y, z, S); uv.set(S.uvA, v * 2); hair.set([S.uvB[0], S.uvB[1], S.mix], v * 3);
      const d = S.flow[0] * n[0] + S.flow[1] * n[1] + S.flow[2] * n[2]; let t = S.flow.map((f, k) => f - d * n[k]), l = Math.hypot(...t);
      if (l < 1e-3) { t = [n[1], -n[0], 0]; l = Math.hypot(...t) || 1; } tan.set([t[0] / l, t[1] / l, t[2] / l, 1], v * 4);
      const py = y + lift, pz = z * (1 - 0.9 * smooth(0, 0.03, lift)), sum = {}; let best = 1e9, at = 0, W = 0, ao = 0, cv = 0;
      for (const b of near) {
        const r = (bp[b * 3] - x) ** 2 + (bp[b * 3 + 1] - py) ** 2 + (bp[b * 3 + 2] - pz) ** 2; if (r < best) { best = r; at = b; }
        const w = 1 - r / 0.0005; if (w > 0) { W += w * w; ao += w * w * bc[b * 4]; cv += w * w * bv[b]; for (let k = b * 4; k < b * 4 + 4; k++) sum[bi[k]] = (sum[bi[k]] || 0) + w * w * bw[k]; }
      }
      if (!W) { W = 1; ao = bc[at * 4]; cv = bv[at]; for (let k = at * 4; k < at * 4 + 4; k++) sum[bi[k]] = (sum[bi[k]] || 0) + bw[k]; }
      // At the rim it is shaded exactly like the body it lies on. No crease goes quite black.
      const own = smooth(0.0005, 0.014, lift); curve[v] = lerp(cv / W, part.curve[v], own);
      coat.set([lerp(ao / W, Math.hypot(part.ao[v], 0.45 * (1 - part.ao[v])), own), S.leg * smooth(0.02, 0, lift), 0, 3 + (sheath(x) ? 0.75 * smooth(0.040, 0.085, lift + 0.4 * (x + 0.31)) : smooth(0.004, 0.034, lift))], v * 4);
      const top = Object.entries(sum).sort((a, b) => b[1] - a[1]).slice(0, 4), all = top.reduce((a, e) => a + e[1], 0);
      top.forEach(([b, w], k) => { si[v * 4 + k] = +b; sw[v * 4 + k] = w / all; });
    }
    const g = new THREE.BufferGeometry();
    for (const [name, a, n] of [['position', P, 3], ['normal', part.normal, 3], ['tangent', tan, 4], ['uv', uv, 2], ['aHair', hair, 3], ['aCoat', coat, 4], ['aCurve', curve, 1], ['skinIndex', si, 4], ['skinWeight', sw, 4]]) g.setAttribute(name, new THREE.BufferAttribute(a, n));
    g.setIndex(new THREE.BufferAttribute(part.index, 1));
    return g;
  };

  E.buildSkeleton = function (THREE) {
    const bones = JOINTS.map(j => { const b = new THREE.Bone(); b.name = j.n; return b; });
    JOINTS.forEach((j, i) => {
      const p = j.p === null ? null : JOINTS[BONE[j.p]];
      bones[i].position.set(...j.at.map((v, k) => v - (p ? p.at[k] : 0)));
      if (p) bones[BONE[j.p]].add(bones[i]);
    });
    bones[0].updateMatrixWorld(true);
    const by = {}; JOINTS.forEach((j, i) => { by[j.n] = bones[i]; });
    return { skeleton: new THREE.Skeleton(bones), bones: by, root: bones[0] };
  };
})();
