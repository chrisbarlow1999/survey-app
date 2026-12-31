// The monthly bill (lib/billingRun.js): lines, checks, locked months and
// adjustments. Fake data only: the invented fixture sites, and "Test Site"
// sites at £10 a screen.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { computeRun, summariseByJob, runFingerprint, looseKey, monthLabel } from '../lib/billingRun.js';

// ---------- the fixture: the bill matches the workbook ----------

const fx = JSON.parse(readFileSync(new URL('./fixtures/cmsDummy.json', import.meta.url), 'utf8'));
const fxSites = fx.sites.map((s) => ({
  id: s.id,
  client_id: 'client-test',
  sector_id: s.sectorOff ? 'sector-off' : 'sector-on',
  site_name: s.name,
  ...s.site,
  needs_review: false,
  terms: s.terms.map((t) => ({ ...t, job_id: t.job })),
}));
const fxJobs = Object.fromEntries([...new Set(fx.sites.map((s) => s.job).filter(Boolean))].map((j) => [j, { name: j, reference: j }]));

function fxRun(month, extra = {}) {
  return computeRun({
    month, sites: fxSites, rateCards: fx.rateCards, jobs: fxJobs, sectorEnabled: { 'sector-on': true }, ...extra,
  });
}

test('the bill matches the workbook: every job and the grand total, every month', () => {
  const wrong = [];
  for (const m of fx.months) {
    const run = fxRun(m);
    if (run.linesTotal !== fx.expectedByJob.ALL[m]) wrong.push(`${m} total: got ${run.linesTotal}, expected ${fx.expectedByJob.ALL[m]}`);
    for (const j of run.byJob) {
      const want = fx.expectedByJob[j.job_id]?.[m];
      if (want != null && j.lines !== want) wrong.push(`${m} ${j.job_id}: got ${j.lines}, expected ${want}`);
    }
    const total = run.lines.reduce((n, l) => n + l.amount_pence, 0);
    if (total !== run.linesTotal) wrong.push(`${m}: lines don't add up to the total`);
  }
  assert.deepEqual(wrong, []);
});

test('sites in a switched-off sector never get a line', () => {
  const off = new Set(fxSites.filter((s) => s.sector_id === 'sector-off').map((s) => s.id));
  assert.ok(off.size > 0, 'the fixture has switched-off sites');
  for (const m of fx.months) {
    assert.equal(fxRun(m).lines.filter((l) => off.has(l.billing_site_id)).length, 0);
  }
});

test('what changed, by job, matches the workbook and adds up', () => {
  const wrong = [];
  for (const row of fx.expectedChanges) {
    const run = fxRun(row.month);
    const jobs = row.job === 'ALL' ? run.byJob : run.byJob.filter((j) => j.job_id === row.job);
    const got = {
      last: 0, this: 0, total: 0, new: 0, endedOrHold: 0, days: 0, screens: 0, rates: 0, seasonalAnnual: 0,
    };
    for (const j of jobs) {
      got.last += j.lastMonth; got.this += j.thisMonth; got.total += j.change;
      got.new += j.buckets.new; got.endedOrHold += j.buckets.ended + j.buckets.other;
      got.days += j.buckets.days; got.screens += j.buckets.screens; got.rates += j.buckets.rates;
      got.seasonalAnnual += j.buckets.seasonal + j.buckets.annual;
      const parts = Object.values(j.buckets).reduce((n, v) => n + v, 0);
      if (parts !== j.change) wrong.push(`${row.month} ${j.job_id}: parts ${parts} ≠ change ${j.change}`);
    }
    for (const k of Object.keys(got)) if (got[k] !== row[k]) wrong.push(`${row.month} ${row.job} ${k}: got ${got[k]}, expected ${row[k]}`);
  }
  assert.deepEqual(wrong, []);
});

// ---------- small fake sites ----------

const CARDS = {
  ten: { name: 'Test £10 a screen', rate_type: 'per_screen_monthly', versions: [{ effective_from: '2020-01-01', per_screen_pence: 1000 }] },
  free: { name: 'Test free', rate_type: 'per_site_monthly', versions: [{ effective_from: '2020-01-01', fixed_pence: 0 }] },
};
const JOBS = { j1: { name: 'Test Job', reference: 'TJ-1' } };

