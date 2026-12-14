import test from 'node:test';
import assert from 'node:assert/strict';
import {
  selectNotices,
  defaultFilters,
  money,
  calendarCells,
  shiftMonth,
  calendarFile,
  statusChip,
} from '../src/lib.js';
import { demoNotices } from '../../api/src/core/demo.js';
import { matchNotice } from '@cheongyak-moa/domain';
const today = '2026-11-08';
const notices = demoNotices(today).map((n) => ({ ...n, match: matchNotice(n, {}, today) }));
test('프런트 검색은 지역·검색어·마감·데이터 구분을 함께 적용한다', () => {
  assert.equal(selectNotices(notices, defaultFilters, 'matching').length, 8);
  assert.equal(selectNotices(notices, { ...defaultFilters, region: '서울' }, 'matching').length, 2);
  assert.equal(
    selectNotices(notices, { ...defaultFilters, search: '송도' }, 'matching')[0].region,
    '인천',
  );
  assert.equal(
    selectNotices(notices, { ...defaultFilters, dataMode: 'live' }, 'matching').length,
    0,
  );
  assert.equal(selectNotices(notices, defaultFilters, 'matching').length, 8);
});
test('관심 목록과 자격 상태 필터는 원본 데이터를 바꾸지 않는다', () => {
  const input = notices.map((n, i) => ({ ...n, favorite: i === 0 }));
  const before = JSON.stringify(input);
  assert.equal(selectNotices(input, defaultFilters, 'favorites').length, 1);
  assert.equal(
    selectNotices(input, { ...defaultFilters, status: 'missing' }, 'matching').length,
    2,
  );
  assert.equal(JSON.stringify(input), before);
});
test('미확인 마감일은 임박순 정렬 뒤에 남는다', () => {
  const missing = { ...notices[0], id: 'missing', deadline: null };
  const list = selectNotices([...notices, missing], { ...defaultFilters, sort: 'deadline' }, 'all');
  assert.equal(list.at(-1).id, 'missing');
});

test('접수 중 필터는 예정·마감·취소·미확인 일정을 제외한다', () => {
  const input = ['open', 'upcoming', 'closed', 'cancelled', 'unknown'].map((stage) => ({
    ...notices[0],
    id: stage,
    match: { ...notices[0].match, stage },
  }));
  const filters = { ...defaultFilters, openOnly: true };
  assert.deepEqual(
    selectNotices(input, filters, 'matching').map((notice) => notice.id),
    ['open'],
  );
  assert.equal(selectNotices(input, filters, 'matching', { stage: false }).length, 3);
  assert.equal(selectNotices(input, { ...filters, region: '제주' }, 'matching').length, 0);
});

test('선호 불일치 제외는 미확인 공고를 숨기지 않고 추천순은 불일치를 뒤로 보낸다', () => {
  const profile = { regions: ['서울'] };
  const input = ['제주', '전국', '서울'].map((region) => {
    const n = { ...notices[0], id: region, region };
    return { ...n, match: matchNotice(n, profile, today) };
  });
  assert.deepEqual(
    selectNotices(input, defaultFilters, 'matching').map((n) => n.region),
    ['서울', '전국', '제주'],
  );
  assert.deepEqual(
    selectNotices(input, { ...defaultFilters, excludeMismatch: true }, 'matching').map(
      (n) => n.region,
    ),
    ['서울', '전국'],
  );
  assert.equal(input.length, 3);
});
test('표시 금액은 0원과 미확인 금액을 구분한다', () => {
  assert.equal(money(null), '금액 미확인');
  assert.equal(money(0), '0원');
  assert.equal(money(620000000), '6억 2,000만원');
});
test('캘린더는 월 경계·윤년·시작일과 마감일을 처리한다', () => {
  assert.equal(shiftMonth('2026-12', 1), '2027-01');
  assert.equal(shiftMonth('2026-01', -1), '2025-12');
  assert.equal(calendarCells('2024-02', []).filter(Boolean).length, 29);
  const cells = calendarCells('2026-11', notices);
  assert.equal(cells.length % 7, 0);
  assert.ok(cells.some((c) => c?.events.some((e) => e.n.id === 'demo-01' && e.end)));
});
test('일정 내보내기는 종료일 다음 날과 가상 표시를 포함한다', () => {
  const ics = calendarFile(notices[0], new Date('2026-11-08T00:00:00Z'));
  assert.match(ics, /DTEND;VALUE=DATE:20261112/);
  assert.match(ics, /\[가상 예시\]/);
  assert.match(ics, /DTSTAMP:20261108T000000Z/);
  assert.throws(() => calendarFile({ ...notices[0], deadline: null }));
});

test('카드 상태 칩은 마감 임박·접수 중·예정·미확인을 구분한다', () => {
  const at = (stage, starts, deadline) => ({
    ...notices[0],
    starts,
    deadline,
    match: { ...notices[0].match, stage },
  });
  assert.deepEqual(statusChip(at('open', '2026-11-01', '2026-11-08'), today), {
    label: '오늘 마감',
    tone: 'urgent',
  });
  assert.deepEqual(statusChip(at('open', '2026-11-01', '2026-11-11'), today), {
    label: '마감 D-3',
    tone: 'urgent',
  });
  assert.deepEqual(statusChip(at('open', '2026-11-01', '2026-11-20'), today), {
    label: '접수 중 · D-12',
    tone: 'open',
  });
  assert.deepEqual(statusChip(at('upcoming', '2026-11-10', '2026-11-20'), today), {
    label: '접수 예정 · 2일 후',
    tone: 'upcoming',
  });
  assert.deepEqual(statusChip(at('unknown', null, null), today), {
    label: '일정 원문 확인',
    tone: 'unknown',
  });
});

import { detectBrowser } from '../src/PushNotifications.js';
test('알림 안내용 브라우저 구분은 삼성 인터넷을 Chrome보다 먼저 판별한다', () => {
  assert.equal(
    detectBrowser('Mozilla/5.0 (Linux; Android 14) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile'),
    'samsung',
  );
  assert.equal(detectBrowser('Mozilla/5.0 (Linux; Android 14) Chrome/131.0.0.0 Mobile'), 'chrome');
  assert.equal(detectBrowser('Mozilla/5.0 (Linux; Android 14) Chrome/131.0 Whale/3.0'), 'other');
  assert.equal(detectBrowser('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)'), 'ios');
  const ipad =
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15';
  assert.equal(detectBrowser(ipad, 'MacIntel', 5), 'ios');
  assert.equal(detectBrowser(ipad, 'MacIntel', 0), 'other');
});
