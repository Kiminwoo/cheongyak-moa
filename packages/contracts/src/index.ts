export type AccountRole = 'admin' | 'client';
export type HousingType = 'sale' | 'rental' | 'officetel';
export type HousingOwned = 'yes' | 'no' | 'unknown';
export type View = 'matching' | 'all' | 'calendar' | 'favorites' | 'sources';
export type MatchStatus = 'review' | 'missing' | 'ineligible' | 'demo-match';
export type NoticeStage = 'open' | 'upcoming' | 'closed' | 'unknown' | 'cancelled';
export type CollectionMethod = 'api' | 'web' | 'file-import';
export type ApiSource = 'applyhome' | 'lh' | 'sh' | 'gh' | 'local';
export type Environment = Record<string, string | undefined>;

export interface Profile {
  regions?: string[];
  types?: HousingType[];
  birthDate?: string;
  housingOwned?: HousingOwned;
  saleBudget?: number | null;
  depositBudget?: number | null;
  monthlyBudget?: number | null;
}
interface RuleBase {
  basisDate: string;
  approved: boolean;
  evidence: string;
}
export type EligibilityRule = RuleBase &
  ({ field: 'age'; min: number; max: number } | { field: 'housingOwned'; equals: HousingOwned });
export interface Schedule {
  label: string;
  start: string | null;
  end: string | null;
}
export interface QualityIssue {
  code: string;
  message: string;
  severity: 'warning' | 'error';
}
export const PAST_RESULTS_LIMIT = 40;
/**
 * 청약홈 공고 목록(상세 API)별 접수 결과 API(15098905)입니다. 무순위·잔여세대 목록에는
 * 취소후재공급 공고도 섞여 있어 두 경쟁률을 함께 조회합니다. 당첨 가점·특별공급은 APT만 제공합니다.
 */
