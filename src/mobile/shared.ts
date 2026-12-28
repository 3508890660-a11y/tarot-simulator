import { useCallback, useMemo } from 'react';
import type { FeedbackStatus, ReadingRecord, SpreadDef } from '@/types/tarot';
import type { CreativeProject } from '@/types/creative';
import { mergeCreativeProject } from '@/lib/creativeStorage';
import { BOOKSHELF_KEY, bookDisplayTitle, createBookEntry, mergeBookshelf } from '@/lib/bookshelf';
import type { BookshelfState } from '@/lib/bookshelf';
import { useLocalStorage } from '@/hooks/useLocalStorage';
import { serializeFullBackup, parseFullBackupText } from '@/lib/backup';
import { addVersionSnapshot, createVersionSnapshot } from '@/lib/versions';
import type { BookVersionSnapshot, SnapshotReason } from '@/lib/versions';
import { CUSTOM_SPREADS_STORAGE_KEY, deleteCustomSpread, upsertCustomSpread } from '@/lib/customSpreads';
import { setCustomSpreadsRegistry } from '@/data/spreads';

export const MOBILE_PRE_SYNC_BACKUP_KEY = 'astral-mobile-pre-sync-backup-v1';
const VERSIONS_KEY = 'astral-book-versions-v1';

/** 与 Web 端 App.tsx 同构的书架/记录/版本/自定义牌阵状态与全量备份互通逻辑（复用同一 localStorage/IDB key 与备份格式） */
export function useMobileData() {
  const initialShelf = useMemo(() => {
    try {
      const raw = localStorage.getItem(BOOKSHELF_KEY);
      return raw ? mergeBookshelf(JSON.parse(raw)) : mergeBookshelf(undefined);
    } catch { return mergeBookshelf(undefined); }
  }, []);

  const [rawShelf, setRawShelf] = useLocalStorage<BookshelfState>(BOOKSHELF_KEY, initialShelf);
  const shelf = useMemo(() => mergeBookshelf(rawShelf), [rawShelf]);
  const activeBook = useMemo(() => shelf.books.find((b) => b.id === shelf.activeBookId) || shelf.books[0], [shelf]);
  const project = useMemo(() => mergeCreativeProject(activeBook.project), [activeBook.project]);

  const [records, setRecords] = useLocalStorage<ReadingRecord[]>('astral-history-v1', []);
  const [versionsByBook, setVersionsByBook] = useLocalStorage<Record<string, BookVersionSnapshot[]>>(VERSIONS_KEY, {});
  const [customSpreads, setCustomSpreads] = useLocalStorage<SpreadDef[]>(CUSTOM_SPREADS_STORAGE_KEY, []);
  const [preSyncBackup, setPreSyncBackup] = useLocalStorage<string>(MOBILE_PRE_SYNC_BACKUP_KEY, '');
  // 让 getSpread 在子组件渲染前即可解析自定义「我的牌阵」
  setCustomSpreadsRegistry(customSpreads);

  const updateProject = useCallback((updater: (prev: CreativeProject) => CreativeProject) => {
    setRawShelf((prevRaw) => {
      const prev = mergeBookshelf(prevRaw);
      return {
        ...prev,
        books: prev.books.map((b) => b.id === prev.activeBookId
          ? { ...b, project: mergeCreativeProject(updater(mergeCreativeProject(b.project))), updatedAt: new Date().toISOString() }
          : b),
      };
    });
  }, [setRawShelf]);

  const switchBook = useCallback((id: string) => {
    setRawShelf((prevRaw) => {
      const prev = mergeBookshelf(prevRaw);
      if (!prev.books.some((b) => b.id === id)) return prev;
      return { ...prev, activeBookId: id };
    });
  }, [setRawShelf]);

  const createBook = useCallback((title?: string) => {
    const entry = createBookEntry(title || undefined);
    setRawShelf((prevRaw) => {
      const prev = mergeBookshelf(prevRaw);
      return { activeBookId: entry.id, books: [...prev.books, entry] };
    });
  }, [setRawShelf]);

  const renameBook = useCallback((id: string, title: string) => {
    const clean = title.trim().slice(0, 60);
    setRawShelf((prevRaw) => {
      const prev = mergeBookshelf(prevRaw);
      return {
        ...prev,
        books: prev.books.map((b) => b.id === id ? { ...b, project: { ...b.project, bookTitle: clean }, updatedAt: new Date().toISOString() } : b),
      };
    });
  }, [setRawShelf]);

  const deleteBook = useCallback((id: string) => {
    setRawShelf((prevRaw) => {
      const prev = mergeBookshelf(prevRaw);
      if (prev.books.length <= 1) return prev;
      const rest = prev.books.filter((b) => b.id !== id);
      return { activeBookId: prev.activeBookId === id ? rest[0].id : prev.activeBookId, books: rest };
    });
  }, [setRawShelf]);

  const createSnapshot = useCallback((label: string, reason: SnapshotReason = 'manual') => {
    const snap = createVersionSnapshot(activeBook.id, project, label, reason);
    setVersionsByBook((prev) => ({ ...prev, [activeBook.id]: addVersionSnapshot(prev[activeBook.id] || [], snap) }));
  }, [activeBook.id, project, setVersionsByBook]);

  const snapshotBeforeProject = useCallback((beforeProject: CreativeProject, label: string) => {
    const snap = createVersionSnapshot(activeBook.id, beforeProject, label, 'ai-write');
    setVersionsByBook((prev) => ({ ...prev, [activeBook.id]: addVersionSnapshot(prev[activeBook.id] || [], snap) }));
  }, [activeBook.id, setVersionsByBook]);

  const buildFullBackupText = useCallback(() => serializeFullBackup({
    shelf: mergeBookshelf(rawShelf),
    records,
    versions: versionsByBook,
    customSpreads,
  }), [rawShelf, records, versionsByBook, customSpreads]);

  /** 应用全量备份或书架备份：导入前自动留存当前全量到「同步前安全快照」并为当前各书生成版本快照 */
  const applyBackupText = useCallback((text: string): string => {
    const parsed = parseFullBackupText(text);
    const currentBackup = serializeFullBackup({ shelf: mergeBookshelf(rawShelf), records, versions: versionsByBook, customSpreads });
    setPreSyncBackup(currentBackup);

    const currentShelf = mergeBookshelf(rawShelf);
    setVersionsByBook((prevVersions) => {
      let next = { ...prevVersions };
      for (const b of currentShelf.books) {
        const snap = createVersionSnapshot(b.id, mergeCreativeProject(b.project), '手机导入/同步前自动备份', 'import');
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
    return `已恢复 ${parsed.shelf.books.length} 本书${parsed.records ? `、${parsed.records.length} 条占卜记录` : ''}${parsed.customSpreads ? `、${parsed.customSpreads.length} 个自定义牌阵` : ''}（当前数据已留安全快照）`;
  }, [rawShelf, records, versionsByBook, customSpreads, setPreSyncBackup, setVersionsByBook, setRawShelf, setRecords, setCustomSpreads]);

  const restorePreSyncBackup = useCallback((): string | null => {
    if (!preSyncBackup) return null;
    const parsed = parseFullBackupText(preSyncBackup);
    setRawShelf(mergeBookshelf(parsed.shelf));
    if (parsed.records) setRecords(parsed.records);
    if (parsed.versions) setVersionsByBook(parsed.versions);
    if (parsed.customSpreads) setCustomSpreads(parsed.customSpreads);
    setPreSyncBackup('');
    return `已回滚到上次导入/同步前的状态（${parsed.shelf.books.length} 本书）`;
  }, [preSyncBackup, setRawShelf, setRecords, setVersionsByBook, setCustomSpreads, setPreSyncBackup]);

  const upsertRecord = useCallback((record: ReadingRecord) => {
    setRecords((prev) => {
      const exists = prev.some((r) => r.id === record.id);
      return exists
        ? prev.map((r) => (r.id === record.id ? {
            ...record,
            aiReading: record.aiReading ?? r.aiReading,
            aiReadingAt: record.aiReading ? record.aiReadingAt : r.aiReadingAt,
            feedback: record.feedback !== undefined ? record.feedback : r.feedback,
            feedbackStatus: record.feedbackStatus !== undefined ? record.feedbackStatus : r.feedbackStatus,
            feedbackAt: record.feedback !== undefined ? record.feedbackAt : r.feedbackAt,
          } : r))
        : [record, ...prev];
    });
  }, [setRecords]);

  const updateFeedback = useCallback((id: string, patch: { feedback?: string; feedbackStatus?: FeedbackStatus; feedbackAt?: string }) => {
    setRecords((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  }, [setRecords]);

  const archiveDraw = useCallback((item: CreativeProject['drawArchive'][number]) => {
    updateProject((prev) => {
      const list = prev.drawArchive || [];
      if (list.some((x) => x.sessionId === item.sessionId)) return prev;
      return { ...prev, drawArchive: [item, ...list] };
    });
  }, [updateProject]);

  const saveCustomSpread = useCallback((sp: SpreadDef) => {
    setCustomSpreads((prev) => upsertCustomSpread(prev, sp));
  }, [setCustomSpreads]);

  const removeCustomSpread = useCallback((id: string) => {
    setCustomSpreads((prev) => deleteCustomSpread(prev, id));
  }, [setCustomSpreads]);

  return {
    shelf,
    activeBook: { ...activeBook, title: bookDisplayTitle(activeBook) },
    project,
    updateProject,
    switchBook,
    createBook,
    renameBook,
    deleteBook,
    records,
    setRecords,
    upsertRecord,
    updateFeedback,
    versionsByBook,
    createSnapshot,
    snapshotBeforeProject,
    customSpreads,
    saveCustomSpread,
    removeCustomSpread,
    preSyncBackup,
    buildFullBackupText,
    applyBackupText,
    restorePreSyncBackup,
    archiveDraw,
  };
}

export type MobileData = ReturnType<typeof useMobileData>;
