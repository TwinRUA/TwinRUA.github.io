import { hasWebGL, prefersReducedMotion } from './kit.js';

const params = new URLSearchParams(location.search);
const forceStatic = params.has('static');
const mounts = [...document.querySelectorAll('[data-figure][data-module]')];

async function start(el, extra = {}) {
  if (el.dataset.state === 'loading' || el.dataset.state === 'live' || el.dataset.state === 'enhanced') return;
  el.dataset.state = 'loading';
  try {
    const mod = await import(new URL(el.dataset.module, document.baseURI).href);
    const options = { ...(el.dataset.options ? JSON.parse(el.dataset.options) : {}), ...extra };
    await mod.mount(el, options);
    if (el.dataset.state === 'loading') el.dataset.state = 'live';
  } catch (err) {
    console.warn(`[figure ${el.dataset.figure}] poster kept:`, err);
    el.dataset.state = 'poster';
  }
}

function note(el, text) {
  const n = document.createElement('span');
  n.className = 'fig-why';
  n.textContent = text;
  el.append(n);
}

const io = new IntersectionObserver(entries => {
  for (const e of entries) if (e.isIntersecting) { io.unobserve(e.target); start(e.target); }
}, { rootMargin: '600px 0px' });

for (const el of mounts) {
  el.dataset.state = 'poster';
  if (forceStatic) continue;
  if (el.dataset.needs === 'webgl' && !hasWebGL()) { el.dataset.reason = 'no-webgl'; note(el, 'Interactive 3D needs WebGL; showing the still.'); continue; }
  if (prefersReducedMotion()) {
    el.dataset.reason = 'reduced-motion';
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'fig-optin';
    b.textContent = 'Open the interactive figure';
    b.onclick = () => { b.remove(); start(el, { autoplay: false }); };
    el.append(b);
    continue;
  }
  io.observe(el);
}
