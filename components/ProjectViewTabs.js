// Shared header for the project views. Carries the current filters across when
// you switch, so flipping from List to Table doesn't silently widen what you're
// looking at. Sort is carried too — it means something on List and Table, and
// is simply ignored by the Board, which orders by column.
//
// Content jobs (kind 'content', migration 066) have a List and a Board only:
// the Table, Schedule and Screens views are about installs and hardware.
const TABS = {
  screens: [
    { id: 'list', label: 'List', href: '/projects' },
    { id: 'table', label: 'Table', href: '/projects/table' },
    { id: 'board', label: 'Board', href: '/projects/board' },
    { id: 'schedule', label: 'Schedule', href: '/projects/schedule' },
    { id: 'screens', label: 'Screens', href: '/projects/screens' },
  ],
  content: [
    { id: 'list', label: 'List', href: '/content-jobs' },
    { id: 'board', label: 'Board', href: '/content-jobs/board' },
  ],
  // General projects (migration 069): the Timeline is every project's Gantt.
  general: [
    { id: 'list', label: 'List', href: '/general-projects' },
    { id: 'table', label: 'Table', href: '/general-projects/table' },
    { id: 'board', label: 'Board', href: '/general-projects/board' },
    { id: 'timeline', label: 'Timeline', href: '/general-projects/timeline' },
  ],
};

export function ProjectViewTabs({ current, params, kind = 'screens' }) {
  const carried = new URLSearchParams();
  ['q', 'client', 'sector', 'status', 'owner', 'archived', 'sort'].forEach((k) => {
    if (params?.[k]) carried.set(k, params[k]);
  });
  const qs = carried.toString();
  const suffix = qs ? `?${qs}` : '';

  return (
    <div className="view-tabs">
      {(TABS[kind] || TABS.screens).map((t) => (
        <a key={t.id} className={current === t.id ? 'on' : ''} href={`${t.href}${suffix}`}>{t.label}</a>
      ))}
    </div>
  );
}
