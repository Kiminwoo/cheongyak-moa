import test from 'node:test';
import assert from 'node:assert/strict';
import { noticeShareUrl, noticeShareText } from '../src/Share.js';

test('공유 주소는 공고 id만 담고 상세를 열 수 있는 쿼리를 쓴다', () => {
  assert.equal(
    noticeShareUrl('lh/공고 1', 'https://cheongyak-moa-preview.vercel.app'),
    'https://cheongyak-moa-preview.vercel.app/?notice=lh%2F%EA%B3%B5%EA%B3%A0+1',
  );
});

test('공유 문구는 지역·유형·접수 일정을 요약한다', () => {
  const base = { region: '서울', city: '강남구', subtype: '행복주택' };
  assert.equal(
    noticeShareText({ ...base, starts: '2026-12-01', deadline: '2026-12-05' } as never),
    '서울 강남구 · 행복주택 · 접수 2026-12-01 ~ 2026-12-05',
  );
  assert.equal(
    noticeShareText({ ...base, starts: null, deadline: null } as never),
    '서울 강남구 · 행복주택 · 접수 일정은 원문에서 확인',
  );
});
