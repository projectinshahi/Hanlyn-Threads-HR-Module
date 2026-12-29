import { config } from '../../core/config.js';
import { clock } from '../../core/clock.js';

/** Demo mode is switched on and this database holds demo data. */
export const demoOn = () => config.demoMode && clock.isDemo;
