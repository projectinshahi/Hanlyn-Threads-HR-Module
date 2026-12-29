/** Presence and device shapes shared by the dashboard, live screen and reports. Attendance itself comes from attendance/service.js. */
import { machineStatus } from '@mrg/shared';
import { Employee, IntegrationSettings, Machine } from '../../models/index.js';
import { getDayRecords } from '../attendance/service.js';

export const employeeRef = (e) => ({ id: e._id, name: e.name, department: e.department, designation: e.designation, category: e.category });
/** Everyone, inactive people included: Map(id -> employee document). Scope is applied by the caller's query. */
export const employeesById = async () => new Map((await Employee.find({}, 'name department designation category machineId status').lean()).map((e) => [e._id, e]));

export const presenceRow = (r, employee) => ({
  employee: employeeRef(employee), state: r.state, status: r.status, since: r.open?.since ?? null, lastOut: r.lastOut, lastOutMachineId: r.lastOutMachineId,
  lastEvent: r.lastEvent, delayed: r.delayed, punches: r.punches, issue: r.flags.length ? { type: r.flags[0].type, message: r.flags[0].message } : null,
});
export async function presenceToday(today, people, { department, category }) {
  return (await getDayRecords({ from: today, to: today, department, category })).map((r) => presenceRow(r, people.get(r.employeeId)));
}

/** Machines, when data last arrived, and the gates whose data may be behind. */
export async function deviceState() {
  const [machines, integration] = await Promise.all([Machine.find().sort('_id').lean(), IntegrationSettings.findById('default', 'lastSuccessAt').lean()]);
  // Roles without the machines module see this too, so serial numbers and API ids stay out.
  const list = machines.map((m) => ({ id: m._id, name: m.name, areaId: m.areaId, role: m.role, status: machineStatus(m), lastSyncedAt: m.lastSyncedAt }));
  return { machines: list, lastReceivedAt: integration?.lastSuccessAt || null, notSynced: list.filter((m) => m.role === 'Premises Gate' && m.status !== 'Online') };
}
