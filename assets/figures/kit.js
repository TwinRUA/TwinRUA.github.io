import * as THREE from 'three';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

export { THREE };

export const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, t) => a + (b - a) * t;

export const ease = t => { t = clamp(t); return t * t * (3 - 2 * t); };
export const easeOut = t => 1 - (1 - clamp(t)) ** 3;
export const easeOutBack = t => { t = clamp(t); const c = 1.7; return 1 + (c + 1) * (t - 1) ** 3 + c * (t - 1) ** 2; };

export const phase = (t, a, b) => clamp((t - a) / (b - a));

const TOKENS = ['ink', 'muted', 'line', 'paper', 'bg', 'accent', 'fig-ink', 'fig-text', 'fig-muted', 'fig-green',
  'mint', 'lavender', 'yellow', 'peach', 'blue', 'grey', 'mint-tint', 'lavender-tint', 'yellow-tint', 'peach-tint', 'blue-tint',
  'mint-deep', 'lavender-deep', 'yellow-deep', 'peach-deep', 'blue-deep', 'table', 'grid'];
const FALLBACK = { 'fig-ink': '#49505d', ink: '#3e3c48', mint: '#b8d9cf', lavender: '#c9bddd', yellow: '#f2dfa1', peach: '#edbfad', blue: '#a8c8db', paper: '#ffffff', table: '#f6f2ea', grid: '#d9d4e4' };
let paletteCache = null;

export function palette() {
  if (paletteCache) return paletteCache;
  const cs = getComputedStyle(document.body);
  paletteCache = {};
  for (const t of TOKENS) paletteCache[t.replace(/-(\w)/g, (_, c) => c.toUpperCase())] = cs.getPropertyValue('--' + t).trim() || FALLBACK[t] || '#888888';
  return paletteCache;
}

export function color(name) {
  const p = palette();
  const key = String(name).replace(/-(\w)/g, (_, c) => c.toUpperCase());
  return new THREE.Color(p[key] ?? name);
}

export const prefersReducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
let webglCache;
export function hasWebGL() {
  if (webglCache !== undefined) return webglCache;
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    webglCache = !!gl;
  } catch { webglCache = false; }
  return webglCache;
}

