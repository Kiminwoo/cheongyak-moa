import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  AGENCY_ORGS,
  agencyRecruitment,
  collectAgencyBoards,
  parseAgencyList,
  parseGndcList,
} from '../src/core/agency-boards.js';
import { Store } from '../src/core/store.js';

// 2026-12-07 각 게시판 목록 표 구조를 줄여 옮겼습니다.
const umcaRow = (id: string, title: string, posted: string) => `<tr>
  <td class="re_blind7">1</td>
  <td class="ta_l"><a href="./view.do?mId=001001004000000000&amp;bbsId=BBS_0000000000000004&amp;dataId=${id}" onclick="fn_view('${id}');return false;">
    ${title}</a><img src="/storyCms/bbs/images/icon/iconNew.gif" alt="새글" /></td>
  <td class="re_blind7">541</td><td class="re_blind7"></td>
  <td>
    ${posted}</td>
</tr>`;
const umcaPage = (
  rows: string,
) => `<table class="tbl_bd_list"><caption>임대공고</caption><thead><tr>
<th scope="col">번호</th><th scope="col">제목</th><th scope="col">조회수</th><th scope="col">첨부파일</th><th scope="col">작성일자</th>
</tr></thead><tbody>${rows}</tbody></table>`;
const umcaRental = umcaPage(
  umcaRow('4646', '2026년 하반기 율동위드유 주거약자 예비입주자 2차 모집 관련 공지', '2026-12-07') +
    umcaRow('4645', '유홈 성안 주거약자 세대 (예비)입주자 모집 재공고', '2026-12-04') +
    umcaRow('4643', '2026년 하반기 율동위드유 26A 예비입주자 추첨 결과 공고', '2026-12-03') +
    umcaRow('4633', '2026년 하반기 율동위드유아파트 주거약자용 예비입주자 모집공고', '2026-11-13') +
    umcaRow('4538', '유홈 청년희망주택 입주자 모집 공고', '2026-08-01'),
);
const umcaSale = umcaPage(umcaRow('900', '다운2지구 단독주택용지 분양공고', '2026-12-01'));
const cbdcPage = `<table class="board-list-table"><thead><tr>
<th scope="col">번호</th><th scope="col">제목</th><th scope="col">작성자</th><th scope="col">첨부파일</th><th scope="col">작성일</th><th scope="col">조회수</th>
</tr></thead>
<tr><td class="num"><font color="blue">[공지]</font></td><td class="subject"><p class="stitle">
<a href="/zboard/read.do?searchWrd=&pageIndex=1&lmCode=BBSMSTR_000000000028&searchCnd=&searchCate1=&amp;pd_pkid=6799" > 용지공급 적용이율 변경 안내 </a></p></td>
<td class="writer">관리자</td><td class="cnt"></td><td class="date">2025-08-29</td><td class="cnt">550</td></tr>
<tr><td class="num">369</td><td class="subject"><p class="stitle">
<a href="/zboard/read.do?searchWrd=&pageIndex=1&lmCode=BBSMSTR_000000000028&searchCnd=&searchCate1=&amp;pd_pkid=7801" > 2026년 제천 영천동 행복주택 예비입주자 모집공고 </a></p></td>
<td class="writer">관리자</td><td class="cnt"></td><td class="date">2026-11-29</td><td class="cnt">10</td></tr>
</table>`;
const jbdcRow = (pinned: boolean, category: string, id: string, title: string, posted: string) => `
<tr${pinned ? ' class="tr_nts"' : ''}><td><span>${pinned ? '공지' : '345'}</span></td><td>${category}</td>
<td class="tdl"><a href="javascript:setView('${id}');" title="${title} 상세보기">${title}</a> </td>
<td class="dnone">주거복지처</td><td class="dnone">${posted}</td><td class="dnone">14</td></tr>`;
const jbdcPage = `<table class="list-1"><thead><tr>
<th scope="col">번호</th><th scope="col">구분</th><th scope="col">제목</th><th scope="col">등록자</th><th scope="col">등록일</th><th scope="col">조회수</th>
</tr></thead><tbody>
${jbdcRow(true, '분양', '16105', '고창 데시앙 3블록 민간참여형 공공분양 입주자 모집공고', '2026-11-20')}
${jbdcRow(false, '임대', '16140', '2026년 군산금광 행복주택 입주자격완화 예비입주자 수시모집 공고(제2026-81호)', '2026-12-07')}
${jbdcRow(false, '분양', '16105', '고창 데시앙 3블록 민간참여형 공공분양 입주자 모집공고', '2026-11-20')}
${jbdcRow(false, '분양', '16060', '익산 부송4지구 도시개발사업 실수요자 택지 수의계약 공고', '2026-10-21')}
</tbody></table>`;

