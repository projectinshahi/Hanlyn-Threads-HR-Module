import { ApiError } from './errors.js';
/** Placeholder for contract functions a Phase 1 owner has not written yet. */
export const todo = (name, owner) => () => { throw new ApiError(501, 'NOT_BUILT', `${name} is not built yet (part ${owner}).`); };
