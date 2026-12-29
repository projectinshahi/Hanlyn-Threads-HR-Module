/** Payroll rules. Changes reach draft payroll only; approved records keep their snapshot. */
import { Router } from 'express';
import { EMPLOYEE_CATEGORIES } from '@mrg/shared';
import { can, requires } from '../../core/auth.js';
import { audit } from '../../core/audit.js';
import { changed } from '../../core/bus.js';
import { badRequest, notFound } from '../../core/errors.js';
import { parse, z } from '../../core/validate.js';
import { PayrollSettings } from '../../models/index.js';
import { companyWide } from './access.js';
import { payTotals } from './engine.js';
import { payrollMonths } from './months.js';
import { loadMonth, loadSettings } from './service.js';
import { exclusive } from './store.js';

export const settingsRouter = Router();
const between = (min, max, message = `${min}–${max}`) => z.number(message).min(min, message).max(max, message);
const whole = (min, max, message = `${min}–${max}`) => between(min, max, message).int(message);
const lossPolicy = z.object({ on: z.boolean(), every: whole(1, 10), days: between(0.5, 1, '0.5–1') });
const statutory = (fields) => z.object({ on: z.boolean(), verified: z.boolean(), ...fields });

const SECTIONS = {
  period: { label: 'period', schema: z.object({ start: whole(1, 28), process: whole(1, 31), payDay: whole(1, 15) }), save: (b) => Object.fromEntries(Object.entries(b).map(([k, v]) => [`period.${k}`, v])) },
  attendance: { label: 'att', schema: z.object({ basis: z.enum(['working', 'calendar', 'fixed30']), paidLeave: z.enum(['paid', 'unpaid']), absent: z.enum(['lop', 'review']), halfDay: z.enum(['half', 'none']), dailyHoliday: z.enum(['unpaid', 'paid']), incomplete: z.enum(['hold', 'present']), late: lossPolicy, early: lossPolicy }), save: (b) => b },
  overtime: { label: 'ot', schema: z.object({ shift: between(4, 12, '4–12 hours'), min: whole(0, 240), block: whole(1, 60), weekday: between(1, 3), holiday: between(1, 4), approval: z.boolean(), cats: z.array(z.enum(EMPLOYEE_CATEGORIES)) }), save: (b) => ({ ot: b }) },
  salary: { label: 'sal', schema: z.object({ round: z.enum(['nearest', 'up', 'none']) }), save: (b) => b },
  statutory: { label: 'stat', schema: z.object({ pf: statutory({ rate: between(0, 100), ceiling: between(0, 10000000, 'Enter an amount') }), esi: statutory({ rate: between(0, 100), limit: between(0, 10000000, 'Enter an amount') }), pt: statutory({ slabs: z.array(z.tuple([between(0, 1e9, 'Enter an amount'), between(0, 100000, 'Enter an amount')])).min(1).max(20) }) }), save: (b) => b },
};

settingsRouter.get('/', requires('paySettings'), async (_req, res) => res.json(await loadSettings()));

settingsRouter.put('/:section', requires('paySettings', 'edit'), companyWide, async (req, res) => {
  const section = Object.hasOwn(SECTIONS, req.params.section) && SECTIONS[req.params.section]; if (!section) throw notFound('There is no such settings section.');
  // Contract fields that this app fixes (end of period, weekly off, holiday) may be sent, but are ignored.
  const body = parse(section.schema, req.body);
  if (req.params.section === 'statutory') {
    for (const k of ['pf', 'esi', 'pt']) if (body[k].on && !body[k].verified) throw badRequest(`Confirm ${k.toUpperCase()} rules are verified before enabling`, { [`${k}.on`]: `Confirm ${k.toUpperCase()} rules are verified before enabling` });
    if (body.pt.slabs.some(([limit], i, all) => i && limit <= all[i - 1][0])) throw badRequest('Slabs must go from the lowest to the highest salary', { 'pt.slabs': 'Slabs must go from the lowest to the highest salary' });
  }
  const { previous } = await payrollMonths(); const showImpact = can(req, 'payroll') || can(req, 'payRun');
  const netNow = async () => payTotals((await loadMonth(previous, req)).records).net;
  const before = showImpact ? await netNow() : null;
  await exclusive(() => PayrollSettings.findByIdAndUpdate('default', { $set: section.save(body) }, { runValidators: true, upsert: true }));
  changed('payroll'); await audit(req, 'Update', 'Payroll', `Payroll settings updated (${section.label})`);
  res.json({ ...(await loadSettings()), impact: showImpact ? { month: previous, locked: (await loadMonth(previous, req)).locked, before, after: await netNow() } : null });
});
