/** Hand-written cases for each engine rule. The answer key is checked in attendance.golden.test.js. */
import { describe, expect, it } from 'vitest';
import { DEFAULT_RULES } from '@mrg/shared';
import { breakDeduction, buildTimeline, calcDay, eventDirection, holidayOn, isInsideAt, isWorkDay, markDuplicates, summarise, summariseEmployee } from '../src/features/attendance/engine.js';

const DAY = '2026-12-28'; const TODAY = '2026-12-29'; // Monday, Tuesday
const rules = (extra) => ({ ...DEFAULT_RULES, weeklyOff: [0], holidays: [{ date: '2026-12-25', name: 'Christmas' }], ...extra });
const gate = { role: 'Premises Gate', direction: 'General Punch', status: 'Online', enabled: true, backlog: false };
const machines = new Map(Object.entries({
  G: { ...gate, name: 'Main Entrance' }, IN: { ...gate, name: 'Staff Entrance', direction: 'IN' }, OUT: { ...gate, name: 'Exit', direction: 'OUT' },
  X: { ...gate, name: 'Office', role: 'Internal' }, SLOW: { ...gate, name: 'Warehouse', status: 'Sync Error' }, BACK: { ...gate, name: 'Back Gate', backlog: true }, OFF: { ...gate, name: 'Old Gate', enabled: false },
}));
const employee = { _id: 'MRG-EMP-001', joinDate: '2020-01-01' };
/** 'IN 540' at the main entrance, 'IN 540 X' at machine X, '? 540' without a key. */
const punch = (text, i = 0, date = DAY) => { const [key, minute, machineId = 'G'] = text.split(' '); return { employeeId: 'MRG-EMP-001', date, minute: +minute, machineId, rawState: key === '?' ? null : key, deviceEventId: `E${i}` }; };
const day = (list, { date = DAY, now = { date: TODAY, minute: 940 }, rules: r, ...rest } = {}) => calcDay({ employee, date, punches: list.map((t, i) => punch(t, i, date)), machines, rules: rules(r), leaveType: null, now, ...rest });
const today = (list, minute = 940, extra) => day(list, { date: TODAY, now: { date: TODAY, minute }, ...extra });
const types = (r) => r.flags.map((f) => f.type);

describe('direction and duplicates', () => {
  it('reads the direction from the machine first, then the key', () => {
    expect(['G', 'IN', 'OUT', 'X'].map((m) => eventDirection({ rawState: 'OUT' }, machines.get(m)))).toEqual(['OUT', 'IN', 'OUT', 'PUNCH']);
    expect(eventDirection({ rawState: null }, machines.get('G'))).toBe('UNKNOWN');
    expect(eventDirection({ rawState: 'IN' }, undefined)).toBe('PUNCH');
  });
  it('ignores a repeat within 60 seconds of the last one kept', () => {
    const marks = (list) => markDuplicates(list.map(punch)).map((p) => p.duplicate);
    expect(marks(['IN 540', 'IN 540.3', 'IN 541', 'IN 541.1'])).toEqual([false, true, true, false]);
    expect(marks(['IN 540.1', 'IN 541.1'])).toEqual([false, true]); // exactly 60 s, despite 541.1 − 540.1 = 1.0000000000000002
    expect(marks(['IN 540', 'OUT 540.5', 'IN 540.6 IN'])).toEqual([false, false, false]); // other key, other machine
  });
  it('sorts, keeps the input unchanged and separates people, unknown device users and days', () => {
    const list = [punch('IN 541'), punch('IN 540.5')]; const copy = structuredClone(list);
    expect(markDuplicates(list).map((p) => [p.minute, p.duplicate])).toEqual([[540.5, false], [541, true]]); expect(list).toEqual(copy);
    const nobody = (deviceUserId) => ({ ...punch('IN 540'), employeeId: null, deviceUserId });
    expect(markDuplicates([nobody('9001'), nobody('9002'), { ...punch('IN 540'), date: TODAY }, { ...punch('IN 540'), employeeId: 'B' }]).some((p) => p.duplicate)).toBe(false);
  });
  it('does not turn a duplicate into a double IN', () => {
    expect(day(['IN 540', 'IN 540.3', 'OUT 1090'])).toMatchObject({ status: 'Present', punches: 2, flags: [], insideMinutes: 550 });
  });
});

