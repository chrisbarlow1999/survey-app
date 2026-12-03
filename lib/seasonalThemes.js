// The theme calendar: which look the site wears on a given day.
//
// Events win over seasons; the rest of the year falls back to the UK
// meteorological season. Dates are the visitor's own local date. To change
// when something shows, edit themeFor() (and the `when` text below); to change
// how it looks, the theme's entry in THEMES and its scene in
// components/themeScenes.js.

// Easter Sunday for a year (the Anonymous Gregorian algorithm).
export function easterSunday(year) {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(year, month - 1, day);
}

export function themeFor(date = new Date()) {
  const m = date.getMonth(); // 0 = January
  const d = date.getDate();
  const today = new Date(date.getFullYear(), m, d);

  if ((m === 11 && d === 31) || (m === 0 && d <= 2)) return 'newyear';
  if (m === 11 || (m === 0 && d <= 6)) return 'christmas'; // to Twelfth Night
  if (m === 1 && d >= 7 && d <= 14) return 'valentines';
  if (m === 2 && d >= 14 && d <= 17) return 'stpatricks';
  // Palm Sunday to Easter Monday.
  const fromEaster = Math.round((today - easterSunday(date.getFullYear())) / 86400000);
  if (fromEaster >= -7 && fromEaster <= 1) return 'easter';
  if (m === 9 && d >= 20) return 'halloween';
  if (m === 10 && d <= 5) return 'bonfire';
  if (m === 10 && d <= 11) return 'remembrance';

  if (m === 11 || m <= 1) return 'winter';
  if (m <= 4) return 'spring';
  if (m <= 7) return 'summer';
  return 'autumn';
}

// particles: what falls (or rises, or flies) over the page, and how thickly
//            (1 = the full Christmas snowfall). Shapes are in themeParticles.js.
// fireworks: bursts across the top half of the screen every few seconds.
// lights:    bulb colours for the string down the sidebar; none for seasons,
//            which are meant to be quieter than events.
// shooting:  the odd shooting star across the sky.
export const THEMES = {
  newyear: { name: 'New Year', when: '31 Dec – 2 Jan', particles: [{ type: 'confetti', density: 0.35 }], fireworks: true, shooting: true, lights: ['#f5b82e', '#d9d9d9', '#f5b82e', '#3b82f6'] },
  christmas: { name: 'Christmas', when: '1 – 30 Dec, and 3 – 6 Jan', particles: [{ type: 'snow', density: 1 }], shooting: true, lights: ['#e5484d', '#f5b82e', '#2fa36b', '#3b82f6'] },
  valentines: { name: "Valentine's", when: '7 – 14 Feb', particles: [{ type: 'heart', density: 0.3 }], lights: ['#e5484d', '#f48fb1', '#d81b60', '#f8bbd0'] },
  stpatricks: { name: "St Patrick's", when: '14 – 17 Mar', particles: [{ type: 'shamrock', density: 0.3 }], lights: ['#2fa36b', '#f5b82e', '#4cc47f', '#1f8a4c'] },
  easter: { name: 'Easter', when: 'Palm Sunday – Easter Monday', particles: [{ type: 'petal', density: 0.4 }], lights: ['#f8bbd0', '#fff59d', '#b3e5fc', '#c5e1a5', '#d1c4e9'] },
  halloween: { name: 'Halloween', when: '20 – 31 Oct', particles: [{ type: 'bat', count: 6 }, { type: 'leaf', density: 0.2 }], lights: ['#ff7a00', '#8e44ad', '#ff7a00', '#7bd88f'] },
  bonfire: { name: 'Bonfire Night', when: '1 – 5 Nov', particles: [{ type: 'ember', density: 0.35 }], fireworks: true },
  remembrance: { name: 'Remembrance', when: '6 – 11 Nov', particles: [{ type: 'poppy', density: 0.12 }] },
  winter: { name: 'Winter', when: 'Dec – Feb, outside the events', particles: [{ type: 'snow', density: 0.45 }], shooting: true },
  spring: { name: 'Spring', when: 'Mar – May, outside the events', particles: [{ type: 'petal', density: 0.4 }] },
  summer: { name: 'Summer', when: 'Jun – Aug', particles: [{ type: 'firefly', density: 0.22 }] },
  autumn: { name: 'Autumn', when: 'Sep – Nov, outside the events', particles: [{ type: 'leaf', density: 0.4 }] },
};

// Previewing a theme (Admin → Themes) changes this browser only, for this
// browser tab session, and every page picks it up straight away.
export const PREVIEW_KEY = 'theme-preview';
export const PREVIEW_EVENT = 'theme-preview-change';

export function readPreview() {
  try {
    const v = sessionStorage.getItem(PREVIEW_KEY);
    return v && THEMES[v] ? v : null;
  } catch {
    return null;
  }
}

export function setPreview(key) {
  try {
    if (key) sessionStorage.setItem(PREVIEW_KEY, key);
    else sessionStorage.removeItem(PREVIEW_KEY);
  } catch { /* private mode: nothing to remember */ }
  window.dispatchEvent(new CustomEvent(PREVIEW_EVENT, { detail: key || null }));
}
