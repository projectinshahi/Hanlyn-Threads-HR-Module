import { describe, expect, it } from 'vitest';
import { as, golden, TODAY, useDatabase } from './helpers.js';
import { Employee } from '../src/models/index.js';
import { dateIn } from '../src/features/search/routes.js';

useDatabase();
const search = async (who, q) => (await (await as(who)).get(`/search?q=${encodeURIComponent(q)}`).expect(200)).body.groups;
const labels = (groups) => groups.map((x) => x.label);

describe('GET /search', () => {
  it('finds people, their day, departments, machines and dates', async () => {
    const [people, days] = await search('hr', 'arjun menon');
    expect(people).toMatchObject({ label: 'Employees', items: [{ kind: 'employee', id: 'MRG-EMP-001', title: 'Arjun Menon', subtitle: 'MRG-EMP-001 · Quality Inspector · Quality Control', link: '/employees/MRG-EMP-001' }] });
    expect(days.items[0]).toMatchObject({ kind: 'day', id: 'MRG-EMP-001', title: 'Arjun Menon — today', date: TODAY }); expect(days.items[0].subtitle).toContain(golden('attendance').records['MRG-EMP-001'][TODAY].s);
    expect((await search('hr', 'warehouse')).map((x) => [x.label, x.items[0].id])).toEqual([['Departments', 'WH'], ['Machines', 'MRG-004']]);
    expect((await search('hr', '12 dec'))[0].items[0]).toMatchObject({ link: '/attendance/daily?date=2026-12-12', title: 'Daily attendance — 12 Dec 2026' });
    expect((await search('hr', 'kumar'))[0].items).toHaveLength(6);
    expect(await search('hr', '  ')).toEqual([]); expect((await (await as('hr')).get('/search')).body).toEqual({ groups: [] });
  });
  it.each(['.*', '(', '[a', '\\', '$', '^a|b', 'a+'])('treats %s as plain text', async (q) => expect(await search('admin', q)).toEqual([]));
  it('shows each group only with its module', async () => {
    expect(labels(await search('viewer', 'menon'))).toEqual(['Attendance records']);
    expect(await search('viewer', 'warehouse')).toEqual([]);
    const e = await Employee.findById('MRG-EMP-001').lean();
    expect(await search('viewer', e.email)).toEqual([]); expect(await search('viewer', e.deviceUserId)).toEqual([]); // hidden fields must not be guessable
    expect(labels(await search('hr', e.email))).toContain('Employees');
    expect(labels(await search('payroll', 'warehouse'))).toEqual(['Departments']);
  });
  it('stays inside the department', async () => {
    const own = await search('manager', 'mrg-emp'); expect(own[0].items.every((x) => x.subtitle.endsWith('Production'))).toBe(true);
    expect(await search('manager', 'MRG-EMP-001')).toEqual([]); expect(await search('manager', 'accounts')).toEqual([]);
    expect(labels(await search('manager', 'production'))).toEqual(['Departments']);
  });
  it('checks its input', async () => { const hr = await as('hr'); expect((await hr.get(`/search?q=${'x'.repeat(101)}`)).status).toBe(400); expect((await hr.get('/search?q=a&q=b')).status).toBe(400); });
});

it('understands dates', () => {
  const at = (t) => dateIn(t, '2024-02-01', '2026-03-10');
  expect(['12 dec', '12DEC', '5 march', '29 feb', '12 dec 2024', '2026-01-05'].map(at)).toEqual(['2025-12-12', '2025-12-12', '2026-03-05', '2024-02-29', '2024-12-12', '2026-01-05']);
  expect(['31 feb', '12 xyz', 'dec', '12', '12 dec 2030', '2026-05-05', '12 dec abc'].map(at)).toEqual(Array(7).fill(null));
});
