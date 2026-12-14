import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Environment } from '@cheongyak-moa/contracts';
import type { Store } from './store.js';
import { collect } from './collectors.js';
import { collectLocal } from './local-collectors.js';
import { collectBoards } from './board-collectors.js';
import { collectAptResults } from './applyhome-results.js';
import { myhomeKey } from './config.js';
import { collectPrices } from './prices.js';
import { collectLhDetails } from './lh-details.js';
import { collectRegionStats } from './region-stats.js';
import { collectMarketTrades, collectPresaleTrades } from './market-trades.js';
import { refreshPolicy } from './refresh-policy.js';
import { exportPublicSnapshot } from './snapshot-export.js';
export function missingRefreshKeys(env: Environment) {
  return [
    ['APPLYHOME_SERVICE_KEY', env.APPLYHOME_SERVICE_KEY],
    ['LH_SERVICE_KEY', env.LH_SERVICE_KEY],
    ['MYHOME_SERVICE_KEY 또는 LH_SERVICE_KEY', myhomeKey(env)],
    // 청약홈 결과 API(15098905)는 별도 승인이라 선택입니다. 없으면 refreshData가 결과 조회를 건너뜁니다.
  ]
    .filter(([, value]) => !value?.trim())
    .map(([key]) => key);
}

export async function refreshData(
  store: Store,
  {
    root,
    rawDir,
    env = process.env,
  }: {
    root: string;
    rawDir: string;
    env?: Environment;
    /** 이전에는 청약홈 결과 실패 시 발행을 막았습니다. 지금은 모든 실행에서 발행을 막지 않습니다. */
    strict?: boolean;
  },
) {
  const startedAt = new Date().toISOString();
  const resultsConfigured = Boolean(env.APPLYHOME_RESULTS_SERVICE_KEY?.trim());
  console.log(
    '전체 API 수집 → 게시판 점검 → 가격·LH 상세 보강 → 검증 → 공개 사본 갱신을 시작합니다.',
  );
  for (const result of await collect(store, {
    rawDir,
    env,
    allDates: true,
    includeClosed: resultsConfigured,
  }))
    console.log(`${result.source}: ${result.status} · ${result.count}건 · ${result.message}`);
  const myhomeIssuers: Record<string, number>[] = [];
  for (const result of await collectLocal(store, {
    rawDir,
    env,
    // 인천도시공사는 사본 발행 필수 단위가 아니라 실패해도 다른 출처 발행을 막지 않습니다.
    includeIh: true,
    includeSeoulYouth: true,
    includeBmc: true,
    includeAgencyBoards: true,
    includeSocialHousing: true,
  })) {
    console.log(`${result.source}: ${result.status} · ${result.count}건 · ${result.message}`);
    if (result.issuers) {
      myhomeIssuers.push(result.issuers);
      // 기관별 누락 측정용: 마이홈 응답에 실린 공급기관명과 행수를 그대로 남깁니다.
      console.log(
        `마이홈 공급기관별 행수 · ${Object.entries(result.issuers)
          .map(([name, count]) => `${name} ${count}`)
          .join(', ')}`,
      );
    }
  }
  for (const result of await collectBoards(store, { rawDir, env }))
    console.log(
      `${result.source}/board: ${result.status} · ${result.code ?? ''} · ${result.message}`,
    );
  const apiReady = refreshPolicy(store.coverage(), startedAt, 0).blocked.length === 0;
  let prices: Awaited<ReturnType<typeof collectPrices>> | null = null;
  if (apiReady) {
    prices = await collectPrices(store, { rawDir, env });
    console.log(prices.message);
  }
  const aptResults = resultsConfigured ? await collectAptResults(store) : null;
  if (aptResults) console.log(aptResults.message);
  // 청약홈 결과는 마감 공고의 보강 자료라 실패해도 기존 결과를 유지하고 사본 발행은 계속합니다.
  if (aptResults?.failed)
    console.log(
      `청약홈 결과 단계 실패(${aptResults.reason}) · 기존 결과 유지 · 다른 출처 발행 계속. authentication이면 15098905 활용 승인과 APPLYHOME_RESULTS_SERVICE_KEY 값을 확인하세요.`,
    );
  // LH 공급정보·상세 API는 별도 활용 승인이 필요한 보강 단계라 실패해도 사본 발행을 막지 않습니다.
  // 시도별 청약 통계도 참고 지표라 실패하면 기존 통계를 유지하고 발행은 계속합니다.
  let regionStats: Awaited<ReturnType<typeof collectRegionStats>> | null = null;
  if ((env.REB_STATS_SERVICE_KEY || env.APPLYHOME_SERVICE_KEY)?.trim()) {
    try {
      regionStats = await collectRegionStats(store, { rawDir, env });
      console.log(regionStats.message);
    } catch {
      console.log('시도별 청약 통계 단계가 중단되었습니다. 기존 통계를 유지합니다.');
    }
  }
  // 시군구 실거래 요약도 참고 지표라 실패하면 기존 값을 유지하고 발행은 계속합니다.
  let marketTrades: Awaited<ReturnType<typeof collectMarketTrades>> | null = null;
  if ((env.MOLIT_SERVICE_KEY || env.APPLYHOME_SERVICE_KEY)?.trim()) {
    try {
      marketTrades = await collectMarketTrades(store, { rawDir, env });
      console.log(marketTrades.message);
    } catch {
      console.log('시군구 실거래 참고값 단계가 중단되었습니다. 기존 값을 유지합니다.');
    }
  }
  // 분양권·입주권 실거래는 별도 활용신청(15126471)이 필요한 참고 지표라 실패해도 발행은 계속합니다.
  let presaleTrades: Awaited<ReturnType<typeof collectPresaleTrades>> | null = null;
  if ((env.MOLIT_SERVICE_KEY || env.APPLYHOME_SERVICE_KEY)?.trim()) {
    try {
      presaleTrades = await collectPresaleTrades(store, { rawDir, env });
      console.log(presaleTrades.message);
    } catch {
      console.log('분양권 실거래 단계가 중단되었습니다. 기존 값을 유지합니다.');
    }
  }
  let lhDetails: Awaited<ReturnType<typeof collectLhDetails>> | null = null;
  if (env.LH_SERVICE_KEY?.trim()) {
    try {
      lhDetails = await collectLhDetails(store, { rawDir, env });
      console.log(lhDetails.message);
    } catch {
      console.log('LH 공급정보·일정 보강 단계가 중단되었습니다. 기존 값을 유지합니다.');
    }
  }
  const coverage = store.coverage();
  const policy = refreshPolicy(coverage, startedAt, prices?.failed ?? 0);
  let snapshotAt: string | null = null;
  if (policy.snapshotAllowed) {
    const snapshot = exportPublicSnapshot(store.db, root, env);
    snapshotAt = snapshot.snapshotAt ?? null;
    console.log(
      `공개 사본 갱신 · ${snapshot.notices.length}건 · 일정 미확인 ${snapshot.quality.missingSchedule}건 · 가격 미확인 ${snapshot.quality.missingPrice}건`,
    );
    console.log(
      'Git 배포 사본을 검토·커밋·푸시하면 Vercel에 반영됩니다. 이 명령은 배포하지 않습니다.',
    );
  } else {
    console.log(
      `검증 미완료 · API 미완료 ${policy.blocked.length}개 · 가격 실패 ${policy.priceFailures}건 · 기존 배포 사본 유지`,
    );
  }
  if (policy.limited.length)
    console.log(`별도 확인이 필요한 수집 경로: ${policy.limited.join(', ')} · 전국 연동 완료 아님`);
  mkdirSync(join(root, 'data'), { recursive: true });
  writeFileSync(
    join(root, 'data', 'refresh-report.json'),
    JSON.stringify(
      {
        startedAt,
        endedAt: new Date().toISOString(),
        ...policy,
        snapshotAllowed: policy.snapshotAllowed,
        snapshotAt,
        units: coverage,
        aptResults,
        myhomeIssuers,
        lhDetails,
        regionStats,
        marketTrades,
        presaleTrades,
        prices: prices
          ? {
              updated: prices.updated,
              empty: prices.empty,
              failed: prices.failed,
              unqueried: prices.unqueried,
            }
          : null,
      },
      null,
      2,
    ) + '\n',
  );
  console.log('점검 보고서: data/refresh-report.json (Git 제외)');
  return snapshotAt;
}
