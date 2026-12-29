/** The email of the last person who ticked "Remember me" on this device. */
const KEY = 'mrg-remember-email';
export const rememberedEmail = () => localStorage.getItem(KEY) || '';
export const rememberEmail = (email) => (email ? localStorage.setItem(KEY, email) : localStorage.removeItem(KEY));
