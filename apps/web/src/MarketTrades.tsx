import React from 'react';
import type { MarketTradeBand, MarketTrades as MarketTradesData } from '@cheongyak-moa/contracts';
import { money } from './lib.js';

const perSquareMeter = (won: number | null) =>
  won == null ? '미제공' : `${Math.round(won / 10000).toLocaleString('ko-KR')}만원/㎡`;

function Row({ label, band }: { label: string; band: MarketTradeBand }) {
  return (
    <tr>
      <td>{label}</td>
      <td>{band.count.toLocaleString('ko-KR')}건</td>
      <td>{band.count ? perSquareMeter(band.medianPerSquareMeterWon) : '거래 없음'}</td>
      <td>{band.count ? money(band.medianPriceWon) : '거래 없음'}</td>
    </tr>
  );
}

/** 공고 시군구의 최근 아파트 매매 실거래 요약입니다. 이 공고의 분양가 적정성 판단이 아닙니다. */
export default function MarketTrades({ trades }: { trades: MarketTradesData | undefined }) {
  if (!trades) return null;
  return (
    <section className="detail-section" aria-label="주변 아파트 매매 실거래">
      <h3>주변 아파트 매매 실거래 · {trades.area}</h3>
      <p>
        국토교통부 실거래가 공개 자료의 {trades.from}~{trades.to} 계약분(해제 신고 제외)입니다.
        단지·연식·층과 관계없는 시군구 전체 값이라 이 공고의 분양가와 직접 비교할 수 없습니다.
        면적은 전용면적 기준이며, 분양가는 보통 공급면적 기준으로 안내됩니다.
      </p>
      <div className="table-scroll">
        <table className="source-table">
          <thead>
            <tr>
              <th>전용면적</th>
              <th>거래 수</th>
              <th>㎡당 중앙값</th>
              <th>거래가 중앙값</th>
            </tr>
          </thead>
          <tbody>
            <Row label="전체" band={trades.all} />
            <Row label="60㎡ 이하" band={trades.upTo60} />
            <Row label="60~85㎡" band={trades.from60To85} />
            <Row label="85㎡ 초과" band={trades.over85} />
          </tbody>
        </table>
      </div>
      <p>출처: 국토교통부 아파트 매매 실거래가 공개 자료 · 참고 지표</p>
    </section>
  );
}
