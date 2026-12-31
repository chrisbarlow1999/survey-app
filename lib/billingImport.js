// CMS billing: checking an import of existing sites (phase 5, migration 078).
//
// The import screen reads the spreadsheet into a grid of text (on the
// server), then this turns each row into a site and its screens/rate, with
// plain-English errors and warnings, so finance sees a preview before
// anything is saved. Rows with errors are never imported. Nothing here
// touches the database, so the tests can run it.

import { parsePounds } from './cmsBilling.js';
import { looseKey } from './billingRun.js';

// The template's columns, in order, with what each one means. The template
// (lib/billingExport.js) and the guidance sheet are built from this.
export const IMPORT_COLUMNS = [
  { key: 'site', header: 'Site', required: true, help: 'The site\'s name. One row per site; a site with several areas billed together is one row.' },
  { key: 'client', header: 'Client', required: true, help: 'Exactly as the client is named in ScreenFlow.' },
  { key: 'sector', header: 'Sector', help: 'One of that client\'s sectors in ScreenFlow. Leave blank if it has none.' },
  { key: 'job', header: 'Billing job', help: 'A billing job from Billing setup.' },
  { key: 'cost_centre', header: 'Cost centre / PO', help: 'Optional.' },
  { key: 'installed', header: 'Installed screens', help: 'Optional: whole number. If it differs from billable screens, give a reason.' },
  { key: 'billable', header: 'Billable screens', required: true, help: 'Whole number, 0 or more: the screens the client pays for.' },
  { key: 'screens_reason', header: 'Reason billable differs', help: 'Needed when installed and billable screens differ.' },
  { key: 'rate_card', header: 'Rate card', help: 'A rate card from Billing setup. Use this or a custom amount, not both.' },
  { key: 'custom', header: 'Custom monthly amount (£)', help: 'Instead of a rate card: an amount a month in pounds, excluding VAT, e.g. 120.00.' },
  { key: 'custom_reason', header: 'Custom amount reason', help: 'Needed with a custom amount.' },
  { key: 'start', header: 'Billing start', required: true, help: 'The first day it\'s charged, e.g. 01/11/2026.' },
  { key: 'end', header: 'Billing end', help: 'Optional: the last day it\'s charged. Needs an end reason.' },
  { key: 'end_reason', header: 'End reason', help: 'Needed with a billing end date.' },
  { key: 'hold_from', header: 'On hold from', help: 'Optional: the day it went on hold (not charged from then).' },
  { key: 'months', header: 'Charging months', help: 'Blank or "All" for every month, or the months it pays in, e.g. "May, Jun, Jul".' },
  { key: 'frequency', header: 'Billing frequency', help: '"Monthly" (or blank) or "Annually in advance".' },
  { key: 'billing_month', header: 'Annual billing month', help: 'For annual billing: the month the year is billed in, e.g. "April".' },
  { key: 'notes', header: 'Notes', help: 'Optional.' },
];

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

// Header text → column key, forgiving case, spacing, punctuation and "(£)".
const ALIASES = {
  site: ['site', 'sitename', 'name'],
  client: ['client', 'clientname'],
  sector: ['sector'],
  job: ['billingjob', 'job'],
  cost_centre: ['costcentrepo', 'costcentre', 'costcenter', 'po', 'costcentreorpo'],
  installed: ['installedscreens'],
  billable: ['billablescreens', 'screens'],
  screens_reason: ['reasonbillablediffers', 'screensreason'],
  rate_card: ['ratecard'],
  custom: ['custommonthlyamount', 'customamount', 'custommonthly'],
  custom_reason: ['customamountreason', 'customreason'],
  start: ['billingstart', 'start', 'startdate'],
  end: ['billingend', 'end', 'enddate'],
  end_reason: ['endreason'],
  hold_from: ['onholdfrom'],
  months: ['chargingmonths'],
  frequency: ['billingfrequency', 'frequency'],
  billing_month: ['annualbillingmonth', 'billingmonth'],
  notes: ['notes'],
};

