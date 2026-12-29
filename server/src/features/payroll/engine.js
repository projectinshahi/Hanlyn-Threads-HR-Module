/**
 * THE salary calculation. Pure functions: no database, no clock.
 * Attendance is never worked out here: the days come from the attendance engine.
 * The order of steps and of rounding follows the prototype, so do not reorder them.
 */
import { ADJUSTMENT_TYPES, diffDays, hm, inr, inr0, isMonthlyType, monthDates, monthEnd, r2 } from '@mrg/shared';
import { holidayOn, isWorkDay } from '../attendance/engine.js';

const NIGHT_BEFORE_MINUTE = 300; // a punch before 05:00 AM is unusual
const LONG_DAY_MINUTES = 13 * 60;
const plural = (n) => (n > 1 ? 's' : '');
/** Hours with two decimals. The sum of a month carries tiny float errors, which must not decide a tie like 137.045 h. */
export const hoursOf = (minutes) => Math.round(Number(((minutes * 100) / 60).toFixed(6))) / 100;
const sum = (lines) => lines.reduce((s, x) => s + x.amount, 0);

/** "ICICI Bank ••••5565", the payment method for cash and cheque, or a dash. */
export const maskAccount = (s) => (s?.accountLast4 ? `${s.bank || 'Bank'} ••••${s.accountLast4}` : s && s.paymentMethod !== 'Bank Transfer' ? s.paymentMethod : '—');
export const maskIfsc = (ifsc) => (ifsc ? `${ifsc.slice(0, 4)}••••` : '');

/** The salary in force for a month: the latest effectiveFrom up to it, and the newest change of that month. */
export const bySalaryDate = (a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom) || new Date(b.changedAt) - new Date(a.changedAt) || String(b._id).localeCompare(String(a._id));
export const salaryFor = (history, month) => [...history].sort(bySalaryDate).find((s) => s.effectiveFrom <= month) || null;

/** Splits a gross salary into its components. The balancing component takes what is left, so the parts add up to the gross. */
export function componentAmounts(components, gross) {
  if (!components?.length) return [{ code: 'BASIC', name: 'Basic Salary', amount: gross }];
  let basic = 0; let used = 0;
  const lines = components.map((c) => {
    if (c.basis === 'balance') return { code: c.code, name: c.name, amount: null };
    const amount = Math.round(c.basis === 'pct_gross' ? (gross * c.value) / 100 : c.basis === 'pct_basic' ? (basic * c.value) / 100 : c.value);
    if (c.code === 'BASIC') basic = amount;
    used += amount;
    return { code: c.code, name: c.name, amount };
  });
  return lines.map((l) => (l.amount === null ? { ...l, amount: r2(gross - used) } : l));
}

/** Potential overtime of one complete day, in hours: after shift end on working days, all net hours on off days. */
function potentialOvertime(record, work, rules, ot) {
  if (!['Present', 'Late'].includes(record.status) || record.flags.length || record.open || record.netMinutes == null) return 0;
  const minutes = work ? Math.max(0, Math.min(record.lastOut - hm(rules.end), record.netMinutes - ot.shift * 60)) : record.netMinutes;
  const counted = Math.floor(minutes / ot.block) * ot.block;
  return counted > 0 && counted >= ot.min ? counted / 60 : 0;
}

/**
 * Counts one person's month for payroll. Every day lands in exactly one bucket, so nothing is deducted twice.
 * records: DayRecord[]; reviews: Review[]; overtime: decisions; punches: Punch[] with duplicates, for the warnings only.
 */
