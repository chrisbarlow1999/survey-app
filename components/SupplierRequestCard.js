'use client';

import { useState } from 'react';
import { qtyText } from '../lib/suppliers';

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// One supplier's quote request (migration 073): the items and quantities from
// a cost sheet, nothing else. Copy puts it on the clipboard as a real table
// (pastes as a table into Outlook or Gmail) with a plain-text version for
// anything that only takes text. Email opens a written email; a mailto link
// can only carry plain text, so that's a list rather than a table.
export function SupplierRequestCard({ supplier, rows, sheetName, reference, senderName }) {
  const [copied, setCopied] = useState('');
  const subject = `Quote request${reference ? ` – ${reference}` : ''}${sheetName ? ` – ${sheetName}` : ''}`;
  const greeting = supplier.contact_name ? `Hi ${supplier.contact_name.split(' ')[0]},` : 'Hi,';

  const textLines = rows.map((r) => `${qtyText(r.qty, r.unit)} x ${r.description}`);
  const textBody = [
    greeting,
    '',
    'Please could you quote for the following:',
    '',
    ...textLines,
    '',
    ...(reference ? [`Our reference: ${reference}`, ''] : []),
    'Thanks,',
    senderName || '',
  ].join('\n');

  const tableHtml = `
<table style="border-collapse:collapse;font-family:Arial,sans-serif;font-size:13px">
  <thead><tr>
    <th style="border:1px solid #999;padding:6px 10px;text-align:left;background:#f2f2f2">Item</th>
    <th style="border:1px solid #999;padding:6px 10px;text-align:right;background:#f2f2f2">Qty</th>
    <th style="border:1px solid #999;padding:6px 10px;text-align:left;background:#f2f2f2">Unit</th>
  </tr></thead>
  <tbody>${rows.map((r) => `
    <tr>
      <td style="border:1px solid #999;padding:6px 10px">${escapeHtml(r.description)}</td>
      <td style="border:1px solid #999;padding:6px 10px;text-align:right">${escapeHtml(Math.round(r.qty * 100) / 100)}</td>
      <td style="border:1px solid #999;padding:6px 10px">${escapeHtml(r.unit || 'each')}</td>
    </tr>`).join('')}
  </tbody>
</table>`;

  async function copy(kind) {
    const text = kind === 'email' ? textBody : textLines.join('\n');
    const html = kind === 'email'
      ? `<p>${escapeHtml(greeting)}</p><p>Please could you quote for the following:</p>${tableHtml}${reference ? `<p>Our reference: ${escapeHtml(reference)}</p>` : ''}<p>Thanks,<br>${escapeHtml(senderName || '')}</p>`
      : tableHtml;
    try {
      if (window.ClipboardItem && navigator.clipboard?.write) {
        await navigator.clipboard.write([new window.ClipboardItem({
          'text/html': new Blob([html], { type: 'text/html' }),
          'text/plain': new Blob([text], { type: 'text/plain' }),
        })]);
      } else {
        await navigator.clipboard.writeText(text);
      }
      setCopied(kind);
      setTimeout(() => setCopied(''), 2000);
    } catch {
      setCopied('failed');
    }
  }

  const mailto = `mailto:${encodeURIComponent(supplier.email || '')}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(textBody)}`;
  const totalQty = rows.reduce((n, r) => n + r.qty, 0);

  return (
    <div className="panel supplier-request">
      <div className="supplier-request-head">
        <div>
          <h2>{supplier.name}</h2>
          <div className="hint">
            {rows.length} item{rows.length === 1 ? '' : 's'} · {Math.round(totalQty * 100) / 100} in total
            {supplier.email ? ` · ${supplier.email}` : ' · no email address on file'}
          </div>
        </div>
        <div className="supplier-request-actions no-print">
          <button type="button" className="btn btn-ghost" onClick={() => copy('table')}>
            {copied === 'table' ? 'Copied ✓' : 'Copy table'}
          </button>
          <button type="button" className="btn btn-ghost" onClick={() => copy('email')} title="The whole email, with the table, ready to paste">
            {copied === 'email' ? 'Copied ✓' : 'Copy email'}
          </button>
          <a className="btn btn-primary" href={mailto} title={supplier.email ? `Opens a new email to ${supplier.email}` : 'Opens a new email; add the address yourself'}>
            Email
          </a>
        </div>
      </div>
      {copied === 'failed' && <p className="error-text">Your browser wouldn&apos;t allow copying. Select the table and copy it instead.</p>}
      <table className="data-table supplier-table">
        <thead>
          <tr>
            <th>Item</th>
            <th className="num">Qty</th>
            <th>Unit</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              <td className="supplier-item">{r.description}</td>
              <td className="num">{Math.round(r.qty * 100) / 100}</td>
              <td>{r.unit || 'each'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
