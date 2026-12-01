(function () {
  const cover = document.querySelector('.cover');
  if (!cover) return;
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let queued = false;
  function update() {
    queued = false;
    const t = Math.min(1, Math.max(0, window.scrollY / (0.45 * window.innerHeight)));
    cover.style.opacity = String(1 - t);
    if (!still) cover.style.transform = 'translateY(' + (-t * 60).toFixed(1) + 'px)';
    cover.style.visibility = t >= 0.999 ? 'hidden' : 'visible';
  }
  function request() { if (!queued) { queued = true; requestAnimationFrame(update); } }
  addEventListener('scroll', request, { passive: true });
  addEventListener('resize', request);
  update();
})();
