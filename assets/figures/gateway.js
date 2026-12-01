import { createFigure, ease, clamp } from './kit.js';

const FADE = 0.012;
const num = s => s.trim().split(/\s+/).map(Number);

function compile(root) {
  const ops = [];
  root.querySelectorAll('[data-on]').forEach(el => {
    const [a, b] = num(el.dataset.on);
    ops.push(t => {
      let o = clamp((t - a) / FADE + 1);
      if (b !== undefined && !Number.isNaN(b)) o = Math.min(o, clamp((b - t) / FADE));
      el.setAttribute('opacity', o.toFixed(3));
    });
  });
  root.querySelectorAll('[data-mv]').forEach(el => {
    const segs = el.dataset.mv.split(';').map(num);
    ops.push(t => {
      let x = segs[0][2], y = segs[0][3];
      for (const [t0, t1, x0, y0, x1, y1] of segs) {
        if (t < t0) break;
        const u = ease((t - t0) / Math.max(1e-6, t1 - t0));
        x = x0 + (x1 - x0) * u; y = y0 + (y1 - y0) * u;
      }
      el.setAttribute('transform', `translate(${x.toFixed(2)} ${y.toFixed(2)})`);
    });
  });
  root.querySelectorAll('[data-draw]').forEach(el => {
    const [a, b] = num(el.dataset.draw);
    ops.push(t => el.setAttribute('stroke-dashoffset', (1 - clamp((t - a) / (b - a))).toFixed(4)));
  });
  root.querySelectorAll('[data-cnt]').forEach(el => {
    const [a, b, x, y] = num(el.dataset.cnt);
    const fmt = el.dataset.fmt || '{}';
    ops.push(t => { el.textContent = fmt.replace('{}', String(Math.round(x + (y - x) * clamp((t - a) / (b - a))))); });
  });
  root.querySelectorAll('[data-clipw]').forEach(el => {
    const [a, b, w] = num(el.dataset.clipw);
    ops.push(t => el.setAttribute('width', (w * clamp((t - a) / (b - a))).toFixed(1)));
  });
  root.querySelectorAll('[data-pk]').forEach(el => {
    const [key, a, b] = el.dataset.pk.split(/\s+/);
    const p = root.querySelector(`[data-k="${key}"]`);
    if (!p) return;
    const t0 = +a, t1 = +b;
    ops.push(t => {
      const live = t >= t0 && t <= t1;
      el.setAttribute('opacity', live ? '1' : '0');
      if (!live) return;
      const L = p.getTotalLength(), q = p.getPointAtLength(ease((t - t0) / (t1 - t0)) * L);
      el.setAttribute('cx', q.x.toFixed(1)); el.setAttribute('cy', q.y.toFixed(1));
    });
  });
  return t => { for (const f of ops) f(t); };
}

export function mount(el, options = {}) {
  const svgs = [...el.querySelectorAll('svg[data-anim]')];
  if (!svgs.length) throw new Error('gateway: poster svg missing');
  const steps = JSON.parse(svgs[0].dataset.steps || 'null');
  const fig = createFigure(el, {
    stage: 'poster', duration: +svgs[0].dataset.duration || 30, steps, posterT: 1, autoplay: options.autoplay ?? true,
    label: 'One motion per decision',
    statusText: t => (t < (steps?.[3]?.at ?? 0.5) ? 'going in' : t < (steps?.[5]?.at ?? 0.8) ? 'coming out' : 'stall check'),
  });
  const runs = svgs.map(compile);
  fig.onFrame(({ t }) => runs.forEach(r => r(t)));
  fig.ready();
  return fig;
}
