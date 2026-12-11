import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createServer } from 'node:http';
import { createPreviewHandler } from '../src/preview-http.js';
import { Store } from '../src/core/store.js';
import { demoNotices } from '../src/core/demo.js';
import { previewData } from '../src/preview.js';
import {
  encodeSnapshot,
  decodeSnapshot,
  assertPublicSnapshot,
} from '../src/core/public-snapshot.js';
import { writePreviewPackage } from '../src/core/preview-package.js';

function snapshot(t) {
  const store = new Store(':memory:', { seed: false });
  t.after(() => store.close());
  const notice = {
    ...demoNotices()[0],
    isDemo: false,
    rules: [],
    rulesComplete: false,
    starts: null,
    deadline: null,
  };
  store.upsert(notice);
  store.saveProfile({ birthDate: '1991-02-03' });
  store.favorite(notice.id, true);
  return { ...previewData(store.db), snapshotAt: new Date().toISOString() };
}
test('Git 배포 사본은 공개 공고만 압축하고 개인 정보·관심 여부를 제외한다', (t) => {
  const publicData = snapshot(t);
  const decoded = decodeSnapshot(encodeSnapshot(publicData));
  assert.deepEqual(decoded.profile, {});
  assert.equal(decoded.notices[0].favorite, false);
  assert.equal(decoded.notices[0].match.preference.state, 'unset');
  assert.ok(!JSON.stringify(decoded).includes('1991-02-03'));
  assert.deepEqual(decoded.runs, []);
});
test('공개 조회는 인증·만료 없이 열리고 개인 API와 변경 요청은 차단한다', async (t) => {
  const publicData = snapshot(t);
  const server = createServer(
    createPreviewHandler({
      publicReadOnly: true,
      data: () => publicData,
      webDirectory: join(process.cwd(), 'apps/web/dist'),
      now: () => Date.now() + 100 * 86400000,
    }),
  );
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}`;
  for (const path of ['/', '/app.js', '/api/bootstrap']) {
    const res = await fetch(base + path);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('www-authenticate'), null);
  }
  const data = await (await fetch(base + '/api/bootstrap')).json();
  assert.deepEqual(data.profile, {});
  assert.equal(data.notices[0].favorite, false);
  for (let i = 0; i < 31; i++)
    assert.equal(
      (await fetch(base + '/api/bootstrap', { headers: { Authorization: 'Basic wrong' } })).status,
      200,
    );
  for (const path of ['/api/profile', '/api/collect', '/api/favorites'])
    assert.equal((await fetch(base + path, { method: 'POST' })).status, 405);
  for (const path of ['/.env', '/access.json', '/data/cheongyak.sqlite', '/api/connection'])
    assert.equal((await fetch(base + path)).status, 404);
});

test('공개 조회에서 설치 파일을 제공하고 API 캐시를 막는다', async (t) => {
  const publicData = snapshot(t);
  const server = createServer(
    createPreviewHandler({
      publicReadOnly: true,
      data: () => publicData,
      webDirectory: join(process.cwd(), 'apps/web/dist'),
    }),
  );
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}`;

  const page = await fetch(base);
  assert.match(
    page.headers.get('content-security-policy') ?? '',
    /worker-src 'self'; manifest-src 'self'/,
  );
  assert.match(await page.text(), /rel="manifest" href="\/manifest\.webmanifest"/);
  const manifest = await fetch(base + '/manifest.webmanifest');
  assert.match(manifest.headers.get('content-type') ?? '', /application\/manifest\+json/);
  const data = await manifest.json();
  assert.equal(data.display, 'standalone');
  assert.equal(data.start_url, '/');
  for (const path of [...data.icons.map((icon) => icon.src), '/icons/apple-touch-icon.png']) {
    const icon = await fetch(base + path);
    assert.equal(icon.status, 200);
    assert.equal(icon.headers.get('content-type'), 'image/png');
  }
  const sw = await fetch(base + '/sw.js');
  assert.equal(sw.status, 200);
  assert.match(sw.headers.get('content-type') ?? '', /text\/javascript/);
  const api = await fetch(base + '/api/bootstrap');
  assert.match(api.headers.get('cache-control') ?? '', /no-store/);
});

