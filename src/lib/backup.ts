import type { BookshelfState } from './bookshelf';
import { mergeBookshelf } from './bookshelf';
import type { BookVersionSnapshot } from './versions';
import { sanitizeVersionMap } from './versions';
import type { ReadingRecord, SpreadDef } from '@/types/tarot';
import { sanitizeCustomSpreads } from './customSpreads';

export interface FullDataBackup {
  format: 'astral-full-backup-v1';
  exportedAt: string;
  shelf: BookshelfState;
  records: ReadingRecord[];
  versions: Record<string, BookVersionSnapshot[]>;
  customSpreads?: SpreadDef[];
}

export interface ParsedFullBackup {
  shelf: BookshelfState;
  records: ReadingRecord[] | null; // null 表示备份文件不含记录，调用方不应清空现有记录
  versions: Record<string, BookVersionSnapshot[]> | null;
  customSpreads: SpreadDef[] | null; // null 表示备份不含自定义牌阵，恢复时不覆盖现有自定义牌阵
  kind: 'full' | 'shelf';
}

export function serializeFullBackup(data: Omit<FullDataBackup, 'format' | 'exportedAt'>): string {
  const payload: FullDataBackup = {
    format: 'astral-full-backup-v1',
    exportedAt: new Date().toISOString(),
    shelf: mergeBookshelf(data.shelf),
    records: Array.isArray(data.records) ? data.records : [],
    versions: sanitizeVersionMap(data.versions),
    ...(Array.isArray(data.customSpreads) ? { customSpreads: sanitizeCustomSpreads(data.customSpreads) } : {}),
  };
  return JSON.stringify(payload, null, 2);
}

/** 解析全量备份或旧版书架备份，纯函数便于测试 */
export function parseFullBackupText(text: string): ParsedFullBackup {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('文件不是有效的 JSON 格式');
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('备份文件结构不正确');
  }
  const obj = raw as Record<string, unknown>;
  if (obj.format === 'astral-full-backup-v1' || (obj.shelf && typeof obj.shelf === 'object')) {
    return {
      shelf: mergeBookshelf(obj.shelf),
      records: Array.isArray(obj.records) ? obj.records.filter((r) => r && typeof r === 'object' && typeof (r as ReadingRecord).id === 'string') as ReadingRecord[] : [],
      versions: obj.versions ? sanitizeVersionMap(obj.versions) : {},
      customSpreads: Array.isArray(obj.customSpreads) ? sanitizeCustomSpreads(obj.customSpreads) : null,
      kind: 'full',
    };
  }
  if (Array.isArray(obj.books)) {
    const shelf = mergeBookshelf({ activeBookId: obj.activeBookId, books: obj.books });
    return { shelf, records: null, versions: null, customSpreads: null, kind: 'shelf' };
  }
  throw new Error('不是星谕全量备份或书架备份文件');
}

/** 格式化字节数，纯函数 */
export function formatBytes(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n) || n < 0) return '未知';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

/** 存储配额是否告急（已用 > 85% 且剩余 < 200MB 时视为高占用告警） */
export function isQuotaCritical(usage: number | null, quota: number | null): boolean {
  if (usage === null || quota === null || quota <= 0) return false;
  const ratio = usage / quota;
  const remaining = quota - usage;
  return ratio > 0.85 && remaining < 200 * 1024 * 1024;
}
