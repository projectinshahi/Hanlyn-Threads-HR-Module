/**
 * Stand-in used by features/attendance/service.js until part C is merged. Answers come from the prototype's own figures,
 * so it only knows the demo data seeded for 2026-12-29. Part C's service.js replaces it; then this file is deleted.
 */
import fs from 'node:fs';
import { ATTENDED, datesBetween } from '@mrg/shared';
import { AttendanceReview, Machine, PunchEvent } from '../../src/models/index.js';
import { clock } from '../../src/core/clock.js';
import { changed } from '../../src/core/bus.js';

const golden = (name) => JSON.parse(fs.readFileSync(new URL(`../fixtures/golden-${name}.json`, import.meta.url), 'utf8'));
const g = golden('attendance'); const m = golden('master');
const people = Object.fromEntries(m.employees.map((e) => [e.id, e])); const leave = Object.fromEntries(m.leaves.map(([e, d, t]) => [`${e}|${d}`, t]));

export const toRecord = (employeeId, date) => {
  const r = g.records[employeeId]?.[date]; if (!r) return null;
  return { employeeId, date, status: r.s, leaveType: r.s === 'On Leave' ? leave[`${employeeId}|${date}`] : null, punches: r.p, firstIn: r.i, firstInMachineId: r.im, lastOut: r.o, lastOutMachineId: r.om,
    insideMinutes: r.in, netMinutes: r.n, lateBy: r.l, earlyBy: r.e, provisional: !!r.pv, delayed: !!r.dl, state: r.st, open: r.op ? { since: r.op[0], machineId: r.op[1] } : null,
    lastEvent: r.le ? { minute: r.le[0], machineId: r.le[1], direction: { P: 'PUNCH', '?': 'UNKNOWN' }[r.le[2]] || r.le[2] } : null,
    flags: r.f.map(([type, message, minute, machineId]) => ({ type, message, minute, machineId })), pairs: r.pr.map(([a, b, am, bm]) => ({ in: a, out: b, minutes: b - a, inMachineId: am, outMachineId: bm })) };
};
export async function getDayRecords({ from, to, department, category, employeeIds, includeInactive = false }) {
  const list = m.employees.filter((e) => (includeInactive || e.status === 'Active') && (!department || e.dept === department) && (!category || e.cat === category) && (!employeeIds || employeeIds.includes(e.id)));
  return datesBetween(from, to).flatMap((d) => list.filter((e) => e.join <= d).map((e) => toRecord(e.id, d)).filter(Boolean));
}
export const getDayRecord = async (employeeId, date) => toRecord(employeeId, date);
const none = { total: 0, present: 0, late: 0, absent: 0, leave: 0, half: 0, incomplete: 0, early: 0, inside: 0, outside: 0, verify: 0, averageNet: null, attendancePct: 0 };
export async function getSummaries(q) {
  const recs = await getDayRecords(q);
  return datesBetween(q.from, q.to).filter((d) => g.summaries[d]).map((date) => {
    const s = { ...none, date, workDay: g.summaries[date].work }; const net = [];
    for (const r of recs) if (r.date === date) {
      s.total++; if (ATTENDED.includes(r.status)) s.present++; if (r.lateBy && r.status !== 'Incomplete') s.late++; if (r.status === 'Absent') s.absent++; if (r.status === 'On Leave') s.leave++;
      if (r.status === 'Half Day') s.half++; if (r.status === 'Incomplete') s.incomplete++; if (r.earlyBy) s.early++; s[r.state]++; if (r.netMinutes != null) net.push(r.netMinutes);
    }
    s.averageNet = net.length ? net.reduce((a, b) => a + b, 0) / net.length : null; s.attendancePct = s.total ? (s.present / s.total) * 100 : 0;
    return s;
  });
}
export async function getEmployeeSummaries({ from, to, ...q }) {
  const by = new Map();
  for (const r of await getDayRecords({ from, to, ...q })) by.set(r.employeeId, [...(by.get(r.employeeId) || []), r]);
  return [...by].map(([employeeId, recs]) => {
    const work = recs.filter((r) => g.summaries[r.date].work); const n = (f) => work.filter(f).length; const net = work.filter((r) => r.netMinutes != null && !r.provisional); const done = recs.filter((r) => !r.provisional);
    const s = { employeeId, workDays: work.length, present: n((r) => ATTENDED.includes(r.status)), absent: n((r) => r.status === 'Absent'), leave: n((r) => r.status === 'On Leave'), late: n((r) => r.lateBy && r.status !== 'Incomplete'), early: n((r) => r.earlyBy), half: n((r) => r.status === 'Half Day'), incomplete: n((r) => r.status === 'Incomplete') };
    return { ...s, daysCounted: net.length, averageNet: net.length ? net.reduce((a, r) => a + r.netMinutes, 0) / net.length : null, attendancePct: work.length ? ((s.present - s.half * 0.5) / work.length) * 100 : 0,
      totalInside: done.reduce((a, r) => a + (r.insideMinutes || 0), 0), totalNet: done.reduce((a, r) => a + (r.netMinutes || 0), 0) };
  });
}
export async function getPunches({ from, to, employeeIds, machineIds, department, includeDuplicates = false }) {
  const machines = new Map((await Machine.find().lean()).map((x) => [x._id, x])); const last = new Map(); const out = [];
  for (const p of await PunchEvent.find({ date: { $gte: from, $lte: to }, at: { $lte: clock.now().at }, ...(employeeIds && { employeeId: { $in: employeeIds } }), ...(machineIds && { machineId: { $in: machineIds } }) }).sort('at _id').lean()) {
    if (department && people[p.employeeId]?.dept !== department) continue;
    const k = `${p.employeeId}|${p.machineId}|${p.rawState}`; const duplicate = last.has(k) && p.at - last.get(k) <= 60_000; if (!duplicate) last.set(k, p.at);
    const mc = machines.get(p.machineId); const direction = mc.role !== 'Premises Gate' ? 'PUNCH' : mc.direction !== 'General Punch' ? mc.direction : p.rawState || 'UNKNOWN';
    if (includeDuplicates || !duplicate) out.push({ id: String(p._id), eventId: p.deviceEventId, machineId: p.machineId, employeeId: p.employeeId, date: p.date, minute: p.minute, at: p.at, rawState: p.rawState, direction, duplicate });
  }
  return out;
}
export async function getInsideSeries({ date, minutes, department, category }) {
  const inside = minutes.map(() => new Set());
  for (const p of await getPunches({ from: date, to: date, department })) if ((!category || people[p.employeeId]?.cat === category) && people[p.employeeId]?.status === 'Active') minutes.forEach((m, i) => { if (p.minute <= m && p.direction === 'IN') inside[i].add(p.employeeId); if (p.minute <= m && p.direction === 'OUT') inside[i].delete(p.employeeId); });
  return inside.map((s) => s.size);
}
export const getReviews = async ({ from, to, employeeIds }) => (await AttendanceReview.find({ date: { $gte: from, $lte: to }, ...(employeeIds && { employeeId: { $in: employeeIds } }) }).lean()).map(({ employeeId, date, remark, reportedTime, reviewedBy, reviewedAt }) => ({ employeeId, date, remark, reportedTime, reviewedBy, reviewedAt }));
export async function createReviews({ items, remark, reportedTime = null, user }) {
  let n = 0;
  for (const { employeeId, date } of items) {
    if (toRecord(employeeId, date)?.status !== 'Incomplete' || (await AttendanceReview.exists({ employeeId, date }))) continue;
    await AttendanceReview.create({ employeeId, date, remark, reportedTime, reviewedBy: user.name, reviewedById: user._id, reviewedAt: clock.now().at }); n++;
  }
  if (n) changed('attendance');
  return n;
}
export { people };
