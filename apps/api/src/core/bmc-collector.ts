import { Window } from 'happy-dom';
import { isRecord } from '@cheongyak-moa/contracts';
import type { CollectionResult, Notice } from '@cheongyak-moa/contracts';
import { dateOnly, isActiveNotice, koreaToday, regionName } from '@cheongyak-moa/domain';
import type { Store } from './store.js';
import { inspectNotice } from './data-quality.js';
import { BMC_COVERAGE } from './coverage.js';
import { BOARD_AGENT, boardError, robotsAllows } from './board-http.js';
import type { BoardFetch } from './board-http.js';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// 부산도시공사 BMC청약센터의 청약공고(임대주택) 목록입니다. robots.txt가 전체 경로를 허용합니다(2026-12 확인).
// 상세 화면은 폼 POST로만 열려 원문 링크는 목록 화면으로 둡니다. 마이홈에 같은 공고가 있으면 화면에서 하나로 묶입니다.
export const BMC_LIST_URL = 'https://apply.bmc.busan.kr/smw/smw113020/selectPbancRentHouseList.do';
const BMC_ROBOTS_URL = 'https://apply.bmc.busan.kr/robots.txt';
const ACTIVE_STATES = /공고중|접수중|모집중/;
const clean = (value: string | null | undefined) => (value ?? '').replace(/\s+/g, ' ').trim();

export interface BmcRow {
  id: string;
  kind: string;
  category: string;
  title: string;
  area: string;
  posted: string;
  deadline: string | null;
  state: string;
}

/** 목록 표(번호·유형·공고명·지역·게시일·마감일·상태)의 행을 읽습니다. 모바일용 두 번째 표는 쓰지 않습니다. */
export function parseBmcList(html: string): BmcRow[] {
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
    const table = [...window.document.querySelectorAll('table')].find((item) => {
      const headers = [...item.querySelectorAll('thead th')].map((th) => clean(th.textContent));
      return ['공고명', '지역', '게시일', '마감일', '상태'].every((name) => headers.includes(name));
    });
    if (!table) throw boardError('parser_changed', 'BMC 청약공고 목록 구조를 확인하지 못했습니다.');
    const headers = [...table.querySelectorAll('thead th')].map((th) => clean(th.textContent));
    const column = (name: string) => headers.indexOf(name);
    const rows: BmcRow[] = [];
    for (const row of table.querySelectorAll('tbody tr')) {
      const cells = [...row.querySelectorAll('td')];
      const anchor = row.querySelector('a[data-pbancno]');
      if (!anchor) {
        if (/없/.test(clean(row.textContent))) continue;
        throw boardError('parser_changed', 'BMC 공고 행의 식별자를 찾지 못했습니다.');
      }
      const id = clean(anchor.getAttribute('data-pbancno'));
      const kind = clean(anchor.getAttribute('data-pbanckndcd'));
      const cell = (name: string) => clean(cells[column(name)]?.textContent);
      const posted = dateOnly(cell('게시일'));
      const rawDeadline = cell('마감일');
      const deadline = rawDeadline ? dateOnly(rawDeadline) : null;
      if (
        !/^\d{1,10}$/.test(id) ||
        !/^\d{0,4}$/.test(kind) ||
        !posted ||
        (rawDeadline && !deadline)
      )
        throw boardError('parser_changed', 'BMC 공고 번호 또는 날짜 형식이 예상과 다릅니다.');
      rows.push({
        id,
        kind,
        category: clean(anchor.getAttribute('data-biztynm')) || cell('유형'),
        title: clean(anchor.textContent),
        area: cell('지역'),
        posted,
        deadline,
        state: cell('상태'),
      });
    }
    return rows;
  } finally {
    void window.happyDOM.close();
  }
}

