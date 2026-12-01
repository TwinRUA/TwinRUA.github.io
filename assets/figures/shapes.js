import { THREE, createFigure, createStage, inked, shapes, setOpacity, gridLines, orbit, fitDistance, lineMaterial,
  flatMaterial, edgeLines, ease, easeOut, clamp } from './kit.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';

const CSS_URL = new URL('./shapes.css', import.meta.url).href;
const STEP = 0.95, INTRO = 0.25, HOLD = 1.7;
const Y = 'yellow', L = 'lavender', P = 'peach';
const PI = Math.PI;

const G = {
  box: (w, h, d) => shapes.box(w, h, d),
  frustum: (rb, rt, h, seg = 40) => shapes.axial({ rBottom: rb, rTop: rt, h, segments: seg }),
  cup: (rb, rt, h, wall, floor) => shapes.cup({ rBottom: rb, rTop: rt, h, wall, floor, segments: 48 }),
  lathe: prof => shapes.lathe(prof.map(([r, y]) => [r, y]), 40),
  ell: (rx, ry, rz) => shapes.ellipsoid({ rx, ry, rz, segments: 32 }),

  extrude(outline, h, holes = []) {
    const sh = new THREE.Shape(outline.map(([x, z]) => new THREE.Vector2(x, -z)));
    for (const ho of holes) {
      const p = new THREE.Path();
      if (ho.r) p.absarc(ho.c[0], -ho.c[1], ho.r, 0, 2 * PI, true);
      else { const [x, z] = ho.c, s = ho.s / 2; p.moveTo(x - s, -z - s); p.lineTo(x - s, -z + s); p.lineTo(x + s, -z + s); p.lineTo(x + s, -z - s); p.closePath(); }
      sh.holes.push(p);
    }
    const g = new THREE.ExtrudeGeometry(sh, { depth: h, bevelEnabled: false, curveSegments: 28 });
    g.rotateX(-PI / 2);
    g.userData.flat = true;
    return g;
  },
  rect: (w, d) => [[-w / 2, d / 2], [w / 2, d / 2], [w / 2, -d / 2], [-w / 2, -d / 2]],

  hollowBox(w, h, d, wall, floor) {
    const a = w / 2, b = d / 2, i = a - wall, j = b - wall, f = floor, pos = [];
    const q = (...pts) => { const [p0, p1, p2, p3] = pts; pos.push(...p0, ...p1, ...p2, ...p0, ...p2, ...p3); };
    q([-a, 0, b], [a, 0, b], [a, h, b], [-a, h, b]); q([a, 0, -b], [-a, 0, -b], [-a, h, -b], [a, h, -b]);
    q([a, 0, b], [a, 0, -b], [a, h, -b], [a, h, b]); q([-a, 0, -b], [-a, 0, b], [-a, h, b], [-a, h, -b]);
    q([-a, 0, -b], [a, 0, -b], [a, 0, b], [-a, 0, b]);
    q([-a, h, b], [a, h, b], [i, h, j], [-i, h, j]); q([a, h, b], [a, h, -b], [i, h, -j], [i, h, j]);
    q([a, h, -b], [-a, h, -b], [-i, h, -j], [i, h, -j]); q([-a, h, -b], [-a, h, b], [-i, h, j], [-i, h, -j]);
    q([i, f, j], [-i, f, j], [-i, h, j], [i, h, j]); q([-i, f, -j], [i, f, -j], [i, h, -j], [-i, h, -j]);
    q([i, f, -j], [i, f, j], [i, h, j], [i, h, -j]); q([-i, f, j], [-i, f, -j], [-i, h, -j], [-i, h, j]);
    q([-i, f, j], [i, f, j], [i, f, -j], [-i, f, -j]);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    return g;
  },

  tube(R, r, a0, a1, plane = 'xy', nT = 48, nR = 12) {
    const pos = [], idx = [];
    for (let i = 0; i <= nT; i++) {
      const a = a0 + (a1 - a0) * i / nT, ca = Math.cos(a), sa = Math.sin(a);
      const rad = plane === 'xy' ? [ca, sa, 0] : [ca, 0, -sa];
      const w = plane === 'xy' ? [0, 0, 1] : [0, 1, 0];
      for (let j = 0; j <= nR; j++) {
        const ph = 2 * PI * j / nR, cp = Math.cos(ph), sp = Math.sin(ph);
        pos.push((R + r * cp) * rad[0] + r * sp * w[0], (R + r * cp) * rad[1] + r * sp * w[1], (R + r * cp) * rad[2] + r * sp * w[2]);
      }
    }
    for (let i = 0; i < nT; i++) for (let j = 0; j < nR; j++) {
      const a = i * (nR + 1) + j, b = (i + 1) * (nR + 1) + j;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    g.userData.arcTris = nR * 2;
    return g;
  },

  rod(a, b, r) {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b);
    const g = new THREE.CylinderGeometry(r, r, A.distanceTo(B), 28, 1);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize()));
    const m = A.clone().add(B).multiplyScalar(0.5);
    g.translate(m.x, m.y, m.z);
    return g;
  },

  disc(r) { const g = new THREE.CircleGeometry(r, 28); g.rotateX(-PI / 2); return g; },

  dish(rx, ry, rz) { const g = new THREE.SphereGeometry(1, 28, 10, 0, 2 * PI, PI / 2, PI / 2); g.scale(rx, ry, rz); g.userData.bare = true; return g; },
};

