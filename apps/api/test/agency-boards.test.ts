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

test('robots 확인 후 최근 모집 공고만 저장하고 오래된 글은 진행 목록에서 내린다', async (t) => {
  const store = new Store(':memory:', { seed: false });
  const rawDir = mkdtempSync(join(tmpdir(), 'moa-agency-'));
  t.after(() => {
    store.close();
    rmSync(rawDir, { recursive: true, force: true });
  });
  const calls: string[] = [];
  const pages = (rental: string) => async (url: URL) => {
    calls.push(url.hostname + url.pathname);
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
    ],
  );
  assert.equal(calls.filter((call) => call.endsWith('/robots.txt')).length, 3);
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
