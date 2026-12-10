import { Window } from 'happy-dom';
import { isRecord } from '@cheongyak-moa/contracts';
import type { CollectionResult, HousingType, Notice } from '@cheongyak-moa/contracts';
import { dateOnly, koreaToday } from '@cheongyak-moa/domain';
import type { Store } from './store.js';
import { inspectNotice } from './data-quality.js';
import type { UnitSpec } from './coverage.js';
import { BOARD_AGENT, boardError, robotsAllows } from './board-http.js';
import type { BoardFetch } from './board-http.js';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// 마이홈 공급기관 집계(2026-12-07)에 나오지 않는 지방 공사의 공식 게시판입니다.
// 울산·충북·전북은 robots.txt가 일반 수집기에 게시판 경로를 허용하고(2026-12-07 확인),
// 경남은 robots.txt가 없습니다(2026-12-10 확인). 목록과 상세 본문 모두 접수 일정이 없어
// (첨부 공고문 참고) 목록 1쪽만 읽습니다. 기관이 공급 상태(경남 '공급중')를 표시하면 그 값으로,
// 아니면 게시 후 45일 동안만 진행 중으로 보고, 이후에는 진행 목록에서 내립니다.
interface AgencyBoard {
  /** 구분 열(분양/임대)이 없을 때 쓰는 유형입니다. */
  type: HousingType;
  label: string;
  listUrl: string;
  /** 목록 링크(href)에서 글 번호를 꺼냅니다. */
  idFrom: (href: string) => string | null;
  /** 글 하나를 GET으로 열 수 있는 주소입니다. 폼 POST로만 열리면 목록 주소를 씁니다. */
  detailUrl: (id: string) => string;
  /** HTML 표가 아닌 목록(예: JSON)을 읽을 때 씁니다. 없으면 목록 표를 읽습니다. */
  parse?: (body: string) => AgencyRow[];
  /** 목록 요청의 Accept 머리글입니다. 경남 JSON 목록은 text/html만 받으면 406을 돌려줍니다. */
  accept?: string;
}
export interface AgencyOrg {
  key: 'umca' | 'cbdc' | 'jbdc' | 'gndc';
  issuer: string;
  region: string;
  robotsUrl: string;
  coverage: UnitSpec;
  boards: AgencyBoard[];
}

const queryId = (base: string, name: string) => (href: string) => {
  try {
    return new URL(href.replace(/&amp;/g, '&'), base).searchParams.get(name);
  } catch {
    return null;
  }
};
const UMCA_BASE = 'https://www.umca.co.kr/umca';
const umcaBoard = (type: HousingType, label: string, mId: string, bbsId: string) => ({
  type,
  label,
  // contents.do 메뉴 주소는 bbs/list.do로 302 이동하므로(redirect 금지) 게시판 주소를 직접 씁니다.
  listUrl: `${UMCA_BASE}/bbs/list.do?bbsId=${bbsId}&mId=${mId}`,
  idFrom: queryId(`${UMCA_BASE}/bbs/`, 'dataId'),
  detailUrl: (id: string) => `${UMCA_BASE}/bbs/view.do?mId=${mId}&bbsId=${bbsId}&dataId=${id}`,
});
const CBDC_BOARD = 'BBSMSTR_000000000028';
const GNDC_BBS = 'B491A490314446318099F9D828047900';
function gndcBoard(type: HousingType, label: string, notice: string, seqId: string): AgencyBoard {
  const query = new URLSearchParams({
    BBS_ID: GNDC_BBS,
    BBS_TYPE: 'L',
    CURRENT_PAGE: '1',
    ATTR01: `COLM1_CD&${notice}|COLM3_CD`,
    ATTR02: 'COLM3_CD',
    ATTR03: '',
    ATTR04: '',
    SEARCH_CONTITION: 'CPDS_SUBJECT_CONTENT',
    SEARCH_KEYWORD: '',
  });
  return {
    type,
    label,
    listUrl: `https://www.gndc.co.kr/getBbsArticleList.do?${query}`,
    idFrom: () => null,
    // 상세 화면은 스크립트로만 열려 원문 링크는 게시판 목록 화면입니다.
    detailUrl: () => `https://www.gndc.co.kr/boardlist.do?seqId=${seqId}`,
    parse: parseGndcList,
    accept: 'application/json, text/plain, */*',
  };
}
const gndcValue = (value: unknown) =>
  typeof value === 'string' && value.trim() !== 'N' ? value.replace(/\s+/g, ' ').trim() : '';
