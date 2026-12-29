import { describe, expect, it } from 'vitest';
import { useDatabase, as, golden, TODAY } from './helpers.js';
import { AuditLog, Department, Employee, RolePermission } from '../src/models/index.js';

useDatabase({ seed: 'core' });
const { employees, departments } = golden('master'); const { records } = golden('attendance');
const lastAudit = async () => (await AuditLog.findOne().sort('-_id').lean());
const ATTENDED = ['Present', 'Late', 'Half Day', 'Incomplete'];
/** Today's figures of one department, counted straight from the answer key. */
function expected(code) {
  const staff = employees.filter((e) => e.dept === code && e.status === 'Active'); const today = staff.map((e) => records[e.id]?.[TODAY]?.s).filter(Boolean); const n = (...s) => today.filter((x) => s.includes(x)).length;
  return { total: staff.length, presentToday: n(...ATTENDED), absentToday: n('Absent'), leaveToday: n('On Leave'), attendancePct: (n(...ATTENDED) / today.length) * 100 };
}
const form = (extra = {}) => ({ code: 'PKG', name: 'Packing', headId: '', description: 'Packs things', active: true, ...extra });

describe('GET /departments', () => {
  it('matches the answer key, and adds up to the whole company', async () => {
    const { rows } = (await (await as('hr')).get('/departments').expect(200)).body;
    expect(rows.map((r) => [r.code, r.name, r.head.id])).toEqual(departments.map((d) => [d.code, d.name, d.head]));
    for (const r of rows) expect(r, r.code).toMatchObject(expected(r.code));
    const whole = golden('attendance').summaries[TODAY]; const sum = (k) => rows.reduce((a, r) => a + r[k], 0);
    expect([sum('total'), sum('presentToday'), sum('absentToday'), sum('leaveToday')]).toEqual([whole.total, whole.present, whole.absent, whole.leave]);
  });
  it.each(['payroll', 'manager', 'viewer'])('is refused for %s', async (role) => {
    const c = await as(role);
    expect([(await c.get('/departments')).status, (await c.post('/departments').send(form())).status, (await c.put('/departments/PRD').send(form())).status, (await c.patch('/departments/PRD/status').send({ active: false })).status]).toEqual([403, 403, 403, 403]);
  });
  it('lets Management look but not change', async () => {
    const c = await as('management'); await c.get('/departments').expect(200);
    expect([(await c.post('/departments').send(form())).status, (await c.put('/departments/PRD').send(form())).status, (await c.patch('/departments/PRD/status').send({ active: false })).status]).toEqual([403, 403, 403]);
  });
  it('keeps a Department Manager with extra rights inside the department', async () => {
    await RolePermission.updateOne({ _id: 'Department Manager' }, { 'modules.departments': 'edit' }); const c = await as('manager');
    expect((await c.get('/departments')).body.rows.map((r) => r.code)).toEqual(['PRD']);
    await c.put('/departments/ACC').send(form({ code: 'ACC' })).expect(404); await c.patch('/departments/ACC/status').send({ active: false }).expect(404); await c.post('/departments').send(form()).expect(403);
    const outsider = employees.find((e) => e.dept === 'ACC'); expect((await c.put('/departments/PRD').send(form({ code: 'PRD', name: 'Production', headId: outsider.id }))).body.error.fields).toEqual({ headId: 'This employee does not exist' });
    await RolePermission.updateOne({ _id: 'Department Manager' }, { 'modules.departments': 'none' });
  });
});

describe('changing departments', () => {
  it('checks the form', async () => {
    const hr = await as('hr'); const fields = async (extra) => { const r = await hr.post('/departments').send(form(extra)); expect(r.status, JSON.stringify(r.body.error)).toBe(Object.values(r.body.error.fields).every((m) => /already|exists$/.test(m)) ? 409 : 400); return r.body.error.fields; };
    expect(await fields({ name: ' x ', code: 'P1' })).toEqual({ name: 'Department name is required', code: 'Use 2–5 letters' });
    expect(await fields({ name: 'production' })).toEqual({ name: 'A department with this name exists' });
    expect(await fields({ code: 'prd' })).toEqual({ code: 'This code is already used' });
    expect(await fields({ headId: 'MRG-EMP-99999' })).toEqual({ headId: 'This employee does not exist' });
    expect(await fields({ headId: employees.find((e) => e.status === 'Inactive').id })).toEqual({ headId: 'This employee is inactive' });
    expect(await fields({ active: 'yes' })).toEqual({ active: 'Choose active or inactive' });
  });
  it('adds one at the end, without people', async () => {
    const hr = await as('hr'); const head = employees.find((e) => e.dept === 'MGT' && e.status === 'Active');
    const { body } = await hr.post('/departments').send(form({ code: 'pkg', headId: head.id })).expect(201);
    expect(body).toEqual({ code: 'PKG', name: 'Packing', head: { id: head.id, name: head.name, department: 'MGT', designation: head.des, category: head.cat }, description: 'Packs things', active: true, total: 0, presentToday: 0, absentToday: 0, leaveToday: 0, attendancePct: 0 });
    expect((await lastAudit()).description).toBe('Department added: PKG Packing'); expect((await hr.get('/departments')).body.rows.at(-1).code).toBe('PKG');
  });
  it('lets only one of two people add the same department', async () => {
    const hr = await as('hr'); const sent = await Promise.all([1, 2, 3].map(() => hr.post('/departments').send(form({ code: 'DYE', name: 'Dyeing' }))));
    expect(sent.map((r) => r.status).sort()).toEqual([201, 409, 409]); for (const r of sent.filter((x) => x.status === 409)) expect(Object.keys(r.body.error.fields).length).toBeGreaterThan(0);
  });
  it('edits, keeping the code', async () => {
    const hr = await as('hr'); const head = employees.find((e) => e.dept === 'QC' && e.status === 'Active');
    expect((await hr.put('/departments/QC').send(form({ code: 'QQ', name: 'Quality' }))).body.error.fields).toEqual({ code: 'The department code cannot be changed' });
    const { body } = await hr.put('/departments/QC').send({ name: 'Quality', headId: head.id, description: '', active: true }).expect(200);
    expect(body).toMatchObject({ code: 'QC', name: 'Quality', head: { id: head.id }, ...expected('QC') }); expect((await lastAudit()).description).toBe(`Department updated: QC · manager ${head.name}`);
    await hr.put('/departments/NONE').send(form()).expect(404);
    await Employee.updateOne({ _id: head.id }, { status: 'Inactive' }); // the head left; other changes still work
    await hr.put('/departments/QC').send({ name: 'Quality Control', headId: head.id, description: 'x', active: true }).expect(200);
    await Employee.updateOne({ _id: head.id }, { status: 'Active' });
  });
  it('switches off and on', async () => {
    const hr = await as('hr');
    expect((await hr.patch('/departments/SAL/status').send({ active: false }).expect(200)).body).toMatchObject({ code: 'SAL', active: false, ...expected('SAL') });
    expect((await lastAudit()).description).toBe('Department deactivated: SAL'); expect((await Department.findById('SAL')).active).toBe(false);
    await hr.patch('/departments/SAL/status').send({ active: true }).expect(200); expect((await lastAudit()).description).toBe('Department activated: SAL');
    await hr.patch('/departments/SAL/status').send({}).expect(400);
  });
});
