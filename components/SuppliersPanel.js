'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '../lib/supabaseClient';
import { logAdminAction } from '../lib/logAdminAction';

// Admin → Price List → Suppliers (migration 073). Name, contact and email,
// edited in place and saved when you leave a box. Retired rather than deleted,
// so cost sheets that name one still read properly.
const FIELDS = [
  { key: 'name', label: 'Supplier', placeholder: 'e.g. Midwich', max: 120 },
  { key: 'contact_name', label: 'Contact', placeholder: 'Who to address it to', max: 120 },
  { key: 'email', label: 'Email', placeholder: 'quotes@…', max: 254, type: 'email' },
  { key: 'phone', label: 'Phone', placeholder: '', max: 40 },
];

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function SuppliersPanel({ initialSuppliers }) {
  const supabase = createClient();
  const router = useRouter();
  const [suppliers, setSuppliers] = useState(initialSuppliers);
  const [draft, setDraft] = useState({ name: '', contact_name: '', email: '', phone: '' });
  const [showRetired, setShowRetired] = useState(false);
  const [busy, setBusy] = useState(false);
  const [savedKey, setSavedKey] = useState(null);
  const [error, setError] = useState('');

  function check(values) {
    if (values.name !== undefined && !String(values.name).trim()) return 'A supplier needs a name.';
    if (values.email && !EMAIL_RE.test(values.email)) return `"${values.email}" doesn't look like an email address.`;
    return '';
  }

  async function add(e) {
    e.preventDefault();
    setError('');
    const row = Object.fromEntries(FIELDS.map((f) => [f.key, draft[f.key].trim() || null]));
    const problem = check({ ...row, name: row.name || '' });
    if (problem) { setError(problem); return; }
    if (suppliers.some((s) => s.name.trim().toLowerCase() === row.name.toLowerCase())) {
      setError(`There's already a supplier called "${row.name}".`);
      return;
    }
    setBusy(true);
    const { data, error: err } = await supabase.from('suppliers').insert(row)
      .select('id, name, contact_name, email, phone, notes, active').single();
    setBusy(false);
    if (err) {
      console.error(err);
      setError('Could not add that supplier.');
      return;
    }
    setSuppliers((list) => [...list, data].sort((a, b) => a.name.localeCompare(b.name)));
    setDraft({ name: '', contact_name: '', email: '', phone: '' });
    logAdminAction(supabase, 'create_supplier', data.name);
    // The Supplier column in the price list above picks it up.
    router.refresh();
  }

  async function save(supplier, field, raw) {
    setError('');
    const value = typeof raw === 'boolean' ? raw : (String(raw ?? '').trim() || null);
    if ((supplier[field] ?? null) === value) return;
    const problem = check({ [field]: value ?? '' });
    if (problem && field !== 'contact_name' && field !== 'phone') { setError(problem); return; }
    if (field === 'name' && suppliers.some((s) => s.id !== supplier.id && s.name.trim().toLowerCase() === value.toLowerCase())) {
      setError(`There's already a supplier called "${value}".`);
      return;
    }
    const previous = suppliers;
    setSuppliers((list) => list.map((s) => (s.id === supplier.id ? { ...s, [field]: value } : s)));
    const { error: err } = await supabase.from('suppliers').update({ [field]: value }).eq('id', supplier.id);
    if (err) {
      console.error(err);
      setSuppliers(previous);
      setError('Could not save that change.');
      return;
    }
    setSavedKey(`${supplier.id}:${field}`);
    setTimeout(() => setSavedKey((k) => (k === `${supplier.id}:${field}` ? null : k)), 1500);
    logAdminAction(supabase, 'update_supplier', `${supplier.name} · ${field === 'active' ? (value ? 'restored' : 'retired') : `${field.replace('_', ' ')} → ${value ?? 'blank'}`}`);
    if (field === 'name' || field === 'active') router.refresh();
  }

  const visible = suppliers.filter((s) => showRetired || s.active);
  const retiredCount = suppliers.filter((s) => !s.active).length;

  return (
    <div>
      <form className="price-add" onSubmit={add}>
        {FIELDS.map((f) => (
          <input
            key={f.key}
            type={f.type || 'text'}
            placeholder={f.key === 'name' ? 'New supplier, e.g. Midwich' : f.placeholder || f.label}
            maxLength={f.max}
            value={draft[f.key]}
            onChange={(e) => setDraft((d) => ({ ...d, [f.key]: e.target.value }))}
            aria-label={f.label}
            className={f.key === 'name' ? 'supplier-name-new' : ''}
          />
        ))}
        <button className="btn btn-primary" type="submit" disabled={busy || !draft.name.trim()}>{busy ? 'Adding…' : 'Add Supplier'}</button>
      </form>
      {error && <p className="error-text">{error}</p>}
      {suppliers.length === 0 ? (
        <div className="empty-state">No suppliers yet. Add the ones you buy from, then pick them on the price list items above.</div>
      ) : (
        <div className="table-scroll">
          <table className="data-table price-table">
            <thead>
              <tr>
                {FIELDS.map((f) => <th key={f.key}>{f.label}</th>)}
                <th />
              </tr>
            </thead>
            <tbody>
              {visible.map((s) => (
                <tr key={s.id} className={s.active ? '' : 'price-retired'}>
                  {FIELDS.map((f) => {
                    const k = `${s.id}:${f.key}`;
                    return (
                      <td key={f.key}>
                        <input
                          key={`${k}:${s[f.key] ?? ''}`}
                          type={f.type || 'text'}
                          className={`price-name-input${savedKey === k ? ' saved' : ''}`}
                          defaultValue={s[f.key] || ''}
                          placeholder={f.key === 'name' ? '' : '—'}
                          maxLength={f.max}
                          disabled={!s.active}
                          onBlur={(e) => save(s, f.key, e.target.value)}
                          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } }}
                          aria-label={`${f.label} for ${s.name}`}
                        />
                      </td>
                    );
                  })}
                  <td>
                    <button type="button" className="btn btn-ghost price-retire" onClick={() => save(s, 'active', !s.active)}>
                      {s.active ? 'Retire' : 'Restore'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {retiredCount > 0 && (
        <label className="filter-check" style={{ marginTop: 8 }}>
          <input type="checkbox" checked={showRetired} onChange={(e) => setShowRetired(e.target.checked)} /> Show {retiredCount} retired
        </label>
      )}
    </div>
  );
}
