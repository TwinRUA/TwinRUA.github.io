import { createFigure, along, svgEl, palette, phase, ease } from './kit.js';

export function mount(el, options = {}) {
  const fig = createFigure(el, { stage: 'poster', duration: 5, loop: true, controls: 'play', autoplay: options.autoplay ?? true, label: 'Interfaces figure', posterT: 0 });
  const p = palette();
  const flows = [...el.querySelectorAll('path[data-flow]')].map(path => {
    const key = path.dataset.flow;
    const layer = el.querySelector(`[data-packets="${key}"]`);
    const at = along(path);
    const dots = [0, 1, 2].map(() => svgEl('circle', { r: 4.5, fill: p.peach, stroke: p.figInk, 'stroke-width': 1.1 }, layer));
    const strain = el.querySelector(`[data-strain="${key}"]`);
    const ring = strain?.querySelector('.strain-ring');
    const shift = el.querySelector(`[data-scene="${key}"]`);
    return { at, dots, strain, ring, shift };
  });
  fig.onFrame(({ t }) => {
    for (const f of flows) {
      f.dots.forEach((d, i) => {
        const u = (t + i / 3) % 1;
        const pt = f.at(u);
        d.setAttribute('cx', pt.x.toFixed(1)); d.setAttribute('cy', pt.y.toFixed(1));
        d.setAttribute('opacity', (Math.min(u, 1 - u) * 8).toFixed(2));
      });
      const pulse = Math.sin(phase(t, 0.55, 0.95) * Math.PI);
      if (f.ring) { f.ring.setAttribute('r', (18 + 7 * pulse).toFixed(1)); f.ring.setAttribute('opacity', (1 - 0.7 * pulse).toFixed(2)); }
      if (f.shift) f.shift.lastElementChild.setAttribute('opacity', ease(phase(t, 0.45, 0.6)).toFixed(2));
    }
  });
  fig.ready();
}
