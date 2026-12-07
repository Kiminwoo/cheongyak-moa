import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  MYHOME_FEEDS,
  myhomePage,
  normalizeMyhome,
  issuerGroup,
  myhomeIssuerCensus,
} from '../src/core/myhome.js';
import { collectLocal } from '../src/core/local-collectors.js';
import { Store } from '../src/core/store.js';
import { isActiveNotice, stage } from '@cheongyak-moa/domain';

const row = {
  pblancId: '100',
  pblancNm: '테스트 공공임대 모집',
  suplyInsttNm: '서울주택도시개발공사',
  brtcNm: '서울특별시',
  signguNm: '강남구',
  fullAdres: '서울특별시 강남구 테스트 주소',
  rcritPblancDe: '20261101',
  beginDe: '20261108',
  endDe: '20261120',
  suplyTyNm: '행복주택',
  url: 'https://www.i-sh.co.kr/test',
  sttusNm: '접수중',
};
const payload = (rows, total = rows.length) => ({
  response: { header: { resultCode: '00' }, body: { totalCount: total, items: { item: rows } } },
});
function rentalResponse(rows) {
  return async (url) => ({
    ok: true,
    json: async () => payload(url.pathname.endsWith('/rsdtRcritNtcList') ? rows : []),
  });
}
function setup(t) {
  const store = new Store(':memory:', { seed: false });
  const rawDir = mkdtempSync(join(tmpdir(), 'moa-myhome-'));
  t.after(() => {
    store.close();
    rmSync(rawDir, { recursive: true, force: true });
  });
  return { store, rawDir };
}

test('기관명으로 SH·GH·지방공사를 분류하고 LH·민간을 임의 분류하지 않는다', () => {
  for (const name of ['서울주택도시공사', '서울주택도시개발공사', 'SH'])
    assert.equal(issuerGroup(name), 'sh');
  assert.equal(issuerGroup('경기주택도시공사'), 'gh');
  assert.equal(issuerGroup('인천도시공사'), 'local');
  assert.equal(issuerGroup('한국토지주택공사'), 'lh');
  assert.equal(issuerGroup('민간 건설업체'), null);
  assert.throws(() => normalizeMyhome([{ ...row, suplyInsttNm: '' }]));
});

test('마이홈 응답의 공급기관명별 행수를 수집 대상 외 기관까지 센다', () => {
  assert.deepEqual(
    myhomeIssuerCensus([
      { suplyInsttNm: 'LH' },
      { suplyInsttNm: ' 대전도시공사 ' },
      { suplyInsttNm: 'LH' },
      {},
    ]),
    { LH: 2, '(기관명 없음)': 1, 대전도시공사: 1 },
  );
});

test('단일·배열·빈 응답과 오류 코드를 구분한다', () => {
  assert.equal(myhomePage(payload([row])).rows.length, 1);
  assert.equal(
    myhomePage({ header: { resultCode: '00' }, body: { totalCount: '1', item: row } }).rows.length,
    1,
  );
  assert.equal(myhomePage({ header: { resultCode: '03' } }).total, 0);
  assert.throws(() => myhomePage({ header: { resultCode: '30' } }));
  assert.throws(() => myhomePage(payload([], 1)));
  assert.throws(() => myhomePage({ data: [] }));
});

test('공고별 단지를 합치고 서로 다른 기간·전국 지역·안전한 원문을 보존한다', () => {
  const result = normalizeMyhome([
    row,
    {
      ...row,
      houseSn: 2,
      brtcNm: '경기도',
      fullAdres: '경기도 테스트 주소',
      beginDe: '20261115',
      endDe: '20261125',
    },
  ]);
  assert.equal(result.notices.length, 1);
  const notice = result.notices[0];
  assert.equal(notice.region, '전국');
  assert.equal(notice.starts, null);
  assert.equal(stage(notice, '2026-11-08'), 'unknown');
  assert.equal(stage(notice, '2026-11-26'), 'closed');
  assert.equal(notice.schedules.length, 2);
  assert.equal(notice.depositWon, null);
  assert.equal(notice.issuerName, row.suplyInsttNm);
  const unsafe = normalizeMyhome([
    { ...row, url: 'https://evil.example/', pcUrl: 'javascript:alert(1)' },
  ]).notices[0];
  assert.ok(unsafe.sourceUrl.startsWith('https://www.myhome.go.kr/'));
  assert.throws(() => normalizeMyhome([{ ...row, endDe: '20260230' }]));
});

