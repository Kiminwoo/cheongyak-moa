import type { Notice } from '@cheongyak-moa/contracts';
import { lhPanId } from './myhome.js';

/** 제목 앞의 정정·재게시 표시입니다. "[서울지역본부]"처럼 지역을 가리키는 괄호는 남깁니다. */
const REPOST_PREFIX = /^(?:\s*[[(【]\s*(?:정정|재게시|재공고|변경|연장|수정)[^\])】]{0,6}[\])】])+/;
const compact = (title: string) => title.replace(/[\s·.,_\-[\]()【】]/g, '');

export function isRepost(title: string): boolean {
  return REPOST_PREFIX.test(title);
}
export function repostTitle(title: string): string {
  return compact(title.replace(REPOST_PREFIX, ''));
}
/** 청약홈과 LH가 같은 공공분양 사업을 다르게 부르는 접미어를 뺀 핵심 이름입니다. */
function saleCore(title: string): string {
  return compact(title.replace(REPOST_PREFIX, '')).replace(
    /공공분양주택|공공분양|입주자모집공고|입주자모집|모집공고|지구|주택/g,
    '',
  );
}
/** 정정·재게시가 같은 공고로 묶이는 출처 단위입니다. 청약홈은 회차마다 접수가 달라 제목으로 묶지 않습니다. */
function family(notice: Notice): string | null {
  if (notice.sourceId === 'applyhome') return null;
  if (notice.sourceId === 'local') return `local:${notice.issuerName ?? notice.source}`;
  return notice.sourceId;
}

function rank<T extends Notice & { favorite?: boolean }>(a: T, b: T): number {
  const keys = (n: T) =>
    [
      Number(!!n.favorite),
      Number(n.sourceId === 'applyhome'),
      n.announced ?? '',
      Number(isRepost(n.title)),
      Number(n.provider !== 'myhome'),
      n.deadline ?? '',
      n.id,
    ] as const;
  const left = keys(a),
    right = keys(b);
  for (let i = 0; i < left.length; i++)
    if (left[i] !== right[i]) return left[i] > right[i] ? -1 : 1;
  return 0;
}

/**
 * 화면·공개 사본에서 같은 사업의 공고를 하나만 남깁니다. 저장소의 원본 공고는 지우지 않습니다.
 * - 같은 LH 공고번호(panId): LH 목록과 마이홈이 같은 공고를 각각 반환한 경우
 * - 같은 출처·지역·유형에서 정정·재게시 표시만 다른 제목: 최신 공고를 남깁니다.
 * - 같은 공고일·지역의 청약홈 분양과 LH 분양 핵심 이름이 같은 경우: 청약홈을 남깁니다.
 */
export function dedupeNotices<T extends Notice & { favorite?: boolean }>(notices: T[]): T[] {
  const parent = notices.map((_, index) => index);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const join = (a: number, b: number) => {
    parent[find(a)] = find(b);
  };
  const seen = new Map<string, number>();
  const link = (key: string, index: number) => {
    const first = seen.get(key);
    if (first === undefined) seen.set(key, index);
    else join(index, first);
  };
  const applyhomeSales = new Map<string, number[]>();
  const lhSales = new Map<string, number[]>();
  notices.forEach((notice, index) => {
    const panId = notice.sourceId === 'lh' ? lhPanId(notice.sourceUrl) : null;
    if (panId) link(`pan:${panId}`, index);
    const group = family(notice);
    if (group)
      link(`repost:${group}:${notice.region}:${notice.type}:${repostTitle(notice.title)}`, index);
    if (
      (notice.sourceId === 'applyhome' || notice.sourceId === 'lh') &&
      notice.type === 'sale' &&
      notice.announced &&
      saleCore(notice.title)
    ) {
      // 청약홈끼리·LH끼리는 이 기준으로 묶지 않고, LH 공고를 첫 청약홈 공고 하나에만 잇습니다.
      const key = `${notice.announced}:${notice.region}:${saleCore(notice.title)}`;
      const own = notice.sourceId === 'applyhome' ? applyhomeSales : lhSales;
      own.set(key, [...(own.get(key) ?? []), index]);
    }
  });
  for (const [key, lhIndexes] of lhSales) {
    const target = applyhomeSales.get(key)?.[0];
    if (target !== undefined) for (const index of lhIndexes) join(index, target);
  }
  const groups = new Map<number, T[]>();
  notices.forEach((notice, index) => {
    const root = find(index);
    groups.set(root, [...(groups.get(root) ?? []), notice]);
  });
  const kept = new Set([...groups.values()].map((group) => [...group].sort(rank)[0]));
  return notices.filter((notice) => kept.has(notice));
}
