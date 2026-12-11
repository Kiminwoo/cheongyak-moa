import React, { useEffect, useRef, useState } from 'react';
import type { View, Filters, FilterChange, Profile } from '@cheongyak-moa/contracts';
import { typeLabels, money } from './lib.js';
import { Modal } from './Modal.js';
import { BellIcon } from './PushNotifications.js';

interface NavigationProps {
  readOnly?: boolean;
  view: View;
  onNavigate: (view: View) => void;
  favoriteCount: number;
}
interface SidebarProps {
  readOnly?: boolean;
  profile: Profile;
  regions: string[];
  filters: Filters;
  onFilter: FilterChange;
  onReset: () => void;
  onProfile: () => void;
  onSources: () => void;
}

export const navigation: [View, string, string][] = [
  ['matching', '맞춤 청약', '⌂'],
  ['all', '전체 청약', '▦'],
  ['calendar', '캘린더', '▤'],
  ['favorites', '관심 청약', '♡'],
];

export function Header({
  view,
  onNavigate,
  favoriteCount,
  onInstall,
  onNotifications,
  installed,
  readOnly,
  account,
}: NavigationProps & {
  onInstall?: () => void;
  onNotifications?: () => void;
  installed: boolean;
  account?: { role: 'admin' | 'client'; name?: string; logout: () => void };
}) {
  return (
    <header className="header">
      <div className="header-inner">
        <a className="brand" href="/" aria-label="청약모아 홈">
          <img src="/favicon.svg" alt="" width="36" height="36" />
          <span>
            청약모아<span className="brand-dot">.</span>
          </span>
        </a>
        <nav className="desktop-nav" aria-label="주 메뉴">
          {navigation
            .filter(([id]) => !readOnly || !['matching', 'favorites'].includes(id))
            .map(([id, label]) => (
              <button
                key={id}
                className={`nav ${view === id ? 'active' : ''}`}
                aria-current={view === id ? 'page' : undefined}
                onClick={() => onNavigate(id)}
              >
                {label}
                {id === 'favorites' && <span>{favoriteCount}</span>}
              </button>
            ))}
        </nav>
        <div className="header-actions">
          {account && (
            <button className="local-chip account-logout" onClick={account.logout}>
              <span>{account.name ?? (account.role === 'admin' ? '관리자' : '고객')} ·</span>{' '}
              로그아웃
            </button>
          )}
          {onNotifications && (
            <button className="install-button notify-button" onClick={onNotifications}>
              <span className="action-text">새 공고 알림</span>{' '}
              <span aria-hidden="true">
                <BellIcon />
              </span>
            </button>
          )}
          {onInstall && (
            <button className="install-button" onClick={onInstall}>
              <span className="action-text">{installed ? '앱 사용 안내' : '앱 설치 안내'}</span>{' '}
              <span aria-hidden="true">↧</span>
            </button>
          )}
          <button
            className="local-chip"
            onClick={() => onNavigate('sources')}
            aria-label="데이터 연결 현황"
          >
            <span className="live-dot" />
            데이터 현황 <span aria-hidden="true">↗</span>
          </button>
        </div>
      </div>
    </header>
  );
}

export function MobileNavigation({ view, onNavigate, favoriteCount, readOnly }: NavigationProps) {
  return (
    <nav className="mobile-nav" aria-label="모바일 주 메뉴">
      {navigation
        .filter(([id]) => !readOnly || !['matching', 'favorites'].includes(id))
        .map(([id, label, icon]) => (
          <button
            key={id}
            className={view === id ? 'active' : ''}
            aria-current={view === id ? 'page' : undefined}
            onClick={() => onNavigate(id)}
          >
            <span className="mobile-nav-icon" aria-hidden="true">
              {icon}
              {id === 'favorites' && favoriteCount > 0 && <small>{favoriteCount}</small>}
            </span>
            {label}
          </button>
        ))}
    </nav>
  );
}

