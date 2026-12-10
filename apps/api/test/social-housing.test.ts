import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { collectSocialHousing, normalizeSocialHousing } from '../src/core/social-housing.js';
import { Store } from '../src/core/store.js';

// 2026-12-10 사회주택 플랫폼 soHomeListJson.json 응답 형태를 줄여 옮겼습니다.
const home = (code: string, name: string, vacancies: number, extra = {}) => ({
  rnum: 1,
  homeType: 'S',
  homeCode: code,
  adresSi: '서울',
  adresGu: '동대문구',
  adres: '서울 동대문구 회기로12나길 18 , 2~5층',
  homeName: `[사회주택] ${name}`,
  presale: 'C',
  presaleNm: '월세',
  houseType: '원룸(분리형)',
  moneyDeposit: null,
  moneyDepositLow: 15000000,
  moneyRentalLow: 370000,
  roomTotArea: 14.3,
  statusCnt: vacancies,
  regDate: 1742274877000,
  homeDetail: '▷ 기타 문의 ② 메일문의 : contact@example.com ③ 전화문의 : 02-000-0000',
  managerComp: '(주)운영기관',
  ...extra,
});

test('공실 수·최저 보증금·월세·주소로 수시 모집 공고를 만든다', () => {
  const notice = normalizeSocialHousing(home('20000569', '소리소문 회기', 2), '2026-12-10');
  assert.equal(notice.id, 'social-housing:20000569');
  assert.equal(notice.title, '[사회주택 수시모집] 소리소문 회기');
  assert.equal(notice.city, '동대문구');
  assert.equal(notice.depositWon, 15000000);
  assert.equal(notice.monthlyWon, 370000);
  assert.equal(notice.units, 2);
  assert.equal(notice.sourceStatus, '공실있음');
  assert.equal(notice.announced, '2025-03-18');
  const jeonse = normalizeSocialHousing(
    home('20000570', '전세 주택', 1, { presale: 'B', moneyDeposit: 120000000 }),
    '2026-12-10',
  );
  assert.equal(jeonse.depositWon, 120000000);
  assert.equal(jeonse.monthlyWon, null);
  assert.throws(() => normalizeSocialHousing({ homeName: '이름만' }, '2026-12-10'));
});

test('공실 있는 주택만 저장하고 공실이 없어지면 내리며 연락처는 원본에 남기지 않는다', async (t) => {
  const store = new Store(':memory:', { seed: false });
  const rawDir = mkdtempSync(join(tmpdir(), 'moa-social-'));
  t.after(() => {
    store.close();
    rmSync(rawDir, { recursive: true, force: true });
  });
  const requests: { method?: string; body: string }[] = [];
  const respond = (list: object[]) => async (_url: URL, options: RequestInit) => {
    requests.push({ method: options.method, body: String(options.body) });
    return Response.json({ pageNum: 1, maxpage: 1, listCnt: list.length, resultList: list });
  };
  const [first] = await collectSocialHousing(store, {
    fetchFn: respond([home('20000569', '소리소문 회기', 2), home('20000568', '세운', 0)]),
    rawDir,
    today: '2026-12-10',
  });
  assert.equal(first.status, 'success');
  assert.equal(first.count, 1);
  assert.equal(requests[0].method, 'POST');
  assert.match(requests[0].body, /pageNum=1&rowCount=30/);
  assert.ok(store.get('social-housing:20000569'));
  assert.equal(store.get('social-housing:20000568'), undefined);
  const raw = readdirSync(rawDir, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.json'))
    .map((file) => readFileSync(join(rawDir, file), 'utf8'))
    .join('');
  assert.doesNotMatch(raw, /contact@example\.com|운영기관/);

  await collectSocialHousing(store, {
    fetchFn: respond([home('20000569', '소리소문 회기', 0)]),
    rawDir,
    today: '2026-12-11',
  });
  assert.equal(store.get('social-housing:20000569')?.withdrawnFromProvider, true);

  const [failed] = await collectSocialHousing(store, {
    fetchFn: async () => new Response('<html>오류</html>'),
    rawDir,
    today: '2026-12-11',
  });
  assert.equal(failed.status, 'failed');
  assert.equal(failed.code, 'parser_changed');
});
