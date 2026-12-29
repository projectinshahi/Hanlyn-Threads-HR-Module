/** The adapters this installation uses. Add real device platforms here. */
import { registerAdapter } from './index.js';
import { simulator } from './simulator.js';

registerAdapter(simulator);
