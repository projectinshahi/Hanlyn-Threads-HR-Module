/** Names and defaults used by both server and client. No business calculations here. */
export const ROLES = ['Super Admin', 'HR Manager', 'Payroll Admin', 'Management', 'Department Manager', 'Read-only User'];

export const MODULES = [
  ['dashboard', 'Dashboard'], ['live', 'Live Presence'], ['employees', 'Employees'], ['departments', 'Departments'],
  ['attendance', 'Attendance'], ['machines', 'Machines & Devices'], ['areas', 'Areas'], ['reports', 'Reports'],
  ['notifications', 'Notifications'], ['integration', 'API Integration'], ['users', 'User Management'], ['audit', 'Audit Logs'],
  ['settings', 'Settings'], ['payroll', 'Payroll Dashboard'], ['paySetup', 'Salary Setup (confidential)'],
  ['payRun', 'Payroll Processing'], ['payApprove', 'Payroll Approval'], ['payslips', 'Payslips'],
  ['payReports', 'Payroll Reports'], ['paySettings', 'Payroll Settings'],
];
export const MODULE_KEYS = MODULES.map(([k]) => k);
export const LEVELS = ['none', 'view', 'edit'];

const role = (granted) => Object.fromEntries(MODULE_KEYS.map((k) => [k, granted[k] || 'none']));

export const defaultPermissions = () => ({
  'Super Admin': role(Object.fromEntries(MODULE_KEYS.map((k) => [k, 'edit']))),
  'HR Manager': role({ dashboard: 'view', live: 'view', employees: 'edit', departments: 'edit', attendance: 'edit', machines: 'view', areas: 'view', reports: 'edit', notifications: 'edit', audit: 'view', settings: 'edit', payroll: 'view', paySetup: 'edit', payRun: 'edit', payslips: 'edit', payReports: 'view', paySettings: 'view' }),
  'Payroll Admin': role({ dashboard: 'view', employees: 'view', attendance: 'view', reports: 'view', notifications: 'view', payroll: 'view', paySetup: 'view', payRun: 'edit', payslips: 'edit', payReports: 'edit', paySettings: 'edit' }),
  Management: role({ dashboard: 'view', live: 'view', employees: 'view', departments: 'view', attendance: 'view', machines: 'view', areas: 'view', reports: 'edit', notifications: 'view', payroll: 'view', payRun: 'view', payApprove: 'edit', payReports: 'edit' }),
  'Department Manager': role({ dashboard: 'view', live: 'view', employees: 'view', attendance: 'view', reports: 'edit', notifications: 'view' }),
  'Read-only User': role({ dashboard: 'view', live: 'view', attendance: 'view', reports: 'view', payReports: 'view' }),
});

/** level 'view' is satisfied by view or edit; 'edit' only by edit. */
export const allows = (perms, module, level = 'view') => {
  const p = perms?.[module] || 'none';
  return level === 'view' ? p !== 'none' : p === 'edit';
};

export const EMPLOYEE_CATEGORIES = ['Staff', 'Management', 'Supervisor', 'Worker', 'Contract Employee'];
export const DAY_STATUSES = ['Present', 'Late', 'Half Day', 'Absent', 'On Leave', 'Incomplete', 'Weekly Off', 'Holiday', 'Not Joined'];
/** Statuses that count as attended. */
export const ATTENDED = ['Present', 'Late', 'Half Day', 'Incomplete'];
export const PRESENCE = { inside: 'Inside', outside: 'Outside', verify: 'Needs verification' };
export const DIRECTION_LABEL = { IN: 'IN', OUT: 'OUT', PUNCH: 'PUNCH', UNKNOWN: 'UNKNOWN' };

export const MACHINE_TYPES = ['Fingerprint', 'Face Recognition', 'Face + Fingerprint', 'RFID Card', 'RFID Card + PIN'];
export const MACHINE_ROLES = ['Premises Gate', 'Internal'];
export const MACHINE_DIRECTIONS = ['IN', 'OUT', 'General Punch'];
/** Stored status. The displayed status adds 'Disabled' and 'Sync Pending' — see machineStatus(). */
export const MACHINE_STATUSES = ['Online', 'Offline', 'Sync Error'];
export const ZONES = ['Premises gate', 'Internal', 'Premises gate + internal'];
export const machineStatus = (m) => (!m.enabled ? 'Disabled' : m.status === 'Online' && m.backlog ? 'Sync Pending' : m.status);

