import { expect, it } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { useLocation } from 'react-router-dom';
import { renderPage } from '../../test/render.jsx';
import { BellMenu } from './BellMenu.jsx';
import NotificationsPage from './NotificationsPage.jsx';

const rows = [{ id: 'a', category: 'Machine Offline', title: 'MRG-005 is offline', body: 'x', link: '/machines/MRG-005', at: '2026-12-29T10:00:00Z', read: false }, { id: 'b', category: 'Payroll', title: 'Payroll approved', body: 'y', link: '/payroll', at: '2026-12-27T10:00:00Z', read: true }];
const Where = () => <p>at {useLocation().pathname}</p>;
const routes = { 'GET /notifications': ({ params }) => ({ rows: rows.slice(0, params.limit || 9), unread: 1 }), 'POST /notifications/a/read': { unread: 0 }, 'POST /notifications/read-all': { unread: 0 } };

it('page filters, marks as read and opens the linked page', async () => {
  const { calls } = renderPage(<><NotificationsPage /><Where /></>, { path: '/notifications', routes });
  await screen.findByText('Payroll approved'); screen.getByText('10 min ago'); screen.getByText('2 d ago'); fireEvent.click(screen.getByText('Unread')); await waitFor(() => expect(screen.queryByText('Payroll approved')).toBeNull());
  fireEvent.change(screen.getByLabelText('Category'), { target: { value: 'Payroll' } }); await screen.findByText('Nothing in this category.'); fireEvent.click(screen.getByText('All'));
  fireEvent.change(screen.getByLabelText('Category'), { target: { value: '' } }); fireEvent.click(await screen.findByLabelText('Mark as read')); await screen.findByText('Marked as read'); screen.getByText('at /notifications');
  fireEvent.click(screen.getByText('MRG-005 is offline')); await screen.findByText('at /machines/MRG-005'); expect(calls.filter((c) => c.path === '/notifications/a/read')).toHaveLength(2);
});
it('bell loads on opening, and hides the page link from roles without it', async () => {
  const { calls } = renderPage(<><BellMenu /><Where /></>, { role: 'Read-only User', routes }); const bell = await screen.findByLabelText('Notifications, 2 unread'); expect(calls.some((c) => c.path === '/notifications')).toBe(false);
  fireEvent.click(bell); await screen.findByText('MRG-005 is offline'); expect(calls.find((c) => c.path === '/notifications').params).toEqual({ limit: '6' }); expect(screen.queryByText('View all notifications')).toBeNull();
  fireEvent.click(screen.getByText('Mark all read')); await screen.findByText('All notifications marked as read'); expect(screen.queryByText('MRG-005 is offline')).toBeNull();
});
