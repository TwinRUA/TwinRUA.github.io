import { createFigure, svgEl, ease, phase, clamp, lerp } from './kit.js';

const CSS_HREF = new URL('./pipeline.css', import.meta.url).href;
function loadCss() {
  if (document.querySelector('link[data-pipeline-css]')) return Promise.resolve();
  const l = document.createElement('link');
  l.rel = 'stylesheet'; l.href = CSS_HREF; l.dataset.pipelineCss = '';
  const done = new Promise(r => { l.onload = r; l.onerror = r; setTimeout(r, 1500); });
  document.head.append(l);
  return done;
}

const BEAT = [0, 0.10, 0.20, 0.38, 0.45, 0.53, 0.76, 0.86];
const EXEC = [0.555, 0.755];
const MOTION_STEPS = 36;
const TWIN_RATE = 0.62;
const FRAME_EVERY = 0.028;
const PUBS = [{ at: 'step12', reply: 0.735 }, { at: 0.735, reply: 0.885 }];
const START = { step: 412, turn: 7 };
const PALETTE = { ink: '#49505d', green: '#53897d', warn: '#b9775f', mint: '#b8d9cf', yellow: '#f2dfa1', peach: '#edbfad', paper: '#ffffff' };

const robotRate = MOTION_STEPS / (EXEC[1] - EXEC[0]);
const executed = t => Math.round(MOTION_STEPS * phase(t, EXEC[0], EXEC[1]));
const tStep = k => EXEC[0] + (k / MOTION_STEPS) * (EXEC[1] - EXEC[0]);

function twinSteps(t) {
  const t0 = EXEC[0] + 0.008;
  if (t < t0) return 0;
  const tq = t0 + Math.floor((t - t0) / FRAME_EVERY) * FRAME_EVERY;
  return clamp(Math.min(executed(tq), Math.floor(TWIN_RATE * robotRate * (tq - t0))), 0, MOTION_STEPS);
}
const ageAt = t => executed(t) - twinSteps(t);
const freshness = a => (a <= 5 ? 'fresh' : a <= 25 ? 'lagging' : 'stale');
const pubTimes = () => PUBS.map(p => ({ at: p.at === 'step12' ? tStep(12) : p.at, reply: p.reply }));

const PACKETS = [
  ['obs', 'obs', 0.015, 0.09, 'act'],
  ['read', '', 0.10, 0.135, 'est'],
  ['up', 'obs + twin block', 0.13, 0.19, 'act'],
  ['down', 'twin query', 0.235, 0.265, 'free'],
  ['up', 'pose hint', 0.27, 0.30, 'free'],
  ['down', 'ik', 0.305, 0.33, 'free'],
  ['up', 'joints', 0.335, 0.36, 'free'],
  ['down', 'move', 0.39, 0.45, 'act'],
  ['read', '', 0.762, 0.795, 'est'],
  ['up', 'obs + feedback', 0.80, 0.855, 'act'],
  ['down', 'move', 0.87, 0.915, 'warn'],
  ['up', 'refused', 0.935, 0.975, 'warn'],
];
const ROW_ON = {
  guard: [[0.45, 0.49], [0.912, 0.95]], check: [[0.49, 0.53]], run: [[0.53, 0.76]], feedback: [[0.755, 0.80]],
  feed: [[0.555, 0.80]], reader: [[0.10, 0.14], [0.76, 0.80]],
};
const CODE_ON = [[0.20, 0.235], [0.235, 0.30], [0.30, 0.365], [0.38, 0.45], [0.86, 0.93]];
const within = (t, spans) => spans.some(([a, b]) => t >= a && t < b);

