import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

dotenv.config({ path: path.join(path.dirname(fileURLToPath(import.meta.url)), '../../.env'), quiet: true });
const env = process.env;
const DEV_SECRET = 'dev-only-secret-do-not-use-in-production';

export const config = {
  production: env.NODE_ENV === 'production',
  port: +(env.PORT || 4000),
  mongoUri: env.MONGO_URI || 'mongodb://127.0.0.1:27017/mrg_attendance',
  jwtSecret: env.JWT_SECRET || DEV_SECRET,
  secretsKey: env.SECRETS_KEY || DEV_SECRET,
  sessionHours: +(env.SESSION_HOURS || 8),
  demoMode: (env.DEMO_MODE ?? 'true') === 'true',
  trustProxy: +(env.TRUST_PROXY || 0),
  clientOrigin: env.CLIENT_ORIGIN || 'http://localhost:5173',
};
if (config.production) {
  for (const [name, v] of [['JWT_SECRET', config.jwtSecret], ['SECRETS_KEY', config.secretsKey]]) {
    if (v === DEV_SECRET || v.startsWith('change-me') || v.length < 32) throw new Error(`${name} must be a random string of at least 32 characters in production`);
  }
}
