import { beforeEach, describe, expect, it } from 'vitest';
import { useDatabase, as, golden } from './helpers.js';
import { AuditLog, Department, Employee, RolePermission, User } from '../src/models/index.js';
import { onChanged } from '../src/core/bus.js';
import { nextFree } from '../src/features/employees/service.js';

useDatabase({ seed: 'core' });
const people = golden('master').employees;
const PRD = people.filter((e) => e.dept === 'PRD'); const outsider = people.find((e) => e.dept === 'ACC');
const events = []; onChanged('attendance', () => events.push('attendance')); onChanged('payroll', () => events.push('payroll'));
const lastAudit = async () => (await AuditLog.findOne().sort('-_id').lean());

let serial = 0;
const form = (extra = {}) => { serial++; return { id: `MRG-EMP-${800 + serial}`, name: 'Meera Test', email: `meera${serial}@mrgarments.com`, phone: '98765 43210', department: 'HR', designation: 'HR Assistant', category: 'Staff', joinDate: '2026-12-01', managerId: '', deviceUserId: String(70000 + serial), machineId: '', status: 'Active', ...extra }; };
const editable = async (id) => { const { _id, ...e } = await Employee.findById(id).lean(); return { id: _id, name: e.name, email: e.email, phone: e.phone, department: e.department, designation: e.designation, category: e.category, joinDate: e.joinDate, managerId: e.managerId, deviceUserId: e.deviceUserId, machineId: e.machineId, status: e.status }; };
/** Lets Department Managers edit, to check that scope also holds for changes. */
async function withManagerEditing(run) {
  await RolePermission.updateOne({ _id: 'Department Manager' }, { 'modules.employees': 'edit' });
  try { await run(await as('manager')); } finally { await RolePermission.updateOne({ _id: 'Department Manager' }, { 'modules.employees': 'view' }); }
}
beforeEach(() => { events.length = 0; });

describe('reading', () => {
  it('lists everyone, inactive people included, as in the answer key', async () => {
    const { rows } = (await (await as('hr')).get('/employees').expect(200)).body;
    const expected = [...people].sort((a, b) => a.id.localeCompare(b.id)).map((e) => ({ id: e.id, name: e.name, department: e.dept, designation: e.des, category: e.cat, email: e.email, phone: e.phone, joinDate: e.join, managerId: e.mgr, deviceUserId: e.dev, machineId: e.machine, status: e.status }));
    expect(rows).toEqual(expected);
  });
  it('refuses roles without the module', async () => {
    const viewer = await as('viewer');
    for (const url of ['/employees', '/employees/new-defaults']) expect((await viewer.get(url)).status, url).toBe(403);
    for (const role of ['payroll', 'management', 'manager']) expect((await (await as(role)).get('/employees/new-defaults')).status, role).toBe(403);
    await viewer.get('/employees/options').expect(200); // attendance is enough for a picker
  });
  it('needs one of the picker modules for the options', async () => {
    const before = await RolePermission.findById('Read-only User').lean();
    await RolePermission.updateOne({ _id: 'Read-only User' }, { 'modules.attendance': 'none', 'modules.reports': 'none' });
    expect((await (await as('viewer')).get('/employees/options')).status).toBe(403);
    expect((await (await as('viewer')).get('/employees/MRG-EMP-001')).status).toBe(403);
    await RolePermission.updateOne({ _id: 'Read-only User' }, { modules: before.modules });
  });
  it('keeps a Department Manager inside the department', async () => {
    const manager = await as('manager');
    const list = (await manager.get('/employees')).body.rows; expect(list.map((e) => e.id).sort()).toEqual(PRD.map((e) => e.id).sort());
    const options = (await manager.get('/employees/options')).body.rows; expect(options).toHaveLength(PRD.length); expect(new Set(options.map((e) => e.department))).toEqual(new Set(['PRD']));
    await manager.get(`/employees/${PRD[0].id}`).expect(200);
    const hidden = await manager.get(`/employees/${outsider.id}`); const missing = await manager.get('/employees/MRG-EMP-99999');
    expect([hidden.status, hidden.body]).toEqual([404, missing.body]);
    await User.updateOne({ _id: 'U-004' }, { department: null });
    expect((await (await as('manager')).get('/employees')).body.rows).toEqual([]);
    await User.updateOne({ _id: 'U-004' }, { department: 'PRD' });
  });
  it('gives options by name with only reference fields', async () => {
    const { rows } = (await (await as('payroll')).get('/employees/options')).body;
    expect(Object.keys(rows[0]).sort()).toEqual(['category', 'department', 'designation', 'id', 'name', 'status']);
    expect(rows).toHaveLength(people.length); expect(rows.map((r) => r.name)).toEqual(rows.map((r) => r.name).sort());
  });
  it('gives one person with the manager, and hides contact details without the module', async () => {
    const e = people.find((x) => x.mgr); const mgr = people.find((x) => x.id === e.mgr);
    const full = (await (await as('hr')).get(`/employees/${e.id}`)).body;
    expect([full.employee.email, full.employee.phone]).toEqual([e.email, e.phone]);
    expect(full.manager).toEqual({ id: mgr.id, name: mgr.name, department: mgr.dept, designation: mgr.des, category: mgr.cat });
    const part = (await (await as('viewer')).get(`/employees/${e.id}`).expect(200)).body;
    expect([part.employee.name, part.employee.email, part.employee.phone]).toEqual([e.name, null, null]);
    expect(JSON.stringify(part)).not.toContain(e.phone);
  });
});

