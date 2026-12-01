import { THREE, createFigure, createStage, createLabels, setOpacity, color, ease, lerp, clamp, phase } from './kit.js';
import { createPixelView, segments, addStyles } from './tabletop-scene.js';
import { buildTwinScene, buildPhotoScene, headCamera, wristCameraObject, cage, toWorld,
  LAYOUT, IDS, OBJECTS, EXTENT, declutter } from './dual-arm.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const NS = '5e0c…9b1d';
const N = { box: 1, bottle: 2, mug: 3, egg: 4, sponge: 5 };
const ROWS = ['box', 'bottle', 'mug', 'egg', 'sponge'];

const R0 = [-24, 22, -16], L0 = [24, 22, -16];
const BOX_YAW = LAYOUT.box.yaw, MUG_YAW = LAYOUT.mug.yaw, MUG_GRIP = MUG_YAW + Math.PI / 2;
const KR = [
  [0, R0, -1.57, 7], [0.07, R0, -1.57, 7], [0.15, [-20, 27, 6], BOX_YAW, 9], [0.19, [-20, 15, 6], BOX_YAW, 9],
  [0.215, [-20, 15, 6], BOX_YAW, 6], [0.25, [-20, 15, 6], BOX_YAW, 6], [0.29, [-20, 29, 6], BOX_YAW, 6],
  [0.35, [-6, 29, 8], BOX_YAW + 0.3, 6], [0.385, [-6, 15, 8], BOX_YAW + 0.3, 6], [0.40, [-6, 15, 8], BOX_YAW + 0.3, 6],
  [0.425, [-6, 15, 8], BOX_YAW + 0.3, 9], [0.45, [-6, 29, 5], BOX_YAW + 0.3, 9], [0.50, R0, -1.57, 7], [1, R0, -1.57, 7],
];
const KL = [
  [0, L0, 1.57, 7], [0.53, L0, 1.57, 7], [0.575, [9.5, 39, -19.5], -1.57, 7], [0.625, [8, 38.5, -21], -1.57, 7], [0.645, [24, 41, -8], -0.6, 8],
  [0.665, [27, 27, 9], MUG_GRIP, 9], [0.685, [27, 15.5, 9], MUG_GRIP, 9], [0.70, [27, 15.5, 9], MUG_GRIP, 7.2],
  [0.71, [27, 15.5, 9], MUG_GRIP, 7.2], [0.75, [27, 30, 9], MUG_GRIP, 7.2], [0.80, [33, 32, 12], MUG_GRIP, 7.2],
  [0.83, [33, 32, 12], MUG_GRIP, 8], [1, [33, 32, 12], MUG_GRIP, 8],
];
const STEPK = [[0, 0], [0.07, 0], [0.15, 36], [0.19, 46], [0.215, 52], [0.25, 52], [0.29, 66], [0.35, 92], [0.385, 104], [0.40, 104],
  [0.425, 112], [0.45, 122], [0.50, 140], [0.53, 140], [0.575, 158], [0.625, 184], [0.645, 191], [0.665, 197], [0.685, 204], [0.70, 208], [0.71, 208],
  [0.75, 220], [0.80, 240], [0.83, 246], [1, 246]];
const LAGK = [[0, 0], [0.07, 0], [0.12, 3], [0.15, 4], [0.215, 3], [0.25, 0], [0.29, 4], [0.33, 8], [0.36, 7], [0.385, 4], [0.40, 1],
  [0.425, 3], [0.50, 4], [0.53, 0], [0.575, 4], [0.625, 3], [0.665, 4], [0.70, 3], [0.71, 0], [0.78, 7], [0.80, 5], [0.83, 2], [0.88, 0], [1, 0]];
const PAUSES = [[0, 0.07], [0.25, 0.29 - 0.04], [0.40, 0.40], [0.50, 0.53], [0.71, 0.71], [0.83, 1]];
const T = {
  spongeSeen: 0.095, spongeNew: 0.118, heldR: 0.215, bump0: 0.372, bump1: 0.392, moved: 0.41, open: 0.425, boxSeen: 0.448,
  cover0: 0.566, cover1: 0.635, heldL: 0.70, slip: 0.804, fall: 0.816, lost: 0.825,
};

