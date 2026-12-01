import { createFigure } from './kit.js';

export function mount(el, options = {}) {
  const fig = createFigure(el, { stage: 'poster', duration: 10.5, loop: true, controls: false, autoplay: options.autoplay ?? true, label: 'Blind spot figure' });
  const gaps = [...el.querySelectorAll('[data-gap]')];
  const cells = [...el.querySelectorAll('.compare [data-col]')];
  let current = 0, user = false;
  const select = k => {
    if (k === current) return;
    current = k;
    gaps.forEach(g => g.setAttribute('aria-pressed', String(Number(g.dataset.gap) === k)));
    cells.forEach(c => c.classList.toggle('hot', Number(c.dataset.col) === k));
  };
  gaps.forEach(g => {
    const k = Number(g.dataset.gap);
    g.addEventListener('click', () => { user = true; fig.pause(); select(current === k ? 0 : k); });
    g.addEventListener('mouseenter', () => { if (!user) { fig.pause(); select(k); } });
    g.addEventListener('focus', () => { if (!user) { fig.pause(); select(k); } });
  });
  fig.onFrame(({ t, playing }) => { if (!user && playing) select(Math.min(3, Math.floor(t * 3) + 1)); });
  fig.ready();
}
