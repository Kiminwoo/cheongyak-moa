import React from 'react';
import { rentalTerms } from '@cheongyak-moa/contracts';
import type { View, Filters, FilterChange, MatchedNotice } from '@cheongyak-moa/contracts';
import type { RefObject } from 'react';
import { matchLabels, money, shortDate, statusChip } from './lib.js';
import { preferenceLabels } from './PreferenceDetails.js';
import { supplyPriceText } from './SupplyPrices.js';

interface NoticeActions {
  readOnly?: boolean;
  notice: MatchedNotice;
  onFavorite: (id: string) => void;
  pending: boolean;
  offline: boolean;
}

export function Stats({
  notices,
  favoriteCount,
  openOnly,
  onOpenToggle,
}: {
  notices: MatchedNotice[];
  favoriteCount: number;
  openOnly: boolean;
  onOpenToggle: () => void;
}) {
  const entries = [
    ['살펴볼 청약', notices.length, '⌂'],
    ['지금 접수 중', notices.filter((n) => n.match.stage === 'open').length, '◷'],
    ['내가 저장한 청약', favoriteCount, '♡'],
  ];
  return (
    <div className="stats">
      {entries.map(([label, count, icon], i) => {
        const content = (
          <>
            <div>
              <span className="stat-label">{label}</span>
              <strong>
                {count}
                <small>건</small>
              </strong>
            </div>
            <span className="stat-icon" aria-hidden="true">
              {icon}
            </span>
          </>
        );
        return i === 1 ? (
          <button
            key={label}
            type="button"
            className={`stat highlight stat-action ${openOnly ? 'selected' : ''}`}
            aria-pressed={openOnly}
            onClick={onOpenToggle}
          >
            {content}
          </button>
        ) : (
          <div className="stat" key={label}>
            {content}
          </div>
        );
      })}
    </div>
  );
}

export function ListingTools({
  filters,
  onFilter,
  count,
  searchRef,
}: {
  filters: Filters;
  onFilter: FilterChange;
  count: number;
  searchRef: RefObject<HTMLInputElement | null>;
}) {
  return (
    <div>
      <div className="search-row">
        <label className="search-box">
          <span aria-hidden="true">⌕</span>
          <input
            ref={searchRef}
            type="search"
            value={filters.search}
            onChange={(e) => onFilter('search', e.target.value)}
            placeholder="지역·단지명·유형 검색"
            aria-label="공고 검색"
          />
          <kbd>/</kbd>
        </label>
        <select
          value={filters.sort}
          onChange={(e) => onFilter('sort', e.target.value as Filters['sort'])}
          aria-label="정렬 방식"
        >
          <option value="recommended">추천순</option>
          <option value="deadline">마감 임박순</option>
          <option value="recent">최신 공고순</option>
        </select>
      </div>
      <div className="list-toolbar">
        {filters.openOnly && (
          <button
            className="pill active"
            aria-label="접수 중 필터 해제"
            onClick={() => onFilter('openOnly', false)}
          >
            지금 접수 중만 보기 ×
          </button>
        )}
        <div className="filter-pills" aria-label="자격 점검 상태">
          {(
            [
              ['', '전체'],
              ['demo-match', '예시 조건 일치'],
              ['missing', '추가 입력 필요'],
              ['review', '공고 확인 필요'],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              className={`pill ${filters.status === value ? 'active' : ''}`}
              aria-pressed={filters.status === value}
              onClick={() => onFilter('status', value)}
            >
              {label}
            </button>
          ))}
        </div>
        <span id="result-count">총 {count}건</span>
      </div>
    </div>
  );
}

