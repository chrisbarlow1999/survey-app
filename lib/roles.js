// Account roles, in one place (migration 063).
//
//   super_admin      everything, every client
//   project_manager  views and edits everything for their clients
//   user             views the same, edits nothing
//   client_viewer    an external client's own contact: their records, read-only
//   engineer         Linney's engineers: their own jobs and the forms
//   finance          CMS billing only (migration 075): no projects, surveys
//                    or client records, and never any client grants
//
// The database enforces all of this; these only decide what the pages offer,
// so a view-only account isn't shown buttons that would fail.

// Can change things (subject to client access).
export const EDITOR_ROLES = ['project_manager', 'super_admin'];

// Linney office staff: can view everything their client access allows.
export const INTERNAL_ROLES = ['user', 'project_manager', 'super_admin'];

// Who can own a project, and so who the owner filters and pickers list.
export const OWNER_ROLES = EDITOR_ROLES;

export const ROLE_LABELS = {
  super_admin: 'Super Admin',
  project_manager: 'Project Manager',
  user: 'User (view only)',
  client_viewer: 'Client Viewer',
  engineer: 'Engineer',
  finance: 'Finance',
};

export function canEditRole(role) {
  return EDITOR_ROLES.includes(role);
}

// CMS billing (migration 075). Managing: finance and super admins. Viewing,
// prices included: those plus project managers (for their own clients; the
// database does that part).
export function canManageBilling(role) {
  return role === 'finance' || role === 'super_admin';
}

export function canViewBilling(role) {
  return canManageBilling(role) || role === 'project_manager';
}

export function isInternalRole(role) {
  return INTERNAL_ROLES.includes(role);
}
