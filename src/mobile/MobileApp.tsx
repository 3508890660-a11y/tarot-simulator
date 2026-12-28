import React, { Suspense, lazy, useCallback, useRef, useState } from 'react';
import { Sparkles, BookOpen, Library, History, RefreshCw, Bot, KeyRound, Monitor, Loader2 } from 'lucide-react';
import type { ReadingRecord } from '@/types/tarot';
import { useChatSidebar } from '@/components/ChatSidebarContext';
import { useApiSettings } from '@/components/ApiSettingsContext';
import { useMobileData } from './shared';
import { Toast } from './ui';
import { MobileTableTab } from './MobileTableTab';
import { MobileStudioTab } from './MobileStudioTab';
import { MobileLibraryTab } from './MobileLibraryTab';
import { MobileHistoryTab } from './MobileHistoryTab';

const MobileSyncTab = lazy(() => import('./MobileSyncTab').then((m) => ({ default: m.MobileSyncTab })));
const ChatSidebar = lazy(() => import('@/components/ChatSidebar').then((m) => ({ default: m.ChatSidebar })));
const ApiSettingsModal = lazy(() => import('@/components/ApiSettingsModal').then((m) => ({ default: m.ApiSettingsModal })));

type TabId = 'table' | 'studio' | 'library' | 'history' | 'sync';

const TABS: { id: TabId; label: string; icon: React.ComponentType<{ size?: number | string; className?: string }> }[] = [
  { id: 'table', label: '占卜', icon: Sparkles },
  { id: 'studio', label: '创作', icon: BookOpen },
  { id: 'library', label: '牌库', icon: Library },
  { id: 'history', label: '记录', icon: History },
  { id: 'sync', label: '互通', icon: RefreshCw },
];

const MobileShell: React.FC = () => {
  const data = useMobileData();
  const { open: chatOpen, toggleChat, closeChat } = useChatSidebar();
  const { settingsOpen, openSettings } = useApiSettings();
  const [tab, setTab] = useState<TabId>('table');
  const [loadRequest, setLoadRequest] = useState<{ record: ReadingRecord; nonce: number } | null>(null);
  const [toast, setToast] = useState('');
  const timerRef = useRef<number | null>(null);

  const notice = useCallback((msg: string) => {
    setToast(msg);
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setToast(''), 3200);
  }, []);

  const handleLoadRecord = useCallback((r: ReadingRecord) => {
    setLoadRequest({ record: r, nonce: Date.now() });
    setTab('table');
    notice(`已载入牌阵「${r.spreadId}」到手机牌桌`);
  }, [notice]);

  // Capacitor 原生壳内 WebView 本地源也是 https://localhost，但不应显示跳去根路径的「电脑版」链接
  const isNativeApp = typeof window !== 'undefined' && Boolean(
    (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.(),
  );
  const isHttpPage = typeof window !== 'undefined' && /^https?:$/.test(window.location.protocol) && !isNativeApp;

  return (
    <div className="min-h-screen bg-[#081613] text-[#e8e2cf]">
      <div className="mx-auto flex min-h-screen w-full max-w-lg flex-col bg-[#0d211d] shadow-2xl">
        <header className="sticky top-0 z-30 border-b border-[#d4af61]/25 bg-[#0d211d]/95 px-4 pb-2.5 pt-[max(0.75rem,env(safe-area-inset-top))] backdrop-blur">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-sm font-semibold tracking-wider text-[#f0d38d]">
                <Sparkles size={15} /> 星谕塔罗
                <span className="rounded border border-[#8fd3c8]/30 px-1 py-0.5 text-[10px] font-normal text-[#8fd3c8]">手机端</span>
              </div>
              <div className="mt-0.5 truncate text-[11px] text-[#b6c8bf]">
                当前书：《{data.activeBook.title}》 · {data.shelf.books.length} 本书在架
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                aria-label="手机打开 AI 对话"
                onClick={toggleChat}
                className={`flex h-9 items-center gap-1 rounded-full border px-2.5 text-xs transition ${chatOpen ? 'border-[#d4af61] bg-[#d4af61] text-[#102220]' : 'border-[#d4af61]/45 text-[#f0d38d]'}`}
              >
                <Bot size={15} /> AI
              </button>
              <button
                type="button"
                aria-label="手机打开 API 设置"
                onClick={openSettings}
                title="配置外部模型 API"
                className="flex h-9 w-9 items-center justify-center rounded-full border border-[#d4af61]/35 text-[#e8d5a2]"
              >
                <KeyRound size={15} />
              </button>
              {isHttpPage && (
                <a
                  href="../"
                  title="切换到电脑桌面版界面"
                  className="flex h-9 items-center gap-1 rounded-full border border-[#8fd3c8]/30 px-2 text-[11px] text-[#8fd3c8]"
                >
                  <Monitor size={13} /> 电脑版
                </a>
              )}
            </div>
          </div>
        </header>

        <main className="flex-1 px-3.5 pb-24 pt-3">
          {tab === 'table' && <MobileTableTab data={data} loadRequest={loadRequest} notice={notice} />}
          {tab === 'studio' && <MobileStudioTab data={data} notice={notice} onOpenAiChat={() => toggleChat()} />}
          {tab === 'library' && <MobileLibraryTab />}
          {tab === 'history' && <MobileHistoryTab data={data} onLoadRecord={handleLoadRecord} notice={notice} />}
          {tab === 'sync' && (
            <Suspense fallback={<div className="flex items-center justify-center gap-2 py-10 text-xs text-[#8fd3c8]"><Loader2 size={15} className="animate-spin" /> 加载互通模块…</div>}>
              <MobileSyncTab data={data} notice={notice} />
            </Suspense>
          )}
        </main>

        <nav
          aria-label="手机底部主导航"
          className="fixed bottom-0 left-1/2 z-30 w-full max-w-lg -translate-x-1/2 border-t border-[#d4af61]/25 bg-[#0b1c18]/97 px-1 pb-[env(safe-area-inset-bottom)] backdrop-blur"
        >
          <div className="grid grid-cols-5">
            {TABS.map((t) => {
              const Icon = t.icon;
              const active = tab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  data-mobile-nav={t.id}
                  aria-label={`手机底部导航-${t.label}`}
                  aria-current={active ? 'page' : undefined}
                  onClick={() => { setTab(t.id); if (chatOpen) closeChat(); }}
                  className={`flex flex-col items-center justify-center gap-0.5 py-2.5 text-[11px] transition ${active ? 'font-semibold text-[#f0d38d]' : 'text-[#9db3a8]'}`}
                >
                  <Icon size={19} className={active ? 'text-[#f0d38d]' : ''} />
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>
        </nav>

        <Toast text={toast} />
        {chatOpen && (
          <Suspense fallback={null}>
            <ChatSidebar
              project={data.project}
              onUpdateProject={data.updateProject}
              records={data.records}
              onAutoSnapshot={data.snapshotBeforeProject}
            />
          </Suspense>
        )}
        {settingsOpen && (
          <Suspense fallback={null}>
            <ApiSettingsModal />
          </Suspense>
        )}
      </div>
    </div>
  );
};

export default MobileShell;
