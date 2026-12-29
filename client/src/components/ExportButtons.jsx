import { useState } from 'react';
import { fromFactory } from '@mrg/shared';
import { useApp, useNow } from '../app/AppContext.jsx';
import { exportRows } from '../lib/exporter.js';
import { Button } from './ui.jsx';

/**
 * CSV / Excel / PDF buttons.
 * build: () => ({ file, title, subtitle, columns: [{ label, value: (row) => text | number }], rows })
 * onExported(format) runs after a file was created, e.g. to write an audit entry.
 */
export function ExportButtons({ build, formats = ['csv', 'xlsx', 'pdf'], onExported }) {
  const { clock } = useApp(); const now = useNow(); const [busy, setBusy] = useState(null);
  const run = async (f) => { setBusy(f); const ok = await exportRows(f, { ...build(), today: clock.date, now: fromFactory(now.date, now.minute), demo: clock.demo }); setBusy(null); if (ok) onExported?.(f); };
  const look = { csv: ['dl', 'CSV'], xlsx: ['xls', 'Excel'], pdf: ['print', 'PDF'] };
  return formats.map((f) => <Button key={f} small icon={look[f][0]} busy={busy === f} onClick={() => run(f)}>{look[f][1]}</Button>);
}
