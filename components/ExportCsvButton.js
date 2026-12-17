'use client';

import { useState } from 'react';
import { createClient } from '../lib/supabaseClient';
import { toCsv } from '../lib/toCsv';
import { loadHardware, screenInfo } from '../lib/hardware';
import { formatDate, formatDateTime } from '../lib/formatDate';
import { applyArchiveFilter } from './ArchiveFilter';
import { statusLabel, priorityLabel, applyStatusFilter } from '../lib/projectStatus';
import { recordTable } from '../lib/recordSource';
import { SECTOR_EMBED } from '../lib/sectors';

// Fetches the full filtered set when clicked rather than exporting just the
// visible page — the list itself is paginated for performance, but an export
// that silently only covered page 1 would be worse than useless. RLS still
// applies, so this can only ever return rows the user can already see.

const SURVEY_HEADERS = [
  'Site Name', 'Client', 'Engineer First', 'Engineer Last', 'Company', 'Phone', 'Survey Date',
  'Address', 'Site Contact', 'Engineer Hours', 'Engineers Required', 'Additional Info', 'Submitted At',
  'Area #', 'Area Name', 'Screen Size', 'Orientation', 'Mount Type', 'Measurements',
  'Screen #', 'Power Available', 'Data/4G Available', 'Notes',
];

const INSTALLATION_HEADERS = [
  'Site Name', 'Client', 'Engineer First', 'Engineer Last', 'Company', 'Phone', 'Install Date',
  'Address', 'Site Contact', 'Additional Info', 'Signed By', 'Submitted At',
  'Area #', 'Area Name', 'Screen #', 'Installed', 'Notes',
];

const PROJECT_HEADERS = [
  'Title', 'Reference', 'Client', 'Sector', 'Status', 'Priority', 'Owner', 'Site', 'Address',
  'Due Date', 'Install Date', 'Screens', 'Value (GBP)', 'Requested By', 'Source', 'Open Tasks', 'Total Tasks', 'Created',
];

const VISIT_HEADERS = [
  'Site Name', 'Client', 'Engineer First', 'Engineer Last', 'Company', 'Phone', 'Visit Date',
  'Address', 'Site Contact', 'Additional Info', 'Signed', 'Submitted At',
  'Issue #', 'Issue', 'Resolved', 'Fix / Work Done',
];

// One row per screen, so an area with three screens produces three lines with
// the area columns repeated — that's what makes the export pivotable.
function surveyRows(surveys, hw) {
  const rows = [];
  for (const s of surveys) {
    const base = [
      s.site_location || '', s.clients?.name || '', s.engineer_first || '', s.engineer_last || '', s.engineer_company || '',
      s.phone || '', s.survey_date ? formatDate(s.survey_date) : '', s.address || '', s.site_contact || '',
      s.engineer_hours ?? '', s.engineer_count ?? '', s.additional_info || '',
      s.submitted_at ? formatDateTime(s.submitted_at) : '',
    ];
    const areas = s.locations || [];
    if (areas.length === 0) {
      rows.push([...base, '', '', '', '', '', '', '', '', '', '']);
      continue;
    }
    areas.forEach((area, i) => {
      const sizeInfo = screenInfo(hw, area.screen_size);
      const areaCols = [
        i + 1,
        area.area_name || '',
        sizeInfo ? sizeInfo.label : (area.screen_size || ''),
        area.orientation || '',
        area.mount_type === 'Other' ? (area.mount_type_other || 'Other') : (area.mount_type || ''),
        area.measurements || '',
      ];
      const screens = area.screens || [];
      if (screens.length === 0) {
        rows.push([...base, ...areaCols, '', '', '', '']);
        return;
      }
      screens.forEach((screen, si) => {
        rows.push([
          ...base, ...areaCols,
          si + 1,
          screen.power || '',
          screen.data_port || '',
          screen.notes || '',
        ]);
      });
    });
  }
  return rows;
}

