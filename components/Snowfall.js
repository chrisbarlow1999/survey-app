'use client';

import { useEffect, useRef, useState } from 'react';

// Seasonal snow over every page, 1 December to 6 January (Twelfth Night), so
// it switches itself on and off each year with nothing to remember.
//
// One canvas, fixed over the page and ignoring the mouse, so nothing
// underneath is ever blocked. It pauses when the tab is hidden, never shows on
// paper, stays off for anyone whose device asks for reduced motion, and each
// person can turn it off with the button (remembered on that browser).
const STORAGE_KEY = 'snowfall-off';

function inSeason(d = new Date()) {
  const m = d.getMonth(); // 0 = January
  const day = d.getDate();
  return m === 11 || (m === 0 && day <= 6);
}

function readOff() {
  try { return localStorage.getItem(STORAGE_KEY) === '1'; } catch { return false; }
}

export function Snowfall() {
  const canvasRef = useRef(null);
  const [season, setSeason] = useState(false);
  const [off, setOff] = useState(true);

  // Decided after mount: the server doesn't know the visitor's date or choice.
  useEffect(() => {
    setSeason(inSeason());
    setOff(readOff());
  }, []);

  const running = season && !off;

  useEffect(() => {
    if (!running) return undefined;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (reduce?.matches) return undefined;

    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    let w = 0;
    let h = 0;
    let flakes = [];
    let frame = 0;
    let last = performance.now();

    function makeFlake(anywhere) {
      const r = 1 + Math.random() * 2.6;
      return {
        x: Math.random() * w,
        y: anywhere ? Math.random() * h : -10,
        r,
        speed: 18 + r * 14 + Math.random() * 10, // px per second; big ones fall faster
        drift: (Math.random() - 0.5) * 16,
        sway: Math.random() * Math.PI * 2,
        swaySpeed: 0.6 + Math.random() * 0.9,
        alpha: 0.55 + Math.random() * 0.4,
      };
    }

    function resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = window.innerWidth;
      h = window.innerHeight;
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      // Roughly one flake per 9,000 px², capped, so a phone gets a light
      // flurry and a big monitor doesn't get thousands.
      const target = Math.min(140, Math.round((w * h) / 9000));
      while (flakes.length < target) flakes.push(makeFlake(true));
      flakes.length = target;
    }

    function tick(now) {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      ctx.clearRect(0, 0, w, h);
      // Light on light would vanish, so each flake gets a faint blue edge.
      ctx.strokeStyle = 'rgba(120, 150, 200, 0.35)';
      ctx.lineWidth = 0.6;
      for (const f of flakes) {
        f.sway += f.swaySpeed * dt;
        f.y += f.speed * dt;
        f.x += (f.drift + Math.sin(f.sway) * 12) * dt;
        if (f.y - f.r > h) Object.assign(f, makeFlake(false));
        if (f.x < -10) f.x = w + 10;
        if (f.x > w + 10) f.x = -10;
        ctx.globalAlpha = f.alpha;
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      frame = requestAnimationFrame(tick);
    }

    function onVisibility() {
      cancelAnimationFrame(frame);
      if (!document.hidden) {
        last = performance.now();
        frame = requestAnimationFrame(tick);
      }
    }

    resize();
    frame = requestAnimationFrame(tick);
    window.addEventListener('resize', resize);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [running]);

  if (!season) return null;

  function toggle() {
    const next = !off;
    setOff(next);
    try { localStorage.setItem(STORAGE_KEY, next ? '1' : '0'); } catch { /* private mode: just this visit */ }
  }

  return (
    <>
      {running && <canvas ref={canvasRef} className="snowfall no-print" aria-hidden="true" />}
      <button type="button" className="snowfall-toggle no-print" onClick={toggle} aria-pressed={!off} title={off ? 'Turn the snow on' : 'Turn the snow off'}>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 2v20M3.3 7l17.4 10M3.3 17l17.4-10M9 4l3 2 3-2M9 20l3-2 3 2M4 10.5l1-3.5-3.5-1M20 10.5l-1-3.5 3.5-1M4 13.5l1 3.5-3.5 1M20 13.5l-1 3.5 3.5 1" />
        </svg>
        <span>{off ? 'Snow off' : 'Snow on'}</span>
      </button>
    </>
  );
}