export const RESULT_OPERATIONS: Record<string, { competition: string[]; scores: boolean }> = {
  getAPTLttotPblancDetail: { competition: ['getAPTLttotPblancCmpet'], scores: true },
  getUrbtyOfctlLttotPblancDetail: { competition: ['getUrbtyOfctlLttotPblancCmpet'], scores: false },
  getPblPvtRentLttotPblancDetail: { competition: ['getPblPvtRentLttotPblancCmpet'], scores: false },
  getRemndrLttotPblancDetail: {
    competition: ['getRemndrLttotPblancCmpet', 'getCancResplLttotPblancCmpet'],
    scores: false,
  },
  getOPTLttotPblancDetail: { competition: ['getOPTLttotPblancCmpet'], scores: false },
};
export interface AptResults {
  checkedAt: string;
  competition: {
    model: string;
    housingType: string;
    rank: string | null;
    region: string;
    units: string | null;
    applications: string | null;
    rate: string | null;
  }[];
  scores: {
    model: string;
    housingType: string;
    region: string;
    low: string | null;
    high: string | null;
    average: string | null;
  }[];
  special: {
    housingType: string;
    category: string;
    units: string | null;
    local: string | null;
    otherGyeonggi: string | null;
    other: string | null;
    applications: string | null;
    reserveApplications: string | null;
  }[];
}
export interface Notice {
  aptResults?: AptResults;
  issuerName?: string;
  provider?:
    | 'myhome'
    | 'sh-board'
    | 'gh-board'
    | 'ih-api'
    | 'hug-api'
    | 'seoul-youth'
    | 'bmc-apply'
    | 'agency-board'
    | 'seoul-social-housing';
  publicationDate?: string;
  withdrawnFromProvider?: boolean;
  pricing?: {
    operation: string;
    basis: 'model-maximum' | 'rental-model-supply' | 'lh-supply';
    models: SupplyPrice[];
  };
  // LH 공급정보·상세 API 호출에 필요한 목록 응답 코드입니다. 공개 사본에는 포함하지 않습니다.
  lhCodes?: LhNoticeCodes;
  /** 공고 시군구의 최근 아파트 매매 실거래 참고 지표입니다. */
  marketTrades?: MarketTrades;
  /** 같은 시군구의 아파트 분양권·입주권 전매 실거래 요약입니다. */
  presaleTrades?: MarketTrades;
  id: string;
  sourceId: string;
  externalId: string;
  title: string;
  source: string;
  region: string;
  city: string;
  address: string;
  type: HousingType;
  subtype: string;
  isDemo: boolean;
  rulesComplete: boolean;
  rules: EligibilityRule[];
  priceWon: number | null;
  depositWon: number | null;
  monthlyWon: number | null;
  area: number | null;
  areaBasis: string | null;
  priceBasis: string;
  description: string;
  starts: string | null;
  deadline: string | null;
  announced: string | null;
  winnerDate: string | null;
  units: number | null;
  sourceUrl: string | null;
  cancelled: boolean;
  operation?: string;
  publicationEnd?: string | null;
  sourceStatus?: string | null;
  schedules?: Schedule[];
  quality?: QualityIssue[];
  provenance?: {
    method: CollectionMethod;
    reviewStatus: 'unverified';
    // 원 출처 목록에 없는 일정을 마이홈 행 또는 LH 상세 API로 채운 공고입니다.
    supplementedBy?: 'myhome' | 'lh-detail';
  };
}
export interface MarketTradeBand {
  count: number;
  /** 전용면적 ㎡당 매매가(원)의 중앙값입니다. */
  medianPerSquareMeterWon: number | null;
  medianPriceWon: number | null;
}
export interface MarketTrades {
  /** 조회한 시군구 표시 이름(예: 수원시 장안구, 수원시 전체). */
  area: string;
  codes: string[];
  /** 계약 연월 범위입니다. */
  from: string;
  to: string;
  all: MarketTradeBand;
  upTo60: MarketTradeBand;
  from60To85: MarketTradeBand;
  over85: MarketTradeBand;
}
export interface LhNoticeCodes {
  upperType: string;
  type: string | null;
  supplyInfoType: string;
  channel: string;
}
export interface LhSupplyTerms {
  /** LH 응답의 공급정보 묶음 번호(dsList01=1 …). 묶음의 의미는 공고 원문에서 확인합니다. */
  group: number;
  complex: string | null;
  exclusiveArea: string | null;
  totalUnits: number | null;
  averagePriceWon: number | null;
  depositWon: number | null;
  monthlyWon: number | null;
  initialInstallmentWon: number | null;
}
export interface SupplyPrice {
  model: string;
  housingType: string;
  supplyArea: string | null;
  units: number | null;
  maximumWon: number | null;
  rental?: {
    exclusiveArea: string | null;
    contractArea: string | null;
    generalUnits: number | null;
    youthUnits: number | null;
    newlywedUnits: number | null;
    seniorUnits: number | null;
    applicationFeeWon: number | null;
  };
  lh?: LhSupplyTerms;
}
export interface StoredNotice extends Notice {
  updatedAt: string;
  lastSeenAt: string;
  favorite: boolean;
  version: number;
}
export interface MatchResult {
  preference: PreferenceAssessment;
  status: MatchStatus;
  score: number;
  reasons: string[];
  missing: string[];
  failed: string[];
  basisDate: string | null;
  stage: NoticeStage;
}
export type PreferenceState = 'matched' | 'mismatch' | 'unknown' | 'unset';
export interface PreferenceCheck {
  field: 'region' | 'type' | 'price' | 'deposit' | 'monthly';
  label: string;
  state: PreferenceState;
  message: string;
}
export interface PreferenceAssessment {
  state: PreferenceState;
  checks: PreferenceCheck[];
}
export interface MatchedNotice extends StoredNotice {
  match: MatchResult;
}
export interface ImportFormat {
  id: string;
  label: string;
  source: ApiSource;
  operation?: string;
}
export interface CollectionRun {
  id: number;
  sourceId: string;
  status: 'running' | 'success' | 'failed';
  count: number;
  message: string | null;
  method: CollectionMethod;
  warnings: number;
  errorCode: string | null;
  startedAt: string;
  endedAt: string | null;
}
export interface CollectionConfig {
  lookbackDays: number;
  from: string;
  to: string;
  configured: Record<ApiSource, boolean>;
}
export interface ConnectionInfo extends CollectionConfig {
  error?: string;
  environment: { exists: boolean; restartRequired: boolean };
  importFormats: ImportFormat[];
  maxImportBytes: number;
  publishOnRefresh?: boolean;
}
export interface SourceInfo {
  id: ApiSource;
  name: string;
  scope: string;
  status: 'adapter' | 'planned';
  url: string | null;
  configured: boolean;
  count: number;
}
export interface QualitySummary {
  webCount: number;
  total: number;
  apiCount: number;
  importedCount: number;
  needsReview: number;
  missingSchedule: number;
  missingPrice: number;
}
export interface CloudRefreshJob {
  id: string;
  status: 'pending' | 'running' | 'succeeded' | 'failed' | 'canceled';
  createdAt: string;
}
export interface DataRefreshStatus {
  state: 'running' | 'success' | 'partial' | 'failed';
  message: string;
  updatedAt: string;
  details?: string[];
}
/** 청약홈 공공데이터(한국부동산원)의 시도별 참고 통계입니다. 개별 공고 자격·당첨 가능성이 아닙니다. */
export interface RegionScoreStat {
  /** 청약지역 구분 원문(예: 해당지역·기타지역). */
  area: string;
  average: number | null;
  median: number | null;
  max: number | null;
  min: number | null;
}
export interface RegionStat {
  /** 신청자·당첨자 합계 기간(모집공고 연월). */
  applicants: number | null;
  winners: number | null;
  scores: { month: string; rows: RegionScoreStat[] } | null;
  /** 원/㎡(공급면적 기준) 평균 분양가. */
  pricePerSquareMeter: {
    period: string;
    upTo60: number | null;
    from60To85: number | null;
    over85: number | null;
  } | null;
}
export interface RegionStats {
  checkedAt: string;
  /** 신청자·당첨자 합계 기간입니다. */
  from: string;
  to: string;
  regions: Record<string, RegionStat>;
}
export interface BootstrapData {
  regionStats?: RegionStats;
  coverage?: CoverageUnit[];
  readOnly?: boolean;
  snapshotAt?: string;
  profile: Profile;
  notices: MatchedNotice[];
  pastResults?: MatchedNotice[];
  regions: string[];
  today: string;
  sources: SourceInfo[];
  runs: CollectionRun[];
  collecting: boolean;
  dataRefresh?: DataRefreshStatus;
  connection: ConnectionInfo;
  quality: QualitySummary;
}
export interface CoverageUnit {
  sourceId: ApiSource;
  unit: string;
  label: string;
  channel: 'api' | 'web';
  implemented: boolean;
  scope: string;
  status: 'not-run' | 'running' | 'success' | 'failed' | 'planned';
  fetchedCount: number | null;
  activeCount: number | null;
  from: string | null;
  to: string | null;
  startedAt: string | null;
  endedAt: string | null;
  lastSuccessAt: string | null;
  errorCode: string | null;
}
export interface Filters {
  openOnly: boolean;
  excludeMismatch: boolean;
  search: string;
  region: string;
  type: HousingType | '';
  dataMode: 'demo' | 'live' | 'both';
  status: MatchStatus | '';
  sort: 'recommended' | 'deadline' | 'recent';
}
export type FilterChange = <K extends keyof Filters>(key: K, value: Filters[K]) => void;
export interface RequestOptions {
  method?: 'GET' | 'POST' | 'DELETE';
  body?: unknown;
  signal?: AbortSignal;
}
export type RequestFn = <T = unknown>(path: string, options?: RequestOptions) => Promise<T>;
export interface ImportInput {
  format: string;
  payload: unknown;
}
export interface ImportResult {
  count: number;
  changes: number;
  warnings: number;
  method: 'file-import';
}
export interface CollectionResult {
  source: ApiSource;
  status: 'success' | 'failed' | 'unconfigured';
  count: number;
  message: string;
  changes?: number;
  warnings?: number;
  code?: string;
  /** 마이홈 목록 응답의 공급기관명별 행수(수집 대상 외 기관 포함). 기관별 누락 측정에 씁니다. */
  issuers?: Record<string, number>;
}
export type FetchJSON = (
  url: URL,
  options: { signal: AbortSignal; headers: Record<string, string> },
) => Promise<{ ok: boolean; status?: number; json: () => Promise<unknown> }>;
export function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}
export function errorMessage(error: unknown, fallback = '요청을 처리하지 못했습니다.'): string {
  return error instanceof Error ? error.message : fallback;
}
export function errorCode(error: unknown): string {
  return isRecord(error) && typeof error.code === 'string' ? error.code : '';
}
export interface RentalTerms {
  depositWon: number | null;
  monthlyWon: number | null;
  /** 'lh-supply'이면 LH 주택형별 임대조건 중 각각의 최저값입니다. */
  basis: 'lh-supply' | 'notice';
}

