import { expect, it } from 'vitest';
import { as, golden, TODAY, useDatabase } from './helpers.js';

useDatabase();
const g = golden('attendance'); const { employees, machines } = golden('master');
const today = (dept) => employees.filter((e) => e.status === 'Active' && e.join <= TODAY && (!dept || e.dept === dept)).map((e) => ({ e, r: g.records[e.id][TODAY] }));

it('lists everyone with the prototype’s presence', async () => {
  const { body } = await (await as('hr')).get('/live').expect(200); const s = g.summaries[TODAY];
  expect(body).toMatchObject({ now: { date: TODAY, minute: 940 }, total: s.total, counts: { inside: s.inside, outside: s.outside, verify: s.verify }, machinesOnline: 5, machinesTotal: 7 });
  const areaOf = Object.fromEntries(machines.map((m) => [m.id, m.area]));
  for (const a of body.areas) expect(a.inside, a.name).toBe(today().filter(({ r }) => r.st === 'inside' && areaOf[r.le[1]] === a.id).length);
  expect(body.areas.reduce((n, a) => n + a.inside, 0)).toBe(s.inside);
  for (const { e, r } of today()) expect(body.rows.find((x) => x.employee.id === e.id)).toMatchObject({ state: r.st, status: r.s, since: r.op?.[0] ?? null, lastOut: r.o, punches: r.p, issue: r.f[0] ? { type: r.f[0][0], message: r.f[0][1] } : null });
  expect(body.lastReceivedAt).toBeTruthy(); expect(body.notSynced).toMatchObject([{ id: 'MRG-004', status: 'Sync Error', lastSyncedAt: '2026-12-29T09:22:00.000Z' }]);
});
it('shows a Department Manager one department', async () => {
  const { body } = await (await as('manager')).get('/live?department=ACC'); const own = today('PRD');
  expect(body.total).toBe(own.length); expect(body.rows.every((r) => r.employee.department === 'PRD')).toBe(true); expect(body.counts.inside).toBe(own.filter(({ r }) => r.st === 'inside').length);
  expect(body.areas.reduce((n, a) => n + a.inside, 0)).toBe(body.counts.inside);
});
it('is closed to roles without live presence', async () => expect((await (await as('payroll')).get('/live')).status).toBe(403));
