import { beforeAll, describe, expect, it } from 'vitest';
import { addDays, fmtDayMonth, hoursOf, isDate } from '@mrg/shared';
import { as, golden, TODAY, useDatabase } from './helpers.js';
import { runPrototype } from '../../tools/golden.mjs';
import { formatValue } from '../../client/src/features/reports/format.js';
import { createReviews } from '../src/features/attendance/service.js';
import { changed } from '../src/core/bus.js';
import { AttendanceReview } from '../src/models/index.js';

useDatabase();
const { employees, machines } = golden('master'); const P = runPrototype();
beforeAll(async () => { P.S.reviews = {}; await AttendanceReview.deleteMany({}); changed('attendance'); }); // seeded reviews belong to payroll's tests
const IDS = ['daily', 'monthly', 'employee', 'dept', 'late', 'early', 'hours', 'occ', 'machine', 'inc'];
const report = async (id, params = {}, who = 'hr') => (await as(who)).get(`/reports/${id}?${new URLSearchParams(params)}`);
/** The same report from the prototype's own code, as text. */
const original = (id, { from = addDays(TODAY, -6), to = TODAY, department = '', employeeId = '', areaId = '' } = {}) => {
  const r = P.buildReport(id, { from, to, dept: department, emp: employeeId, area: areaId });
  return { labels: r.cols.map((c) => c.l), rows: r.rows.map((x) => r.cols.map((c) => c.x(x))), chart: { labels: [...r.chart.labels], sets: r.chart.sets.map(([label, data]) => ({ label, data: [...data] })) } };
};
const asText = (b) => ({ labels: b.columns.map((c) => c.label), rows: b.rows.map((r) => b.columns.map((c) => formatValue(c, r[c.key]))), chart: { labels: b.chart.labels.map((l) => (isDate(l) ? fmtDayMonth(l) : l)), sets: b.chart.sets.map(({ label, data }) => ({ label, data })) } });
const plain = (x) => JSON.parse(JSON.stringify(x));
/** A value exactly on a rounding tie (9 h 17.5 min) is always rounded up here; in the prototype floating-point noise decided. Nothing else may differ. */
const onTie = (v) => typeof v === 'number' && Math.abs((v % 1) - 0.5) < 1e-6;
const withTies = (want, body) => ({ ...want, rows: want.rows.map((row, i) => row.map((cell, j) => {
  const c = body.columns[j]; const v = body.rows[i]?.[c?.key];
  return onTie(v) && cell === formatValue(c, v - 0.001) ? formatValue(c, v) : cell;
})), chart: { ...want.chart, sets: want.chart.sets.map((set) => ({ ...set, data: set.data.map((n, i) => {
  const minutes = set.label === 'Net hours' && body.rows.find((r) => r.date === body.chart.labels[i])?.netMinutes;
  return minutes && onTie((minutes * 100) / 60) && Math.abs(hoursOf(minutes) - 0.01 - n) < 1e-6 ? hoursOf(minutes) : n;
}) })) } });

describe('every report gives the prototype’s figures', () => {
  it.each(IDS)('%s', async (id) => {
    const cases = [{}, { from: '2026-11-20', to: '2026-12-28', department: id === 'employee' ? '' : 'QC' }, { employeeId: 'MRG-EMP-001', from: '2026-11-10', to: TODAY }, ...(['machine', 'occ', 'employee'].includes(id) ? [] : [{ areaId: 'AR-04' }])]
      .map((c) => (id === 'employee' ? { employeeId: 'MRG-EMP-007', ...c } : c));
    for (const c of cases) { const { body } = await report(id, c); expect(asText(body), JSON.stringify(c)).toEqual(withTies(plain(original(id, c)), body)); }
  });
});

