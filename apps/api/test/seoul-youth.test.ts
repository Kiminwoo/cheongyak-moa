import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  collectSeoulYouth,
  normalizeSeoulYouth,
  seoulYouthSchedule,
} from '../src/core/seoul-youth.js';
import { Store } from '../src/core/store.js';

const body = (schedule: string) =>
  `<p>[단지개요] ■단지명 : 하트리움 ■주택위치 : 서울특별시 동대문구 망우로 46 (1호선 회기역 2번 출구) ■공급호수 : 총 582세대</p>` +
  `<p>[공급일정] ■모집공고 : ‘26. 11. 26. (목) ■청약신청 : ${schedule} ■서류심사 대상자 발표 : ‘26. 12. 01. (화) 16:00 [청약신청]</p>`;
const row = (boardId: number, schedule: string, extra: Record<string, unknown> = {}) => ({
  boardId,
  nttSj: `[민간임대] 회기역 하트리움 추가모집공고 ${boardId}`,
  optn1: '2026-11-26',
  optn2: '2',
  optn3: '(주)두진',
  optn4: '2026-11-30',
  content: body(schedule),
  ...extra,
});

test('청년안심주택 청약신청 일정을 2자리 연도·시간 표기에서 읽는다', () => {
  assert.deepEqual(seoulYouthSchedule(body('‘26. 11. 30. (월) 09:00 ~ 17:00')), [
    '2026-11-30',
    '2026-11-30',
  ]);
  assert.deepEqual(seoulYouthSchedule(body('‘26. 11. 30. (월) 00:00 ~ 12. 01. (화) 23:00')), [
    '2026-11-30',
    '2026-12-01',
  ]);
  assert.deepEqual(seoulYouthSchedule(body('‘26. 11. 30. (월) ~ 12. 02. (수) 00:00 ~ 23:00')), [
    '2026-11-30',
    '2026-12-02',
  ]);
  assert.deepEqual(seoulYouthSchedule(body('‘26. 12. 28.(월) 10:00 ~ 1. 04. (월) 10:00')), [
    '2026-12-28',
    '2027-01-04',
  ]);
  assert.equal(seoulYouthSchedule(body('추후 개별 안내')), null);
});

test('공공·민간 청년안심주택을 서울 지자체 임대 공고로 정규화한다', () => {
  const privateNotice = normalizeSeoulYouth(row(6889, '‘26. 11. 30. (월) 09:00 ~ 17:00'));
  assert.equal(privateNotice.id, 'seoul-youth:6889');
  assert.equal(privateNotice.sourceId, 'local');
  assert.equal(privateNotice.provider, 'seoul-youth');
  assert.equal(privateNotice.region, '서울');
  assert.equal(privateNotice.city, '동대문구');
  assert.equal(privateNotice.address, '서울특별시 동대문구 망우로 46');
  assert.equal(privateNotice.subtype, '청년안심주택 · 민간임대');
  assert.equal(privateNotice.announced, '2026-11-26');
  assert.equal(privateNotice.deadline, '2026-11-30');
  assert.equal(privateNotice.depositWon, null);
  assert.match(
    privateNotice.sourceUrl!,
    /^https:\/\/soco\.seoul\.go\.kr\/youth\/bbs\/BMSR00015\/view\.do\?/,
  );
  assert.equal(normalizeSeoulYouth(row(1, '', { optn2: '1' })).subtype, '청년안심주택 · 공공임대');
  assert.throws(() => normalizeSeoulYouth(row(1, '', { boardId: '1;drop' })));
  assert.throws(() => normalizeSeoulYouth(row(1, '', { optn1: '26-11' })));
});

test('목록 수집은 진행 중 공고만 새로 저장하고 목록에서 빠진 공고를 내린다', async (t) => {
  const store = new Store(':memory:', { seed: false });
  const rawDir = mkdtempSync(join(tmpdir(), 'moa-youth-'));
  t.after(() => {
    store.close();
    rmSync(rawDir, { recursive: true, force: true });
  });
  const reply = (rows: unknown[]) => async () => ({
    ok: true,
    json: async () => ({ pagingInfo: { totRow: 570 }, resultList: rows }),
  });
  const options = { rawDir, today: '2026-11-30' };
  const first = await collectSeoulYouth(store, {
    ...options,
    fetchFn: reply([
      row(10, '‘26. 12. 08. (화) 09:00 ~ 12. 10. (목) 17:00'),
      row(11, '‘26. 11. 20. (금) 09:00 ~ 11. 21. (토) 17:00'),
    ]),
  });
  assert.equal(first[0].status, 'success');
  assert.equal(first[0].count, 1);
  assert.equal(store.get('seoul-youth:10').deadline, '2026-12-10');
  assert.equal(store.get('seoul-youth:11'), undefined, '이미 마감된 공고는 새로 저장하지 않는다');
  const failed = await collectSeoulYouth(store, {
    ...options,
    fetchFn: async () => ({ ok: true, json: async () => ({ unexpected: true }) }),
  });
  assert.equal(failed[0].status, 'failed');
  assert.equal(store.get('seoul-youth:10').withdrawnFromProvider, undefined);
  await collectSeoulYouth(store, { ...options, fetchFn: reply([]) });
  assert.equal(store.get('seoul-youth:10').withdrawnFromProvider, true);
});

test('10건 고정 페이지를 이어 받고 원본에서 게시판 비밀번호 항목을 뺀다', async (t) => {
  const store = new Store(':memory:', { seed: false });
  const rawDir = mkdtempSync(join(tmpdir(), 'moa-youth-pages-'));
  t.after(() => {
    store.close();
    rmSync(rawDir, { recursive: true, force: true });
  });
  const pages: string[] = [];
  const result = await collectSeoulYouth(store, {
    rawDir,
    today: '2026-11-30',
    fetchFn: async (url) => {
      const page = Number(url.searchParams.get('pageIndex'));
      pages.push(String(page));
      const rows =
        page === 1
          ? Array.from({ length: 10 }, (_, i) =>
              row(100 + i, '‘26. 12. 08. (화) 09:00 ~ 12. 10. (목) 17:00', { password: null }),
            )
          : [row(200, '‘26. 12. 08. (화) 09:00 ~ 12. 10. (목) 17:00', { password: null })];
      return { ok: true, json: async () => ({ pagingInfo: { totRow: 11 }, resultList: rows }) };
    },
  });
  assert.deepEqual(pages, ['1', '2']);
  assert.equal(result[0].count, 11);
  const { readdirSync, readFileSync } = await import('node:fs');
  const folder = join(rawDir, 'seoul-youth');
  const files = readdirSync(folder, { recursive: true }).filter((f) => String(f).endsWith('.json'));
  assert.equal(files.length, 2);
  for (const file of files)
    assert.ok(!readFileSync(join(folder, String(file)), 'utf8').includes('password'));
});