const HIDDEN = { bottle: [T.cover0, T.cover1], sponge: [0.374, 0.44] };
const EGG0 = [...LAYOUT.egg.pos], EGG1 = [2.5, 0, 18.5];
const ALERTS = [
  ...['box', 'bottle', 'mug', 'egg'].map(k => ({ t: 0, k, kind: 'new_instance', init: true })),
  { t: T.spongeNew, k: 'sponge', kind: 'new_instance' }, { t: T.moved, k: 'egg', kind: 'moved' }, { t: T.lost, k: 'mug', kind: 'lost' },
];
const SHOWN = 0.05;
const STEPS = [
  { at: 0, label: 'Step 0' }, { at: T.spongeSeen, label: 'New' }, { at: T.heldR, label: 'Held' }, { at: 0.37, label: 'Moved' },
  { at: T.open - 0.003, label: 'Released' }, { at: 0.56, label: 'Covered' }, { at: 0.79, label: 'Lost' },
];
const BEATS = [
  [0, 'Step 0. The scene’s objects arrive as <b>new_instance</b> alerts: an inventory, not a change.'],
  [0.07, 'The right hand moves towards the box. Its wrist camera sees something the head camera cannot.'],
  [T.spongeSeen, 'The Twin outlines the newly seen object: a new instance, and one <b>new_instance</b> alert.'],
  [T.heldR, 'The hand closes on the box: <b>held_right</b>. Its estimate now moves with the gripper.'],
  [0.25, 'No robot steps pass while the agent thinks; the Twin catches up. While the arm moves, the twin frame can lag a few steps.'],
  [0.365, 'Lowering the box nudges the egg. The images show it relocated: one <b>moved</b> alert.'],
  [T.open - 0.003, 'The hand opens: <b>released</b>, kept at the opening pose until the images confirm it, then <b>seen</b>.'],
  [0.53, 'The left arm swings over the bottle. No camera sees it: <b>remembered</b>, pose kept, pose age grows.'],
  [T.cover1, 'The bottle is seen again; its pose age drops back.'],
  [0.685, 'The left hand closes on the mug: <b>held_left</b>.'],
  [T.slip, 'The mug slips out of the hand and falls out of every view: <b>lost</b>, with its last known centre.'],
  [0.86, 'Alerts say what changed; they do not command the agent, which decides from the images. Nothing carries over to the next episode.'],
];
const OVERLAY = { seen: 'mint-deep', remembered: '#8b8894', held_right: 'peach-deep', held_left: 'peach-deep', released: 'yellow-deep' };

const pw = (K, t) => { let i = 0; while (i < K.length - 2 && t > K[i + 1][0]) i++; const [a, x] = K[i], [b, y] = K[i + 1]; return lerp(x, y, clamp((t - a) / Math.max(b - a, 1e-6))); };
const stepAt = t => Math.round(pw(STEPK, t));
const lagAt = t => Math.min(stepAt(t), Math.round(pw(LAGK, t)));
function armAt(K, t) {
  let i = 0; while (i < K.length - 2 && t > K[i + 1][0]) i++;
  const [t0, a, y0, g0] = K[i], [t1, b, y1, g1] = K[i + 1];
  const u = ease((t - t0) / Math.max(t1 - t0, 1e-6));
  return { W: V(...a).lerp(V(...b), u), yaw: lerp(y0, y1, u), gap: lerp(g0, g1, u) };
}

