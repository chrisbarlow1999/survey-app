// CMS billing: loading and labelling (migration 075). The money itself is
// worked out in lib/cmsBilling.js; this is everything around it the pages
// share, so the list, the site page and the monthly run agree on what a
// site's status is and what's missing from it.

import { RATE_TYPES, ukDate, monthCharge } from './cmsBilling.js';
import { fetchAll } from './fetchAll.js';

export const SITE_STATUSES = {
  needs_review: { label: 'Needs review', tone: 'warn' },
  active: { label: 'Active', tone: 'done' },
  on_hold: { label: 'On hold', tone: 'open' },
  ended: { label: 'Ended', tone: 'open' },
};

export const TERM_STATUSES = {
  active: 'Active',
  on_hold: 'On hold',
  ended: 'Ended',
};

export const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const ALL_MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

export function todayUk() {
  return ukDate(new Date());
}

export function sortTerms(terms) {
  return [...(terms || [])].sort((a, b) => (a.effective_from < b.effective_from ? -1 : a.effective_from > b.effective_from ? 1 : 0));
}

// The term in force on a date, or the first one if none has started yet (so a
// site starting next month still shows what it will be charged).
export function termOn(terms, iso) {
  const sorted = sortTerms(terms);
  let found = null;
  for (const t of sorted) {
    if (t.effective_from <= iso) found = t;
    else break;
  }
  return found || sorted[0] || null;
}

// One status for the list: Needs review wins, then an end date that has
// passed, then the status of the term in force today.
export function siteStatus(site, terms, today = todayUk()) {
  if (site.needs_review) return 'needs_review';
  if (site.end_date && site.end_date < today) return 'ended';
  const t = termOn(terms, today);
  if (!t) return 'needs_review';
  return t.status;
}

// What stops a term being billed, in plain English. Empty when complete.
export function termGaps(term, rateCardMap) {
  if (!term) return ['No screens, rate or job set'];
  const out = [];
  if (!term.job_id) out.push('No billing job');
  const card = term.rate_card_id ? rateCardMap?.[term.rate_card_id] : null;
  if (term.custom_monthly_pence == null && !card) out.push('No rate card or custom amount');
  if (card && !(card.versions || []).length) out.push('The rate card has no price yet');
  const needsScreens = term.custom_monthly_pence == null && card && RATE_TYPES[card.rate_type]?.screens;
  if (needsScreens && term.billable_screens == null) out.push('No billable screen count');
  return out;
}

// Rate cards with their versions, keyed by id: the shape monthCharge wants.
export async function loadRateCards(supabase) {
  const [{ data: cards, error }, { data: versions }] = await Promise.all([
    supabase.from('rate_cards').select('id, name, rate_type, active, created_at').order('name', { ascending: true }),
    fetchAll(() => supabase.from('rate_card_versions')
      .select('id, rate_card_id, effective_from, fixed_pence, per_screen_pence, annual_method, change_reason, created_at')
      .order('effective_from', { ascending: true }).order('id', { ascending: true })),
  ]);
  const map = {};
  for (const c of cards || []) map[c.id] = { ...c, versions: [] };
  for (const v of versions || []) map[v.rate_card_id]?.versions.push(v);
  return { cards: (cards || []).map((c) => map[c.id]), map, error };
}

// The price a rate card charges today, in words: "£10.00 a screen a month".
export function currentPriceText(card, today = todayUk(), formatPence) {
  const versions = card?.versions || [];
  let v = null;
  for (const x of versions) if (x.effective_from <= today) v = x;
  if (!v) v = versions[0];
  if (!v) return 'No price yet';
  const fixed = formatPence(v.fixed_pence);
  const per = formatPence(v.per_screen_pence);
  const method = v.annual_method === 'twelfths' ? ', twelfths' : ', by days';
  switch (card.rate_type) {
    case 'per_screen_monthly': return `${per} a screen a month`;
    case 'per_site_monthly': return `${fixed} a site a month`;
    case 'annual_screens': return `${fixed} + ${per} a screen, a year${method}`;
    case 'annual_fixed': return `${fixed} a year${method}`;
    default: return '—';
  }
}

