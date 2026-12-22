'use strict';
// One JSON object per line on stdout: any log collector can read a request without a parser.
// The request id is the one the response carries, so a log line and a user's error report join up.
function log(level, msg, fields) {
  const line = { ts: new Date().toISOString(), level, msg, ...(fields || {}) };
  process.stdout.write(JSON.stringify(line) + '\n');
}

function accessLog(req, res, rid, startedAtNs) {
  const ms = Number(process.hrtime.bigint() - startedAtNs) / 1e6;
  recordLatency(ms);
  log('info', 'request', {
    requestId: rid,
    method: req.method || 'GET',
    path: String(req.url || '').split('?')[0],
    status: res.statusCode,
    ms: Math.round(ms * 10) / 10,
  });
}


// Server-side latency, measured in the process that answers the requests: the load test gives a p95
// for a burst, this gives the p50 and p95 real visitors got since this instance started.
const LATENCY = [];
function recordLatency(ms) {
  LATENCY.push(Number(ms));
  if (LATENCY.length > 500) LATENCY.shift();
}
function latencySummary() {
  if (!LATENCY.length) return { samples: 0, p50Ms: null, p95Ms: null, maxMs: null };
  const s = LATENCY.slice().sort((a, b) => a - b);
  const at = (q) => Math.round(s[Math.min(s.length - 1, Math.floor(q * s.length))] * 10) / 10;
  return { samples: s.length, p50Ms: at(0.5), p95Ms: at(0.95), maxMs: Math.round(s[s.length - 1] * 10) / 10 };
}

module.exports = { log, accessLog, recordLatency, latencySummary };
