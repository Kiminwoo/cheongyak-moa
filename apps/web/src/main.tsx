import React, { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.js';
import AccountGate from './AccountGate.js';
import { rememberSharedNotice } from './Share.js';

rememberSharedNotice();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {document.querySelector('meta[name="cheongyak-preview"][content="accounts"]') ? (
      <AccountGate />
    ) : (
      <App />
    )}
  </StrictMode>,
);

if (
  'serviceWorker' in navigator &&
  window.isSecureContext &&
  !document.querySelector('meta[name="cheongyak-preview"][content="protected"]')
) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js')
      .then((registration) => {
        const announce = () => window.dispatchEvent(new Event('app-update-ready'));
        if (registration.waiting) announce();
        // 홈 화면에 설치한 앱은 몇 주씩 열린 채로 있어서, 다시 화면에 나타날 때마다 새 버전을 확인합니다.
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') registration.update().catch(() => undefined);
        });
        registration.addEventListener('updatefound', () => {
          const worker = registration.installing;
          worker?.addEventListener('statechange', () => {
            if (worker.state === 'installed' && navigator.serviceWorker.controller) announce();
          });
        });
      })
      .catch(() => {
        // Service Worker가 차단된 환경에서도 온라인 서비스는 계속 동작합니다.
      });
  });
}
