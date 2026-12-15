import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';
import React, { act } from 'react';
import App from '../src/App.js';
import { demoNotices } from '../../api/src/core/demo.js';
import { matchNotice } from '@cheongyak-moa/domain';

async function setup(
  t,
  {
    live = false,
    pricing = false,
    local = false,
    readOnly = false,
    results = false,
    role = null,
    cloudRefreshEnabled = true,
    pushKey = null,
    beforeRender = null,
  } = {},
) {
  const w = new Window({ url: 'http://localhost:4310' });
  const prior = new Map();
  for (const [key, value] of Object.entries({
    window: w,
    document: w.document,
    navigator: w.navigator,
    HTMLElement: w.HTMLElement,
    Event: w.Event,
    MouseEvent: w.MouseEvent,
    FormData: w.FormData,
    IS_REACT_ACT_ENVIRONMENT: true,
  })) {
    prior.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { value, writable: true, configurable: true });
  }
  w.HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  w.HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
  };
  const { createRoot } = await import('react-dom/client');
  const container = w.document.createElement('div');
  w.document.body.append(container);
  const root = createRoot(container);
  const data = {
    readOnly,
    profile: {},
    today: '2026-11-08',
    regions: ['서울', '경기', '인천'],
    sources: [],
    runs: [],
    collecting: false,
    notices: demoNotices('2026-11-08').map((n) => ({
      ...n,
      version: 1,
      favorite: false,
      match: matchNotice(n, {}, '2026-11-08'),
    })),
  };
  if (results) {
    data.pastResults = [
      {
        ...data.notices[0],
        id: 'past-result',
        isDemo: false,
        title: '지난 APT 공고',
        deadline: '2026-11-01',
        winnerDate: '2026-11-03',
        aptResults: {
          checkedAt: '2026-11-08T00:00:00.000Z',
          competition: [
            {
              model: '01',
              housingType: '084.9A',
              rank: '1',
              region: '해당지역',
              units: '10',
              applications: '123',
              rate: '12.30',
            },
          ],
          scores: [],
          special: [],
        },
      },
    ];
  }
  const calls = [];
  if (local) {
    data.coverage = [
      {
        sourceId: 'sh',
        unit: 'myhome-rental',
        label: '마이홈 목록',
        channel: 'api',
        implemented: true,
        scope: '응답 포함 기관만',
        status: 'success',
        fetchedCount: 185,
        activeCount: 0,
        from: null,
        to: null,
        lastSuccessAt: '2026-11-08T00:00:00Z',
      },
      {
        sourceId: 'gh',
        unit: 'official-board',
        label: '공식 게시판',
        channel: 'web',
        implemented: true,
        scope: '정책 허용 범위',
        status: 'failed',
        errorCode: 'robots_denied',
        fetchedCount: 0,
        activeCount: 0,
        from: null,
        to: null,
        lastSuccessAt: null,
      },
      {
        sourceId: 'local',
        unit: 'agency-boards',
        label: '기관별 자체 공고',
        channel: 'web',
        implemented: false,
        scope: '기관별 연동 예정',
        status: 'planned',
        fetchedCount: null,
        activeCount: null,
        from: null,
        to: null,
        lastSuccessAt: null,
      },
    ];
    data.sources = ['sh', 'gh', 'local'].map((id) => ({
      id,
      name: id.toUpperCase(),
      scope: '마이홈 공공임대',
      configured: true,
      count: 0,
      status: 'adapter',
      url: 'https://www.data.go.kr/data/15108420/openapi.do',
    }));
    data.runs = ['sh', 'gh', 'local'].map((sourceId, index) => ({
      id: index,
      sourceId,
      method: 'api',
      status: 'success',
      count: 0,
      message: '마이홈 공공임대 0건',
      startedAt: '2026-11-08T00:00:00Z',
      endedAt: '2026-11-08T00:00:00Z',
      warnings: 0,
    }));
  }
  if (live) {
    const notice = structuredClone(data.notices[0]);
    notice.id = 'applyhome-live-test';
    notice.title = '수집된 실제 공고 테스트';
    notice.sourceId = 'applyhome';
    notice.isDemo = false;
    notice.rules = [];
    notice.rulesComplete = false;
    if (pricing === 'rental') {
      notice.type = 'rental';
      notice.depositWon = null;
      notice.monthlyWon = null;
      notice.pricing = {
        basis: 'rental-model-supply',
        operation: 'getPblPvtRentLttotPblancMdl',
        models: [
          {
            model: '1',
            housingType: '059A',
            supplyArea: '80.5',
            units: 11,
            maximumWon: 180000000,
            rental: {
              exclusiveArea: '59.1',
              contractArea: '100.2',
              generalUnits: 4,
              youthUnits: 3,
              newlywedUnits: 2,
              seniorUnits: 2,
              applicationFeeWon: 300000,
            },
          },
        ],
      };
    } else if (pricing) {
      notice.type = 'sale';
      notice.priceWon = null;
      notice.pricing = {
        basis: 'model-maximum',
        operation: 'getAPTLttotPblancMdl',
        models: [
          { model: '1', housingType: '059A', supplyArea: '80.5', units: 10, maximumWon: 500000000 },
          { model: '2', housingType: '084A', supplyArea: '112', units: 20, maximumWon: 700000000 },
        ],
      };
    }
    notice.match = matchNotice(notice, {}, data.today);
    data.notices.push(notice);
  }
  const requestFn = async (path, options = {}) => {
    calls.push({ path, ...options });
    if (path === '/api/refresh-data') {
      data.dataRefresh = {
        state: 'partial',
        message: '일부 데이터 갱신 완료',
        updatedAt: '2026-11-08T00:00:00.000Z',
        details: ['게시판 GH · 접근 제한'],
      };
      return { ok: true };
    }
    if (path === '/api/admin/summary') {
      return {
        snapshotAt: '2026-11-08T00:00:00Z',
        accountsExpireAt: Date.parse('2027-11-21'),
        cloudRefreshEnabled,
      };
    }
    if (path === '/api/admin/refresh') {
      const started = calls.some((call) => call.path === path && call.method === 'POST');
      return {
        job: started
          ? { id: 'job-mock', status: 'running', createdAt: '2026-11-08T00:00:00Z' }
          : null,
      };
    }
    if (path === '/api/profile') {
      data.profile = options.body;
      data.notices = data.notices.map((n) => ({
        ...n,
        match: matchNotice(n, data.profile, data.today),
      }));
      return { ok: true };
    }
    if (path === '/api/favorites') {
      data.notices = data.notices.map((n) =>
        n.id === options.body.id ? { ...n, favorite: options.body.saved } : n,
      );
      return { ok: true };
    }
    if (path.startsWith('/api/versions/')) return [];
    return structuredClone(data);
  };
  const account = role ? { role, logout: async () => {} } : undefined;
  if (pushKey) {
    const meta = w.document.createElement('meta');
    meta.setAttribute('name', 'cheongyak-push-key');
    meta.setAttribute('content', pushKey);
    w.document.head.append(meta);
  }
  beforeRender?.(w);
  await act(async () => root.render(<App requestFn={requestFn} account={account} />));
  t.after(async () => {
    await act(async () => root.unmount());
    await w.happyDOM.abort();
    for (const [key, descriptor] of prior) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  });
  return { w, container, calls };
}
test('React 컴포넌트가 공고와 모바일 메뉴를 렌더링한다', async (t) => {
  const { container } = await setup(t);
  assert.equal(container.querySelectorAll('.card').length, 8);
  assert.equal(container.querySelectorAll('.mobile-nav button').length, 4);
  assert.ok(container.textContent.includes('실제 공고가 아닌'));
  assert.ok(container.querySelector('.header-actions button'));
});

