import { isRecord } from '@cheongyak-moa/contracts';
import type {
  Environment,
  FetchJSON,
  RegionScoreStat,
  RegionStat,
  RegionStats,
} from '@cheongyak-moa/contracts';
import { REGIONS, regionName } from '@cheongyak-moa/domain';
import type { Store } from './store.js';
import { getJSON } from './collectors.js';
import { saveRaw } from './ingestion.js';
import { assertNoSecrets } from './data-quality.js';

/** 한국부동산원 청약홈 파일데이터의 공공데이터포털 자동 변환 API입니다. 파일이 갱신되면 경로(uddi)가 바뀝니다. */
export const REGION_DATASETS = {
  applicants: '15110975',
  winners: '15110976',
  scores: '15110991',
  prices: '15128701',
} as const;
type Dataset = keyof typeof REGION_DATASETS;
const DOCS = 'https://infuser.odcloud.kr/oas/docs';
const API = 'https://api.odcloud.kr/api';
const PER_PAGE = 1000;
const MAX_PAGES = 20;
const MONTHS = 12;

/** 문서의 경로 중 파일 기준일(요약 끝의 _YYYYMMDD)이 가장 최근인 경로를 고릅니다. */
export function latestDatasetPath(doc: unknown, namespace: string): string {
  if (!isRecord(doc) || !isRecord(doc.paths)) throw new Error('통계 API 문서 형식 오류');
  const candidates = Object.entries(doc.paths)
    .filter(([path]) => new RegExp(`^/${namespace}/v1/uddi:[0-9a-f-]{36}$`).test(path))
    .map(([path, spec]) => {
      const summary =
        isRecord(spec) && isRecord(spec.get) && typeof spec.get.summary === 'string'
          ? spec.get.summary
          : '';
      return { path, date: /_(\d{8})\s*$/.exec(summary)?.[1] ?? '' };
    })
    .sort((a, b) => b.date.localeCompare(a.date));
  if (!candidates.length || (candidates.length > 1 && !candidates[0].date))
    throw new Error('통계 API 최신 경로를 확인할 수 없습니다.');
  return candidates[0].path;
}

