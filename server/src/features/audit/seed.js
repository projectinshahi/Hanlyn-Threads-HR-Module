/** Part A seeds here: the ten sample audit entries. ctx = { today: 'YYYY-MM-DD', now: Date } */
import { addDays, fmtDate, fromFactory, hm } from '@mrg/shared';
import { AuditLog, User } from '../../models/index.js';

const IPS = ['192.168.10.24', '192.168.10.31', '10.0.4.12', '192.168.10.24'];

export async function seedAudit({ today }) {
  const users = Object.fromEntries((await User.find().lean()).map((u) => [u._id, u]));
  const [admin, hr, management] = ['U-001', 'U-002', 'U-003'];
  // [user, action, module, description, days ago, time]
  const entries = [
    [admin, 'Login', 'Authentication', 'Admin logged in', 1, '09:04'],
    [admin, 'Update', 'Employees', 'Employee profile updated: MRG-EMP-013 phone number changed', 1, '10:20'],
    [admin, 'Update', 'Machines', 'Machine configuration changed: MRG-006 direction set to IN', 2, '11:42'],
    [hr, 'Review', 'Attendance', `Attendance exception reviewed: MRG-EMP-041 missing OUT on ${fmtDate(addDays(today, -4))}`, 2, '15:12'],
    [admin, 'Sync', 'API Integration', 'API synchronisation initiated manually', 1, '16:30'],
    [hr, 'Update', 'Settings', 'Attendance rules updated: grace period 15 → 10 minutes', 7, '12:10'],
    [hr, 'Login', 'Authentication', 'HR Manager logged in', 0, '09:12'],
    [admin, 'Login', 'Authentication', 'Admin logged in', 0, '09:30'],
    [management, 'Export', 'Reports', 'Exported Monthly Attendance Report (Excel)', 3, '17:05'],
    [admin, 'Create', 'User Management', 'User created: viewer@mrgarments.com (Read-only User)', 12, '11:00'],
  ];
  await AuditLog.insertMany(entries.map(([id, action, module, description, daysAgo, time], i) => ({
    userId: id, user: users[id].name, role: users[id].role, action, module, description, at: fromFactory(addDays(today, -daysAgo), hm(time)), ip: IPS[i % IPS.length],
  })));
}