test('공유 화면은 실제 공고를 조회하면서 개인 조건과 관리 기능을 제공하지 않는다', async (t) => {
  const { container, calls } = await setup(t, { live: true, readOnly: true });
  assert.ok(container.textContent.includes('공유 미리보기 · 조회 전용'));
  await act(async () => container.querySelector('.install-button').click());
  const install = container.querySelector('dialog');
  assert.equal(install.getAttribute('aria-label'), '웹앱 설치 안내');
  assert.match(install.textContent, /Chrome.*홈 화면에 추가/);
  assert.match(install.textContent, /Safari.*홈 화면에 추가/);
  assert.match(install.textContent, /인터넷이 필요/);
  await act(async () => container.querySelector('.close-dialog').click());
  assert.equal(container.querySelectorAll('.card').length, 1);
  assert.equal(container.querySelector('#profile-summary'), null);
  assert.equal(container.querySelector('.hero-link'), null);
  assert.equal(container.querySelectorAll('.mobile-nav button').length, 2);
  assert.ok([...container.querySelectorAll('.bookmark')].every((button) => button.disabled));
  await act(async () => container.querySelector('.card-title').click());
  assert.equal(container.querySelector('dialog').getAttribute('aria-label'), '청약 공고 상세');
  assert.ok(!calls.some((call) => call.path?.startsWith('/api/versions/')));
  await act(async () => container.querySelector('.close-dialog').click());
  await act(async () => container.querySelector('.local-chip').click());
  assert.ok(container.querySelector('#sources-panel').textContent.includes('공고 출처'));
  assert.doesNotMatch(container.querySelector('#sources-panel').textContent, /전체 데이터 갱신/);
  assert.ok(!container.querySelector('#sources-panel').textContent.includes('.env'));
  assert.ok(!calls.some((call) => call.method && call.method !== 'GET'));
});

