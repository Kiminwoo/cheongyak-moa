import test from 'node:test';
import assert from 'node:assert/strict';
import { BoardClient, robotsAllows, boardURL, BOARD_SITES } from '../src/core/board-http.js';
import { parseBoardList, parseBoardDetail, recruitmentTitle } from '../src/core/board-parser.js';
import { Store } from '../src/core/store.js';
import { collectBoards } from '../src/core/board-collectors.js';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const entry = {
  id: '100',
  title: '청년안심주택 입주자 모집공고',
  type: 'rental' as const,
  posted: '2026-11-01',
  url: 'https://www.i-sh.co.kr/main/view.do?seq=100',
};
const detail = (body: string) =>
  `<table><tr><th>${entry.title}</th></tr><tr><td class="cont">${body}</td></tr></table>`;

test('첨부 전용 일정은 미확인으로 두고 게시일을 자격 기준일로 사용하지 않는다', () => {
  const notice = parseBoardDetail(
    detail('2026-11-01 게시. 접수 일정과 공급 가격은 첨부 공고문을 확인하세요.'),
    'sh',
    entry,
  );
  assert.equal(notice.starts, null);
  assert.equal(notice.deadline, null);
  assert.equal(notice.announced, null);
  assert.equal(notice.publicationDate, entry.posted);
  assert.equal(notice.priceWon, null);
  assert.equal(notice.provenance.method, 'web');
  const scheduled = parseBoardDetail(
    detail('<table><tr><th>접수기간</th><td>2026-11-09 ~ 2026-11-20</td></tr></table>'),
    'sh',
    entry,
  );
  assert.equal(scheduled.starts, '2026-11-09');
  assert.equal(scheduled.deadline, '2026-11-20');
  const attachment =
    '<tr><td><a href="/main/com/util/htmlConverter.do?seq=100&amp;file_seq=1">미리보기</a></td></tr>';
  const shortDetail = detail('첨부 참고').replace('</table>', attachment + '</table>');
  assert.equal(parseBoardDetail(shortDetail, 'sh', entry).deadline, null);
  assert.throws(() => parseBoardDetail(shortDetail.replace('seq=100', 'seq=200'), 'sh', entry));
  assert.throws(() => parseBoardDetail('<html>대기열 안내</html>', 'sh', entry));
});

test('상세 구조 변경 시 기존 공고를 유지하고 GH 제한을 별도 기록한다', async (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'boards-'));
  const store = new Store(':memory:', { seed: false });
  const old = parseBoardDetail(
    detail('모집 내용과 신청 조건은 첨부 문서를 확인해 주세요.'),
    'sh',
    entry,
  );
  store.upsert(old);
  t.after(() => {
    store.close();
    rmSync(folder, { recursive: true, force: true });
  });
  const list =
    '<table><thead><tr><th>번호</th><th>제목</th><th>등록일</th></tr></thead><tbody><tr><td>1</td><td><a onclick="getDetailView(100)">' +
    entry.title +
    '</a></td><td>2026-11-01</td></tr></tbody></table>';
  const results = await collectBoards(store, {
    rawDir: folder,
    interval: 0,
    env: {},
    today: '2026-11-08',
    fetchFn: async (url) => {
      if (url.pathname === '/robots.txt')
        return new Response(
          url.hostname.includes('gh.or.kr')
            ? 'User-agent: *\nDisallow: /'
            : 'User-agent: *\nDisallow:',
        );
      if (url.pathname.endsWith('view.do'))
        return new Response('<html>접근 제한</html>', { headers: { 'content-type': 'text/html' } });
      return new Response(
        url.searchParams.get('multi_itm_seq') === '1'
          ? list.replace(
              /<tbody>.*<\/tbody>/,
              '<tbody><tr><td>조회 결과가 없습니다</td></tr></tbody>',
            )
          : list,
        { headers: { 'content-type': 'text/html' } },
      );
    },
  });
  assert.equal(results[0].code, 'parser_changed');
  assert.equal(results[1].code, 'robots_denied');
  assert.equal(
    store.coverage().find((unit) => unit.sourceId === 'gh' && unit.unit === 'official-board')
      .errorCode,
    'robots_denied',
  );
  assert.equal(store.get(old.id).version, 1);
  assert.equal(store.get(old.id).withdrawnFromProvider, undefined);
});

