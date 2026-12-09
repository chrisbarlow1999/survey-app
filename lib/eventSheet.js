import ExcelJS from 'exceljs';

// Reads a client's events spreadsheet (.xlsx or .csv) into plain text grids,
// one per sheet. Server-only: exceljs is far too heavy to ship to the browser.
//
// It doesn't interpret anything. Choosing columns, reading dates and matching
// venues happen in the browser (lib/eventImport.js), so the import screen can
// re-read the grid instantly whenever a column choice changes.

const MAX_ROWS = 2000;
const MAX_COLS = 30;
const MAX_SHEETS = 12;

function pad(n) { return String(n).padStart(2, '0'); }

// Excel stores dates as UTC, so the UTC parts are the ones the sheet shows.
function dateText(d) {
  if (Number.isNaN(d.getTime())) return '';
  const time = `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
  // A time-only cell is a date on 30/12/1899.
  if (d.getUTCFullYear() < 1901) return time;
  const day = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  return time === '00:00' ? day : `${day} ${time}`;
}

function cellText(v) {
  if (v == null) return '';
  if (v instanceof Date) return dateText(v);
  if (typeof v === 'object') {
    if (Array.isArray(v.richText)) return v.richText.map((r) => r.text).join('');
    if ('result' in v) return cellText(v.result);
    if ('text' in v) return cellText(v.text);
    if ('error' in v) return '';
    return '';
  }
  return String(v);
}

function trimGrid(rows) {
  // Drop empty rows at the end and empty columns at the right.
  while (rows.length && !rows[rows.length - 1].some((c) => c.trim())) rows.pop();
  let width = 0;
  for (const r of rows) {
    for (let i = r.length - 1; i >= width; i -= 1) {
      if (r[i].trim()) { width = i + 1; break; }
    }
  }
  return rows.map((r) => r.slice(0, width));
}

async function readXlsx(buffer) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  const sheets = [];
  wb.eachSheet((ws) => {
    if (sheets.length >= MAX_SHEETS || ws.state === 'hidden' || ws.state === 'veryHidden') return;
    const rows = [];
    const last = Math.min(ws.rowCount, MAX_ROWS);
    for (let r = 1; r <= last; r += 1) {
      const row = ws.getRow(r);
      const cells = [];
      const width = Math.min(row.cellCount, MAX_COLS);
      for (let c = 1; c <= width; c += 1) {
        cells.push(cellText(row.getCell(c).value).replace(/\s+/g, ' ').trim());
      }
      rows.push(cells);
    }
    const grid = trimGrid(rows);
    if (grid.length) sheets.push({ name: ws.name, rows: grid, truncated: ws.rowCount > MAX_ROWS });
  });
  return sheets;
}

// CSV as Excel and Google Sheets write it: quoted fields may hold commas,
// newlines and doubled quotes. Semicolon and tab separators are spotted from
// the first line, since some European Excel installs use semicolons.
function parseCsv(text) {
  const firstLine = text.slice(0, text.indexOf('\n') === -1 ? undefined : text.indexOf('\n'));
  const counts = [',', ';', '\t'].map((d) => [d, firstLine.split(d).length]);
  const delim = counts.sort((a, b) => b[1] - a[1])[0][0];

  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i += 1; }
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"' && field === '') {
      quoted = true;
    } else if (ch === delim) {
      row.push(field); field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      row.push(field); field = '';
      rows.push(row.slice(0, MAX_COLS).map((c) => c.replace(/\s+/g, ' ').trim()));
      row = [];
      if (rows.length >= MAX_ROWS) break;
    } else {
      field += ch;
    }
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row.slice(0, MAX_COLS).map((c) => c.replace(/\s+/g, ' ').trim()));
  }
  return rows;
}

// Excel's plain "CSV" option saves in Windows-1252, not UTF-8, so a £ or an
// accented name would come through garbled if read the wrong way.
function decodeText(buffer) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer).replace(/^﻿/, '');
  } catch {
    try { return new TextDecoder('windows-1252').decode(buffer); } catch { return buffer.toString('latin1'); }
  }
}

export async function readEventSheets(buffer, filename) {
  const name = String(filename || '').toLowerCase();
  if (name.endsWith('.csv') || name.endsWith('.txt')) {
    const grid = trimGrid(parseCsv(decodeText(buffer)));
    return grid.length ? [{ name: 'CSV', rows: grid, truncated: grid.length >= MAX_ROWS }] : [];
  }
  return readXlsx(buffer);
}
