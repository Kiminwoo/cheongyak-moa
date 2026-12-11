import React, { useState } from 'react';
import type { MatchedNotice } from '@cheongyak-moa/contracts';

// 카카오 JavaScript SDK 2.8.5 (developers.kakao.com 다운로드 페이지의 SRI 값과 같습니다).
const KAKAO_SDK = 'https://t1.kakaocdn.net/kakao_js_sdk/2.8.5/kakao.min.js';
const KAKAO_SDK_SRI = 'sha384-v6JKY3z4FUkWq21oZDHZe74YvuPk/WUrVLrDHTBojHXClOSa3iXy7sCXPY1jkFbj';
const NOTICE_PARAM = 'notice';
const PENDING_KEY = 'cheongyak-shared-notice';

interface KakaoLink {
  mobileWebUrl: string;
  webUrl: string;
}
interface KakaoSdk {
  init(key: string): void;
  isInitialized(): boolean;
  Share: {
    sendDefault(template: {
      objectType: 'feed';
      content: { title: string; description: string; imageUrl: string; link: KakaoLink };
      buttons: { title: string; link: KakaoLink }[];
    }): void;
  };
}
declare global {
  interface Window {
    Kakao?: KakaoSdk;
  }
}

export function kakaoShareKey() {
  if (typeof document === 'undefined') return '';
  return document.querySelector<HTMLMetaElement>('meta[name="kakao-js-key"]')?.content ?? '';
}

export function noticeShareUrl(id: string, origin = window.location.origin) {
  const url = new URL('/', origin);
  url.searchParams.set(NOTICE_PARAM, id);
  return url.toString();
}

export function noticeShareText(n: MatchedNotice) {
  const period =
    n.starts && n.deadline ? `접수 ${n.starts} ~ ${n.deadline}` : '접수 일정은 원문에서 확인';
  return `${[n.region, n.city].filter(Boolean).join(' ')} · ${n.subtype} · ${period}`;
}

// 공유 링크(?notice=…)로 들어오면 로그인을 거쳐도 공고를 열 수 있게 탭 저장소에 잠시 보관합니다.
export function rememberSharedNotice() {
  if (typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  const id = url.searchParams.get(NOTICE_PARAM);
  if (!id) return;
  try {
    if (id.length <= 200) sessionStorage.setItem(PENDING_KEY, id);
  } catch {
    // 저장소가 막힌 브라우저에서는 주소의 값만 씁니다.
  }
  url.searchParams.delete(NOTICE_PARAM);
  window.history.replaceState(null, '', url.pathname + url.search + url.hash);
}

export function takeSharedNotice() {
  try {
    const id = sessionStorage.getItem(PENDING_KEY);
    sessionStorage.removeItem(PENDING_KEY);
    return id;
  } catch {
    return null;
  }
}

let sdk: Promise<KakaoSdk> | null = null;
function loadKakao(key: string) {
  sdk ??= new Promise<KakaoSdk>((resolve, reject) => {
    const ready = () => {
      const kakao = window.Kakao;
      if (!kakao) return reject(new Error('kakao sdk missing'));
      if (!kakao.isInitialized()) kakao.init(key);
      resolve(kakao);
    };
    if (window.Kakao) return ready();
    const script = document.createElement('script');
    script.src = KAKAO_SDK;
    script.integrity = KAKAO_SDK_SRI;
    script.crossOrigin = 'anonymous';
    script.async = true;
    script.onload = ready;
    script.onerror = () => reject(new Error('kakao sdk load failed'));
    document.head.appendChild(script);
  }).catch((error: unknown) => {
    sdk = null;
    throw error;
  });
  return sdk;
}

async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export function KakaoSymbol() {
  return (
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 18 18">
      <path
        fill="currentColor"
        d="M9 1.5C4.58 1.5 1 4.32 1 7.8c0 2.24 1.49 4.2 3.73 5.32l-.95 3.47c-.08.3.26.54.52.37l4.13-2.74c.19.02.38.03.57.03 4.42 0 8-2.82 8-6.3S13.42 1.5 9 1.5Z"
      />
    </svg>
  );
}

// 카카오 키가 있으면 카카오톡 공유, 없거나 실패하면 휴대폰 공유 창 또는 링크 복사로 보냅니다.
export function ShareActions({
  notice: n,
  onMessage,
}: {
  notice: MatchedNotice;
  onMessage: (message: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const key = kakaoShareKey();
  const url = noticeShareUrl(n.id);
  const text = noticeShareText(n);

  async function shareLink() {
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: n.title, text, url });
        return;
      } catch (error) {
        if (error instanceof Error && error.name === 'AbortError') return;
      }
    }
    onMessage(
      (await copyText(`${n.title}\n${text}\n${url}`))
        ? '공고 링크를 복사했어요. 원하는 곳에 붙여넣어 보내세요.'
        : `링크를 복사하지 못했어요. 주소를 직접 복사해 주세요: ${url}`,
    );
  }

  async function shareKakao() {
    setBusy(true);
    try {
      const kakao = await loadKakao(key);
      const link = { mobileWebUrl: url, webUrl: url };
      kakao.Share.sendDefault({
        objectType: 'feed',
        content: {
          title: n.title,
          description: text,
          imageUrl: new URL('/icons/icon-512.png', window.location.origin).toString(),
          link,
        },
        buttons: [{ title: '공고 보기', link }],
      });
    } catch {
      onMessage('카카오톡 공유를 열지 못했어요. 다른 방법으로 공유해 주세요.');
      await shareLink();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="share-actions">
      {key && (
        <button className="kakao-share" disabled={busy} onClick={shareKakao}>
          <KakaoSymbol />
          카카오톡 공유
        </button>
      )}
      <button className="secondary" onClick={shareLink}>
        {key ? '링크 공유' : '공고 공유하기'}
      </button>
    </div>
  );
}
