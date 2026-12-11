import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { projectRoot } from '../paths.js';
import { generateVapidKeys } from '../core/web-push.js';

// 새 공고 알림용 VAPID 키를 만듭니다. 비공개 키는 화면에 출력하지 않고 Git 제외 경로에만 저장합니다.
const root = projectRoot(import.meta.url);
const folder = join(root, 'data');
mkdirSync(folder, { recursive: true, mode: 0o700 });
const file = join(folder, 'vapid-keys.txt');
if (existsSync(file))
  throw new Error(
    'data/vapid-keys.txt가 이미 있습니다. 기존 키를 쓰거나 파일을 옮긴 뒤 다시 실행하세요.',
  );
const { publicKey, privateKey } = generateVapidKeys();
writeFileSync(file, `VAPID_PUBLIC_KEY=${publicKey}\nVAPID_PRIVATE_KEY=${privateKey}\n`, {
  flag: 'wx',
  mode: 0o600,
});
console.log('알림 키를 Git 제외 경로 data/vapid-keys.txt에 저장했습니다.');
console.log(
  'VAPID_PUBLIC_KEY는 Vercel과 GitHub에, VAPID_PRIVATE_KEY는 GitHub Secrets에만 넣으세요.',
);
