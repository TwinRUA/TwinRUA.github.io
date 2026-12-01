import { THREE, inked, shapes, gridLines, lineMaterial, orbit } from './kit.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';

export const MUG = { rBottom: 3.3, rTop: 3.9, h: 8.6, wall: 0.45, floor: 0.7, handle: { radius: 2.3, tube: 0.5, y: 4.4, arc: Math.PI * 1.15 } };
export const BOTTLE = { r: 3.1, h: 12.5, neck: 1.15, neckH: 4.6, shoulder: 3.2 };
export const BOTTLE_TOP = BOTTLE.h + BOTTLE.neckH + 0.6;
export const BOX = { w: 11, h: 7, d: 8 };
export const EGG = { rx: 2.4, ry: 2.4, rz: 3.2 };
export const LAYOUT = {
  box: { pos: [-22, 0, 4], yaw: 0.35 },
  egg: { pos: [-9, 0, 10], yaw: 0.6 },
  bottle: { pos: [4, 0, -5], yaw: 0 },
  mug: { pos: [17, 0, 5], yaw: -1.0 },
};

export const IDS = { box: 1, egg: 2, bottle: 3, mug: 4, handle: 5, arm: 15 };
export const ARM = { base: new THREE.Vector3(-8, 0, -19), shoulder: new THREE.Vector3(-8, 10, -19), L1: 21, L2: 21 };

export const GRIP = { palm: [12, 3.6, 4.4], finger: [1, 5.2, 3.0], palmY: -2.8, fingerY: -7.2 };

export const CAMERA = { fov: 30, aspect: 4 / 3, target: [-2, 5, 2], azimuth: -6, elevation: 28, distance: 84 };

export function robotCamera() {
  const cam = new THREE.PerspectiveCamera(CAMERA.fov, CAMERA.aspect, 1, 600);
  orbit(cam, CAMERA);
  cam.updateProjectionMatrix();
  cam.updateMatrixWorld();
  return cam;
}

export const mugRadius = y => MUG.rBottom + (MUG.rTop - MUG.rBottom) * Math.min(Math.max(y / MUG.h, 0), 1);

export function ikElbow(S, W, L1, L2) {
  const d = S.distanceTo(W), u = W.clone().sub(S).normalize();
  const a = (L1 * L1 - L2 * L2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(L1 * L1 - a * a, 0));
  const up = new THREE.Vector3(0, 1, 0);
  const perp = up.sub(u.clone().multiplyScalar(up.dot(u))).normalize();
  return S.clone().add(u.multiplyScalar(a)).add(perp.multiplyScalar(h));
}

