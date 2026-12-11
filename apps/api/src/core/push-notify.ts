import type { BootstrapData, Notice } from '@cheongyak-moa/contracts';
import { isRecord } from '@cheongyak-moa/contracts';
import { koreaToday, matchNotice } from '@cheongyak-moa/domain';
import type { PushStore } from './push-store.js';
import { sendPush } from './web-push.js';
import type { PushMessage, VapidKeys } from './web-push.js';

// 직전 공개 사본에 없던 접수 예정·접수 중 공고만 새 공고로 봅니다.
export function findNewNotices(previous: BootstrapData, next: BootstrapData, today = koreaToday()) {
  const known = new Set(
    [...previous.notices, ...(previous.pastResults ?? [])].map((notice) => notice.id),
  );
  return next.notices.filter(
    (notice) =>
      !notice.isDemo &&
      !known.has(notice.id) &&
      !['closed', 'cancelled'].includes(matchNotice(notice, {}, today).stage),
  );
}

const clip = (text: string, length: number) =>
  text.length > length ? text.slice(0, length - 1) + '…' : text;

export function newNoticesMessage(notices: Pick<Notice, 'id' | 'title' | 'region'>[]) {
  if (!notices.length) return null;
  const [first, second] = notices;
  const names = [first, second]
    .filter((notice): notice is NonNullable<typeof notice> => !!notice)
    .map((notice) => `[${notice.region}] ${clip(notice.title, 40)}`);
  const rest = notices.length - names.length;
  const message: PushMessage = {
    title: `새 청약 공고 ${notices.length}건`,
    body: names.join('\n') + (rest > 0 ? `\n외 ${rest}건` : ''),
    url: notices.length === 1 ? `/?notice=${encodeURIComponent(first.id)}` : '/',
    tag: 'new-notices',
  };
  return message;
}

export async function notifySubscribers(
  store: PushStore,
  message: PushMessage,
  vapid: VapidKeys,
  { fetchFn = fetch, concurrency = 10 }: { fetchFn?: typeof fetch; concurrency?: number } = {},
) {
  const subscriptions = await store.list();
  const summary = { total: subscriptions.length, sent: 0, removed: 0, failed: 0 };
  let next = 0;
  async function worker() {
    while (next < subscriptions.length) {
      const subscription = subscriptions[next++];
      const result = await sendPush(subscription, message, vapid, fetchFn);
      if (result === 'sent') summary.sent++;
      else if (result === 'failed') summary.failed++;
      else {
        summary.removed++;
        await store.remove(subscription.endpoint).catch(() => undefined);
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, subscriptions.length) }, worker));
  return summary;
}

// 발행 커밋의 Vercel 배포가 끝난 뒤 알림을 보내야 눌렀을 때 새 공고가 보입니다.
export async function waitForDeployment(
  sha: string,
  token: string,
  {
    fetchFn = fetch,
    timeoutMs = 6 * 60_000,
    intervalMs = 15_000,
    sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms)),
    now = Date.now,
  }: {
    fetchFn?: typeof fetch;
    timeoutMs?: number;
    intervalMs?: number;
    sleep?: (ms: number) => Promise<unknown>;
    now?: () => number;
  } = {},
): Promise<'success' | 'failure' | 'timeout'> {
  if (!/^[a-f0-9]{40}$/.test(sha)) return 'timeout';
  const url = `https://api.github.com/repos/Kiminwoo/cheongyak-moa/commits/${sha}/status`;
  const deadline = now() + timeoutMs;
  while (now() < deadline) {
    try {
      const response = await fetchFn(url, {
        redirect: 'error',
        signal: AbortSignal.timeout(10_000),
        headers: {
          Accept: 'application/vnd.github+json',
          Authorization: 'Bearer ' + token,
          'X-GitHub-Api-Version': '2022-11-28',
        },
      });
      const payload: unknown = response.ok ? await response.json() : null;
      const statuses = isRecord(payload) && Array.isArray(payload.statuses) ? payload.statuses : [];
      const vercel = statuses.find(
        (status) => isRecord(status) && String(status.context).startsWith('Vercel'),
      );
      if (isRecord(vercel)) {
        if (vercel.state === 'success') return 'success';
        if (vercel.state === 'failure' || vercel.state === 'error') return 'failure';
      }
    } catch {
      // 일시 오류는 다음 확인에서 다시 시도합니다.
    }
    await sleep(intervalMs);
  }
  return 'timeout';
}
