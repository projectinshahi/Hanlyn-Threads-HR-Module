/** npm run seed            seeds an empty database
 *  npm run seed -- --reset replaces existing data */
import mongoose from 'mongoose';
import { config } from '../core/config.js';
import { User } from '../models/index.js';
import { seedDatabase } from './index.js';

if (config.production || !config.demoMode) { console.error('Refusing to seed demo data: NODE_ENV is production or DEMO_MODE is not true.'); process.exit(1); }
await mongoose.connect(config.mongoUri);
if ((await User.estimatedDocumentCount()) && !process.argv.includes('--reset')) {
  console.error(`Database "${mongoose.connection.name}" already has data. To replace ALL of it with demo data: npm run seed -- --reset`);
  await mongoose.disconnect(); process.exit(1);
}
const r = await seedDatabase();
console.log(`Seeded "${mongoose.connection.name}" for ${r.today}: ${r.employees} employees, ${r.punches.toLocaleString('en-IN')} punches, ${r.leaves} leave days. Restart the API if it is running.`);
await mongoose.disconnect();