export function createFigure(el, options = {}) {
  const o = { duration: 8, loop: false, autoplay: true, controls: true, steps: null, stage: 'new', drive: 'time', idle: false,
    start: 0, posterT: 1, label: 'Figure', statusText: null, ...options };
  const reduced = prefersReducedMotion();
  const frameFns = [], resizeFns = [];
  let t = o.start, playing = false, visible = false, dirty = true, handle = 0, last = 0, frames = 0, userTouched = false, destroyed = false;
  let live = el;
  if (o.stage === 'new') {
    live = document.createElement('div');
    live.className = 'fig-live';
    el.append(live);
  }
  const fig = { el, live, reduced, options: o, get t() { return t; }, get playing() { return playing; }, get step() { return stepAt(t); } };

  const stepAt = v => {
    if (!o.steps) return -1;
    let k = 0;
    o.steps.forEach((s, i) => { if (v >= s.at - 1e-6) k = i; });
    return k;
  };

  let ui = null;
  if (o.controls) {
    ui = document.createElement('div');
    ui.className = 'fig-controls';
    ui.setAttribute('role', 'group');
    ui.setAttribute('aria-label', o.label + ' playback');
    const play = document.createElement('button');
    play.type = 'button'; play.className = 'fig-play'; play.setAttribute('aria-pressed', 'false');
    play.onclick = () => { userTouched = true; fig.toggle(); };
    ui.append(play);
    let scrub = null;
    if (o.controls !== 'play') {
      scrub = document.createElement('input');
      Object.assign(scrub, { type: 'range', min: 0, max: 1000, step: 1, className: 'fig-scrub' });
      scrub.setAttribute('aria-label', o.label + ' progress');
      scrub.oninput = () => { userTouched = true; fig.pause(); fig.seek(scrub.value / 1000); };
      ui.append(scrub);
    }
    let chips = [];
    if (o.steps) {
      const box = document.createElement('div');
      box.className = 'fig-steps';
      chips = o.steps.map((s, i) => {
        const b = document.createElement('button');
        b.type = 'button'; b.textContent = s.label; b.setAttribute('aria-pressed', 'false');
        b.onclick = () => { userTouched = true; fig.pause(); fig.seek(s.at + 1e-4); };
        box.append(b);
        return b;
      });
      ui.append(box);
    }
    const status = document.createElement('span');
    status.className = 'fig-status';
    ui.append(status);
    el.after(ui);
    ui.sync = () => {
      play.textContent = playing ? '❚❚ Pause' : (t >= 1 && !o.loop ? '↺ Replay' : '▶ Play');
      play.setAttribute('aria-pressed', String(playing));
      if (scrub && document.activeElement !== scrub) scrub.value = String(Math.round(t * 1000));
      const k = stepAt(t);
      chips.forEach((c, i) => c.setAttribute('aria-pressed', String(i === k)));
      status.textContent = o.statusText ? o.statusText(t, k) : (o.steps ? `${k + 1} / ${o.steps.length}` : '');
    };
  }
  fig.controls = ui;

  const active = () => visible && !document.hidden && !destroyed;
  const schedule = () => { if (!handle && active()) { last = performance.now(); handle = requestAnimationFrame(tick); el.dataset.running = 'true'; } };
  function tick(now) {
    handle = 0;
    if (!active()) { el.dataset.running = 'false'; return; }
    const dt = Math.max(0, Math.min((now - last) / 1000, 0.1));
    last = now;
    if (playing && o.drive === 'time') {
      t += dt / o.duration;
      if (t >= 1) { if (o.loop) t %= 1; else { t = 1; playing = false; el.dataset.playing = 'false'; } }
    }
    if (o.drive === 'scroll' && !userTouched) t = scrollProgress(el);
    const state = { t, dt, now, step: stepAt(t), playing };
    for (const fn of frameFns) fn(state);
    dirty = false;
    frames++;
    el.dataset.frames = String(frames);
    el.dataset.t = t.toFixed(3);
    ui?.sync();

    if (handle) return;
    if (playing || o.idle || dirty || (o.drive === 'scroll' && !userTouched)) handle = requestAnimationFrame(tick);
    else el.dataset.running = 'false';
  }

  fig.onFrame = fn => { frameFns.push(fn); fig.invalidate(); return fig; };
  fig.invalidate = () => { dirty = true; schedule(); };
  fig.play = () => { if (t >= 1 && !o.loop) t = 0; playing = true; el.dataset.playing = 'true'; schedule(); ui?.sync(); };
  fig.pause = () => { playing = false; el.dataset.playing = 'false'; ui?.sync(); fig.invalidate(); };
  fig.toggle = () => (playing ? fig.pause() : fig.play());
  fig.seek = v => { t = clamp(v); fig.invalidate(); };
  fig.ready = () => { el.dataset.state = o.stage === 'new' ? 'live' : 'enhanced'; fig.invalidate(); };
  fig.fail = err => {
    console.warn(`[figure ${el.dataset.figure}] falling back to poster:`, err);
    fig.destroy();
    el.dataset.state = 'poster';
  };

  const ro = new ResizeObserver(entries => {
    const r = entries[0].contentRect;
    if (!r.width) return;
    for (const fn of resizeFns) fn({ width: r.width, height: r.height });
    fig.invalidate();
  });
  ro.observe(live);
  fig.onResize = fn => { resizeFns.push(fn); const r = live.getBoundingClientRect(); if (r.width) fn({ width: r.width, height: r.height }); return fig; };

  let autoplayed = false;
  const io = new IntersectionObserver(entries => {
    visible = entries.some(e => e.isIntersecting);
    el.dataset.visible = String(visible);
    if (visible) {
      if (o.autoplay && !reduced && !autoplayed && o.drive === 'time') { autoplayed = true; fig.play(); }
      schedule();
    }
  }, { threshold: 0.05 });
  io.observe(el);
  const onVis = () => { if (!document.hidden) schedule(); };
  document.addEventListener('visibilitychange', onVis);
  const onScroll = () => { if (o.drive === 'scroll' && !userTouched) schedule(); };
  if (o.drive === 'scroll') addEventListener('scroll', onScroll, { passive: true });

  fig.destroy = () => {
    destroyed = true; cancelAnimationFrame(handle); io.disconnect(); ro.disconnect();
    document.removeEventListener('visibilitychange', onVis); removeEventListener('scroll', onScroll);
    ui?.remove(); if (o.stage === 'new') live.remove();
    fig.stage?.dispose();
  };

  if (reduced) t = o.posterT;
  el.figure = fig;
  ui?.sync();
  return fig;
}