test('전남광주통합특별시 공고를 시군구로 광주·전남에 나눈다', () => {
  const unified = { ...row, suplyInsttNm: '광주광역시도시공사', brtcNm: '전남광주통합특별시' };
  const [gwangju, jeonnam, unknownDistrict] = [
    {
      ...unified,
      pblancId: '201',
      signguNm: '광산구',
      fullAdres: '전남광주통합특별시 광산구 선운로 34',
    },
    {
      ...unified,
      pblancId: '202',
      signguNm: '나주시',
      fullAdres: '전남광주통합특별시 나주시 그린로 63',
    },
    { ...unified, pblancId: '203', signguNm: '', fullAdres: '' },
  ].map((item) => normalizeMyhome([item]).notices[0]);
  assert.equal(gwangju.region, '광주');
  assert.equal(jeonnam.region, '전남');
  // 시군구가 없으면 공급기관명(광주광역시도시공사)으로 판단합니다.
  assert.equal(unknownDistrict.region, '광주');
});

test('마감·취소·현재 목록에서 사라진 공고는 활성으로 노출하지 않는다', async (t) => {
  const { store, rawDir } = setup(t);
  const env = { MYHOME_SERVICE_KEY: 'fake-secret' };
  const options = { env, rawDir, today: '2026-11-08' };
  const results = await collectLocal(store, {
    ...options,
    fetchFn: rentalResponse([
      row,
      { ...row, pblancId: '101', suplyInsttNm: '경기주택도시공사' },
      { ...row, pblancId: '102', suplyInsttNm: '인천도시공사' },
      { ...row, pblancId: 'closed', sttusNm: '접수마감' },
    ]),
  });
  assert.deepEqual(
    results.map((result) => result.count),
    [1, 1, 1, 0, 0, 0, 0],
  );
  assert.equal(store.all().length, 3);
  const id = store.all()[0].id;
  store.favorite(id, true);
  await collectLocal(store, {
    ...options,
    fetchFn: async () => ({ ok: true, json: async () => payload([]) }),
  });
  assert.equal(store.all().filter((notice) => isActiveNotice(notice, options.today)).length, 0);
  assert.equal(store.get(id).favorite, true);
  assert.equal(store.all().length, 3);
  await collectLocal(store, {
    ...options,
    fetchFn: rentalResponse([row]),
  });
  assert.equal(store.all().filter((notice) => isActiveNotice(notice, options.today)).length, 1);
});

test('중간 페이지·인증 실패는 기존 기관 공고와 관심 상태를 그대로 유지하고 키를 노출하지 않는다', async (t) => {
  const { store, rawDir } = setup(t);
  store.upsert(normalizeMyhome([row]).notices[0]);
  const before = JSON.stringify(store.all());
  const options = { env: { LH_SERVICE_KEY: 'fake-secret' }, rawDir, today: '2026-11-08' };
  const result = await collectLocal(store, {
    ...options,
    fetchFn: async (url) => {
      assert.equal(url.searchParams.get('serviceKey'), 'fake-secret');
      return url.searchParams.get('pageNo') === '1'
        ? { ok: true, json: async () => payload([row], 2) }
        : { ok: false, status: 403, json: async () => ({}) };
    },
  });
  assert.ok(result.every((item) => item.status === 'failed'));
  assert.equal(result[0].code, 'authentication');
  assert.equal(JSON.stringify(store.all()), before);
  assert.ok(!JSON.stringify(store.runs()).includes('fake-secret'));
  for (const file of readdirSync(join(rawDir, 'myhome', '1')))
    assert.ok(!readFileSync(join(rawDir, 'myhome', '1', file), 'utf8').includes('fake-secret'));
});

