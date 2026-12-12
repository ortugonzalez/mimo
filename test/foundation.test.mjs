import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname, basename } from 'node:path';
import { verifyLinqWebhook, hashSender, smsStartLink, publicTurn } from '../src/security.mjs';
import { EventLedger } from '../src/event-ledger.mjs';
import { trackVerifiedInbound } from '../src/tracking.mjs';
import { createPreparationServer } from '../src/server.mjs';

const secret = 'whsec_' + Buffer.alloc(32, 7).toString('base64');
const raw = Buffer.from('{"event_type":"message.received","event_id":"fixture-1"}');
const now = 1800000000;
function headers(body = raw, timestamp = now) {
  const value = createHmac('sha256', Buffer.alloc(32, 7)).update(`fixture-1.${timestamp}.`).update(body).digest('base64');
  return { 'webhook-id': 'fixture-1', 'webhook-timestamp': String(timestamp), 'webhook-signature': `v1,${value}` };
}

test('Linq accepts the original signed bytes; rejects tampering and wrong secrets', () => {
  assert.equal(verifyLinqWebhook(raw, headers(), secret, now), true);
  assert.equal(verifyLinqWebhook(Buffer.from('{}'), headers(), secret, now), false);
  assert.equal(verifyLinqWebhook(raw, headers(), 'whsec_' + Buffer.alloc(32, 8).toString('base64'), now), false);
});
test('Linq rejects old and future replay timestamps, missing headers and malformed secrets', () => {
  for (const delta of [-301, 301]) assert.equal(verifyLinqWebhook(raw, headers(raw, now + delta), secret, now), false);
  assert.equal(verifyLinqWebhook(raw, {}, secret, now), false);
  assert.equal(verifyLinqWebhook(raw, headers(), 'whsec_!', now), false);
});
test('Linq supports signature rotation without accepting unrelated signatures', () => {
  const h = headers(); h['webhook-signature'] = `v1,invalid ${h['webhook-signature']}`;
  assert.equal(verifyLinqWebhook(raw, h, secret, now), true);
  assert.equal(verifyLinqWebhook(raw, { ...h, 'webhook-signature': 'v1,invalid' }, secret, now), false);
});
test('event IDs are deduplicated across database restarts', () => {
  const dir = mkdtempSync(join(tmpdir(), 'shipmas-test-'));
  let ledger;
  try {
    const path = join(dir, 'events.sqlite'); ledger = new EventLedger(path);
    assert.equal(ledger.acceptVerified('fixture-1'), true);
    assert.equal(ledger.acceptVerified('fixture-1'), false);
    ledger.close(); ledger = new EventLedger(path);
    assert.equal(ledger.acceptVerified('fixture-1'), false);
    assert.equal(ledger.acceptVerified('fixture-2'), true);
  } finally {
    ledger?.close();
    if (dirname(resolve(dir)) !== resolve(tmpdir()) || !basename(dir).startsWith('shipmas-test-')) {
      throw new Error('Temporary test directory is outside its expected parent.');
    }
    rmSync(dir, { recursive: true, force: true });
  }
});
test('sender IDs are private, stable and scoped to the private hash secret', () => {
  const id = hashSender('+12025550123', 'a'.repeat(32));
  assert.match(id, /^u_[a-f0-9]{24}$/);
  assert.equal(id, hashSender('+12025550123', 'a'.repeat(32)));
  assert.notEqual(id, hashSender('+12025550123', 'b'.repeat(32)));
  assert.throws(() => hashSender('+12025550123', 'short'));
});
test('tracking mocks receive only the project, channel and hashed ID; failures do not throw', async () => {
  let payload;
  const options = { sender: '+12025550123', hashSecret: 'a'.repeat(32), projectId: 'fixture-project' };
  assert.equal((await trackVerifiedInbound({ ...options, deliver: async value => { payload = value; } })).tracked, true);
  assert.deepEqual(Object.keys(payload).sort(), ['channel', 'hashed_person_id', 'project_id']);
  assert.equal(payload.channel, 'linq');
  assert.equal(JSON.stringify(payload).includes(options.sender), false);
  assert.deepEqual(await trackVerifiedInbound({ ...options, deliver: async () => { throw Error('offline'); } }), { tracked: false });
});
test('SMS links accept only E.164; public turns discard arbitrary user fields', () => {
  assert.equal(smsStartLink('+12025550123'), 'sms:+12025550123?&body=START');
  assert.equal(smsStartLink('javascript:alert(1)'), null);
  assert.equal(smsStartLink(''), null);
  assert.deepEqual(publicTurn('private@example.test'), { status: 'received', input: '[contenido privado]', output: '[contenido privado]', simulated: false });
});
test('a stalled tracking service has a bounded timeout and abort signal', async () => {
  let signal;
  const result = await trackVerifiedInbound({ sender: '+12025550123', hashSecret: 'a'.repeat(32),
    projectId: 'fixture-project', timeoutMs: 10, deliver: async (_, value) => {
      signal = value; return new Promise(() => {});
    } });
  assert.equal(result.tracked, false); assert.equal(signal.aborted, true);
});

async function withServer(config, run) {
  const server = createPreparationServer(config);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try { await run(`http://127.0.0.1:${server.address().port}`); }
  finally { await new Promise(resolve => server.close(resolve)); }
}
test('health and landing load; five synthetic turns cannot be confused with real usage', async () => {
  await withServer({}, async base => {
    const health = await (await fetch(base + '/api/health')).json();
    assert.equal(health.ok, true); assert.equal(health.product_ready, false); assert.equal(health.real_replies, false);
    const turns = await (await fetch(base + '/api/turns')).json();
    assert.equal(turns.simulated, true); assert.equal(turns.turns.length, 5);
    assert.ok(turns.turns.every(turn => turn.simulated));
    assert.match(await (await fetch(base)).text(), /falta configurar la línea/);
  });
});
test('web brain is explicitly simulated; invalid and oversized requests fail safely', async () => {
  await withServer({}, async base => {
    const post = body => fetch(base + '/api/brain', { method: 'POST', body });
    const result = await (await post(JSON.stringify({ message: 'fixture' }))).json();
    assert.equal(result.simulated, true); assert.equal(result.task_completed, false);
    assert.equal((await post('{')).status, 400);
    assert.equal((await post(JSON.stringify({ message: '' }))).status, 400);
    assert.equal((await post('a'.repeat(40000))).status, 413);
  });
});
test('webhook remains closed until connected; invalid signatures never reach product code', async () => {
  await withServer({}, async base => assert.equal((await fetch(base + '/api/linq/webhook', { method: 'POST', body: raw })).status, 503));
  await withServer({ webhookSecret: secret }, async base => {
    assert.equal((await fetch(base + '/api/linq/webhook', { method: 'POST', body: raw })).status, 401);
    const liveHeaders = headers(raw, Math.floor(Date.now() / 1000));
    const response = await fetch(base + '/api/linq/webhook', { method: 'POST', headers: liveHeaders, body: raw });
    assert.equal(response.status, 503);
    assert.equal((await response.json()).error, 'product_handler_not_connected');
  });
});
