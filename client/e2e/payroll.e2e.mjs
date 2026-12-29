/** Payroll: every page in light, dark and on a phone, then one month from review to payment. */
import fs from 'node:fs';

const PAGES = [['/payroll', 'Payroll Overview', 'admin'], ['/payroll/structure', 'Salary Structure', 'hr'], ['/payroll/salaries', 'Employee Salary Setup', 'hr'], ['/payroll/run', 'Monthly Payroll Processing', 'hr'], ['/payroll/calculation', 'Attendance & Salary Calculation', 'hr'], ['/payroll/overtime', 'Overtime Management', 'hr'], ['/payroll/adjustments', 'Deductions & Adjustments', 'hr'], ['/payroll/payslips', 'Payslips', 'hr'], ['/payroll/reports', 'Payroll Reports', 'payroll'], ['/payroll/reports?report=dept', 'Payroll Reports', 'payroll'], ...['attendance', 'overtime', 'salary', 'statutory'].map((t) => [`/payroll/settings?tab=${t}`, 'Payroll Settings', 'admin'])];
const LOOKS = [['light', {}], ['dark', { dark: true }], ['phone', { mobile: true }]];
const overflow = (p) => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const ready = (p) => p.locator('.content .loading').first().waitFor({ state: 'detached', timeout: 20000 }).catch(() => {});
const button = (p, name) => p.getByRole('button', { name, exact: true }); const dialog = (p) => p.getByRole('dialog');
const said = (p, text) => p.locator('.toast').filter({ hasText: text }).first().waitFor({ timeout: 20000 }).then(() => true, () => false);
const status = (p, text) => p.locator('.filters .bdg').filter({ hasText: text }).first().waitFor({ timeout: 20000 }).then(() => true, () => false);

