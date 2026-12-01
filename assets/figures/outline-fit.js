import { THREE, createFigure, createLabels, inked, shapes, setOpacity, gridLines, orbit, fitDistance, lineMaterial, flatMaterial,
  phase, ease, easeOutBack, lerp, clamp } from './kit.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';

const CSS_URL = new URL('./outline-fit.css', import.meta.url).href;
const STEPS = [
  { at: 0, label: '1 Outline' }, { at: 0.13, label: '2 Mask' }, { at: 0.24, label: '3 Template' },
  { at: 0.42, label: '4 Anchor' }, { at: 0.58, label: '5 Fit' }, { at: 0.84, label: '6 Label' },
];
const BEATS = [
  ['Outline', 'The Twin maintainer, an LLM, looks at the three camera views, picks the clearest, and draws one outline of at most 32 points around the object, by eye. It names the object.'],
  ['Mask', 'The outline itself becomes the silhouette mask. Nothing segments the image automatically on this path, and an outline says nothing about depth: seen from the Twin, it is only a cone of rays.'],
  ['Template', 'The maintainer chooses a shape template in relative units (largest side about 1): here an axial body, a cut for the cavity and an added handle. It declares the few parameters that may vary, with bounds.'],
  ['Anchor', 'A metric anchor places it: here the camera ray through the outline’s lowest point meets the support plane. (Features seen in two calibrated cameras can be triangulated instead.) The template is scaled so that its span matches the outline at that depth.'],
  ['Fit', 'A bounded optimizer adjusts the free parameters and the pose, a short shift and a yaw within ±30°, while the template’s projection is compared with the outline: overlap (IoU) and boundary distance.'],
  ['Label', 'IoU ≥ 0.65 and boundary residual ≤ 8 %: the estimate enters the twin as conditional, and is labelled fit once current RGB confirms it with no relaxed checks. Otherwise it is weak: information only, never Twin physics.'],
];
const ARC = 1.15 * Math.PI, HR = 0.2, HT = 0.05, WALL = 0.045, FLOOR = 0.06;
const IOU_MIN = 0.65, RES_MAX = 0.08, MAX_EVAL = 70;
const DEG = Math.PI / 180;

function bodyHalf(spec) { return spec.fam === 'axial' ? spec.a * 0.93 : spec.a; }
function bodyH(spec) { return spec.h; }
function partsRel(spec) {
  const parts = [], { a, h } = spec;
  if (spec.fam === 'axial') {
    const pts = [];
    for (const [z, r] of [[0, a * 0.86], [h, a]]) for (let k = 0; k < 28; k++) { const t = k / 28 * 2 * Math.PI; pts.push([r * Math.cos(t), r * Math.sin(t), z]); }
    parts.push(pts);
  } else if (spec.fam === 'box') {
    const pts = [];
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const z of [0, h]) pts.push([sx * a, sy * a * 0.9, z]);
    parts.push(pts);
  } else if (spec.fam === 'ellipsoid') {
    const pts = [], rz = h / 2;
    for (let i = 0; i <= 10; i++) for (let k = 0; k < 18; k++) {
      const v = i / 10 * Math.PI, u = k / 18 * 2 * Math.PI;
      pts.push([a * Math.sin(v) * Math.cos(u), a * Math.sin(v) * Math.sin(u), rz - rz * Math.cos(v)]);
    }
    parts.push(pts);
  }
  if (spec.handle && spec.fam !== 'none') {
    const cx = bodyHalf(spec) + 0.233 * HR, cz = bodyH(spec) / 2, K = 7;
    const cl = [...Array(K + 1)].map((_, i) => { const t = -ARC / 2 + ARC * i / K; return [cx + HR * Math.cos(t), 0, cz + HR * Math.sin(t)]; });
    const dirs = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) dirs.push([sx / 1.732, sy / 1.732, sz / 1.732]);
    for (let i = 0; i < K; i++) {
      const pts = [];
      for (const e of [cl[i], cl[i + 1]]) for (const d of dirs) pts.push([e[0] + HT * d[0], e[1] + HT * d[1], e[2] + HT * d[2]]);
      parts.push(pts);
    }
  }
  return parts;
}
function relWidth(spec) {
  let lo = Infinity, hi = -Infinity;
  for (const p of partsRel(spec)) for (const q of p) { lo = Math.min(lo, q[0]); hi = Math.max(hi, q[0]); }
  return hi - lo;
}
function hull(pts) {
  const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const q of p) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}

function makeCamera(cam) {
  const { C, R, F, W, H } = cam;
  const proj = p => {
    const q = [p[0] - C[0], p[1] - C[1], p[2] - C[2]];
    const x = R[0][0] * q[0] + R[0][1] * q[1] + R[0][2] * q[2], y = R[1][0] * q[0] + R[1][1] * q[1] + R[1][2] * q[2], z = R[2][0] * q[0] + R[2][1] * q[1] + R[2][2] * q[2];
    return [F * x / z + W / 2, F * y / z + H / 2];
  };
  const depth = p => R[2][0] * (p[0] - C[0]) + R[2][1] * (p[1] - C[1]) + R[2][2] * (p[2] - C[2]);
  const ray = (u, v) => { const x = (u - W / 2) / F, y = (v - H / 2) / F; return [0, 1, 2].map(i => R[0][i] * x + R[1][i] * y + R[2][i]); };
  const toPlane = (u, v) => { const d = ray(u, v); const t = -C[2] / d[2]; return { p: [C[0] + t * d[0], C[1] + t * d[1], 0], d, t }; };
  return { ...cam, proj, depth, ray, toPlane };
}

