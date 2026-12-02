import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { rentalTerms, modelSaleAmounts } from '@cheongyak-moa/contracts';
import type { FetchJSON } from '@cheongyak-moa/contracts';
import { normalizeLH, keptLhDetail } from '../src/core/normalization.js';
import { Store } from '../src/core/store.js';
import { collect } from '../src/core/collectors.js';
import {
  LH_DETAIL_URL,
  LH_SUPPLY_URL,
  applyLhDetail,
  collectLhDetails,
  lhBlocks,
  normalizeLhSchedule,
  normalizeLhSupply,
} from '../src/core/lh-details.js';

const listRow = {
  PAN_ID: '2015122300019236',
  PAN_NM: '과천 행복주택 입주자 모집',
  UPP_AIS_TP_CD: '06',
  UPP_AIS_TP_NM: '임대주택',
  AIS_TP_CD: '10',
  AIS_TP_CD_NM: '행복주택',
  CNP_CD_NM: '경기도',
  PAN_SS: '공고중',
  PAN_NT_ST_DT: '2026.10.30',
  CLSG_DT: '2026.11.12',
  CCR_CNNT_SYS_DS_CD: '03',
  SPL_INF_TP_CD: '063',
  DTL_URL:
    'https://apply.lh.or.kr/lhapply/apply/wt/wrtanc/selectWrtancInfo.do?panId=2015122300019236&ccrCnntSysDsCd=03&uppAisTpCd=06&aisTpCd=10',
};
const rentalSupply = [
  { dsSch: [{ PAN_ID: listRow.PAN_ID, SPL_INF_TP_CD: '063', UPP_AIS_TP_CD: '06' }] },
  {
    dsList01: [
      {
        SBD_LGO_NM: '과천 S12',
        HTY_NNA: '16A',
        DDO_AR: '16.98',
        SPL_AR: '26.22',
        HSH_CNT: '400',
        NOW_HSH_CNT: '342',
        LS_GMY: '공고문 참조',
        RFE: '공고문 참조',
      },
      {
        SBD_LGO_NM: '과천 S12',
        HTY_NNA: '36A',
        DDO_AR: 36.88,
        SPL_AR: '52.10',
        HSH_CNT: 120,
        NOW_HSH_CNT: '98',
        LS_GMY: '48,000,000',
        RFE: '220000',
      },
    ],
  },
  {
    dsList01Nm: [
      {
        SBD_LGO_NM: '단지명',
        HTY_NNA: '주택형',
        DDO_AR: '전용면적(㎡)',
        SPL_AR: '공급면적',
        HSH_CNT: '세대수',
        NOW_HSH_CNT: '금회공급 세대수',
        LS_GMY: '임대보증금(원)',
        RFE: '월임대료(원)',
      },
    ],
  },
  { resHeader: [{ SS_CODE: 'Y', RS_DTTM: '20261101093000' }] },
];
const detail = [
  {
    dsSplScdl: [
      {
        HS_SBSC_ACP_TRG_CD_NM: '신혼부부',
        ACP_DTTM: '2026.11.10 10:00 ~ 2026.11.11 17:00',
        PZWR_ANC_DT: '20261126',
      },
      {
        HS_SBSC_ACP_TRG_CD_NM: '일반',
        SBSC_ACP_ST_DT: '2026.11.12',
        SBSC_ACP_CLSG_DT: '2026.11.13',
        PZWR_ANC_DT: '20261126',
      },
    ],
  },
  { dsSplScdlNm: [{ ACP_DTTM: '신청일시', PZWR_ANC_DT: '당첨자발표일' }] },
  { resHeader: [{ SS_CODE: 'Y' }] },
];

test('LH 목록 응답의 공급정보·상세 조회 코드를 보관하고 형식이 다르면 생략한다', () => {
  const notice = normalizeLH(listRow);
  assert.deepEqual(notice.lhCodes, {
    upperType: '06',
    type: '10',
    supplyInfoType: '063',
    channel: '03',
  });
  assert.equal(normalizeLH({ ...listRow, SPL_INF_TP_CD: '../x' }).lhCodes, undefined);
});

test('열 라벨로 LH 임대조건을 해석하고 안내 문구는 미제공으로 남긴다', () => {
  const models = normalizeLhSupply(lhBlocks(rentalSupply, listRow.PAN_ID));
  assert.equal(models.length, 2);
  assert.equal(models[0].lh?.depositWon, null);
  assert.equal(models[1].lh?.depositWon, 48000000);
  assert.equal(models[1].lh?.monthlyWon, 220000);
  assert.equal(models[1].lh?.exclusiveArea, '36.88');
  assert.equal(models[1].units, 98);
  assert.equal(models[1].lh?.totalUnits, 120);
  assert.equal(models[1].maximumWon, null);
});

