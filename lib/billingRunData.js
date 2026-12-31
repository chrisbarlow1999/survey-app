// CMS billing: loading a month's bill inputs, and saving or locking the
// draft (migration 077). The working-out itself is lib/billingRun.js.
//
// Runs in the browser as the signed-in finance user, so the billing
// permissions in the database apply to every read and write.

import { loadBillingList } from './billing';
import { computeRun, runFingerprint, monthToDate, dateToMonth } from './billingRun';
import { monthBounds, previousMonth } from './cmsBilling';
import { fetchAll } from './fetchAll';

// Locked months looked back over for corrections.
const LOOKBACK_MONTHS = 12;

function monthsBack(month, n) {
  let m = month;
  for (let i = 0; i < n; i++) m = previousMonth(m);
  return m;
}

export async function loadRunInputs(supabase, month) {
  const from = monthsBack(month, LOOKBACK_MONTHS);
  const prev = previousMonth(month);
  const [list, sectorRes, settingsRes, runsRes, adjRes, resultsRes, linksRes] = await Promise.all([
    loadBillingList(supabase),
    supabase.from('billing_sector_settings').select('sector_id, enabled'),
    supabase.from('billing_settings').select('change_alert_pct').maybeSingle(),
    supabase.from('billing_runs').select('id, month').eq('status', 'locked')
      .gte('month', monthToDate(from)).lt('month', monthToDate(month)),
    fetchAll(() => supabase.from('billing_adjustments')
      .select('id, billing_site_id, apply_month, relates_to_month, amount_pence, reason, status')
      .order('id', { ascending: true })),
    // Completed projects that couldn't be put on the list (migration 076),
    // from last month and this one.
    supabase.from('billing_project_results')
      .select('project_id, project_reference, project_title, site_name, message, created_at')
      .in('outcome', ['needs_review', 'error'])
      .is('billing_site_id', null)
      .gte('created_at', `${monthToDate(prev)}T00:00:00Z`)
      .lte('created_at', `${monthBounds(month).last}T23:59:59Z`)
      .order('created_at', { ascending: false }),
    fetchAll(() => supabase.from('billing_site_projects').select('project_id').order('id', { ascending: true })),
  ]);

  const error = list.error || sectorRes.error || settingsRes.error || runsRes.error || adjRes.error || resultsRes.error || linksRes.error;
  if (error) return { error };

  const runs = runsRes.data || [];
  let lockedRuns = [];
  if (runs.length) {
    const linesRes = await fetchAll(() => supabase.from('billing_run_lines')
      .select('run_id, billing_site_id, amount_pence')
      .in('run_id', runs.map((r) => r.id))
      .order('id', { ascending: true }));
    if (linesRes.error) return { error: linesRes.error };
    lockedRuns = runs.map((r) => ({
      month: dateToMonth(r.month),
      lines: linesRes.data.filter((l) => l.run_id === r.id),
    }));
  }

  // Projects since linked to a billing record (by hand, or completed again)
  // are sorted; only the latest problem for each project counts.
  const linked = new Set((linksRes.data || []).map((l) => l.project_id).filter(Boolean));
  const seen = new Set();
  const projectIssues = [];
  for (const r of resultsRes.data || []) {
    if (!r.project_id || linked.has(r.project_id)) continue;
    const key = `${r.project_id}|${r.site_name || ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    projectIssues.push(r);
  }

  return {
    error: null,
    input: {
      month,
      sites: list.rows,
      rateCards: list.rateCardMap,
      jobs: Object.fromEntries(list.jobs.map((j) => [j.id, j])),
      sectorEnabled: Object.fromEntries((sectorRes.data || []).filter((s) => s.enabled).map((s) => [s.sector_id, true])),
      lockedRuns,
      adjustments: (adjRes.data || []).map((a) => ({
        ...a,
        apply_month: dateToMonth(a.apply_month),
        relates_to_month: dateToMonth(a.relates_to_month),
      })),
      projectIssues,
      alertPct: Number(settingsRes.data?.change_alert_pct ?? 10),
    },
  };
}

async function save(supabase, run) {
  return supabase.rpc('save_billing_draft', {
    p_month: monthToDate(run.month),
    p_lines: run.lines,
    p_checks: run.checks,
    p_suggestions: run.suggestions.map((s) => ({ ...s, relates_to_month: s.relates_to_month ? monthToDate(s.relates_to_month) : null })),
    p_remove: run.remove,
  });
}

// Works the month out from scratch and saves it as the draft.
export async function workOutDraft(supabase, month) {
  const loaded = await loadRunInputs(supabase, month);
  if (loaded.error) return { error: loaded.error };
  const run = computeRun(loaded.input);
  const { error } = await save(supabase, run);
  return { error, run };
}

// Locks the month, but only if a fresh working-out gives exactly what's
// saved (savedFingerprint, from runFingerprint of the saved lines and
// checks). If anything has moved, the fresh draft is saved instead and
// { changed: true } comes back, so finance looks again before locking.
export async function lockMonth(supabase, month, savedFingerprint) {
  const loaded = await loadRunInputs(supabase, month);
  if (loaded.error) return { error: loaded.error };
  const run = computeRun(loaded.input);
  const fresh = runFingerprint(run.lines, run.checks);
  if (fresh !== savedFingerprint || run.suggestions.length || run.remove.length) {
    const { error } = await save(supabase, run);
    return { error, changed: true };
  }
  const { error } = await supabase.rpc('lock_billing_run', { p_month: monthToDate(month), p_expected_total: run.total });
  return { error, changed: false };
}
