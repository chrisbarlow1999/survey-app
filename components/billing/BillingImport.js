'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '../../lib/supabaseClient';
import { checkImport, IMPORT_COLUMNS } from '../../lib/billingImport';

// Import existing sites from the template (phase 5, migration 078):
// choose the file, see every row checked, then confirm. Nothing is saved
// until "Import", rows with problems are left out, and imported sites start
// in Needs review.
//   reference: { clients, sectors, jobs, rateCards, existingSites } to check against
export function BillingImport({ reference }) {
  const supabase = createClient();
  const router = useRouter();
  const [file, setFile] = useState(null);
  const [grid, setGrid] = useState(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState(null);
  const [filter, setFilter] = useState('all');

  const result = useMemo(() => (grid ? checkImport(grid.rows, reference) : null), [grid, reference]);
  const good = result ? result.rows.filter((r) => r.record) : [];
  const bad = result ? result.rows.filter((r) => !r.record) : [];
  const warned = good.filter((r) => r.warnings.length);
  const shown = !result ? [] : result.rows.filter((r) => filter === 'all' || (filter === 'bad' ? !r.record : filter === 'warn' ? r.record && r.warnings.length : r.record));

  async function read(e) {
    e.preventDefault();
    if (!file) { setError('Choose the file first.'); return; }
    setBusy('read'); setError(''); setDone(null); setGrid(null);
    const form = new FormData();
    form.append('file', file);
    try {
      const res = await fetch('/api/billing/import-read', { method: 'POST', body: form });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Could not read that file.');
      setGrid(json);
    } catch (err) {
      setError(err.message);
    }
    setBusy('');
  }

  async function save() {
    if (!good.length) return;
    if (!confirm(`Import ${good.length} site${good.length === 1 ? '' : 's'}? They'll start in Needs review.${bad.length ? ` The ${bad.length} row${bad.length === 1 ? '' : 's'} with problems will be left out.` : ''}`)) return;
    setBusy('save'); setError('');
    const { data, error: err } = await supabase.rpc('import_billing_sites', { p_rows: good.map((r) => r.record) });
    setBusy('');
    if (err) {
      console.error(err);
      setError(`Nothing was imported. ${err.message || ''}`.trim());
      return;
    }
    setDone(data);
    setGrid(null);
    setFile(null);
    router.refresh();
  }

  return (
    <div>
      <form className="filter-row" onSubmit={read}>
        <input type="file" accept=".xlsx,.csv" onChange={(e) => { setFile(e.target.files?.[0] || null); setGrid(null); setDone(null); }} aria-label="Import file" />
        <button className="btn btn-primary" type="submit" disabled={!file || !!busy}>{busy === 'read' ? 'Reading…' : 'Check the file'}</button>
      </form>
      {error && <p className="error-text">{error}</p>}
      {done != null && (
        <p className="hint" style={{ color: 'var(--success)' }}>
          {done} site{done === 1 ? '' : 's'} imported, all in Needs review. <a href="/billing?status=needs_review">Review them</a>.
        </p>
      )}

      {result && !result.headerFound && (
        <p className="error-text">
          Couldn&apos;t find the column headings in &ldquo;{grid.filename}&rdquo;. Use the template, and keep its heading row
          (Site, Client, Billable screens, Billing start…).
        </p>
      )}

      {result && result.headerFound && (
        <>
          <div className="stats-strip" style={{ marginTop: 12 }}>
            <div className="stat-tile">
              <div className="stat-value">{good.length}</div>
              <div className="stat-label">Ready To Import</div>
              <div className="stat-note">{warned.length} with warnings</div>
            </div>
            <div className={`stat-tile${bad.length ? ' stat-tile-alert' : ''}`}>
              <div className="stat-value">{bad.length}</div>
              <div className="stat-label">With Problems</div>
              <div className="stat-note">Left out of the import</div>
            </div>
          </div>
          {grid.truncated && <p className="hint">Only the first 2,000 rows were read. Split the file and import the rest separately.</p>}

          <div className="filter-row">
            <select value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Show">
              <option value="all">All rows ({result.rows.length})</option>
              <option value="bad">With problems ({bad.length})</option>
              <option value="warn">Ready, with warnings ({warned.length})</option>
              <option value="good">Ready ({good.length})</option>
            </select>
            <button className="btn btn-primary" type="button" onClick={save} disabled={!good.length || !!busy}>
              {busy === 'save' ? 'Importing…' : `Import ${good.length} site${good.length === 1 ? '' : 's'}`}
            </button>
            <button className="btn btn-ghost" type="button" onClick={() => { setGrid(null); setFile(null); }}>Start again</button>
          </div>
          <p className="hint">Nothing has been saved yet. Fix rows with problems in the spreadsheet and check it again, or import the ready rows now.</p>

          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th className="num">Row</th>
                  <th>Result</th>
                  {IMPORT_COLUMNS.slice(0, 13).map((c) => <th key={c.key}>{c.header}</th>)}
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.row}>
                    <td className="num">{r.row}</td>
                    <td style={{ whiteSpace: 'normal', minWidth: 260 }}>
                      <span className={`status-pill status-${r.record ? (r.warnings.length ? 'warn' : 'done') : 'no'}`}>
                        {r.record ? 'Ready' : 'Problem'}
                      </span>
                      {r.errors.map((m) => <div className="meta" key={m} style={{ color: 'var(--danger)' }}>{m}</div>)}
                      {r.warnings.map((m) => <div className="meta" key={m} style={{ color: 'var(--caution)' }}>{m}</div>)}
                    </td>
                    {IMPORT_COLUMNS.slice(0, 13).map((c) => <td key={c.key}>{r.cells[c.key] || ''}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
