import { Window } from 'happy-dom';
import { dateOnly, regionName } from '@cheongyak-moa/domain';
import type { Notice, HousingType, Schedule } from '@cheongyak-moa/contracts';
import { boardURL, boardError, BOARD_SITES } from './board-http.js';
import type { BoardSource } from './board-http.js';

function documentFrom(html: string) {
  const window = new Window({
    settings: {
      enableJavaScriptEvaluation: false,
      disableJavaScriptFileLoading: true,
      disableCSSFileLoading: true,
      disableIframePageLoading: true,
      enableImageFileLoading: false,
    },
  });
  window.document.body.innerHTML = html;
  return window;
}
const clean = (text: string | null) => (text ?? '').replace(/\s+/g, ' ').trim();

type DateParts = readonly [number, number, number];
/** "2026.11.24", "2026. 11. 24.", "2026년 11월 24일", 연도가 주어지면 "12.07"도 읽습니다. */
function firstDate(text: string, year?: number): DateParts | null {
  const full = text.match(/(\d{4})\s*[.\-년]\s*(\d{1,2})\s*[.\-월]\s*(\d{1,2})/);
  if (full) return [Number(full[1]), Number(full[2]), Number(full[3])];
  const short = year == null ? null : text.match(/^\s*(\d{1,2})\s*[.\-월]\s*(\d{1,2})/);
  return short ? [year!, Number(short[1]), Number(short[2])] : null;
}
const isoDate = ([year, month, day]: DateParts) =>
  dateOnly(`${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`);
/** "시작 ~ 끝" 하나만 읽습니다. 끝 날짜의 연도가 없거나 원문 연도 오기로 시작보다 앞서면 시작 연도 기준으로 맞춥니다. */
export function dateRange(value: string): [string, string] | null {
  // "12.15 ~ 12.16 10:00 ~ 17:00"처럼 시간 구간이 뒤따르면 앞의 날짜 구간만 씁니다.
  const parts = value.split(/[~∼〜]/);
  if (parts.length < 2) return null;
  const from = firstDate(parts[0]);
  const to = from && firstDate(parts[1], from[0]);
  if (!from || !to) return null;
  const start = isoDate(from);
  let end = isoDate(to);
  if (start && end && end < start) {
    end = isoDate([from[0], to[1], to[2]]);
    if (end && end < start) end = isoDate([from[0] + 1, to[1], to[2]]);
  }
  return start && end && end >= start ? [start, end] : null;
}
export function recruitmentTitle(title: string): boolean {
  return (
    /모집|공급공고|분양공고/.test(title) &&
    /주택|아파트|행복|장기전세|국민임대|영구임대|전세임대|청년안심/.test(title) &&
    !/당첨|선정\s*결과|발표|서류.*(?:대상|결과)|매입공고|상가|공장|용지|용역|평가결과|휴무|입주\s*안내|채용|사무지원|희망돌보미/.test(
      title,
    )
  );
}
export interface BoardEntry {
  type: HousingType;
  id: string;
  title: string;
  url: string;
  posted: string;
}
type SHRecruitmentState = 'now' | 'suc';

