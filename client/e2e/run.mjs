/** npm run test:e2e — build the client first. Runs every *.e2e.mjs here; each exports default async (app, check) => {}. SHOTS=folder saves screenshots. */
import fs from 'node:fs';
import { start } from './lib.mjs';

const only = process.argv[2]; const app = await start(); let failed = 0; let passed = 0;
const check = (name, ok, detail = '') => { if (ok) passed++; else { failed++; console.log(`FAIL ${name} ${detail}`); } };
check.shot = async (page, name) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }); };
try {
  for (const f of fs.readdirSync(new URL('.', import.meta.url)).filter((x) => x.endsWith('.e2e.mjs') && (!only || x.includes(only)))) {
    try { await (await import(`./${f}`)).default(app, check); } catch (e) { check(f, false, e.message); }
    await app.closePages();
  }
  check('no browser errors', !app.errors.length, `\n  ${app.errors.join('\n  ')}`);
} finally { await app.stop(); }
console.log(`${passed} checks passed, ${failed} failed`); process.exitCode = failed ? 1 : 0;
