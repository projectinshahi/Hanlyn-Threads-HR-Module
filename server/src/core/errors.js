export class ApiError extends Error {
  /** fields: { inputName: 'message' } for form errors */
  constructor(status, code, message, fields) { super(message); Object.assign(this, { status, code, fields }); }
}
export const badRequest = (message, fields) => new ApiError(400, 'VALIDATION', message, fields);
export const unauthorized = (message = 'Please sign in.') => new ApiError(401, 'UNAUTHENTICATED', message);
export const forbidden = (message = 'Your role does not have permission for this action.') => new ApiError(403, 'FORBIDDEN', message);
export const notFound = (message = 'Not found, or outside your access.') => new ApiError(404, 'NOT_FOUND', message);
export const conflict = (message, code = 'CONFLICT') => new ApiError(409, code, message);

/** Refuses a form. 409 DUPLICATE when the only problem is that values are taken (`taken` = those messages), otherwise 400. */
export const formError = (fields, taken = []) => {
  const messages = Object.values(fields);
  return messages.every((m) => taken.includes(m)) ? new ApiError(409, 'DUPLICATE', messages[0], fields) : badRequest(messages[0], fields);
};

export const notFoundHandler = (req, _res, next) => next(new ApiError(404, 'NOT_FOUND', `No such endpoint: ${req.method} ${req.baseUrl}${req.path}`));

// eslint-disable-next-line no-unused-vars
export function errorHandler(err, _req, res, _next) {
  let e = err;
  if (e?.type === 'entity.parse.failed') e = badRequest('The request body is not valid JSON.');
  else if (e?.name === 'ValidationError') e = badRequest('Some values are not valid.', Object.fromEntries(Object.entries(e.errors).map(([k, v]) => [k, v.message])));
  else if (e?.name === 'VersionError') e = conflict('Someone else changed this at the same time. Refresh and try again.');
  else if (e?.code === 11000) e = conflict('That value is already in use.', 'DUPLICATE');
  if (!(e instanceof ApiError)) { if (!(e?.status >= 400 && e.status < 500)) console.error(e); e = e?.status >= 400 && e.status < 500 ? new ApiError(e.status, 'BAD_REQUEST', 'The request could not be read.') : new ApiError(500, 'INTERNAL', 'Something went wrong on the server.'); }
  res.status(e.status).json({ error: { code: e.code, message: e.message, ...(e.fields ? { fields: e.fields } : {}) } });
}
