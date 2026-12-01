import { THREE, createFigure, createStage, inked, gridLines, fitDistance, orbit, prefersReducedMotion } from './kit.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const CSS_URL = new URL('./replays.css', import.meta.url).href;
const STAGE_COLORS = ['var(--blue-tint)', 'var(--blue)', 'var(--peach)', 'var(--yellow)', 'var(--mint)', 'var(--lavender)', 'var(--peach-tint)', 'var(--mint-tint)', 'var(--lavender-tint)'];
const ZOOM = { z: 2, fx: 0.74, fy: 0.55 };

const h = (tag, attrs = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v; else if (k === 'text') e.textContent = v; else if (k === 'html') e.innerHTML = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...kids.filter(x => x != null));
  return e;
};
const fmt = (v, d = 1) => (+v).toFixed(d);
const fmtTime = s => { s = Math.max(0, s || 0); const m = Math.floor(s / 60); const r = s - m * 60; return `${m}:${r.toFixed(1).padStart(4, '0')}`; };
const loadImage = url => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
const chips = label => h('div', { class: 'rp-label', role: 'note' }, ...String(label).split(' · ').map((s, i) => h('span', { class: i ? '' : 'rec', text: s })));

function ensureCss() {
  if (document.querySelector(`link[href="${CSS_URL}"]`)) return;
  document.head.append(h('link', { rel: 'stylesheet', href: CSS_URL }));
}

function projector(v) {
  const K = v.K, T = v.T_world_camera;
  return p => {
    const q = [p[0] - T[0][3], p[1] - T[1][3], p[2] - T[2][3]];
    const c = [0, 1, 2].map(i => T[0][i] * q[0] + T[1][i] * q[1] + T[2][i] * q[2]);
    return [K[0][0] * c[0] / c[2] + K[0][2], K[1][1] * c[1] / c[2] + K[1][2]];
  };
}
function cylinderPoints(p) {
  const R = p.rotation, out = [];
  for (const z of [-p.height / 2, p.height / 2]) for (let k = 0; k < 32; k++) {
    const a = k * Math.PI * 2 / 32, l = [Math.cos(a) * p.radius, Math.sin(a) * p.radius, z];
    out.push([0, 1, 2].map(i => p.center[i] + R[i][0] * l[0] + R[i][1] * l[1] + R[i][2] * l[2]));
  }
  return out;
}
function hull(pts) {
  const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const q of p) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (const q of p.reverse()) { while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}
const pathOf = (c, list, map) => { c.beginPath(); for (const pts of list) { pts.forEach((p, i) => { const [x, y] = map(p); i ? c.lineTo(x, y) : c.moveTo(x, y); }); c.closePath(); } };
function sizeCanvas(c) {
  const r = c.getBoundingClientRect(), dpr = Math.min(devicePixelRatio || 1, 2);
  const w = Math.max(1, Math.round(r.width * dpr)), hh = Math.max(1, Math.round(r.height * dpr));
  if (c.width !== w || c.height !== hh) { c.width = w; c.height = hh; }
  const ctx = c.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w: r.width, h: r.height };
}

