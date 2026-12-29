import { afterEach, vi } from 'vitest';
import { cleanup } from '@testing-library/react';

afterEach(() => { cleanup(); localStorage.clear(); sessionStorage.clear(); });
window.matchMedia ??= () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
window.scrollTo = () => {};
HTMLCanvasElement.prototype.getContext = () => null; // jsdom cannot draw; charts are checked in the browser
vi.mock('chart.js', () => { class Chart { destroy() {} static register() {} static defaults = { font: {} }; } return { Chart, ...Object.fromEntries(['BarController', 'BarElement', 'LineController', 'LineElement', 'PointElement', 'CategoryScale', 'LinearScale', 'Tooltip', 'Legend', 'Filler'].map((k) => [k, {}])) }; });
