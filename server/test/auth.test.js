import bcrypt from 'bcryptjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { anonymous, as, useDatabase } from './helpers.js';
import { config } from '../src/core/config.js';
import { hashPassword } from '../src/core/passwords.js';
import { AuditLog, User } from '../src/models/index.js';

useDatabase();
const login = (email, password, extra) => anonymous().post('/api/auth/login').send({ email, password, ...extra });
const cookieOf = (res) => res.headers['set-cookie']?.[0] || '';

describe('login', () => {
  it('signs in with the email or the short name, in any letter case', async () => {
    for (const name of ['hr@mrgarments.com', 'HR', ' Hr@MRgarments.com ']) {
      const res = await login(name, 'Hr@12345').expect(200);
      expect(res.body.user).toMatchObject({ id: 'U-002', role: 'HR Manager', lastLoginAt: '2026-12-29T10:10:00.000Z' });
      expect(JSON.stringify(res.body)).not.toMatch(/passwordHash|tokenVersion/);
      await anonymous().get('/api/bootstrap').set('Cookie', cookieOf(res).split(';')[0]).expect(200);
    }
    const last = await AuditLog.findOne({ userId: 'U-002' }).sort('-_id').lean();
    expect([last.action, last.module, last.description]).toEqual(['Login', 'Authentication', expect.stringMatching(/ logged in \(HR Manager\)$/)]);
  });
  it('sets a safe cookie that outlives the browser only when asked', async () => {
    const short = cookieOf(await login('hr', 'Hr@12345')); const long = cookieOf(await login('hr', 'Hr@12345', { remember: true }));
    for (const c of [short, long]) { expect(c).toMatch(/HttpOnly/i); expect(c).toMatch(/SameSite=Strict/i); }
    expect(short).not.toMatch(/Max-Age/i); expect(long).toMatch(/Max-Age=28800/i);
  });
  it('gives the same answer for an unknown account and a wrong password', async () => {
    const a = await login('hr', 'nope'); const b = await login('nobody@mrgarments.com', 'nope');
    expect([a.status, a.body]).toEqual([401, { error: { code: 'UNAUTHENTICATED', message: 'Incorrect email or password. Please try again.' } }]);
    expect([b.status, b.body]).toEqual([a.status, a.body]); expect(cookieOf(a)).toBe('');
  });
  it('does the same password work for an unknown account, so timing tells nothing', async () => {
    const compare = vi.spyOn(bcrypt, 'compare');
    await login('unknown.person', 'nope'); await login('manager.unknown@mrgarments.com', 'nope');
    expect(compare.mock.calls.map(([, hash]) => bcrypt.getRounds(hash))).toEqual([4, 4]); compare.mockRestore();
  });
  it('lets the password decide when two accounts share the part before the @', async () => {
    await User.create({ _id: 'U-901', name: 'Second HR', email: 'hr@branch.example', role: 'Read-only User', passwordHash: await hashPassword('Branch#2026') });
    try {
      expect((await login('hr', 'Hr@12345').expect(200)).body.user.id).toBe('U-002'); expect((await login('hr', 'Branch#2026').expect(200)).body.user.id).toBe('U-901'); await login('hr', 'neither').expect(401);
      await User.updateOne({ _id: 'U-901' }, { passwordHash: await hashPassword('Hr@12345') });
      const both = await login('hr', 'Hr@12345').expect(401); expect(both.body.error.message).toMatch(/full email address/); expect(cookieOf(both)).toBe('');
      expect((await login('hr@branch.example', 'Hr@12345').expect(200)).body.user.id).toBe('U-901');
    } finally { await User.deleteOne({ _id: 'U-901' }); }
  });
  it('mentions deactivation only after the right password', async () => {
    await User.updateOne({ _id: 'U-005' }, { status: 'Inactive' });
    expect((await login('viewer', 'wrong')).status).toBe(401);
    const res = await login('viewer', 'View@123'); expect([res.status, res.body.error.code, cookieOf(res)]).toEqual([403, 'ACCOUNT_INACTIVE', '']);
    await User.updateOne({ _id: 'U-005' }, { status: 'Active' });
  });
  it('validates input and ignores query objects and patterns', async () => {
    const empty = await login('', ''); expect(empty.status).toBe(400);
    expect(empty.body.error.fields).toEqual({ email: 'Enter your email or username', password: 'Enter your password' });
    expect((await login({ $ne: null }, { $ne: null })).status).toBe(400);
    expect((await login('.*', 'Admin@123')).status).toBe(401); expect((await login('adm', 'Admin@123')).status).toBe(401);
  });
  it('allows 10 failures per account, whatever the spelling, and does not count successes', async () => {
    for (let i = 0; i < 12; i++) await login('md', 'Mgmt@123').expect(200);
    const spellings = ['md', 'MD', 'md@mrgarments.com', 'Md@MrGarments.com', ' md '];
    for (let i = 0; i < 10; i++) expect((await login(spellings[i % 5], 'wrong')).status).toBe(401);
    for (const s of spellings) { const r = await login(s, 'Mgmt@123'); expect([r.status, r.body.error.code]).toEqual([429, 'TOO_MANY_ATTEMPTS']); }
    await login('payroll', 'Pay@1234').expect(200); // others are not affected
  });
  it('limits parallel guesses and unknown accounts in the same way', async () => {
    const codes = (await Promise.all(Array.from({ length: 25 }, () => login('ghost', 'x')))).map((r) => r.status);
    expect(codes.filter((c) => c === 401)).toHaveLength(10); expect(codes.filter((c) => c === 429)).toHaveLength(15);
  });
});

