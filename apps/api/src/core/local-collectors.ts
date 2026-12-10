import { isRecord } from '@cheongyak-moa/contracts';
import type { Environment, FetchJSON, CollectionResult, Notice } from '@cheongyak-moa/contracts';
import { isActiveNotice, koreaToday } from '@cheongyak-moa/domain';
import type { Store } from './store.js';
import { myhomeKey } from './config.js';
import { getJSON } from './collectors.js';
import {
  MYHOME_BASE,
  MYHOME_FEEDS,
  applySupplement,
  lhPanId,
  lhSupplements,
  myhomeIssuerCensus,
  myhomePage,
  normalizeMyhome,
} from './myhome.js';
import { inspectNotice } from './data-quality.js';
import { saveRaw } from './ingestion.js';
import { boardIdentity } from './board-collectors.js';
import { COVERAGE_UNITS } from './coverage.js';
import { collectIH } from './ih-collector.js';
import { collectHug } from './hug-collector.js';
import { collectSeoulYouth } from './seoul-youth.js';
import { collectBmc } from './bmc-collector.js';
import { collectAgencyBoards } from './agency-boards.js';
import { collectSocialHousing } from './social-housing.js';
import type { BoardFetch } from './board-http.js';

interface LocalCollectionOptions {
  env?: Environment;
  fetchFn?: FetchJSON;
  rawDir?: string;
  today?: string;
  onlyFailed?: boolean;
  includeClosed?: boolean;
  includeIh?: boolean;
  includeHug?: boolean;
  includeSeoulYouth?: boolean;
  includeBmc?: boolean;
  includeAgencyBoards?: boolean;
  includeSocialHousing?: boolean;
  boardFetch?: BoardFetch;
}

export async function collectLocal(
  store: Store,
  options: LocalCollectionOptions = {},
): Promise<CollectionResult[]> {
  const results: CollectionResult[] = [];
  for (const feed of MYHOME_FEEDS) results.push(...(await collectMyhomeFeed(store, feed, options)));
  if (options.includeSeoulYouth) results.push(...(await collectSeoulYouth(store, options)));
  if (options.includeBmc)
    results.push(...(await collectBmc(store, { ...options, fetchFn: options.boardFetch })));
  // 울산·충북·전북 공사 게시판도 실패해도 발행을 막지 않습니다(optionalForSnapshot).
  if (options.includeSocialHousing)
    results.push(
      ...(await collectSocialHousing(store, { ...options, fetchFn: options.boardFetch })),
    );
  if (options.includeAgencyBoards)
    results.push(
      ...(await collectAgencyBoards(store, { ...options, fetchFn: options.boardFetch })),
    );
  if (options.includeIh !== false && (options.env ?? process.env).IH_SERVICE_KEY?.trim())
    results.push(...(await collectIH(store, options)));
  // HUG 키가 없으면 건너뜁니다. 실패해도 다른 출처 발행은 막지 않습니다(optionalForSnapshot).
  if (options.includeHug !== false && (options.env ?? process.env).HUG_SERVICE_KEY?.trim())
    results.push(...(await collectHug(store, options)));
  return results;
}

