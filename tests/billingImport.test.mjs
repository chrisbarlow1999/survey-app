// Importing sites (lib/billingImport.js): every "bad row" from the fake-data
// workbook is caught, and good rows become the records the database takes.
// Fake data only.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkImport, parseDate, findColumns, IMPORT_COLUMNS, siteKey } from '../lib/billingImport.js';

const REF = {
  clients: [{ id: 'c1', name: 'TEST Client' }, { id: 'c2', name: 'TEST Other Client' }],
  sectors: [
    { id: 's1', name: 'TEST Workplace & HE', client_id: 'c1' },
    { id: 's2', name: 'TEST Eurest', client_id: 'c1' },
    { id: 's3', name: 'TEST Chartwells', client_id: 'c1' },
  ],
  jobs: [{ id: 'j1', name: 'TEST Job One' }],
  rateCards: [{ id: 'rA', name: 'TEST Annual by screens' }, { id: 'rB', name: 'TEST Per screen standard' }],
  existingSites: [
    { id: 'e9', client_id: 'c1', site_name: 'TEST Inkwellfield Court' },
    { id: 'e10', client_id: 'c1', site_name: 'TEST Dapplegate House' },
  ],
};

const HEAD = ['Site', 'Client', 'Sector', 'Billing job', 'Rate card', 'Billable screens', 'Billing start', 'Billing end', 'End reason'];
const row = (site, sector, card, screens, start, end = '', endReason = '') =>
  [site, 'TEST Client', sector, 'TEST Job One', card, screens, start, end, endReason];

// The workbook's "Bad rows" sheet (TX-01 to TX-10), with its rate card codes
// turned into names and its Excel day numbers kept as they come from a CSV.
const BAD = [
  ['TX-01', row('TEST Broken Row One', 'TEST Nowhere', 'TEST Per screen standard', '3', '46023'), /no sector called "TEST Nowhere"/],
  ['TX-02', row('TEST Broken Row Two', 'TEST Workplace & HE', 'RC-Z', '3', '46023'), /No rate card called "RC-Z"/],
  ['TX-03', row('TEST Broken Row Three', 'TEST Eurest', 'TEST Per screen standard', '', '46023'), /No billable screen count/],
  ['TX-04', row('TEST Broken Row Four', 'TEST Eurest', 'TEST Per screen standard', '-2', '46023'), /must be a whole number/],
  ['TX-05', row('TEST Inkwellfield Court', 'TEST Workplace & HE', 'TEST Annual by screens', '11', '45627'), /Already on the billing list/],
  ['TX-06', row('  TEST DAPPLEGATE HOUSE ', 'TEST Workplace & HE', 'TEST Annual by screens', '9', '45748'), /Already on the billing list as "TEST Dapplegate House"/],
  ['TX-07', row('TEST Broken Row Seven', 'TEST Chartwells', 'TEST Per screen standard', '2', '46174', '46112', 'Closed'), /end is before the billing start/],
  ['TX-08', row('', 'TEST Chartwells', 'TEST Per screen standard', '2', '46174'), /No site name/],
  ['TX-09', row('TEST Broken Row Nine', 'TEST Chartwells', 'TEST Per screen standard', '2', 'Mid November'), /"Mid November" isn't a date/],
];

test('every bad row from the workbook is refused, with the right reason', () => {
  const result = checkImport([HEAD, ...BAD.map((b) => b[1])], REF);
  assert.equal(result.headerFound, true);
  assert.equal(result.rows.length, BAD.length);
  BAD.forEach(([id, , reason], i) => {
    const r = result.rows[i];
    assert.equal(r.record, null, `${id} should not be importable`);
    assert.ok(r.errors.some((e) => reason.test(e)), `${id}: expected ${reason}, got ${JSON.stringify(r.errors)}`);
  });
});

test('TX-10: a name like a formula is kept as plain text, with a warning', () => {
  const result = checkImport([HEAD, row('=1+1', 'TEST Chartwells', 'TEST Per screen standard', '2', '46174')], REF);
  const r = result.rows[0];
  assert.equal(r.errors.length, 0);
  assert.equal(r.record.site_name, '=1+1');
  assert.ok(r.warnings.some((w) => /plain text/.test(w)));
});

test('a good row becomes a site and its screens/rate, starting in Needs review (set by the database)', () => {
  const result = checkImport([HEAD, row('TEST New Site', 'TEST Eurest', 'test per-screen standard', '4', '01/11/2026')], REF);
  const r = result.rows[0];
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.record, {
    client_id: 'c1', sector_id: 's2', site_name: 'TEST New Site', cost_centre: null,
    start_date: '2026-11-01', end_date: null, end_reason: null, notes: null,
    terms: [{
      installed_screens: null, billable_screens: 4, screens_reason: null, job_id: 'j1', rate_card_id: 'rB',
      custom_monthly_pence: null, custom_reason: null, charging_months: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
      frequency: 'monthly', billing_month: null, effective_from: '2026-11-01', status: 'active', change_reason: 'Imported',
    }],
  });
});

