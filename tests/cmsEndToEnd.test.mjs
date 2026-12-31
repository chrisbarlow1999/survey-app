// End to end, the parts the app works out (phase 6): a fake project
// completes, its site starts billing the month after, the month is drafted
// and locked, a mistake is found and corrected, the next month suggests the
// adjustment, and the export adds up. The database's half (completion,
// locking, permissions) is checked by scripts/cms-billing-end-to-end-check.sql.
// Fake data only: "Test Site A" at £10 a screen.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { billingStartDate, ukDate } from '../lib/cmsBilling.js';
import { computeRun } from '../lib/billingRun.js';
import { buildExport, linesCsv } from '../lib/billingExportRows.js';

const CARDS = { ten: { name: 'Test £10 a screen', rate_type: 'per_screen_monthly', versions: [{ effective_from: '2020-01-01', per_screen_pence: 1000 }] } };
const JOBS = { j1: { name: 'Test Job', reference: 'TJ-1' } };
const ALL = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

test('from a completed project to a locked bill, a correction and the export', () => {
  // 1. The project is completed late in the evening of 14 March (in March
  //    the UK is on GMT, so 23:30 UTC is still the 14th).
  const completed = ukDate('2027-03-14T23:30:00Z');
  assert.equal(completed, '2027-03-14');
  const start = billingStartDate(completed, 'next_month');
  assert.equal(start, '2027-04-01', 'first charge in April');

  // 2. What the database creates for it: one site, 4 screens.
  const siteA = {
    id: 'A', client_id: 'c1', sector_id: 's1', site_name: 'Test Site A', start_date: start, end_date: null,
    needs_review: false, review_reasons: [],
    terms: [{ effective_from: start, billable_screens: 4, installed_screens: 4, job_id: 'j1', rate_card_id: 'ten', custom_monthly_pence: null, status: 'active', charging_months: ALL, frequency: 'monthly' }],
  };
  const base = { rateCards: CARDS, jobs: JOBS, sectorEnabled: { s1: true } };

  // 3. March: nothing (not started).
  assert.equal(computeRun({ ...base, month: '2027-03', sites: [siteA] }).lines.length, 0);

  // 4. April: drafted, £40.00, no problems, so it can be locked.
  const april = computeRun({ ...base, month: '2027-04', sites: [siteA] });
  assert.equal(april.total, 4000);
  assert.deepEqual(april.checks, []);
  assert.equal(april.lines[0].changes.buckets.new, 4000, 'shown as a new site');
  const lockedApril = { month: '2027-04', lines: april.lines.map((l) => ({ billing_site_id: l.billing_site_id, amount_pence: l.amount_pence })) };

  // 5. After locking, finance finds it really has 5 screens from 1 April.
  const corrected = { ...siteA, terms: [{ ...siteA.terms[0], billable_screens: 5, installed_screens: 5 }] };

  // 6. May: £50.00, plus a suggested +£10.00 for April, which blocks locking.
  const may = computeRun({ ...base, month: '2027-05', sites: [corrected], lockedRuns: [lockedApril] });
  assert.equal(may.linesTotal, 5000);
  assert.equal(may.suggestions.length, 1);
  assert.equal(may.suggestions[0].amount_pence, 1000);
  assert.equal(may.suggestions[0].relates_to_month, '2027-04');
  assert.ok(may.checks.some((c) => c.kind === 'adjustment_pending' && c.severity === 'block'));
  // Compared with April as it was locked: +£10.00, as a correction.
  assert.equal(may.lines[0].changes.lastMonth, 4000);
  assert.equal(may.lines[0].changes.total, 1000);

  // 7. Finance approves it: May is £60.00 and can be locked.
  const approved = [{ id: 'adj1', billing_site_id: 'A', apply_month: '2027-05', relates_to_month: '2027-04', amount_pence: 1000, status: 'approved', reason: may.suggestions[0].reason }];
  const mayAgain = computeRun({ ...base, month: '2027-05', sites: [corrected], lockedRuns: [lockedApril], adjustments: approved });
  assert.equal(mayAgain.total, 6000);
  assert.deepEqual(mayAgain.checks, []);
  assert.deepEqual(mayAgain.suggestions, []);

  // 8. The export: totals match to the penny, DRAFT until locked.
  const draft = buildExport({ month: '2027-05', run: { status: 'draft' }, lines: mayAgain.lines, checks: mayAgain.checks, adjustments: approved.map((a) => ({ ...a, site_name: 'Test Site A' })) });
  assert.equal(draft.linesPence + draft.adjPence, mayAgain.total);
  const summary = draft.sheets.find((s) => s.name === 'Summary');
  assert.equal(Math.round(summary.total[4] * 100), 6000);
  assert.match(linesCsv(draft), /DRAFT/);
  const locked = buildExport({ month: '2027-05', run: { status: 'locked', locked_by_name: 'Test Finance', locked_at: '2027-06-02' }, lines: mayAgain.lines, checks: [], adjustments: approved });
  assert.doesNotMatch(locked.banner[0], /DRAFT/);
});
