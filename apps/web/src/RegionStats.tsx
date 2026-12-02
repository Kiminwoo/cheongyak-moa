import React from 'react';
import type { RegionStat, RegionStats as RegionStatsData } from '@cheongyak-moa/contracts';

const number = (value: number | null | undefined, digits = 0) =>
  value == null
    ? '미제공'
    : value.toLocaleString('ko-KR', { maximumFractionDigits: digits, minimumFractionDigits: 0 });
const perSquareMeter = (won: number | null) =>
  won == null ? '미제공' : `${Math.round(won / 10000).toLocaleString('ko-KR')}만원/㎡`;
const quarter = (period: string) => period.replace(/^(\d{4})-Q([1-4])$/, '$1년 $2분기');

function ratio(stat: RegionStat): string {
  if (!stat.applicants || !stat.winners) return '미제공';
  return `${(stat.applicants / stat.winners).toLocaleString('ko-KR', { maximumFractionDigits: 1 })}배`;
}

/** 공고가 속한 시도와 전국의 참고 통계입니다. 개별 공고의 자격·당첨 가능성을 뜻하지 않습니다. */
export default function RegionStats({
  stats,
  region,
}: {
  stats: RegionStatsData | undefined;
  region: string;
}) {
  if (!stats) return null;
  const local = stats.regions[region];
  const national = stats.regions['전국'];
  if (!local && !national) return null;
  const columns = [
    ...(local && region !== '전국' ? ([[region, local]] as const) : []),
    ...(national ? ([['전국', national]] as const) : []),
  ];
  return (
    <section className="detail-section" aria-label="시도별 청약 참고 통계">
      <h3>시도별 청약 참고 통계</h3>
      <p>
        청약홈이 일반공급 접수를 대행한 APT의 시도 단위 공공데이터입니다. 이 공고의 자격·경쟁률·당첨
        가능성을 뜻하지 않으며, 공고 지역이 전국·미확인이면 전국 값만 표시합니다.
      </p>
      <div className="table-scroll">
        <table className="source-table">
          <thead>
            <tr>
              <th>항목</th>
              {columns.map(([name]) => (
                <th key={name}>{name}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>
                신청자÷당첨자
                <br />
                <small>
                  {stats.from}~{stats.to} 모집공고
                </small>
              </td>
              {columns.map(([name, stat]) => (
                <td key={name}>
                  {ratio(stat)}
                  <br />
                  <small>
                    신청 {number(stat.applicants)}명 · 당첨 {number(stat.winners)}명
                  </small>
                </td>
              ))}
            </tr>
            <tr>
              <td>가점제 당첨 가점</td>
              {columns.map(([name, stat]) => (
                <td key={name}>
                  {stat.scores ? (
                    <>
                      <small>{stat.scores.month} 모집공고</small>
                      <ul>
                        {stat.scores.rows.map((row) => (
                          <li key={row.area}>
                            {row.area} · 평균 {number(row.average, 1)} · 최저 {number(row.min)}
                          </li>
                        ))}
                      </ul>
                    </>
                  ) : (
                    '미제공'
                  )}
                </td>
              ))}
            </tr>
            <tr>
              <td>
                ㎡당 평균 분양가
                <br />
                <small>공급면적 기준 · 최고분양가 기준</small>
              </td>
              {columns.map(([name, stat]) => (
                <td key={name}>
                  {stat.pricePerSquareMeter ? (
                    <>
                      <small>{quarter(stat.pricePerSquareMeter.period)}</small>
                      <ul>
                        <li>60㎡ 이하 {perSquareMeter(stat.pricePerSquareMeter.upTo60)}</li>
                        <li>60~85㎡ {perSquareMeter(stat.pricePerSquareMeter.from60To85)}</li>
                        <li>85㎡ 초과 {perSquareMeter(stat.pricePerSquareMeter.over85)}</li>
                      </ul>
                    </>
                  ) : (
                    '미제공'
                  )}
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
      <p>출처: 한국부동산원 청약홈 공공데이터 · 참고 지표</p>
    </section>
  );
}
