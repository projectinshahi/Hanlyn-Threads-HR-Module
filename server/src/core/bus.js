/**
 * Tells caches that data changed, without features importing each other.
 *   changed('attendance')  after changing punches, employees, machines, rules, leave or reviews
 *   changed('payroll')     after changing salaries, templates, adjustments, overtime or payroll settings
 */
import { EventEmitter } from 'node:events';

const bus = new EventEmitter();
bus.setMaxListeners(50);
export const changed = (topic) => bus.emit(topic);
export const onChanged = (topic, fn) => { bus.on(topic, fn); };
