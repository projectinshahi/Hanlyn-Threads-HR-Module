import { Modal } from '../../components/index.js';
/** Part C. One employee's day: figures, timeline, explanation, review. Open with modal.open(<DayModal employeeId="MRG-EMP-001" date="2026-12-29" />) */
export function DayModal({ employeeId, date }) { return <Modal title={`${employeeId} · ${date}`} size="w">Part C builds this in phase 1.</Modal>; }