test('운영 관리자 버튼은 클라우드 갱신 작업을 요청하고 작업 중 중복 실행을 막는다', async (t) => {
  const { container, calls } = await setup(t, { role: 'admin', live: true, readOnly: true });
  await act(async () => container.querySelector('button[aria-label="데이터 연결 현황"]').click());
  const panel = container.querySelector('#sources-panel');
  const button = panel.querySelector('button.admin-refresh-button');
  assert.equal(button.textContent.trim(), '전체 데이터 갱신');
  assert.equal(button.disabled, false);
  await act(async () => button.click());
  assert.equal(button.disabled, true);
  assert.match(
    panel.querySelector('[role="status"]').textContent,
    /클라우드에서 전체 데이터를 수집/,
  );
  assert.equal(
    calls.filter((call) => call.path === '/api/admin/refresh' && call.method === 'POST').length,
    1,
  );
});

test('클라우드 수집 연결 전에는 관리자 갱신 버튼이 비활성화된다', async (t) => {
  const { container, calls } = await setup(t, {
    role: 'admin',
    live: true,
    readOnly: true,
    cloudRefreshEnabled: false,
  });
  await act(async () => container.querySelector('button[aria-label="데이터 연결 현황"]').click());
  assert.equal(container.querySelector('button.admin-refresh-button').disabled, true);
  assert.match(
    container.querySelector('#sources-panel').textContent,
    /클라우드 수집 서비스 연결이 필요/,
  );
  assert.ok(!calls.some((call) => call.path === '/api/admin/refresh'));
});

test('고객 계정에는 운영 관리자 갱신 버튼이 없다', async (t) => {
  const { container, calls } = await setup(t, { role: 'client', live: true, readOnly: true });
  await act(async () => container.querySelector('button[aria-label="데이터 연결 현황"]').click());
  assert.equal(container.querySelector('#sources-panel button.admin-refresh-button'), null);
  assert.ok(
    !calls.some((call) => call.path === '/api/admin/summary' || call.path === '/api/admin/refresh'),
  );
});

test('지난 청약 결과의 공고는 상세를 열고 별도 데이터 호출 없이 경쟁률을 표시한다', async (t) => {
  const { container, calls } = await setup(t, { readOnly: true, live: true, results: true });
  assert.equal(container.querySelectorAll('.card').length, 1);
  const link = container.querySelector('.archive-link');
  assert.match(link.textContent, /지난 APT 공고/);
  await act(async () => link.click());
  const dialog = container.querySelector('dialog');
  assert.match(dialog.textContent, /지난 APT 공고/);
  const table = dialog.querySelector('table[aria-label="일반공급 경쟁률"]');
  assert.match(table.textContent, /12\.30/);
  assert.match(dialog.textContent, /청약홈에서 제공한 자료가 없습니다/);
  assert.ok(!calls.some((call) => call.path?.startsWith('/api/versions/')));
});

test('기관별 마이홈 수집 경로와 정상 응답 0건을 연동 예정과 구분해서 표시한다', async (t) => {
  const { container } = await setup(t, { local: true });
  await act(async () => container.querySelector('.local-chip').click());
  const panel = container.querySelector('#sources-panel');
  assert.ok(panel.textContent.includes('마이홈 공공주택 모집공고 API'));
  assert.ok(panel.textContent.includes('기관 홈페이지 자체 공고 전체가 아닙니다'));
  assert.equal(panel.querySelectorAll('table[aria-label="기관별 수집 현황"] tbody tr').length, 3);
  assert.ok(panel.textContent.includes('응답 수신 · 해당 공고 0건'));
  assert.ok(
    !panel.querySelector('table[aria-label="기관별 수집 현황"]').textContent.includes('연동 예정'),
  );
  assert.ok(panel.textContent.includes('미연동'));
  assert.ok(panel.textContent.includes('robots_denied'));
  assert.ok(panel.textContent.includes('검증 이력 없음'));
});

test('관리자 데이터 연결 화면에서 전체 갱신을 실행하고 결과를 확인한다', async (t) => {
  const { container, calls } = await setup(t, {
    local: true,
    role: 'admin',
  });
  await act(async () => container.querySelector('button[aria-label="데이터 연결 현황"]').click());
  const panel = container.querySelector('#sources-panel');
  const button = [...panel.querySelectorAll('button')].find(
    (b) => b.textContent === '전체 데이터 갱신',
  );
  await act(async () => button.click());
  assert.equal(
    calls.filter((call) => call.path === '/api/refresh-data' && call.method === 'POST').length,
    1,
  );
  assert.match(panel.querySelector('[role="status"]').textContent, /일부 데이터 갱신 완료/);
  assert.match(panel.textContent, /게시판 GH · 접근 제한/);
});

test('접수 중 통계 카드를 클릭하면 해당 공고만 표시하고 다시 클릭하거나 필터를 해제할 수 있다', async (t) => {
  const { container } = await setup(t);
  const expected = demoNotices('2026-11-08').filter(
    (notice) => matchNotice(notice, {}, '2026-11-08').stage === 'open',
  );
  const card = container.querySelector('button.stat-action');
  assert.equal(card.getAttribute('aria-pressed'), 'false');
  const originalCount = container.querySelectorAll('.card').length;
  await act(async () => card.click());
  assert.equal(card.getAttribute('aria-pressed'), 'true');
  assert.equal(container.querySelectorAll('.card').length, expected.length);
  assert.deepEqual(
    [...container.querySelectorAll('.card-title')].map((title) => title.textContent).sort(),
    expected.map((notice) => notice.title).sort(),
  );
  assert.ok(container.querySelector('#result-count').textContent.includes(String(expected.length)));
  await act(async () => card.click());
  assert.equal(container.querySelectorAll('.card').length, originalCount);
  await act(async () => card.click());
  await act(async () => container.querySelector('[aria-label="접수 중 필터 해제"]').click());
  assert.equal(card.getAttribute('aria-pressed'), 'false');
  assert.equal(container.querySelectorAll('.card').length, originalCount);
});

