import { pushStoreFromEnv } from '../core/push-store.js';
import { notifySubscribers } from '../core/push-notify.js';
import { vapidFromEnv } from '../core/web-push.js';

// 알림을 켠 모든 기기에 테스트 알림을 보냅니다. 한 건도 전달되지 않으면 실패로 끝냅니다.
const vapid = vapidFromEnv(process.env);
const store = pushStoreFromEnv(process.env);
if (!vapid || !store) {
  console.error(
    '알림 설정이 없습니다. VAPID_PUBLIC_KEY·VAPID_PRIVATE_KEY·KV_REST_API_URL·KV_REST_API_TOKEN을 확인해 주세요.',
  );
  process.exitCode = 1;
} else {
  try {
    const result = await notifySubscribers(
      store,
      {
        title: '청약모아 테스트 알림',
        body: '휴대폰 알림이 정상적으로 도착했어요.',
        url: '/',
        tag: 'push-test',
      },
      vapid,
    );
    console.log(
      `테스트 알림 · 구독 ${result.total} · 발송 ${result.sent} · 만료 정리 ${result.removed} · 실패 ${result.failed}`,
    );
    if (!result.total)
      console.error('알림을 켠 기기가 없습니다. 휴대폰에서 먼저 알림을 켜 주세요.');
    if (!result.sent) process.exitCode = 1;
  } catch {
    console.error(
      '알림 저장소에 연결하지 못했습니다. KV_REST_API_URL·KV_REST_API_TOKEN을 확인해 주세요.',
    );
    process.exitCode = 1;
  }
}
