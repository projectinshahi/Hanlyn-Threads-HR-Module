/** Part F. Mounted at /api/dashboard. Endpoints: see CONTRACTS.md */
import { Router } from 'express';
import { addDays } from '@mrg/shared';
import { clock } from '../../core/clock.js';
import { departmentFilter, requires, scopeOf } from '../../core/auth.js';
import { badRequest } from '../../core/errors.js';
import { getRules } from '../../core/settings.js';
import { parse, z, zFilter } from '../../core/validate.js';
import { Department } from '../../models/index.js';
import { getDayRecords, getInsideSeries, getPunches, getSummaries } from '../attendance/service.js';
import { deviceState, employeeRef, employeesById, presenceToday } from '../live/presence.js';
import { clampDate, registerStart, resolveRange, workDaysUpTo, zOptionalDate } from '../reports/range.js';

export const router = Router();

const noData = (date) => ({ date, workDay: false, total: 0, present: 0, late: 0, absent: 0, leave: 0, half: 0, incomplete: 0, early: 0, inside: 0, outside: 0, verify: 0, averageNet: null, attendancePct: 0 });
/** from, from + step, ... up to now */
const every = (from, step, now) => { const out = []; for (let t = from; t <= now; t += step) out.push(t); return out; };
const summaryOf = async (date, filter) => (await getSummaries({ from: date, to: date, ...filter }))[0] || noData(date);

router.get('/', requires('dashboard'), async (req, res) => {
  const q = parse(z.object({ date: zOptionalDate, department: zFilter, category: zFilter }), req.query);
  const now = clock.now(); const today = now.date; const filter = { department: departmentFilter(req, q.department), category: q.category }; const scope = scopeOf(req) || undefined;
  const [rules, first, people, devices, departments] = await Promise.all([getRules(), registerStart(today), employeesById(), deviceState(), Department.find({ active: true, ...(scope ? { _id: scope } : {}) }).sort('order name').lean()]);
  const date = clampDate(q.date || today, first, today);
  const week = workDaysUpTo(date, 7, first, rules); const [previousDate = null] = workDaysUpTo(addDays(date, -1), 1, first, rules); const [beforeToday] = workDaysUpTo(addDays(today, -1), 1, first, rules);

  const [summaries, live, insideSeries, before, rows, punches, ...byDepartment] = await Promise.all([
    getSummaries({ from: [previousDate, week[0], date].filter(Boolean).sort()[0], to: date, ...filter }), summaryOf(today, filter),
    getInsideSeries({ date: today, minutes: [...every(540, 60, now.minute), now.minute], ...filter }),
    beforeToday ? getInsideSeries({ date: beforeToday, minutes: [now.minute], ...filter }) : [null],
    presenceToday(today, people, filter), getPunches({ from: today, to: today, department: scope }), // the punch list and machines show everything in scope, whatever the filters
    ...departments.map((d) => summaryOf(date, { department: d._id, category: q.category })),
  ]);
  const on = new Map(summaries.map((s) => [s.date, s]));
  const known = punches.filter((p) => people.has(p.employeeId));
  res.json({
    date, previousDate, now: { date: today, minute: now.minute }, summary: on.get(date) || noData(date), previous: on.get(previousDate) || null, live, previousInside: before[0],
    history: week.map((d) => on.get(d)).filter(Boolean), insideSeries,
    departments: departments.map((d, i) => ({ code: d._id, name: d.name, present: byDepartment[i].present, total: byDepartment[i].total, attendancePct: byDepartment[i].attendancePct })).sort((a, b) => b.attendancePct - a.attendancePct),
    machines: devices.machines.map(({ lastSyncedAt, ...m }) => { const own = punches.filter((p) => p.machineId === m.id); return { ...m, employeesToday: new Set(own.map((p) => p.employeeId).filter(Boolean)).size, punchesToday: own.length }; }),
    recent: known.reverse().sort((a, b) => b.minute - a.minute).slice(0, 10).map((p) => ({ ...p, employee: employeeRef(people.get(p.employeeId)) })),
    people: rows, lastReceivedAt: devices.lastReceivedAt, notSynced: devices.notSynced,
  });
});

router.get('/trend', requires('dashboard'), async (req, res) => {
  const q = parse(z.object({ range: z.enum(['today', '7', '30', 'custom'], 'Choose today, 7, 30 or custom').default('7'), from: zOptionalDate, to: zOptionalDate, department: zFilter, category: zFilter }), req.query);
  const now = clock.now(); const today = now.date; const filter = { department: departmentFilter(req, q.department), category: q.category };
  if (q.range === 'today') {
    const minutes = every(480, 30, now.minute);
    const [live, inside, records] = await Promise.all([summaryOf(today, filter), getInsideSeries({ date: today, minutes, ...filter }), getDayRecords({ from: today, to: today, ...filter })]);
    return res.json({ kind: 'today', points: minutes.map((minute, i) => ({ minute, inside: inside[i], arrived: records.filter((r) => r.firstIn != null && r.firstIn <= minute).length })), live });
  }
  if (q.range === 'custom' && !(q.from && q.to)) throw badRequest('Choose both dates', { [q.from ? 'to' : 'from']: 'Choose both dates' });
  const [from, to] = q.range === 'custom' ? [q.from, q.to] : [addDays(today, 1 - Number(q.range)), today];
  const range = resolveRange(from, to, await registerStart(today), today);
  res.json({ kind: 'days', days: (await getSummaries({ ...range, ...filter })).filter((s) => s.workDay) });
});
