/**
 * Exports the rows of a table. Same files as the prototype: CSV with BOM, Excel with title rows, branded PDF.
 *   exportRows('csv', { file: 'Late_Arrivals', title, subtitle, columns: [{ label, value: (row) => ... }], rows, today })
 */
import { fmtStamp } from '@mrg/shared';
import { toast } from '../components/Toast.jsx';

export function saveBlob(name, blob) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  toast(`Export generated: ${name}`);
}
/** Text starting with = + - @ would run as a formula in Excel, so it is quoted. Plain numbers are left alone. */
export const safeText = (v) => { const s = v == null ? '' : String(v); return /^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s) ? `'${s}` : s; };
export function toCsv(columns, rows) {
  const q = (v) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  return `﻿${[columns.map((c) => c.label), ...rows.map((r) => columns.map((c) => safeText(c.value(r))))].map((l) => l.map(q).join(',')).join('\r\n')}`;
}

/** The built-in PDF fonts only know Western characters; a single other one garbles the whole cell. */
const PDF_TEXT = { '₹': 'Rs. ', '−': '-', '→': '->', '←': '<-', '≥': '>=', '≤': '<=' };
export const pdfText = (v) => (v == null ? '' : String(v).replace(/[^\x20-\x7e\xa0-\xff–—‘’“”•…€\n]/gu, (c) => PDF_TEXT[c] ?? '?'));

export async function exportRows(format, { file, title, subtitle = '', columns, rows, today, now, demo }) {
  if (!rows.length) { toast('Nothing to export — the table is empty', 'warn'); return false; }
  const name = `${file}_${today}.${format}`;
  try {
    if (format === 'csv') saveBlob(name, new Blob([toCsv(columns, rows)], { type: 'text/csv;charset=utf-8' }));
    if (format === 'xlsx') {
      const { default: writeXlsxFile } = await import('write-excel-file/browser');
      const cell = (v) => (typeof v === 'number' && Number.isFinite(v) ? { value: v, type: Number } : { value: v == null ? '' : String(v), type: String });
      const width = (c) => ({ width: Math.min(40, Math.max(c.label.length, ...rows.slice(0, 200).map((r) => String(c.value(r) ?? '').length)) + 2) });
      const sheet = [[{ value: `MR Garments – ${title}`, type: String, fontWeight: 'bold' }], [cell(subtitle)], [cell('')], columns.map((c) => ({ value: c.label, type: String, fontWeight: 'bold' })), ...rows.map((r) => columns.map((c) => cell(c.value(r))))];
      saveBlob(name, await writeXlsxFile(sheet, { columns: columns.map(width), sheet: 'Report' }).toBlob());
    }
    if (format === 'pdf') {
      const [{ jsPDF }, { default: autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
      const doc = new jsPDF({ orientation: columns.length > 6 ? 'landscape' : 'portrait', unit: 'pt', format: 'a4' });
      doc.setFillColor(47, 99, 232); doc.rect(0, 0, doc.internal.pageSize.getWidth(), 56, 'F');
      doc.setTextColor(255); doc.setFontSize(15); doc.text(`MR Garments – ${pdfText(title)}`, 36, 34);
      doc.setTextColor(60); doc.setFontSize(9); doc.text(`${pdfText(subtitle)}   ·   Generated ${fmtStamp(now)}${demo ? ' (demo data)' : ''}`, 36, 74);
      autoTable(doc, { head: [columns.map((c) => pdfText(c.label))], body: rows.map((r) => columns.map((c) => pdfText(c.value(r)))), startY: 86, styles: { fontSize: 8, cellPadding: 4 }, headStyles: { fillColor: [15, 27, 51] }, alternateRowStyles: { fillColor: [246, 247, 249] }, margin: { left: 36, right: 36 } });
      saveBlob(name, doc.output('blob'));
    }
    return true;
  } catch (e) { console.error(e); toast('The export could not be created.', 'err'); return false; }
}
