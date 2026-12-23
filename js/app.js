/*
 * app.js: puts the horse in its meadow and wires up the camera, touch and controls.
 */
(function () {
  'use strict';
  const E = window.Equus, { clamp, lerp, smooth } = E.math;
  const $ = id => document.getElementById(id);
  const store = { get(k, d) { try { return localStorage.getItem('horse.' + k) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem('horse.' + k, v); } catch { /* private mode */ } } };

  // Touch zones: spheres riding on bones, given in the standing pose.
  const ZONES = [
    ['muzzle', 'head', E.headPoint(0.575, -0.02), 0.095], ['face', 'head', E.headPoint(0.40, -0.02), 0.110], ['face', 'head', E.headPoint(0.24, -0.04), 0.140], ['face', 'head', E.headPoint(0.10, -0.04), 0.130],
    ['ear', 'earR', [1.285, 2.045, 0.075], 0.070], ['ear', 'earL', [1.285, 2.045, -0.075], 0.070],
    ['neck', 'neck5', [1.06, 1.77, 0], 0.160], ['neck', 'neck4', [0.94, 1.68, 0], 0.180], ['neck', 'neck2', [0.80, 1.56, 0], 0.210], ['neck', 'neck1', [0.67, 1.42, 0], 0.260],
    ['shoulder', 'chest', [0.50, 1.30, 0], 0.330], ['barrel', 'root', [0.22, 1.22, 0], 0.345], ['barrel', 'root', [0.00, 1.23, 0], 0.350], ['barrel', 'loin', [-0.20, 1.27, 0], 0.330],
    ['rump', 'pelvis', [-0.44, 1.34, 0], 0.320], ['rump', 'pelvis', [-0.62, 1.30, 0], 0.280],
    ...['R', 'L'].flatMap(s => { const k = s === 'R' ? 1 : -1; return [
      ['foreleg', 'radius' + s, [0.505, 0.80, 0.155 * k], 0.110], ['foreleg', 'radius' + s, [0.520, 0.60, 0.147 * k], 0.080], ['foreleg', 'fcannon' + s, [0.520, 0.40, 0.142 * k], 0.075], ['foreleg', 'fcannon' + s, [0.518, 0.25, 0.140 * k], 0.075], ['foreleg', 'fhoof' + s, [0.590, 0.06, 0.140 * k], 0.090],
      ['hindleg', 'tibia' + s, [-0.580, 0.86, 0.160 * k], 0.150], ['hindleg', 'tibia' + s, [-0.690, 0.67, 0.155 * k], 0.090], ['hindleg', 'hcannon' + s, [-0.740, 0.46, 0.147 * k], 0.080], ['hindleg', 'hcannon' + s, [-0.740, 0.28, 0.143 * k], 0.080], ['hindleg', 'hhoof' + s, [-0.660, 0.06, 0.142 * k], 0.090]]; })
  ];
  const SPEED = { stand: 0, walk: 1.55, trot: 3.6, canter: 6.3, gallop: 12 };
  const GAITS = ['stand', 'walk', 'trot', 'canter', 'gallop'];
  const LABEL = { stand: 'Standing', walk: 'Walk', trot: 'Trot', canter: 'Canter', gallop: 'Gallop' };

  /* Chooses how much detail to draw from how long frames take; step 0 is the most.
     Two slow seconds take it a step down and four quick ones a step up. A step that proved too
     much is left alone for a while. If two steps down have hardly helped, something else sets the
     pace, such as a battery saver holding the screen to 30 frames a second: then the detail
     comes back, and stays for a minute or more. */
  E.createPacer = function (steps, start) {
    const wait = Array(steps).fill(30), until = Array(steps).fill(0), last = steps - 1;
    let clock = 0, settle = 2, frames = 0, spent = 0, slow = 0, quick = 0, from = null, hold = 0, rest = 60;
    const api = { step: start };
    const move = to => { api.step = to; settle = 0.6; slow = quick = 0; return true; };   // the first moments after a change are always slow
    api.tick = dt => {
      clock += dt; if (settle > 0) { settle -= dt; return false; }
      frames++; spent += dt; if (spent < 1) return false;
      const ms = spent / frames * 1000, s = api.step; frames = spent = 0;
      slow = ms > 22 ? slow + 1 : 0; quick = ms < 18.5 ? quick + 1 : 0;
      if (!slow) from = null;
      if (slow >= 2 && clock > hold) {
        if (from && (s - from.step >= 2 || s === last) && ms > from.ms * 0.88) { hold = clock + rest; rest *= 3; const back = from.step; from = null; return move(back); }
        if (s === last) return false;
        from = from || { step: s, ms }; until[s] = clock + wait[s]; wait[s] = Math.min(600, wait[s] * 2);
        return move(s + 1);
      }
      return quick >= 4 && s > 0 && clock > until[s - 1] ? move(s - 1) : false;
    };
    return api;
  };

  E.start = async function (THREE, OrbitControls) {
    const canvas = $('view'), coarse = matchMedia('(pointer: coarse)').matches, reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    const quality = (coarse && Math.min(screen.width, screen.height) < 820) || (navigator.hardwareConcurrency || 8) <= 4 ? 'low' : 'high';
    renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.92;
    renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const bar = $('bar'), body = await E.buildBody(quality, p => { bar.style.width = (p * 92).toFixed(0) + '%'; bar.parentElement.setAttribute('aria-valuenow', Math.round(p * 92)); });
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(28, 1, 0.05, 1500);
    const world = E.createWorld(THREE, renderer, scene, quality);
    const geometry = E.buildGeometry(THREE, body), rig = E.buildSkeleton(THREE), coat = E.createCoat(THREE, quality);
    const mesh = new THREE.SkinnedMesh(geometry, coat.material); mesh.frustumCulled = false; mesh.castShadow = mesh.receiveShadow = true;
    const horse = new THREE.Group(); horse.add(rig.root, mesh); horse.updateMatrixWorld(true); mesh.bind(rig.skeleton); scene.add(horse);
    const eyes = E.createEyes(THREE, rig.bones.head), M = E.createMotion(THREE, rig, horse), hair = E.createHair(THREE, rig, quality), sound = E.createSound();
    scene.add(hair.group); E.createWhiskers(THREE, rig.bones, hair.uniforms.uPixel);

    // --------------------------------------------------------------- settings
    const state = { coat: store.get('coat', 'bay'), marks: store.get('marks', 'star'), sex: store.get('sex', 'mare'), hour: +store.get('hour', 15.8), slow: false, gait: 'stand', pending: null };
    if (!E.COATS[state.coat]) state.coat = 'bay'; if (!E.MARKINGS[state.marks]) state.marks = 'star'; if (!E.SEXES[state.sex]) state.sex = 'mare'; if (!(state.hour >= 6 && state.hour <= 20)) state.hour = 15.8;
    const lids = new THREE.Color();
    function dress() {
      coat.set(state.coat, state.marks); hair.set(state.coat);
      const c = E.COATS[state.coat]; eyes.lidMat.color.set(c.muzzle).lerp(lids.set(c.body), 0.25);
      document.querySelectorAll('[name=coat]').forEach(i => { i.checked = i.value === state.coat; }); document.querySelectorAll('[name=marks]').forEach(i => { i.checked = i.value === state.marks; });
      $('coatname').textContent = E.COATS[state.coat].name;
    }
    // Mare or stallion: a small mesh of its own on the same skeleton, made the first time it is wanted.
    const parts = {};
    async function sexed() {
      const want = state.sex; document.querySelectorAll('[name=sex]').forEach(i => { i.checked = i.value === want; });
      if (!parts[want]) {
        const part = await E.buildParts(want, quality); if (parts[want]) return;
        const m = parts[want] = new THREE.SkinnedMesh(E.buildPartGeometry(THREE, part, geometry), coat.material); m.frustumCulled = false; m.castShadow = m.receiveShadow = true; horse.add(m); m.bind(rig.skeleton, mesh.bindMatrix);
      }
      for (const k in parts) parts[k].visible = k === state.sex;
    }
    const clock = h => { const m = Math.round(h * 60 / 5) * 5; return Math.floor(m / 60) + ':' + String(m % 60).padStart(2, '0'); };
    function light(now) {
      world.setHour(state.hour, now);
      const u = hair.uniforms, w = world.uniforms; u.uSky.value.copy(w.uSkyLight.value).multiplyScalar(0.95); u.uGround.value.copy(w.uGroundLight.value).multiplyScalar(0.8);
      $('hour').value = state.hour; $('hourtext').textContent = clock(state.hour); $('hour').setAttribute('aria-valuetext', clock(state.hour));
    }

    // ----------------------------------------------------------------- camera
    const controls = new OrbitControls(camera, canvas);
    controls.enablePan = false; controls.enableDamping = true; controls.dampingFactor = 0.07; controls.minDistance = 0.75; controls.maxDistance = 16; controls.maxPolarAngle = 1.555; controls.rotateSpeed = 0.75; controls.zoomSpeed = 0.8;
    const FOCUS = {
      horse: { at: () => local(0.24, 1.00 + M.rearing * 0.35, 0), from: [3.7, 0.55, 5.0], fit: 2.75, tall: 2.35 },
      head: { at: () => v2.set(...E.headPoint(0.27, -0.03)).sub(headAt).applyMatrix4(rig.bones.head.matrixWorld), from: [1.25, 0.16, 1.75], fit: 0.95, tall: 0.82 },
      hooves: { at: () => local(-0.06, 0.34, 0), from: [0.9, 0.24, 3.9], fit: 1.95, tall: 1.15 }
    };
    const headAt = new THREE.Vector3(...E.JOINTS[E.BONE.head].at), v = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3(), axisY = new THREE.Vector3(0, 1, 0);
    const local = (x, y, z) => v2.set(x, y, z).applyAxisAngle(axisY, M.heading).add(v3.set(M.x, 0, M.z));
    let focus = 'horse', fly = null, dragging = false, lastHeading = 0;
    controls.addEventListener('start', () => { dragging = own = true; fly = null; }); controls.addEventListener('end', () => { dragging = false; });
    let room = 1, own = false;                       // share of the height the panels leave free; whether you moved the camera yourself
    const placed = name => { // where the camera would sit for a view, so that it fits between the panels
      const f = FOCUS[name], c = f.at().clone(), d = new THREE.Vector3(...f.from), half = Math.tan(camera.fov * Math.PI / 360);
      const need = Math.max(f.fit / (2 * half * camera.aspect), f.tall / (2 * half * room));
      return { at: c, pos: d.setLength(need).applyAxisAngle(axisY, M.heading).add(c) };
    };
    function view(name, jump) {
      focus = name; own = false; document.querySelectorAll('[data-view]').forEach(b => b.setAttribute('aria-pressed', b.dataset.view === name));
      const p = placed(name);
      if (jump || reduced.matches) { controls.target.copy(p.at); camera.position.copy(p.pos); fly = null; }
      else fly = { t: 0, from: camera.position.clone().sub(controls.target), aim: controls.target.clone().sub(p.at) };
    }
    function resize() {
      const w = innerWidth, h = innerHeight, dock = document.querySelector('.dock').getBoundingClientRect(), nav = $('views').getBoundingClientRect();
      const low = h - dock.top + 8, high = nav.height && nav.top < h / 2 ? nav.bottom : 56;
      room = Math.max(0.4, 1 - (low + high) / h);
      camera.aspect = w / h; camera.setViewOffset(w, h, 0, (low - high) / 2, w, h); setRatio(); renderer.setSize(w, h, false);   // the picture is centred between the panels
      hair.uniforms.uPixel.value = 2 * Math.tan(camera.fov * Math.PI / 360) / (h * renderer.getPixelRatio());
    }

    // -------------------------------------------------- frame rate and detail
    /* What gives way when frames come slowly: strands of hair and blades of grass, which are missed
       the least, and sharpness, which costs the most but is never let far down. [pixels per CSS pixel at most, grass, hair] */
    const STEPS = quality === 'low' ? [[2.4, 1, 1], [2, 0.8, 0.85], [1.7, 0.55, 0.65], [1.5, 0.35, 0.5], [1.25, 0.25, 0.4]] : [[2, 1, 1], [1.7, 0.75, 0.85], [1.5, 0.5, 0.65], [1.25, 0.3, 0.5], [1, 0.2, 0.4]];
    const pacer = E.createPacer(STEPS.length, quality === 'low' ? 1 : 0);
    function setRatio() { renderer.setPixelRatio(Math.min((devicePixelRatio || 1) * (pacer.step === STEPS.length - 1 ? 0.8 : 1), STEPS[pacer.step][0])); }
    function setDetail() { world.setDensity(STEPS[pacer.step][1]); hair.setDetail(STEPS[pacer.step][2]); resize(); }

    // ---------------------------------------------------------------- pointer
    const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), zoneAt = new THREE.Vector3(), ground = new THREE.Plane(axisY, 0);
    const zones = ZONES.map(([name, bone, at, r]) => { const j = E.JOINTS[E.BONE[bone]].at; return { name, bone, r, off: new THREE.Vector3(at[0] - j[0], at[1] - j[1], at[2] - j[2]), sphere: new THREE.Sphere(new THREE.Vector3(), r) }; });
    const aim = e => { const b = canvas.getBoundingClientRect(); ndc.set((e.clientX - b.left) / b.width * 2 - 1, -(e.clientY - b.top) / b.height * 2 + 1); ray.setFromCamera(ndc, camera); };
    function pick() {
      let near = 1e9;
      for (const z of zones) { z.sphere.center.copy(z.off).applyMatrix4(rig.bones[z.bone].matrixWorld); if (ray.ray.intersectSphere(z.sphere, zoneAt)) near = Math.min(near, zoneAt.distanceTo(ray.ray.origin)); }
      if (near === 1e9) return null;
      // Zones overlap, so go a little way in and take the one that point is deepest inside.
      const point = ray.ray.at(near, new THREE.Vector3()), inside = ray.ray.at(near + 0.07, zoneAt), depth = z => inside.distanceTo(z.sphere.center) / z.r;
      return { zone: zones.reduce((a, z) => depth(z) < depth(a) ? z : a), point };
    }
    const lookAt = new THREE.Vector3(); let attention = 0, press = null, moved = false;
    canvas.addEventListener('pointermove', e => { aim(e); moved = true; attention = 3.5; if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 7) press.far = true; });
    canvas.addEventListener('pointerleave', () => { attention = Math.min(attention, 0.6); });
    canvas.addEventListener('pointerdown', e => { press = e.isPrimary ? { x: e.clientX, y: e.clientY, t: performance.now(), far: false } : null; aim(e); attention = 3.5; });
    canvas.addEventListener('pointerup', e => {
      if (!press || press.far || performance.now() - press.t > 450) { press = null; return; }
      press = null; aim(e); const hit = pick();
      if (hit) { touch(hit); return; }
      const p = ray.ray.intersectPlane(ground, new THREE.Vector3()); if (!p) return;
      const d = Math.hypot(p.x - M.x, p.z - M.z); if (d > 70) p.sub(v.set(M.x, 0, M.z)).multiplyScalar(70 / d).add(v);
      const g = d < 7 ? 'walk' : d < 18 ? 'trot' : 'canter'; M.goal = { x: p.x, z: p.z, speed: SPEED[g] }; M.target = 0; M.grazing = false; state.pending = null; mark(p); sync();
    });

    let note = '', noteT = 0; const say = (s, t = 2.4) => { note = s; noteT = t; $('live').textContent = s; };
    const pickOne = a => a[Math.floor(Math.random() * a.length)];
    function touch({ zone, point }) {
      const inv = v.copy(point).applyMatrix4(v4.fromArray(rig.skeleton.boneMatrices, E.BONE[zone.bone] * 16).invert());
      const side = inv.z >= 0 ? 1 : -1, still = M.speed === 0 && !M.busy();
      coat.uniforms.uTwitch.value.set(inv.x, inv.y, inv.z, 1); lookAt.copy(point);
      switch (zone.name) {
        case 'muzzle': if (still) M.play('nuzzle'); M.blink(); sound.snort(); say('Snuffles at your hand'); break;
        case 'face': M.blink(); if (still) M.play(Math.random() < 0.4 ? 'shake' : 'nuzzle'); say('Leans into it'); break;
        case 'ear': M.flickEar(side > 0 ? 0 : 1); if (still) M.play('shake'); say('Shakes its head: ears are ticklish'); break;
        case 'neck': case 'shoulder': M.blink(); M.flickEar(side > 0 ? 0 : 1); say(pickOne(['Softens and breathes out', 'An ear turns to you'])); if (Math.random() < 0.4) sound.snort(); break;
        case 'barrel': say('Skin shivers under your hand'); M.flickEar(side > 0 ? 0 : 1); if (Math.random() < 0.5) M.swish(); break;
        case 'rump': M.swish(); M.idle.rest = side > 0 ? 'HL' : 'HR'; M.idle.next = 6; say('Swishes its tail and shifts its weight'); break;
        case 'foreleg': if (still) M.play('paw'); say(still ? 'Paws at the ground' : 'Keeps going'); break;
        case 'hindleg': M.swish(); if (still) { M.idle.rest = side > 0 ? 'HR' : 'HL'; M.idle.next = 7; } say(still ? 'Rests the hoof on its toe' : 'Keeps going'); break;
      }
    }
    const v4 = new THREE.Matrix4();

    // Where you sent it: a ring in the grass that fades on arrival.
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.20, 0.245, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0, depthWrite: false, toneMapped: false }));
    ring.position.y = 0.09; ring.renderOrder = 6; ring.visible = false; scene.add(ring);
    const mark = p => { ring.position.set(p.x, 0.09, p.z); ring.visible = true; ring.material.opacity = 0.9; };

    // --------------------------------------------------------------- commands
    function go(g) { if (!(g in SPEED)) return; M.goal = null; state.pending = null; M.target = SPEED[g]; if (g !== 'stand') M.grazing = false; $('live').textContent = LABEL[g]; sync(); }
    function act(name) {
      if (name === 'graze') { M.goal = null; if (M.grazing) M.grazing = false; else if (M.speed > 0 || M.target > 0) { M.target = 0; state.pending = 'graze'; } else M.grazing = true; sync(); return; }
      if (name === 'shake') { M.play('shake'); sound.snort(); return; }
      M.goal = null; M.target = 0; M.grazing = false; state.pending = name; sync();
    }
    function sync() {
      const g = M.goal ? null : GAITS.find(k => SPEED[k] === M.target);
      document.querySelectorAll('[data-gait]').forEach(b => b.setAttribute('aria-pressed', b.dataset.gait === g && !(g === 'stand' && (M.grazing || state.pending === 'graze'))));
      document.querySelector('[data-act=graze]').setAttribute('aria-pressed', M.grazing || state.pending === 'graze');
    }
    document.querySelectorAll('[data-gait]').forEach(b => b.addEventListener('click', () => go(b.dataset.gait)));
    document.querySelectorAll('[data-act]').forEach(b => b.addEventListener('click', () => act(b.dataset.act)));
    document.querySelectorAll('[data-view]').forEach(b => b.addEventListener('click', () => view(b.dataset.view)));
    $('coats').addEventListener('change', e => { state.coat = e.target.value; store.set('coat', state.coat); dress(); });
    $('sexes').addEventListener('change', e => { state.sex = e.target.value; store.set('sex', state.sex); sexed(); });
    $('marks').addEventListener('change', e => { state.marks = e.target.value; store.set('marks', state.marks); dress(); });
    $('hour').addEventListener('input', e => { state.hour = +e.target.value; store.set('hour', state.hour); light(); });
    $('slow').addEventListener('click', e => { state.slow = !state.slow; e.currentTarget.setAttribute('aria-pressed', state.slow); });
    $('sound').addEventListener('click', e => { e.currentTarget.setAttribute('aria-pressed', sound.toggle()); });

    const keys = new Set(), held = { left: 0, right: 0 };
    for (const [id, k] of [['left', 'left'], ['right', 'right']]) {
      const b = $(id), set = x => e => { e.preventDefault(); held[k] = x; };
      b.addEventListener('pointerdown', e => { b.setPointerCapture(e.pointerId); set(1)(e); }); for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(n, set(0));
      b.addEventListener('keydown', e => { if (e.key === ' ' || e.key === 'Enter') set(1)(e); }); b.addEventListener('keyup', set(0)); b.addEventListener('blur', () => { held[k] = 0; }); b.addEventListener('contextmenu', e => e.preventDefault());
    }
    const step = d => { const g = GAITS.reduce((a, k, i) => Math.abs(SPEED[k] - M.target) < Math.abs(SPEED[GAITS[a]] - M.target) ? i : a, 0); go(GAITS[clamp(g + d, 0, 4)]); };
    addEventListener('keydown', e => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key.toLowerCase(), form = e.target.closest && e.target.closest('input, summary, button');
      if (form && (k.startsWith('arrow') || k === ' ' || k === 'enter')) return;
      if (['a', 'd', 'arrowleft', 'arrowright'].includes(k)) { keys.add(k); e.preventDefault(); }
      else if (e.repeat) { if (['w', 's', 'arrowup', 'arrowdown', ' '].includes(k)) e.preventDefault(); }
      else if (k === 'w' || k === 'arrowup') { step(1); e.preventDefault(); } else if (k === 's' || k === 'arrowdown') { step(-1); e.preventDefault(); }
      else if (k === ' ') { act('rear'); e.preventDefault(); } else if (k === 'g') act('graze'); else if (k === 'p') act('paw');
    });
    addEventListener('keyup', e => keys.delete(e.key.toLowerCase())); addEventListener('blur', () => { keys.clear(); held.left = held.right = 0; });

    // ---------------------------------------------------------- footfall chart
    const chart = $('chart'), cx = chart.getContext('2d'), LANES = [['HL', 'Left hind'], ['FL', 'Left fore'], ['HR', 'Right hind'], ['FR', 'Right fore']], hist = LANES.map(() => []), SPAN = 2.2;
    let ct = 0, chartInk = null;
    const themeInk = () => { const s = getComputedStyle(chart); chartInk = { ink: s.color, bar: s.accentColor === 'auto' ? s.color : s.accentColor }; };
    function drawChart(dt) {
      ct += dt;
      LANES.forEach(([k], i) => { const l = M.legs.find(x => x.n === k), h = hist[i], last = h[h.length - 1]; if (l.down) { if (last && last.open) last.b = ct; else h.push({ a: ct, b: ct, open: true }); } else if (last) last.open = false; while (h.length && h[0].b < ct - SPAN) h.shift(); });
      if (!chart.offsetParent) return;
      const r = Math.min(2, devicePixelRatio || 1), w = chart.clientWidth, h = chart.clientHeight; if (chart.width !== Math.round(w * r) || chart.height !== Math.round(h * r)) { chart.width = Math.round(w * r); chart.height = Math.round(h * r); }
      if (!chartInk) themeInk();
      cx.setTransform(r, 0, 0, r, 0, 0); cx.clearRect(0, 0, w, h); cx.font = '500 13px Figtree, system-ui, sans-serif'; cx.textBaseline = 'middle';
      const x0 = 78, lane = h / 4;
      LANES.forEach(([, name], i) => {
        const y = lane * (i + 0.5); cx.fillStyle = chartInk.ink; cx.globalAlpha = 0.85; cx.fillText(name, 0, y); cx.globalAlpha = 0.16; cx.fillRect(x0, y - 0.5, w - x0, 1); cx.globalAlpha = 1; cx.fillStyle = chartInk.bar;
        for (const s of hist[i]) { const a = Math.max(x0, x0 + (w - x0) * (1 - (ct - s.a) / SPAN)), b = x0 + (w - x0) * (1 - (ct - s.b) / SPAN); if (b > a) cx.fillRect(a, y - lane * 0.27, b - a, lane * 0.54); }
      });
    }
    new MutationObserver(() => { chartInk = null; }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] }); matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { chartInk = null; });

    // ------------------------------------------------------------------- loop
    M.onFootfall = (l, speed, x, z) => { sound.hoof(l, speed); if (speed > 4.6) world.kick(x, z, M, smooth(4, 12, speed)); };
    world.calm = reduced.matches; reduced.addEventListener('change', () => { world.calm = reduced.matches; });
    let prev = performance.now(), breathT = 0, statusText = '';
    function tick(now) {
      const real = Math.min(0.1, (now - prev) / 1000); prev = now; if (pacer.tick(real)) setDetail();
      frame(Math.min(real, 0.05) * (state.slow ? 0.25 : 1), Math.min(real, 0.05));
      requestAnimationFrame(tick);
    }
    function frame(dt, real) {
      const right = keys.has('d') || keys.has('arrowright') || held.right, left = keys.has('a') || keys.has('arrowleft') || held.left;
      M.steer = (left ? 1 : 0) - (right ? 1 : 0);
      if (M.steer && M.goal) { M.target = Math.max(M.speed > 0.6 ? M.goal.speed : 0, 0); M.goal = null; sync(); }
      if (state.pending && M.speed === 0 && M.legs.every(l => l.down)) { const p = state.pending; state.pending = null; if (p === 'graze') M.grazing = true; else M.play(p); sync(); }

      // It watches the pointer while you move it, and looks around by itself otherwise.
      attention = Math.max(0, attention - real);
      if (moved || attention > 0) { moved = false; v.copy(headAt).setFromMatrixPosition(rig.bones.head.matrixWorld); const d = clamp(v.distanceTo(ray.ray.origin) * 0.72, 0.7, 6); ray.ray.at(d, v); if (v.y < 0.05) v.y = 0.05; if (attention > 0) lookAt.lerp(v, 1 - Math.exp(-5 * real)); }
      M.look = lookAt; M.lookW = lerp(M.lookW, attention > 0 ? 0.85 : 0, 1 - Math.exp(-3 * real));

      const hadGoal = !!M.goal; M.update(dt); if (hadGoal && !M.goal) sync();
      hair.update(dt, M, world.wind); world.update(dt, M, renderer.domElement.height, camera.fov);
      const cu = coat.uniforms; cu.uBreath.value = M.breath * lerp(0.7, 1.5, smooth(2, 10, M.speed)); cu.uTime.value += dt; cu.uFold.value = M.graze; cu.uTwitch.value.w = Math.max(0, cu.uTwitch.value.w - dt * 1.3);
      eyes.update(M.idle.blink, M._ly * 0.6, M._lp * 0.6);
      if (M.gait === 'canter' || M.gait === 'gallop') { breathT += dt * (M.params.f || 1); if (breathT > 1) { breathT -= 1; sound.breath(smooth(5, 12, M.speed)); } }
      if (ring.visible) { ring.material.opacity = Math.max(0, ring.material.opacity - real * (M.goal ? 0.12 : 1.6)); if (!M.goal && ring.material.opacity <= 0) ring.visible = false; if (M.goal) ring.material.opacity = Math.max(0.35, ring.material.opacity); }

      // The camera travels and turns with the horse; dragging always wins.
      const at = FOCUS[focus].at(); let turn = M.heading - lastHeading; lastHeading = M.heading;
      v.copy(camera.position).sub(controls.target);
      if (turn && !dragging) v.applyAxisAngle(axisY, turn * 0.85);
      if (fly) {
        fly.t = Math.min(1, fly.t + real / 1.1); const e = fly.t * fly.t * (3 - 2 * fly.t), p = placed(focus), to = p.pos.sub(p.at), l = lerp(fly.from.length(), to.length(), e);
        v.copy(fly.from).normalize().lerp(to.normalize(), e).setLength(l); controls.target.copy(at).addScaledVector(fly.aim, 1 - e); if (fly.t >= 1) fly = null;
      } else if (focus === 'head') controls.target.lerp(at, 1 - Math.exp(-7 * real)).add(v2.set(Math.cos(M.heading) * M.speed * dt, 0, -Math.sin(M.heading) * M.speed * dt).multiplyScalar(Math.exp(-7 * real)));
      else controls.target.copy(at);
      camera.position.copy(controls.target).add(v); controls.update();
      if (camera.position.y < 0.12) camera.position.y = 0.12;
      camera.updateMatrixWorld();

      noteT = Math.max(0, noteT - real);
      const s = noteT > 0 ? note : M.action === 'rear' ? 'Rearing' : M.grazing || M.graze > 0.5 ? 'Grazing' : M.gait === 'stand' ? (M.idle.rest ? 'Resting a hind leg' : 'Standing') : `${LABEL[M.gait]}, ${(M.speed * 3.6).toFixed(0)} km/h`;
      if (s !== statusText) $('status').textContent = statusText = s;
      drawChart(dt);
      renderer.render(scene, camera);
    }

    for (const n of ['pointerdown', 'keydown']) addEventListener(n, () => setTimeout(() => document.body.classList.add('used'), 5000), { once: true });

    // ------------------------------------------------------------------ begin
    $('coats').insertAdjacentHTML('beforeend', Object.entries(E.COATS).map(([k, c]) => `<label title="${c.name}"><input type="radio" name="coat" id="coat-${k}" value="${k}"><span style="--a:${c.body};--b:${c.hair}"></span><b>${c.name}</b></label>`).join(''));
    $('marks').insertAdjacentHTML('beforeend', Object.entries(E.MARKINGS).map(([k, c]) => `<label><input type="radio" name="marks" id="marks-${k}" value="${k}"><span>${c.name}</span></label>`).join(''));
    $('sexes').insertAdjacentHTML('beforeend', Object.entries(E.SEXES).map(([k, c]) => `<label><input type="radio" name="sex" id="sex-${k}" value="${k}"><span>${c.name}</span></label>`).join(''));
    await sexed(); dress(); light(true); setDetail(); addEventListener('resize', () => { resize(); if (!own) view(focus, true); });
    M.update(1 / 60); hair.update(1 / 60, M, world.wind); view('horse', true); lastHeading = M.heading; lookAt.set(6, 1.7, 1); sync();
    bar.style.width = '100%';
    await renderer.compileAsync(scene, camera).catch(() => {});
    frame(1 / 60, 1 / 60);
    document.body.classList.add('ready'); $('loading').hidden = true;
    canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); $('loading').hidden = false; $('loadtext').textContent = 'The graphics context was lost. Reload the page to bring the horse back.'; });
    E.app = { THREE, M, hair, world, coat, camera, controls, renderer, scene, state, rig, view, go, act, frame, pick, light, dress, sexed, resize, pacer, setLevel(i) { pacer.step = i; setDetail(); } };
    if (!E.paused) requestAnimationFrame(t => { prev = t; tick(t); });
  };
})();
