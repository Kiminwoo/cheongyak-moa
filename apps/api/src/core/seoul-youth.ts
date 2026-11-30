import { isRecord } from '@cheongyak-moa/contracts';
import type { CollectionResult, FetchJSON, Notice } from '@cheongyak-moa/contracts';
import { dateOnly, isActiveNotice, koreaToday } from '@cheongyak-moa/domain';
import type { Store } from './store.js';
import { getJSON } from './collectors.js';
import { inspectNotice } from './data-quality.js';
import { saveRaw } from './ingestion.js';
import { SEOUL_YOUTH_COVERAGE } from './coverage.js';

// 서울시 청년안심주택(구 역세권 청년주택) 모집공고 목록. 공공(SH)·민간 공급을 모두 싣고 인증키가 없습니다.
// shortcut: 공개 화면이 쓰는 비공식 JSON이라 명세 없이 바뀔 수 있습니다. 서울시가 공식 API를 내면 교체합니다.
const LIST_URL = 'https://soco.seoul.go.kr/youth/pgm/home/yohome/bbsListJson.json';
const VIEW_URL = 'https://soco.seoul.go.kr/youth/bbs/BMSR00015/view.do';
// 서버가 페이지 크기를 10건으로 고정합니다. 10쪽(약 3개월)이면 접수가 끝나지 않은 공고를 모두 덮습니다.
const PAGE_SIZE = 10;
const PAGES = 10;
const KEPT_FIELDS = ['boardId', 'nttSj', 'optn1', 'optn2', 'optn3', 'optn4', 'optn5', 'content'];

const plain = (html: string) =>
  html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&#39;|&lsquo;|&rsquo;/g, '‘')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();