describe('adding', () => {
  it('saves a cleaned-up record, writes the audit entry and announces the change', async () => {
    const hr = await as('hr'); const f = form({ email: ' MEERA.New@MRGarments.com ', phone: '98765-43210', managerId: people.find((e) => e.dept === 'HR' && e.cat === 'Management').id });
    const { body } = await hr.post('/employees').send({ ...f, id: f.id.toLowerCase() }).expect(201);
    expect(body).toEqual({ ...f, email: 'meera.new@mrgarments.com', phone: '9876543210', machineId: null });
    expect((await hr.get(`/employees/${f.id}`)).body.employee).toEqual(body);
    expect(await lastAudit()).toMatchObject({ action: 'Create', module: 'Employees', description: `Employee added: ${f.id} Meera Test` });
    expect([...events].sort()).toEqual(['attendance', 'payroll']);
  });
  it.each(['payroll', 'management', 'manager', 'viewer'])('is refused for %s', async (role) => {
    const c = await as(role); const id = PRD[0].id;
    expect([(await c.post('/employees').send(form())).status, (await c.put(`/employees/${id}`).send(await editable(id))).status, (await c.patch(`/employees/${id}/status`).send({ status: 'Inactive' })).status]).toEqual([403, 403, 403]);
    expect((await Employee.findById(id)).status).toBe('Active');
  });
  it('is refused while a Super Admin previews a role that cannot edit', async () => {
    await (await as('admin', { preview: 'Management' })).post('/employees').send(form()).expect(403);
  });
  it('reports every wrong field with the prototype’s message', async () => {
    const hr = await as('hr'); const send = async (extra) => { const r = await hr.post('/employees').send(form(extra)); expect(r.status, JSON.stringify(r.body.error)).toBe(Object.values(r.body.error.fields).every((m) => /already|exists$/.test(m)) ? 409 : 400); return r.body.error.fields; };
    expect((await hr.post('/employees').send({})).body.error).toMatchObject({ code: 'VALIDATION', fields: { id: 'Employee ID is required', name: 'Enter the full name', email: 'Email is required', phone: 'Enter a 10-digit Indian mobile number', department: 'Select a department', designation: 'Designation is required', joinDate: 'Joining date is required', deviceUserId: 'Device user ID must be 3–8 digits' } });
    const cases = [
      [{ id: 'EMP-1' }, 'id', 'Use the format MRG-EMP-001'], [{ id: '' }, 'id', 'Employee ID is required'], [{ id: 'mrg-emp-001' }, 'id', 'This Employee ID already exists'],
      [{ name: ' Al ' }, 'name', 'Enter the full name'], [{ name: { $ne: 1 } }, 'name', 'Enter the full name'],
      [{ email: 'nobody@home' }, 'email', 'Enter a valid email address'], [{ email: people[0].email.toUpperCase() }, 'email', 'Another employee already uses this email'],
      [{ phone: '5876543210' }, 'phone', 'Enter a 10-digit Indian mobile number'], [{ phone: '+91 9876543210' }, 'phone', 'Enter a 10-digit Indian mobile number'],
      [{ department: 'ZZZ' }, 'department', 'Select a department'], [{ designation: '  ' }, 'designation', 'Designation is required'], [{ category: 'Boss' }, 'category', 'Select a category'],
      [{ joinDate: '' }, 'joinDate', 'Joining date is required'], [{ joinDate: '2026-02-30' }, 'joinDate', 'Use a date like 2026-12-29'],
      [{ deviceUserId: '12' }, 'deviceUserId', 'Device user ID must be 3–8 digits'], [{ deviceUserId: people[0].dev }, 'deviceUserId', 'This device user ID is already mapped to another employee'],
      [{ machineId: 'MRG-999' }, 'machineId', 'This machine does not exist'], [{ status: 'Gone' }, 'status', 'Select a status'], [{ managerId: 'MRG-EMP-99999' }, 'managerId', 'This manager does not exist'],
    ];
    for (const [extra, field, message] of cases) expect(await send(extra), field).toEqual({ [field]: message });
    const self = form(); expect(await send({ id: self.id, managerId: self.id })).toEqual({ managerId: 'An employee cannot be their own manager' });
    const away = people.find((e) => e.status === 'Inactive'); expect((await send({ managerId: away.id })).managerId).toMatch(/inactive/);
    expect(await send({ id: people[0].id, email: people[1].email, deviceUserId: people[2].dev })).toEqual({ id: 'This Employee ID already exists', email: 'Another employee already uses this email', deviceUserId: 'This device user ID is already mapped to another employee' });
    expect(events).toEqual([]);
  });
});