export function scrollProgress(el) {
  const r = el.getBoundingClientRect(), vh = innerHeight;
  return clamp((vh - r.top) / (vh + r.height));
}

export function createStage(fig, options = {}) {
  const o = { camera: 'perspective', fov: 30, aspect: 16 / 9, maxPixelRatio: 2, background: null, antialias: true, ...options };
  const renderer = new THREE.WebGLRenderer({ antialias: o.antialias, alpha: o.background == null, powerPreference: 'low-power', preserveDrawingBuffer: false });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  if (o.background == null) renderer.setClearColor(0x000000, 0); else renderer.setClearColor(color(o.background), 1);
  const canvas = renderer.domElement;
  canvas.setAttribute('aria-hidden', 'true');
  fig.live.prepend(canvas);
  const scene = new THREE.Scene();
  const camera = o.camera === 'orthographic' ? new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 1000) : new THREE.PerspectiveCamera(o.fov, 1, 0.1, 1000);
  const labels = createLabels(fig.live);
  const tracked = new Set();
  const size = { width: 1, height: 1, pixelRatio: 1 };
  const resizeFns = [];
  const aspectFor = w => typeof o.aspect === 'number' ? o.aspect : (w <= (o.aspect.breakpoint ?? 640) ? o.aspect.narrow : o.aspect.wide);
  const applyAspect = () => { fig.live.style.aspectRatio = String(aspectFor(fig.live.clientWidth || 800)); };
  applyAspect();

  const stage = {
    renderer, scene, camera, canvas, labels, size, options: o,
    track(m) { tracked.add(m); setResolution(m); return m; },
    onResize(fn) { resizeFns.push(fn); fn(size); return stage; },
    render() { renderer.render(scene, camera); labels.update(camera, size); },
    dispose() { renderer.dispose(); renderer.forceContextLoss?.(); canvas.remove(); labels.layer.remove(); },
  };
  function setResolution(m) {
    if (m.isLineMaterial) m.resolution.set(size.width, size.height);
    if (m.uniforms?.resolution) m.uniforms.resolution.value.set(size.width, size.height);
  }
  fig.onResize(({ width }) => {
    applyAspect();
    const height = fig.live.clientHeight || width / aspectFor(width);
    Object.assign(size, { width, height, pixelRatio: Math.min(devicePixelRatio || 1, o.maxPixelRatio) });
    renderer.setPixelRatio(size.pixelRatio);
    renderer.setSize(width, height, false);
    if (camera.isPerspectiveCamera) camera.aspect = width / height;
    else { const h = camera.userData.frustum ?? 10; camera.left = -h * width / height / 2; camera.right = -camera.left; camera.top = h / 2; camera.bottom = -h / 2; }
    camera.updateProjectionMatrix();
    tracked.forEach(setResolution);
    resizeFns.forEach(fn => fn(size));
  });
  fig.stage = stage;
  return stage;
}

export function orbit(camera, { target = [0, 0, 0], azimuth = 0, elevation = 25, distance = 10 } = {}) {
  const a = THREE.MathUtils.degToRad(azimuth), e = THREE.MathUtils.degToRad(elevation);
  const tg = new THREE.Vector3(...target);
  camera.position.set(tg.x + distance * Math.cos(e) * Math.sin(a), tg.y + distance * Math.sin(e), tg.z + distance * Math.cos(e) * Math.cos(a));
  camera.lookAt(tg);
  camera.userData.target = tg;
  return camera;
}

