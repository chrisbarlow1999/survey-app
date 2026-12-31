'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '../../lib/supabaseClient';
import { RATE_TYPES, START_RULES, formatPence, parsePounds } from '../../lib/cmsBilling';
import { currentPriceText, todayUk } from '../../lib/billing';
import { formatDate } from '../../lib/formatDate';

// Billing setup: settings, jobs, rate cards and sector switches (migration
// 075). Every change is recorded in the billing history by the database.
export function BillingSetup({ settings, jobs, rateCards, sectors, clients, sectorSettings }) {
  const supabase = createClient();
  const router = useRouter();
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Runs one change; true if it worked. A change matching no rows (refused by
  // the database) comes back with no error, so .select() is used to tell.
  async function run(key, fn, failText) {
    setBusy(key);
    setError('');
    setNotice('');
    const { data, error: err } = await fn();
    setBusy(null);
    if (err) {
      console.error(err);
      setError(err.code === '23505' ? 'That name is already in use.' : `${failText} ${err.message || ''}`.trim());
      return null;
    }
    if (Array.isArray(data) && data.length === 0) {
      setError('That change was refused: you may not have permission to change billing.');
      return null;
    }
    router.refresh();
    return data || true;
  }

  return (
    <>
      {error && <div className="panel"><p className="error-text" style={{ margin: 0 }}>{error}</p></div>}
      {notice && <div className="panel"><p className="hint" style={{ margin: 0 }}>{notice}</p></div>}
      <SettingsPanel settings={settings} busy={busy} run={run} supabase={supabase} setNotice={setNotice} />
      <JobsPanel jobs={jobs} busy={busy} run={run} supabase={supabase} />
      <RateCardsPanel rateCards={rateCards} busy={busy} run={run} supabase={supabase} setError={setError} />
      <SectorsPanel
        sectors={sectors}
        clients={clients}
        sectorSettings={sectorSettings}
        jobs={jobs}
        rateCards={rateCards}
        busy={busy}
        run={run}
        supabase={supabase}
      />
    </>
  );
}

// ---------- settings ----------

function SettingsPanel({ settings, busy, run, supabase, setNotice }) {
  const [form, setForm] = useState({
    start_rule: settings?.start_rule || 'next_month',
    auto_go_live: settings?.auto_go_live || '',
    change_alert_pct: settings?.change_alert_pct ?? 10,
  });

  async function save(e) {
    e.preventDefault();
    const pct = Number(form.change_alert_pct);
    if (!Number.isFinite(pct) || pct < 0) return;
    const ok = await run('settings', () => supabase.from('billing_settings')
      .update({
        start_rule: form.start_rule,
        auto_go_live: form.auto_go_live || null,
        change_alert_pct: pct,
        updated_at: new Date().toISOString(),
      })
      .eq('id', true)
      .select('id'), 'Could not save the settings.');
    if (ok) setNotice('Settings saved.');
  }

  return (
    <div className="panel">
      <h2>Settings</h2>
      <form onSubmit={save}>
        <div className="field-row">
          <div className="field">
            <label>Billing starts</label>
            <select value={form.start_rule} onChange={(e) => setForm({ ...form, start_rule: e.target.value })}>
              {Object.entries(START_RULES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </div>
          <div className="field">
            <label>Automatic creation from</label>
            <input type="date" value={form.auto_go_live} onChange={(e) => setForm({ ...form, auto_go_live: e.target.value })} />
          </div>
          <div className="field">
            <label>Warn when a charge moves by more than (%)</label>
            <input type="number" min="0" step="0.5" value={form.change_alert_pct} onChange={(e) => setForm({ ...form, change_alert_pct: e.target.value })} />
          </div>
        </div>
        <p className="hint">
          Automatic creation: projects completed on or after this date are added to the billing list
          when they complete. Leave it empty to keep automatic creation off. Projects completed before
          it are never added automatically.
        </p>
        <div className="actions-row" style={{ marginBottom: 0 }}>
          <button className="btn btn-primary" type="submit" disabled={busy === 'settings'}>
            {busy === 'settings' ? 'Saving…' : 'Save settings'}
          </button>
        </div>
      </form>
    </div>
  );
}

// ---------- jobs ----------

function JobsPanel({ jobs, busy, run, supabase }) {
  const [form, setForm] = useState({ name: '', reference: '' });
  const [editing, setEditing] = useState(null);

  async function add(e) {
    e.preventDefault();
    if (!form.name.trim()) return;
    const ok = await run('job:new', () => supabase.from('billing_jobs')
      .insert({ name: form.name.trim(), reference: form.reference.trim() || null })
      .select('id'), 'Could not add that job.');
    if (ok) setForm({ name: '', reference: '' });
  }

  async function saveEdit(job) {
    if (!editing.name.trim()) return;
    const ok = await run(`job:${job.id}`, () => supabase.from('billing_jobs')
      .update({ name: editing.name.trim(), reference: editing.reference.trim() || null })
      .eq('id', job.id)
      .select('id'), 'Could not save that job.');
    if (ok) setEditing(null);
  }

  return (
    <div className="panel" style={{ padding: '14px 16px' }}>
      <h2>Billing jobs <span className="panel-count">{jobs.length}</span></h2>
      <p className="hint">
        What finance bills against. Several sectors can share a job; each sector has a default job, and
        a single site can be moved to another.
      </p>
      <form onSubmit={add} className="filter-row" style={{ marginBottom: 12 }}>
        <input aria-label="Job name" placeholder="Job name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        <input aria-label="Job reference" placeholder="Job reference (optional)" value={form.reference} onChange={(e) => setForm({ ...form, reference: e.target.value })} />
        <button className="btn btn-primary" type="submit" disabled={busy === 'job:new' || !form.name.trim()}>Add job</button>
      </form>
      {jobs.length === 0 && <div className="empty-state">No billing jobs yet.</div>}
      {jobs.map((j) => (
        <div className={`event-row${j.active ? '' : ' muted'}`} key={j.id}>
          <div className="event-main">
            {editing?.id === j.id ? (
              <div className="filter-row">
                <input aria-label="Job name" value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} />
                <input aria-label="Job reference" value={editing.reference} onChange={(e) => setEditing({ ...editing, reference: e.target.value })} placeholder="Reference" />
              </div>
            ) : (
              <>
                <div className="site">
                  {j.name}
                  {!j.active && <span className="client-badge">Inactive</span>}
                </div>
                <div className="meta">{j.reference || 'No reference'}</div>
              </>
            )}
          </div>
          <div className="event-actions">
            {editing?.id === j.id ? (
              <>
                <button className="btn btn-primary" type="button" disabled={busy === `job:${j.id}`} onClick={() => saveEdit(j)}>Save</button>
                <button className="btn btn-ghost" type="button" onClick={() => setEditing(null)}>Cancel</button>
              </>
            ) : (
              <>
                <button className="btn btn-ghost" type="button" onClick={() => setEditing({ id: j.id, name: j.name, reference: j.reference || '' })}>Edit</button>
                <button
                  className="btn btn-ghost"
                  type="button"
                  disabled={busy === `job:${j.id}`}
                  onClick={() => run(`job:${j.id}`, () => supabase.from('billing_jobs').update({ active: !j.active }).eq('id', j.id).select('id'), 'Could not change that job.')}
                >
                  {j.active ? 'Make inactive' : 'Make active'}
                </button>
              </>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

// ---------- rate cards ----------

const EMPTY_PRICE = { effective_from: '', fixed: '', per_screen: '', annual_method: 'daily', change_reason: '' };

// Which price boxes a rate type uses, and what they're called.
function priceFields(type) {
  switch (type) {
    case 'per_screen_monthly': return { per: 'Price per screen, a month' };
    case 'per_site_monthly': return { fixed: 'Price per site, a month' };
    case 'annual_screens': return { fixed: 'Base fee, a year', per: 'Price per screen, a year', annual: true };
    case 'annual_fixed': return { fixed: 'Fee, a year', annual: true };
    default: return {};
  }
}

// Validates and converts a price form to a rate_card_versions row, or returns
// a problem in words.
function priceRow(type, form) {
  const f = priceFields(type);
  if (!form.effective_from) return { problem: 'Give the date this price starts.' };
  const row = { effective_from: form.effective_from, fixed_pence: null, per_screen_pence: null, annual_method: f.annual ? form.annual_method : 'daily' };
  if (f.fixed) {
    const p = parsePounds(form.fixed);
    if (p == null || p < 0) return { problem: `${f.fixed}: enter an amount in pounds, like 25.00.` };
    row.fixed_pence = p;
  }
  if (f.per) {
    const p = parsePounds(form.per_screen);
    if (p == null || p < 0) return { problem: `${f.per}: enter an amount in pounds, like 10.00.` };
    row.per_screen_pence = p;
  }
  if (form.change_reason?.trim()) row.change_reason = form.change_reason.trim();
  return { row };
}

function PriceInputs({ type, form, setForm }) {
  const f = priceFields(type);
  return (
    <div className="field-row">
      <div className="field">
        <label className="req">Price starts</label>
        <input type="date" value={form.effective_from} onChange={(e) => setForm({ ...form, effective_from: e.target.value })} />
      </div>
      {f.fixed && (
        <div className="field">
          <label className="req">{f.fixed} (£)</label>
          <input inputMode="decimal" value={form.fixed} onChange={(e) => setForm({ ...form, fixed: e.target.value })} placeholder="0.00" />
        </div>
      )}
      {f.per && (
        <div className="field">
          <label className="req">{f.per} (£)</label>
          <input inputMode="decimal" value={form.per_screen} onChange={(e) => setForm({ ...form, per_screen: e.target.value })} placeholder="0.00" />
        </div>
      )}
      {f.annual && (
        <div className="field">
          <label>Charged</label>
          <select value={form.annual_method} onChange={(e) => setForm({ ...form, annual_method: e.target.value })}>
            <option value="daily">By days (÷ 365 × days in the month)</option>
            <option value="twelfths">Equal twelfths (÷ 12)</option>
          </select>
        </div>
      )}
    </div>
  );
}

function RateCardsPanel({ rateCards, busy, run, supabase, setError }) {
  const today = todayUk();
  const [form, setForm] = useState({ name: '', rate_type: 'per_screen_monthly', ...EMPTY_PRICE, effective_from: today });
  const [pricing, setPricing] = useState(null); // { cardId, ...EMPTY_PRICE }
  const [openHistory, setOpenHistory] = useState(null);

  async function add(e) {
    e.preventDefault();
    if (!form.name.trim()) { setError('A rate card needs a name.'); return; }
    const { row, problem } = priceRow(form.rate_type, form);
    if (problem) { setError(problem); return; }
    const created = await run('card:new', () => supabase.from('rate_cards')
      .insert({ name: form.name.trim(), rate_type: form.rate_type })
      .select('id'), 'Could not add that rate card.');
    if (!created) return;
    const cardId = created[0].id;
    const ok = await run('card:new', () => supabase.from('rate_card_versions')
      .insert({ ...row, rate_card_id: cardId })
      .select('id'), 'The rate card was made but its price could not be saved.');
    if (!ok) {
      // Don't leave a card with no price behind.
      await supabase.from('rate_cards').delete().eq('id', cardId);
      return;
    }
    setForm({ name: '', rate_type: form.rate_type, ...EMPTY_PRICE, effective_from: today });
  }

  async function addPrice(card) {
    const { row, problem } = priceRow(card.rate_type, pricing);
    if (problem) { setError(problem); return; }
    if (!row.change_reason) { setError('Give a reason for the price change.'); return; }
    const ok = await run(`card:${card.id}`, () => supabase.from('rate_card_versions')
      .insert({ ...row, rate_card_id: card.id })
      .select('id'), 'Could not add that price.');
    if (ok) setPricing(null);
  }

  return (
    <div className="panel" style={{ padding: '14px 16px' }}>
      <h2>Rate cards <span className="panel-count">{rateCards.length}</span></h2>
      <p className="hint">
        A rate card&apos;s type can&apos;t change once made. Its price can: add a new price from a date and
        earlier months keep the old one. A custom amount for a single site is set on that site, not here.
      </p>

      <form onSubmit={add} className="panel" style={{ margin: '0 0 14px', padding: 12 }}>
        <div className="field-row">
          <div className="field" style={{ flex: 2, minWidth: 220 }}>
            <label className="req">Rate card name</label>
            <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </div>
          <div className="field">
            <label className="req">Type</label>
            <select value={form.rate_type} onChange={(e) => setForm({ ...form, rate_type: e.target.value })}>
              {Object.entries(RATE_TYPES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </select>
          </div>
        </div>
        <PriceInputs type={form.rate_type} form={form} setForm={setForm} />
        <div className="actions-row" style={{ marginBottom: 0 }}>
          <button className="btn btn-primary" type="submit" disabled={busy === 'card:new'}>
            {busy === 'card:new' ? 'Adding…' : 'Add rate card'}
          </button>
        </div>
      </form>

      {rateCards.length === 0 && <div className="empty-state">No rate cards yet.</div>}
      {rateCards.map((c) => (
        <div key={c.id} style={{ borderBottom: '1px solid var(--border)', padding: '10px 0' }}>
          <div className={`event-row${c.active ? '' : ' muted'}`} style={{ borderBottom: 'none', padding: 0 }}>
            <div className="event-main">
              <div className="site">
                {c.name}
                <span className="client-badge">{RATE_TYPES[c.rate_type]?.label || c.rate_type}</span>
                {!c.active && <span className="client-badge">Inactive</span>}
              </div>
              <div className="meta">Today: {currentPriceText(c, today, formatPence)}</div>
            </div>
            <div className="event-actions">
              <button className="btn btn-ghost" type="button" onClick={() => setOpenHistory(openHistory === c.id ? null : c.id)}>
                {openHistory === c.id ? 'Hide prices' : `Prices (${c.versions.length})`}
              </button>
              <button className="btn btn-ghost" type="button" onClick={() => setPricing(pricing?.cardId === c.id ? null : { cardId: c.id, ...EMPTY_PRICE })}>
                {pricing?.cardId === c.id ? 'Cancel' : 'New price'}
              </button>
              <button
                className="btn btn-ghost"
                type="button"
                disabled={busy === `card:${c.id}`}
                onClick={() => run(`card:${c.id}`, () => supabase.from('rate_cards').update({ active: !c.active }).eq('id', c.id).select('id'), 'Could not change that rate card.')}
              >
                {c.active ? 'Make inactive' : 'Make active'}
              </button>
            </div>
          </div>

          {openHistory === c.id && (
            <div className="table-scroll" style={{ marginTop: 8 }}>
              <table className="data-table" style={{ minWidth: 0 }}>
                <thead><tr><th>From</th><th className="num">Fixed</th><th className="num">Per screen</th><th>Charged</th><th>Reason</th></tr></thead>
                <tbody>
                  {c.versions.map((v) => (
                    <tr key={v.id}>
                      <td>{formatDate(v.effective_from)}</td>
                      <td className="num">{v.fixed_pence == null ? '—' : formatPence(v.fixed_pence)}</td>
                      <td className="num">{v.per_screen_pence == null ? '—' : formatPence(v.per_screen_pence)}</td>
                      <td>{RATE_TYPES[c.rate_type]?.annual ? (v.annual_method === 'twelfths' ? 'Twelfths' : 'By days') : 'Monthly'}</td>
                      <td style={{ whiteSpace: 'normal' }}>{v.change_reason || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {pricing?.cardId === c.id && (
            <div className="panel" style={{ margin: '10px 0 0', padding: 12 }}>
              <PriceInputs type={c.rate_type} form={pricing} setForm={setPricing} />
              <div className="field-row">
                <div className="field" style={{ flex: '1 1 100%' }}>
                  <label className="req">Reason for the change</label>
                  <input value={pricing.change_reason} onChange={(e) => setPricing({ ...pricing, change_reason: e.target.value })} />
                </div>
              </div>
              <div className="actions-row" style={{ marginBottom: 0 }}>
                <button className="btn btn-primary" type="button" disabled={busy === `card:${c.id}`} onClick={() => addPrice(c)}>Add price</button>
              </div>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

// ---------- sectors ----------

function SectorsPanel({ sectors, clients, sectorSettings, jobs, rateCards, busy, run, supabase }) {
  const settingsBySector = Object.fromEntries(sectorSettings.map((s) => [s.sector_id, s]));
  const clientName = Object.fromEntries(clients.map((c) => [c.id, c.name]));
  const withSectors = new Set(sectors.map((s) => s.client_id));
  const noSectors = clients.filter((c) => !withSectors.has(c.id));

  const rows = [...sectors].sort((a, b) =>
    (clientName[a.client_id] || '').localeCompare(clientName[b.client_id] || '') || a.name.localeCompare(b.name));

  function save(sector, patch) {
    const current = settingsBySector[sector.id] || { enabled: false, allowed: true, default_job_id: null, default_rate_card_id: null };
    const next = { ...current, ...patch };
    if (!next.allowed) next.enabled = false;
    return run(`sector:${sector.id}`, () => supabase.from('billing_sector_settings')
      .upsert({
        sector_id: sector.id,
        enabled: next.enabled,
        allowed: next.allowed,
        default_job_id: next.default_job_id || null,
        default_rate_card_id: next.default_rate_card_id || null,
        updated_at: new Date().toISOString(),
      }, { onConflict: 'sector_id' })
      .select('sector_id'), 'Could not save that sector.');
  }

  return (
    <div className="panel" style={{ padding: '14px 16px' }}>
      <h2>Sectors <span className="panel-count">{sectors.length}</span></h2>
      <p className="hint">
        Billing is off for every sector until switched on here. A sector marked &quot;never billed&quot;
        can&apos;t be switched on. New sites from completed projects use the sector&apos;s default job and
        rate card.
      </p>
      {noSectors.length > 0 && (
        <p className="hint">
          {noSectors.length} client{noSectors.length === 1 ? ' has' : 's have'} no sectors and can&apos;t be
          billed until a super admin adds one in Admin → Clients: {noSectors.map((c) => c.name).join(', ')}.
        </p>
      )}
      {rows.length === 0 ? (
        <div className="empty-state">No sectors set up yet.</div>
      ) : (
        <div className="table-scroll">
          <table className="data-table" style={{ minWidth: 820 }}>
            <thead>
              <tr><th>Client</th><th>Sector</th><th>Billing</th><th>Default job</th><th>Default rate card</th><th>Never billed</th></tr>
            </thead>
            <tbody>
              {rows.map((s) => {
                const st = settingsBySector[s.id] || { enabled: false, allowed: true };
                const disabled = busy === `sector:${s.id}`;
                return (
                  <tr key={s.id}>
                    <td>{clientName[s.client_id] || '—'}</td>
                    <td>{s.name}</td>
                    <td>
                      <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <input type="checkbox" checked={!!st.enabled} disabled={disabled || !st.allowed} onChange={(e) => save(s, { enabled: e.target.checked })} />
                        {st.enabled ? 'On' : 'Off'}
                      </label>
                    </td>
                    <td>
                      <select className="inline-select" value={st.default_job_id || ''} disabled={disabled} onChange={(e) => save(s, { default_job_id: e.target.value })}>
                        <option value="">None</option>
                        {jobs.filter((j) => j.active || j.id === st.default_job_id).map((j) => <option key={j.id} value={j.id}>{j.name}</option>)}
                      </select>
                    </td>
                    <td>
                      <select className="inline-select" value={st.default_rate_card_id || ''} disabled={disabled} onChange={(e) => save(s, { default_rate_card_id: e.target.value })}>
                        <option value="">None</option>
                        {rateCards.filter((c) => c.active || c.id === st.default_rate_card_id).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                      </select>
                    </td>
                    <td>
                      <input
                        type="checkbox"
                        aria-label={`Never bill ${s.name}`}
                        checked={!st.allowed}
                        disabled={disabled}
                        onChange={(e) => {
                          if (e.target.checked && st.enabled && !confirm(`Turn billing off for ${s.name} and mark it never billed?`)) return;
                          save(s, { allowed: !e.target.checked });
                        }}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