test('robots 정책의 사용자 그룹·긴 경로·와일드카드·Allow 동률을 처리한다', () => {
  assert.equal(robotsAllows('User-agent: *\nDisallow: /', '/main/list.do'), false);
  assert.equal(robotsAllows('User-agent: *\nDisallow: /\nAllow: /main/', '/main/list.do'), true);
  assert.equal(robotsAllows('User-agent: *\nDisallow: /*.pdf$', '/a.pdf'), false);
  assert.equal(robotsAllows('User-agent: *\nDisallow: /*.pdf$', '/a.pdf?download=1'), true);
  assert.equal(robotsAllows('User-agent: *\nDisallow: /a\nAllow: /a', '/a'), true);
  assert.equal(
    robotsAllows('User-agent: CheongyakMoa\nDisallow:\nUser-agent: *\nDisallow: /', '/a'),
    true,
  );
  assert.equal(
    robotsAllows(
      'User-agent: CheongyakMoa\nDisallow: /a\nUser-agent: CheongyakMoa\nDisallow: /b',
      '/b',
    ),
    false,
  );
  assert.equal(robotsAllows('User-agent: *\nDisallow: /%61', '/a'), false);
  assert.throws(() => robotsAllows('<html>Forbidden</html>', '/a'));
});

test('자동 접근 제한이면 게시판 본문에 요청하지 않는다', async () => {
  const calls = [];
  const client = new BoardClient(
    'gh',
    async (url) => {
      calls.push(url.href);
      return new Response('User-agent: *\nDisallow: /gh/', {
        headers: { 'content-type': 'text/plain' },
      });
    },
    0,
  );
  await assert.rejects(
    client.html(BOARD_SITES.gh),
    (error) => error.publicCode === 'robots_denied',
  );
  assert.equal(calls.length, 1);
  assert.ok(calls[0].endsWith('/robots.txt'));
});

test('외부·HTTP·인증정보 URL 및 외부 리다이렉트를 거부한다', async () => {
  for (const url of [
    'https://evil.example/a',
    'http://www.i-sh.co.kr/a',
    'https://user:pass@www.i-sh.co.kr/a',
    'https://www.i-sh.co.kr:8443/a',
  ])
    assert.throws(() => boardURL(url, 'sh'));
  const client = new BoardClient(
    'sh',
    async () =>
      new Response(null, { status: 302, headers: { location: 'https://evil.example/robots.txt' } }),
    0,
  );
  await assert.rejects(client.html(BOARD_SITES.sh), (error) => error.publicCode === 'unsafe_url');
});

test('게시판 HTML이 접근 정책 대신 반환되거나 정책 서버가 실패하면 본문을 읽지 않는다', async () => {
  for (const response of [new Response('<html>login</html>'), new Response('', { status: 503 })]) {
    let calls = 0;
    const client = new BoardClient(
      'sh',
      async () => {
        calls++;
        return response;
      },
      0,
    );
    await assert.rejects(client.html(BOARD_SITES.sh));
    assert.equal(calls, 1);
  }
});

test('SH 실제 목록 구조의 식별자·게시일을 읽고 발표·비주택 글을 제외한다', () => {
  const html = `<table><thead><tr><th>번호</th><th>제목</th><th>담당부서</th><th>등록일</th><th>조회수</th></tr></thead><tbody>
  <tr><td>1</td><td><a href="#" onclick="javascript:getDetailView('100');return false;">청년안심주택 입주자 모집공고</a></td><td>공급부</td><td>2026-11-01</td><td>10</td></tr>
  <tr><td>2</td><td><a href="#" onclick="getDetailView('101')">청년안심주택 당첨자 발표</a></td><td>공급부</td><td>2026-11-01</td><td>10</td></tr>
  </tbody></table><script>throw Error('실행되면 안 됨')</script>`;
  const result = parseBoardList(html, 'sh');
  assert.equal(result.rowCount, 2);
  assert.equal(result.entries.length, 1);
  assert.equal(result.entries[0].id, '100');
  assert.equal(new URL(result.entries[0].url).searchParams.get('seq'), '100');
  assert.equal(result.entries[0].posted, '2026-11-01');
  assert.equal(recruitmentTitle('단지 내 상가 임차인 모집공고'), false);
  assert.equal(recruitmentTitle('주택 매입공고'), false);
  assert.throws(() => parseBoardList('<html>로그인 필요</html>', 'sh'));
});

