import { isRecord } from '@cheongyak-moa/contracts';
import type {
  Environment,
  FetchJSON,
  LhNoticeCodes,
  Notice,
  Schedule,
  SupplyPrice,
} from '@cheongyak-moa/contracts';
import { dateOnly, isActiveNotice, koreaToday } from '@cheongyak-moa/domain';
import type { Store } from './store.js';
import { getJSON } from './collectors.js';
import { saveRaw } from './ingestion.js';
import { assertNoSecrets, inspectNotice } from './data-quality.js';

export const LH_SUPPLY_URL =
  'https://apis.data.go.kr/B552555/lhLeaseNoticeSplInfo1/getLeaseNoticeSplInfo1';
export const LH_DETAIL_URL =
  'https://apis.data.go.kr/B552555/lhLeaseNoticeDtlInfo1/getLeaseNoticeDtlInfo1';
// 공급정보(주택형 목록)는 분양(05)·임대(06)·신혼희망타운(39) 공고에만 있습니다.
const SUPPLY_TYPES = new Set(['05', '06', '39']);
const MAX_NOTICES = 300;
const MAX_SCHEDULES = 40;

type Blocks = Record<string, unknown[]>;

/** `[{dsSch}, {dsList01}, …]` 또는 객체 응답을 묶음 이름별 배열로 합칩니다. */
export function lhBlocks(payload: unknown, panId: string): Blocks {
  const entries = Array.isArray(payload) ? payload : [payload];
  const blocks: Blocks = {};
  for (const entry of entries) {
    if (!isRecord(entry)) throw new Error('LH 상세 응답 형식 오류');
    for (const [name, value] of Object.entries(entry)) {
      if (!Array.isArray(value)) continue;
      if (blocks[name]) throw new Error('LH 상세 응답 묶음 중복');
      blocks[name] = value;
    }
  }
  for (const header of [...(blocks.resHeader ?? []), ...(blocks.dsSch ?? [])])
    if (isRecord(header) && header.SS_CODE != null && String(header.SS_CODE) !== 'Y')
      throw new Error('LH 상세 API 오류 응답');
  for (const echo of blocks.dsSch ?? [])
    if (isRecord(echo) && echo.PAN_ID != null && String(echo.PAN_ID) !== panId)
      throw new Error('LH 상세 응답 공고번호 불일치');
  assertNoSecrets(blocks);
  return blocks;
}

function scalar(value: unknown): string {
  if (value == null) return '';
  if (typeof value !== 'string' && typeof value !== 'number')
    throw new Error('LH 상세 항목 형식 오류');
  return String(value).trim();
}
/** 숫자가 없는 안내 문구(예: 공고문 참조)는 미제공으로, 숫자 형식 오류는 응답 오류로 봅니다. */
function amount(value: unknown, max: number): number | null {
  const raw = scalar(value);
  if (!/\d/.test(raw)) return null;
  if (raw.includes(',') && !/^\d{1,3}(,\d{3})+$/.test(raw)) throw new Error('LH 금액 쉼표 오류');
  const text = raw.replaceAll(',', '');
  if (!/^\d+$/.test(text)) throw new Error('LH 금액 형식 오류');
  const won = Number(text);
  if (!Number.isSafeInteger(won) || won > max) throw new Error('LH 금액 범위 오류');
  return won || null;
}
function count(value: unknown): number | null {
  const raw = scalar(value).replaceAll(',', '');
  if (!raw) return null;
  if (!/^\d+$/.test(raw)) throw new Error('LH 세대수 형식 오류');
  return Number(raw);
}
function area(value: unknown): string | null {
  const raw = scalar(value);
  if (!raw) return null;
  if (!/^\d+(\.\d+)?$/.test(raw)) throw new Error('LH 면적 형식 오류');
  return raw;
}

