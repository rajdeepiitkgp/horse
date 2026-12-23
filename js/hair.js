/*
 * hair.js: mane, forelock and tail.
 *
 * A few dozen guide hairs are simulated on the CPU (gravity, drag, collisions with the
 * horse's own surface). Thousands of strands are drawn on the GPU, each interpolating
 * between two neighbouring guides and gathering into locks towards its tip.
 */
(function () {
  'use strict';
  const E = window.Equus, { clamp, lerp, smooth } = E.math;
  const COLS = 24;                    // samples per guide in the texture, plus two for its frame

  const NODE = /* glsl */`
    attribute vec4 aG; attribute vec4 aR; attribute vec2 aC;   // guides a,b, blend, length | seed, layer, across, wave | lock
    uniform sampler2D tGuide; uniform float uVol, uRoot, uWidth, uPixel, uWave, uCurtain, uThick;
    vec3 fetch(float g, float x){ float i = clamp(floor(x), 0., ${COLS - 2}.); return mix(texelFetch(tGuide, ivec2(int(i), int(g)), 0).xyz, texelFetch(tGuide, ivec2(int(i)+1, int(g)), 0).xyz, x - i); }
    vec3 across(){ return normalize(mix(texelFetch(tGuide, ivec2(${COLS}, int(aG.x)), 0).xyz, texelFetch(tGuide, ivec2(${COLS}, int(aG.y)), 0).xyz, aG.z)); }
    vec3 outward(){ return normalize(mix(texelFetch(tGuide, ivec2(${COLS + 1}, int(aG.x)), 0).xyz, texelFetch(tGuide, ivec2(${COLS + 1}, int(aG.y)), 0).xyz, aG.z)); }
    // Mane and forelock hang as a curtain: side runs along the roots, and outwards turns with the hair.
    vec3 facing(float t, vec3 sx){
      vec3 o = outward(); if (uCurtain < .5) return o;
      float x = t * aG.w * ${COLS - 1}.; vec3 T = fetch(aG.x, min(x + 1., ${COLS - 1}.)) - fetch(aG.x, max(x - 1., 0.));
      return normalize(cross(T / (length(T) + 1e-6), sx) + o * .30);
    }
    vec3 strand(float t, vec3 sx, vec3 ox){
      float x = t * aG.w * ${COLS - 1}., g = smoothstep(.05, .95, t);
      // Some locks hold together to the tip, some fall apart, and a few hairs join none.
      float w = mix(aG.z, aC.x, (.40 + .40 * fract(aC.y * 5.3)) * (1. - .8 * step(.84, aR.w)) * g);
      vec3 p = mix(fetch(aG.x, x), fetch(aG.y, x), w);
      float ph = aR.x * 40., lk = aC.y * 40.;
      p += (uCurtain > .5 ? normalize(cross(sx, outward())) : sx) * aR.z * uRoot * (1. - .55 * g);
      p += ox * aR.y * uVol * smoothstep(.03, .50, t) * (1. - .45 * g);
      p += (sx * sin(t * 7. + lk) + ox * .5 * sin(t * 9. + lk * 1.7)) * uWave * g;
      p += (sx * sin(t * 13. + ph) + ox * sin(t * 11. + ph * 1.3)) * uWave * .30 * g * (.4 + aR.w);
      return p;
    }`;

  E.createHair = function (THREE, rig, quality) {
    const HI = quality !== 'low', guides = [];
    const S = { i: [0, 0, 0, 0], w: [0, 0, 0, 0] };
    const norm = v => { const l = Math.hypot(...v) || 1; return v.map(c => c / l); };
    function guide(kind, root, dir, side, out, length, n, stiff, along) {
      if (kind === 'tail') E.dockWeights(along, S); else E.weightsAt(...root, S);
      const g = { kind, root, dir: norm(dir), side: norm(side), out: norm(out), length, n, seg: length / (n - 1), stiff, bi: [...S.i], bw: [...S.w], p: new Float64Array(n * 3), q: new Float64Array(n * 3), m: new THREE.Matrix4(), inv: new THREE.Matrix4(), from: new Float64Array(6), to: new Float64Array(6), id: guides.length };
      guides.push(g); return g;
    }

    // Mane: along the crest from the withers to between the ears, falling to the right.
    const topAt = E.topAt, maneN = 42, mane = [], line = [[0.41, topAt(0.41)]];
    for (let x = 0.42; x < 1.211; x += 0.01) line.push([x, topAt(x)]);
    const arc = [0]; for (let i = 1; i < line.length; i++) arc.push(arc[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
    for (let i = 0, j = 0; i < maneN; i++) {
      const u = i / (maneN - 1), s = u * arc[arc.length - 1]; while (j < line.length - 2 && arc[j + 1] < s) j++;
      const f = (s - arc[j]) / (arc[j + 1] - arc[j]), c = [0, 1].map(k => lerp(line[j][k], line[j + 1][k], f)), a = Math.max(0, j - 3), b = Math.min(line.length - 1, j + 4);
      const tx = norm([line[b][0] - line[a][0], line[b][1] - line[a][1], 0]), up = [-tx[1], tx[0], 0], poll = smooth(0.90, 1, u);
      const len = lerp(0.10, 0.39, smooth(0, 0.32, u)) * lerp(1, 0.86, smooth(0.75, 1, u)) * (1 - 0.30 * poll) * (0.92 + 0.22 * (Math.sin(i * 2.4) * 0.5 + Math.sin(i * 0.9 + 2) * 0.5));
      mane.push(guide('mane', [c[0] - up[0] * 0.008, c[1] - up[1] * 0.008, 0.003], [up[0] * 0.52 - tx[0] * 0.12, up[1] * 0.52 - tx[1] * 0.12, 0.85], tx, up, len, 9, 0.035));
    }
    // Forelock: a patch from the poll forward between the ears, falling down the forehead.
    const fore = [], foreRows = 4, foreCols = 5;
    for (let r = 0; r < foreRows; r++) for (let a = 0; a < foreCols; a++) {
      const v = r / (foreRows - 1), z = (a / (foreCols - 1) - 0.5) * lerp(0.044, 0.036, v), x = lerp(1.190, 1.256, v), y = topAt(x), t = norm([0.02, topAt(x + 0.01) - topAt(x - 0.01), 0]);
      fore.push(guide('fore', [x + t[1] * 0.007, y - t[0] * 0.007, z], [t[0] * 0.85 - t[1] * 0.45, t[1] * 0.85 + t[0] * 0.45, z * 5], [0, 0, -1], [-t[1], t[0], 0], lerp(0.36, 0.27, v) - Math.abs(z) * 1.5, 9, 0.045));
    }
    // Tail: rings of hair down the dock, most of it from the top and sides.
    const tail = [], rings = 7, around = 5, path = E.DOCK_PATH;
    for (let r = 0; r < rings; r++) for (let a = 0; a < around; a++) {
      const side = Math.abs(a / (around - 1) - 0.5) * 2, u = lerp(0.12 + 0.55 * side * side, 4.67, r / (rings - 1));   // the hairline runs higher along the top
      const i = Math.min(path.length - 2, Math.floor(u)), f = u - i, c = [0, 1, 2].map(k => lerp(path[i][k], path[i + 1][k], f));
      const d = norm([path[i + 1][0] - path[i][0], path[i + 1][1] - path[i][1], 0]), nx = d[1], ny = -d[0], th = (a / (around - 1) - 0.5) * 2 * 1.95;
      const o = [nx * Math.cos(th), ny * Math.cos(th), Math.sin(th)];   // outwards from the dock; th = 0 is its back
      const endY = lerp(0.42, 0.56, Math.abs(th) / 1.95);
      tail.push(guide('tail', [c[0] + o[0] * c[2] * 0.85, c[1] + o[1] * c[2] * 0.85, o[2] * c[2] * 0.85], [d[0] + o[0] * 0.22, d[1] + o[1] * 0.22, o[2] * 0.22], [0, 0, 1], o, clamp(c[1] - endY, 0.5, 1.12), 14, 0.06, u));
    }

    // ------------------------------------------------------------- the strands
    const texW = COLS + 2, data = new Float32Array(texW * guides.length * 4);
    const tex = new THREE.DataTexture(data, texW, guides.length, THREE.RGBAFormat, THREE.FloatType);
    tex.minFilter = tex.magFilter = THREE.NearestFilter; tex.generateMipmaps = false;
    const shared = {
      tGuide: { value: tex }, uPixel: { value: 0.001 }, uThick: { value: 1 }, uRootC: { value: new THREE.Color() }, uTipC: { value: new THREE.Color() },
      uSky: { value: new THREE.Color(0.5, 0.6, 0.8) }, uGround: { value: new THREE.Color(0.2, 0.2, 0.1) }, uGloss: { value: 1 }
    };
    let seed = 11; const R = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

    function strands(pairs, count, segs, o) {
      const g = new THREE.InstancedBufferGeometry(), pos = [], idx = [];
      for (let i = 0; i <= segs; i++) { const t = Math.pow(i / segs, o.bend || 1); pos.push(-1, t, 0, 1, t, 0); }   // more joints near the root, where the hair turns over the crest
      for (let i = 0; i < segs; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
      const G = new Float32Array(count * 4), Q = new Float32Array(count * 4), C = new Float32Array(count * 2);
      for (let i = 0; i < count; i++) {
        const [a, b] = pairs[Math.min(pairs.length - 1, Math.floor(R() * pairs.length))], w = R(), locks = o.locks, lk = (Math.floor(w * locks) + 0.5) / locks;
        const r = R(), hash = (Math.sin((a.id * 7.13 + b.id * 3.71 + Math.floor(w * locks)) * 12.9898) * 43758.5453 % 1 + 1) % 1, vary = o.vary || 0;
        const len = (o.min + (1 - o.min) * Math.pow(r, 0.55)) * (1 - vary * hash);
        G.set([a.id, b.id, w, len], i * 4); Q.set([R(), Math.pow(R(), 0.8), (R() - 0.5) * 2, R()], i * 4);
        C.set([lk + (R() - 0.5) * 0.10 + (hash * 7.7 % 1 - 0.5) * vary * 2, hash], i * 2);
      }
      g.setAttribute('aG', new THREE.InstancedBufferAttribute(G, 4)); g.setAttribute('aR', new THREE.InstancedBufferAttribute(Q, 4)); g.setAttribute('aC', new THREE.InstancedBufferAttribute(C, 2));
      g.instanceCount = count;
      const own = { uVol: { value: o.vol }, uRoot: { value: o.root }, uWidth: { value: o.width }, uWave: { value: o.wave }, uCurtain: { value: o.curtain ? 1 : 0 } };
      const mat = new THREE.ShaderMaterial({
        lights: true, fog: true, side: THREE.DoubleSide,
        uniforms: Object.assign(THREE.UniformsUtils.merge([THREE.UniformsLib.lights, THREE.UniformsLib.fog]), shared, own),
        vertexShader: `
          #include <common>
          #include <fog_pars_vertex>
          #include <shadowmap_pars_vertex>
          ${NODE}
          varying vec3 vT, vV, vO; varying float vK, vSeed, vLayer;
          void main() {
            float t = position.y; vec3 sx = across(), ox = facing(t, sx);
            vec3 p = strand(t, sx, ox), q = strand(min(1., t + .03), sx, ox) - strand(max(0., t - .03), sx, ox);
            vec4 worldPosition = modelMatrix * vec4(p, 1.), mv = viewMatrix * worldPosition;
            vec3 T = normalize((viewMatrix * modelMatrix * vec4(q, 0.)).xyz), V = normalize(-mv.xyz);
            float w = max(uWidth, uPixel * -mv.z * .62) * uThick * (1. - .82 * smoothstep(.55, 1., t)) * (.75 + .5 * aR.x);
            mv.xyz += normalize(cross(T, V)) * position.x * w;
            vT = T; vV = V; vO = normalize((viewMatrix * modelMatrix * vec4(ox, 0.)).xyz); vK = t; vSeed = aR.x; vLayer = aR.y;
            gl_Position = projectionMatrix * mv;
            #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
              vDirectionalShadowCoord[0] = directionalShadowMatrix[0] * worldPosition;
            #endif
            vec4 mvPosition = mv;
            #include <fog_vertex>
          }`,
        fragmentShader: `
          #include <common>
          #include <packing>
          #include <fog_pars_fragment>
          #include <bsdfs>
          #include <lights_pars_begin>
          #include <shadowmap_pars_fragment>
          uniform vec3 uRootC, uTipC, uSky, uGround; uniform float uGloss;
          varying vec3 vT, vV, vO; varying float vK, vSeed, vLayer;
          float lobe(vec3 T, vec3 Hv, float e, float s){ float th = dot(normalize(T + vO * s), Hv); return pow(max(0., 1. - th * th), e * .5); }
          void main() {
            vec3 T = normalize(vT), V = normalize(vV);
            vec3 base = mix(uRootC, uTipC, smoothstep(.15, 1., vK) * (.35 + .65 * vSeed)); base *= .72 + .56 * fract(vSeed * 17.3);
            float depth = mix(.30, 1., smoothstep(0., .75, vLayer)) * mix(.60, 1., smoothstep(0., .22, vK));
            vec3 up = normalize((viewMatrix * vec4(0., 1., 0., 0.)).xyz);
            vec3 N = normalize(vO - T * dot(vO, T) * .8);
            vec3 col = base * mix(uGround, uSky, dot(N, up) * .5 + .5) * depth;
            col += mix(vec3(dot(uSky, vec3(.3, .5, .2))), uSky, .35) * (.017 + .048 * pow(1. - abs(dot(N, V)), 3.)) * (.25 + 1.5 * fract(vSeed * 31.7)) * (.55 + .45 * dot(N, up)) * depth * uGloss;   // the sky's sheen, strand by strand
            #if NUM_DIR_LIGHTS > 0
              vec3 L = directionalLights[0].direction, Hv = normalize(L + V), I = directionalLights[0].color;
              float sh = 1.;
              #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
                sh = getShadow(directionalShadowMap[0], directionalLightShadows[0].shadowMapSize, directionalLightShadows[0].shadowIntensity, directionalLightShadows[0].shadowBias, directionalLightShadows[0].shadowRadius, vDirectionalShadowCoord[0]);
              #endif
              float tl = dot(T, L), sinTL = sqrt(max(0., 1. - tl * tl)), wrap = clamp(dot(N, L) * .6 + .4, 0., 1.);
              vec3 tint = min(base * 5. + .08, vec3(1.));
              float s1 = lobe(T, Hv, 90., -.10 + (vSeed - .5) * .16), s2 = lobe(T, Hv, 22., .14 + (vSeed - .5) * .2);
              float back = pow(max(0., dot(-V, L)), 5.) * (1. - vLayer * .3);
              col += I * sh * depth * (base * sinTL * wrap * RECIPROCAL_PI * 1.15 + (vec3(.020) * s1 + tint * .020 * s2) * wrap * uGloss + base * back * .55);
            #endif
            gl_FragColor = vec4(col, 1.);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
            #include <fog_fragment>
          }`
      });
      const depth = new THREE.ShaderMaterial({
        side: THREE.DoubleSide, uniforms: Object.assign({}, shared, own, HI ? {} : { uThick: { value: 1.7 } }),
        vertexShader: `#include <common>\n${NODE}
          varying vec2 vZW; void main(){ vec3 sx = across(), ox = facing(position.y, sx), p = strand(position.y, sx, ox), q = strand(min(1., position.y + .03), sx, ox) - p;
          vec4 mv = viewMatrix * modelMatrix * vec4(p, 1.); vec3 T = normalize((viewMatrix * modelMatrix * vec4(q + 1e-5, 0.)).xyz);
          mv.xyz += normalize(cross(T, vec3(0., 0., 1.))) * position.x * max(uWidth, .0022) * uThick * (1. - .7 * position.y); gl_Position = projectionMatrix * mv; vZW = gl_Position.zw; }`,
        fragmentShader: '#include <common>\n#include <packing>\nvarying vec2 vZW; void main(){ gl_FragColor = packDepthToRGBA(vZW.x / vZW.y * .5 + .5); }'
      });
      const m = new THREE.Mesh(g, mat); m.frustumCulled = false; m.castShadow = true; m.receiveShadow = true; m.customDepthMaterial = depth;
      m.userData.full = count;
      if (!HI) {                                       // on a phone two strands in five, drawn thicker, cast the shadow
        m.onBeforeShadow = () => { m.userData.shown = g.instanceCount; g.instanceCount = Math.min(g.instanceCount, Math.round(count * 0.4)); };
        m.onAfterShadow = () => { g.instanceCount = m.userData.shown; };
      }
      return m;
    }

    const pairs = l => l.slice(1).map((g, i) => [l[i], g]);
    const mesh = (l, rows, cols) => {                                        // neighbours along and across a patch of guides
      const out = []; l.forEach((g, i) => { if (i % cols + 1 < cols) out.push([g, l[i + 1]]); if (i + cols < rows * cols) out.push([g, l[i + cols]]); }); return out;
    };
    const group = new THREE.Group(), q = HI ? 1 : 0.55, joints = n => HI ? n : Math.round(n * 0.74);
    const maneMesh = strands(pairs(mane), Math.round(9400 * q), joints(18), { vol: 0.018, root: 0.021, width: 0.00054, wave: 0.0062, locks: 3, min: 0.44, vary: 0.26, curtain: true, bend: 1.8 });
    const foreMesh = strands(mesh(fore, foreRows, foreCols), Math.round(2700 * q), joints(15), { vol: 0.012, root: 0.007, width: 0.00052, wave: 0.0055, locks: 2, min: 0.42, vary: 0.22, curtain: true, bend: 1.5 });
    const tailMesh = strands(mesh(tail, rings, around), Math.round(5200 * q), joints(20), { vol: 0.026, root: 0.012, width: 0.00085, wave: 0.0140, locks: 2, min: 0.55 });
    group.add(maneMesh, foreMesh, tailMesh);

    // -------------------------------------------------------------- simulation
    const mat = new THREE.Matrix4(), v = new THREE.Vector3(), e = mat.elements;
    const skin = (g, out) => {
      const B = rig.skeleton.boneMatrices; e.fill(0);
      for (let k = 0; k < 4; k++) if (g.bw[k] > 0) for (let c = 0; c < 16; c++) e[c] += B[g.bi[k] * 16 + c] * g.bw[k];
      out.copy(mat);
    };
    const femur = ['femurR', 'femurL'].map(n => E.BONE[n]), fInv = [new THREE.Matrix4(), new THREE.Matrix4()], fMat = [new THREE.Matrix4(), new THREE.Matrix4()];
    const hinv = new THREE.Matrix4(), hm = new THREE.Matrix4(), pinv = new THREE.Matrix4(), pm = new THREE.Matrix4();   // head and pelvis
    // Pushes p (relative to the horse) out of a loft given in some bone's bind space, above height floor.
    function collide(p, q, k, inv, fwd, ox, oz, dist, gap, mirror, floor = -9) {
      v.set(p[k] + ox, p[k + 1], p[k + 2] + oz).applyMatrix4(inv);
      const s = mirror ? -1 : 1, x = v.x, y = v.y, z = v.z * s; if (y < floor) return; const d = dist(x, y, z);
      if (d >= gap || d < -0.16) return;
      const h = 0.004, gx = dist(x + h, y, z) - d, gy = dist(x, y + h, z) - d, gz = dist(x, y, z + h) - d, l = Math.hypot(gx, gy, gz) || 1, m = Math.min(gap - d, 0.05) / l;
      v.set(x + gx * m, y + gy * m, (z + gz * m) * s).applyMatrix4(fwd);
      // Move the remembered position too: being pushed out of the body must not become speed.
      const px = v.x - ox, py = v.y, pz = v.z - oz;
      q[k] += px - p[k]; q[k + 1] += py - p[k + 1]; q[k + 2] += pz - p[k + 2]; p[k] = px; p[k + 1] = py; p[k + 2] = pz;
    }
    // The ears hold the forelock between them, and it stays in front of the poll.
    function betweenEars(p, q, k, ox, oz) {
      v.set(p[k] + ox, p[k + 1], p[k + 2] + oz).applyMatrix4(hinv);
      const [s, f] = E.toHead(v.x, v.y), wide = lerp(0.024, 0.054, smooth(0.045, 0.20, s)), z = clamp(v.z, -wide, wide), ds = Math.max(0, 0.012 - s) * 0.5;
      if (z === v.z && !ds) return;
      v.x += E.HEAD.ax * ds; v.y += E.HEAD.ay * ds; v.z = z; v.applyMatrix4(hm);
      const x = v.x - ox, y = v.y, w = v.z - oz; q[k] += x - p[k]; q[k + 1] += y - p[k + 1]; q[k + 2] += w - p[k + 2]; p[k] = x; p[k + 1] = y; p[k + 2] = w;
    }
    // The dock as a chain of round segments the tail hair lies on.
    const dockBone = [1, 2, 3, 4, 5, 5, 5].map(i => E.BONE['tail' + i]), dockAt = path.map(c => [0, 0, 0, c[2] + 0.002]);
    function offDock(p, q, k) {
      let bx = 0, by = 0, bz = 0, deep = 0;
      for (let j = 0; j + 1 < dockAt.length; j++) {
        const A = dockAt[j], B = dockAt[j + 1], ux = B[0] - A[0], uy = B[1] - A[1], uz = B[2] - A[2];
        const t = clamp(((p[k] - A[0]) * ux + (p[k + 1] - A[1]) * uy + (p[k + 2] - A[2]) * uz) / (ux * ux + uy * uy + uz * uz), 0, 1);
        const x = p[k] - A[0] - ux * t, y = p[k + 1] - A[1] - uy * t, z = p[k + 2] - A[2] - uz * t, l = Math.sqrt(x * x + y * y + z * z) || 1e-6, d = A[3] + (B[3] - A[3]) * t - l;
        if (d > deep) { deep = d; bx = x / l * d; by = y / l * d; bz = z / l * d; }
      }
      if (deep > 0) { p[k] += bx; p[k + 1] += by; p[k + 2] += bz; q[k] += bx; q[k + 1] += by; q[k + 2] += bz; }
    }
    const nz = (t, a) => Math.sin(t * 1.3 + a) * 0.5 + Math.sin(t * 2.9 + a * 2.3) * 0.3 + Math.sin(t * 6.1 + a * 1.1) * 0.2;
    let time = 0, lastH = 1 / 90, started = false;

    // One step of h seconds; to: how far through this frame's movement the roots have come.
    function step(h, M, wind, ox, oz, to, last) {
      const vx = Math.cos(M.heading) * M.speed, vz = -Math.sin(M.heading) * M.speed;
      // A tail at speed moves with the air more than with the body's bounce.
      const fast = smooth(2.5, 12, M.speed), tailDrag = lerp(1.7, 3.0, fast), tailWind = lerp(0.8, 0.6, fast);
      const throwX = (M.flick || 0) * Math.sin(M.heading) * 14 * h * h, throwZ = (M.flick || 0) * Math.cos(M.heading) * 14 * h * h;
      const ratio = h / lastH, per = h * 90; lastH = h;                      // steps vary in length with the frame rate
      for (const g of guides) {
        const { p, q, n, seg } = g, tl = g.kind === 'tail', drag = tl ? tailDrag : 2.1, fl = g.kind === 'fore', blow = tl ? tailWind : fl ? 0.30 : 0.5;   // the neck and brow shelter their hair
        const gust = 0.75 + 0.5 * nz(time * 0.7, g.id * 0.21), wx = wind.x * gust - vx * blow + 0.25 * nz(time * 2.1, g.id * 0.4), wz = wind.z * gust - vz * blow + 0.25 * nz(time * 1.9, g.id * 0.5 + 3);
        const wy = (tl ? 0.03 : fl ? 0.05 : 0.12) * M.speed * (0.6 + 0.4 * nz(time * 3.3, g.id * 0.35));
        const damp = Math.exp(-2.2 * h) * ratio;
        for (let i = 1; i < n; i++) {
          const k = i * 3, f = i / (n - 1), dx = (p[k] - q[k]) * damp, dy = (p[k + 1] - q[k + 1]) * damp, dz = (p[k + 2] - q[k + 2]) * damp, c = drag * (0.35 + 0.65 * f) * h * h;
          q[k] = p[k]; q[k + 1] = p[k + 1]; q[k + 2] = p[k + 2];
          p[k] += dx + (wx - dx / h) * c; p[k + 1] += dy + (wy - dy / h) * c - 9.8 * h * h; p[k + 2] += dz + (wz - dz / h) * c;
          if (tl) { p[k] += throwX * f; p[k + 2] += throwZ * f; }
        }
        // Root and the direction it grows in.
        const a = g.from, b = g.to, at = c => a[c] + (b[c] - a[c]) * to;
        p[0] = at(0); p[1] = at(1); p[2] = at(2);
        for (let c = 0; c < 3; c++) p[3 + c] += (p[c] + at(3 + c) * seg - p[3 + c]) * 0.8;
        if (tl) for (let i = 2; i < 5; i++) {                                // tail hair lies along the dock before it falls away
          const k = i * 3, s = [0.30, 0.14, 0.05][i - 2]; for (let c = 0; c < 3; c++) p[k + c] += (p[k - 3 + c] + at(3 + c) * seg - p[k + c]) * s;
        }
        for (let i = 2; i < n; i++) {                                       // resistance to bending, fading along the hair
          const k = i * 3, s = (g.stiff * Math.pow(1 - i / n, 2) + (tl ? 0.010 : 0.004)) * per;
          for (let c = 0; c < 3; c++) p[k + c] += (2 * p[k - 3 + c] - p[k - 6 + c] - p[k + c]) * s;
        }
        // Keep every segment its length: a few even-handed passes, then one exact pass from the root.
        // That last pass moves only the lower end, so it hands the pull back to the upper end as
        // momentum; without this the hair cracks like a whip (Mueller et al. 2012).
        for (let it = 0; it < 4; it++) for (let i = 1; i < n; i++) {
          const k = i * 3, dx = p[k] - p[k - 3], dy = p[k + 1] - p[k - 2], dz = p[k + 2] - p[k - 1], l = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6, c = (l - seg) / l, up = i === 1 || it === 3 ? 0 : 0.5, lo = 1 - up;
          p[k] -= dx * c * lo; p[k + 1] -= dy * c * lo; p[k + 2] -= dz * c * lo;
          if (up) { p[k - 3] += dx * c * up; p[k - 2] += dy * c * up; p[k - 1] += dz * c * up; }
          else if (i > 1) { q[k - 3] -= dx * c * 0.92; q[k - 2] -= dy * c * 0.92; q[k - 1] -= dz * c * 0.92; }
        }
        if (last) {
          for (let i = 2; i < n; i++) {
            const k = i * 3;
            if (g.kind === 'mane') {
              // Trained to lie on the right: hair that strays over the crest is brought back.
              const m = g.m.elements, lat = (p[k] - p[0]) * m[8] + (p[k + 1] - p[1]) * m[9] + (p[k + 2] - p[2]) * m[10], b = Math.max(0, 0.035 - lat) * 0.2;
              for (let c = 0; c < 3; c++) { p[k + c] += m[8 + c] * b; q[k + c] += m[8 + c] * b; }
              const near = g.id > maneN - 12;                                // by the ears the cheek and ear muscles stand out further
              collide(p, q, k, g.inv, g.m, ox, oz, E.trunkDist, near ? 0.013 : 0.006); if (near) collide(p, q, k, hinv, hm, ox, oz, E.headDist, 0.017); }
            else if (g.kind === 'fore') { collide(p, q, k, hinv, hm, ox, oz, E.headDist, 0.007); betweenEars(p, q, k, ox, oz); }
            else {
              if (i < 8) offDock(p, q, k);
              if (i < 9) collide(p, q, k, pinv, pm, ox, oz, E.trunkDist, 0.018);
              const s = (p[k] * Math.sin(M.heading) + p[k + 2] * Math.cos(M.heading)) >= 0 ? 0 : 1;
              collide(p, q, k, fInv[s], fMat[s], ox, oz, E.hindDist, 0.018, s === 1, 0.88);   // the thigh only: below it the leg bends
            }
            if (p[k + 1] < 0.03) { p[k + 1] = 0.03; q[k + 1] = Math.max(q[k + 1], 0.03); }
          }
        }
      }
      gather(per);
      // Neighbouring mane guides hang together as a curtain.
      for (let a = 1; a < maneN; a++) {
        const A = guides[a - 1], B = guides[a], ka = B.length / A.length;
        for (let i = 3; i < 9; i++) for (let c = 0; c < 3; c++) {
          const k = i * 3 + c, da = A.p[k] - A.p[c], db = B.p[k] - B.p[c], mid = (da * ka - db) * 0.10 * per;
          B.p[k] += mid; A.p[k] -= mid / ka;
        }
      }
    }

    // Tail hairs cling together into a plume, more so towards the tips.
    function gather(per) {
      for (let i = 3; i < 14; i++) {
        let x = 0, y = 0, z = 0; for (const g of tail) { x += g.p[i * 3]; y += g.p[i * 3 + 1]; z += g.p[i * 3 + 2]; }
        x /= tail.length; y /= tail.length; z /= tail.length; const s = 0.0045 * per * i / 13;
        for (const { p, q } of tail) { const k = i * 3, dx = (x - p[k]) * s, dy = (y - p[k + 1]) * s, dz = (z - p[k + 2]) * s; p[k] += dx; p[k + 1] += dy; p[k + 2] += dz; q[k] += dx * 0.5; q[k + 1] += dy * 0.5; q[k + 2] += dz * 0.5; }
      }
    }

    function upload() {
      for (const g of guides) {
        const { p, n } = g, row = g.id * texW * 4;
        for (let i = 0; i < COLS; i++) {
          const x = i / (COLS - 1) * (n - 1), j = Math.min(n - 2, Math.floor(x)), t = x - j, a = Math.max(0, j - 1) * 3, b = j * 3, c = b + 3, d = Math.min(n - 1, j + 2) * 3;
          for (let k = 0; k < 3; k++) { const A = p[a + k], B = p[b + k], C = p[c + k], D = p[d + k]; data[row + i * 4 + k] = 0.5 * (2 * B + (C - A) * t + (2 * A - 5 * B + 4 * C - D) * t * t + (3 * B - A - 3 * C + D) * t * t * t); }
        }
        const m = g.m.elements;
        [g.side, g.out].forEach((s, i) => { for (let k = 0; k < 3; k++) data[row + (COLS + i) * 4 + k] = m[k] * s[0] + m[4 + k] * s[1] + m[8 + k] * s[2]; });
      }
      tex.needsUpdate = true;
    }

    const still = { x: 0, z: 0 };
    const api = {
      // Fewer strands, each a little thicker, for devices that need it: share from 0 to 1.
      setDetail(share) { for (const m of group.children) m.geometry.instanceCount = Math.round(m.userData.full * share); shared.uThick.value = Math.pow(share, -0.6); },
      group, uniforms: shared, guides, meshes: [maneMesh, foreMesh, tailMesh],
      set(coat) { const c = E.COATS[coat]; shared.uRootC.value.set(c.hair); shared.uTipC.value.set(c.tip); shared.uGloss.value = c.gloss; },
      update(dt, M, wind = still) {
        rig.skeleton.update();
        for (const g of guides) {
          skin(g, g.m); g.inv.copy(g.m).invert();
          const m = g.m.elements, r = g.root, d = g.dir, t = g.from; g.from = g.to; g.to = t;
          for (let c = 0; c < 3; c++) { t[c] = m[c] * r[0] + m[4 + c] * r[1] + m[8 + c] * r[2] + m[12 + c]; t[3 + c] = m[c] * d[0] + m[4 + c] * d[1] + m[8 + c] * d[2]; }
          t[0] -= M.x; t[2] -= M.z;
        }
        const B = rig.skeleton.boneMatrices;
        femur.forEach((b, i) => { fMat[i].fromArray(B, b * 16); fInv[i].copy(fMat[i]).invert(); });
        hm.fromArray(B, E.BONE.head * 16); hinv.copy(hm).invert(); pm.fromArray(B, E.BONE.pelvis * 16); pinv.copy(pm).invert();
        dockAt.forEach((o, j) => { v.set(path[j][0], path[j][1], 0).applyMatrix4(mat.fromArray(B, dockBone[j] * 16)); o[0] = v.x - M.x; o[1] = v.y; o[2] = v.z - M.z; });
        if (!started) {                                                     // begin hanging from the roots
          started = true; for (const g of guides) g.from.set(g.to);
          for (const g of guides) for (let i = 0; i < g.n; i++) {
            v.set(...g.root).applyMatrix4(g.m); const s = i * g.seg, l = Math.min(s, g.kind === 'mane' ? 0.13 : 0.05);
            const d = new THREE.Vector3(...g.dir).transformDirection(g.m);
            const at = [v.x - M.x + d.x * l, v.y + d.y * l - (s - l), v.z - M.z + d.z * l];
            for (let k = 0; k < 3; k++) g.p[i * 3 + k] = g.q[i * 3 + k] = at[k];
          }
          for (let i = 0; i < 160; i++) { time += 1 / 90; step(1 / 90, M, wind, M.x, M.z, 1, true); }
        }
        const steps = Math.max(1, Math.min(4, Math.ceil(dt * 90 - 0.01))), h = Math.max(1e-4, dt / steps);
        for (let i = 1; i <= steps; i++) { time += h; step(h, M, wind, M.x, M.z, i / steps, i === steps); }
        // Which way the hair is pulling, seen from the pelvis: 0 straight back, a quarter turn straight down.
        let ax = 0, ay = 0; for (const { p } of tail) { v.set(p[21] - p[6], p[22] - p[7], p[23] - p[8]).transformDirection(pinv); ax -= v.x; ay -= v.y; }
        M.tailAim = Math.atan2(ay, ax);
        upload();
        group.position.set(M.x, 0, M.z);
      }
    };
    return api;
  };
})();
