/** The ten attendance reports. Each builder returns { columns, rows, chart, note? }; figures come from attendance/service.js and are only counted here. */
import { ATTENDED, machineStatus } from '@mrg/shared';
import { getDayRecords, getEmployeeSummaries, getPunches, getReviews } from '../attendance/service.js';

const RIGHT = ['duration', 'number', 'percent', 'money'];
/** digits: decimals of a number column, otherwise shown as it is. */
const col = (key, label, type = 'text', digits) => ({ key, label, type, align: RIGHT.includes(type) ? 'right' : 'left', ...(digits != null ? { digits } : {}) });
const PERSON = [col('employeeId', 'Employee ID'), col('name', 'Name'), col('department', 'Department')];
const DAY = [col('date', 'Date', 'date'), ...PERSON];
const r1 = (x) => +x.toFixed(1);
const count = (list, f) => list.reduce((n, x) => n + (f(x) ? 1 : 0), 0);
const isLate = (r) => r.lateBy > 0 && r.status !== 'Incomplete';

/** ctx: { from, to, dates, workDates, rules, now, department, employeeId, areaId, people, employeeIds, machines, areas, departments, departmentName } */
const records = (ctx) => getDayRecords({ from: ctx.from, to: ctx.to, department: ctx.department, employeeIds: ctx.employeeIds });
const byDate = (list) => { const m = new Map(); for (const r of list) { if (!m.has(r.date)) m.set(r.date, []); m.get(r.date).push(r); } return m; };
/** Newest day first, people in ID order within a day. */
const newestFirst = (ctx, list) => { const on = byDate(list); return [...ctx.dates].reverse().flatMap((d) => on.get(d) || []); };
const person = (ctx, id) => { const e = ctx.people.get(id); return { employeeId: id, name: e.name, department: ctx.departmentName(e.department) }; };
const dayRow = (ctx, r) => ({ key: `${r.employeeId}|${r.date}`, date: r.date, ...person(ctx, r.employeeId) });

const dailyColumns = [...DAY, col('firstIn', 'First IN', 'time'), col('lastOut', 'Last OUT', 'time'), col('punches', 'Punches', 'number'), col('insideMinutes', 'Time Inside', 'duration'), col('netMinutes', 'Net Hours', 'duration'), col('status', 'Status', 'status')];
const dailyRow = (ctx, r) => ({ ...dayRow(ctx, r), firstIn: r.firstIn, lastOut: r.open ? 'Inside' : r.lastOut, punches: r.punches, insideMinutes: r.insideMinutes, netMinutes: r.netMinutes, status: r.status });

async function daily(ctx) {
  const list = await records(ctx); const on = byDate(list); const work = new Set(ctx.workDates);
  const perDay = (f) => ctx.workDates.map((d) => count(on.get(d) || [], f));
  return {
    columns: dailyColumns, rows: newestFirst(ctx, list).filter((r) => work.has(r.date) || r.punches).map((r) => dailyRow(ctx, r)),
    chart: { type: 'bar', stacked: true, horizontal: false, labels: ctx.workDates, sets: [
      { label: 'Present', tone: 'green', data: perDay((r) => ATTENDED.includes(r.status) && !isLate(r)) }, { label: 'Late', tone: 'orange', data: perDay(isLate) },
      { label: 'On Leave', tone: 'purple', data: perDay((r) => r.status === 'On Leave') }, { label: 'Absent', tone: 'red', data: perDay((r) => r.status === 'Absent') }] },
  };
}

async function employee(ctx) {
  const list = await records(ctx); const on = new Map(list.map((r) => [r.date, r]));
  return {
    columns: dailyColumns, rows: newestFirst(ctx, list).map((r) => dailyRow(ctx, r)),
    chart: { type: 'bar', stacked: false, horizontal: false, labels: ctx.dates, sets: [{ label: 'Net hours', tone: 'blue', data: ctx.dates.map((d) => +((on.get(d)?.netMinutes ?? 0) / 60).toFixed(2)) }] },
  };
}

