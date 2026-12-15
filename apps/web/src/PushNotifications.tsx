import React, { useCallback, useEffect, useRef, useState } from 'react';
import { errorMessage } from '@cheongyak-moa/contracts';
import type { RequestFn } from '@cheongyak-moa/contracts';

declare const __BUILD_ID__: string | undefined;
// 휴대폰에서 어느 버전이 실행 중인지 확인할 수 있게 알림 창 아래에 표시합니다.
export const BUILD_ID = typeof __BUILD_ID__ === 'string' ? __BUILD_ID__ : 'dev';

// 공개 화면에서 서버가 알림 공개키를 넣어 준 경우에만 알림 기능을 노출합니다.
export const pushPublicKey = () =>
  document.querySelector<HTMLMetaElement>('meta[name="cheongyak-push-key"]')?.content || null;

export type PushSupport = 'supported' | 'needs-install' | 'unsupported';

export function pushSupport(installed: boolean): PushSupport {
  const ready =
    window.isSecureContext &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window;
  if (ready) return 'supported';
  const ios =
    /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  // iPhone·iPad는 홈 화면에 추가한 앱에서만 웹 알림을 허용합니다(iOS 16.4 이상).
  return ios && !installed ? 'needs-install' : 'unsupported';
}

export type BrowserKind = 'samsung' | 'chrome' | 'ios' | 'other';

