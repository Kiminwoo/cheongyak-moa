import React, { useCallback, useEffect, useState } from 'react';
import { errorMessage } from '@cheongyak-moa/contracts';
import type { RequestFn } from '@cheongyak-moa/contracts';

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

export function applicationServerKey(key: string) {
  const base64 = (key + '='.repeat((4 - (key.length % 4)) % 4))
    .replaceAll('-', '+')
    .replaceAll('_', '/');
  return Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
}

async function currentSubscription() {
  const registration = await navigator.serviceWorker.getRegistration();
  return (await registration?.pushManager.getSubscription()) ?? null;
}

const SUBSCRIPTION_PATH = '/api/push/subscription';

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
    [status, setStatus] = useState('');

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
    try {
      // iPhone은 버튼을 누른 직후에만 권한 요청 창을 띄울 수 있어 가장 먼저 요청합니다.
      const result = await window.Notification.requestPermission();
      setPermission(result);
      if (result !== 'granted') {
        setStatus('알림이 허용되지 않았어요. 휴대폰 설정에서 청약모아 알림을 켜 주세요.');
        return;
      }
      const registration = await navigator.serviceWorker.ready;
      const subscription =
        (await registration.pushManager.getSubscription()) ??
        (await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: applicationServerKey(publicKey),
        }));
      await requestFn(SUBSCRIPTION_PATH, {
        method: 'POST',
        body: { subscription: subscription.toJSON() },
      });
      setSubscribed(true);
      setStatus('새 공고 알림을 켰어요. 매일 새 공고가 반영되면 알려드릴게요.');
    } catch (cause) {
      setStatus(errorMessage(cause) || '알림을 켜지 못했어요. 잠시 후 다시 시도해 주세요.');
    } finally {
      setBusy(false);
    }
  }

  async function disable() {
    setBusy(true);
    setStatus('');
    try {
      const subscription = await currentSubscription();
      if (subscription) {
        const { endpoint } = subscription;
        await subscription.unsubscribe();
        await requestFn(SUBSCRIPTION_PATH, { method: 'DELETE', body: { endpoint } });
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
      {support === 'supported' && permission === 'denied' && (
        <div className="detail-alert">
          알림이 차단되어 있어요. 휴대폰 설정 또는 브라우저 사이트 설정에서 청약모아 알림을 허용한
          뒤 다시 시도해 주세요.
        </div>
      )}
      {support === 'supported' && permission !== 'denied' && (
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
              {busy ? '설정 중…' : '새 공고 알림 받기'}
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
    </div>
  );
}
