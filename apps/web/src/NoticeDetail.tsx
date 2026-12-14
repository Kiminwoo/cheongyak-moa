import React, { useEffect, useState } from 'react';
import type {
  MatchedNotice,
  RequestFn,
  RegionStats as RegionStatsData,
} from '@cheongyak-moa/contracts';
import { LinesSkeleton } from './Skeleton.js';
import { matchLabels, dateTime, downloadCalendar } from './lib.js';
import NoticeDataQuality from './NoticeDataQuality.js';
import PreferenceDetails from './PreferenceDetails.js';
import NoticeResults from './NoticeResults.js';
import SupplyPrices from './SupplyPrices.js';
import RegionStats from './RegionStats.js';
import MarketTrades from './MarketTrades.js';
import RegulatedArea from './RegulatedArea.js';
import { ShareActions } from './Share.js';

interface NoticeActions {
  readOnly?: boolean;
  notice: MatchedNotice;
  onFavorite: (id: string) => void;
  pending: boolean;
  offline: boolean;
}

export function NoticeDetail({
  notice: n,
  onClose,
  onFavorite,
  pending,
  offline,
  requestFn,
  readOnly,
  regionStats,
  onMessage,
}: NoticeActions & {
  onClose: () => void;
  onMessage?: (message: string) => void;
  requestFn: RequestFn;
  regionStats?: RegionStatsData;
}) {
  const [versions, setVersions] = useState<{ version: number; createdAt: string }[] | null>(null),
    [error, setError] = useState('');
  useEffect(() => {
    if (readOnly) return;
    const controller = new AbortController();
    requestFn<{ version: number; createdAt: string }[]>(
      `/api/versions/${encodeURIComponent(n.id)}`,
      { signal: controller.signal },
    )
      .then(setVersions)
      .catch((e) => {
        if (!(e instanceof Error && e.name === 'AbortError'))
          setError('이력을 불러오지 못했습니다.');
      });
    return () => controller.abort();
  }, [n.id, requestFn, readOnly]);
  const m = n.match,
    items = [
      ['공급 지역', `${n.region} ${n.city}`],
      ['공급유형', n.subtype],
      ['접수 시작', n.starts || '원문 확인'],
      ['접수 마감', n.deadline || '원문 확인'],
      ['공급물량', n.units == null ? '원문 확인' : `${n.units}세대`],
      ['당첨 발표', n.winnerDate || '원문 확인'],
      ['가격 기준', n.priceBasis],
      ['최근 확인', dateTime(n.lastSeenAt)],
    ];
  return (
    <>
      <div className="dialog-top">
        <div>
          <p className="eyebrow">
            {n.isDemo
              ? 'DEMO NOTICE'
              : n.provenance?.method === 'file-import'
                ? 'FILE IMPORT · UNVERIFIED'
                : n.provenance?.method === 'web'
                  ? 'OFFICIAL BOARD · UNREVIEWED'
                  : 'OFFICIAL API · UNREVIEWED'}
          </p>
          <h2>{n.title}</h2>
        </div>
        <button className="close-dialog" aria-label="닫기" onClick={onClose}>
          ×
        </button>
      </div>
      <p className="dialog-description">
        {n.address} · {n.source} · 버전 {n.version}
      </p>
      <div className="detail-alert">{n.description}</div>
      <div className="detail-grid">
        {items.map(([k, v]) => (
          <div className="detail-item" key={k}>
            <span>{k}</span>
            <strong>{v}</strong>
          </div>
        ))}
      </div>
      <NoticeDataQuality notice={n} />
      <SupplyPrices notice={n} />
      {n.aptResults && (
        <NoticeResults
          results={n.aptResults}
          apt={n.operation === undefined || n.operation === 'getAPTLttotPblancDetail'}
        />
      )}
      <RegulatedArea notice={n} />
      <MarketTrades trades={n.marketTrades} />
      <MarketTrades trades={n.presaleTrades} kind="presale" />
      <RegionStats stats={regionStats} region={n.region} />
      <PreferenceDetails assessment={m.preference} />
      <section className="detail-section">
        <h3>{matchLabels[m.status]}</h3>
        <ul>
          {[...m.failed, ...m.missing.map((x) => `${x} 입력이 필요합니다.`), ...m.reasons].map(
            (r, i) => (
              <li key={i}>{r}</li>
            ),
          )}
        </ul>
        <p>
          {m.basisDate && `비교 기준일: ${m.basisDate}. `}실제 자격은 세대·거주·통장·소득·자산·당첨
          이력 등 해당 공고의 모든 조건을 확인해야 합니다.
        </p>
      </section>
      {n.rules.length > 0 && (
        <section className="detail-section">
          <h3>가상 규칙과 근거</h3>
          {n.rules.map((r, i) => (
            <p key={i}>{r.evidence}</p>
          ))}
        </section>
      )}
      {!readOnly && (
        <section className="detail-section">
          <h3>원본과 변경 이력</h3>
          {error || versions ? (
            <p>
              {error ||
                versions!.map((v) => `v${v.version} · ${dateTime(v.createdAt)}`).join(' / ')}
            </p>
          ) : (
            <LinesSkeleton label="변경 이력을 확인하고 있어요" lines={1} />
          )}
        </section>
      )}
      <div className="detail-actions">
        {n.sourceUrl ? (
          <a className="primary" href={n.sourceUrl} target="_blank" rel="noopener noreferrer">
            공식 공고 확인 ↗
          </a>
        ) : (
          <span className="helper">가상 공고에는 실제 신청 링크가 없습니다.</span>
        )}
        <button
          className="secondary"
          disabled={pending || offline}
          onClick={() => onFavorite(n.id)}
        >
          {n.favorite ? '관심 해제' : '관심 공고 저장'}
        </button>
        {n.starts && n.deadline && (
          <button className="secondary" onClick={() => downloadCalendar(n)}>
            일정 파일 받기
          </button>
        )}
      </div>
      {!n.isDemo && onMessage && <ShareActions notice={n} onMessage={onMessage} />}
    </>
  );
}
