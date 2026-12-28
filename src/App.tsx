import { findSpread, setCustomSpreadsRegistry } from './data/spreads';
import { Suspense, lazy, useCallback, useMemo, useRef, useState } from 'react';
import { Sparkles, Layers, BookOpen, History, Volume2, VolumeX, Star, Feather, KeyRound } from 'lucide-react';
import type { LiveTableSnapshot, ReadingRecord, TopicId } from '@/types/tarot';
import { ReadingTable } from './components/ReadingTable';
import type { ModalCardInfo } from './components/CardDetailModal';
import { useLocalStorage } from './hooks/useLocalStorage';
const CreativeStudio = lazy(() => import('./components/CreativeStudio').then((m) => ({ default: m.CreativeStudio })));
const CardLibrary = lazy(() => import('./components/CardLibrary').then((m) => ({ default: m.CardLibrary })));
const HistoryView = lazy(() => import('./components/HistoryView').then((m) => ({ default: m.HistoryView })));
const ChatSidebar = lazy(() => import('./components/ChatSidebar').then((m) => ({ default: m.ChatSidebar })));
const LazyCardDetailModal = lazy(() => import('./components/CardDetailModal').then((m) => ({ default: m.CardDetailModal })));
const LazyApiSettingsModal = lazy(() => import('./components/ApiSettingsModal').then((m) => ({ default: m.ApiSettingsModal })));

function ApiSettingsModalHost() {
  const { settingsOpen } = useApiSettings();
  if (!settingsOpen) return null;
  return <Suspense fallback={null}><LazyApiSettingsModal /></Suspense>;
}
import type { CreativeProject, CreativeStage, DrawArchiveItem, TableMode } from './types/creative';
import { mergeCreativeProject } from './lib/creativeStorage';
import { BOOKSHELF_KEY, bookDisplayTitle, createBookEntry, createInitialBookshelf, mergeBookshelf } from './lib/bookshelf';
import type { BookshelfState, BookShelfBundle, BookEntry } from './lib/bookshelf';
import type { DrawnCard, FeedbackStatus, SpreadDef, SpreadId } from './types/tarot';
import { CUSTOM_SPREADS_STORAGE_KEY, deleteCustomSpread, upsertCustomSpread } from './lib/customSpreads';
import { makeId } from './lib/random';
import { ArtModeProvider } from './components/ArtMode';
import { ApiSettingsProvider, useApiSettings } from './components/ApiSettingsContext';
import { Bot } from 'lucide-react';
import { ChatSidebarProvider, useChatSidebar } from './components/ChatSidebarContext';
import { StorageStatusBadge, StorageAlertBanner } from './components/StorageStatusBadge';
import { parseFullBackupText, serializeFullBackup } from './lib/backup';
import { addVersionSnapshot, applySnapshotToProject, createVersionSnapshot, type BookVersionSnapshot, type SnapshotReason } from './lib/versions';
import { downloadTextFile } from './lib/exportSpread';

function AiChatHeaderButton() {
  const { toggleChat, open } = useChatSidebar();
  return (
    <button
      type="button"
      onClick={() => toggleChat()}
      aria-pressed={open}
      aria-label="打开 AI 对话侧边栏顶部按钮"
      title="打开右侧 AI 对话侧边栏，可对话并一键写入铁律与骨架"
      className={`flex h-10 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-xs transition ${open ? 'border-[#d4af61] bg-[#d4af61] font-semibold text-[#102220]' : 'border-[#d4af61]/40 text-[#f0d38d] hover:border-[#d4af61]'}`}
    >
      <Bot size={14} />
      <span className="hidden lg:inline">AI 对话</span>
    </button>
  );
}
import type { StudioTab } from './components/CreativeStudio';
import type { AgentWorkspaceCommand } from './lib/agentTools';