/** 경남개발공사 게시판 JSON 목록(resultList)을 읽습니다. */
export function parseGndcList(body: string): AgencyRow[] {
  let payload: unknown;
  try {
    payload = JSON.parse(body);
  } catch {
    throw boardError('parser_changed', '경남개발공사 목록 응답이 JSON이 아닙니다.');
  }
  const list = isRecord(payload) ? payload.resultList : undefined;
  if (!Array.isArray(list))
    throw boardError('parser_changed', '경남개발공사 목록 구조를 확인하지 못했습니다.');
  return list.map((item) => {
    const row = isRecord(item) ? item : {};
    const id = gndcValue(row.IPDS_IDX);
    const posted = dateOnly((gndcValue(row.CPDS_WDATE) || gndcValue(row.RGST_DTM)).slice(0, 10));
    // 글 번호는 32자리 16진수 또는 하이픈이 든 UUID입니다(2026-12-10 확인).
    if (!/^[0-9a-f][0-9a-f-]{15,63}$/i.test(id) || !posted)
      throw boardError(
        'parser_changed',
        '경남개발공사 글 번호 또는 작성일 형식이 예상과 다릅니다.',
      );
    return {
      id,
      title: gndcValue(row.CPDS_SUBJECT),
      posted,
      category: gndcValue(row.COLM1_VAL),
      status: gndcValue(row.COLM2_VAL),
      area: gndcValue(row.COLM3_VAL),
      kind: gndcValue(row.COLM4_VAL),
    };
  });
}
const JBDC_LIST = 'https://www.jbdc.co.kr/sale_lease/sale_lease.do';
const coverage = (unit: string, label: string, scope: string): UnitSpec => ({
  sourceId: 'local',
  unit,
  label,
  channel: 'web',
  implemented: true,
  scope: `${scope} · 목록 1쪽의 주택 모집 공고만 · 접수 일정·금액은 첨부 공고문 확인`,
  optionalForSnapshot: true,
});

export const AGENCY_ORGS: AgencyOrg[] = [
  {
    key: 'umca',
    issuer: '울산도시공사',
    region: '울산',
    robotsUrl: 'https://www.umca.co.kr/robots.txt',
    coverage: coverage('umca-board', '울산도시공사 임대·분양공고 게시판', '임대공고·분양공고'),
    boards: [
      umcaBoard('rental', '임대공고', '001001004000000000', 'BBS_0000000000000004'),
      umcaBoard('sale', '분양공고', '001001003000000000', 'BBS_0000000000000003'),
    ],
  },
  {
    key: 'cbdc',
    issuer: '충북개발공사',
    region: '충북',
    robotsUrl: 'https://www.cbdc.co.kr/robots.txt',
    coverage: coverage('cbdc-board', '충북개발공사 분양공고 게시판', '분양공고(용지 공고 제외)'),
    boards: [
      {
        type: 'sale',
        label: '분양공고',
        listUrl: `https://www.cbdc.co.kr/zboard/list.do?lmCode=${CBDC_BOARD}`,
        idFrom: queryId('https://www.cbdc.co.kr/zboard/', 'pd_pkid'),
        detailUrl: (id: string) =>
          `https://www.cbdc.co.kr/zboard/read.do?lmCode=${CBDC_BOARD}&pd_pkid=${id}`,
      },
    ],
  },
  {
    key: 'jbdc',
    issuer: '전북개발공사',
    region: '전북',
    robotsUrl: 'https://www.jbdc.co.kr/robots.txt',
    coverage: coverage('jbdc-board', '전북개발공사 분양임대소식 게시판', '분양임대소식'),
    boards: [
      {
        type: 'rental',
        label: '분양임대소식',
        listUrl: JBDC_LIST,
        idFrom: (href: string) => /setView\('(\d+)'\)/.exec(href)?.[1] ?? null,
        detailUrl: () => JBDC_LIST,
      },
    ],
  },
  {
    key: 'gndc',
    issuer: '경남개발공사',
    region: '경남',
    // robots.txt가 없습니다(404, 2026-12-10 확인). 목록은 화면이 부르는 공개 JSON 목록 주소를 씁니다.
    robotsUrl: 'https://www.gndc.co.kr/robots.txt',
    coverage: coverage(
      'gndc-board',
      '경남개발공사 임대·분양공고 게시판',
      '임대공고·분양공고(용지 제외) · 기관 표시 상태가 공급중인 글',
    ),
    boards: [
      gndcBoard('rental', '임대공고', 'notice_06', '0000006202'),
      gndcBoard('sale', '분양공고', 'notice_01', '0000006190'),
    ],
  },
];
export const AGENCY_BOARD_COVERAGE = AGENCY_ORGS.map((org) => org.coverage);