describe('the rest of auth', () => {
  it('forgot password never tells whether an account exists', async () => {
    const ask = (email) => anonymous().post('/api/auth/forgot-password').send({ email });
    const [a, b] = [await ask('hr@mrgarments.com'), await ask('no@mrgarments.com')];
    expect([a.status, b.status]).toEqual([200, 200]); expect(a.body.message.replace('hr@', 'no@')).toBe(b.body.message);
    expect((await ask('hr')).body.error.fields).toEqual({ email: 'Enter a valid email address' });
  });
  it('login-info gives figures in demo mode only', async () => {
    const get = async () => (await anonymous().get('/api/auth/login-info').expect(200)).body;
    const demo = await get(); expect(demo).toMatchObject({ demo: true, inside: 176, total: 248 }); expect(demo.machines).toHaveLength(4);
    expect(demo.machines[3]).toEqual({ name: 'Warehouse', status: 'Sync Error' });
    config.demoMode = false; try { expect(await get()).toEqual({ demo: false }); } finally { config.demoMode = true; }
  });
  it('logout ends this session on the server and no other', async () => {
    await User.updateOne({ _id: 'U-003' }, { endedSessions: [{ id: 'long ago', until: new Date(Date.now() - 1000) }] });
    const here = await as('management'); const elsewhere = await as('management'); await here.get('/bootstrap').expect(200);
    await here.post('/auth/logout').expect(200); await here.get('/bootstrap').expect(401); await here.post('/auth/logout').expect(401);
    const { body } = await elsewhere.get('/bootstrap').expect(200); expect(JSON.stringify(body)).not.toContain('endedSessions');
    expect((await User.findById('U-003').lean()).endedSessions).toHaveLength(1);
  });
  it('logout needs a session, clears the cookie and is logged', async () => {
    await anonymous().post('/api/auth/logout').expect(401);
    const res = await (await as('manager')).post('/auth/logout').expect(200);
    expect(res.body).toEqual({ ok: true }); expect(cookieOf(res)).toMatch(/mrg_session=;/);
    expect(await AuditLog.countDocuments({ userId: 'U-004', action: 'Logout' })).toBe(1);
  });
});

describe('profile', () => {
  beforeEach(async () => { await User.updateOne({ _id: 'U-005' }, { passwordHash: await hashPassword('View@123'), mustChangePassword: false }); });
  it('shows the account and its own latest activity to every role', async () => {
    await anonymous().get('/api/profile').expect(401);
    const { body } = await (await as('admin')).get('/profile').expect(200);
    expect(body.user.id).toBe('U-001'); expect(body.permissions.users).toBe('edit'); expect(body.activity.length).toBeGreaterThanOrEqual(6); expect(body.activity.length).toBeLessThanOrEqual(10);
    expect(new Set(body.activity.map((a) => a.user))).toEqual(new Set(['System Administrator']));
    await (await as('viewer')).get('/profile').expect(200);
  });
  it('checks the current and the new password', async () => {
    const c = await as('viewer'); const put = async (currentPassword, newPassword) => (await c.put('/profile/password').send({ currentPassword, newPassword })).body.error?.fields;
    expect(await put('bad', 'Better#2026')).toEqual({ currentPassword: 'Current password is incorrect' });
    for (const weak of ['Ab1!', 'NoDigits!!', 'NoSymbol123']) expect(await put('View@123', weak)).toEqual({ newPassword: 'Min 8 characters with a number and a symbol' });
    expect(await put('View@123', 'View@123')).toEqual({ newPassword: 'New password must be different' });
    expect(await put('View@123', `a1!${'x'.repeat(80)}`)).toEqual({ newPassword: 'Use at most 72 characters' });
  });
  it('replaces a temporary password, ends other sessions and keeps this one', async () => {
    await User.updateOne({ _id: 'U-005' }, { mustChangePassword: true });
    const c = await as('viewer'); expect((await c.get('/profile')).body.error.code).toBe('PASSWORD_CHANGE_REQUIRED');
    const res = await c.put('/profile/password').send({ currentPassword: 'View@123', newPassword: 'Better#2026', remember: true }).expect(200);
    expect(res.body).toEqual({ ok: true }); expect(cookieOf(res)).toMatch(/Max-Age/i);
    await c.get('/bootstrap').expect(401);
    const { body } = await anonymous().get('/api/bootstrap').set('Cookie', cookieOf(res).split(';')[0]).expect(200); expect(body.user.mustChangePassword).toBe(false);
    await login('viewer', 'Better#2026').expect(200);
    const entry = await AuditLog.findOne({ userId: 'U-005', description: 'Password changed' }).lean(); expect(entry.module).toBe('Authentication');
    expect(await AuditLog.countDocuments({ description: /Better#2026|View@123/ })).toBe(0);
  });
});
