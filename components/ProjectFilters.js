import { ArchiveFilter } from './ArchiveFilter';
import { SearchSelect } from './SearchSelect';
import { clientOptions } from '../lib/searchOptions';
import { statusesFor, STATUS_GROUPS } from '../lib/projectStatus';
import { PROJECT_SORT_OPTIONS, resolveProjectSort } from '../lib/listQuery';
import { groupSectors } from '../lib/sectors';

// Sector filter, grouped by client. Left off entirely while no client has
// sectors set up, so Starbucks-only users never see an empty dropdown. Shared
// with the board, which has its own shorter filter bar.
export function SectorSelect({ groups, value }) {
  if (!groups.length) return null;
  return (
    <select name="sector" defaultValue={value} title="Sector">
      <option value="">All Sectors</option>
      {groups.map((g) => (
        <optgroup key={g.client_id} label={g.client_name}>
          {g.sectors.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </optgroup>
      ))}
    </select>
  );
}

// The filter bar shared by the List and Table views. Pulled out when the second
// view arrived — two hand-maintained copies of the same six controls is how a
// filter quietly stops working on one page and nobody notices.
//
// A GET form with no action submits to the current URL, so this filters in
// place on whichever view is showing it. `page` is deliberately not carried:
// changing a filter should land you on page 1, not on page 4 of a different
// result set.
// showSort is off for the views that impose their own order — a Sort dropdown
// on a calendar would be a control that does nothing.
export function ProjectFilters({ params, clients, sectors = [], owners, basePath, showSort = true, openByDefault = false, kind = 'screens', stageNames }) {
  const q = (params?.q || '').trim();
  const clientId = params?.client || '';
  const sectorId = params?.sector || '';
  const status = params?.status || '';
  const owner = params?.owner || '';
  const archived = params?.archived || '';
  const sort = resolveProjectSort(params?.sort);
  const hasFilters = Boolean(q || clientId || sectorId || status || owner || archived || params?.sort);
  // With a client picked, only its sectors are worth offering.
  const sectorGroups = groupSectors(clientId ? sectors.filter((s) => s.client_id === clientId) : sectors);

  return (
    <div className="panel" style={{ padding: '16px' }}>
      <form className="filter-row" method="get">
        {/* The schedule's Week / Month / Map choice and the period on screen
            survive a filter change. */}
        {params?.view && <input type="hidden" name="view" value={params.view} />}
        {params?.start && <input type="hidden" name="start" value={params.start} />}
        <input type="text" name="q" placeholder="Search title, reference or site…" defaultValue={q} />
        <SearchSelect name="client" defaultValue={clientId} emptyLabel="All Clients" ariaLabel="Client" options={clientOptions(clients)} />
        <SectorSelect groups={sectorGroups} value={sectorId} />
        {/* The empty value is the view's default: open work on List and
            Table, everything on the schedule and screen pipeline. */}
        <select name="status" defaultValue={status}>
          {openByDefault ? (
            <>
              <option value="">{STATUS_GROUPS.open}</option>
              <option value="closed">{STATUS_GROUPS.closed}</option>
              <option value="all">{STATUS_GROUPS.all}</option>
            </>
          ) : (
            <>
              <option value="">{STATUS_GROUPS.all}</option>
              <option value="open">{STATUS_GROUPS.open}</option>
              <option value="closed">{STATUS_GROUPS.closed}</option>
            </>
          )}
          <optgroup label="One stage">
            {statusesFor(kind, stageNames).map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
          </optgroup>
        </select>
        <select name="owner" defaultValue={owner} title="Owner">
          <option value="">All Owners</option>
          <option value="none">Unassigned</option>
          {(owners || []).map((o) => (
            <option key={o.id} value={o.id}>{o.full_name || o.email}</option>
          ))}
        </select>
        {showSort && (
          <select name="sort" defaultValue={sort.value} title="Sort by">
            {PROJECT_SORT_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        )}
        <ArchiveFilter value={archived} />
        <button className="btn btn-primary" type="submit">Filter</button>
        {hasFilters && <a className="btn btn-ghost" href={basePath}>Clear</a>}
      </form>
    </div>
  );
}
