/** Part A in the browser: login, forced password change, users, permissions, profile, audit log, settings. */
import fs from 'node:fs';

const overflow = (p) => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const PAGES = [['users', '/users', 'Search users'], ['permissions', '/users?tab=perms', 'Permission matrix'], ['audit', '/audit', 'Audit Logs'], ['settings', '/settings', 'Shift & attendance rules'], ['holidays', '/settings?tab=hol', 'Holiday configuration'], ['alerts', '/settings?tab=alerts', 'Alert thresholds'], ['demo', '/settings?tab=demo', 'Punch events generated'], ['profile', '/profile', 'My recent activity']];

export default async function run(app, check) {
  const text = (p, t) => p.getByText(t).first().waitFor().then(() => true, () => false);
  // Chrome reports every refused form as a console error. Call this after refusing one on purpose; any other stays in the list.
  const expected400 = () => { const i = app.errors.findIndex((e) => /status of 400/.test(e)); if (i >= 0) app.errors.splice(i, 1); };
  const toast = (p, t) => p.locator('.toast', { hasText: t }).first().waitFor().then(() => true, () => false);

  for (const [look, options] of [['light', {}], ['dark', { dark: true }], ['mobile', { mobile: true }]]) {
    const page = await app.open('admin', { path: '/profile', ...options });
    for (const [name, path, expected] of PAGES) {
      await page.goto(app.url + path); await page.waitForLoadState('networkidle');
      const shown = name === 'users' ? await page.getByPlaceholder(expected).isVisible() : await page.locator('main').getByText(expected).first().isVisible();
      check(`${name} opens (${look})`, shown); check(`${name} has no sideways scrolling (${look})`, (await overflow(page)) <= 0, String(await overflow(page))); 
      check(`${name} tabs do not overlap (${look})`, await page.locator('.tabs button').evaluateAll((all) => all.every((b) => b.scrollWidth <= b.clientWidth))); await check.shot(page, `${name}-${look}`);
    }
    const out = await app.open(null, options); check(`login opens (${look})`, await text(out, 'Remember me')); check(`login has no sideways scrolling (${look})`, (await overflow(out)) <= 0); await check.shot(out, `login-${look}`);
    await out.getByText('Forgot password?').click(); await check.shot(out, `forgot-${look}`); await out.context().close(); await page.context().close();
  }

  const signIn = async (p, email, password) => { await p.getByLabel('Email or username').fill(email); await p.getByLabel('Password', { exact: true }).fill(password); await p.getByRole('button', { name: 'Sign in' }).click(); };
  const admin = await app.open(null, { path: '/users' });
  await signIn(admin, 'admin', 'wrong'); check('wrong password is refused', await text(admin, 'Incorrect email or password. Please try again.')); await check.shot(admin, 'login-error');
  await admin.getByLabel('Remember me').check(); await signIn(admin, 'admin', 'Admin@123'); check('login welcomes', await toast(admin, 'Welcome back, System Administrator')); check('login stays on the asked page', admin.url().endsWith('/users'), admin.url());
  await admin.goto(`${app.url}/profile`); check('session is remembered', await text(admin, 'Remembered on this device')); await admin.goto(`${app.url}/users`);

  // A new user with a temporary password must replace it.
  await admin.getByRole('button', { name: 'Add User' }).click(); await admin.getByRole('button', { name: 'Save user' }).click(); check('form names the missing fields', await text(admin, 'Enter the full name')); expected400(); await check.shot(admin, 'user-form');
  await admin.getByLabel(/Full name/).fill('Browser Tester'); await admin.getByLabel(/^Email/).fill('tester@mrgarments.com'); await admin.getByLabel(/Temporary password/).fill('Temp@1234'); await admin.getByRole('button', { name: 'Save user' }).click(); check('user is added', await text(admin, 'tester@mrgarments.com') && await toast(admin, 'User saved'));
  const tester = await app.open(null); await signIn(tester, 'TESTER', 'Temp@1234'); check('temporary password must be changed', await text(tester, 'Change your password')); await check.shot(tester, 'change-password'); check('nothing else is reachable', !(await tester.locator('.nav').isVisible()));
  await tester.getByLabel('Temporary password').fill('Temp@1234'); await tester.getByLabel('New password', { exact: true }).fill('Better#2026'); await tester.getByLabel('Confirm new password').fill('Better#2026'); await tester.getByRole('button', { name: 'Update password' }).click();
  check('then the app opens', await tester.locator('.nav').waitFor().then(() => true, () => false));
  const row = admin.locator('tr', { hasText: 'tester@mrgarments.com' }); await row.getByLabel('Reset password').click(); await admin.getByRole('dialog').getByRole('button', { name: 'Reset password' }).click(); await admin.locator('.logbox').waitFor();
  check('temporary password is shown', /^Mrg@\w+$/.test(await admin.locator('.logbox').innerText())); await check.shot(admin, 'temporary-password'); await admin.getByRole('button', { name: 'Done' }).click();
  await tester.reload(); check('reset signs the user out', await text(tester, 'Remember me'));
  await row.getByLabel('Deactivate').click(); await admin.getByRole('button', { name: 'Deactivate', exact: true }).last().click(); check('user is deactivated', await toast(admin, 'User updated') && await row.getByText('Inactive').waitFor().then(() => true, () => false));

  await admin.getByRole('tab', { name: 'Roles & Permissions' }).click(); await admin.getByLabel('Read-only User Audit Logs').selectOption('view'); check('permission is saved', await toast(admin, 'Permission updated'));
  const viewer = await app.open('viewer', { path: '/audit' }); check('and works at once', await viewer.getByPlaceholder('Search description').isVisible());
  await admin.getByRole('button', { name: 'Restore defaults' }).click(); await admin.getByRole('button', { name: 'Restore', exact: true }).click(); check('defaults are restored', await toast(admin, 'Permissions restored'));

  const hr = await app.open('hr', { path: '/settings' });
  await hr.getByLabel('Standard Office End Time').fill('08:00'); await hr.getByRole('button', { name: 'Save rules' }).click(); check('wrong hours are refused', await text(hr, 'End time must be after start time')); expected400();
  await hr.getByLabel('Standard Office End Time').fill('18:30'); await hr.getByRole('button', { name: 'Save rules' }).click(); check('rules are saved', await toast(hr, 'Rules saved · late arrivals today'));
  await hr.getByRole('button', { name: 'Restore defaults' }).click(); await hr.getByRole('button', { name: 'Restore', exact: true }).click(); check('rules are restored', await toast(hr, 'Default rules restored'));
  await hr.getByRole('tab', { name: 'Holidays & Weekly Off' }).click(); await hr.getByRole('button', { name: 'Add' }).click(); check('empty holiday is refused', await toast(hr, 'Enter both a date and a holiday name')); expected400();
  await hr.getByLabel('Holiday date').fill('2026-04-15'); await hr.getByLabel('Holiday name').fill('Vishu'); await hr.getByRole('button', { name: 'Add' }).click(); check('holiday is added', await text(hr, '15 Apr 2026'));
  await hr.locator('tr', { hasText: 'Vishu' }).getByLabel('Remove').click(); await hr.getByRole('dialog').getByRole('button', { name: 'Remove' }).click(); check('holiday is removed', await toast(hr, 'Holiday removed'));

  await hr.goto(`${app.url}/audit`); await hr.getByPlaceholder('Search description').fill('vishu'); check('audit log finds the change', await text(hr, 'Holiday added: Vishu (15 Apr 2026)')); check('and only that', await hr.locator('tbody tr').filter({ hasNotText: 'Vishu' }).first().waitFor({ state: 'detached' }).then(() => true, () => false));
  const [file] = await Promise.all([hr.waitForEvent('download'), hr.getByRole('button', { name: 'CSV' }).click()]); check('audit log exports', fs.readFileSync(await file.path(), 'utf8').includes('Holiday removed: Vishu'));

  await hr.getByLabel('User menu').click(); await hr.locator('.dd').getByText('Logout').click(); await hr.getByRole('button', { name: 'Sign out' }).click(); check('logout says so', await text(hr, 'You have been signed out.')); await check.shot(hr, 'signed-out');
  await signIn(hr, 'viewer', 'View@123'); check('the next person starts on the first page', await hr.waitForURL('**/dashboard').then(() => true, () => false));
}
