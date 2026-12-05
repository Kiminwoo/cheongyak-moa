import test from 'node:test';
import assert from 'node:assert/strict';
import { refreshDue } from '../../scripts/refresh-due.mjs';

test('예비 예약은 한국시간 오늘 사본이 이미 발행됐으면 건너뛴다', () => {
  const now = new Date('2026-12-05T03:00:00Z'); // 12:00 KST
  assert.equal(
    refreshDue({ event: 'schedule', snapshotAt: '2026-12-04T23:45:00Z', now }).due,
    false,
  );
  // 어제 15:00 KST 발행 → 오늘 아직 수집 전
  assert.equal(
    refreshDue({ event: 'schedule', snapshotAt: '2026-12-04T06:00:00Z', now }).due,
    true,
  );
  assert.equal(refreshDue({ event: 'schedule', snapshotAt: null, now }).due, true);
  assert.equal(
    refreshDue({ event: 'workflow_dispatch', snapshotAt: '2026-12-05T01:00:00Z', now }).due,
    true,
  );
});
