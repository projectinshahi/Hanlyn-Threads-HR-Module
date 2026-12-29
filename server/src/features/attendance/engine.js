/**
 * THE attendance calculation. Pure functions: no database, no clock, no caching.
 * Part C writes the bodies. Signatures are fixed in CONTRACTS.md, section "Attendance engine".
 */
import { weekday } from '@mrg/shared';
import { todo } from '../../core/stub.js';

export const eventDirection = (punch, machine) => (machine?.role !== 'Premises Gate' ? 'PUNCH' : machine.direction !== 'General Punch' ? machine.direction : punch.rawState || 'UNKNOWN');
export const markDuplicates = todo('markDuplicates', 'C');
export const holidayOn = (date, rules) => rules.holidays.find((h) => h.date === date) || null;
export const isWorkDay = (date, rules) => !rules.weeklyOff.includes(weekday(date)) && !holidayOn(date, rules);
export const breakDeduction = (inside, outside, rules) => (inside <= rules.breakAfter * 60 ? 0 : rules.breakMode === 'fixed' ? rules.breakMin : Math.max(0, rules.breakMin - outside));
export const calcDay = todo('calcDay', 'C');
export const isInsideAt = todo('isInsideAt', 'C');
export const buildTimeline = todo('buildTimeline', 'C');
export const summarise = todo('summarise', 'C');
export const summariseEmployee = todo('summariseEmployee', 'C');