function projectHulls(camera, spec, pose, s) {
  const c = Math.cos(pose.yaw), sn = Math.sin(pose.yaw);
  return partsRel(spec).map(pts => hull(pts.map(q => camera.proj([pose.x + s * (c * q[0] - sn * q[1]), pose.y + s * (sn * q[0] + c * q[1]), s * q[2]]))));
}

function makeScorer(outline) {
  const xs = outline.map(p => p[0]), ys = outline.map(p => p[1]);
  const bx0 = Math.min(...xs), bx1 = Math.max(...xs), by0 = Math.min(...ys), by1 = Math.max(...ys);
  const bw = bx1 - bx0, bh = by1 - by0, pad = 0.35 * Math.max(bw, bh);
  const ox = bx0 - pad, oy = by0 - pad, k = 160 / (Math.max(bw, bh) + 2 * pad);
  const cw = Math.ceil((bw + 2 * pad) * k), ch = Math.ceil((bh + 2 * pad) * k);
  const cv = document.createElement('canvas'); cv.width = cw; cv.height = ch;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  const fillPolys = polys => {
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cw, ch); ctx.fillStyle = '#000';
    ctx.setTransform(k, 0, 0, k, -ox * k, -oy * k);
    for (const p of polys) { if (p.length < 3) continue; ctx.beginPath(); p.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath(); ctx.fill(); }
    const d = ctx.getImageData(0, 0, cw, ch).data, m = new Uint8Array(cw * ch);
    for (let i = 0; i < m.length; i++) m[i] = d[i * 4 + 3] > 127 ? 1 : 0;
    return m;
  };
  const A = fillPolys([outline]);
  let nA = 0; for (const v of A) nA += v;
  const segs = outline.map((p, i) => [p, outline[(i + 1) % outline.length]]);
  const aSamples = [];
  for (const [p, q] of segs) { const L = Math.hypot(q[0] - p[0], q[1] - p[1]), n = Math.max(1, Math.ceil(L / 1.5)); for (let i = 0; i < n; i++) aSamples.push([lerp(p[0], q[0], i / n), lerp(p[1], q[1], i / n)]); }
  const segDist = (x, y) => {
    let best = Infinity;
    for (const [p, q] of segs) {
      const dx = q[0] - p[0], dy = q[1] - p[1], L2 = dx * dx + dy * dy || 1e-9;
      const t = clamp(((x - p[0]) * dx + (y - p[1]) * dy) / L2);
      best = Math.min(best, Math.hypot(x - p[0] - t * dx, y - p[1] - t * dy));
    }
    return best;
  };
  return {
    bbox: { bx0, bx1, by0, by1, bw, bh },
    score(hulls) {
      const B = fillPolys(hulls);
      let inter = 0, nB = 0;
      for (let i = 0; i < B.length; i++) { nB += B[i]; inter += B[i] & A[i]; }
      const iou = inter / (nA + nB - inter || 1);
      const bb = [];
      for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
        const i = y * cw + x;
        if (B[i] && (x === 0 || y === 0 || x === cw - 1 || y === ch - 1 || !B[i - 1] || !B[i + 1] || !B[i - cw] || !B[i + cw])) bb.push([(x + 0.5) / k + ox, (y + 0.5) / k + oy]);
      }
      if (!bb.length) return { iou: 0, bnd: Math.max(bw, bh), res: 1, loss: 2 };
      let sAB = 0;
      for (const [x, y] of aSamples) { let m = Infinity; for (const q of bb) { const d = (q[0] - x) ** 2 + (q[1] - y) ** 2; if (d < m) m = d; } sAB += Math.sqrt(m); }
      let sBA = 0;
      for (const [x, y] of bb) sBA += segDist(x, y);
      const bnd = (sAB / aSamples.length + sBA / bb.length) / 2;
      return { iou, bnd, res: bnd / Math.min(bw, bh), loss: 1 - iou + bnd / Math.max(bw, bh) };
    },
  };
}