export function fitDistance(camera, hw, hh, padding = 1.08) {
  const vf = THREE.MathUtils.degToRad(camera.fov) / 2;
  const hf = Math.atan(Math.tan(vf) * camera.aspect);
  return padding * Math.max(hh / Math.tan(vf), hw / Math.tan(hf));
}

export function setFrustum(camera, height) { camera.userData.frustum = height; }

const FILL_VS = `
varying vec3 vN;
#include <clipping_planes_pars_vertex>
void main(){
  vN = normalize(normalMatrix * normal);
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <clipping_planes_vertex>
}`;
const FILL_FS = `
uniform vec3 color; uniform float opacity; uniform float lighten; uniform float darken;
varying vec3 vN;
#include <clipping_planes_pars_fragment>
void main(){
  #include <clipping_planes_fragment>
  vec3 n = normalize(gl_FrontFacing ? vN : -vN);
  float top = smoothstep(0.50, 0.58, n.y);
  float right = smoothstep(-0.06, 0.06, n.x);
  vec3 c = mix(color, color * darken, right);
  c = mix(c, mix(color, vec3(1.0), lighten), top);
  gl_FragColor = vec4(c, opacity);
  #include <colorspace_fragment>
}`;

export function flatMaterial(col = 'lavender', { opacity = 1, lighten = 0.45, darken = 0.88, side = THREE.DoubleSide } = {}) {
  return new THREE.ShaderMaterial({
    uniforms: { color: { value: color(col) }, opacity: { value: opacity }, lighten: { value: lighten }, darken: { value: darken } },
    vertexShader: FILL_VS, fragmentShader: FILL_FS, side, transparent: opacity < 1, depthWrite: opacity >= 1,
    polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1, clipping: true,
  });
}

const HULL_VS = `
uniform float thickness; uniform vec2 resolution;
#include <clipping_planes_pars_vertex>
void main(){
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  vec4 clip = projectionMatrix * mvPosition;
  vec3 nv = normalize(normalMatrix * normal);
  vec2 dir = (projectionMatrix * vec4(nv, 0.0)).xy;
  float l = length(dir);
  dir = l > 1e-5 ? dir / l : vec2(0.0);
  clip.xy += dir * thickness * clip.w * 2.0 / resolution;
  gl_Position = clip;
  #include <clipping_planes_vertex>
}`;
const HULL_FS = `
uniform vec3 color; uniform float opacity;
#include <clipping_planes_pars_fragment>
void main(){
  #include <clipping_planes_fragment>
  gl_FragColor = vec4(color, opacity);
  #include <colorspace_fragment>
}`;

export function outlineMaterial(stage, { thickness = 1.5, col = 'figInk', opacity = 1 } = {}) {
  return stage.track(new THREE.ShaderMaterial({
    uniforms: { thickness: { value: thickness }, resolution: { value: new THREE.Vector2(1, 1) }, color: { value: color(col) }, opacity: { value: opacity } },
    vertexShader: HULL_VS, fragmentShader: HULL_FS, side: THREE.BackSide, transparent: opacity < 1, clipping: true,
  }));
}

export function lineMaterial(stage, { width = 1.3, col = 'figInk', dashed = false, dashSize = 0.6, gapSize = 0.45, opacity = 1 } = {}) {
  const m = new LineMaterial({ color: color(col).getHex(), linewidth: width, dashed, dashSize, gapSize, transparent: opacity < 1, opacity, worldUnits: false });

  m.color = color(col);
  return stage.track(m);
}

function smoothNormals(geometry) {
  const g = geometry.clone();
  for (const k of Object.keys(g.attributes)) if (k !== 'position') g.deleteAttribute(k);
  const merged = mergeVertices(g, 1e-4);
  merged.computeVertexNormals();
  return merged;
}

export function edgeLines(stage, geometry, { angle = 35, ...lineOpts } = {}) {
  const edges = new THREE.EdgesGeometry(geometry, angle);
  const g = new LineSegmentsGeometry().setPositions(edges.attributes.position.array);
  edges.dispose();
  const line = new LineSegments2(g, lineMaterial(stage, lineOpts));
  if (lineOpts.dashed) line.computeLineDistances();
  return line;
}

