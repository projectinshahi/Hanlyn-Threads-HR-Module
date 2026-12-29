/** All server calls go through here. Paths are relative to /api. */
let onUnauthorized = () => {};
export const setUnauthorizedHandler = (fn) => { onUnauthorized = fn; };

const PREVIEW_KEY = 'mrg-preview-role';
export const getPreviewRole = () => sessionStorage.getItem(PREVIEW_KEY);
export const setPreviewRole = (role) => (role ? sessionStorage.setItem(PREVIEW_KEY, role) : sessionStorage.removeItem(PREVIEW_KEY));

export class ApiError extends Error {
  /** fields: { inputName: message } */
  constructor(status, { code = 'NETWORK', message, fields } = {}) { super(message); Object.assign(this, { status, code, fields: fields || {} }); }
}

async function call(method, path, body, params) {
  const q = new URLSearchParams(Object.entries(params || {}).filter(([, v]) => v !== undefined && v !== null && v !== '')).toString();
  const preview = getPreviewRole();
  let res;
  try {
    res = await fetch(`/api${path}${q ? `?${q}` : ''}`, {
      method, credentials: 'same-origin',
      headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(preview ? { 'X-Preview-Role': preview } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch { throw new ApiError(0, { message: 'Cannot reach the server. Check your connection and try again.' }); }
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    if (res.status === 401 && path !== '/bootstrap' && !path.startsWith('/auth/')) onUnauthorized(data?.error?.message);
    throw new ApiError(res.status, data?.error || { message: `The server answered with an error (${res.status}).` });
  }
  return data;
}
export const api = {
  get: (path, params) => call('GET', path, undefined, params),
  post: (path, body = {}) => call('POST', path, body),
  put: (path, body = {}) => call('PUT', path, body),
  patch: (path, body = {}) => call('PATCH', path, body),
  delete: (path) => call('DELETE', path),
};
