# Horse in a meadow

A realistic, interactive 3D horse that runs in the browser, built with [three.js](https://threejs.org).

**[See it live](https://rajdeepiitkgp.github.io/horse/)**

![A bay horse cantering across a sunlit meadow](docs/preview.jpg)

There are no model files, textures or animation clips. The body, coat, hair, movement, meadow and sound are all made in code while the page loads.

## What you can do

- Ride through walk, trot, canter and gallop, and steer.
- Make the horse graze, rear, paw or shake.
- Tap the horse to touch it, or tap the grass to send it there.
- Choose a mare or a stallion, seven coats and three sets of markings, and change the time of day.
- Drag to look around, and scroll or pinch to zoom.

| Key | Action |
|---|---|
| `W` / `S` | Faster / slower gait |
| `A` / `D` | Steer |
| `G` | Graze |
| `P` | Paw |
| `Space` | Rear |

## Run it on your computer

Open `index.html` in a browser. There is nothing to install or build. You need an internet connection, because three.js and the fonts load from the web.

It also runs on phones, with a lighter horse and meadow. On any device it watches how long each frame takes, and draws more or less detail to stay smooth.

## How it is put together

| File | What it does |
|---|---|
| `js/anatomy.js` | Shapes the body from bones and muscles, and turns it into a mesh |
| `js/rig.js` | Skeleton, and how the skin follows it |
| `js/motion.js` | Gaits, footfalls, balance and behaviour |
| `js/coat.js` | Coat colours, markings, hooves, eyes and whiskers |
| `js/hair.js` | Mane, forelock and tail, which swing and collide with the body |
| `js/world.js` | Sky, light, grass, trees and dust |
| `js/sound.js` | Hoofbeats and breath |
| `js/app.js` | Camera, touch and the controls on the page |

## Build on it

Everything except `js/app.js` works without this page. The files share one global object, `Equus`, and you pass three.js in.

This puts a mare and a stallion in a scene of your own. They share one body mesh, and each has its own coat, movement and hair.

```html
<script src="js/anatomy.js"></script>
<script src="js/rig.js"></script>
<script src="js/motion.js"></script>
<script src="js/coat.js"></script>
<script src="js/hair.js"></script>
```

```js
// You supply THREE, scene, camera and renderer.
const quality = 'high';              // 'low' suits phones
const body = Equus.buildGeometry(THREE, await Equus.buildBody(quality));   // build once, share
const parts = {};                    // what tells a mare from a stallion
for (const sex of ['mare', 'stallion']) parts[sex] = Equus.buildPartGeometry(THREE, await Equus.buildParts(sex, quality), body);
const wind = new THREE.Vector3();

function addHorse(sex, coatName, markings, x, z) {
  const rig = Equus.buildSkeleton(THREE), coat = Equus.createCoat(THREE, quality), horse = new THREE.Group();
  const meshes = [body, parts[sex]].map(geometry => new THREE.SkinnedMesh(geometry, coat.material));
  horse.add(rig.root, ...meshes); horse.updateMatrixWorld(true); scene.add(horse);
  for (const mesh of meshes) { mesh.frustumCulled = false; mesh.castShadow = mesh.receiveShadow = true; mesh.bind(rig.skeleton); }

  const eyes = Equus.createEyes(THREE, rig.bones.head);
  const motion = Equus.createMotion(THREE, rig, horse);
  const hair = Equus.createHair(THREE, rig, quality); scene.add(hair.group);
  hair.uniforms.uPixel.value = 2 * Math.tan(camera.fov * Math.PI / 360) / renderer.domElement.height;
  Equus.createWhiskers(THREE, rig.bones, hair.uniforms.uPixel);

  coat.set(coatName, markings); hair.set(coatName); motion.x = x; motion.z = z;
  return {
    motion,
    update(dt) {
      motion.update(dt); hair.update(dt, motion, wind);
      coat.uniforms.uBreath.value = motion.breath; eyes.update(motion.idle.blink, 0, 0);
    }
  };
}

const horses = [addHorse('mare', 'grey', 'none', 0, -1.5), addHorse('stallion', 'palomino', 'blaze', 0, 1.5)];
horses[0].motion.target = 1.55;      // walk, in metres per second
horses[1].motion.grazing = true;
// then, every frame: horses.forEach(h => h.update(dt)); renderer.render(scene, camera);
```

- **Sex:** `mare` or `stallion`. You can leave the parts out, and the horse is neither.
- **Coats:** `bay`, `chestnut`, `black`, `grey`, `palomino`, `buckskin`, `pinto`. Add your own to `Equus.COATS`.
- **Markings:** `none`, `star`, `blaze`. Add your own to `Equus.MARKINGS`.
- **Speeds:** 0 stand, 1.55 walk, 3.6 trot, 6.3 canter, 12 gallop.
- **Actions:** `motion.play('rear')`, `'paw'` or `'shake'`, and `motion.grazing = true`.
- **Shadows:** give a light that casts them `light.shadow.mapSize.set(2048, 2048)` and `light.shadow.normalBias = 0.02`. Without these, a fine grid shows on the coat.
- **Slow devices:** `hair.setDetail(0.5)` draws half the strands, each a little thicker.

## Versions

This repository is meant to stay stable. `v1.1.0` is the reference version, so point other projects at that tag. Every push to `main` updates the live page.

## Licence

[MIT](LICENSE). Use it, change it and share it, as long as you keep the copyright notice.
