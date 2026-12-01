import { createFigure, palette, ease, easeOut, phase, lerp, clamp } from './kit.js';

const CSS_HREF = new URL('./handoff.css', import.meta.url).href;
function loadCss() {
  if (document.querySelector('link[data-handoff-css]')) return Promise.resolve();
  const l = document.createElement('link');
  l.rel = 'stylesheet'; l.href = CSS_HREF; l.dataset.handoffCss = '';
  const done = new Promise(r => { l.onload = r; l.onerror = r; setTimeout(r, 1500); });
  document.head.append(l);
  return done;
}

const HOME = { R: [256, 100], L: [112, 112], jawR: 1 };
const PRE_POSES = [{ R: [266, 104] }, { L: [104, 104] }, { R: [272, 110] }, { R: [272, 115], L: [114, 110] }, { R: [272, 118] }, { L: [110, 114] }, { R: [272, 122] }];
const MOTIONS = [
  ...PRE_POSES.map((pose, i) => { const r = 0.03 + i * 0.032; return { req: r, run: [r + 0.006, r + 0.022], resp: r + 0.024, pose }; }),
  { req: 0.27, run: [0.335, 0.36], resp: 0.365, check: [0.37, 0.4], pose: { jawR: 0 } },
  { req: 0.41, run: [0.418, 0.44], resp: 0.445, check: [0.45, 0.48], pose: { R: [272, 92] } },
  { req: 0.49, run: [0.498, 0.52], resp: 0.525, check: [0.53, 0.56], pose: { R: [250, 88] } },
  { req: 0.875, run: [0.885, 0.925], resp: 0.93, pose: { R: [226, 86] }, fresh: true },
];
const GRASP = MOTIONS[7], QUIET = 0.565, CLOSE = [0.58, 0.605], PACK = [0.615, 0.02], FRESH = 0.78, SYNC = [0.80, 0.86];
const STEPS = [
  { at: 0, label: '1 The context grows' },
  { at: 0.266, label: '2 Size limit' },
  { at: 0.322, label: '3 Quiet point?' },
  { at: 0.575, label: '4 Handoff packet' },
  { at: FRESH - 0.004, label: '5 Fresh agent' },
];
const BEATS = [
  'The Host agent’s conversation only grows: each turn and each observation with its images is appended. Nothing already sent is trimmed or rewritten.',
  'A request reaches the size limit, 32 MiB or 250k input tokens. The gateway does not cut in yet.',
  'After each motion the gateway asks: is this a quiet point? The right jaw has just closed on the mug, so it waits two more motions.',
  'At the quiet point the old session closes. A compact handoff packet is put together from the session, the Twin, the cameras and the episode memory.',
  'A fresh Host agent starts from the packet. Before it moves, the held mug is confirmed with the Twin. The robot, the twin and the episode carry on.',
];

const BX = 20, BH = 28, LIMIT = 278;

let NARROW = false, PW = 560, BW = 520, U = 1.3, BY = 74;
function setGeo(narrow) { NARROW = narrow; PW = narrow ? 380 : 560; BW = PW - 40; U = BW / 400; BY = narrow ? 96 : 74; }
const W = { init: 34, turn: 12, obs: 22, packet: 40 };
const SEG1 = [{ k: 'init', at: 0 }];
MOTIONS.filter(m => !m.fresh).forEach(m => { SEG1.push({ k: 'turn', at: m.req }, { k: 'obs', at: m.resp }); });
const SEG2 = [{ k: 'packet', at: FRESH + 0.005 }, { k: 'turn', at: MOTIONS[10].req }, { k: 'obs', at: MOTIONS[10].resp }, { k: 'turn', at: 0.955 }];
const LIMIT_AT = (() => { let c = 0; for (const s of SEG1) { c += W[s.k]; if (c > LIMIT) return s.at; } return 1; })();

const ROWS = ['the motion ran, with no error', 'neither jaw changed', 'no firm contact stop, no stalled end', 'no grasp name pending', 'if a jaw is closed: 2 motions since it changed'];
const ROWS_NARROW = ['the motion ran, with no error', 'neither jaw changed', 'no firm stop, no stalled end', 'no grasp name pending', 'closed jaw: 2 motions since change'];
const COLS = [{ m: 7, head: 'motion 1', sub: 'close jaw', cells: ['ok', 'no', '·', '·', '·'], verdict: 'wait' },
  { m: 8, head: 'motion 2', sub: 'lift', cells: ['ok', 'ok', 'ok', 'ok', 'no'], verdict: 'wait' },
  { m: 9, head: 'motion 3', sub: 'carry', cells: ['ok', 'ok', 'ok', 'ok', 'ok'], verdict: 'quiet' }];

