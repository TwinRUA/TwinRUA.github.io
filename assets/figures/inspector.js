import { THREE, createFigure, createStage, createLabels, setOpacity, orbit, color, clamp, ease, lerp } from './kit.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createPixelView, segments, addStyles } from './tabletop-scene.js';
import { buildTwinScene, buildPhotoScene, headCamera, wristCameraObject, cage, toWorld, offsetMM,
  BLOCK, EXTENT, LAYOUT, IDS, OBJECTS, MUG, BOTTLE_TOP, EGG, SPONGE, declutter } from './dual-arm.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const NS = '5e0c…9b1d';
const HOST_STEP = 148, FRAME_STEP = 145;

const POSE = {
  right: { W: V(-15, 31, 3), yaw: 0.15, gap: BLOCK.w },
  left: { W: V(11, 39, -19), yaw: -1.57, gap: 6.5 },
};
const BOX_LIFT = { base: () => POSE.right.W.y - 6.5 - BLOCK.h };

const INST = {
  box: { n: 1, label: 'box', state: 'held_right', q: 'conditional', relaxed: [], age: 3, last: 145, held: { binding: 'named', snap_mm: 6 } },
  egg: { n: 4, label: 'egg', state: 'seen', q: 'weak', relaxed: ['metric_gate'], age: 7, last: 145, moved: 141 },
  mug: { n: 3, label: 'mug', state: 'seen', q: 'fit', relaxed: [], age: 3, last: 145 },
  sponge: { n: 5, label: 'sponge', state: 'seen', q: 'coarse', relaxed: ['template_absent', 'orientation_unknown', 'single_view_depth'], age: 3, last: 145 },
  bottle: { n: 2, label: 'bottle', state: 'remembered', q: 'conditional', relaxed: [], age: 41, last: 107 },
};

const ORDER = ['box', 'egg', 'mug', 'sponge', 'bottle'];
const STATE_GLOSS = {
  seen: 'matched in the current images', remembered: 'not seen now (covered); the last estimate is kept',
  held_right: 'bound to the right hand; its pose follows the gripper', held_left: 'bound to the left hand',
  released: 'left where the hand opened, until seen again', lost: 'contradicted by the images, or dropped',
};
const Q_GLOSS = {
  fit: 'fitted, confirmed by the current RGB, no relaxed checks. A support label, not an accuracy claim.',
  conditional: 'fitted, but not confirmed by the current RGB at this pose, or a check was relaxed.',
  weak: 'below the fit gate: information only, not Twin physics.',
  coarse: 'built from one outline placed on the support plane: no template, orientation unknown, depth from one view.',
};
const CAMS = ['cam_head', 'cam_left_wrist', 'cam_right_wrist'];
const CAM_SHORT = { cam_head: 'head', cam_left_wrist: 'left wrist', cam_right_wrist: 'right wrist' };
const idOf = k => `${NS}-${INST[k].n}`;
const fm = v => (Math.round(v * 100) / 100).toFixed(2).replace('-', '−');
const fmm = v => String(v).replace('-', '−');
const vec = (a, f = fm) => `[${a.map(f).join(', ')}]`;
const list = a => (a.length ? `[${a.join(', ')}]` : '[]');
const chip = (kind, word) => `<span class="ins-chip ins-${kind}-${word}">${word}</span>`;

