// CMS billing: the fee calculation, in one place (migration 075).
//
// The billing list, the monthly run and the export all call this, so every
// page agrees to the penny. Nothing here touches the database: callers pass in
// a site, its dated terms and the rate cards, and get pence back.
//
// MONEY. Whole pence only, worked as exact fractions (BigInt), never floating
// point. Each site's month is rounded to the penny once, at the end, half away
// from zero; totals are sums of those rounded lines, so they always match.
//
// DATES. Plain 'YYYY-MM-DD' strings, compared as text. A timestamp (a
// project's closed_at) goes through ukDate() first, so the month a date falls
// in is decided on UK time, not the server's.
//
// HOW A MONTH IS CHARGED
//   The month is cut into pieces wherever a term (screens, rate, status) or a
//   rate card price changes, and each piece is charged for its days:
//     per screen, monthly   rate × screens × days ÷ days in month
//     per site, monthly     amount × days ÷ days in month
//     annual (daily)        annual fee ÷ 365 × days (365 in leap years too)
//     annual (twelfths)     annual fee ÷ 12 × days ÷ days in month
//     custom                amount × days ÷ days in month
//   so a full month is the whole monthly amount and a part month (a start
//   or end date mid-month) is charged by its days.
//   Nothing is charged while a site is on hold or ended, or in a month it
//   doesn't pay in (seasonal sites).
//   Annual in advance: the whole year's charge (12 monthly amounts, or the
//   annual fee, over the months the site pays in) falls in its billing month,
//   using the terms on the first day it's live that month; other months are
//   £0. Changes part-way through the year are not re-billed automatically:
//   finance adds an adjustment.

export const RATE_TYPES = {
  per_screen_monthly: { label: 'Per screen, monthly', screens: true, annual: false },
  per_site_monthly: { label: 'Per site, monthly', screens: false, annual: false },
  annual_screens: { label: 'Annual, by screens', screens: true, annual: true },
  annual_fixed: { label: 'Annual, fixed', screens: false, annual: true },
};

export const START_RULES = {
  next_month: 'The month after completion',
  same_month_full: 'The month of completion, in full',
  same_month_days: 'The month of completion, by days',
};

// Why a site's month came to £0, for the checks and the line note.
export const ZERO_REASONS = {
  not_started: 'Not started yet',
  ended: 'Ended',
  on_hold: 'On hold',
  seasonal: 'Not a charging month',
  annual_not_due: 'Billed annually, not this month',
  no_terms: 'No screens, rate or status set',
  missing_rate: 'No rate card or price',
  missing_screens: 'No billable screen count',
};

// A £0 month for these reasons is expected, so it isn't flagged.
const EXPECTED_ZERO = ['not_started', 'ended', 'on_hold', 'seasonal', 'annual_not_due'];

// The "what changed since last month" parts, in the order they're shown.
export const CHANGE_BUCKETS = {
  new: 'New sites',
  ended: 'Ended sites',
  days: 'Days in the month',
  screens: 'Screen changes',
  rates: 'Rate changes',
  seasonal: 'Seasonal starts and stops',
  annual: 'Annual billing',
  other: 'On hold, corrections and other',
  adjustments: 'Adjustments',
};

// ---------- dates ----------

function parts(iso) {
  const [y, m, d] = String(iso).slice(0, 10).split('-').map(Number);
  return { y, m, d: d || 1 };
}

