import type { CoverageUnit } from '@cheongyak-moa/contracts';
import { HOME_OPERATIONS } from './normalization.js';
import { MYHOME_FEEDS } from './myhome.js';
import { AGENCY_BOARD_COVERAGE } from './agency-boards.js';
import { SOCIAL_HOUSING_COVERAGE } from './social-housing.js';

export type UnitSpec = Pick<
  CoverageUnit,
  'sourceId' | 'unit' | 'label' | 'channel' | 'implemented' | 'scope'
> & { optionalForSnapshot?: true };
export const IH_COVERAGE: UnitSpec = {
  sourceId: 'local',
  unit: 'ih-api',
  label: '인천도시공사 분양·임대 API',
  channel: 'api',
  implemented: true,
  scope: '공고 게시일·제목·원문 링크 · 접수 일정과 금액은 원문 확인',
  optionalForSnapshot: true,
};
export const HUG_COVERAGE: UnitSpec = {
  sourceId: 'local',
  unit: 'hug-dndn-jeonse',
  label: 'HUG 든든전세 모집공고 API',
  channel: 'api',
  implemented: true,
  scope:
    '모집 기간 중인 공고만 제공(마감 시 API에서 삭제) · 시군구·동·면적·보증금 · 정확한 주소와 자격은 공고문 확인',
  optionalForSnapshot: true,
};
export const SEOUL_YOUTH_COVERAGE: UnitSpec = {
  sourceId: 'local',
  unit: 'seoul-youth-housing',
  label: '서울 청년안심주택 모집공고',
  channel: 'web',
  implemented: true,
  scope: '최근 약 3개월(100건) 목록 · 공공(SH)·민간 청년안심주택 · 임대료는 첨부 공고문 확인',
};
export const BMC_COVERAGE: UnitSpec = {
  sourceId: 'local',
  unit: 'bmc-apply',
  label: '부산도시공사 BMC청약센터 임대공고',
  channel: 'web',
  implemented: true,
  scope: '청약공고 임대주택 목록 최근 10건 · 게시일·마감일·상태 · 접수 시작일과 금액은 공고문 확인',
};
export const LH_CATEGORIES = ['05', '06', '13', '39'] as const;
export const COVERAGE_UNITS: UnitSpec[] = [
  ...HOME_OPERATIONS.map(([operation, , label]) => ({
    sourceId: 'applyhome' as const,
    unit: operation,
    label,
    channel: 'api' as const,
    implemented: true,
    scope: '표시된 모집공고일 기간 또는 날짜 제한 없는 목록 · 전국 기관 전체를 의미하지 않음',
  })),
  ...LH_CATEGORIES.map((category) => ({
    sourceId: 'lh' as const,
    unit: category,
    label: `LH 주거 공고 유형 ${category}`,
    channel: 'api' as const,
    implemented: true,
    scope: '선택한 공고게시 조회 기간의 목록 · 상세 접수일·가격 별도 확인',
  })),
  ...MYHOME_FEEDS.flatMap((feed) =>
    feed.sources.map((sourceId) => ({
      sourceId,
      unit: feed.unit,
      label: `마이홈 ${feed.label} 기관별 분류`,
      channel: 'api' as const,
      implemented: true,
      scope: '마이홈 API 응답에 포함된 식별 가능한 기관만 · 자체 공고 전체 아님',
    })),
  ),
  IH_COVERAGE,
  HUG_COVERAGE,
  SEOUL_YOUTH_COVERAGE,
  SOCIAL_HOUSING_COVERAGE,
  BMC_COVERAGE,
  ...AGENCY_BOARD_COVERAGE,
  ...(['sh', 'gh'] as const).map((sourceId) => ({
    sourceId,
    unit: 'official-board',
    label: '공식 모집 게시판',
    channel: 'web' as const,
    implemented: true,
    scope: '접근 정책 허용 시 분류별 페이지 한도 내 수집 · 첨부 문서 미해석',
  })),
  {
    sourceId: 'local',
    unit: 'agency-boards',
    label: '지방공사·지자체 자체 공고',
    channel: 'web',
    implemented: false,
    scope: '기관별 조사·접근 정책·고유번호·응답 명세 검증 후 순차 연동',
  },
];

export interface UnitAttempt {
  status: 'running' | 'success' | 'failed';
  fetchedCount: number;
  activeCount: number;
  from: string | null;
  to: string | null;
  startedAt: string;
  endedAt: string | null;
  lastSuccessAt: string | null;
  errorCode: string | null;
}
