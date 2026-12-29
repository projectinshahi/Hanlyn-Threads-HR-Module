/**
 * Runs the ORIGINAL prototype code (prototype.html) in Node at a fixed date and
 * records what it calculates. The server is tested against these figures.
 *   npm run golden
 */
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

process.env.TZ = 'Asia/Kolkata';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const FIXED = '2026-12-29T15:40:00+05:30';

export function runPrototype(fixed = FIXED) {
  const html = fs.readFileSync(path.join(root, 'prototype.html'), 'utf8');
  let src = html.slice(html.lastIndexOf('<script>') + 8, html.lastIndexOf('</script>'));
  const end = src.lastIndexOf('})();');
  src = `${src.slice(0, end)}
    globalThis.__P={S,TI,NDAYS,EV,EVBY,LEAVE,EMP,dayDate,dkey,dayIdx,monthDates,calc,summary,empMonth,isWorkDay,leaveType,edir,
      insideAt,payAtt,payRecord,payRecords,payTotals,payMissing,payCompute,salaryFor,compsFor,inWords,persist,invalidate,PCACHE_reset(){PCACHE={k:'',m:{}}},
      P1_MK,P2_MK,CUR_MK,snapRecord,runOf,buildReport,buildPayReport,DEFAULT_PERMS,MODULES,ROLES,NOWT,received};\n${src.slice(end)}`;
  const ms = Date.parse(fixed);
  const RealDate = Date;
  class FakeDate extends RealDate {
    constructor(...a) { if (a.length) super(...a); else super(ms); }
    static now() { return ms; }
  }
  const el = () => new Proxy(function () {}, {
    get: (t, k) => (k === 'dataset' || k === 'style' ? {} : k === 'classList' ? { add() {}, remove() {}, toggle() {} }
      : k === 'innerHTML' || k === 'value' || k === 'id' ? '' : k === Symbol.toPrimitive ? () => '' : () => null),
    set: () => true, apply: () => null,
  });
  const errors = [];
  const ctx = {
    Date: FakeDate, console: { ...console, error: (e) => errors.push(e) }, setTimeout() {}, setInterval() {}, matchMedia: () => ({ matches: false }),
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, sessionStorage: { getItem: () => null, setItem() {} },
    location: { hash: '', reload() {} }, innerWidth: 1400,
  };
  ctx.window = ctx; ctx.globalThis = ctx; ctx.addEventListener = () => {}; ctx.scrollTo = () => {};
  ctx.document = { querySelector: () => null, querySelectorAll: () => [], getElementById: el, createElement: el, addEventListener() {}, documentElement: { dataset: {} }, body: el(), activeElement: null };
  vm.runInNewContext(src, ctx, { filename: 'prototype.js' });
  if (errors.length) throw errors[0];
  return ctx.__P;
}

/** Compact, comparable day record: absolute dates instead of day indexes. */
const day = (P, r) => ({
  s: r.status, i: r.firstIn, o: r.lastOut, p: r.punches, in: r.inside, n: r.net, im: r.inM, om: r.outM, pr: r.pairs.map((x) => [x.a, x.b, x.am, x.bm]), l: r.lateBy, e: r.earlyBy,
  f: r.flags.map((x) => [x.type, x.msg, x.t, x.m]), st: r.state, op: r.open ? [r.open.since, r.open.m] : null, le: r.lastEv ? [r.lastEv.t, r.lastEv.m, P.edir(r.lastEv)] : null, dl: r.delayed || undefined, pv: r.provisional || undefined,
});

function main() {
  const P = runPrototype();
  const { S, TI, NDAYS } = P;
  const key = (d) => P.dkey(P.dayDate(d));
  const records = {};
  for (const e of S.emps) {
    records[e.id] = {};
    for (let d = 0; d < NDAYS; d++) records[e.id][key(d)] = day(P, P.calc(e.id, d));
  }
  const summaries = {};
  for (let d = 0; d < NDAYS; d++) { const { recs, ...s } = P.summary(d); summaries[key(d)] = { ...s, work: P.isWorkDay(d) }; }
  const strip = (r) => { const { calcAt, snapAt, rules, ...x } = r; return x; };
  const payroll = {};
  for (const mk of [P.P2_MK, P.P1_MK, P.CUR_MK]) {
    const recs = P.payRecords(mk);
    payroll[mk] = { status: S.pay.runs[mk]?.status || 'Not Generated', totals: P.payTotals(recs), missing: P.payMissing(mk).map((e) => e.id), records: recs.map(strip) };
  }
  const overtime = {};
  for (const e of S.emps) {
    if (e.status !== 'Active') continue;
    for (const mk of [P.P1_MK, P.CUR_MK]) for (const o of P.payAtt(e.id, mk).ot) overtime[`${e.id}|${key(o.d)}`] = { pot: o.pot, holiday: o.holiday, exit: o.exit, st: o.st, appr: o.appr, rem: o.rem };
  }
  const re = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => { const [e, d] = k.split('|'); return [`${e}|${key(+d)}`, v]; }));
  const master = {
    employees: S.emps, departments: S.depts, areas: S.areas, machines: S.machines, rules: S.rules, permissions: S.perms,
    users: S.users.map(({ pw, ...u }) => u), leaves: [...P.LEAVE].map((k) => { const [e, d] = k.split('|'); return [e, key(+d), P.leaveType(e, +d)]; }),
    eventCount: P.EV.length,
    events: P.EV.map((v) => [v.id, v.e, v.m, key(v.d), v.t, v.st, v.dup ? 1 : 0]),
  };
  const out = path.join(root, 'server/test/fixtures');
  const w = (n, o) => { fs.writeFileSync(path.join(out, n), JSON.stringify(o)); console.log(n, (fs.statSync(path.join(out, n)).size / 1024).toFixed(0) + ' KB'); };
  w('golden-master.json', { fixed: FIXED, today: key(TI), from: key(0), ...master });
  w('golden-attendance.json', { fixed: FIXED, today: key(TI), records, summaries });
  w('golden-payroll.json', { fixed: FIXED, cfg: S.pay.cfg, templates: S.pay.tpl, salaries: S.pay.sal, adjustments: S.pay.adj, overtime, reviews: re(S.reviews), payroll });
  w('golden-system.json', { fixed: FIXED, dayOfAbs0: key(0), syncLogs: S.syncLogs, notifications: S.notifs, audit: S.audit, api: S.api });
  const t = summaries[key(TI)];
  console.log(`today ${key(TI)} window from ${key(0)}: ${P.EV.length} events; inside ${t.inside}/${t.total}, present ${t.present}, late ${t.late}, absent ${t.absent}, incomplete ${t.incomplete}`);
  for (const mk in payroll) console.log(mk, payroll[mk].status, payroll[mk].totals.n, 'records, net', payroll[mk].totals.net, 'review', payroll[mk].totals.review, 'missing', payroll[mk].missing.length);
}
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) main();
