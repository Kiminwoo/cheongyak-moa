import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import {
  createDecipheriv,
  createECDH,
  createPublicKey,
  hkdfSync,
  randomBytes,
  verify,
} from 'node:crypto';
import {
  encryptPayload,
  generateVapidKeys,
  isPushEndpoint,
  parseSubscription,
  sendPush,
  vapidAuthorization,
  vapidFromEnv,
} from '../src/core/web-push.js';
import { pushStoreFromEnv } from '../src/core/push-store.js';
import { handlePushRoute } from '../src/push-http.js';
import {
  findNewNotices,
  newNoticesMessage,
  notifySubscribers,
  waitForDeployment,
} from '../src/core/push-notify.js';
import { pushKeyMeta } from '../src/preview-http.js';
import { demoNotices } from '../src/core/demo.js';

function browser() {
  const ecdh = createECDH('prime256v1');
  ecdh.generateKeys();
  const auth = randomBytes(16);
  return {
    ecdh,
    auth,
    subscription: {
      endpoint: 'https://fcm.googleapis.com/fcm/send/abc123',
      keys: { p256dh: ecdh.getPublicKey().toString('base64url'), auth: auth.toString('base64url') },
    },
  };
}

// RFC 8291 수신 측 복호화(브라우저 역할)를 그대로 구현해 암호문을 검증합니다.
function decrypt(body, ecdh, auth) {
  const salt = body.subarray(0, 16);
  const idlen = body[20];
  const sender = body.subarray(21, 21 + idlen);
  const shared = ecdh.computeSecret(sender);
  const info = Buffer.concat([Buffer.from('WebPush: info\0'), ecdh.getPublicKey(), sender]);
  const ikm = Buffer.from(hkdfSync('sha256', shared, auth, info, 32));
  const cek = Buffer.from(hkdfSync('sha256', ikm, salt, 'Content-Encoding: aes128gcm\0', 16));
  const nonce = Buffer.from(hkdfSync('sha256', ikm, salt, 'Content-Encoding: nonce\0', 12));
  const data = body.subarray(21 + idlen);
  const decipher = createDecipheriv('aes-128-gcm', cek, nonce);
  decipher.setAuthTag(data.subarray(data.length - 16));
  const plain = Buffer.concat([
    decipher.update(data.subarray(0, data.length - 16)),
    decipher.final(),
  ]);
  assert.equal(plain[plain.length - 1], 2);
  assert.equal(body.readUInt32BE(16), 4096);
  return plain.subarray(0, plain.length - 1).toString('utf8');
}

const keys = generateVapidKeys();
const vapid = vapidFromEnv({
  VAPID_PUBLIC_KEY: keys.publicKey,
  VAPID_PRIVATE_KEY: keys.privateKey,
});

test('알림 본문은 RFC 8291 aes128gcm으로 암호화되어 구독 브라우저만 풀 수 있다', () => {
  const { ecdh, auth, subscription } = browser();
  const record = parseSubscription(subscription);
  assert.ok(record);
  const body = encryptPayload(Buffer.from('{"title":"새 청약 공고"}'), record.keys);
  assert.equal(decrypt(body, ecdh, auth), '{"title":"새 청약 공고"}');
  const other = browser();
  assert.throws(() => decrypt(body, other.ecdh, other.auth));
});

test('VAPID 서명은 공개키로 검증되고 푸시 서비스 주소만 대상으로 한다', () => {
  assert.ok(vapid);
  const header = vapidAuthorization('https://web.push.apple.com/abc', vapid, 1_000_000);
  const [, token, publicKey] = /^vapid t=([^,]+), k=(.+)$/.exec(header) ?? [];
  assert.equal(publicKey, keys.publicKey);
  const [head, claims, signature] = token.split('.');
  const raw = Buffer.from(publicKey, 'base64url');
  const key = createPublicKey({
    key: {
      kty: 'EC',
      crv: 'P-256',
      x: raw.subarray(1, 33).toString('base64url'),
      y: raw.subarray(33).toString('base64url'),
    },
    format: 'jwk',
  });
  assert.ok(
    verify(
      'sha256',
      Buffer.from(head + '.' + claims),
      { key, dsaEncoding: 'ieee-p1363' },
      Buffer.from(signature, 'base64url'),
    ),
  );
  const payload = JSON.parse(Buffer.from(claims, 'base64url').toString());
  assert.equal(payload.aud, 'https://web.push.apple.com');
  assert.equal(payload.exp, 1000 + 12 * 3600);
  assert.equal(vapidFromEnv({ VAPID_PUBLIC_KEY: keys.publicKey }), null);
  for (const url of [
    'https://fcm.googleapis.com/fcm/send/x',
    'https://web.push.apple.com/x',
    'https://wns2-par02p.notify.windows.com/w/?token=x',
  ])
    assert.equal(isPushEndpoint(url), true);
  for (const url of [
    'http://fcm.googleapis.com/x',
    'https://evil.example/x',
    'https://fcm.googleapis.com.evil.example/x',
    'https://user@fcm.googleapis.com/x',
    'https://fcm.googleapis.com:8443/x',
  ])
    assert.equal(isPushEndpoint(url), false);
  assert.equal(
    parseSubscription({ ...browser().subscription, keys: { p256dh: 'AA', auth: 'AA' } }),
    null,
  );
});

