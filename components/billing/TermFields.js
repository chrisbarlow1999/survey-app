'use client';

import { RATE_TYPES, parsePounds, termProblems } from '../../lib/cmsBilling';
import { ALL_MONTHS, MONTH_NAMES, TERM_STATUSES } from '../../lib/billing';

// The form behind a billing_site_terms row: screens, job, rate, status,
// charging months and frequency. Used to add a site and to change one.

export function emptyTermForm(defaults = {}) {
  return {
    installed_screens: '',
    billable_screens: '',
    screens_reason: '',
    job_id: '',
    pricing: 'card', // 'card' or 'custom'
    rate_card_id: '',
    custom_amount: '',
    custom_reason: '',
    status: 'active',
    charging_months: ALL_MONTHS,
    frequency: 'monthly',
    billing_month: '',
    ...defaults,
  };
}

// An existing term as form values, for "change from a date".
export function termToForm(term) {
  if (!term) return emptyTermForm();
  return emptyTermForm({
    installed_screens: term.installed_screens ?? '',
    billable_screens: term.billable_screens ?? '',
    screens_reason: term.screens_reason || '',
    job_id: term.job_id || '',
    pricing: term.custom_monthly_pence != null ? 'custom' : 'card',
    rate_card_id: term.rate_card_id || '',
    custom_amount: term.custom_monthly_pence != null ? (term.custom_monthly_pence / 100).toFixed(2) : '',
    custom_reason: term.custom_reason || '',
    status: term.status || 'active',
    charging_months: (term.charging_months || ALL_MONTHS).map(Number),
    frequency: term.frequency || 'monthly',
    billing_month: term.billing_month || '',
  });
}

function wholeOrNull(v) {
  if (v === '' || v == null) return { value: null };
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0 || n > 10000) return { bad: true };
  return { value: n };
}

// Form values → a row for billing_site_terms (without site or date), plus any
// problems in plain English.
export function termFromForm(form) {
  const problems = [];
  const installed = wholeOrNull(form.installed_screens);
  const billable = wholeOrNull(form.billable_screens);
  if (installed.bad) problems.push('Installed screens must be a whole number.');
  if (billable.bad) problems.push('Billable screens must be a whole number.');

  let custom = null;
  if (form.pricing === 'custom') {
    custom = parsePounds(form.custom_amount);
    if (custom == null || custom < 0) problems.push('Enter the custom monthly amount in pounds, like 100.00.');
  }

  const row = {
    installed_screens: installed.value ?? null,
    billable_screens: billable.value ?? null,
    screens_reason: form.screens_reason.trim() || null,
    job_id: form.job_id || null,
    rate_card_id: form.pricing === 'card' ? form.rate_card_id || null : null,
    custom_monthly_pence: form.pricing === 'custom' ? custom : null,
    custom_reason: form.pricing === 'custom' ? form.custom_reason.trim() || null : null,
    status: form.status,
    charging_months: [...form.charging_months].sort((a, b) => a - b),
    frequency: form.frequency,
    billing_month: form.frequency === 'annual_advance' ? Number(form.billing_month) || null : null,
  };
  problems.push(...termProblems(row));
  return { row, problems };
}

