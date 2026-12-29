/** Checks the stand-in the other parts test against. Delete together with mocks/attendanceService.js. */
import { expect, it } from 'vitest';
import * as mock from './mocks/attendanceService.js';
import * as real from '../src/features/attendance/service.js';
import { TODAY, useDatabase } from './helpers.js';

useDatabase({ seed: 'core' });
it('offers every service function and agrees with the prototype', async () => {
  expect(Object.keys(real).filter((k) => !mock[k])).toEqual([]);
  const [s] = await mock.getSummaries({ from: TODAY, to: TODAY });
  expect(s).toMatchObject({ total: 248, inside: 176, present: 210, late: 24, absent: 21, incomplete: 2 });
  const [now] = await mock.getInsideSeries({ date: TODAY, minutes: [940] });
  expect(Math.abs(now - 176)).toBeLessThanOrEqual(s.verify); // unmatched punches are "verify", not inside
  const user = { _id: 'U-002', name: 'HR' }; const bad = (await mock.getDayRecords({ from: '2026-12-01', to: '2026-12-28' })).filter((r) => r.status === 'Incomplete').slice(0, 2);
  expect(await mock.createReviews({ items: bad, remark: 'Checked', user })).toBe(2); expect(await mock.createReviews({ items: bad, remark: 'Checked', user })).toBe(0);
  expect(await mock.getReviews({ from: '2026-12-01', to: TODAY })).toHaveLength(2);
  expect((await mock.getEmployeeSummaries({ from: '2026-12-01', to: TODAY, department: 'PRD' })).length).toBeGreaterThan(50);
});