function buildArm(f) {

  const group = new THREE.Group();
  const base = f.base(); base.position.set(ARM.base.x, 0, ARM.base.z);
  const pedH = ARM.shoulder.y - 1.4;
  const ped = f.cyl(3.1, pedH, 'white'); ped.position.set(ARM.base.x, 1.4 + pedH / 2, ARM.base.z);
  const upper = f.link(2.5, ARM.L1, 'arm'), fore = f.link(2.1, ARM.L2, 'arm');
  const drum = (r, len) => { const g = new THREE.Group(); g.add(f.cyl(r, len, 'white'), f.cyl(r * 0.7, len + 0.7, 'dark')); return g; };
  const js = drum(3.0, 6.4), je = drum(2.7, 5.6), jw = drum(2.0, 4.6);
  js.position.copy(ARM.shoulder);
  const grip = new THREE.Group();
  const palm = f.box(...GRIP.palm, 'palm'); palm.position.y = GRIP.palmY;
  const fa = f.box(...GRIP.finger, 'finger'), fb = f.box(...GRIP.finger, 'finger');
  fa.position.y = fb.position.y = GRIP.fingerY;
  grip.add(palm, fa, fb);
  group.add(base, ped, upper, fore, js, je, jw, grip);
  const Y = new THREE.Vector3(0, 1, 0), W = new THREE.Vector3(), E = new THREE.Vector3(), N = new THREE.Vector3(), Q = new THREE.Quaternion();
  const state = { W, E, yaw: 0, open: 8 };

  function set(w, yaw = 0, open = 8) {
    const S = ARM.shoulder;
    W.copy(w);
    const max = ARM.L1 + ARM.L2 - 0.05;
    if (W.distanceTo(S) > max) W.copy(S).addScaledVector(W.clone().sub(S).normalize(), max);
    E.copy(ikElbow(S, W, ARM.L1, ARM.L2));
    upper.position.copy(S).add(E).multiplyScalar(0.5); upper.quaternion.setFromUnitVectors(Y, E.clone().sub(S).normalize());
    fore.position.copy(E).add(W).multiplyScalar(0.5); fore.quaternion.setFromUnitVectors(Y, W.clone().sub(E).normalize());

    N.set(W.z - S.z, 0, -(W.x - S.x)); if (N.lengthSq() < 1e-6) N.set(1, 0, 0); N.normalize();
    Q.setFromUnitVectors(Y, N);
    js.quaternion.copy(Q); je.quaternion.copy(Q); jw.quaternion.copy(Q);
    je.position.copy(E); jw.position.copy(W);
    grip.position.copy(W); grip.rotation.set(0, yaw, 0);
    const fx = open / 2 + GRIP.finger[0] / 2;
    fa.position.x = -fx; fb.position.x = fx;
    state.yaw = yaw; state.open = open;
  }
  set(new THREE.Vector3(-6, 26, -8));
  return { group, grip, set, state };
}

function twinFactory(stage) {
  const armCol = '#f7f6fa', armDark = '#6e7380';
  return {
    base: () => inked(stage, shapes.axial({ rBottom: 5.4, rTop: 4.8, h: 1.4 }), { color: armDark }),
    cyl: (r, h, kind) => inked(stage, new THREE.CylinderGeometry(r, r, h, 36), { color: kind === 'dark' ? armDark : armCol }),
    link: (r, len) => inked(stage, new THREE.CapsuleGeometry(r, len, 6, 20), { color: armCol, edges: 0 }),
    box: (w, h, d, kind) => inked(stage, kind === 'finger' ? shapes.finger(w, h, d) : shapes.gripperBody(w, h, d), { color: kind === 'finger' ? armDark : armCol }),
  };
}

export function buildTwin(stage, { table = true } = {}) {
  const root = new THREE.Group();
  if (table) {
    const t = inked(stage, new THREE.BoxGeometry(84, 2, 50), { color: 'table', outline: 1.4, edges: 1 });
    t.position.y = -1; root.add(t);
    root.add(gridLines(stage, { w: 80, d: 46, step: 4, width: 0.8 }));
  }
  const objects = {}, drawings = {}, pick = [];
  const place = name => { const g = new THREE.Group(); g.position.set(...LAYOUT[name].pos); g.rotation.y = LAYOUT[name].yaw; g.name = name; root.add(g); objects[name] = g; return g; };
  const tag = (name, d) => { d.userData.parts.fill.userData.part = name; pick.push(d.userData.parts.fill); drawings[name] = d; return d; };
  place('box').add(tag('box', inked(stage, shapes.box(BOX.w, BOX.h, BOX.d), { color: 'yellow' })));
  place('egg').add(tag('egg', inked(stage, shapes.ellipsoid(EGG), { color: 'peach', edges: 0 })));
  place('bottle').add(tag('bottle', inked(stage, shapes.bottle(BOTTLE), { color: 'mint', edgeAngle: 50 })));
  const mug = place('mug');
  mug.add(tag('mug', inked(stage, shapes.cup({ ...MUG }), { color: 'lavender', edgeAngle: 40 })));
  const handle = tag('handle', inked(stage, shapes.handle(MUG.handle), { color: 'lavender', edges: 0 }));
  handle.position.set(MUG.rTop - 0.4, MUG.handle.y, 0);
  mug.add(handle);
  const arm = buildArm(twinFactory(stage));
  root.add(arm.group);
  return { root, objects, drawings, pick, arm };
}

