import { useEffect, useRef } from 'react';
import { Chart as ChartJs, BarController, BarElement, LineController, LineElement, PointElement, CategoryScale, LinearScale, Tooltip, Legend, Filler } from 'chart.js';
import { useIsDark } from '../lib/theme.js';

ChartJs.register(BarController, BarElement, LineController, LineElement, PointElement, CategoryScale, LinearScale, Tooltip, Legend, Filler);

/**
 * <Chart type="bar" data={{ labels, datasets }} options={…} label="Attendance trend" height="s" />
 * data and options are plain Chart.js. height: '' 280px | 's' 220px | 'l' 320px
 */
export function Chart({ type, data, options = {}, label, height = '' }) {
  const canvas = useRef(null); const dark = useIsDark(); const drawn = useRef(false);
  const key = JSON.stringify([type, data, options]);
  useEffect(() => {
    const grid = dark ? '#252d39' : '#eef0f4'; const text = dark ? '#8792a6' : '#67728a';
    ChartJs.defaults.font.family = '"Inter Variable",Inter,system-ui,sans-serif'; ChartJs.defaults.color = text;
    const scales = Object.fromEntries(Object.entries(options.scales || {}).map(([k, s]) => [k, { ...s, grid: { color: grid, drawTicks: false, ...s.grid }, border: { display: false }, ticks: { padding: 6, ...s.ticks } }]));
    const chart = new ChartJs(canvas.current, { type, data: JSON.parse(JSON.stringify(data)), options: { responsive: true, maintainAspectRatio: false, animation: drawn.current ? false : { duration: 400 }, interaction: { mode: 'index', intersect: false }, ...options,
      plugins: { legend: { display: false }, ...options.plugins, tooltip: { backgroundColor: '#0f1b33', padding: 10, cornerRadius: 8, ...options.plugins?.tooltip } }, scales } });
    drawn.current = true;
    return () => chart.destroy();
    // key covers type, data and options by value
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, dark]);
  return <div className={`fig ${height}`}><canvas ref={canvas} role="img" aria-label={label} /></div>;
}
