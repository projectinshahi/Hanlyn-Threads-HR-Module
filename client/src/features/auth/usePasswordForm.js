import { useState } from 'react';
import { PASSWORD_HINT, PASSWORD_RULE } from '@mrg/shared';
import { api } from '../../lib/api.js';
import { useApp } from '../../app/AppContext.jsx';
import { useAction } from '../../lib/query.js';
import { rememberedEmail } from './rememberedEmail.js';

const EMPTY = { currentPassword: '', newPassword: '', confirm: '' };

/** State of the current / new / confirm form, used on the profile and for replacing a temporary password. */
export function usePasswordForm({ onChanged } = {}) {
  const { user } = useApp(); const [values, setValues] = useState(EMPTY); const [mistakes, setMistakes] = useState({});
  const save = useAction((body) => api.put('/profile/password', body), { success: 'Password updated', onSuccess: () => { setValues(EMPTY); onChanged?.(); } });
  const submit = (e) => {
    e.preventDefault(); const { currentPassword, newPassword, confirm } = values;
    const found = {
      ...(!currentPassword && { currentPassword: 'Enter your current password' }),
      ...(!PASSWORD_RULE.test(newPassword) ? { newPassword: PASSWORD_HINT } : newPassword === currentPassword && { newPassword: 'New password must be different' }),
      ...(newPassword !== confirm && { confirm: 'Passwords do not match' }),
    };
    save.reset(); setMistakes(found);
    if (!Object.keys(found).length) save.mutate({ currentPassword, newPassword, remember: rememberedEmail() === user.email });
  };
  return { submit, busy: save.isPending, errors: { ...save.error?.fields, ...mistakes }, input: (key) => ({ type: 'password', value: values[key], onChange: (e) => setValues({ ...values, [key]: e.target.value }) }) };
}
