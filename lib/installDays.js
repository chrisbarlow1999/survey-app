import { formatDate } from './formatDate';
import { addDays } from './installCalendar';

// Multi-day installs (migration 054). A booking's first day stays in
// install_date; any further days are in install_extra_dates. Everything here
// works on 'YYYY-MM-DD' strings, which sort correctly as plain text.

// Every day of a booking, first to last. [] when it isn't booked.
export function installDays(row) {
  if (!row?.install_date) return [];
  const extra = (row.install_extra_dates || []).filter((d) => d && d > row.install_date);
  return [row.install_date, ...new Set(extra)].sort();
}

export function lastInstallDay(row) {
  const days = installDays(row);
  return days.length ? days[days.length - 1] : null;
}

// Ticked days → the two columns. No days at all means not booked.
export function daysToColumns(days) {
  const sorted = [...new Set((days || []).filter(Boolean))].sort();
  return {
    install_date: sorted[0] || null,
    install_extra_dates: sorted.slice(1),
  };
}

// A refused booking save, in words. The two failures worth naming: the
// migration hasn't run, or the days broke the rule that extras follow day one.
export function installDaysError(err, fallback) {
  const msg = `${err?.message || ''} ${err?.details || ''}`;
  if (/install_extra_dates/.test(msg) && /(does not exist|schema cache|Could not find)/i.test(msg)) {
    return 'Multi-day installs need migration 054 running in Supabase (SQL Editor) before they can be saved.';
  }
  if (/install_extra_dates_valid/.test(msg)) {
    return 'Those install days couldn\'t be saved: every extra day has to come after the first.';
  }
  return fallback;
}

// "02/12/2026" for one day. "02/12/2026 – 04/12/2026 (3 days)" when the days
// run back to back. "Fri 05/12, Mon 08/12/2026 (2 days)" when they don't — the
// gap is the thing someone booking crews needs to see.
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
function dow(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return DOW[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
}

export function formatInstallDays(row) {
  const days = installDays(row);
  if (days.length === 0) return null;
  if (days.length === 1) return formatDate(days[0]);
  const consecutive = days.every((d, i) => i === 0 || addDays(days[i - 1], 1) === d);
  if (consecutive) return `${formatDate(days[0])} – ${formatDate(days[days.length - 1])} (${days.length} days)`;
  const shortDays = days.map((d, i) => {
    const full = formatDate(d);
    return `${dow(d)} ${i === days.length - 1 ? full : full.slice(0, 5)}`;
  });
  return `${shortDays.join(', ')} (${days.length} days)`;
}
