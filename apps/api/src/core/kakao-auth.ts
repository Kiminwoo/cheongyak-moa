import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { isRecord } from '@cheongyak-moa/contracts';

export interface KakaoUser {
  id: string;
  nickname: string;
}

export interface KakaoAuthOptions {
  restApiKey: string;
  clientSecret: string;
  sessionSecret: string;
  redirectUri?: string;
  secure: boolean;
  now?: () => number;
  fetchFn?: typeof fetch;
}

const sessionAge = 7 * 24 * 60 * 60 * 1000;
const stateAge = 10 * 60;
const authorizeUrl = 'https://kauth.kakao.com/oauth/authorize';
const tokenUrl = 'https://kauth.kakao.com/oauth/token';
const userUrl = 'https://kapi.kakao.com/v2/user/me';

// 키 세 개가 모두 있을 때만 카카오 로그인을 켭니다. 없으면 기존 계정 로그인만 동작합니다.
export function kakaoOptionsFromEnv(
  env: Record<string, string | undefined>,
  secure: boolean,
): KakaoAuthOptions | null {
  const restApiKey = env.KAKAO_REST_API_KEY?.trim();
  const clientSecret = env.KAKAO_CLIENT_SECRET?.trim();
  const sessionSecret = env.SESSION_SECRET?.trim();
  if (!restApiKey || !clientSecret || !sessionSecret || sessionSecret.length < 32) return null;
  return {
    restApiKey,
    clientSecret,
    sessionSecret,
    redirectUri: env.KAKAO_REDIRECT_URI?.trim() || undefined,
    secure,
  };
}

function readCookie(req: IncomingMessage, name: string) {
  return req.headers.cookie
    ?.split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(name + '='))
    ?.slice(name.length + 1);
}

export function createKakaoAuth({
  restApiKey,
  clientSecret,
  sessionSecret,
  redirectUri,
  secure,
  now = Date.now,
  fetchFn = fetch,
}: KakaoAuthOptions) {
  const cookie = secure ? '__Host-cheongyak-kakao' : 'cheongyak-local-kakao';
  const stateCookie = secure ? '__Host-cheongyak-kakao-state' : 'cheongyak-local-kakao-state';
  const scope = secure ? 'production' : 'local';
  const attributes = `Path=/; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`;
  const mac = (value: string) =>
    createHmac('sha256', sessionSecret)
      .update(`cheongyak-kakao-v1.${scope}.${value}`)
      .digest('base64url');
  const same = (a: string, b: string) =>
    a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

  function session(req: IncomingMessage): KakaoUser | null {
    const token = readCookie(req, cookie);
    if (!token || token.length > 300) return null;
    const [id, until, name, signature, extra] = token.split('.');
    if (
      !/^\d{1,20}$/.test(id ?? '') ||
      !/^\d{13}$/.test(until ?? '') ||
      !/^[\w-]{0,120}$/.test(name ?? '') ||
      !/^[\w-]{43}$/.test(signature ?? '') ||
      extra !== undefined
    )
      return null;
    const expires = Number(until);
    const time = now();
    if (expires <= time || expires > time + sessionAge) return null;
    if (!same(signature, mac(`${id}.${until}.${name}`))) return null;
    return { id, nickname: Buffer.from(name, 'base64url').toString('utf8') };
  }

  function callbackUri(req: IncomingMessage) {
    if (redirectUri) return redirectUri;
    const host = req.headers['x-forwarded-host'] || req.headers.host || 'localhost';
    return `${secure ? 'https' : 'http'}://${String(host).split(',')[0].trim()}/api/auth/kakao/callback`;
  }

  function redirect(res: ServerResponse, location: string, cookies: string[] = []) {
    res.writeHead(302, {
      Location: location,
      'Cache-Control': 'no-store, private',
      'Referrer-Policy': 'no-referrer',
      ...(cookies.length ? { 'Set-Cookie': cookies } : {}),
    });
    res.end();
  }

  async function login(code: string, uri: string): Promise<KakaoUser | null> {
    const token = await fetchFn(tokenUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=utf-8' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: restApiKey,
        client_secret: clientSecret,
        redirect_uri: uri,
        code,
      }),
      signal: AbortSignal.timeout(8000),
    });
    const tokenBody: unknown = await token.json().catch(() => null);
    if (!token.ok || !isRecord(tokenBody) || typeof tokenBody.access_token !== 'string')
      return null;
    const user = await fetchFn(userUrl, {
      headers: { Authorization: `Bearer ${tokenBody.access_token}` },
      signal: AbortSignal.timeout(8000),
    });
    const userBody: unknown = await user.json().catch(() => null);
    if (!user.ok || !isRecord(userBody)) return null;
    const id = userBody.id;
    if (typeof id !== 'number' && typeof id !== 'string') return null;
    const account = isRecord(userBody.kakao_account) ? userBody.kakao_account : {};
    const profile = isRecord(account.profile) ? account.profile : {};
    const properties = isRecord(userBody.properties) ? userBody.properties : {};
    const nickname =
      typeof profile.nickname === 'string'
        ? profile.nickname
        : typeof properties.nickname === 'string'
          ? properties.nickname
          : '';
    return { id: String(id), nickname: [...nickname].slice(0, 30).join('') };
  }

  // 처리한 경로면 true를 돌려줍니다.
  async function handle(req: IncomingMessage, res: ServerResponse, path: string) {
    if (path !== '/api/auth/kakao' && path !== '/api/auth/kakao/callback') return false;
    if (req.method !== 'GET') {
      res.writeHead(405, { Allow: 'GET' });
      res.end();
      return true;
    }
    const clearState = `${stateCookie}=; ${attributes}; Max-Age=0`;
    if (path === '/api/auth/kakao') {
      const state = randomBytes(24).toString('base64url');
      const target = new URL(authorizeUrl);
      target.search = new URLSearchParams({
        client_id: restApiKey,
        redirect_uri: callbackUri(req),
        response_type: 'code',
        state,
      }).toString();
      redirect(res, target.toString(), [
        `${stateCookie}=${state}; ${attributes}; Max-Age=${stateAge}`,
      ]);
      return true;
    }
    const query = new URL(req.url || '/', 'http://local').searchParams;
    const expected = readCookie(req, stateCookie) ?? '';
    const state = query.get('state') ?? '';
    const code = query.get('code') ?? '';
    if (query.get('error')) {
      redirect(res, '/?login=kakao-cancelled', [clearState]);
      return true;
    }
    if (!expected || !state || !same(expected, state) || !code || code.length > 512) {
      redirect(res, '/?login=kakao-failed', [clearState]);
      return true;
    }
    let user: KakaoUser | null = null;
    try {
      user = await login(code, callbackUri(req));
    } catch {
      user = null;
    }
    if (!user) {
      redirect(res, '/?login=kakao-failed', [clearState]);
      return true;
    }
    const expiry = now() + sessionAge;
    const name = Buffer.from(user.nickname, 'utf8').toString('base64url');
    const payload = `${user.id}.${expiry}.${name}`;
    redirect(res, '/', [
      clearState,
      `${cookie}=${payload}.${mac(payload)}; ${attributes}; Max-Age=${Math.floor(sessionAge / 1000)}`,
    ]);
    return true;
  }

  return { handle, session, clearCookie: `${cookie}=; ${attributes}; Max-Age=0` };
}

export type KakaoAuth = ReturnType<typeof createKakaoAuth>;