/** One row per person, with the average per department as a chart. */
async function perEmployee(ctx, columns, values, { label, tone, of }) {
  const list = await getEmployeeSummaries({ from: ctx.from, to: ctx.to, department: ctx.department, employeeIds: ctx.employeeIds });
  const averages = ctx.departments.map((d) => { const own = list.filter((s) => ctx.people.get(s.employeeId).department === d._id); return [d.name, own.length ? own.reduce((n, s) => n + of(s), 0) / own.length : 0]; }).filter(([, v]) => v);
  return {
    columns: [...PERSON, ...columns], rows: list.map((s) => ({ key: s.employeeId, ...person(ctx, s.employeeId), ...values(s) })),
    chart: { type: 'bar', stacked: false, horizontal: true, labels: averages.map(([n]) => n), sets: [{ label, tone, data: averages.map(([, v]) => r1(v)) }] },
  };
}
const monthly = (ctx) => perEmployee(ctx,
  [col('workDays', 'Working Days', 'number'), col('present', 'Present', 'number'), col('absent', 'Absent', 'number'), col('leave', 'Leave', 'number'), col('late', 'Late', 'number'), col('early', 'Early Exit', 'number'), col('averageNet', 'Avg Hours', 'duration'), col('attendancePct', 'Attendance %', 'percent')],
  ({ workDays, present, absent, leave, late, early, averageNet, attendancePct }) => ({ workDays, present, absent, leave, late, early, averageNet, attendancePct }),
  { label: 'Avg attendance %', tone: 'green', of: (s) => s.attendancePct });
const hours = (ctx) => perEmployee(ctx,
  [col('daysCounted', 'Days Counted', 'number'), col('totalInside', 'Total Time Inside', 'duration'), col('totalNet', 'Total Net Hours', 'duration'), col('averageNet', 'Avg Net / Day', 'duration'), col('shortfall', 'Shortfall vs Full Day', 'duration')],
  ({ daysCounted, totalInside, totalNet, averageNet }) => ({ daysCounted, totalInside, totalNet, averageNet, shortfall: Math.max(0, daysCounted * ctx.rules.fullDay * 60 - totalNet) }),
  { label: 'Avg net hours/day', tone: 'purple', of: (s) => (s.averageNet || 0) / 60 });

async function dept(ctx) {
  const list = await records(ctx); const work = new Set(ctx.workDates); const days = ctx.workDates.length || 1;
  const rows = ctx.departments.filter((d) => !ctx.department || d._id === ctx.department).map((d) => {
    const own = list.filter((r) => ctx.people.get(r.employeeId).department === d._id); const counted = own.filter((r) => work.has(r.date)); const present = count(counted, (r) => ATTENDED.includes(r.status));
    return { key: d._id, name: d.name, employees: count(own, (r) => r.date === ctx.to), present: present / days, absent: count(counted, (r) => r.status === 'Absent') / days, leave: count(counted, (r) => r.status === 'On Leave') / days, late: count(counted, isLate), attendancePct: counted.length ? (present / counted.length) * 100 : 0 };
  });
  return {
    columns: [col('name', 'Department'), col('employees', 'Employees', 'number'), col('present', 'Avg Present/Day', 'number', 1), col('absent', 'Avg Absent/Day', 'number', 1), col('leave', 'Avg Leave/Day', 'number', 1), col('late', 'Late Arrivals', 'number'), col('attendancePct', 'Attendance %', 'percent')], rows,
    chart: { type: 'bar', stacked: false, horizontal: true, labels: rows.map((r) => r.name), sets: [{ label: 'Attendance %', tone: 'green', data: rows.map((r) => r1(r.attendancePct)) }] },
  };
}

/** Days that match a condition, with the number per day as a chart. */
async function matching(ctx, keep, columns, values, label, tone) {
  const list = newestFirst(ctx, (await records(ctx)).filter(keep)); const on = byDate(list);
  return { columns: [...DAY, ...columns], rows: list.map((r) => ({ ...dayRow(ctx, r), ...values(r) })), chart: { type: 'bar', stacked: false, horizontal: false, labels: ctx.dates, sets: [{ label, tone, data: ctx.dates.map((d) => on.get(d)?.length || 0) }] } };
}
const machineName = (ctx, id) => ctx.machines.find((m) => m._id === id)?.name || id;
const late = (ctx) => matching(ctx, (r) => r.lateBy > 0, [col('firstIn', 'Arrival', 'time'), col('lateBy', 'Late By', 'duration'), col('machine', 'Machine')], (r) => ({ firstIn: r.firstIn, lateBy: r.lateBy, machine: machineName(ctx, r.firstInMachineId) }), 'Late arrivals', 'orange');
const early = (ctx) => matching(ctx, (r) => r.earlyBy > 0, [col('lastOut', 'Exit', 'time'), col('earlyBy', 'Early By', 'duration'), col('netMinutes', 'Net Hours', 'duration')], (r) => ({ lastOut: r.lastOut, earlyBy: r.earlyBy, netMinutes: r.netMinutes }), 'Early exits', 'red');
async function inc(ctx) {
  const reviewed = new Set((await getReviews({ from: ctx.from, to: ctx.to, employeeIds: ctx.employeeIds })).map((r) => `${r.employeeId}|${r.date}`));
  return matching(ctx, (r) => r.status === 'Incomplete', [col('exception', 'Exception'), col('detail', 'Detail'), col('machine', 'Machine'), col('review', 'Review')],
    (r) => ({ exception: r.flags[0].type, detail: r.flags[0].message, machine: machineName(ctx, r.flags[0].machineId), review: reviewed.has(`${r.employeeId}|${r.date}`) ? 'Reviewed' : 'Pending' }), 'Exceptions', 'orange');
}

