import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_RULES } from '@mrg/shared';
import { anonymous, as, golden, useDatabase } from './helpers.js';
import { config } from '../src/core/config.js';
import { onChanged } from '../src/core/bus.js';
import { AttendanceRules, AuditLog, Employee, User } from '../src/models/index.js';

useDatabase();
const heard = vi.fn(); onChanged('attendance', heard);
const lastAudit = async () => (await AuditLog.findOne().sort('-_id').lean()).description;
const { staleMin: _stale, ...RULES } = DEFAULT_RULES;
afterEach(() => { config.demoMode = true; heard.mockClear(); });

describe('access', () => {
  const changes = [['put', '/settings/rules'], ['post', '/settings/rules/reset'], ['put', '/settings/weekly-off'], ['post', '/settings/holidays'], ['delete', '/settings/holidays/2026-12-25'], ['put', '/settings/alerts'], ['post', '/settings/demo/clock-reset'], ['post', '/settings/demo/reset']];
  it('only Super Admin and HR', async () => {
    for (const who of ['management', 'manager', 'viewer', 'payroll']) { const c = await as(who); for (const [m, url] of [['get', '/settings'], ...changes]) expect((await c[m](url).send({ confirm: 'RESET' })).status, `${who} ${url}`).toBe(403); }
    const preview = await as('admin', { preview: 'Management' }); for (const [m, url] of changes) expect((await preview[m](url).send({ confirm: 'RESET' })).status).toBe(403);
    for (const [m, url] of changes) expect((await anonymous()[m](`/api${url}`)).status).toBe(401);
    expect(await Employee.countDocuments()).toBe(252);
  });
});

