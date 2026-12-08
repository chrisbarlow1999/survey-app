// Linney's own engineers: accounts with the 'engineer' role (migration 057).
// PMs pick them by name on jobs, surveys and installs; they sign in to see
// the jobs they're on.

// Never throws — before 057 runs, or for anyone who can't read them, the list
// is just empty and the pickers don't show.
export async function loadEngineers(supabase) {
  try {
    const { data, error } = await supabase
      .from('profiles')
      .select('id, full_name, email, active')
      .eq('role', 'engineer')
      .order('full_name', { ascending: true });
    if (error || !data) return [];
    return data.map((e) => ({ id: e.id, name: e.full_name || e.email || 'Unnamed engineer', active: e.active !== false }));
  } catch {
    return [];
  }
}

// "Dave", "Dave and Sam", "Dave, Sam and Lee".
export function engineerNames(ids, engineers) {
  const names = (ids || [])
    .map((id) => engineers.find((e) => e.id === id)?.name)
    .filter(Boolean);
  if (names.length <= 1) return names[0] || '';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

// Whether a team name means our own engineers, so the engineer picker is
// worth showing. The built-in name is "Internal"; anything containing
// "internal" or "Linney" counts.
export function isInternalTeam(team) {
  return /internal|linney/i.test(team || '');
}
