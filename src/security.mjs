import { createHmac, timingSafeEqual } from 'node:crypto';

// Linq Standard Webhooks: sign the original bytes, never re-serialized JSON.
export function verifyLinqWebhook(rawBody, headers, secret, nowSeconds = Date.now() / 1000) {
  const id = headers['webhook-id'];
  const timestamp = headers['webhook-timestamp'];
  const signatures = headers['webhook-signature'];
  if (!Buffer.isBuffer(rawBody) || typeof id !== 'string' || !id || id.length > 256 ||
      typeof timestamp !== 'string' || !/^\d+$/.test(timestamp) ||
      typeof signatures !== 'string' || signatures.length > 4096 ||
      typeof secret !== 'string' || !secret.startsWith('whsec_')) return false;
  if (Math.abs(nowSeconds - Number(timestamp)) > 300) return false;
  const encodedKey = secret.slice(6);
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(encodedKey)) return false;
  const key = Buffer.from(encodedKey, 'base64');
  if (key.length < 16) return false;
  const expected = createHmac('sha256', key).update(`${id}.${timestamp}.`).update(rawBody).digest();
  return signatures.split(' ').some(signature => {
    if (!signature.startsWith('v1,')) return false;
    const actual = Buffer.from(signature.slice(3), 'base64');
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  });
}

export function hashSender(sender, secret) {
  if (typeof sender !== 'string' || !sender || typeof secret !== 'string' || secret.length < 32) {
    throw new Error('Sender hashing requires a private server secret.');
  }
  return `u_${createHmac('sha256', secret).update(sender).digest('hex').slice(0, 24)}`;
}

export function smsStartLink(phone, code = '') {
  return typeof phone === 'string' && /^\+[1-9]\d{7,14}$/.test(phone)
    ? `sms:${phone}?&body=${encodeURIComponent(code ? 'START ' + code : 'START')}` : null;
}

// Do not expose free-form user or model text through a public mirror.
// The product will map its own states to reviewed, fixed descriptions.
const allowedStatuses = new Set(['received', 'processed', 'failed']);
export function publicTurn(status, simulated = false) {
  return { status: allowedStatuses.has(status) ? status : 'received',
    input: '[contenido privado]', output: '[contenido privado]', simulated };
}