test('SH 보관 수집은 완료 목록을 별도로 조회하고 일정이 없는 완료 공고도 마감 상태로 저장한다', async (t) => {
  const rawDir = mkdtempSync(join(tmpdir(), 'boards-archive-'));
  const store = new Store(':memory:', { seed: false });
  t.after(() => {
    store.close();
    rmSync(rawDir, { recursive: true, force: true });
  });
  const list = (state: string, hasEntry: boolean, rental = true) =>
    `<input name="isRecrnoti" value="Y">
      ${rental ? `<input name="recrnotiState" value="${state}" checked>` : ''}
      <table><thead><tr><th>번호</th><th>제목</th><th>등록일</th></tr></thead>
      <tbody>${
        hasEntry
          ? `<tr><td>1</td><td><a onclick="getDetailView(100)">${entry.title}</a></td><td>2026-11-01</td></tr>`
          : '<tr><td>검색된 결과가 없습니다</td></tr>'
      }</tbody></table>`;
  const calls: string[] = [];
  const [sh] = await collectBoards(store, {
    rawDir,
    env: {},
    interval: 0,
    today: '2026-11-08',
    includeClosed: true,
    fetchFn: async (url) => {
      if (url.pathname === '/robots.txt')
        return new Response(url.hostname.includes('gh.or.kr') ? 'User-agent: *\nDisallow: /' : '');
      const state = url.searchParams.get('recrnotiState') ?? '';
      const category = url.searchParams.get('multi_itm_seq');
      const body = url.pathname.endsWith('/view.do')
        ? detail('모집 내용과 신청 조건은 첨부 문서를 확인해 주세요.')
        : list(state, state === 'suc' && category === '2', category === '2');
      if (state) {
        assert.equal(url.searchParams.get('isRecrnoti'), 'Y');
        calls.push(`${category}:${state}`);
      }
      return new Response(body, { headers: { 'content-type': 'text/html' } });
    },
  });
  assert.deepEqual(calls, ['2:suc', '1:suc', '2:now', '1:now']);
  assert.equal(sh.status, 'success');
  assert.equal(sh.count, 0);
  const notice = store.get('sh:board:100');
  assert.equal(notice.deadline, null);
  assert.equal(notice.sourceStatus, '접수마감');
  assert.throws(() => parseBoardList(list('now', true), 'sh', 'rental', 'suc'));
});

test('SH 본문 글의 접수기간·공고일·발표일을 흔한 날짜 표기에서 읽는다', () => {
  const read = (body: string) => parseBoardDetail(detail(body), 'sh', entry);
  const noYearEnd = read(
    '■ 모집공고일 : 2026.11.20.(금) ■ 접수기간 : 2026.11.24.(화) ~ 12.07.(월) 18시까지 ○ 이메일 접수 ■ 당첨자발표 : 2027.02.19.(금) 예정',
  );
  assert.equal(noYearEnd.starts, '2026-11-24');
  assert.equal(noYearEnd.deadline, '2026-12-07');
  assert.equal(noYearEnd.announced, '2026-11-20');
  assert.equal(noYearEnd.winnerDate, '2027-02-19');
  const spaced = read('○ 신청기간 : 2026. 11. 30.(월) ~ 2026. 12. 04.(금) - 혼잡 예상');
  assert.equal(spaced.starts, '2026-11-30');
  assert.equal(spaced.deadline, '2026-12-04');
  // 원문 연도 오기(끝 날짜가 시작보다 앞선 해)는 시작 연도로 맞춥니다.
  const typo = read('○ 신청기간 : 2026. 11. 30.(월) ~ 2025. 12. 04.(금)');
  assert.equal(typo.deadline, '2026-12-04');
  const yearEnd = read('■ 접수 기간 : 2026.12.28.(월) ~ 1.05.(화)');
  assert.equal(yearEnd.deadline, '2027-01-05');
  const tableNoYear = read(
    '<table><tr><th>접수기간</th><td>2026.11.20(목) ~ 11.25(화)</td></tr></table>',
  );
  assert.equal(tableNoYear.deadline, '2026-11-25');
  assert.equal(read('■ 접수기간 : 첨부된 모집 공고문의 일정을 참조해 주세요').deadline, null);
});