test('수집 공고가 있으면 실제 데이터를 먼저 표시하고 선택한 예시 모드는 유지한다', async (t) => {
  const { container, w } = await setup(t, { live: true });
  assert.equal(container.querySelectorAll('.card').length, 1);
  assert.ok(container.textContent.includes('수집된 실제 공고 테스트'));
  const mode = container.querySelector('#filter-data');
  assert.ok(mode);
  await act(async () => {
    mode.value = 'demo';
    mode.dispatchEvent(new w.Event('change', { bubbles: true }));
  });
  assert.equal(container.querySelectorAll('.card').length, 8);
  await act(async () => w.dispatchEvent(new w.Event('online')));
  assert.equal(mode.value, 'demo');
  assert.equal(container.querySelectorAll('.card').length, 8);
});
test('관심 저장과 관심 탭이 React 상태와 API를 갱신한다', async (t) => {
  const { container, calls } = await setup(t);
  await act(async () => container.querySelector('.bookmark').click());
  assert.ok(calls.some((c) => c.path === '/api/favorites' && c.body.saved === true));
  await act(async () => container.querySelector('.desktop-nav button:last-child').click());
  assert.equal(container.querySelectorAll('.card').length, 1);
  assert.ok(container.querySelector('.bookmark').getAttribute('aria-pressed') === 'true');
});
test('조건 모달은 저장 후 닫히고 새 추천 결과를 반영한다', async (t) => {
  const { container, w, calls } = await setup(t);
  await act(async () => container.querySelector('.hero-link').click());
  const dialog = container.querySelector('dialog');
  assert.ok(dialog.hasAttribute('open'));
  container.querySelector('input[name="regions"][value="서울"]').checked = true;
  container.querySelector('input[name="birthDate"]').value = '1998-01-01';
  container.querySelector('select[name="housingOwned"]').value = 'no';
  await act(async () =>
    container
      .querySelector('form')
      .dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true })),
  );
  assert.ok(calls.some((c) => c.path === '/api/profile' && c.body.regions.includes('서울')));
  assert.equal(container.querySelector('dialog'), null);
  assert.ok(container.querySelector('#profile-summary').textContent.includes('서울'));
});
test('오프라인 시 저장 버튼을 비활성화하고 안내한다', async (t) => {
  const { container, w } = await setup(t);
  await act(async () => w.dispatchEvent(new w.Event('offline')));
  assert.ok(container.querySelector('.connection-banner').textContent.includes('오프라인'));
  assert.ok([...container.querySelectorAll('.bookmark')].every((b) => b.disabled));
});
test('공고 상세 모달은 닫기와 캘린더 이동이 동작한다', async (t) => {
  const { container } = await setup(t);
  await act(async () => container.querySelector('.card-title').click());
  assert.ok(container.querySelector('dialog').textContent.includes('원본과 변경 이력'));
  await act(async () => container.querySelector('.close-dialog').click());
  assert.equal(container.querySelector('dialog'), null);
  await act(async () => container.querySelectorAll('.desktop-nav button')[2].click());
  assert.ok(container.querySelector('.desktop-calendar'));
  assert.ok(container.querySelector('.mobile-agenda'));
  assert.equal(container.querySelectorAll('.card').length, 0);
});

test('실제 공고 상세에 선호 비교와 자격 확인 상태를 함께 보여준다', async (t) => {
  const { container } = await setup(t, { live: true });
  assert.ok(container.textContent.includes('선호 조건을 설정해 주세요'));
  await act(async () => container.querySelector('.card-title').click());
  const detail = container.querySelector('section[aria-label="선호 조건 비교"]');
  assert.ok(detail);
  assert.ok(detail.textContent.includes('관심 지역'));
  assert.ok(detail.textContent.includes('보증금'));
  assert.ok(detail.textContent.includes('미입력'));
  assert.ok(container.querySelector('dialog').textContent.includes('공고 확인 필요'));
});

test('카드에 최고금액 범위를 표시하고 상세에 주택형별 금액과 기준을 표시한다', async (t) => {
  const { container } = await setup(t, { live: true, pricing: true });
  assert.ok(container.querySelector('.price-row').textContent.includes('주택형별 최고금액'));
  assert.ok(container.querySelector('.price-main').textContent.includes('5억원 ~ 7억원'));
  await act(async () => container.querySelector('.card-title').click());
  const section = container.querySelector('section[aria-label="주택형별 공급 가격"]');
  assert.ok(section.textContent.includes('059A'));
  assert.ok(section.textContent.includes('084A'));
  assert.equal(section.querySelectorAll('tbody tr').length, 2);
  assert.ok(section.textContent.includes('실제 최저 분양가를 뜻하지 않습니다'));
});

