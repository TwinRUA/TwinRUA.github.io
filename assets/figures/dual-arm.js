import { THREE, inked, shapes } from './kit.js';
import { MUG, BOTTLE, BOTTLE_TOP, EGG, cagePositions, WALL } from './tabletop-scene.js';

export const DUAL = {
  torso: { w: 22, d: 13, y0: -30, y1: 19, z: -41 },
  shoulder: { x: 15, y: 27, z: -33 },
  L1: 25, L2: 24,
  wristDrop: 3.4,
  palm: [7.6, 3, 4], palmY: -5,
  finger: [1.1, 5.8, 2.2], fingerY: -9.4,
  tip: 12.3,
  head: { pos: [0, 76, -40], target: [0, 0, 6], fov: 50, aspect: 4 / 3 },
  wristCam: { pos: [0, -1.4, 3.3], dir: [0, -0.8, 0.6], fov: 72, aspect: 4 / 3 },
};
export const SIDES = ['left', 'right'];
const SX = { left: 1, right: -1 };

export function elbowFor(S, W, L1, L2, pole) {
  const d = Math.max(1e-3, S.distanceTo(W)), u = W.clone().sub(S).divideScalar(d);
  const a = (L1 * L1 - L2 * L2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(L1 * L1 - a * a, 0));
  const p = pole.clone().sub(u.clone().multiplyScalar(pole.dot(u))).normalize();
  return S.clone().addScaledVector(u, a).addScaledVector(p, h);
}

export function buildDualArm(f) {
  const group = new THREE.Group();
  const T = DUAL.torso, S0 = DUAL.shoulder;
  const torso = f.box(T.w, T.y1 - T.y0, T.d, 'white'); torso.position.set(0, (T.y0 + T.y1) / 2, T.z);
  const beam = f.box(2 * S0.x + 7, 3.2, 7, 'dark'); beam.position.set(0, T.y1 + 1.6, S0.z);
  const neck = f.box(4, DUAL.head.pos[1] - T.y1, 4, 'dark'); neck.position.set(0, (T.y1 + DUAL.head.pos[1]) / 2, DUAL.head.pos[2] - 6.5);
  const H = DUAL.head;
  const head = new THREE.Group(); head.position.set(...H.pos);
  const headBox = f.box(14, 6, 7, 'white'); head.add(headBox);
  const headCam = f.cam(); headCam.position.set(0, -1, 4); head.add(headCam);
  head.lookAt(new THREE.Vector3(...H.target));
  group.add(torso, beam, neck, head);

  const Y = new THREE.Vector3(0, 1, 0);
  const arms = {};
  for (const side of SIDES) {
    const S = new THREE.Vector3(SX[side] * S0.x, S0.y, S0.z);
    const g = new THREE.Group();
    const j1 = f.cyl(3.5, 4.2, 'dark'); j1.position.set(S.x, T.y1 + 3.2 + 2.1, S.z);
    const drum = (r, len) => { const d = new THREE.Group(); d.add(f.cyl(r, len, 'white'), f.cyl(r * 0.68, len + 0.7, 'dark')); return d; };
    const j2 = drum(3.1, 6.6), j3 = drum(2.7, 5.8), j5 = drum(2.1, 4.8);
    j2.position.copy(S);
    const upper = f.link(2.3, DUAL.L1), fore = f.link(1.95, DUAL.L2);
    const grip = new THREE.Group();
    const roll = f.cyl(1.7, DUAL.wristDrop, 'dark'); roll.position.y = -DUAL.wristDrop / 2;
    const palm = f.body(...DUAL.palm); palm.position.y = DUAL.palmY;
    const fa = f.finger(...DUAL.finger), fb = f.finger(...DUAL.finger);
    fa.position.y = fb.position.y = DUAL.fingerY;
    const cam = f.cam(0.62); cam.position.set(...DUAL.wristCam.pos);
    cam.lookAt(new THREE.Vector3(...DUAL.wristCam.pos).add(new THREE.Vector3(...DUAL.wristCam.dir)));
    grip.add(roll, palm, fa, fb, cam);
    g.add(j1, j2, upper, j3, fore, j5, grip);
    group.add(g);
    arms[side] = { S, pole: new THREE.Vector3(SX[side] * 1.0, 0.3, -0.4).normalize(), group: g, grip, fa, fb, upper, fore, j2, j3, j5, W: new THREE.Vector3(), E: new THREE.Vector3(), yaw: 0, gap: 8 };
  }
  const N = new THREE.Vector3(), Q = new THREE.Quaternion();

  function set(side, w, yaw = 0, gap = 8) {
    const a = arms[side], S = a.S;
    a.W.copy(w);
    const max = DUAL.L1 + DUAL.L2 - 0.05;
    if (a.W.distanceTo(S) > max) a.W.copy(S).addScaledVector(a.W.clone().sub(S).normalize(), max);
    a.E.copy(elbowFor(S, a.W, DUAL.L1, DUAL.L2, a.pole));
    a.upper.position.copy(S).add(a.E).multiplyScalar(0.5); a.upper.quaternion.setFromUnitVectors(Y, a.E.clone().sub(S).normalize());
    a.fore.position.copy(a.E).add(a.W).multiplyScalar(0.5); a.fore.quaternion.setFromUnitVectors(Y, a.W.clone().sub(a.E).normalize());
    N.copy(a.E).sub(S).cross(a.W.clone().sub(a.E)); if (N.lengthSq() < 1e-6) N.set(1, 0, 0); N.normalize();
    Q.setFromUnitVectors(Y, N);
    a.j2.quaternion.copy(Q); a.j3.quaternion.copy(Q); a.j5.quaternion.copy(Q);
    a.j3.position.copy(a.E); a.j5.position.copy(a.W);
    a.grip.position.copy(a.W); a.grip.rotation.set(0, yaw, 0);
    const fx = gap / 2 + DUAL.finger[0] / 2;
    a.fa.position.x = -fx; a.fb.position.x = fx;
    a.yaw = yaw; a.gap = gap;
  }
  const tip = side => arms[side].W.clone().add(new THREE.Vector3(0, -DUAL.tip, 0));
  const P = new THREE.Vector3(), D = new THREE.Vector3();

  function wristCamera(side, camera) {
    const a = arms[side];
    a.grip.updateMatrixWorld(true);
    a.grip.localToWorld(P.set(...DUAL.wristCam.pos));
    D.set(...DUAL.wristCam.dir).applyAxisAngle(Y, a.yaw);
    camera.position.copy(P);
    camera.up.set(Math.sin(a.yaw), 0, Math.cos(a.yaw));
    camera.lookAt(P.clone().add(D));
    camera.updateMatrixWorld(true);
    return camera;
  }
  set('left', new THREE.Vector3(22, 22, -14), 0, 7);
  set('right', new THREE.Vector3(-22, 22, -14), 0, 7);
  return { group, head, arms, set, tip, wristCamera };
}

