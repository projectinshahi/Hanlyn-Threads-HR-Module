/** Part A. Mounted at /api/settings. Endpoints: see CONTRACTS.md */
import { Router } from 'express';
import { DEFAULT_RULES, WEEKDAYS, diffDays, fmtDate, hm } from '@mrg/shared';
import { AttendanceRules, AuditLog, Employee, SimulatedPunch, User } from '../../models/index.js';
import { audit } from '../../core/audit.js';
import { clearSession, departmentFilter, requires } from '../../core/auth.js';
import { changed } from '../../core/bus.js';
import { clock } from '../../core/clock.js';
import { badRequest, conflict, notFound } from '../../core/errors.js';
import { getRules } from '../../core/settings.js';
import { parse, z, zDate } from '../../core/validate.js';
import { windowStart } from '../../seed/generate.js';
import { seedDatabase } from '../../seed/index.js';
import { breakDeduction } from '../attendance/engine.js';
import { getSummaries } from '../attendance/service.js';
import { whilePaused } from '../integration/scheduler.js';
import { demoOn } from './demo.js';

export const router = Router();
const edit = requires('settings', 'edit');

const RULE_KEYS = [...Object.keys(DEFAULT_RULES), 'weeklyOff', 'holidays'];
const pick = (saved) => Object.fromEntries(RULE_KEYS.map((k) => [k, saved[k]]));
const readRules = async () => pick(await getRules());

/** Net minutes of the worked example on the screen: 8 hours inside, 1 hour outside. */
const exampleNet = (rules) => 480 - breakDeduction(480, 60, rules);

/** Late arrivals today with the rules as they are now. */
async function lateToday(req) {
  const { date } = clock.now();
  const [today] = await getSummaries({ from: date, to: date, department: departmentFilter(req) });
  return today?.late ?? 0;
}
/** Saves, then tells the attendance caches. Returns the rules after the change. */
async function saveRules(update) {
  await getRules(); // creates the document on first use
  const saved = await AttendanceRules.findByIdAndUpdate('default', update, { returnDocument: 'after', runValidators: true }).lean();
  changed('attendance');
  return pick(saved);
}

router.get('/', requires('settings'), async (req, res) => {
  const [rules, late] = await Promise.all([readRules(), lateToday(req)]);
  if (!demoOn()) return res.json({ rules, lateToday: late, exampleNet: exampleNet(rules), demo: { on: false, employees: 0, days: 0, punches: 0, auditEntries: 0 } });
  const [employees, punches, auditEntries] = await Promise.all([Employee.countDocuments(), SimulatedPunch.countDocuments(), AuditLog.countDocuments()]);
  const { date } = clock.now();
  return res.json({ rules, lateToday: late, exampleNet: exampleNet(rules), demo: { on: true, employees, days: diffDays(date, windowStart(date)) + 1, punches, auditEntries } });
});

const number = (min, max, message) => z.number(message).min(min, message).max(max, message);
const time = z.string('End time must be after start time').regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'End time must be after start time');
const RulesBody = z.object({
  start: time, end: time,
  grace: number(0, 120, 'Enter 0–120 minutes'), breakMin: number(0, 240, 'Enter 0–240 minutes'), breakMode: z.enum(['fixed', 'outside'], 'Choose how the break is deducted'),
  breakAfter: number(0, 12, 'Enter 0–12 hours'), fullDay: number(1, 16, 'Enter 1–16 hours'), halfDay: number(0, 12, 'Enter 0–12 hours'),
  lateFrom: z.enum(['start', 'grace'], 'Choose where late time starts'), earlyGrace: number(0, 120, 'Enter 0–120 minutes'),
}).superRefine((r, ctx) => {
  if (hm(r.end) <= hm(r.start)) ctx.addIssue({ code: 'custom', path: ['end'], message: 'End time must be after start time' });
  if (r.halfDay >= r.fullDay) ctx.addIssue({ code: 'custom', path: ['halfDay'], message: 'Must be less than full-day hours' });
});