test('공공지원 민간임대의 주택형 공급금액과 청약신청금을 상세에서 구분한다', async (t) => {
  const { container } = await setup(t, { live: true, pricing: 'rental', readOnly: true });
  assert.match(container.querySelector('.price-row').textContent, /보증금.*미확인/);
  await act(async () => container.querySelector('.card-title').click());
  const section = container.querySelector(
    'section[aria-label="공공지원 민간임대 주택형별 공급 정보"]',
  );
  assert.match(section.textContent, /공급금액.*청약신청금/);
  assert.match(section.textContent, /전용 59.1.*공급 80.5.*계약 100.2/);
  assert.match(section.textContent, /청년 3.*신혼 2/);
  assert.match(section.textContent, /30만원/);
});

async function mount(t, render) {
  const w = new Window({ url: 'http://localhost:4310' });
  const prior = new Map();
  for (const [key, value] of Object.entries({
    window: w,
    document: w.document,
    navigator: w.navigator,
    HTMLElement: w.HTMLElement,
    Event: w.Event,
    FormData: w.FormData,
    IS_REACT_ACT_ENVIRONMENT: true,
  })) {
    prior.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { value, writable: true, configurable: true });
  }
  const { createRoot } = await import('react-dom/client');
  const container = w.document.createElement('div');
  w.document.body.append(container);
  const root = createRoot(container);
  await act(async () => root.render(render()));
  t.after(async () => {
    await act(async () => root.unmount());
    await w.happyDOM.abort();
    for (const [key, descriptor] of prior) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete globalThis[key];
    }
  });
  return container;
}

test('로그인 확인을 기다리는 동안 빈 로그인 폼 대신 화면 틀 스켈레톤을 보여준다', async (t) => {
  const { default: AccountGate } = await import('../src/AccountGate.js');
  let answerSession;
  const gate = await mount(t, () => (
    <AccountGate
      requestFn={() =>
        new Promise((resolve) => {
          answerSession = resolve;
        })
      }
    />
  ));
  assert.ok(gate.querySelector('.workspace[aria-busy="true"] .card.sk-card'));
  assert.equal(gate.querySelector('form'), null, '확인 전에는 빈 로그인 폼을 보이지 않는다');
  await act(async () => answerSession({ role: null }));
  assert.equal(gate.querySelector('.sk'), null);
  assert.ok(gate.querySelector('form'));
});

test('카카오 로그인이 켜져 있으면 카카오 버튼을 먼저 보여주고 관리자 로그인은 접어 둔다', async (t) => {
  const { default: AccountGate } = await import('../src/AccountGate.js');
  const gate = await mount(t, () => (
    <AccountGate requestFn={async () => ({ role: null, kakao: true })} />
  ));
  const button = gate.querySelector('a.kakao-login');
  assert.ok(button);
  assert.equal(button.getAttribute('href'), '/api/auth/kakao');
  assert.match(button.textContent, /카카오 로그인/);
  assert.equal(gate.querySelector('details.account-admin').open, false);
});

test('카카오 로그인 버튼을 누르면 바로 로딩 표시를 띄우고 다시 누를 수 없게 한다', async (t) => {
  const { default: AccountGate } = await import('../src/AccountGate.js');
  const gate = await mount(t, () => (
    <AccountGate requestFn={async () => ({ role: null, kakao: true })} />
  ));
  // 테스트 브라우저가 실제로 카카오 주소로 이동하지 않게 막습니다.
  window.addEventListener('click', (event) => event.preventDefault());
  const button = gate.querySelector('a.kakao-login');
  assert.equal(button.querySelector('.btn-spinner'), null);
  await act(async () => button.click());
  assert.ok(button.querySelector('.btn-spinner'), '버튼 오른쪽에 로딩 원을 보여준다');
  assert.match(button.textContent, /카카오 로그인 중/);
  assert.equal(button.getAttribute('aria-disabled'), 'true');
  assert.equal(gate.querySelector('form button[type="submit"]').disabled, true);
});

test('계정 로그인 중에는 버튼 오른쪽에 로딩 표시를 띄우고 버튼을 잠근다', async (t) => {
  const { default: AccountGate } = await import('../src/AccountGate.js');
  let failLogin;
  const requestFn = (path) =>
    path === '/api/login'
      ? new Promise((_, reject) => {
          failLogin = reject;
        })
      : Promise.resolve({ role: null });
  const gate = await mount(t, () => <AccountGate requestFn={requestFn} />);
  const form = gate.querySelector('form');
  form.querySelector('#account-name').value = 'admin';
  form.querySelector('#account-password').value = 'secret';
  await act(async () => form.requestSubmit());
  const submit = form.querySelector('button[type="submit"]');
  assert.equal(submit.disabled, true);
  assert.ok(submit.querySelector('.btn-spinner'));
  assert.match(submit.textContent, /로그인 중/);
  await act(async () => failLogin(new Error('계정 정보가 맞지 않습니다.')));
  assert.equal(submit.disabled, false);
  assert.equal(submit.querySelector('.btn-spinner'), null);
});

