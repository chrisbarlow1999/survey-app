// The moving part of a seasonal theme: things falling, rising, drifting or
// flying over the page, and fireworks. One canvas, fixed over everything and
// ignoring the mouse (.snowfall in globals.css).
//
// startParticles(canvas, theme) runs it and returns a stop function. It pauses
// while the tab is hidden and follows light/dark mode as it changes.

const TAU = Math.PI * 2;
const rand = (lo, hi) => lo + Math.random() * (hi - lo);

// dir:     down, up, side (crosses the screen), or drift (wanders)
// size:    px; speed: px per second; sway: side-to-side px per second
// spin:    rotation speed; wobble: rock gently instead of spinning
// colours / dark: fills in light and dark mode; edge: outline for light mode,
//          where pale shapes would otherwise vanish on the light background
const SPECS = {
  snow: { dir: 'down', size: [1, 3.6], speed: [22, 62], sway: 12, alpha: [0.6, 1], colours: ['#8fb3e8'], dark: ['#ffffff'], edge: 'rgba(44, 95, 246, 0.55)', darkEdge: 'rgba(160, 190, 235, 0.35)' },
  petal: { dir: 'down', size: [3, 6], speed: [20, 45], sway: 26, spin: 1.6, alpha: [0.6, 0.9], colours: ['#f48fb1', '#f6a5c0', '#f9c6d6', '#f3b3c8'], edge: 'rgba(196, 80, 120, 0.4)' },
  leaf: { dir: 'down', size: [6, 11], speed: [24, 50], sway: 34, spin: 1.4, alpha: [0.6, 0.9], colours: ['#d9822b', '#c2410c', '#e5a823', '#9a5b24', '#b91c1c'] },
  heart: { dir: 'up', size: [5, 10], speed: [14, 30], sway: 18, wobble: true, alpha: [0.45, 0.8], colours: ['#e5484d', '#f06292', '#f48fb1', '#d81b60'] },
  shamrock: { dir: 'down', size: [5, 9], speed: [18, 38], sway: 20, spin: 1, alpha: [0.55, 0.85], colours: ['#2fa36b', '#1f8a4c', '#4cc47f'] },
  confetti: { dir: 'down', size: [3, 6], speed: [30, 70], sway: 30, spin: 4, alpha: [0.7, 0.95], colours: ['#f5b82e', '#e5484d', '#3b82f6', '#2fa36b', '#a855f7', '#ec4899'] },
  firefly: { dir: 'drift', size: [1.5, 2.8], speed: [6, 16], sway: 20, alpha: [0.5, 0.95], colours: ['#d4a017'], dark: ['#ffe58a'], glow: true },
  ember: { dir: 'up', size: [1, 2.6], speed: [20, 45], sway: 16, alpha: [0.55, 0.95], colours: ['#ff7a1a', '#ffb13b', '#ff4d1a'], glow: true, flicker: true },
  bat: { dir: 'side', size: [9, 15], speed: [40, 80], sway: 20, alpha: [0.45, 0.7], colours: ['#3b2a4d'], dark: ['#b9a6e0'] },
  poppy: { dir: 'down', size: [4, 7], speed: [16, 32], sway: 22, spin: 1.2, alpha: [0.55, 0.85], colours: ['#c8102e', '#b30d27', '#d92b3a'] },
};

const FIREWORK_COLOURS = ['#f5b82e', '#e5484d', '#3b82f6', '#2fa36b', '#a855f7', '#ff7a1a', '#ec4899'];

function isDark() {
  const set = document.documentElement.dataset.theme;
  return set ? set === 'dark' : Boolean(window.matchMedia?.('(prefers-color-scheme: dark)').matches);
}

function spawn(spec, type, w, h, anywhere) {
  const p = {
    type,
    spec,
    size: rand(...spec.size),
    speed: rand(...spec.speed),
    sway: rand(0, TAU),
    swaySpeed: rand(0.5, 1.4),
    rot: rand(0, TAU),
    vr: (Math.random() - 0.5) * 2 * (spec.spin || 0),
    alpha: rand(...spec.alpha),
    ci: Math.floor(Math.random() * 100),
    drift: (Math.random() - 0.5) * 16,
    phase: rand(0, TAU),
    dirX: Math.random() < 0.5 ? 1 : -1,
  };
  if (spec.dir === 'down') {
    p.x = rand(0, w);
    p.y = anywhere ? rand(0, h) : -20;
  } else if (spec.dir === 'up') {
    p.x = rand(0, w);
    p.y = anywhere ? rand(0, h) : h + 20;
  } else if (spec.dir === 'side') {
    p.x = anywhere ? rand(0, w) : p.dirX > 0 ? -40 : w + 40;
    p.y = rand(h * 0.06, h * 0.45);
  } else {
    p.x = rand(0, w);
    p.y = rand(h * 0.2, h);
  }
  return p;
}