const PACKET = [['the official task instruction', 'evaluator', 'grey'], ['progress ledger', 'memory', 'mint'], ['last 10 action lines', 'action log', 'grey'],
  ['summaries of its last reasoning turns', 'session 1', 'lavender'], ['latest twin view', 'Twin', 'lavender'], ['current camera images', 'head, wrists', 'blue'],
  ['listing of episode memory', 'read-only', 'yellow']];

const n = v => Math.round(v * 10) / 10;
const T = (x, y, s, txt, extra = '') => `<text x="${x}" y="${y}" font-size="${s}" ${extra}>${txt}</text>`;
const appear = (t, at, d = 0.008) => ease(phase(t, at, at + d));

function poseAt(t) {
  const P = { R: [...HOME.R], L: [...HOME.L], jawR: HOME.jawR };
  for (const m of MOTIONS) {
    const u = ease(phase(t, ...m.run));
    if (u <= 0) break;
    for (const key of ['R', 'L']) if (m.pose[key]) P[key] = [lerp(P[key][0], m.pose[key][0], u), lerp(P[key][1], m.pose[key][1], u)];
    if (m.pose.jawR !== undefined) P.jawR = lerp(P.jawR, m.pose.jawR, u);
  }
  return P;
}

function elbow(S, J, L1, L2) {
  const dx = J[0] - S[0], dy = J[1] - S[1];
  const d = Math.min(Math.hypot(dx, dy), L1 + L2 - 0.01);
  const ux = dx / Math.hypot(dx, dy), uy = dy / Math.hypot(dx, dy);
  const a = (L1 * L1 - L2 * L2 + d * d) / (2 * d), h = Math.sqrt(Math.max(L1 * L1 - a * a, 0));
  let px = -uy, py = ux;
  if (py > 0) { px = -px; py = -py; }
  return [S[0] + ux * a + px * h, S[1] + uy * a + py * h];
}

function agentIcon(p, x, y, fresh) {
  return `<g transform="translate(${x} ${y})"><rect x="-15" y="-15" width="30" height="30" rx="8" fill="${fresh ? p.mint : p.lavender}" stroke="${p.figInk}" stroke-width="1.3"/>` +
    `<text y="6" font-size="16" text-anchor="middle" fill="${p.figInk}">✧</text></g>`;
}

function sessionPanel(k, p, fresh) {
  const lx = BX + LIMIT * U, nw = NARROW, ly = BY + BH + 22, gy = ly + 26;
  const title = fresh ? 'Host agent · session 2' : 'Host agent · session 1';
  const sub = fresh ? 'fresh, started from the handoff packet' : 'its conversation';
  const sw = (x, y, col, label) => `<rect x="${x}" y="${y - 9}" width="12" height="10" rx="2.5" fill="${col}" stroke="${p.figInk}" stroke-width=".9"/>` + T(x + 17, y, 10.5, label, `fill="${p.figMuted}"`);
  const lock = (x, y) => `<g transform="translate(${x + 5} ${y - 4})"><path d="M-3.2 -1.5V-4.4A3.2 3.2 0 0 1 3.2 -4.4V-1.5" fill="none" stroke="${p.figInk}" stroke-width="1.2"/><rect x="-5" y="-2" width="10" height="8" rx="1.8" fill="${p.yellow}" stroke="${p.figInk}" stroke-width="1"/></g>` +
    T(x + 15, y, 10.5, 'never trimmed or rewritten', `fill="${p.figText}"`);
  const legend = fresh
    ? sw(20, gy, p.yellow, 'handoff packet') +
      `<g data-k="${k}-sync" opacity="0" transform="translate(${nw ? 20 : 150} ${nw ? gy + 24 : gy - 4})"><rect x="0" y="-12" width="0" height="22" rx="11" stroke-width="1.1"/><text x="12" y="3.5" font-size="11"></text></g>`
    : nw ? sw(20, gy, p.grey, 'task + first images') + sw(170, gy, p.lavender, 'agent turn') + sw(20, gy + 20, p.blue, 'observation + images') + lock(170, gy + 20)
      : sw(20, gy, p.grey, 'task + first images') + sw(180, gy, p.lavender, 'agent turn') + sw(282, gy, p.blue, 'observation + images') + lock(20, gy + 20);
  const H = fresh ? (nw ? gy + 40 : gy + 14) : gy + 30;
  const limTxt = nw ? `x="${PW - 20}" text-anchor="end"` : `x="${n(lx)}" text-anchor="middle"`;
  return `<svg viewBox="0 0 ${PW} ${H}" role="img" aria-label="${title}: ${sub}.">
  ${agentIcon(p, 35, 36, fresh)}
  ${T(60, 33, 14, title, `font-weight="700" fill="${p.ink}"`)}
  ${T(60, 50, 11, sub, `fill="${p.figMuted}"`)}
  <g data-k="${k}-chip"${nw ? ' transform="translate(0 40)"' : ''}><rect x="0" y="22" width="0" height="22" rx="11" stroke-width="1.1"/><text x="0" y="37" font-size="11" text-anchor="middle"></text></g>
  <rect x="${BX}" y="${BY - 3}" width="${BW}" height="${BH + 6}" rx="8" fill="#f6f5f8" stroke="${p.line}" stroke-width="1"/>
  <rect data-k="${k}-over" x="${n(lx)}" y="${BY - 3}" width="${n(BX + BW - lx)}" height="${BH + 6}" fill="${fresh ? 'none' : p.peachTint}" opacity="0"/>
  <g data-k="${k}-segs"></g>
  <path data-k="${k}-end" d="M0 ${BY + BH / 2 - 5}l6 5l-6 5" fill="none" stroke="${p.figMuted}" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>
  <path data-k="${k}-lim" d="M${n(lx)} ${BY - 9}V${BY + BH + 9}" stroke="${fresh ? p.grid : p.figInk}" stroke-width="${fresh ? 1.2 : 1.6}" stroke-dasharray="4 3"/>
  ${fresh ? T(n(lx), ly, 10.5, 'same size limit', `fill="${p.figMuted}" text-anchor="middle"`)
    : `<text data-k="${k}-limtx" ${limTxt} y="${ly}" font-size="11" fill="${p.figText}">size limit · 32 MiB or 250k input tokens</text>`}
  ${legend}
</svg>`;
}

