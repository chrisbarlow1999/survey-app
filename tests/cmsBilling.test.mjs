// Fee calculation tests (lib/cmsBilling.js). Fake data only.
// Run with: npm test   (Node 20.19+ or 22.12+)

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  monthCharge,
  monthChanges,
  billingStartDate,
  zeroNeedsWarning,
  sumPence,
  parsePounds,
  formatPence,
  ukDate,
  termProblems,
} from '../lib/cmsBilling.js';

const ALL = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

function term(over = {}) {
  return {
    effective_from: '2020-01-01',
    billable_screens: 3,
    installed_screens: 3,
    rate_card_id: 'card',
    custom_monthly_pence: null,
    status: 'active',
    charging_months: ALL,
    frequency: 'monthly',
    billing_month: null,
    ...over,
  };
}

function card(rate_type, version, name = 'Test Card') {
  return { card: { name, rate_type, versions: [{ effective_from: '2020-01-01', annual_method: 'daily', ...version }] } };
}

// Test Site A: annual by screens, £100 base + £50 a screen, 4 screens.
const annualSite = {
  site: { start_date: '2020-01-01', end_date: null },
  terms: [term({ billable_screens: 4, installed_screens: 4 })],
  rateCards: card('annual_screens', { fixed_pence: 10000, per_screen_pence: 5000 }),
};

test('annual by screens, 31-day month', () => {
  assert.equal(monthCharge(annualSite, '2026-10').pence, 2548);
});

test('annual by screens, 30-day month', () => {
  assert.equal(monthCharge(annualSite, '2026-11').pence, 2466);
});

test('annual by screens, 28-day February', () => {
  assert.equal(monthCharge(annualSite, '2027-02').pence, 2301);
});

test('leap-year February still divides by 365', () => {
  // £300 ÷ 365 × 29 = £23.835… → £23.84
  assert.equal(monthCharge(annualSite, '2028-02').pence, 2384);
});

test('annual twelfths: equal monthly amounts', () => {
  const site = {
    ...annualSite,
    rateCards: card('annual_screens', { fixed_pence: 10000, per_screen_pence: 5000, annual_method: 'twelfths' }),
  };
  assert.equal(monthCharge(site, '2026-10').pence, 2500);
  assert.equal(monthCharge(site, '2027-02').pence, 2500);
});

const growingSite = {
  ...annualSite,
  terms: [
    term({ billable_screens: 4, installed_screens: 4 }),
    term({ effective_from: '2026-11-01', billable_screens: 6, installed_screens: 6 }),
  ],
};

test('4 to 6 screens on 1 November', () => {
  assert.equal(monthCharge(growingSite, '2026-10').pence, 2548);
  assert.equal(monthCharge(growingSite, '2026-11').pence, 3288);
});

test('what changed, October to November', () => {
  const c = monthChanges(growingSite, '2026-11');
  assert.equal(c.buckets.days, -82);
  assert.equal(c.buckets.screens, 822);
  assert.equal(c.buckets.rates, 0);
  assert.equal(c.total, 740);
  assert.equal(c.total, c.thisMonth - c.lastMonth);
});

test('£10 per screen monthly, 3 screens, every month', () => {
  const site = { site: { start_date: '2020-01-01' }, terms: [term()], rateCards: card('per_screen_monthly', { per_screen_pence: 1000 }) };
  for (const m of ['2026-01', '2026-02', '2026-04', '2026-12', '2028-02']) {
    assert.equal(monthCharge(site, m).pence, 3000, m);
  }
});

test('per site monthly £25, whatever the screen count', () => {
  const rateCards = card('per_site_monthly', { fixed_pence: 2500 });
  const three = { site: { start_date: '2020-01-01' }, terms: [term({ billable_screens: 3 })], rateCards };
  const five = { site: { start_date: '2020-01-01' }, terms: [term({ billable_screens: 5 })], rateCards };
  assert.equal(monthCharge(three, '2026-10').pence, 2500);
  assert.equal(monthCharge(five, '2026-10').pence, 2500);
});

test('custom £100 a month, May to October only', () => {
  const site = {
    site: { start_date: '2020-01-01' },
    terms: [term({ rate_card_id: null, custom_monthly_pence: 10000, custom_reason: 'Test', charging_months: [5, 6, 7, 8, 9, 10] })],
    rateCards: {},
  };
  assert.equal(monthCharge(site, '2026-10').pence, 10000);
  const nov = monthCharge(site, '2026-11');
  assert.equal(nov.pence, 0);
  assert.equal(zeroNeedsWarning(nov), false);
  assert.equal(monthChanges(site, '2026-11').buckets.seasonal, -10000);
});

test('site ended 31 August', () => {
  const site = { site: { start_date: '2020-01-01', end_date: '2026-08-31' }, terms: [term()], rateCards: card('per_screen_monthly', { per_screen_pence: 1000 }) };
  assert.equal(monthCharge(site, '2026-08').pence, 3000);
  const sep = monthCharge(site, '2026-09');
  assert.equal(sep.pence, 0);
  assert.equal(sep.reason, 'ended');
  assert.equal(monthChanges(site, '2026-09').buckets.ended, -3000);
});

