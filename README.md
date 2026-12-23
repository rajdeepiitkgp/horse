# Horse in a meadow

A realistic, interactive 3D horse that runs in the browser, built with [three.js](https://threejs.org).

**[See it live](https://rajdeepiitkgp.github.io/horse/)**

![A bay horse cantering across a sunlit meadow](docs/preview.jpg)

There are no model files, textures or animation clips. The body, coat, hair, movement, meadow and sound are all made in code while the page loads.

## What you can do

- Ride through walk, trot, canter and gallop, and steer.
- Make the horse graze, rear, paw or shake.
- Tap the horse to touch it, or tap the grass to send it there.
- Choose from seven coats and three sets of markings, and change the time of day.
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

This puts two horses in a scene of your own. They share one body mesh, and each has its own coat, movement and hair.

```html
<script src="js/anatomy.js"></script>
<script src="js/rig.js"></script>
<script src="js/motion.js"></script>
<script src="js/coat.js"></script>
<script src="js/hair.js"></script>
```

```js
// You supply THREE, scene, camera and renderer.
const geometry = Equus.buildGeometry(THREE, await Equus.buildBody('high'));   // build once, share
const wind = new THREE.Vector3();

function addHorse(coatName, markings, x, z) {
  const rig = Equus.buildSkeleton(THREE), coat = Equus.createCoat(THREE), horse = new THREE.Group();
  const mesh = new THREE.SkinnedMesh(geometry, coat.material);
  mesh.frustumCulled = false; mesh.castShadow = mesh.receiveShadow = true;
  horse.add(rig.root, mesh); horse.updateMatrixWorld(true); mesh.bind(rig.skeleton); scene.add(horse);

  const eyes = Equus.createEyes(THREE, rig.bones.head);
  const motion = Equus.createMotion(THREE, rig, horse);
  const hair = Equus.createHair(THREE, rig, 'high'); scene.add(hair.group);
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

const horses = [addHorse('grey', 'none', 0, -1.5), addHorse('palomino', 'blaze', 0, 1.5)];
horses[0].motion.target = 1.55;      // walk, in metres per second
horses[1].motion.grazing = true;
// then, every frame: horses.forEach(h => h.update(dt)); renderer.render(scene, camera);
```

- **Coats:** `bay`, `chestnut`, `black`, `grey`, `palomino`, `buckskin`, `pinto`. Add your own to `Equus.COATS`.
- **Markings:** `none`, `star`, `blaze`. Add your own to `Equus.MARKINGS`.
- **Speeds:** 0 stand, 1.55 walk, 3.6 trot, 6.3 canter, 12 gallop.
- **Actions:** `motion.play('rear')`, `'paw'` or `'shake'`, and `motion.grazing = true`.

## Versions

This repository is meant to stay stable. `v1.0.1` is the reference version, so point other projects at that tag. Every push to `main` updates the live page.

## Licence

[MIT](LICENSE). Use it, change it and share it, as long as you keep the copyright notice.
