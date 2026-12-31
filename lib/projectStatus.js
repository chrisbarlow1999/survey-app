// The project workflow lives here rather than in a database check constraint,
// so reshaping it while the system beds in is a one-line edit instead of a
// migration. Existing rows keep whatever value they were saved with — if you
// remove a status that projects are still using, they'll display as their raw
// key until they're moved on.

// These are the board columns, in board order. Named to match the buckets the
// Compass team already use in Planner so the move across doesn't mean
// relearning the workflow.
//
// The intake form can only ever create a project as the FIRST status in this
// list — see the RLS policy in migration 018, which pins anonymous inserts to
// 'new'. If you rename or reorder these, leave a status keyed 'new' in place or
// that policy stops matching and client requests start failing.
export const PROJECT_STATUSES = [
  { key: 'new', label: 'New Enquiry', tone: 'open' },
  { key: 'with_client', label: 'With Client', tone: 'open' },
  { key: 'estimating', label: 'Estimating / Survey Booked', tone: 'active' },
  { key: 'designs', label: 'Designs', tone: 'active' },
  // Approved and going ahead: hardware being ordered, stock being gathered.
  { key: 'in_progress', label: 'In Progress', tone: 'active', hint: 'Hardware ordering' },
  { key: 'install_booked', label: 'Install Booked', tone: 'active' },
  // Installed, but not finished: the admin that closes a job off.
  { key: 'closing', label: 'Closing', tone: 'active', hint: 'Reminder: OneBill, CMS, close the job' },
  { key: 'on_hold', label: 'On Hold', tone: 'warn' },
  { key: 'complete', label: 'Complete', tone: 'done' },
  { key: 'cancelled', label: 'Cancelled', tone: 'warn' },
];

// Content jobs (projects with kind = 'content', migration 066) have their own
// stages, following the content lane of the delivery workflow. The keys never
// clash with the screens ones above, so a status alone says what it is and
// statusLabel / statusTone / isClosed work for both kinds without being told.
// On Hold and Cancelled are shared.
export const CONTENT_STATUSES = [
  { key: 'brief', label: 'Brief Received', tone: 'open' },
  { key: 'quoting', label: 'Quoting', tone: 'open' },
  { key: 'awaiting_approval', label: 'Awaiting Approval', tone: 'open', hint: 'Quote with the client' },
  { key: 'in_design', label: 'In Design', tone: 'active' },
  { key: 'proofing', label: 'Proofing', tone: 'active', hint: 'Proofs with the client' },
  { key: 'approved', label: 'Approved', tone: 'active' },
  { key: 'staged', label: 'Staged In CMS', tone: 'active' },
  { key: 'live', label: 'Live', tone: 'active', hint: 'Reminder: bill it, then close' },
  { key: 'on_hold', label: 'On Hold', tone: 'warn' },
  // Keyed 'finished', not 'closed': 'closed' is already the status filter's
  // Closed group (STATUS_GROUPS below).
  { key: 'finished', label: 'Closed', tone: 'done' },
  { key: 'cancelled', label: 'Cancelled', tone: 'warn' },
];

// What a content job is for. Free text in the database, so this list can
// change without a migration.
export const CONTENT_TYPES = [
  'Menu boards',
  'Promo loop',
  'Event artwork',
  'Animation',
  'CMS update',
  'Other',
];

// General projects (kind = 'general', migration 069): anything the business
// runs that isn't an install or content: an office move, a trade show. Simple
// stages. In Progress, On Hold, Complete and Cancelled share their keys and
// labels with install projects, so statusLabel needs no help to read them.
export const GENERAL_STATUSES = [
  { key: 'not_started', label: 'Not Started', tone: 'open' },
  { key: 'planning', label: 'Planning', tone: 'open' },
  { key: 'in_progress', label: 'In Progress', tone: 'active' },
  { key: 'on_hold', label: 'On Hold', tone: 'warn' },
  { key: 'complete', label: 'Complete', tone: 'done' },
  { key: 'cancelled', label: 'Cancelled', tone: 'warn' },
];

export const PROJECT_KINDS = ['screens', 'content', 'general'];