function anchorFor(camera, outline, spec) {
  const low = outline.reduce((a, b) => (b[1] > a[1] ? b : a));
  const { p, d } = camera.toPlane(low[0], low[1]);
  const xs = outline.map(q => q[0]), wpx = Math.max(...xs) - Math.min(...xs);
  const s = wpx * camera.depth(p) / camera.F / relWidth(spec);
  const hl = Math.hypot(d[0], d[1]);
  const back = (spec.fam === 'axial' ? spec.a * 0.86 : spec.a) * s;
  return { low, P: p, s, pose: { x: p[0] + d[0] / hl * back, y: p[1] + d[1] / hl * back, yaw: 0 } };
}
function optimize(camera, scorer, spec0, pose0, s, maxEval = MAX_EVAL) {
  const ext = relWidth(spec0) * s;
  const lo = [spec0.a * 0.7, spec0.h * 0.75, pose0.x - ext / 4, pose0.y - ext / 4, -30 * DEG];
  const hi = [spec0.a * 1.35, spec0.h * 1.3, pose0.x + ext / 4, pose0.y + ext / 4, 30 * DEG];
  let v = [spec0.a, spec0.h, pose0.x, pose0.y, pose0.yaw];
  const run = vv => scorer.score(projectHulls(camera, { ...spec0, a: vv[0], h: vv[1] }, { x: vv[2], y: vv[3], yaw: vv[4] }, s));
  let best = run(v), n = 1;
  const steps = lo.map((l, i) => (hi[i] - l) * 0.25);
  const imps = [{ n, v: v.slice(), ...best }];
  while (n < maxEval) {
    let improved = false;
    for (let i = 0; i < 5 && n < maxEval; i++) {
      for (const sg of [1, -1]) {
        if (n >= maxEval) break;
        const c = v.slice(); c[i] = clamp(c[i] + sg * steps[i], lo[i], hi[i]);
        if (c[i] === v[i]) continue;
        const r = run(c); n++;
        if (r.loss < best.loss - 1e-6) { best = r; v = c; improved = true; imps.push({ n, v: v.slice(), ...r }); break; }
      }
    }
    if (!improved) { for (let i = 0; i < 5; i++) steps[i] *= 0.5; if (steps[4] < 0.05 * DEG) break; }
  }
  imps.total = n;
  return imps;
}
const accepted = r => r.iou >= IOU_MIN && r.res <= RES_MAX;

function miniStage(cell) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setClearColor(0x000000, 0);
  const canvas = renderer.domElement;
  canvas.setAttribute('aria-hidden', 'true');
  cell.prepend(canvas);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(28, 4 / 3, 1, 2000);
  const labels = createLabels(cell);
  const tracked = new Set(), size = { width: 1, height: 1 };
  const setRes = m => { if (m.isLineMaterial) m.resolution.set(size.width, size.height); if (m.uniforms?.resolution) m.uniforms.resolution.value.set(size.width, size.height); };
  return {
    renderer, scene, camera, labels, size,
    track(m) { tracked.add(m); setRes(m); return m; },
    resize(w, h) {
      Object.assign(size, { width: w, height: h });
      renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2)); renderer.setSize(w, h, false);
      camera.aspect = w / h; camera.updateProjectionMatrix(); tracked.forEach(setRes);
    },
    render() { renderer.render(scene, camera); labels.update(camera, size); },
    drop(obj) {
      obj.parent?.remove(obj);
      obj.traverse(o => { o.geometry?.dispose(); const ms = o.material ? [].concat(o.material) : []; ms.forEach(m => { tracked.delete(m); m.dispose(); }); });
    },
    dispose() { renderer.dispose(); renderer.forceContextLoss?.(); canvas.remove(); labels.layer.remove(); },
  };
}
function boxCup(w, h, d, wall, floor) {
  const R = Math.SQRT2, wn = wall / (Math.min(w, d) / 2) * R;
  const pts = [[0, 0], [R, 0], [R, h], [R - wn, h], [R - wn, floor], [0, floor]].map(([r, y]) => new THREE.Vector2(r, y));
  let g = new THREE.LatheGeometry(pts, 4);
  g.rotateY(Math.PI / 4); g.scale(w / 2, 1, d / 2);
  g = g.toNonIndexed(); g.computeVertexNormals();
  return g;
}
function segLines(stage, pos, opts) {
  const l = new LineSegments2(new LineSegmentsGeometry().setPositions(pos), lineMaterial(stage, opts));
  if (opts.dashed) l.computeLineDistances();
  return l;
}

const W2T = p => new THREE.Vector3(p[0] * 100, p[2] * 100, -p[1] * 100);

