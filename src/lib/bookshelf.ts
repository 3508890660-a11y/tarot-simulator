import type { CreativeProject } from '@/types/creative';
import { DEFAULT_CREATIVE_PROJECT } from '@/types/creative';
import { mergeCreativeProject } from './creativeStorage';
import { makeId } from './random';

export interface BookEntry {
  id: string;
  createdAt: string;
  updatedAt: string;
  project: CreativeProject;
}

export interface BookshelfState {
  activeBookId: string;
  books: BookEntry[];
}

export interface BookShelfBundle {
  books: { id: string; title: string; updatedAt: string }[];
  activeBookId: string;
  switchBook: (id: string) => void;
  createBook: (title?: string) => void;
  duplicateActiveBook: () => void;
  deleteBook: (id: string) => void;
  renameBook: (id: string, newTitle: string) => void;
  exportShelfData: () => BookshelfState;
  importShelfData: (incoming: BookEntry[], replace: boolean, sourceActiveId?: string) => void;
}

export interface ParsedShelfBackup {
  books: BookEntry[];
  activeBookId?: string;
  kind: 'shelf' | 'single';
}

export function serializeShelfBackup(shelf: BookshelfState): string {
  const clean = mergeBookshelf(shelf);
  return JSON.stringify({
    format: 'astral-bookshelf-backup-v1',
    exportedAt: new Date().toISOString(),
    activeBookId: clean.activeBookId,
    books: clean.books,
  }, null, 2);
}

/** 解析整架备份或旧版单本「备份 JSON」，全部经 mergeCreativeProject 清洗 */
export function parseShelfBackupText(text: string): ParsedShelfBackup {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('文件不是有效的 JSON 格式，请确认选择的是星谕导出的 .json 备份文件');
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('JSON 结构不是书架备份，也不是单本书创作项目备份');
  }
  const obj = raw as Record<string, unknown>;
  if (Array.isArray(obj.books)) {
    const entries: BookEntry[] = obj.books
      .filter((b) => b && typeof b === 'object')
      .map((b) => {
        const o = b as Record<string, unknown>;
        const now = new Date().toISOString();
        return {
          id: typeof o.id === 'string' && o.id ? o.id : makeId(),
          createdAt: typeof o.createdAt === 'string' ? o.createdAt : now,
          updatedAt: typeof o.updatedAt === 'string' ? o.updatedAt : now,
          project: mergeCreativeProject(o.project),
        };
      });
    if (entries.length === 0) throw new Error('备份文件的 books 列表为空，没有可导入的书籍');
    return { books: entries, activeBookId: typeof obj.activeBookId === 'string' ? obj.activeBookId : undefined, kind: 'shelf' };
  }
  const projectKeys = ['bookTitle', 'ironRules', 'rules', 'premiseSummary', 'draftEdited', 'worldNotes', 'clueTracks'];
  if (projectKeys.some((k) => k in obj)) {
    const proj = mergeCreativeProject(obj);
    const now = new Date().toISOString();
    const entry: BookEntry = { id: makeId(), createdAt: now, updatedAt: now, project: proj };
    return { books: [entry], kind: 'single' };
  }
  throw new Error('JSON 结构不是书架备份，也不是单本书创作项目备份');
}

export const BOOKSHELF_KEY = 'astral-bookshelf-v1';
const LEGACY_PROJECT_KEY = 'astral-creative-project-v1';

export function createBookEntry(title?: string, seed?: Partial<CreativeProject>): BookEntry {
  const now = new Date().toISOString();
  return {
    id: makeId(),
    createdAt: now,
    updatedAt: now,
    project: mergeCreativeProject({ ...DEFAULT_CREATIVE_PROJECT, ...(seed || {}), bookTitle: title ?? seed?.bookTitle ?? '' }),
  };
}

export function bookDisplayTitle(b: BookEntry): string {
  return b.project.bookTitle.trim() || '未命名作品';
}

/** 首次启用书架：若本地有旧版单本书项目，自动迁移为第一本书，绝不丢数据 */
export function createInitialBookshelf(): BookshelfState {
  try {
    const raw = localStorage.getItem(LEGACY_PROJECT_KEY);
    if (raw) {
      const proj = mergeCreativeProject(JSON.parse(raw));
      const entry = createBookEntry(proj.bookTitle || undefined, proj);
      return { activeBookId: entry.id, books: [entry] };
    }
  } catch {
    // ignore corrupted legacy data
  }
  const fresh = createBookEntry();
  return { activeBookId: fresh.id, books: [fresh] };
}

export function mergeBookshelf(raw: unknown): BookshelfState {
  const fallback = createBookEntry();
  if (!raw || typeof raw !== 'object') return { activeBookId: fallback.id, books: [fallback] };
  const r = raw as Record<string, unknown>;
  const rawBooks = Array.isArray(r.books) ? r.books : [];
  const books: BookEntry[] = rawBooks
    .filter((b) => b && typeof b === 'object')
    .map((b) => {
      const o = b as Record<string, unknown>;
      return {
        id: typeof o.id === 'string' && o.id ? o.id : makeId(),
        createdAt: typeof o.createdAt === 'string' ? o.createdAt : new Date().toISOString(),
        updatedAt: typeof o.updatedAt === 'string' ? o.updatedAt : new Date().toISOString(),
        project: mergeCreativeProject(o.project),
      };
    });
  if (books.length === 0) books.push(fallback);
  const ids = new Set(books.map((b) => b.id));
  const activeBookId = typeof r.activeBookId === 'string' && ids.has(r.activeBookId) ? r.activeBookId : books[0].id;
  return { activeBookId, books };
}

export function bookshelfSummaryForStorage(bookshelf: BookshelfState): BookshelfState {
  return mergeBookshelf(bookshelf);
}