function ApiHeaderButton() {
  const { openSettings, apiKey } = useApiSettings();
  return (
    <button
      type="button"
      onClick={openSettings}
      aria-label="打开外部 API 设置"
      title={apiKey ? 'API 已配置密钥（点击修改）' : '接入外部大模型 API 直接创作'}
      className={`flex h-10 items-center gap-1.5 rounded-full border px-3 text-xs transition ${apiKey ? 'border-[#8fd3c8]/50 text-[#bfece2]' : 'border-[#d1aa5e]/25 text-[#d8ccb2] hover:border-[#d4af61]'}`}
    >
      <KeyRound size={14} className={apiKey ? 'text-[#8fd3c8]' : 'text-[#e8c77e]'} />
      <span className="hidden lg:inline">API 直连</span>
    </button>
  );
}

type Tab = 'table' | 'library' | 'history' | 'studio';

export function App() {
  const [tab, setTab] = useState<Tab>('table');
  const [soundEnabled, setSoundEnabled] = useLocalStorage<boolean>('astral-sound', true);
  const [topic, setTopic] = useLocalStorage<TopicId>('astral-topic', 'general');
  const [records, setRecords] = useLocalStorage<ReadingRecord[]>('astral-history-v1', []);
  const [customSpreads, setCustomSpreads] = useLocalStorage<SpreadDef[]>(CUSTOM_SPREADS_STORAGE_KEY, []);
  // 同步到模块级注册表：让所有子组件与 getSpread / getAllSpreads 在同一渲染周期内立即可用自定义牌阵
  setCustomSpreadsRegistry(customSpreads);

  const saveCustomSpread = useCallback((sp: SpreadDef) => {
    const next = upsertCustomSpread(customSpreads, sp);
    setCustomSpreadsRegistry(next);
    setCustomSpreads(next);
  }, [customSpreads, setCustomSpreads]);

  const removeCustomSpread = useCallback((id: string) => {
    const next = deleteCustomSpread(customSpreads, id);
    setCustomSpreadsRegistry(next);
    setCustomSpreads(next);
  }, [customSpreads, setCustomSpreads]);

  const handleUpdateFeedback = useCallback((id: string, patch: { feedback?: string; feedbackStatus?: FeedbackStatus; feedbackAt?: string }) => {
    setRecords((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  }, [setRecords]);
  const [versionsByBook, setVersionsByBook] = useLocalStorage<Record<string, BookVersionSnapshot[]>>('astral-book-versions-v1', {});
  const [appNotice, setAppNotice] = useState('');
  const [modalInfo, setModalInfo] = useState<ModalCardInfo | null>(null);
  const [loadRequest, setLoadRequest] = useState<{ record: ReadingRecord; nonce: number } | null>(null);
  const initialShelf = useMemo(() => createInitialBookshelf(), []);
  const [rawShelf, setRawShelf] = useLocalStorage<BookshelfState>(BOOKSHELF_KEY, initialShelf);
  const shelf = useMemo(() => mergeBookshelf(rawShelf), [rawShelf]);
  const activeBook = useMemo(() => shelf.books.find((b) => b.id === shelf.activeBookId) || shelf.books[0], [shelf]);
  const project = useMemo(() => mergeCreativeProject(activeBook.project), [activeBook.project]);
  const updateProject = useCallback((updater: (prev: CreativeProject) => CreativeProject) => {
    setRawShelf((prevRaw) => {
      const prev = mergeBookshelf(prevRaw);
      return {
        ...prev,
        books: prev.books.map((b) => b.id === prev.activeBookId ? { ...b, project: mergeCreativeProject(updater(mergeCreativeProject(b.project))), updatedAt: new Date().toISOString() } : b),
      };
    });
  }, [setRawShelf]);
  const replaceActiveProject = useCallback((next: CreativeProject) => {
    setRawShelf((prevRaw) => {
      const prev = mergeBookshelf(prevRaw);
      return {
        ...prev,
        books: prev.books.map((b) => b.id === prev.activeBookId ? { ...b, project: mergeCreativeProject(next), updatedAt: new Date().toISOString() } : b),
      };
    });
  }, [setRawShelf]);
  const bookShelf = useMemo<BookShelfBundle>(() => ({
    books: shelf.books.map((b) => ({ id: b.id, title: bookDisplayTitle(b), updatedAt: b.updatedAt })),
    activeBookId: activeBook.id,
    switchBook: (id: string) => {
      setRawShelf((prevRaw) => {
        const prev = mergeBookshelf(prevRaw);
        if (!prev.books.some((b) => b.id === id)) return prev;
        return { ...prev, activeBookId: id };
      });
    },
    createBook: (title?: string) => {
      const entry = createBookEntry(title || undefined);
      setRawShelf((prevRaw) => {
        const prev = mergeBookshelf(prevRaw);
        return { activeBookId: entry.id, books: [...prev.books, entry] };
      });
    },
    duplicateActiveBook: () => {
      setRawShelf((prevRaw) => {
        const prev = mergeBookshelf(prevRaw);
        const src = prev.books.find((b) => b.id === prev.activeBookId) || prev.books[0];
        const clonedProj = JSON.parse(JSON.stringify(src.project)) as CreativeProject;
        clonedProj.bookTitle = `${src.project.bookTitle.trim() || '未命名作品'}（副本）`;
        const entry: typeof src = { id: makeId(), createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), project: clonedProj };
        return { activeBookId: entry.id, books: [...prev.books, entry] };
      });
    },
    deleteBook: (id: string) => {
      setRawShelf((prevRaw) => {
        const prev = mergeBookshelf(prevRaw);
        if (prev.books.length <= 1) return prev;
        const rest = prev.books.filter((b) => b.id !== id);
        if (rest.length === prev.books.length) return prev;
        return { activeBookId: prev.activeBookId === id ? rest[0].id : prev.activeBookId, books: rest };
      });
    },
    renameBook: (id: string, newTitle: string) => {
      const clean = newTitle.trim();
      if (!clean) return;
      setRawShelf((prevRaw) => {
        const prev = mergeBookshelf(prevRaw);
        return {
          ...prev,
          books: prev.books.map((b) => b.id === id ? { ...b, updatedAt: new Date().toISOString(), project: { ...b.project, bookTitle: clean } } : b),
        };
      });
    },
    exportShelfData: () => {
      return mergeBookshelf({ activeBookId: activeBook.id, books: shelf.books.map((b) => ({ ...b })) });
    },
    importShelfData: (incoming: BookEntry[], replace: boolean, sourceActiveId?: string) => {
      if (!incoming.length) return;
      setRawShelf((prevRaw) => {
        const prev = mergeBookshelf(prevRaw);
        // 始终分配新 id 避免 React key / 引用冲突；整架覆盖时映射原 activeBookId 指向对应新书
        const newEntries = incoming.map((b) => ({
          ...b,
          id: makeId(),
          project: mergeCreativeProject(JSON.parse(JSON.stringify(b.project)) as CreativeProject),
        }));
        if (replace) {
          const srcIdx = incoming.findIndex((b) => b.id === sourceActiveId);
          const activeId = (srcIdx >= 0 ? newEntries[srcIdx].id : newEntries[0].id);
          return { activeBookId: activeId, books: newEntries };
        }
        return {
          activeBookId: prev.activeBookId,
          books: [...prev.books, ...newEntries],
        };
      });
    },
  }), [shelf.books, activeBook.id, setRawShelf]);
  const patchProject = useCallback((patch: Partial<CreativeProject>) => updateProject((prev) => ({ ...prev, ...patch })), [updateProject]);
  const [tableMode, setTableMode] = useLocalStorage<TableMode>('astral-table-mode', 'fortune');
  const liveTableRef = useRef<LiveTableSnapshot | null>(null);
  const handleLiveTableStateChange = useCallback((snap: LiveTableSnapshot) => { liveTableRef.current = snap; }, []);
  const getLiveTable = useCallback(() => liveTableRef.current, []);
  const [spreadRequest, setSpreadRequest] = useState<{ spreadId: SpreadId; nonce: number } | null>(null);
  const [studioTabRequest, setStudioTabRequest] = useState<{ tab: StudioTab; nonce: number } | null>(null);

  const [tableDrawRequest, setTableDrawRequest] = useState<{ spreadId: SpreadId; cards: DrawnCard[]; stage?: CreativeStage; nonce: number } | null>(null);

  const goDrawFromStudio = (spreadId?: SpreadId, stage?: CreativeStage) => {
    setTableMode('creation');
    if (stage) updateProject((prev) => ({ ...prev, creativeStage: stage }));
    if (spreadId) setSpreadRequest({ spreadId, nonce: Date.now() });
    setTab('table');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openStudioTab = useCallback((nextTab: StudioTab) => {
    setStudioTabRequest({ tab: nextTab, nonce: Date.now() });
    setTab('studio');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const openDrawOnTable = useCallback((item: DrawArchiveItem) => {
    setTableMode('creation');
    setTableDrawRequest({ spreadId: item.spreadId, cards: item.cards, stage: item.stage, nonce: Date.now() });
    setTab('table');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [setTableMode]);

  const handleAgentWorkspaceCommand = useCallback((cmd: AgentWorkspaceCommand) => {
    const STUDIO_TABS: StudioTab[] = ['locks', 'world', 'characters', 'ledger', 'draws', 'style', 'chapters', 'draft'];
    const PAGE_TABS = ['table', 'studio', 'library', 'history'];
    const STAGE_SPREAD: Record<string, SpreadId> = { premise: 'premise', volume: 'qicheng', chapter: 'single' };
    const validStage = cmd.stage && ['premise', 'volume', 'chapter'].includes(cmd.stage) ? cmd.stage : undefined;
    const validSpread = cmd.spreadId && findSpread(cmd.spreadId) ? (cmd.spreadId as SpreadId) : undefined;
    const validStudioTab = cmd.studioTab && (STUDIO_TABS as string[]).includes(cmd.studioTab) ? (cmd.studioTab as StudioTab) : undefined;
    const validTab = cmd.tab && PAGE_TABS.includes(cmd.tab) ? cmd.tab : undefined;

    if (cmd.mode === 'creation' || cmd.mode === 'fortune') setTableMode(cmd.mode);
    if (validStage) {
      updateProject((prev) => ({ ...prev, creativeStage: validStage }));
      if (!validSpread) setSpreadRequest({ spreadId: STAGE_SPREAD[validStage], nonce: Date.now() });
    }
    if (validSpread) setSpreadRequest({ spreadId: validSpread, nonce: Date.now() + 1 });
    if (validStudioTab) openStudioTab(validStudioTab);
    if (validTab) setTab(validTab);
    else if (validSpread || (validStage && cmd.tab === 'table')) setTab('table');
    if (validTab || validSpread || cmd.mode || validStage) window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [setTableMode, updateProject, openStudioTab]);

  const archiveDraw = useCallback((item: DrawArchiveItem) => {
    // 若同 session 的占卜记录已有 AI 解析而档案尚未带上，归档时一并继承
    const recMatch = records.find((r) => r.id === item.sessionId && r.aiReading?.trim());
    const enriched: DrawArchiveItem = recMatch && !item.aiReading?.trim()
      ? { ...item, aiReading: recMatch.aiReading, aiReadingAt: recMatch.aiReadingAt || recMatch.createdAt }
      : item;
    updateProject((prev) => {
      const list = prev.drawArchive || [];
      const exists = list.findIndex((x) => x.sessionId === enriched.sessionId);
      if (exists === 0) return { ...prev, drawArchive: [{ ...enriched, id: list[0].id, createdAt: list[0].createdAt, note: enriched.note ?? list[0].note }, ...list.slice(1)] };
      if (exists > 0) return prev;
      return { ...prev, drawArchive: [enriched, ...list] };
    });
  }, [updateProject, records]);

  // 占卜记录不再硬截断 50 条，完整保存在 IndexedDB 大容量存储
  const upsertRecord = useCallback((record: ReadingRecord) => {
    setRecords((prev) => {
      const exists = prev.some((r) => r.id === record.id);
      return exists
        ? prev.map((r) => (r.id === record.id ? { ...record, aiReading: record.aiReading ?? r.aiReading, aiReadingAt: record.aiReading ? record.aiReadingAt : r.aiReadingAt, feedback: record.feedback !== undefined ? record.feedback : r.feedback, feedbackStatus: record.feedbackStatus !== undefined ? record.feedbackStatus : r.feedbackStatus, feedbackAt: record.feedback !== undefined ? record.feedbackAt : r.feedbackAt } : r))
        : [record, ...prev];
    });
    // 把本局 AI 解析同步写入当前书「抽牌档案」对应条目，创作模式下在工作台也能直接回看
    if (record.aiReading && record.aiReading.trim()) {
      const at = record.aiReadingAt || new Date().toISOString();
      const text = record.aiReading;
      updateProject((prev) => {
        const list = prev.drawArchive || [];
        if (!list.some((x) => x.sessionId === record.id)) return prev;
        return { ...prev, drawArchive: list.map((x) => (x.sessionId === record.id && x.aiReading !== text ? { ...x, aiReading: text, aiReadingAt: at } : x)) };
      });
    }
  }, [setRecords, updateProject]);

  const deleteRecord = useCallback((id: string) => {
    setRecords((prev) => prev.filter((r) => r.id !== id));
  }, [setRecords]);

  const clearRecords = useCallback(() => setRecords([]), [setRecords]);

  const closeModal = useCallback(() => setModalInfo(null), []);

  const showAppNotice = useCallback((msg: string) => {
    setAppNotice(msg);
    setTimeout(() => setAppNotice((cur) => (cur === msg ? '' : cur)), 4200);
  }, []);

  const buildFullBackupText = useCallback(
    () => serializeFullBackup({ shelf: mergeBookshelf(rawShelf), records, versions: versionsByBook, customSpreads }),
    [rawShelf, records, versionsByBook, customSpreads],
  );

  const exportFullBackup = useCallback(() => {
    downloadTextFile(buildFullBackupText(), `星谕塔罗全量备份-${new Date().toISOString().slice(0, 10)}.json`, 'application/json;charset=utf-8');
    showAppNotice('全量备份已下载（含全部书籍、占卜记录、自定义牌阵与历史版本快照）');
  }, [buildFullBackupText, showAppNotice]);

  const handleImportFullBackup = useCallback((text: string): string => {
    const parsed = parseFullBackupText(text);
    // 导入前把当前书架每本书的内容自动存为安全快照
    const currentShelf = mergeBookshelf(rawShelf);
    setVersionsByBook((prevVersions) => {
      let next = { ...prevVersions };
      for (const b of currentShelf.books) {
        const snap = createVersionSnapshot(b.id, mergeCreativeProject(b.project), '导入全量备份前自动备份', 'import');
        next = { ...next, [b.id]: addVersionSnapshot(next[b.id] || [], snap) };
      }
      if (parsed.versions) {
        for (const [bid, list] of Object.entries(parsed.versions)) {
          let cur = next[bid] || [];
          for (const item of list) cur = addVersionSnapshot(cur, item);
          next[bid] = cur;
        }
      }
      return next;
    });
    setRawShelf(mergeBookshelf(parsed.shelf));
    if (parsed.records) setRecords(parsed.records);
    if (parsed.customSpreads) {
      setCustomSpreads(parsed.customSpreads);
      setCustomSpreadsRegistry(parsed.customSpreads);
    }
    return `已恢复 ${parsed.shelf.books.length} 本书${parsed.records ? ` 与 ${parsed.records.length} 条占卜记录` : ''}${parsed.customSpreads ? ` 与 ${parsed.customSpreads.length} 个自定义牌阵` : ''}（恢复前的内容已存为版本快照）`;
  }, [rawShelf, setVersionsByBook, setRawShelf, setRecords, setCustomSpreads]);

  const activeBookId = activeBook.id;
  const activeVersions = useMemo(() => versionsByBook[activeBookId] || [], [versionsByBook, activeBookId]);

  const handleCreateVersionSnapshot = useCallback((label: string, reason: SnapshotReason) => {
    const snap = createVersionSnapshot(activeBookId, project, label, reason);
    setVersionsByBook((prev) => ({ ...prev, [activeBookId]: addVersionSnapshot(prev[activeBookId] || [], snap) }));
    showAppNotice('已保存当前书籍的内容版本快照');
  }, [activeBookId, project, setVersionsByBook, showAppNotice]);

  const handleAiAutoSnapshot = useCallback((beforeProject: CreativeProject, label: string) => {
    const snap = createVersionSnapshot(activeBookId, beforeProject, label, 'ai-write');
    setVersionsByBook((prev) => ({ ...prev, [activeBookId]: addVersionSnapshot(prev[activeBookId] || [], snap) }));
  }, [activeBookId, setVersionsByBook]);

  const handleRestoreVersionSnapshot = useCallback((snap: BookVersionSnapshot) => {
    const safety = createVersionSnapshot(activeBookId, project, `恢复「${snap.label}」前自动备份`, 'restore');
    setVersionsByBook((prev) => ({ ...prev, [activeBookId]: addVersionSnapshot(prev[activeBookId] || [], safety) }));
    updateProject((prev) => applySnapshotToProject(prev, snap));
    showAppNotice(`已恢复到「${snap.label}」（恢复前的内容也已自动备份为新快照）`);
  }, [activeBookId, project, setVersionsByBook, updateProject, showAppNotice]);

  const handleTogglePinVersion = useCallback((id: string) => {
    setVersionsByBook((prev) => ({ ...prev, [activeBookId]: (prev[activeBookId] || []).map((s) => (s.id === id ? { ...s, pinned: !s.pinned } : s)) }));
  }, [activeBookId, setVersionsByBook]);

  const handleDeleteVersion = useCallback((id: string) => {
    setVersionsByBook((prev) => ({ ...prev, [activeBookId]: (prev[activeBookId] || []).filter((s) => s.id !== id) }));
  }, [activeBookId, setVersionsByBook]);

  const handleRenameVersion = useCallback((id: string, label: string) => {
    const clean = label.trim().slice(0, 120);
    if (!clean) return;
    setVersionsByBook((prev) => ({ ...prev, [activeBookId]: (prev[activeBookId] || []).map((s) => (s.id === id ? { ...s, label: clean } : s)) }));
  }, [activeBookId, setVersionsByBook]);

  const loadIntoTable = (record: ReadingRecord) => {
    setLoadRequest({ record, nonce: Date.now() });
    setTab('table');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const navItems: { id: Tab; label: string; shortLabel: string; icon: typeof Layers; badge?: number }[] = [
    { id: 'table', label: '占卜牌桌', shortLabel: '牌桌', icon: Layers },
    { id: 'library', label: '塔罗牌库', shortLabel: '牌库', icon: BookOpen },
    { id: 'history', label: '占卜记录', shortLabel: '记录', icon: History, badge: records.length },
    { id: 'studio', label: '创作工作台', shortLabel: '创作', icon: Feather },
  ];

  return (
    <ArtModeProvider>
    <ApiSettingsProvider>
    <ChatSidebarProvider>
    <div className="min-h-dvh bg-background text-foreground">
      {/* Header */}
      <header className="sticky top-0 z-40 border-b border-[#d1aa5e]/20 bg-[#0c1917]/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <button
            type="button"
            onClick={() => setTab('table')}
            className="flex cursor-pointer items-center gap-3 text-left"
          >
            <span className="flex h-10 w-10 items-center justify-center rounded-full border border-[#d4af61]/50 bg-[#142e2a] text-[#e5c274]">
              <svg viewBox="-20 -20 40 40" width="24" height="24" aria-hidden="true">
                <polygon
                  points="0,-17 4.5,-5 17,-4 7,3 10.5,15 0,8 -10.5,15 -7,3 -17,-4 -4.5,-5"
                  fill="currentColor"
                />
                <circle r="4" fill="#142e2a" />
              </svg>
            </span>
            <div>
              <div className="flex items-baseline gap-2">
                <h1 className="text-lg font-bold tracking-widest text-[#f4e5bf] sm:text-xl">星谕塔罗</h1>
                <span className="font-display hidden text-[10px] tracking-[0.25em] text-[#c8a55d] sm:inline">ASTRAL TAROT</span>
              </div>
              <p className="text-[11px] text-[#a99e84]">78 张韦特塔罗 · 古典牌阵模拟</p>
            </div>
          </button>

          <nav className="flex items-center gap-1 rounded-full border border-[#d1aa5e]/25 bg-[#081412] p-1" aria-label="主导航">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`flex cursor-pointer items-center gap-1.5 rounded-full min-h-11 px-3 py-1.5 text-xs font-medium transition sm:min-h-0 sm:px-4 sm:py-2 sm:text-sm ${
                    active ? 'bg-[#d4af61] font-semibold text-[#102220]' : 'text-[#d8ccb2] hover:bg-white/5 hover:text-white'
                  }`}
                >
                  <Icon size={14} className="hidden sm:inline" />
                  <span className="hidden sm:inline">{item.label}</span>
                  <span className="sm:hidden">{item.shortLabel}</span>
                  {item.badge !== undefined && item.badge > 0 && (
                    <span className={`ml-0.5 rounded-full px-1.5 text-[10px] leading-4 ${active ? 'bg-[#102220]/20 text-[#102220]' : 'bg-[#d4af61]/20 text-[#e8c77e]'}`}>
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-2">
          <StorageStatusBadge onExportFullBackup={exportFullBackup} onImportFullBackup={handleImportFullBackup} onBuildFullBackupText={buildFullBackupText} />
          <AiChatHeaderButton />
          <ApiHeaderButton />
          <button
            type="button"
            onClick={() => setSoundEnabled((v) => !v)}
            aria-label={soundEnabled ? '关闭翻牌音效' : '开启翻牌音效'}
            title={soundEnabled ? '音效已开启' : '音效已关闭'}
            className="flex h-10 items-center gap-1.5 rounded-full border border-[#d1aa5e]/25 px-3 text-xs text-[#d8ccb2] transition hover:border-[#d4af61] hover:text-white"
          >
            {soundEnabled ? <Volume2 size={15} className="text-[#e8c77e]" /> : <VolumeX size={15} />}
            <span className="hidden lg:inline">{soundEnabled ? '音效开' : '音效关'}</span>
          </button>
          </div>
        </div>
      </header>
      <StorageAlertBanner onExportFullBackup={exportFullBackup} />

      {/* Main */}
      <main className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6 sm:py-8">
        <div className={tab === 'table' ? '' : 'hidden'}>
          <ReadingTable
            customSpreads={customSpreads}
            onSaveCustomSpread={saveCustomSpread}
            onDeleteCustomSpread={removeCustomSpread}
            onUpsertRecord={upsertRecord}
            onLiveStateChange={handleLiveTableStateChange}
            soundEnabled={soundEnabled}
            onToggleSound={() => setSoundEnabled((v) => !v)}
            onOpenCard={(info) => setModalInfo(info)}
            topic={topic}
            onTopicChange={setTopic}
            loadRecord={loadRequest}
            mode={tableMode}
            onModeChange={setTableMode}
            project={project}
            onProjectPatch={patchProject}
            onGoStudio={() => setTab('studio')}
            onGoStudioDraft={() => {
              setStudioTabRequest({ tab: 'draft', nonce: Date.now() });
              setTab('studio');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            spreadRequest={spreadRequest}
            bookShelf={bookShelf}
            tableDrawRequest={tableDrawRequest}
            onOpenStudioTab={openStudioTab}
            onArchiveDraw={archiveDraw}
          />
        </div>
        {tab === 'studio' && (
          <Suspense fallback={<div className="gold-frame rounded-2xl bg-[#122422] py-20 text-center text-sm text-[#e8c77e]">正在打开创作工作台…</div>}>
            <CreativeStudio
              project={project}
              onUpdate={updateProject}
              onReplaceProject={replaceActiveProject}
              onGoDraw={goDrawFromStudio}
              tabRequest={studioTabRequest}
              bookShelf={bookShelf}
              onOpenDrawOnTable={openDrawOnTable}
              versions={activeVersions}
              onCreateVersionSnapshot={handleCreateVersionSnapshot}
              onRestoreVersionSnapshot={handleRestoreVersionSnapshot}
              onTogglePinVersion={handleTogglePinVersion}
              onDeleteVersion={handleDeleteVersion}
              onRenameVersion={handleRenameVersion}
            />
          </Suspense>
        )}
        {tab === 'library' && (
          <Suspense fallback={<div className="gold-frame rounded-2xl bg-[#122422] py-20 text-center text-sm text-[#e8c77e]">正在加载塔罗牌库…</div>}>
            <CardLibrary
              onOpenCard={(info) => setModalInfo(info)}
            />
          </Suspense>
        )}
        {tab === 'history' && (
          <Suspense fallback={<div className="gold-frame rounded-2xl bg-[#122422] py-20 text-center text-sm text-[#e8c77e]">正在加载占卜记录…</div>}>
            <HistoryView
              records={records}
              onLoad={loadIntoTable}
              onDelete={deleteRecord}
              onClearAll={clearRecords}
              onUpdateFeedback={handleUpdateFeedback}
              onOpenCard={(info) => setModalInfo(info)}
            />
          </Suspense>
        )}

        <footer className="mt-10 flex flex-col items-center justify-center gap-2 border-t border-[#d1aa5e]/15 pt-6 text-center text-xs leading-relaxed text-[#9c927c]">
          <p className="flex items-center gap-1.5 text-[#bfb399]">
            <Star size={12} className="text-[#d4af61]" /> 牌面为 AI 手绘风插画（可切换矢量版），牌义参考经典韦特体系 · 正逆位随机模拟真实抽牌
          </p>
          <p className="flex items-center gap-1">
            <Sparkles size={11} /> 仅供娱乐、冥想与自我探索参考；重大人生与财务决策请结合现实信息理性判断。
          </p>
        </footer>
      </main>

      {modalInfo && <Suspense fallback={null}><LazyCardDetailModal info={modalInfo} topic={topic} onClose={closeModal} /></Suspense>}
      <Suspense fallback={null}><ChatSidebar project={project} onUpdateProject={updateProject} onWorkspaceCommand={handleAgentWorkspaceCommand} bookShelf={bookShelf} records={records} getLiveTable={getLiveTable} onAutoSnapshot={handleAiAutoSnapshot} /></Suspense>
      <ApiSettingsModalHost />
      {appNotice && (
        <div role="status" className="fixed bottom-5 right-5 z-[80] max-w-sm rounded-xl border border-[#8fd3c8]/45 bg-[#102824] px-4 py-3 text-xs text-[#bfece2] shadow-xl">
          {appNotice}
        </div>
      )}
    </div>
    </ChatSidebarProvider>
    </ApiSettingsProvider>
    </ArtModeProvider>
  );
}

export default App;