export function TermFields({ form, setForm, jobs, rateCards, showStatus = true }) {
  const set = (k, v) => setForm({ ...form, [k]: v });
  const differ = form.installed_screens !== '' && form.billable_screens !== ''
    && Number(form.installed_screens) !== Number(form.billable_screens);
  const card = rateCards.find((c) => c.id === form.rate_card_id);

  function toggleMonth(mo) {
    const has = form.charging_months.includes(mo);
    set('charging_months', has ? form.charging_months.filter((x) => x !== mo) : [...form.charging_months, mo]);
  }

  return (
    <>
      <div className="field-row">
        <div className="field">
          <label>Installed screens</label>
          <input type="number" min="0" step="1" value={form.installed_screens} onChange={(e) => set('installed_screens', e.target.value)} />
        </div>
        <div className="field">
          <label>Billable screens</label>
          <input type="number" min="0" step="1" value={form.billable_screens} onChange={(e) => set('billable_screens', e.target.value)} />
        </div>
        {differ && (
          <div className="field" style={{ flex: 2, minWidth: 220 }}>
            <label className="req">Why billable differs from installed</label>
            <input value={form.screens_reason} onChange={(e) => set('screens_reason', e.target.value)} />
          </div>
        )}
        <div className="field">
          <label>Billing job</label>
          <select value={form.job_id} onChange={(e) => set('job_id', e.target.value)}>
            <option value="">None yet</option>
            {jobs.filter((j) => j.active || j.id === form.job_id).map((j) => <option key={j.id} value={j.id}>{j.name}</option>)}
          </select>
        </div>
        {showStatus && (
          <div className="field">
            <label>Status</label>
            <select value={form.status} onChange={(e) => set('status', e.target.value)}>
              {Object.entries(TERM_STATUSES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </div>
        )}
      </div>

      <div className="field-row">
        <div className="field">
          <label>Charged by</label>
          <select value={form.pricing} onChange={(e) => set('pricing', e.target.value)}>
            <option value="card">A rate card</option>
            <option value="custom">A custom monthly amount</option>
          </select>
        </div>
        {form.pricing === 'card' ? (
          <div className="field" style={{ flex: 2, minWidth: 220 }}>
            <label>Rate card</label>
            <select value={form.rate_card_id} onChange={(e) => set('rate_card_id', e.target.value)}>
              <option value="">None yet</option>
              {rateCards.filter((c) => c.active || c.id === form.rate_card_id).map((c) => (
                <option key={c.id} value={c.id}>{c.name} ({RATE_TYPES[c.rate_type]?.label})</option>
              ))}
            </select>
          </div>
        ) : (
          <>
            <div className="field">
              <label className="req">Custom amount a month (£)</label>
              <input inputMode="decimal" value={form.custom_amount} onChange={(e) => set('custom_amount', e.target.value)} placeholder="0.00" />
            </div>
            <div className="field" style={{ flex: 2, minWidth: 220 }}>
              <label className="req">Reason for the custom amount</label>
              <input value={form.custom_reason} onChange={(e) => set('custom_reason', e.target.value)} />
            </div>
          </>
        )}
        <div className="field">
          <label>Frequency</label>
          <select value={form.frequency} onChange={(e) => set('frequency', e.target.value)}>
            <option value="monthly">Monthly</option>
            <option value="annual_advance">Annually in advance</option>
          </select>
        </div>
        {form.frequency === 'annual_advance' && (
          <div className="field">
            <label className="req">Billed in</label>
            <select value={form.billing_month} onChange={(e) => set('billing_month', e.target.value)}>
              <option value="">Choose…</option>
              {ALL_MONTHS.map((mo) => <option key={mo} value={mo}>{MONTH_NAMES[mo - 1]}</option>)}
            </select>
          </div>
        )}
      </div>
      {card && card.rate_type && RATE_TYPES[card.rate_type]?.screens && form.billable_screens === '' && (
        <p className="hint" style={{ marginTop: -8 }}>This rate card charges by screen, so it needs a billable screen count.</p>
      )}

      <div className="field-row" style={{ alignItems: 'center' }}>
        <div className="field" style={{ flex: '1 1 100%' }}>
          <label>Charging months</label>
          <div className="client-grant-grid">
            {ALL_MONTHS.map((mo) => (
              <label className="client-grant-chip" key={mo}>
                <input type="checkbox" checked={form.charging_months.includes(mo)} onChange={() => toggleMonth(mo)} />
                {MONTH_NAMES[mo - 1]}
              </label>
            ))}
          </div>
          <p className="hint" style={{ margin: '6px 0 0' }}>
            All twelve unless the site is seasonal and only pays for part of the year.
          </p>
        </div>
      </div>
    </>
  );
}