// One row per installed screen, matching the survey export's shape.
function installationRows(installations) {
  const rows = [];
  for (const inst of installations) {
    const base = [
      inst.site_location || '', inst.clients?.name || '', inst.engineer_first || '', inst.engineer_last || '', inst.engineer_company || '',
      inst.phone || '', inst.install_date ? formatDate(inst.install_date) : '', inst.address || '', inst.site_contact || '',
      inst.additional_info || '', inst.signed_by || '',
      inst.submitted_at ? formatDateTime(inst.submitted_at) : '',
    ];
    const areas = inst.locations || [];
    if (areas.length === 0) {
      rows.push([...base, '', '', '', '', '']);
      continue;
    }
    areas.forEach((area, i) => {
      const areaCols = [i + 1, area.area_name || ''];
      const screens = area.screens || [];
      if (screens.length === 0) {
        rows.push([...base, ...areaCols, '', '', '']);
        return;
      }
      screens.forEach((screen, si) => {
        rows.push([...base, ...areaCols, si + 1, screen.installed || '', screen.notes || '']);
      });
    });
  }
  return rows;
}

function visitRows(visits) {
  const rows = [];
  for (const v of visits) {
    const base = [
      v.site_location || '', v.clients?.name || '', v.engineer_first || '', v.engineer_last || '', v.engineer_company || '',
      v.phone || '', v.visit_date ? formatDate(v.visit_date) : '', v.address || '', v.site_contact || '',
      v.additional_info || '', v.signature_path ? 'Yes' : 'No',
      v.submitted_at ? formatDateTime(v.submitted_at) : '',
    ];
    const issues = v.issues || [];
    if (issues.length === 0) {
      rows.push([...base, '', '', '', '']);
    } else {
      issues.forEach((issue, i) => {
        rows.push([...base, i + 1, issue.title || '', issue.resolved || '', issue.fix || '']);
      });
    }
  }
  return rows;
}

// One row per project rather than one per task. A PM exporting this wants the
// portfolio, not a task dump; the counts carry the progress.
function projectRows(projects) {
  return projects.map((p) => [
    p.title || '',
    p.reference || '',
    p.clients?.name || '',
    p.sector?.name || '',
    statusLabel(p.status),
    priorityLabel(p.priority),
    p.owner?.full_name || p.owner?.email || 'Unassigned',
    p.site_location || '',
    p.address || '',
    p.due_date ? formatDate(p.due_date) : '',
    p.install_date ? formatDate(p.install_date) : '',
    // Blank, not 0, when unestimated — a spreadsheet summing this column
    // shouldn't count guesses that were never made.
    p.screen_count ?? '',
    // Bare number, no currency symbol or separators — a spreadsheet has to be
    // able to sum this column.
    p.value_gbp ?? '',
    p.requested_by || '',
    p.source === 'intake' ? 'Client request' : 'Manual',
    p.openTasks ?? '',
    p.totalTasks ?? '',
    p.created_at ? formatDateTime(p.created_at) : '',
  ]);
}

