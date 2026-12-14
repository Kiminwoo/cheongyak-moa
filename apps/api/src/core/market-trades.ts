import { isRecord } from '@cheongyak-moa/contracts';
import type { Environment, MarketTradeBand, MarketTrades, Notice } from '@cheongyak-moa/contracts';
import { isActiveNotice, koreaToday } from '@cheongyak-moa/domain';
import type { Store } from './store.js';
import { saveRaw } from './ingestion.js';
import { inspectNotice } from './data-quality.js';
import { SIGUNGU } from './sigungu.js';

export const TRADE_URL =
  'https://apis.data.go.kr/1613000/RTMSDataSvcAptTrade/getRTMSDataSvcAptTrade';
/** 국토교통부 아파트 분양권전매 실거래가 자료(15126471). 분양권·입주권 거래를 함께 돌려줍니다. */
export const PRESALE_TRADE_URL =
  'https://apis.data.go.kr/1613000/RTMSDataSvcSilvTrade/getRTMSDataSvcSilvTrade';

const KINDS = {
  sale: {
    url: TRADE_URL,
    raw: 'apt-trades',
    field: 'marketTrades',
    label: '시군구 실거래 참고값',
    approval: '아파트 매매 실거래가 API(15126468)',
  },
  presale: {
    url: PRESALE_TRADE_URL,
    raw: 'presale-trades',
    field: 'presaleTrades',
    label: '시군구 분양권·입주권 실거래',
    approval: '아파트 분양권전매 실거래가 API(15126471)',
  },
} as const;
type TradeKind = keyof typeof KINDS;
const MONTHS = 6;
const PER_PAGE = 1000;
const MAX_PAGES = 10;
const MAX_CODES = 120;

export type FetchText = (
  url: URL,
  options: { signal: AbortSignal; headers: Record<string, string> },
) => Promise<{ ok: boolean; status?: number; text?: () => Promise<string> }>;

function split(name: string): [city: string, district: string] | null {
  const found = /^(.+?시)(.+구)$/.exec(name);
  return found ? [found[1], found[2]] : null;
}

/** 공고 주소의 띄어쓴 낱말로 시군구를 찾습니다. 시만 적혀 있으면 그 시의 모든 구를 함께 봅니다. */
export function sigunguFor(
  region: string,
  address: string,
): { area: string; codes: string[] } | null {
  const entries = SIGUNGU.filter(([, area]) => area === region);
  if (!entries.length) return null;
  if (region === '세종') return { area: '세종시', codes: entries.map(([code]) => code) };
  const tokens = new Set(address.replace(/[(),]/g, ' ').split(/\s+/).filter(Boolean));
  const exact = entries.filter(([, , name]) => {
    const parts = split(name);
    return tokens.has(name) || (parts ? tokens.has(parts[0]) && tokens.has(parts[1]) : false);
  });
  const pick = (list: typeof entries, area: string) => ({
    area,
    codes: [...new Set(list.map(([code]) => code))].sort(),
  });
  const names = [...new Set(exact.map(([, , name]) => name))];
  if (names.length === 1) {
    const parts = split(names[0]);
    if (parts) return pick(exact, parts.join(' '));
    // 구가 새로 생긴 시(예: 2026년 화성시)는 개편 전 시 코드와 새 구 코드를 함께 봅니다.
    return pick(
      entries.filter(([, , name]) => name === names[0] || split(name)?.[0] === names[0]),
      names[0],
    );
  }
  if (names.length > 1) return null;
  const cities = [
    ...new Set(
      entries.flatMap(([, , name]) => {
        const city = split(name)?.[0];
        return city && tokens.has(city) ? [city] : [];
      }),
    ),
  ];
  if (cities.length !== 1) return null;
  return pick(
    entries.filter(([, , name]) => split(name)?.[0] === cities[0]),
    `${cities[0]} 전체`,
  );
}

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
};
const unescape = (text: string) =>
  text.replace(/&(amp|lt|gt|quot|apos);/g, (_, name: string) => ENTITIES[name]).trim();
function tag(xml: string, name: string): string | null {
  const found = new RegExp(`<${name}>([^<]*)</${name}>`).exec(xml);
  return found ? unescape(found[1]) : null;
}

