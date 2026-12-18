// Custom stage names (migration 070), as { key: label } for one kind of
// project. Hand the result to statusesFor / statusLabel in lib/projectStatus.
//
// Only general projects can be renamed for now. Keys like in_progress are
// shared between kinds, so names are only ever applied to projects of the kind
// they were loaded for — see stageNamesFor below.
export const RENAMEABLE_KINDS = ['general'];

// Empty (the built-in names) for a kind that can't be renamed, and before
// migration 070 is run, so pages keep working either way.
export async function loadStageNames(supabase, kind = 'general') {
  if (!RENAMEABLE_KINDS.includes(kind)) return {};
  const { data, error } = await supabase.from('project_status_labels').select('key, label').eq('kind', kind);
  if (error || !data) return {};
  return Object.fromEntries(data.map((r) => [r.key, r.label]));
}

// For lists that mix kinds (home, search): the names to use for one project.
export function stageNamesFor(project, names) {
  return project?.kind === 'general' ? names : undefined;
}