function move(p, dt, w, h) {
  const s = p.spec;
  p.sway += p.swaySpeed * dt;
  p.rot += p.vr * dt;
  p.phase += dt * 3;
  if (s.dir === 'down' || s.dir === 'up') {
    p.y += (s.dir === 'down' ? 1 : -1) * p.speed * dt;
    p.x += (p.drift + Math.sin(p.sway) * s.sway) * dt;
    if (p.x < -20) p.x = w + 20;
    if (p.x > w + 20) p.x = -20;
    return s.dir === 'down' ? p.y - 20 > h : p.y < -20;
  }
  if (s.dir === 'side') {
    p.x += p.dirX * p.speed * dt;
    p.y += Math.sin(p.sway) * s.sway * dt;
    return p.x < -60 || p.x > w + 60;
  }
  // drift: wander slowly, turning a little at a time, wrapping at the edges
  p.rot += (Math.random() - 0.5) * dt * 2;
  p.x += Math.cos(p.rot) * p.speed * dt;
  p.y += Math.sin(p.rot) * p.speed * dt;
  if (p.x < -10) p.x = w + 10;
  if (p.x > w + 10) p.x = -10;
  if (p.y < -10) p.y = h + 10;
  if (p.y > h + 10) p.y = -10;
  return false;
}

function draw(ctx, p, dark) {
  const s = p.spec;
  const list = dark && s.dark ? s.dark : s.colours;
  const colour = list[p.ci % list.length];
  const size = p.size;
  let alpha = p.alpha;
  if (s.glow && s.dir === 'drift') alpha *= 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(p.phase * 0.8));
  if (s.flicker) alpha *= 0.7 + 0.3 * Math.sin(p.phase * 4);

  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(s.wobble ? Math.sin(p.sway) * 0.35 : s.dir === 'side' || s.dir === 'drift' ? 0 : p.rot);
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
  ctx.fillStyle = colour;
  if (s.glow) {
    ctx.shadowBlur = 8;
    ctx.shadowColor = colour;
  }
  ctx.beginPath();
  switch (p.type) {
    case 'petal':
      ctx.ellipse(0, 0, size, size * 0.55, 0, 0, TAU);
      break;
    case 'poppy':
      ctx.ellipse(0, 0, size, size * 0.75, 0, 0, TAU);
      break;
    case 'leaf':
      ctx.moveTo(-size, 0);
      ctx.quadraticCurveTo(0, -size * 0.6, size, 0);
      ctx.quadraticCurveTo(0, size * 0.6, -size, 0);
      break;
    case 'heart':
      ctx.moveTo(0, size * 0.6);
      ctx.bezierCurveTo(-size * 1.1, -size * 0.1, -size * 0.5, -size * 0.9, 0, -size * 0.35);
      ctx.bezierCurveTo(size * 0.5, -size * 0.9, size * 1.1, -size * 0.1, 0, size * 0.6);
      break;
    case 'shamrock':
      for (const a of [-Math.PI / 2, Math.PI / 6, (5 * Math.PI) / 6]) {
        ctx.moveTo(Math.cos(a) * size * 0.42 + size * 0.38, Math.sin(a) * size * 0.42);
        ctx.arc(Math.cos(a) * size * 0.42, Math.sin(a) * size * 0.42, size * 0.38, 0, TAU);
      }
      break;
    case 'confetti':
      ctx.scale(1, Math.cos(p.phase) || 0.05);
      ctx.rect(-size / 2, -size / 4, size, size / 2);
      break;
    case 'bat': {
      const flap = Math.sin(p.phase * 3);
      ctx.ellipse(0, 0, size * 0.16, size * 0.26, 0, 0, TAU);
      for (const side of [-1, 1]) {
        ctx.moveTo(0, -size * 0.05);
        ctx.quadraticCurveTo(side * size * 0.5, -size * 0.55 * flap - size * 0.1, side * size, -size * 0.2 * flap);
        ctx.quadraticCurveTo(side * size * 0.6, size * 0.12, 0, size * 0.12);
      }
      break;
    }
    default:
      ctx.arc(0, 0, size, 0, TAU);
  }
  ctx.fill();
  if (p.type === 'shamrock') {
    ctx.strokeStyle = colour;
    ctx.lineWidth = Math.max(1, size * 0.14);
    ctx.beginPath();
    ctx.moveTo(0, size * 0.1);
    ctx.lineTo(size * 0.15, size * 0.95);
    ctx.stroke();
  }
  const edge = dark ? s.darkEdge : s.edge;
  if (edge) {
    ctx.shadowBlur = 0;
    ctx.strokeStyle = edge;
    ctx.lineWidth = 0.8;
    ctx.stroke();
  }
  ctx.restore();
}

