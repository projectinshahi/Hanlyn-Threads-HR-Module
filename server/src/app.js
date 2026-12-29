import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { config } from './core/config.js';
import { authenticate, requireFreshPassword } from './core/auth.js';
import { errorHandler, notFoundHandler } from './core/errors.js';
import { bootstrapRouter } from './core/bootstrap.js';
import { publicRouter as authPublic, router as auth } from './features/auth/routes.js';
import { router as users } from './features/users/routes.js';
import { router as permissions } from './features/permissions/routes.js';
import { router as profile } from './features/profile/routes.js';
import { router as audit } from './features/audit/routes.js';
import { router as settings } from './features/settings/routes.js';
import { router as employees } from './features/employees/routes.js';
import { router as departments } from './features/departments/routes.js';
import { router as attendance } from './features/attendance/routes.js';
import { router as machines } from './features/machines/routes.js';
import { router as areas } from './features/areas/routes.js';
import { router as integration } from './features/integration/routes.js';
import { router as notifications } from './features/notifications/routes.js';
import { router as payroll } from './features/payroll/routes.js';
import { router as dashboard } from './features/dashboard/routes.js';
import { router as live } from './features/live/routes.js';
import { router as reports } from './features/reports/routes.js';
import { router as search } from './features/search/routes.js';

const features = { auth, users, permissions, profile, audit, settings, employees, departments, attendance, machines, areas, integration, notifications, payroll, dashboard, live, reports, search };

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy); // otherwise every visitor behind a proxy shares one address
  app.use(helmet({ contentSecurityPolicy: { directives: { 'style-src': ["'self'", "'unsafe-inline'"], 'img-src': ["'self'", 'data:', 'blob:'],
    'worker-src': ["'self'", 'blob:'], // large Excel exports are compressed in a blob worker
    ...(config.production ? {} : { 'upgrade-insecure-requests': null }), // without HTTPS it would block the page's own files on other computers
  } } }));
  app.use(express.json({ limit: '200kb' }));
  app.use(cookieParser());

  const api = express.Router();
  api.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  api.get('/health', (_req, res) => res.json({ ok: true }));
  api.use('/auth', authPublic);
  api.use(authenticate, requireFreshPassword); // everything below needs a session
  api.use('/bootstrap', bootstrapRouter);
  for (const [name, router] of Object.entries(features)) api.use(`/${name}`, router);
  api.use(notFoundHandler);
  app.use('/api', api);

  // One-process deployment: serve the built client if it exists.
  const dist = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../client/dist');
  if (fs.existsSync(dist)) {
    app.use(express.static(dist));
    app.get('/{*path}', (_req, res) => res.sendFile('index.html', { root: dist }));
  }
  app.use(errorHandler);
  return app;
}
