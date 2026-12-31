// The single definition of the sidebar. Previously this lived in three places
// (both layouts and AppShell's client-side upgrade) which had to be kept
// byte-identical by hand; plain data with no client-only imports means the
// server layouts and the client shell can all read the same source.

import { canEditRole, canManageBilling, canViewBilling } from './roles';

const FORMS_GROUP = {
  label: 'Forms',
  children: [
    { href: '/', label: 'New Survey' },
    { href: '/install', label: 'New Install' },
    { href: '/visit', label: 'New Visit' },
  ],
};

const SITE_VISITS_GROUP = {
  label: 'Site Visits',
  children: [
    { href: '/dashboard', label: 'Surveys' },
    { href: '/installations', label: 'Installations' },
    { href: '/visits', label: 'Engineer Visits' },
    { href: '/sites', label: 'Site History' },
    { href: '/companies', label: 'Engineer Companies' },
  ],
};

const ADMIN_GROUP = {
  label: 'Admin',
  children: [
    { href: '/admin/clients', label: 'Clients' },
    // The cost-sheet price list (migration 036). Super admins only, as its RLS is.
    { href: '/admin/price-list', label: 'Price List' },
    { href: '/admin/accounts', label: 'Accounts' },
    { href: '/admin/activity', label: 'Activity' },
    { href: '/admin/themes', label: 'Themes' },
  ],
};

const HOME_ITEM = { href: '/home', label: 'Home' };

// Screen installs: the install projects, and the quotes raised against them.
// (Labelled Installs since general projects arrived in migration 069; the
// addresses stay /projects so existing links keep working.) Client viewers
// don't get this group at all — projects carry internal task assignments and
// commentary (see migration 018), and quotes carry our margin.
const INSTALLS_GROUP = {
  label: 'Installs',
  children: [
    { href: '/projects', label: 'Install Projects' },
    { href: '/cost-sheets', label: 'Cost Sheets' },
    // These two are also tabs on the project views (where they share the
    // filters); here so they're one click from anywhere.
    { href: '/projects/schedule', label: 'Install Schedule' },
    { href: '/projects/screens', label: 'Screen Pipeline' },
  ],
};

// What goes on the screens.
const CONTENT_GROUP = {
  label: 'Content',
  children: [
    // Content jobs (migration 066): projects with kind = 'content'.
    { href: '/content-jobs', label: 'Content Jobs' },
    { href: '/events', label: 'Events' },
    { href: '/menus', label: 'Menus' },
  ],
};

// General projects (migration 069): anything that isn't an install or content,
// with Gantt charts.
const GENERAL_GROUP = {
  label: 'Projects',
  children: [
    { href: '/general-projects', label: 'Projects' },
    { href: '/general-projects/timeline', label: 'Timeline' },
  ],
};

// How the platform is set up: the reusable things the day-to-day work draws on.
// Every item is open to every internal account (migration 060): staff manage
// hardware and engineer companies, and open or close request forms for their
// own clients. Setting prices and editing clients stay with super admins.
function setupGroup() {
  return {
    label: 'Setup',
    children: [
      { href: '/templates', label: 'Templates' },
      { href: '/admin/request-links', label: 'Request Links' },
      { href: '/admin/hardware', label: 'Hardware' },
      { href: '/admin/engineer-companies', label: 'Engineer Companies' },
    ],
  };
}

// CMS billing (migration 075). Finance and super admins manage it; PMs can
// read the list (prices included) for their own clients, but not the setup.
function billingGroup(role) {
  const children = [{ href: '/billing', label: 'Billing List' }, { href: '/billing/runs', label: 'Monthly Bills' }];
  if (canManageBilling(role)) {
    children.push({ href: '/billing/import', label: 'Import Sites' });
    children.push({ href: '/billing/setup', label: 'Billing Setup' });
  }
  children.push({ href: '/billing/guide', label: 'How It Works' });
  return { label: 'CMS Billing', children };
}

// Internal engineers (migration 057): their own jobs and the forms they fill in.
const MY_JOBS_ITEM = { href: '/my-jobs', label: 'My Jobs' };

// Client viewers get the records only — they can't submit anything. View-only
// 'user' accounts (migration 063) see everything a PM sees except Setup,
// which is all editing.
export function buildNav(role) {
  if (role === 'engineer') return [MY_JOBS_ITEM, FORMS_GROUP];
  if (role === 'client_viewer') return [HOME_ITEM, SITE_VISITS_GROUP];
  // Finance (migration 075) sees billing and nothing else.
  if (role === 'finance') return [billingGroup(role)];
  const items = [HOME_ITEM, INSTALLS_GROUP, CONTENT_GROUP, GENERAL_GROUP, FORMS_GROUP, SITE_VISITS_GROUP];
  if (canViewBilling(role)) items.push(billingGroup(role));
  if (canEditRole(role)) items.push(setupGroup(role));
  if (role === 'super_admin') items.push(ADMIN_GROUP);
  return items;
}

// What an anonymous engineer sees on the public forms, before AppShell's
// session check has had a chance to upgrade it.
export const PUBLIC_NAV = [FORMS_GROUP];
