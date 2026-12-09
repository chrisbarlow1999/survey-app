// Things on the calendar that aren't jobs: bank holidays, special days and
// team birthdays. Shown on the schedule (/projects/schedule) and on the office
// screen's install calendar (/api/screen/events).
//
// Pure functions, safe on the server or in the browser. The live bank holiday
// list from GOV.UK is fetched in lib/bankHolidays.js; computedBankHolidays()
// here is the fallback when that can't be reached.
//
// Every entry is { date: 'YYYY-MM-DD', kind: 'bank' | 'special' | 'birthday', title }.

function pad(n) {
  return String(n).padStart(2, '0');
}

export function isoDate(y, m, d) {
  // Date.UTC rolls over (e.g. 32 Jan → 1 Feb), so day arithmetic is safe.
  const t = new Date(Date.UTC(y, m - 1, d));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

function dow(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 = Sunday
}

function shift(iso, n) {
  const [y, m, d] = iso.split('-').map(Number);
  return isoDate(y, m, d + n);
}

// Easter Sunday (Gregorian calendar, the "anonymous" algorithm).
export function easterSunday(y) {
  const a = y % 19;
  const b = Math.floor(y / 100);
  const c = y % 100;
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
  return isoDate(y, month, day);
}

// The nth given weekday of a month (n = -1 for the last). Weekday 0 = Sunday.
function nthWeekday(y, m, weekday, n) {
  if (n > 0) {
    const first = isoDate(y, m, 1);
    const offset = (weekday - dow(first) + 7) % 7;
    return shift(first, offset + (n - 1) * 7);
  }
  const last = isoDate(y, m + 1, 0);
  const back = (dow(last) - weekday + 7) % 7;
  return shift(last, -back);
}

// England and Wales bank holidays, worked out. Matches GOV.UK for normal
// years; one-off holidays (a coronation, a jubilee) only come from the feed.
export function computedBankHolidays(y) {
  const easter = easterSunday(y);
  const out = [];
  const newYear = isoDate(y, 1, 1);
  const ny = dow(newYear);
  out.push(ny === 6 ? { date: isoDate(y, 1, 3), title: 'New Year’s Day (substitute day)' }
    : ny === 0 ? { date: isoDate(y, 1, 2), title: 'New Year’s Day (substitute day)' }
      : { date: newYear, title: 'New Year’s Day' });
  out.push({ date: shift(easter, -2), title: 'Good Friday' });
  out.push({ date: shift(easter, 1), title: 'Easter Monday' });
  out.push({ date: nthWeekday(y, 5, 1, 1), title: 'Early May bank holiday' });
  out.push({ date: nthWeekday(y, 5, 1, -1), title: 'Spring bank holiday' });
  out.push({ date: nthWeekday(y, 8, 1, -1), title: 'Summer bank holiday' });
  const xmas = isoDate(y, 12, 25);
  const boxing = isoDate(y, 12, 26);
  const weekend = (iso) => dow(iso) === 0 || dow(iso) === 6;
  out.push(weekend(xmas) ? { date: isoDate(y, 12, 27), title: 'Christmas Day (substitute day)' } : { date: xmas, title: 'Christmas Day' });
  out.push(weekend(boxing) ? { date: isoDate(y, 12, 28), title: 'Boxing Day (substitute day)' } : { date: boxing, title: 'Boxing Day' });
  return out.map((b) => ({ ...b, kind: 'bank' }));
}

// Days worth knowing about that aren't bank holidays. Mostly the ones that
// change what a hospitality or retail screen shows. Edit freely.
export function specialDays(y) {
  const easter = easterSunday(y);
  const list = [
    { date: isoDate(y, 1, 1), title: 'New Year’s Day' },
    { date: isoDate(y, 2, 14), title: 'Valentine’s Day' },
    { date: shift(easter, -47), title: 'Pancake Day' },
    { date: isoDate(y, 3, 17), title: 'St Patrick’s Day' },
    { date: shift(easter, -21), title: 'Mother’s Day' },
    { date: easter, title: 'Easter Sunday' },
    { date: nthWeekday(y, 6, 0, 3), title: 'Father’s Day' },
    { date: isoDate(y, 10, 31), title: 'Halloween' },
    { date: isoDate(y, 11, 5), title: 'Bonfire Night' },
    // The day after the fourth Thursday of November (US Thanksgiving).
    { date: shift(nthWeekday(y, 11, 4, 4), 1), title: 'Black Friday' },
    { date: isoDate(y, 12, 24), title: 'Christmas Eve' },
    { date: isoDate(y, 12, 25), title: 'Christmas Day' },
    { date: isoDate(y, 12, 26), title: 'Boxing Day' },
    { date: isoDate(y, 12, 31), title: 'New Year’s Eve' },
  ];
  return list.map((s) => ({ ...s, kind: 'special' }));
}

function yearsBetween(from, toExclusive) {
  const years = [];
  for (let y = Number(from.slice(0, 4)); y <= Number(shift(toExclusive, -1).slice(0, 4)); y += 1) years.push(y);
  return years;
}

// people: [{ name, month, day }]. 29 Feb birthdays are marked on 28 Feb in
// other years.
export function birthdaysBetween(people, from, toExclusive) {
  const out = [];
  for (const y of yearsBetween(from, toExclusive)) {
    const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
    for (const p of people || []) {
      if (!p.month || !p.day || !p.name) continue;
      const day = p.month === 2 && p.day === 29 && !leap ? 28 : p.day;
      const date = isoDate(y, p.month, day);
      if (date >= from && date < toExclusive) {
        out.push({ date, kind: 'birthday', title: `${p.name}’s birthday`, name: p.name });
      }
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
}

// Everything for a range (toExclusive is the day after the last one shown).
// bankHolidays: the GOV.UK list if it was fetched, else null to work them out.
export function calendarExtras({ from, toExclusive, people = [], bankHolidays = null }) {
  const years = yearsBetween(from, toExclusive);
  const bank = (bankHolidays || years.flatMap(computedBankHolidays))
    .filter((b) => b.date >= from && b.date < toExclusive);
  // "Christmas Day" the bank holiday already says Christmas Day; only show the
  // special day as well when the holiday moved to another date.
  const bankTitles = new Set(bank.map((b) => `${b.date}|${b.title.replace(/\s*\(.*\)$/, '').toLowerCase()}`));
  const special = years.flatMap(specialDays)
    .filter((s) => s.date >= from && s.date < toExclusive)
    .filter((s) => !bankTitles.has(`${s.date}|${s.title.toLowerCase()}`));
  const order = { bank: 0, special: 1, birthday: 2 };
  return [...bank, ...special, ...birthdaysBetween(people, from, toExclusive)]
    .sort((a, b) => a.date.localeCompare(b.date) || order[a.kind] - order[b.kind] || a.title.localeCompare(b.title));
}

// Names for a screen everyone walks past: first names, or the full name where
// two people share a first name.
export function shortNames(people) {
  const first = (n) => String(n || '').trim().split(/\s+/)[0];
  const counts = {};
  people.forEach((p) => { const f = first(p.name).toLowerCase(); counts[f] = (counts[f] || 0) + 1; });
  return people.map((p) => ({ ...p, name: counts[first(p.name).toLowerCase()] > 1 ? String(p.name).trim() : first(p.name) }));
}

// For the schedule: entries grouped by date.
export function extrasByDate(extras) {
  const map = new Map();
  for (const e of extras || []) {
    if (!map.has(e.date)) map.set(e.date, []);
    map.get(e.date).push(e);
  }
  return map;
}