// 열 이름은 공급정보 구분마다 다르므로(예: LS_GMY가 보증금 또는 분양가) 함께 오는 라벨로 해석합니다.
const COLUMNS: [RegExp, keyof Columns][] = [
  [/^단지명$/, 'complex'],
  [/^주택형$/, 'model'],
  [/^전용면적/, 'exclusiveArea'],
  [/^공급면적/, 'supplyArea'],
  [/^세대수$/, 'totalUnits'],
  [/^금회\s*공급\s*세대수$/, 'units'],
  [/^평균\s*분양\s*가격/, 'averagePrice'],
  [/^임대\s*보증금/, 'deposit'],
  [/^월\s*임대료/, 'monthly'],
  [/^초기\s*분납금/, 'initialInstallment'],
];
interface Columns {
  complex: string;
  model: string;
  exclusiveArea: string;
  supplyArea: string;
  totalUnits: string;
  units: string;
  averagePrice: string;
  deposit: string;
  monthly: string;
  initialInstallment: string;
}

export function normalizeLhSupply(blocks: Blocks): SupplyPrice[] {
  const models = new Map<string, SupplyPrice>();
  for (const name of Object.keys(blocks).sort()) {
    const matched = /^dsList(\d{2})$/.exec(name);
    if (!matched) continue;
    const label = blocks[name + 'Nm']?.[0];
    if (!isRecord(label)) continue;
    const columns: Partial<Columns> = {};
    for (const [code, text] of Object.entries(label)) {
      const field = COLUMNS.find(([pattern]) =>
        pattern.test(scalar(text).replace(/\s*\(.*\)$/, '')),
      );
      if (field) {
        if (columns[field[1]]) throw new Error('LH 공급정보 열 중복');
        columns[field[1]] = code;
      }
    }
    if (!columns.model) continue;
    const group = Number(matched[1]);
    for (const row of blocks[name]) {
      if (!isRecord(row)) throw new Error('LH 공급정보 행 형식 오류');
      const read = (field: keyof Columns) => (columns[field] ? row[columns[field]] : undefined);
      const model = scalar(read('model'));
      if (!model) throw new Error('LH 주택형 누락');
      const complex = scalar(read('complex')) || null;
      const item: SupplyPrice = {
        model: [group, complex ?? '', model].join(':'),
        housingType: model,
        supplyArea: area(read('supplyArea')),
        units: count(read('units')),
        maximumWon: null,
        lh: {
          group,
          complex,
          exclusiveArea: area(read('exclusiveArea')),
          totalUnits: count(read('totalUnits')),
          averagePriceWon: amount(read('averagePrice'), 10_000_000_000),
          depositWon: amount(read('deposit'), 3_000_000_000),
          monthlyWon: amount(read('monthly'), 20_000_000),
          initialInstallmentWon: amount(read('initialInstallment'), 3_000_000_000),
        },
      };
      const prior = models.get(item.model);
      if (prior && JSON.stringify(prior) !== JSON.stringify(item))
        throw new Error('LH 주택형 중복 충돌');
      models.set(item.model, item);
    }
  }
  return [...models.values()];
}

function day(value: unknown): string | null {
  const raw = scalar(value);
  if (!raw) return null;
  const parsed = dateOnly(raw);
  if (!parsed) throw new Error('LH 일정 날짜 형식 오류');
  return parsed;
}
/** 접수기간 열이 비어 있으면 `2026.11.02 10:00 ~ 2026.11.03 17:00` 형식의 신청일시를 읽습니다. */
function acceptance(row: Record<string, unknown>): [string | null, string | null] {
  const start = day(row.SBSC_ACP_ST_DT);
  const end = day(row.SBSC_ACP_CLSG_DT);
  if (start || end) return [start, end];
  const text = scalar(row.ACP_DTTM);
  const found =
    /^(\d{4}[.-]?\d{2}[.-]?\d{2})(?:\s+\d{1,2}:\d{2})?\s*~\s*(\d{4}[.-]?\d{2}[.-]?\d{2})/.exec(
      text,
    );
  return found ? [day(found[1]), day(found[2])] : [null, null];
}