export function headCamera() {
  const H = DUAL.head;
  const cam = new THREE.PerspectiveCamera(H.fov, H.aspect, 1, 600);
  cam.position.set(...H.pos); cam.lookAt(new THREE.Vector3(...H.target));
  cam.updateProjectionMatrix(); cam.updateMatrixWorld(true);
  return cam;
}
export function wristCameraObject() {
  const c = new THREE.PerspectiveCamera(DUAL.wristCam.fov, DUAL.wristCam.aspect, 0.5, 400);
  c.updateProjectionMatrix();
  return c;
}

export function inkedParts(stage, { fade = 1 } = {}) {
  const white = '#f7f6fa', dark = '#6e7380';
  const o = { opacity: fade };
  return {
    cyl: (r, h, kind) => inked(stage, new THREE.CylinderGeometry(r, r, h, 32), { color: kind === 'dark' ? dark : white, ...o }),
    link: (r, len) => inked(stage, new THREE.CapsuleGeometry(r, len, 6, 18), { color: white, edges: 0, ...o }),
    body: (w, h, d) => inked(stage, shapes.gripperBody(w, h, d), { color: white, ...o }),
    finger: (t, len, d) => inked(stage, shapes.finger(t, len, d), { color: dark, ...o }),
    box: (w, h, d, kind) => inked(stage, new THREE.BoxGeometry(w, h, d), { color: kind === 'dark' ? dark : white, ...o }),
    cam: (s = 1) => {
      const g = new THREE.Group();
      g.add(inked(stage, new THREE.BoxGeometry(3.6 * s, 2.4 * s, 2.4 * s), { color: 'blue', ...o }));
      const lens = inked(stage, new THREE.CylinderGeometry(0.9 * s, 0.9 * s, 0.9 * s, 20), { color: '#ffffff', edges: 0, ...o });
      lens.rotation.x = Math.PI / 2; lens.position.z = 1.5 * s; g.add(lens);
      return g;
    },
  };
}

