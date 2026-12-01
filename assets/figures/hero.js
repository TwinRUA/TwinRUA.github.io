import { THREE, createFigure, createStage, inked, shapes, setOpacity, gridLines, triad, link, orbit, fitDistance,
  phase, ease, easeOutBack, lerp, color } from './kit.js';

const MUG = { rBottom: 3.3, rTop: 3.9, h: 8.6, wall: 0.45 };
const BOTTLE = { r: 3.1, h: 12.5, neck: 1.15, neckH: 4.6, shoulder: 3.2 };

function ikElbow(S, W, L1, L2) {
  const d = S.distanceTo(W), u = W.clone().sub(S).normalize();
  const a = (L1 * L1 - L2 * L2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(L1 * L1 - a * a, 0));
  const up = new THREE.Vector3(0, 1, 0);
  const perp = up.sub(u.clone().multiplyScalar(up.dot(u))).normalize();
  return S.clone().add(u.multiplyScalar(a)).add(perp.multiplyScalar(h));
}

function armParts(B, S, E, W) {
  const up = new THREE.Vector3(0, 1, 0), parts = [];
  const put = (geo, pos, rgb, twin, quat = null) => parts.push({ geo, pos: pos.clone(), quat, rgb, twin });
  const between = (a, b, r, rgb, twin) => {
    const L = a.distanceTo(b);
    put(new THREE.CapsuleGeometry(r, L, 6, 24), a.clone().add(b).multiplyScalar(0.5), rgb, twin, new THREE.Quaternion().setFromUnitVectors(up, b.clone().sub(a).normalize()));
  };
  const cyl = (rTop, rBottom, h, centre, rgb, twin) => put(new THREE.CylinderGeometry(rTop, rBottom, h, 36), centre, rgb, twin);

  const DARK = '#6e7380', WHITE = '#f7f6fa';
  const n = new THREE.Vector3(W.z - S.z, 0, -(W.x - S.x)).normalize(), qn = new THREE.Quaternion().setFromUnitVectors(up, n);
  const drum = (c, r, len) => {
    put(new THREE.CylinderGeometry(r, r, len, 36), c, 'link', WHITE, qn);
    put(new THREE.CylinderGeometry(r * 0.7, r * 0.7, len + 0.7, 28), c, 'dark', DARK, qn);
  };
  cyl(4.4, 5.0, 1.4, new THREE.Vector3(B.x, 0.7, B.z), 'dark', DARK);
  cyl(3.4, 3.4, 1.0, new THREE.Vector3(B.x, 1.9, B.z), 'dark', DARK);
  cyl(2.8, 2.8, S.y - 2.4, new THREE.Vector3(B.x, 2.4 + (S.y - 2.4) / 2, B.z), 'link', WHITE);
  drum(S, 2.8, 5.8);
  between(S, E, 2.2, 'link', 'link');
  drum(E, 2.5, 5.2);
  between(E, W, 1.8, 'link', 'link');
  drum(W, 1.9, 4.2);
  cyl(1.5, 1.5, 1.6, W.clone().add(new THREE.Vector3(0, -1.9, 0)), 'dark', DARK);
  cyl(1.9, 1.9, 0.7, W.clone().add(new THREE.Vector3(0, -3.0, 0)), 'link', WHITE);
  put(shapes.gripperBody(6.4, 2.6, 2.8), W.clone().add(new THREE.Vector3(0, -4.7, 0)), 'link', WHITE);
  put(new THREE.BoxGeometry(1.8, 1.3, 1.5), W.clone().add(new THREE.Vector3(0, -4.4, 2.2)), 'dark', 'blue');
  for (const dx of [-2.0, 2.0]) put(shapes.finger(0.75, 4.2, 1.8), W.clone().add(new THREE.Vector3(dx, -8.0, 0)), 'dark', DARK);
  return parts;
}

