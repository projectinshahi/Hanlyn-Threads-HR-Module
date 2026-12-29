/** Part F. Mounted at /api/live. Endpoints: see CONTRACTS.md */
import { Router } from 'express';
import { clock } from '../../core/clock.js';
import { requires, scopeOf } from '../../core/auth.js';
import { Area } from '../../models/index.js';
import { deviceState, employeesById, presenceToday } from './presence.js';

export const router = Router();

router.get('/', requires('live'), async (req, res) => {
  const now = clock.now();
  const [people, devices, areas] = await Promise.all([employeesById(), deviceState(), Area.find().sort('_id').lean()]);
  const rows = await presenceToday(now.date, people, { department: scopeOf(req) || undefined });
  const counts = { inside: 0, outside: 0, verify: 0 }; const inArea = {}; const areaOf = new Map(devices.machines.map((m) => [m.id, m.areaId]));
  for (const r of rows) {
    counts[r.state]++;
    if (r.state === 'inside' && r.lastEvent) { const a = areaOf.get(r.lastEvent.machineId); inArea[a] = (inArea[a] || 0) + 1; }
  }
  res.json({
    now: { date: now.date, minute: now.minute }, total: rows.length, counts, areas: areas.map((a) => ({ id: a._id, name: a.name, inside: inArea[a._id] || 0 })),
    lastReceivedAt: devices.lastReceivedAt, machinesOnline: devices.machines.filter((m) => m.status === 'Online').length, machinesTotal: devices.machines.length, notSynced: devices.notSynced, rows,
  });
});
