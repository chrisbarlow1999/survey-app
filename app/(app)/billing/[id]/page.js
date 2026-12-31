import { createClient } from '../../../../lib/supabaseServer';
import { canManageBilling, canViewBilling } from '../../../../lib/roles';
import { formatDate, formatDateTime } from '../../../../lib/formatDate';
import {
  loadRateCards, sortTerms, termOn, siteStatus, termGaps, todayUk,
  SITE_STATUSES, TERM_STATUSES, MONTH_NAMES, HISTORY_TABLES, historyChanges,
} from '../../../../lib/billing';
import { monthCharge, formatPence, RATE_TYPES, ZERO_REASONS } from '../../../../lib/cmsBilling';
import { BillingSiteDetail } from '../../../../components/billing/BillingSiteDetail';

export const dynamic = 'force-dynamic';

const CHANGE_TYPES = {
  new_site: 'New site',
  extra_screens: 'Extra screens',
  replacement: 'Replacement screens',
  removed: 'Screens removed',
  manual: 'Linked by hand',
};

function nextMonth(month) {
  const [y, m] = month.split('-').map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
}

function monthLabel(month) {
  const [y, m] = month.split('-').map(Number);
  return `${MONTH_NAMES[m - 1]} ${y}`;
}

// One billed site (migration 075): what it's charged, the dated history of
// its screens, rate and status, the projects it came from, and every change
// made to it.
export default async function BillingSitePage({ params }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: profile } = await supabase.from('profiles').select('role').eq('id', user.id).single();
  const role = profile?.role;

  const notFound = (
    <main>
      <a className="back-link" href="/billing">&larr; Back to the billing list</a>
      <div className="panel"><div className="empty-state">Site not found, or you don&apos;t have access to it.</div></div>
    </main>
  );
  if (!canViewBilling(role)) return notFound;
  const canManage = canManageBilling(role);

  const { data: site, error } = await supabase
    .from('billing_sites')
    .select('*, clients(name)')
    .eq('id', id)
    .maybeSingle();
  if (error || !site) return notFound;

  const [termsRes, linksRes, rate, jobsRes, sectorsRes, historyRes, billedRes] = await Promise.all([
    supabase.from('billing_site_terms').select('*').eq('billing_site_id', id),
    supabase.from('billing_site_projects').select('*').eq('billing_site_id', id).order('created_at', { ascending: true }),
    loadRateCards(supabase),
    supabase.from('billing_jobs').select('id, name, reference, active').order('name', { ascending: true }),
    supabase.from('client_sectors').select('id, name, client_id').eq('client_id', site.client_id).order('name', { ascending: true }),
    canManage
      ? supabase.from('billing_history')
        .select('id, table_name, action, changed_at, changed_by_name, old_row, new_row, reason')
        .or(`record_id.eq.${id},new_row->>billing_site_id.eq.${id},old_row->>billing_site_id.eq.${id}`)
        .order('changed_at', { ascending: false })
        .limit(100)
      : Promise.resolve({ data: [] }),
    // Its line on each monthly bill (migration 077), newest first.
    supabase.from('billing_run_lines')
      .select('id, amount_pence, billable_screens, note, billing_runs(month, status)')
      .eq('billing_site_id', id)
      .limit(36),
  ]);
  const billed = (billedRes.data || [])
    .filter((l) => l.billing_runs)
    .sort((a, b) => (a.billing_runs.month < b.billing_runs.month ? 1 : -1));

  const today = todayUk();
  const month = today.slice(0, 7);
  const terms = sortTerms(termsRes.data);
  const current = termOn(terms, today);
  const status = siteStatus(site, terms, today);
  const st = SITE_STATUSES[status];
  const jobs = jobsRes.data || [];
  const jobName = Object.fromEntries(jobs.map((j) => [j.id, j.name]));
  const sectors = sectorsRes.data || [];
  const sectorName = sectors.find((s) => s.id === site.sector_id)?.name || null;
  const gaps = termGaps(current, rate.map);
  if (!site.sector_id) gaps.push('No sector');

  const input = { site, terms, rateCards: rate.map };
  const months = [month, nextMonth(month)].map((mo) => ({ month: mo, ...monthCharge(input, mo) }));

  // Ids in history rows shown as names.
  const names = {
    ...jobName,
    ...Object.fromEntries(rate.cards.map((c) => [c.id, c.name])),
    ...Object.fromEntries(sectors.map((s) => [s.id, s.name])),
  };

  return (
    <main>
      <a className="back-link" href="/billing">&larr; Back to the billing list</a>

      <div className="panel">
        <h2 style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          {site.site_name}
          <span className={`status-pill status-${st.tone}`}>{st.label}</span>
        </h2>
        <p className="meta" style={{ marginTop: 0 }}>
          {site.clients?.name || '—'}{sectorName ? ` · ${sectorName}` : ''}
          {site.cost_centre ? ` · ${site.cost_centre}` : ''}
          {` · billing from ${formatDate(site.start_date)}`}
          {site.end_date ? ` · ended ${formatDate(site.end_date)} (${site.end_reason})` : ''}
        </p>
        {site.areas && <p className="hint">Areas: {site.areas}</p>}
        {site.notes && <p className="hint" style={{ whiteSpace: 'pre-wrap' }}>{site.notes}</p>}
        {site.needs_review && (site.review_reasons || []).length > 0 && (
          <p className="error-text" style={{ marginBottom: 0 }}>Needs review: {site.review_reasons.join(' · ')}</p>
        )}
        {gaps.length > 0 && <p className="error-text" style={{ marginBottom: 0 }}>Can&apos;t be billed yet: {gaps.join(' · ')}</p>}
      </div>

      <div className="stats-strip">
        {months.map((mo) => (
          <div className="stat-tile" key={mo.month} style={{ flex: '1 1 260px' }}>
            <div className="stat-value">{formatPence(mo.pence)}</div>
            <div className="stat-label">{monthLabel(mo.month)}, ex VAT</div>
            <div className="stat-note">
              {mo.pence > 0 ? mo.note : ZERO_REASONS[mo.reason] || 'Nothing to charge'}
            </div>
          </div>
        ))}
      </div>

      {canManage && (
        <BillingSiteDetail
          site={site}
          current={current}
          jobs={jobs}
          rateCards={rate.cards}
          sectors={sectors}
          gaps={gaps}
          today={today}
        />
      )}

      <div className="panel" style={{ padding: '12px 16px' }}>
        <h2 style={{ fontSize: 15 }}>Screens, rate and status over time <span className="panel-count">{terms.length}</span></h2>
        <p className="hint">Each row applies from its date until the next one. Changes are never edited in place.</p>
        {terms.length === 0 ? (
          <div className="empty-state">Nothing set yet.</div>
        ) : (
          <div className="table-scroll">
            <table className="data-table" style={{ minWidth: 860 }}>
              <thead>
                <tr>
                  <th>From</th><th className="num">Installed</th><th className="num">Billable</th><th>Job</th>
                  <th>Rate</th><th>Status</th><th>Months</th><th>Reason</th>
                </tr>
              </thead>
              <tbody>
                {[...terms].reverse().map((t) => {
                  const card = t.rate_card_id ? rate.map[t.rate_card_id] : null;
                  return (
                    <tr key={t.id} style={t.id === current?.id ? { background: 'var(--accent-soft)' } : undefined}>
                      <td>{formatDate(t.effective_from)}{t.id === current?.id ? ' (now)' : ''}</td>
                      <td className="num">{t.installed_screens ?? '—'}</td>
                      <td className="num">{t.billable_screens ?? '—'}</td>
                      <td>{jobName[t.job_id] || '—'}</td>
                      <td>
                        {t.custom_monthly_pence != null
                          ? `Custom ${formatPence(t.custom_monthly_pence)} a month`
                          : card ? `${card.name} (${RATE_TYPES[card.rate_type]?.label})` : '—'}
                        {t.frequency === 'annual_advance' && <div className="meta">Annually, in {MONTH_NAMES[(t.billing_month || 1) - 1]}</div>}
                      </td>
                      <td>{TERM_STATUSES[t.status] || t.status}</td>
                      <td>{(t.charging_months || []).length === 12 ? 'All' : (t.charging_months || []).map((x) => MONTH_NAMES[x - 1]).join(', ')}</td>
                      <td style={{ whiteSpace: 'normal', minWidth: 180 }}>
                        {[t.change_reason, t.screens_reason, t.custom_reason].filter(Boolean).join(' · ') || '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="panel" style={{ padding: '12px 16px' }}>
        <h2 style={{ fontSize: 15 }}>Projects <span className="panel-count">{(linksRes.data || []).length}</span></h2>
        {(linksRes.data || []).length === 0 ? (
          <div className="empty-state">No projects linked. Sites added by hand have none.</div>
        ) : (
          (linksRes.data || []).map((l) => (
            <div className="event-row" key={l.id}>
              <div className="event-main">
                <div className="site">
                  {l.project_reference || l.project_title || 'A deleted project'}
                  <span className="client-badge">{CHANGE_TYPES[l.change_type] || l.change_type}</span>
                </div>
                <div className="meta">
                  {l.project_title && l.project_reference ? `${l.project_title} · ` : ''}
                  {l.screens_delta != null ? `${l.screens_delta > 0 ? '+' : ''}${l.screens_delta} screens · ` : ''}
                  {l.applied_from ? `from ${formatDate(l.applied_from)}` : formatDate(l.created_at)}
                  {l.note ? ` · ${l.note}` : ''}
                </div>
              </div>
            </div>
          ))
        )}
      </div>

      <div className="panel" style={{ padding: '12px 16px' }}>
        <h2 style={{ fontSize: 15 }}>Bills <span className="panel-count">{billed.length}</span></h2>
        {billed.length === 0 ? (
          <div className="empty-state">Not on a monthly bill yet.</div>
        ) : (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Month</th>
                  <th>Bill</th>
                  <th className="num">Screens</th>
                  <th className="num">Amount (£, ex VAT)</th>
                  <th>How it was worked out</th>
                </tr>
              </thead>
              <tbody>
                {billed.map((l) => {
                  const m = String(l.billing_runs.month).slice(0, 7);
                  const [y, mm] = m.split('-').map(Number);
                  return (
                    <tr key={l.id}>
                      <td><a href={`/billing/runs/${m}`}>{MONTH_NAMES[mm - 1]} {y}</a></td>
                      <td>{l.billing_runs.status === 'locked' ? 'Locked' : 'Draft'}</td>
                      <td className="num">{l.billable_screens ?? '—'}</td>
                      <td className="num">{formatPence(l.amount_pence)}</td>
                      <td className="meta" style={{ whiteSpace: 'normal' }}>{l.note || '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {canManage && (
        <div className="panel" style={{ padding: '12px 16px' }}>
          <h2 style={{ fontSize: 15 }}>Change history <span className="panel-count">{(historyRes.data || []).length}</span></h2>
          <p className="hint">Every change to this site: who, when, the old and new values, and why. Nobody can edit this.</p>
          {(historyRes.data || []).length === 0 ? (
            <div className="empty-state">No changes recorded.</div>
          ) : (
            (historyRes.data || []).map((h) => {
              const lines = historyChanges(h, names);
              return (
                <div className="event-row" key={h.id}>
                  <div className="event-main">
                    <div className="site">
                      {HISTORY_TABLES[h.table_name] || h.table_name}
                      <span className="client-badge">{h.action === 'INSERT' ? 'Added' : h.action === 'DELETE' ? 'Removed' : 'Changed'}</span>
                    </div>
                    <div className="meta">
                      {formatDateTime(h.changed_at)} · {h.changed_by_name || 'System'}
                      {h.reason ? ` · ${h.reason}` : ''}
                    </div>
                    {lines.length > 0 && (
                      <div className="meta" style={{ whiteSpace: 'pre-wrap' }}>{lines.join('\n')}</div>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}
    </main>
  );
}