export function shadedParts(mesh) {
  const std = (c, r = 0.5) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: 0 });
  const white = std('#ececef'), dark = std('#5a606b'), black = std('#3c4048', 0.4);
  return {
    cyl: (r, h, kind) => mesh(new THREE.CylinderGeometry(r, r, h, 32), kind === 'dark' ? dark : white),
    link: (r, len) => mesh(new THREE.CapsuleGeometry(r, len, 6, 18), white),
    body: (w, h, d) => mesh(shapes.gripperBody(w, h, d), white),
    finger: (t, len, d) => mesh(shapes.finger(t, len, d), black),
    box: (w, h, d, kind) => mesh(new THREE.BoxGeometry(w, h, d), kind === 'dark' ? dark : white),
    cam: () => new THREE.Group(),
  };
}

export const TABLE = { w: 100, d: 62, z: 5 };
export const BLOCK = { w: 6, h: 8, d: 6.5 };
export const SPONGE = { w: 5, h: 1.6, d: 3.6 };
export { MUG, BOTTLE, BOTTLE_TOP, EGG };
export const LAYOUT = {
  box: { pos: [-20, 0, 6], yaw: 0.15 },
  sponge: { pos: [-21.6, 0, 11.6], yaw: 0.15 },
  bottle: { pos: [16, 0, -6], yaw: 0 },
  mug: { pos: [27, 0, 9], yaw: -2.3 },
  egg: { pos: [-3, 0, 13], yaw: 0.5 },
};
export const OBJECTS = ['box', 'sponge', 'bottle', 'mug', 'egg'];
export const IDS = { box: 1, egg: 2, bottle: 3, mug: 4, handle: 5, sponge: 6, arm: 15 };
export const COLORS = { box: 'yellow', sponge: 'blue', bottle: 'mint', mug: 'lavender', egg: 'peach' };

export const EXTENT = {
  box: [BLOCK.w, BLOCK.h, BLOCK.d], sponge: [SPONGE.w, SPONGE.h, SPONGE.d], bottle: [2 * BOTTLE.r, BOTTLE_TOP, 2 * BOTTLE.r],
  mug: [2 * MUG.rTop + MUG.handle.radius * 2 + 0.6, MUG.h, 2 * MUG.rTop], egg: [2 * EGG.rx, 2 * EGG.ry, 2 * EGG.rz],
};

export function objectGeometry(name) {
  if (name === 'box') return shapes.box(BLOCK.w, BLOCK.h, BLOCK.d);
  if (name === 'sponge') return shapes.box(SPONGE.w, SPONGE.h, SPONGE.d);
  if (name === 'bottle') return shapes.bottle(BOTTLE);
  if (name === 'egg') return shapes.ellipsoid(EGG);
  if (name === 'mug') return shapes.cup({ ...MUG });
  return null;
}
function handleGeometry() { return shapes.handle(MUG.handle); }

export function cage(name) {
  if (name === 'box' || name === 'sponge') {
    const [w, h, d] = name === 'box' ? [BLOCK.w, BLOCK.h, BLOCK.d] : [SPONGE.w, SPONGE.h, SPONGE.d];
    const x = w / 2, z = d / 2, P = [], c = [[-x, 0, -z], [x, 0, -z], [x, 0, z], [-x, 0, z]];
    for (let i = 0; i < 4; i++) { const a = c[i], b = c[(i + 1) % 4]; P.push(...a, ...b, a[0], h, a[2], b[0], h, b[2], a[0], 0, a[2], a[0], h, a[2]); }
    return P;
  }
  return cagePositions(name);
}

export function buildTwinScene(stage, { robotFade = 1 } = {}) {
  const root = new THREE.Group();
  const table = inked(stage, new THREE.BoxGeometry(TABLE.w, 2, TABLE.d), { color: 'table', outline: 1.3, edges: 1 });
  table.position.set(0, -1, TABLE.z);
  root.add(table);
  const objects = {}, drawings = {}, pick = [];
  for (const name of OBJECTS) {
    const g = new THREE.Group(); g.name = name;
    g.position.set(...LAYOUT[name].pos); g.rotation.y = LAYOUT[name].yaw;
    const d = inked(stage, objectGeometry(name), { color: COLORS[name], edges: name === 'egg' ? 0 : 1.2, edgeAngle: name === 'bottle' ? 50 : 40 });
    d.userData.parts.fill.userData.part = name; pick.push(d.userData.parts.fill);
    g.add(d); drawings[name] = [d];
    if (name === 'mug') {
      const h = inked(stage, handleGeometry(), { color: COLORS.mug, edges: 0 });
      h.position.set(MUG.rTop - 0.4, MUG.handle.y, 0);
      h.userData.parts.fill.userData.part = 'mug'; pick.push(h.userData.parts.fill);
      g.add(h); drawings.mug.push(h);
    }
    root.add(g); objects[name] = g;
  }
  const robot = buildDualArm(inkedParts(stage, { fade: robotFade }));
  root.add(robot.group);
  return { root, table, objects, drawings, pick, robot };
}