export function startParticles(canvas, theme) {
  const ctx = canvas.getContext('2d');
  let w = 0;
  let h = 0;
  let parts = [];
  let sparks = [];
  let nextBurst = 1.2;
  let frame = 0;
  let last = performance.now();
  let dark = isDark();

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = window.innerWidth;
    h = window.innerHeight;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // Roughly one particle per 9,000 px² at full density, capped, so a phone
    // gets a light scattering and a big monitor doesn't get thousands.
    const full = Math.min(140, Math.round((w * h) / 9000));
    const next = [];
    for (const group of theme.particles || []) {
      const spec = SPECS[group.type];
      if (!spec) continue;
      const target = group.count ?? Math.max(1, Math.round(full * (group.density ?? 1)));
      const existing = parts.filter((p) => p.type === group.type).slice(0, target);
      while (existing.length < target) existing.push(spawn(spec, group.type, w, h, true));
      next.push(...existing);
    }
    parts = next;
  }

  function burst() {
    const cx = rand(w * 0.15, w * 0.9);
    const cy = rand(h * 0.08, h * 0.42);
    const colour = FIREWORK_COLOURS[Math.floor(Math.random() * FIREWORK_COLOURS.length)];
    const n = 34;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + rand(-0.08, 0.08);
      const sp = rand(60, 140);
      sparks.push({ x: cx, y: cy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 1, decay: rand(0.5, 0.75), colour });
    }
  }

  function tick(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    ctx.clearRect(0, 0, w, h);

    for (const p of parts) {
      if (move(p, dt, w, h)) Object.assign(p, spawn(p.spec, p.type, w, h, false));
      draw(ctx, p, dark);
    }

    if (theme.fireworks) {
      nextBurst -= dt;
      if (nextBurst <= 0) {
        burst();
        nextBurst = rand(1.4, 3.6);
      }
      ctx.save();
      for (const s of sparks) {
        s.vy += 55 * dt;
        s.vx *= 1 - 0.9 * dt;
        s.vy *= 1 - 0.9 * dt;
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.life -= s.decay * dt;
        if (s.life <= 0) continue;
        ctx.globalAlpha = s.life * 0.85;
        ctx.fillStyle = s.colour;
        ctx.beginPath();
        ctx.arc(s.x, s.y, 1.7, 0, TAU);
        ctx.fill();
      }
      ctx.restore();
      sparks = sparks.filter((s) => s.life > 0);
    }

    frame = requestAnimationFrame(tick);
  }

  function onVisibility() {
    cancelAnimationFrame(frame);
    if (!document.hidden) {
      last = performance.now();
      frame = requestAnimationFrame(tick);
    }
  }

  const readTheme = () => { dark = isDark(); };
  const themeWatch = new MutationObserver(readTheme);
  themeWatch.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  const schemeQuery = window.matchMedia?.('(prefers-color-scheme: dark)');
  schemeQuery?.addEventListener?.('change', readTheme);

  resize();
  frame = requestAnimationFrame(tick);
  window.addEventListener('resize', resize);
  document.addEventListener('visibilitychange', onVisibility);

  return () => {
    cancelAnimationFrame(frame);
    themeWatch.disconnect();
    schemeQuery?.removeEventListener?.('change', readTheme);
    window.removeEventListener('resize', resize);
    document.removeEventListener('visibilitychange', onVisibility);
    ctx.clearRect(0, 0, w, h);
  };
}
