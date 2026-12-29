/** Attendance: every page in light, dark and on a phone, then the main flows. */
import fs from 'node:fs';
import { Employee, AttendanceReview, PunchEvent } from '../../server/src/models/index.js';

const PAGES = { daily: 'Daily Attendance', monthly: 'Monthly Attendance', calendar: 'Attendance Calendar', late: 'Late Arrivals', early: 'Early Departures', incomplete: 'Incomplete Punches' };
const overflow = (p) => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const count = (p, selector) => p.locator(selector).count();
/** The employee list belongs to part B. Until that is merged, answer in its place. */
const withEmployeeList = async (page) => page.route('**/api/employees/options', async (route) => {
  const real = await route.fetch(); if (real.ok()) return route.fulfill({ response: real });
  const rows = (await Employee.find().sort('name').lean()).map((e) => ({ id: e._id, name: e.name, department: e.department, designation: e.designation, category: e.category, status: e.status }));
  return route.fulfill({ json: { rows } });
});
const open = async (app, who, path, options) => { const page = await app.open(who, { ...options, path: '/profile' }); await withEmployeeList(page); await page.goto(app.url + path); await page.waitForLoadState('networkidle'); return page; };

export default async function run(app, check) {
  for (const [look, options] of [['light', {}], ['dark', { dark: true }], ['phone', { mobile: true }]]) {
    await Promise.all(Object.entries(PAGES).map(async ([key, title]) => {
      const page = await open(app, 'hr', `/attendance/${key}`, options); await page.locator(key === 'calendar' ? '.cal button' : 'table.t tbody tr.click').first().waitFor();
      check(`${key} ${look}: title`, await page.getByRole('heading', { name: title, exact: true }).isVisible());
      check(`${key} ${look}: no sideways scrolling`, (await overflow(page)) <= 0, String(await overflow(page)));
      await check.shot(page, `attendance-${key}-${look}`); await page.context().close();
    }));
  }

  const daily = await open(app, 'hr', '/attendance/daily');
  check('daily: all people counted', await daily.getByRole('button', { name: 'All 248' }).isVisible()); check('daily: present (all)', await daily.getByRole('button', { name: 'Present (all) 210' }).isVisible());
  await daily.getByRole('button', { name: /^Absent/ }).click(); check('daily: status in the address', daily.url().endsWith('status=Absent')); await daily.locator('.pager', { hasText: 'of 21' }).waitFor(); check('daily: 21 absent', true);
  await daily.getByRole('button', { name: /^All/ }).click(); await daily.getByPlaceholder('Employee name or ID').pressSequentially('mrg-emp-001'); await daily.locator('.pager', { hasText: 'of 1Rows' }).waitFor();
  check('daily: search keeps every letter typed', (await daily.getByPlaceholder('Employee name or ID').inputValue()) === 'mrg-emp-001'); await daily.locator('table.t tbody tr').first().click();
  await daily.locator('.modal .tli').first().waitFor(); check('day pop-up: timeline and explanation', (await count(daily, '.modal .tli')) === 5 && (await daily.locator('.modal').innerText()).includes('Inside now')); await check.shot(daily, 'attendance-day');
  check('day pop-up: no way to edit a punch', (await count(daily, '.modal input, .modal select, .modal textarea')) === 0); await daily.keyboard.press('Escape');
  const [file] = await Promise.all([daily.waitForEvent('download'), daily.getByRole('button', { name: 'CSV' }).click()]); const csv = fs.readFileSync(await file.path(), 'utf8');
  check('daily: CSV holds the filtered rows', file.suggestedFilename().startsWith('Daily_Attendance_2026-12-29') && csv.trim().split('\r\n').length === 2 && csv.includes('MRG-EMP-001'), csv.slice(0, 200));
  await daily.getByLabel('Date', { exact: true }).fill('2026-12-25'); await daily.getByText('is a holiday (Christmas)').waitFor(); check('daily: explains the holiday', true);

  const cal = await open(app, 'hr', '/attendance/calendar'); await cal.getByTitle('29 Dec 2026').click(); await cal.locator('.modal .hrow').first().waitFor(); await check.shot(cal, 'attendance-calendar-day');
  check('calendar: day totals', (await cal.locator('.modal').innerText()).includes('84.7%')); await cal.getByText('Open daily register').click(); await cal.waitForURL('**/attendance/daily?date=2026-12-29'); check('calendar: opens the register', !(await count(cal, '.modal')));
  await cal.goBack(); await cal.getByLabel('Employee', { exact: true }).selectOption('MRG-EMP-001'); await cal.getByText('Weekly Off').first().waitFor(); await check.shot(cal, 'attendance-calendar-employee');
  const color = (title) => cal.getByTitle(title).evaluate((e) => getComputedStyle(e).backgroundColor); check('calendar: squares are coloured', new Set([await color('01 Dec 2026'), await color('02 Dec 2026'), await color('06 Dec 2026'), await color('18 Dec 2026')]).size === 4);
  await cal.getByLabel('Month').selectOption('2026-11'); await cal.getByTitle('02 Nov 2026').click(); await cal.locator('.modal .stat4').waitFor(); check('calendar: employee day', (await cal.locator('.modal h3').innerText()).endsWith('02 Nov 2026'));

  const late = await open(app, 'hr', '/attendance/late?from=2026-12-01&to=2026-12-29'); const durations = await late.locator('table.t tbody td:nth-child(5)').allInnerTexts(); check('late: longest first', durations.length === 10 && [...durations].sort().reverse().join() === durations.join(), durations.join());
  await late.goto(`${app.url}/attendance/late?from=2026-01-01`); await late.getByText('Choose at most 92 days').waitFor(); check('late: says when the range is too long', true);

  const punches = await PunchEvent.countDocuments(); const inc = await open(app, 'hr', '/attendance/incomplete'); const status = inc.getByLabel('Review status'); const pending = async () => +(await status.locator('option[value=Pending]').innerText()).match(/\d+/)[0]; const before = await pending();
  await inc.getByRole('button', { name: 'Review', exact: true }).first().click(); await inc.getByLabel(/HR remark/).waitFor(); check('review: cursor is in the remark', await inc.getByLabel(/HR remark/).evaluate((e) => e === document.activeElement));
  await inc.getByText('Mark as reviewed').click(); check('review: remark is required', await inc.getByText('Add a remark of at least 5 characters').isVisible()); await check.shot(inc, 'attendance-review');
  await inc.getByLabel(/HR remark/).fill('Confirmed exit by the main gate'); await inc.getByLabel('Actual time reported (optional)').fill('18:10'); 
  const [answer] = await Promise.all([inc.waitForResponse((r) => r.request().method() === 'POST'), inc.getByText('Mark as reviewed').click()]); check('review: accepted', answer.status() === 201, await answer.text());
  await inc.getByText('Marked as reviewed. Original punch events unchanged.').waitFor();
  await status.getByText(`Pending (${before - 1})`).waitFor({ state: 'attached' }).catch(() => {});
  check('review: one fewer pending', (await pending()) === before - 1, `${before} ${await pending()}`); check('review: saved, punches untouched', (await AttendanceReview.countDocuments({ remark: 'Confirmed exit by the main gate' })) === 1 && (await PunchEvent.countDocuments()) === punches);
  await status.selectOption('Reviewed'); await inc.getByText('Confirmed exit by the main gate').waitFor(); await inc.getByRole('row').filter({ hasText: 'Confirmed exit by the main gate' }).getByRole('button', { name: 'View' }).click(); await inc.getByText('HR-noted actual OUT: 06:10 PM').waitFor(); check('review: shown in the day pop-up', true); await check.shot(inc, 'attendance-reviewed');

  const phone = await open(app, 'hr', '/attendance/daily', { mobile: true, dark: true }); await phone.locator('table.t tbody tr').first().click(); await phone.locator('.modal .stat4').waitFor(); check('day pop-up fits a phone', (await overflow(phone)) <= 0 && (await phone.locator('.modal').evaluate((e) => e.scrollWidth <= e.clientWidth))); await check.shot(phone, 'attendance-day-phone');
  const viewer = await open(app, 'viewer', '/attendance/incomplete'); await viewer.locator('table.t tbody tr.click').first().waitFor(); check('read-only role cannot review', !(await viewer.getByRole('button', { name: 'Review', exact: true }).count()));
  const manager = await open(app, 'manager', '/attendance/daily'); await manager.locator('table.t tbody tr.click').first().waitFor(); const departments = new Set(await manager.locator('table.t tbody td:nth-child(3)').allInnerTexts()); check('department manager sees one department', departments.size === 1 && departments.has('Production'), [...departments].join());
  await manager.locator('table.t th button').first().focus(); check('department filter offers only their own', (await manager.getByLabel('Department').locator('option').count()) === 1);
  app.errors.splice(0, app.errors.length, ...app.errors.filter((e) => !/400 \(Bad Request\)/.test(e))); // the refused date range was asked for
}
