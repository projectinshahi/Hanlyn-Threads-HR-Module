/**
 * THE attendance calculation. Pure functions: no database, no clock, no caching.
 * Rules and signatures: CONTRACTS.md, section "Attendance engine".
 */
import { ATTENDED, fmtTime, hm, machineStatus, weekday } from '@mrg/shared';

const isGate = (machine) => machine?.role === 'Premises Gate';
const nameOf = (machines, id) => machines.get(id)?.name || id;
/** Punch times have decimals; without this 780.1 − 540.1 is not exactly 240. */
const tidy = (minutes) => Math.round(minutes * 1000) / 1000;

export const eventDirection = (punch, machine) => (!isGate(machine) ? 'PUNCH' : machine.direction !== 'General Punch' ? machine.direction : punch.rawState || 'UNKNOWN');

/** Works day by day: a day belongs to its calendar date. */
export function markDuplicates(punches) {
  const lastKept = new Map();
  return [...punches].sort((a, b) => (a.date === b.date ? a.minute - b.minute : a.date < b.date ? -1 : 1)).map((p) => {
    // Punches of unknown device users have no employee; their device ID keeps them apart.
    const key = `${p.date}|${p.employeeId ?? `device ${p.deviceUserId}`}|${p.machineId}|${p.rawState ?? ''}`;
    const duplicate = lastKept.has(key) && tidy(p.minute - lastKept.get(key)) <= 1;
    if (!duplicate) lastKept.set(key, p.minute);
    return { ...p, duplicate };
  });
}

export const holidayOn = (date, rules) => rules.holidays.find((h) => h.date === date) || null;
export const isWorkDay = (date, rules) => !rules.weeklyOff.includes(weekday(date)) && !holidayOn(date, rules);
export const breakDeduction = (inside, outside, rules) => (inside <= rules.breakAfter * 60 ? 0 : rules.breakMode === 'fixed' ? rules.breakMin : Math.max(0, rules.breakMin - outside));

/** Punches that had happened by `now`, in time order, with `direction` and `duplicate`. */
function readPunches(punches, machines, now) {
  return markDuplicates(punches.filter((p) => p.date < now.date || (p.date === now.date && p.minute <= now.minute)))
    .map((p) => ({ ...p, direction: eventDirection(p, machines.get(p.machineId)) }));
}

/** Walks through the gate punches and pairs each IN with the next OUT. */
function pairStays(events, machines) {
  const pairs = []; const flags = [];
  let stay = null; let firstIn = null; let lastOut = null;
  const flag = (type, message, p) => flags.push({ type, message, minute: p.minute, machineId: p.machineId });
  for (const p of events) {
    if (p.direction === 'UNKNOWN') flag('Ambiguous punch', `Punch at ${nameOf(machines, p.machineId)} without IN/OUT state`, p);
    if (p.direction === 'IN') {
      if (stay) flag('Missing OUT', `Second IN at ${fmtTime(p.minute)} without an OUT after ${fmtTime(stay.minute)}`, p);
      stay = p; firstIn ??= p;
    }
    if (p.direction === 'OUT') {
      if (!stay) { flag('Missing IN', `OUT at ${fmtTime(p.minute)} without a matching IN`, p); continue; }
      pairs.push({ in: stay.minute, out: p.minute, minutes: tidy(p.minute - stay.minute), inMachineId: stay.machineId, outMachineId: p.machineId });
      stay = null; lastOut = p;
    }
  }
  return { pairs, flags, stay, firstIn, lastOut };
}

function statusWithoutPunches(date, leaveType, rules) {
  if (leaveType) return 'On Leave';
  if (rules.weeklyOff.includes(weekday(date))) return 'Weekly Off';
  return holidayOn(date, rules) ? 'Holiday' : 'Absent';
}

