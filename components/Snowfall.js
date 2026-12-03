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

// A faint winter scene behind every box: a snowbank along the bottom, pine
// trees bottom right, a snowman bottom left, a moon and stars above, and the
// odd shooting star. Drawn in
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

// Fairy lights on a tree: a loop of bulbs draped across each tier, following
// the same geometry as <Tree>. Drawn in a separate layer from the trees so
// they can glow a little brighter than the faded scene (.fb-lights-layer).
const TREE_BULBS = ['#e5484d', '#f5b82e', '#2fa36b', '#3b82f6', '#f5b82e'];

function TreeLights({ x, base, height, seed = 0 }) {
  const w = height * 0.62;
  const tiers = [0, 0.3, 0.56];
  const bulbs = [];
  tiers.forEach((t, i) => {
    const top = base - height + t * height;
    const bottom = base - height * 0.1 - (2 - i) * height * 0.16;
    const half = (w / 2) * (0.62 + i * 0.19);
    // A line across the tier a third of the way up from its lower edge, at
    // the tree's width there, sagging slightly in the middle like a real string.
    const y0 = bottom - (bottom - top) * 0.32;
    const span = half * 0.68 * 0.92;
    const count = Math.max(3, Math.round(span / 7));
    for (let k = 0; k < count; k++) {
      const f = count === 1 ? 0.5 : k / (count - 1);
      bulbs.push({
        cx: x - span + f * span * 2,
        cy: y0 + Math.sin(f * Math.PI) * Math.min(5, height * 0.03),
        colour: TREE_BULBS[(k + i + seed) % TREE_BULBS.length],
        delay: ((k * 0.9 + i * 1.7 + seed * 0.6) % 4).toFixed(2),
      });
    }
  });
  const r = Math.max(1.6, height * 0.014);
  return (
    <g>
      {bulbs.map((b, i) => (
        <circle
          key={i}
          cx={b.cx}
          cy={b.cy}
          r={r}
          className="fb-bulb"
          style={{ fill: b.colour, animationDelay: `${b.delay}s` }}
        />
      ))}
    </g>
  );
}

function Snowman({ x, base }) {
  return (
    <g>
      <circle cx={x} cy={base - 22} r={24} className="fb-snowman" />
      <circle cx={x} cy={base - 60} r={17} className="fb-snowman" />
      <circle cx={x} cy={base - 88} r={12} className="fb-snowman" />
      {/* Hat, scarf, nose, eyes and buttons. */}
      <rect x={x - 13} y={base - 101} width={26} height={3.5} rx={1} className="fb-hat" />
      <rect x={x - 8} y={base - 114} width={16} height={14} rx={1.5} className="fb-hat" />
      <path d={`M${x - 13} ${base - 76} Q${x} ${base - 71} ${x + 13} ${base - 76} L${x + 13} ${base - 72} Q${x} ${base - 67} ${x - 13} ${base - 72} Z M${x + 6} ${base - 73} l5 14 -6 1 -3 -13 z`} className="fb-scarf" />
      <path d={`M${x + 1} ${base - 88} l11 2.5 -11 2 z`} className="fb-nose" />
      <circle cx={x - 4} cy={base - 92} r={1.6} className="fb-hat" />
      <circle cx={x + 4} cy={base - 92} r={1.6} className="fb-hat" />
      <circle cx={x} cy={base - 62} r={1.8} className="fb-hat" />
      <circle cx={x} cy={base - 52} r={1.8} className="fb-hat" />
      {/* Stick arms. */}
      <path d={`M${x - 15} ${base - 64} l-22 -12 M${x - 30} ${base - 72} l-3 -7 M${x + 15} ${base - 64} l22 -10 M${x + 31} ${base - 71} l4 -6`} className="fb-arm" />
    </g>
  );
}

// Faint stars in the sky above the scene, always in the same places.
const STARS = [
  [6, 9, 1.4], [14, 22, 1], [23, 6, 1.2], [31, 16, 0.9], [38, 4, 1.3], [47, 19, 1], [55, 8, 1.5],
  [62, 27, 0.9], [70, 12, 1.2], [78, 5, 1], [86, 20, 1.3], [93, 10, 1], [19, 33, 0.8], [44, 36, 0.9],
  [67, 41, 0.8], [89, 34, 0.9],
];

// A shooting star every 10 to 25 seconds, somewhere across the top of the
// screen. Skipped for anyone whose device asks for reduced motion.
function ShootingStars() {
  const [shot, setShot] = useState(null);
  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return undefined;
    let timer;
    const schedule = (first) => {
      timer = setTimeout(() => {
        if (!document.hidden) {
          setShot({
            id: Date.now(),
            top: 4 + Math.random() * 30, // % from the top
            left: 25 + Math.random() * 65, // % from the left, where it starts
            angle: 18 + Math.random() * 20, // degrees below horizontal, heading left
          });
        }
        schedule(false);
      }, (first ? 4 : 10 + Math.random() * 15) * 1000);
    };
    schedule(true);
    return () => clearTimeout(timer);
  }, []);
  if (!shot) return null;
  return (
    <span
      key={shot.id}
      className="fb-shooting"
      style={{ top: `${shot.top}%`, left: `${shot.left}%`, '--fb-angle': `${shot.angle}deg` }}
    />
  );
}

