/**
 * Loads data and runs the engine. This is what other parts import. Signatures: CONTRACTS.md, "Attendance engine".
 * Nothing here checks permission or scope: callers pass the department they are allowed to see.
 */
import { addDays, datesBetween } from '@mrg/shared';
import { AttendanceReview, Employee, Leave, Machine, PunchEvent } from '../../models/index.js';
import { changed, onChanged } from '../../core/bus.js';
import { clock } from '../../core/clock.js';
import { getRules } from '../../core/settings.js';
import { calcDay, eventDirection, isInsideAt, isWorkDay, markDuplicates, summarise, summariseEmployee } from './engine.js';

/* ---- cache ---- */
const MAX_DAYS = 400;
/**
 * days: date -> promise of Map(employeeId -> DayRecord), for everybody. Today's key also holds the minute.
 * A change replaces the whole object. A load that is still running keeps writing to the old one, so it can never bring stale data back.
 */
const emptyCache = () => ({ base: null, days: new Map(), todayKey: null });
let cache = emptyCache();
onChanged('attendance', () => { cache = emptyCache(); });

const byId = (a, b) => a._id.localeCompare(b._id, 'en', { numeric: true });
/** The first date with data: the first punch, or the days off just before it, when nobody was expected to punch. */
function firstDateWithData(firstPunch, rules) {
  let date = firstPunch;
  for (let i = 0; date && i < 7 && !isWorkDay(addDays(date, -1), rules); i++) date = addDays(date, -1);
  return date;
}
async function loadBase() {
  const [employees, machines, rules, first] = await Promise.all([Employee.find().lean(), Machine.find().lean(), getRules(), PunchEvent.findOne().sort('date').select('date').lean()]);
  employees.sort(byId);
  return { employees, people: new Map(employees.map((e) => [e._id, e])), machines: new Map(machines.map((m) => [m._id, m])), rules, firstDate: firstDateWithData(first?.date || null, rules) };
}
function baseOf(c) {
  c.base ??= loadBase().catch((e) => { c.base = null; throw e; });
  return c.base;
}

/** Oldest first; the order of arrival decides between punches of the same minute. */
const inOrder = (punches) => punches.sort((a, b) => (a.date === b.date ? a.minute - b.minute || (String(a._id) < String(b._id) ? -1 : 1) : a.date < b.date ? -1 : 1));

async function calculate(base, dates, now) {
  const [punches, leaves] = await Promise.all([
    PunchEvent.find({ date: { $in: dates }, employeeId: { $ne: null } }).select('machineId deviceEventId employeeId date minute rawState').lean(),
    Leave.find({ date: { $in: dates } }).lean()]);
  const key = (employeeId, date) => `${employeeId}|${date}`;
  const punchesOf = Map.groupBy(inOrder(punches), (p) => key(p.employeeId, p.date));
  const leaveOf = new Map(leaves.map((l) => [key(l.employeeId, l.date), l.type]));
  return new Map(dates.map((date) => [date, new Map(base.employees.map((employee) => {
    const k = key(employee._id, date);
    return [employee._id, calcDay({ employee, date, punches: punchesOf.get(k) || [], machines: base.machines, rules: base.rules, leaveType: leaveOf.get(k) || null, now })];
  }))]));
}

/** Records of everybody for each date, in the order asked. Days not in the cache are loaded together. */
async function daysOf(c, dates, now) {
  const base = await baseOf(c);
  const keyOf = (date) => (date === now.date ? `${date}@${Math.floor(now.minute)}` : date);
  const missing = dates.filter((d) => !c.days.has(keyOf(d)));
  if (missing.length) {
    const load = calculate(base, missing, now);
    for (const d of missing) c.days.set(keyOf(d), load.then((days) => days.get(d)));
    load.catch(() => missing.forEach((d) => c.days.delete(keyOf(d))));
    if (missing.includes(now.date)) { if (c.todayKey !== keyOf(now.date)) c.days.delete(c.todayKey); c.todayKey = keyOf(now.date); }
  }
  const result = Promise.all(dates.map((d) => c.days.get(keyOf(d))));
  for (const k of c.days.keys()) { if (c.days.size <= MAX_DAYS) break; c.days.delete(k); }
  return result;
}

