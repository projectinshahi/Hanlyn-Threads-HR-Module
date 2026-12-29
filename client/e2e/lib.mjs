/**
 * Browser checks in the installed Chrome, against a throwaway database and the built client.
 *   const app = await start(); const page = await app.open('hr', { path: '/employees', dark: true, mobile: true, preview: 'Management' }); await app.stop();
 * Set CHROME_PATH if Chrome is somewhere else.
 */
import fs from 'node:fs';
import mongoose from 'mongoose';
import { chromium } from 'playwright-core';

const DB = `mrg_e2e_${process.pid}`;
process.env.MONGO_URI = `mongodb://127.0.0.1:27017/${DB}`;
process.env.DEMO_MODE = 'true';
const USERS = { admin: 'U-001', hr: 'U-002', management: 'U-003', manager: 'U-004', viewer: 'U-005', payroll: 'U-006' };
const executablePath = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find((p) => p && fs.existsSync(p));

export async function start({ today = '2026-12-29' } = {}) {
  const [{ createApp }, { seedDatabase }, { signToken, COOKIE }, { User }] = await Promise.all(['app.js', 'seed/index.js', 'core/auth.js', 'models/index.js'].map((f) => import(`../../server/src/${f}`)));
  await mongoose.connect(process.env.MONGO_URI); await seedDatabase({ today });
  const server = await new Promise((r) => { const s = createApp().listen(0, () => r(s)); });
  const url = `http://localhost:${server.address().port}`;
  const browser = await chromium.launch({ executablePath, headless: true });
  const errors = [];
  return {
    url, errors,
    /** who: one of USERS, or null for signed out. Console errors and crashes are collected in app.errors. */
    async open(who, { path = '/', dark = false, mobile = false, preview } = {}) {
      const context = await browser.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 }, colorScheme: dark ? 'dark' : 'light', acceptDownloads: true });
      if (who) await context.addCookies([{ name: COOKIE, value: signToken(await User.findById(USERS[who]).lean()), url: `${url}/api`, httpOnly: true, sameSite: 'Strict' }]);
      if (preview) await context.addInitScript((r) => sessionStorage.setItem('mrg-preview-role', r), preview);
      const page = await context.newPage(); page.setDefaultTimeout(8000);
      page.on('pageerror', (e) => errors.push(`${who} ${path}: ${e.message}`));
      page.on('console', (m) => { if (m.type() === 'error' && !/401 \(Unauthorized\)/.test(m.text())) errors.push(`${who} ${path}: ${m.text()}`); });
      await page.goto(url + path); await page.waitForLoadState('networkidle');
      return page;
    },
    /** Pages left open keep refreshing, and their errors would be blamed on the next file. */
    async closePages() { await Promise.all(browser.contexts().map((c) => c.close())); },
    async stop() { await browser.close(); server.closeAllConnections(); await new Promise((r) => server.close(r)); await mongoose.connection.dropDatabase(); await mongoose.disconnect(); },
  };
}