// A string of fairy lights hanging down the sidebar's right-hand edge: a
// gently swaying wire with small bulbs in four colours, each twinkling slowly
// on its own beat. Sits over the sidebar's border, so it never covers a menu
// item, and ignores the mouse. Desktop only (.sidebar-lights in globals.css).
const LIGHT_COLOURS = ['#e5484d', '#f5b82e', '#2fa36b', '#3b82f6'];
const LIGHT_COUNT = 22;

function SidebarLights() {
  return (
    <div className="sidebar-lights no-print" aria-hidden="true">
      <svg viewBox="0 0 20 100" preserveAspectRatio="none" className="sidebar-lights-wire">
        <path
          d={`M10 0 ${Array.from({ length: LIGHT_COUNT }, (_, i) => {
            const y = ((i + 0.5) / LIGHT_COUNT) * 100;
            return `Q${i % 2 ? 4 : 16} ${y - 100 / LIGHT_COUNT / 2} 10 ${y + 100 / LIGHT_COUNT / 2}`;
          }).join(' ')}`}
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      {Array.from({ length: LIGHT_COUNT }, (_, i) => (
        <span
          key={i}
          className="sidebar-light"
          style={{
            top: `${((i + 0.5) / LIGHT_COUNT) * 100}%`,
            left: i % 2 ? '4px' : '11px',
            '--bulb': LIGHT_COLOURS[i % LIGHT_COLOURS.length],
            animationDelay: `${(i * 0.73) % 3.6}s`,
            animationDuration: `${3 + (i % 3) * 0.7}s`,
          }}
        />
      ))}
    </div>
  );
}

function FestiveBackdrop() {
  return (
    <div className="festive-backdrop no-print" aria-hidden="true">
      {/* The night sky: a crescent moon and scattered stars. */}
      <div className="fb-sky">
        <svg viewBox="0 0 100 50" preserveAspectRatio="xMidYMid slice" className="fb-stars">
          {STARS.map(([x, y, r], i) => <circle key={i} cx={x} cy={y} r={r * 0.35} className="fb-star-dot" />)}
        </svg>
        <svg viewBox="0 0 60 60" className="fb-moon">
          <path d="M38 8a24 24 0 1 0 14 40A20 20 0 0 1 38 8z" className="fb-moon-shape" />
        </svg>
      </div>
      <ShootingStars />

      {/* Snowbank along the whole bottom of the page. */}
      <svg viewBox="0 0 1000 60" preserveAspectRatio="none" className="fb-bank">
        <path d="M0 60 L0 34 Q90 18 190 30 T390 26 T600 32 T800 22 T1000 30 L1000 60 Z" className="fb-ground" />
      </svg>

      {/* Bottom left: a snowman between two small trees. */}
      <svg viewBox="0 0 300 220" preserveAspectRatio="xMinYMax meet" className="fb-left">
        <Tree x={52} base={204} height={110} />
        <Snowman x={150} base={206} />
        <Tree x={238} base={208} height={76} />
        <path d="M0 220 L0 200 Q80 190 160 202 Q240 212 300 200 L300 220 Z" className="fb-ground" />
      </svg>
      <svg viewBox="0 0 300 220" preserveAspectRatio="xMinYMax meet" className="fb-left fb-lights-layer">
        <TreeLights x={52} base={204} height={110} seed={1} />
        <TreeLights x={238} base={208} height={76} seed={3} />
      </svg>

      {/* Bottom right: the pine trees, a star on the tallest. */}
      <svg viewBox="0 0 520 300" preserveAspectRatio="xMaxYMax meet" className="fb-right">
        <Tree x={300} base={262} height={190} star />
        <Tree x={410} base={270} height={128} />
        <Tree x={208} base={274} height={96} />
        <Tree x={480} base={276} height={78} />
        <path d="M0 300 L0 272 Q120 252 250 262 Q380 272 520 250 L520 300 Z" className="fb-ground" />
      </svg>
      <svg viewBox="0 0 520 300" preserveAspectRatio="xMaxYMax meet" className="fb-right fb-lights-layer">
        <TreeLights x={300} base={262} height={190} />
        <TreeLights x={410} base={270} height={128} seed={2} />
        <TreeLights x={208} base={274} height={96} seed={4} />
        <TreeLights x={480} base={276} height={78} seed={1} />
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
      {running && <SidebarLights />}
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