// 2026-12-10 경남개발공사 getBbsArticleList.do 응답에서 필요한 필드만 옮겼습니다.
const gndcItem = (
  id: string,
  title: string,
  posted: string,
  status: string,
  kind: string,
  area = '진주시',
) => ({
  IPDS_IDX: id,
  CPDS_SUBJECT: title,
  CPDS_WDATE: `${posted} 09:07`,
  COLM1_VAL: '임대',
  COLM2_VAL: status,
  COLM3_VAL: area,
  COLM4_VAL: kind,
  MUST_LVL: 0,
});
const gndcRental = JSON.stringify({
  pageInfo: { currentPageNo: 1 },
  resultList: [
    gndcItem(
      '38F45729A8A44D7A91F428DADAEAFDFD',
      '2026년 청년매입임대주택 입주자모집 공고',
      '2026-11-06',
      '공급중',
      '국민임대주택',
    ),
    gndcItem(
      'F7054C80FACF4D22AD23CAD92547CE03',
      '2026년 진주정촌올리움 국민임대 예비입주자 1차 모집 공고',
      '2026-06-14',
      '공급완료',
      '국민임대주택',
    ),
    // 실제 응답처럼 UUID 글 번호와 'N'(값 없음) 칸이 섞여 있습니다.
    {
      ...gndcItem(
        'ddb1a4e7-d960-4e56-8815-3ba48255d266',
        '민간참여형 청년주택(거북이집 7호) 입주자 모집 공고(4차)',
        '2026-11-20',
        'N',
        'N',
        '함양군',
      ),
    },
    // 공급중으로 남아 있지만 180일이 지난 글은 진행 중으로 보지 않습니다.
    gndcItem(
      '0F1FC340767349CCBAA1556F45DA12FA',
      '2025년 전세임대주택 입주자모집(제2차) 공고',
      '2025-08-10',
      '공급중',
      '국민임대주택',
      '기타',
    ),
  ],
});
const gndcSale = JSON.stringify({
  resultList: [
    {
      ...gndcItem(
        'D26F28B5F38C41529AA7749DF38365A2',
        '부산진해경제자유구역 남문지구 공동주택용지(A7-1) 공급공고',
        '2026-10-06',
        '공급중',
        '택지',
        '창원진해구',
      ),
      COLM1_VAL: '분양',
    },
  ],
});

test('공사 게시판 제목 중 주택 모집 공고만 남긴다', () => {
  for (const title of [
    '유홈 성안 주거약자 세대 (예비)입주자 모집 재공고',
    '2026년 제천 영천동 행복주택 예비입주자 모집공고',
    '익산송학지안리즈 국민임대주택 입주자격완화 예비입주자 추가모집 공고(43형)',
    '문수데시앙2단지 공가세대 일반공급 입주자모집공고',
  ])
    assert.equal(agencyRecruitment(title), true, title);
  for (const title of [
    '2026년 하반기 율동위드유 26A 예비입주자 추첨 결과 공고',
    '[공지] 율동위드유(26A) 공공임대주택 2차 입주자 모집 종료 안내',
    '청주밀레니엄타운 도시개발사업 공동주택 및 관광숙박시설용지 일괄공급공고',
    '익산 부송4지구 도시개발사업 실수요자 택지 공급 공고(재공고)',
  ])
    assert.equal(agencyRecruitment(title), false, title);
});

test('세 게시판 목록 표에서 글 번호·제목·날짜·구분을 읽는다', () => {
  const [umca, cbdc, jbdc] = AGENCY_ORGS;
  assert.deepEqual(parseAgencyList(umcaRental, umca.boards[0])[1], {
    id: '4645',
    title: '유홈 성안 주거약자 세대 (예비)입주자 모집 재공고',
    posted: '2026-12-04',
    category: '',
  });
  assert.deepEqual(
    parseAgencyList(cbdcPage, cbdc.boards[0]).map((row) => row.id),
    ['6799', '7801'],
  );
  const rows = parseAgencyList(jbdcPage, jbdc.boards[0]);
  assert.deepEqual(
    rows.map((row) => [row.id, row.category]),
    [
      ['16105', '분양'],
      ['16140', '임대'],
      ['16060', '분양'],
    ],
    '고정 공지와 같은 글은 한 번만 셉니다',
  );
  assert.throws(() => parseAgencyList('<table><tr><th>제목</th></tr></table>', umca.boards[0]));
});

test('경남개발공사 JSON 목록에서 상태·지역·유형을 읽는다', () => {
  const [row] = parseGndcList(gndcRental);
  assert.deepEqual(row, {
    id: '38F45729A8A44D7A91F428DADAEAFDFD',
    title: '2026년 청년매입임대주택 입주자모집 공고',
    posted: '2026-11-06',
    category: '임대',
    status: '공급중',
    area: '진주시',
    kind: '국민임대주택',
  });
  assert.throws(() => parseGndcList('<html></html>'));
  assert.throws(() => parseGndcList('{"list":[]}'));
});

