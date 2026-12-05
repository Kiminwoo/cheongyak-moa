import test from 'node:test';
import assert from 'node:assert/strict';
import type { Notice } from '@cheongyak-moa/contracts';
import { dedupeNotices, repostTitle } from '../src/core/dedupe.js';

const base: Notice = {
  id: 'x',
  sourceId: 'lh',
  externalId: 'x',
  title: '테스트',
  source: 'LH',
  region: '전북',
  city: '',
  address: '',
  type: 'sale',
  subtype: '공공분양',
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
  starts: null,
  deadline: null,
  announced: null,
  winnerDate: null,
  units: null,
  sourceUrl: null,
  cancelled: false,
};
const lhUrl = (panId: string) =>
  `https://apply.lh.or.kr/lhapply/apply/wt/wrtanc/selectWrtancInfo.do?panId=${panId}&mi=1027`;
const ids = (notices: Notice[]) => dedupeNotices(notices).map((n) => n.id);

test('정정·재게시 표시만 빼고 지역 괄호는 제목에 남긴다', () => {
  assert.equal(
    repostTitle('[정정공고][재게시] 효천 2단지(유주택)'),
    repostTitle('효천 2단지(유주택)'),
  );
  assert.notEqual(
    repostTitle('[서울지역본부] 일반 매입임대'),
    repostTitle('[전남광주통합특별시] 일반 매입임대'),
  );
});

test('LH 목록과 마이홈의 같은 공고번호, 정정공고 사슬을 최신 하나로 줄인다', () => {
  const result = ids([
    {
      ...base,
      id: 'myhome:sale:lh:1',
      provider: 'myhome',
      sourceUrl: lhUrl('A'),
      announced: '2026-03-05',
      title: '익산 추가모집',
    },
    {
      ...base,
      id: 'myhome:sale:lh:2',
      provider: 'myhome',
      sourceUrl: lhUrl('B'),
      announced: '2026-03-05',
      title: '[정정공고]익산 추가모집',
    },
    {
      ...base,
      id: 'lh:C',
      sourceUrl: lhUrl('C'),
      announced: '2026-12-02',
      title: '[정정공고]익산 추가모집',
    },
    {
      ...base,
      id: 'myhome:sale:lh:3',
      provider: 'myhome',
      sourceUrl: lhUrl('C'),
      announced: '2026-12-02',
      title: '[정정공고]익산 추가모집',
    },
    // 지역이 다르거나 괄호 내용이 다른 공고는 별개입니다.
    { ...base, id: 'lh:D', region: '충북', announced: '2026-12-02', title: '익산 추가모집' },
    { ...base, id: 'lh:E', announced: '2026-12-02', title: '옹진 영구임대(공공실버)' },
    { ...base, id: 'lh:F', announced: '2026-12-02', title: '옹진 영구임대(마을정비형)' },
  ]);
  assert.deepEqual(result, ['lh:C', 'lh:D', 'lh:E', 'lh:F']);
});

test('같은 날 같은 지역의 청약홈·LH 공공분양 이중 수집은 청약홈을 남긴다', () => {
  const result = ids([
    {
      ...base,
      id: 'lh:1',
      region: '경기',
      announced: '2026-12-04',
      title: '의정부법조타운 S1블록 공공분양주택 입주자모집공고',
    },
    {
      ...base,
      id: 'lh:3',
      region: '경기',
      announced: '2026-12-04',
      title: '의정부법조타운 S3블록 공공분양주택 입주자모집공고',
    },
    {
      ...base,
      id: 'applyhome:a:1',
      sourceId: 'applyhome',
      source: '청약홈',
      region: '경기',
      announced: '2026-12-04',
      title: '의정부법조타운지구 S1블록 공공분양주택',
    },
    // 청약홈끼리는 회차가 달라 같은 이름이어도 남깁니다.
    {
      ...base,
      id: 'applyhome:a:2',
      sourceId: 'applyhome',
      source: '청약홈',
      region: '경기',
      announced: '2026-12-04',
      title: '의정부법조타운지구 S1블록 공공분양주택',
    },
  ]);
  assert.deepEqual(result, ['lh:3', 'applyhome:a:1', 'applyhome:a:2']);
});