function noiseTexture(base, amount = 18, size = 256) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const g = c.getContext('2d'); g.fillStyle = base; g.fillRect(0, 0, size, size);
  const img = g.getImageData(0, 0, size, size);
  for (let i = 0; i < img.data.length; i += 4) { const n = (Math.random() - 0.5) * amount; img.data[i] += n; img.data[i + 1] += n; img.data[i + 2] += n; }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(3, 2);
  return t;
}

function buildPhoto(robotPts) {
  const scene = new THREE.Scene();
  const std = (c, extra = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.75, metalness: 0, ...extra });
  const add = (geo, mat, pos = [0, 0, 0], rotY = 0, shadow = true) => {
    const m = new THREE.Mesh(geo, mat); m.position.set(...pos); m.rotation.y = rotY; m.castShadow = shadow; m.receiveShadow = true; scene.add(m); return m;
  };
  scene.add(new THREE.HemisphereLight('#ffffff', '#a99f92', 1.5));
  const sun = new THREE.DirectionalLight('#fff3e2', 2.6);
  sun.position.set(-28, 52, 30); sun.castShadow = true;
  Object.assign(sun.shadow.camera, { left: -50, right: 50, top: 40, bottom: -40, near: 1, far: 140 });
  sun.shadow.mapSize.set(1024, 1024); sun.shadow.radius = 4; sun.shadow.bias = -0.0005;
  scene.add(sun);
  add(new THREE.PlaneGeometry(400, 200), std('#e6e0d6'), [0, 30, -45], 0, false);
  add(new THREE.BoxGeometry(110, 3, 62), std('#d2cbc0', { map: noiseTexture('#d2cbc0') }), [0, -1.5, 0], 0, false);
  add(new THREE.PlaneGeometry(400, 200), std('#bfb7ab'), [0, -30, 0], 0, false).rotation.x = -Math.PI / 2;
  add(shapes.box(11, 7, 8), std('#c9a46e'), [-22, 0, 4], 0.35);
  add(shapes.ellipsoid({ rx: 2.4, ry: 2.4, rz: 3.2 }), std('#e8cba4', { roughness: 0.6 }), [-9, 0, 10], 0.6);
  add(shapes.bottle(BOTTLE), std('#6c9a80', { roughness: 0.25, transparent: true, opacity: 0.93 }), [4, 0, -5]);
  const mug = new THREE.Group();
  const ceramic = std('#f3f1ec', { roughness: 0.4 });
  const body = new THREE.Mesh(shapes.cup(MUG), ceramic); body.castShadow = body.receiveShadow = true; mug.add(body);
  const h = new THREE.Mesh(shapes.handle({ radius: 2.3, tube: 0.5 }), ceramic); h.position.set(MUG.rTop - 0.4, 4.4, 0); h.castShadow = true; mug.add(h);
  mug.position.set(17, 0, 5); mug.rotation.y = -0.6; scene.add(mug);

  const mats = { link: std('#ececef', { roughness: 0.5 }), joint: std('#5a606b', { roughness: 0.5 }), dark: std('#4d525b', { roughness: 0.5 }), base: std('#868b95') };
  for (const p of robotPts) { const m = add(p.geo, mats[p.rgb]); m.position.copy(p.pos); if (p.quat) m.quaternion.copy(p.quat); }
  return scene;
}

const COMPOSITE_FS = `
uniform sampler2D map; uniform vec2 px; varying vec2 vUv;
float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main(){
  vec4 c = texture2D(map, vUv);
  vec2 cell = floor(vUv / px);
  c.rgb += (hash(cell) - 0.5) * 0.045;
  float v = smoothstep(1.25, 0.35, length(vUv - 0.5));
  c.rgb *= mix(0.86, 1.0, v);
  gl_FragColor = vec4(c.rgb, 1.0);
  #include <colorspace_fragment>
}`;

