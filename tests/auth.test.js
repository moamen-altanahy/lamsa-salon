'use strict';
const test = require('node:test');
const assert = require('node:assert');

process.env.AUTH_SECRET = process.env.AUTH_SECRET || 'unit-test-secret';
const A = require('../lib/auth');

test('a signed claim verifies and carries its record', () => {
  const token = A.sign({ kind: 'order', id: 'ZF-260101-0001' });
  assert.equal(A.owns(token, 'order', 'ZF-260101-0001'), true);
});

test('a token for one record does not open another', () => {
  const token = A.sign({ kind: 'order', id: 'ZF-260101-0001' });
  assert.equal(A.owns(token, 'order', 'ZF-260101-0002'), false);
});

test('a token for another kind of record does not open an order', () => {
  const token = A.sign({ kind: 'booking', id: 'ZF-260101-0001' });
  assert.equal(A.owns(token, 'order', 'ZF-260101-0001'), false);
});

test('a tampered token is refused, not trusted', () => {
  const token = A.sign({ kind: 'order', id: 'ZF-260101-0001' });
  const [body, mac] = token.split('.');
  const forged = Buffer.from(JSON.stringify({ kind: 'order', id: 'ZF-260101-0002' })).toString('base64url');
  assert.equal(A.owns(forged + '.' + mac, 'order', 'ZF-260101-0002'), false);
  assert.equal(A.owns(body + '.' + mac.slice(0, -2) + 'xx', 'order', 'ZF-260101-0001'), false);
});

test('an empty or malformed token is refused', () => {
  assert.equal(A.owns('', 'order', 'x'), false);
  assert.equal(A.owns('not-a-token', 'order', 'x'), false);
  assert.equal(A.verify(null), null);
});