export function partFromHit(hit, objects) {
  const part = hit.object.userData.part;
  if (part === 'mug') {
    const p = objects.mug.worldToLocal(hit.point.clone());
    const r = Math.hypot(p.x, p.z);
    return (p.y > MUG.h - 0.08 || r < mugRadius(p.y) - MUG.wall * 0.6) ? 'mug-opening' : 'mug-body';
  }
  if (part === 'bottle') {
    const p = objects.bottle.worldToLocal(hit.point.clone());
    return p.y > BOTTLE.h - 0.6 ? 'bottle-neck' : 'bottle';
  }
  return part;
}

function loop(out, n, f) {
  for (let i = 0; i < n; i++) out.push(...f(i / n * Math.PI * 2), ...f((i + 1) / n * Math.PI * 2));
}

export function cagePositions(kind, { half = null } = {}) {
  const P = [];

  const keep = a => half == null || Math.cos(a - half) > -0.05;
  const arc = (n, f, a0 = 0, a1 = Math.PI * 2) => { for (let i = 0; i < n; i++) { const u = a0 + (a1 - a0) * i / n, v = a0 + (a1 - a0) * (i + 1) / n; if (keep((u + v) / 2)) P.push(...f(u), ...f(v)); } };
  if (kind === 'box') {
    const { w, h, d } = BOX, x = w / 2, z = d / 2;
    const c = [[-x, 0, -z], [x, 0, -z], [x, 0, z], [-x, 0, z]];
    for (let i = 0; i < 4; i++) { const a = c[i], b = c[(i + 1) % 4]; P.push(...a, ...b, a[0], h, a[2], b[0], h, b[2], a[0], 0, a[2], a[0], h, a[2]); }
  } else if (kind === 'egg') {
    const { rx, ry, rz } = EGG;
    arc(40, a => [rx * Math.cos(a), ry, rz * Math.sin(a)]);
    arc(40, a => [rx * Math.cos(a), ry + ry * Math.sin(a), 0]);
    arc(40, a => [0, ry + ry * Math.sin(a), rz * Math.cos(a)]);
  } else if (kind === 'mug') {
    const { rTop, rBottom, h, wall, handle } = MUG;
    arc(48, a => [rTop * Math.cos(a), h, rTop * Math.sin(a)]);
    arc(48, a => [(rTop - wall) * Math.cos(a), h, (rTop - wall) * Math.sin(a)]);
    arc(48, a => [rBottom * Math.cos(a), 0, rBottom * Math.sin(a)]);
    for (let k = 0; k < 8; k++) { const a = k / 8 * Math.PI * 2 + Math.PI / 8; if (keep(a)) P.push(rBottom * Math.cos(a), 0, rBottom * Math.sin(a), rTop * Math.cos(a), h, rTop * Math.sin(a)); }
    if (half == null) { const cx = rTop - 0.4, n = 18; for (let i = 0; i < n; i++) { const u = -handle.arc / 2 + handle.arc * i / n, v = -handle.arc / 2 + handle.arc * (i + 1) / n; P.push(cx + handle.radius * Math.cos(u), handle.y + handle.radius * Math.sin(u), 0, cx + handle.radius * Math.cos(v), handle.y + handle.radius * Math.sin(v), 0); } }
  } else if (kind === 'handle') {
    const { rTop, handle } = MUG, cx = rTop - 0.4;
    for (const R of [handle.radius - handle.tube, handle.radius + handle.tube]) {
      const n = 22;
      for (let i = 0; i < n; i++) { const u = -handle.arc / 2 + handle.arc * i / n, v = -handle.arc / 2 + handle.arc * (i + 1) / n; P.push(cx + R * Math.cos(u), handle.y + R * Math.sin(u), 0, cx + R * Math.cos(v), handle.y + R * Math.sin(v), 0); }
    }
  } else if (kind === 'bottle') {
    const { r, h, neck, neckH, shoulder } = BOTTLE;
    arc(44, a => [r * Math.cos(a), 0, r * Math.sin(a)]);
    arc(44, a => [r * Math.cos(a), h - shoulder, r * Math.sin(a)]);
    arc(24, a => [neck * Math.cos(a), h, neck * Math.sin(a)]);
    arc(24, a => [neck * 1.12 * Math.cos(a), BOTTLE_TOP, neck * 1.12 * Math.sin(a)]);
    for (let k = 0; k < 6; k++) {
      const a = k / 6 * Math.PI * 2 + 0.3; if (!keep(a)) continue;
      const c = Math.cos(a), s = Math.sin(a);
      P.push(r * c, 0, r * s, r * c, h - shoulder, r * s);
      P.push(r * c, h - shoulder, r * s, neck * c, h, neck * s);
      P.push(neck * c, h, neck * s, neck * c, h + neckH, neck * s);
    }
  }
  return P;
}