export interface LhSchedule {
  schedules: Schedule[];
  starts: string;
  deadline: string;
  winnerDate: string | null;
}
export function normalizeLhSchedule(blocks: Blocks): LhSchedule | null {
  const seen = new Map<string, Schedule>();
  const winners = new Set<string>();
  for (const row of blocks.dsSplScdl ?? []) {
    if (!isRecord(row)) throw new Error('LH 일정 행 형식 오류');
    const [start, end] = acceptance(row);
    const winner = day(row.PZWR_ANC_DT);
    if (winner) winners.add(winner);
    if (!start || !end) continue;
    if (start > end) throw new Error('LH 접수 일정 순서 오류');
    const label =
      scalar(row.HS_SBSC_ACP_TRG_CD_NM) || scalar(row.SBD_LGO_NM) || scalar(row.RMK) || '접수';
    seen.set(`${label}|${start}|${end}`, { label, start, end });
  }
  const schedules = [...seen.values()].sort(
    (a, b) => a.start!.localeCompare(b.start!) || a.label.localeCompare(b.label),
  );
  if (!schedules.length) return null;
  return {
    schedules: schedules.slice(0, MAX_SCHEDULES),
    starts: schedules.map((s) => s.start!).sort()[0],
    deadline: schedules
      .map((s) => s.end!)
      .sort()
      .at(-1)!,
    // 대상별 발표일이 다르면 하나로 단정하지 않습니다.
    winnerDate: winners.size === 1 ? [...winners][0] : null,
  };
}

export function applyLhDetail(
  notice: Notice,
  { models, schedule }: { models: SupplyPrice[]; schedule: LhSchedule | null },
): Notice {
  let next: Notice = { ...notice };
  if (models.length) {
    const rental = notice.type === 'rental';
    next = {
      ...next,
      pricing: { operation: 'getLeaseNoticeSplInfo1', basis: 'lh-supply', models },
      priceBasis: rental
        ? 'LH 공급정보 API 주택형별 임대보증금·월임대료(원) · 카드에는 각각의 최저값 · 전환보증금·자격별 금액은 원문 확인'
        : 'LH 공급정보 API 주택형별 평균분양가격(원) · 층·옵션별 실제 금액은 원문 확인',
    };
  }
  if (schedule) {
    next = {
      ...next,
      schedules: schedule.schedules,
      starts: schedule.starts,
      deadline: schedule.deadline,
      winnerDate: schedule.winnerDate ?? notice.winnerDate,
      provenance: {
        method: notice.provenance?.method ?? 'api',
        reviewStatus: 'unverified',
        supplementedBy: 'lh-detail',
      },
    };
  }
  return { ...next, quality: inspectNotice(next) };
}

function lhKey(env: Environment): string {
  const raw = env.LH_SERVICE_KEY?.trim() ?? '';
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}
function request(base: string, key: string, panId: string, codes: LhNoticeCodes): URL {
  const url = new URL(base);
  for (const [name, value] of Object.entries({
    ServiceKey: key,
    PAN_ID: panId,
    SPL_INF_TP_CD: codes.supplyInfoType,
    CCR_CNNT_SYS_DS_CD: codes.channel,
    UPP_AIS_TP_CD: codes.upperType,
    AIS_TP_CD: codes.type ?? undefined,
  }))
    if (value) url.searchParams.set(name, value);
  return url;
}

export interface LhDetailResult {
  updated: number;
  empty: number;
  failed: number;
  unqueried: number;
  total: number;
  message: string;
}
/**
 * 접수 중·예정 LH 공고의 주택형별 공급정보와 접수 일정을 보강합니다.
 * 실패한 공고는 기존 값을 유지하며, 공개 사본 발행 여부에는 영향을 주지 않습니다.
 */
