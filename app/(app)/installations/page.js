import { createClient } from '../../../lib/supabaseServer';
import { currentRole, fromRecords } from '../../../lib/recordSource';
import { SearchSelect } from '../../../components/SearchSelect';
import { clientOptions } from '../../../lib/searchOptions';
import { computeStats } from '../../../lib/stats';
import { StatsStrip } from '../../../components/StatsStrip';
import { ExportCsvButton } from '../../../components/ExportCsvButton';
import { Pagination } from '../../../components/Pagination';
import { PAGE_SIZE, SORT_OPTIONS, resolveSort, parsePage } from '../../../lib/listQuery';
import { formatDate, formatDateTime } from '../../../lib/formatDate';
import { ArchiveFilter, applyArchiveFilter } from '../../../components/ArchiveFilter';
import { installCountLabel } from '../../../lib/areaSummary';

export const dynamic = 'force-dynamic';

export default async function InstallationsPage({ searchParams }) {
  const params = (await searchParams) || {};
  const q = (params.q || '').trim();
  const clientId = params.client || '';
  const from = params.from || '';
  const to = params.to || '';
  const archived = params.archived || '';
  const sort = resolveSort(params.sort, 'install_date');
  const page = parsePage(params.page);
  const hasFilters = Boolean(q || clientId || from || to || archived || params.sort);

  const supabase = await createClient();
  // Client viewers read client_installations, with internal fields blank (061).
  const role = await currentRole(supabase);

  let query = fromRecords(supabase, 'installations', role)
    .select(
      'id, site_location, engineer_first, engineer_last, install_date, submitted_at, locations, archived_at, client_id, clients(id, name)',
      { count: 'exact' }
    );

  query = applyArchiveFilter(query, archived);
  if (clientId) query = query.eq('client_id', clientId);
  if (from) query = query.gte('install_date', from);
  if (to) query = query.lte('install_date', to);
  if (q) {
    const safeQ = q.replace(/[",()]/g, '');
    query = query.or(
      `site_location.ilike."%${safeQ}%",engineer_first.ilike."%${safeQ}%",engineer_last.ilike."%${safeQ}%"`
    );
  }
  query = query
    .order(sort.column, { ascending: sort.ascending })
    .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);

  const [{ data: installations, error, count }, { data: clients }, { data: statsRows }] = await Promise.all([
    query,
    supabase.from('clients').select('id, name').order('name', { ascending: true }),
    fromRecords(supabase, 'installations', role).select('submitted_at, clients(name)').is('archived_at', null),
  ]);

  const stats = computeStats(statsRows || []);
  const total = count || 0;

  return (
    <main>
      <StatsStrip total={stats.total} thisMonth={stats.thisMonth} clientStats={stats.clientStats} totalLabel="Total Installations" monthLabel="This Month" />

      <div className="panel" style={{ padding: '16px' }}>
        <form className="filter-row" method="get">
          <input type="text" name="q" placeholder="Search site or engineer…" defaultValue={q} />
          <SearchSelect name="client" defaultValue={clientId} emptyLabel="All Clients" ariaLabel="Client" options={clientOptions(clients)} />
          <input type="date" name="from" defaultValue={from} title="From date" />
          <input type="date" name="to" defaultValue={to} title="To date" />
          <select name="sort" defaultValue={sort.value} title="Sort by">
            {SORT_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
          <ArchiveFilter value={archived} />
          <button className="btn btn-primary" type="submit">Filter</button>
          {hasFilters && <a className="btn btn-ghost" href="/installations">Clear</a>}
        </form>
      </div>

      <div className="panel" style={{ padding: '12px 16px' }}>
        <div className="toolbar" style={{ margin: '0 0 10px' }}>
          <ExportCsvButton kind="installations" role={role} filters={{ q, clientId, from, to, archived }} />
        </div>
        {error && <p className="error-text">Could not load installations: {error.message}</p>}
        {!error && (!installations || installations.length === 0) && (
          <div className="empty-state">
            {archived === '1'
              ? 'No archived installations.'
              : hasFilters
                ? 'No installations match your filters.'
                : 'No install confirmations submitted yet, or none are visible to your account.'}
          </div>
        )}
        {installations && installations.map((s) => (
          <a className="sub-row" key={s.id} href={`/installations/${s.id}`}>
            <div>
              <div className="site">
                {s.site_location || 'Untitled site'}
                {s.clients?.name ? <span className="client-badge">{s.clients.name}</span> : null}
                {s.archived_at ? <span className="client-badge archived-badge">Archived</span> : null}
              </div>
              <div className="meta">{s.engineer_first} {s.engineer_last} · {formatDate(s.install_date)} · {formatDateTime(s.submitted_at)}</div>
            </div>
            <div className="count">{installCountLabel(s.locations)}</div>
          </a>
        ))}
        <Pagination basePath="/installations" params={params} page={page} pageSize={PAGE_SIZE} total={total} />
      </div>
    </main>
  );
}