function noiseTexture(base, amount = 16, size = 128) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d'); g.fillStyle = base; g.fillRect(0, 0, size, size);
  const img = g.getImageData(0, 0, size, size);
  let s = 11; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < img.data.length; i += 4) { const n = (rnd() - 0.5) * amount; img.data[i] += n; img.data[i + 1] += n; img.data[i + 2] += n; }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(4, 3);
  return t;
}

export function buildPhotoScene() {
  const scene = new THREE.Scene();
  const ids = [];
  const std = (c, extra = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.7, metalness: 0, ...extra });
  const mesh = (geo, mat, id = 0) => { const m = new THREE.Mesh(geo, mat); ids.push([m, id]); return m; };
  scene.add(new THREE.HemisphereLight('#ffffff', '#a99f92', 1.6));
  const sun = new THREE.DirectionalLight('#fff3e2', 2.2); sun.position.set(-30, 60, 20); scene.add(sun);
  const wall = mesh(new THREE.PlaneGeometry(500, 300), std(WALL)); wall.position.set(0, 0, 70);
  wall.rotation.y = Math.PI;
  const top = mesh(new THREE.BoxGeometry(TABLE.w, 3, TABLE.d), std('#d2cbc0', { map: noiseTexture('#d2cbc0') }));
  top.position.set(0, -1.5, TABLE.z);
  const floor = mesh(new THREE.PlaneGeometry(500, 500), std('#bfb7ab')); floor.position.y = -40; floor.rotation.x = -Math.PI / 2;
  scene.add(wall, top, floor);
  const objects = {};
  const mats = { box: std('#c9a46e'), sponge: std('#d9c95a', { roughness: 0.95 }), bottle: std('#6c9a80', { roughness: 0.3 }),
    mug: std('#f3f1ec', { roughness: 0.4, side: THREE.DoubleSide }), egg: std('#e8cba4', { roughness: 0.6 }) };
  for (const name of OBJECTS) {
    const g = new THREE.Group(); g.position.set(...LAYOUT[name].pos); g.rotation.y = LAYOUT[name].yaw;
    g.add(mesh(objectGeometry(name), mats[name], IDS[name]));
    if (name === 'mug') { const h = mesh(handleGeometry(), mats.mug, IDS.handle); h.position.set(MUG.rTop - 0.4, MUG.handle.y, 0); g.add(h); }
    scene.add(g); objects[name] = g;
  }
  const robot = buildDualArm(shadedParts((geo, mat) => mesh(geo, mat, IDS.arm)));
  robot.head.visible = false;
  scene.add(robot.group);
  return { scene, objects, robot, ids };
}

export function toWorld(v) {
  return [(v.z - DUAL.shoulder.z) / 100, v.x / 100, v.y / 100];
}

export function offsetMM(a, b) {
  const d = a.clone().sub(b);
  return [Math.round(d.z * 10), Math.round(d.x * 10), Math.round(d.y * 10)];
}

export function declutter(items, { pad = 3, bounds = null } = {}) {
  const boxes = items.filter(it => it.el.style.display !== 'none' && it.el.isConnected)
    .map(it => { const r = it.el.getBoundingClientRect(); return { it, l: r.left, r: r.right, t: r.top, b: r.bottom }; })
    .sort((a, b) => b.b - a.b);
  const placed = [];
  for (const A of boxes) {
    let dx = 0, dy = 0, down = false;
    if (bounds) { if (A.l < bounds.left) dx = bounds.left - A.l; else if (A.r > bounds.right) dx = bounds.right - A.r; if (A.t < bounds.top) { dy = bounds.top - A.t; down = true; } }
    for (let n = 0; n < 16; n++) {
      const hit = placed.find(P => A.l + dx < P.r + pad && A.r + dx > P.l - pad && A.t + dy < P.b + pad && A.b + dy > P.t - pad);
      if (!hit) break;
      if (!down && bounds && hit.t - pad - (A.b - A.t) < bounds.top) down = true;
      dy = down ? hit.b + pad - A.t : hit.t - pad - A.b;
    }
    if (dx || dy) A.it.el.style.transform += ` translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px)`;
    placed.push({ l: A.l + dx, r: A.r + dx, t: A.t + dy, b: A.b + dy });
  }
}
