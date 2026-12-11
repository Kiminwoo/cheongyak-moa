import React, { useCallback, useEffect, useState } from 'react';
import type { FormEvent, MouseEvent } from 'react';
import { errorMessage, isRecord } from '@cheongyak-moa/contracts';
import type { AccountRole, RequestFn } from '@cheongyak-moa/contracts';
import { request } from './lib.js';
import App from './App.js';
import { KakaoSymbol } from './Share.js';
import { PageSkeleton } from './Skeleton.js';

interface SessionInfo {
  role: AccountRole | null;
  name?: string;
  provider?: 'kakao';
  kakao?: boolean;
}

const kakaoMessages: Record<string, string> = {
  'kakao-failed': '카카오 로그인에 실패했습니다. 잠시 후 다시 시도해 주세요.',
  'kakao-cancelled': '카카오 로그인을 취소했습니다.',
};

// 카카오 로그인 후 주소에 남는 결과 표시(?login=…)를 읽고 주소에서는 지웁니다.
function takeLoginResult() {
  if (typeof window === 'undefined') return '';
  const url = new URL(window.location.href);
  const result = url.searchParams.get('login');
  if (!result) return '';
  url.searchParams.delete('login');
  window.history.replaceState(null, '', url.pathname + url.search + url.hash);
  return kakaoMessages[result] ?? '';
}

export default function AccountGate({ requestFn = request }: { requestFn?: RequestFn }) {
  const [role, setRole] = useState<AccountRole | null>(null);
  const [name, setName] = useState('');
  const [kakao, setKakao] = useState(false);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [kakaoBusy, setKakaoBusy] = useState(false);
  const [error, setError] = useState(takeLoginResult);
  useEffect(() => {
    const controller = new AbortController();
    requestFn<SessionInfo>('/api/session', { signal: controller.signal })
      .then((value) => {
        if (controller.signal.aborted) return;
        setRole(value.role);
        setName(value.provider === 'kakao' ? value.name || '카카오 사용자' : '');
        setKakao(Boolean(value.kakao));
      })
      .catch(() => {
        if (!controller.signal.aborted) setError('로그인 서버에 연결하지 못했습니다.');
      })
      .finally(() => {
        if (!controller.signal.aborted) setReady(true);
      });
    return () => controller.abort();
  }, [requestFn]);

  // 카카오로 넘어갔다가 뒤로 가기로 돌아오면 브라우저가 이전 화면을 그대로 되살리므로 로딩 표시를 끕니다.
  useEffect(() => {
    const reset = (event: PageTransitionEvent) => {
      if (event.persisted) setKakaoBusy(false);
    };
    window.addEventListener('pageshow', reset);
    return () => window.removeEventListener('pageshow', reset);
  }, []);

  const sessionRequest = useCallback<RequestFn>(
    async (path, options) => {
      try {
        return await requestFn(path, options);
      } catch (error) {
        if (isRecord(error) && error.status === 401) {
          setRole(null);
          setError('로그인 세션이 만료됐습니다. 다시 로그인해 주세요.');
        }
        throw error;
      }
    },
    [requestFn],
  );

  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || kakaoBusy) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    setBusy(true);
    setError('');
    try {
      const { role } = await requestFn<{ role: AccountRole }>('/api/login', {
        method: 'POST',
        body: { username: fields.get('username'), password: fields.get('password') },
      });
      form.reset();
      setRole(role);
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      setBusy(false);
    }
  }
  async function logout() {
    await requestFn('/api/logout', { method: 'POST', body: {} });
    setRole(null);
    setName('');
    setError('');
  }
  // 카카오 버튼은 누르자마자 로딩을 보여주고, 카카오 화면으로 넘어가기 전 다시 누르는 것을 막습니다.
  function startKakao(event: MouseEvent<HTMLAnchorElement>) {
    if (busy || kakaoBusy) {
      event.preventDefault();
      return;
    }
    setKakaoBusy(true);
    setError('');
  }
  const pending = busy || kakaoBusy;
  if (role)
    return <App requestFn={sessionRequest} account={{ role, name: name || undefined, logout }} />;
  // 로그인 여부를 확인하는 동안에는 빈 로그인 폼 대신 화면 틀을 보여줍니다.
  if (!ready) return <PageSkeleton />;
  return (
    <main aria-labelledby="login-title" className="account-screen">
      <section className="account-card">
        <img src="/favicon.svg" alt="" width="48" height="48" />
        <h1 id="login-title">청약모아 로그인</h1>
        <p className="account-subtitle">흩어진 청약 공고를 한곳에서 확인하세요.</p>
        {kakao && (
          <a
            className="kakao-login"
            href="/api/auth/kakao"
            onClick={startKakao}
            aria-disabled={pending || undefined}
            aria-busy={kakaoBusy || undefined}
          >
            <KakaoSymbol />
            <span>{kakaoBusy ? '카카오 로그인 중…' : '카카오 로그인'}</span>
            {kakaoBusy && <span className="btn-spinner" aria-hidden="true" />}
          </a>
        )}
        {kakao && (
          <p className="account-note">
            카카오에서는 회원번호와 닉네임만 받아 오며, 비밀번호는 청약모아에 전달되지 않아요.
          </p>
        )}
        <details className="account-admin" open={!kakao}>
          <summary>{kakao ? '관리자 계정으로 로그인' : '계정으로 로그인'}</summary>
          <form onSubmit={login}>
            <label htmlFor="account-name">계정</label>
            <input
              id="account-name"
              name="username"
              autoComplete="username"
              required
              disabled={busy}
            />
            <label htmlFor="account-password">비밀번호</label>
            <input
              id="account-password"
              name="password"
              type="password"
              autoComplete="current-password"
              required
              disabled={busy}
            />
            <button
              type="submit"
              className="primary"
              disabled={!ready || pending}
              aria-busy={busy || undefined}
            >
              <span>{busy ? '로그인 중…' : '로그인'}</span>
              {busy && <span className="btn-spinner" aria-hidden="true" />}
            </button>
          </form>
        </details>
        {error && <p role="alert">{error}</p>}
      </section>
    </main>
  );
}
