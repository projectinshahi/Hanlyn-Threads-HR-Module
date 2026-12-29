/** Every page: path, title, navigation group, permission module, icon, component. */
import { lazy } from 'react';

const p = (path, title, group, module, icon, load, extra) => ({ path, title, group, module, icon, Component: lazy(load), ...extra });

export const PAGES = [
  p('/dashboard', 'Dashboard', 'Overview', 'dashboard', 'dash', () => import('../features/dashboard/DashboardPage.jsx')),
  p('/live', 'Live Presence', 'Overview', 'live', 'live', () => import('../features/live/LivePage.jsx')),
  p('/employees', 'Employees', 'Workforce', 'employees', 'users', () => import('../features/employees/EmployeesPage.jsx')),
  p('/departments', 'Departments', 'Workforce', 'departments', 'bld', () => import('../features/departments/DepartmentsPage.jsx')),
  p('/attendance/daily', 'Daily Attendance', 'Attendance', 'attendance', 'clip', () => import('../features/attendance/DailyPage.jsx')),
  p('/attendance/monthly', 'Monthly Attendance', 'Attendance', 'attendance', 'calg', () => import('../features/attendance/MonthlyPage.jsx')),
  p('/attendance/calendar', 'Attendance Calendar', 'Attendance', 'attendance', 'cal', () => import('../features/attendance/CalendarPage.jsx')),
  p('/attendance/late', 'Late Arrivals', 'Attendance', 'attendance', 'clock', () => import('../features/attendance/LatePage.jsx')),
  p('/attendance/early', 'Early Departures', 'Attendance', 'attendance', 'out', () => import('../features/attendance/EarlyPage.jsx')),
  p('/attendance/incomplete', 'Incomplete Punches', 'Attendance', 'attendance', 'warn', () => import('../features/attendance/IncompletePage.jsx')),
  p('/machines', 'Machines & Devices', 'Devices', 'machines', 'mach', () => import('../features/machines/MachinesPage.jsx')),
  p('/areas', 'Areas', 'Devices', 'areas', 'pin', () => import('../features/areas/AreasPage.jsx')),
  p('/reports', 'Reports', 'Analytics', 'reports', 'chart', () => import('../features/reports/ReportsPage.jsx')),
  p('/payroll', 'Payroll Dashboard', 'Payroll', 'payroll', 'dash', () => import('../features/payroll/PayrollDashboardPage.jsx')),
  p('/payroll/structure', 'Salary Structure', 'Payroll', 'paySetup', 'layers', () => import('../features/payroll/StructurePage.jsx')),
  p('/payroll/salaries', 'Employee Salary Setup', 'Payroll', 'paySetup', 'user', () => import('../features/payroll/SalariesPage.jsx')),
  p('/payroll/run', 'Monthly Payroll Processing', 'Payroll', 'payRun', 'file', () => import('../features/payroll/RunPage.jsx')),
  p('/payroll/calculation', 'Attendance & Salary Calculation', 'Payroll', 'payRun', 'calg', () => import('../features/payroll/CalculationPage.jsx')),
  p('/payroll/overtime', 'Overtime Management', 'Payroll', 'payRun', 'timer', () => import('../features/payroll/OvertimePage.jsx')),
  p('/payroll/adjustments', 'Deductions & Adjustments', 'Payroll', 'payRun', 'edit', () => import('../features/payroll/AdjustmentsPage.jsx')),
  p('/payroll/payslips', 'Payslips', 'Payroll', 'payslips', 'clip', () => import('../features/payroll/PayslipsPage.jsx')),
  p('/payroll/reports', 'Payroll Reports', 'Payroll', 'payReports', 'chart', () => import('../features/payroll/PayrollReportsPage.jsx')),
  p('/payroll/settings', 'Payroll Settings', 'Payroll', 'paySettings', 'set', () => import('../features/payroll/PayrollSettingsPage.jsx')),
  p('/notifications', 'Notifications', 'System', 'notifications', 'bell', () => import('../features/notifications/NotificationsPage.jsx')),
  p('/integration', 'API Integration', 'System', 'integration', 'plug', () => import('../features/integration/IntegrationPage.jsx')),
  p('/users', 'User Management', 'System', 'users', 'shield', () => import('../features/users/UsersPage.jsx')),
  p('/audit', 'Audit Logs', 'System', 'audit', 'file', () => import('../features/audit/AuditPage.jsx')),
  p('/settings', 'Settings', 'System', 'settings', 'set', () => import('../features/settings/SettingsPage.jsx')),
  p('/profile', 'My Profile', 'Profile', null, 'user', () => import('../features/profile/ProfilePage.jsx')),
  // Detail pages: not in the menu; `parent` is the menu entry to highlight.
  p('/employees/:id', 'Employee', 'Workforce', 'employees', 'user', () => import('../features/employees/EmployeePage.jsx'), { parent: '/employees', alsoAllowedBy: 'attendance' }),
  p('/machines/:id', 'Machine', 'Devices', 'machines', 'mach', () => import('../features/machines/MachinePage.jsx'), { parent: '/machines' }),
];
export const GROUPS = ['Overview', 'Workforce', 'Attendance', 'Devices', 'Analytics', 'Payroll', 'System', 'Profile'];
export const canOpen = (page, can) => !page.module || can(page.module) || (!!page.alsoAllowedBy && can(page.alsoAllowedBy));
/** First page this role can open. */
export const homePath = (can) => PAGES.find((x) => canOpen(x, can)).path;
