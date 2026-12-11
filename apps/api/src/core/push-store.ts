import type { Environment } from '@cheongyak-moa/contracts';
import { isRecord } from '@cheongyak-moa/contracts';
import { parseSubscription, subscriptionId } from './web-push.js';
import type { PushSubscriptionRecord } from './web-push.js';

// 알림 구독은 Upstash Redis(REST)에 보관합니다. Vercel Marketplace 연결 시 자동으로 생기는
// KV_REST_API_URL·KV_REST_API_TOKEN 또는 UPSTASH_REDIS_REST_URL·UPSTASH_REDIS_REST_TOKEN을 읽습니다.
const key = 'cheongyak-moa:push:subscriptions';
export const MAX_SUBSCRIPTIONS = 50_000;

export interface PushStore {
  save(subscription: PushSubscriptionRecord): Promise<boolean>;
  remove(endpoint: string): Promise<void>;
  list(): Promise<PushSubscriptionRecord[]>;
}

export function pushStoreFromEnv(
  env: Environment,
  fetchFn: typeof fetch = fetch,
): PushStore | null {
  const rawUrl = (env.KV_REST_API_URL || env.UPSTASH_REDIS_REST_URL || '').trim();
  const token = (env.KV_REST_API_TOKEN || env.UPSTASH_REDIS_REST_TOKEN || '').trim();
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || !token) return null;

  async function command(...args: string[]): Promise<unknown> {
    const response = await fetchFn(url, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(5_000),
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify(args),
    });
    const payload: unknown = await response.json().catch(() => null);
    if (!response.ok || !isRecord(payload) || 'error' in payload)
      throw new Error(`알림 저장소 요청 실패 (HTTP ${response.status})`);
    return payload.result;
  }

  return {
    async save(subscription) {
      const id = subscriptionId(subscription.endpoint);
      const exists = await command('HEXISTS', key, id);
      if (exists !== 1 && Number(await command('HLEN', key)) >= MAX_SUBSCRIPTIONS) return false;
      await command('HSET', key, id, JSON.stringify(subscription));
      return true;
    },
    async remove(endpoint) {
      await command('HDEL', key, subscriptionId(endpoint));
    },
    async list() {
      const result = await command('HGETALL', key);
      if (!Array.isArray(result)) return [];
      const subscriptions: PushSubscriptionRecord[] = [];
      for (let i = 1; i < result.length; i += 2) {
        try {
          const value: unknown = JSON.parse(String(result[i]));
          const parsed = parseSubscription(value);
          if (parsed && isRecord(value) && typeof value.createdAt === 'string')
            subscriptions.push({ ...parsed, createdAt: value.createdAt });
        } catch {
          // 손상된 항목은 건너뜁니다.
        }
      }
      return subscriptions;
    },
  };
}
