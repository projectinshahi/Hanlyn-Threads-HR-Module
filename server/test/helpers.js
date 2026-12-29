/** Test database, frozen clock and signed-in requests. Each test file gets its own database, dropped afterwards. */
import fs from 'node:fs';
import crypto from 'node:crypto';
import mongoose from 'mongoose';
import request from 'supertest';
import { beforeAll, afterAll } from 'vitest';
import { createApp } from '../src/app.js';
import { signToken } from '../src/core/auth.js';
import { clock } from '../src/core/clock.js';
import { User } from '../src/models/index.js';
import { seedDatabase } from '../src/seed/index.js';

export const TODAY = '2026-12-29'; // the day golden files were recorded, 03:40 PM
export const golden = (name) => JSON.parse(fs.readFileSync(new URL(`./fixtures/golden-${name}.json`, import.meta.url), 'utf8'));
const LOGIN = { admin: 'U-001', hr: 'U-002', management: 'U-003', manager: 'U-004', viewer: 'U-005', payroll: 'U-006' };

/** Call at the top of a test file. seed: 'full' | 'core' (no feature seeds) | 'none' */
export function useDatabase({ seed = 'full' } = {}) {
  const base = process.env.TEST_MONGO_URI || 'mongodb://127.0.0.1:27017';
  beforeAll(async () => {
    await mongoose.connect(`${base}/mrg_test_${crypto.randomBytes(5).toString('hex')}`);
    if (seed !== 'none') await seedDatabase({ today: TODAY, features: seed === 'full' });
    clock.freeze(TODAY);
  });
  afterAll(async () => { clock.freeze(null); await mongoose.connection.dropDatabase(); await mongoose.disconnect(); });
}

let app;
/** const hr = await as('hr'); await hr.get('/employees') — roles: admin hr management manager viewer payroll */
export async function as(who, { preview } = {}) {
  app ??= createApp();
  const token = signToken(await User.findById(LOGIN[who]).lean());
  const call = (method) => (url) => { const r = request(app)[method](`/api${url}`).set('Authorization', `Bearer ${token}`); return preview ? r.set('X-Preview-Role', preview) : r; };
  return { get: call('get'), post: call('post'), put: call('put'), patch: call('patch'), delete: call('delete') };
}
export const anonymous = () => { app ??= createApp(); return request(app); };