describe('pairs and exceptions', () => {
  it('adds up the stays of a complete day', () => {
    expect(day(['IN 535', 'OUT 780', 'IN 825', 'X 830 X', 'OUT 1085'])).toMatchObject({
      status: 'Present', punches: 5, firstIn: 535, lastOut: 1085, insideMinutes: 505, netMinutes: 445, lateBy: 0, earlyBy: 0, state: 'outside', open: null, provisional: false, flags: [],
      pairs: [{ in: 535, out: 780, minutes: 245, inMachineId: 'G', outMachineId: 'G' }, { in: 825, out: 1085, minutes: 260 }], lastEvent: { minute: 1085, direction: 'OUT' },
    });
  });
  it('missing OUT at the end of a past day', () => {
    expect(day(['IN 535'])).toMatchObject({ status: 'Incomplete', insideMinutes: null, netMinutes: null, open: null, state: 'outside', flags: [{ type: 'Missing OUT', message: 'No OUT punch after IN at 08:55 AM', minute: 535, machineId: 'G' }] });
  });
  it('double IN: the later IN starts the stay', () => {
    const r = day(['IN 535', 'IN 610', 'OUT 1085']);
    expect(r).toMatchObject({ status: 'Incomplete', netMinutes: null, firstIn: 535, flags: [{ type: 'Missing OUT', message: 'Second IN at 10:10 AM without an OUT after 08:55 AM', minute: 610 }] });
    expect(r.pairs).toMatchObject([{ in: 610, out: 1085 }]);
  });
  it('missing IN: an OUT while outside', () => {
    expect(day(['OUT 1085'])).toMatchObject({ status: 'Incomplete', firstIn: null, lastOut: null, lateBy: 0, flags: [{ type: 'Missing IN', message: 'OUT at 06:05 PM without a matching IN' }] });
    expect(types(day(['IN 535', 'OUT 780', 'OUT 1085']))).toEqual(['Missing IN']);
  });
  it('ambiguous punch: never guessed', () => {
    const r = day(['IN 535', '? 780', 'OUT 1085']);
    expect(r).toMatchObject({ status: 'Incomplete', insideMinutes: null, flags: [{ type: 'Ambiguous punch', message: 'Punch at Main Entrance without IN/OUT state', minute: 780 }] });
    expect(types(day(['IN 535', '? 1085']))).toEqual(['Ambiguous punch', 'Missing OUT']);
  });
  it('only internal punches', () => {
    expect(day(['X 600 X', 'X 700 X'])).toMatchObject({ status: 'Incomplete', punches: 2, firstIn: null, flags: [{ type: 'No gate punch', minute: 600, machineId: 'X' }], lastEvent: { direction: 'PUNCH' } });
  });
  it('a 02:14 AM punch counts on its own day', () => {
    expect(day(['IN 134', 'IN 535', 'OUT 1085'])).toMatchObject({ status: 'Incomplete', firstIn: 134, lateBy: 0, flags: [{ type: 'Missing OUT', minute: 535 }] });
  });
  it('an incomplete day still says how late the arrival was, but never early', () => {
    expect(day(['IN 560', 'OUT 700', 'OUT 800'])).toMatchObject({ status: 'Incomplete', lateBy: 20, earlyBy: 0 });
  });
});

describe('days without punches', () => {
  const status = (date, extra) => { const r = day([], { date, ...extra }); return [r.status, r.leaveType]; };
  it('leave, then weekly off, then holiday, then absent', () => {
    expect(status('2026-12-28')).toEqual(['Absent', null]); expect(status('2026-12-27')).toEqual(['Weekly Off', null]); expect(status('2026-12-25')).toEqual(['Holiday', null]);
    expect(status('2026-12-27', { leaveType: 'Paid Leave' })).toEqual(['On Leave', 'Paid Leave']);
    expect(status('2026-12-25', { rules: { weeklyOff: [5] } })).toEqual(['Weekly Off', null]);
  });
  it('before joining, even with a punch', () => {
    const newcomer = { _id: 'N', joinDate: '2026-12-29' };
    expect(day(['IN 540'], { employee: newcomer })).toMatchObject({ employeeId: 'N', status: 'Not Joined', punches: 0 });
    expect(day([], { date: TODAY, employee: newcomer }).status).toBe('Absent');
  });
  it('attending on leave or on a day off counts as attended', () => {
    expect(day(['IN 535', 'OUT 1085'], { leaveType: 'Paid Leave' })).toMatchObject({ status: 'Present', leaveType: null });
    expect(day(['IN 535', 'OUT 1085'], { date: '2026-12-27' }).status).toBe('Present');
  });
  it('knows working days and holidays', () => {
    expect([DAY, '2026-12-27', '2026-12-25'].map((d) => isWorkDay(d, rules()))).toEqual([true, false, false]);
    expect(holidayOn('2026-12-25', rules()).name).toBe('Christmas'); expect(holidayOn(DAY, rules())).toBeNull();
  });
});

