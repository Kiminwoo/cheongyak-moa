import {
  createCipheriv,
  createECDH,
  createHash,
  createPrivateKey,
  generateKeyPairSync,
  hkdfSync,
  randomBytes,
  sign,
} from 'node:crypto';
import type { Environment } from '@cheongyak-moa/contracts';
import { isRecord } from '@cheongyak-moa/contracts';

// 표준 Web Push(RFC 8030)·VAPID(RFC 8292)·aes128gcm 암호화(RFC 8291)를 외부 의존성 없이 구현합니다.
// 비공개 키는 GitHub Actions 비밀값으로만 전달하며 출력하지 않습니다.

export interface PushSubscriptionRecord {
  endpoint: string;
  keys: { p256dh: string; auth: string };
  createdAt: string;
}

export interface VapidKeys {
  publicKey: string;
  privateKey: string;
  subject: string;
}

const b64 = (value: Buffer) => value.toString('base64url');
const fromB64 = (value: string) => Buffer.from(value, 'base64url');
const base64url = /^[A-Za-z0-9_-]+$/;

// 브라우저 푸시 서비스만 발송 대상으로 허용합니다. 임의 주소로 요청을 보내지 않습니다.
const pushHosts = [
  'fcm.googleapis.com',
  'android.googleapis.com',
  'updates.push.services.mozilla.com',
  'web.push.apple.com',
  'notify.windows.com',
  'push.services.mozilla.com',
];
export function isPushEndpoint(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 1024) return false;
  try {
    const url = new URL(value);
    return (
      url.protocol === 'https:' &&
      !url.username &&
      !url.password &&
      !url.port &&
      pushHosts.some((host) => url.hostname === host || url.hostname.endsWith('.' + host))
    );
  } catch {
    return false;
  }
}

export function parseSubscription(input: unknown, now = new Date()): PushSubscriptionRecord | null {
  if (!isRecord(input) || !isPushEndpoint(input.endpoint) || !isRecord(input.keys)) return null;
  const { p256dh, auth } = input.keys;
  if (
    typeof p256dh !== 'string' ||
    typeof auth !== 'string' ||
    !base64url.test(p256dh.replace(/=+$/, '')) ||
    !base64url.test(auth.replace(/=+$/, ''))
  )
    return null;
  const key = fromB64(p256dh.replace(/=+$/, ''));
  const secret = fromB64(auth.replace(/=+$/, ''));
  if (key.length !== 65 || key[0] !== 4 || secret.length !== 16) return null;
  return {
    endpoint: input.endpoint,
    keys: { p256dh: b64(key), auth: b64(secret) },
    createdAt: now.toISOString(),
  };
}

export const subscriptionId = (endpoint: string) =>
  createHash('sha256').update(endpoint).digest('hex');

export function generateVapidKeys() {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const pub = publicKey.export({ format: 'jwk' });
  const priv = privateKey.export({ format: 'jwk' });
  if (!pub.x || !pub.y || !priv.d) throw new Error('VAPID 키 생성 실패');
  return {
    publicKey: b64(Buffer.concat([Buffer.from([4]), fromB64(pub.x), fromB64(pub.y)])),
    privateKey: priv.d,
  };
}

export function vapidPublicKeyFromEnv(env: Environment) {
  const key = env.VAPID_PUBLIC_KEY?.trim() ?? '';
  return base64url.test(key) && fromB64(key).length === 65 && fromB64(key)[0] === 4 ? key : null;
}

export function vapidFromEnv(env: Environment): VapidKeys | null {
  const publicKey = vapidPublicKeyFromEnv(env);
  const privateKey = env.VAPID_PRIVATE_KEY?.trim() ?? '';
  if (!publicKey || !base64url.test(privateKey) || fromB64(privateKey).length !== 32) return null;
  const subject = env.VAPID_SUBJECT?.trim() || 'https://github.com/Kiminwoo/cheongyak-moa';
  if (!/^(mailto:|https:\/\/)/.test(subject)) return null;
  return { publicKey, privateKey, subject };
}

