import { describe, expect, it } from 'vitest';
import { ATTENDED, addDays } from '@mrg/shared';
import { as, golden, TODAY, useDatabase } from './helpers.js';
import { User } from '../src/models/index.js';

useDatabase();
const g = golden('attendance'); const { employees, events, machines } = golden('master');
const get = async (who, url, opts) => (await (await as(who, opts)).get(url)).body;
const people = (dept, cat) => employees.filter((e) => e.status === 'Active' && (!dept || e.dept === dept) && (!cat || e.cat === cat));
const on = (date, list) => list.filter((e) => e.join <= date).map((e) => g.records[e.id][date]);
const totals = (date, dept, cat) => { const r = on(date, people(dept, cat)); const n = (f) => r.filter(f).length; return { date, total: r.length, present: n((x) => ATTENDED.includes(x.s)), absent: n((x) => x.s === 'Absent'), leave: n((x) => x.s === 'On Leave'), incomplete: n((x) => x.s === 'Incomplete'), inside: n((x) => x.st === 'inside'), outside: n((x) => x.st === 'outside'), verify: n((x) => x.st === 'verify') }; };
const fromKey = (s) => ({ total: s.total, present: s.present, late: s.late, absent: s.absent, leave: s.leave, half: s.half, incomplete: s.incomplete, early: s.early, inside: s.inside, outside: s.outside, verify: s.verify });

describe('GET /dashboard', () => {
  it('matches the answer key for today', async () => {
    const d = await get('hr', '/dashboard');
    expect(d).toMatchObject({ date: TODAY, previousDate: '2026-12-28', now: { date: TODAY, minute: 940 }, summary: fromKey(g.summaries[TODAY]), previous: fromKey(g.summaries['2026-12-28']) });
    expect(d.summary.averageNet).toBeCloseTo(g.summaries[TODAY].avgNet, 6); expect(d.live).toEqual(d.summary);
    expect(d.history.map((s) => s.date)).toEqual(['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-26', '2026-12-28', TODAY]); // no Sunday, no Christmas
    for (const s of d.history) expect(s).toMatchObject(fromKey(g.summaries[s.date]));
    expect(d.insideSeries).toHaveLength(8); expect(d.previousInside).toBeGreaterThan(150);
    expect(d.people).toHaveLength(g.summaries[TODAY].total); expect(d.people.filter((p) => p.state === 'verify').every((p) => p.issue)).toBe(true);
    expect(d.notSynced.map((m) => m.id)).toEqual(['MRG-004']); expect(JSON.stringify(d)).not.toMatch(/serial|apiDeviceId/);
  });
  it('counts departments, machines and the latest punches', async () => {
    const d = await get('hr', '/dashboard');
    expect(d.departments).toHaveLength(8); expect(d.departments.map((x) => x.attendancePct)).toEqual(d.departments.map((x) => x.attendancePct).sort((a, b) => b - a));
    for (const x of d.departments) { const t = totals(TODAY, x.code); expect([x.present, x.total]).toEqual([t.present, t.total]); }
    const held = Object.fromEntries(machines.map((m) => [m.id, m.syncedUntil % 1440]));
    const received = events.filter(([, , m, date, minute, , dup]) => date === TODAY && !dup && minute <= Math.min(940, held[m]));
    for (const m of d.machines) { const own = received.filter((e) => e[2] === m.id); expect([m.id, m.punchesToday, m.employeesToday]).toEqual([m.id, own.length, new Set(own.map((e) => e[1])).size]); }
    expect(d.recent.map((p) => p.minute)).toEqual(received.map((e) => e[4]).sort((a, b) => b - a).slice(0, 10)); expect(d.recent[0].employee.name).toBeTruthy();
  });
  it('keeps presence live on a past date and follows the filters', async () => {
    const d = await get('hr', '/dashboard?date=2026-12-10&department=QC&category=Worker');
    expect(d.summary).toMatchObject(totals('2026-12-10', 'QC', 'Worker')); expect(d.live).toMatchObject(totals(TODAY, 'QC', 'Worker')); expect(d.previousDate).toBe('2026-12-09');
    expect(d.people.every((p) => p.employee.department === 'QC' && p.employee.category === 'Worker')).toBe(true); expect(d.departments).toHaveLength(8);
    expect((await get('hr', '/dashboard?date=2027-03-01')).date).toBe(TODAY);
    const start = await get('hr', '/dashboard?date=2020-01-01'); expect([start.previous, start.previousDate, start.history.length]).toEqual([null, null, 1]);
  });
  it('limits a Department Manager everywhere, whatever is asked', async () => {
    for (const d of [await get('manager', '/dashboard?department=ACC'), await get('admin', '/dashboard', { preview: 'Department Manager' })]) {
      expect(d.summary).toMatchObject(totals(TODAY, 'PRD')); expect(d.departments.map((x) => x.code)).toEqual(['PRD']);
      expect([...d.people, ...d.recent].every((p) => p.employee.department === 'PRD')).toBe(true);
    }
    const all = await get('hr', '/dashboard'); const own = await get('manager', '/dashboard'); const punches = (x) => x.machines.reduce((n, m) => n + m.punchesToday, 0);
    expect(punches(own)).toBeGreaterThan(0); expect(punches(own)).toBeLessThan(punches(all));
    await User.updateOne({ _id: 'U-004' }, { department: null });
    const none = await get('manager', '/dashboard'); expect([none.summary.total, none.people, none.departments, none.recent, punches(none)]).toEqual([0, [], [], [], 0]);
    await User.updateOne({ _id: 'U-004' }, { department: 'PRD' });
  });
});