export function normalizeBmc(row: BmcRow): Notice {
  const region = regionName(row.area, row.title);
  const notice: Notice = {
    id: `bmc:${row.id}`,
    externalId: row.id,
    sourceId: 'local',
    source: '부산도시공사',
    issuerName: '부산도시공사',
    provider: 'bmc-apply',
    title: row.title,
    region: region === '미확인' ? '부산' : region,
    city: '',
    address: row.area || '부산광역시',
    type: 'rental',
    subtype: `${row.category || '임대'} · BMC청약센터`,
    isDemo: false,
    rulesComplete: false,
    rules: [],
    priceWon: null,
    depositWon: null,
    monthlyWon: null,
    area: null,
    areaBasis: null,
    priceBasis: 'BMC청약센터 목록에는 임대 금액이 없습니다 · 공고문 확인',
    description:
      '부산도시공사 BMC청약센터 청약공고입니다. 게시일과 마감일만 목록에서 확인했습니다. 접수 시작일·금액·자격은 공고문을 확인해 주세요.',
    announced: row.posted,
    publicationDate: row.posted,
    starts: null,
    deadline: row.deadline,
    schedules: row.deadline
      ? [{ label: 'BMC청약센터 마감일', start: null, end: row.deadline }]
      : [],
    winnerDate: null,
    units: null,
    sourceUrl: BMC_LIST_URL,
    sourceStatus: row.state || null,
    cancelled: /취소|철회/.test(row.state + row.title),
    provenance: { method: 'web', reviewStatus: 'unverified' },
  };
  return { ...notice, quality: inspectNotice(notice) };
}

export async function collectBmc(
  store: Store,
  {
    fetchFn = fetch,
    rawDir = 'data/raw',
    today = koreaToday(),
    onlyFailed = false,
  }: { fetchFn?: BoardFetch; rawDir?: string; today?: string; onlyFailed?: boolean } = {},
): Promise<CollectionResult[]> {
  const { sourceId: source, unit } = BMC_COVERAGE;
  const previous = store.coverage().find((e) => e.sourceId === source && e.unit === unit);
  if (onlyFailed && previous?.status !== 'failed') return [];
  store.beginUnit(BMC_COVERAGE);
  const run = store.beginRun(source, 'web');
  const get = async (url: string) => {
    const response = await fetchFn(new URL(url), {
      headers: { 'User-Agent': BOARD_AGENT, Accept: 'text/html,text/plain' },
      redirect: 'error',
      signal: AbortSignal.timeout(20000),
    });
    if (!response.ok) throw boardError('http_error', `BMC 응답 HTTP ${response.status}`);
    return response.text();
  };
  let fetched = 0;
  try {
    if (!robotsAllows(await get(BMC_ROBOTS_URL), new URL(BMC_LIST_URL).pathname))
      throw boardError('robots_blocked', 'BMC 접근 정책이 목록 수집을 허용하지 않습니다.');
    const html = await get(BMC_LIST_URL);
    const folder = join(rawDir, 'bmc', String(run));
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, 'list.html'), html);
    const notices = parseBmcList(html).map(normalizeBmc);
    fetched = notices.length;
    const listed = new Set(notices.map((notice) => notice.id));
    const active = notices.filter(
      (notice) =>
        !notice.cancelled &&
        (ACTIVE_STATES.test(notice.sourceStatus ?? '') || isActiveNotice(notice, today)),
    );
    // 목록 1쪽(최근 10건)이 모두 진행 중이면 다음 쪽에 진행 중 공고가 더 있을 수 있습니다.
    const limited = notices.length >= 10 && active.length === notices.length;
    let changes = 0;
    const message = `부산도시공사 BMC청약센터 · 진행 중 ${active.length}건 · 최근 ${fetched}건 조회${limited ? ' · 1쪽 한정' : ''} · 금액은 공고문 확인`;
    store.transaction(() => {
      const existing = new Map(store.all().map((notice) => [notice.id, notice]));
      for (const notice of notices)
        if (active.includes(notice) || existing.has(notice.id))
          changes += Number(store.writeNotice(notice));
      for (const prior of existing.values())
        if (
          prior.provider === 'bmc-apply' &&
          !prior.withdrawnFromProvider &&
          !listed.has(prior.id)
        ) {
          const { favorite, version, updatedAt, lastSeenAt, ...body } = prior;
          changes += Number(store.writeNotice({ ...body, withdrawnFromProvider: true }));
        }
      store.finishUnit(
        source,
        unit,
        'success',
        fetched,
        active.length,
        limited ? 'page_limit' : null,
      );
      store.finishRun(run, 'success', active.length, message);
    });
    return [{ source, status: 'success', count: active.length, changes, message }];
  } catch (error) {
    const code =
      isRecord(error) && typeof error.publicCode === 'string' ? error.publicCode : 'timeout';
    const message = `부산도시공사 BMC청약센터 수집 실패(${code}) · 기존 자료 유지`;
    store.finishUnit(source, unit, 'failed', fetched, 0, code);
    store.finishRun(run, 'failed', 0, message, 0, code);
    return [{ source, status: 'failed', count: 0, code, message }];
  }
}