test('completed 14 March, default start setting: first charge in April', () => {
  const start = billingStartDate('2027-03-14');
  assert.equal(start, '2027-04-01');
  const site = { site: { start_date: start }, terms: [term({ effective_from: start })], rateCards: card('per_screen_monthly', { per_screen_pence: 1000 }) };
  assert.equal(monthCharge(site, '2027-03').pence, 0);
  assert.equal(monthCharge(site, '2027-04').pence, 3000);
  assert.equal(monthChanges(site, '2027-04').buckets.new, 3000);
});

test('other start settings', () => {
  assert.equal(billingStartDate('2027-03-14', 'same_month_full'), '2027-03-01');
  assert.equal(billingStartDate('2027-03-14', 'same_month_days'), '2027-03-14');
  assert.equal(billingStartDate('2027-12-02'), '2028-01-01');
});

test('starting mid-month by days charges the days', () => {
  // £10 × 3 screens × 18/31 days = £17.419… → £17.42
  const site = { site: { start_date: '2027-03-14' }, terms: [term({ effective_from: '2027-03-14' })], rateCards: card('per_screen_monthly', { per_screen_pence: 1000 }) };
  assert.equal(monthCharge(site, '2027-03').pence, 1742);
});

test('a price change never touches earlier months', () => {
  const rateCards = card('per_screen_monthly', { per_screen_pence: 1000 });
  rateCards.card.versions.push({ effective_from: '2026-11-01', per_screen_pence: 1200 });
  const site = { site: { start_date: '2020-01-01' }, terms: [term()], rateCards };
  assert.equal(monthCharge(site, '2026-10').pence, 3000);
  assert.equal(monthCharge(site, '2026-11').pence, 3600);
  assert.equal(monthChanges(site, '2026-11').buckets.rates, 600);
});

test('on hold charges nothing, and is expected', () => {
  const site = { site: { start_date: '2020-01-01' }, terms: [term({ status: 'on_hold' })], rateCards: card('per_screen_monthly', { per_screen_pence: 1000 }) };
  const r = monthCharge(site, '2026-10');
  assert.equal(r.pence, 0);
  assert.equal(zeroNeedsWarning(r), false);
});

test('missing rate or screens is flagged, not charged', () => {
  const noRate = { site: { start_date: '2020-01-01' }, terms: [term({ rate_card_id: null })], rateCards: {} };
  const r1 = monthCharge(noRate, '2026-10');
  assert.equal(r1.reason, 'missing_rate');
  assert.equal(zeroNeedsWarning(r1), true);
  const noScreens = { site: { start_date: '2020-01-01' }, terms: [term({ billable_screens: null })], rateCards: card('per_screen_monthly', { per_screen_pence: 1000 }) };
  assert.equal(monthCharge(noScreens, '2026-10').reason, 'missing_screens');
});

test('annual in advance falls in its billing month only', () => {
  const site = {
    site: { start_date: '2020-01-01' },
    terms: [term({ frequency: 'annual_advance', billing_month: 4 })],
    rateCards: card('per_screen_monthly', { per_screen_pence: 1000 }),
  };
  assert.equal(monthCharge(site, '2027-04').pence, 36000);
  const may = monthCharge(site, '2027-05');
  assert.equal(may.pence, 0);
  assert.equal(zeroNeedsWarning(may), false);
});

test('a total equals the sum of its lines, to the penny', () => {
  // Three sites at £0.01 a month for 15 days of a 31-day month: each line is
  // 0.48p, rounded to 0p. Adding the exact amounts first would give 1p, a
  // total no line adds up to. The rounded lines are what's added.
  const rateCards = card('per_site_monthly', { fixed_pence: 1 });
  const site = { site: { start_date: '2026-10-17' }, terms: [term()], rateCards };
  const lines = [1, 2, 3].map(() => ({ amount_pence: monthCharge(site, '2026-10').pence }));
  assert.deepEqual(lines.map((l) => l.amount_pence), [0, 0, 0]);
  assert.equal(sumPence(lines), 0);
});

test('pounds typed by finance become exact pence', () => {
  assert.equal(parsePounds('25.48'), 2548);
  assert.equal(parsePounds('£1,025'), 102500);
  assert.equal(parsePounds('0.1'), 10);
  assert.equal(parsePounds('-3.5'), -350);
  assert.equal(parsePounds('12.345'), null);
  assert.equal(parsePounds('abc'), null);
  assert.equal(formatPence(2548), '£25.48');
});

test('the month a moment falls in is decided on UK time', () => {
  // 23:30 UTC on 31 March 2027 is 00:30 on 1 April in the UK (BST).
  assert.equal(ukDate('2027-03-31T23:30:00Z'), '2027-04-01');
  // In winter the UK is on UTC.
  assert.equal(ukDate('2027-01-31T23:30:00Z'), '2027-01-31');
});

test('billable screens that differ need a reason', () => {
  assert.equal(termProblems(term({ installed_screens: 4, billable_screens: 3 })).length, 1);
  assert.equal(termProblems(term({ installed_screens: 4, billable_screens: 3, screens_reason: 'One is a spare' })).length, 0);
});