function term(over = {}) {
  return {
    effective_from: '2026-01-01', billable_screens: 3, installed_screens: 3, job_id: 'j1', rate_card_id: 'ten',
    custom_monthly_pence: null, status: 'active', charging_months: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
    frequency: 'monthly', billing_month: null, ...over,
  };
}

function site(id, over = {}, terms = [term()]) {
  return {
    id, client_id: 'c1', sector_id: null, site_name: `Test Site ${id}`, start_date: '2026-01-01', end_date: null,
    needs_review: false, review_reasons: [], terms, ...over,
  };
}

const run = (month, sites, extra = {}) => computeRun({ month, sites, rateCards: CARDS, jobs: JOBS, ...extra });

test('a plain site: £10 × 3 screens = £30.00, no checks', () => {
  const r = run('2026-11', [site('A')]);
  assert.equal(r.lines.length, 1);
  assert.equal(r.lines[0].amount_pence, 3000);
  assert.equal(r.lines[0].job_name, 'Test Job');
  assert.equal(r.lines[0].rate_label, 'Test £10 a screen');
  assert.equal(r.total, 3000);
  assert.deepEqual(r.checks, []);
});

test('Needs review and a missing job block locking', () => {
  const r = run('2026-11', [
    site('A', { needs_review: true, review_reasons: ['Check the screens'] }),
    site('B', {}, [term({ job_id: null })]),
  ]);
  const kinds = r.checks.map((c) => `${c.kind}:${c.severity}`).sort();
  assert.deepEqual(kinds, ['missing:block', 'needs_review:block']);
  assert.match(r.checks.find((c) => c.kind === 'missing').message, /No billing job/);
});

test('£0 for an active site is a warning; seasonal £0 is not', () => {
  const r = run('2026-11', [
    site('A', {}, [term({ rate_card_id: 'free' })]),
    site('B', {}, [term({ charging_months: [5, 6, 7, 8, 9, 10] })]),
  ]);
  assert.deepEqual(r.checks.map((c) => c.kind), ['zero']);
  assert.equal(r.checks[0].billing_site_id, 'A');
});

test('a big change is a warning; the days in the month alone are not', () => {
  const steady = run('2026-11', [site('A')]);
  assert.equal(steady.checks.length, 0, 'Oct (31 days) to Nov (30 days), per screen monthly: no change');
  const grown = run('2026-11', [site('A', {}, [term(), term({ effective_from: '2026-11-01', billable_screens: 6, installed_screens: 6 })])]);
  const c = grown.checks.find((x) => x.kind === 'big_change');
  assert.ok(c, 'flagged');
  assert.match(c.message, /\+100\.0%/);
  assert.equal(c.severity, 'warn');
});

test('possible duplicates are a warning', () => {
  const r = run('2026-11', [site('A', { site_name: 'The Mill Ltd.' }), site('B', { site_name: 'Mill' })]);
  assert.deepEqual(r.checks.map((c) => c.kind), ['duplicate']);
  assert.equal(looseKey('The Mill Ltd.'), looseKey('mill'));
});

test('completed projects not on the list are a warning', () => {
  const r = run('2026-11', [site('A')], { projectIssues: [{ project_reference: 'TP-1', project_title: 'Test project', site_name: 'Test Site Z', message: 'Not on the billing list.' }] });
  assert.equal(r.checks.length, 1);
  assert.equal(r.checks[0].kind, 'unbilled_project');
  assert.match(r.checks[0].message, /TP-1/);
});

test('a site ended in October gets a £0 line in November showing the drop', () => {
  const r = run('2026-11', [site('A', { end_date: '2026-10-31', end_reason: 'Closed' })]);
  assert.equal(r.lines.length, 1);
  assert.equal(r.lines[0].amount_pence, 0);
  assert.equal(r.lines[0].changes.buckets.ended, -3000);
  assert.equal(run('2026-12', [site('A', { end_date: '2026-10-31' })]).lines.length, 0, 'and nothing after that');
});

test('a site not started yet gets no line', () => {
  assert.equal(run('2026-11', [site('A', { start_date: '2027-01-01' }, [term({ effective_from: '2027-01-01' })])]).lines.length, 0);
});

// ---------- locked months and adjustments ----------

const lockedOct = [{ month: '2026-10', lines: [{ billing_site_id: 'A', amount_pence: 3000 }] }];

