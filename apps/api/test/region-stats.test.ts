import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FetchJSON } from '@cheongyak-moa/contracts';
import { Store } from '../src/core/store.js';
import { assertPublicSnapshot } from '../src/core/public-snapshot.js';
import { previewData } from '../src/preview.js';
import {
  REGION_DATASETS,
  buildRegionStats,
  collectRegionStats,
  latestDatasetPath,
  priceUnitWon,
} from '../src/core/region-stats.js';

const ages = (count: number) => ({ '30대 이하': count, '40대': count, '50대': 0, '60대 이상': 0 });
const data = {
  applicants: [
    { 연월: '2025-10', 시도: '서울', ...ages(1000) },
    { 연월: '2026-09', 시도: '서울특별시', ...ages(500) },
    { 연월: '2026-10', 시도: '경기도', ...ages(100) },
    { 연월: '2026-10', 시도: '전국', ...ages(600) },
    { 연월: '2026-10', 시도: '알수없음', ...ages(9) },
  ],
  winners: [
    { 연월: '2026-09', 시도: '서울', ...ages(10) },
    { 연월: '2026-10', 시도: '경기', ...ages(25) },
    { 연월: '2026-10', 시도: '전국', ...ages(35) },
  ],
  scores: [
    {
      연월: '2026-08',
      지역: '서울',
      청약지역: '해당지역',
      평균: '60.5',
      중위수: '61',
      최고: 79,
      최저: 52,
    },
    {
      연월: '2026-09',
      지역: '서울',
      청약지역: '해당지역',
      평균: '64.2',
      중위수: '65',
      최고: 81,
      최저: 55,
    },
    {
      연월: '2026-09',
      지역: '서울',
      청약지역: '기타지역',
      평균: '70',
      중위수: '70',
      최고: 74,
      최저: 68,
    },
  ],
  prices: [
    {
      연도: 2026,
      분기: '2분기',
      지역: '서울',
      '60제곱미터 이하': 14000,
      '60제곱미터 초과 85제곱미터 이하': 13500,
      '85제곱미터 초과': 0,
    },
    {
      연도: 2026,
      분기: '3분기',
      지역: '서울',
      '60제곱미터 이하': 15000,
      '60제곱미터 초과 85제곱미터 이하': 14800,
      '85제곱미터 초과': 16000,
    },
    {
      연도: 2026,
      분기: '3분기',
      지역: '경기',
      '60제곱미터 이하': 6500,
      '60제곱미터 초과 85제곱미터 이하': 6200,
      '85제곱미터 초과': 7000,
    },
  ],
};

test('신청자·당첨자는 최근 12개월 모집공고 기준으로 합치고 시도명을 맞춘다', () => {
  const stats = buildRegionStats(data, '2026-11-01T00:00:00Z');
  assert.equal(stats.from, '2025-11');
  assert.equal(stats.to, '2026-10');
  assert.equal(stats.regions['서울'].applicants, 1000);
  assert.equal(stats.regions['서울'].winners, 20);
  assert.equal(stats.regions['경기'].applicants, 200);
  assert.equal(stats.regions['전국'].winners, 70);
  assert.equal(stats.regions['미확인'], undefined);
});

test('가점은 가장 최근 모집공고 월의 청약지역 구분을 모두 보여준다', () => {
  const { scores } = buildRegionStats(data).regions['서울'];
  assert.equal(scores?.month, '2026-09');
  assert.deepEqual(
    scores?.rows.map((row) => [row.area, row.average, row.min]),
    [
      ['해당지역', 64.2, 55],
      ['기타지역', 70, 68],
    ],
  );
  assert.throws(() => buildRegionStats({ ...data, scores: [{ ...data.scores[0], 최고: 90 }] }));
});

test('평균 분양가는 값 규모로 원 단위를 맞추고 0은 미제공으로 둔다', () => {
  const stats = buildRegionStats(data);
  assert.deepEqual(stats.regions['서울'].pricePerSquareMeter, {
    period: '2026-Q3',
    upTo60: 15000000,
    from60To85: 14800000,
    over85: 16000000,
  });
  assert.equal(priceUnitWon([6_000_000, 7_000_000]), 1);
  assert.equal(priceUnitWon([600, 700]), 10_000);
  assert.throws(() => priceUnitWon([12, 30]));
});