describe('settings', () => {
  it('shows rules, late arrivals today and demo figures', async () => {
    const { body } = await (await as('hr')).get('/settings').expect(200); const g = golden('master');
    expect(body.rules).toEqual(g.rules); expect(body.lateToday).toBe(24);
    expect(body.demo).toEqual({ on: true, employees: 252, days: 59, punches: g.eventCount, auditEntries: await AuditLog.countDocuments() });
  });
  it.each([[{}, 420], [{ breakMode: 'outside' }, 480], [{ breakAfter: 8 }, 480], [{ breakMode: 'outside', breakMin: 90 }, 450]])('worked example with %j', async (change, net) => {
    const hr = await as('hr'); await hr.put('/settings/rules').send({ ...RULES, ...change }).expect(200); expect((await hr.get('/settings').expect(200)).body.exampleNet).toBe(net);
    await hr.post('/settings/rules/reset').expect(200);
  });
  it('saves rules and lists what changed', async () => {
    const hr = await as('hr'); const res = await hr.put('/settings/rules').send({ ...RULES, grace: 15, breakMode: 'outside', staleMin: 99, holidays: [] }).expect(200);
    expect(res.body).toMatchObject({ rules: { grace: 15, breakMode: 'outside', staleMin: 30, weeklyOff: [0] }, lateBefore: expect.any(Number), lateAfter: expect.any(Number) }); expect(res.body.rules.holidays).toHaveLength(6);
    expect(await lastAudit()).toBe('Attendance rules updated: grace 10 → 15, breakMode fixed → outside'); expect(heard).toHaveBeenCalled();
    await hr.put('/settings/rules').send(res.body.rules).expect(200); expect(await lastAudit()).toBe('Attendance rules updated: no changes');
  });
  it.each([
    [{ end: '09:00' }, 'end', 'End time must be after start time'], [{ start: '' }, 'start', 'End time must be after start time'], [{ grace: 121 }, 'grace', 'Enter 0–120 minutes'], [{ grace: null }, 'grace', 'Enter 0–120 minutes'],
    [{ breakMin: -1 }, 'breakMin', 'Enter 0–240 minutes'], [{ fullDay: 0.5, halfDay: 0 }, 'fullDay', 'Enter 1–16 hours'], [{ fullDay: 17 }, 'fullDay', 'Enter 1–16 hours'], [{ halfDay: 8 }, 'halfDay', 'Must be less than full-day hours'], [{ halfDay: -1 }, 'halfDay', 'Enter 0–12 hours'],
    [{ breakAfter: 13 }, 'breakAfter', 'Enter 0–12 hours'], [{ earlyGrace: 200 }, 'earlyGrace', 'Enter 0–120 minutes'], [{ lateFrom: 'never' }, 'lateFrom', 'Choose where late time starts'],
  ])('refuses %j', async (change, field, message) => {
    const saved = await AttendanceRules.findById('default').lean(); const res = await (await as('admin')).put('/settings/rules').send({ ...RULES, ...change }).expect(400);
    expect(res.body.error.fields).toEqual({ [field]: message }); expect(await AttendanceRules.findById('default').lean()).toEqual(saved);
  });
  it('restores defaults but keeps weekly off and holidays', async () => {
    const hr = await as('hr'); await hr.put('/settings/weekly-off').send({ days: [6, 0, 6] }).expect(200); expect(await lastAudit()).toBe('Weekly off updated: Sun, Sat');
    const { body } = await hr.post('/settings/rules/reset').expect(200); expect(body.rules).toMatchObject({ ...DEFAULT_RULES, weeklyOff: [0, 6] }); expect(body.rules.holidays).toHaveLength(6); expect(await lastAudit()).toBe('Attendance rules restored to defaults');
  });
  it('limits weekly off to three known days', async () => {
    const hr = await as('hr'); const put = (days) => hr.put('/settings/weekly-off').send({ days });
    expect((await put([0, 1, 2, 3]).expect(400)).body.error.message).toBe('Select at most 3 weekly off days'); await put([7]).expect(400); await put('0').expect(400);
    expect((await put([]).expect(200)).body.rules.weeklyOff).toEqual([]); expect(await lastAudit()).toBe('Weekly off updated: none'); await put([0]).expect(200);
  });
  it('adds and removes holidays, one per date', async () => {
    const hr = await as('hr'); const add = (date, name) => hr.post('/settings/holidays').send({ date, name }); heard.mockClear();
    expect((await add('2026-04-15', 'Vishu').expect(201)).body.rules.holidays).toContainEqual({ date: '2026-04-15', name: 'Vishu' }); expect(await lastAudit()).toBe('Holiday added: Vishu (15 Apr 2026)'); expect(heard).toHaveBeenCalled();
    expect((await add('2026-04-15', 'Again').expect(409)).body.error).toEqual({ code: 'DUPLICATE', message: 'A holiday already exists on that date' });
    const twice = await Promise.all([add('2026-05-01', 'May Day'), add('2026-05-01', 'May Day')]); expect(twice.map((r) => r.status).sort()).toEqual([201, 409]);
    expect((await add('', '').expect(400)).body.error.message).toBe('Enter both a date and a holiday name'); await add('2026-02-30', 'Never').expect(400);
    expect((await hr.delete('/settings/holidays/2026-04-15').expect(200)).body.rules.holidays.some((h) => h.date === '2026-04-15')).toBe(false); expect(await lastAudit()).toBe('Holiday removed: Vishu');
    await hr.delete('/settings/holidays/2026-04-15').expect(404);
  });
  it('saves the stale limit', async () => {
    const hr = await as('hr'); expect((await hr.put('/settings/alerts').send({ staleMin: 45 }).expect(200)).body.rules.staleMin).toBe(45); expect(await lastAudit()).toBe('Alert thresholds updated');
    for (const staleMin of [4, null, '30']) await hr.put('/settings/alerts').send({ staleMin }).expect(400);
  });
});

describe('demo data', () => {
  it('has no demo endpoints outside demo mode', async () => {
    config.demoMode = false; const admin = await as('admin');
    await admin.post('/settings/demo/clock-reset').expect(404); await admin.post('/settings/demo/reset').send({ confirm: 'RESET' }).expect(404);
    expect((await admin.get('/settings').expect(200)).body.demo.on).toBe(false); expect(await Employee.countDocuments()).toBe(252);
  });
  it('resets the clock', async () => { expect((await (await as('hr')).post('/settings/demo/clock-reset').expect(200)).body).toEqual({ clock: { date: '2026-12-29', minute: 940, demo: true } }); });
  it('replaces everything only when confirmed, and signs everyone out', async () => {
    await User.updateOne({ _id: 'U-003' }, { name: 'Somebody Else' }); const admin = await as('admin'); const viewer = await as('viewer');
    await admin.post('/settings/demo/reset').send({}).expect(400); expect((await User.findById('U-003').lean()).name).toBe('Somebody Else');
    const res = await admin.post('/settings/demo/reset').send({ confirm: 'RESET' }).expect(200); expect(res.body).toEqual({ ok: true }); expect(res.headers['set-cookie'][0]).toMatch(/mrg_session=;/);
    expect((await User.findById('U-003').lean()).name).not.toBe('Somebody Else'); await viewer.get('/bootstrap').expect(401); await admin.get('/bootstrap').expect(401); await (await as('admin')).get('/bootstrap').expect(200);
  });
});
