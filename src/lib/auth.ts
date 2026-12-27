// A visitor's own records are reachable with the token issued when they created them, and with
// nothing else. The token is a signed claim, not a guessable id, so an id alone is not access.
import crypto from 'node:crypto';

export interface Claims {
  kind: string;
  id: string;
  [key: string]: unknown;
}

const SECRET: string = String(process.env.AUTH_SECRET || '').trim();

export function sign(claims: Claims): string {
  if (!SECRET) throw Object.assign(new Error('AUTH_SECRET is not configured'), { status: 503 });
  const body = Buffer.from(JSON.stringify(claims)).toString('base64url');
  const mac = crypto.createHmac('sha256', SECRET).update(body).digest('base64url');
  return body + '.' + mac;
}

export function verify(token: string | null | undefined): Claims | null {
  if (!SECRET || typeof token !== 'string' || !token.includes('.')) return null;
  const [body, mac] = token.split('.');
  if (!body || !mac) return null;
  const expected = crypto.createHmac('sha256', SECRET).update(body).digest('base64url');
  const a = Buffer.from(mac);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    return JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as Claims;
  } catch {
    return null;
  }
}

// One helper for the routes: does this caller own that record?
export function owns(token: string | null | undefined, kind: string, id: string | number): boolean {
  const claims = verify(token);
  if (!claims) return false;
  return claims.kind === kind && String(claims.id) === String(id);
}

export function configured(): boolean {
  return Boolean(SECRET);
}
