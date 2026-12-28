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

// PWA 离线壳仅在浏览器生产 HTTP(S) 下注册（原生 Capacitor 壳跳过 SW，避免覆盖应用升级后的资源），作用域严格限制在 /mobile/
const isNativeApp = Boolean((window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.());
if (import.meta.env.PROD && !isNativeApp && 'serviceWorker' in navigator && /^https?:$/.test(window.location.protocol)) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => {
      /* 离线缓存注册失败不影响在线使用 */
    });
  });
}
