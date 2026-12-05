import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { BMC_LIST_URL, collectBmc, parseBmcList } from '../src/core/bmc-collector.js';
import { Store } from '../src/core/store.js';

// 2026-12-05 BMC청약센터 목록 표 구조(닫는 </td> 일부 누락 포함)를 그대로 옮겼습니다.
const row = (
  no: number,
  id: string,
  title: string,
  posted: string,
  deadline: string,
  state: string,
) => `
<tr>
  <td class="txt-center">${no}</td>
  <td class="txt-center">매입임대</td>
  <td class="txt-left">
    <a href="#a" class="text_cut" data-previewYn="N" data-pbancNo="${id}" data-pbancKndCd="01" data-bizTyNm="매입임대">
      ${title}
    </a>
  </td>
  <td class="txt-center">부산광역시
  <td class="txt-center">${posted}</td>
  <td class="txt-center">${deadline}
  <td class="txt-center">${state}
  <td class="txt-center">9,980</td>
</tr>`;
const page = (rows: string) => `<table><caption>청약공고 임대주택</caption><thead><tr>
<th scope="col">번호</th><th scope="col">유형</th><th scope="col">공고명</th><th scope="col">지역</th>
<th scope="col">게시일</th><th scope="col">마감일</th><th scope="col">상태</th><th scope="col">조회수</th>
</tr></thead><tbody>${rows}</tbody></table>
<table><caption>모바일</caption><tbody><tr><td><a data-pbancNo="112">모바일 중복</a></td></tr></tbody></table>`;
const html = page(
  row(
    1,
    '112',
    '2026년 2차 청년 매입임대주택 (예비)입주자 모집공고',
    '2026-11-27',
    '2026-12-11',
    '공고중',
  ) +
    row(
      2,
      '110',
      '2026년 신혼·신생아 매입임대주택Ⅱ (예비)입주자 모집공고',
      '2026-09-30',
      '2026-10-21',
      '접수마감',
    ),
);

test('BMC청약센터 목록 표에서 공고번호·지역·게시일·마감일·상태를 읽는다', () => {
  const rows = parseBmcList(html);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0], {
    id: '112',
    kind: '01',
    category: '매입임대',
    title: '2026년 2차 청년 매입임대주택 (예비)입주자 모집공고',
    area: '부산광역시',
    posted: '2026-11-27',
    deadline: '2026-12-11',
    state: '공고중',
  });
  assert.throws(() => parseBmcList('<table><tr><th>제목</th></tr></table>'));
});

test('robots 확인 후 진행 중 공고만 부산 임대로 저장하고 목록에서 빠진 공고는 내린다', async (t) => {
  const store = new Store(':memory:', { seed: false });
  const rawDir = mkdtempSync(join(tmpdir(), 'moa-bmc-'));
  t.after(() => {
    store.close();
    rmSync(rawDir, { recursive: true, force: true });
  });
  const calls: string[] = [];
  const fetchFn = async (url: URL) => {
    calls.push(url.pathname);
    return new Response(url.pathname === '/robots.txt' ? 'User-agent: *\nAllow: /*\n' : html);
  };
  const [result] = await collectBmc(store, { fetchFn, rawDir, today: '2026-12-05' });
  assert.equal(result.status, 'success');
  assert.equal(result.count, 1);
  assert.deepEqual(calls, ['/robots.txt', new URL(BMC_LIST_URL).pathname]);
  const notice = store.get('bmc:112');
  assert.equal(notice?.region, '부산');
  assert.equal(notice?.type, 'rental');
  assert.equal(notice?.deadline, '2026-12-11');
  assert.equal(notice?.sourceStatus, '공고중');
  assert.equal(store.get('bmc:110'), undefined);

  const blocked = async (url: URL) =>
    new Response(url.pathname === '/robots.txt' ? 'User-agent: *\nDisallow: /\n' : html);
  const [failed] = await collectBmc(store, { fetchFn: blocked, rawDir, today: '2026-12-05' });
  assert.equal(failed.status, 'failed');
  assert.equal(failed.code, 'robots_blocked');
  assert.ok(store.get('bmc:112'), '실패하면 기존 공고를 유지합니다');
});
