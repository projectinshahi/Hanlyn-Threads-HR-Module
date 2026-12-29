/** Loading, caching, filters and reviews. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { addDays, fromFactory } from '@mrg/shared';
import { TODAY, useDatabase } from './helpers.js';
import * as service from '../src/features/attendance/service.js';
import { AttendanceReview, AttendanceRules, Employee, Leave, Machine, PunchEvent } from '../src/models/index.js';
import { changed } from '../src/core/bus.js';
import { clock } from '../src/core/clock.js';

useDatabase({ seed: 'core' });
const { getDayRecord, getDayRecords, getEmployeeSummaries, getInsideSeries, getPunches, getReviews, getSummaries, createReviews } = service;
const YESTERDAY = addDays(TODAY, -1); const user = { _id: 'U-002', name: 'Test HR' };
let n = 0;
const punch = (employeeId, date, minute, rawState, machineId = 'MRG-001') => PunchEvent.create({ machineId, deviceEventId: `T${++n}`, deviceUserId: '1', employeeId, at: fromFactory(date, minute), date, minute, rawState, receivedAt: new Date() });
const person = async (id, extra) => { await Employee.create({ _id: id, name: `Person ${id}`, email: `${id}@test.local`, phone: '9', department: 'PRD', designation: 'Helper', category: 'Worker', joinDate: '2020-01-01', deviceUserId: id.slice(-3) + String(++n).padStart(4, '0'), ...extra }); changed('attendance'); return id; };
afterEach(() => { vi.restoreAllMocks(); clock.freeze(TODAY); changed('attendance'); });

describe('filters', () => {
  it('orders by date, then employee, and applies every filter', async () => {
    const rows = await getDayRecords({ from: YESTERDAY, to: TODAY, department: 'PRD', category: 'Worker' });
    const keys = rows.map((r) => `${r.date} ${r.employeeId}`); expect(keys).toEqual([...keys].sort()); expect(new Set(rows.map((r) => r.date)).size).toBe(2);
    const ids = new Set(await Employee.find({ department: 'PRD', category: 'Worker', status: 'Active' }).distinct('_id')); expect(rows.every((r) => ids.has(r.employeeId))).toBe(true); expect(rows).toHaveLength(ids.size * 2);
    expect((await getDayRecords({ from: TODAY, to: TODAY, employeeIds: ['MRG-EMP-002', 'MRG-EMP-001'] })).map((r) => r.employeeId)).toEqual(['MRG-EMP-001', 'MRG-EMP-002']);
    expect(await getDayRecords({ from: TODAY, to: TODAY, employeeIds: [] })).toEqual([]);
  });
  it('leaves out inactive people unless asked', async () => {
    expect(await getDayRecords({ from: TODAY, to: TODAY })).toHaveLength(248); expect(await getDayRecords({ from: TODAY, to: TODAY, includeInactive: true })).toHaveLength(252);
  });
  it('leaves out days before joining, before the register and after today', async () => {
    const joiner = await Employee.findOne({ joinDate: addDays(TODAY, -6) }).lean();
    const rows = await getDayRecords({ from: '2000-01-01', to: '2999-01-01', employeeIds: [joiner._id] });
    expect([rows[0].date, rows.at(-1).date, rows.length]).toEqual([joiner.joinDate, TODAY, 7]);
    expect((await getDayRecord(joiner._id, addDays(TODAY, -7))).status).toBe('Not Joined');
    expect(await getDayRecord(joiner._id, addDays(TODAY, 1))).toBeNull(); expect(await getDayRecord(joiner._id, '2026-10-31')).toBeNull(); expect(await getDayRecord('MRG-EMP-999', TODAY)).toBeNull();
    const [s] = await getEmployeeSummaries({ from: '2026-12-01', to: TODAY, employeeIds: [joiner._id] }); expect(s.workDays).toBe(5); // seven days with a Sunday and Christmas
    expect(await getEmployeeSummaries({ from: '2026-12-01', to: addDays(TODAY, -7), employeeIds: [joiner._id] })).toEqual([]);
    expect((await getSummaries({ from: addDays(TODAY, -7), to: TODAY })).map((x) => x.total)).toEqual([247, 248, 248, 248, 248, 248, 248, 248]);
  });
  it('answers empty populations and empty ranges', async () => {
    const [s] = await getSummaries({ from: TODAY, to: TODAY, department: '__none__' }); expect(s).toMatchObject({ total: 0, attendancePct: 0, averageNet: null });
    expect(await getEmployeeSummaries({ from: TODAY, to: TODAY, department: '__none__' })).toEqual([]); expect(await getInsideSeries({ date: TODAY, minutes: [600], department: '__none__' })).toEqual([0]);
    expect(await getSummaries({ from: TODAY, to: YESTERDAY })).toEqual([]); expect(await getPunches({ from: TODAY, to: TODAY, department: '__none__' })).toEqual([]);
  });
});

describe('cache', () => {
  it('answers the second time without the database', async () => {
    await getDayRecords({ from: YESTERDAY, to: TODAY }); const find = vi.spyOn(PunchEvent, 'find');
    await getDayRecords({ from: YESTERDAY, to: TODAY }); await getSummaries({ from: YESTERDAY, to: TODAY }); expect(find).not.toHaveBeenCalled();
    await Promise.all([addDays(TODAY, -5), addDays(TODAY, -5)].map((d) => getDayRecord('MRG-EMP-001', d))); expect(find).toHaveBeenCalledTimes(1); // shared while loading
  });
  it('cannot be damaged by a caller', async () => {
    const [r] = await getDayRecords({ from: TODAY, to: TODAY }); r.status = 'Broken'; expect((await getDayRecord(r.employeeId, TODAY)).status).not.toBe('Broken');
  });
  it('late punches refresh a cached day', async () => {
    const id = await person('MRG-EMP-901'); await punch(id, YESTERDAY, 535, 'IN'); changed('attendance');
    expect((await getDayRecord(id, YESTERDAY)).status).toBe('Incomplete');
    await punch(id, YESTERDAY, 1085, 'OUT'); expect((await getDayRecord(id, YESTERDAY)).status).toBe('Incomplete');
    changed('attendance'); expect(await getDayRecord(id, YESTERDAY)).toMatchObject({ status: 'Present', netMinutes: 490 });
  });
  it('a load that started before a change does not bring old data back', async () => {
    const id = await person('MRG-EMP-902'); await punch(id, YESTERDAY, 535, 'IN'); changed('attendance'); await service.getAttendanceBase();
    let release; let hasRead; const held = new Promise((r) => { release = r; }); const read = new Promise((r) => { hasRead = r; }); const real = PunchEvent.find.bind(PunchEvent);
    vi.spyOn(PunchEvent, 'find').mockImplementationOnce((q) => ({ select: () => ({ lean: async () => { const old = await real(q).lean(); hasRead(); await held; return old; } }) }));
    const early = getDayRecord(id, YESTERDAY); await read; // it has the old punches in hand
    await punch(id, YESTERDAY, 1085, 'OUT'); changed('attendance');
    expect((await getDayRecord(id, YESTERDAY)).status).toBe('Present');
    release(); expect((await early).status).toBe('Incomplete');
    expect((await getDayRecord(id, YESTERDAY)).status).toBe('Present');
  });
  it('tries again after a failed load', async () => {
    vi.spyOn(Leave, 'find').mockImplementationOnce(() => { throw new Error('connection lost'); });
    await expect(getDayRecord('MRG-EMP-001', YESTERDAY)).rejects.toThrow('connection lost'); expect(await getDayRecord('MRG-EMP-001', YESTERDAY)).toBeTruthy();
    vi.spyOn(Machine, 'find').mockImplementationOnce(() => { throw new Error('connection lost'); }); changed('attendance');
    await expect(getSummaries({ from: TODAY, to: TODAY })).rejects.toThrow('connection lost'); expect(await getSummaries({ from: TODAY, to: TODAY })).toHaveLength(1);
  });
  it('today moves on each minute and closes at midnight', async () => {
    const id = await person('MRG-EMP-903'); await punch(id, TODAY, 540, 'IN'); await punch(id, TODAY, 942, 'OUT'); changed('attendance');
    expect(await getDayRecord(id, TODAY)).toMatchObject({ insideMinutes: 400, state: 'inside' });
    clock.freeze(TODAY, 941); expect(await getDayRecord(id, TODAY)).toMatchObject({ insideMinutes: 401 });
    clock.freeze(TODAY, 942.5); expect(await getDayRecord(id, TODAY)).toMatchObject({ state: 'outside', insideMinutes: 402, provisional: false }); // held back until its time
    const open = await person('MRG-EMP-904'); await punch(open, TODAY, 540, 'IN'); changed('attendance'); expect((await getDayRecord(open, TODAY)).status).toBe('Present');
    clock.freeze(addDays(TODAY, 1), 5); expect(await getDayRecord(open, TODAY)).toMatchObject({ status: 'Incomplete', open: null, flags: [{ type: 'Missing OUT' }] });
  });
  it('new rules change results at once', async () => {
    const late = async () => (await getSummaries({ from: TODAY, to: TODAY }))[0].late; const before = await late();
    const save = async (patch) => { await AttendanceRules.updateOne({ _id: 'default' }, patch); changed('attendance'); };
    await save({ grace: 0 }); expect(await late()).toBeGreaterThan(before); await save({ grace: 120 }); expect(await late()).toBe(0);
    await save({ grace: 10, weeklyOff: [0, 2] }); expect((await getSummaries({ from: TODAY, to: TODAY }))[0]).toMatchObject({ workDay: false, absent: 0 });
    await save({ weeklyOff: [0] }); expect(await late()).toBe(before);
  });
  it('a reconnected gate marks people as delayed', async () => {
    const id = await person('MRG-EMP-905'); await punch(id, TODAY, 540, 'IN'); changed('attendance'); expect((await getDayRecord(id, TODAY)).delayed).toBe(false);
    await Machine.updateOne({ _id: 'MRG-001' }, { backlog: true }); changed('attendance'); expect((await getDayRecord(id, TODAY)).delayed).toBe(true);
    await Machine.updateOne({ _id: 'MRG-001' }, { backlog: false });
  });
});

describe('punches and people inside', () => {
  it('lists punches oldest first, duplicates and unknown device users only when they belong', async () => {
    const id = await person('MRG-EMP-906', { department: 'HR' }); await punch(id, TODAY, 540, 'IN'); await punch(id, TODAY, 540.3, 'IN'); await punch(id, TODAY, 1000, 'OUT'); await punch(null, TODAY, 541, 'IN'); changed('attendance');
    const mine = (o) => getPunches({ from: TODAY, to: TODAY, employeeIds: [id], ...o });
    expect(await mine()).toMatchObject([{ employeeId: id, date: TODAY, minute: 540, direction: 'IN', duplicate: false, eventId: expect.any(String), id: expect.any(String) }]); // 1000 is later than now
    expect((await mine({ includeDuplicates: true })).map((p) => p.duplicate)).toEqual([false, true]); expect(await mine({ machineIds: ['MRG-002'] })).toEqual([]);
    const all = await getPunches({ from: YESTERDAY, to: TODAY }); expect(all.some((p) => p.employeeId === null)).toBe(true); expect(all.every((p, i) => !i || all[i - 1].at <= p.at)).toBe(true);
    expect((await getPunches({ from: TODAY, to: TODAY, department: 'HR' })).some((p) => p.employeeId === null)).toBe(false);
  });
  it('counts people inside at each minute', async () => {
    const id = await person('MRG-EMP-907', { department: 'ZZZ' }); await punch(id, TODAY, 540, 'IN'); await punch(id, TODAY, 780, 'OUT'); await punch(id, TODAY, 820, 'IN'); changed('attendance');
    expect(await getInsideSeries({ date: TODAY, minutes: [500, 600, 800, 900], department: 'ZZZ' })).toEqual([0, 1, 0, 1]); expect(await getInsideSeries({ date: TODAY, minutes: [600], department: 'ZZZ', category: 'Staff' })).toEqual([0]);
  });
});

describe('reviews', () => {
  it('only incomplete days, only once, without touching punches', async () => {
    const days = await getDayRecords({ from: '2026-11-01', to: TODAY }); const bad = days.filter((r) => r.status === 'Incomplete').slice(0, 3); const good = days.find((r) => r.status === 'Present');
    const before = await PunchEvent.find().sort('_id').lean(); const items = [...bad, good, { employeeId: 'MRG-EMP-999', date: TODAY }].map(({ employeeId, date }) => ({ employeeId, date }));
    expect(await createReviews({ items, remark: 'Checked with supervisor', user })).toBe(3); expect(await createReviews({ items, remark: 'Second look', user })).toBe(0); expect(await createReviews({ items: [], remark: 'Checked', user })).toBe(0);
    const saved = await getReviews({ from: '2026-11-01', to: TODAY }); expect(saved).toHaveLength(3);
    expect(saved[0]).toEqual({ employeeId: expect.any(String), date: expect.any(String), remark: 'Checked with supervisor', reportedTime: null, reviewedBy: 'Test HR', reviewedAt: clock.now().at });
    expect(await getReviews({ from: '2026-11-01', to: TODAY, employeeIds: [] })).toEqual([]);
    expect(await PunchEvent.find().sort('_id').lean()).toEqual(before); expect((await getDayRecord(bad[0].employeeId, bad[0].date)).status).toBe('Incomplete');
  });
  it('two people at once create one review', async () => {
    const id = await person('MRG-EMP-908'); await punch(id, YESTERDAY, 535, 'IN'); changed('attendance'); const items = [{ employeeId: id, date: YESTERDAY }];
    const results = await Promise.all(Array.from({ length: 6 }, (_, i) => createReviews({ items, remark: `Review ${i}`, user })));
    expect(results.reduce((a, b) => a + b)).toBe(1); expect(await AttendanceReview.countDocuments({ employeeId: id })).toBe(1);
  });
});