export default async function run(app, check) {
  await Promise.all(LOOKS.map(async ([look, options]) => {
    for (const [path, title, who] of PAGES) {
      const p = await app.open(who, { path, ...options }); await p.getByRole('heading', { name: title, level: 1 }).waitFor(); await ready(p); await p.waitForTimeout(500);
      const wide = await overflow(p); check(`${look} ${path} has no sideways scrolling`, wide <= 0, String(wide)); check(`${look} ${path} loads`, !(await p.locator('.content').getByText(/could not be loaded|Part E/).count()));
      await check.shot(p, `payroll-${look}-${path.replace(/\W+/g, '_')}`); await p.context().close();
    }
  }));

  /* ---- dialogs that open on a page ---- */
  const hr = await app.open('hr', { path: '/payroll/structure' }); await button(hr, 'Create Template').click(); await dialog(hr).getByText('₹12,500').waitFor(); await check.shot(hr, 'payroll-template'); await button(hr, 'Cancel').click();
  await hr.goto(`${app.url}/payroll/salaries`); await hr.getByRole('button', { name: 'Edit salary' }).first().click(); await dialog(hr).getByText('Automatic salary breakdown').waitFor(); await dialog(hr).locator('.breakdown').waitFor(); await check.shot(hr, 'payroll-salary-form');
  await button(hr, 'Save salary').click(); check('a salary change needs a reason', await dialog(hr).getByText('Give a reason for the change').waitFor().then(() => true, () => false)); check('the account number is not shown', !/\d{9,}/.test(await dialog(hr).innerText())); await button(hr, 'Cancel').click();
  await hr.getByRole('button', { name: 'Salary history' }).first().click(); await dialog(hr).getByText('Current', { exact: true }).waitFor(); await button(hr, 'Close').last().click();
  await hr.goto(`${app.url}/payroll/overtime`); await button(hr, 'Review').first().click(); await check.shot(hr, 'payroll-overtime-review'); await button(hr, 'Approve').click(); check('overtime is approved', await said(hr, 'Overtime approved'));
  await hr.goto(`${app.url}/payroll/adjustments`); await button(hr, 'Add Adjustment').click(); await dialog(hr).getByLabel('Employee').selectOption('MRG-EMP-001'); await dialog(hr).getByLabel('Adjustment type').selectOption('Unpaid Leave'); await dialog(hr).getByText('do not deduct the same day twice').waitFor(); await dialog(hr).getByLabel(/Amount/).fill('250'); await dialog(hr).getByLabel(/Description/).fill('Left early, agreed'); await check.shot(hr, 'payroll-adjustment');
  await button(hr, 'Submit for approval').click(); check('double deductions must be confirmed', await said(hr, 'Confirm this is not already deducted')); await dialog(hr).getByRole('checkbox').check(); await button(hr, 'Submit for approval').click(); check('adjustment is submitted', await said(hr, 'Submitted for approval')); check('own adjustment cannot be approved', await hr.getByText('someone else must approve it').first().isVisible());

  /* ---- November from review to payment ---- */
  await hr.goto(`${app.url}/payroll/run?month=2026-11`); await button(hr, 'Submit for Review').click(); await check.shot(hr, 'payroll-submit'); await button(hr, 'Submit for review').click(); check('submitted', await status(hr, 'Under Review'));
  const md = await app.open('management', { path: '/payroll/run?month=2026-11' }); await button(md, 'Approve Payroll').click(); check('open exceptions block approval', await dialog(md).getByText('Cannot approve yet').isVisible()); await check.shot(md, 'payroll-cannot-approve'); await button(md, 'Close').last().click(); check('management gets no payslip or salary button', !(await md.getByRole('button', { name: /payslip|Configure/i }).count()));
  await button(hr, 'Review now').click(); await dialog(hr).getByText('Pending days').waitFor(); await check.shot(hr, 'payroll-exceptions'); await button(hr, 'Mark selected as reviewed').click(); check('exceptions are reviewed', await said(hr, /exception days? reviewed/));
  await md.reload(); await button(md, 'Approve Payroll').click(); await dialog(md).getByText('Approval freezes every record').waitFor(); await check.shot(md, 'payroll-approve'); await button(md, 'Approve payroll').click(); check('approved', await status(md, 'Approved')); await check.shot(md, 'payroll-approved');
  await hr.reload(); await button(hr, 'Process & Generate Payslips').click(); await button(hr, 'Process & generate payslips').click(); check('processed', await status(hr, 'Processed'));
  await button(hr, 'Mark as Paid').click(); await button(hr, 'Mark as paid').click(); check('payment needs a reference', await dialog(hr).getByText('Enter the payment reference').isVisible()); await dialog(hr).getByLabel(/Bank batch reference/).fill('NEFT-BATCH-1126'); await button(hr, 'Mark as paid').click(); check('paid', await status(hr, 'Paid')); await ready(hr); await check.shot(hr, 'payroll-paid');

  /* ---- record and payslip ---- */
  await hr.locator('tbody tr.click').first().click(); await dialog(hr).getByText('Net salary payable').waitFor(); await check.shot(hr, 'payroll-record'); await button(hr, 'Payslip').click(); await dialog(hr).locator('.slip').waitFor(); await check.shot(hr, 'payroll-payslip');
  const [file] = await Promise.all([hr.waitForEvent('download'), button(hr, 'Download PDF').last().click()]); const saved = await file.path(); check('payslip PDF is created', /^Payslip_MRG-EMP-\d+_2026-11\.pdf$/.test(file.suggestedFilename()) && fs.readFileSync(saved).subarray(0, 5).toString() === '%PDF-', file.suggestedFilename());
  if (process.env.SHOTS) fs.copyFileSync(saved, `${process.env.SHOTS}/payslip.pdf`);
  await hr.evaluate(() => { window.print = () => { window.printed = document.body.className; }; }); await button(hr, 'Print').click(); check('print shows only the payslip', (await hr.evaluate(() => window.printed)) === 'print-slip');
  await hr.emulateMedia({ media: 'print', colorScheme: 'dark' }); check('the page behind is not printed', !(await hr.locator('.shell').isVisible()) && await hr.locator('.slip').isVisible()); if (process.env.SHOTS) await hr.screenshot({ path: `${process.env.SHOTS}/payroll-print.png`, fullPage: true });

  /* ---- a new month, and what other roles see ---- */
  const admin = await app.open('admin', { path: '/payroll/run?month=2026-12' }); await button(admin, 'Generate Payroll').first().click(); await dialog(admin).getByText('payroll records calculated').waitFor({ timeout: 20000 }); await check.shot(admin, 'payroll-generate'); await button(admin, 'View payroll').click(); check('December is calculated', await status(admin, 'Calculated')); await check.shot(admin, 'payroll-run-december');
  const preview = await app.open('admin', { path: '/payroll/run?month=2026-11', preview: 'Management' }); await ready(preview); check('a preview cannot reverse an approval', !(await button(preview, 'Reverse Approval').count()));
  const viewer = await app.open('viewer', { path: '/payroll/reports' }); check('Read-only has no payroll reports', await viewer.getByText('You don’t have access to this screen').isVisible());
}