test('robots 확인 후 최근 모집 공고만 저장하고 오래된 글은 진행 목록에서 내린다', async (t) => {
  const store = new Store(':memory:', { seed: false });
  const rawDir = mkdtempSync(join(tmpdir(), 'moa-agency-'));
  t.after(() => {
    store.close();
    rmSync(rawDir, { recursive: true, force: true });
  });
  const calls: string[] = [];
  const pages = (rental: string) => async (url: URL, options?: RequestInit) => {
    calls.push(url.hostname + url.pathname);
    if (url.hostname === 'www.gndc.co.kr') {
      if (url.pathname === '/robots.txt') return new Response('not found', { status: 404 });
      // 실제 서버처럼 JSON을 받을 수 없는 Accept에는 406을 돌려줍니다.
      if (!/json|\*\/\*/.test(new Headers(options?.headers).get('Accept') ?? ''))
        return new Response('Not Acceptable', { status: 406 });
      return new Response(
        /notice_06/.test(url.searchParams.get('ATTR01') ?? '') ? gndcRental : gndcSale,
      );
    }
    if (url.pathname === '/robots.txt') return new Response('User-agent: *\nAllow: /\n');
    if (url.hostname === 'www.umca.co.kr')
      return new Response(url.searchParams.get('mId')?.startsWith('001001004') ? rental : umcaSale);
    return new Response(url.hostname === 'www.cbdc.co.kr' ? cbdcPage : jbdcPage);
  };
  const results = await collectAgencyBoards(store, {
    fetchFn: pages(umcaRental),
    rawDir,
    today: '2026-12-07',
  });
  assert.deepEqual(
    results.map((result) => [result.status, result.count]),
    [
      ['success', 2],
      ['success', 1],
      ['success', 2],
      ['success', 2],
    ],
  );
  assert.equal(calls.filter((call) => call.endsWith('/robots.txt')).length, 4);
  assert.ok(calls.includes('www.umca.co.kr/umca/bbs/list.do'), '이동 없는 게시판 주소를 씁니다');
  const umca = store.get('umca:4645');
  assert.equal(umca?.region, '울산');
  assert.equal(umca?.type, 'rental');
  assert.equal(umca?.provider, 'agency-board');
  assert.match(umca?.sourceUrl ?? '', /\/umca\/bbs\/view\.do\?.*dataId=4645$/);
  assert.equal(store.get('umca:4538'), undefined, '게시 후 45일이 지난 글은 저장하지 않습니다');
  assert.equal(store.get('umca:900'), undefined, '용지 분양공고는 뺍니다');
  assert.equal(store.get('cbdc:7801')?.region, '충북');
  assert.equal(store.get('cbdc:7801')?.type, 'rental', '분양공고 게시판의 행복주택은 임대입니다');
  assert.equal(store.get('jbdc:16105')?.type, 'sale');
  assert.equal(store.get('jbdc:16140')?.type, 'rental');
  const gndc = store.get('gndc:38F45729A8A44D7A91F428DADAEAFDFD');
  assert.equal(gndc?.region, '경남');
  assert.equal(gndc?.city, '진주시');
  assert.equal(gndc?.sourceStatus, '공급중');
  assert.match(gndc?.subtype ?? '', /^국민임대주택/);
  assert.equal(
    store.get('gndc:F7054C80FACF4D22AD23CAD92547CE03'),
    undefined,
    '공급완료 글은 저장하지 않습니다',
  );
  assert.equal(store.get('gndc:D26F28B5F38C41529AA7749DF38365A2'), undefined, '택지는 뺍니다');
  assert.equal(
    store.get('gndc:ddb1a4e7-d960-4e56-8815-3ba48255d266')?.sourceStatus,
    null,
    '상태가 없으면 게시 후 45일 기간으로 판단합니다',
  );
  assert.equal(store.get('gndc:0F1FC340767349CCBAA1556F45DA12FA'), undefined);

  // 다음 날 목록에서 빠진 글은 진행 목록에서 내립니다.
  await collectAgencyBoards(store, {
    fetchFn: pages(
      umcaPage(umcaRow('4645', '유홈 성안 주거약자 세대 (예비)입주자 모집 재공고', '2026-12-04')),
    ),
    rawDir,
    today: '2026-12-08',
  });
  assert.equal(store.get('umca:4633')?.withdrawnFromProvider, true);
  assert.notEqual(store.get('umca:4645')?.withdrawnFromProvider, true);

  const blocked = async (url: URL) =>
    new Response(url.pathname === '/robots.txt' ? 'User-agent: *\nDisallow: /\n' : umcaRental);
  const [failed] = await collectAgencyBoards(store, {
    fetchFn: blocked,
    rawDir,
    today: '2026-12-08',
  });
  assert.equal(failed.status, 'failed');
  assert.equal(failed.code, 'robots_blocked');
  assert.ok(store.get('umca:4645'), '실패하면 기존 공고를 유지합니다');
});