test('같은 열 코드라도 라벨이 평균분양가격이면 분양가로 해석한다', () => {
  const blocks = lhBlocks(
    [
      { dsList01: [{ HTY_NNA: '59A', LS_GMY: '419501000' }] },
      { dsList01Nm: [{ HTY_NNA: '주택형', LS_GMY: '평균분양가격(원)' }] },
    ],
    'x',
  );
  const [model] = normalizeLhSupply(blocks);
  assert.equal(model.lh?.averagePriceWon, 419501000);
  assert.equal(model.lh?.depositWon, null);
});

test('LH 오류 응답·다른 공고·잘못된 금액은 거부한다', () => {
  assert.throws(() => lhBlocks([{ resHeader: [{ SS_CODE: 'N' }] }], 'x'));
  assert.throws(() => lhBlocks([{ dsSch: [{ PAN_ID: 'other' }] }], 'x'));
  assert.throws(() => lhBlocks([{ dsList01: [] }, { dsList01: [] }], 'x'));
  for (const bad of ['4,80,000', '-1', '1.5', '99999999999'])
    assert.throws(() =>
      normalizeLhSupply(
        lhBlocks(
          [
            { dsList01: [{ HTY_NNA: '59A', LS_GMY: bad }] },
            { dsList01Nm: [{ HTY_NNA: '주택형', LS_GMY: '임대보증금(원)' }] },
          ],
          'x',
        ),
      ),
    );
});

test('접수기간 또는 신청일시에서 일정을 만들고 발표일이 다르면 단정하지 않는다', () => {
  const schedule = normalizeLhSchedule(lhBlocks(detail, 'x'));
  assert.deepEqual(schedule, {
    schedules: [
      { label: '신혼부부', start: '2026-11-10', end: '2026-11-11' },
      { label: '일반', start: '2026-11-12', end: '2026-11-13' },
    ],
    starts: '2026-11-10',
    deadline: '2026-11-13',
    winnerDate: '2026-11-26',
  });
  const mixed = structuredClone(detail);
  (mixed[0].dsSplScdl as Record<string, string>[])[1].PZWR_ANC_DT = '20261127';
  assert.equal(normalizeLhSchedule(lhBlocks(mixed, 'x'))?.winnerDate, null);
  assert.equal(normalizeLhSchedule(lhBlocks([{ dsSplScdl: [{ ACP_DTTM: '~' }] }], 'x')), null);
  assert.throws(() =>
    normalizeLhSchedule(
      lhBlocks(
        [{ dsSplScdl: [{ SBSC_ACP_ST_DT: '2026.11.13', SBSC_ACP_CLSG_DT: '2026.11.12' }] }],
        'x',
      ),
    ),
  );
});

test('LH 임대조건은 카드·품질 점검에서 최저 보증금·월임대료로 쓴다', () => {
  const notice = normalizeLH(listRow);
  const models = normalizeLhSupply(lhBlocks(rentalSupply, listRow.PAN_ID));
  const updated = applyLhDetail(notice, {
    models,
    schedule: normalizeLhSchedule(lhBlocks(detail, 'x')),
  });
  assert.deepEqual(rentalTerms(updated), {
    depositWon: 48000000,
    monthlyWon: 220000,
    basis: 'lh-supply',
  });
  assert.equal(updated.depositWon, null);
  assert.equal(updated.starts, '2026-11-10');
  assert.equal(updated.provenance?.supplementedBy, 'lh-detail');
  assert.ok(!updated.quality?.some((issue) => issue.code === 'price_missing'));
  assert.ok(!updated.quality?.some((issue) => issue.code === 'schedule_missing'));
  assert.deepEqual(keptLhDetail(updated).starts, '2026-11-10');
  assert.deepEqual(keptLhDetail(notice), {});
  const sale = { ...notice, type: 'sale' as const };
  const saleModels = normalizeLhSupply(
    lhBlocks(
      [
        { dsList01: [{ HTY_NNA: '59A', LS_GMY: '419501000' }] },
        { dsList01Nm: [{ HTY_NNA: '주택형', LS_GMY: '평균분양가격(원)' }] },
      ],
      'x',
    ),
  );
  assert.deepEqual(
    modelSaleAmounts(applyLhDetail(sale, { models: saleModels, schedule: null })),
    [419501000],
  );
});

