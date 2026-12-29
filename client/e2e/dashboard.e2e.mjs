/** Part F: dashboard, live presence, reports and global search. */
import fs from 'node:fs';

const appears = (locator) => locator.waitFor({ timeout: 4000 }).then(() => true, () => false);
const overflow = (p) => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const day = { employee: { id: 'MRG-EMP-001', name: 'Arjun Menon', department: 'QC', designation: 'Quality Inspector', category: 'Worker' }, review: null, timeline: [], rules: { breakMin: 60, breakMode: 'fixed', breakAfter: 5 }, now: { date: '2026-12-29', minute: 940 },
  record: { employeeId: 'MRG-EMP-001', date: '2026-12-29', status: 'Present', state: 'inside', open: { since: 840, machineId: 'MRG-001' }, lastEvent: { minute: 850, machineId: 'MRG-002', direction: 'PUNCH' }, firstIn: 531, lastOut: 800, flags: [], pairs: [], punches: 4, insideMinutes: 300, netMinutes: 300, lateBy: 0, earlyBy: 0, delayed: true, provisional: true } };

/** Opens a page. Endpoints of parts that are not merged yet get a contract-shaped answer; real ones are used as soon as they exist. */
async function visit(app, who, path, options) {
  const page = await app.open(who, { path: '/profile', ...options });
  const or = (url, json) => page.route(url, async (r) => { const res = await r.fetch(); return res.status() === 404 ? r.fulfill({ json }) : r.fulfill({ response: res }); });
  await or('**/api/attendance/day?*', day); await or('**/api/employees/options', { rows: [{ ...day.employee, status: 'Active' }] }); await or('**/api/audit/exports', { ok: true });
  await page.goto(app.url + path); await page.locator('table').first().waitFor(); await page.waitForLoadState('networkidle'); await page.waitForTimeout(450);
  return page;
}

