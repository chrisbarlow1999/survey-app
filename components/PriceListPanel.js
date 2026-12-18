'use client';

import { useMemo, useState } from 'react';
import { createClient } from '../lib/supabaseClient';
import { logAdminAction } from '../lib/logAdminAction';
import { formatGBPExact } from '../lib/money';
import { SearchSelect } from './SearchSelect';
import { clientOptions } from '../lib/searchOptions';

// Admin → Price List. Edits the cost-sheet catalogue (price_items) and, with a
// client picked, that client's own prices (price_client_rates). Every box
// saves when you leave it, like the project details panel.
//
// Items are retired rather than deleted: one with a survey link (match_key)
// is what a sheet built from a survey looks for, and switching it off is
// reversible where a delete isn't. Retired items drop out of the cost sheet's
// "Add from catalogue" list.

const UNITS = ['each', 'day', 'hour', 'metre', 'set'];
const MAX = 1000000;

// '£1,234.50' → 1234.5; '' → null; nonsense → NaN.
function parseMoney(v) {
  const s = String(v ?? '').replace(/[£,\s]/g, '');
  if (!s) return null;
  const n = Number(s);
  if (!Number.isFinite(n) || n < 0 || n > MAX) return NaN;
  return Math.round(n * 100) / 100;
}

function moneyText(n) {
  return n == null ? '' : Number(n).toFixed(2);
}

function margin(cost, price) {
  if (cost == null || price == null) return null;
  const c = Number(cost);
  const p = Number(price);
  return { amount: p - c, pct: p > 0 ? ((p - c) / p) * 100 : null };
}

// What a survey link means, in words.
function linkLabel(key) {
  if (!key) return null;
  if (key === 'engineer_day') return 'Engineer days';
  const [kind, rest] = key.split(':');
  if (kind === 'screen') return `Survey screen: ${rest}`;
  if (kind === 'mount') return `Survey mount: ${rest}`;
  return key;
}

function MarginCell({ cost, price }) {
  const m = margin(cost, price);
  if (!m) return <span className="muted">—</span>;
  return (
    <span className={m.amount < 0 ? 'price-negative' : ''}>
      {formatGBPExact(m.amount)}
      {m.pct != null && <span className="price-pct"> · {Math.round(m.pct)}%</span>}
    </span>
  );
}

