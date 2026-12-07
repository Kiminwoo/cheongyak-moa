import { createHash } from 'node:crypto';
import { isRecord } from '@cheongyak-moa/contracts';
import type { CollectionResult, Environment, FetchJSON, Notice } from '@cheongyak-moa/contracts';
import { regionName } from '@cheongyak-moa/domain';
import { getJSON } from './collectors.js';
import { HUG_COVERAGE } from './coverage.js';
import { inspectNotice } from './data-quality.js';
import { saveRaw } from './ingestion.js';
import type { Store } from './store.js';

// HUG 빅데이터 개방 포털 OPEN API 가이드 0.71(2026-07-28) 「든든전세 모집공고」 SelectListInfo.
export const HUG_ENDPOINT = 'https://www.khug.or.kr/SelectListInfo.do';
// 공고 원문은 든든전세주택 공지사항에 올라옵니다. API에는 공고별 링크가 없습니다.
export const HUG_NOTICE_URL = 'https://www.khug.or.kr/jeonse/web/s07/s070301.jsp';
const MAX_ROWS = 20_000;

export interface HugRow {
  announced: string;
  starts: string;
  deadline: string;
  region: string;
  city: string;
  dong: string;
  houseType: string;
  area: number | null;
  depositWon: number | null;
}

function text(value: unknown): string {
  if (value == null) return '';
  if (typeof value !== 'string' && typeof value !== 'number')
    throw new Error('든든전세 항목 형식 오류');
  return String(value).trim();
}
/** `20250605100000`·`20250325`·`2025-06-05 10:00:00` 형식의 날짜 부분만 읽습니다. */
function day(value: unknown, field: string): string {
  const digits = text(value).replace(/\D/g, '');
  if (digits.length < 8) throw new Error(`든든전세 ${field} 누락`);
  const date = `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}`;
  const parsed = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date)
    throw new Error(`든든전세 ${field} 형식 오류`);
  return date;
}
function number(value: unknown, max: number, field: string): number | null {
  const raw = text(value).replaceAll(',', '');
  if (!raw) return null;
  if (!/^\d+(\.\d+)?$/.test(raw)) throw new Error(`든든전세 ${field} 형식 오류`);
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed > max) throw new Error(`든든전세 ${field} 범위 오류`);
  return parsed || null;
}
/** 가이드 예시처럼 열 이름 앞뒤에 공백이 붙어 와도 같은 항목으로 읽습니다. */
function field(row: Record<string, unknown>, name: string): unknown {
  if (name in row) return row[name];
  const key = Object.keys(row).find((candidate) => candidate.trim() === name);
  return key ? row[key] : undefined;
}

/** 모집이 없으면 `[{"ERROR_CODE":"03","ERROR_MSG":"NO_DATA"}]`를 0건으로 봅니다. */
export function hugRows(payload: unknown): Record<string, unknown>[] {
  const raw = Array.isArray(payload)
    ? payload
    : isRecord(payload) && Array.isArray(payload.data)
      ? payload.data
      : isRecord(payload)
        ? [payload]
        : null;
  if (!raw || !raw.every(isRecord)) throw new Error('든든전세 응답 형식 오류');
  const errors = raw.filter((row) => row.ERROR_CODE != null);
  if (errors.length) {
    if (raw.length === 1 && String(errors[0].ERROR_CODE) === '03') return [];
    const code = String(errors[0].ERROR_CODE);
    throw Object.assign(new Error('든든전세 API 오류 응답'), {
      publicCode: /^(0?[12]|1\d|2\d|3\d)$/.test(code) ? 'authentication' : 'invalid_response',
    });
  }
  if (raw.length > MAX_ROWS) throw new Error('든든전세 응답 건수 한도 초과');
  return raw;
}

export function normalizeHugRow(row: Record<string, unknown>): HugRow {
  const sido = text(field(row, 'AREA_DCD_NM'));
  const detail = text(field(row, 'AREA_DTL_DCD_NM'));
  const region = regionName(sido, detail, text(field(row, 'TMD_NM')));
  if (!sido || !region || region === '미확인') throw new Error('든든전세 시도 누락');
  const starts = day(field(row, 'SBSR_RCVI_SDT'), '청약접수시작일');
  const deadline = day(field(row, 'SBSR_RCVI_EDT'), '청약접수종료일');
  if (deadline < starts) throw new Error('든든전세 접수 기간 역전');
  // 시군구명은 '서울 강서구'처럼 시도 약칭이 앞에 붙어 옵니다.
  const parts = detail.split(/\s+/).filter(Boolean);
  if (parts.length > 1 && regionName(parts[0]) === region) parts.shift();
  const city = parts.join(' ');
  return {
    announced: day(field(row, 'COLL_ANNO_DT'), '공고일자'),
    starts,
    deadline,
    region,
    city,
    dong: text(field(row, 'TMD_NM')),
    houseType: text(field(row, 'PROP_KIND_CD2_NM') ?? field(row, 'PROP_KIND_CD2_N')),
    area: number(field(row, 'EXUS_ARA'), 1000, '전용면적'),
    depositWon: number(field(row, 'LEAS_GUAR_WN'), 5_000_000_000, '임대보증금'),
  };
}

const won = (value: number) =>
  value >= 100_000_000
    ? `${Math.floor(value / 100_000_000)}억${value % 100_000_000 ? ` ${Math.round((value % 100_000_000) / 10_000).toLocaleString('ko-KR')}만` : ''}원`
    : `${Math.round(value / 10_000).toLocaleString('ko-KR')}만원`;