function lowest(values: (number | null | undefined)[]): number | null {
  const present = values.filter((value): value is number => value != null && value > 0);
  return present.length ? Math.min(...present) : null;
}

/** LH 주택형별 임대조건이 있으면 그 최저 보증금·최저 월임대료를, 없으면 공고 값을 씁니다. */
export function rentalTerms(notice: Notice): RentalTerms {
  if (notice.pricing?.basis === 'lh-supply') {
    const models = notice.pricing.models;
    const depositWon = lowest(models.map((model) => model.lh?.depositWon));
    const monthlyWon = lowest(models.map((model) => model.lh?.monthlyWon));
    if (depositWon != null || monthlyWon != null)
      return { depositWon, monthlyWon, basis: 'lh-supply' };
  }
  return { depositWon: notice.depositWon, monthlyWon: notice.monthlyWon, basis: 'notice' };
}

/** 주택형별 분양 금액: 청약홈은 최고금액, LH는 평균분양가격입니다. */
export function modelSaleAmounts(notice: Notice): number[] {
  return (notice.pricing?.models ?? [])
    .map((model) =>
      notice.pricing?.basis === 'lh-supply' ? model.lh?.averagePriceWon : model.maximumWon,
    )
    .filter((amount): amount is number => amount != null && amount > 0);
}
export * from './regulation.js';