test('동일 응답 재수집은 버전을 늘리지 않고 인증키가 없으면 호출하지 않는다', async (t) => {
  const { store, rawDir } = setup(t);
  const skipped = await collectLocal(store, {
    env: {},
    fetchFn: async () => {
      throw Error('호출되면 안 됨');
    },
  });
  assert.ok(skipped.every((item) => item.status === 'unconfigured'));
  const options = {
    env: { MYHOME_SERVICE_KEY: 'fake-secret' },
    rawDir,
    today: '2026-11-08',
    fetchFn: rentalResponse([row]),
  };
  await collectLocal(store, options);
  await collectLocal(store, options);
  assert.equal(store.versions(store.all()[0].id).length, 1);
});

test('마이홈 일부 기관만 재시도할 때 다른 기관의 공고·성공 이력을 철회하지 않는다', async (t) => {
  const { store, rawDir } = setup(t);
  const gh = {
    ...row,
    pblancId: '200',
    suplyInsttNm: '경기주택도시공사',
    url: 'https://www.gh.or.kr/test',
  };
  const options = { env: { MYHOME_SERVICE_KEY: 'fake-secret' }, rawDir, today: '2026-11-09' };
  await collectLocal(store, {
    ...options,
    fetchFn: rentalResponse([row, gh]),
  });
  const old = store.all().find((n) => n.sourceId === 'gh');
  store.finishUnit('sh', 'myhome-rental', 'failed', 0, 0, 'authentication');
  const results = await collectLocal(store, {
    ...options,
    onlyFailed: true,
    fetchFn: rentalResponse([row]),
  });
  assert.deepEqual(
    results.map((result) => result.source),
    ['sh'],
  );
  assert.equal(store.get(old.id).withdrawnFromProvider, undefined);
  assert.equal(store.get(old.id).version, old.version);
  assert.equal(
    store.coverage().find((unit) => unit.sourceId === 'gh' && unit.unit === 'myhome-rental').status,
    'success',
  );
});

test('공공분양 API의 LH·지자체 공고를 저장하고 공공임대와 실패·철회 범위를 분리한다', async (t) => {
  const { store, rawDir } = setup(t);
  const sale = { ...row, pblancNm: '테스트 공공분양', houseTyNm: '아파트', url: '' };
  const lh = { ...sale, pblancId: '201', suplyInsttNm: 'LH' };
  const city = { ...sale, pblancId: '202', suplyInsttNm: '세종특별자치시' };
  const options = { env: { MYHOME_SERVICE_KEY: 'fake-key' }, rawDir, today: '2026-11-08' };
  const reply = (rows) => ({ ok: true, json: async () => payload(rows) });
  const isSale = (url) => url.pathname.endsWith('/' + MYHOME_FEEDS[1].operation);
  const results = await collectLocal(store, {
    ...options,
    fetchFn: async (url) => (isSale(url) ? reply([sale, lh, city]) : reply([row])),
  });
  assert.ok(results.every((result) => result.status === 'success'));
  const saleNotice = store.get('myhome:sale:sh:100');
  assert.equal(saleNotice.type, 'sale');
  assert.equal(saleNotice.subtype, '아파트');
  assert.match(saleNotice.sourceUrl, /selectLttotHouseDetailView\.do\?pblancId=100$/);
  assert.equal(store.get('myhome:sale:lh:201').sourceId, 'lh');
  assert.equal(store.get('myhome:sale:local:202').sourceId, 'local');
  assert.equal(store.get('myhome:sh:100').type, 'rental');
  await collectLocal(store, {
    ...options,
    fetchFn: async (url) =>
      isSale(url) ? { ok: false, status: 403, json: async () => ({}) } : reply([]),
  });
  assert.equal(store.get(saleNotice.id).withdrawnFromProvider, undefined);
  assert.equal(store.get('myhome:sh:100').withdrawnFromProvider, true);
  const retried = [];
  await collectLocal(store, {
    ...options,
    onlyFailed: true,
    fetchFn: async (url) => {
      retried.push(url.pathname);
      return reply([]);
    },
  });
  assert.deepEqual(retried, ['/1613000/HWSPR02/ltRsdtRcritNtcList']);
  assert.equal(store.get(saleNotice.id).withdrawnFromProvider, true);
});

