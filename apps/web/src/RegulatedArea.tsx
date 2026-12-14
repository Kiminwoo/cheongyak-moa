import React from 'react';
import { REGULATION_CHECKED, regulatedArea } from '@cheongyak-moa/contracts';
import type { Notice } from '@cheongyak-moa/contracts';

/** 분양 공고가 투기과열지구·조정대상지역이면 청약 조건이 엄격해진다는 안내를 보여줍니다. */
export default function RegulatedArea({ notice }: { notice: Notice }) {
  if (notice.type !== 'sale') return null;
  const area = regulatedArea(notice.region, notice.address);
  if (!area) return null;
  return (
    <section className="detail-section" aria-label="규제지역 안내">
      <h3>규제지역 · {area.name}</h3>
      <p>
        투기과열지구·조정대상지역({area.since} 지정)입니다. 비규제지역보다 1순위 조건(청약통장 가입
        기간·세대주 요건, 과거 당첨 이력 등), 재당첨 제한, 전매제한이 엄격합니다. 정확한 조건은
        모집공고문을 확인하세요.
      </p>
      <p>출처: 국토교통부 규제지역 지정 발표(2025.10.15·2026.6.30) · {REGULATION_CHECKED} 기준</p>
    </section>
  );
}
