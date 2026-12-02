import React from 'react';
import { modelSaleAmounts } from '@cheongyak-moa/contracts';
import type { Notice, SupplyPrice } from '@cheongyak-moa/contracts';
import { money } from './lib.js';

export function supplyPriceText(notice: Notice): string {
  const amounts = modelSaleAmounts(notice);
  if (!amounts.length) return money(notice.priceWon);
  const min = Math.min(...amounts),
    max = Math.max(...amounts);
  return min === max ? money(min) : `${money(min)} ~ ${money(max)}`;
}

function LhSupplyTable({ notice, models }: { notice: Notice; models: SupplyPrice[] }) {
  const rental = notice.type === 'rental';
  const groups = new Set(models.map((model) => model.lh?.group));
  const has = (pick: (model: SupplyPrice) => unknown) =>
    models.some((model) => pick(model) != null);
  const columns = {
    group: groups.size > 1,
    complex: has((model) => model.lh?.complex),
    average: has((model) => model.lh?.averagePriceWon),
    deposit: has((model) => model.lh?.depositWon),
    monthly: has((model) => model.lh?.monthlyWon),
    installment: has((model) => model.lh?.initialInstallmentWon),
  };
  return (
    <section className="detail-section" aria-label="LH 주택형별 공급 정보">
      <h3>LH 주택형별 공급 정보</h3>
      <p>
        {rental
          ? 'LH 공급정보 API의 주택형별 임대조건입니다. 카드의 보증금·월임대료는 주택형 중 각각의 최저값이며 같은 주택형의 조합이 아닐 수 있습니다. 전환보증금·자격별 금액은 원문을 확인해 주세요.'
          : 'LH 공급정보 API의 주택형별 평균분양가격입니다. 층·향·옵션별 실제 금액은 원문을 확인해 주세요.'}
        {columns.group &&
          ' 자료 구분 번호는 API 응답의 공급정보 묶음이며 의미는 원문에서 확인해 주세요.'}
      </p>
      <div className="table-scroll">
        <table className="source-table">
          <thead>
            <tr>
              {columns.group && <th>자료 구분</th>}
              {columns.complex && <th>단지</th>}
              <th>주택형</th>
              <th>면적(㎡·API)</th>
              <th>공급세대</th>
              {columns.average && <th>평균분양가격</th>}
              {columns.deposit && <th>임대보증금</th>}
              {columns.monthly && <th>월임대료</th>}
              {columns.installment && <th>초기분납금</th>}
            </tr>
          </thead>
          <tbody>
            {models.map((model) => (
              <tr key={model.model}>
                {columns.group && <td>{model.lh?.group ?? '미제공'}</td>}
                {columns.complex && <td>{model.lh?.complex ?? '미제공'}</td>}
                <td>{model.housingType}</td>
                <td>
                  <ul>
                    <li>전용 {model.lh?.exclusiveArea ?? '미제공'}</li>
                    <li>공급 {model.supplyArea ?? '미제공'}</li>
                  </ul>
                </td>
                <td>
                  <ul>
                    <li>이번 {model.units ?? '미제공'}</li>
                    <li>전체 {model.lh?.totalUnits ?? '미제공'}</li>
                  </ul>
                </td>
                {columns.average && <td>{money(model.lh?.averagePriceWon ?? null)}</td>}
                {columns.deposit && <td>{money(model.lh?.depositWon ?? null)}</td>}
                {columns.monthly && <td>{money(model.lh?.monthlyWon ?? null)}</td>}
                {columns.installment && <td>{money(model.lh?.initialInstallmentWon ?? null)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p>{notice.priceBasis}</p>
    </section>
  );
}

export default function SupplyPrices({ notice }: { notice: Notice }) {
  if (!notice.pricing?.models.length) return null;
  if (notice.pricing.basis === 'lh-supply')
    return <LhSupplyTable notice={notice} models={notice.pricing.models} />;
  const rental = notice.pricing.basis === 'rental-model-supply';
  const title = rental ? '공공지원 민간임대 주택형별 공급 정보' : '주택형별 공급 최고금액';
  return (
    <section className="detail-section" aria-label={rental ? title : '주택형별 공급 가격'}>
      <h3>{title}</h3>
      <p>
        {rental
          ? '청약홈이 제공한 주택형별 공급 정보입니다. 보증금·월세는 공고 원문에서 확인해 주세요.'
          : '각 주택형의 최고금액입니다. 카드의 범위는 주택형별 최고금액 중 최저~최고이며 실제 최저 분양가를 뜻하지 않습니다. 층별 금액·발코니 확장·유상 옵션 등은 원문을 확인해 주세요.'}
      </p>
      <div className="table-scroll">
        <table className="source-table">
          <thead>
            <tr>
              <th>주택형·타입</th>
              <th>면적(㎡·API)</th>
              <th>공급세대</th>
              <th>{rental ? 'API 공급금액' : '공급 최고금액'}</th>
              {rental && <th>청약신청금</th>}
            </tr>
          </thead>
          <tbody>
            {notice.pricing.models.map((model) => (
              <tr key={model.model}>
                <td>{model.housingType}</td>
                <td>
                  {model.rental ? (
                    <ul>
                      <li>전용 {model.rental.exclusiveArea ?? '미제공'}</li>
                      <li>공급 {model.supplyArea ?? '미제공'}</li>
                      <li>계약 {model.rental.contractArea ?? '미제공'}</li>
                    </ul>
                  ) : (
                    (model.supplyArea ?? '미제공')
                  )}
                </td>
                <td>
                  {model.rental ? (
                    <ul>
                      <li>전체 {model.units ?? '미제공'}</li>
                      <li>일반 {model.rental.generalUnits ?? '미제공'}</li>
                      <li>청년 {model.rental.youthUnits ?? '미제공'}</li>
                      <li>신혼 {model.rental.newlywedUnits ?? '미제공'}</li>
                      <li>고령자 {model.rental.seniorUnits ?? '미제공'}</li>
                    </ul>
                  ) : (
                    (model.units ?? '미제공')
                  )}
                </td>
                <td>{money(model.maximumWon)}</td>
                {rental && <td>{money(model.rental?.applicationFeeWon ?? null)}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p>{notice.priceBasis}</p>
    </section>
  );
}
