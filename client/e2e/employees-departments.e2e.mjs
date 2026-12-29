/** Employees, employee profile and departments: three looks, no sideways scrolling, and the main flows. */
import fs from 'node:fs';
import { addDays } from '@mrg/shared';
import { changed } from '../../server/src/core/bus.js';
import { getDayRecord, getDayRecords, getEmployeeSummaries } from '../../server/src/features/attendance/service.js';
import { Department, Employee } from '../../server/src/models/index.js';

const TODAY = '2026-12-29'; const ID = 'MRG-EMP-003';
const overflow = (p) => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const settle = (p) => p.waitForLoadState('networkidle');

/** Until part C's endpoints are merged they answer 404. Then the same figures come from the service, in the contract's shape. */
async function fillAttendance(page) {
  const orElse = (build) => async (route) => { const r = await route.fetch(); if (r.status() !== 404) return route.fulfill({ response: r }); return route.fulfill({ json: await build(new URL(route.request().url())) }); };
  const person = async (id) => { const e = await Employee.findById(id).lean(); return { id: e._id, name: e.name, department: e.department, designation: e.designation, category: e.category }; };
  await page.route(/\/api\/attendance\/employee\//, orElse(async (u) => {
    const id = u.pathname.split('/').pop(); const from = addDays(TODAY, 1 - Number(u.searchParams.get('days') || 30)); const employee = await person(id);
    const rows = (await getDayRecords({ from, to: TODAY, employeeIds: [id], includeInactive: true })).reverse().map((r) => ({ ...r, employee, review: null }));
    return { summary: (await getEmployeeSummaries({ from, to: TODAY, employeeIds: [id] }))[0], today: rows[0], rows };
  }));
  await page.route(/\/api\/attendance\/day\?/, orElse(async (u) => {
    const id = u.searchParams.get('employeeId');
    return { employee: await person(id), record: await getDayRecord(id, u.searchParams.get('date')), review: null, timeline: [], rules: { breakMin: 60, breakMode: 'fixed', breakAfter: 5 }, now: { date: TODAY, minute: 940 } };
  }));
}
async function openProfile(app, who, options = {}, query = '') {
  const page = await app.open(who, { path: '/profile', ...options }); await fillAttendance(page);
  await page.goto(`${app.url}/employees/${ID}${query}`); await page.getByRole('heading', { name: 'Attendance History' }).waitFor(); await settle(page);
  return page;
}

export default async function run(app, check) {
  try { await flows(app, check); } finally { // the other browser checks share this database
    await Employee.deleteOne({ email: 'zubin@mrgarments.com' }); await Department.deleteOne({ _id: 'PKG' }); changed('attendance'); changed('payroll');
  }
}

