'use client';

import { useEffect, useRef, useState } from 'react';
import { THEMES, themeFor, readPreview, PREVIEW_EVENT } from '../lib/seasonalThemes';
import { SCENES } from './themeScenes';
import { startParticles } from './themeParticles';

// The site's seasonal look, on every page: a faint scene behind the boxes,
// things falling or drifting over the page, and for the main events a string
// of lights down the sidebar. lib/seasonalThemes.js decides which theme from
// the date; a super admin can preview any of them from Admin → Themes.
//
// Nothing here ever blocks a click, shows on paper, or moves for anyone whose
// device asks for reduced motion. Each person can switch it off with the
// corner button, remembered on that browser.
const OFF_KEY = 'snowfall-off'; // the original name, so an earlier "off" still holds

function readOff() {
  try { return localStorage.getItem(OFF_KEY) === '1'; } catch { return false; }
}

// A shooting star every 10 to 25 seconds, somewhere across the top.
function ShootingStars() {
  const [shot, setShot] = useState(null);
  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return undefined;
    let timer;
    const schedule = (first) => {
      timer = setTimeout(() => {
        if (!document.hidden) {
          setShot({ id: Date.now(), top: 4 + Math.random() * 30, left: 25 + Math.random() * 65, angle: 18 + Math.random() * 20 });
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

// Lights down the sidebar's right-hand edge, in the theme's colours.
const LIGHT_COUNT = 22;

function SidebarLights({ colours }) {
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
            '--bulb': colours[i % colours.length],
            animationDelay: `${(i * 0.73) % 3.6}s`,
            animationDuration: `${3 + (i % 3) * 0.7}s`,
          }}
        />
      ))}
    </div>
  );
}

function Backdrop({ themeKey, shooting }) {
  const scene = SCENES[themeKey]?.() || {};
  const bankFill = scene.bank ? { fill: scene.bank } : undefined;
  return (
    <div className="festive-backdrop no-print" aria-hidden="true">
      {scene.sky && (
        <div className="fb-sky">
          <svg viewBox="0 0 620 300" preserveAspectRatio="xMaxYMin meet">{scene.sky}</svg>
        </div>
      )}
      {shooting && <ShootingStars />}

      <svg viewBox="0 0 1000 60" preserveAspectRatio="none" className="fb-bank">
        <path d="M0 60 L0 34 Q90 18 190 30 T390 26 T600 32 T800 22 T1000 30 L1000 60 Z" className="fb-ground" style={bankFill} />
      </svg>

      {scene.left && <svg viewBox="0 0 300 220" preserveAspectRatio="xMinYMax meet" className="fb-left">{scene.left}</svg>}
      {scene.glowLeft && (
        <svg viewBox="0 0 300 220" preserveAspectRatio="xMinYMax meet" className="fb-left fb-lights-layer">{scene.glowLeft}</svg>
      )}
      {scene.right && <svg viewBox="0 0 520 300" preserveAspectRatio="xMaxYMax meet" className="fb-right">{scene.right}</svg>}
      {scene.glowRight && (
        <svg viewBox="0 0 520 300" preserveAspectRatio="xMaxYMax meet" className="fb-right fb-lights-layer">{scene.glowRight}</svg>
      )}
    </div>
  );
}

export function SeasonalTheme() {
  const canvasRef = useRef(null);
  const [themeKey, setThemeKey] = useState(null);
  const [previewing, setPreviewing] = useState(false);
  const [off, setOff] = useState(true);

  // Decided after mount: the server doesn't know the visitor's date, their
  // choice, or whether they're previewing.
  useEffect(() => {
    // Inside the board's project pop-up the page behind already has the
    // theme; a second copy in the frame would double up.
    if (document.documentElement.dataset.embedded) return undefined;
    const apply = (preview) => {
      setPreviewing(Boolean(preview));
      setThemeKey(preview || themeFor());
    };
    apply(readPreview());
    setOff(readOff());
    const onPreview = (e) => {
      apply(e.detail);
      // Previewing switches the theme on, or there'd be nothing to see.
      if (e.detail) setOff(false);
    };
    window.addEventListener(PREVIEW_EVENT, onPreview);
    return () => window.removeEventListener(PREVIEW_EVENT, onPreview);
  }, []);

  const theme = themeKey ? THEMES[themeKey] : null;
  const running = Boolean(theme) && !off;

  useEffect(() => {
    if (!running || !canvasRef.current) return undefined;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return undefined;
    return startParticles(canvasRef.current, theme);
  }, [running, themeKey]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!theme) return null;

  function toggle() {
    const next = !off;
    setOff(next);
    try { localStorage.setItem(OFF_KEY, next ? '1' : '0'); } catch { /* private mode: just this visit */ }
  }

  return (
    <>
      {/* Keys must differ between these siblings. Both once used the theme
          name alone, and with two children sharing a key React could take
          the snow away on "Theme off" but leave the scene behind. */}
      {running && <Backdrop key={`scene-${themeKey}`} themeKey={themeKey} shooting={theme.shooting} />}
      {running && theme.lights && <SidebarLights key={`lights-${themeKey}`} colours={theme.lights} />}
      {running && <canvas key={`particles-${themeKey}`} ref={canvasRef} className="snowfall no-print" aria-hidden="true" />}
      <button
        type="button"
        className="snowfall-toggle no-print"
        onClick={toggle}
        aria-pressed={!off}
        title={off ? `Turn the ${theme.name} theme on` : `Turn the ${theme.name} theme off`}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z" />
        </svg>
        <span>{off ? 'Theme off' : `${theme.name}${previewing ? ' (preview)' : ''}`}</span>
      </button>
    </>
  );
}