async function collectMyhomeFeed(
  store: Store,
  feed: (typeof MYHOME_FEEDS)[number],
  {
    env = process.env,
    fetchFn = fetch,
    rawDir = 'data/raw',
    today = koreaToday(),
    onlyFailed = false,
    includeClosed = false,
  }: LocalCollectionOptions,
): Promise<CollectionResult[]> {
  const selected = feed.sources.filter(
    (source) =>
      !onlyFailed ||
      store
        .coverage()
        .some(
          (unit) => unit.sourceId === source && unit.unit === feed.unit && unit.status === 'failed',
        ),
  );
  if (!selected.length) return [];
  let key = myhomeKey(env);
  if (!key)
    return selected.map((source) => ({
      source,
      status: 'unconfigured',
      count: 0,
      message: `마이홈 ${feed.label} 모집공고 API 인증키·활용 승인 필요`,
    }));
  try {
    key = decodeURIComponent(key);
  } catch {
    /* 일반 Decoding 키 유지 */
  }
  const runs = selected.map((source) => {
    store.beginUnit(
      COVERAGE_UNITS.find((unit) => unit.sourceId === source && unit.unit === feed.unit)!,
    );
    return { source, id: store.beginRun(source) };
  });
  let fetched = 0;
  try {
    const rows: Record<string, unknown>[] = [];
    const fingerprints = new Set<string>();
    let expectedTotal: number | undefined;
    let complete = false;
    for (let page = 1; page <= 100; page++) {
      const url = new URL(feed.operation, MYHOME_BASE);
      for (const [name, value] of Object.entries({
        serviceKey: key,
        pageNo: String(page),
        numOfRows: '100',
        _type: 'json',
      }))
        url.searchParams.set(name, value);
      const payload = await getJSON(url, fetchFn);
      const parsed = myhomePage(payload);
      if (expectedTotal != null && parsed.total !== expectedTotal)
        throw new Error('수집 중 전체 건수 변경');
      expectedTotal = parsed.total;
      const fingerprint = JSON.stringify(parsed.rows);
      if (parsed.rows.length && fingerprints.has(fingerprint))
        throw new Error('마이홈 페이지 반복');
      fingerprints.add(fingerprint);
      rows.push(...parsed.rows);
      fetched = rows.length;
      if (rows.length > parsed.total) throw new Error('마이홈 전체 건수 초과');
      saveRaw(rawDir, 'myhome', runs[0].id, `${feed.type}-${page}`, payload);
      if (rows.length === parsed.total) {
        complete = true;
        break;
      }
      if (!parsed.rows.length) throw new Error('마이홈 응답 일부 누락');
    }
    if (!complete) throw new Error('마이홈 페이지 제한');
    const prepared = normalizeMyhome(rows, feed);
    const notices = prepared.notices
      .filter((notice) => selected.some((source) => source === notice.sourceId))
      .map((notice) => ({
        ...notice,
        quality: inspectNotice(notice),
      }));
    if (notices.some((notice) => notice.quality.some((issue) => issue.severity === 'error')))
      throw new Error('공고 필수 항목·접수 일정 오류');
    let active = notices.filter((notice) => isActiveNotice(notice, today));
    const terminal = notices.filter(
      (notice) => !isActiveNotice(notice, today) && (includeClosed || store.get(notice.id)),
    );
    const changes = new Map<string, number>();
    const supplements = lhSupplements(rows, feed);
    let supplemented = 0;
    store.transaction(() => {
      const existing = store.all();
      const boardIds = new Set(
        existing
          .filter((notice) => notice.provenance?.method === 'web' && notice.type === feed.type)
          .map((notice) => boardIdentity(notice.sourceUrl, notice.sourceId)),
      );
      // LH 목록 API 공고를 공고번호로 찾아 마이홈 일정·금액을 채웁니다.
      const lhNotices = new Map(
        existing
          .filter((notice) => notice.sourceId === 'lh' && !notice.provider)
          .map((notice) => [notice.externalId, notice]),
      );
      for (const [panId, supplement] of supplements) {
        const target = lhNotices.get(panId);
        // LH 상세 API로 받은 원 출처 일정이 있으면 마이홈 행으로 덮지 않습니다.
        if (!target || target.provenance?.supplementedBy === 'lh-detail') continue;
        const { updatedAt, lastSeenAt, favorite, version, ...body } = target;
        const next = applySupplement(body, supplement);
        supplemented += Number(store.writeNotice({ ...next, quality: inspectNotice(next) }));
      }
      const isLhCopy = (notice: Notice) =>
        notice.sourceId === 'lh' && lhNotices.has(lhPanId(notice.sourceUrl) ?? '');
      active = active.filter((notice) => !isLhCopy(notice));
      for (const notice of [...active, ...terminal.filter((notice) => !isLhCopy(notice))]) {
        const identity = boardIdentity(notice.sourceUrl, notice.sourceId);
        if (identity && boardIds.has(identity)) continue;
        changes.set(
          notice.sourceId,
          (changes.get(notice.sourceId) ?? 0) + Number(store.writeNotice(notice)),
        );
      }
      // LH 목록과 겹치는 마이홈 사본은 present에서 빼서 이전에 저장된 중복도 내립니다.
      const present = new Set(
        notices.filter((notice) => !isLhCopy(notice)).map((notice) => notice.id),
      );
      // 현재 모집 목록 누락은 마감으로 단정하지 않고 서비스 노출만 중단합니다.
      for (const old of existing)
        if (
          old.provider === 'myhome' &&
          old.type === feed.type &&
          selected.some((source) => source === old.sourceId) &&
          !present.has(old.id) &&
          !old.withdrawnFromProvider
        ) {
          const { updatedAt, lastSeenAt, favorite, version, ...body } = old;
          store.writeNotice({ ...body, withdrawnFromProvider: true });
        }
      for (const run of runs) {
        const subset = active.filter((notice) => notice.sourceId === run.source);
        store.finishUnit(run.source, feed.unit, 'success', fetched, subset.length);
        const message = `마이홈 ${feed.label} 목록 · ${subset.length}건 · ${changes.get(run.source) ?? 0}건 신규·변경 · 수집 대상 외 공급기관 ${prepared.ignored}행 제외 · LH 공고 일정·금액 보강 ${supplemented}건. 해당 기관 자체 공고 전체를 뜻하지 않습니다.`;
        store.finishRun(
          run.id,
          'success',
          subset.length,
          message,
          subset.reduce((sum, notice) => sum + notice.quality.length, 0),
        );
      }
    });
    const issuers = myhomeIssuerCensus(rows);
    return runs.map((run, index) => ({
      ...(index === 0 ? { issuers } : {}),
      source: run.source,
      status: 'success',
      count: active.filter((notice) => notice.sourceId === run.source).length,
      changes: changes.get(run.source) ?? 0,
      message: store.runs().find((item) => item.id === run.id)!.message!,
    }));
  } catch (error) {
    const code =
      isRecord(error) && typeof error.publicCode === 'string'
        ? error.publicCode
        : 'invalid_response';
    const message =
      code === 'authentication'
        ? `마이홈 ${feed.label} API(15108420)의 인증키·활용 승인 상태를 확인해 주세요. 기존 자료는 유지됩니다.`
        : code === 'invalid_request'
          ? `마이홈 ${feed.label} API가 요청 파라미터를 거부했습니다. 기존 자료는 유지됩니다.`
          : code === 'network_denied'
            ? `실행 환경에서 마이홈 ${feed.label} API 접속이 차단되었습니다. 기존 자료는 유지됩니다.`
            : `마이홈 ${feed.label} 응답 형식·페이지·공고 항목 검증에 실패했습니다. 기존 자료는 유지됩니다.`;
    return runs.map((run) => {
      store.finishUnit(run.source, feed.unit, 'failed', fetched, 0, code);
      store.finishRun(run.id, 'failed', 0, message, 0, code);
      return { source: run.source, status: 'failed', count: 0, code, message };
    });
  }
}