export function segments(stage, positions, { col = 'fig-ink', width = 1.4, dashed = false, dashSize = 0.55, gapSize = 0.4, xray = false, opacity = 1 } = {}) {
  const g = new LineSegmentsGeometry().setPositions(positions);
  const m = lineMaterial(stage, { col, width, dashed, dashSize, gapSize, opacity });
  m.transparent = true;
  if (xray) { m.depthTest = false; m.depthWrite = false; }
  const l = new LineSegments2(g, m);
  if (dashed) l.computeLineDistances();
  if (xray) l.renderOrder = 30;
  return l;
}

function noiseTexture(base, amount = 18, size = 256) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d'); g.fillStyle = base; g.fillRect(0, 0, size, size);
  const img = g.getImageData(0, 0, size, size);
  let s = 7; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < img.data.length; i += 4) { const n = (rnd() - 0.5) * amount; img.data[i] += n; img.data[i + 1] += n; img.data[i + 2] += n; }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(3, 2);
  return t;
}

export const WALL = '#e6e0d6';

export function buildPhoto() {
  const scene = new THREE.Scene();
  const ids = [];
  const std = (c, extra = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.75, metalness: 0, ...extra });
  const mesh = (geo, mat, id = 0) => { const m = new THREE.Mesh(geo, mat); m.castShadow = true; m.receiveShadow = true; ids.push([m, id]); return m; };
  scene.add(new THREE.HemisphereLight('#ffffff', '#a99f92', 1.5));
  const sun = new THREE.DirectionalLight('#fff3e2', 2.6);
  sun.position.set(-28, 52, 30); sun.castShadow = true;
  Object.assign(sun.shadow.camera, { left: -50, right: 50, top: 40, bottom: -40, near: 1, far: 140 });
  sun.shadow.mapSize.set(1024, 1024); sun.shadow.radius = 4; sun.shadow.bias = -0.0005;
  scene.add(sun);
  const wall = mesh(new THREE.PlaneGeometry(400, 200), std(WALL)); wall.position.set(0, 30, -45); wall.castShadow = false;
  const top = mesh(new THREE.BoxGeometry(110, 3, 62), std('#d2cbc0', { map: noiseTexture('#d2cbc0') })); top.position.y = -1.5; top.castShadow = false;
  const floor = mesh(new THREE.PlaneGeometry(400, 200), std('#bfb7ab')); floor.position.y = -30; floor.rotation.x = -Math.PI / 2; floor.castShadow = false;
  scene.add(wall, top, floor);
  const objects = {};
  const place = name => { const g = new THREE.Group(); g.position.set(...LAYOUT[name].pos); g.rotation.y = LAYOUT[name].yaw; scene.add(g); objects[name] = g; return g; };
  place('box').add(mesh(shapes.box(BOX.w, BOX.h, BOX.d), std('#c9a46e'), IDS.box));
  place('egg').add(mesh(shapes.ellipsoid(EGG), std('#e8cba4', { roughness: 0.6 }), IDS.egg));
  place('bottle').add(mesh(shapes.bottle(BOTTLE), std('#6c9a80', { roughness: 0.25, transparent: true, opacity: 0.93 }), IDS.bottle));
  const ceramic = std('#f3f1ec', { roughness: 0.4, side: THREE.DoubleSide });
  const mug = place('mug');
  mug.add(mesh(shapes.cup({ ...MUG }), ceramic, IDS.mug));
  const h = mesh(shapes.handle(MUG.handle), ceramic, IDS.handle); h.position.set(MUG.rTop - 0.4, MUG.handle.y, 0); mug.add(h);
  const white = std('#ececef', { roughness: 0.5 }), dark = std('#5a606b', { roughness: 0.5 });
  const arm = buildArm({
    base: () => { const g = new THREE.CylinderGeometry(4.8, 5.4, 1.4, 40); g.translate(0, 0.7, 0); return mesh(g, dark, IDS.arm); },
    cyl: (r, hh, kind) => mesh(new THREE.CylinderGeometry(r, r, hh, 36), kind === 'dark' ? dark : white, IDS.arm),
    link: (r, len) => mesh(new THREE.CapsuleGeometry(r, len, 6, 20), white, IDS.arm),
    box: (w, hh, d, kind) => mesh(kind === 'finger' ? shapes.finger(w, hh, d) : shapes.gripperBody(w, hh, d), kind === 'finger' ? std('#4d525b') : white, IDS.arm),
  });
  scene.add(arm.group);
  return { scene, objects, arm, ids };
}

