/** Every /attendance endpoint: shape, permission, department scope and validation. */
import { describe, expect, it } from 'vitest';
import { addDays, fromFactory } from '@mrg/shared';
import { anonymous, as, golden, TODAY, useDatabase } from './helpers.js';
import { AuditLog, Employee, PunchEvent, RolePermission, User } from '../src/models/index.js';
import { changed } from '../src/core/bus.js';

useDatabase({ seed: 'core' });
const g = golden('attendance'); const people = golden('master').employees;
const get = async (who, url, status = 200) => { const r = await (await as(who)).get(`/attendance${url}`); expect(r.status, `${who} ${url} ${JSON.stringify(r.body.error)}`).toBe(status); return r.body; };
const post = async (who, body, status) => { const r = await (await as(who)).post('/attendance/reviews').send(body); expect(r.status, JSON.stringify(r.body)).toBe(status); return r.body; };
const production = people.find((e) => e.dept === 'PRD' && e.status === 'Active').id; const accounts = people.find((e) => e.dept === 'ACC' && e.status === 'Active').id;
const PATHS = ['/daily', '/monthly', '/calendar', `/calendar/${TODAY}`, '/late', '/early', '/incomplete', `/day?employeeId=${production}&date=${TODAY}`, `/employee/${production}`];

describe('access', () => {
  it.each(PATHS)('GET %s needs a session and a permission', async (path) => {
    expect((await anonymous().get(`/api/attendance${path}`)).status).toBe(401); await get('viewer', path); await get('manager', path);
    const role = await RolePermission.findById('Read-only User'); const before = new Map(role.modules);
    for (const m of ['attendance', 'live', 'dashboard']) role.modules.set(m, 'none');
    await role.save(); expect((await get('viewer', path, 403)).error.code).toBe('FORBIDDEN');
    role.modules = before; await role.save();
  });
  it('the day opens with live, dashboard or payroll access alone', async () => {
    const role = await RolePermission.findById('Read-only User'); const before = new Map(role.modules);
    for (const m of ['live', 'dashboard', 'payRun']) { role.modules = { [m]: 'view' }; await role.save(); await get('viewer', PATHS[7]); await get('viewer', '/daily', 403); }
    role.modules = { employees: 'view' }; await role.save(); await get('viewer', PATHS[8]); await get('viewer', PATHS[7], 403);
    role.modules = before; await role.save();
  });
  it('only roles that may change attendance can review', async () => {
    const body = { employeeId: production, date: TODAY, remark: 'Checked at the gate' };
    for (const who of ['viewer', 'manager', 'management', 'payroll']) await post(who, body, 403);
    const preview = await (await as('admin', { preview: 'Read-only User' })).post('/attendance/reviews').send(body); expect(preview.status).toBe(403);
  });
  it('has no way to change or delete a punch', async () => {
    const admin = await as('admin'); const id = String((await PunchEvent.findOne())._id);
    for (const m of ['put', 'patch', 'delete', 'post']) for (const p of [`/attendance/punches/${id}`, '/attendance/punches', '/attendance/day', `/attendance/employee/${production}`]) expect((await admin[m](p)).status).toBe(404);
    expect((await admin.delete('/attendance/reviews')).status).toBe(404);
  });
});