export function calcDay({ employee, date, punches, machines, rules, leaveType = null, now }) {
  const record = {
    employeeId: employee._id ?? employee.id, date, status: 'Absent', leaveType: null, punches: 0,
    firstIn: null, firstInMachineId: null, lastOut: null, lastOutMachineId: null, insideMinutes: null, netMinutes: null, lateBy: 0, earlyBy: 0,
    provisional: false, delayed: false, state: 'outside', open: null, lastEvent: null, flags: [], pairs: [],
  };
  if (date < employee.joinDate) return { ...record, status: 'Not Joined' };

  const events = readPunches(punches, machines, now).filter((p) => !p.duplicate);
  if (!events.length) {
    const status = statusWithoutPunches(date, leaveType, rules);
    return { ...record, status, leaveType: status === 'On Leave' ? leaveType : null };
  }

  const today = date === now.date; const start = hm(rules.start); const end = hm(rules.end);
  const { pairs, flags, stay, firstIn, lastOut } = pairStays(events, machines);
  if (stay && !today) flags.push({ type: 'Missing OUT', message: `No OUT punch after IN at ${fmtTime(stay.minute)}`, minute: stay.minute, machineId: stay.machineId });
  if (!firstIn && !flags.length) flags.push({ type: 'No gate punch', message: 'Only internal checkpoint punches — premises entry not recorded', minute: events[0].minute, machineId: events[0].machineId });

  const last = events.at(-1);
  Object.assign(record, {
    punches: events.length, pairs, flags,
    firstIn: firstIn?.minute ?? null, firstInMachineId: firstIn?.machineId ?? null, lastOut: lastOut?.minute ?? null, lastOutMachineId: lastOut?.machineId ?? null,
    lastEvent: { minute: last.minute, machineId: last.machineId, direction: last.direction },
    open: stay && today ? { since: stay.minute, machineId: stay.machineId } : null,
    delayed: today && events.some((p) => { const m = machines.get(p.machineId); return isGate(m) && machineStatus(m) !== 'Online'; }),
  });
  const { open } = record;

  if (firstIn && firstIn.minute > start + rules.grace) record.lateBy = tidy(firstIn.minute - (rules.lateFrom === 'grace' ? start + rules.grace : start));
  if (!flags.length) {
    const closed = pairs.reduce((sum, p) => sum + p.minutes, 0);
    const outside = tidy((open ? open.since : lastOut.minute) - firstIn.minute - closed);
    record.insideMinutes = tidy(closed + (open ? now.minute - open.since : 0));
    record.netMinutes = tidy(record.insideMinutes - breakDeduction(record.insideMinutes, outside, rules));
    record.provisional = !!open;
    if (!open && lastOut.minute < end - rules.earlyGrace) record.earlyBy = tidy(end - lastOut.minute);
  }

  record.status = flags.length ? 'Incomplete' : !open && record.netMinutes < rules.halfDay * 60 ? 'Half Day' : record.lateBy ? 'Late' : 'Present';
  if (today) record.state = flags.length ? 'verify' : open ? 'inside' : 'outside';
  return record;
}

/** One person's punches of one day: were they inside at that minute? */
export function isInsideAt(punches, machines, minute) {
  let inside = false;
  for (const p of markDuplicates(punches)) {
    if (p.minute > minute) break;
    if (p.duplicate) continue;
    const direction = eventDirection(p, machines.get(p.machineId));
    if (direction === 'IN') inside = true;
    if (direction === 'OUT') inside = false;
  }
  return inside;
}

export function buildTimeline({ record, punches, machines, now }) {
  const items = []; let last = null; // last gate punch with a known direction
  for (const p of readPunches(punches, machines, now)) {
    const counts = !p.duplicate && (p.direction === 'IN' || p.direction === 'OUT');
    if (counts && last) {
      if (last.direction === p.direction) items.push({ kind: 'unpaired', from: last.direction, to: p.direction });
      else items.push({ kind: p.direction === 'OUT' ? 'inside' : 'outside', minutes: tidy(p.minute - last.minute) });
    }
    items.push({ kind: 'punch', minute: p.minute, machineId: p.machineId, eventId: p.deviceEventId, direction: p.direction, duplicate: p.duplicate });
    if (counts) last = p;
  }
  if (record.open) items.push({ kind: 'open', minutes: tidy(now.minute - record.open.since) });
  else if (record.date < now.date && last?.direction === 'IN') items.push({ kind: 'noOut' });
  return items;
}

const isLate = (r) => r.lateBy > 0 && r.status !== 'Incomplete';
const average = (values) => (values.length ? tidy(values.reduce((a, b) => a + b, 0)) / values.length : null);
const counter = (records) => (test) => records.filter(test).length;

export function summarise(records, date, rules) {
  const people = records.filter((r) => r.status !== 'Not Joined'); const count = counter(people);
  const present = count((r) => ATTENDED.includes(r.status));
  return {
    date, workDay: isWorkDay(date, rules), total: people.length, present,
    late: count(isLate), absent: count((r) => r.status === 'Absent'), leave: count((r) => r.status === 'On Leave'), half: count((r) => r.status === 'Half Day'),
    incomplete: count((r) => r.status === 'Incomplete'), early: count((r) => r.earlyBy > 0),
    inside: count((r) => r.state === 'inside'), outside: count((r) => r.state === 'outside'), verify: count((r) => r.state === 'verify'),
    averageNet: average(people.filter((r) => r.netMinutes != null).map((r) => r.netMinutes)),
    attendancePct: people.length ? (present / people.length) * 100 : 0,
  };
}

/** Figures of a day still in progress are left out of the hours, as in the prototype. */
export function summariseEmployee(records, rules) {
  const joined = records.filter((r) => r.status !== 'Not Joined');
  const work = joined.filter((r) => isWorkDay(r.date, rules)); const count = counter(work);
  const finished = joined.filter((r) => r.netMinutes != null && !r.provisional);
  const net = finished.filter((r) => isWorkDay(r.date, rules)).map((r) => r.netMinutes);
  const present = count((r) => ATTENDED.includes(r.status)); const half = count((r) => r.status === 'Half Day');
  return {
    employeeId: records[0]?.employeeId ?? null, workDays: work.length, present,
    absent: count((r) => r.status === 'Absent'), leave: count((r) => r.status === 'On Leave'), late: count(isLate), early: count((r) => r.earlyBy > 0), half,
    incomplete: count((r) => r.status === 'Incomplete'), daysCounted: net.length, averageNet: average(net),
    attendancePct: work.length ? ((present - half * 0.5) / work.length) * 100 : 0,
    totalInside: tidy(finished.reduce((sum, r) => sum + r.insideMinutes, 0)), totalNet: tidy(finished.reduce((sum, r) => sum + r.netMinutes, 0)),
  };
}
