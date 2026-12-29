/** Part E. Mounted at /api/payroll. Endpoints: see CONTRACTS.md */
import { Router } from 'express';
import { adjustmentRouter } from './adjustments.js';
import { overtimeRouter } from './overtime.js';
import { reportRouter } from './reports.js';
import { runRouter } from './runRoutes.js';
import { salaryRouter } from './salaries.js';
import { settingsRouter } from './settings.js';
import { templateRouter } from './templates.js';

export const router = Router();
router.use('/templates', templateRouter);
router.use('/salaries', salaryRouter);
router.use('/overtime', overtimeRouter);
router.use('/adjustments', adjustmentRouter);
router.use('/reports', reportRouter);
router.use('/settings', settingsRouter);
router.use('/', runRouter);
