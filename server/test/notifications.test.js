import { describe, expect, it } from 'vitest';
import { fromFactory } from '@mrg/shared';
import { useDatabase, anonymous, as, golden } from './helpers.js';
import { Employee, Notification } from '../src/models/index.js';

useDatabase();
const g = golden('system');
const get = async (who, q = '', o) => (await (await as(who, o)).get(`/notifications${q}`).expect(200)).body;

describe('notifications', () => {
  it('are seeded as in the prototype, newest first', async () => {
    const { rows, unread } = await get('admin');
    const link = (l) => (l.startsWith('mach-') ? `/machines/${l.slice(5)}` : l.startsWith('emp-') ? `/employees/${l.slice(4)}` : l === 'incomplete' ? '/attendance/incomplete' : `/${l}`);
    expect(rows.map(({ id, at, ...n }) => ({ ...n, at: new Date(at).getTime() }))).toEqual(g.notifications.map((n) => ({ category: n.cat, title: n.title, body: n.body, link: link(n.link), read: n.read, at: fromFactory(g.dayOfAbs0, 0).getTime() + Math.round(n.at * 6e4) })));
    expect(unread).toBe(g.notifications.filter((n) => !n.read).length);
  });
  it('need a session and a sensible limit', async () => {
    expect((await anonymous().get('/api/notifications')).status).toBe(401); expect((await anonymous().post('/api/notifications/read-all')).status).toBe(401);
    expect((await get('admin', '?limit=3')).rows).toHaveLength(3); for (const l of ['0', 'abc', '9999']) await (await as('admin')).get(`/notifications?limit=${l}`).expect(400);
  });
  it('are limited to the modules of the role', async () => {
    const categories = async (who, o) => [...new Set((await get(who, '', o)).rows.map((n) => n.category))].sort();
    const people = ['Early Departure', 'Late Arrival', 'Missing Punch', 'Unusual Punch Activity'];
    expect(await categories('hr')).toEqual([...people, 'Machine Offline'].sort()); expect(await categories('payroll')).toEqual(people); expect(await categories('viewer')).toEqual(people);
    expect(await categories('admin', { preview: 'Payroll Admin' })).toEqual(people);
  });
  it('are limited to the department', async () => {
    const { rows } = await get('manager'); const prd = new Set(await Employee.find({ department: 'PRD' }).distinct('_id'));
    const ids = await Notification.find({ employeeId: { $in: [...prd] } }).distinct('_id');
    expect(rows.map((n) => n.id).sort()).toEqual(ids.map(String).sort()); expect(rows.length).toBeGreaterThan(0); expect(rows.length).toBeLessThan((await get('viewer')).rows.length);
  });
  it('are read per user, and only when visible', async () => {
    const hr = await as('hr'); const before = await get('hr'); const n = before.rows.find((x) => !x.read);
    expect((await hr.post(`/notifications/${n.id}/read`).expect(200)).body).toEqual({ unread: before.unread - 1 }); await hr.post(`/notifications/${n.id}/read`).expect(200);
    expect((await get('hr')).rows.find((x) => x.id === n.id).read).toBe(true); expect((await get('viewer')).rows.find((x) => x.id === n.id)?.read ?? false).toBe(false);
    const hidden = await Notification.findOne({ module: 'integration', readBy: [] }).lean(); await hr.post(`/notifications/${hidden._id}/read`).expect(404); await hr.post('/notifications/nonsense/read').expect(404);
    const prd = await Employee.find({ department: 'PRD' }).distinct('_id'); const other = await Notification.findOne({ employeeId: { $nin: [...prd, null] } }).lean(); await (await as('manager')).post(`/notifications/${other._id}/read`).expect(404);
    expect((await hr.post('/notifications/read-all').expect(200)).body).toEqual({ unread: 0 }); expect((await get('hr')).unread).toBe(0); expect((await hr.get('/bootstrap')).body.unreadNotifications).toBe(0);
    expect((await get('admin')).unread).toBe(g.notifications.filter((x) => !x.read).length); expect((await Notification.findById(hidden._id).lean()).readBy).toEqual([]);
  });
});