export default async function run(app, check) {
  for (const [name, path] of [['dashboard', '/dashboard'], ['live', '/live'], ['reports', '/reports?report=daily']]) {
    for (const [look, options] of [['light', {}], ['dark', { dark: true }], ['mobile', { mobile: true }]]) {
      const page = await visit(app, 'hr', path, options); const wide = await overflow(page);
      check(`${name} ${look} has no sideways scrolling`, wide <= 0, String(wide));
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/f-${name}-${look}.png`, fullPage: true });
      await page.context().close();
    }
  }

  const phone = await visit(app, 'hr', '/reports', { mobile: true }); check('phone filters keep their height', (await phone.getByLabel('Department').boundingBox()).height < 50);
  await phone.getByLabel('Global search').fill('kumar'); await phone.getByRole('option').first().waitFor(); check('phone search fits', (await overflow(phone)) <= 0); await check.shot(phone, 'f-search-mobile');

  const dash = await visit(app, 'hr', '/dashboard');
  check('dashboard shows the prototype figures', /176/.test(await dash.getByRole('button', { name: 'Currently Inside Office: open details' }).innerText()) && /210/.test(await dash.getByRole('button', { name: 'Present Today: open details' }).innerText()));
  for (const range of ['Today', 'Last 30 Days', 'Custom']) { await dash.getByRole('button', { name: range, exact: true }).click(); await dash.waitForLoadState('networkidle'); await dash.waitForTimeout(450); await check.shot(dash, `f-trend-${range}`); }
  check('custom trend offers dates', await dash.getByLabel('From').isVisible());
  await dash.locator('tr.click').first().click(); await dash.getByRole('dialog').getByText('Open full profile').waitFor(); await dash.waitForTimeout(200); await check.shot(dash, 'f-employee'); await dash.keyboard.press('Escape');
  await dash.getByLabel('Department', { exact: true }).first().selectOption('PRD'); await dash.waitForURL('**/dashboard?department=PRD'); await dash.waitForLoadState('networkidle');
  await dash.getByRole('button', { name: 'Currently Outside: open details' }).click(); await dash.waitForURL('**/live?tab=outside&department=PRD'); await dash.getByRole('tab', { name: /Currently Outside/, selected: true }).waitFor();
  check('live opens filtered', (await dash.getByLabel('Department').inputValue()) === 'PRD');
  await dash.getByLabel('Department').selectOption(''); await dash.locator('.hrow').filter({ hasText: 'Main Entrance' }).click(); check('picking an area lists who is inside', await dash.getByRole('tab', { name: /Currently Inside/, selected: true }).isVisible() && dash.url().includes('area=AR-01'));

  await dash.keyboard.press('/'); await dash.keyboard.type('kumar'); await dash.getByRole('option').first().waitFor(); await check.shot(dash, 'f-search');
  const second = await dash.getByRole('option').nth(1).locator('small').innerText(); await dash.keyboard.press('ArrowDown'); await dash.keyboard.press('Enter'); await dash.waitForURL(`**/employees/${second.split(' ')[0]}`); check('search opens the chosen person', true);
  await dash.keyboard.press('/'); await dash.keyboard.type('12 dec'); await dash.keyboard.press('Enter'); await dash.waitForURL('**/attendance/daily?date=2026-12-12'); check('search understands dates', true);

  const rep = await visit(app, 'hr', '/reports');
  for (const name of ['Monthly Attendance Report', 'Department-wise Attendance Report', 'Late Arrival Report', 'Early Exit Report', 'Working Hours Report', 'Live Occupancy Report', 'Machine-wise Activity Report', 'Incomplete Punch Report']) {
    await rep.getByRole('button', { name }).click(); await rep.waitForLoadState('networkidle'); await rep.locator('table tbody tr td + td').first().waitFor(); await rep.waitForTimeout(450); await check.shot(rep, `f-${name}`);
    check(`${name} has a chart`, await rep.getByRole('img', { name: `${name} chart` }).isVisible());
  }
  await rep.getByRole('button', { name: 'Employee-wise Attendance Report' }).click(); check('employee report asks for a person', await appears(rep.getByText('Choose an employee')));
  await rep.getByLabel('Employee', { exact: true }).selectOption('MRG-EMP-001'); await rep.getByRole('button', { name: /Apply Filter/ }).click(); await rep.getByRole('cell', { name: 'Arjun Menon' }).first().waitFor();
  await rep.getByRole('button', { name: 'Late Arrival Report' }).click(); await rep.getByRole('button', { name: 'Reset' }).click(); await rep.waitForURL('**/reports?report=late'); await rep.getByText(/· \d{2,} rows/).waitFor();
  const rows = Number(/· ([\d,]+) rows/.exec(await rep.locator('.filters').nth(1).innerText())[1].replace(',', ''));
  for (const [label, ext] of [['CSV', 'csv'], ['Excel', 'xlsx'], ['PDF', 'pdf']]) {
    const logged = rep.waitForRequest('**/api/audit/exports'); const [file] = await Promise.all([rep.waitForEvent('download'), rep.getByRole('button', { name: label, exact: true }).click()]);
    check(`${label} export`, file.suggestedFilename() === `Late_Arrival_Report_2026-12-29.${ext}` && (await logged).postDataJSON().title === 'Late Arrival Report', file.suggestedFilename());
    if (ext === 'csv') { const lines = fs.readFileSync(await file.path(), 'utf8').split('\r\n'); check('CSV holds every row', lines.length === rows + 1 && lines[0].endsWith('Arrival,Late By,Machine'), `${lines.length} ${rows}`); }
  }
  const started = Date.now(); await rep.goto(`${app.url}/reports?from=2026-09-29&to=2026-12-29`); await rep.locator('.pager').waitFor(); const took = Date.now() - started; check('the longest daily report opens quickly', took < 6000, `${took} ms`);
  if (process.env.SHOTS) console.log(`longest daily report: ${took} ms`);

  const viewer = await visit(app, 'viewer', '/dashboard'); await viewer.getByRole('button', { name: 'Total Employees: open details' }).click(); check('refuses pages outside the role', await appears(viewer.getByText('Your role cannot open that screen')) && viewer.url().endsWith('/dashboard'));
  await viewer.goto(`${app.url}/reports`); check('view-only roles cannot export', await appears(viewer.getByText('Export not permitted for your role')));
  const manager = await visit(app, 'manager', '/live'); check('manager sees one department', (await manager.locator('tbody tr td:nth-child(2)').allInnerTexts()).every((t) => t === 'Production'));
}