const squash = (t) => String(t ?? '').toLowerCase().replace(/\(£\)/g, '').replace(/[^a-z0-9]/g, '');

// The same match as the billing list's site_key (migration 075).
export const siteKey = (name) => String(name ?? '').trim().replace(/\s+/g, ' ').toLowerCase();

// Finds the header row (the first of the top ten rows naming a Site column)
// and which column holds what. null if there isn't one.
export function findColumns(grid) {
  const lookup = {};
  for (const [key, names] of Object.entries(ALIASES)) for (const n of names) lookup[n] = key;
  for (let r = 0; r < Math.min(grid.length, 10); r++) {
    const cols = {};
    (grid[r] || []).forEach((cell, i) => {
      const key = lookup[squash(cell)];
      if (key && cols[key] == null) cols[key] = i;
    });
    if (cols.site != null && (cols.client != null || cols.billable != null || cols.start != null)) {
      return { headerRow: r, cols };
    }
  }
  return null;
}

function isRealDate(y, m, d) {
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}
const iso = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

// '2026-11-01', '01/11/2026', '1.11.26' (UK order) or an Excel day number.
// Returns 'YYYY-MM-DD', null for blank, or false when it isn't a date.
export function parseDate(text) {
  const t = String(text ?? '').trim();
  if (!t) return null;
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T].*)?$/.exec(t);
  if (m) {
    const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    return isRealDate(y, mo, d) ? iso(y, mo, d) : false;
  }
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/.exec(t);
  if (m) {
    const y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
    const [d, mo] = [Number(m[1]), Number(m[2])];
    return isRealDate(y, mo, d) ? iso(y, mo, d) : false;
  }
  if (/^\d{5}(\.\d+)?$/.test(t)) {
    const n = Math.floor(Number(t));
    if (n < 20000 || n > 80000) return false;
    const dt = new Date(Date.UTC(1899, 11, 30) + n * 86400000);
    return iso(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
  }
  return false;
}

function parseCount(text) {
  const t = String(text ?? '').trim();
  if (!t) return null;
  return /^\d{1,5}$/.test(t) ? Number(t) : false;
}

function parseMonth(text) {
  const t = String(text ?? '').trim().toLowerCase();
  if (!t) return null;
  if (/^\d{1,2}$/.test(t) && Number(t) >= 1 && Number(t) <= 12) return Number(t);
  const i = MONTHS.indexOf(t.slice(0, 3));
  return i >= 0 && /^[a-z]+$/.test(t) ? i + 1 : false;
}

