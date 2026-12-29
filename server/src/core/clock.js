/**
 * The only source of "now" for business logic. Never call new Date() for that.
 * In demo mode "now" is a pretend time: 03:40 PM on the seeded day, then running in real time and
 * stopping at 11:59 PM, as in the prototype. Otherwise it is the real time in IST.
 */
import { toFactory, fromFactory } from '@mrg/shared';
import { config } from './config.js';
import { DemoClock } from '../models/index.js';

export const DEMO_START_MINUTE = 940;
let demo = null; // { date, minute, startedAt }
let frozen = null;

export const clock = {
  async load() { demo = config.demoMode ? await DemoClock.findById('default').lean() : null; },
  /** @returns {{ date: string, minute: number, at: Date }} */
  now() {
    if (frozen) return { ...frozen };
    if (demo) {
      const minute = Math.min(1439, demo.minute + (Date.now() - new Date(demo.startedAt).getTime()) / 6e4);
      return { date: demo.date, minute, at: fromFactory(demo.date, minute) };
    }
    const at = new Date();
    return { ...toFactory(at), at };
  },
  async startDemo(date, minute = DEMO_START_MINUTE) {
    demo = { date, minute, startedAt: new Date() };
    await DemoClock.findByIdAndUpdate('default', demo, { upsert: true });
  },
  async resetDemo() { if (demo) await this.startDemo(demo.date); },
  get isDemo() { return !!demo || (!!frozen && config.demoMode); },
  /** tests only */
  freeze(date, minute = DEMO_START_MINUTE) { frozen = date ? { date, minute, at: fromFactory(date, minute) } : null; },
};