function quietPanel(p) {
  const cx = NARROW ? [244, 298, 352] : [354, 432, 510], cw = NARROW ? 52 : 72, R0 = PW - 20;
  let rows = '';
  (NARROW ? ROWS_NARROW : ROWS).forEach((r, i) => {
    const y = 106 + i * 22;
    rows += `<path d="M20 ${y + 7}H${R0}" stroke="#efedf2" stroke-width="1"/>` + T(20, y + 2, NARROW ? 10 : 11, r, `fill="${p.figText}"`);
    COLS.forEach((c, j) => { rows += `<g data-k="q${j}${i}" transform="translate(${cx[j]} ${y - 2})" opacity="0"></g>`; });
  });
  const heads = COLS.map((c, j) => T(cx[j], 70, NARROW ? 10.5 : 11.5, NARROW ? c.head.replace('motion ', '#') : c.head, `text-anchor="middle" font-weight="700" fill="${p.ink}"`) + T(cx[j], 84, 10.5, c.sub, `text-anchor="middle" fill="${p.figMuted}"`) +
    `<rect data-k="qcol${j}" x="${cx[j] - cw / 2}" y="56" width="${cw}" height="162" rx="9" fill="none" stroke="${p.accent}" stroke-width="1.3" opacity="0"/>` +
    `<g data-k="qv${j}" transform="translate(${cx[j]} 238)" opacity="0"><rect x="-36" y="-12" width="72" height="22" rx="11" stroke-width="1.1"/><text y="3.5" font-size="${NARROW ? 10 : 11}" text-anchor="middle"></text></g>`).join('');
  return `<svg viewBox="0 0 ${PW} ${NARROW ? 272 : 254}" role="img" aria-label="Native gateway quiet-point checks after each motion once the size limit is reached.">
  ${T(20, 22, 10, 'NATIVE GATEWAY · AFTER EACH MOTION', `fill="${p.figMuted}" letter-spacing=".08em"`)}
  ${T(20, 43, 14, 'Is this a quiet point?', `font-weight="700" fill="${p.ink}"`)}
  <text data-k="q-note" x="${NARROW ? 20 : R0}" y="${NARROW ? 262 : 43}" font-size="11" text-anchor="${NARROW ? 'start' : 'end'}" fill="${p.figMuted}">checked once the size limit is reached</text>
  ${heads}${rows}
  ${T(20, 242, 10.5, NARROW ? '·  not needed' : '·  not needed: an earlier check failed', `fill="${p.figMuted}"`)}
</svg>`;
}