test('발송은 만료된 구독(404·410)을 구분한다', async () => {
  const record = parseSubscription(browser().subscription);
  const calls = [];
  const fetchFn = (status) => async (url, options) => {
    calls.push(options);
    return new Response(null, { status });
  };
  const message = { title: 't', body: 'b', url: '/', tag: 'new-notices' };
  assert.equal(await sendPush(record, message, vapid, fetchFn(201)), 'sent');
  assert.equal(await sendPush(record, message, vapid, fetchFn(410)), 'gone');
  assert.equal(await sendPush(record, message, vapid, fetchFn(500)), 'failed');
  assert.equal(calls[0].headers['Content-Encoding'], 'aes128gcm');
  assert.equal(calls[0].headers.TTL, '86400');
  assert.match(calls[0].headers.Authorization, /^vapid t=/);
});

function fakeRedis() {
  const hash = new Map();
  const commands = [];
  const fetchFn = async (url, options) => {
    assert.equal(String(url), 'https://redis.example.upstash.io/');
    assert.equal(options.headers.Authorization, 'Bearer kv-token');
    const [name, , field, value] = JSON.parse(options.body);
    commands.push(name);
    const result =
      name === 'HSET'
        ? (hash.set(field, value), 1)
        : name === 'HDEL'
          ? Number(hash.delete(field))
          : name === 'HEXISTS'
            ? Number(hash.has(field))
            : name === 'HLEN'
              ? hash.size
              : [...hash].flat();
    return Response.json({ result });
  };
  const env = {
    KV_REST_API_URL: 'https://redis.example.upstash.io',
    KV_REST_API_TOKEN: 'kv-token',
  };
  return { hash, commands, store: pushStoreFromEnv(env, fetchFn) };
}

function call(method, body, headers = {}) {
  const req = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]);
  Object.assign(req, {
    method,
    headers: {
      'content-type': 'application/json',
      'x-local-request': '1',
      'sec-fetch-site': 'same-origin',
      ...headers,
    },
  });
  const res = {
    status: 0,
    body: '',
    writeHead(status) {
      this.status = status;
    },
    end(text) {
      this.body = text;
    },
  };
  return { req, res };
}

test('구독 API는 로그인·같은 출처 요청만 받아 저장·삭제한다', async () => {
  const { hash, store } = fakeRedis();
  const { subscription } = browser();
  const route = async (method, body, options = {}) => {
    const { req, res } = call(method, body, options.headers);
    const handled = await handlePushRoute(req, res, options.path ?? '/api/push/subscription', {
      store,
      signedIn: options.signedIn ?? true,
    });
    return { handled, status: res.status, body: res.body ? JSON.parse(res.body) : null };
  };
  assert.equal((await route('POST', { subscription }, { path: '/api/other' })).handled, false);
  assert.equal((await route('POST', { subscription }, { signedIn: false })).status, 401);
  assert.equal(
    (await route('POST', { subscription }, { headers: { 'sec-fetch-site': 'cross-site' } })).status,
    403,
  );
  assert.equal((await route('GET')).status, 405);
  assert.equal(
    (await route('POST', { subscription: { ...subscription, endpoint: 'https://evil.example/x' } }))
      .status,
    400,
  );
  assert.equal((await route('POST', { subscription })).status, 201);
  assert.equal((await route('POST', { subscription })).status, 201);
  assert.equal(hash.size, 1);
  const saved = await store.list();
  assert.equal(saved[0].endpoint, subscription.endpoint);
  assert.equal((await route('DELETE', { endpoint: subscription.endpoint })).status, 200);
  assert.equal(hash.size, 0);
  const { req, res } = call('POST', { subscription });
  await handlePushRoute(req, res, '/api/push/subscription', { store: null, signedIn: true });
  assert.equal(res.status, 503);
  assert.equal(pushStoreFromEnv({}), null);
  assert.equal(
    pushStoreFromEnv({ KV_REST_API_URL: 'http://x.example', KV_REST_API_TOKEN: 't' }),
    null,
  );
});

