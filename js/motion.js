/*
 * motion.js: how the horse moves.
 *
 * Each hoof is planted at a fixed point in the world while it bears weight, and the
 * limb above it is solved to reach that point, so feet never slide. Gaits only decide
 * when each hoof lands and leaves; speed decides how far it travels in between.
 */
(function () {
  'use strict';
  const E = window.Equus, { clamp, lerp, smooth } = E.math;
  const { sin, cos, PI, abs, min, max, sqrt, atan2, acos, hypot } = Math, TAU = PI * 2, RAD = PI / 180;
  const frac = x => x - Math.floor(x);
  const J = {}; E.JOINTS.forEach(j => { J[j.n] = j.at; });

  /* land: phase of the stride at which each hoof touches down (left lead for the
     asymmetrical gaits). duty: share of the stride it stays down. lift: height the
     fetlock is carried in swing. knee: peak bend of the carpus, degrees. */
  const GAITS = {
    walk:   { v: 1.55, f: 0.90, duty: 0.62, land: { HL: 0, FL: 0.24, HR: 0.5, FR: 0.74 }, lift: [0.13, 0.10], knee: 62, sink: 0.16, heel: [0.62, 0.62], width: 0.92, y: 0.000 },
    trot:   { v: 3.60, f: 1.36, duty: 0.43, land: { HL: 0, FR: 0, HR: 0.5, FL: 0.5 },      lift: [0.30, 0.20], knee: 88, sink: 0.30, heel: [0.70, 0.75], width: 0.85, y: -0.012 },
    canter: { v: 6.30, f: 1.66, duty: 0.36, land: { HR: 0, HL: 0.26, FR: 0.28, FL: 0.52 }, lift: [0.36, 0.25], knee: 92, sink: 0.40, heel: [0.80, 0.80], width: 0.70, y: -0.022 },
    gallop: { v: 12.0, f: 2.28, duty: 0.235, land: { HR: 0, HL: 0.11, FR: 0.35, FL: 0.47 }, lift: [0.44, 0.32], knee: 100, sink: 0.50, heel: [0.90, 0.90], width: 0.52, y: -0.045 }
  };
  const NAMES = Object.keys(GAITS);
  E.GAITS = GAITS;

  // --------------------------------------------------------- limb geometry (bind pose)
  const vec = (a, b) => [b[0] - a[0], b[1] - a[1]];
  const len = v => hypot(v[0], v[1]), ang = v => atan2(v[1], v[0]);
  const F = { p: J.scapulaR, s: J.humerusR, e: J.radiusR, k: J.fcannonR, f: J.fpasternR, c: J.fhoofR };
  F.L1 = len(vec(F.s, F.e)); F.R = len(vec(F.e, F.k)); F.C = len(vec(F.k, F.f)); F.D0 = len(vec(F.e, F.f));
  F.a1 = ang(vec(F.s, F.e)); F.aR = ang(vec(F.e, F.k)); F.aC = ang(vec(F.k, F.f)); F.P = vec(F.f, F.c);
  const B = { h: J.femurR, s: J.tibiaR, k: J.hcannonR, f: J.hpasternR, c: J.hhoofR };
  B.v1 = vec(B.h, B.s); B.v2 = vec(B.s, B.k); B.v3 = vec(B.k, B.f); B.P = vec(B.f, B.c);
  const TOE = 0.088;                     // coffin joint to toe, along the ground
  const rot = (v, a) => [v[0] * cos(a) - v[1] * sin(a), v[0] * sin(a) + v[1] * cos(a)];
  const wrap = a => a - TAU * Math.round(a / TAU);

  // Hind limb folded by d radians: the stifle and hock always open and close together.
  const COUPLE = 0.96;
  function hindShape(d) {
    const b = rot(B.v2, d), c = rot(B.v3, d - COUPLE * d);
    return [B.v1[0] + b[0] + c[0], B.v1[1] + b[1] + c[1]];
  }
  const HMAX = 0.50, HMIN = -1.35;

  E.createMotion = function (THREE, rig, group) {
    const b = rig.bones;
    const M = {
      x: 0, z: 0, heading: 0, speed: 0, turn: 0, phase: 0, lead: 1,
      target: 0, steer: 0, goal: null, gait: 'stand',
      look: null, lookW: 0, graze: 0, grazing: false, action: null, actionT: 0,
      onFootfall: null, wind: 0, reach: 0, time: 0, arousal: 0.4
    };
    const mix = { walk: 1, trot: 0, canter: 0, gallop: 0 };
    const V = () => new THREE.Vector3(), mt = new THREE.Matrix4(), mc = new THREE.Matrix4(), mp = new THREE.Matrix4(), mi = new THREE.Matrix4(), v = V();
    const e2 = new THREE.Euler(), qa = new THREE.Quaternion(), qb = new THREE.Quaternion();

    const legs = ['HL', 'HR', 'FL', 'FR'].map(n => {
      const front = n[0] === 'F', side = n[1] === 'R' ? 1 : -1, c = front ? F.c : B.c;
      return {
        n, front, side, homeX: c[0], homeZ: c[2] * side, off: GAITS.walk.land[n],
        gx: c[0], gz: c[2] * side, yaw: 0,                       // where the hoof is planted
        down: true, load: 1, step: 0, stepT: 0, stepDur: 0.42, s0: 0, s: 0, q: 0,
        fx: 0, fy: 0, fz: 0, lx: 0, ly: 0, lz: 0,                // fetlock now, fetlock at lift-off
        pitch: 0, alpha: 0, lp: 0, la: 0, rest: 0, air: 0, knee: 0
      };
    });
    const L = {}; legs.forEach(l => { L[l.n] = l; });

    const toWorld = (x, z, h = M.heading) => [M.x + x * cos(h) + z * sin(h), M.z - x * sin(h) + z * cos(h)];
    const toLocal = (wx, wz) => { const dx = wx - M.x, dz = wz - M.z, c = cos(M.heading), s = sin(M.heading); return [dx * c - dz * s, dx * s + dz * c]; };

    // Fetlock position for a planted hoof: heel rises about the toe, pastern sinks under load.
    function planted(l, heel, sink) {
      const P = l.front ? F.P : B.P, c = l.front ? F.c : B.c;
      const k = rot([-TOE, c[1]], -heel), a = sink - heel * 0.86, p = rot(P, a);
      return { x: TOE + k[0] - p[0], y: k[1] - p[1], a };
    }

    const nz = (t, s) => sin(t * 1.0 + s) * 0.5 + sin(t * 2.17 + s * 1.7) * 0.3 + sin(t * 3.71 + s * 2.9) * 0.2;   // slow wandering
    const ease = (c, t, rate, dt) => c + (t - c) * (1 - Math.exp(-rate * dt));

    // ------------------------------------------------------------------ actions
    const DUR = { rear: 3.3, shake: 1.25, nuzzle: 2.6, paw: 2.4, startle: 1.0, kick: 0 };
    M.play = name => {
      if (!(name in DUR) || !DUR[name]) return false;
      if (M.action === 'rear' && M.actionT < DUR.rear) return false;
      if ((name === 'rear' || name === 'paw' || name === 'nuzzle') && (M.speed > 0.3 || M.target > 0 || M.goal)) return false;
      if (name === 'rear' || name === 'nuzzle' || name === 'paw') M.grazing = false;
      M.action = name; M.actionT = 0; return true;
    };
    M.busy = () => M.action === 'rear' || M.action === 'paw';

    // -------------------------------------------------------------- idle behaviour
    const idle = { rest: null, next: 5, ear: [0, 0], earT: [0, 0], earN: [1, 2], tail: 0, tailN: 3, blink: 0, blinkN: 2, twitch: 0 };
    M.idle = idle;
    M.flickEar = i => { idle.ear[i] = 1; };
    M.swish = () => { idle.tail = 1; };
    M.blink = () => { idle.blink = 1; };

    const p = {};           // blended gait parameters
    function blendGait(dt) {
      const v0 = M.speed;
      let want = v0 < 2.35 ? 'walk' : v0 < 4.75 ? 'trot' : v0 < 8.9 ? 'canter' : 'gallop';
      // Hysteresis: hold the present gait near a threshold unless clearly past it.
      const cur = M.gait === 'stand' ? 'walk' : M.gait, ci = NAMES.indexOf(cur), wi = NAMES.indexOf(want), edge = [2.35, 4.75, 8.9];
      if (abs(ci - wi) === 1 && abs(v0 - edge[min(ci, wi)]) < 0.22) want = cur;
      if (want !== cur && (want === 'canter' || want === 'gallop') && (cur === 'walk' || cur === 'trot')) M.lead = M.turn < -0.03 ? -1 : M.turn > 0.03 ? 1 : M.lead;
      M.gait = want;
      let sum = 0;
      for (const n of NAMES) { mix[n] = ease(mix[n], n === want ? 1 : 0, 4.5, dt); sum += mix[n]; }
      for (const k of ['duty', 'knee', 'sink', 'width', 'y']) p[k] = NAMES.reduce((a, n) => a + GAITS[n][k] * mix[n], 0) / sum;
      p.lift = [0, 1].map(i => NAMES.reduce((a, n) => a + GAITS[n].lift[i] * mix[n], 0) / sum);
      p.heel = [0, 1].map(i => NAMES.reduce((a, n) => a + GAITS[n].heel[i] * mix[n], 0) / sum);
      // Faster within a gait means mostly longer strides, slightly quicker ones.
      p.f = NAMES.reduce((a, n) => a + GAITS[n].f * Math.pow(clamp(v0 / GAITS[n].v, 0.35, 1.5), 0.45) * mix[n], 0) / sum;
      const g = GAITS[want];
      for (const l of legs) {
        const key = l.n[0] + (M.lead > 0 ? l.n[1] : l.n[1] === 'L' ? 'R' : 'L');
        const d = wrap((g.land[want === 'canter' || want === 'gallop' ? key : l.n] - l.off) * TAU) / TAU;
        l.off = frac(l.off + clamp(d, -1.1 * dt, 1.1 * dt));
      }
    }

    // ------------------------------------------------------------------ update
    M.update = function (dt) {
      dt = min(dt, 0.05); M.time += dt;
      const t = M.time;

      // Where to go: a clicked destination steers like a rider would.
      let target = M.target, steer = M.steer;
      if (M.goal) {
        const [gx, gz] = toLocal(M.goal.x, M.goal.z), dist = hypot(gx - 0.3, gz), err = atan2(-gz, gx - 0.3);
        if (dist < 0.55 || (dist < 1.4 && abs(err) > 1.6)) { M.goal = null; M.target = target = 0; }
        else {
          steer = clamp(err * 1.8, -1, 1);
          target = min(M.goal.speed, sqrt(2 * 1.3 * max(0, dist - 0.3)) + 0.35) * (abs(err) > 1.0 ? 0.35 : 1);
          target = max(target, 0.8);
        }
      }
      if (M.busy()) { target = 0; steer = 0; }
      if (target > 0) M.grazing = false;
      const getUp = M.graze > 0.35 ? 0 : 1;                                  // lift the head before moving off
      const want = target * getUp, acc = want > M.speed ? (M.speed < 3 ? 1.7 : 2.6) : (want < 0.1 ? 2.7 : 2.2);
      M.speed += clamp(want - M.speed, -acc * dt, acc * dt);
      if (want === 0 && M.speed < 0.02) M.speed = 0;
      const maxTurn = lerp(0.75, 0.42, smooth(1, 10, M.speed));
      M.turn = ease(M.turn, steer * maxTurn, 3.2, dt);
      if (abs(M.turn) < 1e-4) M.turn = 0;
      M.heading += M.turn * dt;
      M.x += cos(M.heading) * M.speed * dt; M.z -= sin(M.heading) * M.speed * dt;

      const moving = M.speed > 0.32 || want > 0.32;
      if (!moving) { M.gait = 'stand'; for (const n of NAMES) mix[n] = ease(mix[n], n === 'walk' ? 1 : 0, 6, dt); }
      if (moving) {
        if (M.gait === 'stand') {                                            // set off with a foot that is ready to leave
          M.phase = frac(L.HR.off + GAITS.walk.duty - 0.04);
          for (const l of legs) { l.off = GAITS.walk.land[l.n]; }
          M.phase = frac(L.HR.off + GAITS.walk.duty - 0.04);
        }
        blendGait(dt);
        M.phase = frac(M.phase + p.f * dt);
      }
      const T = moving ? 1 / p.f : 1, D = moving ? p.duty : 1, go = smooth(0.1, 1.4, M.speed), fast = smooth(3, 11, M.speed);

      // Body carriage for each gait, in phase with its footfalls.
      const ph = M.phase * TAU, w = mix, A = moving ? go : 0;
      let y = 0, pitch = 0, roll = 0, sway = 0, flex = 0, nod = 0, headNod = 0;
      if (moving) {
        y = A * (p.y + w.walk * 0.011 * cos(2 * (ph - 0.12 * TAU)) + w.trot * -0.034 * cos(2 * (ph - 0.20 * TAU))
          + w.canter * 0.050 * cos(ph - 0.93 * TAU) + w.gallop * 0.044 * cos(ph - 0.86 * TAU));
        pitch = A * (w.walk * 0.012 * cos(2 * (ph - 0.10 * TAU)) + w.trot * 0.010 * sin(2 * ph)
          + w.canter * 0.095 * cos(ph - 0.10 * TAU) + w.gallop * 0.044 * cos(ph - 0.03 * TAU));
        flex = A * (w.canter * 0.06 * cos(ph - 0.97 * TAU) + w.gallop * 0.115 * cos(ph - 0.95 * TAU));
        roll = A * (w.walk * 0.022 * sin(ph - 0.05 * TAU) + w.trot * 0.010 * sin(ph));
        sway = A * (w.walk * 0.016 * sin(ph - 0.08 * TAU));
        nod = A * (w.walk * 0.060 * cos(2 * (ph - 0.02 * TAU)) + w.trot * 0.012 * cos(2 * ph)
          - w.canter * 0.105 * cos(ph - 0.16 * TAU) - w.gallop * 0.120 * cos(ph - 0.08 * TAU));
        headNod = -nod * 0.55;
      }
      roll += clamp(M.turn * M.speed * 0.045, -0.13, 0.13) * -1;

      // Standing behaviour -----------------------------------------------------
      M.graze = ease(M.graze, M.grazing && !moving ? 1 : 0, M.grazing ? 1.7 : 2.6, dt);
      const calm = !moving && !M.action ? 1 : 0;
      idle.next -= dt;
      if (idle.next < 0) { idle.next = 7 + Math.random() * 9; const r = Math.random(); idle.rest = r < 0.38 ? 'HL' : r < 0.76 ? 'HR' : null; }
      if (!calm || M.graze > 0.2) idle.rest = null;
      for (const l of legs) l.rest = ease(l.rest, idle.rest === l.n && l.down && !l.step ? 1 : 0, 2.4, dt);
      const hipDrop = L.HR.rest - L.HL.rest;
      for (let i = 0; i < 2; i++) {
        idle.earN[i] -= dt; if (idle.earN[i] < 0) { idle.earN[i] = 1.5 + Math.random() * 5; idle.ear[i] = 0.5 + Math.random() * 0.5; idle.earT[i] = (Math.random() - 0.35) * 1.3; }
        idle.ear[i] = max(0, idle.ear[i] - dt * 3.4);
      }
      idle.tailN -= dt; if (idle.tailN < 0) { idle.tailN = 3 + Math.random() * 6; idle.tail = 1; }
      idle.tail = max(0, idle.tail - dt * 0.75);
      idle.blinkN -= dt; if (idle.blinkN < 0) { idle.blinkN = 1.6 + Math.random() * 4.5; idle.blink = 1; }
      idle.blink = max(0, idle.blink - dt * 4.2);
      idle.twitch = max(0, idle.twitch - dt * 1.8);

      // Actions ----------------------------------------------------------------
      let rearUp = 0, tuck = 0, shake = 0, reachOut = 0, pawL = 0, crouch = 0;
      if (M.action) {
        const a = (M.actionT += dt);
        if (M.action === 'rear') {
          crouch = smooth(0, 0.35, a) * smooth(0.8, 0.4, a);
          rearUp = smooth(0.30, 1.05, a) * smooth(2.75, 1.95, a);
          tuck = smooth(0.35, 0.85, a) * smooth(2.62, 2.15, a);
        } else if (M.action === 'shake') shake = smooth(0, 0.15, a) * smooth(1.2, 0.75, a);
        else if (M.action === 'nuzzle') reachOut = smooth(0, 0.6, a) * smooth(2.55, 1.8, a);
        else if (M.action === 'paw') pawL = a;
        else if (M.action === 'startle') crouch = 0.4 * smooth(0, 0.12, a) * smooth(1, 0.4, a);
        if (a >= DUR[M.action]) { M.action = null; }
      }
      M.rearing = rearUp;

      // Root: the pelvis stays over the hind feet when rearing.
      y += -0.05 * crouch - 0.115 * rearUp - 0.020 * abs(hipDrop) - 0.040 * M.graze;
      const lean = 0.80 * rearUp - 0.05 * crouch, shiftX = -0.26 * rearUp - 0.05 * crouch + 0.02 * M.graze;
      const hip = [B.h[0], B.h[1]], r0 = rot([J.root[0] - hip[0], J.root[1] - hip[1]], lean);
      b.root.position.set(hip[0] + r0[0] + shiftX, hip[1] + r0[1] + y, sway + 0.018 * hipDrop);
      const pg = pitch - 0.060 * M.graze + lean;
      b.root.rotation.set(roll * 0.6 + 0.012 * hipDrop, 0, pg, 'YZX');
      b.loin.rotation.set(0, M.turn * -0.05, flex * 0.45 - 0.10 * rearUp, 'YZX');
      b.pelvis.rotation.set(roll * 0.5 + 0.055 * hipDrop, M.turn * -0.07 + A * w.walk * 0.03 * sin(ph), flex * 0.75 - 0.16 * rearUp, 'YZX');
      b.chest.rotation.set(-roll * 0.3, M.turn * 0.05, -flex * 0.35 - 0.21 * M.graze, 'YZX');

      // Neck and head ------------------------------------------------------------
      let ly = 0, lp = 0;
      if (M.look && !M.busy()) {
        v.copy(M.look); const [lx, lz] = toLocal(v.x, v.z), hx = 1.15, hy = 1.80;
        ly = clamp(atan2(-lz, max(lx - hx * 0.5, -3)), -1.45, 1.45); lp = clamp(atan2(v.y - hy, hypot(lx - hx, lz) + 0.4), -0.7, 0.5);
        if (lx < -0.6 && abs(lz) < 0.5) ly *= 0.4;
      }
      const lw = M.lookW * (1 - M.graze) * (1 - 0.75 * fast) * (1 - rearUp);
      M._ly = ease(M._ly || 0, ly * lw + clamp(M.turn * 0.55, -0.4, 0.4), moving ? 4 : 2.6, dt);
      M._lp = ease(M._lp || 0, lp * lw, 2.6, dt);
      const yaw = M._ly + 0.05 * nz(t * 0.42, 1) * (1 - go) * (1 - lw), lift = M._lp;
      const stretch = w.gallop * go, low = w.walk * go * 0.10 + (1 - go) * 0.02;
      const G = M.graze, chew = G * sin(t * 5.2) * 0.012;
      // Per bone: resting offset by gait, graze, look up/down.
      const nk = [
        ['neck1', -0.10 * stretch - low * 0.5 - 0.04 * w.canter * go, -0.56, 0.10, 0.10],
        ['neck2', -0.09 * stretch - low * 0.4, -0.52, 0.12, 0.14],
        ['neck3', -0.06 * stretch - low * 0.2, -0.32, 0.12, 0.16],
        ['neck4', -0.03 * stretch, -0.02, 0.10, 0.17],
        ['neck5', 0.02 * stretch, 0.08, 0.08, 0.17]
      ];
      const slow = nz(t * 0.35, 4) * 0.016 * (1 - go);
      for (const [n, base, gz, pl, yl] of nk) {
        const g = gz * G * M.grazeFit;
        b[n].rotation.set(shake * sin(t * 27) * 0.07, yaw * yl + G * 0.05 * nz(t * 0.3, 2), base + g + nod * 0.24 + lift * pl + slow + rearUp * 0.03 - lean * 0.10 - reachOut * 0.07, 'YZX');
      }
      b.head.rotation.set(shake * sin(t * 27 + 0.9) * 0.34 - yaw * 0.10, yaw * 0.34, headNod + 0.26 * stretch + 0.06 * low + 1.16 * G + lift * 0.40 + chew - lean * 0.42 + reachOut * 0.42 + nz(t * 0.5, 7) * 0.012, 'YZX');
      b.jaw.rotation.set(0, 0, -0.020 * G * (0.5 + 0.5 * sin(t * 7.5)) - 0.012 * reachOut * (0.5 + 0.5 * sin(t * 11)));

      // Ears: forwards at what interests it, back with effort, flicking at rest.
      for (const [i, s, n] of [[0, 1, 'earR'], [1, -1, 'earL']]) {
        const fl = idle.ear[i], turnOut = 0.18 + idle.earT[i] * 0.42 * (1 - lw) * (1 - fast) - 0.20 * lw + sin(fl * 14) * 0.35 * fl, back = 0.52 * stretch + 0.25 * w.canter * go + 0.75 * rearUp + 0.10 * G - 0.08 * lw + 0.25 * shake;
        const up = E.earUp[i];
        qa.setFromAxisAngle(v.set(up[0], up[1], up[2]), -s * (turnOut + back * 0.9));
        qb.setFromEuler(e2.set(-s * (0.10 * back + 0.10 * sin(fl * 14) * fl), 0, back * 0.85));
        b[n].quaternion.copy(qb).multiply(qa);
      }

      // Tail: carried with speed, swinging with the stride, swishing at flies.
      // The dock lines up with the pull of its own hair, so the hair always leaves along it.
      // At rest it simply hangs.
      const pull = max(smooth(1.0, 4.5, M.speed), rearUp) * clamp((PI / 2 - (M.tailAim ?? PI / 2)) * lerp(0.42, 0.80, smooth(4, 10, M.speed)), -0.15, 1.25) + 0.08 * go * (w.canter + w.gallop);
      M.dockLift = ease(M.dockLift || 0, pull, moving ? 32 : 6, dt); const sw = idle.tail;
      M.flick = -sin(sw * 9 - 0.6) * sin(min(1, sw) * PI);                    // the sideways throw the hair feels
      for (let i = 1; i <= 5; i++) {
        const k = i / 5, wave = sin(sw * 9 - k * 1.5) * sin(min(1, sw) * PI) * [0.34, 0.34, 0.26, 0.10, 0.04][i - 1];
        b['tail' + i].rotation.set(wave * 0.8 + A * (w.walk * 0.05 * sin(ph - k) + w.trot * 0.04 * sin(ph - k)), wave * 0.5, -M.dockLift * [0.10, 0.32, 0.36, 0.14, 0.08][i - 1] + stretch * 0.05 * sin(ph - k * 2), 'YZX');
      }

      // ---------------------------------------------------------------- feet
      const c = cos(M.heading), s = sin(M.heading);
      const travel = M.speed * D * T;
      let stepping = legs.filter(l => l.step).length;
      for (const l of legs) {
        const fi = l.front ? 0 : 1, hz = l.homeZ * (moving ? lerp(1, p.width, go) : 1);
        let heel = 0, sink = 0;
        if (moving) {
          l.step = 0;
          const pp = frac(M.phase - l.off), down = pp < D;
          if (down && !l.down) {                                              // touchdown: plant it here
            l.down = true; l.yaw = M.heading; const [wx, wz] = toWorld(l.fx + (l.front ? F.P : B.P)[0], l.fz); l.gx = wx; l.gz = wz;
            if (M.onFootfall) M.onFootfall(l, M.speed, l.gx, l.gz);
          } else if (!down && l.down) {                                       // lift-off
            l.down = false; l.s0 = (pp - D) / (1 - D); l.lp = l.pitch; l.la = l.alpha;
            const [wx, wz] = toWorld(l.fx, l.fz); l.lx = wx; l.ly = l.fy; l.lz = wz;
          }
          if (down) {
            l.q = pp / D; l.load = Math.pow(sin(PI * clamp(l.q, 0, 1)), 0.7);
            sink = l.load * p.sink; heel = smooth(l.front ? 0.70 : 0.66, 1.0, l.q) * p.heel[fi] * go;
          } else {
            l.s = clamp(((pp - D) / (1 - D) - l.s0) / max(1e-3, 1 - l.s0), 0, 1); l.load = 0;
          }
        } else {
          // Standing: any hoof left in the air finishes its step; badly placed ones take one.
          const [hx, hzz] = [l.homeX, l.homeZ], [gx, gz] = toLocal(l.gx, l.gz);
          if (!l.down && !l.step) { l.step = 1; l.stepT = 0; l.stepDur = 0.34; l.s0 = 0; l.lp = l.pitch; l.la = l.alpha; const [wx, wz] = toWorld(l.fx, l.fz); l.lx = wx; l.ly = l.fy; l.lz = wz; stepping++; }
          const errD = hypot(gx - hx, gz - hzz), pair = L[(l.front ? 'H' : 'F') + (l.side > 0 ? 'L' : 'R')];
          const far = abs(M.turn) > 0.05 ? 0.13 : 0.055;
          if (l.down && !l.step && errD > far && (stepping === 0 || (stepping === 1 && pair.step && pair.stepT > 0.12)) && M.speed < 0.2 && !M.busy()) {
            l.step = 1; l.stepT = 0; l.stepDur = clamp(0.36 + errD * 0.3, 0.36, 0.55); l.down = false; l.lp = l.pitch; l.la = l.alpha; stepping++;
            const [wx, wz] = toWorld(l.fx, l.fz); l.lx = wx; l.ly = l.fy; l.lz = wz;
          }
          if (l.step) {
            l.stepT += dt; l.s = clamp(l.stepT / l.stepDur, 0, 1); l.load = 0;
            if (l.s >= 1) { l.step = 0; l.down = true; l.yaw = M.heading; const [wx, wz] = toWorld(hx, hzz); l.gx = wx; l.gz = wz; if (M.onFootfall) M.onFootfall(l, 0.4, wx, wz); }
          }
          if (l.down) { l.load = ease(l.load, 1 - 0.8 * l.rest, 5, dt); heel = 0.62 * l.rest; sink = 0.05 * (1 - l.rest); }
        }

        const P = l.front ? F.P : B.P;
        l.pitchW = 0;
        if (l.down) {
          const g = planted(l, heel, sink), [gx, gz] = toLocal(l.gx, l.gz);
          const yw = wrap(l.yaw - M.heading), adv = l.rest * 0.09;
          l.fx = gx + g.x * cos(yw) + adv; l.fz = gz - g.x * sin(yw); l.fy = g.y; l.pitch = -heel; l.alpha = g.a; l.knee = 0; l.swing = 0;
        } else {
          // Aim for where the body will be when this foot lands.
          const sT = l.s, rem = l.step ? 0 : (1 - sT) * (1 - l.s0) * (1 - D) * T;
          const hh = M.heading + M.turn * rem, ax = M.x + cos(hh) * M.speed * rem, az = M.z - sin(hh) * M.speed * rem;
          const ahead = (l.step ? 0 : travel * 0.5 + (l.front ? -0.035 : 0.045) * go) + l.homeX - P[0];
          const tx = ax + ahead * cos(hh) + hz * sin(hh), tz = az - ahead * sin(hh) + hz * cos(hh), ty = (l.front ? F.c : B.c)[1] - P[1];
          const e = sT * sT * (3 - 2 * sT), k = l.step ? 0.45 : 1, up = (l.step ? [0.085, 0.07] : p.lift)[fi] * (l.step ? 1 : lerp(0.55, 1, go));
          const wx = lerp(l.lx, tx, e), wz = lerp(l.lz, tz, e), peak = l.front ? 0.80 : 0.90;
          const [px, pz] = toLocal(wx, wz);
          l.fx = px; l.fz = pz;
          l.fy = lerp(l.ly, ty, e) + up * Math.pow(sin(PI * Math.pow(sT, peak)), 1.25);
          l.knee = (l.step ? 34 : p.knee) * RAD * Math.pow(sin(PI * Math.pow(sT, 0.80)), 1.15) * k;
          l.swing = 1;
        }
      }

      // ------------------------------------------------ limbs, solved from the hooves
      b.root.updateMatrix(); b.loin.updateMatrix(); b.pelvis.updateMatrix(); b.chest.updateMatrix();
      mc.multiplyMatrices(b.root.matrix, b.chest.matrix);
      mp.multiplyMatrices(b.root.matrix, b.loin.matrix).multiply(b.pelvis.matrix);
      M.reach = 0;
      for (const l of legs) {
        const S = l.side > 0 ? 'R' : 'L', frame = l.front ? mc : mp, at = l.front ? J.chest : J.pelvis;
        const tiltF = l.front ? pg + b.chest.rotation.z : pg + b.loin.rotation.z + b.pelvis.rotation.z;
        mi.copy(frame).invert();
        v.set(l.fx, l.fy, l.fz).applyMatrix4(mi);
        v.x += at[0]; v.y += at[1]; v.z += at[2];                              // now in bind coordinates
        const pv = l.front ? F.p : B.h, ft = l.front ? F.f : B.f, pz = pv[2] * l.side;

        // Forelegs folded up while rearing or pawing.
        let air = 0;
        if (l.front && tuck > 0) { air = tuck; const a = sin(t * 7.5 + l.side * 1.3); v.lerp(qv.set(0.735 + 0.05 * a, 0.62 + 0.07 * a, pz * 1.05), tuck); l.knee = lerp(l.knee, 1.45 + 0.25 * a, tuck); }
        if (l.front && l.side > 0 && pawL > 0 && !moving) {
          const u = pawL / DUR.paw, env = smooth(0, 0.12, u) * smooth(1, 0.86, u), a = u * TAU * 3;
          air = env; v.x += env * (0.14 + 0.17 * sin(a)); v.y += env * (0.13 + 0.13 * cos(a)); l.knee = env * (0.55 + 0.45 * cos(a));
        }

        const dy = pv[1] - v.y, dz = v.z - pz;
        const roll2 = -(atan2(dz, dy) - atan2((ft[2] - pv[2]) * l.side, pv[1] - ft[1]));
        const ry = -dy * cos(-roll2) - dz * sin(-roll2);
        const tx = v.x, ty = pv[1] + ry;                                       // target in the limb's own plane
        let end, cannon;
        if (l.front) {
          const sc = clamp((tx - ft[0]) * 0.34 + air * 0.16, -0.24, 0.30), sv = rot(vec(F.p, F.s), sc), sx = F.p[0] + sv[0], sy = F.p[1] + sv[1];
          const Dk = l.knee > 0.02 ? min(F.D0, sqrt(F.R * F.R + F.C * F.C + 2 * F.R * F.C * cos(l.knee))) : F.D0;
          let dx = tx - sx, dyy = ty - sy, d = hypot(dx, dyy);
          const far = F.L1 * 0.998 + F.D0;
          if (d > far) { M.reach = max(M.reach, d - far); dx *= far / d; dyy *= far / d; d = far; }
          const ca = clamp((F.L1 * F.L1 + d * d - Dk * Dk) / (2 * F.L1 * d), -0.999, 0.9999), a1 = atan2(dyy, dx) - acos(ca);
          const ex = sx + F.L1 * cos(a1), ey = sy + F.L1 * sin(a1);
          const qx = sx + dx - ex, qy = sy + dyy - ey, D2 = clamp(hypot(qx, qy), abs(F.R - F.C) + 1e-3, F.R + F.C - 1e-5);
          const aR = atan2(qy, qx) + acos(clamp((F.R * F.R + D2 * D2 - F.C * F.C) / (2 * F.R * D2), -1, 1));
          const kx = ex + F.R * cos(aR), ky = ey + F.R * sin(aR), aC = atan2(sy + dyy - ky, sx + dx - kx);
          const hA = wrap(a1 - F.a1), rA = wrap(aR - F.aR); cannon = wrap(aC - F.aC);
          b['scapula' + S].rotation.set(roll2, 0, sc, 'XYZ');
          b['humerus' + S].rotation.z = wrap(hA - sc); b['radius' + S].rotation.z = wrap(rA - hA); b['fcannon' + S].rotation.z = wrap(cannon - rA);
          end = ['fpastern' + S, 'fhoof' + S];
        } else {
          const dx = tx - B.h[0], dyy = ty - B.h[1], d = hypot(dx, dyy);
          let lo = HMIN, hi = HMAX;
          for (let i = 0; i < 18; i++) { const m = (lo + hi) / 2, h = hindShape(m); if (hypot(h[0], h[1]) < d) lo = m; else hi = m; }
          const bend = (lo + hi) / 2, h = hindShape(bend), om = wrap(atan2(dyy, dx) - atan2(h[1], h[0]));
          M.reach = max(M.reach, d - hypot(h[0], h[1]));
          cannon = om + bend - COUPLE * bend;
          b['femur' + S].rotation.set(roll2, 0, om, 'XYZ');
          b['tibia' + S].rotation.z = bend; b['hcannon' + S].rotation.z = -COUPLE * bend;
          end = ['hpastern' + S, 'hhoof' + S];
        }

        // Fetlock and hoof: set by the ground in stance, folding and unfolding in swing.
        const s1 = l.s;
        if (l.swing || air > 0) {
          const curl = (l.step ? 0.35 : lerp(0.75, 1.15, fast)) * (l.front ? 1 : 0.85);
          const world = cannon + tiltF, fold = -curl * smooth(0, 0.30, s1) * smooth(0.92, 0.42, s1) + 0.10 * smooth(0.6, 0.85, s1);
          let a = world + fold, h = a + fold * 0.45;
          a = lerp(l.la, a, smooth(0, 0.22, s1)); h = lerp(l.lp, h, smooth(0, 0.22, s1));
          const landW = smooth(0.74, 1, s1); a = lerp(a, 0, landW); h = lerp(h, 0, landW);
          if (air > 0) { const aa = world - 0.85; a = l.swing ? a : lerp(l.alpha, aa, air); h = l.swing ? h : lerp(l.pitch, aa - 0.35, air); }
          if (l.swing) { l.alpha = a; l.pitch = h; }
          b[end[0]].rotation.z = wrap(a - tiltF - cannon); b[end[1]].rotation.set(0, 0, wrap(h - a));
        } else {
          b[end[0]].rotation.z = wrap(l.alpha - tiltF - cannon);
          b[end[1]].rotation.set(0, clamp(wrap(l.yaw - M.heading), -0.5, 0.5), wrap(l.pitch - l.alpha), 'ZYX');
        }
      }
      M.breath = 0.5 + 0.5 * sin(t * lerp(1.35, 2 * PI * 1.9, fast * go));
      group.position.set(M.x, 0, M.z); group.rotation.y = M.heading;
      group.updateMatrixWorld(true);
    };
    const qv = V();

    // Scale the graze pose so the lips just reach the grass.
    M.grazeFit = 1;
    E.earUp = [E.buildEar(1).up, E.buildEar(-1).up];
    const muz = E.headPoint(0.652, -0.04), head = J.head;
    let lo = 0.6, hi = 1.35;
    for (let i = 0; i < 20; i++) {
      M.grazeFit = (lo + hi) / 2; M.graze = 1; M.grazing = true; M.time = 0; M.update(0);
      v.set(muz[0] - head[0], muz[1] - head[1], 0).applyMatrix4(b.head.matrixWorld);
      if (v.y > 0.045) lo = M.grazeFit; else hi = M.grazeFit;
    }
    M.muzzleGraze = v.y;
    M.graze = 0; M.grazing = false; M.time = 0; M.update(0);
    M.legs = legs; M.mix = mix; M.params = p;
    return M;
  };
})();
