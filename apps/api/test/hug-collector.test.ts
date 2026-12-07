import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { collectHug, HUG_NOTICE_URL } from '../src/core/hug-collector.js';
import { collectLocal } from '../src/core/local-collectors.js';
import { Store } from '../src/core/store.js';

// HUG OPEN API 가이드 0.71 응답 예시와 같은 모양입니다(열 이름 앞 공백 포함).
const row = (extra = {}) => ({
  RN: '1',
  COLL_ANNO_DT: '20261201',
  SBSR_RCVI_SDT: '20261208100000',
  SBSR_RCVI_EDT: '20261212170000',
  AREA_DCD_NM: '서울특별시',
  AREA_DTL_DCD_NM: '서울 강서구',
  ' TMD_NM': '서울특별시 강서구 등촌동',
  PROP_KIND_CD2_NM: '다세대 주택',
  EXUS_ARA: '38.03',
  LEAS_GUAR_WN: '200700000',
  ...extra,
});
const fixture = (t) => {
  const store = new Store(':memory:', { seed: false });
  const rawDir = mkdtempSync(join(tmpdir(), 'moa-hug-'));
  t.after(() => {
    store.close();
    rmSync(rawDir, { recursive: true, force: true });
  });
  return { store, options: { env: { HUG_SERVICE_KEY: 'test-key' }, rawDir } };
};
const reply = (body) => async (url) => {
  assert.equal(url.origin + url.pathname, 'https://www.khug.or.kr/SelectListInfo.do');
  assert.equal(url.searchParams.get('API_KEY'), 'test-key');
  return { ok: true, status: 200, json: async () => body };
};

test('든든전세 주택별 행을 공고일·접수기간·시도 단위 공고로 묶는다', async (t) => {
  const { store, options } = fixture(t);
  const [result] = await collectHug(store, {
    ...options,
    fetchFn: reply([
      row(),
      row({
        RN: '2',
        AREA_DTL_DCD_NM: '서울 관악구',
        EXUS_ARA: '48.21',
        LEAS_GUAR_WN: '257400000',
      }),
      row({ RN: '3', AREA_DCD_NM: '부산광역시', AREA_DTL_DCD_NM: '부산 해운대구' }),
    ]),
  });
  assert.equal(result.status, 'success');
  assert.equal(result.count, 2);
  const seoul = store.all().find((notice) => notice.region === '서울');
  assert.equal(seoul.units, 2);
  assert.equal(seoul.starts, '2026-12-08');
  assert.equal(seoul.deadline, '2026-12-12');
  assert.equal(seoul.announced, '2026-12-01');
  assert.equal(seoul.depositWon, 200_700_000);
  assert.equal(seoul.area, 38.03);
  assert.equal(seoul.address, '강서구, 관악구');
  assert.equal(seoul.sourceUrl, HUG_NOTICE_URL);
  assert.equal(seoul.type, 'rental');
  assert.match(seoul.priceBasis, /2억 70만원~2억 5,740만원/);
  const busan = store.all().find((notice) => notice.region === '부산');
  assert.equal(busan.city, '해운대구');
});

test('모집이 없을 때의 NO_DATA는 0건 성공으로 보고 이전 공고 노출을 멈춘다', async (t) => {
  const { store, options } = fixture(t);
  await collectHug(store, { ...options, fetchFn: reply([row()]) });
  const [result] = await collectHug(store, {
    ...options,
    fetchFn: reply([{ ERROR_CODE: '03', ERROR_MSG: 'NO_DATA' }]),
  });
  assert.equal(result.status, 'success');
  assert.equal(result.count, 0);
  const [notice] = store.all();
  assert.equal(notice.withdrawnFromProvider, true);
});

test('형식 오류 응답이면 실패로 남기고 기존 공고를 바꾸지 않는다', async (t) => {
  const { store, options } = fixture(t);
  await collectHug(store, { ...options, fetchFn: reply([row()]) });
  const before = store.all();
  const [result] = await collectHug(store, {
    ...options,
    fetchFn: reply([row({ SBSR_RCVI_EDT: '2026-13-40' })]),
  });
  assert.equal(result.status, 'failed');
  assert.deepEqual(store.all(), before);
  assert.equal(store.coverage().find((unit) => unit.unit === 'hug-dndn-jeonse').status, 'failed');
});

test('HUG_SERVICE_KEY가 없으면 전체 수집에서 HUG를 건너뛴다', async (t) => {
  const { store, options } = fixture(t);
  const hosts = [];
  const results = await collectLocal(store, {
    ...options,
    env: {},
    includeIh: false,
    fetchFn: async (url) => {
      hosts.push(url.hostname);
      throw new Error('unexpected');
    },
  });
  assert.ok(!hosts.includes('www.khug.or.kr'));
  assert.ok(!results.some((result) => /든든전세/.test(result.message)));
});