const xs4 = [-0.39, -0.13, 0.13, 0.39];
const egg6 = []; for (const z of [0.13, -0.13]) for (const x of [-0.27, 0, 0.27]) egg6.push([x, z]);
const T_OUT = [[-0.15, 0.4], [0.15, 0.4], [0.15, -0.1], [0.5, -0.1], [0.5, -0.35], [-0.5, -0.35], [-0.5, -0.1], [-0.15, -0.1]];
const L_OUT = [[-0.5, 0.35], [0.5, 0.35], [0.5, 0.05], [-0.2, 0.05], [-0.2, -0.45], [-0.5, -0.45]];
const loopOf = pts => { const out = []; pts.forEach((p, i) => { const q = pts[(i + 1) % pts.length]; out.push(p[0], 0.004, p[1], q[0], 0.004, q[1]); }); return out; };

const OBJECTS = {
  mug: { tpl: 'loop', note: 'template: loop with an axial body',
    steps: [{ op: 'base', text: 'axial' }, { op: 'cut', text: 'hollow' }, { op: 'add', text: 'loop (handle)' }],
    pieces: [
      { parts: [{ geo: () => G.frustum(0.27, 0.3, 0.62) }], color: L, step: 0, anim: 'grow', until: 1 },
      { parts: [{ geo: () => G.frustum(0.235, 0.265, 0.6, 24), at: [0, 0.06, 0] }], step: 1, anim: 'ghost' },
      { parts: [{ geo: () => G.cup(0.27, 0.3, 0.62, 0.04, 0.06) }], color: L, step: 1, anim: 'swap' },
      { parts: [{ geo: () => G.tube(0.17, 0.04, -0.58 * PI, 0.58 * PI), at: [0.31, 0.31, 0] }], color: L, step: 2, anim: 'arc' },
    ] },
  bowl: { tpl: 'axial', note: 'template: axial',
    steps: [{ op: 'base', text: 'axial' }, { op: 'cut', text: 'hollow' }],
    pieces: [
      { parts: [{ geo: () => G.frustum(0.3, 0.55, 0.3) }], color: L, step: 0, anim: 'grow', until: 1 },
      { parts: [{ geo: () => G.frustum(0.27, 0.51, 0.27, 24), at: [0, 0.05, 0] }], step: 1, anim: 'ghost' },
      { parts: [{ geo: () => G.cup(0.3, 0.55, 0.3, 0.04, 0.05) }], color: L, step: 1, anim: 'swap' },
    ] },
  bottle: { tpl: 'axial', note: 'template: axial, a profile of sections',
    steps: [{ op: 'base', text: 'axial: body section' }, { op: 'shape', text: 'shoulder section' }, { op: 'shape', text: 'neck sections' }],
    pieces: [
      { parts: [{ geo: () => G.lathe([[0.22, 0], [0.22, 0.55]]) }], color: L, step: 0, anim: 'grow', until: 1, untilFrac: 0 },
      { parts: [{ geo: () => G.lathe([[0.22, 0], [0.22, 0.55], [0.09, 0.72]]) }], color: L, step: 1, anim: 'extend', from: 0.55 / 0.72, until: 2, untilFrac: 0 },
      { parts: [{ geo: () => G.lathe([[0.22, 0], [0.22, 0.55], [0.09, 0.72], [0.085, 0.72], [0.085, 0.9], [0.1, 0.9], [0.1, 0.95]]) }], color: L, step: 2, anim: 'extend', from: 0.72 / 0.95 },
    ] },
  ring: { tpl: 'loop', note: 'template: loop, a full ring with no body',
    steps: [{ op: 'base', text: 'loop: round rod along a circle' }],
    pieces: [{ parts: [{ geo: () => G.tube(0.36, 0.07, 0, 2 * PI, 'xz', 64, 14), at: [0, 0.07, 0] }], color: L, step: 0, anim: 'arc' }] },
  tray: { tpl: 'box', note: 'template: box',
    steps: [{ op: 'base', text: 'box' }, { op: 'cut', text: 'hollow' }],
    pieces: [
      { parts: [{ geo: () => G.box(1, 0.22, 0.7) }], color: Y, step: 0, anim: 'grow', until: 1 },
      { parts: [{ geo: () => G.box(0.88, 0.2, 0.58), at: [0, 0.05, 0] }], step: 1, anim: 'ghost' },
      { parts: [{ geo: () => G.hollowBox(1, 0.22, 0.7, 0.06, 0.05) }], color: Y, step: 1, anim: 'swap' },
    ] },
  rack: { tpl: 'box', note: 'template: box',
    steps: [{ op: 'base', text: 'box' }, { op: 'cut', text: '4 cylinders' }],
    pieces: [
      { parts: [{ geo: () => G.box(1.1, 0.3, 0.34) }], color: Y, step: 0, anim: 'grow', until: 1 },
      { parts: xs4.map(x => ({ geo: () => G.frustum(0.085, 0.085, 0.3, 20), at: [x, 0.08, 0] })), step: 1, anim: 'ghost' },
      { parts: [{ geo: () => G.extrude(G.rect(1.1, 0.34), 0.3, xs4.map(x => ({ c: [x, 0], r: 0.085 }))) },
        ...xs4.map(x => ({ geo: () => G.disc(0.085), at: [x, 0.08, 0] }))], color: Y, step: 1, anim: 'swap' },
    ] },
  stamp: { tpl: 'box', note: 'template: box with two additions',
    steps: [{ op: 'base', text: 'box' }, { op: 'add', text: 'cylinder' }, { op: 'add', text: 'ellipsoid' }],
    pieces: [
      { parts: [{ geo: () => G.box(0.7, 0.2, 0.5) }], color: Y, step: 0, anim: 'grow' },
      { parts: [{ geo: () => G.frustum(0.1, 0.1, 0.3), at: [0, 0.2, 0] }], color: L, step: 1, anim: 'drop' },
      { parts: [{ geo: () => G.ell(0.17, 0.13, 0.17), at: [0, 0.49, 0] }], color: P, step: 2, anim: 'drop' },
    ] },
  egg: { tpl: 'ellipsoid', note: 'template: ellipsoid',
    steps: [{ op: 'base', text: 'ellipsoid' }, { op: 'shape', text: '3 semi-axes' }],
    pieces: [{ parts: [{ geo: () => G.ell(0.3, 0.42, 0.3) }], color: P, step: 0, anim: 'grow', motion: [{ step: 1, key: 'sy', from: 0.3 / 0.42, to: 1 }] }] },
  tblock: { tpl: 'extrusion', note: 'template: extrusion',
    steps: [{ op: 'base', text: 'outline (T)' }, { op: 'shape', text: 'pushed up' }],
    pieces: [
      { line: () => loopOf(T_OUT), step: 0, anim: 'line', until: 1, untilFrac: 1 },
      { parts: [{ geo: () => G.extrude(T_OUT, 0.25) }], color: Y, step: 1, anim: 'grow' },
    ] },
  lplate: { tpl: 'extrusion', note: 'template: extrusion with two cuts',
    steps: [{ op: 'base', text: 'outline (L)' }, { op: 'shape', text: 'pushed up' }, { op: 'cut', text: '2 cylinders' }],
    pieces: [
      { line: () => loopOf(L_OUT), step: 0, anim: 'line', until: 1, untilFrac: 1 },
      { parts: [{ geo: () => G.extrude(L_OUT, 0.1) }], color: Y, step: 1, anim: 'grow', until: 2 },
      { parts: [[0.3, 0.2], [-0.35, -0.28]].map(([x, z]) => ({ geo: () => G.frustum(0.07, 0.07, 0.24, 20), at: [x, -0.02, z] })), step: 2, anim: 'ghost' },
      { parts: [{ geo: () => G.extrude(L_OUT, 0.1, [{ c: [0.3, 0.2], r: 0.07 }, { c: [-0.35, -0.28], r: 0.07 }]) }], color: Y, step: 2, anim: 'swap' },
    ] },
  socket: { tpl: 'mating', note: 'template: mating, a receiver and an insert',

    steps: [{ op: 'base', text: 'receiver plate with entrance holes' }, { op: 'part', text: 'insert (peg)' }],
    pieces: [
      { parts: [{ geo: () => G.extrude(G.rect(0.9, 0.6), 0.12, [{ c: [-0.23, 0], r: 0.11 }, { c: [0.2, 0], s: 0.18 }]), at: [-0.15, 0, 0] }], color: Y, step: 0, anim: 'grow' },
      { parts: [{ geo: () => G.frustum(0.1, 0.1, 0.38), at: [0.6, 0, 0.05] }], color: L, step: 1, anim: 'drop' },
    ] },
  stand: { tpl: 'compound', note: 'template: compound, rigid parts with their own poses',
    steps: [{ op: 'base', text: 'plate (box)' }, { op: 'part', text: 'post (axial)' }, { op: 'part', text: 'bar (axial)' }],
    pieces: [
      { parts: [{ geo: () => G.box(0.8, 0.07, 0.5) }], color: Y, step: 0, anim: 'grow' },
      { parts: [{ geo: () => G.frustum(0.04, 0.04, 0.75, 24), at: [0, 0.07, 0] }], color: L, step: 1, anim: 'drop' },
      { parts: [{ geo: () => G.rod([-0.32, 0.82, 0], [0.32, 0.82, 0], 0.035) }], color: L, step: 2, anim: 'drop' },
    ] },
  hammer: { tpl: 'compound', note: 'template: compound',
    steps: [{ op: 'base', text: 'handle (axial)' }, { op: 'part', text: 'head (box)' }],
    pieces: [
      { parts: [{ geo: () => G.rod([-0.55, 0.07, 0], [0.45, 0.07, 0], 0.045) }], color: L, step: 0, anim: 'drop' },
      { parts: [{ geo: () => G.box(0.14, 0.14, 0.44), at: [0.5, 0, 0] }], color: Y, step: 1, anim: 'drop' },
    ] },
  drawer: { tpl: 'articulated', note: 'template: articulated, a slot container',
    steps: [{ op: 'base', text: 'box' }, { op: 'cut', text: 'slot' }, { op: 'part', text: 'slider' }, { op: 'joint', text: 'prismatic joint' }],
    pieces: [
      { parts: [{ geo: () => G.box(0.8, 0.45, 0.6) }], color: Y, step: 0, anim: 'grow', until: 1 },
      { parts: [{ geo: () => G.box(0.7, 0.35, 0.6), at: [0, 0.05, 0.05] }], step: 1, anim: 'ghost' },
      { parts: [{ geo: () => { const g = G.hollowBox(0.8, 0.6, 0.45, 0.05, 0.05); g.rotateX(PI / 2); g.translate(0, 0.225, -0.3); return g; } }], color: Y, step: 1, anim: 'swap' },
      { parts: [{ geo: () => G.hollowBox(0.66, 0.32, 0.52, 0.035, 0.035), at: [0, 0.06, 0.03] }], color: Y, step: 2, anim: 'fade',
        motion: [{ step: 3, key: 'z', from: 0, to: 0.36 }] },
    ] },
  eggbox: { tpl: 'articulated', note: 'template: articulated, a recessed holder',
    steps: [{ op: 'base', text: 'box' }, { op: 'cut', text: '6 ellipsoids' }, { op: 'part', text: 'lid' }, { op: 'joint', text: 'hinge' }],
    pieces: [
      { parts: [{ geo: () => G.box(0.9, 0.2, 0.6) }], color: Y, step: 0, anim: 'grow', until: 1 },
      { parts: egg6.map(([x, z]) => ({ geo: () => shapes.ellipsoid({ rx: 0.1, ry: 0.08, rz: 0.1, segments: 8 }), at: [x, 0.12, z] })), step: 1, anim: 'ghost' },
      { parts: [{ geo: () => G.extrude(G.rect(0.9, 0.6), 0.2, egg6.map(([x, z]) => ({ c: [x, z], r: 0.1 }))) },
        ...egg6.map(([x, z]) => ({ geo: () => G.dish(0.1, 0.07, 0.1), at: [x, 0.2, z] }))], color: Y, step: 1, anim: 'swap' },
      { parts: [{ geo: () => G.box(0.9, 0.04, 0.6), at: [0, 0.2, 0] }], pivot: [0, 0.2, -0.3], color: Y, step: 2, anim: 'drop',
        motion: [{ step: 3, key: 'rx', from: 0, to: -105 * PI / 180 }] },
    ] },
  shoe: { tpl: 'irregular', note: 'template: irregular, a coarse proxy',
    steps: [{ op: 'base', text: 'proxy: box' }, { op: 'part', text: 'ellipsoid' }, { op: 'part', text: 'ellipsoid' }],
    pieces: [
      { parts: [{ geo: () => G.box(1, 0.08, 0.36) }], color: Y, step: 0, anim: 'grow' },
      { parts: [{ geo: () => G.ell(0.33, 0.16, 0.17), at: [-0.17, 0.08, 0] }], color: P, step: 1, anim: 'drop' },
      { parts: [{ geo: () => G.ell(0.27, 0.09, 0.15), at: [0.23, 0.08, 0] }], color: P, step: 2, anim: 'drop' },
    ] },
};

