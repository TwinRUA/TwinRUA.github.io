import { createFigure, palette, clamp, phase, ease } from './kit.js';

const CSS_URL = new URL('./build-gate.css', import.meta.url).href;
const S_MAX = 360;
const TAIL = 30;
const OBJ = 4;
const NAMES = ['mug', 'box', 'bottle', 'egg'];

const SCN = {
  A: { title: 'All located', decide: 64, dur: 10, outlines: true,
    res: [[[40, 'fit']], [[46, 'conditional']], [[53, 'conditional']], [[58, 'fit']]] },
  B: { title: 'Some located', decide: 90, dur: 11, outlines: true,
    res: [[[42, 'conditional']], [[49, 'conditional']], [[56, 'weak']], [[63, 'none']]] },
  C: { title: 'Coarse in L2', decide: 164, dur: 13, outlines: true,
    res: [[[44, 'none'], [96, 'fitting'], [128, 'none'], [153, 'coarse']], [[50, 'none'], [96, 'fitting'], [132, 'none'], [155, 'coarse']],
      [[55, 'none'], [96, 'fitting'], [136, 'none'], [157, 'coarse']], [[61, 'none'], [96, 'fitting'], [140, 'none'], [158, 'coarse']]] },
  D: { title: 'Salient regions in L3', decide: 222, dur: 14, outlines: false,
    res: [[[214, 'region']], [[215.5, 'region']], [[217, 'region']], [[218.5, 'region']]] },
  E: { title: 'Nothing located', decide: 300, dur: 15, outlines: false, fail: true, res: [[], [], [], []] },
};
const ORDER = ['A', 'B', 'C', 'D', 'E'];
const LEVELS = [['L0', 0, 90], ['L1', 90, 150], ['L2', 150, 210], ['L3', 210, 300]];
const levelAt = s => (LEVELS.find(([, a, b]) => s >= a && s < b) || LEVELS[3])[0];