const ID_VS = 'void main(){ gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';
const ID_FS = 'uniform float id; void main(){ gl_FragColor = vec4(id * 16.0 / 255.0, 0.0, 0.0, 1.0); }';
const QUAD_VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const QUAD_FS = `
uniform sampler2D map; uniform sampler2D ids; uniform vec2 px; uniform float sel; uniform float sel2; uniform float hl; uniform vec3 tint; uniform vec3 ink;
varying vec2 vUv;
float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float idAt(vec2 uv){ return floor(texture2D(ids, uv).r * 255.0 / 16.0 + 0.5); }
float isSel(vec2 uv){ float i = idAt(uv); return (abs(i - sel) < 0.5 || abs(i - sel2) < 0.5) ? 1.0 : 0.0; }
void main(){
  vec4 c = texture2D(map, vUv);
  vec2 cell = floor(vUv / px);
  c.rgb += (hash(cell) - 0.5) * 0.045;
  float v = smoothstep(1.25, 0.35, length(vUv - 0.5));
  c.rgb *= mix(0.86, 1.0, v);
  if (hl > 0.001) {
    float m = isSel(vUv);
    float n = isSel(vUv + vec2(px.x, 0.0)) + isSel(vUv - vec2(px.x, 0.0)) + isSel(vUv + vec2(0.0, px.y)) + isSel(vUv - vec2(0.0, px.y));
    float edge = m * step(n, 3.5);
    c.rgb = mix(c.rgb, mix(c.rgb, vec3(0.93), 0.22), (1.0 - m) * hl);
    c.rgb = mix(c.rgb, tint, m * 0.42 * hl);
    c.rgb = mix(c.rgb, ink, edge * hl);
  }
  gl_FragColor = vec4(c.rgb, 1.0);
  #include <colorspace_fragment>
}`;

