'use strict';
// One JSON object per line on stdout: any log collector can read a request without a parser.
// The request id is the one the response carries, so a log line and a user's error report join up.
function log(level, msg, fields) {
  const line = { ts: new Date().toISOString(), level, msg, ...(fields || {}) };
  process.stdout.write(JSON.stringify(line) + '\n');
}

function accessLog(req, res, rid, startedAtNs) {
  const ms = Number(process.hrtime.bigint() - startedAtNs) / 1e6;
  log('info', 'request', {
    requestId: rid,
    method: req.method || 'GET',
    path: String(req.url || '').split('?')[0],
    status: res.statusCode,
    ms: Math.round(ms * 10) / 10,
  });
}

module.exports = { log, accessLog };
