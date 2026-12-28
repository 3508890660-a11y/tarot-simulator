import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../src/index.css';
import { ArtModeProvider } from '../src/components/ArtMode';
import { ApiSettingsProvider } from '../src/components/ApiSettingsContext';
import { ChatSidebarProvider } from '../src/components/ChatSidebarContext';
import MobileApp from '../src/mobile/MobileApp';

createRoot(document.getElementById('mobile-root')!).render(
  <StrictMode>
    <ArtModeProvider>
      <ApiSettingsProvider>
        <ChatSidebarProvider>
          <MobileApp />
        </ChatSidebarProvider>
      </ApiSettingsProvider>
    </ArtModeProvider>
  </StrictMode>,
);

// PWA 离线壳仅在生产 HTTP(S) 下注册，且作用域严格限制在 /mobile/，不影响桌面版 '/'
if (import.meta.env.PROD && 'serviceWorker' in navigator && /^https?:$/.test(window.location.protocol)) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => {
      /* 离线缓存注册失败不影响在线使用 */
    });
  });
}