export function Hero({ onProfile, readOnly }: { onProfile: () => void; readOnly?: boolean }) {
  return (
    <section className="hero" aria-labelledby="hero-title">
      <div className="hero-copy">
        <p className="eyebrow">
          <span /> 나의 다음 집을 만나는 곳
        </p>
        <h1 id="hero-title">
          흩어진 청약을 모아,
          <br />
          내게 맞는 기회로.
        </h1>
        <p className="hero-description">
          지역부터 예산, 나의 조건까지.
          <br />
          여러 기관의 청약을 한곳에서 차근차근 살펴보세요.
        </p>
        {!readOnly && (
          <button className="hero-link" onClick={onProfile}>
            내 조건 설정하기 <span aria-hidden="true">↗</span>
          </button>
        )}
      </div>
      <div className="hero-art" aria-hidden="true">
        <svg viewBox="0 0 600 300" fill="none">
          <circle cx="411" cy="79" r="47" fill="#d8e9ae" />
          <path
            d="M52 258C126 198 194 231 260 202c67-29 145 11 194-21 50-33 103-11 144 11v108H52Z"
            fill="#deeadb"
          />
          <path d="m95 120 62-33 64 33v146H95Z" fill="#a8c4b5" />
          <path d="m157 87 64 33v146h-64Z" fill="#8eaf9e" />
          <path
            d="m128 137 13-6v22l-13 6zm0 42 13-6v22l-13 6zm0 42 13-6v22l-13 6z"
            fill="#eef4d9"
          />
          <path d="m210 68 78-35 88 35v201H210Z" fill="#f1f2df" />
          <path d="m288 33 88 35v201h-88Z" fill="#c9d9c4" />
          <path
            d="M235 93h18v23h-18zm0 43h18v23h-18zm0 43h18v23h-18zm0 43h18v23h-18z"
            fill="#6c9a83"
          />
          <path
            d="M309 93h18v23h-18zm0 43h18v23h-18zm0 43h18v23h-18zm35-86h12v23h-12zm0 43h12v23h-12zm0 43h12v23h-12z"
            fill="#96b29b"
          />
          <path d="m360 151 65-39 67 39v117H360Z" fill="#608d76" />
          <path d="m425 112 67 39v117h-67Z" fill="#3d735b" />
          <path
            d="m382 166 17-8v22l-17 8zm0 39 17-8v22l-17 8zm57-39 14 7v21l-14-7zm0 39 14 7v21l-14-7z"
            fill="#e2e8be"
          />
          <path d="M73 269h462" stroke="#71937e" strokeWidth="2" strokeLinecap="round" />
          <path d="M87 261v-52m423 52v-72" stroke="#47725a" strokeWidth="4" />
          <ellipse cx="87" cy="201" rx="23" ry="35" fill="#789c76" />
          <ellipse cx="510" cy="190" rx="28" ry="39" fill="#9bb687" />
          <path d="M63 269c0-20 23-28 39-8m377 8c0-23 23-32 39-12" fill="#547c5c" />
          <path
            d="M392 38h14m-7-7v14M180 59h10m-5-5v10"
            stroke="#7a9a72"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </svg>
        <div className="art-caption">
          <span>⌂</span> 새로운 시작은, 좋은 정보에서
        </div>
      </div>
    </section>
  );
}

export function DataNotice({
  mode,
  liveCount,
  onSources,
}: {
  mode: Filters['dataMode'];
  liveCount: number;
  onSources: () => void;
}) {
  return (
    <div className="data-notice">
      <span className="notice-mark" aria-hidden="true">
        i
      </span>
      <p>
        {mode === 'live' ? (
          <>
            <strong>수집·가져온 공고 {liveCount}건을 보고 있어요.</strong> API 수집과 파일 자료를
            구분해 데이터 현황에서 확인하세요.
          </>
        ) : mode === 'both' ? (
          <>
            <strong>공식 공고와 예시 공고를 함께 보고 있어요.</strong> 예시 표시는 실제 모집공고가
            아닙니다.
          </>
        ) : (
          <>
            <strong>현재 예시 데이터로 둘러보고 있어요.</strong> 실제 공고가 아닌 화면·매칭 검증용
            자료입니다.
          </>
        )}
      </p>
      <button onClick={onSources} aria-label="데이터 연결 현황">
        데이터 연결 현황 <span aria-hidden="true">→</span>
      </button>
    </div>
  );
}