// Every site with its terms, status, gaps and this month's charge: what the
// list shows and filters on.
export async function loadBillingList(supabase) {
  const today = todayUk();
  const month = today.slice(0, 7);
  const [sitesRes, termsRes, rate, jobsRes, sectorsRes] = await Promise.all([
    fetchAll(() => supabase.from('billing_sites')
      .select('id, client_id, sector_id, site_name, areas, cost_centre, start_date, end_date, end_reason, needs_review, review_reasons, source, notes, created_at, clients(name)')
      .order('site_name', { ascending: true }).order('id', { ascending: true })),
    fetchAll(() => supabase.from('billing_site_terms').select('*').order('id', { ascending: true })),
    loadRateCards(supabase),
    supabase.from('billing_jobs').select('id, name, reference, active').order('name', { ascending: true }),
    supabase.from('client_sectors').select('id, name, client_id').order('name', { ascending: true }),
  ]);

  const termsBySite = {};
  for (const t of termsRes.data || []) (termsBySite[t.billing_site_id] ||= []).push(t);

  const jobMap = Object.fromEntries((jobsRes.data || []).map((j) => [j.id, j]));
  const sectorMap = Object.fromEntries((sectorsRes.data || []).map((s) => [s.id, s]));

  const rows = (sitesRes.data || []).map((site) => {
    const terms = sortTerms(termsBySite[site.id]);
    const current = termOn(terms, today);
    const charge = monthCharge({ site, terms, rateCards: rate.map }, month);
    return {
      ...site,
      client_name: site.clients?.name || null,
      sector_name: sectorMap[site.sector_id]?.name || null,
      terms,
      current,
      job: current?.job_id ? jobMap[current.job_id] || null : null,
      rate_card: current?.rate_card_id ? rate.map[current.rate_card_id] || null : null,
      status: siteStatus(site, terms, today),
      gaps: termGaps(current, rate.map),
      charge,
    };
  });

  return {
    rows,
    error: sitesRes.error || termsRes.error || rate.error || null,
    jobs: jobsRes.data || [],
    sectors: sectorsRes.data || [],
    rateCards: rate.cards,
    rateCardMap: rate.map,
    today,
    month,
  };
}

// Fields a change-history entry is worth showing, with friendly names.
const HISTORY_FIELDS = {
  site_name: 'Site', cost_centre: 'Cost centre / PO', areas: 'Areas', notes: 'Notes',
  sector_id: 'Sector', start_date: 'Start', end_date: 'End', end_reason: 'End reason',
  needs_review: 'Needs review', review_reasons: 'Review reasons',
  effective_from: 'From', installed_screens: 'Installed screens', billable_screens: 'Billable screens',
  screens_reason: 'Screens reason', job_id: 'Job', rate_card_id: 'Rate card',
  custom_monthly_pence: 'Custom amount (pence)', custom_reason: 'Custom reason', status: 'Status',
  charging_months: 'Charging months', frequency: 'Frequency', billing_month: 'Billing month',
  change_type: 'Change', screens_delta: 'Screens change', project_reference: 'Project',
  name: 'Name', reference: 'Reference', active: 'Active', rate_type: 'Type',
  fixed_pence: 'Fixed (pence)', per_screen_pence: 'Per screen (pence)', annual_method: 'Annual method',
  enabled: 'Billing on', allowed: 'Allowed', default_job_id: 'Default job', default_rate_card_id: 'Default rate card',
  start_rule: 'Start rule', auto_go_live: 'Go-live date', change_alert_pct: 'Change alert %',
};

function show(v) {
  if (v == null || v === '') return '—';
  if (Array.isArray(v)) return v.join(', ') || '—';
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  return String(v);
}

// "Billable screens: 4 → 6" lines for one history entry.
export function historyChanges(entry, names = {}) {
  const before = entry.old_row || {};
  const after = entry.new_row || {};
  const label = (v) => (names[v] ? names[v] : show(v));
  const out = [];
  for (const [key, title] of Object.entries(HISTORY_FIELDS)) {
    const a = before[key];
    const b = after[key];
    if (JSON.stringify(a ?? null) === JSON.stringify(b ?? null)) continue;
    if (entry.action === 'INSERT' && (b == null || b === '' || (Array.isArray(b) && !b.length))) continue;
    out.push(entry.action === 'INSERT' ? `${title}: ${label(b)}` : `${title}: ${label(a)} → ${label(b)}`);
  }
  return out;
}

export const HISTORY_TABLES = {
  billing_sites: 'Site',
  billing_site_terms: 'Screens, rate or status',
  billing_site_projects: 'Project link',
  billing_jobs: 'Billing job',
  rate_cards: 'Rate card',
  rate_card_versions: 'Rate card price',
  billing_sector_settings: 'Sector setting',
  billing_settings: 'Settings',
};
