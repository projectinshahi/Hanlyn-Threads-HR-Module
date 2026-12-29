/** Fills an EMPTY database with the prototype's demo data. */
import mongoose from 'mongoose';
import { defaultPermissions, defaultPayrollSettings, DEFAULT_RULES, fromFactory, toFactory } from '@mrg/shared';
import * as M from '../models/index.js';
import { clock, DEMO_START_MINUTE } from '../core/clock.js';
import { hashPassword } from '../core/passwords.js';
import { encrypt } from '../core/secrets.js';
import { setCounter } from '../core/ids.js';
import { changed } from '../core/bus.js';
import { AREAS, MACHINES, USERS } from './masterData.js';
import { generatePeople, generatePunches, demoHolidays } from './generate.js';
import { seedIntegration } from '../features/integration/seed.js';
import { seedAudit } from '../features/audit/seed.js';
import { seedNotifications } from '../features/notifications/seed.js';
import { seedPayroll } from '../features/payroll/seed.js';

/** Minute of the last punch received from each machine that is not online. */
const LAST_RECEIVED = { 'Sync Error': 14 * 60 + 52, Offline: 11 * 60 + 20 };

/**
 * Drops the current database, then seeds it.
 * @param {{ today?: string, features?: boolean }} options  features:false seeds only the core collections
 */
export async function seedDatabase({ today = toFactory(new Date()).date, features = true } = {}) {
  await mongoose.connection.dropDatabase();
  await Promise.all(Object.values(mongoose.models).map((m) => m.createIndexes()));
  await clock.startDemo(today);
  const now = fromFactory(today, DEMO_START_MINUTE);

  const { employees, departments } = generatePeople(today);
  const { punches, leaves } = generatePunches(employees, today);
  const machines = MACHINES.map((m) => ({ ...m, adapter: 'simulator', enabled: true, backlog: false, lastSyncedAt: fromFactory(today, LAST_RECEIVED[m.status] ?? DEMO_START_MINUTE) }));

  await Promise.all([
    M.Employee.insertMany(employees), M.Department.insertMany(departments), M.Area.insertMany(AREAS), M.Machine.insertMany(machines), M.Leave.insertMany(leaves),
    M.AttendanceRules.create({ _id: 'default', ...DEFAULT_RULES, weeklyOff: [0], holidays: demoHolidays(today) }),
    M.PayrollSettings.create({ _id: 'default', ...defaultPayrollSettings() }),
    M.IntegrationSettings.create({ _id: 'default', baseUrl: 'https://api.mrgarments-attendance.local/v2', authType: 'Bearer Token', tokenCipher: encrypt('demo-device-platform-token-3f9a'), tokenTail: '3f9a', frequency: 5, enabled: true, lastSuccessAt: fromFactory(today, DEMO_START_MINUTE - 3) }),
    M.RolePermission.insertMany(Object.entries(defaultPermissions()).map(([_id, modules]) => ({ _id, modules }))),
    M.User.insertMany(await Promise.all(USERS.map(async ({ password, person, ...u }) => ({ ...u, name: u.name || employees.find((e) => e.designation === person).name, passwordHash: await hashPassword(password) })))),
    setCounter('U', USERS.length),
  ]);

  // Every punch exists on the simulated device; only what each machine has delivered so far is in the register.
  const synced = Object.fromEntries(machines.map((m) => [m._id, m.lastSyncedAt]));
  const onDevice = punches.map((p) => ({ machineId: p.machineId, deviceEventId: p.id, deviceUserId: p.employee.deviceUserId, at: fromFactory(p.date, p.minute), rawState: p.rawState, employeeId: p.employee._id }));
  await M.SimulatedPunch.collection.insertMany(onDevice.map(({ employeeId, ...d }) => ({ ...d })));
  await M.PunchEvent.collection.insertMany(onDevice.filter((d) => d.at <= synced[d.machineId]).map((d) => ({ ...d, ...toFactory(d.at), receivedAt: d.at < now ? d.at : now, syncId: null })));

  if (features) {
    const ctx = { today, now };
    changed('attendance');
    await seedIntegration(ctx); // each part seeds its own collections, in this order
    await seedAudit(ctx);
    await seedNotifications(ctx);
    await seedPayroll(ctx);
  }
  changed('attendance'); changed('payroll');
  return { today, employees: employees.length, punches: punches.length, leaves: leaves.length };
}
