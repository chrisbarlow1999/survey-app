// Where to read surveys, installations and visits from, by role
// (migration 061).
//
// Internal staff read the tables. Client viewers can't: those rows carry
// engineer phone numbers, resourcing estimates, internal notes and charge
// notes. They read client_surveys / client_installations / client_visits
// instead: the same rows for their client, same columns, with the internal
// ones blank. So a page can use whichever it's given without changing its
// select.
const TABLES = ['surveys', 'installations', 'visits'];

export function recordTable(table, role) {
  if (!TABLES.includes(table)) return table;
  return role === 'client_viewer' ? `client_${table}` : table;
}

// The signed-in person's role, for pages that don't already look it up.
export async function currentRole(supabase) {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const { data } = await supabase.from('profiles').select('role').eq('id', user.id).single();
  return data?.role || null;
}

// supabase.from(...) for a record table, the right one for this role.
export function fromRecords(supabase, table, role) {
  return supabase.from(recordTable(table, role));
}
