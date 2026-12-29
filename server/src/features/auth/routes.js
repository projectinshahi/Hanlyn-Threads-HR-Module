/** Part A. Mounted at /api/auth. Endpoints: see CONTRACTS.md */
import { Router } from 'express';

/** Reached without a session: login, forgot-password. */
export const publicRouter = Router();
/** Needs a session: logout. */
export const router = Router();