/** 주택 한 채씩 오는 행을 같은 공고일·접수 기간·시도 단위의 공고 하나로 묶습니다. */
export function groupHugNotices(rows: HugRow[]): Notice[] {
  const groups = new Map<string, HugRow[]>();
  for (const row of rows) {
    const key = [row.announced, row.starts, row.deadline, row.region].join('|');
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  return [...groups.entries()].map(([key, group]) => {
    const externalId = createHash('sha256').update(key).digest('hex').slice(0, 32);
    const { announced, starts, deadline, region } = group[0];
    const cities = [...new Set(group.map((row) => row.city).filter(Boolean))].sort();
    const types = [...new Set(group.map((row) => row.houseType).filter(Boolean))].sort();
    const deposits = group.flatMap((row) => (row.depositWon ? [row.depositWon] : []));
    const areas = group.flatMap((row) => (row.area ? [row.area] : []));
    const low = deposits.length ? Math.min(...deposits) : null;
    const high = deposits.length ? Math.max(...deposits) : null;
    const notice: Notice = {
      id: `hug:${externalId}`,
      externalId,
      sourceId: 'local',
      provider: 'hug-api',
      source: '주택도시보증공사',
      issuerName: '주택도시보증공사(HUG)',
      sourceUrl: HUG_NOTICE_URL,
      title: `든든전세주택 ${region} ${group.length}호 입주자 모집`,
      type: 'rental',
      subtype: '든든전세',
      region,
      city: cities.length === 1 ? cities[0] : '',
      address: cities.length > 1 ? cities.join(', ') : '',
      publicationDate: announced,
      announced,
      starts,
      deadline,
      winnerDate: null,
      units: group.length,
      priceWon: null,
      depositWon: low,
      monthlyWon: null,
      area: areas.length ? Math.min(...areas) : null,
      areaBasis: areas.length ? '모집 주택 중 최소 전용면적(㎡)' : null,
      priceBasis:
        low && high
          ? `HUG API 주택별 임대보증금 최저값 · 범위 ${won(low)}~${won(high)} · 월세 없음(전세)`
          : 'HUG API 임대보증금 미제공 · 공고문 확인',
      description: `HUG 든든전세주택 모집공고 API 자료입니다. ${types.join('·') || '주택'} ${group.length}호${cities.length ? `(${cities.join(', ')})` : ''}. 정확한 주소·자격·신청 방법은 든든전세주택 공지사항의 공고문에서 확인하세요.`,
      cancelled: false,
      isDemo: false,
      rules: [],
      rulesComplete: false,
      provenance: { method: 'api', reviewStatus: 'unverified' },
    };
    notice.quality = inspectNotice(notice);
    return notice;
  });
}

export async function collectHug(
  store: Store,
  {
    env = process.env,
    fetchFn = fetch,
    rawDir = 'data/raw',
    onlyFailed = false,
  }: {
    env?: Environment;
    fetchFn?: FetchJSON;
    rawDir?: string;
    onlyFailed?: boolean;
  } = {},
): Promise<CollectionResult[]> {
  const { sourceId: source, unit } = HUG_COVERAGE;
  const previous = store
    .coverage()
    .find((entry) => entry.sourceId === source && entry.unit === unit);
  if (onlyFailed && previous?.status !== 'failed') return [];
  const key = env.HUG_SERVICE_KEY?.trim();
  if (!key)
    return [
      {
        source,
        status: 'unconfigured',
        count: 0,
        message: 'HUG 든든전세 모집공고 API 서비스키(HUG_SERVICE_KEY) 필요',
      },
    ];
  store.beginUnit(HUG_COVERAGE);
  const run = store.beginRun(source);
  let fetched = 0;
  try {
    const url = new URL(HUG_ENDPOINT);
    url.searchParams.set('API_KEY', key);
    const payload = await getJSON(url, fetchFn);
    const rows = hugRows(payload);
    fetched = rows.length;
    const fingerprints = new Set<string>();
    const parsed = rows.map((row) => {
      const { RN: _order, ...body } = row;
      const fingerprint = JSON.stringify(body);
      if (fingerprints.has(fingerprint)) throw new Error('든든전세 중복 행');
      fingerprints.add(fingerprint);
      return normalizeHugRow(row);
    });
    saveRaw(rawDir, 'hug', run, 'list', payload);
    const notices = groupHugNotices(parsed);
    if (notices.some((notice) => notice.quality?.some((issue) => issue.severity === 'error')))
      throw new Error('든든전세 공고 필수 항목 오류');
    const present = new Set(notices.map((notice) => notice.id));
    let changes = 0;
    const message = `HUG 든든전세 · 공고 ${notices.length}건(주택 ${rows.length}호) · 모집 기간 중 공고만 제공되는 API`;
    store.transaction(() => {
      for (const notice of notices) changes += Number(store.writeNotice(notice));
      // API는 마감된 공고를 지우므로, 목록에서 빠진 공고는 마감으로 단정하지 않고 노출만 멈춥니다.
      for (const prior of store.all()) {
        if (prior.provider !== 'hug-api' || prior.withdrawnFromProvider || present.has(prior.id))
          continue;
        const { favorite, version, updatedAt, lastSeenAt, ...body } = prior;
        changes += Number(store.writeNotice({ ...body, withdrawnFromProvider: true }));
      }
      store.finishUnit(source, unit, 'success', fetched, notices.length);
      store.finishRun(run, 'success', notices.length, message);
    });
    return [{ source, status: 'success', count: notices.length, changes, message }];
  } catch (error) {
    const code =
      isRecord(error) && typeof error.publicCode === 'string'
        ? error.publicCode
        : 'invalid_response';
    const message = `HUG 든든전세 API 수집 실패(${code}) · 기존 자료 유지`;
    store.finishUnit(source, unit, 'failed', fetched, 0, code);
    store.finishRun(run, 'failed', 0, message, 0, code);
    return [{ source, status: 'failed', count: 0, code, message }];
  }
}