async function flows(app, check) {
  const looks = { light: {}, dark: { dark: true }, mobile: { mobile: true }, 'mobile-dark': { mobile: true, dark: true } };
  for (const [look, options] of Object.entries(looks)) {
    for (const name of ['employees', 'departments']) {
      const page = await app.open('hr', { path: `/${name}`, ...options }); await page.locator('table.t tbody tr').nth(4).waitFor();
      check(`${name} ${look}: no sideways scrolling`, (await overflow(page)) <= 0, String(await overflow(page))); await check.shot(page, `${name}-${look}`);
      await page.getByRole('button', { name: name === 'employees' ? 'Add Employee' : 'Add Department' }).click(); await page.locator('.modal .fgrid').waitFor(); await settle(page);
      check(`${name} form ${look}: no sideways scrolling`, (await overflow(page)) <= 0); await check.shot(page, `${name}-form-${look}`); await page.context().close();
    }
    const profile = await openProfile(app, 'hr', options);
    check(`profile ${look}: no sideways scrolling`, (await overflow(profile)) <= 0, String(await overflow(profile)));
    if (process.env.SHOTS) await profile.screenshot({ path: `${process.env.SHOTS}/profile-${look}.png`, fullPage: true });
    await profile.context().close();
  }

  /* employees: add, find, edit, deactivate, export */
  const page = await app.open('hr', { path: '/employees' }); const dialog = page.getByRole('dialog'); const toast = (text) => page.locator('.toast', { hasText: text }).waitFor();
  await page.getByText('248 of 252').waitFor(); check('only active people at first', true);
  await page.getByRole('button', { name: 'Add Employee' }).click(); await dialog.getByLabel('Employee ID').waitFor(); const id = await dialog.getByLabel('Employee ID').inputValue();
  check('next free ID is suggested', id === 'MRG-EMP-253', id); check('cursor starts in the form', await dialog.getByLabel('Employee ID').evaluate((e) => e === document.activeElement));
  await dialog.getByRole('button', { name: 'Add employee' }).click(); await dialog.getByText('Enter the full name').waitFor(); await check.shot(page, 'employees-form-errors');
  check('first wrong field gets the cursor', await dialog.getByLabel('Full Name').evaluate((e) => e === document.activeElement));
  const refused = app.errors.findIndex((e) => /^hr \/employees: .*status of 400/.test(e)); // Chrome logs the refusal this check asked for
  check('the empty form was refused by the server', refused >= 0); if (refused >= 0) app.errors.splice(refused, 1);
  await dialog.getByLabel('Full Name').fill('Zubin Browser'); await dialog.getByLabel('Email').fill('zubin@mrgarments.com'); await dialog.getByLabel('Phone Number').fill('98765 43210');
  await dialog.getByLabel('Department').selectOption('HR'); await dialog.getByLabel('Designation').fill('HR Assistant'); await dialog.getByRole('button', { name: 'Add employee' }).click(); await toast('Zubin Browser added');
  await page.getByPlaceholder('Search name, ID or device ID').fill('zubin'); await page.getByText('1 of 253').waitFor();
  const search = page.getByPlaceholder('Search name, ID or device ID'); await search.fill(''); await search.pressSequentially('zubin browser'); await page.getByText('1 of 253').waitFor(); check('fast typing keeps every letter', await search.inputValue() === 'zubin browser', await search.inputValue());
  await page.getByLabel('Edit Zubin Browser').click(); await dialog.getByLabel('Designation').fill('HR Executive'); await dialog.getByRole('button', { name: 'Save changes' }).click(); await toast('Employee updated');
  await page.locator('tbody').getByText('HR Executive').waitFor();
  await page.getByLabel('Deactivate Zubin Browser').click(); await dialog.getByRole('button', { name: 'Deactivate' }).click(); await toast('Zubin Browser deactivated'); await page.getByText('No employees found').waitFor();
  await page.getByLabel('Status').selectOption(''); await page.getByLabel('Activate Zubin Browser').waitFor();
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'CSV' }).click()]); const csv = fs.readFileSync(await file.path(), 'utf8').split('\r\n');
  check('CSV holds the filtered rows', file.suggestedFilename() === `Employee_List_${TODAY}.csv` && csv.length === 2 && csv[1].startsWith(`${id},Zubin Browser,zubin@mrgarments.com,9876543210,Human Resources,HR Executive`), csv[1]);

  /* profile: day panel, range, edit, export, manager link, salary tab */
  const p = await openProfile(app, 'hr'); check('tab title shows the name', (await p.title()).startsWith('Anjali Nair'), await p.title());
  const second = p.locator('table.t tbody tr').nth(3); const day = (await second.locator('td').first().innerText()).slice(0, 11); await second.click();
  await p.locator('.card .sub', { hasText: day }).waitFor(); check('a history row opens that day', /date=2026-12-26/.test(p.url()), p.url());
  await p.getByRole('button', { name: '7 days' }).click(); await p.getByText('of 7', { exact: false }).first().waitFor();
  const [history] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name: 'Export history' }).click()]); check('history export', history.suggestedFilename() === `Attendance_${ID}_${TODAY}.csv`, history.suggestedFilename());
  await p.getByRole('tab', { name: 'Salary Information' }).click(); await p.getByRole('heading', { name: 'Attendance History' }).waitFor({ state: 'detached' }); check('salary tab is in the address', /tab=salary/.test(p.url())); await p.getByRole('tab', { name: 'Attendance' }).click();
  const manager = p.locator('.kv a'); const name = await manager.innerText(); await manager.click(); await p.getByRole('heading', { level: 1, name }).waitFor(); check('manager link opens the manager', true); await settle(p);

  /* departments: edit, switch off, open employees */
  const d = await app.open('hr', { path: '/departments' }); const box = d.getByRole('dialog');
  check('production figures match the answer key', /Production[^]*106\s+91\s+9\s+85\.8%/.test(await d.locator('tbody tr').first().innerText()), await d.locator('tbody tr').first().innerText());
  await d.getByRole('button', { name: 'Add Department' }).click(); await box.getByLabel('Department Name').fill('Packing'); await box.getByLabel('Department Code').fill('pkg'); await box.getByRole('button', { name: 'Save' }).click(); await d.locator('.toast', { hasText: 'Department saved' }).waitFor(); await d.getByText('PKG').waitFor();
  await d.getByLabel('Deactivate Packing').click(); await box.getByRole('button', { name: 'Deactivate' }).click(); await d.getByLabel('Activate Packing').waitFor();
  await d.getByText('Accounts', { exact: true }).click(); await d.getByRole('heading', { name: 'Employees' }).waitFor(); check('a department opens its employees', (await d.getByLabel('Department').inputValue()) === 'ACC'); await settle(d);

  /* who sees what */
  const look = await app.open('management', { path: '/employees' }); check('Management cannot add', (await look.getByRole('button', { name: 'Add Employee' }).count()) === 0);
  const boss = await app.open('manager', { path: '/employees' }); await boss.locator('tbody tr').first().waitFor(); check('a Department Manager sees one department', (await boss.getByLabel('Department').locator('option').count()) === 1); await check.shot(boss, 'employees-manager');
  const viewer = await openProfile(app, 'viewer'); check('Read-only sees no contact details', !/@mrgarments|Phone/.test(await viewer.locator('.content').innerText()));
}
