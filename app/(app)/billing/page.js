import { createClient } from '../../../lib/supabaseServer';
import { canManageBilling, canViewBilling } from '../../../lib/roles';
import { loadBillingList, SITE_STATUSES, MONTH_NAMES } from '../../../lib/billing';
import { formatPence, sumPence, RATE_TYPES, ZERO_REASONS } from '../../../lib/cmsBilling';
import { normalizeSiteName } from '../../../lib/siteName';
import { formatDateTime } from '../../../lib/formatDate';
import { clientOptions } from '../../../lib/searchOptions';
import { SearchSelect } from '../../../components/SearchSelect';
import { BillingSiteForm } from '../../../components/billing/BillingSiteForm';

export const dynamic = 'force-dynamic';

// The CMS billing list (migration 075): one row per billed site, what it's
// charged this month, and a total for whatever the filters leave showing.
// PMs can read it for their own clients (the database decides which rows they
// get); only finance and super admins can change it.
export default async function BillingListPage({ searchParams }) {
  const params = (await searchParams) || {};
  const q = (params.q || '').trim();
  const clientId = params.client || '';
  const sectorId = params.sector || '';
  const jobId = params.job || '';
  const status = params.status || '';

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { data: profile } = await supabase.from('profiles').select('role').eq('id', user.id).single();
  const role = profile?.role;

  if (!canViewBilling(role)) {
    return (
      <main>
        <div className="panel"><div className="empty-state">CMS billing isn&apos;t available to your account.</div></div>
      </main>
    );
  }
  const canManage = canManageBilling(role);

  const [list, { data: clients }, { data: orphanResults }] = await Promise.all([
    loadBillingList(supabase),
    supabase.from('clients').select('id, name').order('name', { ascending: true }),
    // Completed projects that couldn't be matched to a billing record
    // (migration 076): nothing on the list to open, so they're shown here.
    supabase.from('billing_project_results')
      .select('id, project_reference, project_title, site_name, outcome, message, created_at')
      .in('outcome', ['needs_review', 'error'])
      .is('billing_site_id', null)
      .gte('created_at', new Date(Date.now() - 90 * 86400000).toISOString())
      .order('created_at', { ascending: false })
      .limit(20),
  ]);

  const needle = normalizeSiteName(q);
  const rows = list.rows.filter((r) => {
    if (needle && !normalizeSiteName(`${r.site_name} ${r.client_name || ''} ${r.cost_centre || ''} ${r.areas || ''}`).includes(needle)) return false;
    if (clientId && r.client_id !== clientId) return false;
    if (sectorId && r.sector_id !== sectorId) return false;
    if (jobId && r.current?.job_id !== jobId) return false;
    if (status && r.status !== status) return false;
    return true;
  });

  const total = sumPence(rows.map((r) => ({ amount_pence: r.charge.pence })));
  const reviewCount = list.rows.filter((r) => r.status === 'needs_review').length;
  const activeCount = list.rows.filter((r) => r.status === 'active').length;
  const allTotal = sumPence(list.rows.map((r) => ({ amount_pence: r.charge.pence })));
  const [y, m] = list.month.split('-').map(Number);
  const monthLabel = `${MONTH_NAMES[m - 1]} ${y}`;
  const filtered = q || clientId || sectorId || jobId || status;

  const sectorOptions = list.sectors
    .filter((s) => !clientId || s.client_id === clientId)
    .map((s) => ({ ...s, client_name: (clients || []).find((c) => c.id === s.client_id)?.name }));

  return (
    <main>
      <div className="stats-strip">
        <div className="stat-tile">
          <div className="stat-value">{list.rows.length}</div>
          <div className="stat-label">Sites On The List</div>
          <div className="stat-note">{activeCount} active</div>
        </div>
        <div className={`stat-tile${reviewCount > 0 ? ' stat-tile-alert' : ''}`}>
          <div className="stat-value">{reviewCount}</div>
          <div className="stat-label">Need Review</div>
          <div className="stat-note">Missing or unclear details</div>
        </div>
        <div className="stat-tile">
          <div className="stat-value">{formatPence(allTotal)}</div>
          <div className="stat-label">This Month</div>
          <div className="stat-note">{monthLabel}, excluding VAT</div>
        </div>
      </div>

      <div className="panel" style={{ padding: 16 }}>
        <h2>
          CMS billing list
          {canManage && <a className="search-all" href="/billing/setup">Billing setup</a>}
          {canManage && <a className="search-all" href="/billing/import">Import sites</a>}
        </h2>
        <p className="hint">
          One row per billed site, with what it&apos;s charged in {monthLabel}. Amounts are in pounds,
          excluding VAT. A site in Needs review isn&apos;t ready to bill: open it to see what&apos;s missing.
        </p>
        <form className="filter-row" method="get">
          <input type="search" name="q" defaultValue={q} placeholder="Search site, client, cost centre…" aria-label="Search" />
          <SearchSelect name="client" defaultValue={clientId} emptyLabel="All clients" ariaLabel="Client" options={clientOptions(clients)} />
          <select name="sector" defaultValue={sectorId} aria-label="Sector">
            <option value="">All sectors</option>
            {sectorOptions.map((s) => (
              <option key={s.id} value={s.id}>{clientId ? s.name : `${s.client_name || '—'} · ${s.name}`}</option>
            ))}
          </select>
          <select name="job" defaultValue={jobId} aria-label="Billing job">
            <option value="">All jobs</option>
            {list.jobs.map((j) => <option key={j.id} value={j.id}>{j.name}</option>)}
          </select>
          <select name="status" defaultValue={status} aria-label="Status">
            <option value="">All statuses</option>
            {Object.entries(SITE_STATUSES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </select>
          <button className="btn btn-primary" type="submit">Filter</button>
          {filtered && <a className="btn btn-ghost" href="/billing">Clear</a>}
        </form>
      </div>

      {list.error && (
        <div className="panel">
          <p className="error-text">
            Could not load the billing list: {list.error.message}. If this says a table doesn&apos;t exist,
            migration 075 hasn&apos;t been run yet.
          </p>
        </div>
      )}

      {(orphanResults || []).length > 0 && (
        <div className="panel" style={{ padding: '12px 16px' }}>
          <h2 style={{ fontSize: 15 }}>
            Completed projects to sort out by hand
            <span className="panel-count">{orphanResults.length}</span>
          </h2>
          <p className="hint">
            These completed in the last 90 days but couldn&apos;t be matched to a billing record. Add or
            change the site by hand, then they can be ignored.
          </p>
          {orphanResults.map((r) => (
            <div className="event-row" key={r.id}>
              <div className="event-main">
                <div className="site">
                  {r.site_name || r.project_title}
                  {r.project_reference && <span className="client-badge">{r.project_reference}</span>}
                </div>
                <div className="meta">{r.message}</div>
                <div className="meta">{r.project_title} · {formatDateTime(r.created_at)}</div>
              </div>
            </div>
          ))}
        </div>
      )}

      {canManage && !list.error && (
        <div className="panel" style={{ padding: '14px 16px' }}>
          <BillingSiteForm
            clients={clients || []}
            sectors={list.sectors}
            jobs={list.jobs}
            rateCards={list.rateCards}
            today={list.today}
          />
        </div>
      )}

      {!list.error && (
        <div className="panel" style={{ padding: '12px 16px' }}>
          <h2 style={{ fontSize: 15 }}>
            {filtered ? 'Matching sites' : 'All sites'}
            <span className="panel-count">{rows.length}</span>
          </h2>
          {rows.length === 0 ? (
            <div className="empty-state">
              {list.rows.length === 0
                ? 'Nothing on the billing list yet. Sites are added here when projects complete, or by hand above.'
                : 'No sites match those filters.'}
            </div>
          ) : (
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Site</th>
                    <th>Client · Sector</th>
                    <th>Job</th>
                    <th className="num">Screens</th>
                    <th>Rate</th>
                    <th>Status</th>
                    <th className="num">{monthLabel} (£, ex VAT)</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const st = SITE_STATUSES[r.status] || SITE_STATUSES.needs_review;
                    const rate = r.current?.custom_monthly_pence != null
                      ? 'Custom'
                      : r.rate_card ? `${r.rate_card.name}` : '—';
                    const seasonal = r.current && (r.current.charging_months || []).length < 12;
                    return (
                      <tr key={r.id}>
                        <td style={{ whiteSpace: 'normal', minWidth: 200 }}>
                          <a href={`/billing/${r.id}`}>{r.site_name}</a>
                          {r.cost_centre && <div className="meta">{r.cost_centre}</div>}
                          {r.gaps.length > 0 && <div className="meta" style={{ color: 'var(--caution)' }}>{r.gaps.join(' · ')}</div>}
                        </td>
                        <td>{r.client_name || '—'}{r.sector_name ? ` · ${r.sector_name}` : ''}</td>
                        <td>{r.job?.name || '—'}</td>
                        <td className="num">{r.current?.billable_screens ?? '—'}</td>
                        <td>
                          {rate}
                          {r.rate_card && <div className="meta">{RATE_TYPES[r.rate_card.rate_type]?.label}</div>}
                          {r.current?.frequency === 'annual_advance' && (
                            <div className="meta">Annually, in {MONTH_NAMES[(r.current.billing_month || 1) - 1]}</div>
                          )}
                          {seasonal && (
                            <div className="meta">Pays in {r.current.charging_months.map((x) => MONTH_NAMES[x - 1]).join(', ')}</div>
                          )}
                        </td>
                        <td><span className={`status-pill status-${st.tone}`}>{st.label}</span></td>
                        <td className="num">
                          {formatPence(r.charge.pence)}
                          {r.charge.pence === 0 && r.charge.reason && (
                            <div className="meta">{ZERO_REASONS[r.charge.reason] || r.charge.reason}</div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr>
                    <td colSpan={6}>Total for the {rows.length} site{rows.length === 1 ? '' : 's'} showing</td>
                    <td className="num"><strong>{formatPence(total)}</strong></td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </div>
      )}
    </main>
  );
}