test('카카오 로그인이 꺼져 있으면 기존 계정 로그인 폼을 펼쳐 둔다', async (t) => {
  const { default: AccountGate } = await import('../src/AccountGate.js');
  const gate = await mount(t, () => <AccountGate requestFn={async () => ({ role: null })} />);
  assert.equal(gate.querySelector('a.kakao-login'), null);
  assert.equal(gate.querySelector('details.account-admin').open, true);
});

test('첫 공고 데이터를 기다리는 동안 통계·카드 스켈레톤을 보여준다', async (t) => {
  const app = await mount(t, () => <App requestFn={() => new Promise(() => {})} />);
  const busy = app.querySelector('.workspace[aria-busy="true"]');
  assert.ok(busy);
  assert.equal(busy.querySelectorAll('.stats .stat').length, 3);
  assert.equal(busy.querySelectorAll('.cards .sk-card').length, 6);
  assert.match(busy.textContent, /불러오고 있어요/, '화면낭독기에는 로딩 중임을 알린다');
});
test('휴대폰 필터 칩은 시트에서 고른 지역을 바로 적용하고 초기화 칩을 보여준다', async (t) => {
  const { container, w } = await setup(t);
  const bar = container.querySelector('.mobile-filter-bar');
  assert.ok(bar);
  assert.equal(bar.querySelector('.filter-chip--reset'), null);
  const regionChip = [...bar.querySelectorAll('.filter-chip')].find((chip) =>
    chip.textContent.trim().startsWith('지역'),
  );
  await act(async () => regionChip.click());
  const seoul = [...w.document.querySelectorAll('.sheet-option')].find(
    (option) => option.textContent === '서울',
  );
  await act(async () => seoul.click());
  assert.equal(w.document.querySelector('.filter-sheet'), null);
  assert.equal(container.querySelector('#filter-region').value, '서울');
  assert.ok(bar.querySelector('.filter-chip--all .filter-chip-count').textContent === '1');
  await act(async () => bar.querySelector('.filter-chip--reset').click());
  assert.equal(container.querySelector('#filter-region').value, '');
});

test('공고 상세에서 링크를 공유하고 카카오 키가 있으면 카카오톡 공유 버튼을 보여준다', async (t) => {
  const { container, w } = await setup(t, { live: true });
  await act(async () => container.querySelector('.card-title').click());
  assert.equal(container.querySelector('.kakao-share'), null);
  const shared = [];
  Object.defineProperty(w.navigator, 'share', {
    value: async (payload) => shared.push(payload),
    configurable: true,
  });
  const button = [...container.querySelectorAll('.share-actions button')].find(
    (b) => b.textContent === '공고 공유하기',
  );
  await act(async () => button.click());
  assert.equal(shared.length, 1);
  assert.equal(shared[0].url, 'http://localhost:4310/?notice=applyhome-live-test');
  assert.equal(shared[0].title, '수집된 실제 공고 테스트');
});

test('카카오 JavaScript 키 meta가 있으면 카카오톡 공유 버튼을 함께 보여준다', async (t) => {
  const { container, w } = await setup(t, { live: true });
  const meta = w.document.createElement('meta');
  meta.setAttribute('name', 'kakao-js-key');
  meta.setAttribute('content', '0123456789abcdef0123456789abcdef');
  w.document.head.append(meta);
  await act(async () => container.querySelector('.card-title').click());
  assert.ok(container.querySelector('.kakao-share').textContent.includes('카카오톡 공유'));
  assert.ok(container.textContent.includes('링크 공유'));
});

test('알림 공개키가 없으면 새 공고 알림 버튼을 숨긴다', async (t) => {
  const { container } = await setup(t, { readOnly: true });
  assert.equal(container.querySelector('.notify-button'), null);
});

test('알림을 지원하지 않는 브라우저에서는 설치·브라우저 안내를 보여준다', async (t) => {
  const { container } = await setup(t, { readOnly: true, pushKey: 'BPublicKey' });
  await act(async () => container.querySelector('.notify-button').click());
  assert.ok(container.textContent.includes('이 브라우저에서는 알림을 받을 수 없어요'));
});