test('새 공고는 직전 사본에 없던 접수 예정·중 공고만 골라 알림 문구를 만든다', () => {
  const [a, b, c, d] = demoNotices().map((notice) => ({ ...notice, isDemo: false }));
  const expired = { ...d, id: 'expired', deadline: '2000-01-01' };
  const previous = { notices: [a], pastResults: [b] };
  const fresh = findNewNotices(previous, {
    notices: [a, b, c, d, expired, { ...d, id: 'demo', isDemo: true }],
  });
  assert.deepEqual(
    fresh.map((notice) => notice.id),
    [c.id, d.id],
  );
  const message = newNoticesMessage(fresh);
  assert.equal(message.title, '새 청약 공고 2건');
  assert.equal(message.url, '/');
  assert.match(message.body, new RegExp(`\\[${c.region}\\]`));
  assert.equal(newNoticesMessage([c]).url, `/?notice=${encodeURIComponent(c.id)}`);
  assert.match(newNoticesMessage([a, b, c]).body, /외 1건$/);
  assert.equal(newNoticesMessage([]), null);
});

test('일괄 발송은 만료된 구독을 저장소에서 지운다', async () => {
  const { hash, store } = fakeRedis();
  const first = browser().subscription;
  const second = { ...browser().subscription, endpoint: 'https://web.push.apple.com/gone' };
  await store.save(parseSubscription(first));
  await store.save(parseSubscription(second));
  const summary = await notifySubscribers(
    store,
    { title: 't', body: 'b', url: '/', tag: 'new-notices' },
    vapid,
    {
      fetchFn: async (url) =>
        new Response(null, { status: String(url).includes('gone') ? 410 : 201 }),
    },
  );
  assert.deepEqual(summary, { total: 2, sent: 1, removed: 1, failed: 0 });
  assert.equal(hash.size, 1);
});

test('배포 확인은 발행 커밋의 Vercel 상태를 기다린다', async () => {
  const sha = 'a'.repeat(40);
  const states = ['pending', 'success'];
  let clock = 0;
  const result = await waitForDeployment(sha, 'token', {
    fetchFn: async (url) => {
      assert.ok(String(url).endsWith(`/commits/${sha}/status`));
      return Response.json({ statuses: [{ context: 'Vercel', state: states.shift() }] });
    },
    sleep: async (ms) => (clock += ms),
    now: () => clock,
  });
  assert.equal(result, 'success');
  assert.equal(
    await waitForDeployment(sha, 'token', {
      fetchFn: async () => Response.json({ statuses: [] }),
      sleep: async (ms) => (clock += ms),
      now: () => clock,
      timeoutMs: 30_000,
    }),
    'timeout',
  );
  assert.equal(
    await waitForDeployment(sha, 'token', {
      fetchFn: async () => Response.json({ statuses: [{ context: 'Vercel', state: 'failure' }] }),
    }),
    'failure',
  );
});

test('화면에는 형식이 맞는 공개키만 넣는다', () => {
  assert.equal(
    pushKeyMeta(keys.publicKey),
    `<meta name="cheongyak-push-key" content="${keys.publicKey}">`,
  );
  assert.equal(pushKeyMeta('"><script>'), '');
  assert.equal(pushKeyMeta(null), '');
});

test('Service Worker는 알림을 띄우고 누르면 이 서비스 안의 주소만 연다', async () => {
  const handlers = {};
  const shown = [];
  const opened = [];
  const context = {
    self: {
      location: { origin: 'https://cheongyak.example' },
      addEventListener: (type, fn) => (handlers[type] = fn),
      registration: { showNotification: async (title, options) => shown.push({ title, options }) },
      clients: { matchAll: async () => [], openWindow: async (url) => opened.push(url) },
    },
    caches: {},
    URL,
    Response,
  };
  vm.runInNewContext(readFileSync(join(process.cwd(), 'apps/web/public/sw.js'), 'utf8'), context);
  const run = async (handler, event) => {
    let pending;
    handler({ ...event, waitUntil: (p) => (pending = p) });
    await pending;
  };
  await run(handlers.push, {
    data: { json: () => ({ title: '새 청약 공고 1건', body: '[서울] 공고', url: '/?notice=a' }) },
  });
  await run(handlers.push, { data: { json: () => ({ url: 'https://evil.example/' }) } });
  assert.equal(shown[0].title, '새 청약 공고 1건');
  assert.equal(shown[0].options.data.url, '/?notice=a');
  assert.equal(shown[1].title, '청약모아');
  assert.equal(shown[1].options.data.url, '/');
  await run(handlers.notificationclick, {
    notification: { close: () => {}, data: shown[0].options.data },
  });
  assert.deepEqual(opened, ['/?notice=a']);
});