describe('department scope', () => {
  const only = (rows) => new Set(rows.map((r) => r.employee.department));
  it.each(['/daily', '/monthly', '/late?from=2026-12-01&to=2026-12-29', '/early?from=2026-12-01&to=2026-12-29', '/incomplete?from=2026-12-01&to=2026-12-29'])('%s stays inside the department, whatever is asked', async (path) => {
    for (const p of [path, `${path}${path.includes('?') ? '&' : '?'}department=ACC`]) { const { rows } = await get('manager', p); expect(rows.length).toBeGreaterThan(0); expect([...only(rows)]).toEqual(['PRD']); }
    expect(only((await get('hr', path)).rows).size).toBeGreaterThan(1);
  });
  it('totals, departments and people of others are hidden', async () => {
    const day = await get('manager', `/calendar/${TODAY}`); expect(day.departments.map((d) => d.code)).toEqual(['PRD']); const all = await get('hr', `/calendar/${TODAY}`);
    expect(day.summary.total).toBeLessThan(all.summary.total); expect((await get('manager', '/calendar')).days.find((d) => d.date === TODAY).summary.total).toBe(day.summary.total);
    for (const p of [`/calendar?employeeId=${accounts}`, `/day?employeeId=${accounts}&date=${TODAY}`, `/employee/${accounts}`]) expect((await get('manager', p, 404)).error).toEqual((await get('manager', p.replace(accounts, 'MRG-EMP-999'), 404)).error);
  });
  it('a manager without a department sees nothing', async () => {
    await User.updateOne({ _id: 'U-004' }, { department: null });
    expect((await get('manager', '/daily')).rows).toEqual([]); expect((await get('manager', `/calendar/${TODAY}`))).toMatchObject({ summary: { total: 0 }, departments: [] }); await get('manager', `/employee/${production}`, 404);
    await User.updateOne({ _id: 'U-004' }, { department: 'PRD' });
  });
});

describe('figures', () => {
  it('daily', async () => {
    const d = await get('hr', '/daily'); expect(d).toMatchObject({ date: TODAY, workDay: true, holiday: null }); expect(d.rows).toHaveLength(248);
    expect(d.rows[0]).toMatchObject({ employeeId: 'MRG-EMP-001', employee: { id: 'MRG-EMP-001', name: people[0].name, department: people[0].dept, designation: people[0].des, category: people[0].cat }, review: null, status: g.records['MRG-EMP-001'][TODAY].s });
    expect(Object.keys(d.rows[0].employee)).toEqual(['id', 'name', 'department', 'designation', 'category']);
    expect((await get('hr', '/daily?date=2027-05-01')).date).toBe(TODAY); expect(await get('hr', '/daily?date=2026-12-25')).toMatchObject({ workDay: false, holiday: 'Christmas' }); expect((await get('hr', '/daily?date=2020-01-01')).rows).toEqual([]);
    expect((await get('hr', '/daily?department=ACC&category=Staff')).rows.every((r) => r.employee.department === 'ACC' && r.employee.category === 'Staff')).toBe(true);
  });
  it('monthly', async () => {
    const m = await get('hr', '/monthly'); expect(m).toMatchObject({ month: '2026-12', from: '2026-12-01', to: TODAY, months: ['2026-12', '2026-11'] }); expect(m.rows).toHaveLength(248);
    const one = m.rows[0]; const days = Object.entries(g.records[one.employeeId]).filter(([d]) => d >= '2026-12-01' && g.summaries[d].work).map(([, r]) => r);
    expect(one).toMatchObject({ employee: { id: one.employeeId }, workDays: days.length, absent: days.filter((r) => r.s === 'Absent').length, incomplete: days.filter((r) => r.s === 'Incomplete').length });
    expect(await get('hr', '/monthly?month=2026-11')).toMatchObject({ from: '2026-11-01', to: '2026-11-30' }); expect((await get('hr', '/monthly?month=2026-01')).rows).toEqual([]);
  });
  it('calendar', async () => {
    const c = await get('hr', '/calendar?month=2026-12'); expect(c).toMatchObject({ month: '2026-12', firstDate: '2026-11-01', employee: null }); expect(c.days).toHaveLength(31);
    expect(c.days[28]).toMatchObject({ date: TODAY, workDay: true, record: null, summary: { present: 210, late: 24, absent: 21 } }); expect(c.days[29]).toMatchObject({ record: null, summary: null }); expect(c.days[24]).toMatchObject({ workDay: false, holiday: 'Christmas' });
    const joiner = people.find((e) => e.join === addDays(TODAY, -6)); const own = await get('hr', `/calendar?month=2026-12&employeeId=${joiner.id}`);
    expect(own.employee.name).toBe(joiner.name); expect(own.days[0]).toMatchObject({ summary: null, record: { status: 'Not Joined' } }); expect(own.days[29].record).toBeNull();
    const day = await get('hr', `/calendar/${TODAY}`); expect(day.summary).toMatchObject({ total: 248, inside: 176 }); expect(day.departments.length).toBeGreaterThan(5); await get('hr', '/calendar/2026-12-30', 404);
  });
  it('late, early and incomplete', async () => {
    const range = '?from=2026-12-20&to=2026-12-29'; const count = (test) => people.filter((e) => e.status === 'Active').flatMap((e) => Object.entries(g.records[e.id]).filter(([d, r]) => d >= '2026-12-20' && test(r))).length;
    const [late, early, bad] = await Promise.all(['/late', '/early', '/incomplete'].map((p) => get('hr', p + range)));
    expect([late.rows.length, early.rows.length, bad.rows.length]).toEqual([count((r) => r.l > 0), count((r) => r.e > 0), count((r) => r.s === 'Incomplete')]);
    const dates = late.rows.map((r) => r.date); expect(dates).toEqual([...dates].sort().reverse()); expect(late).toMatchObject({ from: '2026-12-20', to: TODAY });
    expect(bad.rows.every((r) => r.flags.length && (r.lastValid === null || ['IN', 'OUT'].includes(r.lastValid.direction)))).toBe(true); expect(bad.rows.some((r) => r.lastValid)).toBe(true);
    expect(await get('hr', '/late')).toMatchObject({ from: TODAY, to: TODAY }); expect(await get('hr', '/late?from=2026-12-29&to=2026-12-20')).toMatchObject({ from: '2026-12-20', to: TODAY }); expect(await get('hr', '/late?from=2026-12-20&to=2027-06-01')).toMatchObject({ to: TODAY });
  });
  it('one day', async () => {
    const d = await get('hr', `/day?employeeId=MRG-EMP-001&date=${TODAY}`);
    expect(d).toMatchObject({ employee: { id: 'MRG-EMP-001' }, review: null, rules: { breakMin: 60, breakMode: 'fixed', breakAfter: 5 }, now: { date: TODAY, minute: 940 }, record: { state: 'inside', netMinutes: 309.5 } });
    expect(d.timeline.at(-1)).toEqual({ kind: 'open', minutes: 119.7 }); expect(d.timeline.filter((t) => t.kind === 'punch')).toHaveLength(5);
    await get('hr', '/day?employeeId=MRG-EMP-001&date=2026-12-30', 404);
  });
  it('history of one person, also inactive', async () => {
    const h = await get('hr', '/employee/MRG-EMP-001'); expect(h.rows).toHaveLength(30); expect([h.rows[0].date, h.rows[29].date]).toEqual([TODAY, addDays(TODAY, -29)]); expect(h.today).toMatchObject({ date: TODAY, status: 'Present' }); expect(h.summary.employeeId).toBe('MRG-EMP-001');
    const gone = people.find((e) => e.status === 'Inactive').id; expect((await get('hr', `/employee/${gone}?days=59`)).summary.present).toBeGreaterThan(0);
    expect((await get('hr', `/employee/${people.find((e) => e.join === addDays(TODAY, -6)).id}`)).rows).toHaveLength(7);
  });
});

