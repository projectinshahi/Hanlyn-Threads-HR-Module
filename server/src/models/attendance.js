import mongoose from 'mongoose';
import { MACHINE_TYPES, MACHINE_ROLES, MACHINE_DIRECTIONS, MACHINE_STATUSES, ZONES } from '@mrg/shared';
import { appendOnly } from './appendOnly.js';
import { DateKey } from './people.js';

const { Schema, model } = mongoose;

export const Area = model('Area', new Schema({
  _id: String, // AR-01
  name: { type: String, required: true, unique: true, trim: true },
  floor: { type: String, default: '' },
  zone: { type: String, enum: ZONES, default: 'Internal' },
  active: { type: Boolean, default: true },
}, { timestamps: true }));

export const Machine = model('Machine', new Schema({
  _id: { type: String, match: /^MRG-\d{3}$/ },
  name: { type: String, required: true, trim: true },
  serial: { type: String, required: true, unique: true, trim: true },
  location: { type: String, required: true },
  areaId: { type: String, ref: 'Area', required: true },
  floor: { type: String, default: '' },
  type: { type: String, enum: MACHINE_TYPES, required: true },
  role: { type: String, enum: MACHINE_ROLES, required: true }, // only 'Premises Gate' decides inside/outside
  direction: { type: String, enum: MACHINE_DIRECTIONS, required: true },
  apiDeviceId: { type: String, required: true, unique: true, trim: true },
  adapter: { type: String, default: 'simulator' }, // which device adapter talks to it
  status: { type: String, enum: MACHINE_STATUSES, default: 'Online' },
  enabled: { type: Boolean, default: true },
  lastSyncedAt: { type: Date, default: null }, // every punch up to here has been received
  reconnectedAt: { type: Date, default: null }, // live punches flow again from here
  backlog: { type: Boolean, default: false }, // punches between the two still wait on the device
  errorLog: { type: [new Schema({ at: Date, code: String, message: String }, { _id: false })], default: [] }, // newest first, max 50
}, { timestamps: true }));

/** Raw machine record. Append-only. Nothing derived is stored here: direction, duplicates and pairing belong to the engine. */
const punch = new Schema({
  machineId: { type: String, ref: 'Machine', required: true },
  deviceEventId: { type: String, required: true }, // id given by the device
  deviceUserId: { type: String, required: true },
  employeeId: { type: String, ref: 'Employee', default: null }, // resolved on arrival; null = unknown device user
  at: { type: Date, required: true },
  date: { ...DateKey, required: true },
  minute: { type: Number, required: true, min: 0, max: 1440 },
  rawState: { type: String, enum: ['IN', 'OUT', null], default: null }, // key pressed on the device, if any
  receivedAt: { type: Date, required: true },
  syncId: { type: String, default: null }, // null = live stream
});
punch.index({ machineId: 1, deviceEventId: 1 }, { unique: true });
punch.index({ date: 1, employeeId: 1, minute: 1 });
punch.index({ employeeId: 1, date: 1 });
punch.index({ machineId: 1, at: 1 });
appendOnly(punch);
export const PunchEvent = model('PunchEvent', punch);

/** Memory of the SIMULATED devices. Only the simulator adapter may read it; it stands in for real hardware. */
const simulated = new Schema({
  machineId: { type: String, required: true }, deviceEventId: { type: String, required: true }, deviceUserId: { type: String, required: true },
  at: { type: Date, required: true }, rawState: { type: String, default: null },
});
simulated.index({ machineId: 1, at: 1 });
simulated.index({ machineId: 1, deviceEventId: 1 }, { unique: true });
export const SimulatedPunch = model('SimulatedPunch', simulated);

const leave = new Schema({
  employeeId: { type: String, ref: 'Employee', required: true },
  date: { ...DateKey, required: true },
  type: { type: String, enum: ['Paid Leave', 'Unpaid Leave'], required: true },
}, { timestamps: true });
leave.index({ employeeId: 1, date: 1 }, { unique: true });
leave.index({ date: 1 });
export const Leave = model('Leave', leave);

/** HR review of an incomplete day. Sits beside the punches and never alters them. */
const review = new Schema({
  employeeId: { type: String, ref: 'Employee', required: true },
  date: { ...DateKey, required: true },
  remark: { type: String, required: true, minlength: 5 },
  reportedTime: { type: String, match: /^\d{2}:\d{2}$/, default: null }, // a note only, never used in calculations
  reviewedBy: { type: String, required: true }, // user name
  reviewedById: { type: String, default: null },
  reviewedAt: { type: Date, required: true },
}, { timestamps: true });
review.index({ employeeId: 1, date: 1 }, { unique: true });
review.index({ date: 1 });
export const AttendanceReview = model('AttendanceReview', review);
