/** The answer key: every employee, every day and every daily summary the prototype calculates. */
import { describe, expect, it } from 'vitest';
import { datesBetween } from '@mrg/shared';
import { golden, TODAY, useDatabase } from './helpers.js';
import { getDayRecord, getDayRecords, getEmployeeSummaries, getInsideSeries, getSummaries } from '../src/features/attendance/service.js';
import { changed } from '../src/core/bus.js';

useDatabase({ seed: 'core' });
const g = golden('attendance'); const master = golden('master');
const FROM = master.from; const dates = datesBetween(FROM, TODAY);
const round = (v) => (typeof v === 'number' ? Math.round(v * 1000) / 1000 : v); // the prototype keeps floating point noise
const direction = { P: 'PUNCH', '?': 'UNKNOWN' };
/** Golden record in the shape of a DayRecord. */
const expected = (employeeId, date, r) => ({
  employeeId, date, status: r.s, punches: r.p, firstIn: round(r.i), firstInMachineId: r.im, lastOut: round(r.o), lastOutMachineId: r.om, insideMinutes: round(r.in), netMinutes: round(r.n), lateBy: round(r.l), earlyBy: round(r.e),
  provisional: !!r.pv, state: r.st, open: r.op && { since: round(r.op[0]), machineId: r.op[1] }, lastEvent: r.le && { minute: round(r.le[0]), machineId: r.le[1], direction: direction[r.le[2]] || r.le[2] },
  flags: r.f.map(([type, message, minute, machineId]) => ({ type, message, minute: round(minute), machineId })), pairs: r.pr.map(([a, b, am, bm]) => ({ in: round(a), out: round(b), minutes: round(b - a), inMachineId: am, outMachineId: bm })),
});

describe('answer key', () => {
  it('every record of every employee', async () => {
    const leave = new Map(master.leaves.map(([e, d, t]) => [`${e}|${d}`, t])); let checked = 0; const delayed = [];
    const mine = new Map((await getDayRecords({ from: FROM, to: TODAY, includeInactive: true })).map((r) => [`${r.employeeId}|${r.date}`, r]));
    for (const [employeeId, days] of Object.entries(g.records)) {
      for (const [date, r] of Object.entries(days)) {
        const record = mine.get(`${employeeId}|${date}`) || await getDayRecord(employeeId, date);
        const { delayed: late, leaveType, ...rest } = record;
        expect(rest, `${employeeId} ${date}`).toEqual(expected(employeeId, date, r));
        expect(leaveType).toBe(r.s === 'On Leave' ? leave.get(`${employeeId}|${date}`) : null);
        if (late !== !!r.dl) delayed.push([late, !!r.dl]);
        checked++;
      }
    }
    expect(checked).toBe(252 * 59);
    expect(delayed.every(([ours, theirs]) => !ours && theirs)).toBe(true); // rule 9: only punches still on the device may differ
    console.log(`golden records matched: ${checked}; "delayed" differs for ${delayed.length}`);
  });
  it('every daily summary', async () => {
    const mine = await getSummaries({ from: FROM, to: TODAY });
    expect(mine.map((s) => s.date)).toEqual(dates);
    for (const { averageNet, attendancePct, ...s } of mine) {
      const { netSum, netN, avgNet, pct, work, ...theirs } = g.summaries[s.date];
      expect(s).toEqual({ date: s.date, workDay: work, ...theirs });
      expect(attendancePct).toBeCloseTo(pct, 9);
      if (avgNet === null) expect(averageNet).toBeNull(); else expect(averageNet).toBeCloseTo(avgNet, 4);
    }
  });
  it('people inside now', async () => {
    const [now, before] = await getInsideSeries({ date: TODAY, minutes: [940, 300] });
    expect(Math.abs(now - g.summaries[TODAY].inside)).toBeLessThanOrEqual(g.summaries[TODAY].verify); expect(before).toBe(0);
  });
  it('a full month for everyone in under one second, without the cache', async () => {
    const time = async (fn) => { changed('attendance'); const t = performance.now(); await fn(); return performance.now() - t; };
    const range = { from: '2026-12-01', to: '2026-12-31' };
    const records = await time(() => getDayRecords(range)); const month = await time(() => getEmployeeSummaries(range));
    console.log(`full month, 248 people: records ${records.toFixed(0)} ms, employee summaries ${month.toFixed(0)} ms`);
    expect(records).toBeLessThan(1000); expect(month).toBeLessThan(1000);
  });
});