test('파일 갱신으로 바뀌는 API 경로는 문서의 최신 기준일로 고른다', () => {
  const doc = {
    paths: {
      '/15110976/v1/uddi:11111111-1111-1111-1111-111111111111': {
        get: { summary: '지역별 청약 당첨자 정보_20260531' },
      },
      '/15110976/v1/uddi:22222222-2222-2222-2222-222222222222': {
        get: { summary: '지역별 청약 당첨자 정보_20260831' },
      },
      '/other/v1/uddi:33333333-3333-3333-3333-333333333333': { get: { summary: '_20991231' } },
    },
  };
  assert.equal(
    latestDatasetPath(doc, '15110976'),
    '/15110976/v1/uddi:22222222-2222-2222-2222-222222222222',
  );
  assert.throws(() => latestDatasetPath({ paths: {} }, '15110976'));
});

test('통계를 저장해 공개 사본에 싣고 실패하면 기존 통계를 유지한다', async () => {
  const root = mkdtempSync(join(tmpdir(), 'region-stats-'));
  const store = new Store(':memory:', { seed: false });
  try {
    const rowsFor: Record<string, unknown[]> = {
      [REGION_DATASETS.applicants]: data.applicants,
      [REGION_DATASETS.winners]: data.winners,
      [REGION_DATASETS.scores]: data.scores,
      [REGION_DATASETS.prices]: data.prices,
    };
    const fetchFn: FetchJSON = async (url) => ({
      ok: true,
      status: 200,
      json: async () => {
        if (url.hostname === 'infuser.odcloud.kr') {
          const namespace = url.searchParams.get('namespace')!.split('/')[0];
          return {
            paths: {
              [`/${namespace}/v1/uddi:aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa`]: {
                get: { summary: '통계_20260831' },
              },
            },
          };
        }
        assert.equal(url.searchParams.get('serviceKey'), 'fake-key');
        const rows = rowsFor[url.pathname.split('/')[2]];
        return {
          page: 1,
          perPage: 1000,
          totalCount: rows.length,
          currentCount: rows.length,
          data: rows,
        };
      },
    });
    const result = await collectRegionStats(store, {
      env: { APPLYHOME_SERVICE_KEY: 'fake-key' },
      fetchFn,
      rawDir: root,
    });
    assert.equal(result.updated, true);
    assert.equal(store.regionStats()?.regions['서울'].winners, 20);
    const failed = await collectRegionStats(store, {
      env: { APPLYHOME_SERVICE_KEY: 'fake-key' },
      rawDir: root,
      fetchFn: async () => ({ ok: false, status: 401, json: async () => ({}) }),
    });
    assert.equal(failed.updated, false);
    assert.ok(failed.message.includes('활용 승인'));
    assert.equal(store.regionStats()?.regions['서울'].winners, 20);
    store.upsert({
      id: 'lh:1',
      sourceId: 'lh',
      externalId: '1',
      title: '공고',
      source: 'LH',
      region: '서울',
      city: '',
      address: '서울',
      type: 'rental',
      subtype: '행복주택',
      isDemo: false,
      rulesComplete: false,
      rules: [],
      priceWon: null,
      depositWon: null,
      monthlyWon: null,
      area: null,
      areaBasis: null,
      priceBasis: '',
      description: '',
      starts: null,
      deadline: null,
      announced: '2026-11-01',
      winnerDate: null,
      units: null,
      sourceUrl: null,
      cancelled: false,
    });
    const snapshot = { ...previewData(store.db, '2026-11-08'), snapshotAt: '2026-11-08T00:00:00Z' };
    assert.equal(snapshot.regionStats?.regions['서울'].winners, 20);
    assertPublicSnapshot(snapshot);
    assert.throws(() => assertPublicSnapshot({ ...snapshot, regionStats: { regions: [] } }));
  } finally {
    store.close();
    rmSync(root, { recursive: true, force: true });
  }
});
