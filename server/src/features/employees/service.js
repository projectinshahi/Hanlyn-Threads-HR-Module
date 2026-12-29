/** Employee records: shapes sent to the client, form checks and free numbers. */
import { EMPLOYEE_CATEGORIES } from '@mrg/shared';
import { Department, Employee, Machine } from '../../models/index.js';
import { scopeOf } from '../../core/auth.js';
import { formError } from '../../core/errors.js';
import { parse, z, zDate } from '../../core/validate.js';

export const toRef = (e) => ({ id: e._id, name: e.name, department: e.department, designation: e.designation, category: e.category });
export const toEmployee = (e) => ({ ...toRef(e), email: e.email, phone: e.phone, joinDate: e.joinDate, managerId: e.managerId, deviceUserId: e.deviceUserId, machineId: e.machineId, status: e.status });

const required = (message) => z.string(message).trim().min(1, message).max(120, 'Use at most 120 characters');
const optionalLink = z.string().trim().nullish().transform((v) => v || null);
const PHONE = 'Enter a 10-digit Indian mobile number';
const ID_TAKEN = 'This Employee ID already exists';
const EMAIL_TAKEN = 'Another employee already uses this email';
const DEVICE_TAKEN = 'This device user ID is already mapped to another employee';

const schema = z.object({
  id: required('Employee ID is required').toUpperCase().regex(/^MRG-EMP-\d{3,8}$/, 'Use the format MRG-EMP-001'),
  name: z.string('Enter the full name').trim().min(3, 'Enter the full name').max(120, 'Use at most 120 characters'),
  email: required('Email is required').toLowerCase().regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'Enter a valid email address'),
  phone: z.string(PHONE).transform((v) => v.replace(/\D/g, '')).pipe(z.string().regex(/^[6-9]\d{9}$/, PHONE)),
  department: required('Select a department'),
  designation: required('Designation is required'),
  category: z.enum(EMPLOYEE_CATEGORIES, 'Select a category'),
  joinDate: z.string('Joining date is required').min(1, 'Joining date is required').pipe(zDate),
  managerId: optionalLink,
  deviceUserId: z.string('Device user ID must be 3–8 digits').trim().regex(/^\d{3,8}$/, 'Device user ID must be 3–8 digits'),
  machineId: optionalLink,
  status: z.enum(['Active', 'Inactive'], 'Select a status'),
});

const failWith = (fields) => { throw formError(fields, [ID_TAKEN, EMAIL_TAKEN, DEVICE_TAKEN]); };

/** Checks a submitted form and returns the values to store. `current` is the stored employee when editing. */
export async function readForm(req, current = null) {
  const { id, ...values } = parse(schema, current ? { id: current._id, ...req.body } : req.body);
  const scope = scopeOf(req); const others = { _id: { $ne: current?._id ?? null } };
  const [sameId, sameEmail, sameDevice, department, manager, machine] = await Promise.all([
    current ? null : Employee.exists({ _id: id }),
    Employee.exists({ ...others, email: values.email }),
    Employee.exists({ ...others, deviceUserId: values.deviceUserId }),
    Department.findById(values.department).lean(),
    values.managerId && Employee.findById(values.managerId).lean(),
    values.machineId && Machine.exists({ _id: values.machineId }),
  ]);
  const fields = {};
  if (current && id !== current._id) fields.id = 'The Employee ID cannot be changed';
  if (sameId) fields.id = ID_TAKEN;
  if (sameEmail) fields.email = EMAIL_TAKEN;
  if (sameDevice) fields.deviceUserId = DEVICE_TAKEN;

  if (!department || (scope && values.department !== scope)) fields.department = 'Select a department';
  else if (!department.active && values.department !== current?.department) fields.department = 'This department is inactive';

  if (values.managerId) {
    const visible = manager && (!scope || manager.department === scope || values.managerId === current?.managerId);
    if (values.managerId === id) fields.managerId = 'An employee cannot be their own manager';
    else if (!visible) fields.managerId = 'This manager does not exist';
    else if (manager.status !== 'Active') fields.managerId = 'This manager is inactive. Choose an active one';
  }
  if (values.machineId && !machine) fields.machineId = 'This machine does not exist';
  if (Object.keys(fields).length) failWith(fields);
  return { _id: id, ...values };
}

/** Two people saving at once both pass readForm(); the database refuses the second. This names the field that clashed. */
export async function reportClash(saving) {
  try { return await saving; } catch (e) {
    if (e.code !== 11000) throw e;
    const taken = { _id: ['id', ID_TAKEN], email: ['email', EMAIL_TAKEN], deviceUserId: ['deviceUserId', DEVICE_TAKEN] }[Object.keys(e.keyPattern || {})[0]];
    if (!taken) throw e;
    return failWith({ [taken[0]]: taken[1] });
  }
}

const LARGEST = 99_999_999; // both numbers have at most 8 digits
/** One more than the highest number in use, or the first gap when the highest is already the largest allowed. */
export function nextFree(numbers, first = 1) {
  const used = new Set(numbers); const next = numbers.reduce((a, b) => Math.max(a, b), first - 1) + 1;
  if (next <= LARGEST) return next;
  let n = first; while (used.has(n)) n++;
  return n;
}
export async function newDefaults() {
  const all = await Employee.find({}, 'deviceUserId').lean();
  const id = nextFree(all.map((e) => Number(e._id.split('-')[2])));
  return { id: `MRG-EMP-${String(id).padStart(3, '0')}`, deviceUserId: String(nextFree(all.map((e) => Number(e.deviceUserId)), 1001)) };
}