test('공개 사본에 개인 조건·관심·인증키·알 수 없는 항목을 넣거나 손상시키면 거부한다', (t) => {
  const publicData = snapshot(t);
  for (const mutate of [
    (data) => {
      data.profile.birthDate = '1991-02-03';
    },
    (data) => {
      data.notices[0].favorite = true;
    },
    (data) => {
      data.serviceKey = 'secret';
    },
    (data) => {
      data.notices[0].privateNote = 'private';
    },
    (data) => {
      data.connection.configured.applyhome = true;
    },
  ]) {
    const bad = structuredClone(publicData);
    mutate(bad);
    assert.throws(() => assertPublicSnapshot(bad));
  }
  const envelope = JSON.parse(encodeSnapshot(publicData));
  envelope.sha256 = '0'.repeat(64);
  assert.throws(() => decodeSnapshot(JSON.stringify(envelope)));
});
test('Vercel 빌드는 DB 없이 보호된 단일 함수와 설치 파일을 포함한 단일 함수를 만든다', (t) => {
  const publicData = snapshot(t);
  const root = mkdtempSync(join(tmpdir(), 'vercel-build-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const web = join(root, 'apps/web/dist');
  mkdirSync(join(web, 'icons'), { recursive: true });
  mkdirSync(join(root, 'apps/api/dist'), { recursive: true });
  for (const file of [
    'index.html',
    'app.js',
    'style.css',
    'responsive.css',
    'favicon.svg',
    'icons/apple-touch-icon.png',
    'manifest.webmanifest',
    'sw.js',
    'icons/icon-192.png',
    'icons/icon-512.png',
    'icons/maskable-512.png',
  ])
    writeFileSync(join(web, file), 'test asset');
  writeFileSync(join(root, 'apps/api/dist/preview-handler.mjs'), 'export default () => {};');
  assert.throws(() =>
    writePreviewPackage(root, publicData, { authorizationHash: '', expiresAt: Date.now() + 60000 }),
  );
  const fn = writePreviewPackage(root, publicData, { publicReadOnly: true });
  assert.deepEqual(JSON.parse(readFileSync(join(fn, 'access.json'), 'utf8')), {
    publicReadOnly: true,
  });
  assert.deepEqual(readdirSync(join(root, '.vercel/output/static')), []);
  assert.equal(readFileSync(join(fn, 'web/sw.js'), 'utf8'), 'test asset');
  assert.equal(readFileSync(join(fn, 'web/manifest.webmanifest'), 'utf8'), 'test asset');
  assert.ok(readdirSync(join(fn, 'web/icons')).includes('maskable-512.png'));
  const config = JSON.parse(readFileSync(join(root, '.vercel/output/config.json'), 'utf8'));
  assert.equal(config.routes[0].dest, '/index?__preview_path=$1');
  assert.equal(
    JSON.parse(readFileSync(join(fn, '.vc-config.json'), 'utf8')).launcherType,
    'Nodejs',
  );
  assert.deepEqual(JSON.parse(readFileSync(join(fn, 'notices.json'), 'utf8')).profile, {});
});

test('카카오 JavaScript 키가 있을 때만 공유 SDK를 허용하고 키를 화면에 전달한다', async (t) => {
  const publicData = snapshot(t);
  const web = mkdtempSync(join(tmpdir(), 'cheongyak-kakao-share-'));
  t.after(() => rmSync(web, { recursive: true, force: true }));
  writeFileSync(join(web, 'index.html'), '<!doctype html><html><head></head><body></body></html>');
  const key = '0123456789abcdef0123456789abcdef';
  const start = async (kakaoJavaScriptKey?: string) => {
    const server = createServer(
      createPreviewHandler({
        publicReadOnly: true,
        accountLogin: true,
        data: () => publicData,
        webDirectory: web,
        kakaoJavaScriptKey,
      }),
    );
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    t.after(async () => {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    });
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    return fetch(`http://127.0.0.1:${address.port}/`);
  };
  const plain = await start();
  assert.ok(!(await plain.text()).includes('kakao-js-key'));
  assert.ok(!plain.headers.get('content-security-policy')!.includes('kakao'));
  assert.equal(plain.headers.get('referrer-policy'), 'no-referrer');
  const shared = await start(key);
  assert.ok((await shared.text()).includes(`<meta name="kakao-js-key" content="${key}">`));
  const csp = shared.headers.get('content-security-policy')!;
  assert.match(csp, /script-src 'self' https:\/\/t1\.kakaocdn\.net;/);
  assert.match(csp, /form-action https:\/\/sharer\.kakao\.com/);
  assert.match(csp, /frame-ancestors 'none'/);
  assert.equal(shared.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
});
