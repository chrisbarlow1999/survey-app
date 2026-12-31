// CMS billing: one month's bill (phase 4, migration 077).
//
// computeRun() takes everything already loaded (sites, terms, rate cards,
// locked months, adjustments) and returns the draft: one line per site, the
// checks, and the adjustments to suggest for locked months that now work out
// differently. Nothing here touches the database, so the tests can run it;
// lib/billingRunData.js loads its input and saves its output.
//
// Every amount comes from monthCharge() in lib/cmsBilling.js, the one fee
// calculation, so the bill always agrees with the billing list.

import {
  monthCharge, monthChanges, monthBounds, previousMonth, zeroNeedsWarning,
  formatPence, sumPence, ZERO_REASONS, CHANGE_BUCKETS,
} from './cmsBilling.js';
import { termGaps, sortTerms, termOn, MONTH_NAMES } from './billing.js';

export const CHECK_KINDS = {
  needs_review: { label: 'In Needs review', severity: 'block' },
  missing: { label: 'Missing job, rate or screens', severity: 'block' },
  adjustment_pending: { label: 'Adjustment waiting for a decision', severity: 'block' },
  zero: { label: 'Active but £0', severity: 'warn' },
  duplicate: { label: 'Possible duplicate', severity: 'warn' },
  unbilled_project: { label: 'Completed project not on the list', severity: 'warn' },
  big_change: { label: 'Big change', severity: 'warn' },
  totals: { label: "Totals don't match", severity: 'warn' },
};

// '2027-01' → 'Jan 2027'.
export function monthLabel(month) {
  if (!month) return '';
  const [y, m] = String(month).slice(0, 7).split('-').map(Number);
  return `${MONTH_NAMES[m - 1]} ${y}`;
}

// 'YYYY-MM' ↔ the 1st of the month, as the database stores it.
export const monthToDate = (month) => `${String(month).slice(0, 7)}-01`;
export const dateToMonth = (date) => (date ? String(date).slice(0, 7) : null);

export function isMonth(text) {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(String(text || ''));
}

// Looser than the billing list's own match: ignores "the", "ltd" and all
// punctuation, as migration 076 does for completed projects.
export function looseKey(name) {
  return String(name || '').toLowerCase()
    .replace(/\b(the|ltd|limited|plc)\b/g, '')
    .replace(/[^a-z0-9]/g, '');
}

const sum = (list, f = (x) => x) => list.reduce((n, x) => n + Number(f(x) || 0), 0);
const signed = (p) => (p > 0 ? `+${formatPence(p)}` : formatPence(p));

// The terms in force at any point in [from, to].
function termsDuring(terms, from, to) {
  const sorted = sortTerms(terms);
  return sorted.filter((t, i) => {
    const next = sorted[i + 1];
    return t.effective_from <= to && (!next || next.effective_from > from);
  });
}

// The part of the change that isn't explained by days in the month, sites
// starting or ending, seasons, annual billing or adjustments, as a
// percentage of last month. null when there's nothing to compare.
// A correction to a locked last month (see computeRun) isn't a change in
// the site's charge, and has its own adjustment, so it's left out too.
function comparableChangePct(changes) {
  const correction = Number(changes.correction || 0);
  const base = changes.lastMonth + correction; // last month as it works out now
  if (!base || !changes.thisMonth) return null;
  const b = changes.buckets;
  if (b.annual) return null;
  return ((b.screens + b.rates + b.other - correction) / base) * 100;
}