test('새 공고 알림 받기는 권한 허용 후 구독을 서버에 저장하고 끌 수 있다', async (t) => {
  const key =
    'BOrd0jW2vAvC3kQiM4Pd5eEb2zA0n3m7DXJmJ3TXVUvVkzeSKY8E0yOmJwXJcTdNkM6dJ3a3l6UoXBGx1UR8MdA';
  let subscription = null;
  const subscribed = [];
  const { container, calls } = await setup(t, {
    readOnly: true,
    pushKey: key,
    beforeRender: (w) => {
      const pushManager = {
        getSubscription: async () => subscription,
        subscribe: async (options) => {
          subscribed.push(options);
          subscription = {
            endpoint: 'https://fcm.googleapis.com/fcm/send/test',
            toJSON: () => ({ endpoint: 'https://fcm.googleapis.com/fcm/send/test', keys: {} }),
            unsubscribe: async () => {
              subscription = null;
              return true;
            },
          };
          return subscription;
        },
      };
      const registration = { pushManager, active: { state: 'activated' } };
      Object.defineProperty(w, 'isSecureContext', { value: true, configurable: true });
      Object.defineProperty(w, 'PushManager', { value: function () {}, configurable: true });
      Object.defineProperty(w, 'Notification', {
        value: { permission: 'default', requestPermission: async () => 'granted' },
        configurable: true,
      });
      Object.defineProperty(w.navigator, 'serviceWorker', {
        value: { ready: Promise.resolve(registration), getRegistration: async () => registration },
        configurable: true,
      });
    },
  });
  await act(async () => container.querySelector('.notify-button').click());
  const enable = [...container.querySelectorAll('.push-settings button')].find(
    (b) => b.textContent === '새 공고 알림 받기',
  );
  await act(async () => enable.click());
  assert.equal(subscribed[0].userVisibleOnly, true);
  assert.equal(subscribed[0].applicationServerKey.length, 65);
  const saved = calls.find((call) => call.path === '/api/push/subscription');
  assert.equal(saved.method, 'POST');
  assert.equal(saved.body.subscription.endpoint, 'https://fcm.googleapis.com/fcm/send/test');
  assert.ok(container.textContent.includes('알림 켜짐'));
  const disable = [...container.querySelectorAll('.push-settings button')].find(
    (b) => b.textContent === '알림 끄기',
  );
  await act(async () => disable.click());
  const removed = calls.filter((call) => call.path === '/api/push/subscription').at(-1);
  assert.equal(removed.method, 'DELETE');
  assert.equal(removed.body.endpoint, 'https://fcm.googleapis.com/fcm/send/test');
  assert.equal(subscription, null);
  assert.ok(container.textContent.includes('알림 꺼짐'));
});

test('휴대폰이 알림 주소를 주지 않으면 설정 중에 멈추지 않고 단계와 함께 안내한다', async (t) => {
  const key =
    'BOrd0jW2vAvC3kQiM4Pd5eEb2zA0n3m7DXJmJ3TXVUvVkzeSKY8E0yOmJwXJcTdNkM6dJ3a3l6UoXBGx1UR8MdA';
  const { container, calls } = await setup(t, {
    readOnly: true,
    pushKey: key,
    beforeRender: (w) => {
      const registration = {
        active: { state: 'activated' },
        pushManager: {
          getSubscription: async () => null,
          subscribe: async () => {
            throw Object.assign(new Error('push service error'), { name: 'AbortError' });
          },
        },
      };
      Object.defineProperty(w, 'isSecureContext', { value: true, configurable: true });
      Object.defineProperty(w, 'PushManager', { value: function () {}, configurable: true });
      Object.defineProperty(w, 'Notification', {
        value: { permission: 'default', requestPermission: async () => 'granted' },
        configurable: true,
      });
      Object.defineProperty(w.navigator, 'serviceWorker', {
        value: { getRegistration: async () => registration },
        configurable: true,
      });
    },
  });
  await act(async () => container.querySelector('.notify-button').click());
  const enable = [...container.querySelectorAll('.push-settings button')].find(
    (b) => b.textContent === '새 공고 알림 받기',
  );
  await act(async () => enable.click());
  assert.ok(container.textContent.includes('2단계 · AbortError'));
  assert.ok(container.textContent.includes('새 공고 알림 받기'));
  assert.equal(
    calls.some((call) => call.path === '/api/push/subscription'),
    false,
  );
});

function pushBrowser(
  w,
  { userAgent, permission = 'default', request = async () => 'granted', getRegistration = null },
) {
  const registration = {
    active: { state: 'activated' },
    pushManager: { getSubscription: async () => null, subscribe: async () => null },
  };
  Object.defineProperty(w.navigator, 'userAgent', { value: userAgent, configurable: true });
  Object.defineProperty(w, 'isSecureContext', { value: true, configurable: true });
  Object.defineProperty(w, 'PushManager', { value: function () {}, configurable: true });
  Object.defineProperty(w, 'Notification', {
    value: { permission, requestPermission: request },
    configurable: true,
  });
  Object.defineProperty(w.navigator, 'serviceWorker', {
    value: { getRegistration: getRegistration ?? (async () => registration) },
    configurable: true,
  });
}
const galaxyUA =
  'Mozilla/5.0 (Linux; Android 14; SM-S921N) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36';
const chromeUA =
  'Mozilla/5.0 (Linux; Android 14; SM-S921N) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';

