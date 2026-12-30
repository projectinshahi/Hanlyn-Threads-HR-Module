import { describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { bootstrapFor, fail, renderPage } from '../../test/render.jsx';
import ProfilePage from '../profile/ProfilePage.jsx';
import { ChangePasswordPage } from './ChangePasswordPage.jsx';
import { LoginPage } from './LoginPage.jsx';

const info = { demo: true, inside: 176, total: 248, machines: [{ name: 'Main Entrance', status: 'Online' }] };
const type = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const press = (name) => fireEvent.click(screen.getByRole('button', { name }));

describe('login', () => {
  const show = (routes, props) => { const onSignedIn = vi.fn(); return { onSignedIn, ...renderPage(<LoginPage message="" onSignedIn={onSignedIn} {...props} />, { routes: { 'GET /auth/login-info': info, ...routes } }) }; };
  it('asks for what is missing, shows server errors, then signs in and remembers the email', async () => {
    let right = false;
    const { calls, onSignedIn } = show({ 'POST /auth/login': () => (right ? { user: { name: 'Hema', email: 'hr@mrgarments.com' } } : fail(401, { code: 'UNAUTHENTICATED', message: 'Incorrect email or password. Please try again.' })) }, { message: 'Your session expired. Please sign in again.' });
    await screen.findByText('Live office presence'); expect(screen.queryByText(/Admin@123|Demo access/)).toBeNull(); screen.getByText('Your session expired. Please sign in again.');
    press('Sign in'); screen.getByText('Enter your email or username'); screen.getByText('Enter your password'); expect(calls.some((c) => c.method === 'POST')).toBe(false);
    type('Email or username', 'hr'); type('Password', 'wrong'); press('Sign in'); expect((await screen.findByRole('alert')).textContent).toBe('Incorrect email or password. Please try again.');
    right = true; type('Password', 'Hr@12345'); fireEvent.click(screen.getByLabelText('Remember me')); press('Sign in'); await screen.findByText('Welcome back, Hema');
    expect(onSignedIn).toHaveBeenCalledOnce(); expect(calls.at(-1).body).toEqual({ email: 'hr', password: 'Hr@12345', remember: true }); expect(localStorage.getItem('mrg-remember-email')).toBe('hr@mrgarments.com');
  });
  it('shows and hides the password and offers a reset', async () => {
    show({ 'POST /auth/forgot-password': ({ body }) => (body.email.includes('@') ? { message: `Sent to ${body.email}` } : fail(400, { code: 'VALIDATION', message: 'Enter a valid email address', fields: { email: 'x' } })) });
    await screen.findByText('Sign in', { selector: 'h1' }); press('Show password'); expect(screen.getByLabelText('Password').type).toBe('text');
    press('Forgot password?'); type('Email', 'nope'); press('Send reset link'); await screen.findByText('Enter a valid email address');
    type('Email', 'a@b.co'); press('Send reset link'); await screen.findByText('Sent to a@b.co'); press('Back to sign in'); screen.getByLabelText('Password');
  });
  it('shows no demo figures outside demo mode', async () => {
    show({ 'GET /auth/login-info': { demo: false } }); await screen.findByText('© MR Garments'); expect(screen.queryByText('Live office presence')).toBeNull();
  });
});

describe('passwords', () => {
  it('replaces a temporary password', async () => {
    const onChanged = vi.fn(); const { calls } = renderPage(<ChangePasswordPage onChanged={onChanged} />, { routes: { 'GET /auth/login-info': info, 'PUT /profile/password': { ok: true } } });
    await screen.findByText('Change your password'); type('Temporary password', 'Temp@1234'); type('New password', 'short'); type('Confirm new password', 'other'); press('Update password');
    screen.getByText('Min 8 characters with a number and a symbol'); screen.getByText('Passwords do not match'); expect(calls.some((c) => c.method === 'PUT')).toBe(false);
    type('New password', 'Better#2026'); type('Confirm new password', 'Better#2026'); press('Update password'); await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(calls.find((c) => c.method === 'PUT').body).toEqual({ currentPassword: 'Temp@1234', newPassword: 'Better#2026', remember: false });
  });
  it('profile shows the account, activity and a wrong current password', async () => {
    const { user } = bootstrapFor('HR Manager');
    renderPage(<ProfilePage />, { role: 'HR Manager', routes: { 'GET /profile': { user, permissions: {}, activity: [{ id: '1', action: 'Login', description: 'HR Manager logged in', at: '2026-12-29T03:42:00Z' }] }, 'PUT /profile/password': fail(400, { code: 'VALIDATION', message: 'x', fields: { currentPassword: 'Current password is incorrect' } }) } });
    await screen.findByText('HR Manager logged in'); screen.getByText('All departments'); screen.getByText('Ends when the browser closes'); screen.getByText('29 Dec 2026, 09:12 AM');
    type('Current password', 'x'); type('New password', 'Better#2026'); type('Confirm new password', 'Better#2026'); press('Update password'); await screen.findByText('Current password is incorrect');
  });
});