/** Always now, whatever the dates. Area = where the person last punched, not their home machine. */
async function occ(ctx) {
  const areaOf = new Map(ctx.machines.map((m) => [m._id, m.areaId])); const areaName = new Map(ctx.areas.map((a) => [a._id, a.name]));
  const list = (await getDayRecords({ from: ctx.now.date, to: ctx.now.date, department: ctx.department, employeeIds: ctx.employeeId ? [ctx.employeeId] : undefined }))
    .filter((r) => r.state === 'inside').map((r) => ({ r, area: areaOf.get(r.lastEvent?.machineId) })).filter((x) => !ctx.areaId || x.area === ctx.areaId);
  return {
    note: 'Live report — always shows the current moment; date range does not apply.',
    columns: [...PERSON, col('area', 'Last Punch Area'), col('since', 'Entry Time', 'time'), col('timeInside', 'Time Inside', 'duration')],
    rows: list.map(({ r, area }) => ({ key: r.employeeId, ...person(ctx, r.employeeId), area: areaName.get(area) || null, since: r.open.since, timeInside: ctx.now.minute - r.open.since })),
    chart: { type: 'bar', stacked: false, horizontal: true, labels: ctx.areas.map((a) => a.name), sets: [{ label: 'Inside now', tone: 'green', data: ctx.areas.map((a) => count(list, (x) => x.area === a._id)) }] },
  };
}

/** Area = where the machine stands. */
async function machine(ctx) {
  const machines = ctx.machines.filter((m) => !ctx.areaId || m.areaId === ctx.areaId); const areaName = new Map(ctx.areas.map((a) => [a._id, a.name]));
  const totals = new Map(machines.map((m) => [m._id, { punches: 0, people: new Set(), IN: 0, OUT: 0, PUNCH: 0, UNKNOWN: 0, duplicates: 0 }]));
  for (const p of await getPunches({ from: ctx.from, to: ctx.to, department: ctx.department, employeeIds: ctx.employeeId ? [ctx.employeeId] : undefined, machineIds: machines.map((m) => m._id), includeDuplicates: true })) {
    const t = totals.get(p.machineId);
    if (p.duplicate) { t.duplicates++; continue; }
    t.punches++; t[p.direction]++; if (p.employeeId) t.people.add(p.employeeId);
  }
  const rows = machines.map((m) => { const t = totals.get(m._id); return { key: m._id, machineId: m._id, name: m.name, area: areaName.get(m.areaId) || null, punches: t.punches, employees: t.people.size, in: t.IN, out: t.OUT, internal: t.PUNCH, duplicates: t.duplicates, status: machineStatus(m) }; });
  return {
    columns: [col('machineId', 'Machine ID'), col('name', 'Machine'), col('area', 'Area'), col('punches', 'Punches', 'number'), col('employees', 'Employees', 'number'), col('in', 'IN', 'number'), col('out', 'OUT', 'number'), col('internal', 'Internal', 'number'), col('duplicates', 'Duplicates Ignored', 'number'), col('status', 'Status', 'status')], rows,
    chart: { type: 'bar', stacked: true, horizontal: false, labels: rows.map((r) => r.name), sets: [{ label: 'IN', tone: 'green', data: rows.map((r) => r.in) }, { label: 'OUT', tone: 'red', data: rows.map((r) => r.out) }, { label: 'Internal', tone: 'grey', data: rows.map((r) => r.internal) }] },
  };
}

export const REPORTS = {
  daily: ['Daily Attendance Report', daily], monthly: ['Monthly Attendance Report', monthly], employee: ['Employee-wise Attendance Report', employee], dept: ['Department-wise Attendance Report', dept],
  late: ['Late Arrival Report', late], early: ['Early Exit Report', early], hours: ['Working Hours Report', hours], occ: ['Live Occupancy Report', occ], machine: ['Machine-wise Activity Report', machine], inc: ['Incomplete Punch Report', inc],
};
