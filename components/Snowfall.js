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

// A faint winter scene in the bottom corner, behind every box: a snowbank
// along the bottom and a few pine trees with a star on the tallest. Drawn in
// the theme's own colours at low strength (.festive-backdrop in globals.css),
// so it shows in the gaps between panels without competing with them.
function Tree({ x, base, height, star }) {
  const w = height * 0.62;
  const tiers = [0, 0.3, 0.56];
  return (
    <g>
      <rect x={x - height * 0.045} y={base - height * 0.12} width={height * 0.09} height={height * 0.14} className="fb-trunk" />
      {tiers.map((t, i) => {
        const top = base - height + t * height;
        const bottom = base - height * 0.1 - (2 - i) * height * 0.16 + (i === 2 ? 0 : 0);
        const half = (w / 2) * (0.62 + i * 0.19);
        return (
          <g key={i}>
            <path d={`M${x} ${top} L${x + half} ${bottom} L${x - half} ${bottom} Z`} className="fb-tree" />
            {/* Snow resting on each tier's lower edge. */}
            <path d={`M${x - half} ${bottom} Q${x - half / 2} ${bottom - 5} ${x} ${bottom - 2} Q${x + half / 2} ${bottom - 6} ${x + half} ${bottom} Z`} className="fb-snow" />
          </g>
        );
      })}
      {star && (
        <path
          d={`M${x} ${base - height - 13} l3.2 6.6 7.2 1 -5.2 5 1.3 7.2 -6.5 -3.4 -6.5 3.4 1.3 -7.2 -5.2 -5 7.2 -1 z`}
          className="fb-star"
        />
      )}
    </g>
  );
}

function FestiveBackdrop() {
  return (
    <div className="festive-backdrop no-print" aria-hidden="true">
      <svg viewBox="0 0 520 300" preserveAspectRatio="xMaxYMax meet" className="fb-scene">
        <Tree x={300} base={262} height={190} star />
        <Tree x={410} base={270} height={128} />
        <Tree x={208} base={274} height={96} />
        <Tree x={480} base={276} height={78} />
        <path d="M0 300 L0 272 Q120 252 250 262 Q380 272 520 250 L520 300 Z" className="fb-ground" />
      </svg>
    </div>
  );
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

    // White snow disappears on the app's light grey background, so in light
    // mode the flakes are an icy blue with a darker edge; in dark mode they're
    // white. Follows the theme switch and the device setting as they change.
    let palette = null;
    function readTheme() {
      const set = document.documentElement.dataset.theme;
      const dark = set ? set === 'dark' : window.matchMedia?.('(prefers-color-scheme: dark)').matches;
      palette = dark
        ? { fill: '#ffffff', stroke: 'rgba(160, 190, 235, 0.35)', boost: 0 }
        : { fill: '#8fb3e8', stroke: 'rgba(44, 95, 246, 0.55)', boost: 0.15 };
    }
    readTheme();
    const themeWatch = new MutationObserver(readTheme);
    themeWatch.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    const schemeQuery = window.matchMedia?.('(prefers-color-scheme: dark)');
    schemeQuery?.addEventListener?.('change', readTheme);

    function tick(now) {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      ctx.clearRect(0, 0, w, h);
      ctx.strokeStyle = palette.stroke;
      ctx.lineWidth = 0.8;
      ctx.fillStyle = palette.fill;
      for (const f of flakes) {
        f.sway += f.swaySpeed * dt;
        f.y += f.speed * dt;
        f.x += (f.drift + Math.sin(f.sway) * 12) * dt;
        if (f.y - f.r > h) Object.assign(f, makeFlake(false));
        if (f.x < -10) f.x = w + 10;
        if (f.x > w + 10) f.x = -10;
        ctx.globalAlpha = Math.min(1, f.alpha + palette.boost);
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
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
      themeWatch.disconnect();
      schemeQuery?.removeEventListener?.('change', readTheme);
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
      {running && <FestiveBackdrop />}
      {running && <canvas ref={canvasRef} className="snowfall no-print" aria-hidden="true" />}
      <button type="button" className="snowfall-toggle no-print" onClick={toggle} aria-pressed={!off} title={off ? 'Turn the snow and trees on' : 'Turn the snow and trees off'}>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 2v20M3.3 7l17.4 10M3.3 17l17.4-10M9 4l3 2 3-2M9 20l3-2 3 2M4 10.5l1-3.5-3.5-1M20 10.5l-1-3.5 3.5-1M4 13.5l1 3.5-3.5 1M20 13.5l-1 3.5 3.5 1" />
        </svg>
        <span>{off ? 'Festive off' : 'Festive on'}</span>
      </button>
    </>
  );
}
