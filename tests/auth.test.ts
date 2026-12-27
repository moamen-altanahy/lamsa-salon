
process.env.AUTH_SECRET = process.env.AUTH_SECRET || 'unit-test-secret';
import * as A from '../src/lib/auth';

test('a signed claim verifies and carries its record', () => {
  const token = A.sign({ kind: 'order', id: 'ZF-260101-0001' });
  expect(A.owns(token, 'order', 'ZF-260101-0001')).toBe(true);
});

test('a token for one record does not open another', () => {
  const token = A.sign({ kind: 'order', id: 'ZF-260101-0001' });
  expect(A.owns(token, 'order', 'ZF-260101-0002')).toBe(false);
});

test('a token for another kind of record does not open an order', () => {
  const token = A.sign({ kind: 'booking', id: 'ZF-260101-0001' });
  expect(A.owns(token, 'order', 'ZF-260101-0001')).toBe(false);
});

test('a tampered token is refused, not trusted', () => {
  const token = A.sign({ kind: 'order', id: 'ZF-260101-0001' });
  const [body, mac] = token.split('.');
  const forged = Buffer.from(JSON.stringify({ kind: 'order', id: 'ZF-260101-0002' })).toString('base64url');
  expect(A.owns(forged + '.' + mac, 'order', 'ZF-260101-0002')).toBe(false);
  expect(A.owns(body + '.' + mac.slice(0, -2) + 'xx', 'order', 'ZF-260101-0001')).toBe(false);
});

test('an empty or malformed token is refused', () => {
  expect(A.owns('', 'order', 'x')).toBe(false);
  expect(A.owns('not-a-token', 'order', 'x')).toBe(false);
  expect(A.verify(null)).toBe(null);
});
