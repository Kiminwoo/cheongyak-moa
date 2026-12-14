import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Notice } from '@cheongyak-moa/contracts';
import { Store } from '../src/core/store.js';
import { SIGUNGU } from '../src/core/sigungu.js';
import {
  PRESALE_TRADE_URL,
  TRADE_URL,
  collectMarketTrades,
  collectPresaleTrades,
  normalizeTrade,
  parseTradeXml,
  sigunguFor,
  summarizeTrades,
  tradeMonths,
} from '../src/core/market-trades.js';
import type { FetchText } from '../src/core/market-trades.js';

const item = (fields: Record<string, string>) =>
  `<item>${Object.entries(fields)
    .map(([name, value]) => `<${name}>${value}</${name}>`)
    .join('')}</item>`;
const xml = (items: string[], total = items.length) =>
  `<?xml version="1.0" encoding="UTF-8"?><response><header><resultCode>000</resultCode><resultMsg>OK</resultMsg></header><body><items>${items.join('')}</items><numOfRows>1000</numOfRows><pageNo>1</pageNo><totalCount>${total}</totalCount></body></response>`;
const trade = (overrides: Record<string, string> = {}) =>
  item({
    aptNm: '래미안 &amp; 푸르지오',
    dealAmount: '84,000',
    excluUseAr: '84.00',
    dealYear: '2026',
    dealMonth: '11',
    dealDay: '3',
    floor: '7',
    sggCd: '41111',
    cdealType: ' ',
    ...overrides,
  });

test('시군구 코드는 중복 없이 5자리이고 시도 구분이 공고 지역명과 맞는다', () => {
  const codes = SIGUNGU.map(([code]) => code);
  assert.equal(new Set(codes).size, codes.length);
  assert.ok(codes.every((code) => /^\d{5}$/.test(code)));
  assert.ok(
    SIGUNGU.some(
      ([code, region, name]) => code === '11110' && region === '서울' && name === '종로구',
    ),
  );
});

test('주소 낱말로 구까지 찾고 시만 있으면 그 시의 모든 구를 본다', () => {
  assert.deepEqual(sigunguFor('경기', '경기도 수원시 장안구 정자동 123'), {
    area: '수원시 장안구',
    codes: ['41111'],
  });
  const city = sigunguFor('경기', '경기도 수원시 일원');
  assert.equal(city?.area, '수원시 전체');
  assert.deepEqual(city?.codes, ['41111', '41113', '41115', '41117']);
  assert.deepEqual(sigunguFor('서울', '서울특별시 강동구 천호동')?.codes, ['11740']);
  // 다른 시도의 같은 구 이름이나 부분 문자열(강동구 안의 동구)로 잘못 잡지 않습니다.
  assert.equal(sigunguFor('부산', '서울특별시 강동구 천호동'), null);
  assert.equal(sigunguFor('경기', '주소 미확인'), null);
  assert.equal(sigunguFor('세종', '세종특별자치시 집현동')?.area, '세종시');
});

test('실거래가 XML의 결과 코드와 항목을 읽고 해제 거래는 뺀다', () => {
  const page = parseTradeXml(xml([trade(), trade({ cdealType: 'O' })]));
  assert.equal(page.totalCount, 2);
  assert.equal(page.items[0].aptNm, '래미안 & 푸르지오');
  const [kept, cancelled] = page.items.map((fields) => normalizeTrade(fields, '41111', '2026-11'));
  assert.deepEqual(
    { priceWon: kept?.priceWon, area: kept?.areaSquareMeter },
    { priceWon: 840_000_000, area: 84 },
  );
  assert.equal(cancelled, null);
  assert.throws(() => parseTradeXml(xml([]).replace('000', '99')));
  assert.throws(
    () =>
      parseTradeXml(
        '<OpenAPI_ServiceResponse><cmmMsgHeader><returnReasonCode>30</returnReasonCode></cmmMsgHeader></OpenAPI_ServiceResponse>',
      ),
    (error: unknown) => (error as { publicCode?: string }).publicCode === 'authentication',
  );
  for (const bad of [
    { dealAmount: '8,40,00' },
    { excluUseAr: '' },
    { sggCd: '11110' },
    { dealMonth: '10' },
  ])
    assert.throws(() =>
      normalizeTrade(parseTradeXml(xml([trade(bad)])).items[0], '41111', '2026-11'),
    );
});

test('면적대별 중앙값을 만들고 같은 거래는 한 번만 센다', () => {
  const trades = [
    { key: 'a', priceWon: 600_000_000, areaSquareMeter: 59 },
    { key: 'a', priceWon: 600_000_000, areaSquareMeter: 59 },
    { key: 'b', priceWon: 800_000_000, areaSquareMeter: 84 },
    { key: 'c', priceWon: 900_000_000, areaSquareMeter: 84 },
  ];
  const summary = summarizeTrades(trades, {
    area: 'x',
    codes: ['1'],
    from: '2026-06',
    to: '2026-11',
  });
  assert.equal(summary?.all.count, 3);
  assert.equal(summary?.upTo60.medianPriceWon, 600_000_000);
  assert.equal(summary?.from60To85.medianPriceWon, 850_000_000);
  assert.equal(summary?.over85.count, 0);
  assert.equal(summary?.over85.medianPerSquareMeterWon, null);
  assert.equal(summarizeTrades([], { area: 'x', codes: [], from: '', to: '' }), null);
});