test('마이홈의 LH 행으로 LH 공고의 접수 일정·임대 금액을 보강하고 중복 저장하지 않는다', async (t) => {
  const { store, rawDir } = setup(t);
  const { collect } = await import('../src/core/collectors.js');
  const lhOptions = {
    env: { LH_SERVICE_KEY: 'mock-key' },
    rawDir,
    fetchFn: async (url) => ({
      ok: true,
      json: async () => [
        {
          dsSch: [{ SS_CODE: 'Y' }],
          dsList: [
            {
              PAN_NM: 'LH 공고 ' + url.searchParams.get('UPP_AIS_TP_CD'),
              PAN_ID: 'ID-' + url.searchParams.get('UPP_AIS_TP_CD'),
              DTL_URL: 'https://apply.lh.or.kr/test',
              CNP_CD_NM: '충청남도',
              PAN_NT_ST_DT: '2026.11.16',
              CLSG_DT: '2026.12.31',
            },
          ],
        },
      ],
    }),
  };
  await collect(store, lhOptions);
  assert.equal(store.get('lh:ID-06').deadline, null);
  const lhRow = (panId, extra) => ({
    ...row,
    pblancNm: 'LH 마이홈 공고 ' + panId,
    suplyInsttNm: 'LH',
    brtcNm: '충청남도',
    signguNm: '아산시',
    fullAdres: '충청남도 아산시 테스트로 1',
    url: `https://apply.lh.or.kr/lhapply/apply/wt/wrtanc/selectWrtancInfo.do?panId=${panId}&mi=1026`,
    beginDe: '20261130',
    endDe: '20261202',
    przwnerPresnatnDe: '20270223',
    ...extra,
  });
  const rental = [
    lhRow('ID-06', {
      pblancId: '1',
      houseSn: 1,
      rentGtn: 8000000,
      mtRntchrg: 90000,
      sumSuplyCo: 30,
    }),
    lhRow('ID-06', {
      pblancId: '1',
      houseSn: 2,
      rentGtn: 5602000,
      mtRntchrg: 63030,
      sumSuplyCo: 20,
    }),
  ];
  const sale = [
    lhRow('ID-05', { pblancId: '2', houseTyNm: '아파트', enty: 47114000, endDe: '20261210' }),
    lhRow('NOT-IN-LH', { pblancId: '3', houseTyNm: '아파트' }),
  ];
  const isSale = (url) => url.pathname.endsWith('/' + MYHOME_FEEDS[1].operation);
  await collectLocal(store, {
    env: { MYHOME_SERVICE_KEY: 'fake-key' },
    rawDir,
    today: '2026-11-30',
    fetchFn: async (url) => ({ ok: true, json: async () => payload(isSale(url) ? sale : rental) }),
  });

  const rentalNotice = store.get('lh:ID-06');
  assert.equal(rentalNotice.starts, '2026-11-30');
  assert.equal(rentalNotice.deadline, '2026-12-02');
  assert.equal(rentalNotice.winnerDate, '2027-02-23');
  assert.equal(rentalNotice.depositWon, 5602000);
  assert.equal(rentalNotice.monthlyWon, 63030);
  assert.equal(rentalNotice.units, 50);
  assert.equal(rentalNotice.address, '충청남도 아산시 테스트로 1');
  assert.match(rentalNotice.priceBasis, /마이홈/);
  assert.equal(rentalNotice.provenance.supplementedBy, 'myhome');
  const codes = rentalNotice.quality.map((issue) => issue.code);
  assert.ok(!codes.includes('schedule_missing') && !codes.includes('price_missing'));

  const saleNotice = store.get('lh:ID-05');
  assert.equal(saleNotice.deadline, '2026-12-10');
  assert.equal(saleNotice.priceWon, null, '분양 금액은 계약금 일부라 추정하지 않는다');
  assert.equal(
    store.get('myhome:sale:lh:2'),
    undefined,
    'LH 목록에 있는 공고는 중복 저장하지 않는다',
  );
  assert.equal(store.get('myhome:sale:lh:3').sourceId, 'lh', 'LH 목록에 없는 공고는 유지한다');

  const version = store.get('lh:ID-06').version;
  await collect(store, lhOptions);
  assert.equal(
    store.get('lh:ID-06').deadline,
    '2026-12-02',
    'LH 재수집이 보강 일정을 지우지 않는다',
  );
  assert.equal(
    store.get('lh:ID-06').version,
    version,
    '변경 없는 재수집은 새 버전을 만들지 않는다',
  );
});