test('a locked month that now works out differently gets a suggested adjustment, which blocks locking', () => {
  // October was locked at 3 screens (£30); it's since been corrected to 4.
  const corrected = site('A', {}, [term({ billable_screens: 4, installed_screens: 4 })]);
  const r = run('2026-11', [corrected], { lockedRuns: lockedOct });
  assert.equal(r.suggestions.length, 1);
  assert.equal(r.suggestions[0].amount_pence, 1000);
  assert.equal(r.suggestions[0].relates_to_month, '2026-10');
  assert.equal(r.suggestions[0].id, null);
  assert.ok(r.checks.some((c) => c.kind === 'adjustment_pending' && c.severity === 'block'));
  // The change from last month compares with what October was actually
  // billed, so the parts still add up.
  const c = r.lines[0].changes;
  assert.equal(c.lastMonth, 3000);
  assert.equal(c.thisMonth, 4000);
  assert.equal(Object.values(c.buckets).reduce((n, v) => n + v, 0), c.total);
  assert.equal(c.total, 1000);
});

test('once approved, the adjustment counts in the total and is not suggested again', () => {
  const corrected = site('A', {}, [term({ billable_screens: 4, installed_screens: 4 })]);
  const adjustments = [{ id: 'adj1', billing_site_id: 'A', apply_month: '2026-11', relates_to_month: '2026-10', amount_pence: 1000, status: 'approved', reason: 'x' }];
  const r = run('2026-11', [corrected], { lockedRuns: lockedOct, adjustments });
  assert.equal(r.suggestions.length, 0);
  assert.equal(r.adjustmentsTotal, 1000);
  assert.equal(r.total, 4000 + 1000);
  assert.ok(!r.checks.some((c) => c.kind === 'adjustment_pending'));
  const job = r.byJob[0];
  assert.equal(job.buckets.adjustments, 1000);
  assert.equal(job.thisMonth, 5000);
});

test('a rejected amount is not suggested again; a suggestion no longer needed is removed', () => {
  const corrected = site('A', {}, [term({ billable_screens: 4, installed_screens: 4 })]);
  const rejected = [{ id: 'adj1', billing_site_id: 'A', apply_month: '2026-11', relates_to_month: '2026-10', amount_pence: 1000, status: 'rejected', reason: 'x' }];
  assert.equal(run('2026-11', [corrected], { lockedRuns: lockedOct, adjustments: rejected }).suggestions.length, 0);

  const stale = [{ id: 'adj2', billing_site_id: 'A', apply_month: '2026-11', relates_to_month: '2026-10', amount_pence: 1000, status: 'suggested', reason: 'x' }];
  const r = run('2026-11', [site('A')], { lockedRuns: lockedOct, adjustments: stale });
  assert.deepEqual(r.remove, ['adj2']);
  assert.ok(!r.checks.some((c) => c.kind === 'adjustment_pending'));
});

test('a rate change after a month is locked leaves that month alone and suggests the difference', () => {
  const cards = { ten: { ...CARDS.ten, versions: [{ effective_from: '2020-01-01', per_screen_pence: 1200 }] } };
  const r = computeRun({ month: '2026-11', sites: [site('A')], rateCards: cards, jobs: JOBS, lockedRuns: lockedOct });
  assert.equal(r.lines[0].amount_pence, 3600);
  assert.equal(r.suggestions[0].amount_pence, 600, 'October stays £30.00 as locked; the £6.00 difference is only suggested');
});

// ---------- helpers ----------

test('the fingerprint changes when an amount or a check changes', () => {
  const a = run('2026-11', [site('A')]);
  const b = run('2026-11', [site('A', {}, [term({ billable_screens: 4 })])]);
  assert.equal(runFingerprint(a.lines, a.checks), runFingerprint(a.lines, a.checks));
  assert.notEqual(runFingerprint(a.lines, a.checks), runFingerprint(b.lines, b.checks));
});

test('summariseByJob works from saved lines', () => {
  const r = run('2026-11', [site('A'), site('B', {}, [term({ job_id: null })])]);
  const jobs = summariseByJob(r.lines);
  assert.deepEqual(jobs.map((j) => j.job_name), ['Test Job', 'No job']);
  assert.equal(monthLabel('2027-01'), 'Jan 2027');
});
