"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.sign = sign;
exports.verify = verify;
exports.owns = owns;
exports.configured = configured;
// A visitor's own records are reachable with the token issued when they created them, and with
// nothing else. The token is a signed claim, not a guessable id, so an id alone is not access.
const node_crypto_1 = __importDefault(require("node:crypto"));
const SECRET = String(process.env.AUTH_SECRET || '').trim();
function sign(claims) {
    if (!SECRET)
        throw Object.assign(new Error('AUTH_SECRET is not configured'), { status: 503 });
    const body = Buffer.from(JSON.stringify(claims)).toString('base64url');
    const mac = node_crypto_1.default.createHmac('sha256', SECRET).update(body).digest('base64url');
    return body + '.' + mac;
}
function verify(token) {
    if (!SECRET || typeof token !== 'string' || !token.includes('.'))
        return null;
    const [body, mac] = token.split('.');
    if (!body || !mac)
        return null;
    const expected = node_crypto_1.default.createHmac('sha256', SECRET).update(body).digest('base64url');
    const a = Buffer.from(mac);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !node_crypto_1.default.timingSafeEqual(a, b))
        return null;
    try {
        return JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    }
    catch {
        return null;
    }
}
// One helper for the routes: does this caller own that record?
function owns(token, kind, id) {
    const claims = verify(token);
    if (!claims)
        return false;
    return claims.kind === kind && String(claims.id) === String(id);
}
function configured() {
    return Boolean(SECRET);
}
