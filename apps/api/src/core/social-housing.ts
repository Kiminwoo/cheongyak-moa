import { isRecord } from '@cheongyak-moa/contracts';
import type { CollectionResult, Notice } from '@cheongyak-moa/contracts';
import { koreaToday } from '@cheongyak-moa/domain';
import type { Store } from './store.js';
import { inspectNotice } from './data-quality.js';
import type { UnitSpec } from './coverage.js';
import { saveRaw } from './ingestion.js';
import { BOARD_AGENT, boardError } from './board-http.js';
import type { BoardFetch } from './board-http.js';

// 서울시 사회주택 플랫폼의 '내집 찾기' 목록입니다. 사회주택은 정기 모집공고 대신 운영기관이
// 공실이 날 때마다 수시로 입주자를 받으므로, 공실이 있는 주택을 '수시 모집 중'으로 싣습니다.
// shortcut: 화면이 부르는 비공식 JSON(POST)이라 명세 없이 바뀔 수 있습니다. robots.txt는 403입니다
// (2026-12-10 확인, 같은 누리집의 청년안심주택 목록과 같은 조건).
export const SOCIAL_HOUSING_COVERAGE: UnitSpec = {
  sourceId: 'local',
  unit: 'seoul-social-housing',
  label: '서울 사회주택 공실(수시 모집)',
  channel: 'web',
  implemented: true,
  scope:
    '사회주택 플랫폼 등록 주택 전체 중 공실이 있는 주택 · 접수 일정 없음(수시) · 금액은 최저 보증금·월세',
  optionalForSnapshot: true,
};
const LIST_URL = 'https://soco.seoul.go.kr/soHouse/pgm/home/sohome/soHomeListJson.json';
const VIEW_URL = 'https://soco.seoul.go.kr/soHouse/pgm/home/sohome/list.do?menuNo=300006';
const ROW_COUNT = 30;
const MAX_PAGES = 10;
// 주택 소개 본문(homeDetail)에는 운영기관 연락처가 있어 원본에도 보관하지 않습니다.
const KEPT_FIELDS = [
  'homeCode',
  'homeName',
  'adresGu',
  'adres',
  'houseType',
  'presale',
  'presaleNm',
  'moneyDeposit',
  'moneyDepositLow',
  'moneyRentalLow',
  'roomTotArea',
  'statusCnt',
  'regDate',
] as const;

const text = (value: unknown) =>
  typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
const won = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.round(value) : null;

export function normalizeSocialHousing(row: Record<string, unknown>, today: string): Notice {
  const id = text(row.homeCode);
  const title = text(row.homeName).replace(/^\[사회주택\]\s*/, '');
  if (!/^\d{1,12}$/.test(id) || !title) throw new Error('사회주택 목록 식별정보 형식 오류');
  const vacancies = typeof row.statusCnt === 'number' ? row.statusCnt : 0;
  const jeonse = text(row.presale) === 'B';
  const deposit = won(jeonse ? row.moneyDeposit : row.moneyDepositLow);
  const monthly = jeonse ? null : won(row.moneyRentalLow);
  const registered =
    typeof row.regDate === 'number'
      ? new Date(row.regDate + 9 * 3600_000).toISOString().slice(0, 10)
      : null;
  const area = typeof row.roomTotArea === 'number' && row.roomTotArea > 0 ? row.roomTotArea : null;
  const notice: Notice = {
    id: `social-housing:${id}`,
    externalId: id,
    sourceId: 'local',
    source: '서울 사회주택',
    issuerName: '서울 사회주택 플랫폼',
    provider: 'seoul-social-housing',
    title: `[사회주택 수시모집] ${title}`,
    region: '서울',
    city: text(row.adresGu),
    address: text(row.adres) || `서울 ${text(row.adresGu)}`,
    type: 'rental',
    subtype: `사회주택 · ${text(row.houseType) || '주택형 미확인'} · 공실 ${vacancies}`,
    isDemo: false,
    rulesComplete: false,
    rules: [],
    priceWon: null,
    depositWon: deposit,
    monthlyWon: monthly,
    area,
    areaBasis: area ? '플랫폼 표시 방 면적(최소)' : null,
    priceBasis: jeonse
      ? '사회주택 플랫폼 표시 전세 보증금'
      : '사회주택 플랫폼 표시 최저 보증금·월세 · 방마다 다름',
    description:
      '서울시 사회주택 플랫폼에 공실이 있다고 표시된 주택입니다. 사회주택은 운영기관이 공실마다 수시로 입주자를 받습니다. 신청 방법과 자격은 플랫폼 주택 상세에서 확인해 주세요.',
    announced: registered ?? today,
    publicationDate: registered ?? today,
    starts: null,
    deadline: null,
    schedules: [],
    winnerDate: null,
    units: vacancies,
    sourceUrl: VIEW_URL,
    sourceStatus: vacancies > 0 ? '공실있음' : '공실없음',
    cancelled: false,
    provenance: { method: 'web', reviewStatus: 'unverified' },
  };
  return { ...notice, quality: inspectNotice(notice) };
}

