import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createAccountAuth, generateTemporaryAccount } from '../src/core/accounts.js';
import { createKakaoAuth, kakaoOptionsFromEnv } from '../src/core/kakao-auth.js';

const secret = 'test-session-secret-0123456789abcdef';

async function fixture(t: test.TestContext, fetchFn: typeof fetch) {
  const expiry = Date.now() + 60_000;
  const admin = generateTemporaryAccount('admin', 'admin', expiry);
  const kakao = createKakaoAuth({
    restApiKey: 'rest-key',
    clientSecret: 'client-secret',
    sessionSecret: secret,
    secure: false,
    fetchFn,
  });
  const auth = createAccountAuth([admin.account], { secure: false, kakao });
  const server = createServer(async (req, res) => {
    const path = new URL(req.url || '/', 'http://local').pathname;
    if (await auth.handle(req, res, path)) return;
    res.writeHead(auth.session(req) ? 200 : 401);
    res.end();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

const cookiesOf = (response: Response) =>
  response.headers
    .getSetCookie()
    .map((value) => value.split(';')[0])
    .filter((value) => !value.endsWith('='));

test('카카오 키가 모두 있을 때만 카카오 로그인을 켠다', () => {
  assert.equal(kakaoOptionsFromEnv({}, true), null);
  assert.equal(
    kakaoOptionsFromEnv(
      { KAKAO_REST_API_KEY: 'a', KAKAO_CLIENT_SECRET: 'b', SESSION_SECRET: 'short' },
      true,
    ),
    null,
    '짧은 세션 비밀키는 거부한다',
  );
  assert.ok(
    kakaoOptionsFromEnv(
      { KAKAO_REST_API_KEY: 'a', KAKAO_CLIENT_SECRET: 'b', SESSION_SECRET: secret },
      true,
    ),
  );
});

test('카카오 로그인은 state를 확인하고 닉네임이 담긴 고객 세션을 만든다', async (t) => {
  const calls: { url: string; body?: string }[] = [];
  const fetchFn = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, body: init?.body ? String(init.body) : undefined });
    if (url.includes('/oauth/token'))
      return Response.json({ access_token: 'access', token_type: 'bearer' });
    return Response.json({ id: 1234567890, kakao_account: { profile: { nickname: '청약러' } } });
  }) as typeof fetch;
  const base = await fixture(t, fetchFn);

  const session = await (await fetch(base + '/api/session')).json();
  assert.deepEqual(session, { role: null, kakao: true });

  const start = await fetch(base + '/api/auth/kakao', { redirect: 'manual' });
  assert.equal(start.status, 302);
  const location = new URL(start.headers.get('location')!);
  assert.equal(location.origin + location.pathname, 'https://kauth.kakao.com/oauth/authorize');
  assert.equal(location.searchParams.get('client_id'), 'rest-key');
  assert.match(location.searchParams.get('redirect_uri')!, /\/api\/auth\/kakao\/callback$/);
  const state = location.searchParams.get('state')!;
  const [stateCookie] = cookiesOf(start);
  assert.match(start.headers.get('set-cookie')!, /HttpOnly; SameSite=Lax/);

  const forged = await fetch(`${base}/api/auth/kakao/callback?code=abc&state=wrong`, {
    redirect: 'manual',
    headers: { Cookie: stateCookie },
  });
  assert.equal(forged.headers.get('location'), '/?login=kakao-failed');
  assert.equal(calls.length, 0, 'state가 다르면 카카오에 토큰을 요청하지 않는다');

  const cancelled = await fetch(
    `${base}/api/auth/kakao/callback?error=access_denied&state=${state}`,
    { redirect: 'manual', headers: { Cookie: stateCookie } },
  );
  assert.equal(cancelled.headers.get('location'), '/?login=kakao-cancelled');

  const callback = await fetch(`${base}/api/auth/kakao/callback?code=abc&state=${state}`, {
    redirect: 'manual',
    headers: { Cookie: stateCookie },
  });
  assert.equal(callback.headers.get('location'), '/');
  assert.match(calls[0].body!, /client_secret=client-secret/);
  assert.match(calls[0].body!, /code=abc/);
  const [token] = cookiesOf(callback);
  assert.ok(token);

  assert.equal((await fetch(base + '/api/bootstrap', { headers: { Cookie: token } })).status, 200);
  assert.deepEqual(
    await (await fetch(base + '/api/session', { headers: { Cookie: token } })).json(),
    { role: 'client', name: '청약러', provider: 'kakao', kakao: true },
  );
  const tampered = token.replace('1234567890', '1234567891');
  assert.equal(
    (await fetch(base + '/api/bootstrap', { headers: { Cookie: tampered } })).status,
    401,
    '서명이 맞지 않는 세션은 거부한다',
  );

  const logout = await fetch(base + '/api/logout', {
    method: 'POST',
    headers: { 'X-Local-Request': '1', Cookie: token },
  });
  assert.equal(logout.headers.getSetCookie().filter((v) => /Max-Age=0/.test(v)).length, 2);
});

test('카카오 토큰 교환이 실패하면 오류 안내로 돌려보낸다', async (t) => {
  const fetchFn = (async () =>
    Response.json({ error: 'invalid_grant' }, { status: 400 })) as typeof fetch;
  const base = await fixture(t, fetchFn);
  const start = await fetch(base + '/api/auth/kakao', { redirect: 'manual' });
  const state = new URL(start.headers.get('location')!).searchParams.get('state');
  const callback = await fetch(`${base}/api/auth/kakao/callback?code=abc&state=${state}`, {
    redirect: 'manual',
    headers: { Cookie: cookiesOf(start)[0] },
  });
  assert.equal(callback.headers.get('location'), '/?login=kakao-failed');
  assert.deepEqual(cookiesOf(callback), []);
});