// input: {
//   month:         'YYYY-MM', the month being billed
//   sites:         billing_sites rows, each with .terms, .client_name, .sector_name
//   rateCards:     { [id]: { name, rate_type, versions } }
//   jobs:          { [id]: { name, reference } }
//   sectorEnabled: { [sector_id]: true } for sectors whose billing is on
//   lockedRuns:    [{ month: 'YYYY-MM', lines: [{ billing_site_id, amount_pence }] }]
//   adjustments:   billing_adjustments rows, months as 'YYYY-MM'
//   projectIssues: [{ project_reference, project_title, site_name, message }]
//   alertPct:      the "changed by more than" percentage
// }
export function computeRun({
  month, sites = [], rateCards = {}, jobs = {}, sectorEnabled = {},
  lockedRuns = [], adjustments = [], projectIssues = [], alertPct = 10,
}) {
  const { m, first, last } = monthBounds(month);
  const prev = previousMonth(month);
  const lockedByMonth = {};
  for (const r of lockedRuns) {
    lockedByMonth[r.month] = Object.fromEntries((r.lines || []).map((l) => [l.billing_site_id, Number(l.amount_pence)]));
  }
  const prevLocked = lockedByMonth[prev] || null;

  // Sites in a sector whose billing is off are never billed. A site with no
  // sector (added by hand) is.
  const included = sites.filter((s) => !s.sector_id || sectorEnabled[s.sector_id] === true);
  const inputOf = (s) => ({ site: s, terms: s.terms || [], rateCards });
  const siteName = Object.fromEntries(sites.map((s) => [s.id, s.site_name]));

  const adj = (pred) => sum(adjustments.filter(pred), (a) => a.amount_pence);

  // ---------- adjustments for locked months that now work out differently ----------
  const suggestions = [];
  const remove = [];
  const mine = adjustments.filter((a) => a.apply_month === month && a.status === 'suggested');
  const keptSuggested = new Map(mine.map((a) => [a.id, a]));
  for (const [M, lineMap] of Object.entries(lockedByMonth)) {
    if (M >= month) continue;
    for (const s of included) {
      const expected = monthCharge(inputOf(s), M).pence;
      const lockedAmount = lineMap[s.id] ?? 0;
      const approved = adj((a) => a.billing_site_id === s.id && a.relates_to_month === M && a.status === 'approved');
      const elsewhere = adj((a) => a.billing_site_id === s.id && a.relates_to_month === M
        && a.status === 'suggested' && a.apply_month !== month);
      const target = expected - lockedAmount - approved - elsewhere;
      const existing = mine.find((a) => a.billing_site_id === s.id && a.relates_to_month === M);
      if (target === 0) {
        if (existing) { remove.push(existing.id); keptSuggested.delete(existing.id); }
        continue;
      }
      const reason = `${monthLabel(M)} was billed ${formatPence(lockedAmount + approved)}; with the site's details as they are now it comes to ${formatPence(expected)}.`;
      if (existing) {
        if (Number(existing.amount_pence) !== target || existing.reason !== reason) {
          suggestions.push({ id: existing.id, billing_site_id: s.id, relates_to_month: M, amount_pence: target, reason });
          keptSuggested.set(existing.id, { ...existing, amount_pence: target });
        }
        continue;
      }
      // Finance turned this exact amount down before: don't suggest it again.
      if (adjustments.some((a) => a.billing_site_id === s.id && a.relates_to_month === M
        && a.status === 'rejected' && Number(a.amount_pence) === target)) continue;
      suggestions.push({ id: null, billing_site_id: s.id, relates_to_month: M, amount_pence: target, reason });
    }
  }
  const pending = [...keptSuggested.values(), ...suggestions.filter((x) => !x.id)];

  // ---------- lines ----------
  const approvedOn = (siteId, mm) => adj((a) => a.billing_site_id === siteId && a.apply_month === mm && a.status === 'approved');
  const withAdjustment = new Set([
    ...adjustments.filter((a) => a.apply_month === month && a.status !== 'rejected').map((a) => a.billing_site_id),
    ...pending.map((a) => a.billing_site_id),
  ]);

  const lines = [];
  const checks = [];
  const lineSites = [];
  for (const s of included) {
    const input = inputOf(s);
    const now = monthCharge(input, month);
    const adjThis = approvedOn(s.id, month);
    const adjLast = approvedOn(s.id, prev);
    const changes = monthChanges(input, month, { thisMonth: adjThis, lastMonth: adjLast });
    // Last month was locked: compare with what was actually billed. Any
    // difference from today's figures is a correction, shown with "other".
    if (prevLocked) {
      const billed = prevLocked[s.id] ?? 0;
      const gap = changes.lastMonth - billed;
      changes.buckets.other += gap;
      changes.total += gap;
      changes.lastMonth = billed;
      changes.correction = gap;
    }
    const overlaps = (!s.start_date || s.start_date <= last) && (!s.end_date || s.end_date >= first);
    if (!overlaps && changes.lastMonth === 0 && now.pence === 0 && !withAdjustment.has(s.id)) continue;

    // Job, screens and rate: from the term in force on the last day charged.
    let refDate = last;
    if (s.end_date && s.end_date < refDate) refDate = s.end_date;
    if (s.start_date && s.start_date > refDate) refDate = s.start_date;
    const term = termOn(s.terms, refDate);
    const job = term?.job_id ? jobs[term.job_id] || null : null;
    const card = term?.rate_card_id ? rateCards[term.rate_card_id] : null;
    const snap = now.snapshot || {};

    lines.push({
      billing_site_id: s.id,
      client_id: s.client_id,
      site_name: s.site_name,
      client_name: s.client_name || null,
      sector_name: s.sector_name || null,
      job_id: term?.job_id || null,
      job_name: job?.name || null,
      job_reference: job?.reference || null,
      cost_centre: s.cost_centre || null,
      billable_screens: snap.billable_screens ?? term?.billable_screens ?? null,
      rate_type: snap.rate_type || (term?.custom_monthly_pence != null ? 'custom' : card?.rate_type || null),
      rate_label: snap.rate_label || (term?.custom_monthly_pence != null ? 'Custom' : card?.name || null),
      fixed_pence: snap.fixed_pence ?? null,
      per_screen_pence: snap.per_screen_pence ?? null,
      annual_method: snap.annual_method ?? null,
      days_charged: now.days,
      days_in_month: now.daysInMonth,
      amount_pence: now.pence,
      note: now.note || (now.reason ? ZERO_REASONS[now.reason] || '' : ''),
      changes: {
        lastMonth: changes.lastMonth,
        thisMonth: changes.thisMonth,
        total: changes.total,
        buckets: changes.buckets,
        adjustmentsThis: adjThis,
        adjustmentsLast: adjLast,
        correction: changes.correction || 0,
      },
    });
    lineSites.push({ s, now, changes, overlaps });
  }

  // ---------- checks ----------
  const add = (kind, siteId, message) => checks.push({ kind, severity: CHECK_KINDS[kind].severity, billing_site_id: siteId || null, message });

  for (const { s, now, changes, overlaps } of lineSites) {
    if (!overlaps) continue;
    let blocked = false;
    if (s.needs_review) {
      const why = (s.review_reasons || []).filter(Boolean);
      add('needs_review', s.id, `${s.site_name} is in Needs review${why.length ? `: ${why.join('; ')}` : ''}.`);
      blocked = true;
    }
    const from = s.start_date && s.start_date > first ? s.start_date : first;
    const to = s.end_date && s.end_date < last ? s.end_date : last;
    const during = termsDuring(s.terms, from, to);
    const gaps = new Set();
    if (!during.length) termGaps(null).forEach((g) => gaps.add(g));
    for (const t of during) {
      if (t.status !== 'active') continue;
      const months = (t.charging_months || []).map(Number);
      if (t.frequency !== 'annual_advance' && months.length && !months.includes(m)) continue;
      termGaps(t, rateCards).forEach((g) => gaps.add(g));
    }
    if (gaps.size) {
      add('missing', s.id, `${s.site_name}: ${[...gaps].join('; ')}.`);
      blocked = true;
    }
    if (!blocked && zeroNeedsWarning(now)) {
      const why = now.reason ? ` (${ZERO_REASONS[now.reason] || now.reason})` : '';
      add('zero', s.id, `${s.site_name} is active but comes to £0.00 this month${why}.`);
    }
    const pct = comparableChangePct(changes);
    if (pct != null && Math.abs(pct) > Number(alertPct)) {
      add('big_change', s.id, `${s.site_name}: ${formatPence(changes.lastMonth)} last month, ${formatPence(changes.thisMonth)} this month (${pct > 0 ? '+' : ''}${pct.toFixed(1)}%, not counting the days in the month).`);
    }
  }

  // Possible duplicates: same client, very similar names.
  const groups = {};
  for (const { s, overlaps } of lineSites) {
    if (!overlaps) continue;
    (groups[`${s.client_id}|${looseKey(s.site_name)}`] ||= []).push(s);
  }
  for (const group of Object.values(groups)) {
    if (group.length < 2) continue;
    const names = group.map((s) => s.site_name).sort();
    add('duplicate', group[0].id, `Possible duplicate: ${names.join(', ')} (same client, very similar names).`);
  }

  for (const p of projectIssues) {
    const who = [p.project_reference, p.project_title].filter(Boolean).join(' ');
    add('unbilled_project', null, `Completed project ${who || '(no name)'}${p.site_name ? `, ${p.site_name}` : ''}: ${p.message}`);
  }

  for (const a of pending) {
    add('adjustment_pending', a.billing_site_id,
      `An adjustment of ${signed(Number(a.amount_pence))} for ${siteName[a.billing_site_id] || 'a site'}${a.relates_to_month ? ` (${monthLabel(a.relates_to_month)})` : ''} is waiting to be approved or rejected.`);
  }

  // ---------- totals ----------
  const linesTotal = sumPence(lines);
  const adjustmentsTotal = adj((a) => a.apply_month === month && a.status === 'approved');
  const byJob = summariseByJob(lines, adjustments.filter((a) => a.apply_month === month && a.status === 'approved'));
  const jobsTotal = sum(byJob, (j) => j.lines);
  if (jobsTotal !== linesTotal) {
    add('totals', null, `The jobs add up to ${formatPence(jobsTotal)} but the site lines to ${formatPence(linesTotal)}.`);
  }

  return {
    month,
    lines,
    checks,
    suggestions,
    remove,
    linesTotal,
    adjustmentsTotal,
    total: linesTotal + adjustmentsTotal,
    byJob,
  };
}

