/** Part D. Mounted at /api/integration. Endpoints: see CONTRACTS.md */
import { Router } from 'express';
import { API_AUTH_TYPES, SYNC_FREQUENCIES } from '@mrg/shared';
import { IntegrationSettings, Machine, SyncLog } from '../../models/index.js';
import { audit } from '../../core/audit.js';
import { requires } from '../../core/auth.js';
import { clock } from '../../core/clock.js';
import { encrypt } from '../../core/secrets.js';
import { parse, z } from '../../core/validate.js';
import { toMachine } from '../machines/serialize.js';
import { DeviceError, adapterFor } from './adapters/index.js';
import { latestSync, syncAll } from './ingest.js';
import { connectionSettings, loadSettings } from './settings.js';

const SYNCS_SHOWN = 200;
/** https only. A user name or password inside the address would be shown on screen, so it is refused too. */
const isSafeUrl = (s) => { try { const u = new URL(s); return /^https:\/\/[^\s]+\.[^\s]+/.test(s) && u.protocol === 'https:' && !u.username && !u.password; } catch { return false; } };

const Settings = z.object({
  baseUrl: z.string({ error: 'Enter a valid https:// URL' }).trim().max(300).refine(isSafeUrl, 'Enter a valid https:// URL'),
  authType: z.enum(API_AUTH_TYPES, { error: 'Select an authentication type' }),
  frequency: z.literal(SYNC_FREQUENCIES, { error: 'Select a sync frequency' }),
  enabled: z.boolean({ error: 'Select a status' }),
  token: z.string().trim().max(4000).refine((t) => !t || t.length >= 16, 'Token looks too short (min 16 characters)').optional(),
});

export const toSync = ({ _id, startedAt, completedAt, trigger, received, processed, failed, duplicates, status, note, machines }) => ({ id: _id, startedAt, completedAt, trigger, received, processed, failed, duplicates, status, note, machines: machines.map((m) => ({ machineId: m.machineId, received: m.received, status: m.status })) });

async function overview() {
  const now = clock.now().at;
  const [s, machines, syncs, last] = await Promise.all([loadSettings(), Machine.find().sort('_id').lean(), SyncLog.find({ startedAt: { $lte: now } }).sort('-startedAt -_id').limit(SYNCS_SHOWN).lean(), latestSync()]);
  const [label, tone] = !s.enabled ? ['Disabled', 'grey'] : machines.some((m) => m.enabled && m.status !== 'Online') ? ['Connected · device issues', 'orange'] : ['Connected', 'green'];
  return {
    settings: { baseUrl: s.baseUrl, authType: s.authType, tokenSet: !!s.tokenCipher, tokenTail: s.tokenTail, frequency: s.frequency, enabled: s.enabled },
    connection: { label, tone }, lastSuccessAt: s.lastSuccessAt,
    nextSyncAt: s.enabled ? new Date(Math.max(now, last ? last.startedAt.getTime() + s.frequency * 60_000 : 0)) : null,
    totals: { received: s.received, processed: s.processed, failed: s.failed, duplicates: s.duplicates },
    machines: machines.map(toMachine), syncs: syncs.map(toSync),
  };
}

/** @returns {{ ok, latencyMs, message }} */
async function testConnection() {
  const { enabled } = await loadSettings(); const connection = await connectionSettings();
  const failed = (message) => ({ ok: false, latencyMs: 0, message });
  if (!enabled) return failed('API integration is disabled');
  if (!isSafeUrl(connection.baseUrl)) return failed('Invalid base URL — must start with https://');
  if (!connection.token) return failed('Authentication failed (401) — API token missing');

  const machines = await Machine.find().lean(); let latencyMs = 0;
  for (const machine of new Map(machines.map((m) => [m.adapter, m])).values()) {
    let r;
    try { r = await adapterFor(machine).testConnection(connection); } catch (e) { r = failed(e instanceof DeviceError ? e.message : 'The device platform could not be reached'); }
    if (!r.ok) return { ...r, message: r.message.replaceAll(connection.token, '****') };
    latencyMs = Math.max(latencyMs, r.latencyMs);
  }
  const bad = machines.filter((m) => m.enabled && m.status !== 'Online').length;
  return { ok: true, latencyMs, message: `Connected · ${latencyMs} ms · ${machines.length} devices visible${bad ? ` · ${bad} reporting errors` : ''}` };
}

const view = requires('integration'); const edit = requires('integration', 'edit');

export const router = Router()
  .get('/', view, async (_req, res) => res.json(await overview()))
  .put('/', edit, async (req, res) => {
    const { token, ...values } = parse(Settings, req.body);
    await IntegrationSettings.findByIdAndUpdate('default', { $set: { ...values, ...(token && { tokenCipher: encrypt(token), tokenTail: token.slice(-4) }) } }, { upsert: true, runValidators: true, setDefaultsOnInsert: true });
    await audit(req, 'Update', 'API Integration', `API configuration updated (auth: ${values.authType}, every ${values.frequency} min, ${values.enabled ? 'enabled' : 'disabled'}${token ? ', token replaced' : ''})`);
    res.json(await overview());
  })
  .post('/test', edit, async (req, res) => {
    const result = await testConnection();
    await IntegrationSettings.updateOne({ _id: 'default' }, { $set: { lastTest: { at: clock.now().at, ok: result.ok, message: result.message } } });
    await audit(req, 'Test', 'API Integration', result.ok ? 'Connection test succeeded' : `Connection test failed: ${result.message}`);
    res.json(result);
  })
  .post('/sync', edit, async (req, res) => res.json(toSync(await syncAll({ trigger: 'manual', req }))));