export function attendanceForPay({ employee, month, records, reviews = [], overtime = [], punches = [], settings, rules, today }) {
  const byDate = new Map(records.map((r) => [r.date, r])); const reviewed = new Set(reviews.map((r) => r.date)); const decided = new Map(overtime.map((o) => [o.date, o]));
  const night = new Set(punches.filter((p) => !p.duplicate && p.minute < NIGHT_BEFORE_MINUTE).map((p) => p.date));
  const a = { calendarDays: 0, workDays: 0, holidays: 0, upcoming: 0, noData: 0, notJoined: 0, present: 0, half: 0, halfOff: 0, paidLeave: 0, unpaidLeave: 0, absent: 0, incomplete: 0, incompletePending: 0,
    late: 0, early: 0, workMinutes: 0, unusual: 0, duplicates: punches.filter((p) => p.duplicate).length, overtime: [], days: [] };

  for (const date of monthDates(month)) {
    const work = isWorkDay(date, rules); const holiday = !!holidayOn(date, rules); const r = byDate.get(date) || null; const offDay = holiday ? 'holiday' : 'weekly off';
    const day = { date, record: r, treatment: '' };
    a.days.push(day); a.calendarDays++;
    if (work) a.workDays++; else if (holiday) a.holidays++;
    if (date < employee.joinDate) { if (work) a.notJoined++; day.treatment = 'Not joined'; continue; }
    if (diffDays(date, today) > 0) { if (work) a.upcoming++; day.treatment = 'Upcoming'; continue; }
    if (!r) { if (work) a.noData++; day.treatment = 'No data'; continue; }

    if (r.insideMinutes > LONG_DAY_MINUTES || night.has(date)) a.unusual++;
    if (r.netMinutes != null && !r.provisional) a.workMinutes += r.netMinutes;
    switch (r.status) {
      case 'Present': case 'Late':
        if (work) a.present++;
        day.treatment = work ? 'Paid' : `Worked on ${offDay}`;
        if (r.lateBy) a.late++;
        if (r.earlyBy) a.early++;
        break;
      case 'Half Day':
        a.half++; if (!work) a.halfOff++;
        day.treatment = work ? 'Half day' : `Half day worked on ${offDay}`;
        break;
      case 'Incomplete':
        a.incomplete++; if (!reviewed.has(date)) a.incompletePending++;
        if (work) a.present++;
        day.treatment = reviewed.has(date) ? 'Paid (exception reviewed)' : 'Incomplete — HR review';
        break;
      case 'On Leave':
        if (r.leaveType === 'Paid Leave') { a.paidLeave++; day.treatment = 'Paid leave'; } else { a.unpaidLeave++; day.treatment = 'Unpaid leave (LOP)'; }
        break;
      case 'Absent':
        if (work) { a.absent++; day.treatment = settings.absent === 'lop' ? 'Absent — loss of pay' : 'Absent — HR review'; }
        break;
      default: day.treatment = { Holiday: 'Holiday (paid)', 'Weekly Off': 'Weekly off' }[r.status] || r.status;
    }

    const potentialHours = potentialOvertime(r, work, rules, settings.ot);
    if (potentialHours) {
      const d = decided.get(date); const auto = !settings.ot.approval;
      a.overtime.push({ date, potentialHours, holiday: !work, exit: r.lastOut, status: d ? d.status : auto ? 'Approved' : 'Pending Review',
        approvedHours: d ? Math.min(d.hours, potentialHours) : auto ? potentialHours : 0, remarks: d?.remarks || '' }); // attendance may have shrunk since the decision
    }
  }
  return a;
}

/** Overtime rate multiplier of one entry. */
export const overtimeMultiplier = (entry, salary, settings) => (entry.holiday ? settings.ot.holiday : salary.otMultiplier || settings.ot.weekday);

/**
 * One person's salary for a month: everything in PayRecord that does not depend on the payroll run.
 * adjustments: all of that person and month; only approved ones are used.
 */