test('SH 본문의 인터넷 청약신청·인터넷접수·공급위치를 읽고 지역을 서울로 둔다', () => {
  const read = (body: string, title = entry.title) =>
    parseBoardDetail(detail(body).replaceAll(entry.title, title), 'sh', { ...entry, title });
  const youth = read(
    '□ 공급일정 ○ 입주자모집공고 : 2026. 11. 30(월) ○ 인터넷 청약신청 : 2026. 12. 14.(월) 10:00 ~ 12. 18.(금) 17:00 ○ 서류제출기간 : 2026. 12. 21.(월) ~ 12. 28.(월) ○ 당첨자 발표 : 2027. 2. 19.(금) 16:00 예정 ○ 공급위치 : 서울특별시 6개 자치구 (강남구, 강동구)',
  );
  assert.equal(youth.starts, '2026-12-14');
  assert.equal(youth.deadline, '2026-12-18');
  assert.equal(youth.announced, '2026-11-30');
  assert.equal(youth.winnerDate, '2027-02-19');
  assert.equal(youth.region, '서울');
  assert.match(youth.address, /^서울특별시 6개 자치구/);
  const medical = read(
    '■ 모집공고일: 2026년 11월 30일 월요일 ■ 접수일 ○ 인터넷접수: 2026. 12. 15.(화) 10:00 ~ 2026. 12. 17.(목) 17:00 ○ 방문접수: 2026. 12. 15.(화) ~ 2026. 12. 16.(수) 10:00 ~ 17:00 (점심시간 12:00 ~ 13:00 제외) ■ 서류심사대상자 발표: 2026. 12. 28.(월) 17:00 이후 - 서류제출 기간: 2027. 1. 4.(월) ~ 2027. 1. 7.(목)',
  );
  assert.equal(medical.starts, null);
  assert.equal(medical.deadline, '2026-12-17');
  assert.deepEqual(
    medical.schedules.map((s) => s.label),
    ['본문 인터넷접수', '본문 방문접수'],
  );
  const deposit = read('■ 인터넷 청약접수 : 2026.12.14.(월) 10시 ~ 2026.12.16.(수) 17시');
  assert.equal(deposit.deadline, '2026-12-16');
  assert.equal(deposit.region, '서울');
  const district = read(
    '■ 접수기간 : 2026.11.24.(화) ~ 12.07.(월)',
    '2026년 하반기 금천구 신혼부부(수요자맞춤형)주택 잔여세대 입주자 모집 공고',
  );
  assert.equal(district.city, '금천구');
});

test('당일 게시물의 NEW 배지를 제목에서 빼고 상세 제목과 맞춘다', () => {
  const title = '자립준비청년 2026년 하반기 청년 매입임대주택 우선공급 입주자 모집공고';
  const list = `<table><thead><tr><th>번호</th><th>제목</th><th>등록일</th></tr></thead><tbody>
  <tr><td>1</td><td class="txtL"><a href="#" class="ellipsis icon" onclick="javascript:getDetailView('314150');return false;">
  <span class="icoNew">NEW</span> ${title}</a></td><td>2026-11-30</td></tr></tbody></table>`;
  const [listed] = parseBoardList(list, 'sh').entries;
  assert.equal(listed.title, title);
  const notice = parseBoardDetail(
    `<table><tr><th>${title}</th></tr><tr><td class="cont">■ 접수기간 : 2026.12.01.(화) ~ 12.05.(토) 18시까지 안내</td></tr></table>`,
    'sh',
    listed,
  );
  assert.equal(notice.deadline, '2026-12-05');
});