describe('validation', () => {
  it.each([['/daily?date=2026-02-30', 'date'], ['/daily?date=1&date=2', 'date'], ['/monthly?month=2026-13', 'month'], ['/calendar?month=x', 'month'], ['/calendar/today', 'date'], ['/late?from=yesterday', 'from'], ['/late?from=2026-01-01&to=2026-12-29', 'from'], [`/day?date=${TODAY}`, 'employeeId'], ['/day?employeeId=MRG-EMP-001', 'date'], ['/employee/MRG-EMP-001?days=93', 'days'], ['/employee/MRG-EMP-001?days=abc', 'days']])('refuses %s', async (path, field) => {
    const { error } = await get('hr', path, 400); expect(error.code).toBe('VALIDATION'); expect(error.fields[field]).toBeTruthy();
  });
  it('accepts exactly 92 days and empty filters', async () => { await get('hr', '/late?from=2026-09-29&to=2026-12-29'); await get('hr', '/late?from=&to=&department='); });
});

describe('POST /attendance/reviews', () => {
  const incomplete = (dept) => people.filter((e) => e.status === 'Active' && e.dept === dept).flatMap((e) => Object.entries(g.records[e.id]).filter(([, r]) => r.s === 'Incomplete').map(([date]) => ({ employeeId: e.id, date })));
  const [first, second] = incomplete('PRD');
  it('checks the form', async () => {
    const bad = async (patch, field) => expect((await post('hr', { ...first, remark: 'Checked at the gate', ...patch }, 400)).error.fields[field]).toBeTruthy();
    await bad({ remark: ' abc  ' }, 'remark'); await bad({ remark: undefined }, 'remark'); await bad({ reportedTime: '25:00' }, 'reportedTime'); await bad({ reportedTime: 610 }, 'reportedTime'); await bad({ date: 'x' }, 'date'); await bad({ employeeId: '' }, 'employeeId'); await bad({ remark: { $gt: '' } }, 'remark');
  });
  it('saves once, writes the audit log and shows everywhere', async () => {
    const punches = await PunchEvent.countDocuments();
    const r = await post('hr', { ...first, remark: '  Confirmed exit at 06:10 PM ', reportedTime: '18:10' }, 201);
    expect(r).toEqual({ ...first, remark: 'Confirmed exit at 06:10 PM', reportedTime: '18:10', reviewedBy: (await User.findById('U-002')).name, reviewedAt: fromFactory(TODAY, 940).toISOString() });
    expect(await AuditLog.findOne({ module: 'Attendance' }).lean()).toMatchObject({ action: 'Review', userId: 'U-002', description: expect.stringMatching(new RegExp(`^Attendance exception reviewed: ${first.employeeId} on \\d\\d \\w{3} 2026$`)) });
    expect((await post('hr', { ...first, remark: 'Once more please' }, 409)).error.code).toBe('ALREADY_REVIEWED');
    const row = (await get('hr', `/incomplete?from=${first.date}&to=${first.date}`)).rows.find((x) => x.employeeId === first.employeeId); expect(row).toMatchObject({ status: 'Incomplete', review: { remark: r.remark } });
    expect((await get('hr', `/day?employeeId=${first.employeeId}&date=${first.date}`)).review.reportedTime).toBe('18:10'); expect(await PunchEvent.countDocuments()).toBe(punches);
  });
  it('two people at once: one wins, one gets 409', async () => {
    const hr = await as('hr'); const admin = await as('admin'); const body = { ...second, remark: 'Checked at the gate' };
    const statuses = (await Promise.all([hr, admin, hr, admin].map((c) => c.post('/attendance/reviews').send(body)))).map((r) => r.status);
    expect(statuses.sort()).toEqual([201, 409, 409, 409]); expect(await AuditLog.countDocuments({ description: { $regex: second.employeeId } })).toBe(second.employeeId === first.employeeId ? 2 : 1);
  });
  it('refuses complete days, days without data and unknown people', async () => {
    const good = Object.entries(g.records[production]).find(([, r]) => r.s === 'Present')[0]; const body = { employeeId: production, remark: 'Checked at the gate' };
    for (const date of [good, '2026-12-30', '2026-01-05']) expect((await post('hr', { ...body, date }, 409)).error.code).toBe('NOT_INCOMPLETE');
    await post('hr', { ...body, employeeId: 'MRG-EMP-999', date: TODAY }, 404);
  });
  it('a department manager with the right may review only their own people', async () => {
    const role = await RolePermission.findById('Department Manager'); role.modules.set('attendance', 'edit'); await role.save();
    await post('manager', { ...incomplete('ACC')[0], remark: 'Checked at the gate' }, 404); await post('manager', { ...incomplete('PRD')[2], remark: 'Checked at the gate' }, 201);
    role.modules.set('attendance', 'view'); await role.save();
  });
});

describe('an empty register', () => {
  it('answers every page', async () => {
    await PunchEvent.collection.deleteMany({}); changed('attendance');
    expect((await get('hr', '/daily')).rows).toEqual([]); expect(await get('hr', '/monthly')).toMatchObject({ months: ['2026-12'], from: '2026-12-01' }); expect(await get('hr', '/calendar')).toMatchObject({ firstDate: null });
    expect((await get('hr', '/incomplete')).rows).toEqual([]); expect(await get('hr', '/employee/MRG-EMP-001')).toMatchObject({ today: null, rows: [] }); expect(await Employee.countDocuments()).toBe(252);
  });
});