export function NoticeCard({
  notice: n,
  today,
  onDetail,
  onFavorite,
  pending,
  offline,
}: NoticeActions & { today: string; onDetail: (id: string) => void }) {
  const m = n.match,
    reason =
      m.failed[0] || (m.missing.length ? `${m.missing.join(' · ')}를 입력해 주세요` : m.reasons[0]);
  const cls =
    m.status === 'review' || m.status === 'missing'
      ? 'review'
      : m.status === 'ineligible'
        ? 'ineligible'
        : '';
  const chip = statusChip(n, today);
  const terms = rentalTerms(n);
  // 조건을 아직 입력하지 않았으면 모든 카드에 같은 큰 안내 상자 대신 한 줄만 보여줍니다.
  const unset = m.preference.state === 'unset' && (m.status === 'review' || m.status === 'missing');
  return (
    <article className="card">
      <div className="card-top">
        <span className={`status-chip ${chip.tone}`}>{chip.label}</span>
        <span
          className={`badge ${n.type === 'rental' ? 'green' : n.type === 'officetel' ? 'blue' : 'amber'}`}
        >
          {n.subtype}
        </span>
        <span className="badge gray">
          {n.isDemo ? '예시' : n.provenance?.method === 'file-import' ? '파일·미검수' : n.source}
        </span>
      </div>
      <button
        className={`bookmark ${n.favorite ? 'saved' : ''}`}
        disabled={pending || offline}
        onClick={() => onFavorite(n.id)}
        aria-label={`${n.title} ${n.favorite ? '관심 해제' : '관심 저장'}`}
        aria-pressed={n.favorite}
      >
        <svg viewBox="0 0 20 24" fill="none" aria-hidden="true">
          <path
            d="M4 3h12v18l-6-4-6 4V3Z"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
        </svg>
      </button>
      <p className="card-location">
        {n.region}
        {n.city && ` · ${n.city}`}
      </p>
      <h3>
        <button className="card-title" onClick={() => onDetail(n.id)}>
          {n.title}
        </button>
      </h3>
      <div className="card-meta">
        <span>{n.area == null ? '면적 원문 확인' : `${n.area}㎡ ${n.areaBasis || ''}`}</span>
        <span className="meta-dot" />
        <span>{n.units == null ? '물량 원문 확인' : `${n.units.toLocaleString()}세대`}</span>
        <span className="meta-dot" />
        <span>{n.source}</span>
      </div>
      <div className="price-row">
        {n.type === 'rental' ? (
          <>
            <span className="price-label">
              {terms.basis === 'lh-supply' ? '최저 보증금' : '보증금'}
            </span>
            <strong className={`price-main ${terms.depositWon == null ? 'unknown' : ''}`}>
              {money(terms.depositWon)}
            </strong>
            <span className="price-extra">
              / 월 {terms.basis === 'lh-supply' ? '최저 ' : ''}
              {money(terms.monthlyWon)}
            </span>
          </>
        ) : (
          <>
            <span className="price-label">
              {n.pricing?.models.length
                ? n.pricing.basis === 'lh-supply'
                  ? '주택형별 평균분양가'
                  : '주택형별 최고금액'
                : n.isDemo
                  ? '예시 가격'
                  : '공급 가격'}
            </span>
            <strong className={`price-main ${supplyPriceText(n) === money(null) ? 'unknown' : ''}`}>
              {supplyPriceText(n)}
            </strong>
          </>
        )}
      </div>
      {unset ? (
        <p className="match-hint">
          <span aria-hidden="true">◇</span> {matchLabels[m.status]} · 선호 조건을 설정해 주세요
        </p>
      ) : (
        <>
          <p className={`preference-summary ${m.preference.state}`}>
            {preferenceLabels[m.preference.state]}
          </p>
          <div className={`match-box ${cls}`}>
            <div className="match-title">
              <span aria-hidden="true">
                {m.status === 'demo-match' ? '✓' : m.status === 'ineligible' ? '!' : '◇'}
              </span>
              {matchLabels[m.status]}
            </div>
            <p>{reason}</p>
          </div>
        </>
      )}
      <div className="card-bottom">
        <span>
          접수 {shortDate(n.starts)} — {shortDate(n.deadline)}
        </span>
        <button onClick={() => onDetail(n.id)}>
          자세히 <span aria-hidden="true">↗</span>
        </button>
      </div>
    </article>
  );
}

export function EmptyState({
  openOnly,
  live,
  view,
  onSources,
  onReset,
}: {
  openOnly: boolean;
  live: boolean;
  view: View;
  onSources: () => void;
  onReset: () => void;
}) {
  return (
    <div className="empty">
      <span className="empty-icon" aria-hidden="true">
        ⌂
      </span>
      <h3>
        {openOnly
          ? '지금 접수 중인 공고가 없어요'
          : live
            ? '공식 공고를 확인할 준비가 되었어요'
            : view === 'favorites'
              ? '저장한 공고가 없거나 필터 밖에 있어요'
              : '선택한 조건의 공고가 없어요'}
      </h3>
      <p>
        {openOnly
          ? '현재 검색 조건에서 접수 중으로 확인된 공고가 없습니다. 접수 예정·일정 미확인 공고는 포함하지 않습니다.'
          : live
            ? 'API 연결 상태와 수집 범위를 확인하거나 검색 필터를 넓혀보세요.'
            : view === 'favorites'
              ? '공고의 북마크를 눌러 저장하거나 필터를 초기화해 보세요.'
              : '검색어와 필터를 넓혀보세요. 수집 범위 밖의 공고는 결과에 포함되지 않아요.'}
      </p>
      <button className="secondary" onClick={openOnly ? onReset : live ? onSources : onReset}>
        {openOnly ? '접수 중 필터 해제' : live ? '데이터 현황 보기' : '필터 초기화'}
      </button>
    </div>
  );
}