function vapidSigningKey({ publicKey, privateKey }: VapidKeys) {
  const raw = fromB64(publicKey);
  return createPrivateKey({
    key: {
      kty: 'EC',
      crv: 'P-256',
      d: privateKey,
      x: b64(raw.subarray(1, 33)),
      y: b64(raw.subarray(33, 65)),
    },
    format: 'jwk',
  });
}

export function vapidAuthorization(endpoint: string, vapid: VapidKeys, now = Date.now()) {
  const encode = (value: unknown) => b64(Buffer.from(JSON.stringify(value)));
  const unsigned =
    encode({ typ: 'JWT', alg: 'ES256' }) +
    '.' +
    encode({
      aud: new URL(endpoint).origin,
      exp: Math.floor(now / 1000) + 12 * 60 * 60,
      sub: vapid.subject,
    });
  const signature = sign('sha256', Buffer.from(unsigned), {
    key: vapidSigningKey(vapid),
    dsaEncoding: 'ieee-p1363',
  });
  return `vapid t=${unsigned}.${b64(signature)}, k=${vapid.publicKey}`;
}

const hkdf = (salt: Buffer, ikm: Buffer, info: Buffer, length: number) =>
  Buffer.from(hkdfSync('sha256', ikm, salt, info, length));

// RFC 8291: 단일 레코드 aes128gcm 본문을 만듭니다.
export function encryptPayload(
  payload: Buffer,
  keys: PushSubscriptionRecord['keys'],
  { salt = randomBytes(16), senderPrivateKey }: { salt?: Buffer; senderPrivateKey?: Buffer } = {},
) {
  const receiver = fromB64(keys.p256dh);
  const authSecret = fromB64(keys.auth);
  const ecdh = createECDH('prime256v1');
  if (senderPrivateKey) ecdh.setPrivateKey(senderPrivateKey);
  else ecdh.generateKeys();
  const sender = ecdh.getPublicKey();
  const shared = ecdh.computeSecret(receiver);
  const ikm = hkdf(
    authSecret,
    shared,
    Buffer.concat([Buffer.from('WebPush: info\0'), receiver, sender]),
    32,
  );
  const cek = hkdf(salt, ikm, Buffer.from('Content-Encoding: aes128gcm\0'), 16);
  const nonce = hkdf(salt, ikm, Buffer.from('Content-Encoding: nonce\0'), 12);
  const cipher = createCipheriv('aes-128-gcm', cek, nonce);
  const body = Buffer.concat([
    cipher.update(Buffer.concat([payload, Buffer.from([2])])),
    cipher.final(),
    cipher.getAuthTag(),
  ]);
  const header = Buffer.alloc(21);
  salt.copy(header, 0);
  header.writeUInt32BE(4096, 16);
  header[20] = sender.length;
  return Buffer.concat([header, sender, body]);
}

export interface PushMessage {
  title: string;
  body: string;
  url: string;
  tag: string;
}

export type PushResult = 'sent' | 'gone' | 'failed';

export async function sendPush(
  subscription: PushSubscriptionRecord,
  message: PushMessage,
  vapid: VapidKeys,
  fetchFn: typeof fetch = fetch,
): Promise<PushResult> {
  if (!isPushEndpoint(subscription.endpoint)) return 'gone';
  try {
    const response = await fetchFn(subscription.endpoint, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
      headers: {
        Authorization: vapidAuthorization(subscription.endpoint, vapid),
        'Content-Encoding': 'aes128gcm',
        'Content-Type': 'application/octet-stream',
        TTL: String(24 * 60 * 60),
        Urgency: 'normal',
        Topic: message.tag.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32) || 'notices',
      },
      body: encryptPayload(Buffer.from(JSON.stringify(message)), subscription.keys),
    });
    if (response.status === 404 || response.status === 410) return 'gone';
    return response.ok ? 'sent' : 'failed';
  } catch {
    return 'failed';
  }
}
