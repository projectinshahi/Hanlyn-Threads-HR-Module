import mongoose from 'mongoose';
import { ROLES, EMPLOYEE_CATEGORIES } from '@mrg/shared';

const { Schema, model } = mongoose;
const ActiveStatus = { type: String, enum: ['Active', 'Inactive'], default: 'Active' };
export const DateKey = { type: String, match: /^\d{4}-\d{2}-\d{2}$/ };
export const MonthKey = { type: String, match: /^\d{4}-\d{2}$/ };

export const User = model('User', new Schema({
  _id: String, // U-001
  name: { type: String, required: true, trim: true },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  passwordHash: { type: String, required: true, select: false },
  role: { type: String, enum: ROLES, required: true },
  department: { type: String, default: null }, // department code; required for Department Manager
  areas: { type: [String], default: [] },
  status: ActiveStatus,
  mustChangePassword: { type: Boolean, default: false },
  tokenVersion: { type: Number, default: 0 }, // raise it to sign the user out everywhere
  endedSessions: { type: [{ _id: false, id: String, until: Date }], default: [] }, // signed out, but the token has not expired yet
  lastLoginAt: { type: Date, default: null },
}, { timestamps: true }));

export const RolePermission = model('RolePermission', new Schema({
  _id: { type: String, enum: ROLES }, // role name
  modules: { type: Map, of: { type: String, enum: ['none', 'view', 'edit'] }, required: true },
}, { timestamps: true }));

export const Department = model('Department', new Schema({
  _id: { type: String, uppercase: true, match: /^[A-Z]{2,5}$/ }, // PRD
  name: { type: String, required: true, unique: true, trim: true },
  headId: { type: String, ref: 'Employee', default: null },
  description: { type: String, default: '' },
  active: { type: Boolean, default: true },
  order: { type: Number, default: 0 },
}, { timestamps: true }));

const employee = new Schema({
  _id: { type: String, match: /^MRG-EMP-\d{3,}$/ },
  name: { type: String, required: true, trim: true },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  phone: { type: String, required: true },
  department: { type: String, ref: 'Department', required: true },
  designation: { type: String, required: true, trim: true },
  category: { type: String, enum: EMPLOYEE_CATEGORIES, required: true },
  joinDate: { ...DateKey, required: true },
  managerId: { type: String, ref: 'Employee', default: null },
  deviceUserId: { type: String, required: true, unique: true, match: /^\d{3,8}$/ },
  machineId: { type: String, ref: 'Machine', default: null }, // home machine
  status: ActiveStatus,
}, { timestamps: true });
employee.index({ department: 1, status: 1 });
export const Employee = model('Employee', employee);