export function Sidebar({
  profile,
  regions,
  filters,
  onFilter,
  onReset,
  onProfile,
  onSources,
  readOnly,
}: SidebarProps) {
  const entries = [
    ['관심 지역', profile.regions?.join(' · ') || '전국'],
    ['주거유형', profile.types?.map((t) => typeLabels[t]).join(' · ') || '모든 유형'],
    ['분양 예산', profile.saleBudget == null ? '아직 입력 전' : money(profile.saleBudget * 10000)],
    [
      '임대 보증금',
      profile.depositBudget == null ? '아직 입력 전' : money(profile.depositBudget * 10000),
    ],
  ];
  return (
    <aside className="sidebar" aria-label="나의 조건과 검색 필터">
      {!readOnly && (
        <>
          <div className="side-heading">
            <div>
              <p className="eyebrow">MY CONDITIONS</p>
              <h2>나의 청약 조건</h2>
            </div>
            <span className="round-icon" aria-hidden="true">
              ⌁
            </span>
          </div>
          <div
            id="profile-summary"
            className={Object.keys(profile).length ? undefined : 'empty-profile'}
          >
            <div className="summary-items">
              {entries.map(([label, value]) => (
                <div className="summary-item" key={label}>
                  <span>{label}</span>
                  <strong>{value}</strong>
                </div>
              ))}
            </div>
          </div>
          <button className="primary full" onClick={onProfile}>
            {Object.keys(profile).length ? '내 조건 수정하기' : '내 조건 설정하기'}{' '}
            <span aria-hidden="true">＋</span>
          </button>
          <p className="side-footnote">
            조건을 입력할수록
            <br />
            추천 이유를 자세히 알려드려요.
          </p>
        </>
      )}
      <MobileFilterBar
        readOnly={readOnly}
        regions={regions}
        filters={filters}
        onFilter={onFilter}
        onReset={onReset}
        onProfile={onProfile}
      />
      <div id="search-filters" className="filter-section">
        <div className="side-divider" />
        <label className="field-label" htmlFor="filter-region">
          공급 지역
        </label>
        <select
          id="filter-region"
          value={filters.region}
          onChange={(e) => onFilter('region', e.target.value)}
        >
          <option value="">전국 모든 지역</option>
          {regions.map((r) => (
            <option key={r}>{r}</option>
          ))}
        </select>
        <label className="field-label" htmlFor="filter-type">
          주거유형
        </label>
        <select
          id="filter-type"
          value={filters.type}
          onChange={(e) => onFilter('type', e.target.value as Filters['type'])}
        >
          <option value="">모든 주거유형</option>
          {Object.entries(typeLabels).map(([v, label]) => (
            <option key={v} value={v}>
              {label}
            </option>
          ))}
        </select>
        <label className="field-label" htmlFor="filter-data">
          데이터 구분
        </label>
        <select
          id="filter-data"
          value={filters.dataMode}
          onChange={(e) => onFilter('dataMode', e.target.value as Filters['dataMode'])}
        >
          <option value="demo">예시 공고</option>
          <option value="live">수집·가져온 공고</option>
          <option value="both">전체 · 예시 포함</option>
        </select>
        <button className="reset-button" onClick={onReset}>
          ↻ 검색 필터 초기화
        </button>
        <label className="check-label">
          <input
            type="checkbox"
            checked={filters.excludeMismatch}
            onChange={(e) => onFilter('excludeMismatch', e.target.checked)}
          />{' '}
          선호 조건 불일치 제외
        </label>
        <p className="helper">금액·지역 미확인 공고는 확인 대상으로 남깁니다.</p>
      </div>
      <div className="coverage-card">
        <span className="mini-label">조금씩, 더 넓게</span>
        <strong>청약 정보의 빈틈을 줄여요.</strong>
        <p>
          연동 기관과 확인 범위를
          <br />
          투명하게 안내합니다.
        </p>
        <button onClick={onSources}>
          수집 범위 확인 <span aria-hidden="true">↗</span>
        </button>
      </div>
    </aside>
  );
}

