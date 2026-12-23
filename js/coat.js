/*
 * coat.js: hair coat, hooves, eyes and lids.
 *
 * The coat is a physical material whose colour is painted in the horse's own bind
 * space, so markings stay put however the skin moves. A tiling strand texture laid
 * along the lie of the hair supplies the fine grain and the anisotropic sheen.
 */
(function () {
  'use strict';
  const E = window.Equus, { clamp, lerp, smooth } = E.math;

  /* body, top (back and crest), low (belly and flank), points (legs, ears, mane, tail)
     and muzzle colours. points: how far up the legs the dark runs. dapple, grey and
     patch switch on pattern layers. */
  E.COATS = {
    bay:       { name: 'Bay',         body: '#5f3a22', top: '#382216', low: '#8a6544', point: '#1a120e', hair: '#0d0a09', tip: '#2c1810', muzzle: '#1b1210', points: 1, dapple: 0.10, gloss: 1.0 },
    chestnut:  { name: 'Chestnut',    body: '#66401f', top: '#4c2d16', low: '#8a6238', point: '#5a381d', hair: '#6b4826', tip: '#9a784c', muzzle: '#573420', points: 0, dapple: 0.06, gloss: 1.0 },
    black:     { name: 'Black',       body: '#13100f', top: '#0c0a0a', low: '#1d1613', point: '#0a0909', hair: '#080707', tip: '#1a1311', muzzle: '#0d0b0b', points: 1, dapple: 0.10, gloss: 1.35 },
    grey:      { name: 'Dapple grey', body: '#6f6e6b', top: '#5b5a58', low: '#a5a39e', point: '#2f3033', hair: '#858585', tip: '#d8d6d1', muzzle: '#2a2a2d', points: 1, dapple: 1.00, gloss: 0.75 },
    palomino:  { name: 'Palomino',    body: '#9a7548', top: '#84613b', low: '#bd9d71', point: '#9c7a50', hair: '#dccaa2', tip: '#f3e8cd', muzzle: '#5a4034', points: 0, dapple: 0.16, gloss: 0.95 },
    buckskin:  { name: 'Buckskin',    body: '#8f734f', top: '#74593a', low: '#b1966f', point: '#1b130f', hair: '#0f0c0b', tip: '#2e2118', muzzle: '#241915', points: 1, dapple: 0.10, gloss: 0.9 },
    pinto:     { name: 'Pinto',       body: '#4a2f1b', top: '#321f13', low: '#6b4a2f', point: '#1a120e', hair: '#0f0b0a', tip: '#33200f', muzzle: '#21150f', points: 1, dapple: 0.0, gloss: 0.9, patch: 1 }
  };
  // Face and leg white. legs: height of white on FR, FL, HR, HL in metres.
  E.MARKINGS = {
    none:  { name: 'None',  star: 0, blaze: 0, legs: [0, 0, 0, 0] },
    star:  { name: 'Star',  star: 1, blaze: 0, legs: [0, 0, 0, 0.17] },
    blaze: { name: 'Blaze and socks', star: 1, blaze: 1, legs: [0, 0.20, 0.31, 0.29] }
  };

  // A tile of short overlapping hairs: rg = slope across and along the hair, b = height.
  function hairTexture(THREE, size) {
    const h = new Float32Array(size * size), tint = new Float32Array(size * size).fill(0.5);
    let s = 7; const R = () => (s = (s * 16807) % 2147483647) / 2147483647;
    const n = Math.round(size * size / 26);
    for (let i = 0; i < n; i++) {
      const x0 = R() * size, y0 = R() * size, len = size * (0.09 + R() * 0.12), a = (R() - 0.5) * 0.34, curve = (R() - 0.5) * 0.006, wid = 0.7 + R() * 0.9, top = 0.35 + R() * 0.65, t0 = R();
      for (let k = 0; k < len; k++) {
        const u = k / len, x = x0 + k, y = y0 + a * k + curve * k * k, wv = top * (0.45 + 0.55 * u) * (u > 0.85 ? (1 - u) / 0.15 : 1);
        for (let d = -2; d <= 2; d++) {
          const yy = Math.floor(y) + d, f = 1 - Math.abs(yy + 0.5 - y) / wid; if (f <= 0) continue;
          const p = ((yy % size + size) % size) * size + (Math.floor(x) % size + size) % size, v = wv * Math.sqrt(f);
          if (v > h[p]) { h[p] = v; tint[p] = t0; }
        }
      }
    }
    const data = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const p = y * size + x, e = y * size + (x + 1) % size, w = y * size + (x - 1 + size) % size, u = ((y + 1) % size) * size + x, d = ((y - 1 + size) % size) * size + x;
      data[p * 4] = clamp(128 + (h[d] - h[u]) * 105, 0, 255); data[p * 4 + 1] = clamp(128 + (h[w] - h[e]) * 105, 0, 255);
      data[p * 4 + 2] = h[p] * 255; data[p * 4 + 3] = tint[p] * 255;
    }
    const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true;
    return t;
  }

  E.NOISE = /* glsl */`
    float h31(vec3 p){ p = fract(p * vec3(.1031,.1030,.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
    vec3 h33(vec3 p){ p = fract(p * vec3(.1031,.1030,.0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
    float vnoise(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
      return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),
                 mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y),f.z); }
    float fbm(vec3 p){ return vnoise(p)*.5 + vnoise(p*2.03+7.1)*.25 + vnoise(p*4.1+3.7)*.125 + vnoise(p*8.3+1.3)*.0625; }`;
  /* The same noise for phones: the lattice of random values kept in a small block of texture, so one
     lookup stands in for eight hashes. Cells -8 to 55, where the large patterns lie, hold the very same values. */
  let block = null;
  E.noise = function (THREE, quality) {
    if (quality !== 'low') return { glsl: E.NOISE, uniforms: {} };
    if (!block) {
      const N = 64, d = new Uint8Array(N * N * N), f = Math.fround, fract = v => f(v - Math.floor(v)), at = i => i < 56 ? i : i - N;
      const K = [0.1031, 0.1030, 0.0973].map(k => Float32Array.from({ length: N }, (_, i) => fract(f(at(i) * f(k)))));
      for (let z = 0, o = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        const a = K[0][x], b = K[1][y], c = K[2][z], s = f(a * (b + 33.33) + b * (a + 33.33) + c * (c + 33.33));
        d[o++] = Math.min(255, Math.round(fract(f(f(a + b + 2 * s) * f(c + s))) * 255));
      }
      block = new THREE.Data3DTexture(d, N, N, N); block.format = THREE.RedFormat; block.unpackAlignment = 1;
      block.minFilter = block.magFilter = THREE.LinearFilter; block.wrapS = block.wrapT = block.wrapR = THREE.RepeatWrapping; block.needsUpdate = true;
    }
    return { glsl: 'uniform highp sampler3D tBlock;\n' + E.NOISE.replace(/float vnoise[\s\S]*?f\.z\); }/, 'float vnoise(vec3 p){ vec3 i = floor(p), f = fract(p); return textureLod(tBlock, (i + f*f*(3.-2.*f) + .5) / 64., 0.).r; }'), uniforms: { tBlock: { value: block } } };
  };

  const HEADV = E.HEAD, EY = E.EYE, f3 = v => v.map(x => x.toFixed(5)).join(',');
  // Veins that stand out under a fine summer coat, as lines in side view.
  const Hp = E.headPoint, VEINS = [
    [Hp(0.262, -0.002, 0.082), Hp(0.318, -0.046, 0.070), Hp(0.362, -0.092, 0.058), Hp(0.338, -0.140, 0.050)],
    [Hp(0.318, -0.046, 0.070), Hp(0.400, -0.052, 0.058), Hp(0.470, -0.020, 0.054), Hp(0.530, -0.012, 0.052)],
    [Hp(0.228, -0.052, 0.100), Hp(0.165, -0.050, 0.100), Hp(0.100, -0.075, 0.095)],
    [[0.300, 1.030, 0.25], [0.190, 0.985, 0.26], [0.040, 0.990, 0.27], [-0.110, 1.030, 0.26], [-0.215, 1.090, 0.25]],
    [[0.690, 1.150, 0.16], [0.648, 1.040, 0.13], [0.622, 0.930, 0.11]],
    [[-0.520, 0.960, 0.24], [-0.600, 0.870, 0.22], [-0.655, 0.790, 0.21], [-0.700, 0.700, 0.20]]
  ].flatMap((l, li) => {
    const at = u => { const i = Math.min(l.length - 2, Math.floor(u)), t = u - i, q = j => l[clamp(j, 0, l.length - 1)]; return [0, 1, 2].map(k => { const a = q(i - 1)[k], b = q(i)[k], c = q(i + 1)[k], d = q(i + 2)[k]; return 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t); }); };
    const n = (l.length - 1) * 2, out = []; for (let i = 0; i < n; i++) out.push([at(i / 2), at((i + 1) / 2), Math.sin(Math.PI * (i + 0.5) / n), li]); return out;
  });
  // Each pixel looks only at the veins of its own region: [first, last) of the list, and the box around them.
  const REGION = [[0, 2], [3, 3], [4, 4], [5, 5]].map(([a, b]) => {
    const own = VEINS.filter(v => v[3] >= a && v[3] <= b), xs = own.flatMap(v => [v[0][0], v[1][0]]), ys = own.flatMap(v => [v[0][1], v[1][1]]), m = 0.03, f = v => v.toFixed(4);
    return { from: VEINS.indexOf(own[0]), to: VEINS.indexOf(own[0]) + own.length, test: `q.x > ${f(Math.min(...xs) - m)} && q.x < ${f(Math.max(...xs) + m)} && q.y > ${f(Math.min(...ys) - m)} && q.y < ${f(Math.max(...ys) + m)}` };
  });
  const PAINT = /* glsl */`
    varying vec3 vBind; varying vec3 vBindN; varying vec4 vCoat; varying vec3 vHair; varying vec2 vHairA;
    varying float vCurve;
    uniform sampler2D tHair;
    uniform vec3 cBody, cTop, cLow, cPoint, cMuzzle, cHair; uniform vec4 uCoat; /* points, dapple, gloss, patch */
    uniform vec2 uFace; uniform vec4 uLegs; uniform float uFold;
    // Distance to the nearest and second nearest cell centre, for dapples.
    vec2 cells(vec3 p){ vec3 i = floor(p), f = fract(p); float a = 9., b = 9.;
      for (int x=-1;x<=1;x++) for (int y=-1;y<=1;y++) for (int z=-1;z<=1;z++) {
        vec3 g = vec3(x,y,z), r = g + h33(i+g)*.85 - f; float d = dot(r,r);
        if (d < a) { b = a; a = d; } else if (d < b) b = d; }
      return sqrt(vec2(a,b)); }
    float band(float a, float b, float x){ return smoothstep(a, b, x); }
    const vec3 VA[${VEINS.length}] = vec3[](${VEINS.map(v => `vec3(${f3(v[0])})`).join(',')});
    const vec3 VB[${VEINS.length}] = vec3[](${VEINS.map(v => `vec3(${f3(v[1])})`).join(',')});
    const float VK[${VEINS.length}] = float[](${VEINS.map(v => v[2].toFixed(3)).join(',')});
    // Height of the fine relief in metres: veins, and the slack of the skin over muscle.
    float relief(vec3 p, float leg, float head) {
      vec3 q = vec3(p.xy, abs(p.z)); float v = 0.;
      int i0 = 0, i1 = 0; ${REGION.map(r => `if (${r.test}) { i0 = ${r.from}; i1 = ${r.to}; }`).join(' else ')}
      if (i1 > i0) {
        q += (vec3(vnoise(p*17.), vnoise(p*17.+7.), 0.) - .5) * vec3(.034,.034,0.);
        for (int i = i0; i < i1; i++) { vec3 a = q - VA[i], b = VB[i] - VA[i]; a.z *= .3; b.z *= .3; a -= b * clamp(dot(a,b)/dot(b,b), 0., 1.); v = max(v, VK[i] * smoothstep(.0085, .0005, length(a))); }
        v *= .35 + 1.0 * vnoise(p * 23. + 3.);
      }
      float skin = fbm(p * vec3(13.,21.,17.)) * .0026 + vnoise(p * vec3(46.,70.,60.)) * .00075;
      return v * .0009 + skin * (1. - .6*max(leg, head));
    }
    struct Coat { vec3 color; float hoof; float bare; float white; float spec; };
    Coat paint(vec3 p, vec3 n, float leg, float head, float ear, float strand, float tuft) {
      Coat o; float az = abs(p.z), soft = max(0., ear - 3.); ear = ear > 2.5 ? 0. : ear;   // from 3: sheath or udder
      float dock = max(ear - 1., -ear); ear = ear > 1. ? 0. : max(0., ear);   // above 1: the dock; below 0: under the mane
      float n1 = fbm(p*vec3(3.1,3.1,3.1)+2.), n2 = fbm(p*vec3(17.)), n3 = vnoise(p*vec3(120.,34.,120.));
      vec2 hd = p.xy - vec2(${HEADV.x.toFixed(4)},${HEADV.y.toFixed(4)});
      float hs = hd.x*${HEADV.ax.toFixed(5)} + hd.y*${HEADV.ay.toFixed(5)}, hf = hd.x*${HEADV.nx.toFixed(5)} + hd.y*${HEADV.ny.toFixed(5)};
      // Ground colour: darker over the back, paler under the belly, flank, elbow and muzzle.
      float up = n.y*.5+.5, topness = band(.62,.98,up + (n1-.47)*.35) * (1.-.6*leg);
      float low = band(.42,.02,up + (n1-.47)*.3) * (1.-leg*.6);
      low = max(low, .75*band(.22,.02,length((p-vec3(-.24,1.06,p.z*.4))*vec3(1.,1.,.8))));
      low = max(low, .55*band(.16,.02,length((p-vec3(.38,.95,p.z*.4))*vec3(1.,1.,.8))));
      vec3 c = mix(cBody, cTop, topness*.8); c = mix(c, cLow, low*.62);
      c *= .84 + .40*n1 + .20*(n2-.47) + .12*(n3-.5)*(1.-leg*.5);
      // Dapples: pale centres in a darker net, strongest over barrel and quarters.
      float amt = uCoat.y;
      float where = band(.25,.6,n1+.18) * (1.-head*.75) * band(.62,1.05,p.y);
      if (amt*where > .004) {
        vec2 v = cells(p*vec3(21.,23.,18.) + (n1-.47)*3.0 + (n2-.47)*1.5); v.x += (tuft-.45)*.10 + (strand-.45)*.05;   // hairs of both colours mix at the rim
        float spot = band(.66,.06,v.x) * band(-.34,.26,v.y-v.x) * (.45+.95*n2);
        c = mix(c, mix(c*.84, mix(c*1.25, cLow*1.05, .55), spot), amt*where*.85);
      }
      if (amt > .9) c = mix(c, vec3(.72,.71,.69), head*.55 + .35*band(.5,.9,n1)*band(.4,.0,up));
      // Dark points: legs, ear rims, muzzle.
      float edge = (n2-.47)*.22 + (n3-.5)*.05;
      float pts = uCoat.x * leg * band(.86,.46,p.y + edge*1.4);
      c = mix(c, cPoint*(.8+.5*n2), pts*.97);
      c = mix(c, cPoint, uCoat.x * ear * .45);
      float muz = head * band(.38,.60,hs - hf*.25 + edge*.35 + (n1-.47)*.10);
      c = mix(c, mix(c*.62 + cMuzzle*.5, cMuzzle, band(.35,.85,muz)), muz*.95);
      vec3 ed = p - vec3(${f3(EY.c)}); ed.z = az - ${EY.c[2].toFixed(5)};
      float el = length(ed) + (n2-.47)*.014, lid = head*band(.038,.026,el);
      vec2 tear = vec2(hs-.262, hf-.004); float bagl = head*band(.062,.030,el)*.55 + head*band(.050,.0,length((tear - vec2(.022,-.012))*vec2(.62,1.5)))*.35;
      c = mix(c, cMuzzle*1.3, clamp(bagl, 0., .7)); c = mix(c, cMuzzle*.55, lid*.88);
      // White: patches, star, blaze and socks, with a ragged hairy edge.
      float w = 0., r = (n3-.5)*.010 + (n2-.47)*.034 + (tuft-.45)*.016 + (strand-.45)*.008;
      if (uCoat.w > 0.) {
        vec3 qp = p*vec3(2.1,1.7,1.1)+vec3(4.2,9.3,0.); float q = mix(fbm(qp), fbm(qp+vec3(0.,0.,3.7)), smoothstep(-.09,.09,p.z)) + .06*(n2-.47) + .012*(n3-.5);
        w = band(.485,.497,q-head*.25); w = max(w, leg*band(.60,.58,p.y+r*3.));
      }
      float face = head*band(.10,.45,n.x*${HEADV.nx.toFixed(4)}+n.y*${HEADV.ny.toFixed(4)});
      float star = length((vec2(hs,p.z)-vec2(.232,.003))*vec2(.60,1.)) + r*.8;
      w = max(w, uFace.x*face*band(.027,.022,star));
      float bw = mix(.021,.034,band(.30,.55,hs)) + .006*sin(hs*17.+1.);
      w = max(w, uFace.y*face*band(bw+.003,bw-.003,abs(p.z-.004)+r*.7)*band(.12,.16,hs)*band(.655,.60,hs+r));
      float sock = p.x > 0. ? (p.z > 0. ? uLegs.x : uLegs.y) : (p.z > 0. ? uLegs.z : uLegs.w);
      w = max(w, leg*band(sock+.004,sock-.004,p.y+r*1.6)*step(.01,sock));
      c = mix(c, vec3(.80,.775,.74)*(.88+.2*n2), w);
      // Pink skin shows through white on the lips.
      float lips = head*band(.575,.63,hs)*band(.045,-.01,hf);
      c = mix(c, vec3(.62,.36,.31), w*lips*.75);
      // Strand to strand variation, and dark gaps between hairs.
      float bare = max(max(lid*.85, head*band(.60,.64,hs)*.75), step(.9,ear)*.35);
      c *= mix(1., (.70+.48*strand) * (.82+.38*tuft), 1.-bare*.8);
      // Hoof wall below the coronet, growing in rings.
      float front = step(0.,p.x), cx = mix(-.614,.640,front), cor = .096-(cx-p.x)*mix(.50,.526,front) + (n2-.47)*.006;
      o.hoof = leg*band(cor+.0015,cor-.0015,p.y);
      if (o.hoof > 0.) {
        float ring = .5+.5*sin((p.y-(p.x-cx)*.5)*620. + n2*4.);
        float grain = fbm(vec3(atan(p.z-sign(p.z)*.141,p.x-cx+.05)*26., p.y*7., 2.));
        vec3 wall = mix(vec3(.026,.021,.017) + vec3(.030,.024,.017)*band(.45,.75,grain), vec3(.40,.31,.21), max(w, step(.01,sock)*step(p.y,sock)))*(.72+.42*grain)*(.93+.10*ring);
        c = mix(c, wall, o.hoof);
      }
      c = mix(c, c*.62, leg*(1.-o.hoof)*band(cor+.016,cor+.002,p.y)*(1.-w*.6));
      // Chestnuts: the small horny pads inside the forearm.
      float pad = leg*band(.030,.020,length((p.xy-vec2(.515,.625))*vec2(2.1,.75)))*step(az,.128)*step(0.,p.x);
      c = mix(c, c*.55+vec3(.012,.010,.008), pad*.85); bare = max(bare, pad);
      // Bare dark skin under the tail, and hair closing over the dock.
      c = mix(c, cMuzzle, .8*band(.058,.022,az + (n2-.47)*.02)*band(-.735,-.775,p.x)*band(1.04,1.16,p.y)*(1.-max(0.,dock)));
      c = mix(c, cHair, band(.25,.60,dock + (n3-.5)*.5 + (n2-.47)*.5)*band(0.,.2,dock));
      // The thin skin of sheath and udder: dark, or pink under white hair, with hardly any hair on it.
      float thin = band(.05,.75,soft + ((n2-.47)*.5 + (tuft-.45)*.25*(1.-soft))*band(0.,.25,soft));
      c = mix(c, mix(cMuzzle*1.25, vec3(.36,.22,.19), w)*(.86+.30*n2), thin*.88); bare = max(bare, thin*.85);
      o.color = c; o.bare = bare; o.white = w; o.spec = uCoat.z*(1.-w*.35);
      return o;
    }`;

  E.createCoat = function (THREE, quality) {
    const noise = E.noise(THREE, quality), u = {
      tHair: { value: hairTexture(THREE, 512) },
      cBody: { value: new THREE.Color() }, cTop: { value: new THREE.Color() }, cLow: { value: new THREE.Color() }, cPoint: { value: new THREE.Color() }, cMuzzle: { value: new THREE.Color() }, cHair: { value: new THREE.Color() },
      uCoat: { value: new THREE.Vector4() }, uFace: { value: new THREE.Vector2() }, uLegs: { value: new THREE.Vector4() },
      uBreath: { value: 0 }, uFold: { value: 0 }, uTwitch: { value: new THREE.Vector4(0, 1.2, 0.3, 0) }, uTime: { value: 0 }
    };
    const mat = new THREE.MeshPhysicalMaterial({ color: '#ffffff', roughness: 0.5, metalness: 0, anisotropy: 0.55, sheen: 0.35, sheenRoughness: 0.45, sheenColor: '#6b4a33', envMapIntensity: 1 });
    mat.shadowSide = THREE.FrontSide;   // cast by the sunlit skin: from the far side, light would slip in where leg and belly touch
    mat.onBeforeCompile = s => {
      Object.assign(s.uniforms, u, noise.uniforms);
      s.vertexShader = s.vertexShader
        .replace('#include <common>', `#include <common>
          attribute vec3 aHair; attribute vec4 aCoat; attribute float aCurve; varying float vCurve;
          varying vec3 vBind; varying vec3 vBindN; varying vec4 vCoat; varying vec3 vHair; varying vec2 vHairA;
          uniform float uBreath, uTime; uniform vec4 uTwitch;`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vBind = position; vBindN = normal; vCurve = aCurve; vCoat = aCoat; vHair = aHair; vHairA = uv;
          { // ribs and flank rise with each breath; skin shivers where touched
            vec3 q = (position - vec3(-.02, 1.16, 0.)) / vec3(.46, .34, 1.);
            transformed += normal * uBreath * .011 * exp(-dot(q.xy, q.xy) * 2.2) * (1. - aCoat.y);
            vec3 t = position - uTwitch.xyz; float d = dot(t, t);
            transformed += normal * uTwitch.w * .0045 * exp(-d * 55.) * sin(uTime * 62. - sqrt(d) * 60.);
          }`);
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', `#include <common>\n${noise.glsl}\n${PAINT}\nCoat gCoat; vec4 gHair, gTuft;`)
        .replace('#include <color_fragment>', `
          { // two layings of the strand texture, blended where limb and trunk meet
            vec4 a = texture2D(tHair, vHairA * vec2(9., 15.), -.7), b = texture2D(tHair, vHair.xy * vec2(10., 17.), -.7);
            float m = smoothstep(.2, .8, vHair.z); gHair = mix(a, b, m);
            // and a coarser one, where hairs lie together in small strokes, which carries further
            gTuft = mix(texture2D(tHair, vHairA * vec2(3.9, 5.1) + .37, -.5), texture2D(tHair, vHair.xy * vec2(4.3, 5.7) + .37, -.5), m);
            gCoat = paint(vBind, normalize(vBindN), vCoat.y, vCoat.z, vCoat.w, gHair.b * .6 + gHair.a * .4, gTuft.b * .55 + gTuft.a * .45);
            // Hollows hold shadow and deeper colour; ridges are rubbed paler.
            float cv = clamp((vCurve - 2.) * .055, -1., 1.) * (1. - gCoat.hoof), sink = max(0., -cv), rise = max(0., cv);
            vec3 c = gCoat.color * mix(1., vCoat.x, .60);
            c = mix(c, c * c * 1.8 + c * .25, sink * .70); c *= 1. + rise * .20;
            diffuseColor.rgb = c;
          }`)
        .replace('#include <roughnessmap_fragment>', `float roughnessFactor = mix(mix(.47, .36, clamp(gCoat.spec-.5, 0., 1.)) + .15*(1.-gHair.b), .52, gCoat.hoof);
          roughnessFactor = mix(roughnessFactor, .55, gCoat.bare*.6);`)
        .replace('#include <normal_fragment_maps>', `
          { float k = 1. - max(gCoat.hoof, gCoat.bare*.7); vec2 g = (gHair.rg - .502) * 2. + (gTuft.rg - .502) * 1.5;
            normal = normalize(normal + (tbn[1] * g.x * .62 + tbn[0] * g.y * .25) * k * .75);
            // The relief, as a bump in screen space, let go before it is finer than a pixel.
            vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition); float near = smoothstep(.0075, .0020, length(sx) + length(sy)), hgt = near > 0. ? relief(vBind, vCoat.y, vCoat.z) : 0.;
            vec3 r1 = cross(sy, normal), r2 = cross(normal, sx); float det = dot(sx, r1);
            vec3 gr = sign(det) * (dFdx(hgt) * r1 + dFdy(hgt) * r2); float keep = k * near;
            normal = normalize(abs(det) * normal - gr * keep * faceDirection); }`)
        .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
          { vec3 tint = clamp(gCoat.color * 2.6 + .16, 0., 1.);
            material.specularColor = mix(vec3(.040), tint * .20, 1. - max(gCoat.hoof, gCoat.bare)) * mix(.8, 1.25, clamp(gCoat.spec - .4, 0., 1.));
            material.specularF90 = mix(.50, .55, gCoat.hoof);
            #ifdef USE_SHEEN
              material.sheenColor = (gCoat.color * .55 + .012) * (1. - gCoat.hoof);
            #endif
            #ifdef USE_ANISOTROPY
              material.anisotropy *= 1. - max(gCoat.hoof, gCoat.bare); material.alphaT = mix(pow2(material.roughness), 1., pow2(material.anisotropy));
            #endif
          }`)
        .replace('#include <aomap_fragment>', `
          { float ao = vCoat.x;
            // With the head down the breast folds in under the neck, where little light reaches.
            vec3 fold = (vBind - vec3(.74, 1.16, 0.)) / vec3(.17, .24, .20); ao *= 1. - uFold * .88 * smoothstep(1.25, .45, length(fold));
            reflectedLight.indirectDiffuse *= ao; reflectedLight.indirectSpecular *= mix(ao*ao, 1., .15);
            reflectedLight.directSpecular *= smoothstep(.15, .75, ao); reflectedLight.directDiffuse *= smoothstep(-.25, .55, ao);
            #ifdef USE_SHEEN
              sheenSpecularIndirect *= ao; sheenSpecularDirect *= smoothstep(.1, .7, ao);
            #endif
          }`);
    };
    const api = { material: mat, uniforms: u };
    api.set = (coat, marks) => {
      const c = E.COATS[coat], m = E.MARKINGS[marks];
      u.cBody.value.set(c.body); u.cTop.value.set(c.top); u.cLow.value.set(c.low); u.cPoint.value.set(c.point); u.cMuzzle.value.set(c.muzzle); u.cHair.value.set(c.hair);
      u.uCoat.value.set(c.points, c.dapple, c.gloss, c.patch || 0); u.uFace.value.set(m.star, m.blaze); u.uLegs.value.set(...m.legs);
    };
    return api;
  };

  // --------------------------------------------------------------------- eyes
  /* Brown iris with the horse's wide horizontal pupil, a clear wet cornea, a dark lid
     margin with lashes, and an upper lid that closes to blink. */
  E.createEyes = function (THREE, headBone) {
    const head = E.JOINTS[E.BONE.head].at, r = E.EYE.r, eyes = [];
    const ball = new THREE.SphereGeometry(r, 48, 32);
    const mat = new THREE.MeshPhysicalMaterial({ roughness: 0.16, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 0.045 });
    mat.onBeforeCompile = s => {
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vE;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvE = position;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vE;\n${E.NOISE}`)
        .replace('#include <color_fragment>', `{ vec3 e = vE / ${r.toFixed(5)}; float q = length(e.xy), a = atan(e.y, e.x);
          float fibre = vnoise(vec3(a * 11., q * 5., 1.)) * .6 + vnoise(vec3(a * 31., q * 9., 4.)) * .4;
          vec3 iris = mix(vec3(.020,.008,.004), vec3(.105,.042,.014), fibre * smoothstep(.25, .72, q)); iris *= smoothstep(.96, .70, q) * .9 + .1;
          float pupil = smoothstep(.96, 1.06, length(e.xy / vec2(.50, .27)));
          vec3 white = vec3(.040,.028,.024) * (.75 + .4 * vnoise(e * 9.));
          vec3 c = mix(vec3(.004,.004,.006), iris, pupil); c = mix(c, white, smoothstep(.88, .96, q));
          diffuseColor.rgb = c * smoothstep(1.02, .80, abs(e.y) * 1.25); }`)
        // The lashes and lids hide most of the sky from a real eye: keep the sun's glint, mute the rest.
        .replace('#include <aomap_fragment>', 'reflectedLight.indirectSpecular *= .10; clearcoatSpecularIndirect *= .16;');
    };
    const lidMat = new THREE.MeshPhysicalMaterial({ color: '#1a100c', roughness: 0.5, side: THREE.DoubleSide });
    const rimMat = new THREE.MeshPhysicalMaterial({ color: '#0c0807', roughness: 0.28, clearcoat: 0.5, clearcoatRoughness: 0.25 });
    const lashMat = new THREE.MeshStandardMaterial({ color: '#0a0706', roughness: 0.55, side: THREE.DoubleSide });
    for (const side of [1, -1]) {
      const g = new THREE.Group(), m = v => new THREE.Vector3(v[0], v[1], v[2] * side);
      // Local axes: x along the lids (towards the inner corner), y to the brow, z out.
      const x = m(E.EYE.t), y = m(E.EYE.u), z = m(E.EYE.o); if (side < 0) x.negate();
      const basis = new THREE.Matrix4().makeBasis(x, y, z);
      g.quaternion.setFromRotationMatrix(basis); g.position.set(E.EYE.c[0] - head[0], E.EYE.c[1] - head[1], E.EYE.c[2] * side);
      const eye = new THREE.Mesh(ball, mat); g.add(eye);
      // The lid margin follows the same almond the socket was cut with.
      const at = (e, up, lift) => { const a = e * 0.0243, b = up ? 0.0146 * (1 - e * e) + 0.0002 : -0.0112 * (1 - e * e) - 0.0002, c = Math.sqrt(Math.max(0, r * r - a * a - b * b)); const k = (r + lift) / r; return new THREE.Vector3(a * k, b * k, c * k); };
      const loop = []; for (let i = 0; i <= 24; i++) loop.push(at(-1 + i / 12, true, 0.0010)); for (let i = 1; i < 24; i++) loop.push(at(1 - i / 12, false, 0.0008));
      const rim = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(loop, true), 96, 0.00165, 8, true), rimMat); g.add(rim);
      const lid = new THREE.Mesh(new THREE.SphereGeometry(r + 0.0008, 32, 12, 0, Math.PI * 2, 0, Math.PI * 0.5), lidMat); g.add(lid);
      const P = [], I = [];
      for (let i = 0; i < 64; i++) {
        const e = -0.86 + 1.60 * (i + Math.sin(i * 7.1) * 0.35) / 63, b = at(e, true, 0.0018), l = 0.0185 * (0.55 + 0.45 * (1 - e * e)) * (0.85 + 0.3 * Math.abs(Math.sin(i * 3.3)));
        const o = P.length / 3, w = 0.00026;
        for (let k = 0; k <= 4; k++) { const t = k / 4, q = b.clone(); q.z += l * t * 0.95; q.y += l * (0.10 * t + 0.42 * t * t); q.x += e * l * 0.35 * t; const ww = w * (1 - t * 0.85); P.push(q.x - ww, q.y, q.z, q.x + ww, q.y, q.z); if (k < 4) I.push(o + k * 2, o + k * 2 + 1, o + k * 2 + 2, o + k * 2 + 1, o + k * 2 + 3, o + k * 2 + 2); }
      }
      const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); lg.setIndex(I); lg.computeVertexNormals();
      const lash = new THREE.Mesh(lg, lashMat); g.add(lash);
      headBone.add(g); eyes.push({ eye, lid, lash });
    }
    return {
      eyes, lidMat,
      // blink 0..1; gaze turns the eyeball a little within the socket
      update(blink, yaw, pitch) {
        const c = Math.sin(clamp(blink, 0, 1) * Math.PI);
        eyes.forEach((e, i) => { e.lid.rotation.x = lerp(-0.85, 0.92, c); e.lash.rotation.x = c * 0.75; e.eye.rotation.set(-pitch * 0.25, yaw * 0.22, 0); });
      }
    };
  };

  // ---------------------------------------------------------------- whiskers
  /* The long feeling hairs on lips, chin and around the eyes: a hundred curved ribbons
     that always face the camera and fade, instead of flickering, when thinner than a pixel. */
  E.createWhiskers = function (THREE, bones, pixel) {
    let seed = 3; const R = () => (seed = (seed * 16807) % 2147483647) / 2147483647, S = { i: [0, 0, 0, 0], w: [0, 0, 0, 0] };
    const unit = v => { const l = Math.hypot(...v) || 1; return v.map(c => c / l); }, F = p => E.field(...p), sets = { head: [], jaw: [] };
    const plant = (from, to, length, lean) => {           // walk inwards to the skin, then grow outwards
      const at = t => from.map((c, k) => lerp(c, to[k], t)); let a = 0, b = -1;
      for (let i = 1; i <= 24; i++) { if (F(at(i / 24)) < 0) { b = i / 24; break; } a = i / 24; } if (b < 0) return;
      for (let i = 0; i < 9; i++) { const m = (a + b) / 2; F(at(m)) < 0 ? b = m : a = m; }
      const p = at(a), h = 0.002, n = unit([0, 1, 2].map(k => { const q = [...p], r = [...p]; q[k] += h; r[k] -= h; return F(q) - F(r); }));
      E.weightsAt(...p, S); let jaw = 0; S.i.forEach((b, k) => { if (b === E.BONE.jaw) jaw += S.w[k]; });
      sets[jaw > 0.5 ? 'jaw' : 'head'].push({ p, d: unit(n.map((c, k) => c + lean[k] + (R() - 0.5) * 0.55)), length, tone: R() });
    };
    const H = E.headPoint, a = E.HEAD, Y = E.EYE;
    for (let i = 0; i < 84; i++) {                          // lips and chin: angle from straight under the jaw
      const chin = i % 3 === 0, s = chin ? 0.545 + R() * 0.065 : 0.572 + R() * 0.075, w = (chin ? R() * 0.9 : 0.5 + R() * 1.5) * (i % 2 ? 1 : -1), f = -0.03;
      plant(H(s, f - Math.cos(w) * 0.15, Math.sin(w) * 0.15), H(s, f, 0), chin ? 0.026 + R() * 0.036 : 0.014 + R() * 0.030, [a.ax * 0.22, a.ay * 0.22 - 0.18, 0]);
    }
    for (const side of [1, -1]) for (let i = 0; i < 15; i++) {     // a few above the eye, more below it
      const up = i < 6, e = up ? 0.4 + i * 0.42 : -0.35 - (i - 6) * 0.30, r = (up ? 0.034 : 0.036) + R() * 0.014, m = v => [v[0], v[1], v[2] * side];
      const c = Y.c.map((v, k) => v + Y.t[k] * Math.cos(e) * r * 1.15 + Y.u[k] * Math.sin(e) * r);
      plant(m(c.map((v, k) => v + Y.o[k] * 0.05)), m(c.map((v, k) => v - Y.o[k] * 0.05)), 0.022 + R() * 0.030, [0, up ? 0.15 : -0.25, 0]);
    }
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { uPixel: pixel },
      vertexShader: `attribute vec3 aDir; attribute vec3 aEdge; uniform float uPixel; varying float vA, vTone;   // aEdge: side, along, tone
        void main() { vec4 mv = modelViewMatrix * vec4(position, 1.); vec3 T = normalize((modelViewMatrix * vec4(aDir, 0.)).xyz);
          float w = mix(.00019, .00006, aEdge.y), px = uPixel * -mv.z * .55; vA = min(1., w / px) * .92; vTone = aEdge.z;
          mv.xyz += normalize(cross(T, mv.xyz)) * aEdge.x * max(w, px); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `varying float vA, vTone; void main() { gl_FragColor = vec4(mix(vec3(.012, .009, .007), vec3(.20, .16, .12), step(.55, vTone) * vTone), vA);
        #include <colorspace_fragment>
      }`
    });
    for (const name of ['head', 'jaw']) {
      const at = E.JOINTS[E.BONE[name]].at, P = [], D = [], A = [], I = [], N = 7;
      for (const w of sets[name]) {
        const o = P.length / 3; let p = w.p.map((c, k) => c - (at[k] || 0)), d = w.d;
        for (let k = 0; k <= N; k++) {
          for (const e of [-1, 1]) { P.push(...p); D.push(...d); A.push(e, k / N, w.tone); }
          if (k < N) I.push(o + k * 2, o + k * 2 + 1, o + k * 2 + 2, o + k * 2 + 1, o + k * 2 + 3, o + k * 2 + 2);
          p = p.map((c, j) => c + d[j] * w.length / N); d = unit([d[0], d[1] - 0.05 - w.length * 1.2, d[2]]);     // bowing a little under its own weight
        }
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('aDir', new THREE.Float32BufferAttribute(D, 3)); g.setAttribute('aEdge', new THREE.Float32BufferAttribute(A, 3)); g.setIndex(I);
      const m = new THREE.Mesh(g, mat); m.frustumCulled = false; m.renderOrder = 2; bones[name].add(m);
    }
    return { count: sets.head.length + sets.jaw.length };
  };
})();
