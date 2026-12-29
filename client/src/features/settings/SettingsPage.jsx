import { Loaded, PageHead, Tabs } from '../../components/index.js';
import { useApi } from '../../lib/query.js';
import { useFilters } from '../../lib/useFilters.js';
import { AlertsTab } from './AlertsTab.jsx';
import { DemoTab } from './DemoTab.jsx';
import { HolidaysTab } from './HolidaysTab.jsx';
import { RulesTab } from './RulesTab.jsx';

const TABS = [['rules', 'Attendance Rules', RulesTab], ['hol', 'Holidays & Weekly Off', HolidaysTab], ['alerts', 'Alerts', AlertsTab], ['demo', 'Demo Data', DemoTab]];

export default function SettingsPage() {
  const settings = useApi('/settings'); const [f, setF] = useFilters({ tab: 'rules' });
  return <Loaded query={settings}>{(data) => {
    const tabs = TABS.filter(([k]) => k !== 'demo' || data.demo.on); const [key, , Tab] = tabs.find(([k]) => k === f.tab) || tabs[0];
    return <><PageHead title="Settings" text={`Attendance rules, holidays${data.demo.on ? ', alert thresholds and demo controls' : ' and alert thresholds'}.`} />
      <Tabs style={{ flexWrap: 'wrap' }} items={tabs.map(([k, l]) => [k, l])} value={key} onChange={(tab) => setF({ tab })} /><Tab key={JSON.stringify(data.rules)} {...data} /></>;
  }}</Loaded>;
}
