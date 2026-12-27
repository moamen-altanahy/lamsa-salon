// Request plumbing for the API: one place that sets the headers every response carries,
// hands out a request id, keeps one JSON error shape, and limits the writes.
import crypto from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';

export interface ApiRequest {
  body?: unknown;
  query?: Record<string, string>;
  method?: string;
  url: string;
  headers: Record<string, string | string[] | undefined>;
  socket: { remoteAddress?: string };
  [Symbol.asyncIterator]?: () => AsyncIterator<Buffer>;
}

export type ApiResponse = ServerResponse<IncomingMessage>;

export interface Gate {
  ok: boolean;
  retryAfter: number;
}

export const MAX_BODY_BYTES = 8 * 1024;

export const SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'geolocation=(), camera=(), microphone=()',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
};

// The UI is served from the same origin, so the API only answers its own origin.
export const ALLOWED_ORIGIN =
  /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$|^https:\/\/lamsa-salon\.vercel\.app$|^https:\/\/moamen-altanahy\.github\.io$/;

function header(req: Partial<ApiRequest>, name: string): string {
  const value = req.headers ? req.headers[name] || req.headers[name.toLowerCase()] : '';
  return typeof value === 'string' ? value : '';
}

export function requestId(req: Partial<ApiRequest>): string {
  const given = header(req, 'x-request-id') || header(req, 'X-Request-Id');
  if (/^[A-Za-z0-9._-]{6,64}$/.test(given)) return given;
  return crypto.randomBytes(16).toString('hex');
}

export function clientKey(req: Partial<ApiRequest>): string {
  const fwd = header(req, 'x-forwarded-for') || header(req, 'X-Forwarded-For');
  return (fwd && fwd.split(',')[0].trim()) || (req.socket && req.socket.remoteAddress) || 'unknown';
}

export function applyHeaders(res: ApiResponse, req: Partial<ApiRequest>, rid: string): void {
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v);
  res.setHeader('X-Request-ID', rid);
  res.setHeader('Vary', 'Origin');
  const origin = header(req, 'origin');
  if (ALLOWED_ORIGIN.test(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Request-ID, X-Staff-Key');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  }
}

interface WindowEntry {
  start: number;
  count: number;
}

export class WindowLimiter {
  private readonly limit: number;
  private readonly windowMs: number;
  private readonly hits = new Map<string, WindowEntry>();

  constructor(limit: number, windowMs: number) {
    this.limit = limit;
    this.windowMs = windowMs;
  }

  check(key: string): Gate {
    const now = Date.now();
    const entry = this.hits.get(key);
    if (!entry || now - entry.start >= this.windowMs) {
      this.hits.set(key, { start: now, count: 1 });
      return { ok: true, retryAfter: 0 };
    }
    if (entry.count >= this.limit) {
      return { ok: false, retryAfter: Math.ceil((this.windowMs - (now - entry.start)) / 1000) };
    }
    entry.count += 1;
    return { ok: true, retryAfter: 0 };
  }
}

export interface HttpError extends Error {
  status?: number;
}

// ?section= returns one part of a payload instead of the whole of it.
export function pickSection<T extends Record<string, unknown>>(data: T, section: string | null): Partial<T> | T {
  if (!section) return data;
  if (!Object.prototype.hasOwnProperty.call(data, section)) {
    throw Object.assign(new Error('unknown section; available: ' + Object.keys(data).sort().join(', ')), {
      status: 400,
    }) as HttpError;
  }
  return { [section]: data[section] } as Partial<T>;
}

export function etag(body: string): string {
  return '"' + crypto.createHash('sha1').update(String(body)).digest('hex').slice(0, 16) + '"';
}

// A booking form never needs more than a few hundred bytes; anything bigger is refused
// before it is buffered in memory.
export async function readBodyLimited(req: ApiRequest, maxBytes?: number): Promise<string> {
  const limit = maxBytes || MAX_BODY_BYTES;
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > limit) {
      throw Object.assign(new Error('body too large'), { status: 413 }) as HttpError;
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

// The staff screens (live board, daily numbers, moving an order) carry customer phone
// numbers and change money-bearing records. Setting LAMSA_ADMIN_KEY turns the key check
// on; with no key set the public demo stays open so the panel can be tried.
export function staffKey(): string {
  return String(process.env.LAMSA_ADMIN_KEY || '').trim();
}

function safeEqual(a: string, b: string): boolean {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

export interface QueryLike {
  get(name: string): string | null;
}

export function isStaff(req: Partial<ApiRequest>, q?: QueryLike | null): boolean {
  const key = staffKey();
  if (!key) return true;
  const fromHeader = header(req, 'x-staff-key') || header(req, 'X-Staff-Key');
  const fromQuery = q && typeof q.get === 'function' ? q.get('key') || '' : '';
  const given = String(fromHeader || fromQuery);
  if (!given) return false;
  return safeEqual(given, key);
}
