/** Part C. Mounted at /api/attendance. Endpoints: see CONTRACTS.md. Nothing here can change or delete a punch. */
import { Router } from 'express';
import { addDays, diffDays, fmtDate, monthDates, monthEnd, monthOf, monthStart, addMonths } from '@mrg/shared';
import { Department, PunchEvent } from '../../models/index.js';
import { audit } from '../../core/audit.js';
import { assertInScope, departmentFilter, requires, requiresAny, scopeOf } from '../../core/auth.js';
import { clock } from '../../core/clock.js';
import { badRequest, conflict, notFound } from '../../core/errors.js';
import { parse, z, zDate, zFilter, zMonth } from '../../core/validate.js';
import { buildTimeline, holidayOn, isWorkDay, summariseEmployee } from './engine.js';
import { createReviews, getAttendanceBase, getDayRecord, getDayRecords, getEmployeeSummaries, getPunches, getReviews, getSummaries } from './service.js';

const MAX_RANGE_DAYS = 92;
export const router = Router();
const view = requires('attendance');

const employeeRef = (e) => ({ id: e._id, name: e.name, department: e.department, designation: e.designation, category: e.category });
/** '' and missing both mean "not given". */
const optional = (schema) => z.preprocess((v) => v || undefined, schema.optional());
const earlier = (a, b) => (a < b ? a : b);

/** DayRecord[] -> DayRow[] */
async function toRows(records) {
  if (!records.length) return [];
  const { people } = await getAttendanceBase(); const dates = records.map((r) => r.date).sort();
  const reviews = new Map((await getReviews({ from: dates[0], to: dates.at(-1) })).map((r) => [`${r.employeeId}|${r.date}`, r]));
  return records.map((r) => ({ ...r, employee: employeeRef(people.get(r.employeeId)), review: reviews.get(`${r.employeeId}|${r.date}`) || null }));
}
const newestFirst = (records) => [...records].sort((a, b) => (a.date === b.date ? 0 : a.date < b.date ? 1 : -1)); // stays in employee order within a day

/** Reads ?from&to&department. Missing dates mean today, swapped dates are put in order, dates after today become today. */
function readRange(req) {
  const today = clock.now().date;
  const q = parse(z.object({ from: optional(zDate), to: optional(zDate), department: zFilter }), req.query);
  const asked = [q.from || q.to || today, q.to || q.from || today].map((d) => earlier(d, today)).sort();
  if (diffDays(asked[1], asked[0]) + 1 > MAX_RANGE_DAYS) throw badRequest(`Choose at most ${MAX_RANGE_DAYS} days`, { from: `Choose at most ${MAX_RANGE_DAYS} days` });
  return { from: asked[0], to: asked[1], department: departmentFilter(req, q.department) };
}
const readMonth = (value) => parse(z.object({ month: optional(zMonth) }), { month: value }).month || monthOf(clock.now().date);
/** Months with data, newest first; always at least the current one. */
async function monthsWithData() {
  const { firstDate } = await getAttendanceBase(); const months = [monthOf(clock.now().date)];
  while (firstDate && months.at(-1) > monthOf(firstDate)) months.push(addMonths(months.at(-1), -1));
  return months;
}
async function findEmployee(req, id) {
  const { people } = await getAttendanceBase();
  return assertInScope(req, people.get(id));
}

router.get('/daily', view, async (req, res) => {
  const q = parse(z.object({ date: optional(zDate), department: zFilter, category: zFilter }), req.query);
  const today = clock.now().date; const date = earlier(q.date || today, today); const { rules } = await getAttendanceBase();
  const records = await getDayRecords({ from: date, to: date, department: departmentFilter(req, q.department), category: q.category });
  res.json({ date, workDay: isWorkDay(date, rules), holiday: holidayOn(date, rules)?.name || null, rows: await toRows(records) });
});

router.get('/monthly', view, async (req, res) => {
  const month = readMonth(req.query.month); const { department } = parse(z.object({ department: zFilter }), req.query);
  const { firstDate } = await getAttendanceBase();
  const start = monthStart(month); const from = firstDate > start && monthOf(firstDate) === month ? firstDate : start;
  const to = monthOf(clock.now().date) === month ? clock.now().date : monthEnd(month);
  const months = await monthsWithData();
  const summaries = months.includes(month) ? await getEmployeeSummaries({ from, to, department: departmentFilter(req, department) }) : [];
  const { people } = await getAttendanceBase();
  res.json({ month, from, to, months, rows: summaries.map((s) => ({ ...s, employee: employeeRef(people.get(s.employeeId)) })) });
});

router.get('/calendar', view, async (req, res) => {
  const month = readMonth(req.query.month); const { employeeId } = parse(z.object({ employeeId: zFilter }), req.query);
  const employee = employeeId ? await findEmployee(req, employeeId) : null;
  const { rules, firstDate } = await getAttendanceBase(); const range = { from: monthStart(month), to: monthEnd(month) };
  const byDate = new Map();
  if (employee) {
    // getDayRecords leaves out the days before joining; the calendar shows them as "Not Joined".
    const records = await Promise.all(monthDates(month).map((d) => getDayRecord(employee._id, d)));
    records.filter(Boolean).forEach((r) => byDate.set(r.date, r));
  } else (await getSummaries({ ...range, department: departmentFilter(req) })).forEach((s) => byDate.set(s.date, s));
  res.json({
    month, months: await monthsWithData(), firstDate, employee: employee && employeeRef(employee),
    days: monthDates(month).map((date) => ({ date, workDay: isWorkDay(date, rules), holiday: holidayOn(date, rules)?.name || null, record: (employee && byDate.get(date)) || null, summary: (!employee && byDate.get(date)) || null })),
  });
});