export async function mount(el, options = {}) {
  ensureCss();
  const base = new URL(options.manifest || 'assets/replays/manifest.json', document.baseURI);
  const res = await fetch(base);
  if (!res.ok) throw new Error(`manifest ${res.status}`);
  const manifest = await res.json();
  const at = p => new URL(p, base).href;
  const run = (manifest.cases || []).find(c => c.kind === 'execution');
  const fitCase = (manifest.cases || []).find(c => c.kind === 'fit');
  if (!run || !fitCase) throw new Error('manifest has no execution or fit case');
  const fitRes = await fetch(at(fitCase.files.fit.path));
  if (!fitRes.ok) throw new Error(`fit ${fitRes.status}`);
  const fit = await fitRes.json();
  const img = await loadImage(at(fit.image.path));

  const reduced = prefersReducedMotion();
  const fig = createFigure(el, { controls: false, autoplay: false, label: 'Recorded replays' });
  const live = fig.live;
  live.classList.add('rp');

  const V = run.files.video, duration = V.duration_s || 1, stages = run.stages || [], snaps = run.twin_snapshots || [];
  const t0 = run.timing?.rgb_sim_time_at_video_start_s;
  const video = h('video', { preload: 'none', playsinline: true, muted: true, disablepictureinpicture: true, poster: at(run.files.poster.path), 'aria-hidden': 'true' });
  video.defaultPlaybackRate = 2; video.playbackRate = 2;
  video.muted = true;
  video.src = at(V.path);
  const tagL = h('span', { class: 'rp-ptag l' }, h('b', { text: 'Recorded head RGB' }), h('i'));
  const tagR = h('span', { class: 'rp-ptag r' }, h('b', { text: 'Latest recorded twin snapshot' }), h('i'));
  const big = h('button', { type: 'button', class: 'rp-big', 'aria-label': `Play the recording: ${run.title}`, text: '▶' });
  const msg = h('div', { class: 'rp-msg', role: 'status' });
  const frame = h('div', { class: 'rp-frame' }, video);
  const screen = h('div', { class: 'rp-screen', tabindex: '0', role: 'group', 'aria-roledescription': 'video',
    'aria-label': `${run.title}. Space plays or pauses, arrow keys step 2 s, [ and ] jump between stages.` }, frame, tagL, tagR, big, msg);
  const viewBtns = [['both', 'Side by side'], ['0', 'RGB only'], ['1', 'Twin only']].map(([p, label]) =>
    h('button', { type: 'button', 'data-p': p, 'aria-pressed': 'false', text: label, onclick: () => { panel = p; layout(); } }));
  const zoomBtn = h('button', { type: 'button', class: 'rp-zoom', 'aria-pressed': 'false', text: 'Zoom on the blocks', onclick: () => { zoom = !zoom; if (zoom && panel === 'both') panel = '0'; layout(); } });
  const views = h('div', { class: 'rp-views', role: 'group', 'aria-label': 'Which panel to show' }, ...viewBtns, zoomBtn);
  const playBtn = h('button', { type: 'button', class: 'rp-btn rp-play', 'aria-pressed': 'false', text: '▶ Play' });
  const prevBtn = h('button', { type: 'button', class: 'rp-btn', 'aria-label': 'Previous stage', text: '⟨ stage' });
  const nextBtn = h('button', { type: 'button', class: 'rp-btn', 'aria-label': 'Next stage', text: 'stage ⟩' });
  const rateBtn = h('button', { type: 'button', class: 'rp-btn', 'aria-label': 'Playback speed', text: '2×' });
  const timeEl = h('span', { class: 'rp-time' });
  const track = h('div', { class: 'rp-track', 'aria-hidden': 'true' });
  const ticks = h('div', { class: 'rp-ticks', 'aria-hidden': 'true' });
  const headEl = h('div', { class: 'rp-head' });
  const scrub = h('input', { type: 'range', class: 'rp-scrub', min: '0', max: '1000', step: '1', value: '0', 'aria-label': 'Position in the recording' });
  stages.forEach((s, i) => track.append(h('div', { class: 'rp-stage', 'data-i': i, style: `left:${s.t_start_s / duration * 100}%;width:${(s.t_end_s - s.t_start_s) / duration * 100}%;background:${STAGE_COLORS[i % STAGE_COLORS.length]}`, title: s.phase_en })));
  snaps.forEach(s => ticks.append(h('i', { style: `left:${s.t_video_s / duration * 100}%` })));
  track.append(headEl);
  const stageNames = h('ol', { class: 'rp-stagenames' }, ...stages.map((s, i) => h('li', {}, h('button', { type: 'button', 'data-i': i, onclick: () => seekTo(s.t_start_s + 0.02) },
    h('i', { style: `background:${STAGE_COLORS[i % STAGE_COLORS.length]}` }), s.phase_en.replace(/ \(.*\)$/, '')))));
  const nowEl = h('p', { class: 'rp-now', 'aria-live': 'polite' });
  const runCard = h('article', { class: 'rp-case', 'aria-labelledby': 'rp-run-title' },
    h('header', { class: 'rp-head1' }, h('span', { class: 'rp-num', text: '1' }), h('div', {}, h('span', { class: 'rp-kind', text: 'Execution, recorded' }), h('b', { id: 'rp-run-title', text: run.title }))),
    chips(run.caveats.display_label),
    h('p', { class: 'rp-desc', text: 'A wooden block is grasped, carried, placed on a white block and released. Left, the recorded head-camera RGB; right, the twin’s latest recorded snapshot, rendered from the same camera and held until the next one. Plays at 2× simulation time; the speed button switches to 1× or ½×.' }),
    views, screen,
    h('div', { class: 'rp-transport' }, playBtn, prevBtn, nextBtn, rateBtn, timeEl),
    h('div', { class: 'rp-timeline' }, ticks, track, scrub), stageNames, nowEl,
    h('p', { class: 'rp-note', html: '<b>What it does not show.</b> The twin was built once, from the first observation, and never refitted: later poses come from a static prior, the arm’s forward kinematics while held, and an assumed pose after release. Only the first of three blocks was placed; the full task scored 15, success false. Stage names and snapshot times come from the recording’s own burned-in captions, which were cropped off (they are in Chinese) and are shown here in English.' }));

  let panel = 'both', zoom = false, rate = 2, pendingSeek = null, wasPlaying = false;
  function layout() {
    viewBtns.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.p === panel)));
    zoomBtn.setAttribute('aria-pressed', String(zoom));
    screen.dataset.panel = panel;
    const W = screen.clientWidth, H = screen.clientHeight;
    if (panel === 'both') { zoom = false; zoomBtn.setAttribute('aria-pressed', 'false'); video.style.width = '100%'; video.style.transform = ''; return; }
    const p = +panel, z = zoom ? ZOOM.z : 1;
    video.style.width = `${2 * W}px`;
    let tx = zoom ? W / 2 - z * (p * W + ZOOM.fx * W) : -p * W, ty = zoom ? H / 2 - z * ZOOM.fy * H : 0;
    tx = Math.min(-z * p * W, Math.max(W - z * (p + 1) * W, tx)); ty = Math.min(0, Math.max(H - z * H, ty));
    video.style.transform = `translate(${tx}px, ${ty}px) scale(${z})`;
  }

  const stageAt = t => { let k = 0; stages.forEach((s, i) => { if (t >= s.t_start_s - 1e-6) k = i; }); return k; };
  const snapAt = t => { let k = 0; snaps.forEach((s, i) => { if (t >= s.t_video_s - 1e-6) k = i; }); return k; };
  const curT = () => (pendingSeek ?? video.currentTime) || 0;
  const seekable = t => { const r = video.seekable; for (let i = 0; i < r.length; i++) if (t >= r.start(i) && t <= r.end(i)) return true; return false; };
  function applyPending() {
    if (pendingSeek == null || video.readyState < 1) return;
    if (seekable(pendingSeek)) { const t = pendingSeek; pendingSeek = null; video.currentTime = t; sync(); }
  }
  function seekTo(t) {
    t = Math.min(Math.max(0, t), duration - 0.02);
    screen.setAttribute('data-started', '');
    pendingSeek = t;
    if (video.readyState < 1 && video.preload !== 'auto') { video.preload = 'auto'; video.load(); }
    applyPending(); sync();
  }
  for (const e of ['loadedmetadata', 'loadeddata', 'progress', 'canplay', 'canplaythrough', 'suspend', 'durationchange']) video.addEventListener(e, applyPending);
  const poll = setInterval(() => { if (pendingSeek != null && fig.el.dataset.visible !== 'false') applyPending(); }, 300);
  video.addEventListener('error', () => { if (!video.getAttribute('src')) return; msg.textContent = 'This browser could not play the recording (H.264 MP4). The poster and the timeline still work.'; msg.classList.add('on'); });
  function play() {
    screen.setAttribute('data-started', ''); msg.classList.remove('on');
    if (video.ended) video.currentTime = 0;
    video.play()?.catch?.(err => { if (err?.name !== 'AbortError') { msg.textContent = 'Playback did not start: ' + err.message; msg.classList.add('on'); } });
  }
  video.addEventListener('play', () => { if (video.playbackRate !== rate) video.playbackRate = rate; });
  const toggle = () => (video.paused || video.ended ? play() : video.pause());
  big.addEventListener('click', e => { e.stopPropagation(); play(); });
  screen.addEventListener('click', toggle);
  playBtn.addEventListener('click', toggle);
  const jump = d => { const k = stageAt(curT()), s = stages[Math.min(stages.length - 1, Math.max(0, d > 0 ? k + 1 : (curT() - stages[k].t_start_s > 1 ? k : k - 1)))]; seekTo(s.t_start_s + 0.02); };
  prevBtn.addEventListener('click', () => jump(-1));
  nextBtn.addEventListener('click', () => jump(1));
  rateBtn.addEventListener('click', () => { rate = rate === 2 ? 1 : rate === 1 ? 0.5 : 2; video.playbackRate = rate; rateBtn.textContent = `${rate}×`; });
  video.addEventListener('ratechange', () => { if (video.playbackRate !== rate) video.playbackRate = rate; });
  scrub.addEventListener('input', () => seekTo(scrub.value / 1000 * duration));
  screen.addEventListener('keydown', e => {
    if (e.key === ' ' || e.key === 'k' || e.key === 'Enter') { e.preventDefault(); toggle(); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); seekTo(curT() + 2); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); seekTo(curT() - 2); }
    else if (e.key === ']') { e.preventDefault(); jump(1); }
    else if (e.key === '[') { e.preventDefault(); jump(-1); }
  });
  for (const e of ['play', 'pause', 'ended', 'seeked', 'timeupdate', 'playing']) video.addEventListener(e, () => { syncIdle(); sync(); });

  function sync() {
    const t = curT(), playing = !video.paused && !video.ended;
    playBtn.textContent = playing ? '❚❚ Pause' : video.ended ? '↺ Replay' : '▶ Play';
    playBtn.setAttribute('aria-pressed', String(playing));
    timeEl.textContent = `${fmtTime(t)} / ${fmtTime(duration)}`;
    headEl.style.left = `${t / duration * 100}%`;
    if (document.activeElement !== scrub) scrub.value = String(Math.round(t / duration * 1000));
    scrub.setAttribute('aria-valuetext', `${fmtTime(t)} of ${fmtTime(duration)}`);
    const k = stageAt(t), s = stages[k], j = snapAt(t), sn = snaps[j];
    track.querySelectorAll('.rp-stage').forEach(x => x.classList.toggle('on', +x.dataset.i === k));
    stageNames.querySelectorAll('button').forEach(b => b.setAttribute('aria-current', String(+b.dataset.i === k)));
    tagL.lastChild.textContent = t0 != null ? `sim ≈ ${fmt(t0 + t, 2)} s` : '';
    tagR.lastChild.textContent = sn ? `snapshot from sim ${fmt(sn.twin_snapshot_sim_time_s, 3)} s` : '';
    if (s) nowEl.innerHTML = `Stage <b>${k + 1} of ${stages.length}: ${s.phase_en}</b> · twin snapshot <b>${j + 1} of ${snaps.length}</b>` +
      (sn ? ` · recorded at sim ${fmt(sn.twin_snapshot_sim_time_s, 3)} s` : '');
  }

  const v = fit.view, project = projector(v), steps = fit.steps;
  const stepPolys = steps.map(s => s.model_parts.map(p => hull(cylinderPoints(p).map(project))));
  const cxs = v.contour.map(p => p[0]), cys = v.contour.map(p => p[1]);
  const cbox = [Math.min(...cxs), Math.min(...cys), Math.max(...cxs), Math.max(...cys)];
  const W0 = v.crop_pixels, winW = W0[2] - W0[0], winH = W0[3] - W0[1];

  const ZW = Math.round((cbox[2] - cbox[0]) + 30), ZH = Math.round(ZW / 2), zcx = (cbox[0] + cbox[2]) / 2, zcy = (Math.min(cbox[1], W0[1]) + Math.max(cbox[3], W0[3])) / 2;
  const zwin = [zcx - ZW / 2, zcy - ZH / 2, ZW, ZH];

  const ctxCv = h('canvas', { class: 'rp-ctx', role: 'img', 'aria-label': `The whole recorded wrist image, 640 by 480 pixels, with the ${winW} by ${winH} pixel scoring window marked on the bottle’s carry loop.` });
  const zoomCv = h('canvas', { class: 'rp-zoomcv', role: 'img', 'aria-label': 'The scoring window enlarged: the agent’s contour, the model projection of the current step and the mismatch inside the window.' });
  const stepBtns = steps.map((s, k) => h('button', { type: 'button', 'aria-pressed': 'false', 'data-k': k, title: `evaluation ${s.evaluation}`, onclick: () => { stopAuto(); setStep(k); } }, h('b', { text: String(k + 1) }), h('span', { text: `ev ${s.evaluation}` })));
  const compareBtn = h('button', { type: 'button', class: 'rp-btn', 'aria-pressed': 'false', text: 'First vs last', onclick: () => { stopAuto(); compare = !compare; compareBtn.setAttribute('aria-pressed', String(compare)); drawFit(); } });
  const autoBtn = h('button', { type: 'button', class: 'rp-btn', 'aria-pressed': 'false', text: '▶ Step through', onclick: () => (auto ? stopAuto() : startAuto()) });
  const readout = h('div', { class: 'rp-read', 'aria-live': 'polite' });
  const spark = h('div', { class: 'rp-spark', 'aria-hidden': 'true' });
  const view3d = h('div', { class: 'rp-view3d' }, h('span', { class: 'rp-hint', text: 'final arc · fitted model · drag to orbit' }));
  const scaleEl = h('span', { class: 'rp-scale' }); const noneEl = h('div', { class: 'rp-none' });
  view3d.append(scaleEl, noneEl);
  const fitCard = h('article', { class: 'rp-case', 'aria-labelledby': 'rp-fit-title' },
    h('header', { class: 'rp-head1' }, h('span', { class: 'rp-num', text: '2' }), h('div', {}, h('span', { class: 'rp-kind', text: 'Fit, recorded' }), h('b', { id: 'rp-fit-title', text: fitCase.title }))),
    chips(fitCase.caveats.display_label),
    h('p', { class: 'rp-desc', text: 'The agent drew the contour of the carry loop’s visible arc on one wrist image and chose a small scoring window; the fitter moved five bounded parameters of a half-ellipse arc, warm-started from an earlier fit in the same episode. The eight steps are the source’s recorded steps, all on the same image.' }),
    h('div', { class: 'rp-fitgrid' },
      h('figure', { class: 'rp-pane' }, h('div', { class: 'rp-cvwrap ctx' }, ctxCv), h('figcaption', { text: 'Whole wrist image, 640 × 480. The wrist is rotated, so the bottle hangs upside down.' })),
      h('figure', { class: 'rp-pane wide' }, h('div', { class: 'rp-cvwrap zoom' }, zoomCv),
        h('div', { class: 'rp-keys', 'aria-hidden': 'true' }, h('span', { class: 'c', text: 'agent contour' }), h('span', { class: 'p', text: 'model projection' }), h('span', { class: 'w', text: `scored window ${winW} × ${winH} px` }), h('span', { class: 'm', text: 'mismatch, in the window' })),
        h('figcaption', { text: `Enlarged ${(ZW).toFixed(0)} × ${ZH.toFixed(0)} px around the contour; image pixels are shown as squares.` }))),
    h('div', { class: 'rp-steps', role: 'group', 'aria-label': 'Recorded optimiser steps' }, h('span', { text: 'Step' }), ...stepBtns, autoBtn, compareBtn),
    h('div', { class: 'rp-fitlow' }, h('div', { class: 'rp-readcol' }, readout, spark, h('p', { class: 'rp-sparkcap', text: 'IoU in the window at each recorded step' })), h('div', { class: 'rp-model' }, view3d)),
    h('p', { class: 'rp-note', html: `<b>What it does not show.</b> One view, and only the visible arc: the hidden attachment, the hole depth and the clearance are unknown. IoU and boundary distance are measured only inside the ${winW} × ${winH} px window. The optimiser stopped at its ${fit.optimizer.evaluation_budget}-evaluation budget without converging. No robot motion, no task judged; agreement in the image is not 3D accuracy.` }));

  live.append(runCard, fitCard);

  spark.append(...steps.map((s, k) => h('i', { 'data-k': k, style: `height:${Math.round(s.iou * 48)}px`, title: `step ${k + 1}: IoU ${fmt(s.iou, 3)}` })));
  let cur = steps.length - 1, compare = false, auto = 0;
  const css = n => getComputedStyle(live).getPropertyValue(n).trim();
  function setStep(k) { cur = k; stepBtns.forEach((b, i) => b.setAttribute('aria-pressed', String(i === k))); spark.querySelectorAll('i').forEach((x, i) => x.classList.toggle('on', i <= k)); drawFit(); }
  function startAuto() { auto = 1; autoBtn.textContent = '❚❚ Stop'; autoBtn.setAttribute('aria-pressed', 'true'); compare = false; compareBtn.setAttribute('aria-pressed', 'false'); setStep(0); autoT = 0; syncIdle(); }
  function stopAuto() { auto = 0; autoBtn.textContent = '▶ Step through'; autoBtn.setAttribute('aria-pressed', 'false'); syncIdle(); }
  let autoT = 0;

  function drawCtx() {
    const { ctx, w, h: H } = sizeCanvas(ctxCv);
    ctx.clearRect(0, 0, w, H);
    ctx.drawImage(img, 0, 0, w, H);
    const k = w / 640;
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; ctx.strokeRect((cbox[0] - 8) * k, (cbox[1] - 8) * k, (cbox[2] - cbox[0] + 16) * k, (cbox[3] - cbox[1] + 16) * k);
    ctx.strokeStyle = '#e2574c'; ctx.lineWidth = 1.6; ctx.strokeRect((cbox[0] - 8) * k, (cbox[1] - 8) * k, (cbox[2] - cbox[0] + 16) * k, (cbox[3] - cbox[1] + 16) * k);
  }
  const scratch = document.createElement('canvas');
  function layer(ctx) {
    if (scratch.width !== ctx.canvas.width || scratch.height !== ctx.canvas.height) { scratch.width = ctx.canvas.width; scratch.height = ctx.canvas.height; }
    const m = scratch.getContext('2d'); m.setTransform(ctx.getTransform()); m.globalCompositeOperation = 'source-over'; m.globalAlpha = 1; m.clearRect(0, 0, scratch.width, scratch.height); m.setLineDash([]);
    return m;
  }
  const blit = (ctx, a = 1) => { ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = a; ctx.drawImage(scratch, 0, 0); ctx.restore(); };
  function outline(ctx, polys, map, col, width, dash) {
    const m = layer(ctx); m.lineJoin = 'round'; m.strokeStyle = col; m.lineWidth = width * 2; if (dash) m.setLineDash(dash);
    for (const p of polys) { pathOf(m, [p], map); m.stroke(); }
    m.setLineDash([]); m.globalCompositeOperation = 'destination-out'; pathOf(m, polys, map); m.fill('nonzero');
    blit(ctx);
  }
  function drawFit() {
    const { ctx, w, h: H } = sizeCanvas(zoomCv);
    ctx.clearRect(0, 0, w, H);
    const k = Math.min(w / zwin[2], H / zwin[3]), ox = (w - zwin[2] * k) / 2, oy = (H - zwin[3] * k) / 2;

    const map = p => [ox + (p[0] + 0.5 - zwin[0]) * k, oy + (p[1] + 0.5 - zwin[1]) * k];
    ctx.save(); ctx.imageSmoothingEnabled = false; ctx.fillStyle = '#e9e5de'; ctx.fillRect(0, 0, w, H);
    ctx.drawImage(img, zwin[0], zwin[1], zwin[2], zwin[3], ox, oy, zwin[2] * k, zwin[3] * k); ctx.restore();
    ctx.fillStyle = 'rgba(255,255,255,.18)'; ctx.fillRect(0, 0, w, H);
    const [a0, b0] = map([W0[0] - 0.5, W0[1] - 0.5]), [a1, b1] = map([W0[2] - 0.5, W0[3] - 0.5]);
    const polys = stepPolys[cur];

    const m = layer(ctx);
    m.save(); m.beginPath(); m.rect(a0, b0, a1 - a0, b1 - b0); m.clip();
    m.fillStyle = '#000'; pathOf(m, [v.contour], map); m.fill();
    m.globalCompositeOperation = 'xor'; pathOf(m, polys, map); m.fill('nonzero');
    m.globalCompositeOperation = 'source-in'; m.fillStyle = 'rgba(237,140,110,.72)'; m.fillRect(a0, b0, a1 - a0, b1 - b0);
    m.restore(); blit(ctx);

    ctx.save(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; ctx.strokeRect(a0, b0, a1 - a0, b1 - b0);
    ctx.strokeStyle = css('--fig-muted') || '#7d7a86'; ctx.lineWidth = 1.3; ctx.setLineDash([4, 3]); ctx.strokeRect(a0, b0, a1 - a0, b1 - b0); ctx.restore();

    ctx.save(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 4; ctx.lineJoin = 'round'; pathOf(ctx, [v.contour], map); ctx.stroke();
    ctx.strokeStyle = css('--fig-green') || '#3f8f6b'; ctx.lineWidth = 2.2; ctx.setLineDash([7, 4]); pathOf(ctx, [v.contour], map); ctx.stroke(); ctx.restore();

    const ink = css('--fig-ink') || '#3b4150';
    if (compare) outline(ctx, stepPolys[0], map, '#c98f78', 1.4, [3, 3]);
    outline(ctx, polys, map, '#fff', 2.6);
    outline(ctx, polys, map, ink, 1.6);
    const s = steps[cur], f = steps[0];
    readout.innerHTML = `<p class="k">Step ${cur + 1} of ${steps.length} · evaluation ${s.evaluation} of ${fit.optimizer.evaluations}</p>` +
      `<dl><div><dt>IoU in the window</dt><dd>${fmt(s.iou, 3)}${cur ? ` <small>from ${fmt(f.iou, 3)}</small>` : ''}</dd></div>` +
      `<div><dt>boundary distance</dt><dd>${fmt(s.boundary_distance_px, 2)} px${cur ? ` <small>from ${fmt(f.boundary_distance_px, 2)}</small>` : ''}</dd></div>` +
      `<div><dt>loss</dt><dd>${fmt(s.loss, 3)}</dd></div></dl>` +
      `<p class="k">arc ${fmt(s.parameters.radii[0] * 1000)} × ${fmt(s.parameters.radii[1] * 1000)} mm · rod radius ${fmt(s.parameters.tube_radius * 1000)} mm · pose fixed</p>` +
      (compare ? '<p class="k">Dashed: the projection at step 1.</p>' : '');
  }

  let stage = null, controls = null, modelRoot = null, dirty3d = true, turned = 0, autoRotate = !reduced;
  try {
    const shim = {
      live: view3d, stage: null,
      onResize(fn) { const ro = new ResizeObserver(en => { const r = en[0].contentRect; if (r.width) { fn({ width: r.width, height: r.height }); dirty3d = true; fig.invalidate(); } }); ro.observe(view3d); const r = view3d.getBoundingClientRect(); if (r.width) fn({ width: r.width, height: r.height }); return shim; },
    };
    stage = createStage(shim, { fov: 28, aspect: 1.4 });
    controls = new OrbitControls(stage.camera, stage.canvas);
    controls.enablePan = false; controls.enableDamping = false;
    controls.addEventListener('change', () => { dirty3d = true; fig.invalidate(); });
    controls.addEventListener('start', () => { autoRotate = false; syncIdle(); });
    stage.canvas.removeAttribute('aria-hidden'); stage.canvas.setAttribute('role', 'img');
    stage.canvas.setAttribute('aria-label', 'The final fitted arc: six chord cylinders along a half ellipse.');
    const gltf = await new GLTFLoader().loadAsync(at(fitCase.files.glb.path));
    buildModel(gltf);
  } catch (err) {
    console.warn('[figure replays] 3D view unavailable:', err);
    view3d.classList.add('empty'); noneEl.textContent = stage ? 'The model file could not be loaded.' : 'The 3D view needs WebGL, which is not available here.';
  }
  function buildModel(gltf) {
    const zUp = new THREE.Group(); zUp.rotation.x = -Math.PI / 2;
    const meshes = []; gltf.scene.traverse(o => { if (o.isMesh) meshes.push(o); }); gltf.scene.updateMatrixWorld(true);
    for (const mesh of meshes) {
      let g = mesh.geometry.clone(); g.applyMatrix4(mesh.matrixWorld); if (g.index) g = g.toNonIndexed();
      for (const key of Object.keys(g.attributes)) if (key !== 'position') g.deleteAttribute(key);
      g.computeVertexNormals();
      zUp.add(inked(stage, g, { color: 'peach', outline: 1.5, edges: 1.0, edgeAngle: 40 }));
    }
    const root = new THREE.Group(); root.add(zUp); root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(zUp), size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
    const maxDim = Math.max(size.x, size.y, size.z) || 1, k = 10 / maxDim;
    zUp.position.set(-c.x, -box.min.y, -c.z); root.scale.setScalar(k);
    const step = 0.005, span = n => Math.max(2, Math.ceil(n * 1.25 / step / 2) * 2) * step;
    const gw = span(Math.max(size.x, 0.02)), gd = span(Math.max(size.z, 0.02));
    const grid = gridLines(stage, { w: gw * k, d: gd * k, step: step * k, width: 0.8, y: -0.02 });
    modelRoot = new THREE.Group(); modelRoot.add(root, grid); stage.scene.add(modelRoot);
    scaleEl.textContent = 'grid 5 mm';
    const target = new THREE.Vector3(0, size.y * k / 2, 0); controls.target.copy(target);
    const radius = Math.hypot(gw * k, size.y * k, gd * k) / 2, dist = fitDistance(stage.camera, radius, radius * 0.7, 0.9);
    orbit(stage.camera, { target: target.toArray(), azimuth: 30, elevation: 24, distance: dist });
    controls.minDistance = dist * 0.4; controls.maxDistance = dist * 2.5; controls.update();
  }

  function syncIdle() { fig.options.idle = (!video.paused && !video.ended) || !!auto || (autoRotate && !!modelRoot); if (fig.options.idle) fig.invalidate(); }
  fig.onFrame(({ dt }) => {
    if (!video.paused) sync();
    if (auto) { autoT += Math.min(dt, 0.1); if (autoT > 0.9) { autoT = 0; if (cur < steps.length - 1) setStep(cur + 1); else stopAuto(); } }
    if (stage && modelRoot) {
      if (autoRotate) {
        const st = Math.min(dt, 0.05) * 0.5; turned += st;
        const off = stage.camera.position.clone().sub(controls.target); off.applyAxisAngle(new THREE.Vector3(0, 1, 0), st);
        stage.camera.position.copy(controls.target).add(off); stage.camera.lookAt(controls.target);
        if (turned >= Math.PI * 2) { autoRotate = false; syncIdle(); }
        dirty3d = true;
      }
      if (dirty3d) { stage.render(); dirty3d = false; }
    }
  });
  fig.onResize(() => { layout(); drawCtx(); drawFit(); });
  const io = new IntersectionObserver(entries => {
    const vis = entries.some(e => e.isIntersecting);
    if (!vis && !video.paused) { wasPlaying = true; video.pause(); }
    else if (vis && wasPlaying) { wasPlaying = false; play(); }
  }, { threshold: 0.02 });
  io.observe(runCard);
  const origDestroy = fig.destroy;
  fig.destroy = () => { clearInterval(poll); io.disconnect(); video.pause(); controls?.dispose(); origDestroy(); };

  layout(); sync(); drawCtx(); setStep(steps.length - 1); syncIdle();
  fig.ready();
  el.replays = { video, seekTo, setStep, get step() { return cur; } };
}