function truth(t) {
  const r = armAt(KR, t), l = armAt(KL, t);
  const P = {};
  for (const k of OBJECTS) P[k] = { pos: V(...LAYOUT[k].pos), yaw: LAYOUT[k].yaw, roll: 0, hidden: false };
  const boxAt = s => { const a = armAt(KR, s); return { pos: a.W.clone().add(V(0, -15, 0)), yaw: BOX_YAW + (a.yaw - BOX_YAW) }; };
  if (t >= T.heldR) Object.assign(P.box, boxAt(Math.min(t, T.open)));
  const u = ease(phase(t, T.bump0, T.bump1));
  P.egg.pos = V(...EGG0).lerp(V(...EGG1), u); P.egg.yaw += u * 1.3;
  const mugAt = s => { const a = armAt(KL, s); return { pos: a.W.clone().add(V(0, -15.5, 0)), yaw: MUG_YAW + (a.yaw - MUG_GRIP) }; };
  if (t >= T.heldL) Object.assign(P.mug, mugAt(Math.min(t, T.slip)));
  if (t > T.slip) { const f = phase(t, T.slip, T.fall); P.mug.pos.x += 21 * f; P.mug.pos.y -= 70 * f * f; P.mug.roll = 1.6 * f; P.mug.hidden = f >= 1; }
  return { r, l, P, mugAt };
}

function stateOf(k, t) {
  if (k === 'box') return t < T.heldR ? 'seen' : t < T.open ? 'held_right' : t < T.boxSeen ? 'released' : 'seen';
  if (k === 'mug') return t < T.heldL ? 'seen' : t < T.lost ? 'held_left' : 'lost';
  if (k === 'sponge' && t < T.spongeNew) return null;
  const h = HIDDEN[k];
  return h && t >= h[0] && t < h[1] ? 'remembered' : 'seen';
}

