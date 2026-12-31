// CMS billing: what goes in a month's export (phase 5). Builds the four
// sheets as plain rows; lib/billingExport.js writes them into Excel and the
// CSV is written here. Nothing touches the database, so the tests can check
// the totals, the DRAFT labelling and the formula protection.
//
// MONEY goes out as real numbers in pounds (pence ÷ 100), never as text.
// Totals are added up in pence first, so the total row always equals the
// lines above it to the penny.
//
// TEXT. Anything that starts like a formula (= + - @, tab, return) gets an
// apostrophe in front, so a spreadsheet shows it rather than running it.

import { formatPence, CHANGE_BUCKETS, RATE_TYPES } from './cmsBilling.js';
import { monthLabel, summariseByJob, CHECK_KINDS } from './billingRun.js';

export function safeText(v) {
  if (v == null) return '';
  const s = String(v);
  return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
}

const pounds = (pence) => (pence == null || pence === '' ? null : Number(pence) / 100);

// 'CMS billing Jan 2027.xlsx', or '... DRAFT.xlsx' until the month is locked.
export function exportFilename(month, locked, ext) {
  return `CMS billing ${monthLabel(month)}${locked ? '' : ' DRAFT'}.${ext}`;
}

// The price used, in words: "£10.00 a screen a month".
export function rateUsedText(line) {
  // No price used (a £0 line: not started, ended, on hold, not due).
  if (line.fixed_pence == null && line.per_screen_pence == null) return '';
  const fixed = formatPence(line.fixed_pence);
  const per = formatPence(line.per_screen_pence);
  const method = line.annual_method === 'twelfths' ? ', twelfths' : line.annual_method ? ', by days' : '';
  switch (line.rate_type) {
    case 'custom': return `Custom ${fixed} a month`;
    case 'per_screen_monthly': return `${per} a screen a month`;
    case 'per_site_monthly': return `${fixed} a site a month`;
    case 'annual_screens': return `${fixed} + ${per} a screen, a year${method}`;
    case 'annual_fixed': return `${fixed} a year${method}`;
    default: return '';
  }
}

const BUCKET_KEYS = Object.keys(CHANGE_BUCKETS);