export function boardListURL(
  source: BoardSource,
  page = 1,
  type: 'rental' | 'sale' = 'rental',
  state: SHRecruitmentState = 'now',
): string {
  const url = new URL(BOARD_SITES[source]);
  if (source === 'sh') {
    url.searchParams.set('multi_itm_seq', type === 'rental' ? '2' : '1');
    url.searchParams.set('recrnotiState', state);
    url.searchParams.set('isRecrnoti', 'Y');
    url.searchParams.set('srchTp', '0');
    url.searchParams.set('page', String(page));
  } else {
    url.searchParams.set('article.offset', String((page - 1) * 10));
    url.searchParams.set('articleLimit', '10');
  }
  return url.href;
}
export function parseBoardList(
  html: string,
  source: BoardSource,
  type: 'rental' | 'sale' = 'rental',
  state?: SHRecruitmentState,
): { entries: BoardEntry[]; rowCount: number } {
  const window = documentFrom(html);
  try {
    const category = window.document
      .querySelector('input[name="multi_itm_seq"]')
      ?.getAttribute('value');
    if (source === 'sh' && category && category !== (type === 'rental' ? '2' : '1'))
      throw boardError('parser_changed', '요청한 주택 분류와 게시판 응답이 다릅니다.');
    if (source === 'sh' && state) {
      const filter = window.document.querySelector('input[name="isRecrnoti"]');
      const selected = window.document.querySelector('input[name="recrnotiState"][checked]');
      if (
        (state === 'suc' || filter || selected) &&
        (filter?.getAttribute('value') !== 'Y' ||
          ((type === 'rental' || selected) && selected?.getAttribute('value') !== state))
      )
        throw boardError('parser_changed', '요청한 모집 상태와 게시판 응답이 다릅니다.');
    }
    const tables = [...window.document.querySelectorAll('table')];
    const table = tables.find((item) => {
      const headers = [...item.querySelectorAll('th')].map((node) => clean(node.textContent));
      return headers.includes('번호') && headers.includes('제목') && headers.includes('등록일');
    });
    if (!table)
      throw boardError(
        'parser_changed',
        '공고 목록 구조를 확인하지 못했습니다. 기존 공고는 유지됩니다.',
      );
    const entries = new Map<string, BoardEntry>();
    let rowCount = 0;
    for (const row of table.querySelectorAll('tbody tr')) {
      const anchor = [...row.querySelectorAll('a')].find((link) =>
        source === 'sh'
          ? /getDetailView\(\s*['"]?\d+/.test(link.getAttribute('onclick') ?? '')
          : /[?&]articleNo=\d+/.test(link.getAttribute('href') ?? ''),
      );
      if (!anchor) continue;
      rowCount++;
      // 당일 게시물의 "NEW" 같은 배지(span.icoNew)는 상세 제목에 없으므로 제목에서 뺍니다.
      for (const badge of anchor.querySelectorAll('[class^="ico"], [class*=" ico"]'))
        badge.remove();
      const title = clean(anchor.textContent);
      if (!recruitmentTitle(title)) continue;
      const id =
        source === 'sh'
          ? /getDetailView\(\s*['"]?(\d+)/.exec(anchor.getAttribute('onclick') ?? '')?.[1]
          : /[?&]articleNo=(\d+)/.exec(anchor.getAttribute('href') ?? '')?.[1];
      if (!id) throw boardError('parser_changed', '공고 식별자를 확인할 수 없습니다.');
      const cells = [...row.querySelectorAll('td')].map((node) => clean(node.textContent));
      const rawDate = cells.find((cell) => /^\d{2,4}[-.]\d{2}[-.]\d{2}$/.test(cell));
      const posted = rawDate
        ? dateOnly(/^\d{2}[-.]/.test(rawDate) ? '20' + rawDate : rawDate)
        : null;
      if (!posted) throw boardError('parser_changed', '게시일을 확인할 수 없습니다.');
      const url =
        source === 'sh'
          ? new URL('view.do', BOARD_SITES.sh)
          : boardURL(anchor.getAttribute('href') ?? '', source);
      url.searchParams.set(source === 'sh' ? 'seq' : 'articleNo', id);
      if (source === 'gh') url.searchParams.set('mode', 'view');
      const item = {
        id,
        title,
        url: boardURL(url.href, source).href,
        posted,
        type:
          source === 'sh'
            ? type
            : /임대|전세|행복|기숙사/.test(title)
              ? ('rental' as const)
              : ('sale' as const),
      };
      const old = entries.get(id);
      if (old && JSON.stringify(old) !== JSON.stringify(item))
        throw boardError('parser_changed', '같은 공고의 목록 내용이 충돌합니다.');
      entries.set(id, item);
    }
    if (
      !rowCount &&
      !/검색(?:된)?\s*(?:내용|결과|데이터).*없|등록된.*없/.test(clean(table.textContent))
    )
      throw boardError('parser_changed', '목록 행을 읽을 수 없습니다.');
    return { entries: [...entries.values()], rowCount };
  } finally {
    void window.happyDOM.close();
  }
}

const BOARD_HOME_REGION: Record<BoardSource, string> = { sh: '서울', gh: '경기' };
function boardRegion(source: BoardSource, address: string, title: string): string {
  const region = regionName(address, title);
  return region === '미확인' ? BOARD_HOME_REGION[source] : region;
}
/** 주소의 시군구, 없으면 제목의 "금천구 ..." 같은 단일 자치구·시를 씁니다. */
function boardCity(address: string, title: string): string {
  const fromAddress = /^\S+\s+([가-힣]+[시군구])(?=\s|$)/.exec(address)?.[1];
  if (fromAddress) return fromAddress;
  const named = [...title.matchAll(/(?:^|\s)([가-힣]{1,4}[구시])(?=\s)/g)].map((m) => m[1]);
  return named.length === 1 && named[0] !== '자치구' ? named[0] : '';
}

export function parseBoardDetail(html: string, source: BoardSource, entry: BoardEntry): Notice {
  const window = documentFrom(html);
  try {
    const table = [...window.document.querySelectorAll('table')].find((item) =>
      [...item.querySelectorAll('th')].some(
        (heading) => clean(heading.textContent) === entry.title,
      ),
    );
    if (!table)
      throw boardError(
        'parser_changed',
        '목록 제목과 일치하는 상세 본문을 확인하지 못했습니다. 대기열·접근 제한 여부를 확인해 주세요.',
      );
    const content = table.querySelector('td.cont');
    if (!content) throw boardError('parser_changed', '상세 공고 본문 구조를 확인하지 못했습니다.');
    if (clean(content.textContent).length < 20) {
      const hasAttachment =
        source === 'sh' &&
        [...table.querySelectorAll('a[href*="htmlConverter.do"]')].some((link) => {
          const url = URL.parse(link.getAttribute('href') ?? '', entry.url);
          return (
            !!url &&
            url.origin === new URL(entry.url).origin &&
            !url.username &&
            !url.password &&
            url.pathname === '/main/com/util/htmlConverter.do' &&
            url.searchParams.get('seq') === entry.id &&
            /^\d+$/.test(url.searchParams.get('file_seq') ?? '')
          );
        });
      if (!hasAttachment)
        throw boardError('parser_changed', '상세 공고 본문 구조를 확인하지 못했습니다.');
    }
    const schedules: Schedule[] = [];
    let address = '';
    for (const row of content.querySelectorAll('tr')) {
      const cells = [...row.children].filter((cell) => ['TH', 'TD'].includes(cell.tagName));
      if (cells.length < 2) continue;
      const label = clean(cells[0].textContent).replace(/\s/g, '');
      const value = cells
        .slice(1)
        .map((cell) => clean(cell.textContent))
        .join(' ');
      if (/^(공급위치|소재지|주택소재지)$/.test(label)) address = value;
      if (!/^(청약|신청|접수|모집)(접수)?(기간|일정)$/.test(label)) continue;
      const range = dateRange(value);
      if (range)
        schedules.push({ label: clean(cells[0].textContent), start: range[0], end: range[1] });
    }
    // SH 상세는 표 없이 "■ 접수기간 : 2026.11.24.(화) ~ 12.07.(월)" 같은 본문 글로 씁니다.
    const body = clean(content.textContent);
    // "인터넷 청약신청 :", "인터넷접수:", "방문접수:"도 접수 일정입니다. "서류접수·서류제출"은 제외합니다.
    if (!schedules.length)
      for (const match of body.matchAll(
        /(?<![가-힣])((?:인터넷|방문|현장|모바일)?\s*(?:청약\s*(?:접수|신청)|신청\s*접수|청약|신청|접수)\s*(?:기간|일정|일시)?)\s*[:：]\s*([^■○□]{0,80})/g,
      )) {
        const range = dateRange(match[2]);
        const label = clean(match[1]);
        if (range)
          schedules.push({
            label: /기간|일정|일시/.test(label) ? '본문 접수기간' : `본문 ${label}`,
            start: range[0],
            end: range[1],
          });
      }
    if (!address)
      address = clean(
        body.match(/(?:공급\s*위치|주택\s*소재지|소재지)\s*[:：]\s*([^■○□]{0,80})/)?.[1] ?? '',
      );
    const labeledDate = (pattern: RegExp) => {
      const found = body.match(pattern)?.[1];
      const parts = found ? firstDate(found) : null;
      return parts ? isoDate(parts) : null;
    };
    const periods = [
      ...new Map(
        schedules.map((schedule) => [JSON.stringify([schedule.start, schedule.end]), schedule]),
      ).values(),
    ];
    const deadline = periods.length
      ? periods
          .map((period) => period.end!)
          .sort()
          .at(-1)!
      : null;
    return {
      id: `${source}:board:${entry.id}`,
      externalId: entry.id,
      sourceId: source,
      source: source.toUpperCase(),
      issuerName: source === 'sh' ? '서울주택도시개발공사' : '경기주택도시공사',
      provider: `${source}-board`,
      title: entry.title,
      // SH는 서울, GH는 경기 공급만 하므로 주소가 없으면 기관 소재 시도로 둡니다.
      region: boardRegion(source, address, entry.title),
      city: boardCity(address, entry.title),
      address: address || '공급 위치 원문 확인',
      type: entry.type,
      subtype: entry.type === 'rental' ? '공공임대 · 게시판' : '주택분양 · 게시판',
      isDemo: false,
      rules: [],
      rulesComplete: false,
      priceWon: null,
      depositWon: null,
      monthlyWon: null,
      area: null,
      areaBasis: null,
      priceBasis: '공식 게시판 첨부 공고문 금액·주택형 대조 필요',
      description:
        '공식 게시판 모집공고입니다. 게시일은 신청 자격 기준일이 아닙니다. 첨부 공고문에만 있는 일정·금액·신청 자격은 원문을 확인해 주세요.',
      announced: labeledDate(/모집\s*공고(?:일)?\s*[:：]\s*([^■○□]{0,30})/),
      publicationDate: entry.posted,
      starts: periods.length === 1 ? periods[0].start : null,
      deadline,
      winnerDate: labeledDate(/(?:당첨자|예비입주자)\s*발표\s*[:：]\s*([^■○]{0,30})/),
      units: null,
      sourceUrl: entry.url,
      cancelled: /취소|철회|종료/.test(entry.title),
      schedules: periods,
      provenance: { method: 'web', reviewStatus: 'unverified' },
    };
  } finally {
    void window.happyDOM.close();
  }
}