// iPadOS는 데스크톱 Safari처럼 Mac으로 소개하므로 터치 지원 여부로 구분합니다.
export function detectBrowser(
  userAgent = navigator.userAgent,
  platform = navigator.platform,
  touchPoints = navigator.maxTouchPoints ?? 0,
): BrowserKind {
  if (/SamsungBrowser\//.test(userAgent)) return 'samsung';
  if (/iPhone|iPad|iPod/.test(userAgent) || (platform === 'MacIntel' && touchPoints > 1))
    return 'ios';
  if (/Chrome\//.test(userAgent) && !/Edg\/|OPR\/|Whale\//.test(userAgent)) return 'chrome';
  return 'other';
}

const browserLabels: Record<BrowserKind, string> = {
  samsung: '삼성 인터넷',
  chrome: 'Chrome',
  ios: 'iPhone·iPad',
  other: '이 브라우저',
};
const permissionLabels: Record<NotificationPermission, string> = {
  granted: '허용됨',
  denied: '차단됨',
  default: '아직 정하지 않음',
};

export type PermissionProblem = 'denied' | 'silent' | 'timeout';

// 웹에서는 휴대폰 설정 화면을 읽을 수 없어, 확인할 수 있는 상태(브라우저·권한)만 보여주고
// 나머지는 확인할 곳을 안내합니다.
export function PermissionGuide({
  browser,
  installed,
  permission,
  problem,
}: {
  browser: BrowserKind;
  installed: boolean;
  permission: NotificationPermission | null;
  problem: PermissionProblem;
}) {
  const reason =
    problem === 'denied'
      ? '이 사이트의 알림이 차단되어 있어 허용 창을 다시 띄울 수 없어요.'
      : problem === 'silent'
        ? '브라우저가 허용 창을 띄우지 않고 요청을 바로 막았어요. 알림 요청을 여러 번 닫았거나, 알림 요청을 조용히 처리하는 설정이 켜져 있을 때 이렇게 돼요.'
        : '허용 창이 화면에 나타나지 않았어요. 설치한 앱에서는 허용 창이 보이지 않을 수 있어요.';
  const steps =
    browser === 'samsung'
      ? [
          '삼성 인터넷 메뉴(≡) → 설정 → 사이트 및 다운로드 → 알림에서 ‘알림 허용 요청’을 켜 주세요.',
          '같은 화면의 사이트 목록에 청약모아가 차단으로 있으면 허용으로 바꿔 주세요.',
        ]
      : browser === 'chrome'
        ? [
            installed
              ? '설치한 앱 대신 Chrome 브라우저에서 청약모아를 열어 주세요. 브라우저에서 켠 알림은 설치한 앱에도 적용돼요.'
              : '주소창 왼쪽 아이콘 → 권한 → 알림 → 허용을 선택해 주세요.',
            'Chrome 메뉴(⋮) → 설정 → 사이트 설정 → 알림에서 ‘조용한 메시지 사용’을 끄고, 청약모아가 차단 목록에 있으면 허용으로 바꿔 주세요.',
          ]
        : browser === 'ios'
          ? ['설정 앱 → 알림 → 청약모아에서 ‘알림 허용’을 켜 주세요.']
          : ['브라우저의 사이트 설정에서 청약모아 알림을 허용해 주세요.'];
  const system =
    browser === 'ios'
      ? null
      : `휴대폰 설정 → 애플리케이션 → ${browser === 'samsung' ? '삼성 인터넷' : browser === 'chrome' ? 'Chrome' : '사용 중인 브라우저'}${installed ? '(또는 청약모아 앱)' : ''} → 알림이 켜져 있는지도 확인해 주세요. 이 항목은 사이트에서 확인할 수 없어요.`;
  return (
    <div className="detail-alert permission-guide" role="status">
      <p>{reason}</p>
      <p className="helper">
        확인한 상태 · 브라우저: {browserLabels[browser]} · 알림 권한:{' '}
        {permission ? permissionLabels[permission] : '확인 불가'}
        {installed ? ' · 설치한 앱으로 열림' : ''}
      </p>
      <ol>
        {steps.map((step) => (
          <li key={step}>{step}</li>
        ))}
        {system && <li>{system}</li>}
        <li>허용한 뒤 이 화면으로 돌아와 ‘새 공고 알림 받기’를 다시 눌러 주세요.</li>
      </ol>
    </div>
  );
}

// Android에서는 웹 페이지가 휴대폰 설정 화면을 직접 열 수 없어서(Chrome은 설정 앱 실행을 막습니다)
// 알림 받기를 누르기 전에 미리 허용해 둘 곳을 순서대로 안내합니다. 미리 허용하면 허용 창 없이 바로 진행돼요.
export function AndroidSetupGuide({
  browser,
  installed,
}: {
  browser: BrowserKind;
  installed: boolean;
}) {
  const app = browser === 'samsung' ? '삼성 인터넷' : 'Chrome';
  return (
    <details className="detail-alert setup-guide" open>
      <summary>알림 받기 전에 휴대폰 설정을 먼저 확인해 주세요</summary>
      <ol>
        <li>
          휴대폰 <strong>설정 → 애플리케이션 → {app}</strong>
          {installed ? '(목록에 청약모아가 있으면 청약모아도)' : ''} → <strong>알림</strong>에서
          ‘알림 허용’을 켜 주세요.
        </li>
        {browser === 'samsung' ? (
          <li>
            삼성 인터넷 <strong>메뉴(≡) → 설정 → 사이트 및 다운로드 → 알림</strong>에서 ‘알림 허용
            요청’을 켜고, 청약모아가 차단 목록에 있으면 허용으로 바꿔 주세요.
          </li>
        ) : (
          <li>
            Chrome 앱을 열고 <strong>메뉴(⋮) → 설정 → 사이트 설정 → 알림</strong>에서 ‘알림’을 켜고
            ‘조용한 메시지 사용’은 꺼 주세요. 청약모아가 차단 목록에 있으면 허용으로 바꿔 주세요.
          </li>
        )}
        <li>이 화면으로 돌아와 아래 ‘새 공고 알림 받기’를 눌러 주세요.</li>
      </ol>
      <p className="helper">
        바탕화면 바로가기·설치한 앱은 {app}의 알림 설정을 그대로 따라요. 보안상 웹 페이지에서 휴대폰
        설정 화면을 바로 열 수는 없어서 순서대로 안내해 드려요.
      </p>
    </details>
  );
}

export function applicationServerKey(key: string) {
  const base64 = (key + '='.repeat((4 - (key.length % 4)) % 4))
    .replaceAll('-', '+')
    .replaceAll('_', '/');
  return Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
}

// 서비스 워커 호출이 응답하지 않는 휴대폰이 있어 모든 호출에 제한 시간을 둡니다.
async function currentSubscription() {
  return withTimeout(
    navigator.serviceWorker
      .getRegistration()
      .then((registration) => registration?.pushManager.getSubscription() ?? null),
    8_000,
    'timeout',
  ).then((subscription) => subscription ?? null);
}

const SUBSCRIPTION_PATH = '/api/push/subscription';

// 휴대폰 브라우저에서 서비스 워커 준비·구독이 응답 없이 멈추면 '설정 중'에 갇히므로 단계별로 제한 시간을 둡니다.
export function withTimeout<T>(promise: Promise<T>, ms: number, message: string) {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (cause: unknown) => {
        clearTimeout(timer);
        reject(cause instanceof Error ? cause : new Error(message));
      },
    );
  });
}

