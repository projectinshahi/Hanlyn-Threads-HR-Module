import { Counter } from '../models/index.js';

/** nextId('ADJ') -> 'ADJ-023'. Atomic, so parallel requests never share a number. */
export async function nextId(prefix, width = 3) {
  const c = await Counter.findByIdAndUpdate(prefix, { $inc: { value: 1 } }, { upsert: true, returnDocument: 'after' });
  return `${prefix}-${String(c.value).padStart(width, '0')}`;
}
export const setCounter = (prefix, value) => Counter.findByIdAndUpdate(prefix, { value }, { upsert: true });