test('이번 달을 빼고 직전 6개월 계약월을 조회한다', () => {
  assert.deepEqual(tradeMonths('2026-12-02'), [
    '2026-06',
    '2026-07',
    '2026-08',
    '2026-09',
    '2026-10',
    '2026-11',
  ]);
  assert.deepEqual(tradeMonths('2026-02-10', 2), ['2025-12', '2026-01']);
});

const saleNotice = (id: string, address: string): Notice => ({
  id,
  sourceId: 'applyhome',
  externalId: id,
  title: '분양 공고',
  source: '청약홈',
  region: '경기',
  city: '',
  address,
  type: 'sale',
  subtype: 'APT',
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
  starts: '2026-12-10',
  deadline: '2026-12-12',
  announced: '2026-12-01',
  winnerDate: null,
  units: null,
  sourceUrl: null,
  cancelled: false,
});

test('공고 시군구를 한 번씩만 조회해 요약을 붙이고 인증 오류면 기존 값을 유지한다', async () => {
  const root = mkdtempSync(join(tmpdir(), 'market-trades-'));
  const store = new Store(':memory:', { seed: false });
  try {
    store.upsert(saleNotice('applyhome:1', '경기도 수원시 장안구 정자동'));
    store.upsert(saleNotice('applyhome:2', '경기도 수원시 장안구 조원동'));
    store.upsert(saleNotice('applyhome:3', '주소 미확인'));
    const requested: string[] = [];
    const fetchFn: FetchText = async (url) => {
      assert.ok(url.href.startsWith(TRADE_URL));
      assert.equal(url.searchParams.get('serviceKey'), 'fake-key');
      requested.push(`${url.searchParams.get('LAWD_CD')}-${url.searchParams.get('DEAL_YMD')}`);
      const month = url.searchParams.get('DEAL_YMD')!;
      return {
        ok: true,
        status: 200,
        text: async () => xml(month === '202611' ? [trade()] : []),
      };
    };
    const result = await collectMarketTrades(store, {
      env: { MOLIT_SERVICE_KEY: 'fake-key' },
      fetchFn,
      rawDir: root,
      today: '2026-12-02',
    });
    assert.equal(result.updated, 2);
    assert.equal(result.unmatched, 1);
    assert.equal(requested.length, 6);
    const trades = store.get('applyhome:1')?.marketTrades;
    assert.equal(trades?.area, '수원시 장안구');
    assert.equal(trades?.all.count, 1);
    assert.equal(trades?.from, '2026-06');
    const failed = await collectMarketTrades(store, {
      env: { MOLIT_SERVICE_KEY: 'fake-key' },
      rawDir: root,
      today: '2026-12-02',
      fetchFn: async () => ({ ok: false, status: 401, text: async () => '' }),
    });
    assert.equal(failed.updated, 0);
    assert.ok(failed.message.includes('활용 승인'));
    assert.equal(store.get('applyhome:1')?.marketTrades?.all.count, 1);
  } finally {
    store.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test('분양권·입주권 실거래는 별도 API로 조회해 presaleTrades에 붙이고 매매 요약은 건드리지 않는다', async () => {
  const root = mkdtempSync(join(tmpdir(), 'presale-trades-'));
  const store = new Store(':memory:', { seed: false });
  try {
    store.upsert(saleNotice('applyhome:1', '경기도 수원시 장안구 정자동'));
    const fetchFn: FetchText = async (url) => {
      assert.ok(url.href.startsWith(PRESALE_TRADE_URL));
      const month = url.searchParams.get('DEAL_YMD')!;
      return {
        ok: true,
        status: 200,
        text: async () =>
          xml(month === '202611' ? [trade({ dealAmount: '95,500', ownershipGbn: '분' })] : []),
      };
    };
    const options = { env: { MOLIT_SERVICE_KEY: 'fake-key' }, rawDir: root, today: '2026-12-02' };
    const result = await collectPresaleTrades(store, { ...options, fetchFn });
    assert.equal(result.updated, 1);
    assert.ok(result.message.startsWith('시군구 분양권·입주권 실거래'));
    const notice = store.get('applyhome:1');
    assert.equal(notice?.presaleTrades?.all.medianPriceWon, 955_000_000);
    assert.equal(notice?.marketTrades, undefined);
    const denied = await collectPresaleTrades(store, {
      ...options,
      fetchFn: async () => ({ ok: false, status: 403, text: async () => '' }),
    });
    assert.ok(denied.message.includes('15126471'));
    assert.equal(store.get('applyhome:1')?.presaleTrades?.all.count, 1);
  } finally {
    store.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test('구가 새로 생긴 시의 구 없는 주소는 그 시의 모든 구를 조회한다', () => {
  assert.deepEqual(sigunguFor('경기', '경기도 화성시 동탄면 영천리'), {
    area: '화성시 전체',
    codes: ['41591', '41593', '41595', '41597'],
  });
});