export const NOTIFICATION_CATEGORIES = ['Machine Offline', 'API Synchronisation Failed', 'Late Arrival', 'Missing Punch', 'Early Departure', 'Unusual Punch Activity', 'Data Synchronisation Completed', 'Payroll'];
export const API_AUTH_TYPES = ['Bearer Token', 'API Key (Header)', 'Basic Auth', 'OAuth 2.0 Client Credentials'];
export const SYNC_FREQUENCIES = [1, 5, 10, 15, 30, 60];

export const DEFAULT_RULES = { start: '09:00', end: '18:00', grace: 10, breakMin: 60, breakMode: 'fixed', breakAfter: 5, halfDay: 4, fullDay: 8, lateFrom: 'start', earlyGrace: 0, staleMin: 30 };

/* ---- payroll vocabulary ---- */
export const PAY_TYPES = ['Monthly Fixed Salary', 'Daily Wage', 'Hourly Wage', 'Contract-based Salary'];
export const isMonthlyType = (t) => t === 'Monthly Fixed Salary' || t === 'Contract-based Salary';
export const PAY_TYPE_SHORT = { 'Monthly Fixed Salary': 'Monthly', 'Daily Wage': 'Daily wage', 'Hourly Wage': 'Hourly', 'Contract-based Salary': 'Contract' };
export const PAYMENT_METHODS = ['Bank Transfer', 'Cash', 'Cheque'];
export const BANKS = ['State Bank of India', 'HDFC Bank', 'Federal Bank', 'South Indian Bank', 'Canara Bank', 'ICICI Bank'];
export const SALARY_STATUSES = ['Active', 'On Hold'];
export const COMPONENT_BASES = { pct_gross: '% of gross', pct_basic: '% of basic', fixed: 'Fixed ₹', balance: 'Balancing amount' };
export const ADJUSTMENT_TYPES = { 'Salary Advance': 'ded', 'Loan Recovery': 'ded', 'Unpaid Leave': 'ded', 'Attendance Adjustment': 'ded', 'Other Deduction': 'ded', Bonus: 'earn', Incentive: 'earn', Reimbursement: 'earn', 'Other Earnings': 'earn', 'Arrears / Correction': 'earn' };
export const ADJUSTMENT_STATUSES = ['Draft', 'Pending Approval', 'Approved', 'Rejected'];
export const OVERTIME_STATUSES = ['Pending Review', 'Approved', 'Rejected', 'Added to Payroll'];
export const RUN_STATUSES = ['Not Generated', 'Draft', 'Calculated', 'Under Review', 'Approved', 'Processed', 'Paid'];
export const LOCKED_RUN_STATUSES = ['Approved', 'Processed', 'Paid'];
export const RECORD_STATUSES = ['Not Generated', 'Calculated', 'Needs Review', 'Approved', 'Processed', 'Paid'];

export const defaultPayrollSettings = () => ({
  period: { start: 1, end: 'Last day of month', process: 28, payDay: 1 },
  basis: 'working', paidLeave: 'paid', absent: 'lop', halfDay: 'half', weeklyOff: 'paid', holiday: 'paid', dailyHoliday: 'unpaid', incomplete: 'hold',
  late: { on: false, every: 3, days: 0.5 }, early: { on: false, every: 3, days: 0.5 },
  ot: { shift: 8, min: 30, block: 30, weekday: 1.5, holiday: 2, approval: true, cats: ['Worker', 'Supervisor', 'Contract Employee'] },
  round: 'nearest',
  // Statutory deductions stay OFF and UNVERIFIED until someone confirms the current rules.
  pf: { on: false, verified: false, rate: 12, ceiling: 15000 },
  esi: { on: false, verified: false, rate: 0.75, limit: 21000 },
  pt: { on: false, verified: false, slabs: [[11999, 0], [17999, 120], [24999, 180], [9999999, 208]] },
});

export const PASSWORD_RULE = /^(?=.*\d)(?=.*[^A-Za-z0-9]).{8,}$/;
export const PASSWORD_HINT = 'Min 8 characters with a number and a symbol';