export function inked(stage, geometry, { color: col = 'lavender', outline = 1.6, edges = 1.2, edgeAngle = 35, dashed = false, opacity = 1, lighten, darken, lineColor = 'figInk' } = {}) {
  const group = new THREE.Group();
  const parts = {};
  parts.fill = new THREE.Mesh(geometry, flatMaterial(col, { opacity: dashed ? Math.min(opacity, 0.35) : opacity, lighten, darken }));
  group.add(parts.fill);
  if (outline && !dashed) {
    parts.outline = new THREE.Mesh(smoothNormals(geometry), outlineMaterial(stage, { thickness: outline, col: lineColor }));
    parts.outline.renderOrder = -1;
    group.add(parts.outline);
  }
  if (edges) {
    parts.edges = edgeLines(stage, geometry, { angle: edgeAngle, width: dashed ? Math.max(edges, 1.3) : edges, dashed, col: dashed ? 'peach-deep' : lineColor });
    group.add(parts.edges);
  }
  group.userData.parts = parts;
  group.userData.baseOpacity = opacity;
  return group;
}

export function setOpacity(obj, a) {
  obj.visible = a > 0.003;
  obj.traverse(o => {
    const mats = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
    for (const m of mats) {
      m.userData.base ??= m.uniforms?.opacity ? m.uniforms.opacity.value : m.opacity;
      const v = m.userData.base * a;
      if (m.uniforms?.opacity) m.uniforms.opacity.value = v; else m.opacity = v;
      const tr = v < 0.999;
      if (m.transparent !== tr) { m.transparent = tr; m.needsUpdate = true; }
      m.depthWrite = !tr || m.isLineMaterial;
    }
  });
}

export const shapes = {

  gripperBody(w = 6, h = 3, d = 2.4, { neck = 0.42, shoulder = 0.55 } = {}) {
    const s = new THREE.Shape(), a = w / 2, n = a * neck, y0 = -h / 2, y1 = h / 2, ys = y1 - h * shoulder;
    s.moveTo(-a, y0); s.lineTo(a, y0); s.lineTo(a, ys); s.lineTo(n, y1); s.lineTo(-n, y1); s.lineTo(-a, ys); s.closePath();
    const g = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false }); g.translate(0, 0, -d / 2); return g;
  },

  finger(t = 0.8, len = 4, d = 1.6, tip = 0.8) {
    const s = new THREE.Shape(), a = d / 2, b = a * tip, y0 = -len / 2, y1 = len / 2, yk = y0 + Math.min(len * 0.12, a * (1 - tip) * 1.5);
    s.moveTo(-a, y1); s.lineTo(a, y1); s.lineTo(a, yk); s.lineTo(b, y0); s.lineTo(-b, y0); s.lineTo(-a, yk); s.closePath();
    const g = new THREE.ExtrudeGeometry(s, { depth: t, bevelEnabled: false }); g.translate(0, 0, -t / 2); g.rotateY(Math.PI / 2); return g;
  },

  box(w = 1, h = 1, d = 1) { const g = new THREE.BoxGeometry(w, h, d); g.translate(0, h / 2, 0); return g; },

  lathe(profile, segments = 48) {
    const pts = [new THREE.Vector2(0, profile[0][1]), ...profile.map(([r, y]) => new THREE.Vector2(r, y)), new THREE.Vector2(0, profile[profile.length - 1][1])];
    return new THREE.LatheGeometry(pts, segments);
  },

  axial({ rBottom = 1, rTop = 1, h = 2, segments = 48 } = {}) { const g = new THREE.CylinderGeometry(rTop, rBottom, h, segments, 1); g.translate(0, h / 2, 0); return g; },

  ellipsoid({ rx = 1, ry = 1, rz = 1, segments = 40 } = {}) { const g = new THREE.SphereGeometry(1, segments, Math.round(segments * 0.7)); g.scale(rx, ry, rz); g.translate(0, ry, 0); return g; },

  cup({ rBottom = 3.4, rTop = 4, h = 9, wall = 0.45, floor = 0.7, segments = 56 } = {}) {
    const ri = r => r - wall;
    const pts = [[0, 0], [rBottom, 0], [rTop, h], [ri(rTop), h], [ri(rBottom) + 0.05, floor], [0, floor]].map(([r, y]) => new THREE.Vector2(r, y));
    return new THREE.LatheGeometry(pts, segments);
  },

  handle({ radius = 2.4, tube = 0.45, arc = Math.PI * 1.15 } = {}) {
    const g = new THREE.TorusGeometry(radius, tube, 12, 40, arc);
    g.rotateZ(-arc / 2);
    return g;
  },

  bottle({ r = 3.2, h = 13, neck = 1.2, neckH = 5, shoulder = 3 } = {}) {
    const prof = [[r, 0], [r, h - shoulder]];
    for (let i = 1; i <= 6; i++) { const a = i / 6; prof.push([lerp(r, neck, ease(a)), h - shoulder + shoulder * Math.sin(a * Math.PI / 2)]); }
    prof.push([neck, h + neckH], [neck * 1.12, h + neckH], [neck * 1.12, h + neckH + 0.6]);
    return shapes.lathe(prof, 48);
  },
};