function makeView(svg) {
  const q = s => svg.querySelector(s);
  const qa = s => [...svg.querySelectorAll(s)];
  const v = {
    svg, tall: svg.dataset.layout === 'tall',
    routeEls: Object.fromEntries(qa('path[data-route]').map(p => [p.dataset.route, p])),
    routes: {},
    layer: q('[data-layer="packets"]'),
    rows: Object.fromEntries(qa('[data-row]').map(r => [r.dataset.row, r])),
    marks: Object.fromEntries(qa('[data-mark]').map(m => [m.dataset.mark, m])),
    code: qa('[data-code]'),
    badges: qa('[data-beat]'),
    step: q('[data-pl="step"]'), turn: q('[data-pl="turn"]'),
    blockAge: q('[data-pl="block-age"]'), blockBox: q('[data-pl="block-box"]'),
    ageText: q('[data-pl="age-text"]'), ageBar: q('[data-pl="age-bar"]'),
    frameStep: q('[data-pl="frame-step"]'), files: q('[data-pl="files"]'),
    refused: q('[data-pl="refused"]'),
    outline: q('[data-pl="outline"]'), mstatus: q('[data-pl="mstatus"]'), tpl: q('[data-tpl="axial"]'),
    estOutline: q('[data-pl="est-outline"]'), estCup: q('[data-pl="est-cup"]'),
    flashes: qa('[data-cam]'), rcam: q('[data-pl="rcam"]'),
    key: q('[data-pl="key"]'), say: q('[data-pl="say"]'),
    arms: qa('[data-arm]').map(a => {
      const num = k => a.dataset[k].split(',').map(Number);
      return { el: a, s: num('s'), l: num('l'), k: Number(a.dataset.k), a: num('a'), b: num('b'), moves: a.dataset.arm === 'R',
        dark: a.querySelector('.arm-dark'), light: a.querySelector('.arm-light'), elbow: a.querySelector('.arm-elbow'), hand: a.querySelector('.arm-hand') };
    }),
    packets: [], dots: {}, said: -1,
  };
  if (v.estCup) v.estCupBase = v.estCup.getAttribute('transform') || '';
  if (v.rcam) v.rcamBase = v.rcam.getAttribute('transform').replace(/scale\([^)]*\)/, '');
  if (v.outline) { v.outline.setAttribute('stroke-dasharray', '1 1'); v.outline.setAttribute('stroke-dashoffset', '1'); }
  if (v.refused) v.refused.classList.add('pl-refused');

  for (const k of ['guard', 'check']) {
    const m = v.marks[k];
    if (!m) continue;
    m.dot = m.querySelector('circle');
    m.ok = svgEl('path', { d: 'M-3 0l2 2.4 4-4.6', fill: 'none', stroke: PALETTE.ink, 'stroke-width': 1.6, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', opacity: 0 }, m);
    m.no = svgEl('path', { d: 'M-2.6 -2.6l5.2 5.2M2.6 -2.6l-5.2 5.2', fill: 'none', stroke: PALETTE.ink, 'stroke-width': 1.6, 'stroke-linecap': 'round', opacity: 0 }, m);
  }
  return v;
}

function route(v, name) {
  if (v.routes[name] !== undefined) return v.routes[name];
  const el = v.routeEls[name];
  let fn = null;
  try {
    const L = el?.getTotalLength();
    if (L > 0) fn = u => el.getPointAtLength(clamp(u) * L);
  } catch { fn = null; }
  v.routes[name] = fn;
  return fn;
}

function packetEl(v, i, label, kind) {
  if (v.packets[i]) return v.packets[i];
  const g = svgEl('g', { class: `pl-packet pl-packet-${kind}` }, v.layer);
  if (label) {
    const size = 10, w = Math.max(28, label.length * size * 0.6 + 14);
    const fill = kind === 'warn' ? '#faede7' : kind === 'free' ? '#eaf3ee' : '#ffffff';
    const stroke = kind === 'warn' ? '#cf927a' : kind === 'free' ? PALETTE.green : PALETTE.ink;
    svgEl('rect', { x: -w / 2, y: -8.5, width: w, height: 17, rx: 8.5, fill, stroke, 'stroke-width': 1.2 }, g);
    const tx = svgEl('text', { x: 0, y: 3.4, 'font-size': size, fill: kind === 'warn' ? '#8a5a48' : '#4c4a57', 'text-anchor': 'middle' }, g);
    tx.textContent = label;
  } else {
    svgEl('circle', { r: 5, fill: PALETTE.mint, stroke: PALETTE.green, 'stroke-width': 1.3 }, g);
  }
  v.packets[i] = g;
  return g;
}

function dotPool(v, key, n, attrs) {
  const { tag = 'circle', ...rest } = attrs;
  v.dots[key] ??= Array.from({ length: n }, () => svgEl(tag, { ...rest, opacity: 0 }, v.layer));
  return v.dots[key];
}

function place(el, p, extra = '') { el.setAttribute('transform', `translate(${p.x.toFixed(1)} ${p.y.toFixed(1)})${extra}`); }

function solveElbow(s, w, [l1, l2], k) {
  const dx = w[0] - s[0], dy = w[1] - s[1];
  const d = clamp(Math.hypot(dx, dy), Math.abs(l1 - l2) + 1e-3, l1 + l2 - 1e-3);
  const a = Math.acos(clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1));
  const th = Math.atan2(dy, dx) + k * a;
  return [s[0] + l1 * Math.cos(th), s[1] + l1 * Math.sin(th)];
}

