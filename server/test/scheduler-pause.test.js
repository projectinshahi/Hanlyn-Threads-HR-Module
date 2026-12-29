import { afterEach, expect, it, vi } from 'vitest';
import { useDatabase } from './helpers.js';
import { Machine } from '../src/models/index.js';
import { startDeviceScheduler, whilePaused } from '../src/features/integration/scheduler.js';

useDatabase();
let stop; afterEach(async () => { await stop?.(); vi.restoreAllMocks(); });

it('starts no device round while the database is being replaced', async () => {
  const reads = vi.spyOn(Machine, 'find'); stop = startDeviceScheduler({ everyMs: 5 });
  await vi.waitFor(() => expect(reads).toHaveBeenCalled());
  await whilePaused(async () => { reads.mockClear(); await new Promise((r) => { setTimeout(r, 60); }); expect(reads).not.toHaveBeenCalled(); });
  await vi.waitFor(() => expect(reads).toHaveBeenCalled());
});