export interface TradePage {
  items: Record<string, string>[];
  totalCount: number;
}
/** 실거래가 XML 응답의 결과 코드와 평면 항목만 읽습니다. */
export function parseTradeXml(xml: string): TradePage {
  const gateway = tag(xml, 'returnReasonCode');
  if (gateway != null)
    throw Object.assign(new Error('실거래가 API 게이트웨이 오류'), {
      publicCode: ['20', '22', '30', '31', '32'].includes(gateway)
        ? 'authentication'
        : 'invalid_response',
    });
  const resultCode = tag(xml, 'resultCode');
  if (resultCode == null || !/^0+$/.test(resultCode))
    throw Object.assign(new Error('실거래가 API 오류 응답'), {
      publicCode:
        resultCode === '30' || resultCode === '31' ? 'authentication' : 'invalid_response',
    });
  const totalCount = Number(tag(xml, 'totalCount') ?? 'x');
  if (!Number.isSafeInteger(totalCount) || totalCount < 0)
    throw new Error('실거래가 전체 건수 오류');
  const items = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map((match) => {
    const fields: Record<string, string> = {};
    for (const field of match[1].matchAll(/<([A-Za-z][A-Za-z0-9]*)>([^<]*)<\/\1>/g))
      fields[field[1]] = unescape(field[2]);
    return fields;
  });
  return { items, totalCount };
}

export interface Trade {
  key: string;
  priceWon: number;
  areaSquareMeter: number;
}
/** 해제 신고된 거래는 빼고, 금액(만원)·전용면적 형식이 다르면 응답 오류로 봅니다. */
export function normalizeTrade(
  item: Record<string, string>,
  code: string,
  month: string,
): Trade | null {
  if (/^o$/i.test(item.cdealType ?? '')) return null;
  if (item.sggCd && item.sggCd !== code) throw new Error('실거래가 지역 코드 불일치');
  const year = item.dealYear,
    dealMonth = item.dealMonth?.padStart(2, '0');
  if (year && dealMonth && `${year}-${dealMonth}` !== month)
    throw new Error('실거래가 계약월 불일치');
  const amount = (item.dealAmount ?? '').trim();
  if (!/^\d{1,3}(,\d{3})*$|^\d+$/.test(amount)) throw new Error('실거래가 금액 형식 오류');
  const priceWon = Number(amount.replaceAll(',', '')) * 10000;
  const areaSquareMeter = Number(item.excluUseAr);
  if (!/^\d+(\.\d+)?$/.test(item.excluUseAr ?? '') || areaSquareMeter < 10 || areaSquareMeter > 400)
    throw new Error('실거래가 면적 형식 오류');
  if (!priceWon || priceWon > 50_000_000_000) throw new Error('실거래가 금액 범위 오류');
  const key = [
    code,
    item.aptNm,
    year,
    dealMonth,
    item.dealDay,
    item.floor,
    item.excluUseAr,
    amount,
    item.aptDong,
  ].join('|');
  return { key, priceWon, areaSquareMeter };
}

function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return Math.round(sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2);
}
function band(trades: Trade[]): MarketTradeBand {
  return {
    count: trades.length,
    medianPerSquareMeterWon: median(trades.map((t) => t.priceWon / t.areaSquareMeter)),
    medianPriceWon: median(trades.map((t) => t.priceWon)),
  };
}
export function summarizeTrades(
  trades: Trade[],
  scope: { area: string; codes: string[]; from: string; to: string },
): MarketTrades | null {
  const unique = [...new Map(trades.map((trade) => [trade.key, trade])).values()];
  if (!unique.length) return null;
  return {
    ...scope,
    all: band(unique),
    upTo60: band(unique.filter((t) => t.areaSquareMeter <= 60)),
    from60To85: band(unique.filter((t) => t.areaSquareMeter > 60 && t.areaSquareMeter <= 85)),
    over85: band(unique.filter((t) => t.areaSquareMeter > 85)),
  };
}

/** 오늘이 속한 달을 빼고 직전 개월의 계약 연월을 돌려줍니다. */
export function tradeMonths(today: string, count = MONTHS): string[] {
  const start = new Date(`${today.slice(0, 7)}-01T00:00:00Z`);
  return Array.from({ length: count }, (_, index) => {
    const date = new Date(start);
    date.setUTCMonth(date.getUTCMonth() - count + index);
    return date.toISOString().slice(0, 7);
  });
}

async function getText(url: URL, fetchFn: FetchText): Promise<string> {
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await fetchFn(url, {
        signal: AbortSignal.timeout(20000),
        headers: { accept: 'application/xml' },
      });
      const status = response.status ?? 0;
      if (status === 401 || status === 403)
        throw Object.assign(new Error('실거래가 API 인증 실패'), {
          stop: true,
          publicCode: 'authentication',
        });
      if (!response.ok) throw new Error('upstream');
      if (!response.text)
        throw Object.assign(new Error('실거래가 응답 형식 오류'), {
          stop: true,
          publicCode: 'invalid_response',
        });
      return await response.text();
    } catch (error) {
      if ((isRecord(error) && error.stop) || attempt >= 2)
        throw isRecord(error) && error.publicCode
          ? error
          : Object.assign(new Error('실거래가 API 연결 실패'), { publicCode: 'timeout' });
    }
  }
}

