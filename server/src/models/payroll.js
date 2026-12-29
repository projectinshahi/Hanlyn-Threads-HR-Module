import mongoose from 'mongoose';
import { PAY_TYPES, PAYMENT_METHODS, SALARY_STATUSES, COMPONENT_BASES, ADJUSTMENT_TYPES, ADJUSTMENT_STATUSES, RUN_STATUSES, defaultPayrollSettings } from '@mrg/shared';
import { DateKey, MonthKey } from './people.js';

const { Schema, model } = mongoose;
const Mixed = Schema.Types.Mixed;
const D = defaultPayrollSettings();
const sub = (def) => new Schema(def, { _id: false });

const statutory = (extra, d) => ({ type: sub({ on: { type: Boolean, default: false }, verified: { type: Boolean, default: false }, ...extra }), default: () => ({ ...d }) });
const settings = new Schema({
  _id: { type: String, default: 'default' },
  period: { type: sub({ start: { type: Number, min: 1, max: 28 }, end: String, process: { type: Number, min: 1, max: 31 }, payDay: { type: Number, min: 1, max: 15 } }), default: () => ({ ...D.period }) },
  basis: { type: String, enum: ['working', 'calendar', 'fixed30'], default: D.basis },
  paidLeave: { type: String, enum: ['paid', 'unpaid'], default: D.paidLeave },
  absent: { type: String, enum: ['lop', 'review'], default: D.absent },
  halfDay: { type: String, enum: ['half', 'none'], default: D.halfDay },
  weeklyOff: { type: String, enum: ['paid'], default: D.weeklyOff },
  holiday: { type: String, enum: ['paid'], default: D.holiday },
  dailyHoliday: { type: String, enum: ['unpaid', 'paid'], default: D.dailyHoliday },
  incomplete: { type: String, enum: ['hold', 'present'], default: D.incomplete },
  late: { type: sub({ on: Boolean, every: Number, days: Number }), default: () => ({ ...D.late }) },
  early: { type: sub({ on: Boolean, every: Number, days: Number }), default: () => ({ ...D.early }) },
  ot: { type: sub({ shift: Number, min: Number, block: Number, weekday: Number, holiday: Number, approval: Boolean, cats: [String] }), default: () => ({ ...D.ot }) },
  round: { type: String, enum: ['nearest', 'up', 'none'], default: D.round },
  pf: statutory({ rate: Number, ceiling: Number }, D.pf),
  esi: statutory({ rate: Number, limit: Number }, D.esi),
  pt: statutory({ slabs: { type: [[Number]] } }, D.pt),
}, { timestamps: true });
settings.pre('validate', function () {
  for (const k of ['pf', 'esi', 'pt']) if (this[k]?.on && !this[k]?.verified) this.invalidate(`${k}.on`, `${k.toUpperCase()} must be verified before it is enabled`);
});
export const PayrollSettings = model('PayrollSettings', settings);

export const SalaryTemplate = model('SalaryTemplate', new Schema({
  _id: String, // TPL-WRK
  name: { type: String, required: true, unique: true, trim: true },
  type: { type: String, enum: PAY_TYPES, required: true },
  appliesTo: { type: String, default: '' },
  components: [sub({ code: { type: String, required: true }, name: { type: String, required: true }, basis: { type: String, enum: Object.keys(COMPONENT_BASES), required: true }, value: { type: Number, min: 0, default: 0 } })],
  order: { type: Number, default: 0 },
}, { timestamps: true }));

