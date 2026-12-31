// The fee calculation against the fake-data workbook's expected answers:
// 150 invented sites, September 2026 to February 2027, to the penny.
// Jobs appear only as their invented TJ- references.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { monthCharge, monthChanges, sumPence } from '../lib/cmsBilling.js';

const fx = JSON.parse(readFileSync(new URL('./fixtures/cmsDummy.json', import.meta.url), 'utf8'));
const billed = fx.sites.filter((s) => !s.sectorOff);
const inputOf = (s) => ({ site: s.site, terms: s.terms, rateCards: fx.rateCards });

function charge(s, month) {
  return s.sectorOff ? 0 : monthCharge(inputOf(s), month).pence;
}

test('every site line matches, every month', () => {
  const wrong = [];
  for (const s of fx.sites) {
    for (const m of fx.months) {
      const got = charge(s, m);
      const want = fx.expectedBySite[s.id][m];
      if (got !== want) wrong.push(`${s.id} ${m}: got ${got}p, expected ${want}p`);
    }
  }
  assert.deepEqual(wrong, []);
});

test('every job total and the grand total match, every month', () => {
  const wrong = [];
  for (const m of fx.months) {
    const lines = billed.map((s) => ({ job: s.job, amount_pence: charge(s, m) }));
    for (const [job, want] of Object.entries(fx.expectedByJob)) {
      const got = sumPence(job === 'ALL' ? lines : lines.filter((l) => l.job === job));
      if (got !== want[m]) wrong.push(`${job} ${m}: got ${got}p, expected ${want[m]}p`);
    }
  }
  assert.deepEqual(wrong, []);
});

test('what changed, by job and month, matches the expected breakdown', () => {
  const wrong = [];
  for (const row of fx.expectedChanges) {
    const sites = billed.filter((s) => row.job === 'ALL' || s.job === row.job);
    const sum = { last: 0, this: 0, total: 0, new: 0, endedOrHold: 0, days: 0, screens: 0, rates: 0, seasonalAnnual: 0 };
    for (const s of sites) {
      const c = monthChanges(inputOf(s), row.month);
      sum.last += c.lastMonth;
      sum.this += c.thisMonth;
      sum.total += c.total;
      sum.new += c.buckets.new;
      sum.endedOrHold += c.buckets.ended + c.buckets.other;
      sum.days += c.buckets.days;
      sum.screens += c.buckets.screens;
      sum.rates += c.buckets.rates;
      sum.seasonalAnnual += c.buckets.seasonal + c.buckets.annual;
    }
    for (const k of Object.keys(sum)) {
      if (sum[k] !== row[k]) wrong.push(`${row.month} ${row.job} ${k}: got ${sum[k]}p, expected ${row[k]}p`);
    }
  }
  assert.deepEqual(wrong, []);
});
