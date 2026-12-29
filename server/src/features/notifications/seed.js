/** Sample notifications, worded as in the prototype. ctx = { today: 'YYYY-MM-DD', now: Date } */
import { addDays, fmtDate, fmtDur, fmtTime, fromFactory, hm } from '@mrg/shared';
import { Employee, Machine, Notification, PunchEvent, User } from '../../models/index.js';
import { getRules } from '../../core/settings.js';
import { getDayRecords } from '../attendance/service.js';

const NIGHT = hm('02:14');

export async function seedNotifications({ today }) {
  const yesterday = addDays(today, -1); const nightDate = addDays(today, -3);
  const [employees, machines, rules, records, night, users] = await Promise.all([
    Employee.find().lean(), Machine.find().lean(), getRules(), getDayRecords({ from: addDays(today, -5), to: today }), PunchEvent.findOne({ date: nightDate, minute: NIGHT }).lean(), User.distinct('_id')]);
  const names = new Map([...employees, ...machines].map((x) => [x._id, x.name]));
  const list = [];
  const add = (category, title, body, date, minute, { read = false, ...rest }) => list.push({ category, title, body, at: fromFactory(date, minute), readBy: read ? users : [], ...rest });
  const about = (r, link = `/employees/${r.employeeId}`) => ({ employeeId: r.employeeId, module: 'attendance', link });

  add('Machine Offline', 'MRG-005 Management Block is offline', 'No heartbeat since 11:20 AM. Punches at this device are queued on the device and will arrive after reconnection.', today, hm('11:25'), { module: 'machines', link: '/machines/MRG-005' });
  add('API Synchronisation Failed', 'Sync failed for MRG-004 Warehouse', 'Device timed out after 3 retries. Warehouse gate punches after 02:52 PM have not been received yet.', today, hm('15:25'), { module: 'integration', link: '/integration' });
  add('Data Synchronisation Completed', 'Scheduled sync completed', 'Online devices synchronised successfully.', today, hm('15:37'), { module: 'integration', link: '/integration', read: true });

  records.filter((r) => r.date === today && r.lateBy > 20).slice(0, 4).forEach((r, i) => add('Late Arrival', `${names.get(r.employeeId)} arrived ${fmtDur(r.lateBy)} late`, `First IN at ${fmtTime(r.firstIn)} (${names.get(r.firstInMachineId)}). Shift starts ${fmtTime(hm(rules.start))}.`, today, r.firstIn + 1, { ...about(r), read: i > 1 }));
  records.filter((r) => r.date < today && r.status === 'Incomplete').sort((a, b) => b.date.localeCompare(a.date)).slice(0, 3).forEach((r, i) => add('Missing Punch', `Missing punch: ${names.get(r.employeeId)}`, `${r.flags[0].type} on ${fmtDate(r.date)}. Needs HR review.`, addDays(r.date, 1), hm('08:00') + i, { ...about(r, '/attendance/incomplete'), read: i > 0 }));
  records.filter((r) => r.date === yesterday && r.earlyBy > 60).slice(0, 2).forEach((r) => add('Early Departure', `${names.get(r.employeeId)} left ${fmtDur(r.earlyBy)} early`, `Last OUT ${fmtTime(r.lastOut)} on ${fmtDate(r.date)}.`, yesterday, r.lastOut + 2, { ...about(r), read: true }));
  if (night) add('Unusual Punch Activity', `Night-time punch: ${names.get(night.employeeId)}`, `IN punch at ${fmtTime(NIGHT)} on ${fmtDate(nightDate)} at ${names.get(night.machineId)}, outside working hours.`, nightDate, hm('02:20'), about(night));
  await Notification.insertMany(list);
}