describe('filters', () => {
  it('reads the area as the tooltip explains', async () => {
    const homes = new Set(machines.filter((m) => m.area === 'AR-05').map((m) => m.id)); const home = Object.fromEntries(employees.map((e) => [e.id, e.machine]));
    const late = (await report('late', { areaId: 'AR-05', from: '2026-12-01' })).body.rows; expect(late.length).toBeGreaterThan(0); expect(late.every((r) => homes.has(home[r.employeeId]))).toBe(true);
    const all = (await report('occ')).body.rows; const here = (await report('occ', { areaId: 'AR-01' })).body.rows;
    expect(here).toEqual(all.filter((r) => r.area === 'Main Entrance')); expect(here.some((r) => !['MRG-001', 'MRG-006'].includes(home[r.employeeId]))).toBe(true);
    const every = (await report('machine')).body.rows; expect((await report('machine', { areaId: 'AR-01' })).body.rows).toEqual(every.filter((r) => r.area === 'Main Entrance'));
  });
  it('needs an employee for the employee report and valid dates', async () => {
    const e = await report('employee'); expect([e.status, e.body.error.message]).toEqual([400, 'Select an employee in the filters to run this report.']);
    expect((await report('daily', { from: '2026-13-01' })).status).toBe(400); expect((await report('daily', { from: addDays(TODAY, -92), to: TODAY })).status).toBe(400);
    expect((await report('nope')).status).toBe(404); expect((await report('constructor')).status).toBe(404); expect((await report('late', { employeeId: 'MRG-EMP-9999' })).status).toBe(404);
  });
  it('swaps reversed dates and cuts the future', async () => {
    expect((await report('late', { from: '2026-12-20', to: '2026-12-10' })).body).toMatchObject({ from: '2026-12-10', to: '2026-12-20' });
    expect((await report('late', { from: '2026-12-20', to: '2027-02-10' })).body.to).toBe(TODAY);
    expect((await report('daily', { from: '2026-12-27', to: '2026-12-27' })).body.rows).toEqual([]); // a Sunday
  });
  it('marks reviewed exceptions', async () => {
    const open = (await report('inc', { from: '2026-12-01' })).body.rows; const [first] = open; expect(first.review).toBe('Pending');
    await createReviews({ items: [{ employeeId: first.employeeId, date: first.date }], remark: 'Checked with gate', user: { _id: 'U-002', name: 'HR' } });
    const after = (await report('inc', { from: '2026-12-01' })).body.rows; expect(after).toHaveLength(open.length); expect(after.filter((r) => r.review === 'Reviewed').map((r) => r.key)).toEqual([first.key]);
  });
});

describe('access', () => {
  it('limits a Department Manager in every report', async () => {
    const own = new Set(employees.filter((e) => e.dept === 'PRD').map((e) => e.id)); const mine = [...own][0];
    for (const id of IDS) {
      const { body } = await report(id, { department: 'ACC', ...(id === 'employee' ? { employeeId: mine } : {}) }, 'manager');
      if (id === 'dept') expect(body.rows.map((r) => r.key)).toEqual(['PRD']);
      else if (id === 'machine') expect(body.rows.reduce((n, r) => n + r.punches, 0)).toBeLessThan((await report(id)).body.rows.reduce((n, r) => n + r.punches, 0));
      else { expect(body.rows.length, id).toBeGreaterThan(0); expect(body.rows.every((r) => own.has(r.employeeId)), id).toBe(true); }
    }
    expect((await report('employee', { employeeId: 'MRG-EMP-001' }, 'manager')).status).toBe(404);
  });
  it('is open to view-only roles and closed without the module', async () => {
    expect((await report('daily', {}, 'viewer')).status).toBe(200);
    const { RolePermission } = await import('../src/models/index.js'); await RolePermission.updateOne({ _id: 'Read-only User' }, { 'modules.reports': 'none' });
    for (const id of IDS) expect((await report(id, {}, 'viewer')).status).toBe(403);
  });
});

it('answers the longest range quickly', async () => {
  for (const id of IDS.filter((x) => x !== 'employee')) {
    const t = performance.now(); const r = await report(id, { from: addDays(TODAY, -91) }); const ms = performance.now() - t;
    expect(r.status).toBe(200); if (process.env.TIMES) console.log(id, r.body.rows.length, Math.round(ms), 'ms', JSON.stringify(r.body).length); expect(ms, id).toBeLessThan(4000);
  }
});