export function gridLines(stage, { w = 40, d = 30, step = 5, col = 'grid', width = 1, y = 0.01 } = {}) {
  const pos = [];
  for (let x = -w / 2; x <= w / 2 + 1e-6; x += step) pos.push(x, y, -d / 2, x, y, d / 2);
  for (let z = -d / 2; z <= d / 2 + 1e-6; z += step) pos.push(-w / 2, y, z, w / 2, y, z);
  const g = new LineSegmentsGeometry().setPositions(pos);
  return new LineSegments2(g, lineMaterial(stage, { width, col }));
}

export function triad(stage, s = 3, width = 2) {
  const grp = new THREE.Group();
  [[[s, 0, 0], 'peach-deep'], [[0, s, 0], 'fig-green'], [[0, 0, s], 'blue-deep']].forEach(([v, c]) => {
    const g = new LineSegmentsGeometry().setPositions([0, 0, 0, ...v]);
    grp.add(new LineSegments2(g, lineMaterial(stage, { width, col: c })));
  });
  return grp;
}

export function link(stage, a, b, radius, opts = {}) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b);
  const len = A.distanceTo(B);
  const geo = new THREE.CapsuleGeometry(radius, len, 6, 20);
  const obj = inked(stage, geo, opts);
  obj.position.copy(A).add(B).multiplyScalar(0.5);
  obj.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize());
  return obj;
}

export function createLabels(container) {
  const layer = document.createElement('div');
  layer.className = 'fig-labels';
  layer.setAttribute('aria-hidden', 'true');
  container.append(layer);
  const items = [];
  const v = new THREE.Vector3();
  return {
    layer, items,
    add({ html = '', anchor = [0, 0, 0], offset = [0, -8], className = '', align = 'center' } = {}) {
      const el = document.createElement('div');
      el.className = 'fig-label ' + className;
      el.innerHTML = html;
      layer.append(el);
      const item = { el, anchor, offset, align, visible: true, opacity: 1, set html(h) { el.innerHTML = h; } };
      items.push(item);
      return item;
    },
    update(camera, size) {
      for (const it of items) {
        if (it.anchor?.isObject3D) it.anchor.getWorldPosition(v); else if (Array.isArray(it.anchor)) v.set(...it.anchor); else v.copy(it.anchor);
        v.project(camera);
        const x = (v.x + 1) / 2 * size.width + it.offset[0], y = (1 - v.y) / 2 * size.height + it.offset[1];
        const show = it.visible && it.opacity > 0.01 && v.z < 1 && (!it.clip || it.clip(x, y));
        it.el.style.display = show ? '' : 'none';
        if (!show) continue;
        const ax = it.align === 'left' ? '0' : it.align === 'right' ? '-100%' : '-50%';
        it.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(${ax}, -100%)`;
        it.el.style.opacity = String(it.opacity);
      }
    },
  };
}

export function along(pathEl) {
  const L = pathEl.getTotalLength();
  return u => pathEl.getPointAtLength(((u % 1) + 1) % 1 * L);
}

export function svgEl(tag, attrs = {}, parent) {
  const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  parent?.append(e);
  return e;
}
