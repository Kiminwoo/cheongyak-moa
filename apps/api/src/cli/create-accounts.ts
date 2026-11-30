import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { projectRoot } from '../paths.js';
import { generateTemporaryAccount, roles } from '../core/accounts.js';

const root = projectRoot(import.meta.url);
const issuedAt = new Date();
const expiresAt = issuedAt.setUTCFullYear(issuedAt.getUTCFullYear() + 1);
// ADMIN_PASSWORD·CLIENT_PASSWORD를 주면 그 비밀번호로, 없으면 무작위 비밀번호로 만듭니다.
const chosen = { admin: process.env.ADMIN_PASSWORD, client: process.env.CLIENT_PASSWORD };
const generated = roles.map((role) =>
  generateTemporaryAccount(role, role, expiresAt, chosen[role] || undefined),
);
const folder = join(root, 'data');
mkdirSync(folder, { recursive: true, mode: 0o700 });
const timestamp = new Date(expiresAt).toISOString().replace(/[:.]/g, '-');
// 직접 정한 비밀번호는 사용자가 알고 있으므로 파일로 남기지 않습니다.
const files = generated
  .filter(({ account }) => !chosen[account.role])
  .map(({ account, password }) => ({
    file: join(folder, `temporary-${account.role}-${timestamp}.txt`),
    text: `Account: ${account.username}\nPassword: ${password}\nExpires: ${new Date(expiresAt).toISOString()}\n`,
  }));
if (files.some(({ file }) => existsSync(file)))
  throw new Error('임시 로그인 정보 파일이 이미 있습니다.');
for (const { file, text } of files) writeFileSync(file, text, { flag: 'wx', mode: 0o600 });
writeFileSync(
  join(root, 'apps/api/src/core/temporary-accounts.json'),
  JSON.stringify(
    generated.map(({ account }) => account),
    null,
    2,
  ) + '\n',
);
console.log(
  files.length
    ? '무작위 비밀번호를 Git 제외 경로 data/temporary-*.txt에 저장했습니다.'
    : '지정한 비밀번호로 계정 공개키를 갱신했습니다. 비밀번호는 파일로 저장하지 않았습니다.',
);
