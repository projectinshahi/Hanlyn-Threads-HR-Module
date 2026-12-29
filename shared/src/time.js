/**
 * Factory time is always IST (UTC+05:30, no daylight saving), wherever the server or browser runs.
 *   date    'YYYY-MM-DD'   a factory calendar day
 *   month   'YYYY-MM'
 *   minute  0..1439.9      minutes after IST midnight, may have one decimal
 *   instant ISO-8601 UTC   an exact moment
 */
export const TZ_OFFSET_MIN = 330;
export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DAY_MS = 864e5;
export const pad = (n) => String(n).padStart(2, '0');

export const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && dateOfDayNumber(dayNumber(s)) === s;
export const isMonth = (s) => typeof s === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(s);

/** Whole days since 1970-01-01. */
export const dayNumber = (date) => Math.round(Date.parse(`${date}T00:00:00Z`) / DAY_MS);
export const dateOfDayNumber = (n) => new Date(n * DAY_MS).toISOString().slice(0, 10);
export const addDays = (date, n) => dateOfDayNumber(dayNumber(date) + n);
export const diffDays = (a, b) => dayNumber(a) - dayNumber(b);
export const weekday = (date) => new Date(`${date}T00:00:00Z`).getUTCDay();
export const datesBetween = (from, to) => {
  const out = [];
  for (let n = dayNumber(from), e = dayNumber(to); n <= e; n++) out.push(dateOfDayNumber(n));
  return out;
};

export const monthOf = (date) => date.slice(0, 7);
export const addMonths = (month, n) => {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
};
export const monthStart = (month) => `${month}-01`;
export const monthEnd = (month) => addDays(monthStart(addMonths(month, 1)), -1);
export const monthDates = (month) => datesBetween(monthStart(month), monthEnd(month));

/** instant (Date | ISO | ms) -> { date, minute } in IST */
export const toFactory = (instant) => {
  const ms = new Date(instant).getTime() + TZ_OFFSET_MIN * 6e4;
  const n = Math.floor(ms / DAY_MS);
  return { date: dateOfDayNumber(n), minute: Math.round(((ms - n * DAY_MS) / 6e4) * 1000) / 1000 };
};
/** (date, minute) in IST -> Date */
export const fromFactory = (date, minute = 0) => new Date(dayNumber(date) * DAY_MS + Math.round(minute * 6e4) - TZ_OFFSET_MIN * 6e4);

/** 'HH:mm' <-> minutes */
export const hm = (s) => { const [h, m] = String(s).split(':').map(Number); return h * 60 + (m || 0); };
export const toHm = (m) => `${pad(Math.floor(m / 60))}:${pad(Math.floor(m % 60))}`;

/* ---- display ---- */
export const fmtDate = (d) => { if (!d) return '—'; const [y, m, x] = d.split('-'); return `${x} ${MONTHS[m - 1]} ${y}`; };
export const fmtDayMonth = (d) => fmtDate(d).slice(0, 6);
export const fmtTime = (m) => {
  if (m == null || Number.isNaN(m)) return '—';
  const x = Math.floor(m); const h = Math.floor(x / 60) % 24;
  return `${pad(h % 12 || 12)}:${pad(x % 60)} ${h >= 12 ? 'PM' : 'AM'}`;
};
/** Minutes as hours with two decimals. Sums carry tiny float errors, which must not decide a tie like 137.045 h: ties round up. */
export const hoursOf = (minutes) => Math.round(Number(((minutes * 100) / 60).toFixed(6))) / 100;
export const fmtDur = (m) => {
  if (m == null || Number.isNaN(m)) return '—';
  const r = Math.round(m); const a = Math.abs(r);
  return `${r < 0 ? '-' : ''}${Math.floor(a / 60)}h ${pad(a % 60)}m`;
};
export const fmtStamp = (instant) => { if (!instant) return '—'; const { date, minute } = toFactory(instant); return `${fmtDate(date)}, ${fmtTime(minute)}`; };
export const fmtStampTime = (instant) => (instant ? fmtTime(toFactory(instant).minute) : '—');
export const fmtMonth = (mk) => { const [y, m] = mk.split('-').map(Number); return `${MONTHS_LONG[m - 1]} ${y}`; };
export const fmtMonthShort = (mk) => { const [y, m] = mk.split('-').map(Number); return `${MONTHS[m - 1]} ${y}`; };