describe('late, early, breaks and half days', () => {
  const at = (minute, r) => { const x = day([`IN ${minute}`, 'OUT 1085'], { rules: r }); return [x.status, x.lateBy]; };
  it('late only after the grace period, counted from the chosen point', () => {
    expect(at(550)).toEqual(['Present', 0]); expect(at(550.1)).toEqual(['Late', 10.1]); expect(at(560, { lateFrom: 'grace' })).toEqual(['Late', 10]); expect(at(550.1, { lateFrom: 'grace' })).toEqual(['Late', 0.1]);
  });
  it('early only on a complete day, before the end minus the tolerance', () => {
    const early = (out, r) => day(['IN 535', `OUT ${out}`], { rules: r }).earlyBy;
    expect([early(1080), early(1079.9), early(1060), early(1060, { earlyGrace: 20 }), early(1059, { earlyGrace: 20 })]).toEqual([0, 0.1, 20, 0, 21]);
  });
  it('break rules', () => {
    expect([breakDeduction(300, 0, rules()), breakDeduction(300.1, 0, rules()), breakDeduction(400, 45, rules())]).toEqual([0, 60, 60]);
    const outside = rules({ breakMode: 'outside' }); expect([0, 45, 60, 90].map((o) => breakDeduction(400, o, outside))).toEqual([60, 15, 0, 0]); expect(breakDeduction(300, 0, outside)).toBe(0);
  });
  it('breakMode "outside" credits time already spent outside, also while still inside', () => {
    expect(day(['IN 540', 'OUT 780', 'IN 820', 'OUT 1080'], { rules: { breakMode: 'outside' } })).toMatchObject({ insideMinutes: 500, netMinutes: 480 });
    expect(today(['IN 540', 'OUT 780', 'IN 820'], 940, { rules: { breakMode: 'outside' } })).toMatchObject({ insideMinutes: 360, netMinutes: 340, provisional: true });
  });
  it('half day below the limit, exactly at the limit is a full day', () => {
    expect(day(['IN 540.1', 'OUT 780.1']).status).toBe('Present'); // 780.1 − 540.1 is 240 minutes, not 239.99999999999997
    expect(day(['IN 540.1', 'OUT 780'])).toMatchObject({ status: 'Half Day', netMinutes: 239.9 });
    expect(day(['IN 560', 'OUT 700'])).toMatchObject({ status: 'Half Day', lateBy: 20 });
  });
  it('keeps one-decimal minutes free of rounding noise', () => {
    const r = day(['IN 532.1', 'OUT 781.9', 'IN 820.3', 'OUT 1080.4']);
    expect([r.pairs[0].minutes, r.pairs[1].minutes, r.insideMinutes, r.netMinutes]).toEqual([249.8, 260.1, 509.9, 449.9]);
  });
});

describe('today', () => {
  it('still inside: figures so far', () => {
    expect(today(['IN 540'])).toMatchObject({ status: 'Present', state: 'inside', provisional: true, open: { since: 540, machineId: 'G' }, insideMinutes: 400, netMinutes: 340, lastOut: null, earlyBy: 0 });
    expect(today(['IN 540'], 560)).toMatchObject({ status: 'Present', netMinutes: 20 }); // a short stay so far is not a half day
  });
  it('stepped out, not here yet, exception', () => {
    expect(today(['IN 540', 'OUT 800'])).toMatchObject({ state: 'outside', provisional: false, earlyBy: 280 });
    expect(today([])).toMatchObject({ state: 'outside', status: 'Absent', lastEvent: null });
    expect(today(['IN 540', 'IN 600'])).toMatchObject({ state: 'verify', status: 'Incomplete', open: { since: 600 }, provisional: false, insideMinutes: null });
  });
  it('ignores punches later than now', () => {
    expect(today(['IN 540', 'OUT 1085'])).toMatchObject({ punches: 1, state: 'inside', lastOut: null });
    expect(today(['IN 540'], 539).status).toBe('Absent');
    expect(day(['IN 540'], { date: '2026-12-30' })).toMatchObject({ punches: 0, status: 'Absent' });
  });
  it('delayed: a received punch today at a gate that is not Online', () => {
    expect(['SLOW', 'BACK', 'OFF', 'G'].map((m) => today([`IN 540 ${m}`]).delayed)).toEqual([true, true, true, false]);
    expect(day(['IN 540 SLOW', 'OUT 1085 SLOW']).delayed).toBe(false);
  });
});