function packetPanel(p) {
  const rows = PACKET.map(([label, src, col], i) => {
    const y = 64 + i * 25;
    return `<g data-k="pk${i}" opacity=".35"><rect data-k="pkb${i}" x="14" y="${y - 9}" width="352" height="22" rx="7" fill="#fff" stroke="${p.line}" stroke-width="1" stroke-dasharray="4 3"/>` +
      `<rect x="22" y="${y - 3}" width="11" height="10" rx="2.5" fill="${p[col]}" stroke="${p.figInk}" stroke-width=".9"/>` +
      T(42, y + 6, 11, label, `fill="${p.figText}"`) + T(358, y + 6, 10, src, `text-anchor="end" fill="${p.figMuted}"`) + '</g>';
  }).join('');
  return `<svg viewBox="0 0 380 246" role="img" aria-label="The handoff packet: official task instruction, progress ledger, last 10 action lines, summaries of the last reasoning turns, latest twin view, current camera images, listing of the read-only episode memory.">
  ${T(14, 20, 10, 'HANDOFF PACKET', `fill="${p.figMuted}" letter-spacing=".08em"`)}
  ${T(14, 40, 14, 'What the fresh agent starts from', `font-weight="700" fill="${p.ink}"`)}
  ${rows}
</svg>`;
}

function worldPanel(p) {
  const ink = p.figInk;
  const arm = s => `<g data-k="arm${s}">
    <path data-k="arm${s}-o" fill="none" stroke="#656b79" stroke-width="12" stroke-linecap="round" stroke-linejoin="round"/>
    <path data-k="arm${s}-i" fill="none" stroke="#f7f6fa" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/>
    <circle data-k="arm${s}-e" r="6" fill="#6e7380" stroke="${ink}" stroke-width="1.3"/>
    <circle data-k="arm${s}-j" r="5" fill="#6e7380" stroke="${ink}" stroke-width="1.3"/>
    <g data-k="arm${s}-g"><rect x="-20" y="0" width="40" height="8" rx="2.5" fill="#f7f6fa" stroke="${ink}" stroke-width="1.3"/>
      <rect data-k="arm${s}-fl" y="6" width="5" height="24" rx="1.8" fill="#6e7380" stroke="${ink}" stroke-width="1.1"/>
      <rect data-k="arm${s}-fr" y="6" width="5" height="24" rx="1.8" fill="#6e7380" stroke="${ink}" stroke-width="1.1"/>
      <rect x="${s === 'R' ? 8 : -17}" y="-12" width="9" height="7" rx="1.5" fill="${p.blue}" stroke="${ink}" stroke-width="1"/></g>
  </g>`;
  const pedestal = x => `<rect x="${x - 10}" y="128" width="20" height="40" rx="3" fill="#f7f6fa" stroke="${ink}" stroke-width="1.3"/><ellipse cx="${x}" cy="168" rx="17" ry="4" fill="#6e7380" stroke="${ink}" stroke-width="1.2"/><circle cx="${x}" cy="124" r="8" fill="#6e7380" stroke="${ink}" stroke-width="1.4"/>`;
  return `<svg viewBox="0 0 380 238" role="img" aria-label="One episode: the dual-arm robot, its three cameras, the mug held in the right gripper and its twin estimate carry on across the handoff; the robot step count is never reset.">
  ${T(14, 18, 10, 'ONE EPISODE · CARRIES ON', `fill="${p.figMuted}" letter-spacing=".08em"`)}
  <path d="M190 168V80" stroke="#656b79" stroke-width="7" stroke-linecap="round"/><path d="M190 168V80" stroke="#f7f6fa" stroke-width="3.5" stroke-linecap="round"/>
  <g transform="translate(190 72)"><rect x="-11" y="-7" width="22" height="14" rx="3" fill="${p.blue}" stroke="${ink}" stroke-width="1.2"/><circle r="3.6" fill="#fff" stroke="${ink}" stroke-width="1.1"/></g>
  ${T(176, 76, 10, 'head camera', `fill="${p.figMuted}" text-anchor="end"`)}
  <path d="M8 168H372V178H8Z" fill="${p.table}" stroke="#b7aec4" stroke-width="1.1"/>
  <g transform="translate(226 168)"><path d="M-24 0V-10H24V0Z" fill="${p.yellow}" stroke="${ink}" stroke-width="1.2"/><path d="M-24 -10L-20 -13H28L24 -10" fill="#f9efcb" stroke="${ink}" stroke-width="1.1"/></g>
  ${pedestal(40)}${pedestal(340)}
  <g data-k="mug"><path d="M28 9C40 7 40 25 27 23" fill="none" stroke="${ink}" stroke-width="5.5"/><path d="M28 9C40 7 40 25 27 23" fill="none" stroke="${p.lavender}" stroke-width="2.8"/>
    <path d="M-15 0L-12 32Q0 37 12 32L15 0Z" fill="${p.lavender}" stroke="${ink}" stroke-width="1.3"/><ellipse cy="0" rx="15" ry="4.5" fill="#ede6f6" stroke="${ink}" stroke-width="1.2"/></g>
  <g data-k="twin"><path data-k="twin-o" d="M-19 -6H35V40H-19Z" fill="none" stroke="${p.lavenderDeep}" stroke-width="1.4" stroke-dasharray="4 3"/>
</g>
  <path data-k="twin-lead" fill="none" stroke="${p.lavenderDeep}" stroke-width="1.1" stroke-dasharray="2 2.5"/>
  <g data-k="twin-tag" transform="translate(14 38)"><rect x="0" y="-11" width="0" height="20" rx="10" stroke-width="1.1"/><text x="0" y="3.5" font-size="10.5"></text></g>
  ${arm('L')}${arm('R')}
  ${T(14, 197, 10.5, 'robot steps', `fill="${p.figMuted}"`)}
  ${T(366, 197, 10.5, 'one count for the whole episode', `fill="${p.figMuted}" text-anchor="end"`)}
  <path d="M14 214H366" stroke="${p.line}" stroke-width="1"/>
  <g data-k="ticks"></g>
  <g data-k="hmark" opacity="0"><path d="M0 200V220" stroke="${p.peachDeep}" stroke-width="1.4" stroke-dasharray="3 2.5"/><text y="232" font-size="10" text-anchor="middle" fill="#9a5b45">handoff</text></g>
</svg>`;
}

