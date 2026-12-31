// The month's export (lib/billingExportRows.js): totals equal the lines to
// the penny, money is numbers, DRAFT until locked, and nothing in a text
// field can run as a formula. Fake data only.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { computeRun } from '../lib/billingRun.js';
import { buildExport, linesCsv, exportFilename, safeText, rateUsedText } from '../lib/billingExportRows.js';

const fx = JSON.parse(readFileSync(new URL('./fixtures/cmsDummy.json', import.meta.url), 'utf8'));
const sites = fx.sites.map((s) => ({
  id: s.id, client_id: 'c', sector_id: s.sectorOff ? 'off' : 'on', site_name: s.name, ...s.site,
  terms: s.terms.map((t) => ({ ...t, job_id: t.job })),
}));
const jobs = Object.fromEntries([...new Set(fx.sites.map((s) => s.job).filter(Boolean))].map((j) => [j, { name: `Job ${j}`, reference: j }]));

function exportFor(month, run = { status: 'draft' }, adjustments = []) {
  const r = computeRun({ month, sites, rateCards: fx.rateCards, jobs, sectorEnabled: { on: true } });
  return { r, exp: buildExport({ month, run, lines: r.lines, checks: r.checks, adjustments }) };
}

const pence = (pounds) => Math.round(pounds * 100);

test('export total equals the sum of the site lines to the penny, every month', () => {
  for (const m of fx.months) {
    const { r, exp } = exportFor(m);
    const lines = exp.sheets.find((s) => s.name === 'Site lines');
    const amountCol = lines.columns.findIndex((c) => c.header.startsWith('Amount'));
    const sum = lines.rows.reduce((n, row) => n + pence(row[amountCol]), 0);
    assert.equal(pence(lines.total[amountCol]), sum, `${m}: total row`);
    assert.equal(sum, fx.expectedByJob.ALL[m], `${m}: matches the workbook`);
    const summary = exp.sheets.find((s) => s.name === 'Summary');
    assert.equal(pence(summary.total[4]), r.total, `${m}: summary grand total`);
  }
});

test('money cells are numbers, never text', () => {
  const { exp } = exportFor('2026-11');
  for (const sheet of exp.sheets) {
    sheet.columns.forEach((c, i) => {
      if (c.type !== 'money') return;
      for (const row of sheet.rows) {
        if (row[i] == null || row.length === 0) continue;
        assert.equal(typeof row[i], 'number', `${sheet.name} / ${c.header}`);
      }
    });
  }
});

test('DRAFT in the file name and at the top of every sheet until locked', () => {
  const { exp } = exportFor('2026-11');
  assert.equal(exportFilename('2026-11', false, 'xlsx'), 'CMS billing Nov 2026 DRAFT.xlsx');
  assert.equal(exportFilename('2026-11', true, 'csv'), 'CMS billing Nov 2026.csv');
  assert.match(exp.banner[0], /^DRAFT/);
  assert.match(exp.banner[1], /excluding VAT/);
  assert.equal(exp.sheets.map((s) => s.name).join(', '), 'Summary, Site lines, What changed, Checks');
  assert.match(linesCsv(exp).replace(/^\uFEFF/, ''), /^"?DRAFT/);

  const locked = exportFor('2026-11', { status: 'locked', locked_by_name: 'Test Finance', locked_at: '2026-12-02T10:00:00Z' }).exp;
  assert.doesNotMatch(locked.banner[0], /DRAFT/);
  assert.match(locked.banner[0], /Locked by Test Finance on 2026-12-02/);
  assert.match(linesCsv(locked).replace(/^\uFEFF/, ''), /^Month,/);
});

test('text that looks like a formula is never run', () => {
  assert.equal(safeText('=1+1'), "'=1+1");
  assert.equal(safeText('+44 123'), "'+44 123");
  assert.equal(safeText('-5'), "'-5");
  assert.equal(safeText('@SUM(A1)'), "'@SUM(A1)");
  assert.equal(safeText('Test Site A'), 'Test Site A');
  const exp = buildExport({
    month: '2026-11', run: { status: 'draft' }, checks: [],
    lines: [{ billing_site_id: 'x', site_name: '=HYPERLINK("http://example.invalid")', amount_pence: 1000, changes: {} }],
  });
  const csv = linesCsv(exp);
  assert.ok(csv.includes(`"'=HYPERLINK(""http://example.invalid"")"`));
  assert.ok(!/,=HYPERLINK/.test(csv));
});

test('approved adjustments are in the summary total; suggested ones are not', () => {
  const adjustments = [
    { status: 'approved', amount_pence: 1234, reason: 'Late project', site_name: 'Test Site A', relates_to_month: '2026-10-01' },
    { status: 'suggested', amount_pence: 9999, reason: 'Waiting', site_name: 'Test Site B' },
  ];
  const { r, exp } = exportFor('2026-11', { status: 'draft' }, adjustments);
  assert.equal(exp.adjPence, 1234);
  const summary = exp.sheets.find((s) => s.name === 'Summary');
  assert.equal(pence(summary.total[4]), r.linesTotal + 1234);
  assert.ok(summary.after.some((row) => row[3] === 'Late project'));
  assert.ok(!summary.after.some((row) => row[3] === 'Waiting'));
});

test('the rate used, in words', () => {
  assert.equal(rateUsedText({ rate_type: 'per_screen_monthly', per_screen_pence: 1000 }), '£10.00 a screen a month');
  assert.equal(rateUsedText({ rate_type: 'annual_screens', fixed_pence: 10000, per_screen_pence: 5000, annual_method: 'daily' }), '£100.00 + £50.00 a screen, a year, by days');
  assert.equal(rateUsedText({ rate_type: 'custom', fixed_pence: 10000 }), 'Custom £100.00 a month');
});
