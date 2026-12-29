/** Payslip as an A4 PDF, laid out as in the prototype. Loaded only when someone downloads one. */
import { fmtDate, fmtMonth, fmtStamp, inWords } from '@mrg/shared';
import { saveBlob } from '../../lib/exporter.js';
import { unpaidDays } from './payslipText.js';

const rs = (x) => `${x < 0 ? '-' : ''}Rs. ${Math.abs(x).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const plain = (text) => String(text ?? '').replace(/₹/g, 'Rs. ').replace(/−/g, '-').replace(/•/g, '*').replace(/×/g, 'x').replace(/÷/g, '/').replace(/½/g, '1/2'); // the built-in PDF fonts lack some of these

export async function buildPayslip({ record: r, period }, departmentName) {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const doc = new jsPDF({ unit: 'pt', format: 'a4' }); const W = doc.internal.pageSize.getWidth(); const { employee: e, attendance: a } = r; const right = { align: 'right' };
  const font = (size, style = 'normal') => { doc.setFontSize(size); doc.setFont(undefined, style); };
  doc.setFillColor(47, 99, 232); doc.rect(0, 0, W, 70, 'F'); doc.setTextColor(255);
  font(18, 'bold'); doc.text('MR GARMENTS', 36, 32); font(9); doc.text('Attendance & Workforce · Kerala, India', 36, 48);
  font(16, 'bold'); doc.text('PAYSLIP', W - 36, 32, right); font(9); doc.text(`Payroll month: ${fmtMonth(r.month)}`, W - 36, 48, right);
  doc.setTextColor(30);
  autoTable(doc, { startY: 86, theme: 'plain', styles: { fontSize: 9, cellPadding: 3 }, columnStyles: { 0: { textColor: 110 }, 2: { textColor: 110 } }, margin: { left: 36, right: 36 }, body: [['Employee name', e.name, 'Date of joining', fmtDate(e.joinDate)], ['Employee ID', e.id, 'Salary type', r.type], ['Department', departmentName(e.department), 'Paid days', String(r.paidDays)], ['Designation', e.designation, 'Unpaid days', String(unpaidDays(r))]] });
  autoTable(doc, { startY: doc.lastAutoTable.finalY + 8, head: [['Working days', 'Present days', 'Paid leave', 'Unpaid leave', 'Overtime hours']], body: [[a.workDays, `${a.present}${a.half ? ` + ${a.half} half` : ''}`, a.paidLeave, a.unpaidLeave, r.overtimeHours].map(String)], styles: { fontSize: 9, halign: 'center' }, headStyles: { fillColor: [240, 242, 245], textColor: 60 }, margin: { left: 36, right: 36 } });
  const amount = (content) => ({ content, styles: { halign: 'right' } });
  const top = doc.lastAutoTable.finalY + 12; const half = (W - 72 - 12) / 2;
  const list = (title, lines, none, total, color, left) => { autoTable(doc, { startY: top, head: [[title, amount('Amount')]], body: lines.length ? lines.map((l) => [plain(l.name), rs(l.amount)]) : [[none, '']], foot: [[`Total ${title.toLowerCase()}`, amount(rs(total))]], showFoot: 'lastPage', styles: { fontSize: 8.5 }, headStyles: { fillColor: [15, 27, 51] }, footStyles: { fillColor: color, textColor: 20 }, columnStyles: { 1: { halign: 'right' } }, margin: { left }, tableWidth: half }); return doc.lastAutoTable.finalY; };
  let y = Math.max(list('Earnings', r.earnings, 'No earnings', r.totalEarnings, [234, 240, 255], 36), list('Deductions', r.deductions, 'No deductions', r.totalDeductions, [253, 236, 236], 36 + half + 12)) + 16;
  doc.setFillColor(232, 247, 238); doc.roundedRect(36, y, W - 72, 58, 6, 6, 'F'); doc.setTextColor(17, 121, 58);
  font(10); doc.text('NET SALARY PAYABLE', 48, y + 20); font(18, 'bold'); doc.text(rs(r.net), W - 48, y + 24, right); font(8.5); doc.setTextColor(40); doc.text(doc.splitTextToSize(plain(inWords(r.net)), W - 96), 48, y + 42);
  y += 78; font(8); doc.setTextColor(110);
  doc.text(doc.splitTextToSize(plain(`Payslip no. ${r.payslip.number} · Generated ${fmtStamp(r.payslip.at)} · Period ${fmtDate(period.from)} – ${fmtDate(period.to)} · Payment: ${r.bankMasked}${r.payment ? ` · Paid ${fmtStamp(r.payment.at)} (${r.payment.reference})` : ''}`), W - 72), 36, y);
  return { doc, W, y };
}
export async function downloadPayslip(slip, departmentName, demo) {
  const { doc, W, y } = await buildPayslip(slip, departmentName);
  doc.text(doc.splitTextToSize(`CONFIDENTIAL — computer-generated payslip intended only for the named employee.${demo ? ' Demo data, not a real salary statement.' : ''}`, W - 72), 36, y + 24);
  saveBlob(`Payslip_${slip.record.employee.id}_${slip.record.month}.pdf`, doc.output('blob'));
}
