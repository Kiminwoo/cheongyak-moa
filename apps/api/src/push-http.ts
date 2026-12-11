import type { IncomingMessage, ServerResponse } from 'node:http';
import { isRecord } from '@cheongyak-moa/contracts';
import type { PushStore } from './core/push-store.js';
import { isPushEndpoint, parseSubscription } from './core/web-push.js';

export const PUSH_SUBSCRIPTION_PATH = '/api/push/subscription';
const bodyLimit = 4096;

async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
    size += buffer.length;
    if (size > bodyLimit) throw new Error('too-large');
    chunks.push(buffer);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

// 로그인한 사용자의 새 공고 알림 구독을 등록·해제합니다. 처리했으면 true를 반환합니다.
export async function handlePushRoute(
  req: IncomingMessage,
  res: ServerResponse,
  path: string,
  { store, signedIn }: { store: PushStore | null; signedIn: boolean },
): Promise<boolean> {
  if (path !== PUSH_SUBSCRIPTION_PATH) return false;
  const json = (status: number, payload: unknown, extra: Record<string, string> = {}) => {
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      ...extra,
    });
    res.end(JSON.stringify(payload));
    return true;
  };
  if (!store) return json(503, { error: '알림 기능이 아직 연결되지 않았습니다.' });
  if (req.method !== 'POST' && req.method !== 'DELETE')
    return json(405, { error: '지원하지 않는 요청입니다.' }, { Allow: 'POST, DELETE' });
  if (!signedIn) return json(401, { error: '로그인이 필요합니다.' });
  if (
    req.headers['x-local-request'] !== '1' ||
    (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin') ||
    !String(req.headers['content-type'] ?? '').startsWith('application/json')
  )
    return json(403, { error: '청약모아 화면에서 다시 시도해 주세요.' });
  let body: unknown;
  try {
    body = await readJson(req);
  } catch {
    return json(400, { error: '잘못된 요청입니다.' });
  }
  try {
    if (req.method === 'DELETE') {
      const endpoint = isRecord(body) ? body.endpoint : null;
      if (!isPushEndpoint(endpoint)) return json(400, { error: '잘못된 구독 정보입니다.' });
      await store.remove(endpoint);
      return json(200, { subscribed: false });
    }
    const subscription = parseSubscription(isRecord(body) ? body.subscription : null);
    if (!subscription)
      return json(400, { error: '이 브라우저의 알림 구독 정보를 확인할 수 없습니다.' });
    if (!(await store.save(subscription)))
      return json(503, { error: '알림 신청이 많아 잠시 후 다시 시도해 주세요.' });
    return json(201, { subscribed: true });
  } catch {
    return json(502, { error: '알림 설정을 저장하지 못했습니다. 잠시 후 다시 시도해 주세요.' });
  }
}