function scalar(value: unknown): string {
  if (value == null) return '';
  if (typeof value !== 'string' && typeof value !== 'number')
    throw new Error('통계 항목 형식 오류');
  return String(value).trim();
}
function number(value: unknown): number | null {
  const raw = scalar(value).replaceAll(',', '');
  if (!raw || raw === '-') return null;
  if (!/^\d+(\.\d+)?$/.test(raw)) throw new Error('통계 숫자 형식 오류');
  return Number(raw);
}
function month(value: unknown): string {
  const found = /^(\d{4})[-.]?(\d{2})$/.exec(scalar(value));
  if (!found || Number(found[2]) < 1 || Number(found[2]) > 12)
    throw new Error('통계 연월 형식 오류');
  return `${found[1]}-${found[2]}`;
}
function region(value: unknown): string | null {
  const name = scalar(value);
  if (name === '전국') return '전국';
  const normalized = regionName(name);
  return REGIONS.includes(normalized) ? normalized : null;
}
function shiftMonth(value: string, delta: number): string {
  const date = new Date(`${value}-01T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + delta);
  return date.toISOString().slice(0, 7);
}

const AGE_COLUMNS = ['30대 이하', '40대', '50대', '60대 이상'];
/** 시도별·모집공고 연월별 연령대 인원을 합칩니다. */
export function ageTotals(rows: unknown[]): Map<string, Map<string, number>> {
  const totals = new Map<string, Map<string, number>>();
  for (const row of rows) {
    if (!isRecord(row) || !AGE_COLUMNS.every((column) => Object.hasOwn(row, column)))
      throw new Error('연령대별 청약 통계 열 누락');
    const area = region(row.시도);
    if (!area) continue;
    const key = month(row.연월);
    const sum = AGE_COLUMNS.reduce((total, column) => total + (number(row[column]) ?? 0), 0);
    const byMonth = totals.get(area) ?? new Map<string, number>();
    byMonth.set(key, (byMonth.get(key) ?? 0) + sum);
    totals.set(area, byMonth);
  }
  return totals;
}

export function latestScores(
  rows: unknown[],
): Map<string, { month: string; rows: RegionScoreStat[] }> {
  const latest = new Map<string, { month: string; rows: RegionScoreStat[] }>();
  for (const row of rows) {
    if (!isRecord(row) || !Object.hasOwn(row, '평균') || !Object.hasOwn(row, '최저'))
      throw new Error('가점 통계 열 누락');
    const area = region(row.지역);
    if (!area) continue;
    const key = month(row.연월);
    const stat: RegionScoreStat = {
      area: scalar(row.청약지역) || '구분 없음',
      average: number(row.평균),
      median: number(row.중위수),
      max: number(row.최고),
      min: number(row.최저),
    };
    for (const value of [stat.average, stat.median, stat.max, stat.min])
      if (value != null && value > 84) throw new Error('청약 가점 범위 오류');
    const current = latest.get(area);
    if (!current || current.month < key) latest.set(area, { month: key, rows: [stat] });
    else if (current.month === key) current.rows.push(stat);
  }
  return latest;
}

const PRICE_COLUMNS = {
  upTo60: '60제곱미터 이하',
  from60To85: '60제곱미터 초과 85제곱미터 이하',
  over85: '85제곱미터 초과',
} as const;
/**
 * 단위 표기가 없는 ㎡당 평균 분양가를 전체 값의 중앙값 규모로 원 단위로 맞춥니다.
 * 실제 ㎡당 분양가(수백만~수천만 원)에 맞는 단위가 하나로 정해지지 않으면 거부합니다.
 */
export function priceUnitWon(values: number[]): number {
  const sorted = values.filter((value) => value > 0).sort((a, b) => a - b);
  if (!sorted.length) throw new Error('평균 분양가 값이 없습니다.');
  const median = sorted[Math.floor(sorted.length / 2)];
  if (median >= 1_000_000 && median < 100_000_000) return 1;
  if (median >= 1_500 && median < 100_000) return 1_000;
  if (median >= 100 && median < 1_500) return 10_000;
  throw new Error('평균 분양가 단위를 판별할 수 없습니다.');
}
export function latestPrices(
  rows: unknown[],
): Map<string, NonNullable<RegionStat['pricePerSquareMeter']>> {
  const parsed: { area: string; period: string; values: (number | null)[] }[] = [];
  for (const row of rows) {
    if (!isRecord(row) || !Object.values(PRICE_COLUMNS).every((c) => Object.hasOwn(row, c)))
      throw new Error('평균 분양가 열 누락');
    const area = region(row.지역);
    if (!area) continue;
    const year = /^\d{4}$/.exec(scalar(row.연도))?.[0];
    const quarter = /([1-4])/.exec(scalar(row.분기))?.[1];
    if (!year || !quarter) throw new Error('평균 분양가 기간 형식 오류');
    parsed.push({
      area,
      period: `${year}-Q${quarter}`,
      values: Object.values(PRICE_COLUMNS).map((column) => number(row[column])),
    });
  }
  const unit = priceUnitWon(
    parsed.flatMap((row) => row.values.filter((v): v is number => v != null)),
  );
  const latest = new Map<string, NonNullable<RegionStat['pricePerSquareMeter']>>();
  for (const row of parsed) {
    const won = row.values.map((value) => (value ? Math.round(value * unit) : null));
    if (won.every((value) => value == null)) continue;
    const current = latest.get(row.area);
    if (current && current.period >= row.period) continue;
    latest.set(row.area, {
      period: row.period,
      upTo60: won[0],
      from60To85: won[1],
      over85: won[2],
    });
  }
  return latest;
}

export function buildRegionStats(
  data: Record<Dataset, unknown[]>,
  checkedAt = new Date().toISOString(),
): RegionStats {
  const applicants = ageTotals(data.applicants);
  const winners = ageTotals(data.winners);
  const months = [...applicants.values()].flatMap((byMonth) => [...byMonth.keys()]).sort();
  const to = months.at(-1);
  if (!to) throw new Error('신청자 통계가 비어 있습니다.');
  const from = shiftMonth(to, -(MONTHS - 1));
  const windowSum = (byMonth: Map<string, number> | undefined) => {
    if (!byMonth) return null;
    let total = 0;
    for (const [key, value] of byMonth) if (key >= from && key <= to) total += value;
    return total;
  };
  const scores = latestScores(data.scores);
  const prices = latestPrices(data.prices);
  const regions: Record<string, RegionStat> = {};
  for (const area of ['전국', ...REGIONS]) {
    const stat: RegionStat = {
      applicants: windowSum(applicants.get(area)),
      winners: windowSum(winners.get(area)),
      scores: scores.get(area) ?? null,
      pricePerSquareMeter: prices.get(area) ?? null,
    };
    if (stat.applicants != null || stat.scores || stat.pricePerSquareMeter) regions[area] = stat;
  }
  if (!Object.keys(regions).length) throw new Error('시도별 통계를 만들 수 없습니다.');
  return { checkedAt, from, to, regions };
}

function statsKey(env: Environment): string {
  const raw = (env.REB_STATS_SERVICE_KEY || env.APPLYHOME_SERVICE_KEY || '').trim();
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

async function fetchDataset(
  namespace: string,
  key: string,
  fetchFn: FetchJSON,
  save: (name: string, payload: unknown) => void,
): Promise<unknown[]> {
  const docs = new URL(DOCS);
  docs.searchParams.set('namespace', `${namespace}/v1`);
  const path = latestDatasetPath(await getJSON(docs, fetchFn), namespace);
  const rows: unknown[] = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const url = new URL(API + path);
    url.searchParams.set('serviceKey', key);
    url.searchParams.set('page', String(page));
    url.searchParams.set('perPage', String(PER_PAGE));
    const payload = await getJSON(url, fetchFn);
    if (!isRecord(payload) || !Array.isArray(payload.data)) throw new Error('통계 응답 배열 누락');
    const total = Number(payload.totalCount);
    if (!Number.isSafeInteger(total) || total < 0) throw new Error('통계 전체 건수 오류');
    assertNoSecrets(payload.data);
    save(`${namespace}-${page}`, payload);
    rows.push(...payload.data);
    if (rows.length > total) throw new Error('통계 전체 건수 초과');
    if (rows.length === total) return rows;
    if (payload.data.length < PER_PAGE) throw new Error('통계 응답 일부 누락');
  }
  throw new Error('통계 페이지 제한');
}

/**
 * 시도별 청약 신청·당첨·가점·평균 분양가 통계를 갱신합니다.
 * 실패하면 기존 통계를 유지하며, 공개 사본 발행 여부에는 영향을 주지 않습니다.
 */
export async function collectRegionStats(
  store: Store,
  {
    env = process.env,
    fetchFn = fetch,
    rawDir = 'data/raw',
  }: { env?: Environment; fetchFn?: FetchJSON; rawDir?: string } = {},
): Promise<{ updated: boolean; message: string }> {
  const key = statsKey(env);
  if (!key) throw new Error('통계 API 인증키가 설정되지 않았습니다.');
  const run = store.beginRun('applyhome', 'api');
  try {
    const data = {} as Record<Dataset, unknown[]>;
    for (const [name, namespace] of Object.entries(REGION_DATASETS) as [Dataset, string][])
      data[name] = await fetchDataset(namespace, key, fetchFn, (file, payload) =>
        saveRaw(rawDir, 'region-stats', run, file, payload),
      );
    const stats = buildRegionStats(data);
    store.saveRegionStats(stats);
    const message = `시도별 청약 통계 갱신 · ${Object.keys(stats.regions).length}개 지역 · 신청·당첨 ${stats.from}~${stats.to} 모집공고 기준`;
    store.finishRun(run, 'success', Object.keys(stats.regions).length, message);
    return { updated: true, message };
  } catch (error) {
    const code = isRecord(error) ? String(error.publicCode ?? '') : '';
    const message =
      '시도별 청약 통계 갱신 실패 · 기존 통계 유지' +
      (code === 'authentication' ? ' · 통계 파일 API 4종의 활용 승인 상태 확인 필요' : '');
    store.finishRun(run, 'failed', 0, message, 0, code || 'invalid_response');
    return { updated: false, message };
  }
}