function ensureCss() {
  if (document.querySelector(`link[href="${CSS_URL}"]`) || document.querySelector('link[href$="figures/shapes.css"]')) return;
  const l = document.createElement('link');
  l.rel = 'stylesheet'; l.href = CSS_URL;
  document.head.append(l);
}
function h(tag, cls, html) { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const OPS = { cut: '− ', add: '+ ' };

export function mount(el, options = {}) {
  ensureCss();
  const src = el.querySelector('.fig-poster .shp');
  if (!src) throw new Error('shapes poster missing');

  const items = [...src.querySelectorAll('.shp-obj')].map(li => ({ id: li.dataset.obj, name: li.querySelector('.shp-name').textContent, recipe: li.querySelector('.shp-rec').textContent }))
    .filter(it => OBJECTS[it.id]);
  let acc = 0;
  for (const it of items) {
    const o = OBJECTS[it.id];
    it.def = o;
    it.build = INTRO + o.steps.length * STEP;
    it.start = acc;
    it.slot = it.build + HOLD;
    acc += it.slot;
  }
  const TOTAL = acc;
  const startT = 0;

  const fig = createFigure(el, {
    duration: TOTAL, loop: true, controls: 'play', label: 'Shape language', start: startT,
    posterT: (items[0].build + 0.05) / TOTAL,
    statusText: t => { const it = itemAt(t * TOTAL); return `${items.indexOf(it) + 1} / ${items.length} · ${it.name}`; },
  });

  const root = src.cloneNode(true);
  root.classList.add('shp-live');
  root.querySelectorAll('[id]').forEach(e => { e.id += '-L'; });
  root.querySelectorAll('[clip-path]').forEach(e => e.setAttribute('clip-path', e.getAttribute('clip-path').replace(/#([\w-]+)/, '#$1-L')));
  fig.live.append(root);

  const box = h('div', 'shp-build shp-stagebox');
  box.innerHTML = '<div class="shp-head"><h4 class="shp-k"><i>4</i>one object, built step by step</h4><span class="shp-hint">Click an object to see how it is built.</span></div>';
  const stageEl = h('div', 'shp-stage');
  const title = h('div', 'shp-title');
  stageEl.append(title, h('span', 'shp-tag', 'Illustration'));
  const steps = h('p', 'shp-steps');
  steps.setAttribute('aria-live', 'polite');
  box.append(stageEl, steps, h('p', 'shp-note', 'The base shape comes first; then each addition lands and each cut (dashed) is taken away.'));
  root.querySelector('.shp-example').before(box);

  const grid = root.querySelector('.shp-grid');
  const newGrid = h('div', 'shp-grid');
  newGrid.setAttribute('role', 'group');
  newGrid.setAttribute('aria-label', 'Objects');
  const buttons = [];
  for (const li of [...grid.children]) {
    const it = items.find(x => x.id === li.dataset.obj);
    if (!it) continue;
    const b = h('button', 'shp-obj', li.innerHTML);
    b.type = 'button';
    b.dataset.obj = it.id;
    b.setAttribute('aria-pressed', 'false');
    b.setAttribute('aria-label', `${it.name}: ${it.recipe}. Show how it is built`);
    b.onclick = () => select(it.id, true);
    b.onkeydown = e => {
      const k = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
      if (!k) return;
      e.preventDefault();
      const i = (buttons.indexOf(b) + k + buttons.length) % buttons.length;
      buttons[i].focus();
    };
    buttons.push(b);
    newGrid.append(b);
  }
  grid.replaceWith(newGrid);
  const tplItems = [...root.querySelectorAll('.shp-tpl li[data-tpl]')];

  const sub = {
    live: stageEl,
    onResize(fn) {
      const ro = new ResizeObserver(en => { const r = en[0].contentRect; if (r.width) { fn({ width: r.width, height: r.height }); fig.invalidate(); } });
      ro.observe(stageEl);
      const r = stageEl.getBoundingClientRect();
      if (r.width) fn({ width: r.width, height: r.height });
      return sub;
    },
  };
  let stage;
  try {

    const aspect = { breakpoint: 0, narrow: 1, get wide() { const w = stageEl.clientWidth; return innerWidth > 900 ? 0.82 : w > 600 ? 1.6 : 1.15; } };
    stage = createStage(sub, { fov: 26, aspect });
  } catch (err) { fig.fail(err); root.remove(); return; }
  fig.stage = stage;
  const grid3 = gridLines(stage, { w: 2.4, d: 2.4, step: 0.2, col: 'grid', width: 1 });
  stage.scene.add(grid3);

  const built = new Map();
  function ghostOf(geo) {
    const g = new THREE.Group();
    g.add(new THREE.Mesh(geo, flatMaterial('grey', { opacity: 0.4 })));
    g.add(edgeLines(stage, geo, { angle: 30, dashed: true, col: 'figInk', width: 1.5, dashSize: 0.035, gapSize: 0.026 }));
    return g;
  }
  function make(it) {
    if (built.has(it.id)) return built.get(it.id);
    const group = new THREE.Group();
    const pieces = it.def.pieces.map(pc => {
      const node = new THREE.Group();
      const holder = new THREE.Group();
      holder.add(node);
      if (pc.pivot) holder.position.set(...pc.pivot);
      const off = pc.pivot ? pc.pivot.map(v => -v) : [0, 0, 0];
      const fills = [];
      if (pc.line) {
        const pos = pc.line();
        const g = new LineSegmentsGeometry().setPositions(pos);
        const line = new LineSegments2(g, lineMaterial(stage, { width: 1.6, col: 'figInk', dashed: true, dashSize: 0.045, gapSize: 0.03 }));
        line.computeLineDistances();
        node.add(line);
        fills.push({ line, n: pos.length / 6 });
      }
      for (const part of pc.parts || []) {
        const geo = part.geo();
        const ud = geo.userData;
        const obj = pc.anim === 'ghost' ? ghostOf(geo) : inked(stage, geo, { color: pc.color, outline: ud.flat || ud.bare ? 0 : 1.5,
          edges: pc.anim === 'arc' || ud.bare ? 0 : ud.flat ? 1.5 : 1.1, edgeAngle: 30 });
        const at = part.at || [0, 0, 0];
        obj.position.set(at[0] + off[0], at[1] + off[1], at[2] + off[2]);
        node.add(obj);
        fills.push({ obj, geo });
      }
      group.add(holder);
      return { pc, node, holder, fills };
    });
    group.visible = false;
    stage.scene.add(group);

    const rec = { group, pieces };
    pose(rec, it, 99);
    group.updateMatrixWorld(true);
    const bb = new THREE.Box3();
    for (const p of pieces) if (p.pc.anim !== 'ghost' && !p.pc.line && p.holder.visible) bb.expandByObject(p.holder);
    rec.center = bb.getCenter(new THREE.Vector3());
    rec.size = bb.getSize(new THREE.Vector3());
    built.set(it.id, rec);
    return rec;
  }

  const stepStart = k => INTRO + k * STEP;
  function pose(rec, it, tau) {
    for (const p of rec.pieces) {
      const { pc, node, holder } = p;
      const s0 = stepStart(pc.step), u = (tau - s0) / STEP;
      let vis = u >= 0;
      if (pc.until != null) {
        const frac = pc.untilFrac ?? 0.55;
        if (tau >= stepStart(pc.until) + frac * STEP) vis = false;
      }
      if (pc.anim === 'ghost' && u >= 1) vis = false;
      if (pc.anim === 'swap' && u < 0.55) vis = false;
      holder.visible = vis;
      node.position.set(0, 0, 0);
      node.scale.set(1, 1, 1);
      if (!vis) continue;
      const q = clamp(u);
      if (pc.anim === 'grow') node.scale.y = Math.max(0.002, easeOut(q));
      else if (pc.anim === 'drop') node.position.y = (1 - easeOut(q)) * 0.4;
      else if (pc.anim === 'extend') node.scale.y = pc.from + (1 - pc.from) * ease(q);
      else if (pc.anim === 'fade') { for (const f of p.fills) if (f.obj) setOpacity(f.obj, Math.max(0.01, q < 1 ? ease(q) : 1)); }
      else if (pc.anim === 'arc') {
        for (const f of p.fills) {
          const n = f.geo.index.count, tri = f.geo.userData.arcTris * 3;
          const c = q >= 1 ? n : Math.max(tri, Math.round(ease(q) * n / tri) * tri);
          f.obj.userData.parts.fill.geometry.setDrawRange(0, c);
          f.obj.userData.parts.outline?.geometry.setDrawRange(0, c);
        }
      } else if (pc.anim === 'line') {
        for (const f of p.fills) if (f.line) f.line.geometry.instanceCount = Math.max(1, Math.ceil(clamp(u * 1.4) * f.n));
      } else if (pc.anim === 'ghost') {
        node.position.y = (1 - ease(q / 0.5)) * 0.45;
        const a = q < 0.5 ? ease(q / 0.5) : q < 0.75 ? 1 : 1 - ease((q - 0.75) / 0.25);
        for (const f of p.fills) if (f.obj) setOpacity(f.obj, Math.max(0.01, a));
      }
      holder.rotation.x = 0;
      for (const m of pc.motion || []) {
        const v = m.from + (m.to - m.from) * ease((tau - stepStart(m.step)) / STEP);
        if (m.key === 'sy') node.scale.y *= v;
        else if (m.key === 'z') node.position.z += v;
        else if (m.key === 'rx') holder.rotation.x = v;
      }
    }
  }

  function renderSteps(it) {
    steps.innerHTML = it.def.steps.map((s, i) => (i ? '<span class="shp-dot" aria-hidden="true">·</span>' : '')
      + `<span class="shp-tok" data-op="${s.op}" data-s="todo">${OPS[s.op] || ''}${esc(s.text)}</span>`).join('');
    title.innerHTML = `${esc(it.name)}<small>${esc(it.def.note)}</small>`;
  }
  function markSteps(it, tau) {
    const toks = steps.querySelectorAll('.shp-tok');
    it.def.steps.forEach((_, i) => {
      const s0 = stepStart(i);
      toks[i].dataset.s = tau < s0 ? 'todo' : (tau < s0 + STEP && tau < it.build) ? 'now' : 'done';
    });
  }

  function itemAt(time) {
    time = ((time % TOTAL) + TOTAL) % TOTAL;
    for (let i = items.length - 1; i >= 0; i--) if (time >= items[i].start - 1e-6) return items[i];
    return items[0];
  }

  let current = null, single = null;
  const basePlay = fig.play;
  fig.play = () => { single = null; basePlay(); };
  function select(id, user) {
    const it = items.find(x => x.id === id);
    if (!it) return;
    if (fig.reduced) { fig.pause(); fig.seek((it.start + it.build + 0.02) / TOTAL); return; }
    fig.seek((it.start + 1e-3) / TOTAL);
    basePlay();
    single = user === false ? null : it;
  }
  fig.select = select;

  fig.seekObj = (sec, id) => { const it = items.find(x => x.id === id) || current || items[0]; single = null; fig.pause(); fig.seek((it.start + Math.min(sec, it.slot - 0.01)) / TOTAL); };

  let fitW = 0, fitH = 0;
  stage.onResize(sz => { fitW = sz.width; fitH = sz.height; if (current) frame(built.get(current.id)); });
  function frame(rec) {
    const cam = stage.camera;
    const r = Math.max(rec.size.x, rec.size.z) * 0.62 + 0.05, hh = Math.max(rec.size.y * 0.5, r * 0.55) + 0.06;
    cam.aspect = (fitW || 1) / (fitH || 1);
    const dist = fitDistance(cam, r, hh, 1.45);
    orbit(cam, { target: [rec.center.x, rec.center.y * 0.9, rec.center.z], azimuth: 35, elevation: 26, distance: dist });
    grid3.position.set(rec.center.x, 0, rec.center.z);
  }

  fig.onFrame(({ t }) => {
    const time = t * TOTAL;
    let it = itemAt(time);
    if (single && it !== single) it = single;
    let tau = time - it.start;
    if (single && tau >= it.build + 0.35) {
      tau = it.build + 0.35;
      fig.pause();
      fig.seek((it.start + tau) / TOTAL);
      single = null;
    }
    if (it !== current) {
      if (current) built.get(current.id).group.visible = false;
      current = it;
      const rec = make(it);
      rec.group.visible = true;
      frame(rec);
      renderSteps(it);
      buttons.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.obj === it.id)));
      tplItems.forEach(li => { li.dataset.on = String(li.dataset.tpl === it.def.tpl); });
    }
    pose(built.get(it.id), it, tau);
    markSteps(it, tau);
    stage.render();
  });

  fig.ready();
  if (options.autoplay === false) fig.pause();
  return fig;
}