const CONFIG = {
  surveys: {
    table: 'surveys',
    dateColumn: 'survey_date',
    orderColumn: 'submitted_at',
    searchColumns: ['site_location', 'engineer_first', 'engineer_last'],
    headers: SURVEY_HEADERS,
    buildRows: surveyRows,
    select: 'site_location, engineer_first, engineer_last, engineer_company, phone, survey_date, address, site_contact, engineer_hours, engineer_count, additional_info, submitted_at, locations, clients(name)',
  },
  installations: {
    table: 'installations',
    dateColumn: 'install_date',
    orderColumn: 'submitted_at',
    searchColumns: ['site_location', 'engineer_first', 'engineer_last'],
    headers: INSTALLATION_HEADERS,
    buildRows: installationRows,
    select: 'site_location, engineer_first, engineer_last, engineer_company, phone, install_date, address, site_contact, additional_info, signed_by, submitted_at, locations, clients(name)',
  },
  visits: {
    table: 'visits',
    dateColumn: 'visit_date',
    orderColumn: 'submitted_at',
    searchColumns: ['site_location', 'engineer_first', 'engineer_last'],
    headers: VISIT_HEADERS,
    buildRows: visitRows,
    // Photo paths are deliberately omitted — signed URLs expire in an hour, so
    // a column of them would be worse than nothing.
    select: 'site_location, engineer_first, engineer_last, engineer_company, phone, visit_date, address, site_contact, additional_info, signature_path, submitted_at, issues, clients(name)',
  },
  projects: {
    table: 'projects',
    // Projects filter by status and owner rather than a date range, so there's
    // deliberately no dateColumn — from/to never arrive for this kind.
    orderColumn: 'created_at',
    searchColumns: ['title', 'reference', 'site_location'],
    headers: PROJECT_HEADERS,
    buildRows: projectRows,
    select: `id, title, reference, site_location, address, status, priority, due_date, install_date, screen_count, value_gbp, requested_by, source, created_at, clients(name), ${SECTOR_EMBED}, owner:profiles!owner_id(full_name, email)`,
    // Task counts live in another table, so they need a second round trip.
    // Tallied in one go rather than per project, to avoid an N+1.
    enrich: async (supabase, rows) => {
      const ids = rows.map((r) => r.id);
      if (!ids.length) return rows;
      const { data: tasks } = await supabase
        .from('project_tasks')
        .select('project_id, completed_at')
        .in('project_id', ids);
      const tally = {};
      (tasks || []).forEach((t) => {
        const e = tally[t.project_id] || { total: 0, open: 0 };
        e.total += 1;
        if (!t.completed_at) e.open += 1;
        tally[t.project_id] = e;
      });
      return rows.map((r) => ({
        ...r,
        openTasks: tally[r.id]?.open || 0,
        totalTasks: tally[r.id]?.total || 0,
      }));
    },
  },
};

export function ExportCsvButton({ kind, filters, role }) {
  const supabase = createClient();
  const [busy, setBusy] = useState(false);
  const config = CONFIG[kind];

  async function handleExport() {
    setBusy(true);
    try {
      // Client viewers export from the client_ views, internal fields blank (061).
      let query = applyArchiveFilter(supabase.from(recordTable(config.table, role)).select(config.select), filters.archived);
      if (filters.clientId) query = query.eq('client_id', filters.clientId);
      if (filters.sectorId) query = query.eq('sector_id', filters.sectorId);
      // The projects export is the screens list's; content jobs (066) are left out.
      if (config.table === 'projects') query = query.eq('kind', 'screens');
      if (config.dateColumn && filters.from) query = query.gte(config.dateColumn, filters.from);
      if (config.dateColumn && filters.to) query = query.lte(config.dateColumn, filters.to);
      // Projects-only filters. Harmless for the other kinds, which never send them.
      // Same rule as the List and Table it exports from: open work by default.
      if (kind === 'projects') query = applyStatusFilter(query, filters.status, { openByDefault: true });
      if (filters.owner === 'none') query = query.is('owner_id', null);
      else if (filters.owner) query = query.eq('owner_id', filters.owner);
      if (filters.q) {
        const safeQ = filters.q.replace(/[",()]/g, '');
        query = query.or(config.searchColumns.map((c) => `${c}.ilike."%${safeQ}%"`).join(','));
      }
      query = query.order(config.orderColumn, { ascending: false });

      const { data, error } = await query;
      if (error) throw error;
      if (!data || data.length === 0) {
        alert('Nothing to export for the current filters.');
        setBusy(false);
        return;
      }

      const rows = config.enrich ? await config.enrich(supabase, data) : data;
      // Only surveys name hardware; the other kinds ignore the second argument.
      const hw = kind === 'surveys' ? await loadHardware(supabase) : null;
      const csv = toCsv(config.headers, config.buildRows(rows, hw));
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${kind}-export-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err) {
      console.error(err);
      alert('Could not export. Please try again.');
    }
    setBusy(false);
  }

  return (
    <button type="button" className="btn btn-ghost" onClick={handleExport} disabled={busy}>
      {busy ? 'Exporting…' : 'Export CSV'}
    </button>
  );
}
