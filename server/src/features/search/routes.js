/** Part F. Mounted at /api/search. Endpoints: see CONTRACTS.md */
import { Router } from 'express';
import { MONTHS, PRESENCE, fmtDate, fmtTime, isDate, machineStatus, pad } from '@mrg/shared';
import { clock } from '../../core/clock.js';
import { can, scopeOf } from '../../core/auth.js';
import { parse, z, zFilter } from '../../core/validate.js';
import { Area, Department, Employee, Machine } from '../../models/index.js';
import { getDayRecord } from '../attendance/service.js';
import { registerStart } from '../reports/range.js';

export const router = Router();

const contains = (q, fields) => { const re = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'); return { $or: fields.map((f) => ({ [f]: re })) }; };

/** "12 dec", "12 December 2025" or "2026-12-12" -> the latest such date in the register, or null. */
export function dateIn(text, first, today) {
  if (isDate(text)) return text >= first && text <= today ? text : null;
  const m = /^(\d{1,2})\s*([a-z]{3})[a-z]*\.?,?\s*(\d{4})?$/i.exec(text); const month = m ? MONTHS.findIndex((x) => x.toLowerCase() === m[2].toLowerCase()) : -1;
  if (month < 0) return null;
  for (let year = +(m[3] || today.slice(0, 4)); year >= +first.slice(0, 4); year--) {
    const date = `${year}-${pad(month + 1)}-${pad(m[1])}`;
    if (isDate(date) && date >= first && date <= today) return date;
    if (m[3]) return null;
  }
  return null;
}

router.get('/', async (req, res) => {
  const { q } = parse(z.object({ q: zFilter }), req.query);
  if (!q) return res.json({ groups: [] });
  const today = clock.now().date; const scope = scopeOf(req); const sees = (m) => can(req, m); const groups = [];
  const add = (label, items) => { if (items.length) groups.push({ label, items }); };

  if (sees('employees') || sees('attendance')) {
    // Email and device number belong to the employee register, so they are searched only by roles that may open it.
    const found = await Employee.find({ ...(scope ? { department: scope } : {}), ...contains(q, ['name', '_id', ...(sees('employees') ? ['deviceUserId', 'email'] : [])]) }).sort('_id').limit(6).lean();
    const names = new Map((await Department.find({}, 'name').lean()).map((d) => [d._id, d.name]));
    if (sees('employees')) add('Employees', found.map((e) => ({ kind: 'employee', id: e._id, title: e.name, subtitle: `${e._id} · ${e.designation} · ${names.get(e.department) || e.department}`, link: `/employees/${e._id}` })));
    if (sees('attendance')) {
      const records = await Promise.all(found.slice(0, 2).map((e) => getDayRecord(e._id, today)));
      add('Attendance records', records.flatMap((r, i) => (r ? [{ kind: 'day', id: r.employeeId, title: `${found[i].name} — today`, subtitle: `${r.status} · First IN ${fmtTime(r.firstIn)} · ${PRESENCE[r.state]}`, link: null, date: today }] : [])));
    }
  }
  if (sees('departments') || sees('employees')) {
    const found = await Department.find({ $and: [scope ? { _id: scope } : {}, contains(q, ['name', '_id'])] }).sort('order name').limit(4).lean();
    const sizes = await Promise.all(found.map((d) => Employee.countDocuments({ department: d._id, status: 'Active' })));
    add('Departments', found.map((d, i) => ({ kind: 'department', id: d._id, title: d.name, subtitle: `${d._id} · ${sizes[i]} employees`, link: sees('employees') ? `/employees?department=${d._id}&status=Active` : '/departments' })));
  }
  if (sees('machines')) {
    const [found, areas] = await Promise.all([Machine.find(contains(q, ['_id', 'name', 'serial'])).sort('_id').limit(4).lean(), Area.find({}, 'name').lean()]); const names = new Map(areas.map((a) => [a._id, a.name]));
    add('Machines', found.map((m) => ({ kind: 'machine', id: m._id, title: `${m._id} — ${m.name}`, subtitle: `${names.get(m.areaId) || m.areaId} · ${machineStatus(m)}`, link: `/machines/${m._id}` })));
  }
  if (sees('attendance')) {
    const date = dateIn(q, await registerStart(today), today);
    if (date) add('Attendance by date', [{ kind: 'date', id: date, title: `Daily attendance — ${fmtDate(date)}`, subtitle: 'Open the register for this date', link: `/attendance/daily?date=${date}`, date }]);
  }
  res.json({ groups });
});