function memoryPanel(p) {
  const rows = [['action log', 'mlog'], ['notes', 'mnote'], ['progress ledger', 'mled'], ['saved images', 'mimg']];
  return `<svg viewBox="0 0 380 134" role="img" aria-label="Episode memory, read-only for the agent and kept for this episode only: action log, notes, progress ledger, saved images. It grows through both sessions.">
  ${T(14, 20, 10, 'EPISODE MEMORY · READ-ONLY · THIS EPISODE ONLY', `fill="${p.figMuted}" letter-spacing=".08em"`)}
  ${rows.map(([lab, k], i) => `<path d="M14 ${52 + i * 24}H366" stroke="#efedf2"/>` + T(14, 46 + i * 24, 11.5, lab, `fill="${p.figText}"`) + `<g data-k="${k}"></g>`).join('')}
</svg>`;
}

export async function mount(el, options = {}) {
  await loadCss();
  const fig = createFigure(el, {
    duration: 20, loop: false, autoplay: options.autoplay ?? true, label: 'Context handoff figure', steps: STEPS, posterT: 1,
    statusText: t => (t < FRESH ? 'session 1' : 'session 2') + ' · same episode',
  });
  const p = palette();
  let frame = null, mode = null;

  function build(narrow) {
  setGeo(narrow);
  fig.live.textContent = '';
  const root = document.createElement('div');
  root.className = 'ho' + (narrow ? ' ho-narrow' : '');
  root.innerHTML = `
  <p class="ho-beat" aria-live="polite"><b data-k="beatn">1</b><span data-k="beat"></span></p>
  <div class="ho-cols">
    <div class="ho-col">
      <section class="ho-panel ho-s1" data-k="P1">${sessionPanel('s1', p, false)}</section>
      <section class="ho-panel ho-quiet" data-k="PQ">${quietPanel(p)}</section>
      <section class="ho-panel ho-s2" data-k="P2">${sessionPanel('s2', p, true)}</section>
    </div>
    <div class="ho-col">
      <section class="ho-panel ho-world" data-k="PW">${worldPanel(p)}</section>
      <section class="ho-panel ho-pack" data-k="PP">${packetPanel(p)}</section>
      <section class="ho-panel ho-mem" data-k="PM">${memoryPanel(p)}</section>
    </div>
  </div>`;
  fig.live.append(root);
  const K = {};
  root.querySelectorAll('[data-k]').forEach(e => { K[e.dataset.k] = e; });
  const NS = 'http://www.w3.org/2000/svg';
  const mk = (tag, attrs, parent) => { const e = document.createElementNS(NS, tag); for (const [a, v] of Object.entries(attrs)) e.setAttribute(a, v); parent?.append(e); return e; };

  const SEGFILL = { init: p.grey, turn: p.lavender, obs: p.blue, packet: p.yellow };
  function buildSegs(group, list) {
    let c = 0;
    return list.map(s => {
      const w = W[s.k] * U, x = BX + c * U;
      c += W[s.k];
      const g = mk('g', { transform: `translate(${n(x)} ${BY})` }, group);
      mk('rect', { x: 0.8, y: 0, width: n(w - 1.6), height: BH, rx: 4, fill: SEGFILL[s.k], stroke: p.figInk, 'stroke-width': 1 }, g);
      if (s.k === 'turn') mk('path', { d: `M4 9.5H${n(w - 4)}M4 14H${n(w - 5)}M4 18.5H${n(w - 6)}`, stroke: p.lavenderDeep, 'stroke-width': 1.3, 'stroke-linecap': 'round' }, g);
      if (s.k === 'obs' || s.k === 'init') mk('path', { d: `M${n(w / 2 - 8)} 20L${n(w / 2 - 3)} 12L${n(w / 2 + 1)} 17L${n(w / 2 + 4)} 14L${n(w / 2 + 8)} 20Z`, fill: s.k === 'obs' ? p.blueDeep : p.grey, stroke: p.figInk, 'stroke-width': 0.8 }, g);
      if (s.k === 'init') mk('path', { d: `M5 8H${n(w / 2 - 10)}M5 12H${n(w / 2 - 12)}`, stroke: '#a9a6b3', 'stroke-width': 1.3, 'stroke-linecap': 'round' }, g);
      if (s.k === 'packet') { const tx = mk('text', { x: n(w / 2), y: 18, 'font-size': NARROW ? 8.5 : 10, 'text-anchor': 'middle', fill: p.figText }, g); tx.textContent = 'packet'; }
      return { ...s, g, x, w, end: c };
    });
  }
  const segs1 = buildSegs(K['s1-segs'], SEG1), segs2 = buildSegs(K['s2-segs'], SEG2);
  function drawSegs(list, t, endKey) {
    let end = BX, any = false;
    for (const s of list) {
      const a = appear(t, s.at);
      s.g.setAttribute('opacity', n(a > 0 ? 0.25 + 0.75 * a : 0));
      s.g.setAttribute('transform', `translate(${n(s.x + (1 - a) * 14)} ${BY})`);
      if (a > 0) { end = s.x + s.w * a; any = true; }
    }
    K[endKey].setAttribute('transform', `translate(${n(end + 4)} 0)`);
    K[endKey].setAttribute('opacity', any ? '1' : '0');
  }

  const CHIP = { mint: [p.mintTint, p.mintDeep, '#3f7466'], peach: [p.peachTint, p.peachDeep, '#9a5b45'], grey: ['#f4f3f6', p.grid, p.figMuted], lav: [p.lavenderTint, p.lavenderDeep, '#6f5f8a'], yellow: [p.yellowTint, p.yellowDeep, '#7d6a2e'] };
  function chip(g, txt, tone, { anchor = 'end', x = 540, size = 11 } = {}) {
    const [f, s, c] = CHIP[tone];
    const r = g.querySelector('rect'), tx = g.querySelector('text');
    const w = txt.length * size * 0.62 + 22;
    const x0 = anchor === 'end' ? x - w : anchor === 'middle' ? x - w / 2 : x;
    r.setAttribute('x', n(x0)); r.setAttribute('width', n(w)); r.setAttribute('fill', f); r.setAttribute('stroke', s);
    tx.setAttribute('x', n(x0 + w / 2)); tx.setAttribute('text-anchor', 'middle'); tx.setAttribute('fill', c);
    if (tx.textContent !== txt) tx.textContent = txt;
  }

  const cellMarkup = v => v === 'ok'
    ? `<circle r="8" fill="${p.mint}" stroke="${p.figInk}" stroke-width="1.1"/><path d="M-3.6 0.2L-1.1 2.8L3.8 -2.6" fill="none" stroke="${p.figInk}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>`
    : v === 'no'
      ? `<circle r="8" fill="${p.peach}" stroke="${p.figInk}" stroke-width="1.1"/><path d="M-3 -3L3 3M3 -3L-3 3" stroke="${p.figInk}" stroke-width="1.6" stroke-linecap="round"/>`
      : `<circle r="1.8" fill="${p.figMuted}"/>`;
  COLS.forEach((c, j) => c.cells.forEach((v, i) => { K[`q${j}${i}`].innerHTML = cellMarkup(v); }));

  const SH = { L: [40, 124], R: [340, 124] }, L1 = 64, L2 = 64, WRIST = 12, GAP_OPEN = 38, GAP_MUG = 29;
  function drawArm(s, Wp, jaw) {
    const J = [Wp[0], Wp[1] - WRIST], E = elbow(SH[s], J, L1, L2);
    const d = `M${n(SH[s][0])} ${n(SH[s][1])}L${n(E[0])} ${n(E[1])}L${n(J[0])} ${n(J[1])}L${n(Wp[0])} ${n(Wp[1])}`;
    K[`arm${s}-o`].setAttribute('d', d); K[`arm${s}-i`].setAttribute('d', d);
    K[`arm${s}-e`].setAttribute('cx', n(E[0])); K[`arm${s}-e`].setAttribute('cy', n(E[1]));
    K[`arm${s}-j`].setAttribute('cx', n(J[0])); K[`arm${s}-j`].setAttribute('cy', n(J[1]));
    K[`arm${s}-g`].setAttribute('transform', `translate(${n(Wp[0])} ${n(Wp[1])})`);
    const gap = lerp(GAP_MUG, GAP_OPEN, jaw);
    K[`arm${s}-fl`].setAttribute('x', n(-gap / 2 - 5)); K[`arm${s}-fr`].setAttribute('x', n(gap / 2));
  }

  const tickEls = [];
  MOTIONS.forEach((m, i) => { for (let k = 0; k < 3; k++) tickEls.push({ m, k, el: mk('path', { d: '', stroke: m.fresh ? p.accent : p.figInk, 'stroke-width': 1.5, 'stroke-linecap': 'round' }, K.ticks), x: 18 + (i * 3 + k) * 9 + (m.fresh ? 18 : 0) }); });
  K.hmark.setAttribute('transform', `translate(${18 + 30 * 9 + 5} 0)`);

  const mlog = MOTIONS.map((m, i) => ({ at: m.resp, el: mk('rect', { x: 124 + i * 14, y: 40, width: 11, height: 4, rx: 1.5, fill: '#8d8b98' }, K.mlog) }));
  const mnote = [1, 4, 7, 9, 10].map((mi, i) => ({ at: MOTIONS[mi].resp + 0.004, el: mk('rect', { x: 124 + i * 14, y: 62, width: 11, height: 8, rx: 2, fill: p.lavender, stroke: p.figInk, 'stroke-width': 0.8 }, K.mnote) }));
  let lx0 = 128;
  const ledger = [['reach mug: done', MOTIONS[6].resp + 0.004, 'mint'], ['carry it: in progress', MOTIONS[8].resp + 0.004, 'yellow']].map(([s, at, tone]) => {
    const w = s.length * 9.5 * 0.6 + 14;
    const g = mk('g', { transform: `translate(${n(lx0)} 94)` }, K.mled);
    lx0 += w + 4;
    mk('rect', { x: 0, y: -12, width: n(w), height: 18, rx: 9, fill: tone === 'mint' ? p.mintTint : p.yellowTint, stroke: tone === 'mint' ? p.mintDeep : p.yellowDeep, 'stroke-width': 1 }, g);
    const tx = mk('text', { x: n(w / 2), y: 1.5, 'font-size': 9.5, 'text-anchor': 'middle', fill: p.figText }, g); tx.textContent = s;
    return { at, el: g };
  });
  const mimg = [0, ...MOTIONS.map(m => m.resp)].map((at, i) => ({ at, el: mk('rect', { x: 124 + i * 13, y: 108, width: 10, height: 9, rx: 1.5, fill: p.blue, stroke: p.figInk, 'stroke-width': 0.8 }, K.mimg) }));

  const dim = (k, on) => K[k].classList.toggle('dim', !on);
  const show = (k, a) => K[k].setAttribute('opacity', n(clamp(a)));

  return t => {

    let b = 0; STEPS.forEach((s, i) => { if (t >= s.at) b = i; });
    if (K.beat.dataset.b !== String(b)) { K.beat.dataset.b = String(b); K.beat.textContent = BEATS[b]; K.beatn.textContent = String(b + 1); }

    drawSegs(segs1, t, 's1-end');
    const over = appear(t, LIMIT_AT, 0.01);
    show('s1-over', over);
    K['s1-lim'].setAttribute('stroke', over > 0 && t < CLOSE[0] ? p.peachDeep : p.figInk);
    K['s1-limtx'].setAttribute('font-weight', over > 0 && t < QUIET ? '700' : '400');
    const closed = ease(phase(t, ...CLOSE));
    if (t < LIMIT_AT) chip(K['s1-chip'], 'active', 'mint');
    else if (t < QUIET) chip(K['s1-chip'], 'limit reached: wait for a quiet point', 'peach');
    else if (t < CLOSE[0]) chip(K['s1-chip'], 'quiet point · handing off', 'mint');
    else chip(K['s1-chip'], 'closed', 'grey');
    K.P1.style.setProperty('--fade', n(1 - 0.45 * closed));
    K.P1.classList.toggle('closed', closed > 0.5);
    K['s1-end'].setAttribute('opacity', closed > 0.5 ? '0' : K['s1-end'].getAttribute('opacity'));

    dim('PQ', t >= LIMIT_AT);
    show('q-note', 1 - over);
    COLS.forEach((c, j) => {
      const m = MOTIONS[c.m], [a, z] = m.check;
      const active = t >= a && t < (j < 2 ? MOTIONS[COLS[j + 1].m].check[0] : CLOSE[1]);
      show(`qcol${j}`, active ? 1 : 0);
      c.cells.forEach((v, i) => {
        const at = v === '·' ? a + 0.012 : a + i * ((z - a - 0.008) / 5);
        show(`q${j}${i}`, appear(t, at, 0.005));
      });
      const vt = appear(t, z - 0.002, 0.005);
      show(`qv${j}`, vt);
      chip(K[`qv${j}`], c.verdict === 'quiet' ? (NARROW ? 'quiet' : 'quiet ✓') : 'wait', c.verdict === 'quiet' ? 'mint' : 'peach', { anchor: 'middle', x: 0, size: NARROW ? 10 : 11 });
    });

    dim('PP', t >= CLOSE[0]);
    PACKET.forEach((_, i) => {
      const a = appear(t, PACK[0] + i * PACK[1], 0.01);
      K[`pk${i}`].setAttribute('opacity', n(0.35 + 0.65 * a));
      const r = K[`pkb${i}`];
      r.setAttribute('fill', a > 0.5 ? p.yellowTint : '#fff');
      r.setAttribute('stroke', a > 0.5 ? p.yellowDeep : p.line);
      r.setAttribute('stroke-dasharray', a > 0.5 ? 'none' : '4 3');
    });

    dim('P2', t >= FRESH);
    drawSegs(segs2, t, 's2-end');
    if (t < FRESH) chip(K['s2-chip'], 'not started', 'grey');
    else if (t < SYNC[1]) chip(K['s2-chip'], 'first: confirm what is held', 'lav');
    else chip(K['s2-chip'], 'active', 'mint');
    const sa = appear(t, SYNC[0], 0.01);
    show('s2-sync', sa);
    if (t < SYNC[1]) chip(K['s2-sync'], 'Twin confirmation of the held mug …', 'lav', { anchor: 'start', x: 0 });
    else chip(K['s2-sync'], '✓ held mug confirmed with the Twin', 'mint', { anchor: 'start', x: 0 });

    const P = poseAt(t);
    drawArm('L', P.L, 1);
    drawArm('R', P.R, P.jawR);
    const held = t >= GRASP.run[1] - 0.004;
    const mx = held ? P.R[0] : 272, my = held ? P.R[1] + 12 : 134;
    K.mug.setAttribute('transform', `translate(${n(mx)} ${n(my)})`);
    K.twin.setAttribute('transform', `translate(${n(mx)} ${n(my)})`);
    const tag = t >= SYNC[1] ? ['twin estimate · mug: held, confirmed', 'mint'] : t >= SYNC[0] ? ['Twin confirmation of the mug …', 'lav'] : held ? ['twin estimate · mug: held (right)', 'lav'] : ['twin estimate · mug: seen', 'lav'];
    chip(K['twin-tag'], tag[0], tag[1], { anchor: 'start', x: 0, size: 10.5 });
    K['twin-lead'].setAttribute('d', `M${n(14 + tag[0].length * 10.5 * 0.62 + 22)} 38C${n(mx - 40)} 38 ${n(mx - 30)} ${n(my + 6)} ${n(mx - 19)} ${n(my + 10)}`);
    for (const tk of tickEls) {
      const a = phase(t, lerp(tk.m.run[0], tk.m.run[1], tk.k / 3), lerp(tk.m.run[0], tk.m.run[1], (tk.k + 1) / 3));
      tk.el.setAttribute('d', a > 0 ? `M${tk.x} 214V${n(214 - 10 * easeOut(a))}` : '');
    }
    show('hmark', appear(t, CLOSE[0], 0.01));
    K.PW.classList.toggle('pulse', t >= SYNC[0] && t < SYNC[1]);

    for (const r of [...mlog, ...mnote, ...ledger, ...mimg]) r.el.setAttribute('opacity', n(appear(t, r.at, 0.006)));
    K.PM.classList.toggle('read', t >= PACK[0] + 6 * PACK[1] && t < FRESH + 0.03);
  };
  }
  fig.onResize(({ width }) => { const nw = width < 600; if (nw !== mode) { mode = nw; frame = build(nw); fig.invalidate(); } });
  fig.onFrame(({ t }) => { if (!frame) { mode = fig.live.getBoundingClientRect().width < 600; frame = build(mode); } frame(t); });
  fig.ready();
}
