import mongoose from 'mongoose';
import { API_AUTH_TYPES, SYNC_FREQUENCIES, NOTIFICATION_CATEGORIES, DEFAULT_RULES } from '@mrg/shared';
import { appendOnly } from './appendOnly.js';
import { DateKey } from './people.js';

const { Schema, model } = mongoose;
const singleton = { _id: { type: String, default: 'default' } };
const Hm = { type: String, match: /^([01]\d|2[0-3]):[0-5]\d$/ };

export const AttendanceRules = model('AttendanceRules', new Schema({
  ...singleton,
  start: { ...Hm, default: DEFAULT_RULES.start }, end: { ...Hm, default: DEFAULT_RULES.end },
  grace: { type: Number, min: 0, max: 120, default: DEFAULT_RULES.grace },
  breakMin: { type: Number, min: 0, max: 240, default: DEFAULT_RULES.breakMin },
  breakMode: { type: String, enum: ['fixed', 'outside'], default: DEFAULT_RULES.breakMode },
  breakAfter: { type: Number, min: 0, max: 12, default: DEFAULT_RULES.breakAfter }, // hours
  halfDay: { type: Number, min: 0, max: 12, default: DEFAULT_RULES.halfDay }, // hours
  fullDay: { type: Number, min: 1, max: 16, default: DEFAULT_RULES.fullDay }, // hours
  lateFrom: { type: String, enum: ['start', 'grace'], default: DEFAULT_RULES.lateFrom },
  earlyGrace: { type: Number, min: 0, max: 120, default: DEFAULT_RULES.earlyGrace },
  staleMin: { type: Number, min: 5, default: DEFAULT_RULES.staleMin },
  weeklyOff: { type: [{ type: Number, min: 0, max: 6 }], default: [0] }, // 0 = Sunday
  holidays: { type: [new Schema({ date: { ...DateKey, required: true }, name: { type: String, required: true } }, { _id: false })], default: [] },
}, { timestamps: true }));

export const IntegrationSettings = model('IntegrationSettings', new Schema({
  ...singleton,
  baseUrl: { type: String, required: true },
  authType: { type: String, enum: API_AUTH_TYPES, default: 'Bearer Token' },
  tokenCipher: { type: String, select: false, default: null }, // AES-256-GCM, never sent to the client
  tokenTail: { type: String, default: '' },
  frequency: { type: Number, enum: SYNC_FREQUENCIES, default: 5 },
  enabled: { type: Boolean, default: true },
  lastSuccessAt: { type: Date, default: null },
  lastTest: { type: new Schema({ at: Date, ok: Boolean, message: String }, { _id: false }), default: null },
  received: { type: Number, default: 0 }, processed: { type: Number, default: 0 }, failed: { type: Number, default: 0 }, duplicates: { type: Number, default: 0 },
}, { timestamps: true }));

/** Demo mode only: the pretend "now". */
export const DemoClock = model('DemoClock', new Schema({
  ...singleton, date: { ...DateKey, required: true }, minute: { type: Number, required: true }, startedAt: { type: Date, required: true },
}));

const sync = new Schema({
  _id: String, // SYN-4100
  startedAt: { type: Date, required: true }, completedAt: Date,
  trigger: { type: String, enum: ['scheduled', 'manual'], default: 'scheduled' },
  received: { type: Number, default: 0 }, processed: { type: Number, default: 0 }, failed: { type: Number, default: 0 }, duplicates: { type: Number, default: 0 },
  status: { type: String, enum: ['Running', 'Success', 'Partial', 'Failed'], required: true },
  note: { type: String, default: '' },
  machines: { type: [new Schema({ machineId: String, received: Number, status: { type: String, enum: ['Success', 'Partial', 'Failed', 'Skipped'] } }, { _id: false })], default: [] },
});
sync.index({ startedAt: -1 });
export const SyncLog = model('SyncLog', sync);

const notification = new Schema({
  category: { type: String, enum: NOTIFICATION_CATEGORIES, required: true },
  title: { type: String, required: true }, body: { type: String, default: '' },
  link: { type: String, default: '/notifications' }, // client route
  employeeId: { type: String, default: null }, // set when about one person, so department scope can apply
  module: { type: String, default: null }, // permission module needed to see it, e.g. 'payroll'
  at: { type: Date, required: true },
  readBy: { type: [String], default: [] }, // user ids
});
notification.index({ at: -1 });
export const Notification = model('Notification', notification);

const audit = new Schema({
  userId: { type: String, default: null }, user: { type: String, required: true }, role: { type: String, default: '' },
  action: { type: String, required: true }, module: { type: String, required: true }, description: { type: String, required: true },
  at: { type: Date, required: true }, ip: { type: String, default: '' },
});
audit.index({ at: -1 });
audit.index({ module: 1, at: -1 });
appendOnly(audit);
export const AuditLog = model('AuditLog', audit);

/** Atomic number sequences: SYN, ADJ, U ... */
export const Counter = model('Counter', new Schema({ _id: String, value: { type: Number, default: 0 } }));