// suppliers: for the Supplier column (migration 073); null hides it until 073 is run.
export function PriceListPanel({ initialItems, clients, initialRates, suppliers = null }) {
  const supabase = createClient();
  const [items, setItems] = useState(initialItems);
  const [rates, setRates] = useState(initialRates);
  const [query, setQuery] = useState('');
  const [showRetired, setShowRetired] = useState(false);
  const [clientId, setClientId] = useState('');
  const [supplierFilter, setSupplierFilter] = useState('');
  const showSuppliers = Array.isArray(suppliers);
  const activeSuppliers = showSuppliers ? suppliers.filter((s) => s.active) : [];
  const [savingKey, setSavingKey] = useState(null);
  const [savedKey, setSavedKey] = useState(null);
  const [error, setError] = useState('');
  const [draft, setDraft] = useState({ name: '', unit: 'each', cost: '', price: '' });
  const [adding, setAdding] = useState(false);

  const client = clients.find((c) => c.id === clientId);
  const rateFor = useMemo(() => {
    const map = {};
    rates.filter((r) => r.client_id === clientId).forEach((r) => { map[r.price_item_id] = r; });
    return map;
  }, [rates, clientId]);
  // How many items each client has its own prices for, for the picker.
  const rateCounts = useMemo(() => {
    const map = {};
    rates.forEach((r) => {
      if (r.cost != null || r.price != null) map[r.client_id] = (map[r.client_id] || 0) + 1;
    });
    return map;
  }, [rates]);

  const visible = items
    .filter((i) => showRetired || i.active)
    .filter((i) => !supplierFilter || (supplierFilter === 'none' ? !i.supplier_id : i.supplier_id === supplierFilter))
    .filter((i) => !query || `${i.name} ${linkLabel(i.match_key) || ''}`.toLowerCase().includes(query.toLowerCase()))
    .sort((a, b) => (Number(b.active) - Number(a.active)) || a.name.localeCompare(b.name));
  const unpriced = items.filter((i) => i.active && i.default_price == null).length;

  function flash(key) {
    setSavedKey(key);
    setTimeout(() => setSavedKey((k) => (k === key ? null : k)), 1500);
  }

  async function saveItem(item, field, raw) {
    setError('');
    let value = raw;
    if (field === 'name') {
      value = String(raw || '').trim();
      if (!value) { setError('An item needs a name.'); return; }
      if (value.length > 120) { setError('Keep item names to 120 characters.'); return; }
    }
    if (field === 'default_cost' || field === 'default_price') {
      value = parseMoney(raw);
      if (Number.isNaN(value)) { setError(`Prices need to be a number between £0 and £${MAX.toLocaleString('en-GB')}.`); return; }
    }
    // Nothing changed (tabbing through a box): don't write or log anything.
    // Money comes back from the database as a string, hence the Number().
    const old = item[field] ?? null;
    const isMoney = field === 'default_cost' || field === 'default_price';
    const same = isMoney
      ? (old == null && value == null) || (old != null && value != null && Number(old) === value)
      : old === value;
    if (same) return;

    const key = `${item.id}:${field}`;
    setSavingKey(key);
    const previous = items;
    setItems((list) => list.map((i) => (i.id === item.id ? { ...i, [field]: value } : i)));
    const { error: err } = await supabase.from('price_items').update({ [field]: value }).eq('id', item.id);
    setSavingKey(null);
    if (err) {
      console.error(err);
      setItems(previous);
      setError('Could not save that change.');
      return;
    }
    flash(key);
    const what = { name: 'name', unit: 'unit', default_cost: 'cost', default_price: 'sell price', active: 'status', supplier_id: 'supplier' }[field];
    const shown = field === 'default_cost' || field === 'default_price' ? formatGBPExact(value)
      : field === 'active' ? (value ? 'restored' : 'retired')
      : field === 'supplier_id' ? ((suppliers || []).find((s) => s.id === value)?.name || 'none')
      : value;
    logAdminAction(supabase, 'update_price_item', `${item.name} · ${what} → ${shown}`);
  }

  async function saveRate(item, field, raw) {
    setError('');
    const value = parseMoney(raw);
    if (Number.isNaN(value)) { setError(`Prices need to be a number between £0 and £${MAX.toLocaleString('en-GB')}.`); return; }
    const existing = rateFor[item.id];
    const current = existing ? existing[field] : null;
    if ((current == null && value == null) || (current != null && value != null && Number(current) === value)) return;

    const key = `${item.id}:rate_${field}`;
    setSavingKey(key);
    const next = { cost: existing?.cost ?? null, price: existing?.price ?? null, [field]: value };
    let res;
    if (next.cost == null && next.price == null) {
      // Both blank: no special price for this client any more.
      res = await supabase.from('price_client_rates').delete().eq('price_item_id', item.id).eq('client_id', clientId);
      if (!res.error) setRates((list) => list.filter((r) => !(r.price_item_id === item.id && r.client_id === clientId)));
    } else {
      res = await supabase
        .from('price_client_rates')
        .upsert({ price_item_id: item.id, client_id: clientId, cost: next.cost, price: next.price }, { onConflict: 'price_item_id,client_id' })
        .select('id, price_item_id, client_id, cost, price')
        .single();
      if (!res.error) {
        setRates((list) => [...list.filter((r) => !(r.price_item_id === item.id && r.client_id === clientId)), res.data]);
      }
    }
    setSavingKey(null);
    if (res.error) {
      console.error(res.error);
      setError('Could not save that client price.');
      return;
    }
    flash(key);
    logAdminAction(supabase, 'update_client_price', `${client?.name || 'Client'} · ${item.name} · ${field === 'cost' ? 'cost' : 'sell price'} → ${value == null ? 'standard' : formatGBPExact(value)}`);
  }

  async function addItem(e) {
    e.preventDefault();
    setError('');
    const name = draft.name.trim();
    if (!name) { setError('Give the new item a name.'); return; }
    if (items.some((i) => i.name.toLowerCase() === name.toLowerCase())) {
      setError(`There's already an item called "${name}". If it's retired, tick "Show retired" and restore it.`);
      return;
    }
    const cost = parseMoney(draft.cost);
    const price = parseMoney(draft.price);
    if (Number.isNaN(cost) || Number.isNaN(price)) {
      setError(`Prices need to be a number between £0 and £${MAX.toLocaleString('en-GB')}.`);
      return;
    }
    setAdding(true);
    const { data, error: err } = await supabase
      .from('price_items')
      .insert({ name, unit: draft.unit, default_cost: cost, default_price: price })
      .select('id, name, unit, default_cost, default_price, match_key, active, created_at')
      .single();
    setAdding(false);
    if (err) {
      console.error(err);
      setError('Could not add that item.');
      return;
    }
    setItems((list) => [...list, data]);
    setDraft({ name: '', unit: draft.unit, cost: '', price: '' });
    logAdminAction(supabase, 'create_price_item', name);
  }

  function moneyInput(item, field, value, onSave, placeholder) {
    const key = `${item.id}:${field}`;
    return (
      <div className={`price-input${savingKey === key ? ' saving' : ''}${savedKey === key ? ' saved' : ''}`}>
        <span>£</span>
        <input
          // Remounts when the stored value changes, so a refused save rolls back.
          key={`${key}:${value ?? ''}`}
          type="text"
          inputMode="decimal"
          defaultValue={moneyText(value)}
          placeholder={placeholder}
          disabled={!item.active}
          onBlur={(e) => onSave(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } }}
          aria-label={`${field.replace('rate_', 'client ').replace('default_', '').replace('price', 'sell price')} for ${item.name}`}
        />
      </div>
    );
  }

  return (
    <div className="price-list">
      <form className="price-add" onSubmit={addItem}>
        <input type="text" placeholder="New item, e.g. 4G router" value={draft.name} onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))} aria-label="New item name" />
        <select value={draft.unit} onChange={(e) => setDraft((d) => ({ ...d, unit: e.target.value }))} aria-label="Unit">
          {UNITS.map((u) => <option key={u} value={u}>per {u}</option>)}
        </select>
        <input type="text" inputMode="decimal" placeholder="Cost £" value={draft.cost} onChange={(e) => setDraft((d) => ({ ...d, cost: e.target.value }))} aria-label="Cost" />
        <input type="text" inputMode="decimal" placeholder="Sell £" value={draft.price} onChange={(e) => setDraft((d) => ({ ...d, price: e.target.value }))} aria-label="Sell price" />
        <button className="btn btn-primary" type="submit" disabled={adding || !draft.name.trim()}>{adding ? 'Adding…' : 'Add Item'}</button>
      </form>

      <div className="filter-row price-filters">
        <input type="text" placeholder="Search items…" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search items" />
        <div className="price-client-pick">
          <SearchSelect
            value={clientId}
            onChange={setClientId}
            emptyLabel="Standard prices only"
            ariaLabel="Show a client's prices"
            options={clientOptions(clients).map((o) => ({ ...o, label: rateCounts[o.value] ? `${o.label} (${rateCounts[o.value]} own price${rateCounts[o.value] === 1 ? '' : 's'})` : o.label }))}
          />
        </div>
        {showSuppliers && suppliers.length > 0 && (
          <select value={supplierFilter} onChange={(e) => setSupplierFilter(e.target.value)} aria-label="Filter by supplier" style={{ width: 'auto' }}>
            <option value="">All suppliers</option>
            <option value="none">No supplier set</option>
            {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        )}
        <label className="filter-check">
          <input type="checkbox" checked={showRetired} onChange={(e) => setShowRetired(e.target.checked)} /> Show retired
        </label>
      </div>

      {unpriced > 0 && (
        <p className="hint price-warning">
          {unpriced} item{unpriced === 1 ? ' has' : 's have'} no sell price yet, so {unpriced === 1 ? 'it adds' : 'they add'} to cost sheets at £0.
        </p>
      )}
      {error && <p className="error-text">{error}</p>}

      <div className="table-scroll">
        <table className="data-table price-table">
          <thead>
            <tr>
              <th>Item</th>
              <th>Unit</th>
              <th className="num">Cost</th>
              <th className="num">Sell</th>
              <th className="num">Margin</th>
              {showSuppliers && <th>Supplier</th>}
              {client && <th className="num price-client-col">{client.name} cost</th>}
              {client && <th className="num price-client-col">{client.name} sell</th>}
              {client && <th className="num price-client-col">{client.name} margin</th>}
              <th />
            </tr>
          </thead>
          <tbody>
            {visible.length === 0 && (
              <tr><td colSpan={(client ? 9 : 6) + (showSuppliers ? 1 : 0)} className="muted">{query ? 'No items match.' : 'No items yet. Add one above.'}</td></tr>
            )}
            {visible.map((item) => {
              const rate = rateFor[item.id];
              const nameKey = `${item.id}:name`;
              const unitKey = `${item.id}:unit`;
              const units = UNITS.includes(item.unit) ? UNITS : [...UNITS, item.unit];
              return (
                <tr key={item.id} className={item.active ? '' : 'price-retired'}>
                  <td className="price-name">
                    <input
                      key={`${nameKey}:${item.name}`}
                      type="text"
                      className={`price-name-input${savingKey === nameKey ? ' saving' : ''}${savedKey === nameKey ? ' saved' : ''}`}
                      defaultValue={item.name}
                      disabled={!item.active}
                      onBlur={(e) => saveItem(item, 'name', e.target.value)}
                      onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } }}
                      aria-label="Item name"
                    />
                    {item.match_key && (
                      <span className="price-link" title="A cost sheet built from a survey adds this item automatically">
                        {linkLabel(item.match_key)}
                      </span>
                    )}
                  </td>
                  <td>
                    <select
                      className={`price-unit${savedKey === unitKey ? ' saved' : ''}`}
                      value={item.unit}
                      disabled={!item.active}
                      onChange={(e) => saveItem(item, 'unit', e.target.value)}
                      aria-label={`Unit for ${item.name}`}
                    >
                      {units.map((u) => <option key={u} value={u}>per {u}</option>)}
                    </select>
                  </td>
                  <td className="num">{moneyInput(item, 'default_cost', item.default_cost, (v) => saveItem(item, 'default_cost', v), '—')}</td>
                  <td className="num">{moneyInput(item, 'default_price', item.default_price, (v) => saveItem(item, 'default_price', v), 'Not set')}</td>
                  <td className="num"><MarginCell cost={item.default_cost} price={item.default_price} /></td>
                  {showSuppliers && (
                    <td>
                      <select
                        className={`price-unit${savedKey === `${item.id}:supplier_id` ? ' saved' : ''}`}
                        value={item.supplier_id || ''}
                        disabled={!item.active}
                        onChange={(e) => saveItem(item, 'supplier_id', e.target.value || null)}
                        aria-label={`Supplier for ${item.name}`}
                      >
                        <option value="">—</option>
                        {activeSuppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                        {/* A retired supplier still set on an item stays visible. */}
                        {item.supplier_id && !activeSuppliers.some((s) => s.id === item.supplier_id) && (
                          <option value={item.supplier_id}>{suppliers.find((s) => s.id === item.supplier_id)?.name || 'Unknown'} (retired)</option>
                        )}
                      </select>
                    </td>
                  )}
                  {client && (
                    <td className="num price-client-col">
                      {moneyInput(item, 'rate_cost', rate?.cost ?? null, (v) => saveRate(item, 'cost', v), moneyText(item.default_cost) || 'Standard')}
                    </td>
                  )}
                  {client && (
                    <td className="num price-client-col">
                      {moneyInput(item, 'rate_price', rate?.price ?? null, (v) => saveRate(item, 'price', v), moneyText(item.default_price) || 'Standard')}
                    </td>
                  )}
                  {client && (
                    <td className="num price-client-col">
                      <MarginCell cost={rate?.cost ?? item.default_cost} price={rate?.price ?? item.default_price} />
                    </td>
                  )}
                  <td>
                    <button
                      type="button"
                      className="btn btn-ghost price-retire"
                      onClick={() => saveItem(item, 'active', !item.active)}
                      title={item.active ? 'Take it out of the cost sheet catalogue. Existing sheets keep it.' : 'Put it back in the catalogue'}
                    >
                      {item.active ? 'Retire' : 'Restore'}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {client && (
        <p className="hint">
          {client.name}&apos;s own prices. Leave a box blank (the grey figure) to use the standard price; clear
          both to remove their special price for that item.
        </p>
      )}
    </div>
  );
}
