/** Part D in the browser: machines, machine detail, areas, API integration, notifications and the bell. */
const overflow = (p) => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const PAGES = [['/machines', 'MRG-007'], ['/machines/MRG-004', 'Gateway timeout from device bridge'], ['/areas', 'Main Entrance'], ['/integration', 'SYN-4159'], ['/notifications', 'MRG-005 Management Block is offline']];

export default async function run(app, check) {
  for (const [name, look] of [['light', {}], ['dark', { dark: true }], ['phone', { mobile: true }]]) for (const [path, text] of PAGES) {
    const page = await app.open('admin', { path, ...look }); await page.locator('main').getByText(text).first().waitFor();
    check(`${path} ${name}: no sideways scrolling`, (await overflow(page)) <= 0, String(await overflow(page)));
    await check.shot(page, `d${path.replaceAll('/', '-')}-${name}`);
    if (path === '/notifications') {
      await page.locator('header').getByLabel(/^Notifications, /).click(); await page.locator('.dd .nitem').first().waitFor(); const box = await page.locator('.dd').boundingBox();
      check(`bell ${name}: inside the screen`, box.x >= 0 && box.x + box.width <= page.viewportSize().width, JSON.stringify(box)); await check.shot(page, `d-bell-${name}`);
    }
    if (name !== 'phone' && path === '/machines/MRG-004') { await page.getByRole('button', { name: 'Edit' }).click(); await page.getByRole('dialog').waitFor(); await check.shot(page, `d-form-${name}`); }
    await page.context().close();
  }

  const page = await app.open('admin', { path: '/machines' }); const main = page.locator('main'); const toast = (t) => page.locator('.toast', { hasText: t }).first().waitFor();
  await main.getByRole('button', { name: 'Add Machine' }).click(); await page.getByRole('button', { name: 'Save machine' }).click(); await page.getByText('Machine name is required').waitFor(); await check.shot(page, 'd-form-errors');
  for (const [label, value] of [['Machine Name', 'Canteen'], ['Serial Number', 'ZK-9'], ['API Device ID', 'DEV-9']]) await page.getByLabel(label).fill(value);
  await page.getByRole('textbox', { name: /^Location/ }).fill('Canteen door'); await page.getByLabel(/^Area/).last().selectOption('AR-02'); await page.getByRole('button', { name: 'Save machine' }).click(); await toast('Machine saved');
  await main.getByText('Canteen', { exact: true }).waitFor();
  await main.getByRole('row', { name: /MRG-008/ }).getByLabel('Disable').click(); await page.getByRole('dialog').getByRole('button', { name: 'Disable' }).click(); await toast('Canteen disabled');

  await page.goto(`${app.url}/machines/MRG-004`); await main.getByRole('button', { name: 'Mark reconnected (demo)' }).click(); await toast('run Sync Now'); await main.getByText('queued punches not yet fetched').waitFor(); await check.shot(page, 'd-reconnected');
  await page.goto(`${app.url}/integration`); await main.getByRole('button', { name: 'Test Connection' }).click(); await toast('Connected · 184 ms · 8 devices visible');
  await main.getByRole('button', { name: 'Sync Now' }).click(); await page.getByText('Synchronising attendance data').waitFor(); await page.waitForTimeout(800); await check.shot(page, 'd-sync-steps'); await toast('Partial sync'); await main.getByText('SYN-4160').waitFor();
  await main.getByRole('button', { name: 'View Logs' }).click(); const logs = await page.locator('.logbox').innerText(); check('logs explain the sync and mask the token', /MRG-004: fetched \d+ queued punches/.test(logs) && logs.includes('token=****3f9a (masked)'), logs.slice(0, 300)); await check.shot(page, 'd-logs'); await page.keyboard.press('Escape');
  await page.getByLabel('Sync Frequency').selectOption('15'); await main.getByRole('button', { name: 'Save configuration' }).click(); await toast('Configuration saved'); await main.getByText('Every 15 min', { exact: true }).waitFor();
  await page.goto(`${app.url}/machines/MRG-004`); await main.getByText('Live stream').waitFor(); check('machine is live again after the sync', await main.locator('.bdg', { hasText: 'Online' }).first().isVisible());

  await page.goto(`${app.url}/areas`); await main.getByRole('button', { name: 'Add Area' }).click(); await page.getByLabel(/^Area name/).fill('warehouse'); await page.getByRole('button', { name: 'Save area' }).click(); await page.getByText('Area already exists').waitFor();
  await page.getByLabel(/^Area name/).fill('Canteen'); await page.getByRole('button', { name: 'Save area' }).click(); await toast('Area saved'); await main.getByText('No machine assigned yet.').waitFor();
  await main.getByRole('button', { name: 'View people here' }).first().click(); await page.waitForURL('**/live?tab=inside&area=AR-01');

  const bell = page.locator('header').getByLabel(/^Notifications, /); await bell.click(); await page.locator('.dd').getByText('MRG-005 Management Block is offline').click(); await page.waitForURL('**/machines/MRG-005');
  await bell.click(); await page.locator('.dd').getByRole('button', { name: 'Mark all read' }).click(); await toast('All notifications marked as read'); await page.getByLabel('Notifications, 0 unread').waitFor();

  // Chrome reports refused forms as console errors; the two refused above were meant to be.
  for (const status of [400, 409]) { const i = app.errors.findIndex((e) => e.includes(`status of ${status} `)); check(`form refused with ${status}`, i >= 0); if (i >= 0) app.errors.splice(i, 1); }

  const hr = await app.open('hr', { path: '/machines/MRG-004' }); await hr.locator('main').getByText('Machine information').waitFor(); check('view-only role gets no change buttons', (await hr.locator('main').getByRole('button', { name: /Edit|Disable|reconnected/ }).count()) === 0);
  const denied = await app.open('viewer', { path: '/machines' }); check('machines are closed to Read-only', await denied.getByText('You don’t have access to this screen').isVisible());
}
