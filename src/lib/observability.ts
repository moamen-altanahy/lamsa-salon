// One JSON object per line on stdout: any log collector can read a request without a parser.
// The request id is the one the response carries, so a log line and a user's error report join up.
import type { ApiRequest, ApiResponse } from './hardening';

export type LogLevel = 'info' | 'warn' | 'error';

export function log(level: LogLevel, msg: string, fields?: Record<string, unknown>): void {
  const line = { ts: new Date().toISOString(), level, msg, ...(fields || {}) };
  process.stdout.write(JSON.stringify(line) + '\n');
}

// Server-side latency, measured in the process that answers the requests: the load test gives a p95
// for a burst, this gives the p50 and p95 real visitors got since this instance started.
const LATENCY: number[] = [];

export function recordLatency(ms: number): void {
  LATENCY.push(Number(ms));
  if (LATENCY.length > 500) LATENCY.shift();
}

export interface LatencySummary {
  samples: number;
  p50Ms: number | null;
  p95Ms: number | null;
  maxMs: number | null;
}

export function latencySummary(): LatencySummary {
  if (!LATENCY.length) return { samples: 0, p50Ms: null, p95Ms: null, maxMs: null };
  const s = LATENCY.slice().sort((a, b) => a - b);
  const at = (q: number): number => Math.round(s[Math.min(s.length - 1, Math.floor(q * s.length))] * 10) / 10;
  return { samples: s.length, p50Ms: at(0.5), p95Ms: at(0.95), maxMs: Math.round(s[s.length - 1] * 10) / 10 };
}

export function accessLog(req: Partial<ApiRequest>, res: ApiResponse, rid: string, startedAtNs: bigint): void {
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