/** 일정이 없는 게시판 공고를 진행 중으로 보는 기간(게시일 기준)입니다. */
export const AGENCY_ACTIVE_DAYS = 45;
/** 기관 상태가 '공급중'으로 남아 있어도 이 기간이 지난 글은 진행 중으로 보지 않습니다(상태 갱신 누락 대비). */
export const AGENCY_STATUS_DAYS = 180;
const clean = (value: string | null | undefined) => (value ?? '').replace(/\s+/g, ' ').trim();

export interface AgencyRow {
  id: string;
  title: string;
  posted: string;
  /** 구분 열 값(분양·임대)입니다. 없으면 빈 문자열입니다. */
  category: string;
  /** 기관이 표시한 공급 상태(예: 공급중)입니다. 있으면 게시일 기간 대신 이 값으로 진행 여부를 정합니다. */
  status?: string;
  /** 시군구 등 기관이 표시한 지역입니다. */
  area?: string;
  /** 기관이 표시한 주택 유형(예: 국민임대주택)입니다. */
  kind?: string;
}

/** 모집 공고로 보이는 제목만 남깁니다. 결과·종료·용지·상가 공고와 안내문은 뺍니다. */
export function agencyRecruitment(title: string): boolean {
  return (
    /(입주자|입주\s*대상자|임차인|세입자)\s*(추가\s*|수시\s*)?모집|모집\s*(재)?공고|공급\s*공고|분양\s*공고/.test(
      title,
    ) &&
    !/결과|종료|마감|추첨|당첨|발표|공지|안내|용지|택지|토지|필지|산업|상가|점포|사무실|매각|채용|입찰|변경|정정|연기|위원/.test(
      title,
    )
  );
}

const DATE_HEADER = /^(작성|등록)일(자)?$/;
/** 게시판 목록 표(제목·작성일/등록일)에서 글 번호·제목·날짜를 읽습니다. 고정 공지와 겹치는 글은 한 번만 셉니다. */
export function parseAgencyList(html: string, board: Pick<AgencyBoard, 'idFrom'>): AgencyRow[] {
  const window = new Window({
    settings: {
      enableJavaScriptEvaluation: false,
      disableJavaScriptFileLoading: true,
      disableCSSFileLoading: true,
      disableIframePageLoading: true,
      enableImageFileLoading: false,
    },
  });
  try {
    window.document.body.innerHTML = html;
    const tables = [...window.document.querySelectorAll('table')].map((table) => ({
      table,
      headers: [...table.querySelectorAll('thead th')].map((th) => clean(th.textContent)),
    }));
    const found = tables.find(
      ({ headers }) => headers.includes('제목') && headers.some((name) => DATE_HEADER.test(name)),
    );
    if (!found) throw boardError('parser_changed', '게시판 목록 구조를 확인하지 못했습니다.');
    const { table, headers } = found;
    const dateColumn = headers.findIndex((name) => DATE_HEADER.test(name));
    const categoryColumn = headers.indexOf('구분');
    const rows = new Map<string, AgencyRow>();
    for (const row of table.querySelectorAll('tr')) {
      if (row.querySelector('th')) continue;
      const cells = [...row.querySelectorAll('td')];
      if (cells.length <= 1) continue;
      const anchor = [...row.querySelectorAll('a')].find((item) =>
        board.idFrom(item.getAttribute('href') ?? ''),
      );
      if (!anchor) throw boardError('parser_changed', '게시판 글의 식별자를 찾지 못했습니다.');
      const id = board.idFrom(anchor.getAttribute('href') ?? '') ?? '';
      const posted = dateOnly(clean(cells[dateColumn]?.textContent));
      if (!/^\d{1,12}$/.test(id) || !posted)
        throw boardError('parser_changed', '게시판 글 번호 또는 작성일 형식이 예상과 다릅니다.');
      rows.set(id, {
        id,
        title: clean(anchor.textContent),
        posted,
        category: categoryColumn >= 0 ? clean(cells[categoryColumn]?.textContent) : '',
      });
    }
    return [...rows.values()];
  } finally {
    void window.happyDOM.close();
  }
}

