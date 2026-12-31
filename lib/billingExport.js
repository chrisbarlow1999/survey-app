import ExcelJS from 'exceljs';
import { safeText } from './billingExportRows';
import { IMPORT_COLUMNS } from './billingImport';

// CMS billing Excel files (phase 5): a month's bill, and the blank import
// template. Server-only: exceljs is far too heavy to ship to the browser.
// What goes in the bill comes from lib/billingExportRows.js.

const MONEY = '£#,##0.00;-£#,##0.00';
const DRAFT_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFF2CC' } };
const HEAD_FILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE7E6E6' } };

function writeCell(cell, value, type) {
  if (value == null || value === '') { cell.value = null; return; }
  if (type === 'money') {
    cell.value = Number(value);
    cell.numFmt = MONEY;
  } else if (type === 'number') {
    cell.value = Number(value);
  } else {
    // Always plain text, never a formula.
    cell.value = safeText(value);
  }
}

// exp: buildExport() output. Returns a Buffer.
export async function buildRunWorkbook(exp) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'ScreenFlow';
  wb.created = new Date();

  for (const sheet of exp.sheets) {
    const ws = wb.addWorksheet(sheet.name);
    ws.columns = sheet.columns.map((c) => ({ width: c.width || 14 }));

    // Rows 1–2: what this is, DRAFT until locked, and the VAT note.
    exp.banner.forEach((text, i) => {
      const cell = ws.getCell(i + 1, 1);
      cell.value = safeText(text);
      cell.font = { bold: i === 0, size: i === 0 ? 13 : 10, color: !exp.locked && i === 0 ? { argb: 'FF9C5700' } : undefined };
      if (!exp.locked) {
        for (let c = 1; c <= sheet.columns.length; c++) ws.getCell(i + 1, c).fill = DRAFT_FILL;
      }
    });

    const headRow = 4;
    sheet.columns.forEach((c, i) => {
      const cell = ws.getCell(headRow, i + 1);
      cell.value = safeText(c.header);
      cell.font = { bold: true };
      cell.fill = HEAD_FILL;
      cell.alignment = { wrapText: true, vertical: 'top' };
    });
    ws.views = [{ state: 'frozen', ySplit: headRow }];

    let r = headRow + 1;
    for (const row of sheet.rows) {
      row.forEach((v, i) => writeCell(ws.getCell(r, i + 1), v, sheet.columns[i]?.type));
      r += 1;
    }
    if (sheet.total) {
      sheet.total.forEach((v, i) => {
        const cell = ws.getCell(r, i + 1);
        writeCell(cell, v, sheet.columns[i]?.type);
        cell.font = { bold: true };
        cell.border = { top: { style: 'thin' } };
      });
      r += 1;
    }
    for (const row of sheet.after || []) {
      row.forEach((v, i) => {
        // The extra block on the summary: money in column 5, text elsewhere.
        writeCell(ws.getCell(r, i + 1), v, typeof v === 'number' ? 'money' : 'text');
      });
      r += 1;
    }
  }

  return Buffer.from(await wb.xlsx.writeBuffer());
}

// The blank import template: headers and guidance only, no example rows.
export async function buildImportTemplate() {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'ScreenFlow';

  const ws = wb.addWorksheet('Sites');
  ws.columns = IMPORT_COLUMNS.map((c) => ({ header: c.header, key: c.key, width: Math.max(14, c.header.length + 4) }));
  ws.getRow(1).font = { bold: true };
  ws.getRow(1).eachCell((cell, col) => {
    cell.fill = HEAD_FILL;
    cell.alignment = { wrapText: true, vertical: 'top' };
    const c = IMPORT_COLUMNS[col - 1];
    cell.note = `${c.required ? 'Required. ' : ''}${c.help}`;
  });
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  // Text columns stay text, so Excel doesn't turn a cost centre like 00123
  // into 123; dates and counts are left to Excel.
  for (const key of ['site', 'client', 'sector', 'job', 'cost_centre', 'rate_card', 'months', 'notes']) {
    ws.getColumn(key).numFmt = '@';
  }

  const guide = wb.addWorksheet('Guidance');
  guide.columns = [{ width: 28 }, { width: 12 }, { width: 90 }];
  const lines = [
    ['Importing sites onto the CMS billing list'],
    [],
    ['1. Fill in the Sites sheet: one row per site, starting on row 2. Leave the headings as they are.'],
    ['2. Names (client, sector, billing job, rate card) must match ScreenFlow exactly, ignoring capitals and spaces.'],
    ['3. In ScreenFlow, go to CMS Billing → Billing List → Import sites and choose this file.'],
    ['4. You\'ll see every row checked first. Nothing is saved until you confirm, and rows with problems are left out.'],
    ['5. Sites already on the billing list are refused, so importing the same file twice adds nothing.'],
    ['6. Imported sites start in Needs review: check each one before it can be billed.'],
    [],
    ['Column', 'Required?', 'What to put'],
    ...IMPORT_COLUMNS.map((c) => [c.header, c.required ? 'Yes' : '', c.help]),
  ];
  lines.forEach((row, i) => {
    row.forEach((v, j) => {
      const cell = guide.getCell(i + 1, j + 1);
      cell.value = v;
      cell.alignment = { wrapText: true, vertical: 'top' };
    });
  });
  guide.getCell(1, 1).font = { bold: true, size: 13 };
  guide.getRow(10).font = { bold: true };

  return Buffer.from(await wb.xlsx.writeBuffer());
}
