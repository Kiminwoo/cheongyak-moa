// 카카오톡 공유(JavaScript SDK) 설정입니다. JavaScript 키는 브라우저에 공개되는 값이라
// 화면 HTML에 meta로 넣어 전달합니다. 키가 없으면 공유 버튼은 링크 공유로만 동작합니다.
export function kakaoJavaScriptKeyFromEnv(env: Record<string, string | undefined>) {
  const key = env.KAKAO_JAVASCRIPT_KEY?.trim();
  return key && /^[a-f0-9]{32}$/i.test(key) ? key : null;
}

interface PolicyParts {
  worker: string;
  manifest: string;
  form: string;
}

// 카카오 SDK를 쓸 때만 kakaocdn 스크립트와 kakao.com 공유 창을 허용합니다.
export function contentSecurityPolicy({ worker, manifest, form }: PolicyParts, kakao: boolean) {
  return [
    "default-src 'self'",
    `script-src 'self'${kakao ? ' https://t1.kakaocdn.net' : ''}`,
    "style-src 'self'",
    "img-src 'self' data:",
    `connect-src 'self'${kakao ? ' https://*.kakao.com' : ''}`,
    ...(kakao ? ['frame-src https://*.kakao.com kakaolink: kakaotalk: intent:'] : []),
    `worker-src ${worker}`,
    `manifest-src ${manifest}`,
    "frame-ancestors 'none'",
    "base-uri 'none'",
    `form-action ${kakao ? (form === "'none'" ? '' : form + ' ') + 'https://sharer.kakao.com' : form}`,
  ].join('; ');
}

// 카카오는 요청 출처(origin)로 등록된 사이트 도메인인지 확인하므로, 키가 있을 때는
// 경로 없이 출처만 보내는 정책을 씁니다.
export const referrerPolicy = (kakao: boolean) =>
  kakao ? 'strict-origin-when-cross-origin' : 'no-referrer';

export const kakaoKeyMeta = (key: string | null) =>
  key ? `<meta name="kakao-js-key" content="${key}">` : '';
