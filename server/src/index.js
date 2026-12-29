import mongoose from 'mongoose';
import { config } from './core/config.js';
import { clock } from './core/clock.js';
import { createApp } from './app.js';
import { User } from './models/index.js';
import { startDeviceScheduler } from './features/integration/scheduler.js';

await mongoose.connect(config.mongoUri);
await clock.load();
if (!(await User.estimatedDocumentCount())) console.warn('The database is empty. Run "npm run seed" first.');
const server = createApp().listen(config.port, () => console.log(`API on http://localhost:${config.port}${clock.isDemo ? ` (demo clock: ${clock.now().date})` : ''}`));
const stop = startDeviceScheduler();
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { const idle = stop(); server.close(() => idle.then(() => mongoose.disconnect()).then(() => process.exit(0))); });
