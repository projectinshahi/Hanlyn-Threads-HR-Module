/** The app shell: theme, mobile layout, menus, preview, access guard, exports. */
import { ROLES } from '@mrg/shared';

const background = (p) => p.evaluate(() => getComputedStyle(document.body).backgroundColor);
const overflow = (p) => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

export default async function run(app, check) {
  const light = await app.open('admin', { path: '/dashboard' }); await check.shot(light, 'light');
  check('page title', (await light.title()) === 'Dashboard · MR Garments', await light.title());
  check('inter font is loaded', await light.evaluate(() => [...document.fonts].some((f) => f.family.includes('Inter') && f.status === 'loaded')));
  check('clock shows demo day', /29 Dec 2026/.test(await light.locator('.clock').innerText()), await light.locator('.clock').innerText());
  const lightBg = await background(light);
  await light.getByLabel('User menu').click(); await check.shot(light, 'menu');
  await light.getByRole('button', { name: 'Dark', exact: true }).click(); const darkBg = await background(light);
  check('theme switch changes the page', lightBg !== darkBg, `${lightBg} ${darkBg}`);
  await light.reload(); await light.waitForLoadState('networkidle'); check('theme choice is remembered', (await background(light)) === darkBg);

  const system = await app.open('admin', { path: '/dashboard', dark: true }); check('follows the system theme', (await background(system)) === darkBg);
  await system.getByLabel('User menu').click(); await system.getByRole('button', { name: ROLES[4] }).click(); await system.locator('.banner').waitFor();
  check('preview limits the menu', !(await system.locator('.nav').innerText()).includes('User Management')); await check.shot(system, 'preview-dark');
  await system.getByRole('button', { name: 'Exit preview' }).click(); await system.locator('.banner').waitFor({ state: 'detached' });
  check('exit preview restores the menu', (await system.locator('.nav').innerText()).includes('User Management'));

  const phone = await app.open('hr', { path: '/employees', mobile: true }); check('no sideways scrolling on a phone', (await overflow(phone)) <= 0, String(await overflow(phone)));
  await phone.getByLabel('Toggle sidebar').click(); await phone.waitForTimeout(350); await check.shot(phone, 'phone');
  await phone.locator('.nav').getByText('Departments').click(); await phone.waitForURL('**/departments');
  check('drawer closes after picking a page', await phone.locator('.shell:not(.open)').waitFor({ timeout: 3000 }).then(() => true, () => false));

  const viewer = await app.open('viewer', { path: '/users' }); check('guard blocks a typed address', await viewer.getByText('You don’t have access to this screen').isVisible());
  const out = await app.open(null, { path: '/dashboard' }); check('signed out shows login', await out.getByText('Sign in').first().isVisible());
  const lost = await app.open('admin', { path: '/nowhere' }); check('unknown address', await lost.getByText('There is no page here').isVisible());
}