function tradeKey(env: Environment): string {
  const raw = (env.MOLIT_SERVICE_KEY || env.APPLYHOME_SERVICE_KEY || '').trim();
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

export interface MarketTradeResult {
  updated: number;
  unmatched: number;
  failed: number;
  total: number;
  message: string;
}
type TradeOptions = { env?: Environment; fetchFn?: FetchText; rawDir?: string; today?: string };

/**
 * 접수 중·예정 분양 공고의 시군구 최근 아파트 매매 실거래를 요약합니다.
 * 실패하면 기존 값을 유지하며, 공개 사본 발행 여부에는 영향을 주지 않습니다.
 */
export function collectMarketTrades(store: Store, options: TradeOptions = {}) {
  return collectTrades(store, 'sale', options);
}

/**
 * 접수 중·예정 분양 공고의 시군구 최근 분양권·입주권 전매 실거래를 요약합니다.
 * 같은 공공데이터포털 키를 쓰지만 별도 활용신청이 필요하며, 승인 전이면 인증 실패로 기록하고 넘어갑니다.
 */
export function collectPresaleTrades(store: Store, options: TradeOptions = {}) {
  return collectTrades(store, 'presale', options);
}

async function collectTrades(
  store: Store,
  kind: TradeKind,
  { env = process.env, fetchFn = fetch, rawDir = 'data/raw', today = koreaToday() }: TradeOptions,
): Promise<MarketTradeResult> {
  const config = KINDS[kind];
  const key = tradeKey(env);
  if (!key) throw new Error('실거래가 API 인증키가 설정되지 않았습니다.');
  const months = tradeMonths(today);
  const targets = store
    .all()
    .filter((notice) => notice.type === 'sale' && !notice.isDemo && isActiveNotice(notice, today))
    .map((notice) => ({ notice, scope: sigunguFor(notice.region, notice.address) }));
  const matched = targets.filter((target) => target.scope);
  const codes = [...new Set(matched.flatMap((target) => target.scope!.codes))].slice(0, MAX_CODES);
  const run = store.beginRun('applyhome', 'api');
  const trades = new Map<string, Trade[]>();
  let failureCode = '';
  try {
    for (const code of codes) {
      const list: Trade[] = [];
      for (const month of months) {
        for (let page = 1; page <= MAX_PAGES; page++) {
          const url = new URL(config.url);
          url.searchParams.set('serviceKey', key);
          url.searchParams.set('LAWD_CD', code);
          url.searchParams.set('DEAL_YMD', month.replace('-', ''));
          url.searchParams.set('pageNo', String(page));
          url.searchParams.set('numOfRows', String(PER_PAGE));
          const xml = await getText(url, fetchFn);
          const parsed = parseTradeXml(xml);
          saveRaw(rawDir, config.raw, run, `${code}-${month}-${page}`, { xml });
          for (const item of parsed.items) {
            const trade = normalizeTrade(item, code, month);
            if (trade) list.push(trade);
          }
          if (page * PER_PAGE >= parsed.totalCount) break;
          if (page === MAX_PAGES) throw new Error('실거래가 페이지 제한');
        }
      }
      trades.set(code, list);
    }
  } catch (error) {
    // 승인 전 인증 실패는 첫 요청에서 멈춥니다.
    failureCode = isRecord(error)
      ? String(error.publicCode ?? 'invalid_response')
      : 'invalid_response';
  }
  let updated = 0,
    failed = 0;
  for (const { notice, scope } of matched) {
    if (!scope!.codes.every((code) => trades.has(code))) {
      failed++;
      continue;
    }
    const summary = summarizeTrades(
      scope!.codes.flatMap((code) => trades.get(code)!),
      { ...scope!, from: months[0], to: months.at(-1)! },
    );
    const current = store.get(notice.id);
    if (!current || !summary) continue;
    const { updatedAt, lastSeenAt, favorite, version, ...body } = current;
    const next: Notice = { ...body, [config.field]: summary };
    store.upsert({ ...next, quality: inspectNotice(next) });
    updated++;
  }
  const unmatched = targets.length - matched.length;
  const reason =
    failureCode === 'authentication'
      ? ` ${config.approval} 활용 승인 상태 확인 필요.`
      : failureCode
        ? ' 일부 지역 조회 실패.'
        : '';
  const message = `${config.label} ${updated}건 반영 · 주소로 시군구 미확인 ${unmatched}건 · 미조회 ${failed}건 · 대상 ${targets.length}건.${reason} 미조회 공고의 기존 값은 유지됩니다.`;
  store.finishRun(run, failureCode ? 'failed' : 'success', updated, message);
  return { updated, unmatched, failed, total: targets.length, message };
}
