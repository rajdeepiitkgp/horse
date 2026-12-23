/*
 * world.js: sky, hills, meadow, light and dust.
 *
 * Everything takes its colour from the height of the sun, so one time-of-day value
 * drives the sky, the key light, the reflections on the coat and the haze.
 */
(function () {
  'use strict';
  const E = window.Equus, { clamp, lerp, smooth } = E.math;

  // Palettes by solar elevation in degrees, blended in linear light.
  const KEYS = [
    { at: -2, sun: '#ff5a24', power: 0.55, zenith: '#2c3f70', horizon: '#d98b72', haze: '#a67a78', glow: '#ff7a3c', glowK: 0.55, env: 1.55, cloud: '#c98b86', shade: '#4d4a68' },
    { at: 5,  sun: '#ff9d52', power: 2.9,  zenith: '#2f62ae', horizon: '#f0b987', haze: '#b99a8c', glow: '#ffb066', glowK: 0.80, env: 1.10, cloud: '#ffd9b4', shade: '#8a7f94' },
    { at: 16, sun: '#ffcb8c', power: 4.3,  zenith: '#2465bd', horizon: '#b4cbdc', haze: '#93abb8', glow: '#ffe0b0', glowK: 0.45, env: 0.95, cloud: '#fff3e2', shade: '#a5abba' },
    { at: 60, sun: '#fff1dd', power: 5.0,  zenith: '#1453ad', horizon: '#9cc4e4', haze: '#8db2cc', glow: '#ffffff', glowK: 0.25, env: 1.00, cloud: '#ffffff', shade: '#b4c0cd' }
  ];

  const SKY = /* glsl */`
    uniform vec3 uSun, uZenith, uHorizon, uHaze, uGlow, uCloud, uShade, uSunC, uSkyLight, uFar; uniform float uGlowK, uDrift;
    float ridge(vec3 a, float k, float s){ return fbm(vec3(a.xz * k, s)) * 1.06; }
    vec3 skyColor(vec3 d, float detail) {
      float h = max(d.y, 0.), s = max(dot(d, uSun), 0.);
      vec3 c = mix(uHorizon, uZenith, 1. - exp(-h * 5.2));
      c = mix(c, uHaze, exp(-h * 18.) * .40);
      c += uGlow * uGlowK * (pow(s, 5.) * .22 + pow(s, 40.) * .35 + pow(s, 420.) * .9 * detail);
      if (d.y > .015) {
        vec2 q = d.xz / (d.y + .10) * .55 + vec2(uDrift, uDrift * .3);
        float n = fbm(vec3(q * 1.15, 2.)) + .32 * fbm(vec3(q * 4.7, 5.)) - .16, m = fbm(vec3(q * 1.15 + uSun.xz * .16, 2.));
        float cover = smoothstep(.53, .78, n) * smoothstep(.015, .16, d.y);
        vec3 cl = mix(uShade, uCloud, clamp(.62 + (n - m) * 3.2 + pow(s, 6.) * .5, 0., 1.));
        c = mix(c, cl, cover * .82);
      }
      return c;
    }
    // A row of overlapping round crowns, n to the full circle. v is height in units of the tallest.
    // Returns the outline's height, then for the crown in front: position across it, which tree, its height.
    vec4 crowns(float az, float n, float seed, float v) {
      float x = az / 6.2831853 * n, i = floor(x), near = -1.; vec4 o = vec4(0., 0., 0., 1.);
      for (float k = -1.; k <= 1.; k++) {
        float c = mod(i + k, n), r = h31(vec3(c, seed, 1.)), q = (x - i - k - .5 - (r - .5) * .5) / (.62 + .30 * h31(vec3(c, seed, 2.))), h = (.45 + .55 * r) * sqrt(max(0., 1. - q * q)), z = h31(vec3(c, seed, 3.));
        if (v < h && z > near) { near = z; o.yzw = vec3(q, r, h); }
        o.x = max(o.x, h);
      }
      return o;
    }
    // Foliage lit as rounded clumps by the same sun and sky as the horse.
    vec3 leaves(vec3 a, vec4 cr, float v, float clump) {
      vec3 n = normalize(vec3(-a.z, 0., a.x) * cr.y + vec3(0., v * 1.5 - .45, 0.) - a * .75 * sqrt(max(.04, 1. - cr.y * cr.y)) + (clump - .47) * vec3(1.6, 2.8, 1.6));
      vec3 alb = mix(vec3(.030, .055, .016), vec3(.085, .110, .030), clamp(clump * .9 + cr.z * .35 - .1, 0., 1.));
      return alb * (uSunC * clamp(dot(n, uSun) * .85 + .15, 0., 1.) * .36 + uSkyLight * (.30 + .45 * max(n.y, 0.))) * mix(.45, 1., smoothstep(0., .55, v));
    }
    vec3 landscape(vec3 d) {
      float e = d.y / max(.001, length(d.xz)), w = fwidth(e) + 1e-5;
      if (e < -.004) return uFar;
      vec3 c = skyColor(d, 1.), a = normalize(vec3(d.x, 0., d.z));
      if (e > .115) return c;                         // above the highest hill
      float s = pow(max(dot(a, normalize(vec3(uSun.x, 0., uSun.z) + 1e-4)), 0.), 6.) * uGlowK;
      vec3 haze = uHaze + uGlow * s * .22, light = uSunC * .22 + uSkyLight * .55;
      float r1 = .016 + .085 * pow(ridge(a, 2.1, 1.), 1.5), r2 = .004 + .060 * pow(ridge(a, 3.6, 7.), 1.7);
      // Two lines of hills: woods and pasture, bluer with distance.
      vec3 land1 = mix(vec3(.050, .080, .028), vec3(.170, .185, .070), smoothstep(.42, .58, fbm(vec3(a.xz * 22., e * 90.)))) * light;
      c = mix(c, mix(land1, haze, .76), smoothstep(w, -w, e - r1));
      vec3 land2 = mix(vec3(.036, .062, .020), vec3(.185, .195, .068), smoothstep(.45, .54, fbm(vec3(a.xz * 34. + 5., e * 170.)))) * light * (.8 + .5 * fbm(vec3(a.xz * 170., e * 400.)));
      c = mix(c, mix(land2, haze, .50), smoothstep(w, -w, e - r2));
      // A wooded edge to the meadow: crowns on a broken line.
      float az = atan(d.z, d.x) + 3.14159265, t = smoothstep(.30, .60, fbm(vec3(a.xz * 5., 3.)));
      float clump = fbm(vec3(a.xz * 170., e * 190.)) * .62 + fbm(vec3(a.xz * 620., e * 700.)) * .40, rough = (fbm(vec3(a.xz * 260., 3.)) - .47) * .0075 + (vnoise(vec3(a.xz * 1500., e * 900.)) - .5) * .0016;
      float a1 = .010 + .012 * t, a2 = .004 + .030 * t, a3 = .003 + .006 * t, y1 = (e - .004 - rough) / a1, y3 = (e - rough) / a3;
      vec4 k1 = crowns(az, 210., 3., y1), k3 = crowns(az, 420., 5., y3); float y2 = (e - k3.x * a3 - rough) / a2; vec4 k2 = crowns(az, 128., 8., y2);
      float back = .004 + a1 * k1.x + rough, front = a2 * k2.x + a3 * k3.x + rough;
      c = mix(c, mix(leaves(a, k1, y1 / k1.w, clump), haze, .30), smoothstep(w * 1.5, -w * 1.5, e - back));
      c = mix(c, mix(y3 < k3.x ? leaves(a, k3, y3 / k3.w * .8, clump) : leaves(a, k2, .25 + .75 * y2 / k2.w, clump), haze, .10), smoothstep(w * 1.5, -w * 1.5, e - front));
      return mix(c, uFar, smoothstep(.0012, -.0006, e));
    }`;

  // Colour of the meadow at a point, shared by the ground and the blades so they agree.
  // Its noise comes from a small texture of random values: one lookup in place of eight hashes.
  const MEADOW = /* glsl */`
    uniform vec3 uGrassA, uGrassB, uGrassC; uniform sampler2D tNoise;
    float vn(vec2 p){ vec2 i = floor(p), f = fract(p); return textureLod(tNoise, (i + f*f*(3.-2.*f) + .5) / 256., 0.).r; }
    float fn(vec2 p){ return vn(p)*.5 + vn(p*2.03+7.1)*.25 + vn(p*4.1+31.7)*.125 + vn(p*8.3+71.3)*.0625; }
    vec3 meadow(vec2 p) {
      float a = fn(p * .16 + 11.), b = fn(p * .9 + 83.), c = vn(p * 5.5 + 47.);
      vec3 g = mix(uGrassA, uGrassB, smoothstep(.28, .66, a + (b - .47) * .5));
      g = mix(g, uGrassC, smoothstep(.52, .78, b + (a - .47) * .4) * .55);
      return g * (.80 + .42 * c * (.6 + b));
    }`;

  E.createWorld = function (THREE, renderer, scene, quality) {
    const HI = quality !== 'low', C = h => new THREE.Color(h), hash = E.noise(THREE, quality);
    const U = {
      uSun: { value: new THREE.Vector3(0, 1, 0) }, uZenith: { value: C('#fff') }, uHorizon: { value: C('#fff') }, uHaze: { value: C('#fff') }, uGlow: { value: C('#fff') },
      uCloud: { value: C('#fff') }, uShade: { value: C('#fff') }, uSunC: { value: C('#fff') }, uFar: { value: C('#fff') }, uGlowK: { value: 0.4 }, uDrift: { value: 0 },
      uGrassA: { value: C('#3f5a1e') }, uGrassB: { value: C('#6c7a2e') }, uGrassC: { value: C('#9a8a4c') },
      uTime: { value: 0 }, uWind: { value: new THREE.Vector2(1, 0.4) }, uCentre: { value: new THREE.Vector2() }, uHoof: { value: [0, 1, 2, 3].map(() => new THREE.Vector4(0, 0, 0, 0)) },
      uSkyLight: { value: C('#8fb0d8') }, uGroundLight: { value: C('#5a5a30') }
    };

    let ns = 23; const noise = new THREE.DataTexture(Uint8Array.from({ length: 65536 }, () => (ns = (ns * 16807) % 2147483647) >> 12 & 255), 256, 256, THREE.RedFormat);
    noise.wrapS = noise.wrapT = THREE.RepeatWrapping; noise.minFilter = noise.magFilter = THREE.LinearFilter; noise.needsUpdate = true; U.tNoise = { value: noise }; Object.assign(U, hash.uniforms);

    // Sky dome with the far landscape painted in; it travels with the camera and is drawn last,
    // at the far plane, so that only the pixels nothing else covers are worked out.
    const dome = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 32), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, uniforms: U,
      vertexShader: 'varying vec3 vD; void main(){ vD = position; vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.); gl_Position = p.xyww; }',
      fragmentShader: `#include <common>\n${hash.glsl}\n${SKY}\nvarying vec3 vD; void main(){ gl_FragColor = vec4(landscape(normalize(vD)), 1.);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n
        gl_FragColor.rgb += (h31(vec3(gl_FragCoord.xy, 1.)) - .5) / 255.; }`
    }));
    dome.frustumCulled = false; dome.renderOrder = 4; scene.add(dome);

    // What the coat, eyes and hooves reflect: the same sky over lit grass.
    const envScene = new THREE.Scene(), envMat = new THREE.ShaderMaterial({
      side: THREE.BackSide, uniforms: Object.assign({ uLit: { value: C('#666') } }, U),
      vertexShader: 'varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: `#include <common>\n${hash.glsl}\n${SKY}\nuniform vec3 uLit; varying vec3 vD; void main(){ vec3 d = normalize(vD); vec3 c = skyColor(vec3(d.x, max(d.y, 0.), d.z), 0.);
        gl_FragColor = vec4(mix(c, uLit, smoothstep(.015, -.05, d.y)), 1.); }`
    });
    envScene.add(new THREE.Mesh(new THREE.SphereGeometry(10, 32, 24), envMat));
    const pmrem = new THREE.PMREMGenerator(renderer); let envRT = null;

    const sun = new THREE.DirectionalLight('#fff', 3);
    sun.castShadow = true; sun.shadow.mapSize.setScalar(HI ? 2048 : 1024);
    Object.assign(sun.shadow.camera, { left: -2.3, right: 2.3, top: 2.3, bottom: -2.3, near: 1, far: 26 });
    sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.014; sun.shadow.radius = 3;
    scene.add(sun, sun.target);

    scene.fog = new THREE.FogExp2('#fff', 0.0058);

    // Ground: a wide disc whose shading is fixed to the world, not to the disc.
    const groundMat = new THREE.MeshStandardMaterial({ color: '#fff', roughness: 1, envMapIntensity: 0.75 });
    groundMat.onBeforeCompile = s => {
      Object.assign(s.uniforms, { uGrassA: U.uGrassA, uGrassB: U.uGrassB, uGrassC: U.uGrassC, uCentre: U.uCentre, tNoise: U.tNoise });
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = (modelMatrix * vec4(position, 1.)).xyz;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vW;\nuniform vec2 uCentre;\n${MEADOW}`)
        .replace('#include <color_fragment>', `{ float dist = length(vW - cameraPosition), near = smoothstep(26., 5., length(vW.xz - uCentre));
          vec3 g = meadow(vW.xz); float fine = vn(vW.xz * 34.) * .6 + vn(vW.xz * 90. + 19.) * .4;
          float keep = smoothstep(34., 6., dist); g *= mix(.94, .55 + .85 * fine, keep);
          vec3 soil = vec3(.105, .080, .048) * (.6 + .8 * fine);
          diffuseColor.rgb = mix(g * mix(.92, .74, keep), mix(g * .66, soil, .16), near); }`);
    };
    const ground = new THREE.Mesh(new THREE.CircleGeometry(600, 96).rotateX(-Math.PI / 2), groundMat);
    ground.receiveShadow = true; scene.add(ground);

    // Grass: tufts scattered in a tile that wraps around the horse.
    let seed = 5; const R = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    function tufts(count, tile, blades, h, wide) {
      const g = new THREE.InstancedBufferGeometry(), P = [], B = [], W = [], I = [];
      for (let b = 0; b < blades; b++) {
        const a = R() * 6.283, r = Math.sqrt(R()) * 0.045 * wide, face = R() * 6.283, tall = 0.55 + R() * 0.55, bow = 0.25 + R() * 0.65, o = P.length / 3;
        for (let k = 0; k <= 3; k++) { const t = k / 3; for (const side of k < 3 ? [-1, 1] : [0]) { P.push(side, t, 0); B.push(a, r, face, tall); W.push(bow); } }
        I.push(o, o + 1, o + 2, o + 1, o + 3, o + 2, o + 2, o + 3, o + 4, o + 3, o + 5, o + 4, o + 4, o + 5, o + 6);
      }
      g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('aB', new THREE.Float32BufferAttribute(B, 4)); g.setAttribute('aBow', new THREE.Float32BufferAttribute(W, 1)); g.setIndex(I);
      const T = new Float32Array(count * 4); for (let i = 0; i < count; i++) T.set([R() * tile, R() * tile, R(), R()], i * 4);
      g.setAttribute('aT', new THREE.InstancedBufferAttribute(T, 4)); g.instanceCount = count;
      const mat = new THREE.ShaderMaterial({
        lights: true, fog: true, side: THREE.DoubleSide,
        uniforms: Object.assign(THREE.UniformsUtils.merge([THREE.UniformsLib.lights, THREE.UniformsLib.fog]), U, { uTile: { value: tile }, uH: { value: h }, uWide: { value: wide } }),
        vertexShader: `
          #include <common>
          #include <fog_pars_vertex>
          #include <shadowmap_pars_vertex>
          ${MEADOW}
          attribute vec4 aB, aT; attribute float aBow;   // blade: angle, offset, facing, height | tuft: position, turn, vigour
          uniform vec2 uCentre, uWind; uniform float uTime, uTile, uH, uWide; uniform vec4 uHoof[4];
          varying vec3 vC, vN; varying float vK;
          void main() {
            float t = position.y;
            vec2 base = mod(aT.xy - uCentre + uTile * .5, uTile) - uTile * .5 + uCentre;
            float turn = aT.z * 6.283, cs = cos(turn), sn = sin(turn);
            vec2 at = vec2(cos(aB.x + turn), sin(aB.x + turn)) * aB.y, p = base + at;
            float n = fn(base * .55 + 131.), edge = smoothstep(uTile * .5, uTile * .30, length(base - uCentre));
            float h = uH * aB.w * (.55 + 1.0 * n) * (.75 + .5 * aT.w) * edge;
            float fa = aB.z + turn; vec2 dir = vec2(cos(fa), sin(fa));
            vec2 lean = dir * aBow * .75;
            float gust = fn(base * .35 - uWind * uTime * .55);
            lean += uWind * (.10 + .62 * gust) * (.6 + .4 * sin(uTime * 3.1 + aT.w * 20. + p.x * 2.));
            for (int i = 0; i < 4; i++) { vec2 d = p - uHoof[i].xy; float l = length(d), f = smoothstep(.17, .03, l) * uHoof[i].w; lean += d / max(l, .01) * f * 2.2; h *= 1. - .72 * f; }
            float bend = min(length(lean), 1.6); vec2 ld = lean / max(length(lean), 1e-4);
            float ang = bend * t * .9;                                    // arc along the blade
            vec3 pos = vec3(p.x, 0., p.y) + h * vec3(ld.x * (1. - cos(ang)) / max(bend * .9, .05), sin(ang) / max(bend * .9, .05) , ld.y * (1. - cos(ang)) / max(bend * .9, .05));
            if (bend < .06) pos = vec3(p.x + ld.x * h * t * bend, h * t, p.y + ld.y * h * t * bend);
            vec2 sd = vec2(-dir.y, dir.x);
            pos.xz += sd * position.x * .0021 * uWide * (1. - t * t * .55 - t * .25);
            vN = normalize(vec3(dir.x * .55 + ld.x * .3, 1., dir.y * .55 + ld.y * .3) + vec3(sd.x, 0., sd.y) * position.x * .5);
            vec3 g = meadow(base); float dry = smoothstep(.72, .95, aT.w) * .6;
            vC = mix(g, uGrassC * 1.15, dry * t) * mix(.42, 1.45, t) * (.85 + .3 * fract(aB.x * 3.7));
            vK = t;
            vec4 worldPosition = vec4(pos, 1.), mvPosition = viewMatrix * worldPosition;
            gl_Position = projectionMatrix * mvPosition;
            #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
              vDirectionalShadowCoord[0] = directionalShadowMatrix[0] * worldPosition;
            #endif
            #include <fog_vertex>
          }`,
        fragmentShader: `
          #include <common>
          #include <packing>
          #include <fog_pars_fragment>
          #include <bsdfs>
          #include <lights_pars_begin>
          #include <shadowmap_pars_fragment>
          uniform vec3 uSkyLight, uGroundLight; varying vec3 vC, vN; varying float vK;
          void main() {
            vec3 N = normalize((viewMatrix * vec4(vN, 0.)).xyz), col = vC * mix(uGroundLight, uSkyLight, .55 + .45 * vK) * mix(.45, 1., vK);
            #if NUM_DIR_LIGHTS > 0
              vec3 L = directionalLights[0].direction; float sh = 1.;
              #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
                sh = getShadow(directionalShadowMap[0], directionalLightShadows[0].shadowMapSize, directionalLightShadows[0].shadowIntensity, directionalLightShadows[0].shadowBias, directionalLightShadows[0].shadowRadius, vDirectionalShadowCoord[0]);
              #endif
              float lit = abs(dot(N, L)) * .75 + .25;
              col += directionalLights[0].color * sh * vC * RECIPROCAL_PI * lit * mix(.35, 1.15, vK);
            #endif
            gl_FragColor = vec4(col, 1.);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
            #include <fog_fragment>
          }`
      });
      const m = new THREE.Mesh(g, mat); m.frustumCulled = false; m.receiveShadow = true; m.userData.full = count;
      scene.add(m); return m;
    }
    const grass = HI ? [tufts(23000, 11, 8, 0.066, 1.10), tufts(17000, 34, 7, 0.088, 2.5), tufts(13000, 110, 6, 0.125, 6.5)] : [tufts(8000, 9, 6, 0.070, 1.5), tufts(5500, 26, 6, 0.095, 3.2), tufts(4000, 80, 5, 0.130, 7)];

    // Dust and turf thrown up at speed.
    const DN = 140, dp = new Float32Array(DN * 3), ds = new Float32Array(DN * 2), dv = Array.from({ length: DN }, () => ({ x: 0, y: 0, z: 0, life: 0, max: 1 }));
    const dg = new THREE.BufferGeometry(); dg.setAttribute('position', new THREE.BufferAttribute(dp, 3)); dg.setAttribute('aS', new THREE.BufferAttribute(ds, 2));
    const dust = new THREE.Points(dg, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { uCol: { value: C('#8d7a58') }, uScale: { value: 600 } },
      vertexShader: 'attribute vec2 aS; varying float vA; uniform float uScale; void main(){ vA = aS.y; vec4 p = modelViewMatrix * vec4(position, 1.); gl_PointSize = aS.x * uScale / max(.1, -p.z); gl_Position = projectionMatrix * p; }',
      fragmentShader: 'uniform vec3 uCol; varying float vA; void main(){ float r = length(gl_PointCoord - .5) * 2.; float a = smoothstep(1., .1, r) * vA; if (a < .004) discard; gl_FragColor = vec4(uCol, a);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n }'
    }));
    dust.frustumCulled = false; dust.renderOrder = 5; scene.add(dust); let dn = 0;
    const kick = (x, z, M, amount) => {
      const back = -M.speed * 0.16, cx = Math.cos(M.heading), cz = -Math.sin(M.heading);
      for (let i = 0; i < Math.round(2 + amount * 6); i++) {
        const j = dn++ % DN, q = dv[j], clod = Math.random() < 0.45;
        dp.set([x + (Math.random() - 0.5) * 0.12, 0.03, z + (Math.random() - 0.5) * 0.12], j * 3);
        const s = back * (0.4 + Math.random());
        q.x = cx * s + (Math.random() - 0.5) * 0.9; q.z = cz * s + (Math.random() - 0.5) * 0.9; q.y = clod ? 1.2 + Math.random() * 1.8 * amount : 0.3 + Math.random() * 0.5;
        q.clod = clod; q.life = q.max = clod ? 0.55 : 0.8 + Math.random() * 0.6; q.size = clod ? 0.018 + Math.random() * 0.022 : 0.16 + Math.random() * 0.22;
      }
    };

    // -------------------------------------------------------------- time of day
    const wind = { x: 0.9, z: 0.55 }, api = { sun, wind, grass, dome, uniforms: U, hour: 0, kick, calm: false };
    // three.js's ACES curve, for the one colour the shaders do not map themselves.
    const mapped = (c, exposure, out) => {
      const k = exposure / 0.6, r = c.r * k, g = c.g * k, b = c.b * k, f = v => (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.4329510) + 0.238081);
      const x = f(0.59719 * r + 0.35458 * g + 0.04823 * b), y = f(0.07600 * r + 0.90834 * g + 0.01566 * b), z = f(0.02840 * r + 0.13383 * g + 0.83777 * b);
      return out.setRGB(clamp(1.60475 * x - 0.53108 * y - 0.07367 * z, 0, 1), clamp(-0.10208 * x + 1.10813 * y - 0.00605 * z, 0, 1), clamp(-0.00327 * x - 0.07276 * y + 1.07602 * z, 0, 1));
    };
    const lin = (a, b, t, out) => out.set(a).lerp(new THREE.Color(b), t);
    let envDirty = 0; const tint = new THREE.Color(), grey = new THREE.Color();
    api.setHour = (hour, now) => {
      api.hour = hour;
      const k = (hour - 6) / 14, el = 58 * Math.sin(Math.PI * clamp(k, -0.02, 1.02)), az = 1.05 + (k - 0.5) * 2.9;
      const e = el * Math.PI / 180; U.uSun.value.set(Math.cos(e) * Math.cos(az), Math.sin(e), Math.cos(e) * Math.sin(az)).normalize();
      let i = 0; while (i < KEYS.length - 2 && el > KEYS[i + 1].at) i++;
      const a = KEYS[i], b = KEYS[i + 1], t = clamp((el - a.at) / (b.at - a.at), 0, 1);
      for (const [u, n] of [['uZenith', 'zenith'], ['uHorizon', 'horizon'], ['uHaze', 'haze'], ['uGlow', 'glow'], ['uCloud', 'cloud'], ['uShade', 'shade']]) lin(a[n], b[n], t, U[u].value);
      U.uGlowK.value = lerp(a.glowK, b.glowK, t);
      lin(a.sun, b.sun, t, sun.color); sun.intensity = lerp(a.power, b.power, t);
scene.environmentIntensity = lerp(a.env, b.env, t); U.uSunC.value.copy(sun.color).multiplyScalar(sun.intensity);
      U.uSkyLight.value.copy(U.uZenith.value).lerp(U.uHorizon.value, 0.45).multiplyScalar(0.95);
      // Light bounced off the meadow: its own green, lit by sun and sky.
      const up = Math.max(0.05, U.uSun.value.y), lit = envMat.uniforms.uLit.value;
      const grass = tint.copy(U.uGrassB.value).multiply(new THREE.Color().copy(sun.color).multiplyScalar(sun.intensity * up / Math.PI).add(U.uSkyLight.value)).multiplyScalar(0.8);
      // Seen from below, a coat gathers light from soil and dry stems too, so what reaches it is less green.
      lit.copy(grass).lerp(grey.setScalar(grass.r * 0.30 + grass.g * 0.59 + grass.b * 0.11), 0.45);
      U.uGroundLight.value.copy(lit).multiplyScalar(1.1);
      // Far grass fades into this. Fog is added after tone mapping, so the fog gets the mapped colour.
      U.uFar.value.copy(grass).multiplyScalar(0.92).lerp(U.uHaze.value, 0.12);
      mapped(U.uFar.value, renderer.toneMappingExposure, scene.fog.color);
      envDirty = now ? 2 : Math.max(envDirty, 1);
      if (now) api.refresh();
    };
    let envAt = 0;
    api.refresh = () => { const rt = pmrem.fromScene(envScene, 0, 0.1, 30); scene.environment = rt.texture; if (envRT) envRT.dispose(); envRT = rt; envDirty = 0; };

    api.setDensity = f => grass.forEach(m => { m.geometry.instanceCount = Math.round(m.userData.full * f); });

    api.update = (dt, M, viewH, fov) => {
      const t = (U.uTime.value += dt); U.uDrift.value += dt * 0.0035;
      const k = api.calm ? 0.25 : 1, g = (0.75 + 0.35 * Math.sin(t * 0.31) + 0.25 * Math.sin(t * 0.83 + 1)) * k;
      wind.x = 0.95 * g; wind.z = 0.60 * g; U.uWind.value.set(0.60 * k, 0.38 * k);
      ground.position.set(M.x, 0, M.z); U.uCentre.value.set(M.x, M.z);
      M.legs.forEach((l, i) => U.uHoof.value[i].set(l.gx, l.gz, 0, l.down ? 1 : 0));
      sun.target.position.set(M.x + Math.cos(M.heading) * 0.25, 0.85 + (M.rearing || 0) * 0.35, M.z - Math.sin(M.heading) * 0.25);
      sun.position.copy(sun.target.position).addScaledVector(U.uSun.value, 13);
      dust.material.uniforms.uScale.value = viewH / (2 * Math.tan(fov * Math.PI / 360));
      let any = false;
      for (let i = 0; i < DN; i++) {
        const q = dv[i]; if (q.life <= 0) { ds[i * 2 + 1] = 0; continue; }
        any = true; q.life -= dt; const u = 1 - q.life / q.max;
        if (q.clod) q.y -= 9.8 * dt; else { q.x *= 1 - 2 * dt; q.z *= 1 - 2 * dt; q.y *= 1 - 1.5 * dt; }
        dp[i * 3] += (q.x + (q.clod ? 0 : wind.x * 0.4)) * dt; dp[i * 3 + 1] = Math.max(0.01, dp[i * 3 + 1] + q.y * dt); dp[i * 3 + 2] += (q.z + (q.clod ? 0 : wind.z * 0.4)) * dt;
        ds[i * 2] = q.size * (q.clod ? 1 : 1 + 2.2 * u); ds[i * 2 + 1] = q.clod ? 0.95 * smooth(1, 0.8, u) : 0.20 * (1 - u) * smooth(0, 0.1, u);
      }
      dust.visible = any; dg.attributes.position.needsUpdate = dg.attributes.aS.needsUpdate = true;
      const now = performance.now(); if (envDirty && now - envAt > 90) { envAt = now; api.refresh(); }
    };
    return api;
  };
})();