export function createPixelView(renderer, { pixel = 3, tint = '#cf927a', ink = '#49505d' } = {}) {
  const opts = { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: true };
  const rt = new THREE.WebGLRenderTarget(4, 4, opts); rt.texture.colorSpace = THREE.SRGBColorSpace;
  const idRt = new THREE.WebGLRenderTarget(4, 4, opts);
  const idMats = new Map();
  const idMat = id => { if (!idMats.has(id)) idMats.set(id, new THREE.ShaderMaterial({ uniforms: { id: { value: id } }, vertexShader: ID_VS, fragmentShader: ID_FS, side: THREE.DoubleSide })); return idMats.get(id); };
  const quadMat = new THREE.ShaderMaterial({
    uniforms: { map: { value: rt.texture }, ids: { value: idRt.texture }, px: { value: new THREE.Vector2(0.01, 0.01) }, sel: { value: -1 }, sel2: { value: -1 }, hl: { value: 0 },
      tint: { value: new THREE.Color(tint) }, ink: { value: new THREE.Color(ink) } },
    vertexShader: QUAD_VS, fragmentShader: QUAD_FS, depthTest: false, depthWrite: false,
  });
  const quad = new THREE.Scene(); quad.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), quadMat));
  const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const wall = new THREE.Color(WALL), black = new THREE.Color(0);
  const size = { w: 4, h: 4 };
  let buf = new Uint8Array(64);
  const hist = new Int32Array(16);
  return {
    rt, idRt, size,
    resize(cssW, cssH) {
      size.w = Math.max(2, Math.round(cssW / pixel)); size.h = Math.max(2, Math.round(cssH / pixel));
      rt.setSize(size.w, size.h); idRt.setSize(size.w, size.h);
      quadMat.uniforms.px.value.set(1 / size.w, 1 / size.h);
      buf = new Uint8Array(size.w * size.h * 4);
    },
    render(photo, camera) {
      renderer.setRenderTarget(rt); renderer.setClearColor(wall, 1); renderer.clear(); renderer.render(photo.scene, camera);
      renderer.setRenderTarget(null);
    },
    renderIds(photo, camera, { hide = [] } = {}) {
      const saved = photo.ids.map(([m]) => m.material);
      photo.ids.forEach(([m, id]) => { m.material = idMat(id); });
      const vis = hide.map(o => o.visible); hide.forEach(o => { o.visible = false; });
      const shadows = renderer.shadowMap.enabled; renderer.shadowMap.enabled = false;
      renderer.setRenderTarget(idRt); renderer.setClearColor(black, 1); renderer.clear(); renderer.render(photo.scene, camera);
      renderer.setRenderTarget(null);
      renderer.shadowMap.enabled = shadows;
      hide.forEach((o, i) => { o.visible = vis[i]; });
      photo.ids.forEach(([m], i) => { m.material = saved[i]; });
    },
    count() {
      renderer.readRenderTargetPixels(idRt, 0, 0, size.w, size.h, buf);
      hist.fill(0);
      for (let i = 0; i < buf.length; i += 4) hist[Math.min(15, Math.round(buf[i] / 16))]++;
      return Int32Array.from(hist);
    },
    highlight(id, amount = 1, id2 = -1) { quadMat.uniforms.sel.value = id; quadMat.uniforms.sel2.value = id2; quadMat.uniforms.hl.value = amount; },
    draw(x, y, w, h) {
      renderer.setRenderTarget(null);
      renderer.setViewport(x, y, w, h); renderer.setScissor(x, y, w, h); renderer.setScissorTest(true);
      renderer.render(quad, quadCam);
      renderer.setScissorTest(false);
    },
    dispose() { rt.dispose(); idRt.dispose(); idMats.forEach(m => m.dispose()); quadMat.dispose(); },
  };
}

export function addStyles(name) {
  const href = new URL(`./${name}.css`, import.meta.url).href;
  if ([...document.querySelectorAll('link[rel=stylesheet]')].some(l => l.href === href)) return;
  const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = href; document.head.append(l);
}

export const PROV_ICON = {
  obs: '<svg viewBox="-8 -8 16 16" aria-hidden="true"><circle r="6" fill="#b8d9cf" stroke="#49505d" stroke-width="1.1"/></svg>',
  asm: '<svg viewBox="-8 -8 16 16" aria-hidden="true"><circle r="6" fill="#ffffff" stroke="#49505d" stroke-width="1.1"/><path d="M0 -6A6 6 0 0 1 0 6Z" fill="#f2dfa1"/><circle r="6" fill="none" stroke="#49505d" stroke-width="1.1"/></svg>',
  unobs: '<svg viewBox="-8 -8 16 16" aria-hidden="true"><circle r="6" fill="#ffffff" stroke="#8b8894" stroke-width="1.1" stroke-dasharray="2 2"/></svg>',
};
export const PROV_WORD = { obs: 'observed', asm: 'assumed', unobs: 'unobserved' };