export function mount(el, options = {}) {
  addStyles('memory');
  el.classList.add('mem');
  const debug = new URLSearchParams(location.search).has('debug');
  const tParam = new URLSearchParams(location.search).get('t');
  const fig = createFigure(el, {
    duration: 28, loop: true, autoplay: tParam == null && (options.autoplay ?? true), label: 'Memory figure', steps: STEPS, posterT: 0.6,
    start: tParam != null ? +tParam : 0,
    statusText: t => `step ${stepAt(t)}`,
  });
  let stage;
  try { stage = createStage(fig, { aspect: { wide: 8 / 3, narrow: 2 / 3, breakpoint: 640 } }); }
  catch (err) { fig.fail(err); return; }
  const { renderer, scene } = stage;
  renderer.autoClear = false;
  const cam = headCamera();
  const twin = buildTwinScene(stage);
  twin.robot.head.visible = false;
  scene.add(twin.root);
  const photo = buildPhotoScene();
  const wcam = { left: wristCameraObject(), right: wristCameraObject() };
  const pvHead = createPixelView(renderer, { pixel: 3 });
  const pvW = { left: createPixelView(renderer, { pixel: 2 }), right: createPixelView(renderer, { pixel: 2 }) };

  const look = {};
  for (const k of OBJECTS) {
    const cg = segments(stage, cage(k), { col: 'fig-ink', width: 1.5, dashed: true, dashSize: 0.7, gapSize: 0.5, xray: true });
    cg.visible = false; twin.objects[k].add(cg);
    look[k] = { cage: cg, outlines: twin.drawings[k].map(d => d.userData.parts.outline).filter(Boolean), state: null };
  }

  const eggGhost = segments(stage, cage('egg'), { col: 'peach-deep', width: 1.3, dashed: true, dashSize: 0.6, gapSize: 0.5 });
  eggGhost.visible = false; twin.root.add(eggGhost);

  const lostMark = new THREE.Group(); twin.root.add(lostMark);
  lostMark.add(segments(stage, [-2.4, -2.4, 0, 2.4, 2.4, 0, -2.4, 2.4, 0, 2.4, -2.4, 0], { col: 'peach-deep', width: 2.2, xray: true }));
  const ring = []; for (let i = 0; i < 32; i++) { const a = i / 32 * Math.PI * 2, b = (i + 1) / 32 * Math.PI * 2; ring.push(4.5 * Math.cos(a), 4.5 * Math.sin(a), 0, 4.5 * Math.cos(b), 4.5 * Math.sin(b), 0); }
  const ringLine = segments(stage, ring, { col: 'peach-deep', width: 1.3, dashed: true, dashSize: 0.8, gapSize: 0.6, xray: true });
  lostMark.add(ringLine); lostMark.visible = false;
  lostMark.quaternion.copy(cam.quaternion);

  const panes = ['img', 'twin'].map(k => {
    const d = document.createElement('div'); d.className = 'mem-pane mem-' + k;
    d.innerHTML = `<span class="mem-tag">${k === 'img' ? 'RGB · cam_head' : 'Twin · same viewpoint'}</span>`;
    fig.live.append(d);
    return { el: d, labels: createLabels(d), rect: { x: 0, y: 0, w: 1, h: 1 } };
  });
  const inv = document.createElement('span'); inv.className = 'mem-inv'; inv.innerHTML = '<b>alerts: new_instance × 4</b> step 0 inventory, not a change';
  panes[1].el.append(inv);
  const thumbs = {};
  for (const s of ['left', 'right']) {
    const d = document.createElement('span'); d.className = 'mem-thumb mem-thumb-' + s; d.innerHTML = `<span class="mem-ttag">cam_${s}_wrist</span>`;
    panes[0].el.append(d); thumbs[s] = { el: d, rect: { x: 0, y: 0, w: 1, h: 1 } };
  }
  const anchorOn = (obj, y) => { const a = new THREE.Object3D(); a.position.y = y; obj.add(a); return a; };
  const tl = {};
  for (const k of OBJECTS) {
    tl[k] = panes[1].labels.add({ html: '', anchor: anchorOn(twin.objects[k], EXTENT[k][1] + 1.5), className: 'mem-lab' });
  }
  const lostLab = panes[1].labels.add({ html: '', anchor: lostMark, offset: [0, -14], className: 'mem-lab mem-lostlab' });
  const imgNote = {
    bottle: panes[0].labels.add({ html: 'no pixels: covered', anchor: anchorOn(photo.objects.bottle, 18), className: 'mem-imgnote' }),
    mug: panes[0].labels.add({ html: 'not in any image', anchor: lostMark, offset: [0, -14], className: 'mem-imgnote' }),
  };

  const ticker = document.createElement('div');
  ticker.className = 'mem-ticker';
  ticker.innerHTML = `
    <p class="mem-beat" aria-live="polite"></p>
    <div class="mem-cols">
      <div class="mem-card mem-head"><span class="mem-kicker">twin block · top level</span>
        <dl><dt>host_step</dt><dd data-k="host"></dd><dt>frame_step</dt><dd data-k="frame"></dd><dt>status</dt><dd data-k="status"></dd></dl>
        <p class="mem-small">Freshness counts robot steps (25 per second of motion): fresh ≤ 5 behind, lagging ≤ 25, stale beyond. Thinking adds no steps.</p></div>
      <div class="mem-card mem-inst"><span class="mem-kicker">twin block · instances</span>
        <table><thead><tr><th>id</th><th>label</th><th>state</th><th>pose_age_steps</th><th class="mem-wide">center_world_m</th></tr></thead><tbody>
        ${ROWS.map(k => `<tr data-r="${k}"><td class="mem-id">…-${N[k]}</td><td>${k}</td><td data-c="state"></td><td data-c="age" class="mem-num"></td><td data-c="c" class="mem-wide mem-num"></td></tr><tr class="mem-sub" data-s="${k}"><td colspan="5"></td></tr>`).join('')}
        </tbody></table></div>
      <div class="mem-card mem-alerts"><span class="mem-kicker">twin.alerts · this observation</span><ul data-k="now"></ul>
        <span class="mem-kicker mem-k2">delivered earlier (each once)</span><ul data-k="done"></ul>
        <p class="mem-small">Only moved, lost and new_instance are alerts. Held, released and remembered show up in each instance’s state.</p></div>
    </div>
    <p class="mem-note">Illustration: poses, steps and timings are made up for this drawing; ids are shortened. The Twin’s states are estimates, not ground truth.</p>`;
  el.append(ticker);
  if (fig.controls) el.insertBefore(fig.controls, ticker);
  const Q = s => ticker.querySelector(s);
  const R = { beat: Q('.mem-beat'), host: Q('[data-k=host]'), frame: Q('[data-k=frame]'), status: Q('[data-k=status]'), now: Q('[data-k=now]'), done: Q('[data-k=done]') };
  const row = Object.fromEntries(ROWS.map(k => [k, { tr: Q(`[data-r=${k}]`), st: Q(`[data-r=${k}] [data-c=state]`), age: Q(`[data-r=${k}] [data-c=age]`), c: Q(`[data-r=${k}] [data-c=c]`), sub: Q(`[data-s=${k}] td`), subtr: Q(`[data-s=${k}]`) }]));
  const set = (node, html) => { if (node._h !== html) { node.innerHTML = html; node._h = html; } };

  let narrow = false;
  stage.onResize(({ width, height }) => {
    narrow = width <= 640;
    el.classList.toggle('narrow', narrow);
    const [a, b] = panes;
    if (narrow) { a.rect = { x: 0, y: 0, w: width, h: height / 2 }; b.rect = { x: 0, y: height / 2, w: width, h: height / 2 }; }
    else { a.rect = { x: 0, y: 0, w: width / 2, h: height }; b.rect = { x: width / 2, y: 0, w: width / 2, h: height }; }
    for (const p of panes) Object.assign(p.el.style, { left: p.rect.x + 'px', top: p.rect.y + 'px', width: p.rect.w + 'px', height: p.rect.h + 'px' });
    pvHead.resize(a.rect.w, a.rect.h);
    const tw = Math.round(a.rect.w * 0.27), th = Math.round(tw * 0.75), m = 8;
    thumbs.left.rect = { x: a.rect.x + m, y: a.rect.y + a.rect.h - th - m, w: tw, h: th };
    thumbs.right.rect = { x: a.rect.x + a.rect.w - tw - m, y: a.rect.y + a.rect.h - th - m, w: tw, h: th };
    for (const s of ['left', 'right']) {
      const r = thumbs[s].rect;
      Object.assign(thumbs[s].el.style, { left: (r.x - a.rect.x) + 'px', top: (r.y - a.rect.y) + 'px', width: r.w + 'px', height: r.h + 'px' });
      pvW[s].resize(r.w, r.h);
    }
  });
  const resMats = [];
  scene.traverse(o => { for (const m of (o.material ? [].concat(o.material) : [])) if (m.isLineMaterial || m.uniforms?.resolution) resMats.push(m); });
  const setRes = (w, h) => { for (const m of resMats) (m.isLineMaterial ? m.resolution : m.uniforms.resolution.value).set(w, h); };
  const inkC = color('fig-ink');

  function pose(objects, k, p) {
    const o = objects[k];
    o.position.copy(p.pos); o.rotation.set(0, p.yaw, 0);
    if (p.roll) o.rotateX(p.roll);
    o.visible = !p.hidden;
  }

  function apply(t) {
    const W = truth(t);
    for (const r of [twin.robot, photo.robot]) { r.set('right', W.r.W, W.r.yaw, W.r.gap); r.set('left', W.l.W, W.l.yaw, W.l.gap); }
    for (const k of OBJECTS) pose(photo.objects, k, W.P[k]);

    const TP = {};
    for (const k of OBJECTS) TP[k] = { ...W.P[k], pos: W.P[k].pos.clone() };
    const eggU = ease(phase(t, T.moved, T.moved + 0.012));
    TP.egg.pos = V(...EGG0).lerp(V(...EGG1), eggU); TP.egg.yaw = LAYOUT.egg.yaw + 1.3 * eggU;
    if (t > T.slip) { const m = W.mugAt(T.slip); TP.mug = { pos: m.pos, yaw: m.yaw, roll: 0, hidden: t >= T.lost }; }
    for (const k of OBJECTS) pose(twin.objects, k, TP[k]);

    const sp = phase(t, T.spongeNew, T.spongeNew + 0.008);
    twin.objects.sponge.visible = sp > 0; twin.objects.sponge.scale.setScalar(Math.max(0.01, sp));
    eggGhost.visible = t >= T.bump1 && t < T.moved + 0.012;
    eggGhost.position.set(...EGG0); eggGhost.rotation.set(0, LAYOUT.egg.yaw, 0);
    const last = W.mugAt(T.slip).pos.add(V(0, EXTENT.mug[1] / 2, 0));
    lostMark.position.copy(last); lostMark.visible = t >= T.lost;
    scene.updateMatrixWorld(true); photo.scene.updateMatrixWorld(true);
    photo.robot.wristCamera('left', wcam.left); photo.robot.wristCamera('right', wcam.right);
    return { W, TP, last };
  }

  if (debug) {
    const meter = createPixelView(renderer, { pixel: 1 }); meter.resize(192, 144);
    const out = {};
    for (let i = 0; i <= 200; i++) {
      const t = i / 200; apply(t);
      const cams = { h: cam, l: wcam.left, r: wcam.right };
      for (const c of Object.keys(cams)) {
        meter.renderIds(photo, cams[c], { hide: [photo.robot.group] }); const ref = meter.count();
        meter.renderIds(photo, cams[c]); const vis = meter.count();
        for (const k of OBJECTS) {
          const id = IDS[k], v = vis[id] + (k === 'mug' ? vis[IDS.handle] : 0), r = ref[id] + (k === 'mug' ? ref[IDS.handle] : 0);
          const on = v >= 12 && v >= 0.3 * r;
          (out[k + c] ??= '');
          out[k + c] += on ? '#' : (r >= 12 ? 'x' : '.');
        }
      }
    }
    el.dataset.debug = JSON.stringify(out);
  }

  fig.onFrame(({ t }) => {
    const { W, last } = apply(t);
    const step = stepAt(t), lag = lagAt(t), frame = step - lag;

    for (const k of OBJECTS) {
      const st = stateOf(k, t), L = look[k];
      if (st !== L.state) {
        L.state = st;
        const dashed = st === 'remembered' || st === 'released';
        for (const d of twin.drawings[k]) setOpacity(d, st === 'remembered' ? 0.4 : 1);
        L.cage.visible = dashed;
        L.cage.material.color.copy(color(st === 'released' ? 'yellow-deep' : 'fig-ink'));
        const oc = st && st.startsWith('held') ? color('peach-deep') : inkC;
        for (const o of L.outlines) { o.visible = st !== 'remembered'; o.material.uniforms.color.value.copy(oc); o.material.uniforms.thickness.value = st && st.startsWith('held') ? 2.4 : 1.6; }
      }
      const lab = tl[k];
      lab.visible = !!st && st !== 'lost' && twin.objects[k].visible;
      const alert = ALERTS.find(a => a.k === k && !a.init && a.kind !== 'lost' && t >= a.t && t < a.t + SHOWN);
      if (lab.visible) lab.html = `<b>…-${N[k]} ${k}</b>${st === 'seen' ? '' : `<span class="mem-s">${st}</span>`}${alert ? `<em class="mem-a">alert: ${alert.kind}</em>` : ''}`;
      lab.el.className = 'fig-label mem-lab mem-l-' + st + (alert ? ' mem-has-alert' : '');
    }

    inv.style.display = t < 0.068 ? '' : 'none';
    const lostNow = t >= T.lost && t < T.lost + SHOWN;
    lostLab.html = `<b>…-${N.mug} mug: lost</b><span>last known centre</span>${lostNow ? '<em class="mem-a">alert: lost</em>' : ''}`;
    lostLab.visible = t >= T.lost;
    imgNote.bottle.visible = t >= T.cover0 && t < T.cover1;
    imgNote.mug.visible = t >= T.fall;

    let beat = BEATS[0][1]; for (const [bt, s] of BEATS) if (t >= bt) beat = s;
    set(R.beat, beat);
    const paused = PAUSES.some(([a, b]) => t >= a && t <= b) || t >= 0.83;
    set(R.host, `${step}${paused && t > 0.07 ? ' <span class="mem-dim">(no motion: no steps)</span>' : ''}`);
    set(R.frame, `${frame} <span class="mem-dim">age_steps ${lag}</span>`);
    const status = lag <= 5 ? 'fresh' : lag <= 25 ? 'lagging' : 'stale';
    set(R.status, `<span class="mem-chip mem-st-${status}">${status}</span>`);
    for (const k of ROWS) {
      const st = stateOf(k, t), r = row[k];
      r.tr.hidden = !st; r.subtr.hidden = true;
      if (!st) continue;
      let age = lag, sub = '';
      if (st === 'remembered') { const h0 = HIDDEN[k][0]; age = step - stepAt(h0) + lagAt(h0); sub = `last_seen_step ${stepAt(h0) - lagAt(h0)} · visible_in []`; }
      if (st === 'released') { age = step - stepAt(T.open); sub = 'at the opening pose until the images confirm it'; }
      if (st === 'held_right' || st === 'held_left') sub = `held_by ${st.slice(5)} · pose from the gripper`;
      const c = twin.objects[k].localToWorld(V(0, EXTENT[k][1] / 2, 0));
      set(r.st, `<span class="mem-chip mem-st-${st}">${st}</span>`);
      if (st === 'lost') {
        set(r.age, '—'); set(r.c, '—');
        const w = toWorld(last).map(v => v.toFixed(2).replace('-', '−'));
        sub = `lost_step ${stepAt(T.lost)} · last_known_center_world_m [${w.join(', ')}] · last_hand left · next_call holding(left, …-${N.mug})`;
      } else {
        set(r.age, String(age));
        set(r.c, `[${toWorld(c).map(v => v.toFixed(2).replace('-', '−')).join(', ')}]`);
      }
      r.tr.classList.toggle('mem-hot', st !== 'seen');
      if (sub) { r.subtr.hidden = false; set(r.sub, sub); }
    }
    const now = ALERTS.filter(a => t >= a.t && t < a.t + (a.init ? 0.068 : SHOWN));
    const done = ALERTS.filter(a => t >= a.t + (a.init ? 0.068 : SHOWN));
    const li = a => `<li><b>${a.kind}</b> …-${N[a.k]} ${a.k} <span class="mem-dim">since_step ${stepAt(a.t)}</span></li>`;
    set(R.now, now.length ? now.map(li).join('') + (now.some(a => a.init) ? '<li class="mem-dim">step 0: the initial inventory, not a change</li>' : '') : '<li class="mem-dim">[ ] none</li>');
    set(R.done, done.length ? done.map(a => li(a).replace('<li>', '<li class="mem-gone">')).join('') : '<li class="mem-dim">none yet</li>');

    const { width, height } = stage.size;
    const [A, B] = panes;
    pvHead.render(photo, cam);
    pvW.left.render(photo, wcam.left); pvW.right.render(photo, wcam.right);
    renderer.setRenderTarget(null);
    renderer.setViewport(0, 0, width, height);
    renderer.setClearColor(0x000000, 0); renderer.clear();
    const vy = r => height - r.y - r.h;
    pvHead.draw(A.rect.x, vy(A.rect), A.rect.w, A.rect.h);
    for (const s of ['left', 'right']) { const r = thumbs[s].rect; pvW[s].draw(r.x, vy(r), r.w, r.h); }
    setRes(B.rect.w, B.rect.h);
    renderer.setViewport(B.rect.x, vy(B.rect), B.rect.w, B.rect.h);
    renderer.render(scene, cam);
    renderer.setViewport(0, 0, width, height);
    A.labels.update(cam, { width: A.rect.w, height: A.rect.h });
    B.labels.update(cam, { width: B.rect.w, height: B.rect.h });
    { const r = B.el.getBoundingClientRect(); declutter([...Object.values(tl), lostLab], { bounds: { left: r.left + 4, right: r.right - 4, top: r.top + 36 } }); }
  });
  fig.ready();
}