// One row per billing job: sites, screens, this month, last month, change,
// and the "what changed" parts. Works on saved lines too, so a locked month
// is shown from its own copies.
//   adjustments: the month's approved adjustments (for the "Adjustments" part
//   of sites with no line, which then sit under "No job").
export function summariseByJob(lines, adjustments = []) {
  const jobs = new Map();
  const get = (id, name, ref) => {
    const key = id || 'none';
    if (!jobs.has(key)) {
      jobs.set(key, {
        job_id: id || null, job_name: name || (id ? '(job removed)' : 'No job'), job_reference: ref || null,
        sites: 0, screens: 0, lines: 0, thisMonth: 0, lastMonth: 0, change: 0,
        buckets: Object.fromEntries(Object.keys(CHANGE_BUCKETS).map((k) => [k, 0])),
      });
    }
    return jobs.get(key);
  };
  const lineSites = new Set();
  for (const l of lines) {
    lineSites.add(l.billing_site_id);
    const j = get(l.job_id, l.job_name, l.job_reference);
    const c = l.changes || {};
    const amount = Number(l.amount_pence || 0);
    if (amount !== 0) {
      j.sites += 1;
      j.screens += Number(l.billable_screens || 0);
    }
    j.lines += amount;
    j.thisMonth += amount + Number(c.adjustmentsThis || 0);
    j.lastMonth += Number(c.lastMonth || 0) + Number(c.adjustmentsLast || 0);
    j.change += Number(c.total || 0);
    for (const k of Object.keys(j.buckets)) j.buckets[k] += Number(c.buckets?.[k] || 0);
  }
  for (const a of adjustments) {
    if (lineSites.has(a.billing_site_id)) continue;
    const j = get(null);
    const amount = Number(a.amount_pence || 0);
    j.thisMonth += amount;
    j.change += amount;
    j.buckets.adjustments += amount;
  }
  return [...jobs.values()].sort((a, b) => (a.job_id ? 0 : 1) - (b.job_id ? 0 : 1) || a.job_name.localeCompare(b.job_name));
}

// A fingerprint of a draft's figures and checks: if a fresh calculation
// gives the same one, the saved draft is still right and can be locked.
export function runFingerprint(lines, checks) {
  const l = lines.map((x) => `${x.billing_site_id}:${Number(x.amount_pence)}:${x.job_id || ''}`).sort().join('|');
  const c = checks.map((x) => `${x.kind}:${x.billing_site_id || ''}:${x.message}`).sort().join('|');
  return `${l}#${c}`;
}