export function mount(el, options = {}) {
  if (!document.querySelector(`link[href="${CSS_URL}"]`)) {
    const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = CSS_URL; document.head.append(l);
  }
  const svgs = [...el.querySelectorAll('svg.bg-svg')];
  if (!svgs.length) throw new Error('build-gate poster not found');
  let key = 'A', chain = options.autoplay ?? true;
  const fig = createFigure(el, { stage: 'poster', duration: SCN[key].dur, autoplay: options.autoplay ?? true, label: 'Scene build gate', posterT: 1,
    statusText: () => `Illustration · scenario ${key}` });
  el.classList.add('bg-live');
  const P = palette();
  const Q = {
    fit: [P.mint, P.mintDeep], conditional: [P.mintTint, P.mintDeep], weak: [P.yellowTint, P.yellowDeep], coarse: [P.peachTint, P.peachDeep],
    region: [P.peachTint, P.peachDeep], none: ['#ffffff', '#c9c5cf'], fitting: ['#ffffff', P.lavenderDeep], outlined: ['#ffffff', '#c9c5cf'],
  };

  const L = svgs.map(svg => {
    const [x0, x1, by, sy] = svg.dataset.bar.split(' ').map(Number);
    const q = k => svg.querySelector(`[data-k="${k}"]`);
    const outlines = [...Array(OBJ)].map((_, i) => { const p = q(`ol-${i}`); p.setAttribute('pathLength', '1'); return p; });
    return { svg, x0, x1, by, sy, X: s => x0 + (x1 - x0) * s / S_MAX, q, outlines,
      qual: [...Array(OBJ)].map((_, i) => ({ g: q(`qual-${i}`), box: q(`qbox-${i}`), txt: q(`q-${i}`), name: q(`name-${i}`), dot: q(`dot-${i}`) })),
      sal: [...Array(OBJ)].map((_, i) => q(`sal-${i}`)) };
  });
  const all = k => svgs.flatMap(s => [...s.querySelectorAll(`[data-k="${k}"]`)]);
  const setText = (k, v) => all(k).forEach(e => { const t = e.tagName === 'text' ? e : e.querySelector('text'); if (t.textContent !== v) t.textContent = v; });
  const setLines = (k, rows) => all(k).forEach(gr => [...gr.querySelectorAll('text')].forEach((t, i) => { const v = rows[i] ?? ''; if (t.textContent !== v) t.textContent = v; }));
  const op = (k, v) => all(k).forEach(e => e.setAttribute('opacity', v.toFixed(2)));
  const chipSet = (k, label, fill, stroke) => all(k).forEach(gr => {
    const r = gr.querySelector('rect'), t = gr.querySelector('text');
    r.setAttribute('fill', fill); r.setAttribute('stroke', stroke); if (t.textContent !== label) t.textContent = label;
  });

  const box = document.createElement('div');
  box.className = 'fig-steps bg-scn'; box.setAttribute('role', 'group'); box.setAttribute('aria-label', 'Scenario');
  const btns = ORDER.map(k => {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = `${k} · ${SCN[k].title}`;
    b.onclick = () => { chain = false; choose(k); fig.play(); };
    box.append(b);
    return [k, b];
  });
  fig.controls?.insertBefore(box, fig.controls.querySelector('.fig-status'));
  const live = document.createElement('p');
  live.className = 'sr-only'; live.setAttribute('aria-live', 'polite');
  el.append(live);

  function choose(k) {
    key = k;
    fig.options.duration = SCN[k].dur;
    fig.seek(0);
    btns.forEach(([kk, b]) => b.setAttribute('aria-pressed', String(kk === k)));
    live.textContent = `Scenario ${k}: ${SCN[k].title}.`;
  }
  choose(key);

  let chainTimer = 0;
  fig.onFrame(({ t, playing }) => {
    draw(t);
    if (t >= 1 && !playing && chain && !chainTimer && !fig.reduced) {
      const i = ORDER.indexOf(key);
      if (i < ORDER.length - 1) chainTimer = setTimeout(() => { chainTimer = 0; if (chain) { choose(ORDER[i + 1]); fig.play(); } }, 1400);
      else chain = false;
    }
  });

  fig.controls?.querySelector('.fig-scrub')?.addEventListener('input', () => { chain = false; });

  function resultAt(i, s) {
    let lab = s >= 30 && SCN[key].outlines ? 'fitting' : (s >= 9 + i * 5 && SCN[key].outlines ? 'outlined' : null);
    for (const [at, v] of SCN[key].res[i]) if (s >= at) lab = v;
    return lab;
  }

  function draw(t) {
    const sc = SCN[key];
    const total = sc.decide + TAIL;
    const s = t * total;
    const dec = s >= sc.decide;
    const clockS = Math.min(s, sc.decide);
    const lvl = levelAt(clockS);
    const opened = dec && !sc.fail;

    ORDER.forEach(k => { op(`flag-${k}`, k === key ? 1 : 0.28); op(`leg-${k}`, k === key ? 1 : 0.45); });

    LEVELS.forEach(([lk]) => all(`zone-${lk}`).forEach(z => z.setAttribute('stroke-width', lk === lvl && !dec ? '2.4' : '1')));

    op('feed', s < 6 ? 0.35 + 0.65 * Math.abs(Math.sin(s * 1.6)) : 1);

    op('plane', ease(phase(s, 2, 8)));
    op('plane-t', ease(phase(s, 4, 9)));

    let m;
    if (s < 6) m = 'reading the images…';
    else if (!sc.outlines) m = s < 210 ? 'no outlines' : (sc.fail ? 'L3: none found' : 'L3: salient regions');
    else if (s < 30) m = 'outlining objects…';
    else if (s < 90) m = 'fitting batch 1…';
    else if (s < 150) m = 'L1: asked again';
    else m = 'L2: coarse placement';
    if (dec) m = sc.fail ? 'build failed' : 'keeps updating';
    setText('mstat', m);

    L.forEach(l => l.outlines.forEach((p, i) => {
      const a = sc.outlines ? ease(phase(s, 7 + i * 5, 12 + i * 5)) : 0;
      p.setAttribute('stroke-dasharray', '1 1');
      p.setAttribute('stroke-dashoffset', (1 - a).toFixed(3));
      p.setAttribute('fill-opacity', (0.2 * ease(phase(s, 11 + i * 5, 14 + i * 5))).toFixed(2));
      p.setAttribute('opacity', a > 0 ? '1' : '0');
    }));

    L.forEach(l => l.sal.forEach((r, i) => r.setAttribute('opacity', key === 'D' ? ease(phase(s, 211 + i * 1.5, 213 + i * 1.5)).toFixed(2) : '0')));

    for (let i = 0; i < OBJ; i++) {
      const lab = resultAt(i, s);
      const acceptable = lab && ['fit', 'conditional'].includes(lab) || (lab === 'weak' && clockS >= 90) || (['coarse', 'region'].includes(lab));
      const [f, st] = Q[lab] || Q.none;
      let txt = lab === 'fitting' ? 'fitting…' : lab === 'outlined' ? 'outlined' : lab === 'none' ? 'no estimate' : lab === 'region' ? `unlabeled-${i + 1}` : lab || '';
      if (lab === 'weak' && clockS < 90) txt = 'weak: not L0';
      L.forEach(l => {
        const c = l.qual[i];
        c.g.setAttribute('opacity', lab ? (lab === 'weak' && clockS < 90 ? '.75' : '1') : (key === 'D' || key === 'E' ? '.0' : '.0'));
        c.box.setAttribute('fill', f); c.box.setAttribute('stroke', st);
        c.box.setAttribute('stroke-dasharray', lab === 'fitting' || (lab === 'weak' && clockS < 90) ? '3 3' : 'none');
        if (c.txt.textContent !== txt) c.txt.textContent = txt;
        c.txt.setAttribute('font-size', txt.length > 11 ? '9.5' : '10.5');
        const nm = lab === 'region' ? '?' : NAMES[i];
        if (c.name.textContent !== nm) c.name.textContent = nm;
        c.name.setAttribute('opacity', sc.outlines || lab ? '1' : '.35');
        c.dot.setAttribute('fill', acceptable ? P.mint : P.peach);
        c.dot.setAttribute('opacity', sc.outlines || lab ? '1' : '.35');
      });
    }

    ['vf-0', 'vf-1', 'vf-2'].forEach((k, i) => op(k, sc.fail ? 0.15 : ease(phase(s, sc.decide - 6 + i * 2, sc.decide - 4.5 + i * 2))));
    const doorOpen = opened ? ease(phase(s, sc.decide, sc.decide + 4)) : 0;
    L.forEach(l => ['door-l', 'door-r'].forEach(k => {
      const d = l.q(k), tr = d.getAttribute('transform').replace(/scale\([^)]*\)/, `scale(${(1 - 0.82 * doorOpen).toFixed(3)} 1)`);
      d.setAttribute('transform', tr);
    }));
    if (!dec) { setLines('host-t', ['waiting; not', 'started yet']); chipSet('host-chip', 'twin: building…', '#ffffff', '#c9c5cf'); }
    else if (opened) { setLines('host-t', ['starts with', 'the first scene']); chipSet('host-chip', `twin: built · ${lvl}`, P.mintTint, P.mintDeep); }
    else { setLines('host-t', ['starts without', 'the Twin']); chipSet('host-chip', 'twin: unavailable', P.peachTint, P.peachDeep); }
    all('fallback-note').forEach(e => e.classList.toggle('bg-hot', !!(dec && sc.fail)));

    const acting = dec && s > sc.decide + 8;
    const steps = acting ? Math.floor((s - sc.decide - 8) * 9) : 0;
    setText('step', String(steps));
    chipSet('still', acting ? 'Host acting' : 'still', acting ? P.mintTint : '#ffffff', acting ? P.mintDeep : '#c9c5cf');

    L.forEach(l => {
      const hx = l.X(clockS);
      l.q('hand').setAttribute('transform', `translate(${hx.toFixed(1)} 0)`);
      const rise = acting ? Math.min(1, (s - sc.decide - 8) / (TAIL - 8)) : 0;
      const dx = (l.X(sc.decide + TAIL) - l.X(sc.decide)) * (acting ? (s - sc.decide) / TAIL : (dec ? (s - sc.decide) / TAIL : 0));
      const flat = dec ? Math.min(8, s - sc.decide) / TAIL : 0;
      const xFlatEnd = hx + (l.X(sc.decide + TAIL) - l.X(sc.decide)) * flat;
      let d = `M${l.x0} ${l.sy}H${(dec ? xFlatEnd : hx).toFixed(1)}`;
      if (acting) d += `L${(hx + dx).toFixed(1)} ${(l.sy - 18 * rise).toFixed(1)}`;
      l.q('steps-line').setAttribute('d', d);
      void dx;
    });
    op('steps-note', 1);
  }
  fig.ready();
}