function fakeFetch(handler: (url: URL) => unknown): FetchJSON {
  return async (url) => ({ ok: true, status: 200, json: async () => handler(url) });
}

test('상세 보강은 활성 LH 공고만 조회하고 목록 재수집 후에도 일정을 유지한다', async () => {
  const root = mkdtempSync(join(tmpdir(), 'lh-detail-'));
  const store = new Store(':memory:', { seed: false });
  try {
    const env = { LH_SERVICE_KEY: 'fake-key' };
    const today = '2026-11-08';
    const list = fakeFetch(() => [{ dsSch: [{ SS_CODE: 'Y' }] }, { dsList: [listRow] }]);
    await collect(store, { env, fetchFn: list, rawDir: root, today });
    const requested: string[] = [];
    const result = await collectLhDetails(store, {
      env,
      today,
      rawDir: root,
      fetchFn: fakeFetch((url) => {
        requested.push(url.origin + url.pathname);
        assert.equal(url.searchParams.get('PAN_ID'), listRow.PAN_ID);
        assert.equal(url.searchParams.get('SPL_INF_TP_CD'), '063');
        return url.href.startsWith(LH_SUPPLY_URL) ? rentalSupply : detail;
      }),
    });
    assert.equal(result.updated, 1);
    assert.deepEqual(requested, [LH_SUPPLY_URL, LH_DETAIL_URL]);
    const id = `lh:${listRow.PAN_ID}`;
    assert.equal(store.get(id)?.deadline, '2026-11-13');
    await collect(store, { env, fetchFn: list, rawDir: root, today });
    const kept = store.get(id);
    assert.equal(kept?.deadline, '2026-11-13');
    assert.equal(kept?.pricing?.basis, 'lh-supply');
  } finally {
    store.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test('인증 오류가 나면 나머지 공고 조회를 멈추고 기존 값을 유지한다', async () => {
  const store = new Store(':memory:', { seed: false });
  try {
    for (const suffix of ['1', '2'])
      store.upsert({ ...normalizeLH(listRow), id: `lh:${suffix}`, externalId: suffix });
    let calls = 0;
    const result = await collectLhDetails(store, {
      env: { LH_SERVICE_KEY: 'fake-key' },
      today: '2026-11-08',
      rawDir: mkdtempSync(join(tmpdir(), 'lh-detail-')),
      fetchFn: async () => {
        calls++;
        return {
          ok: true,
          status: 200,
          json: async () => ({
            OpenAPI_ServiceResponse: { cmmMsgHeader: { returnReasonCode: '30' } },
          }),
        };
      },
    });
    // 공급정보와 상세정보를 각각 한 번씩 시도한 뒤 둘 다 멈춥니다.
    assert.equal(calls, 2);
    assert.equal(result.failed, 1);
    assert.equal(result.unqueried, 1);
    assert.ok(result.message.includes('활용 승인'));
    assert.equal(store.get('lh:1')?.pricing, undefined);
  } finally {
    store.close();
  }
});

test('상세정보만 승인 전이면 공급정보는 계속 반영한다', async () => {
  const store = new Store(':memory:', { seed: false });
  try {
    for (const suffix of ['1', '2'])
      store.upsert({ ...normalizeLH(listRow), id: `lh:${suffix}`, externalId: suffix });
    const requested: string[] = [];
    const result = await collectLhDetails(store, {
      env: { LH_SERVICE_KEY: 'fake-key' },
      today: '2026-11-08',
      rawDir: mkdtempSync(join(tmpdir(), 'lh-detail-')),
      fetchFn: async (url) => {
        const supply = url.href.startsWith(LH_SUPPLY_URL);
        requested.push(supply ? 'supply' : 'detail');
        const panId = url.searchParams.get('PAN_ID');
        return supply
          ? {
              ok: true,
              status: 200,
              json: async () => [{ dsSch: [{ PAN_ID: panId }] }, ...rentalSupply.slice(1)],
            }
          : { ok: false, status: 401, json: async () => ({}) };
      },
    });
    assert.deepEqual(requested, ['supply', 'detail', 'supply']);
    assert.equal(result.updated, 2);
    assert.ok(result.message.includes('상세정보(일정) API 활용 승인'));
    assert.ok(!result.message.includes('공급정보 API 활용'));
    assert.equal(store.get('lh:2')?.pricing?.basis, 'lh-supply');
    assert.equal(store.get('lh:2')?.starts, null);
  } finally {
    store.close();
  }
});