/** One row per salary change. Never overwritten: the row in force for a month is the latest with effectiveFrom <= month. */
const salary = new Schema({
  employeeId: { type: String, ref: 'Employee', required: true },
  effectiveFrom: { ...MonthKey, required: true },
  type: { type: String, enum: PAY_TYPES, required: true },
  templateId: { type: String, ref: 'SalaryTemplate', required: true },
  gross: { type: Number, default: 0 }, daily: { type: Number, default: 0 }, hourly: { type: Number, default: 0 },
  otEligible: { type: Boolean, default: false }, otMultiplier: { type: Number, min: 1, max: 3, default: 1.5 },
  paymentMethod: { type: String, enum: PAYMENT_METHODS, default: 'Bank Transfer' },
  bank: { type: String, default: '' }, accountLast4: { type: String, default: '', maxlength: 4 }, // the full number is never stored
  ifsc: { type: String, default: '' },
  pf: { type: Boolean, default: true }, esi: { type: Boolean, default: true }, pt: { type: Boolean, default: true },
  status: { type: String, enum: SALARY_STATUSES, default: 'Active' },
  reason: { type: String, default: '' },
  changedBy: { type: String, required: true }, changedAt: { type: Date, required: true },
});
salary.index({ employeeId: 1, effectiveFrom: -1, changedAt: -1 });
export const SalaryRecord = model('SalaryRecord', salary);

export const PayrollRun = model('PayrollRun', new Schema({
  _id: { ...MonthKey }, // YYYY-MM
  status: { type: String, enum: RUN_STATUSES, required: true },
  generatedBy: String, generatedAt: Date, calculatedAt: Date, submittedBy: String, submittedAt: Date,
  approvedBy: String, approvedAt: Date, processedAt: Date, paidAt: Date,
  settingsSnapshot: { type: Mixed, default: null }, // payroll settings in force at approval
  log: { type: [sub({ at: Date, by: String, description: String })], default: [] }, // newest first
  reversals: { type: [sub({ at: Date, by: String, reason: String, net: Number })], default: [] },
}, { timestamps: true, optimisticConcurrency: true }));

/** Exists only once a record is approved: a frozen snapshot plus payslip and payment details. */
const record = new Schema({
  month: { ...MonthKey, required: true }, employeeId: { type: String, ref: 'Employee', required: true },
  snapshot: { type: Mixed, required: true }, snapshotAt: { type: Date, required: true },
  payslip: { type: sub({ number: String, at: Date }), default: null },
  payment: { type: sub({ at: Date, reference: String, method: String }), default: null },
}, { timestamps: true });
record.index({ month: 1, employeeId: 1 }, { unique: true });
export const PayrollRecord = model('PayrollRecord', record);

const adjustment = new Schema({
  _id: String, // ADJ-001
  employeeId: { type: String, ref: 'Employee', required: true }, month: { ...MonthKey, required: true },
  type: { type: String, enum: Object.keys(ADJUSTMENT_TYPES), required: true },
  amount: { type: Number, required: true }, // negative only for 'Arrears / Correction'
  description: { type: String, required: true }, remarks: { type: String, default: '' },
  status: { type: String, enum: ADJUSTMENT_STATUSES, required: true },
  createdBy: { type: String, required: true }, createdById: { type: String, default: null }, createdAt: { type: Date, required: true },
  updatedById: { type: String, default: null }, // last editor; neither of the two may approve it
  history: { type: [sub({ at: Date, by: String, what: String })], default: [] },
});
adjustment.index({ month: 1, employeeId: 1, status: 1 });
export const PayrollAdjustment = model('PayrollAdjustment', adjustment);

/** HR decision about one day's potential overtime. No row = Pending Review. */
const overtime = new Schema({
  employeeId: { type: String, ref: 'Employee', required: true }, date: { ...DateKey, required: true },
  status: { type: String, enum: ['Approved', 'Rejected', 'Added to Payroll'], required: true },
  hours: { type: Number, min: 0, required: true }, remarks: { type: String, default: '' },
  payrollMonth: { ...MonthKey, default: null }, // set when added to payroll
  decidedBy: { type: String, required: true }, decidedAt: { type: Date, required: true },
});
overtime.index({ employeeId: 1, date: 1 }, { unique: true });
overtime.index({ date: 1 });
export const OvertimeDecision = model('OvertimeDecision', overtime);
