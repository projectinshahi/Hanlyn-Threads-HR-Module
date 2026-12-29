/** Builds the demo employees, leave and punches exactly as the prototype does. Pure: no database. */
import { dayNumber, addDays, weekday, datesBetween, monthStart, addMonths, monthOf, diffDays } from '@mrg/shared';
import { mulberry32, pick, between } from './random.js';
import { DEPARTMENTS, HOME_MACHINE, SAMPLE_NAMES, MALE_FIRST_NAMES, FEMALE_FIRST_NAMES, LAST_NAMES, FIXED_HOLIDAYS } from './masterData.js';

const pad3 = (n) => String(n).padStart(3, '0');
const ymd = (y, m, d) => `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

/** First day with attendance data: the start of last month, and always at least 31 days. */
export const windowStart = (today) => {
  const first = monthStart(addMonths(monthOf(today), -1));
  return diffDays(today, first) + 1 >= 31 ? first : addDays(today, -30);
};

export function demoHolidays(today) {
  let c = addDays(today, -9);
  if (weekday(c) === 0) c = addDays(c, -1);
  return [{ date: c, name: 'Company Foundation Day (demo)' }, ...FIXED_HOLIDAYS.map(([date, name]) => ({ date, name }))];
}

export function generatePeople(today) {
  const r = mulberry32(20261126);
  const slots = [];
  DEPARTMENTS.forEach((d) => d.mix.forEach(([des, cat, n]) => { for (let i = 0; i < n; i++) slots.push({ dept: d.code, des, cat }); }));
  for (let i = slots.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [slots[i], slots[j]] = [slots[j], slots[i]]; }
  const used = new Set(SAMPLE_NAMES); const emails = new Set();
  const newName = () => { for (;;) { const f = r() < 0.55 ? pick(r, MALE_FIRST_NAMES) : pick(r, FEMALE_FIRST_NAMES); const n = `${f} ${pick(r, LAST_NAMES)}`; if (!used.has(n)) { used.add(n); return n; } } };
  const employees = [];
  for (let i = 0; i < slots.length + 4; i++) {
    const s = slots[i] || { dept: pick(r, ['PRD', 'PRD', 'WH', 'SAL']), des: 'Helper', cat: 'Worker' };
    if (i >= slots.length) { s.des = s.dept === 'SAL' ? 'Sales Executive' : s.dept === 'WH' ? 'Loader / Packer' : 'Helper'; s.cat = s.dept === 'SAL' ? 'Staff' : 'Worker'; }
    const name = i < 10 ? SAMPLE_NAMES[i] : newName();
    let email = `${name.toLowerCase().replace(/[^a-z ]/g, '').replace(' ', '.')}@mrgarments.com`;
    if (emails.has(email)) email = email.replace('@', `${i}@`);
    emails.add(email);
    const y = 2012 + Math.floor(r() * 13); const m = Math.floor(r() * 12); const d = 1 + Math.floor(r() * 27);
    let joinDate = ymd(y, m, d);
    if (i === slots.length - 1) joinDate = addDays(today, -6); // two recent joiners
    if (i === slots.length - 2) joinDate = addDays(today, -12);
    employees.push({ _id: `MRG-EMP-${pad3(i + 1)}`, name, email, phone: `9${Math.floor(100000000 + r() * 899999999)}`, department: s.dept, designation: s.des, category: s.cat, joinDate, managerId: null, deviceUserId: String(1001 + i), status: i >= slots.length ? 'Inactive' : 'Active', machineId: HOME_MACHINE[s.dept] });
  }
  const departments = DEPARTMENTS.map((d, order) => {
    const head = employees.find((e) => e.department === d.code && e.category === 'Management' && e.status === 'Active' && (d.code !== 'MGT' || e.designation === 'Managing Director'));
    return { _id: d.code, name: d.name, headId: head?._id || null, active: true, description: '', order };
  });
  const head = Object.fromEntries(departments.map((d) => [d._id, d.headId]));
  employees.forEach((e) => { const h = head[e.department]; e.managerId = e._id === h ? (e._id === head.MGT ? null : head.MGT) : h; });
  return { employees, departments };
}

/** @returns {{ punches: {id,employee,machineId,date,minute,rawState}[], leaves: {employeeId,date,type}[] }} */
export function generatePunches(employees, today) {
  const punches = []; const leaves = [];
  let seq = 1;
  const days = datesBetween(windowStart(today), today);
  const holidays = new Set(demoHolidays(today).map((h) => h.date));
  const nightDate = addDays(today, -3); let nightWorker = false;
  employees.forEach((e, ei) => {
    for (const date of days) {
      if (date < e.joinDate || weekday(date) === 0 || holidays.has(date)) continue;
      const r = mulberry32((ei + 1) * 7919 + dayNumber(date) * 104729 + 17);
      const roll = r();
      if (e.status === 'Inactive' && date > addDays(today, -20)) continue;
      if (roll < 0.05) { leaves.push({ employeeId: e._id, date, type: leaveType(e._id, date) }); continue; }
      if (roll < 0.16) continue; // absent
      const worker = ['Worker', 'Contract Employee', 'Supervisor'].includes(e.category) && ['PRD', 'QC'].includes(e.department);
      const gate = e.department === 'WH' ? 'MRG-004' : 'MRG-001';
      const entry = worker ? 'MRG-006' : gate; const exit = gate; const home = e.machineId;
      const x = r(); let arrive;
      if (e.category === 'Management') arrive = between(r, 525, 565);
      else if (x < 0.075) arrive = between(r, 551, 595); // late
      else if (x < 0.15) arrive = between(r, 541, 555); // around the grace limit
      else arrive = between(r, 512, 540);
      const outs = [];
      if (e.department === 'SAL' && r() < 0.62) outs.push([between(r, 630, 690), between(r, 840, 900)]); // field visit
      else {
        if (r() < 0.34) outs.push([between(r, 775, 795), between(r, 820, 845)]);
        if (e.department === 'WH' && r() < 0.28) outs.push([between(r, 900, 935), between(r, 955, 1000)]);
        else if (r() < 0.2) outs.push([between(r, 905, 935), between(r, 942, 975)]);
      }
      const y = r(); let leaveAt;
      if (y < 0.022) leaveAt = between(r, 780, 810);
      else if (y < 0.085) leaveAt = between(r, 975, 1060);
      else if (worker && y < 0.2) leaveAt = between(r, 1150, 1235); // possible overtime
      else leaveAt = between(r, 1080, 1115);
      const list = [];
      const add = (machineId, m, rawState) => list.push({ id: `EV${seq++}`, employee: e, machineId, date, minute: Math.round(m * 10) / 10, rawState });
      add(entry, arrive, 'IN');
      if (r() < 0.012) list.push({ ...list[0], id: `EV${seq++}`, minute: list[0].minute + 0.3 }); // device sent it twice
      if (home !== entry && home !== gate) add(home, arrive + between(r, 3, 12), null);
      if (r() < 0.28) { const other = pick(r, ['MRG-003', 'MRG-002', 'MRG-007']); if (other !== home) add(other, between(r, 640, 710), null); }
      if (r() < 0.012) add(entry, between(r, 600, 620), 'IN'); // double IN
      let last = arrive;
      outs.sort((a, b) => a[0] - b[0]).forEach(([o, i]) => {
        if (o > last + 20 && i < leaveAt - 10) {
          add(exit, o, 'OUT');
          add(entry, i, exit === entry && r() < 0.008 ? null : 'IN');
          if (home !== entry && home !== gate && r() < 0.5) add(home, i + between(r, 2, 8), null);
          last = i;
        }
      });
      const forgot = r() < 0.025; const ambiguous = r() < 0.007;
      if (!forgot) add(exit, leaveAt, ambiguous ? null : 'OUT');
      if (ei === 37 && date === nightDate) nightWorker = true;
      punches.push(...list);
    }
  });
  if (nightWorker) punches.push({ id: `EV${seq++}`, employee: employees[37], machineId: 'MRG-001', date: nightDate, minute: 134, rawState: 'IN' }); // unusual 02:14 AM punch
  return { punches, leaves };
}

/** Demo rule: about 70% of leave is paid. */
function leaveType(employeeId, date) {
  const n = +employeeId.replace(/\D/g, '') || 1;
  return mulberry32(n * 31337 + dayNumber(date) * 7)() < 0.7 ? 'Paid Leave' : 'Unpaid Leave';
}