function toIso(y, m, d) {
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export function daysInMonth(y, m) {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

function dayIndex(iso) {
  const { y, m, d } = parts(iso);
  return Date.UTC(y, m - 1, d) / 86400000;
}

function daysBetween(fromIso, toIso_) {
  return dayIndex(toIso_) - dayIndex(fromIso) + 1; // both ends included
}

function addDays(iso, n) {
  const dt = new Date((dayIndex(iso) + n) * 86400000);
  return toIso(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

// 'YYYY-MM' (or any date in the month) → first and last day.
export function monthBounds(month) {
  const { y, m } = parts(month.length === 7 ? `${month}-01` : month);
  return { y, m, first: toIso(y, m, 1), last: toIso(y, m, daysInMonth(y, m)), dim: daysInMonth(y, m) };
}

export function previousMonth(month) {
  const { y, m } = monthBounds(month);
  return m === 1 ? toIso(y - 1, 12, 1).slice(0, 7) : toIso(y, m - 1, 1).slice(0, 7);
}

// The calendar date a moment falls on in the UK.
export function ukDate(timestamp) {
  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit',
  });
  const p = Object.fromEntries(fmt.formatToParts(new Date(timestamp)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
}

// When billing starts for a project completed on completedIso (a UK date).
export function billingStartDate(completedIso, rule = 'next_month') {
  const { y, m } = parts(completedIso);
  if (rule === 'same_month_days') return toIso(y, m, parts(completedIso).d);
  if (rule === 'same_month_full') return toIso(y, m, 1);
  return m === 12 ? toIso(y + 1, 1, 1) : toIso(y, m + 1, 1);
}

// ---------- exact fractions ----------

const ZERO = { n: 0n, d: 1n };

function gcd(a, b) {
  a = a < 0n ? -a : a;
  b = b < 0n ? -b : b;
  while (b) [a, b] = [b, a % b];
  return a || 1n;
}

function frac(n, d = 1) {
  const N = BigInt(n);
  const D = BigInt(d);
  const g = gcd(N, D);
  return { n: N / g, d: D / g };
}

function add(a, b) {
  return frac(a.n * b.d + b.n * a.d, a.d * b.d);
}

// Half away from zero, to whole pence.
function roundPence(f) {
  const neg = f.n < 0n;
  const n = neg ? -f.n : f.n;
  const q = (2n * n + f.d) / (2n * f.d);
  return Number(neg ? -q : q);
}

// ---------- money text ----------

const GBP = new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP', minimumFractionDigits: 2 });

// 2548 → '£25.48'. Pence in, always two decimals out.
export function formatPence(pence) {
  if (pence == null || pence === '') return '—';
  return GBP.format(Number(pence) / 100);
}

// '25.48' / '£1,025' / '25' → 2548 / 102500 / 2500, for finance's typed
// prices. Done on the text, so 0.1 + 0.2 style errors can't creep in.
// Returns null for anything that isn't a plain amount with up to 2 decimals.
export function parsePounds(text) {
  const s = String(text ?? '').replace(/[£,\s]/g, '');
  const match = /^(-)?(\d+)(?:\.(\d{1,2}))?$/.exec(s);
  if (!match) return null;
  const pence = Number(match[2]) * 100 + Number((match[3] || '').padEnd(2, '0'));
  return match[1] ? -pence : pence;
}

// ---------- terms and prices ----------

function sortByDate(list) {
  return [...(list || [])].sort((a, b) => (a.effective_from < b.effective_from ? -1 : a.effective_from > b.effective_from ? 1 : 0));
}

// The row in force on a date: the latest one starting on or before it.
function inForce(list, iso) {
  let found = null;
  for (const row of list) {
    if (row.effective_from <= iso) found = row;
    else break;
  }
  return found;
}

function screenWord(n) {
  return `${n} screen${n === 1 ? '' : 's'}`;
}

// The charge for one piece of a month, as an exact fraction of pence.
//   screensTerm  where the billable screen count comes from
//   priceTerm    where the rate card (or custom amount) comes from
//   priceDate    which version of that rate card applies
function pricePiece({ screensTerm, priceTerm, priceDate, rateCards, days, dim }) {
  if (!priceTerm) return { amount: ZERO, flag: 'no_terms' };

  const partOfMonth = days === dim ? '' : ` × ${days}/${dim} days`;

  if (priceTerm.custom_monthly_pence != null) {
    const c = Number(priceTerm.custom_monthly_pence);
    return {
      amount: frac(c * days, dim),
      note: `Custom ${formatPence(c)} a month${partOfMonth}`,
      snapshot: {
        rate_type: 'custom', fixed_pence: c, per_screen_pence: null, annual_method: null,
        rate_label: 'Custom', billable_screens: screensTerm?.billable_screens ?? null,
      },
    };
  }

  const card = priceTerm.rate_card_id ? rateCards?.[priceTerm.rate_card_id] : null;
  const version = card ? inForce(sortByDate(card.versions), priceDate) : null;
  if (!card || !version) return { amount: ZERO, flag: 'missing_rate' };

  const type = RATE_TYPES[card.rate_type];
  if (!type) return { amount: ZERO, flag: 'missing_rate' };

  const screens = screensTerm?.billable_screens;
  if (type.screens && screens == null) return { amount: ZERO, flag: 'missing_screens' };

  const fixed = Number(version.fixed_pence || 0);
  const per = Number(version.per_screen_pence || 0);
  const snapshot = {
    rate_type: card.rate_type,
    fixed_pence: version.fixed_pence ?? null,
    per_screen_pence: version.per_screen_pence ?? null,
    annual_method: type.annual ? version.annual_method || 'daily' : null,
    rate_label: card.name || type.label,
    billable_screens: type.screens ? screens : screensTerm?.billable_screens ?? null,
  };

  if (card.rate_type === 'per_screen_monthly') {
    return {
      amount: frac(per * screens * days, dim),
      note: `${screenWord(screens)} × ${formatPence(per)} a month${partOfMonth}`,
      snapshot,
    };
  }
  if (card.rate_type === 'per_site_monthly') {
    return { amount: frac(fixed * days, dim), note: `${formatPence(fixed)} a month for the site${partOfMonth}`, snapshot };
  }

  const annual = card.rate_type === 'annual_screens' ? fixed + per * screens : fixed;
  const annualText = card.rate_type === 'annual_screens'
    ? `(${formatPence(fixed)} + ${screenWord(screens)} × ${formatPence(per)}) a year`
    : `${formatPence(fixed)} a year`;
  if ((version.annual_method || 'daily') === 'twelfths') {
    return { amount: frac(annual * days, 12 * dim), note: `${annualText} ÷ 12${partOfMonth}`, snapshot };
  }
  return { amount: frac(annual * days, 365), note: `${annualText} ÷ 365 × ${days} days`, snapshot };
}

// A month's worth of a term, for annual-in-advance billing.
function monthlyEquivalent(term, rateCards, priceDate) {
  if (term.custom_monthly_pence != null) {
    return {
      amount: frac(term.custom_monthly_pence),
      label: 'Custom',
      snapshot: {
        rate_type: 'custom', fixed_pence: Number(term.custom_monthly_pence), per_screen_pence: null,
        annual_method: null, rate_label: 'Custom', billable_screens: term.billable_screens ?? null,
      },
    };
  }
  const card = term.rate_card_id ? rateCards?.[term.rate_card_id] : null;
  const version = card ? inForce(sortByDate(card.versions), priceDate) : null;
  if (!card || !version) return { flag: 'missing_rate' };
  const type = RATE_TYPES[card.rate_type];
  const screens = term.billable_screens;
  if (type?.screens && screens == null) return { flag: 'missing_screens' };
  const fixed = Number(version.fixed_pence || 0);
  const per = Number(version.per_screen_pence || 0);
  const label = card.name || type.label;
  // What a locked line keeps a copy of (as pricePiece does).
  const snapshot = {
    rate_type: card.rate_type,
    fixed_pence: version.fixed_pence ?? null,
    per_screen_pence: version.per_screen_pence ?? null,
    annual_method: type.annual ? version.annual_method || 'daily' : null,
    rate_label: label,
    billable_screens: screens ?? null,
  };
  if (card.rate_type === 'per_screen_monthly') return { amount: frac(per * screens), label, snapshot };
  if (card.rate_type === 'per_site_monthly') return { amount: frac(fixed), label, snapshot };
  const annual = card.rate_type === 'annual_screens' ? fixed + per * screens : fixed;
  return { amount: frac(annual, 12), label, snapshot };
}

// ---------- one site, one month ----------

// input: {
//   site:      { start_date, end_date }
//   terms:     billing_site_terms rows for the site
//   rateCards: { [id]: { name, rate_type, versions: rate_card_versions rows } }
// }
// month: 'YYYY-MM'
//
// The breakdown below asks for "what if" versions of the month, so each part
// of the charge can come from the actual pieces ('piece') or be pinned to the
// terms in force on a fixed date:
//   screens, price: 'piece' or a date
//   status:         'piece' (apply status and charging months) or 'active'
//   window:         'actual' (start and end dates apply) or 'full'
function charge(input, month, opts = {}) {
  const { screens = 'piece', price = 'piece', status = 'piece', window: win = 'actual' } = opts;
  const { m, first, last, dim } = monthBounds(month);
  const terms = sortByDate(input.terms);
  const site = input.site || {};

  const result = { pence: 0, days: 0, daysInMonth: dim, note: '', reason: null, flags: [], annual: false, snapshot: null };

  let from = first;
  let to = last;
  if (win === 'actual') {
    if (site.start_date && site.start_date > from) from = site.start_date;
    if (site.end_date && site.end_date < to) to = site.end_date;
    if (from > to) {
      result.reason = site.start_date && site.start_date > last ? 'not_started' : 'ended';
      return result;
    }
  }

  // Annual in advance: one charge in the billing month.
  const lead = inForce(terms, from);
  if (status === 'piece' && lead?.frequency === 'annual_advance') {
    result.annual = true;
    if (lead.status !== 'active') { result.reason = lead.status; return result; }
    if (Number(lead.billing_month) !== m) { result.reason = 'annual_not_due'; return result; }
    const eq = monthlyEquivalent(lead, input.rateCards, from);
    if (eq.flag) { result.reason = eq.flag; result.flags.push(eq.flag); return result; }
    const months = (lead.charging_months || []).length || 12;
    result.pence = roundPence(frac(eq.amount.n * BigInt(months), eq.amount.d));
    result.note = `Annual in advance: ${formatPence(roundPence(eq.amount))} a month × ${months} months (${eq.label})`;
    result.days = null;
    result.snapshot = eq.snapshot;
    return result;
  }

  // Cut the month wherever a term or a rate card price changes.
  const cuts = new Set();
  for (const t of terms) if (t.effective_from > from && t.effective_from <= to) cuts.add(t.effective_from);
  for (const card of Object.values(input.rateCards || {})) {
    for (const v of card.versions || []) if (v.effective_from > from && v.effective_from <= to) cuts.add(v.effective_from);
  }
  const starts = [from, ...[...cuts].sort()];

  let total = ZERO;
  const notes = [];
  const reasons = [];
  for (let i = 0; i < starts.length; i++) {
    const pieceStart = starts[i];
    const pieceEnd = i + 1 < starts.length ? addDays(starts[i + 1], -1) : to;
    const days = daysBetween(pieceStart, pieceEnd);
    const term = inForce(terms, pieceStart);

    if (status === 'piece') {
      if (!term) { reasons.push('no_terms'); continue; }
      if (term.status !== 'active') { reasons.push(term.status); continue; }
      if (!(term.charging_months || [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]).map(Number).includes(m)) {
        reasons.push('seasonal');
        continue;
      }
    }

    const priced = pricePiece({
      screensTerm: screens === 'piece' ? term : inForce(terms, screens),
      priceTerm: price === 'piece' ? term : inForce(terms, price),
      priceDate: price === 'piece' ? pieceStart : price,
      rateCards: input.rateCards,
      days,
      dim,
    });
    if (priced.flag) {
      reasons.push(priced.flag);
      if (!result.flags.includes(priced.flag)) result.flags.push(priced.flag);
      continue;
    }
    total = add(total, priced.amount);
    result.days += days;
    notes.push(priced.note);
    result.snapshot = priced.snapshot;
  }

  result.pence = roundPence(total);
  result.note = notes.join(' + ');
  if (result.pence === 0) result.reason = reasons[0] || null;
  return result;
}

// What a site is charged for a month.
export function monthCharge(input, month) {
  return charge(input, month);
}

// Is a £0 month worth a warning? Not when it's expected: seasonal, billed
// annually, not started, ended or on hold.
export function zeroNeedsWarning(result) {
  return result.pence === 0 && !EXPECTED_ZERO.includes(result.reason);
}

// ---------- what changed since last month ----------

function emptyBuckets() {
  return Object.fromEntries(Object.keys(CHANGE_BUCKETS).map((k) => [k, 0]));
}

// Splits one site's change from last month into the CHANGE_BUCKETS parts.
// The parts always add up to the total change.
//
// When the site was charged in both months, the change is walked one step
// at a time, rounding at each step, from last month to this:
//   last month's part-month start         → new
//   last month's holds                    → other
//   last month's mid-month rate changes   → rates
//   last month's mid-month screen changes → screens
//   this month's days, same terms         → days
//   this month's screens                  → screens
//   this month's rates                    → rates
//   this month's holds                    → other
//   this month's part-month end           → ended
// Days come first, then screens, then rates, as finance asked.
// A site charged in only one of the two months goes in one part, by reason
// (new, ended, seasonal, other); anything billed annually goes in 'annual'.
//
// adjustments: { thisMonth, lastMonth } in pence, for the adjustments part.
export function monthChanges(input, month, adjustments = {}) {
  const prev = previousMonth(month);
  const prevEnd = monthBounds(prev).last;
  const buckets = emptyBuckets();

  const before = charge(input, prev);
  const now = charge(input, month);
  const site = input.site || {};

  buckets.adjustments = Number(adjustments.thisMonth || 0) - Number(adjustments.lastMonth || 0);

  const diff = now.pence - before.pence;
  if (diff === 0 && before.pence === 0) return finish(buckets, before, now);

  if (before.annual || now.annual) {
    buckets.annual = diff;
  } else if (before.pence === 0) {
    const r = before.reason;
    buckets[r === 'not_started' ? 'new' : r === 'seasonal' ? 'seasonal' : 'other'] = diff;
  } else if (now.pence === 0) {
    const r = now.reason;
    buckets[r === 'ended' ? 'ended' : r === 'seasonal' ? 'seasonal' : 'other'] = diff;
  } else {
    const steps = [
      [before.pence, null],
      [charge(input, prev, { window: 'full' }).pence, 'new'],
      [charge(input, prev, { window: 'full', status: 'active' }).pence, 'other'],
      [charge(input, prev, { window: 'full', status: 'active', price: prevEnd }).pence, 'rates'],
      [charge(input, prev, { window: 'full', status: 'active', price: prevEnd, screens: prevEnd }).pence, 'screens'],
      [charge(input, month, { window: 'full', status: 'active', price: prevEnd, screens: prevEnd }).pence, 'days'],
      [charge(input, month, { window: 'full', status: 'active', price: prevEnd }).pence, 'screens'],
      [charge(input, month, { window: 'full', status: 'active' }).pence, 'rates'],
      [charge(input, month, { window: 'full' }).pence, 'other'],
      [now.pence, site.end_date && site.end_date <= monthBounds(month).last ? 'ended' : 'new'],
    ];
    for (let i = 1; i < steps.length; i++) buckets[steps[i][1]] += steps[i][0] - steps[i - 1][0];
  }
  return finish(buckets, before, now);
}

function finish(buckets, before, now) {
  const total = Object.values(buckets).reduce((s, v) => s + v, 0);
  return { lastMonth: before.pence, thisMonth: now.pence, buckets, total };
}

// ---------- totals ----------

// Sum of already-rounded lines, so a total always equals its lines.
export function sumPence(lines, key = 'amount_pence') {
  return (lines || []).reduce((s, l) => s + Number(l[key] || 0), 0);
}

// Percentage change between two months, leaving out the effect of days in
// the month (for the "changed by more than X%" check). null when last month
// was £0.
export function changePercentExDays(changes) {
  if (!changes.lastMonth) return null;
  const exDays = changes.total - changes.buckets.days - changes.buckets.adjustments;
  return (exDays / changes.lastMonth) * 100;
}

// ---------- validation ----------

// Problems with a term before it's saved, in plain English. Empty when fine.
export function termProblems(term) {
  const out = [];
  const inst = term.installed_screens;
  const bill = term.billable_screens;
  if (inst != null && bill != null && Number(inst) !== Number(bill) && !String(term.screens_reason || '').trim()) {
    out.push('Billable screens differ from installed screens: give a reason.');
  }
  if (term.rate_card_id && term.custom_monthly_pence != null) {
    out.push('Choose a rate card or a custom amount, not both.');
  }
  if (term.custom_monthly_pence != null && !String(term.custom_reason || '').trim()) {
    out.push('A custom amount needs a reason.');
  }
  if (term.frequency === 'annual_advance' && !term.billing_month) {
    out.push('Annual billing needs a billing month.');
  }
  if (!term.charging_months || term.charging_months.length === 0) {
    out.push('Pick at least one charging month.');
  }
  return out;
}