describe('timeline and inside count', () => {
  const timeline = (list, options = {}) => { const date = options.date || DAY; const now = options.now || { date: TODAY, minute: 940 }; const punches = list.map((t, i) => punch(t, i, date)); return buildTimeline({ record: day(list, { date, now }), punches, machines, now }); };
  const short = (items) => items.map((i) => (i.kind === 'punch' ? `${i.direction}${i.duplicate ? '*' : ''}` : i.minutes != null ? `${i.kind} ${i.minutes}` : i.from ? `${i.from}>${i.to}` : i.kind));
  it('puts durations between valid pairs', () => {
    expect(short(timeline(['IN 540', 'IN 540.3', 'X 600 X', 'OUT 780', 'IN 820', 'OUT 1085']))).toEqual(['IN', 'IN*', 'PUNCH', 'inside 240', 'OUT', 'outside 40', 'IN', 'inside 265', 'OUT']);
    expect(timeline(['IN 540', 'OUT 780'])[0]).toEqual({ kind: 'punch', minute: 540, machineId: 'G', eventId: 'E0', direction: 'IN', duplicate: false });
  });
  it('marks unpaired punches, open stays and missing OUTs', () => {
    expect(short(timeline(['IN 540', 'IN 600', '? 700']))).toEqual(['IN', 'IN>IN', 'IN', 'UNKNOWN', 'noOut']);
    expect(short(timeline(['IN 540', 'OUT 1085'], { date: TODAY }))).toEqual(['IN', 'open 400']);
    expect(timeline([])).toEqual([]);
  });
  it('follows the last IN or OUT up to a minute', () => {
    const list = ['IN 540', 'X 600 X', 'OUT 780', '? 790', 'IN 820'].map(punch);
    expect([539, 540, 700, 780, 800, 820].map((m) => isInsideAt(list, machines, m))).toEqual([false, true, true, false, false, true]);
  });
});

describe('summaries', () => {
  it('an empty population gives zeros and no average', () => {
    expect(summarise([], DAY, rules())).toEqual({ date: DAY, workDay: true, total: 0, present: 0, late: 0, absent: 0, leave: 0, half: 0, incomplete: 0, early: 0, inside: 0, outside: 0, verify: 0, averageNet: null, attendancePct: 0 });
    expect(summariseEmployee([], rules())).toMatchObject({ workDays: 0, daysCounted: 0, averageNet: null, attendancePct: 0, totalInside: 0, totalNet: 0 });
  });
  it('counts one day', () => {
    const records = [day(['IN 535', 'OUT 1085']), day(['IN 560', 'OUT 700']), day(['IN 560']), day([]), day([], { leaveType: 'Paid Leave' })];
    expect(summarise(records, DAY, rules())).toMatchObject({ total: 5, present: 3, late: 1, half: 1, incomplete: 1, absent: 1, leave: 1, early: 1, outside: 5, averageNet: (490 + 140) / 2, attendancePct: 60 });
  });
  it('counts one person: averages from working days, totals from every finished day', () => {
    const records = [day(['IN 535', 'OUT 1085'], { date: '2026-12-27' }), day(['IN 560', 'OUT 700']), today(['IN 540']), day([], { date: '2026-12-26' })];
    expect(summariseEmployee(records, rules())).toEqual({ employeeId: 'MRG-EMP-001', workDays: 3, present: 2, absent: 1, leave: 0, late: 1, early: 1, half: 1, incomplete: 0, daysCounted: 1, averageNet: 140, attendancePct: 50, totalInside: 690, totalNet: 630 });
  });
});