router.get('/calendar/:date', view, async (req, res) => {
  const { date } = parse(z.object({ date: zDate }), req.params); const scope = scopeOf(req);
  const [summary] = await getSummaries({ from: date, to: date, department: departmentFilter(req) });
  if (!summary) throw notFound('There is no attendance data for this date.');
  const departments = await Department.find(scope ? { _id: scope } : {}).sort('order name').lean();
  const rows = await Promise.all(departments.map(async (d) => {
    const [own] = await getSummaries({ from: date, to: date, department: d._id });
    return { code: d._id, name: d.name, attendancePct: own?.attendancePct ?? 0 };
  }));
  res.json({ summary, departments: rows });
});

const listOf = (test) => async (req, res) => {
  const range = readRange(req);
  res.json({ from: range.from, to: range.to, rows: await toRows(newestFirst((await getDayRecords(range)).filter(test))) });
};
router.get('/late', view, listOf((r) => r.lateBy > 0));
router.get('/early', view, listOf((r) => r.earlyBy > 0));

router.get('/incomplete', view, async (req, res) => {
  const { from, to, department } = readRange(req);
  const rows = await toRows(newestFirst((await getDayRecords({ from, to, department })).filter((r) => r.status === 'Incomplete')));
  const lastValid = new Map();
  if (rows.length) {
    const punches = await getPunches({ from, to, employeeIds: [...new Set(rows.map((r) => r.employeeId))] });
    for (const p of punches) if (p.direction === 'IN' || p.direction === 'OUT') lastValid.set(`${p.employeeId}|${p.date}`, { minute: p.minute, direction: p.direction });
  }
  res.json({ from, to, rows: rows.map((r) => ({ ...r, lastValid: lastValid.get(`${r.employeeId}|${r.date}`) || null })) });
});

router.get('/day', requiresAny(['attendance'], ['live'], ['dashboard'], ['payRun']), async (req, res) => {
  const q = parse(z.object({ employeeId: z.string('Choose an employee').min(1, 'Choose an employee'), date: zDate }), req.query);
  const employee = await findEmployee(req, q.employeeId); const { machines, rules } = await getAttendanceBase();
  const record = await getDayRecord(employee._id, q.date);
  if (!record) throw notFound('There is no attendance data for this date.');
  const { date, minute } = clock.now(); const now = { date, minute };
  const [punches, [review]] = await Promise.all([PunchEvent.find({ employeeId: employee._id, date: q.date }).sort('minute _id').lean(), getReviews({ from: q.date, to: q.date, employeeIds: [employee._id] })]);
  res.json({
    employee: employeeRef(employee), record, review: review || null, timeline: buildTimeline({ record, punches, machines, now }),
    rules: { breakMin: rules.breakMin, breakMode: rules.breakMode, breakAfter: rules.breakAfter }, now,
  });
});

router.get('/employee/:id', requiresAny(['employees'], ['attendance']), async (req, res) => {
  const { days } = parse(z.object({ days: z.coerce.number('Use a number of days').int().min(1).max(MAX_RANGE_DAYS, `Choose at most ${MAX_RANGE_DAYS} days`).default(30) }), { days: req.query.days || undefined });
  const employee = await findEmployee(req, req.params.id); const { rules } = await getAttendanceBase(); const today = clock.now().date;
  const records = await getDayRecords({ from: addDays(today, 1 - days), to: today, employeeIds: [employee._id], includeInactive: true });
  res.json({ summary: { ...summariseEmployee(records, rules), employeeId: employee._id }, today: await getDayRecord(employee._id, today), rows: await toRows(newestFirst(records)) });
});

const reviewBody = z.object({
  employeeId: z.string('Choose an employee').min(1, 'Choose an employee'), date: zDate,
  remark: z.string('Add a remark of at least 5 characters').trim().min(5, 'Add a remark of at least 5 characters').max(1000, 'Use at most 1,000 characters'),
  reportedTime: optional(z.string('Use a time like 18:10').regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use a time like 18:10')).transform((v) => v || null),
});
router.post('/reviews', requires('attendance', 'edit'), async (req, res) => {
  const { employeeId, date, remark, reportedTime } = parse(reviewBody, req.body);
  const employee = await findEmployee(req, employeeId);
  if ((await getDayRecord(employee._id, date))?.status !== 'Incomplete') throw conflict('This day has no attendance exception to review.', 'NOT_INCOMPLETE');
  if (!(await createReviews({ items: [{ employeeId, date }], remark, reportedTime, user: req.auth.user }))) throw conflict('This exception has already been reviewed.', 'ALREADY_REVIEWED');
  await audit(req, 'Review', 'Attendance', `Attendance exception reviewed: ${employeeId} on ${fmtDate(date)}`);
  const [review] = await getReviews({ from: date, to: date, employeeIds: [employeeId] });
  res.status(201).json(review);
});