router.put('/rules', edit, async (req, res) => {
  const body = parse(RulesBody, req.body); const old = await readRules(); const lateBefore = await lateToday(req);
  const rules = await saveRules({ $set: body });
  const changes = Object.keys(body).filter((k) => old[k] !== body[k]).map((k) => `${k} ${old[k]} → ${body[k]}`);
  await audit(req, 'Update', 'Settings', `Attendance rules updated: ${changes.join(', ') || 'no changes'}`);
  res.json({ rules, lateBefore, lateAfter: await lateToday(req) });
});

router.post('/rules/reset', edit, async (req, res) => {
  const lateBefore = await lateToday(req); const rules = await saveRules({ $set: DEFAULT_RULES });
  await audit(req, 'Update', 'Settings', 'Attendance rules restored to defaults');
  res.json({ rules, lateBefore, lateAfter: await lateToday(req) });
});

router.put('/weekly-off', edit, async (req, res) => {
  const day = z.number('Unknown weekday').int('Unknown weekday').min(0, 'Unknown weekday').max(6, 'Unknown weekday');
  const { days } = parse(z.object({ days: z.array(day, 'Choose the weekly off days') }), req.body);
  const weeklyOff = [...new Set(days)].sort();
  if (weeklyOff.length > 3) throw badRequest('Select at most 3 weekly off days', { days: 'Select at most 3 weekly off days' });
  const rules = await saveRules({ $set: { weeklyOff } });
  await audit(req, 'Update', 'Settings', `Weekly off updated: ${weeklyOff.map((d) => WEEKDAYS[d]).join(', ') || 'none'}`);
  res.json({ rules });
});

router.post('/holidays', edit, async (req, res) => {
  const both = 'Enter both a date and a holiday name';
  const holiday = parse(z.object({ date: z.string(both).min(1, both).pipe(zDate), name: z.string(both).trim().min(1, both).max(100, 'Use at most 100 characters') }), req.body);
  await getRules();
  const added = await AttendanceRules.updateOne({ _id: 'default', 'holidays.date': { $ne: holiday.date } }, { $push: { holidays: { $each: [holiday], $sort: { date: 1 } } } });
  if (!added.matchedCount) throw conflict('A holiday already exists on that date', 'DUPLICATE');
  changed('attendance');
  await audit(req, 'Update', 'Settings', `Holiday added: ${holiday.name} (${fmtDate(holiday.date)})`);
  res.status(201).json({ rules: await readRules() });
});

router.delete('/holidays/:date', edit, async (req, res) => {
  const holiday = (await getRules()).holidays.find((h) => h.date === req.params.date);
  if (!holiday) throw notFound('There is no holiday on that date.');
  const rules = await saveRules({ $pull: { holidays: { date: holiday.date } } });
  await audit(req, 'Update', 'Settings', `Holiday removed: ${holiday.name}`);
  res.json({ rules });
});

router.put('/alerts', edit, async (req, res) => {
  const { staleMin } = parse(z.object({ staleMin: number(5, 1440, 'Enter 5–1440 minutes').int('Enter whole minutes') }), req.body);
  const rules = await saveRules({ $set: { staleMin } });
  await audit(req, 'Update', 'Settings', 'Alert thresholds updated');
  res.json({ rules });
});

/* ---- demo data ---- */
const demoOnly = (_req, _res, next) => { if (!demoOn()) throw notFound(); next(); };

router.post('/demo/clock-reset', edit, demoOnly, async (req, res) => {
  await clock.resetDemo();
  changed('attendance'); // "today" went back to 03:40 PM
  await audit(req, 'Update', 'Settings', 'Demo clock reset to 03:40 PM');
  const { date, minute } = clock.now();
  res.json({ clock: { date, minute, demo: true } });
});

let resetting = false;
router.post('/demo/reset', edit, demoOnly, async (req, res) => {
  parse(z.object({ confirm: z.literal('RESET', 'Send confirm: "RESET" to replace all data') }), req.body);
  if (resetting) throw conflict('The demo data is already being reset.');
  resetting = true;
  try {
    await whilePaused(() => seedDatabase());
    // Fresh users start at version 0 again; without this, sessions from before the reset would keep working.
    await User.updateMany({}, { $set: { tokenVersion: Math.floor(Date.now() / 1000) } });
    await audit(req, 'Update', 'Settings', 'All demo data reset');
  } finally { resetting = false; }
  clearSession(res); res.json({ ok: true });
});
