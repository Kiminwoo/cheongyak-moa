import test from 'node:test';
import assert from 'node:assert/strict';
import { regulatedArea } from '@cheongyak-moa/contracts';

test('규제지역은 서울 전역과 지정된 경기 시·구만 표시하고 확신할 수 없으면 표시하지 않는다', () => {
  assert.deepEqual(regulatedArea('서울', '서울특별시 서초구 서초동 1448번지'), {
    name: '서울 서초구',
    since: '2025-10-16',
  });
  assert.equal(regulatedArea('경기', '경기도 성남시 중원구 금광동 4071번지 일원')?.name, '성남시');
  assert.deepEqual(regulatedArea('경기', '경기도 용인시 기흥구 마북동 298-1번지 일원'), {
    name: '용인시 기흥구',
    since: '2026-07-01',
  });
  assert.equal(regulatedArea('경기', '경기도 용인시 처인구 양지읍 양지리'), null);
  assert.equal(regulatedArea('경기', '경기도 수원시 권선구 금곡동'), null);
  assert.equal(regulatedArea('경기', '경기도 화성시 동탄구 오산동')?.name, '화성시 동탄구');
  assert.equal(regulatedArea('경기', '경기도 화성시 동탄면 영천리'), null);
  assert.equal(regulatedArea('부산', '부산광역시 해운대구 우동'), null);
});