export function mount(el, options = {}) {
  addStyles('inspector');
  el.classList.add('ins');
  const debug = new URLSearchParams(location.search).has('debug');
  let fig = null, current = null;
  fig = createFigure(el, {
    duration: 25, loop: true, controls: 'play', autoplay: options.autoplay ?? true, label: 'Twin block tour', posterT: 0.01,
    statusText: () => (fig?.playing ? `Tour · ${current ? INST[current].label : ''}` : 'Select an instance · drag to turn the twin'),
  });
  let stage;
  try { stage = createStage(fig, { fov: 26, aspect: { wide: 1.06, narrow: 0.92, breakpoint: 560 } }); }
  catch (err) { fig.fail(err); return; }
  const { renderer, scene, camera } = stage;
  renderer.autoClear = false;

  const twin = buildTwinScene(stage);
  scene.add(twin.root);
  const photo = buildPhotoScene();
  for (const r of [twin.robot, photo.robot]) for (const s of ['left', 'right']) r.set(s, POSE[s].W, POSE[s].yaw, POSE[s].gap);
  for (const objs of [twin.objects, photo.objects]) { objs.box.position.set(POSE.right.W.x, BOX_LIFT.base(), POSE.right.W.z); objs.box.rotation.y = POSE.right.yaw; }
  scene.updateMatrixWorld(true); photo.scene.updateMatrixWorld(true);

  const cams = { cam_head: headCamera(), cam_left_wrist: photo.robot.wristCamera('left', wristCameraObject()), cam_right_wrist: photo.robot.wristCamera('right', wristCameraObject()) };

  const meter = createPixelView(renderer, { pixel: 1 });
  meter.resize(192, 144);
  const visible = {}, counts = {};
  for (const k of OBJECTS) visible[k] = [];
  for (const c of CAMS) {
    meter.renderIds(photo, cams[c], { hide: [photo.robot.group] }); const ref = meter.count();
    meter.renderIds(photo, cams[c]); const vis = meter.count();
    for (const k of OBJECTS) {
      const id = IDS[k], r = ref[id] + (k === 'mug' ? ref[IDS.handle] : 0), v = vis[id] + (k === 'mug' ? vis[IDS.handle] : 0);
      counts[`${k}@${c}`] = [v, r];
      if (v >= 12 && v >= 0.3 * r) visible[k].push(c);
    }
  }
  meter.dispose();
  if (debug) el.dataset.debug = JSON.stringify(counts);

  const centre = k => { const o = twin.objects[k]; return o.localToWorld(V(k === 'mug' ? 0.6 : 0, EXTENT[k][1] / 2, 0)); };
  const tips = { left: twin.robot.tip('left'), right: twin.robot.tip('right') };
  const DATA = {};
  for (const k of OBJECTS) {
    const c = centre(k), e = EXTENT[k];
    DATA[k] = { c, world: toWorld(c), size: [e[2] / 100, e[0] / 100, e[1] / 100], arms: { left: offsetMM(c, tips.left), right: offsetMM(c, tips.right) } };
  }

  const ink = color('fig-ink'), accent = color('accent'), held = color('peach-deep');
  const looks = {};
  for (const k of OBJECTS) {
    const I = INST[k], parts = twin.drawings[k];
    const dashedCage = I.state === 'remembered' || I.q === 'weak' || I.q === 'coarse';
    if (dashedCage) {
      for (const d of parts) {
        if (I.q === 'coarse') d.visible = false;
        else { setOpacity(d, I.q === 'weak' ? 0.32 : 0.42); if (d.userData.parts.outline) d.userData.parts.outline.visible = false; }
      }
    }
    let cg = null;
    if (dashedCage) {
      cg = segments(stage, cage(k), { col: I.q === 'weak' ? 'peach-deep' : 'fig-ink', width: 1.4, dashed: true, dashSize: 0.7, gapSize: 0.5, xray: I.state === 'remembered' });
      twin.objects[k].add(cg);
      if (I.q === 'coarse') {
        const fill = new THREE.Mesh(new THREE.BoxGeometry(SPONGE.w, SPONGE.h, SPONGE.d), new THREE.MeshBasicMaterial({ color: color('blue'), transparent: true, opacity: 0.28, depthWrite: false }));
        fill.position.y = SPONGE.h / 2; twin.objects[k].add(fill);
      }
    }
    looks[k] = { cage: cg, outlines: parts.map(d => d.userData.parts.outline).filter(o => o && o.visible), base: I.state.startsWith('held') ? held : ink };
    for (const o of looks[k].outlines) { o.material.uniforms.color.value.copy(looks[k].base); if (I.state.startsWith('held')) o.material.uniforms.thickness.value = 2.2; }
  }

  const marks = new THREE.Group(); scene.add(marks);
  const cross = segments(stage, [-1.6, 0, 0, 1.6, 0, 0, 0, -1.6, 0, 0, 1.6, 0, 0, 0, -1.6, 0, 0, 1.6], { col: 'accent', width: 2, xray: true });
  marks.add(cross);
  const extent = segments(stage, [0, 0, 0, 0, 0, 0.01], { col: 'accent', width: 1.2, dashed: true, dashSize: 0.6, gapSize: 0.5, xray: true });
  marks.add(extent);
  const reach = { left: segments(stage, [0, 0, 0, 0, 0, 0.01], { col: 'lavender-deep', width: 1.6, dashed: true, dashSize: 1, gapSize: 0.7, xray: true }),
    right: segments(stage, [0, 0, 0, 0, 0, 0.01], { col: 'blue-deep', width: 1.6, dashed: true, dashSize: 1, gapSize: 0.7, xray: true }) };
  marks.add(reach.left, reach.right);
  const tipDots = {};
  for (const s of ['left', 'right']) {
    const d = new THREE.Mesh(new THREE.SphereGeometry(0.7, 12, 8), new THREE.MeshBasicMaterial({ color: color(s === 'left' ? 'lavender-deep' : 'blue-deep'), depthTest: false }));
    d.position.copy(tips[s]); d.renderOrder = 32; marks.add(d); tipDots[s] = d;
  }

  const pane = document.createElement('div'); pane.className = 'ins-pane'; fig.live.append(pane);
  const labels = createLabels(pane);
  const objLabel = {};
  for (const k of OBJECTS) {
    const a = new THREE.Object3D(); a.position.y = EXTENT[k][1] + 1.2; twin.objects[k].add(a);
    objLabel[k] = labels.add({ html: `<b>…-${INST[k].n} ${INST[k].label}</b><span>${INST[k].state} · ${INST[k].q}</span>`, anchor: a, className: 'ins-obj ins-st-' + INST[k].state });
  }
  const tipLabel = {};
  const tipAnchor = { left: new THREE.Object3D(), right: new THREE.Object3D() };
  for (const s of ['left', 'right']) { scene.add(tipAnchor[s]); tipLabel[s] = labels.add({ html: `arms.${s}`, anchor: tipAnchor[s], offset: [0, 20], className: 'ins-reach ins-reach-' + s }); }
  const paneTag = document.createElement('span'); paneTag.className = 'ins-tag ins-tag-twin'; paneTag.textContent = 'The twin (estimates)'; pane.append(paneTag);
  const paneHint = document.createElement('span'); paneHint.className = 'ins-hint'; paneHint.setAttribute('aria-hidden', 'true');
  paneHint.textContent = '↻ drag to rotate · click an object to read it'; pane.append(paneHint);
  const strip = document.createElement('div'); strip.className = 'ins-strip'; fig.live.append(strip);
  strip.innerHTML = `<span class="ins-strip-head">What the pixels alone give: three RGB images, no ids, no metres, nothing about what is covered</span>` +
    CAMS.map(c => `<span class="ins-thumb" data-cam="${c}"><span class="ins-tag">${c}</span><span class="ins-thumb-foot"></span></span>`).join('');
  const thumbs = Object.fromEntries(CAMS.map(c => [c, strip.querySelector(`[data-cam="${c}"]`)]));

  const side = document.createElement('div');
  side.className = 'ins-block'; side.setAttribute('role', 'region'); side.setAttribute('aria-label', 'The twin block for this observation');
  const heldRight = `{ instance_id: …-${INST.box.n}, state: held_right, since_step: 131, jaw_feedback: obstructed }`;
  side.innerHTML = `
    <div class="ins-bhead"><span class="ins-kicker">twin block · arrives with every observation</span><span class="ins-cap">≤ 4096 bytes · ≤ 16 instances</span></div>
    <dl class="ins-top">
      <dt>status</dt><dd>${chip('status', 'fresh')} <span class="ins-scale" aria-label="age 3 steps: fresh is at most 5 steps behind, lagging at most 25, stale beyond">
        <i class="on">fresh ≤5</i><i>lagging ≤25</i><i>stale &gt;25</i><i class="off">unavailable</i></span></dd>
      <dt>frame_step</dt><dd>${FRAME_STEP} <span class="ins-dim">host_step ${HOST_STEP} · age_steps ${HOST_STEP - FRAME_STEP}</span></dd>
      <dt>build</dt><dd>{ status: built, level: L0, relaxed: [] }</dd>
      <dt>held</dt><dd><span class="ins-dim">left:</span> null<br><span class="ins-dim">right:</span> ${heldRight}</dd>
      <dt>alerts</dt><dd>[ { kind: moved, instance_id: …-${INST.egg.n}, since_step: ${INST.egg.moved} } ] <span class="ins-dim">delivered once</span></dd>
      <dt>basis</dt><dd class="ins-basis">“Twin estimate from RGB; confirm in current images”</dd>
    </dl>
    <div class="ins-kicker ins-ihead">instances <span class="ins-dim">(${ORDER.length}; held first, then by most recent change)</span></div>
    <ul class="ins-list" role="list"></ul>
    <p class="ins-pull">Not in the block, pulled on request: <code>twin_scene</code> adds the support plane, support relations, the progress ledger and an overlay image;
      <code>twin_instance(id)</code> returns a link6 pose hint per arm, <code>clearance_checked: false</code>.</p>
    <p class="ins-note">Illustration: values made up for this drawing; ids shortened; some fields omitted. The block gives no error bars. A quality label says how strongly an estimate is supported, not how accurate it is; the agent is told to trust the current images when they disagree.</p>`;
  el.append(side);
  const listEl = side.querySelector('.ins-list');
  const rows = {};
  for (const k of ORDER) {
    const I = INST[k], D = DATA[k];
    const li = document.createElement('li');
    const vis = visible[k];
    const detail = [
      ['id', `${idOf(k)} <span class="ins-dim">label</span> “${I.label}”`],
      ['state', `${chip('state', I.state)} <span class="ins-gloss">${STATE_GLOSS[I.state]}</span>`],
      ['center_world_m', vec(D.world)],
      ['size_m', vec(D.size)],
      ['pose_quality', `${chip('q', I.q)} <span class="ins-dim">relaxed</span> ${list(I.relaxed)}<span class="ins-gloss">${Q_GLOSS[I.q]}</span>`],
      ['pose_age_steps', `${I.age}${I.age > 25 ? ' <span class="ins-gloss">old pose, inside a fresh block</span>' : ''}`],
      ['last_seen_step', String(I.last)],
      ...(I.moved ? [['moved_since_step', String(I.moved)]] : []),
      ...(I.held ? [['held_by', 'right'], ['binding', `${I.held.binding} <span class="ins-dim">snap_mm</span> ${I.held.snap_mm}`]] : []),
      ['visible_in', vis.length ? `[${vis.join(', ')}]` : '[] <span class="ins-gloss">no camera sees it now</span>'],
      ['arms', `<span class="ins-arm ins-arm-left">left</span> world_mm ${vec(D.arms.left, fmm)}<br><span class="ins-arm ins-arm-right">right</span> world_mm ${vec(D.arms.right, fmm)}<span class="ins-gloss">instance centre minus each fingertip</span>`],
    ];
    li.innerHTML = `<button type="button" class="ins-row" aria-expanded="false" data-k="${k}"><span class="ins-id">…-${I.n}</span><b>${I.label}</b>${chip('state', I.state)}${chip('q', I.q)}<span class="ins-age">age ${I.age}</span></button>
      <dl class="ins-detail" hidden>${detail.map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join('')}</dl>`;
    listEl.append(li);
    const btn = li.querySelector('button');
    btn.addEventListener('click', () => select(k, true));
    btn.addEventListener('keydown', e => {
      const d = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
      if (!d) return;
      e.preventDefault();
      rows[ORDER[(ORDER.indexOf(k) + d + ORDER.length) % ORDER.length]].btn.focus();
    });
    rows[k] = { li, btn, detail: li.querySelector('.ins-detail') };
  }

  const pvs = Object.fromEntries(CAMS.map(c => [c, createPixelView(renderer, { pixel: 2 })]));
  const L = { twin: { x: 0, y: 0, w: 1, h: 1 }, thumbs: {} };
  let narrow = false, rgbDirty = true;
  const controls = new OrbitControls(camera, renderer.domElement);
  Object.assign(controls, { enableZoom: false, enablePan: false, enableDamping: false, minPolarAngle: 0.35, maxPolarAngle: 1.36, rotateSpeed: 0.6 });
  renderer.domElement.style.touchAction = 'pan-y';
  const VIEW = { target: [1, 15, -8], azimuth: 30, elevation: 28, distance: 178 };
  stage.onResize(({ width, height }) => {
    narrow = width <= 560;
    const pad = narrow ? 6 : 10, head = narrow ? 34 : 22, foot = 18;
    const tw = (width - pad * 4) / 3, th = tw * 0.75;
    const stripH = head + th + foot + pad;
    L.twin = { x: 0, y: 0, w: width, h: Math.max(80, height - stripH) };
    CAMS.forEach((c, i) => { L.thumbs[c] = { x: pad + i * (tw + pad), y: height - foot - th - pad / 2, w: tw, h: th }; });
    Object.assign(pane.style, { left: '0px', top: '0px', width: width + 'px', height: L.twin.h + 'px' });
    Object.assign(strip.style, { top: L.twin.h + 'px', height: stripH + 'px' });
    strip.style.setProperty('--head', head + 'px');
    for (const c of CAMS) {
      const r = L.thumbs[c];
      Object.assign(thumbs[c].style, { left: r.x + 'px', top: (r.y - L.twin.h) + 'px', width: r.w + 'px', height: r.h + 'px' });
      pvs[c].resize(r.w, r.h);
    }
    camera.aspect = L.twin.w / L.twin.h; camera.updateProjectionMatrix();
    if (!controls._placed) { orbit(camera, { ...VIEW, distance: VIEW.distance * (narrow ? 1.22 : 1) }); controls.target.set(...VIEW.target); controls._placed = true; }
    rgbDirty = true;
  });
  controls.addEventListener('start', () => { if (fig.playing) fig.pause(); });
  controls.addEventListener('change', () => fig.invalidate());

  const resMats = [];
  scene.traverse(o => { for (const m of (o.material ? [].concat(o.material) : [])) if (m.isLineMaterial || m.uniforms?.resolution) resMats.push(m); });
  const setRes = (w, h) => { for (const m of resMats) (m.isLineMaterial ? m.resolution : m.uniforms.resolution.value).set(w, h); };

  function select(k, user = false) {
    if (user && fig.playing) fig.pause();
    if (k === current) return;
    const prev = current; current = k;
    if (prev) {
      rows[prev].btn.setAttribute('aria-expanded', 'false'); rows[prev].detail.hidden = true; rows[prev].li.classList.remove('on');
      for (const o of looks[prev].outlines) { o.material.uniforms.color.value.copy(looks[prev].base); o.material.uniforms.thickness.value = INST[prev].state.startsWith('held') ? 2.2 : 1.6; }
      objLabel[prev].el.classList.remove('on');
    }
    rows[k].btn.setAttribute('aria-expanded', 'true'); rows[k].detail.hidden = false; rows[k].li.classList.add('on');
    for (const o of looks[k].outlines) { o.material.uniforms.color.value.copy(accent); o.material.uniforms.thickness.value = 2.8; }
    objLabel[k].el.classList.add('on');
    const D = DATA[k], obj = twin.objects[k];
    cross.position.copy(D.c);

    const [w, h, d] = EXTENT[k], x = w / 2, z = d / 2, y0 = 0, y1 = h, P = [], cn = [[-x, -z], [x, -z], [x, z], [-x, z]], ox = k === 'mug' ? 0.6 : 0;
    for (let i = 0; i < 4; i++) { const a = cn[i], b = cn[(i + 1) % 4]; P.push(a[0] + ox, y0, a[1], b[0] + ox, y0, b[1], a[0] + ox, y1, a[1], b[0] + ox, y1, b[1], a[0] + ox, y0, a[1], a[0] + ox, y1, a[1]); }
    extent.geometry.setPositions(P); extent.computeLineDistances();
    extent.position.copy(obj.position); extent.rotation.copy(obj.rotation);
    for (const s of ['left', 'right']) {
      reach[s].geometry.setPositions([...tips[s].toArray(), ...D.c.toArray()]); reach[s].computeLineDistances();
      tipAnchor[s].position.copy(tips[s]).lerp(D.c, 0.3);
    }
    for (const c of CAMS) {
      const v = visible[k].includes(c), any = counts[`${k}@${c}`][1] >= 12;
      thumbs[c].querySelector('.ins-thumb-foot').innerHTML = v ? `${INST[k].label}: pixels` : any ? `${INST[k].label}: <em>covered</em>` : `${INST[k].label}: out of view`;
      pvs[c].highlight(IDS[k], v ? 1 : 0, k === 'mug' ? IDS.handle : -1);
    }
    fig.invalidate();
  }

  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  let down = null;
  const cv = renderer.domElement;
  const pickAt = (cx, cy) => {
    const r = cv.getBoundingClientRect(), x = cx - r.left, y = cy - r.top;
    if (y > L.twin.h) return null;
    ndc.set(x / L.twin.w * 2 - 1, -(y / L.twin.h) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hit = ray.intersectObjects(twin.pick, false)[0];
    return hit ? hit.object.userData.part : null;
  };
  cv.addEventListener('pointerdown', e => { down = { x: e.clientX, y: e.clientY }; });
  cv.addEventListener('pointerup', e => {
    if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 5) { const k = pickAt(e.clientX, e.clientY); if (k) select(k, true); }
    down = null;
  });
  cv.addEventListener('pointermove', e => { if (e.pointerType === 'mouse' && !e.buttons) cv.style.cursor = pickAt(e.clientX, e.clientY) ? 'pointer' : 'grab'; });

  const pulse = { t0: 0 };
  fig.onFrame(({ t, playing, now }) => {
    if (playing) { const k = ORDER[Math.min(ORDER.length - 1, Math.floor(t * ORDER.length))]; if (k !== current) { select(k); pulse.t0 = now; } }
    const { width, height } = stage.size;
    if (rgbDirty) {
      for (const c of CAMS) { pvs[c].render(photo, cams[c]); pvs[c].renderIds(photo, cams[c]); }
      rgbDirty = false;
    }
    renderer.setRenderTarget(null);
    renderer.setViewport(0, 0, width, height);
    renderer.setClearColor(0x000000, 0); renderer.clear();
    setRes(L.twin.w, L.twin.h);
    renderer.setViewport(0, height - L.twin.h, L.twin.w, L.twin.h);
    renderer.render(scene, camera);
    for (const c of CAMS) { const r = L.thumbs[c]; pvs[c].draw(r.x, height - r.y - r.h, r.w, r.h); }
    renderer.setViewport(0, 0, width, height);
    labels.update(camera, { width: L.twin.w, height: L.twin.h });
    { const r = pane.getBoundingClientRect(); declutter([...Object.values(objLabel), ...Object.values(tipLabel)], { bounds: { left: r.left + 4, right: r.right - 4, top: r.top + 36 } }); }
  });

  select(ORDER[0]);
  fig.ready();
}