/* ---- reading ---- */
/** Dates between from and to that have data; never after today. */
function datesWithData(base, from, to, now) {
  if (!base.firstDate) return [];
  const a = from > base.firstDate ? from : base.firstDate; const b = to < now.date ? to : now.date;
  return a <= b ? datesBetween(a, b) : [];
}
function choose(base, { department, category, employeeIds, includeInactive = false }) {
  const ids = employeeIds && new Set(employeeIds);
  return base.employees.filter((e) => (includeInactive || e.status === 'Active') && (!department || e.department === department) && (!category || e.category === category) && (!ids || ids.has(e._id)));
}
/** [{ date, records }] for the chosen people who had joined by then. The records belong to the cache: copy before handing them out. */
async function load({ from, to, ...who }) {
  const c = cache; const now = clock.now(); const base = await baseOf(c);
  const dates = datesWithData(base, from, to, now); const days = await daysOf(c, dates, now); const people = choose(base, who);
  return { base, people, now, days: dates.map((date, i) => ({ date, records: people.filter((e) => e.joinDate <= date).map((e) => days[i].get(e._id)) })) };
}

/** People, machines, rules and the first date with data, as the current figures use them. */
export const getAttendanceBase = () => baseOf(cache);

export async function getDayRecords(query) {
  return (await load(query)).days.flatMap((d) => d.records.map((r) => ({ ...r })));
}
export async function getDayRecord(employeeId, date) {
  const c = cache; const now = clock.now(); const base = await baseOf(c);
  if (!base.people.has(employeeId) || !datesWithData(base, date, date, now).length) return null;
  const [day] = await daysOf(c, [date], now);
  return { ...day.get(employeeId) };
}
export async function getSummaries(query) {
  const { base, days } = await load({ ...query, includeInactive: false });
  return days.map((d) => summarise(d.records, d.date, base.rules));
}
export async function getEmployeeSummaries(query) {
  const { base, people, now, days } = await load({ ...query, includeInactive: false });
  const until = query.to < now.date ? query.to : now.date;
  const recordsOf = Map.groupBy(days.flatMap((d) => d.records), (r) => r.employeeId);
  return people.filter((e) => e.joinDate <= until).map((e) => ({ ...summariseEmployee(recordsOf.get(e._id) || [], base.rules), employeeId: e._id }));
}
export async function getInsideSeries({ date, minutes, department, category }) {
  const base = await getAttendanceBase(); const now = clock.now();
  const ids = choose(base, { department, category }).filter((e) => e.joinDate <= date).map((e) => e._id);
  const punches = inOrder(await PunchEvent.find({ date, employeeId: { $in: ids }, at: { $lte: now.at } }).select('machineId employeeId date minute rawState').lean());
  const people = [...Map.groupBy(punches, (p) => p.employeeId).values()];
  return minutes.map((minute) => people.filter((own) => isInsideAt(own, base.machines, minute)).length);
}
export async function getPunches({ from, to, employeeIds, machineIds, department, includeDuplicates = false }) {
  const base = await getAttendanceBase();
  const punches = await PunchEvent.find({ date: { $gte: from, $lte: to }, at: { $lte: clock.now().at }, ...(employeeIds && { employeeId: { $in: employeeIds } }), ...(machineIds && { machineId: { $in: machineIds } }) }).lean();
  return markDuplicates(inOrder(punches))
    .filter((p) => (includeDuplicates || !p.duplicate) && (!department || base.people.get(p.employeeId)?.department === department))
    .map((p) => ({ id: String(p._id), eventId: p.deviceEventId, machineId: p.machineId, employeeId: p.employeeId, date: p.date, minute: p.minute, at: p.at, rawState: p.rawState, direction: eventDirection(p, base.machines.get(p.machineId)), duplicate: p.duplicate }));
}

/* ---- reviews ---- */
const toReview = ({ employeeId, date, remark, reportedTime, reviewedBy, reviewedAt }) => ({ employeeId, date, remark, reportedTime, reviewedBy, reviewedAt });
export async function getReviews({ from, to, employeeIds }) {
  return (await AttendanceReview.find({ date: { $gte: from, $lte: to }, ...(employeeIds && { employeeId: { $in: employeeIds } }) }).sort('date employeeId').lean()).map(toReview);
}
export async function createReviews({ items, remark, reportedTime = null, user }) {
  if (!items.length) return 0;
  const dates = items.map((i) => i.date).sort();
  const records = await getDayRecords({ from: dates[0], to: dates.at(-1), employeeIds: items.map((i) => i.employeeId), includeInactive: true });
  const incomplete = new Set(records.filter((r) => r.status === 'Incomplete').map((r) => `${r.employeeId}|${r.date}`));
  let created = 0;
  for (const { employeeId, date } of items) {
    if (!incomplete.has(`${employeeId}|${date}`)) continue;
    try {
      await AttendanceReview.create({ employeeId, date, remark, reportedTime, reviewedBy: user.name, reviewedById: user._id, reviewedAt: clock.now().at });
      created++;
    } catch (e) { if (e.code !== 11000) throw e; } // already reviewed, perhaps by someone else at the same moment
  }
  if (created) changed('attendance');
  return created;
}