export async function collectLhDetails(
  store: Store,
  {
    env = process.env,
    fetchFn = fetch,
    rawDir = 'data/raw',
    today = koreaToday(),
  }: { env?: Environment; fetchFn?: FetchJSON; rawDir?: string; today?: string } = {},
): Promise<LhDetailResult> {
  const key = lhKey(env);
  if (!key) throw new Error('LH 인증키가 설정되지 않았습니다.');
  const candidates = store
    .all()
    .filter(
      (notice) =>
        notice.sourceId === 'lh' &&
        !notice.provider &&
        !notice.isDemo &&
        notice.lhCodes &&
        isActiveNotice(notice, today),
    )
    .sort((a, b) => (b.announced ?? '').localeCompare(a.announced ?? ''))
    .slice(0, MAX_NOTICES);
  const run = store.beginRun('lh', 'api');
  // 공급정보·상세정보는 활용 승인이 따로라, 한쪽이 인증·접속 오류여도 다른 쪽은 계속 조회합니다.
  const apis = {
    supply: { label: '공급정보', stopped: '' },
    detail: { label: '상세정보(일정)', stopped: '' },
  };
  const stopping = ['authentication', 'network_denied', 'timeout'];
  const code = (error: unknown) =>
    isRecord(error) ? String(error.publicCode ?? 'invalid_response') : 'invalid_response';
  let updated = 0,
    empty = 0,
    failed = 0,
    unqueried = 0;
  for (const notice of candidates) {
    if (apis.supply.stopped && apis.detail.stopped) {
      unqueried++;
      continue;
    }
    const codes = notice.lhCodes!;
    const panId = notice.externalId;
    let models: SupplyPrice[] = [];
    let schedule: LhSchedule | null = null;
    let noticeFailed = false;
    if (SUPPLY_TYPES.has(codes.upperType) && !apis.supply.stopped) {
      try {
        const payload = await getJSON(request(LH_SUPPLY_URL, key, panId, codes), fetchFn);
        models = normalizeLhSupply(lhBlocks(payload, panId));
        saveRaw(rawDir, 'lh-supply', run, panId, payload);
      } catch (error) {
        noticeFailed = true;
        if (stopping.includes(code(error))) apis.supply.stopped = code(error);
      }
    }
    if (!apis.detail.stopped) {
      try {
        const payload = await getJSON(request(LH_DETAIL_URL, key, panId, codes), fetchFn);
        schedule = normalizeLhSchedule(lhBlocks(payload, panId));
        saveRaw(rawDir, 'lh-detail', run, panId, payload);
      } catch (error) {
        noticeFailed = true;
        if (stopping.includes(code(error))) apis.detail.stopped = code(error);
      }
    }
    if (models.length || schedule) {
      // 같은 실행 중 다른 단계가 바꾼 값을 덮지 않도록 최신 본문에 적용합니다.
      const current = store.get(notice.id);
      if (current) {
        const { updatedAt, lastSeenAt, favorite, version, ...body } = current;
        store.upsert(applyLhDetail(body, { models, schedule }));
        updated++;
        continue;
      }
    }
    if (noticeFailed) failed++;
    else empty++;
  }
  const reasons = Object.values(apis)
    .filter((api) => api.stopped)
    .map(
      (api) =>
        ` ${api.label} API ${
          api.stopped === 'authentication'
            ? '활용 승인 상태 확인 필요'
            : api.stopped === 'network_denied'
              ? '실행 환경의 접속 차단'
              : '연결 지연·실패'
        }.`,
    )
    .join('');
  const message = `LH 공급정보·일정 ${updated}건 반영 · 미제공 ${empty}건 · 실패 ${failed}건 · 미조회 ${unqueried}건 · 대상 ${candidates.length}건.${reasons} 실패·미제공 공고의 기존 값은 유지됩니다.`;
  store.finishRun(run, failed || reasons ? 'failed' : 'success', updated, message);
  return { updated, empty, failed, unqueried, total: candidates.length, message };
}
