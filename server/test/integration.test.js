import { describe, expect, it } from 'vitest';
import { fromFactory, toFactory } from '@mrg/shared';
import { useDatabase, anonymous, as, golden } from './helpers.js';
import { AuditLog, IntegrationSettings, Machine, SyncLog } from '../src/models/index.js';
import { connectionSettings } from '../src/features/integration/settings.js';

useDatabase();
const g = golden('system');
const moment = (minutes) => fromFactory(g.dayOfAbs0, 0).getTime() + Math.round(minutes * 6e4);
const TOKEN = 'a-brand-new-secret-token-9z8y';
const GOOD = { baseUrl: 'https://devices.example.com/v3', authType: 'API Key (Header)', frequency: 10, enabled: true };

describe('integration', () => {
  it.each([['get', ''], ['put', ''], ['post', '/test'], ['post', '/sync']])('%s /integration%s is for the Super Admin', async (method, url) => {
    expect((await anonymous()[method](`/api/integration${url}`)).status).toBe(401);
    for (const who of ['hr', 'payroll', 'management', 'manager', 'viewer']) expect((await (await as(who))[method](`/integration${url}`)).status, who).toBe(403);
    expect((await (await as('admin', { preview: 'HR Manager' }))[method](`/integration${url}`)).status).toBe(403);
  });
  it('is seeded with the prototype’s history, totals and errors', async () => {
    const { body } = await (await as('admin')).get('/integration').expect(200);
    expect(body.syncs.map((l) => [l.id, new Date(l.startedAt).getTime(), l.received, l.processed, l.failed, l.duplicates, l.status, l.note])).toEqual(g.syncLogs.map((l) => [l.id, moment(l.start), l.rec, l.proc, l.fail, l.dup, l.status, l.note]));
    body.syncs.forEach((l, i) => expect(Math.abs(new Date(l.completedAt) - moment(g.syncLogs[i].end))).toBeLessThan(2));
    expect(body.totals).toEqual({ received: g.api.received, processed: g.api.processed, failed: g.api.failed, duplicates: g.api.dups }); expect(Math.abs(new Date(body.lastSuccessAt) - moment(g.api.lastOk))).toBeLessThan(2);
    expect(body.settings).toEqual({ baseUrl: g.api.url, authType: 'Bearer Token', tokenSet: true, tokenTail: '3f9a', frequency: 5, enabled: true });
    expect(body.connection).toEqual({ label: 'Connected · device issues', tone: 'orange' }); expect(body.machines).toHaveLength(7); expect(toFactory(body.nextSyncAt).minute).toBe(940);
  });
  it('tests the connection', async () => {
    const { body } = await (await as('admin')).post('/integration/test').expect(200); expect(body).toEqual({ ok: true, latencyMs: 184, message: 'Connected · 184 ms · 7 devices visible · 2 reporting errors' });
    expect((await IntegrationSettings.findById('default').lean()).lastTest.ok).toBe(true); expect((await AuditLog.findOne({ action: 'Test' }).lean()).description).toBe('Connection test succeeded');
  });
  it('saves settings, keeps the token secret and keeps it when left blank', async () => {
    const c = await as('admin'); const saved = await c.put('/integration').send({ ...GOOD, token: TOKEN }).expect(200);
    expect(saved.body.settings).toEqual({ ...GOOD, tokenSet: true, tokenTail: '9z8y' }); expect((await connectionSettings()).token).toBe(TOKEN);
    await c.put('/integration').send({ ...GOOD, token: '' }).expect(200); expect((await connectionSettings()).token).toBe(TOKEN);
    const stored = await IntegrationSettings.collection.findOne({ _id: 'default' }); const everything = JSON.stringify([stored, await AuditLog.find().lean(), saved.body, (await c.get('/integration')).body]);
    expect(everything).not.toContain(TOKEN); expect(JSON.stringify([saved.body, await AuditLog.find().lean()])).not.toContain(stored.tokenCipher);
    expect((await AuditLog.find({ module: 'API Integration', action: 'Update' }).sort('_id').lean()).map((a) => a.description)).toEqual(['API configuration updated (auth: API Key (Header), every 10 min, enabled, token replaced)', 'API configuration updated (auth: API Key (Header), every 10 min, enabled)']);
  });
  it('validates settings', async () => {
    const c = await as('admin'); const fields = async (b) => { const r = await c.put('/integration').send({ ...GOOD, ...b }); return r.status === 400 ? r.body.error.fields : r.status; };
    for (const baseUrl of ['http://devices.example.com', 'ftp://x.y', 'https://', 'https://nodot', 'https://user:secret@devices.example.com', '', undefined]) expect(await fields({ baseUrl }), String(baseUrl)).toEqual({ baseUrl: 'Enter a valid https:// URL' });
    expect(await fields({ token: 'short' })).toEqual({ token: 'Token looks too short (min 16 characters)' });
    expect(await fields({ authType: 'x', frequency: 7, enabled: 'yes' })).toEqual({ authType: 'Select an authentication type', frequency: 'Select a sync frequency', enabled: 'Select a status' });
  });
  it('explains a failed test', async () => {
    const c = await as('admin'); const test = async () => (await c.post('/integration/test').expect(200)).body;
    await IntegrationSettings.updateOne({ _id: 'default' }, { tokenCipher: null }); expect(await test()).toMatchObject({ ok: false, message: 'Authentication failed (401) — API token missing' });
    await IntegrationSettings.updateOne({ _id: 'default' }, { baseUrl: 'http://x.y' }); expect((await test()).message).toBe('Invalid base URL — must start with https://');
    await c.put('/integration').send({ ...GOOD, enabled: false }).expect(200); expect((await test()).message).toBe('API integration is disabled');
    const { body } = await c.get('/integration'); expect([body.connection.label, body.nextSyncAt, body.settings.tokenSet]).toEqual(['Disabled', null, false]);
    expect((await AuditLog.find({ action: 'Test' }).sort('-_id').lean())[0].description).toBe('Connection test failed: API integration is disabled');
  });
  it('works before anything was configured', async () => {
    await IntegrationSettings.deleteMany({}); await SyncLog.deleteMany({}); await Machine.updateMany({}, { status: 'Online' }); const c = await as('admin');
    expect((await c.get('/integration').expect(200)).body).toMatchObject({ settings: { baseUrl: '', tokenSet: false, enabled: false }, syncs: [], lastSuccessAt: null });
    expect((await c.post('/integration/sync').expect(200)).body.status).toBe('Failed');
    expect((await c.put('/integration').send({ ...GOOD, token: TOKEN }).expect(200)).body).toMatchObject({ connection: { label: 'Connected' }, settings: { tokenTail: '9z8y' }, totals: { received: 0 } });
  });
});