export async function collectSocialHousing(
  store: Store,
  {
    fetchFn = fetch,
    rawDir = 'data/raw',
    today = koreaToday(),
    onlyFailed = false,
  }: { fetchFn?: BoardFetch; rawDir?: string; today?: string; onlyFailed?: boolean } = {},
): Promise<CollectionResult[]> {
  const { sourceId: source, unit } = SOCIAL_HOUSING_COVERAGE;
  const previous = store.coverage().find((e) => e.sourceId === source && e.unit === unit);
  if (onlyFailed && previous?.status !== 'failed') return [];
  store.beginUnit(SOCIAL_HOUSING_COVERAGE);
  const run = store.beginRun(source, 'web');
  let fetched = 0;
  try {
    const rows: Record<string, unknown>[] = [];
    for (let page = 1; page <= MAX_PAGES; page++) {
      const body = new URLSearchParams({ pageNum: String(page), rowCount: String(ROW_COUNT) });
      for (const name of [
        'searchPresale',
        'searchTheme',
        'searchMovinHoman',
        'searchHouseType',
        'searchHouseForm',
        'searchAdresGu',
        'searchDepositForm',
        'searchRentalForm',
        'searchWrd',
        'searchSil',
      ])
        body.set(name, '');
      const response = await fetchFn(new URL(LIST_URL), {
        method: 'POST',
        headers: {
          'User-Agent': BOARD_AGENT,
          Accept: 'application/json, */*',
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        },
        body: body.toString(),
        redirect: 'error',
        signal: AbortSignal.timeout(20000),
      });
      if (!response.ok) throw boardError('http_error', `사회주택 응답 HTTP ${response.status}`);
      let payload: unknown;
      try {
        payload = await response.json();
      } catch {
        throw boardError('parser_changed', '사회주택 목록 응답이 JSON이 아닙니다.');
      }
      if (!isRecord(payload) || !Array.isArray(payload.resultList))
        throw boardError('parser_changed', '사회주택 목록 구조를 확인하지 못했습니다.');
      const pageRows = payload.resultList
        .filter(isRecord)
        .map((row) => Object.fromEntries(KEPT_FIELDS.map((field) => [field, row[field]])));
      saveRaw(rawDir, 'social-housing', run, String(page), pageRows);
      rows.push(...pageRows);
      fetched += pageRows.length;
      const maxpage = typeof payload.maxpage === 'number' ? payload.maxpage : page;
      if (page >= maxpage || pageRows.length < ROW_COUNT) break;
    }
    const notices = rows.map((row) => normalizeSocialHousing(row, today));
    const active = notices.filter((notice) => notice.sourceStatus === '공실있음');
    const activeIds = new Set(active.map((notice) => notice.id));
    let changes = 0;
    const message = `서울 사회주택 · 공실 있는 주택 ${active.length}곳 · 등록 주택 ${fetched}곳 조회 · 수시 모집`;
    store.transaction(() => {
      const existing = new Map(store.all().map((notice) => [notice.id, notice]));
      for (const notice of active) changes += Number(store.writeNotice(notice));
      // 공실이 없어졌거나 목록에서 빠진 주택은 진행 목록에서 내립니다.
      for (const prior of existing.values())
        if (
          prior.provider === 'seoul-social-housing' &&
          !prior.withdrawnFromProvider &&
          !activeIds.has(prior.id)
        ) {
          const { favorite, version, updatedAt, lastSeenAt, ...body } = prior;
          changes += Number(store.writeNotice({ ...body, withdrawnFromProvider: true }));
        }
      store.finishUnit(source, unit, 'success', fetched, active.length, null);
      store.finishRun(run, 'success', active.length, message);
    });
    return [{ source, status: 'success', count: active.length, changes, message }];
  } catch (error) {
    const code =
      isRecord(error) && typeof error.publicCode === 'string' ? error.publicCode : 'timeout';
    const message = `서울 사회주택 수집 실패(${code}) · 기존 자료 유지`;
    store.finishUnit(source, unit, 'failed', fetched, 0, code);
    store.finishRun(run, 'failed', 0, message, 0, code);
    return [{ source, status: 'failed', count: 0, code, message }];
  }
}