type FilterSheet = 'all' | 'region' | 'type' | 'dataMode';
const dataModeLabels: Record<Filters['dataMode'], string> = {
  demo: '예시 공고',
  live: '수집·가져온 공고',
  both: '전체 · 예시 포함',
};

/** 휴대폰: 필터를 한 줄 칩으로 두고, 칩을 누르면 아래에서 선택 시트가 열립니다. */
function MobileFilterBar({
  readOnly,
  regions,
  filters,
  onFilter,
  onReset,
  onProfile,
}: Pick<SidebarProps, 'readOnly' | 'regions' | 'filters' | 'onFilter' | 'onReset' | 'onProfile'>) {
  const [sheet, setSheet] = useState<FilterSheet | null>(null);
  const swipeRef = useSwipeToDismiss(sheet !== null, () => setSheet(null));
  const activeCount =
    (filters.region ? 1 : 0) + (filters.type ? 1 : 0) + (filters.excludeMismatch ? 1 : 0);
  const chip = (id: Exclude<FilterSheet, 'all'>, label: string, active: boolean) => (
    <button
      type="button"
      className={`filter-chip ${active ? 'active' : ''}`}
      aria-haspopup="dialog"
      onClick={() => setSheet(id)}
    >
      {label}
      <span className="filter-chip-caret" aria-hidden="true">
        ▾
      </span>
    </button>
  );
  const option = (selected: boolean, label: string, onSelect: () => void) => (
    <button
      key={label}
      type="button"
      className={`sheet-option ${selected ? 'active' : ''}`}
      aria-pressed={selected}
      onClick={() => {
        onSelect();
        // 한 항목만 고르는 시트는 선택 즉시 닫아 결과로 돌아갑니다.
        if (sheet !== 'all') setSheet(null);
      }}
    >
      {label}
    </button>
  );
  const show = (id: Exclude<FilterSheet, 'all'>) => sheet === 'all' || sheet === id;
  return (
    <div className="mobile-filter-bar" role="toolbar" aria-label="검색 필터">
      <button
        type="button"
        className={`filter-chip filter-chip--all ${activeCount ? 'active' : ''}`}
        aria-haspopup="dialog"
        aria-label={activeCount ? `전체 필터, ${activeCount}개 적용 중` : '전체 필터'}
        onClick={() => setSheet('all')}
      >
        <span aria-hidden="true">☰</span> 필터
        {activeCount > 0 && <span className="filter-chip-count">{activeCount}</span>}
      </button>
      {!readOnly && (
        <button type="button" className="filter-chip" onClick={onProfile}>
          내 조건
        </button>
      )}
      {chip('region', filters.region || '지역', Boolean(filters.region))}
      {chip('type', filters.type ? typeLabels[filters.type] : '주거유형', Boolean(filters.type))}
      {chip('dataMode', dataModeLabels[filters.dataMode], false)}
      {!readOnly && (
        <button
          type="button"
          className={`filter-chip ${filters.excludeMismatch ? 'active' : ''}`}
          aria-pressed={filters.excludeMismatch}
          onClick={() => onFilter('excludeMismatch', !filters.excludeMismatch)}
        >
          불일치 제외
        </button>
      )}
      {activeCount > 0 && (
        <button type="button" className="filter-chip filter-chip--reset" onClick={onReset}>
          ↻ 초기화
        </button>
      )}
      {sheet && (
        <Modal variant="sheet" label="검색 필터" onClose={() => setSheet(null)}>
          <div className="filter-sheet" ref={swipeRef}>
            <div className="filter-sheet-head">
              <span className="sheet-grabber" aria-hidden="true" />
              <h2>
                {sheet === 'region'
                  ? '공급 지역'
                  : sheet === 'type'
                    ? '주거유형'
                    : sheet === 'dataMode'
                      ? '데이터 구분'
                      : '검색 필터'}
              </h2>
            </div>
            {show('region') && (
              <section aria-label="공급 지역">
                {sheet === 'all' && <h3>공급 지역</h3>}
                <div className="sheet-options">
                  {option(!filters.region, '전국', () => onFilter('region', ''))}
                  {regions.map((r) => option(filters.region === r, r, () => onFilter('region', r)))}
                </div>
              </section>
            )}
            {show('type') && (
              <section aria-label="주거유형">
                {sheet === 'all' && <h3>주거유형</h3>}
                <div className="sheet-options">
                  {option(!filters.type, '모든 유형', () => onFilter('type', ''))}
                  {(Object.entries(typeLabels) as [Filters['type'], string][]).map(([v, label]) =>
                    option(filters.type === v, label, () => onFilter('type', v)),
                  )}
                </div>
              </section>
            )}
            {show('dataMode') && (
              <section aria-label="데이터 구분">
                {sheet === 'all' && <h3>데이터 구분</h3>}
                <div className="sheet-options">
                  {(Object.entries(dataModeLabels) as [Filters['dataMode'], string][]).map(
                    ([v, label]) =>
                      option(filters.dataMode === v, label, () => onFilter('dataMode', v)),
                  )}
                </div>
              </section>
            )}
            {sheet === 'all' && !readOnly && (
              <label className="check-label sheet-check">
                <input
                  type="checkbox"
                  checked={filters.excludeMismatch}
                  onChange={(e) => onFilter('excludeMismatch', e.target.checked)}
                />{' '}
                선호 조건 불일치 제외
              </label>
            )}
            <div className="filter-sheet-actions">
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  onReset();
                  setSheet(null);
                }}
              >
                초기화
              </button>
              <button type="button" className="primary" onClick={() => setSheet(null)}>
                결과 보기
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

/** 바텀 시트를 아래로 끌어내리면 닫습니다. 손잡이·제목은 언제나, 본문은 맨 위까지 스크롤된 상태에서만 끌립니다. */
function useSwipeToDismiss(open: boolean, onDismiss: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  const dismiss = useRef(onDismiss);
  dismiss.current = onDismiss;
  useEffect(() => {
    const content = ref.current;
    const dialog = content?.closest('dialog');
    if (!open || !content || !dialog) return;
    let startY = 0,
      startTime = 0,
      offset = 0,
      tracking = false,
      dragging = false;
    const setOffset = (value: number, animate: boolean) => {
      offset = value;
      dialog.style.transition = animate ? 'transform var(--duration) var(--ease)' : 'none';
      dialog.style.transform = value ? `translateY(${value}px)` : '';
    };
    const onStart = (event: TouchEvent) => {
      if (event.touches.length !== 1) return;
      const fromHandle =
        event.target instanceof Element && event.target.closest('.filter-sheet-head');
      tracking = Boolean(fromHandle) || dialog.scrollTop <= 0;
      dragging = false;
      startY = event.touches[0].clientY;
      startTime = event.timeStamp;
    };
    const onMove = (event: TouchEvent) => {
      if (!tracking) return;
      const delta = event.touches[0].clientY - startY;
      if (!dragging) {
        // 위로 미는 동작은 평소처럼 본문 스크롤에 맡깁니다.
        if (delta <= 0) {
          tracking = false;
          return;
        }
        dragging = true;
      }
      event.preventDefault();
      setOffset(Math.max(0, delta), false);
    };
    const onEnd = (event: TouchEvent) => {
      if (!dragging) return;
      tracking = dragging = false;
      const velocity = offset / Math.max(1, event.timeStamp - startTime);
      if (offset > Math.min(120, dialog.offsetHeight * 0.25) || velocity > 0.6) {
        setOffset(dialog.offsetHeight, true);
        window.setTimeout(() => dismiss.current(), 180);
      } else setOffset(0, true);
    };
    content.addEventListener('touchstart', onStart, { passive: true });
    content.addEventListener('touchmove', onMove, { passive: false });
    content.addEventListener('touchend', onEnd);
    content.addEventListener('touchcancel', onEnd);
    return () => {
      content.removeEventListener('touchstart', onStart);
      content.removeEventListener('touchmove', onMove);
      content.removeEventListener('touchend', onEnd);
      content.removeEventListener('touchcancel', onEnd);
      dialog.style.transform = '';
      dialog.style.transition = '';
    };
  }, [open]);
  return ref;
}