/** "■청약신청 : ‘26. 11. 30. (월) 00:00 ~ 12. 01. (화) 23:00" → 첫 날짜와 마지막 날짜. 시간만 있는 끝은 같은 날입니다. */
export function seoulYouthSchedule(content: string): [string, string] | null {
  const segment = plain(content).match(
    /(?:청약\s*신청|(?:접수|신청)\s*(?:기간|일정))\s*[:：]\s*([^■[]{0,120})/,
  )?.[1];
  if (!segment) return null;
  const tokens = [
    ...segment.matchAll(
      /(?:[‘'’]\s*)?(\d{4}|\d{2})\s*\.\s*(\d{1,2})\s*\.\s*(\d{1,2})|(\d{1,2})\s*\.\s*(\d{1,2})\s*\./g,
    ),
  ];
  const first = tokens[0];
  if (!first?.[1]) return null;
  const year = Number(first[1].length === 2 ? '20' + first[1] : first[1]);
  const iso = (y: number, m: string, d: string) =>
    dateOnly(`${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`);
  const start = iso(year, first[2], first[3]);
  const last = tokens.at(-1)!;
  const [m, d] = last[1] ? [last[2], last[3]] : [last[4], last[5]];
  let end = iso(year, m, d);
  if (start && end && end < start) end = iso(year + 1, m, d);
  return start && end && end >= start ? [start, end] : null;
}

const text = (value: unknown) =>
  typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';

export function normalizeSeoulYouth(row: Record<string, unknown>): Notice {
  const id = text(row.boardId);
  const title = text(row.nttSj);
  const posted = dateOnly(text(row.optn1));
  if (!/^\d{1,10}$/.test(id) || !title || !posted)
    throw new Error('청년안심주택 공고 식별정보 형식 오류');
  const content = typeof row.content === 'string' ? row.content : '';
  const range = seoulYouthSchedule(content);
  const address =
    plain(content)
      .match(/주택\s*위치\s*[:：]\s*([^■[(]{1,100})/)?.[1]
      ?.trim() ?? '';
  const city = address.match(/서울(?:특별)?시\s+(\S+구)/)?.[1] ?? '';
  const isPublic = text(row.optn2) === '1';
  const sourceUrl = `${VIEW_URL}?${new URLSearchParams({ optn1: posted, boardId: id, menuNo: '400008' })}`;
  const notice: Notice = {
    id: `seoul-youth:${id}`,
    externalId: id,
    sourceId: 'local',
    source: '서울 청년안심주택',
    issuerName: text(row.optn3) || '서울특별시',
    provider: 'seoul-youth',
    title,
    region: '서울',
    city,
    address: address || '서울특별시 · 주택 위치 원문 확인',
    type: 'rental',
    subtype: `청년안심주택 · ${isPublic ? '공공임대' : '민간임대'}`,
    isDemo: false,
    rulesComplete: false,
    rules: [],
    priceWon: null,
    depositWon: null,
    monthlyWon: null,
    area: null,
    areaBasis: null,
    priceBasis: '청년안심주택 목록에는 임대료가 없습니다 · 첨부 공고문 확인',
    description:
      '서울시 청년안심주택 모집공고입니다. 임대보증금·월임대료·주택형·신청 자격은 첨부 공고문을 확인해 주세요.',
    announced: posted,
    publicationDate: posted,
    starts: range?.[0] ?? null,
    deadline: range?.[1] ?? null,
    winnerDate: null,
    units: null,
    sourceUrl,
    cancelled: /취소|철회/.test(title),
    schedules: range ? [{ label: '청약신청', start: range[0], end: range[1] }] : [],
    provenance: { method: 'web', reviewStatus: 'unverified' },
  };
  return { ...notice, quality: inspectNotice(notice) };
}

export async function collectSeoulYouth(
  store: Store,
  {
    fetchFn = fetch,
    rawDir = 'data/raw',
    today = koreaToday(),
    onlyFailed = false,
  }: { fetchFn?: FetchJSON; rawDir?: string; today?: string; onlyFailed?: boolean } = {},
): Promise<CollectionResult[]> {
  const { sourceId: source, unit } = SEOUL_YOUTH_COVERAGE;
  const previous = store.coverage().find((e) => e.sourceId === source && e.unit === unit);
  if (onlyFailed && previous?.status !== 'failed') return [];
  store.beginUnit(SEOUL_YOUTH_COVERAGE);
  const run = store.beginRun(source, 'web');
  let fetched = 0;
  try {
    const notices: Notice[] = [];
    const seen = new Set<string>();
    for (let page = 1; page <= PAGES; page++) {
      const url = new URL(LIST_URL);
      url.search = new URLSearchParams({ bbsId: 'BMSR00015', pageIndex: String(page) }).toString();
      const payload = await getJSON(url, fetchFn);
      if (
        !isRecord(payload) ||
        !isRecord(payload.pagingInfo) ||
        !Array.isArray(payload.resultList) ||
        !payload.resultList.every(isRecord) ||
        payload.resultList.length > PAGE_SIZE
      )
        throw new Error('청년안심주택 목록 형식 오류');
      // 게시판 행에는 password·작성자 ID 같은 항목이 있어 쓰는 항목만 원본으로 보관합니다.
      const rows = payload.resultList.map((row) =>
        Object.fromEntries(KEPT_FIELDS.map((field) => [field, row[field]])),
      );
      saveRaw(rawDir, 'seoul-youth', run, String(page), rows);
      for (const notice of rows.map(normalizeSeoulYouth)) {
        if (seen.has(notice.id)) continue; // 페이지 사이 새 글로 밀린 중복
        seen.add(notice.id);
        notices.push(notice);
      }
      fetched += rows.length;
      if (rows.length < PAGE_SIZE) break;
    }
    const listed = new Set(notices.map((notice) => notice.id));
    const active = notices.filter((notice) => isActiveNotice(notice, today));
    let changes = 0;
    const message = `서울 청년안심주택 · 진행 중 ${active.length}건 · 최근 ${fetched}건 조회 · 임대료는 첨부 공고문 확인`;
    store.transaction(() => {
      const existing = new Map(store.all().map((notice) => [notice.id, notice]));
      for (const notice of notices)
        if (active.includes(notice) || existing.has(notice.id))
          changes += Number(store.writeNotice(notice));
      // 최근 목록에서 빠진 공고는 오래돼 마감된 것으로 보고 노출만 중단합니다.
      for (const prior of existing.values())
        if (
          prior.provider === 'seoul-youth' &&
          !prior.withdrawnFromProvider &&
          !listed.has(prior.id)
        ) {
          const { favorite, version, updatedAt, lastSeenAt, ...body } = prior;
          changes += Number(store.writeNotice({ ...body, withdrawnFromProvider: true }));
        }
      store.finishUnit(source, unit, 'success', fetched, active.length);
      store.finishRun(run, 'success', active.length, message);
    });
    return [{ source, status: 'success', count: active.length, changes, message }];
  } catch (error) {
    const code =
      isRecord(error) && typeof error.publicCode === 'string'
        ? error.publicCode
        : 'invalid_response';
    const message = `서울 청년안심주택 수집 실패(${code}) · 기존 자료 유지`;
    store.finishUnit(source, unit, 'failed', fetched, 0, code);
    store.finishRun(run, 'failed', 0, message, 0, code);
    return [{ source, status: 'failed', count: 0, code, message }];
  }
}