function wrap(s, max) {
  const out = []; let line = '';
  for (const w of s.split(' ')) {
    if (line && (line + ' ' + w).length > max) { out.push(line); line = w; } else line = line ? line + ' ' + w : w;
  }
  if (line) out.push(line);
  return out;
}

function render(v, st, beats) {
  const { t, k, loops } = st;
  const base = START.step + MOTION_STEPS * loops;
  const ex = executed(t), tw = twinSteps(t), age = ex - tw;

  v.badges.forEach(b => b.classList.toggle('on', Number(b.dataset.beat) === k + 1));
  if (v.say && v.said !== k) {
    v.said = k;
    if (v.key) v.key.style.display = 'none';
    v.say.replaceChildren();
    const lines = v.tall ? wrap(beats[k][1], 36) : wrap(beats[k][1], 118);
    svgEl('circle', { cx: 9, cy: -4, r: 9.5, fill: PALETTE.peach, stroke: PALETTE.ink, 'stroke-width': 1.2 }, v.say);
    const n = svgEl('text', { x: 9, y: 0, 'font-size': 11.5, 'font-weight': 700, fill: PALETTE.ink, 'text-anchor': 'middle' }, v.say);
    n.textContent = String(k + 1);
    lines.forEach((s, i) => {
      const tx = svgEl('text', { x: 26, y: i * 19, 'font-size': v.tall ? 11.5 : 12.5, fill: '#3e3c48', class: 'pl-say' }, v.say);
      tx.textContent = s;
    });
  }

  if (v.step) { v.step.textContent = String(base + ex); v.step.classList.toggle('pl-running', t >= EXEC[0] && t < EXEC[1]); }
  if (v.turn) v.turn.textContent = `model turn ${START.turn + loops + (t >= BEAT[2] ? 1 : 0)}`;
  if (v.frameStep) v.frameStep.textContent = String(base + tw);

  for (const [key, row] of Object.entries(v.rows)) row.classList.toggle('on', within(t, ROW_ON[key] || []));
  v.rows.guard?.classList.toggle('bad', t >= 0.912 && t < 1);
  const g = v.marks.guard, c = v.marks.check;
  const okGuard = t >= 0.47 && t < 0.912, noGuard = t >= 0.912, okCheck = t >= 0.51 && t < 0.86;
  if (g?.ok) { g.ok.setAttribute('opacity', okGuard ? 1 : 0); g.no.setAttribute('opacity', noGuard ? 1 : 0); g.dot.setAttribute('fill', okGuard ? PALETTE.mint : noGuard ? PALETTE.peach : '#f9efcb'); }
  if (c?.ok) { c.ok.setAttribute('opacity', okCheck ? 1 : 0); c.dot.setAttribute('fill', okCheck ? PALETTE.mint : '#f9efcb'); }

  v.code.forEach((el, i) => {
    el.classList.toggle('on', within(t, [CODE_ON[i]]));
    if (i === 4) el.setAttribute('opacity', t >= 0.86 ? 1 : 0.4);
  });
  v.refused?.classList.toggle('show', t >= 0.94);

  const delivered = t >= 0.855 ? ageAt(0.795) : 0;
  if (v.blockAge) {
    v.blockAge.textContent = `age ${delivered} step${delivered === 1 ? '' : 's'} · ${freshness(delivered)}`;
    v.blockAge.setAttribute('fill', delivered > 5 ? '#9a7a2c' : PALETTE.green);
  }
  v.blockBox?.classList.toggle('pl-flash-on', (t >= 0.185 && t < 0.24) || (t >= 0.85 && t < 0.9));

  if (v.ageText) v.ageText.textContent = `${age} step${age === 1 ? '' : 's'} · ${freshness(age)}`;
  if (v.ageBar) {
    const sc = Number(v.ageBar.dataset.sc) || 3;
    v.ageBar.setAttribute('width', (Math.min(age, 40) * sc).toFixed(1));
    v.ageBar.setAttribute('fill', age <= 5 ? PALETTE.mint : age <= 25 ? PALETTE.yellow : PALETTE.peach);
  }

  const u = ease(phase(t, EXEC[0], EXEC[1]));
  const towards = loops % 2 === 0 ? u : 1 - u;
  for (const arm of v.arms) {
    const w = arm.moves ? [lerp(arm.a[0], arm.b[0], towards), lerp(arm.a[1], arm.b[1], towards)] : arm.a;
    const e = solveElbow(arm.s, w, arm.l, arm.k);
    const d = `M${arm.s[0]} ${arm.s[1]}L${e[0].toFixed(1)} ${e[1].toFixed(1)}L${w[0].toFixed(1)} ${w[1].toFixed(1)}`;
    arm.dark?.setAttribute('d', d); arm.light?.setAttribute('d', d);
    arm.elbow?.setAttribute('cx', e[0].toFixed(1)); arm.elbow?.setAttribute('cy', e[1].toFixed(1));
    arm.hand?.setAttribute('transform', `translate(${w[0].toFixed(1)} ${(w[1] + 3).toFixed(1)})`);
  }
  if (v.rcam) v.rcam.setAttribute('transform', `${v.rcamBase} scale(${(0.17 + 0.1 * towards).toFixed(3)})`);

  const flash = Math.max(Math.sin(Math.PI * phase(t, 0, 0.05)), t >= EXEC[0] && t < EXEC[1] ? 0.45 * (ex % 2) : 0);
  v.flashes.forEach(f => f.setAttribute('opacity', flash.toFixed(2)));

  PACKETS.forEach(([r, label, a, b, kind], i) => {
    const at = route(v, r);
    const el = packetEl(v, i, label, kind);
    const p = phase(t, a, b);
    const show = at && t >= a && t <= b + 0.004;
    el.setAttribute('opacity', show ? Math.min(1, p * 6, (1 - p) * 6 + 0.3).toFixed(2) : 0);
    if (show) place(el, at(ease(p)));
  });

  const cmd = route(v, 'cmd'), feed = route(v, 'feed'), write = route(v, 'write'), pub = route(v, 'pub'), reply = route(v, 'reply');
  const cmdDots = dotPool(v, 'cmd', 6, { r: 3.4, fill: PALETTE.ink });
  const feedDots = dotPool(v, 'feed', 8, { tag: 'rect', width: 7, height: 7, x: -3.5, y: -3.5, rx: 1.5, fill: PALETTE.mint, stroke: PALETTE.green, 'stroke-width': 1 });
  let ci = 0, fi = 0;
  for (let j = 0; j < MOTION_STEPS; j++) {
    const ts = tStep(j);
    const pc = (t - ts) / 0.02;
    if (cmd && pc >= 0 && pc <= 1 && ci < cmdDots.length) { const d = cmdDots[ci++]; d.setAttribute('opacity', 1); const p = cmd(pc); d.setAttribute('cx', p.x.toFixed(1)); d.setAttribute('cy', p.y.toFixed(1)); }
    const pf = (t - ts - 0.004) / 0.03;
    if (feed && pf >= 0 && pf <= 1 && fi < feedDots.length) { const d = feedDots[fi++]; d.setAttribute('opacity', 0.9); place(d, feed(pf)); }
  }
  cmdDots.slice(ci).forEach(d => d.setAttribute('opacity', 0));
  feedDots.slice(fi).forEach(d => d.setAttribute('opacity', 0));

  const wDots = dotPool(v, 'write', 3, { r: 3.6, fill: PALETTE.paper, stroke: PALETTE.green, 'stroke-width': 1.3 });
  let wi = 0;
  for (let tf = EXEC[0] + 0.008; tf < 1 && wi < wDots.length; tf += FRAME_EVERY) {
    if (twinSteps(tf) === twinSteps(tf - FRAME_EVERY) && tf > EXEC[0] + 0.01) continue;
    const pw = (t - tf) / 0.02;
    if (write && pw >= 0 && pw <= 1) { const d = wDots[wi++]; d.setAttribute('opacity', 1); place(d, write(pw)); }
  }
  wDots.slice(wi).forEach(d => d.setAttribute('opacity', 0));
  v.files?.classList.toggle('pl-flash-on', wi > 0);

  const ask = dotPool(v, 'pub', 1, { r: 4.2, fill: PALETTE.mint, stroke: PALETTE.green, 'stroke-width': 1.3 })[0];
  const ans = dotPool(v, 'reply', 1, { r: 4.2, fill: '#ede6f6', stroke: '#a796c2', 'stroke-width': 1.3 })[0];
  let busy = null, askP = -1, ansP = -1, done = null;
  for (const m of pubTimes()) {
    if (t >= m.at && t < m.reply) busy = m;
    if (t >= m.at && t < m.at + 0.02) askP = (t - m.at) / 0.02;
    if (t >= m.reply && t < m.reply + 0.02) ansP = (t - m.reply) / 0.02;
    if (t >= m.reply) done = m;
  }
  ask.setAttribute('opacity', pub && askP >= 0 ? 1 : 0); if (pub && askP >= 0) place(ask, pub(askP));
  ans.setAttribute('opacity', reply && ansP >= 0 ? 1 : 0); if (reply && ansP >= 0) place(ans, reply(ansP));
  if (v.mstatus) v.mstatus.textContent = busy ? 'outlining' : 'idle';
  if (v.outline) {
    const draw = busy ? ease(phase(t, busy.at + 0.01, busy.reply - 0.02)) : (done && t < done.reply + 0.06 ? 1 : 0);
    v.outline.setAttribute('stroke-dashoffset', (1 - draw).toFixed(3));
  }
  v.tpl?.classList.toggle('pl-pick', !!busy && t > busy.reply - 0.04);
  const snap = done ? phase(t, done.reply + 0.005, done.reply + 0.05) : 1;
  if (v.estCup) v.estCup.setAttribute('transform', `${v.estCupBase} scale(${(1 + 0.08 * Math.sin(Math.PI * snap)).toFixed(3)})`);
  v.estOutline?.setAttribute('opacity', done && snap < 1 ? 1 : 0.8);
}

export function mount(el, options = {}) {
  const svgs = [...el.querySelectorAll('svg.pl-svg')];
  if (!svgs.length) throw new Error('pipeline poster missing');
  const beats = JSON.parse(svgs.find(s => s.dataset.beats)?.dataset.beats || '[]');
  if (beats.length !== BEAT.length) throw new Error('pipeline beats mismatch');
  loadCss();
  const fig = createFigure(el, {
    stage: 'poster', duration: 30, loop: true, autoplay: options.autoplay ?? true, label: 'Pipeline figure', posterT: 0,
    steps: beats.map(([label], i) => ({ at: BEAT[i], label: `${i + 1} ${label}` })),
    statusText: (t, k) => `beat ${k + 1} of ${beats.length} · illustration`,
  });
  const views = svgs.map(makeView);
  let loops = 0, lastT = fig.t;
  fig.onFrame(({ t, step, playing }) => {
    if (playing && t < lastT - 0.5) loops++;
    lastT = t;
    const st = { t, k: Math.max(0, step), loops };
    for (const v of views) if (v.svg.getBoundingClientRect().width > 0) render(v, st, beats);
  });
  fig.ready();
}