function parseMonths(text) {
  const t = String(text ?? '').trim();
  if (!t || /^all( months)?$/i.test(t)) return [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
  const out = [];
  for (const part of t.split(/[,;/]+|\s+and\s+/i)) {
    const p = part.trim();
    if (!p) continue;
    const range = /^([a-z]+|\d{1,2})\s*(?:-|–|to)\s*([a-z]+|\d{1,2})$/i.exec(p);
    if (range) {
      const a = parseMonth(range[1]);
      const b = parseMonth(range[2]);
      if (!a || !b) return false;
      for (let x = a; ; x = (x % 12) + 1) { out.push(x); if (x === b) break; }
      continue;
    }
    const mo = parseMonth(p);
    if (!mo) return false;
    out.push(mo);
  }
  const unique = [...new Set(out)].sort((a, b) => a - b);
  return unique.length ? unique : false;
}

// Names matched ignoring case, spaces and punctuation ("CH&CO" = "Ch & Co").
function matcher(items, nameOf = (x) => x.name) {
  const map = new Map();
  for (const it of items) {
    const k = squash(nameOf(it));
    map.set(k, map.has(k) ? 'many' : it);
  }
  return (text) => {
    const k = squash(text);
    if (!k) return null;
    return map.has(k) ? map.get(k) : undefined; // undefined: not found; 'many': ambiguous
  };
}

const FORMULA_START = /^[=+\-@\t\r]/;

// ref: { clients, sectors (with client_id), jobs, rateCards, existingSites
//        ([{ id, client_id, site_name }]) }
// Returns { headerFound, rows: [{ row (spreadsheet row number), cells,
//   errors, warnings, record }] }; record is what import_billing_sites takes,
//   or null when the row has errors.
export function checkImport(grid, ref) {
  const found = findColumns(grid);
  if (!found) return { headerFound: false, rows: [] };
  const { headerRow, cols } = found;
  const get = (cells, key) => (cols[key] == null ? '' : String(cells[cols[key]] ?? '').trim());

  const findClient = matcher(ref.clients || []);
  const findJob = matcher(ref.jobs || []);
  const findCard = matcher(ref.rateCards || []);
  const sectorsByClient = {};
  for (const s of ref.sectors || []) (sectorsByClient[s.client_id] ||= []).push(s);

  const existing = new Map();
  const existingLoose = new Map();
  for (const s of ref.existingSites || []) {
    existing.set(`${s.client_id}|${siteKey(s.site_name)}`, s);
    existingLoose.set(`${s.client_id}|${looseKey(s.site_name)}`, s);
  }
  const inFile = new Map();
  const inFileLoose = new Map();

  const rows = [];
  for (let r = headerRow + 1; r < grid.length; r++) {
    const cells = grid[r] || [];
    if (!cells.some((c) => String(c ?? '').trim())) continue;
    const errors = [];
    const warnings = [];
    const v = Object.fromEntries(IMPORT_COLUMNS.map((c) => [c.key, get(cells, c.key)]));

    // Site and client
    const name = v.site.replace(/\s+/g, ' ');
    if (!name) errors.push('No site name.');
    else if (name.length > 200) errors.push('The site name is over 200 characters.');
    else if (FORMULA_START.test(name)) warnings.push('The name starts like a formula; it\'s stored as plain text, never worked out.');

    let client = null;
    if (!v.client) errors.push('No client.');
    else {
      const c = findClient(v.client);
      if (c === undefined) errors.push(`No client called "${v.client}" in ScreenFlow.`);
      else if (c === 'many') errors.push(`More than one client matches "${v.client}".`);
      else client = c;
    }

    let sector = null;
    if (v.sector && client) {
      const s = matcher(sectorsByClient[client.id] || [])(v.sector);
      if (s === undefined) errors.push(`${client.name} has no sector called "${v.sector}".`);
      else if (s === 'many') errors.push(`More than one of ${client.name}'s sectors matches "${v.sector}".`);
      else sector = s;
    } else if (v.sector && !client) {
      // reported with the client
    }

    let job = null;
    if (v.job) {
      const j = findJob(v.job);
      if (j === undefined) errors.push(`No billing job called "${v.job}" in Billing setup.`);
      else if (j === 'many') errors.push(`More than one billing job matches "${v.job}".`);
      else job = j;
    } else warnings.push('No billing job: add one when reviewing.');

    // Screens
    const billable = parseCount(v.billable);
    if (billable === null) errors.push('No billable screen count.');
    else if (billable === false) errors.push(`Billable screens "${v.billable}" must be a whole number, 0 or more.`);
    const installed = parseCount(v.installed);
    if (installed === false) errors.push(`Installed screens "${v.installed}" must be a whole number, 0 or more.`);
    if (installed != null && installed !== false && billable != null && billable !== false
        && installed !== billable && !v.screens_reason) {
      errors.push('Installed and billable screens differ: give a reason.');
    }

    // Price
    let card = null;
    if (v.rate_card) {
      const c = findCard(v.rate_card);
      if (c === undefined) errors.push(`No rate card called "${v.rate_card}" in Billing setup.`);
      else if (c === 'many') errors.push(`More than one rate card matches "${v.rate_card}".`);
      else card = c;
    }
    let custom = null;
    if (v.custom) {
      custom = parsePounds(v.custom);
      if (custom == null || custom < 0) { errors.push(`Custom amount "${v.custom}" isn't an amount in pounds, e.g. 120.00.`); custom = null; }
      else if (!v.custom_reason) errors.push('A custom amount needs a reason.');
    }
    if (v.rate_card && v.custom) errors.push('Give a rate card or a custom amount, not both.');
    if (!v.rate_card && !v.custom) warnings.push('No rate card or custom amount: add one when reviewing.');

    // Dates
    const start = parseDate(v.start);
    if (start === null) errors.push('No billing start date.');
    else if (start === false) errors.push(`Billing start "${v.start}" isn't a date. Use a date like 01/11/2026.`);
    const end = parseDate(v.end);
    if (end === false) errors.push(`Billing end "${v.end}" isn't a date. Use a date like 31/03/2027.`);
    if (end && start && end < start) errors.push('The billing end is before the billing start.');
    if (end && !v.end_reason) errors.push('A billing end date needs an end reason.');
    const hold = parseDate(v.hold_from);
    if (hold === false) errors.push(`On hold from "${v.hold_from}" isn't a date.`);
    if (hold && start && hold < start) errors.push('On hold from is before the billing start.');
    if (hold && start && hold === start) warnings.push('On hold from the first day: it will never be charged until taken off hold.');

    // Months and frequency
    const months = parseMonths(v.months);
    if (months === false) errors.push(`Charging months "${v.months}" not understood. Use "All" or months like "May, Jun, Jul".`);
    const freqText = squash(v.frequency);
    let frequency = 'monthly';
    if (!freqText || freqText === 'monthly') frequency = 'monthly';
    else if (['annuallyinadvance', 'annual', 'annually', 'yearly', 'annualinadvance'].includes(freqText)) frequency = 'annual_advance';
    else errors.push(`Billing frequency "${v.frequency}" not understood. Use "Monthly" or "Annually in advance".`);
    let billingMonth = parseMonth(v.billing_month);
    if (billingMonth === false) { errors.push(`Annual billing month "${v.billing_month}" isn't a month.`); billingMonth = null; }
    if (frequency === 'annual_advance' && !billingMonth && !errors.some((e) => e.startsWith('Annual billing month'))) {
      errors.push('Annual billing needs an annual billing month.');
    }

    if ((v.cost_centre || '').length > 100) errors.push('The cost centre / PO is over 100 characters.');
    if ((v.notes || '').length > 5000) errors.push('The notes are over 5,000 characters.');

    // Duplicates
    if (name && client) {
      const key = `${client.id}|${siteKey(name)}`;
      const loose = `${client.id}|${looseKey(name)}`;
      if (existing.has(key)) errors.push(`Already on the billing list as "${existing.get(key).site_name}".`);
      else if (inFile.has(key)) errors.push(`The same site as row ${inFile.get(key)}.`);
      else {
        if (existingLoose.has(loose)) warnings.push(`Very like "${existingLoose.get(loose).site_name}", already on the list: check it isn't the same site.`);
        else if (inFileLoose.has(loose)) warnings.push(`Very like row ${inFileLoose.get(loose)}: check it isn't the same site.`);
        inFile.set(key, r + 1);
        inFileLoose.set(loose, r + 1);
      }
    }

    let record = null;
    if (!errors.length) {
      const base = {
        installed_screens: installed ?? null,
        billable_screens: billable,
        screens_reason: v.screens_reason || null,
        job_id: job?.id || null,
        rate_card_id: card?.id || null,
        custom_monthly_pence: custom,
        custom_reason: custom != null ? v.custom_reason : null,
        charging_months: months,
        frequency,
        billing_month: frequency === 'annual_advance' ? billingMonth : null,
      };
      const terms = [{ ...base, effective_from: start, status: 'active', change_reason: 'Imported' }];
      if (hold) {
        if (hold === start) terms[0].status = 'on_hold';
        else terms.push({ ...base, effective_from: hold, status: 'on_hold', change_reason: 'Imported: on hold' });
      }
      record = {
        client_id: client.id,
        sector_id: sector?.id || null,
        site_name: name,
        cost_centre: v.cost_centre || null,
        start_date: start,
        end_date: end || null,
        end_reason: end ? v.end_reason : null,
        notes: v.notes || null,
        terms,
      };
    }
    rows.push({ row: r + 1, cells: v, errors, warnings, record });
  }
  return { headerFound: true, rows };
}
