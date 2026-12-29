import { NOTIFICATION_CATEGORIES } from '@mrg/shared';
import { Button, Card, Empty, IconButton, Loaded, PageHead, Segmented, Select } from '../../components/index.js';
import { api } from '../../lib/api.js';
import { LIVE_MS, useAction, useApi } from '../../lib/query.js';
import { useFilters } from '../../lib/useFilters.js';
import { NotificationItem, useReadAll } from './NotificationItem.jsx';

export default function NotificationsPage() {
  const [f, setF] = useFilters({ category: '', status: '' }); const list = useApi('/notifications', {}, { refetchInterval: LIVE_MS }); const readAll = useReadAll();
  const read = useAction((n) => api.post(`/notifications/${n.id}/read`), { success: 'Marked as read' }); const unread = list.data?.unread ?? 0;
  return <><PageHead title="Notifications" text={`Machine, sync and attendance alerts. ${unread} unread.`}><Button icon="check" disabled={!unread} busy={readAll.isPending} onClick={() => readAll.mutate()}>Mark all as read</Button></PageHead>
    <Loaded query={list}>{({ rows }) => {
      const shown = rows.filter((n) => (!f.category || n.category === f.category) && (!f.status || n.read === (f.status === 'read')));
      return <Card raw><div className="filters"><Select label="Category" all="All categories" options={NOTIFICATION_CATEGORIES} value={f.category} onChange={(category) => setF({ category })} /><Segmented items={[['', 'All'], ['unread', 'Unread'], ['read', 'Read']]} value={f.status} onChange={(status) => setF({ status })} /></div>
        {shown.length ? shown.map((n) => <div key={n.id} style={{ display: 'flex', alignItems: 'stretch' }}><NotificationItem item={n} style={{ flex: 1, minWidth: 0 }} />{!n.read && <span style={{ alignSelf: 'center', marginRight: 8 }}><IconButton icon="check" label="Mark as read" onClick={() => read.mutate(n)} /></span>}</div>) : <Empty icon="bell" title="No notifications" text="Nothing in this category." />}</Card>;
    }}</Loaded></>;
}