describe('free numbers', () => {
  it('suggests the next ones after everybody, inactive people included', async () => {
    const all = await Employee.find().lean(); const max = (f) => Math.max(...all.map(f));
    const { body } = await (await as('hr')).get('/employees/new-defaults').expect(200);
    expect(body).toEqual({ id: `MRG-EMP-${max((e) => +e._id.split('-')[2]) + 1}`, deviceUserId: String(max((e) => +e.deviceUserId) + 1) });
  });
  it('uses a gap once the largest number is taken', () => { expect(nextFree([])).toBe(1); expect(nextFree([1, 2, 99_999_999])).toBe(3); expect(nextFree([1001, 99_999_999], 1001)).toBe(1002); });
  it('lets one of several people saving the same number win and tells the others which field clashed', async () => {
    const hr = await as('hr'); const next = (await hr.get('/employees/new-defaults')).body;
    const sent = await Promise.all(Array.from({ length: 6 }, () => hr.post('/employees').send(form(next))));
    expect(sent.map((r) => r.status).sort()).toEqual([201, 409, 409, 409, 409, 409]);
    for (const r of sent.filter((x) => x.status === 409)) expect(r.body.error.fields.id || r.body.error.fields.deviceUserId).toMatch(/already/);
    const again = (await hr.get('/employees/new-defaults')).body; expect(again.id).not.toBe(next.id);
    await hr.post('/employees').send(form(again)).expect(201);
    // different IDs, same device number
    const pair = await Promise.all([1, 2].map(() => hr.post('/employees').send(form({ deviceUserId: '654321' })))); expect(pair.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(pair.find((r) => r.status === 409).body.error.fields).toEqual({ deviceUserId: 'This device user ID is already mapped to another employee' });
  });
});

describe('editing', () => {
  it('changes a person and lists the changed fields', async () => {
    const hr = await as('hr'); const f = await editable(outsider.id);
    const { body } = await hr.put(`/employees/${outsider.id}`).send({ ...f, phone: '9000000001', designation: 'Lead Accountant' }).expect(200);
    expect(body).toEqual({ ...f, phone: '9000000001', designation: 'Lead Accountant' });
    expect(await lastAudit()).toMatchObject({ action: 'Update', description: `Employee profile updated: ${outsider.id} (phone, designation)` });
    expect([...events].sort()).toEqual(['attendance', 'payroll']);
    await hr.put(`/employees/${outsider.id}`).send(body).expect(200); expect((await lastAudit()).description).toMatch(/\(no changes\)$/);
  });
  it('keeps the ID fixed and numbers unique', async () => {
    const hr = await as('hr'); const f = await editable(outsider.id); const put = async (extra) => (await hr.put(`/employees/${outsider.id}`).send({ ...f, ...extra })).body.error?.fields;
    expect(await put({ id: 'MRG-EMP-900' })).toEqual({ id: 'The Employee ID cannot be changed' });
    expect(await put({ deviceUserId: people[0].dev })).toEqual({ deviceUserId: 'This device user ID is already mapped to another employee' });
    expect(await put({ email: people[0].email })).toEqual({ email: 'Another employee already uses this email' });
    expect(await put({ managerId: outsider.id })).toEqual({ managerId: 'An employee cannot be their own manager' });
    await hr.put('/employees/MRG-EMP-99999').send(f).expect(404);
  });
  it('allows an inactive department only for people already in it', async () => {
    const hr = await as('hr'); await Department.updateOne({ _id: 'ACC' }, { active: false });
    await hr.put(`/employees/${outsider.id}`).send({ ...(await editable(outsider.id)), name: 'Still Here' }).expect(200);
    expect((await hr.post('/employees').send(form({ department: 'ACC' }))).body.error.fields).toEqual({ department: 'This department is inactive' });
    expect((await hr.put(`/employees/${PRD[0].id}`).send({ ...(await editable(PRD[0].id)), department: 'ACC' })).body.error.fields).toEqual({ department: 'This department is inactive' });
    await Department.updateOne({ _id: 'ACC' }, { active: true });
  });
  it('activates and deactivates', async () => {
    const hr = await as('hr'); const url = `/employees/${outsider.id}`;
    expect((await hr.patch(`${url}/status`).send({ status: 'Inactive' }).expect(200)).body.status).toBe('Inactive');
    expect((await lastAudit()).description).toBe(`Employee deactivated: ${outsider.id}`); expect([...events].sort()).toEqual(['attendance', 'payroll']);
    expect((await hr.get('/employees')).body.rows.find((e) => e.id === outsider.id).status).toBe('Inactive');
    expect((await hr.patch(`${url}/status`).send({ status: 'Active' })).body.status).toBe('Active'); expect((await lastAudit()).description).toBe(`Employee activated: ${outsider.id}`);
    await hr.patch(`${url}/status`).send({ status: 'Sleeping' }).expect(400); await hr.patch('/employees/MRG-EMP-99999/status').send({ status: 'Active' }).expect(404);
  });
  it('holds department scope for changes too', () => withManagerEditing(async (manager) => {
    await manager.put(`/employees/${outsider.id}`).send(await editable(outsider.id)).expect(404);
    await manager.patch(`/employees/${outsider.id}/status`).send({ status: 'Inactive' }).expect(404);
    expect((await manager.post('/employees').send(form({ department: 'ACC' }))).body.error.fields).toEqual({ department: 'Select a department' });
    const other = people.find((e) => e.dept === 'QC' && e.cat === 'Management');
    expect((await manager.post('/employees').send(form({ department: 'PRD', managerId: other.id }))).body.error.fields).toEqual({ managerId: 'This manager does not exist' });
    const boss = PRD.find((e) => people.find((m) => m.id === e.mgr)?.dept === 'MGT'); // reports outside the department already
    expect(boss).toBeTruthy(); await manager.put(`/employees/${boss.id}`).send(await editable(boss.id)).expect(200);
  }));
});