export function computePay({ employee, month, input: att, salary, template, adjustments = [], settings }) {
  const cfg = settings; const monthly = isMonthlyType(salary.type); const flags = []; const earnings = []; const deductions = [];
  const flag = (level, message) => flags.push({ level, message });
  const deduct = (code, name, amount) => deductions.push({ code, name, amount });
  const basisDays = cfg.basis === 'working' ? att.workDays : cfg.basis === 'calendar' ? att.calendarDays : 30;
  const lateDays = cfg.late.on ? Math.floor(att.late / cfg.late.every) * cfg.late.days : 0;
  const earlyDays = cfg.early.on ? Math.floor(att.early / cfg.early.every) * cfg.early.days : 0;
  const unpaidDays = att.unpaidLeave + (cfg.paidLeave === 'unpaid' ? att.paidLeave : 0);
  const absentDays = cfg.absent === 'lop' ? att.absent : 0;
  const halfDays = att.half - att.halfOff; // a half day on a weekly off or holiday costs nothing (owner's decision Q1)
  const halfLoss = cfg.halfDay === 'half' ? halfDays * 0.5 : 0;
  let gross = 0; let daily = 0; let hourly = 0; let components = [];

  if (monthly) {
    gross = salary.gross; daily = basisDays ? gross / basisDays : 0; hourly = daily / cfg.ot.shift;
    components = componentAmounts(template?.components, gross); earnings.push(...components);
    if (unpaidDays) deduct('LOP', `Unpaid Leave Deduction (${unpaidDays} day${plural(unpaidDays)} × ${inr(daily)})`, r2(daily * unpaidDays));
    const days = absentDays + halfLoss + att.notJoined;
    const parts = [absentDays && `${absentDays} absent`, halfLoss && `${halfDays} half day`, att.notJoined && `${att.notJoined} before joining`].filter(Boolean).join(', ');
    if (days) deduct('ATT', `Attendance Deduction (${parts})`, r2(daily * days));
    if (lateDays) deduct('LATE', `Late Arrival Deduction (${att.late} late → ${lateDays} day)`, r2(daily * lateDays));
    if (earlyDays) deduct('EARLY', `Early Departure Deduction (${att.early} early → ${earlyDays} day)`, r2(daily * earlyDays));
  } else if (salary.type === 'Daily Wage') {
    daily = salary.daily; hourly = daily / cfg.ot.shift; gross = r2(daily * att.workDays);
    const days = att.present + att.half * 0.5 + (cfg.paidLeave === 'paid' ? att.paidLeave : 0) + (cfg.dailyHoliday === 'paid' ? att.holidays : 0);
    earnings.push({ code: 'WAGES', name: `Daily Wages (${days} day${days === 1 ? '' : 's'} × ${inr(daily)})`, amount: r2(daily * days) });
    if (lateDays) deduct('LATE', `Late Arrival Deduction (${lateDays} day)`, r2(daily * lateDays));
    if (earlyDays) deduct('EARLY', `Early Departure Deduction (${earlyDays} day)`, r2(daily * earlyDays));
  } else {
    hourly = salary.hourly; daily = hourly * cfg.ot.shift; gross = r2(daily * att.workDays);
    const hours = hoursOf(att.workMinutes);
    earnings.push({ code: 'WAGES', name: `Hourly Wages (${hours} h × ${inr(hourly)})`, amount: r2(hours * hourly) });
  }
  const earnedBase = monthly ? gross : earnings[0].amount;

  // Overtime: approved hours only, and only for people who are eligible.
  let overtimeHours = 0; let overtimeAmount = 0;
  if (salary.otEligible) for (const o of att.overtime) if (o.status === 'Approved' || o.status === 'Added to Payroll') {
    overtimeHours += o.approvedHours; overtimeAmount += o.approvedHours * hourly * overtimeMultiplier(o, salary, cfg);
  }
  overtimeHours = r2(overtimeHours); overtimeAmount = r2(overtimeAmount);
  if (overtimeAmount) earnings.push({ code: 'OT', name: `Overtime Earnings (${overtimeHours} h)`, amount: overtimeAmount });

  for (const x of adjustments) if (x.status === 'Approved') {
    const text = x.description ? ` — ${x.description}` : '';
    if (ADJUSTMENT_TYPES[x.type] === 'earn' && x.amount >= 0) earnings.push({ code: 'ADJ', name: x.type + text, amount: x.amount, adjustmentId: x._id });
    else deductions.push({ code: { 'Salary Advance': 'ADV', 'Loan Recovery': 'LOAN' }[x.type] || 'ADJ', name: (x.type === 'Salary Advance' ? 'Advance Recovery' : x.type) + text, amount: Math.abs(x.amount), adjustmentId: x._id });
  }

  // Statutory deductions: only when enabled AND verified in Payroll Settings AND applicable to this person.
  const lost = sum(deductions.filter((x) => ['LOP', 'ATT', 'LATE', 'EARLY'].includes(x.code)));
  const earned = Math.max(0, earnedBase - lost); const ratio = earnedBase ? earned / earnedBase : 0;
  const applies = (k) => cfg[k].on && cfg[k].verified && salary[k];
  if (applies('pf')) {
    const wages = sum(components.filter((c) => c.code === 'BASIC' || c.code === 'DA')) || earned;
    const base = Math.min(wages * ratio, cfg.pf.ceiling); const amount = Math.round((base * cfg.pf.rate) / 100);
    if (amount) deduct('PF', `Provident Fund (${cfg.pf.rate}% of ${inr0(base)})`, amount);
  }
  if (applies('esi') && (monthly ? gross : earned) <= cfg.esi.limit) {
    const amount = Math.ceil((earned * cfg.esi.rate) / 100);
    if (amount) deduct('ESI', `ESI (${cfg.esi.rate}%)`, amount);
  }
  if (applies('pt')) { const amount = cfg.pt.slabs.find(([limit]) => earned <= limit)?.[1] || 0; if (amount) deduct('PT', 'Professional Tax', amount); }

  const totalEarnings = r2(sum(earnings)); const totalDeductions = r2(sum(deductions));
  const raw = Math.max(0, r2(totalEarnings - totalDeductions));
  const net = cfg.round === 'nearest' ? Math.round(raw) : cfg.round === 'up' ? Math.ceil(raw) : raw;

  if (totalDeductions > totalEarnings) flag('warn', `Deductions exceed earnings — net capped at ₹0; ${inr(r2(totalDeductions - totalEarnings))} not recovered`);
  if (att.incompletePending) flag(cfg.incomplete === 'hold' ? 'block' : 'warn', `${att.incompletePending} incomplete punch day${plural(att.incompletePending)} pending HR review — paid as present, not treated as absence`);
  const overtimePending = salary.otEligible ? att.overtime.filter((o) => o.status === 'Pending Review').length : 0;
  if (overtimePending) flag(cfg.ot.approval ? 'warn' : 'info', `${overtimePending} overtime entr${overtimePending > 1 ? 'ies' : 'y'} awaiting approval — not included until approved`);
  if (att.absent) flag('info', `${att.absent} day${plural(att.absent)} absent with no leave record — ${cfg.absent === 'lop' ? 'deducted as loss of pay per policy' : 'held for HR decision (not deducted)'}`);
  if (att.unusual) flag('warn', `${att.unusual} day${plural(att.unusual)} with unusual working hours (night punch or > 13 h inside)`);
  if (att.duplicates) flag('info', `${att.duplicates} duplicate machine record${plural(att.duplicates)} ignored`);
  if (att.upcoming) flag('warn', `Month not complete — ${att.upcoming} working day${plural(att.upcoming)} still to come`);
  if (att.noData) flag('warn', `${att.noData} working day${plural(att.noData)} without attendance data — not deducted, check before approval`);
  const waiting = adjustments.filter((x) => ['Draft', 'Pending Approval'].includes(x.status)).length;
  if (waiting) flag('info', `${waiting} adjustment${plural(waiting)} not yet approved — excluded`);

  return {
    employee: { id: employee._id, name: employee.name, department: employee.department, designation: employee.designation, category: employee.category, joinDate: employee.joinDate },
    month, salaryId: String(salary._id), type: salary.type, templateId: salary.templateId, templateName: template?.name || '',
    gross: r2(gross), basisDays, dailyRate: r2(daily), hourlyRate: r2(hourly),
    attendance: { calendarDays: att.calendarDays, workDays: att.workDays, present: att.present, half: att.half, halfOff: att.halfOff, paidLeave: att.paidLeave, unpaidLeave: att.unpaidLeave, absent: att.absent, incomplete: att.incomplete, incompletePending: att.incompletePending,
      late: att.late, early: att.early, workHours: hoursOf(att.workMinutes), notJoined: att.notJoined, upcoming: att.upcoming, overtimePending },
    paidDays: r2(att.workDays - unpaidDays - absentDays - halfLoss - att.notJoined - att.upcoming),
    earnings, deductions, overtimeHours, overtimeAmount, totalEarnings, totalDeductions, rounding: r2(net - raw), net, flags,
    paymentMethod: salary.paymentMethod, bankMasked: maskAccount(salary),
  };
}

/** Totals of some PayRecords. Gross of daily and hourly staff is what they earned in wages. */
export function payTotals(records) {
  const t = { employees: records.length, gross: 0, earnings: 0, deductions: 0, overtime: 0, overtimeHours: 0, net: 0, needsReview: 0, approved: 0, processed: 0, paid: 0 };
  for (const r of records) {
    t.gross += isMonthlyType(r.type) ? r.gross : r.earnings.find((x) => x.code === 'WAGES')?.amount || 0;
    t.earnings += r.totalEarnings; t.deductions += r.totalDeductions; t.overtime += r.overtimeAmount; t.overtimeHours += r.overtimeHours; t.net += r.net;
    if (r.status === 'Needs Review') t.needsReview++;
    if (['Approved', 'Processed', 'Paid'].includes(r.status)) t.approved++;
    if (['Processed', 'Paid'].includes(r.status)) t.processed++;
    if (r.status === 'Paid') t.paid++;
  }
  for (const k of ['gross', 'earnings', 'deductions', 'overtime', 'overtimeHours', 'net']) t[k] = r2(t[k]);
  return t;
}
export const monthFinished = (month, today) => monthEnd(month) < today;