test('삼성 인터넷이 허용 창 없이 요청을 막으면 브라우저 상태와 삼성 인터넷 설정 방법을 보여준다', async (t) => {
  const { container, calls } = await setup(t, {
    readOnly: true,
    pushKey: 'BPublicKey',
    beforeRender: (w) => pushBrowser(w, { userAgent: galaxyUA, request: async () => 'denied' }),
  });
  await act(async () => container.querySelector('.notify-button').click());
  const enable = [...container.querySelectorAll('.push-settings button')].find(
    (b) => b.textContent === '새 공고 알림 받기',
  );
  await act(async () => enable.click());
  const guide = container.querySelector('.permission-guide');
  assert.ok(guide.textContent.includes('허용 창을 띄우지 않고'));
  assert.ok(guide.textContent.includes('브라우저: 삼성 인터넷'));
  assert.ok(guide.textContent.includes('알림 권한: 차단됨'));
  assert.ok(guide.textContent.includes('사이트 및 다운로드'));
  assert.ok(guide.textContent.includes('애플리케이션 → 삼성 인터넷'));
  assert.equal(
    calls.some((call) => call.path === '/api/push/subscription'),
    false,
  );
});

test('이미 차단된 Chrome에서는 버튼을 누르기 전에 Chrome 설정 방법을 보여준다', async (t) => {
  const { container } = await setup(t, {
    readOnly: true,
    pushKey: 'BPublicKey',
    beforeRender: (w) => pushBrowser(w, { userAgent: chromeUA, permission: 'denied' }),
  });
  await act(async () => container.querySelector('.notify-button').click());
  const guide = container.querySelector('.permission-guide');
  assert.ok(guide.textContent.includes('알림이 차단되어'));
  assert.ok(guide.textContent.includes('브라우저: Chrome'));
  assert.ok(guide.textContent.includes('조용한 메시지 사용'));
});

test('설치한 Galaxy Chrome 앱에서 서비스 워커가 응답하지 않아도 설정 중에 멈추지 않는다', async (t) => {
  let calls = 0;
  const { container } = await setup(t, {
    readOnly: true,
    pushKey: 'BPublicKey',
    beforeRender: (w) =>
      pushBrowser(w, {
        userAgent: chromeUA,
        permission: 'granted',
        // 첫 확인은 답하지만, 알림 받기를 누른 뒤의 등록 조회는 영원히 응답하지 않는 휴대폰을 흉내 냅니다.
        getRegistration: () => (++calls === 1 ? Promise.resolve(undefined) : new Promise(() => {})),
      }),
  });
  await act(async () => container.querySelector('.notify-button').click());
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const enable = [...container.querySelectorAll('.push-settings button')].find(
    (b) => b.textContent === '새 공고 알림 받기',
  );
  await act(async () => enable.click());
  assert.ok(container.textContent.includes('설정 중…'));
  await act(async () => t.mock.timers.tick(15_000));
  assert.ok(container.textContent.includes('(1단계)'));
  assert.ok(container.textContent.includes('새 공고 알림 받기'));
  assert.ok(container.querySelector('.push-version').textContent.startsWith('앱 버전'));
});

test('Android에서 알림 받기 전에 휴대폰·Chrome 알림 설정 순서를 먼저 보여준다', async (t) => {
  const { container } = await setup(t, {
    readOnly: true,
    pushKey: 'BPublicKey',
    beforeRender: (w) => pushBrowser(w, { userAgent: chromeUA }),
  });
  await act(async () => container.querySelector('.notify-button').click());
  const guide = container.querySelector('.setup-guide');
  assert.ok(guide.textContent.includes('설정 → 애플리케이션 → Chrome'));
  assert.ok(guide.textContent.includes('사이트 설정 → 알림'));
  assert.ok(guide.textContent.includes('바탕화면 바로가기'));
});

test('이미 알림을 허용한 Android에서는 사전 설정 안내를 숨긴다', async (t) => {
  const { container } = await setup(t, {
    readOnly: true,
    pushKey: 'BPublicKey',
    beforeRender: (w) => pushBrowser(w, { userAgent: chromeUA, permission: 'granted' }),
  });
  await act(async () => container.querySelector('.notify-button').click());
  assert.equal(container.querySelector('.setup-guide'), null);
});

test('허용 창이 보이지 않아 기다리는 중에도 멈추기로 바로 빠져나올 수 있다', async (t) => {
  const { container } = await setup(t, {
    readOnly: true,
    pushKey: 'BPublicKey',
    beforeRender: (w) =>
      pushBrowser(w, { userAgent: chromeUA, request: () => new Promise(() => {}) }),
  });
  await act(async () => container.querySelector('.notify-button').click());
  const enable = [...container.querySelectorAll('.push-settings button')].find(
    (b) => b.textContent === '새 공고 알림 받기',
  );
  await act(async () => enable.click());
  assert.ok(container.textContent.includes('설정 중… 0초'));
  await act(async () => container.querySelector('.push-cancel').click());
  assert.ok(container.textContent.includes('설정을 멈췄어요'));
  assert.ok(container.textContent.includes('새 공고 알림 받기'));
  assert.equal(container.querySelector('.push-cancel'), null);
});