export function daysBefore(today: string, days: number): string {
  const date = new Date(`${today}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - days);
  return date.toISOString().slice(0, 10);
}

export function normalizeAgency(org: AgencyOrg, board: AgencyBoard, row: AgencyRow): Notice {
  const type: HousingType = /분양/.test(row.category)
    ? 'sale'
    : /임대/.test(row.category)
      ? 'rental'
      : // 분양공고 게시판에 행복주택 등 임대 모집이 함께 올라옵니다.
        /임대|행복주택|예비입주자|주거약자/.test(row.title)
        ? 'rental'
        : board.type;
  const notice: Notice = {
    id: `${org.key}:${row.id}`,
    externalId: row.id,
    sourceId: 'local',
    source: org.issuer,
    issuerName: org.issuer,
    provider: 'agency-board',
    title: row.title,
    region: org.region,
    city: row.area ?? '',
    address: row.area ?? '',
    type,
    subtype: `${row.kind || row.category || board.label} · ${org.issuer} 게시판`,
    isDemo: false,
    rulesComplete: false,
    rules: [],
    priceWon: null,
    depositWon: null,
    monthlyWon: null,
    area: null,
    areaBasis: null,
    priceBasis: `${org.issuer} 게시판에는 금액이 없습니다 · 첨부 공고문 확인`,
    description: `${org.issuer} 공식 게시판 공고입니다. 게시판에는 접수 일정이 없습니다. 일정·금액·자격은 첨부 공고문을 확인해 주세요.`,
    announced: row.posted,
    publicationDate: row.posted,
    starts: null,
    deadline: null,
    schedules: [],
    winnerDate: null,
    units: null,
    sourceUrl: board.detailUrl(row.id),
    sourceStatus: row.status || null,
    cancelled: /취소|철회/.test(row.title),
    provenance: { method: 'web', reviewStatus: 'unverified' },
  };
  return { ...notice, quality: inspectNotice(notice) };
}

async function collectOrg(
  store: Store,
  org: AgencyOrg,
  { fetchFn, rawDir, today }: { fetchFn: BoardFetch; rawDir: string; today: string },
): Promise<CollectionResult> {
  const { sourceId: source, unit } = org.coverage;
  store.beginUnit(org.coverage);
  const run = store.beginRun(source, 'web');
  const get = async (url: string, accept = 'text/html,text/plain') => {
    const response = await fetchFn(new URL(url), {
      headers: { 'User-Agent': BOARD_AGENT, Accept: accept },
      redirect: 'error',
      signal: AbortSignal.timeout(20000),
    });
    if (!response.ok) throw boardError('http_error', `${org.issuer} 응답 HTTP ${response.status}`);
    return response.text();
  };
  let fetched = 0;
  try {
    // robots.txt가 없으면(404) 제한이 없는 것으로 봅니다.
    const robotsResponse = await fetchFn(new URL(org.robotsUrl), {
      headers: { 'User-Agent': BOARD_AGENT, Accept: 'text/plain' },
      redirect: 'error',
      signal: AbortSignal.timeout(20000),
    });
    if (!robotsResponse.ok && robotsResponse.status !== 404)
      throw boardError('http_error', `${org.issuer} 응답 HTTP ${robotsResponse.status}`);
    const robots = robotsResponse.status === 404 ? '' : await robotsResponse.text();
    for (const board of org.boards)
      if (!robotsAllows(robots, new URL(board.listUrl).pathname))
        throw boardError(
          'robots_blocked',
          `${org.issuer} 접근 정책이 게시판 수집을 허용하지 않습니다.`,
        );
    const folder = join(rawDir, org.key, String(run));
    mkdirSync(folder, { recursive: true });
    const recent = daysBefore(today, AGENCY_ACTIVE_DAYS);
    const listed: Notice[] = [];
    for (const [index, board] of org.boards.entries()) {
      const html = await get(board.listUrl, board.accept);
      writeFileSync(join(folder, `list-${index}.html`), html);
      const rows = board.parse ? board.parse(html) : parseAgencyList(html, board);
      fetched += rows.length;
      for (const row of rows)
        if (agencyRecruitment(row.title) && !/용지|택지/.test(row.kind ?? ''))
          listed.push(normalizeAgency(org, board, row));
    }
    // 기관이 공급 상태를 표시하면 그 값을, 없으면 게시 후 45일 기간을 씁니다.
    const active = listed.filter(
      (notice) =>
        !notice.cancelled &&
        (notice.sourceStatus
          ? /공급중|접수중|모집중/.test(notice.sourceStatus) &&
            (notice.announced ?? '') >= daysBefore(today, AGENCY_STATUS_DAYS)
          : (notice.announced ?? '') >= recent),
    );
    const activeIds = new Set(active.map((notice) => notice.id));
    let changes = 0;
    const message = `${org.issuer} 게시판 · 진행 중 모집 공고 ${active.length}건 · 목록 ${fetched}건 확인 · 일정·금액은 공고문 확인`;
    store.transaction(() => {
      const existing = new Map(store.all().map((notice) => [notice.id, notice]));
      for (const notice of active) changes += Number(store.writeNotice(notice));
      // 목록에서 빠졌거나 게시 후 45일이 지난 글은 진행 목록에서 내립니다.
      for (const prior of existing.values())
        if (
          prior.provider === 'agency-board' &&
          prior.id.startsWith(`${org.key}:`) &&
          !prior.withdrawnFromProvider &&
          !activeIds.has(prior.id)
        ) {
          const { favorite, version, updatedAt, lastSeenAt, ...body } = prior;
          changes += Number(store.writeNotice({ ...body, withdrawnFromProvider: true }));
        }
      store.finishUnit(source, unit, 'success', fetched, active.length, null);
      store.finishRun(run, 'success', active.length, message);
    });
    return { source, status: 'success', count: active.length, changes, message };
  } catch (error) {
    const code =
      isRecord(error) && typeof error.publicCode === 'string' ? error.publicCode : 'timeout';
    const message = `${org.issuer} 게시판 수집 실패(${code}) · 기존 자료 유지`;
    store.finishUnit(source, unit, 'failed', fetched, 0, code);
    store.finishRun(run, 'failed', 0, message, 0, code);
    return { source, status: 'failed', count: 0, code, message };
  }
}

export async function collectAgencyBoards(
  store: Store,
  {
    fetchFn = fetch,
    rawDir = 'data/raw',
    today = koreaToday(),
    onlyFailed = false,
  }: { fetchFn?: BoardFetch; rawDir?: string; today?: string; onlyFailed?: boolean } = {},
): Promise<CollectionResult[]> {
  const results: CollectionResult[] = [];
  for (const org of AGENCY_ORGS) {
    const previous = store
      .coverage()
      .find((e) => e.sourceId === org.coverage.sourceId && e.unit === org.coverage.unit);
    if (onlyFailed && previous?.status !== 'failed') continue;
    results.push(await collectOrg(store, org, { fetchFn, rawDir, today }));
  }
  return results;
}
