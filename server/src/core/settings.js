import { AttendanceRules, PayrollSettings } from '../models/index.js';

const load = async (Model) => (await Model.findById('default').lean()) || (await Model.create({ _id: 'default' })).toObject();
/** Attendance rules, including weeklyOff and holidays. */
export const getRules = () => load(AttendanceRules);
export const getPayrollSettings = () => load(PayrollSettings);