// 'screens' unless it says otherwise: every project before migration 066.
export function projectKind(project) {
  return PROJECT_KINDS.includes(project?.kind) ? project.kind : 'screens';
}

// names: optional custom stage names, { key: label } (migration 070, see
// lib/stageNames.js). Only the label changes; keys, order and tones don't.
export function statusesFor(kind, names) {
  const list = kind === 'content' ? CONTENT_STATUSES : kind === 'general' ? GENERAL_STATUSES : PROJECT_STATUSES;
  if (!names) return list;
  return list.map((s) => (names[s.key] ? { ...s, label: names[s.key], defaultLabel: s.label } : s));
}

// The first stage: where a new job of this kind starts.
export function firstStatus(kind) {
  return statusesFor(kind)[0].key;
}

// Restrict a projects query to one kind. Every view of screens projects goes
// through this, so a content job never turns up on the schedule, the screen
// pipeline or the screens board (and vice versa).
export function onlyKind(query, kind, column = 'kind') {
  return query.eq(column, PROJECT_KINDS.includes(kind) ? kind : 'screens');
}

const ALL_STATUSES = [...PROJECT_STATUSES, ...CONTENT_STATUSES, ...GENERAL_STATUSES];

export const PROJECT_PRIORITIES = [
  { key: 'low', label: 'Low' },
  { key: 'normal', label: 'Normal' },
  { key: 'high', label: 'High' },
  { key: 'urgent', label: 'Urgent' },
];

// Anything not in this list is still open work — used by the list page's
// default filter and the stats strip.
// 'finished' is a content job's Closed stage.
export const CLOSED_STATUSES = ['complete', 'finished', 'cancelled'];

// names: as statusesFor. Only pass the names for the project's own kind —
// in_progress and friends are shared between kinds.
export function statusLabel(key, names) {
  if (names && names[key]) return names[key];
  return ALL_STATUSES.find((s) => s.key === key)?.label || key || '—';
}

export function statusTone(key) {
  return ALL_STATUSES.find((s) => s.key === key)?.tone || 'open';
}

export function priorityLabel(key) {
  return PROJECT_PRIORITIES.find((p) => p.key === key)?.label || key || '—';
}

export function isClosed(status) {
  return CLOSED_STATUSES.includes(status);
}

// Migration 076 refuses to mark a screens project Complete until every site
// has a screen count and the project has a sector, and says what's missing.
// Returns that sentence for a save that hit it, or null for any other error.
export function completionRefusal(error) {
  const msg = error?.message || '';
  return error?.code === '23514' && msg.startsWith("Can't complete") ? msg : null;
}

// What the project's CMS change is (migration 076): how completing it changes
// the billing list.
export const CMS_CHANGE_TYPES = [
  { key: 'new_site', label: 'New site' },
  { key: 'extra_screens', label: 'Extra screens' },
  { key: 'replacement', label: 'Replacement screens' },
  { key: 'removed', label: 'Screens removed' },
];

export function cmsChangeLabel(key) {
  return CMS_CHANGE_TYPES.find((t) => t.key === key)?.label || 'New site';
}

// The status filter's values: a single status key, or one of these groups.
// With no choice made, the List and Table views show open work only (finished
// jobs are still there under "Closed" or "All"); the schedule and the screen
// pipeline keep showing everything, as they always have.
export const STATUS_GROUPS = {
  open: 'Open projects',
  closed: 'Closed (complete & cancelled)',
  all: 'All statuses',
};

export function applyStatusFilter(query, status, { openByDefault = false } = {}) {
  const closed = `(${CLOSED_STATUSES.join(',')})`;
  const value = status || (openByDefault ? 'open' : 'all');
  if (value === 'all') return query;
  if (value === 'open') return query.not('status', 'in', closed);
  if (value === 'closed') return query.in('status', CLOSED_STATUSES);
  return query.eq('status', value);
}

// Turns a client name into a URL slug for its intake form. Kept deliberately
// dumb — the admin page lets you override it, and the DB has a unique index.
export function slugify(name) {
  return (name || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
}