// 등록된 서비스 워커가 없으면 직접 등록하고, 활성화될 때까지 기다립니다.
async function activeRegistration(timeoutMs: number) {
  const registration = await withTimeout(
    navigator.serviceWorker
      .getRegistration()
      .then((current) => current ?? navigator.serviceWorker.register('/sw.js')),
    timeoutMs,
    'timeout',
  );
  if (registration.active) return registration;
  const worker = registration.installing ?? registration.waiting;
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), timeoutMs);
    const check = () => {
      if (registration.active) {
        clearTimeout(timer);
        resolve();
      } else if (worker?.state === 'redundant') {
        clearTimeout(timer);
        reject(new Error('redundant'));
      }
    };
    worker?.addEventListener('statechange', check);
    check();
  });
  return registration;
}

export function BellIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M6 16V11a6 6 0 1 1 12 0v5l2 2H4l2-2Zm4 4h4"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function PushSettings({
  publicKey,
  installed,
  requestFn,
  onInstallGuide,
}: {
  publicKey: string;
  installed: boolean;
  requestFn: RequestFn;
  onInstallGuide: () => void;
}) {
  const support = pushSupport(installed);
  const [subscribed, setSubscribed] = useState<boolean | null>(null),
    [permission, setPermission] = useState<NotificationPermission | null>(
      support === 'supported' ? window.Notification.permission : null,
    ),
    [busy, setBusy] = useState(false),
    [status, setStatus] = useState(''),
    [problem, setProblem] = useState<PermissionProblem | null>(null);
  const runRef = useRef(0);
  const [elapsed, setElapsed] = useState(0);
  const browser = detectBrowser();
  const android = /Android/i.test(navigator.userAgent);

  // 설정 앱에서 허용하고 돌아오면 바뀐 권한을 바로 반영합니다.
  useEffect(() => {
    if (support !== 'supported') return;
    const refresh = () => {
      if (document.visibilityState === 'visible') setPermission(window.Notification.permission);
    };
    document.addEventListener('visibilitychange', refresh);
    return () => document.removeEventListener('visibilitychange', refresh);
  }, [support]);

  // 진행 중에는 몇 초째인지 보여줘서 멈춘 것인지 기다리는 중인지 알 수 있게 합니다.
  useEffect(() => {
    if (!busy) return;
    setElapsed(0);
    const started = Date.now();
    const timer = setInterval(() => setElapsed(Math.floor((Date.now() - started) / 1000)), 1000);
    return () => clearInterval(timer);
  }, [busy]);

  function cancel() {
    runRef.current++;
    setBusy(false);
    setStatus('설정을 멈췄어요. 위 안내대로 휴대폰 설정에서 알림을 허용한 뒤 다시 눌러 주세요.');
  }

  const check = useCallback(async () => {
    if (support !== 'supported') return;
    try {
      setSubscribed(
        (await currentSubscription()) !== null && window.Notification.permission === 'granted',
      );
    } catch {
      setSubscribed(false);
    }
  }, [support]);
  useEffect(() => {
    void check();
  }, [check]);

  async function enable() {
    setBusy(true);
    setStatus('');
    // 어떤 브라우저 호출이 끝나지 않아도 버튼이 '설정 중'에 묶이지 않도록 전체 시간을 제한합니다.
    const run = ++runRef.current;
    const watchdog = setTimeout(() => {
      if (runRef.current !== run) return;
      runRef.current++;
      setBusy(false);
      setStatus(
        '휴대폰이 응답하지 않아 설정을 멈췄어요. 앱을 완전히 닫았다가 다시 연 뒤 시도해 주세요. (시간 초과)',
      );
    }, 90_000);
    // 취소했거나 시간이 지난 시도의 결과는 화면에 반영하지 않습니다.
    const live = () => runRef.current === run;
    const say = (message: string) => {
      if (live()) setStatus(message);
    };
    try {
      // iPhone은 버튼을 누른 직후에만 권한 요청 창을 띄울 수 있어 가장 먼저 요청합니다.
      // 설치한 Android 앱(독립 화면)에서는 Chrome이 권한 창을 주소창 아이콘으로만 띄워
      // 화면에 보이지 않을 수 있어, 응답이 없으면 설정에서 허용하도록 안내합니다.
      say(
        '알림 허용 창을 띄웠어요. 휴대폰 화면에서 ‘허용’을 눌러 주세요. 창이 보이지 않으면 ‘멈추기’를 누르고 위 안내대로 설정에서 허용해 주세요.',
      );
      setProblem(null);
      const askedAt = Date.now();
      const before = window.Notification.permission;
      let result: NotificationPermission;
      try {
        result =
          window.Notification.permission === 'granted'
            ? 'granted'
            : await withTimeout(window.Notification.requestPermission(), 30_000, 'timeout');
      } catch {
        if (live()) setProblem('timeout');
        say('');
        return;
      }
      if (!live()) return;
      setPermission(result);
      if (result !== 'granted') {
        // 사람이 창을 보고 고르기엔 너무 빨리 끝났으면 브라우저가 창 없이 막은 것으로 봅니다.
        const fast = Date.now() - askedAt < 1500;
        if (result === 'denied') setProblem(fast && before !== 'denied' ? 'silent' : 'denied');
        else if (fast) setProblem('silent');
        else say('알림을 허용하지 않았어요. 다시 눌러 ‘허용’을 선택해 주세요.');
        if (result === 'denied' || fast) say('');
        return;
      }
      say('앱 알림 기능을 준비하고 있어요…');
      const registration = await activeRegistration(15_000).catch(() => {
        throw new Error(
          '앱 알림 기능을 준비하지 못했어요. 페이지를 새로고침하거나 앱을 완전히 닫았다가 다시 연 뒤 시도해 주세요. (1단계)',
        );
      });
      say('휴대폰에 알림 주소를 요청하고 있어요…');
      const subscription = await withTimeout(
        registration.pushManager.getSubscription().then(
          (current) =>
            current ??
            registration.pushManager.subscribe({
              userVisibleOnly: true,
              applicationServerKey: applicationServerKey(publicKey),
            }),
        ),
        20_000,
        '휴대폰 알림 서비스가 응답하지 않아요. 인터넷 연결을 확인하고 다시 시도해 주세요. (2단계)',
      ).catch((cause: unknown) => {
        if (cause instanceof Error && cause.message.endsWith('(2단계)')) throw cause;
        const name = cause instanceof Error ? cause.name : 'Error';
        throw new Error(
          `휴대폰에서 알림 주소를 받지 못했어요. 잠시 후 다시 시도해 주세요. (2단계 · ${name})`,
        );
      });
      say('알림 설정을 저장하고 있어요…');
      await withTimeout(
        requestFn(SUBSCRIPTION_PATH, {
          method: 'POST',
          body: { subscription: subscription.toJSON() },
        }),
        15_000,
        '알림 설정을 저장하지 못했어요. 잠시 후 다시 시도해 주세요. (3단계)',
      ).catch((cause: unknown) => {
        if (cause instanceof Error && cause.message.endsWith('(3단계)')) throw cause;
        throw new Error(
          `알림 설정을 저장하지 못했어요. 잠시 후 다시 시도해 주세요. (3단계 · ${errorMessage(cause)})`,
        );
      });
      if (runRef.current !== run) return;
      setSubscribed(true);
      say('새 공고 알림을 켰어요. 매일 새 공고가 반영되면 알려드릴게요.');
    } catch (cause) {
      if (runRef.current === run)
        say(errorMessage(cause) || '알림을 켜지 못했어요. 잠시 후 다시 시도해 주세요.');
    } finally {
      clearTimeout(watchdog);
      if (runRef.current === run) setBusy(false);
    }
  }

  async function disable() {
    setBusy(true);
    setStatus('');
    try {
      const subscription = await currentSubscription();
      if (subscription) {
        const { endpoint } = subscription;
        await withTimeout(
          subscription.unsubscribe(),
          8_000,
          '알림을 끄지 못했어요. 잠시 후 다시 시도해 주세요.',
        );
        await withTimeout(
          requestFn(SUBSCRIPTION_PATH, { method: 'DELETE', body: { endpoint } }),
          10_000,
          '알림 설정을 지우지 못했어요. 잠시 후 다시 시도해 주세요.',
        );
      }
      setSubscribed(false);
      setStatus('새 공고 알림을 껐어요.');
    } catch (cause) {
      setStatus(errorMessage(cause) || '알림을 끄지 못했어요. 잠시 후 다시 시도해 주세요.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="push-settings">
      <p className="dialog-description">
        매일 아침 공고를 새로 모은 뒤, 새로 올라온 접수 예정·접수 중 공고가 있으면 휴대폰 알림으로
        알려드려요. 알림을 누르면 청약모아가 열립니다.
      </p>
      {support === 'needs-install' && (
        <div className="detail-alert">
          iPhone·iPad에서는 홈 화면에 추가한 청약모아 앱에서만 알림을 받을 수 있어요. Safari의 공유
          메뉴에서 ‘홈 화면에 추가’를 누른 뒤, 홈 화면 아이콘으로 열어 이 버튼을 다시 눌러 주세요.
          <div className="push-actions">
            <button className="secondary" onClick={onInstallGuide}>
              홈 화면 추가 방법 보기
            </button>
          </div>
        </div>
      )}
      {support === 'unsupported' && (
        <div className="detail-alert">
          이 브라우저에서는 알림을 받을 수 없어요. Android는 Chrome, iPhone은 iOS 16.4 이상에서 홈
          화면에 추가한 앱으로 열어 주세요.
        </div>
      )}
      {support === 'supported' &&
        android &&
        !subscribed &&
        !problem &&
        permission !== 'granted' &&
        permission !== 'denied' && <AndroidSetupGuide browser={browser} installed={installed} />}
      {support === 'supported' && !busy && (problem || permission === 'denied') && (
        <PermissionGuide
          browser={browser}
          installed={installed}
          permission={permission}
          problem={problem ?? 'denied'}
        />
      )}
      {support === 'supported' && (
        <div className="push-actions">
          <span className="push-state" role="status">
            {subscribed === null ? '확인 중…' : subscribed ? '알림 켜짐' : '알림 꺼짐'}
          </span>
          {subscribed ? (
            <button className="secondary" disabled={busy} onClick={disable}>
              알림 끄기
            </button>
          ) : (
            <button className="primary" disabled={busy || subscribed === null} onClick={enable}>
              {busy ? `설정 중… ${elapsed}초` : '새 공고 알림 받기'}
            </button>
          )}
          {busy && !subscribed && (
            <button className="secondary push-cancel" onClick={cancel}>
              멈추기
            </button>
          )}
        </div>
      )}
      {status && (
        <p className="helper" role="status">
          {status}
        </p>
      )}
      <p className="helper">
        알림 구독 정보(브라우저가 만든 알림 주소)만 저장하며 이름·연락처는 저장하지 않습니다. 알림을
        끄면 바로 삭제됩니다.
      </p>
      <p className="helper push-version">앱 버전 {BUILD_ID}</p>
    </div>
  );
}