export async function mount(el, options = {}) {
  if (!document.querySelector(`link[href="${CSS_URL}"]`)) {
    const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = CSS_URL; document.head.append(l);
  }
  const posterCam = el.querySelector('svg.of-cam');
  if (!posterCam) throw new Error('outline-fit poster not found');
  const camera = makeCamera(JSON.parse(posterCam.dataset.cam));
  const outline = camera.outline;

  let mode = 'story';
  const fig = createFigure(el, { duration: 44, steps: STEPS, autoplay: options.autoplay ?? true, label: 'From outline to estimate', posterT: 1,
    statusText: () => mode === 'play' ? 'Illustration · your template' : 'Illustration · computed on this drawing' });

  fig.live.classList.add('of');
  fig.live.innerHTML = `
  <div class="of-cell of-camcell"></div>
  <div class="of-cell of-3d"><span class="of-tag">the Twin, in 3D</span></div>
  <div class="of-beat" aria-live="polite"><span class="of-n">1</span><div><h4></h4><p></p></div></div>
  <div class="of-metrics">
    <div class="of-gauge" data-g="iou"><span class="of-gl">overlap (IoU)</span><span class="of-bar"><i></i><b style="left:65%"></b></span><span class="of-gv">—</span><span class="of-gt">≥ 0.65</span></div>
    <div class="of-gauge" data-g="res"><span class="of-gl">boundary residual</span><span class="of-bar"><i></i><b style="left:40%"></b></span><span class="of-gv">—</span><span class="of-gt">≤ 8 %</span></div>
    <div class="of-row"><span class="of-evals">evaluations: —</span><span class="of-label" data-q="">no estimate yet</span></div>
    <p class="of-small">Numbers are computed in your browser on this drawing; they are not measurements.</p>
  </div>
  <div class="of-play">
    <span class="of-kicker">Try another template</span>
    <div class="of-btns" role="group" aria-label="Template family">
      <button type="button" data-fam="box">box</button><button type="button" data-fam="axial">axial</button><button type="button" data-fam="ellipsoid">ellipsoid</button><button type="button" data-fam="none">no template</button>
    </div>
    <div class="of-btns" role="group" aria-label="Additions and cuts">
      <button type="button" data-op="cavity">− cut a cavity</button><button type="button" data-op="handle">+ add a handle</button>
    </div>
    <label class="of-slider"><span data-sl="a">radius</span><input type="range" min="0" max="1000" data-p="a"><output data-o="a"></output></label>
    <label class="of-slider"><span data-sl="h">height</span><input type="range" min="0" max="1000" data-p="h"><output data-o="h"></output></label>
    <button type="button" class="of-fit">Fit to the outline</button>
    <p class="of-small of-pnote"></p>
  </div>`;
  const $ = s => fig.live.querySelector(s);

  const tmp = document.createElement('div');
  tmp.innerHTML = posterCam.outerHTML.replace(/of-(body|clip)\b/g, 'of-$1-live');
  const camSvg = tmp.firstElementChild;
  camSvg.removeAttribute('role'); camSvg.setAttribute('aria-hidden', 'true');
  $('.of-camcell').prepend(camSvg);
  const k = n => camSvg.querySelector(`[data-k="${n}"]`);
  const NS = 'http://www.w3.org/2000/svg';
  const drawLine = document.createElementNS(NS, 'polyline');
  Object.entries({ fill: 'none', stroke: '#c96f50', 'stroke-width': '2.6', 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }).forEach(([a, b]) => drawLine.setAttribute(a, b));
  k('outline').after(drawLine);
  const dots = [...k('dots').children];
  const countText = k('count');

  let stage;
  try { stage = miniStage($('.of-3d')); } catch (err) { fig.fail(err); throw err; }
  const { scene } = stage;
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(110, 90), flatMaterial('table', { lighten: 0 }));
  plane.rotation.x = -Math.PI / 2; plane.position.set(4, -0.05, 14);
  scene.add(plane);
  const grid = gridLines(stage, { w: 110, d: 90, step: 5, width: 0.8 }); grid.position.set(4, 0, 14); scene.add(grid);
  const Ct = W2T(camera.C);
  const camIcon = new THREE.Group();
  camIcon.add(inked(stage, new THREE.BoxGeometry(5, 3.6, 4.4), { color: 'blue' }));
  const lens = inked(stage, new THREE.CylinderGeometry(1.1, 1.5, 1.6, 20).rotateX(Math.PI / 2), { color: 'blue' }); lens.position.z = 2.9; camIcon.add(lens);
  camIcon.position.copy(Ct); camIcon.lookAt(W2T([0, 0, 0.045]));
  scene.add(camIcon);

  const conePos = [];
  for (const [u, v] of outline) {
    const d = camera.ray(u, v); let t = -camera.C[2] / d[2]; if (!(t > 0) || t > 1.1) t = 1.1;
    const e = W2T([camera.C[0] + t * d[0], camera.C[1] + t * d[1], camera.C[2] + t * d[2]]);
    conePos.push(Ct.x, Ct.y, Ct.z, e.x, e.y, e.z);
  }
  const cone = segLines(stage, conePos, { width: 0.8, col: 'peach-deep', opacity: 0.5 }); scene.add(cone);
  const loopPos = [];
  const coneEnds = outline.map(([u, v]) => { const d = camera.ray(u, v); let t = -camera.C[2] / d[2]; if (!(t > 0) || t > 1.1) t = 1.1; return W2T([camera.C[0] + t * d[0], camera.C[1] + t * d[1], camera.C[2] + t * d[2]]); });
  coneEnds.forEach((e, i) => { const f = coneEnds[(i + 1) % coneEnds.length]; loopPos.push(e.x, e.y, e.z, f.x, f.y, f.z); });
  const coneFoot = segLines(stage, loopPos, { width: 1.2, col: 'peach-deep', opacity: 0.8 }); scene.add(coneFoot);

  const scorer = makeScorer(outline);
  const SPEC0 = { fam: 'axial', a: 0.31, h: 0.70, cavity: true, handle: true };
  const A0 = anchorFor(camera, outline, SPEC0);
  const IMPS = optimize(camera, scorer, SPEC0, A0.pose, A0.s);
  const FINAL = IMPS[IMPS.length - 1];
  const Pt = W2T(A0.P);
  const rayLine = segLines(stage, [Ct.x, Ct.y, Ct.z, Pt.x, Pt.y, Pt.z], { width: 2, col: 'peach-deep', dashed: true, dashSize: 1.6, gapSize: 1.1 });
  scene.add(rayLine);
  const anchorDot = inked(stage, new THREE.SphereGeometry(0.9, 16, 12), { color: 'peach', edges: 0 }); anchorDot.position.copy(Pt); scene.add(anchorDot);

  const REL_POS = new THREE.Vector3(-4, 24, 2), REL_SCALE = 20;
  const cube = segLines(stage, (() => { const e = new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)); const a = [...e.attributes.position.array]; e.dispose(); return a; })(),
    { width: 1, col: 'lavender-deep', dashed: true, dashSize: 0.06, gapSize: 0.05 });
  const relFrame = new THREE.Group(); relFrame.add(cube); scene.add(relFrame);

  let tmpl = null, tmplKey = '', handleMesh = null;
  function buildTemplate(spec, color) {
    const key = JSON.stringify([spec.fam, +spec.a.toFixed(3), +spec.h.toFixed(3), spec.cavity, spec.handle, color]);
    if (key === tmplKey) return tmpl;
    if (tmpl) stage.drop(tmpl);
    tmplKey = key;
    const g = new THREE.Group();
    const { a, h } = spec;
    let geo = null;
    if (spec.fam === 'axial') geo = spec.cavity ? shapes.cup({ rBottom: a * 0.86, rTop: a, h, wall: WALL, floor: FLOOR, segments: 48 }) : shapes.axial({ rBottom: a * 0.86, rTop: a, h, segments: 48 });
    else if (spec.fam === 'box') geo = spec.cavity ? boxCup(2 * a, h, 1.8 * a, WALL, FLOOR) : shapes.box(2 * a, h, 1.8 * a);
    else if (spec.fam === 'ellipsoid') geo = shapes.ellipsoid({ rx: a, ry: h / 2, rz: a, segments: 40 });

    const ghost = color === 'weak', col = ghost ? 'yellow' : color;
    if (geo) g.add(inked(stage, geo, { color: col, dashed: ghost, outline: 1.5, edges: spec.fam === 'ellipsoid' && !ghost ? 0 : 1.1 }));
    handleMesh = null;
    if (spec.handle && geo) {
      handleMesh = inked(stage, shapes.handle({ radius: HR, tube: HT, arc: ARC }), { color: col, dashed: ghost, edges: ghost ? 1 : 0, outline: 1.4 });
      handleMesh.position.set(bodyHalf(spec) + 0.233 * HR, h / 2, 0);
      g.add(handleMesh);
    }
    scene.add(g);
    tmpl = g;
    return g;
  }
  let cutter = null;
  function cutterFor(spec) {
    if (cutter) return cutter;
    cutter = inked(stage, shapes.axial({ rBottom: spec.a * 0.86 - WALL, rTop: spec.a - WALL, h: spec.h - FLOOR + 0.05, segments: 36 }), { color: 'peach', dashed: true, edges: 1.3 });
    scene.add(cutter);
    return cutter;
  }
  let coarseBox = null;
  function coarse() {
    if (coarseBox) return coarseBox;
    const cx = outline.reduce((s, p) => s + p[0], 0) / outline.length, cy = outline.reduce((s, p) => s + p[1], 0) / outline.length;
    const { p } = camera.toPlane(cx, cy);
    const w = scorer.bbox.bw * camera.depth(p) / camera.F;
    coarseBox = inked(stage, new THREE.BoxGeometry(w * 100, 0.6, w * 100), { color: 'peach', dashed: true, edges: 1.3 });
    coarseBox.position.copy(W2T(p)).add(new THREE.Vector3(0, 0.3, 0));
    coarseBox.userData.foot = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy]) => camera.proj([p[0] + sx * w / 2, p[1] + sy * w / 2, 0]));
    scene.add(coarseBox);
    return coarseBox;
  }
  function placeTemplate(g, pose, s, mix = 1) {

    const P = W2T([pose.x, pose.y, 0]);
    g.position.lerpVectors(REL_POS, P, mix);
    g.scale.setScalar(lerp(REL_SCALE, s * 100, mix));
    g.rotation.y = pose.yaw * mix;
  }

  const L = stage.labels;
  const lCam = L.add({ html: 'head camera', anchor: Ct.clone(), offset: [0, 40], className: 'tag' });
  const lPlane = L.add({ html: 'support plane', anchor: [-16, 0, 34], className: 'tag' });
  const lTmpl = L.add({ html: '', anchor: [0, 0, 0], offset: [0, -10] });
  const lAnchor = L.add({ html: 'anchor', anchor: Pt.clone(), offset: [-26, 18], className: 'tag' });

  const VIEW_WORLD = { target: [2, 11, 19], azimuth: 64, elevation: 20, hw: 33, hh: 24 };
  const VIEW_REL = { target: [2, 30, 2], azimuth: 30, elevation: 18, hw: 22, hh: 17 };
  function setView(m) {
    const v = k => lerp(VIEW_WORLD[k], VIEW_REL[k], m);
    const target = VIEW_WORLD.target.map((x, i) => lerp(x, VIEW_REL.target[i], m));
    orbit(stage.camera, { target, azimuth: v('azimuth'), elevation: v('elevation'), distance: fitDistance(stage.camera, v('hw'), v('hh'), 1.1) });
  }
  const ro = new ResizeObserver(() => { const r = $('.of-3d').getBoundingClientRect(); if (r.width) { stage.resize(r.width, r.height); fig.invalidate(); } });
  ro.observe($('.of-3d'));

  const projG = k('proj');
  function drawProjection(hulls, alpha = 0.62) {
    if (!hulls) { projG.innerHTML = ''; return; }
    const d = hulls.filter(h => h.length > 2).map(h => 'M' + h.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L') + 'Z').join('');
    projG.innerHTML = `<g opacity="${alpha.toFixed(2)}"><path d="${d}" fill="none" stroke="#a796c2" stroke-width="5" stroke-linejoin="round"/><path d="${d}" fill="#ede6f6"/></g>`;
  }
  function drawFoot(pts) {
    projG.innerHTML = `<path d="M${pts.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L')}Z" fill="#faede7" fill-opacity=".6" stroke="#cf927a" stroke-width="2.4" stroke-dasharray="7 5"/>`;
  }

  const gauge = (g, frac, txt, ok) => {
    const el2 = $(`[data-g="${g}"]`);
    el2.querySelector('i').style.width = `${(clamp(frac) * 100).toFixed(1)}%`;
    el2.querySelector('.of-gv').textContent = txt;
    el2.dataset.ok = ok == null ? '' : String(ok);
  };
  function showScores(r, n) {
    if (!r) { gauge('iou', 0, '—', null); gauge('res', 0, '—', null); $('.of-evals').textContent = 'evaluations: —'; return; }
    gauge('iou', r.iou, r.iou.toFixed(2), r.iou >= IOU_MIN);
    gauge('res', r.res / 0.2, `${(r.res * 100).toFixed(1)} %`, r.res <= RES_MAX);
    $('.of-evals').textContent = n == null ? 'evaluations: —' : `evaluations: ${n} (at most ${MAX_EVAL})`;
  }
  function showLabel(q, text) {
    const lab = $('.of-label');
    lab.dataset.q = q || '';
    lab.textContent = text;
  }
  const beatEl = $('.of-beat');
  let shownBeat = -1;
  function showBeat(i) {
    if (i === shownBeat) return;
    shownBeat = i;
    beatEl.querySelector('.of-n').textContent = i < 0 ? '✎' : String(i + 1);
    beatEl.querySelector('h4').textContent = i < 0 ? 'Your template' : BEATS[i][0];
    beatEl.querySelector('p').textContent = i < 0
      ? 'Same outline, same camera, same anchor rule and acceptance checks. A cut changes the walls, not this silhouette; a handle does. With no template, the outline is only placed coarsely on the support plane.'
      : BEATS[i][1];
  }

  function drawStory(t) {
    const beat = fig.step;
    showBeat(beat);

    const p1 = phase(t, 0.015, 0.115), N = outline.length;
    const kpts = Math.min(N, Math.floor(p1 * N) + (p1 > 0 ? 1 : 0));
    dots.forEach((d, i) => d.setAttribute('opacity', i < kpts ? '1' : '0'));
    const closed = p1 >= 1;
    k('outline').setAttribute('opacity', closed ? '1' : '0');
    drawLine.setAttribute('points', closed ? '' : outline.slice(0, kpts).map(p => p.join(',')).join(' '));
    countText.textContent = `outline: ${kpts} point${kpts === 1 ? '' : 's'} (≤ 32)`;
    k('name').setAttribute('opacity', ease(phase(t, 0.11, 0.13)).toFixed(2));

    const p2 = ease(phase(t, 0.14, 0.2));
    k('photo').setAttribute('opacity', (1 - 0.55 * p2).toFixed(2));
    k('mask').setAttribute('opacity', (0.9 * p2).toFixed(2));
    const coneA = ease(phase(t, 0.15, 0.22)) * (1 - ease(phase(t, 0.44, 0.52)));
    setOpacity(cone, coneA); setOpacity(coneFoot, coneA);

    const view = ease(phase(t, 0.24, 0.29)) * (1 - ease(phase(t, 0.42, 0.48)));
    setView(view);
    const relA = ease(phase(t, 0.245, 0.27)) * (1 - ease(phase(t, 0.49, 0.54)));
    setOpacity(cube, relA);
    const spec = { ...SPEC0, cavity: t >= 0.345 };
    const bodyIn = easeOutBack(phase(t, 0.25, 0.285));
    let fitV = null;
    if (t >= 0.58) {
      const idx = Math.min(IMPS.length - 1, Math.floor(phase(t, 0.59, 0.82) * (IMPS.length - 1) + 1e-6));
      fitV = IMPS[idx];
    }
    const s = A0.s;
    const sp = fitV ? { ...spec, a: fitV.v[0], h: fitV.v[1] } : spec;
    const pose = fitV ? { x: fitV.v[2], y: fitV.v[3], yaw: fitV.v[4] } : A0.pose;
    buildTemplate(sp, t >= 0.86 ? (accepted(FINAL) ? 'mint' : 'weak') : 'lavender');
    const mix = ease(phase(t, 0.49, 0.56));
    placeTemplate(tmpl, pose, s, mix);
    relFrame.position.copy(REL_POS); relFrame.scale.setScalar(REL_SCALE);
    const xs = partsRel(SPEC0).flat().map(q => q[0]);
    cube.position.set((Math.min(...xs) + Math.max(...xs)) / 2, 0.5, 0);
    setOpacity(tmpl, t < 0.25 ? 0 : 1);
    if (t < 0.29) tmpl.scale.multiplyScalar(Math.max(0.001, bodyIn));
    if (handleMesh) handleMesh.scale.setScalar(Math.max(0.001, ease(phase(t, 0.355, 0.40))));

    const cp = phase(t, 0.295, 0.345);
    const c = cutterFor(SPEC0);
    setOpacity(c, cp > 0 && cp < 1 ? Math.min(1, cp * 4) : 0);
    c.position.copy(REL_POS).add(new THREE.Vector3(0, (FLOOR + lerp(0.9, 0, ease(cp))) * REL_SCALE, 0));
    c.scale.setScalar(REL_SCALE);
    if (coarseBox) setOpacity(coarseBox, 0);

    const ra = ease(phase(t, 0.43, 0.48));
    setOpacity(rayLine, ra * (t > 0.84 ? 0.5 : 1)); setOpacity(anchorDot, ra);
    k('ref').setAttribute('opacity', ra.toFixed(2));

    const showProj = ease(phase(t, 0.53, 0.57));
    drawProjection(showProj > 0 ? projectHulls(camera, sp, pose, s) : null, 0.62 * showProj);

    lCam.opacity = 1; lPlane.opacity = 1 - view;
    lAnchor.opacity = ra * (1 - view);
    lTmpl.anchor = tmpl.position.clone().add(new THREE.Vector3(0, (sp.h * tmpl.scale.x) + 2, 0));
    lTmpl.opacity = t >= 0.25 ? 1 : 0;
    lTmpl.html = t < 0.49 ? '<b>template</b><span>relative units, largest side ≈ 1</span>'
      : t < 0.58 ? '<b>placed at the anchor</b><span>scaled to the outline at that depth</span>'
        : t < 0.84 ? '<b>fitting</b><span>a few bounded parameters + pose</span>'
          : (accepted(FINAL) ? '<b>conditional</b><span>enters the twin</span>' : '<b>weak</b><span>information only</span>');

    if (fitV) showScores(fitV, fitV.n);
    else showScores(null);
    if (t >= 0.84) {
      if (accepted(FINAL)) showLabel('conditional', 'conditional: enters the twin (fit once current RGB confirms it, with no relaxed checks)');
      else showLabel('weak', 'weak: information only, never Twin physics');
    } else showLabel('', fitV ? 'fitting…' : 'no estimate yet');
  }

  const play = { fam: 'axial', a: SPEC0.a, h: SPEC0.h, cavity: true, handle: true, pose: { ...A0.pose }, s: A0.s, fitted: null, anim: null, label: '' };
  const RANGES = { a: [0.15, 0.5], h: [0.4, 1.1] };
  const sliders = [...fig.live.querySelectorAll('.of-slider input')];
  function syncPlayUI() {
    fig.live.querySelectorAll('[data-fam]').forEach(b => b.setAttribute('aria-pressed', String(mode === 'play' && b.dataset.fam === play.fam)));
    fig.live.querySelectorAll('[data-op]').forEach(b => {
      const dis = play.fam === 'none' || (b.dataset.op === 'cavity' && play.fam === 'ellipsoid');
      b.disabled = dis;
      b.setAttribute('aria-pressed', String(mode === 'play' && !dis && play[b.dataset.op]));
    });
    sliders.forEach(s => {
      const p = s.dataset.p, [lo, hi] = RANGES[p];
      s.disabled = play.fam === 'none';
      if (document.activeElement !== s) s.value = String(Math.round((play[p] - lo) / (hi - lo) * 1000));
      fig.live.querySelector(`[data-o="${p}"]`).textContent = play.fam === 'none' ? '—' : play[p].toFixed(2);
    });
    fig.live.querySelector('[data-sl="a"]').textContent = play.fam === 'box' ? 'half width' : 'radius';
    $('.of-fit').disabled = play.fam === 'none';
    $('.of-pnote').textContent = play.fam === 'ellipsoid' ? 'An ellipsoid takes no cavity cut here.' : play.fam === 'none' ? 'No template: centre from the outline’s ray, size from its width, orientation unknown.' : 'Relative units; scale and position come from the anchor. The fit only searches within bounds around your values, so a poor start can stay weak.';
  }
  function enterPlay() {
    if (mode !== 'play') { mode = 'play'; fig.pause(); }
    el.classList.add('of-mode-play');
  }
  function reanchor() {
    if (play.fam === 'none') return;
    const an = anchorFor(camera, outline, { fam: play.fam, a: play.a, h: play.h, handle: play.handle });
    play.pose = an.pose; play.s = an.s; play.fitted = null; play.label = '';
  }
  fig.live.querySelectorAll('[data-fam]').forEach(b => b.addEventListener('click', () => {
    enterPlay();
    play.fam = b.dataset.fam;
    if (play.fam === 'box') { play.a = 0.3; play.h = 0.7; } else if (play.fam === 'ellipsoid') { play.a = 0.36; play.h = 0.75; play.cavity = false; } else if (play.fam === 'axial') { play.a = 0.31; play.h = 0.7; }
    reanchor(); syncPlayUI(); fig.invalidate();
  }));
  fig.live.querySelectorAll('[data-op]').forEach(b => b.addEventListener('click', () => {
    enterPlay(); play[b.dataset.op] = !play[b.dataset.op];
    if (b.dataset.op === 'handle') reanchor(); else { play.fitted = null; play.label = ''; }
    syncPlayUI(); fig.invalidate();
  }));
  sliders.forEach(s => s.addEventListener('input', () => {
    enterPlay();
    const [lo, hi] = RANGES[s.dataset.p];
    play[s.dataset.p] = lo + (hi - lo) * s.value / 1000;
    play.fitted = null; play.label = '';
    syncPlayUI(); fig.invalidate();
  }));
  $('.of-fit').addEventListener('click', () => {
    enterPlay();
    if (play.fam === 'none') return;
    const spec = { fam: play.fam, a: play.a, h: play.h, cavity: play.cavity, handle: play.handle };
    const imps = optimize(camera, scorer, spec, play.pose, play.s);
    play.anim = { imps, t0: performance.now() };
    fig.invalidate();
  });

  const toStory = () => { mode = 'story'; el.classList.remove('of-mode-play'); syncPlayUI(); fig.invalidate(); };
  fig.controls?.addEventListener('click', e => { if (e.target.closest('button')) toStory(); });
  fig.controls?.querySelector('.fig-scrub')?.addEventListener('input', toStory);

  function drawPlay() {
    showBeat(-1);
    setView(0);
    dots.forEach(d => d.setAttribute('opacity', '1'));
    k('outline').setAttribute('opacity', '1'); drawLine.setAttribute('points', '');
    countText.textContent = `outline: ${outline.length} points (≤ 32)`;
    k('name').setAttribute('opacity', '1'); k('photo').setAttribute('opacity', '.45'); k('mask').setAttribute('opacity', '.9');
    k('ref').setAttribute('opacity', play.fam === 'none' ? '0' : '1');
    setOpacity(cone, 0); setOpacity(coneFoot, 0); setOpacity(cube, 0);
    if (cutter) setOpacity(cutter, 0);
    setOpacity(rayLine, play.fam === 'none' ? 0 : 1); setOpacity(anchorDot, play.fam === 'none' ? 0 : 1);
    lPlane.opacity = 1; lAnchor.opacity = play.fam === 'none' ? 0 : 1;
    if (play.fam === 'none') {
      if (tmpl) setOpacity(tmpl, 0);
      setOpacity(coarse(), 1);
      drawFoot(coarseBox.userData.foot);
      lTmpl.anchor = coarseBox.position.clone().add(new THREE.Vector3(0, 3, 0)); lTmpl.opacity = 1;
      lTmpl.html = '<b>coarse</b><span>one view, orientation unknown</span>';
      showScores(null); showLabel('coarse', 'coarse: an outline without a template, placed on the support plane');
      return;
    }
    if (coarseBox) setOpacity(coarseBox, 0);
    if (play.anim) {
      const { imps, t0 } = play.anim, u = clamp((performance.now() - t0) / 1600);
      const r = imps[Math.min(imps.length - 1, Math.floor(u * (imps.length - 1) + 1e-6))];
      play.a = r.v[0]; play.h = r.v[1]; play.pose = { x: r.v[2], y: r.v[3], yaw: r.v[4] };
      play.fitted = r; play.fittedN = r.n;
      if (u >= 1) { play.anim = null; play.label = accepted(r) ? 'conditional' : 'weak'; }
      else fig.invalidate();
      syncPlayUI();
    }
    const spec = { fam: play.fam, a: play.a, h: play.h, cavity: play.cavity && play.fam !== 'ellipsoid', handle: play.handle };
    const g = buildTemplate(spec, play.label === 'conditional' ? 'mint' : play.label === 'weak' ? 'weak' : 'lavender');
    setOpacity(g, 1);
    placeTemplate(g, play.pose, play.s, 1);
    if (handleMesh) handleMesh.scale.setScalar(1);
    const r = play.fitted || scorer.score(projectHulls(camera, spec, play.pose, play.s));
    drawProjection(projectHulls(camera, spec, play.pose, play.s));
    showScores(r, play.fitted ? play.fittedN : null);
    lTmpl.anchor = g.position.clone().add(new THREE.Vector3(0, spec.h * g.scale.x + 2, 0)); lTmpl.opacity = 1;
    if (play.label === 'conditional') { lTmpl.html = '<b>conditional</b><span>enters the twin</span>'; showLabel('conditional', 'conditional: both checks pass, enters the twin'); }
    else if (play.label === 'weak') { lTmpl.html = '<b>weak</b><span>information only</span>'; showLabel('weak', 'weak: a check fails; information only, never Twin physics'); }
    else { lTmpl.html = '<b>your template</b><span>not fitted yet</span>'; showLabel('', 'press “Fit to the outline”'); }
  }

  fig.onFrame(({ t }) => {
    if (mode === 'play') drawPlay(); else drawStory(t);
    stage.render();
  });
  const destroy = fig.destroy;
  fig.destroy = () => { ro.disconnect(); stage.dispose(); destroy(); };
  syncPlayUI();
  fig.ready();
}
