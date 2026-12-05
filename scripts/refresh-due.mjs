// 예약 실행이 오늘(한국시간) 공개 사본을 이미 발행했으면 뒤따르는 예비 예약을 건너뜁니다.
// 수동 실행(workflow_dispatch)은 항상 진행합니다. 결과는 GITHUB_OUTPUT의 due=true|false로 남깁니다.
import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';

const snapshotFile = 'apps/api/snapshots/public-notices.snapshot.json';
const koreaDate = (date) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);

export function refreshDue({ event, snapshotAt, now = new Date() }) {
  if (event !== 'schedule') return { due: true, reason: '수동 실행' };
  const published = Date.parse(snapshotAt ?? '');
  if (!Number.isFinite(published)) return { due: true, reason: '발행 시각 확인 불가' };
  const today = koreaDate(now);
  return koreaDate(new Date(published)) === today
    ? { due: false, reason: `오늘(${today}) 사본 발행 완료` }
    : { due: true, reason: `마지막 발행 ${koreaDate(new Date(published))}` };
}

// 대기 중 앞선 실행이 발행했을 수 있어 체크아웃 시점이 아닌 최신 main의 사본을 먼저 읽습니다.
function latestSnapshot() {
  try {
    execFileSync('git', ['fetch', '--quiet', '--depth=1', 'origin', 'main'], { stdio: 'ignore' });
    return execFileSync('git', ['show', `FETCH_HEAD:${snapshotFile}`], { encoding: 'utf8' });
  } catch {
    return readFileSync(snapshotFile, 'utf8');
  }
}

function readSnapshotAt() {
  try {
    const file = JSON.parse(latestSnapshot());
    const body =
      file.encoding === 'gzip-base64'
        ? JSON.parse(gunzipSync(Buffer.from(file.content, 'base64')).toString('utf8'))
        : file;
    return typeof body.snapshotAt === 'string' ? body.snapshotAt : null;
  } catch {
    return null;
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const result = refreshDue({ event: process.env.GITHUB_EVENT_NAME, snapshotAt: readSnapshotAt() });
  console.log(`${result.due ? '수집 진행' : '수집 건너뜀'} · ${result.reason}`);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `due=${result.due}\n`);
}