// input: { month 'YYYY-MM', run (billing_runs row), lines, checks,
//          adjustments (this month's, with site_name), previousMonth label }
// Returns { banner, sheets: [{ name, columns: [{ header, type, width }],
//   rows, total? }] } with type 'text' | 'number' | 'money'.
export function buildExport({ month, run, lines, checks, adjustments = [] }) {
  const locked = run?.status === 'locked';
  const label = monthLabel(month);
  const banner = [
    locked
      ? `CMS billing, ${label}. Locked by ${run.locked_by_name || 'finance'} on ${String(run.locked_at || '').slice(0, 10)}.`
      : `DRAFT: CMS billing, ${label}. Not final until the month is locked.`,
    'Amounts are in pounds (£), excluding VAT.',
  ];

  const approved = adjustments.filter((a) => a.status === 'approved');
  const byJob = summariseByJob(lines, approved);
  const linesPence = lines.reduce((n, l) => n + Number(l.amount_pence || 0), 0);
  const adjPence = approved.reduce((n, a) => n + Number(a.amount_pence || 0), 0);
  const sumJobs = (f) => byJob.reduce((n, j) => n + f(j), 0);

  const summary = {
    name: 'Summary',
    columns: [
      { header: 'Billing job', type: 'text', width: 32 },
      { header: 'Job reference', type: 'text', width: 16 },
      { header: 'Sites', type: 'number', width: 8 },
      { header: 'Screens', type: 'number', width: 9 },
      { header: `${label} (£, ex VAT)`, type: 'money', width: 18 },
      { header: 'Last month (£, ex VAT)', type: 'money', width: 18 },
      { header: 'Change (£)', type: 'money', width: 14 },
    ],
    rows: byJob.map((j) => [j.job_name, j.job_reference, j.sites, j.screens, pounds(j.thisMonth), pounds(j.lastMonth), pounds(j.change)]),
    total: ['Grand total', '', sumJobs((j) => j.sites), sumJobs((j) => j.screens),
      pounds(sumJobs((j) => j.thisMonth)), pounds(sumJobs((j) => j.lastMonth)), pounds(sumJobs((j) => j.change))],
    after: [
      [],
      ['Site lines', '', '', '', pounds(linesPence)],
      ['Approved adjustments', '', '', '', pounds(adjPence)],
      [`Total for ${label}`, '', '', '', pounds(linesPence + adjPence)],
      ...(approved.length ? [[], ['Adjustments', 'Site', 'Corrects', 'Reason', 'Amount (£)']] : []),
      ...approved.map((a) => ['', a.site_name || '', a.relates_to_month ? monthLabel(String(a.relates_to_month).slice(0, 7)) : '', a.reason, pounds(a.amount_pence)]),
    ],
  };

  const siteLines = {
    name: 'Site lines',
    columns: [
      { header: 'Month', type: 'text', width: 10 },
      { header: 'Billing job', type: 'text', width: 26 },
      { header: 'Sector', type: 'text', width: 18 },
      { header: 'Client', type: 'text', width: 22 },
      { header: 'Site', type: 'text', width: 32 },
      { header: 'Cost centre / PO', type: 'text', width: 16 },
      { header: 'Billable screens', type: 'number', width: 10 },
      { header: 'Rate type', type: 'text', width: 18 },
      { header: 'Rate used', type: 'text', width: 30 },
      { header: 'Days charged', type: 'number', width: 9 },
      { header: 'Days in month', type: 'number', width: 9 },
      { header: 'Amount (£, ex VAT)', type: 'money', width: 14 },
      { header: 'How it was worked out', type: 'text', width: 60 },
    ],
    rows: lines.map((l) => [
      label, l.job_name, l.sector_name, l.client_name, l.site_name, l.cost_centre,
      l.billable_screens, l.rate_type === 'custom' ? 'Custom' : RATE_TYPES[l.rate_type]?.label || '',
      rateUsedText(l), l.days_charged, l.days_in_month, pounds(l.amount_pence), l.note,
    ]),
    total: ['Total', '', '', '', `${lines.length} lines`, '', null, '', '', null, null, pounds(linesPence), ''],
  };

  const changeCols = BUCKET_KEYS.map((k) => ({ header: `${CHANGE_BUCKETS[k]} (£)`, type: 'money', width: 14 }));
  const changed = {
    name: 'What changed',
    columns: [
      { header: 'Billing job', type: 'text', width: 28 },
      { header: 'Site', type: 'text', width: 30 },
      { header: 'Last month (£)', type: 'money', width: 14 },
      { header: `${label} (£)`, type: 'money', width: 14 },
      ...changeCols,
      { header: 'Total change (£)', type: 'money', width: 14 },
    ],
    rows: [
      ...byJob.map((j) => [j.job_name, 'All sites', pounds(j.lastMonth), pounds(j.thisMonth),
        ...BUCKET_KEYS.map((k) => pounds(j.buckets[k])), pounds(j.change)]),
      [],
      ...lines.filter((l) => Number(l.changes?.total || 0) !== 0).map((l) => {
        const c = l.changes || {};
        return [l.job_name || 'No job', l.site_name,
          pounds(Number(c.lastMonth || 0) + Number(c.adjustmentsLast || 0)),
          pounds(Number(c.thisMonth || 0) + Number(c.adjustmentsThis || 0)),
          ...BUCKET_KEYS.map((k) => pounds(c.buckets?.[k] || 0)), pounds(c.total)];
      }),
    ],
    total: ['Total', '', pounds(sumJobs((j) => j.lastMonth)), pounds(sumJobs((j) => j.thisMonth)),
      ...BUCKET_KEYS.map((k) => pounds(sumJobs((j) => j.buckets[k]))), pounds(sumJobs((j) => j.change))],
  };

  const checkSheet = {
    name: 'Checks',
    columns: [
      { header: 'Check', type: 'text', width: 30 },
      { header: 'Type', type: 'text', width: 12 },
      { header: 'Details', type: 'text', width: 70 },
      { header: 'Accepted by', type: 'text', width: 20 },
      { header: 'Accepted on', type: 'text', width: 12 },
      { header: 'Note', type: 'text', width: 50 },
    ],
    rows: (checks || []).map((c) => [
      CHECK_KINDS[c.kind]?.label || c.kind,
      c.severity === 'block' ? 'Must fix' : 'Warning',
      c.message,
      c.accepted_by_name || '',
      c.accepted_at ? String(c.accepted_at).slice(0, 10) : '',
      c.accept_note || '',
    ]),
  };
  if (!checkSheet.rows.length) checkSheet.rows.push(['No problems or warnings', '', '', '', '', '']);

  return { banner, locked, linesPence, adjPence, sheets: [summary, siteLines, changed, checkSheet] };
}

// A CSV of the site lines: the DRAFT note (if any) first, then headers and
// lines. Money as plain numbers with two decimals.
export function linesCsv(exp) {
  const sheet = exp.sheets.find((s) => s.name === 'Site lines');
  const cell = (v, type) => {
    if (v == null || v === '') return '';
    if (type === 'money') return Number(v).toFixed(2);
    if (type === 'number') return String(v);
    const s = safeText(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const out = [];
  if (!exp.locked) out.push(cell(exp.banner[0], 'text'));
  out.push(sheet.columns.map((c) => cell(c.header, 'text')).join(','));
  for (const r of sheet.rows) out.push(r.map((v, i) => cell(v, sheet.columns[i].type)).join(','));
  out.push(sheet.total.map((v, i) => cell(v, sheet.columns[i].type)).join(','));
  // Byte order mark: Excel then reads the £ signs correctly.
  return `\uFEFF${out.join('\r\n')}\r\n`;
}