describe('GET /dashboard/trend', () => {
  it('gives working days only', async () => {
    const week = await get('hr', '/dashboard/trend?range=7'); expect(week.days.map((s) => s.date)).toEqual(['2026-12-23', '2026-12-24', '2026-12-26', '2026-12-28', TODAY]);
    const month = await get('hr', '/dashboard/trend?range=30'); expect(month.days[0].date).toBe('2026-11-30'); for (const s of month.days) expect(s).toMatchObject(fromKey(g.summaries[s.date]));
    const custom = await get('manager', `/dashboard/trend?range=custom&from=2026-12-05&to=2026-12-01&department=HR`); expect(custom.days.map((s) => s.date)).toEqual([1, 2, 3, 4, 5].map((n) => `2026-12-0${n}`));
    for (const s of custom.days) expect(s).toMatchObject(totals(s.date, 'PRD'));
  });
  it('gives half-hour points for today', async () => {
    const t = await get('hr', '/dashboard/trend?range=today'); expect(t.kind).toBe('today'); expect(t.points.map((p) => p.minute)).toEqual(Array.from({ length: 16 }, (_, i) => 480 + i * 30));
    const arrived = (m) => on(TODAY, people()).filter((r) => r.i != null && r.i <= m).length;
    for (const p of t.points) expect(p.arrived).toBe(arrived(p.minute)); expect(t.live).toMatchObject(fromKey(g.summaries[TODAY]));
  });
  it('checks its input', async () => {
    const hr = await as('hr');
    for (const q of ['range=99', 'range=custom', 'range=custom&from=2026-12-01', `range=custom&from=${addDays(TODAY, -92)}&to=${TODAY}`, 'range=custom&from=2026-02-31&to=2026-12-01']) expect((await hr.get(`/dashboard/trend?${q}`)).status, q).toBe(400);
    expect((await hr.get(`/dashboard/trend?range=custom&from=${addDays(TODAY, -91)}&to=${TODAY}`)).status).toBe(200);
    expect((await hr.get('/dashboard?date=yesterday')).body.error.fields).toHaveProperty('date');
  });
});

it('refuses roles without the dashboard', async () => {
  const { RolePermission } = await import('../src/models/index.js'); const viewer = await as('viewer');
  expect((await viewer.get('/dashboard')).status).toBe(200);
  await RolePermission.updateOne({ _id: 'Read-only User' }, { 'modules.dashboard': 'none' });
  expect([(await viewer.get('/dashboard')).status, (await viewer.get('/dashboard/trend')).status]).toEqual([403, 403]);
});
