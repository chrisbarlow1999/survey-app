// Installs mirror the survey's area/screen split: an area is a place ("Bar
// wall"), and each screen inside it is signed off individually with its own
// proof photo. Shared by the public install form and the edit form.

export function freshInstallScreen() {
  return {
    id: 'scr_' + Math.random().toString(36).slice(2, 9),
    photoFile: null,
    photoPreview: null,
    photoPath: null,
    installed: '',
    notes: '',
  };
}

export function freshInstallArea() {
  return {
    id: 'area_' + Math.random().toString(36).slice(2, 9),
    areaName: '',
    screens: [freshInstallScreen()],
  };
}

export function addScreenToInstallArea(area) {
  return { ...area, screens: [...area.screens, freshInstallScreen()] };
}

export function removeScreenFromInstallArea(area, screenId) {
  return { ...area, screens: area.screens.filter((s) => s.id !== screenId) };
}

// Rebuilds editable state from a stored area. `photoUrls` is a parallel array
// of signed URLs, one per screen, resolved by the server component.
export function installAreaFromExisting(area, photoUrls) {
  const screens = area.screens || [];
  return {
    id: 'area_' + Math.random().toString(36).slice(2, 9),
    areaName: area.area_name || '',
    screens: screens.length
      ? screens.map((s, i) => ({
          id: 'scr_' + Math.random().toString(36).slice(2, 9),
          photoFile: null,
          photoPreview: (photoUrls || [])[i] || null,
          photoPath: s.photo_path || null,
          installed: s.installed || '',
          notes: s.notes || '',
        }))
      : [freshInstallScreen()],
  };
}

export function installAreaToStored(area, screenPhotoPaths) {
  return {
    area_name: area.areaName,
    screens: area.screens.map((s, i) => ({
      photo_path: screenPhotoPaths[i] || null,
      installed: s.installed,
      notes: s.notes,
    })),
  };
}

// The report counts only "Yes" screens, so a skipped Installed? toggle reads
// as "not installed". Returns a message naming the first unanswered screen.
export function unansweredInstallScreen(areas) {
  for (const [ai, area] of (areas || []).entries()) {
    for (const [si, s] of (area.screens || []).entries()) {
      if (s.installed !== 'Yes' && s.installed !== 'No') {
        const where = area.areaName ? `Area #${ai + 1} (${area.areaName})` : `Area #${ai + 1}`;
        return `Please answer "Installed?" for Screen ${si + 1} in ${where}.`;
      }
    }
  }
  return '';
}

// Every proof photo across an install, for storage cleanup and the delete button.
export function installPhotoPaths(areas) {
  return (areas || []).flatMap((a) => (a.screens || []).map((s) => s.photo_path)).filter(Boolean);
}

// --- Draft support (see lib/formDraft.js) -----------------------------------
// Proof photos can't be serialised, so a restored draft has the areas and
// screens but every photo slot is empty again.
export function installAreaToDraft(area) {
  return {
    ...area,
    screens: (area.screens || []).map(({ photoFile, photoPreview, ...s }) => s),
  };
}

export function installAreaFromDraft(area) {
  const screens = (area.screens || []).map((s) => ({
    ...freshInstallScreen(),
    ...s,
    photoFile: null,
    photoPreview: null,
    photoPath: null,
  }));
  return {
    ...freshInstallArea(),
    ...area,
    screens: screens.length ? screens : [freshInstallScreen()],
  };
}