test('the same site twice in one file: the second is refused', () => {
  const result = checkImport([HEAD,
    row('TEST Twin', 'TEST Eurest', 'TEST Per screen standard', '1', '2026-11-01'),
    row('test  twin', 'TEST Eurest', 'TEST Per screen standard', '1', '2026-11-01'),
  ], REF);
  assert.ok(result.rows[0].record);
  assert.equal(result.rows[1].record, null);
  assert.match(result.rows[1].errors[0], /same site as row 2/);
});

test('a very similar name is a warning, not a refusal', () => {
  const result = checkImport([HEAD, row('The TEST Dapplegate House Ltd', 'TEST Workplace & HE', 'TEST Annual by screens', '3', '2026-11-01')], REF);
  assert.ok(result.rows[0].record);
  assert.ok(result.rows[0].warnings.some((w) => /Very like "TEST Dapplegate House"/.test(w)));
});

test('the template columns: custom amounts, seasons, annual billing and on hold', () => {
  const head = IMPORT_COLUMNS.map((c) => c.header);
  const cells = Object.fromEntries(IMPORT_COLUMNS.map((c) => [c.key, '']));
  Object.assign(cells, {
    site: 'TEST Seasonal Kiosk', client: 'TEST Client', billable: '2', installed: '3', screens_reason: 'One screen is a spare',
    custom: '£100', custom_reason: 'Agreed flat fee', start: '2026-05-01', months: 'May - Oct', hold_from: '2026-12-01',
  });
  const r = checkImport([head, IMPORT_COLUMNS.map((c) => cells[c.key])], REF).rows[0];
  assert.deepEqual(r.errors, []);
  assert.equal(r.record.terms.length, 2);
  assert.equal(r.record.terms[0].custom_monthly_pence, 10000);
  assert.deepEqual(r.record.terms[0].charging_months, [5, 6, 7, 8, 9, 10]);
  assert.equal(r.record.terms[1].status, 'on_hold');
  assert.equal(r.record.terms[1].effective_from, '2026-12-01');

  Object.assign(cells, { custom: '', custom_reason: '', rate_card: 'TEST Annual by screens', frequency: 'Annually in advance', billing_month: '', hold_from: '', months: '' });
  const annual = checkImport([head, IMPORT_COLUMNS.map((c) => cells[c.key])], REF).rows[0];
  assert.ok(annual.errors.includes('Annual billing needs an annual billing month.'));
  cells.billing_month = 'April';
  const fixed = checkImport([head, IMPORT_COLUMNS.map((c) => cells[c.key])], REF).rows[0];
  assert.deepEqual(fixed.errors, []);
  assert.equal(fixed.record.terms[0].billing_month, 4);
  assert.equal(fixed.record.terms[0].frequency, 'annual_advance');
});

test('a rate card and a custom amount together, or screens that differ with no reason, are refused', () => {
  const head = [...HEAD, 'Custom monthly amount (£)', 'Custom amount reason', 'Installed screens'];
  const r = checkImport([head, [...row('TEST Both', 'TEST Eurest', 'TEST Per screen standard', '2', '2026-11-01'), '50', 'x', '3']], REF).rows[0];
  assert.ok(r.errors.includes('Give a rate card or a custom amount, not both.'));
  assert.ok(r.errors.includes('Installed and billable screens differ: give a reason.'));
});

test('dates: UK order, ISO, Excel day numbers; nonsense refused', () => {
  assert.equal(parseDate('01/11/2026'), '2026-11-01');
  assert.equal(parseDate('1.11.26'), '2026-11-01');
  assert.equal(parseDate('2026-11-01'), '2026-11-01');
  assert.equal(parseDate('46023'), '2026-01-01');
  assert.equal(parseDate('31/02/2026'), false);
  assert.equal(parseDate('Mid November'), false);
  assert.equal(parseDate(''), null);
});

test('headings are found below a title row, and forgiving of case and (£)', () => {
  const found = findColumns([['Our sites'], [], ['SITE', 'client', 'Custom Monthly Amount', 'billing START']]);
  assert.equal(found.headerRow, 2);
  assert.deepEqual(found.cols, { site: 0, client: 1, custom: 2, start: 3 });
  assert.equal(findColumns([['nothing', 'here']]), null);
  assert.equal(siteKey('  TEST  DAPPLEGATE HOUSE '), 'test dapplegate house');
});