export function mount(el, options = {}) {
  const fig = createFigure(el, { duration: 9, autoplay: options.autoplay ?? true, label: 'Hero figure', posterT: 1 });
  let stage;
  try { stage = createStage(fig, { fov: 26, aspect: { wide: 2, narrow: 0.8, breakpoint: 640 } }); }
  catch (err) { fig.fail(err); return; }
  const { renderer, scene: twin, camera, labels } = stage;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.autoClear = false;

  const mountArm = (bx, bz, W) => {
    const B = new THREE.Vector3(bx, 0, bz), S = new THREE.Vector3(bx, 9, bz);
    return armParts(B, S, ikElbow(S, W, 17, 17), W);
  };
  const arm = [...mountArm(-26, -17, new THREE.Vector3(-19, 20.5, 3)), ...mountArm(33, -17, new THREE.Vector3(17, 21, 5))];
  const photo = buildPhoto(arm);

  const table = inked(stage, new THREE.BoxGeometry(110, 3, 62), { color: 'table', outline: 1.4, edges: 1 });
  table.position.y = -1.5; twin.add(table);
  const grid = gridLines(stage, { w: 108, d: 60, step: 4, width: 0.8 }); twin.add(grid);
  const robot = new THREE.Group(); twin.add(robot);
  for (const p of arm) {
    const o = inked(stage, p.geo, { color: p.twin === 'link' ? '#f7f6fa' : p.twin, edges: p.geo.type === 'BoxGeometry' || p.geo.type === 'CylinderGeometry' ? 1.1 : 0 });
    o.position.copy(p.pos); if (p.quat) o.quaternion.copy(p.quat); robot.add(o);
  }

  const objects = [];
  const place = (obj, pos, rotY = 0) => { const g = new THREE.Group(); g.position.set(...pos); g.rotation.y = rotY; g.add(obj); twin.add(g); return g; };
  const box = place(inked(stage, shapes.box(11, 7, 8), { color: 'yellow' }), [-22, 0, 4], 0.35);
  const eggObj = place(inked(stage, shapes.ellipsoid({ rx: 2.4, ry: 2.4, rz: 3.2 }), { color: 'peach', edges: 0 }), [-9, 0, 10], 0.6);
  const bottleObj = place(inked(stage, shapes.bottle(BOTTLE), { color: 'mint', edgeAngle: 50 }), [4, 0, -5]);
  const mug = new THREE.Group(); mug.position.set(17, 0, 5); mug.rotation.y = -0.6; twin.add(mug);
  const solid = inked(stage, shapes.axial({ rBottom: MUG.rBottom, rTop: MUG.rTop, h: MUG.h }), { color: 'lavender' }); mug.add(solid);
  const hollow = inked(stage, shapes.cup(MUG), { color: 'lavender', edgeAngle: 40 }); mug.add(hollow);
  const cutter = inked(stage, shapes.axial({ rBottom: MUG.rBottom - MUG.wall, rTop: MUG.rTop - MUG.wall, h: MUG.h - 0.7 }), { color: 'peach', dashed: true, edges: 1.4 }); mug.add(cutter);
  const handleObj = inked(stage, shapes.handle({ radius: 2.3, tube: 0.5 }), { color: 'lavender', edges: 0 });
  const handle = new THREE.Group(); handle.add(handleObj); mug.add(handle);

  const triads = [box, eggObj, bottleObj, mug].map(p => { const t = triad(stage, 3.2, 1.8); p.add(t); return t; });

  const lab = (html, anchor, dy = -10) => labels.add({ html, anchor, offset: [0, dy] });
  const anchors = { box: new THREE.Object3D(), egg: new THREE.Object3D(), bottle: new THREE.Object3D(), mug: new THREE.Object3D() };
  anchors.box.position.set(0, 8, 0); box.add(anchors.box);
  anchors.egg.position.set(0, 5.4, 0); eggObj.add(anchors.egg);
  anchors.bottle.position.set(0, 18.5, 0); bottleObj.add(anchors.bottle);
  anchors.mug.position.set(1, 9.6, 0); mug.add(anchors.mug);
  const L = {
    box: lab('<b>box</b><span>pose · size</span>', anchors.box),
    egg: lab('<b>ellipsoid</b><span>pose · radii</span>', anchors.egg),
    bottle: lab('<b>axial</b><span>pose · profile</span>', anchors.bottle),
    mug: lab('<b>axial − cut ∪ handle</b><span>opening · handle</span>', anchors.mug),
  };
  const subs = Object.values(L);

  const divider = document.createElement('div'); divider.className = 'hero-divider';
  const knob = document.createElement('button'); knob.type = 'button'; knob.className = 'hero-knob'; knob.innerHTML = '⇔';
  knob.setAttribute('role', 'slider'); knob.setAttribute('aria-label', 'Divider between the camera image and the twin');
  knob.setAttribute('aria-valuemin', '0'); knob.setAttribute('aria-valuemax', '100');
  divider.append(knob);
  const grain = document.createElement('div'); grain.className = 'hero-grain';
  const left = document.createElement('span'); left.className = 'hero-side left'; left.innerHTML = 'RGB<span class="long"> · what the camera gives</span>';
  const right = document.createElement('span'); right.className = 'hero-side right'; right.innerHTML = 'twin<span class="long"> · what the agent can query</span>';
  fig.live.append(grain, divider, left, right);

  let split = 1, userSplit = null;
  const setUser = v => { userSplit = Math.min(1, Math.max(0, v)); fig.invalidate(); };
  knob.addEventListener('keydown', e => {
    const cur = userSplit ?? split, k = { ArrowLeft: -0.05, ArrowDown: -0.05, ArrowRight: 0.05, ArrowUp: 0.05 }[e.key];
    if (k) { setUser(cur + k); e.preventDefault(); }
    if (e.key === 'Home') { setUser(0); e.preventDefault(); }
    if (e.key === 'End') { setUser(1); e.preventDefault(); }
  });
  let dragging = false;
  const fromEvent = e => { const r = fig.live.getBoundingClientRect(); setUser((e.clientX - r.left) / r.width); };
  fig.live.addEventListener('pointerdown', e => { if (e.button !== 0) return; dragging = true; fig.live.setPointerCapture(e.pointerId); fromEvent(e); });
  fig.live.addEventListener('pointermove', e => { if (dragging) fromEvent(e); });
  fig.live.addEventListener('pointerup', () => { dragging = false; });
  fig.live.addEventListener('pointercancel', () => { dragging = false; });

  const rt = new THREE.WebGLRenderTarget(4, 4, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: true });
  rt.texture.colorSpace = THREE.SRGBColorSpace;
  const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quadMat = new THREE.ShaderMaterial({
    uniforms: { map: { value: rt.texture }, px: { value: new THREE.Vector2(0.01, 0.01) } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: COMPOSITE_FS, depthTest: false, depthWrite: false,
  });
  const quad = new THREE.Scene(); quad.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), quadMat));
  const PIXEL = 3;
  const target = new THREE.Vector3(4, 7, -4);
  let narrow = false;
  stage.onResize(({ width, height }) => {
    rt.setSize(Math.max(2, Math.round(width / PIXEL)), Math.max(2, Math.round(height / PIXEL)));
    quadMat.uniforms.px.value.set(PIXEL / width, PIXEL / height);
    narrow = width / height < 1.2;
    for (const l of subs) l.el.classList.toggle('small', narrow);
  });

  const wall = color('#e6e0d6');
  const labelPos = new THREE.Vector3();
  fig.onFrame(({ t }) => {

    split = userSplit ?? (t < 0.5 ? lerp(1, 0.04, ease(phase(t, 0.02, 0.15))) : lerp(0.04, 0.5, ease(phase(t, 0.88, 0.98))));
    const pBox = phase(t, 0.14, 0.26), pEgg = phase(t, 0.22, 0.32), pBottle = phase(t, 0.30, 0.46), pMug = phase(t, 0.44, 0.54);
    const pCut = phase(t, 0.53, 0.68), pHandle = phase(t, 0.72, 0.84), pMeta = phase(t, 0.86, 0.97);
    box.position.y = 7 * (1 - easeOutBack(pBox)) * (pBox > 0 ? 1 : 0); setOpacity(box.children[0], ease(pBox * 2));
    eggObj.scale.setScalar(Math.max(easeOutBack(pEgg), 0.001)); setOpacity(eggObj.children[0], ease(pEgg * 3));
    bottleObj.scale.set(1, Math.max(ease(pBottle), 0.001), 1); setOpacity(bottleObj.children[0], ease(pBottle * 3));
    const cut = pCut >= 1;
    solid.scale.set(1, Math.max(ease(pMug), 0.001), 1);
    setOpacity(solid, cut ? 0 : ease(pMug * 3)); setOpacity(hollow, cut ? 1 : 0);
    cutter.position.y = lerp(MUG.h + 7, 0.7, ease(pCut));
    setOpacity(cutter, pCut > 0 && t < 0.74 ? Math.min(1, pCut * 4) * (1 - phase(t, 0.68, 0.74)) : 0);
    handle.position.set(MUG.rTop - 0.4 + 6 * (1 - ease(pHandle)), 4.4, 0); setOpacity(handle, ease(pHandle * 2));
    triads.forEach(tr => setOpacity(tr, pMeta));
    const done = { box: pBox, egg: pEgg, bottle: pBottle, mug: cut ? 1 : 0 };
    for (const [k, l] of Object.entries(L)) l.opacity = ease((done[k] - 0.5) * 2);
    L.mug.html = pHandle > 0.6 ? '<b>axial − cut ∪ handle</b><span>opening · handle</span>' : cut ? '<b>axial − cut</b><span>opening</span>' : '<b>axial</b><span>pose · size</span>';
    if (!cut && pMug > 0.5) L.mug.opacity = 1;
    subs.forEach(l => { const sp = l.el.querySelector('span'); if (sp) sp.style.display = pMeta > 0 ? '' : 'none', sp.style.opacity = String(pMeta); });

    const az = lerp(-12, -2, ease(t));
    const dist = fitDistance(camera, narrow ? 37 : 56, narrow ? 30 : 23, 1.0);
    orbit(camera, { target: target.toArray(), azimuth: az, elevation: narrow ? 34 : 30, distance: dist });

    const { width, height } = stage.size;
    const sx = Math.round(split * width);
    renderer.setRenderTarget(rt); renderer.setClearColor(wall, 1); renderer.clear(); renderer.render(photo, camera);
    renderer.setRenderTarget(null); renderer.setClearColor(0x000000, 0); renderer.setScissorTest(false); renderer.clear();
    renderer.setScissorTest(true);
    if (sx > 0) { renderer.setScissor(0, 0, sx, height); renderer.render(quad, quadCam); }
    if (sx < width) { renderer.setScissor(sx, 0, width - sx, height); renderer.render(twin, camera); }
    renderer.setScissorTest(false);

    for (const l of subs) {
      l.anchor.getWorldPosition(labelPos); labelPos.project(camera);
      const x0 = (labelPos.x + 1) / 2 * width, w = l.el.offsetWidth || 0;
      let dx = 0;
      if (x0 > sx + 8) dx = Math.min(Math.max(0, sx + 10 + w / 2 - x0), Math.max(0, width - 6 - w / 2 - x0));
      l.offset[0] = dx;
      l.clip = x => x - dx > sx + 8;
    }
    labels.update(camera, stage.size);
    divider.style.left = `${split * 100}%`;
    knob.setAttribute('aria-valuenow', String(Math.round(split * 100)));
    grain.style.clipPath = `inset(0 ${(1 - split) * 100}% 0 0)`;
    left.style.opacity = split > 0.22 ? '1' : '0';
    right.style.opacity = split < 0.78 ? '1' : '0';
  });
  fig.ready();
}
