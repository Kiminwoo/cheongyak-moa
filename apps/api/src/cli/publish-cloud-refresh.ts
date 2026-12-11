import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store } from '../core/store.js';
import { missingRefreshKeys, refreshData } from '../core/refresh-data.js';
import { snapshotPath, snapshotPublisher } from '../core/snapshot-publish.js';
import { decodeSnapshot } from '../core/public-snapshot.js';
import { pushStoreFromEnv } from '../core/push-store.js';
import { vapidFromEnv } from '../core/web-push.js';
import {
  findNewNotices,
  newNoticesMessage,
  notifySubscribers,
  waitForDeployment,
} from '../core/push-notify.js';
import type { BootstrapData } from '@cheongyak-moa/contracts';

// 알림 실패는 공고 발행 결과에 영향을 주지 않습니다. 비밀값 없이 건수만 기록합니다.
async function notifyNewNotices(previous: BootstrapData, encoded: string, sha: string | null) {
  const vapid = vapidFromEnv(process.env);
  const store = pushStoreFromEnv(process.env);
  if (!vapid || !store) return console.log('새 공고 알림 · 설정 없음, 건너뜀');
  try {
    const fresh = findNewNotices(previous, decodeSnapshot(encoded));
    const message = newNoticesMessage(fresh);
    if (!message) return console.log('새 공고 알림 · 새 공고 없음');
    if (sha && token) {
      const deployment = await waitForDeployment(sha, token);
      if (deployment === 'failure')
        return console.log('새 공고 알림 · Vercel 배포 실패로 보내지 않음');
      console.log(`새 공고 알림 · 배포 확인 ${deployment === 'success' ? '완료' : '시간 초과'}`);
    }
    const result = await notifySubscribers(store, message, vapid);
    console.log(
      `새 공고 알림 · 공고 ${fresh.length}건 · 구독 ${result.total} · 발송 ${result.sent} · 만료 정리 ${result.removed} · 실패 ${result.failed}`,
    );
  } catch {
    console.log('새 공고 알림 · 발송 중 오류로 중단');
  }
}

const token = process.env.GITHUB_PUBLISH_TOKEN?.trim();
const missing = missingRefreshKeys(process.env);
if (!token || missing.length) {
  console.error('클라우드 수집 서비스에 공공데이터 인증키와 GitHub 발행 권한을 설정해 주세요.');
  process.exitCode = 1;
} else {
  const root = mkdtempSync(join(tmpdir(), 'cheongyak-cloud-refresh-'));
  let store: Store | undefined;
  let stage = '기존 공개 사본 조회';
  try {
    const publisher = snapshotPublisher(token);
    const { sha, snapshot } = await publisher.load();
    store = new Store(join(root, 'housing.sqlite'), { seed: false });
    // 통계 갱신이 실패해도 직전 사본의 시도별 통계를 이어서 발행합니다.
    if (snapshot.regionStats) store.saveRegionStats(snapshot.regionStats);
    store.upsertBatch(
      [...snapshot.notices, ...(snapshot.pastResults ?? [])].map(
        ({ favorite, version, updatedAt, lastSeenAt, match, ...notice }) => notice,
      ),
    );
    stage = '데이터 수집·검증';
    const snapshotAt = await refreshData(store, {
      root,
      rawDir: join(root, 'data', 'raw'),
      strict: true,
    });
    if (!snapshotAt) throw new Error('필수 API 또는 결과 검증 실패');
    stage = 'GitHub 사본 발행';
    const encoded = readFileSync(join(root, snapshotPath), 'utf8');
    const commit = await publisher.publish(encoded, sha);
    console.log(`공개 사본 발행 완료 · ${snapshotAt} · Vercel 배포 요청`);
    await notifyNewNotices(snapshot, encoded, commit);
  } catch (error) {
    // GitHub 발행 오류(HTTP 401·409 등)는 비밀값 없이 만들어지므로 원인을 남깁니다.
    const detail =
      stage === 'GitHub 사본 발행' && error instanceof Error ? ` (${error.message})` : '';
    console.error(`클라우드 갱신 실패 · ${stage} 단계에서 중단됐습니다.${detail}`);
    process.exitCode = 1;
  } finally {
    store?.close();
    rmSync(root, { recursive: true, force: true });
  }
}
