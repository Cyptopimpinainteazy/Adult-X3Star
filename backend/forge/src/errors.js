'use strict';
/* Same HttpError shape as server/auth.js on main: { error: { code, message } }. */
class HttpError extends Error { constructor(status, code, message) { super(message || code); this.status = status; this.code = code; } }
const bad = (msg, code = 'bad_input') => new HttpError(400, code, msg);
const notImplemented = (what) => new HttpError(501, 'not_implemented', `${what} is not configured yet`);

function errorHandler(err, req, res, _next) {
  let status = err.status || (err.type === 'entity.parse.failed' ? 400 : 500);
  let code = err.code;
  if (err.name === 'MulterError') { status = 400; code = 'bad_upload'; }
  if (status >= 500 && status !== 501) console.error(err);
  res.status(status).json({ error: { code: code || (status === 400 ? 'bad_request' : 'server_error'), message: status >= 500 && status !== 501 ? 'Something went wrong' : err.message } });
}

/* Express 5 forwards rejected promises to the error handler, so async handlers can just throw. */
module.exports = { HttpError, bad, notImplemented, errorHandler };
