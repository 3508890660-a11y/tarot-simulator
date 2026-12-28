import type { ChapterEntry, ChapterStatus, CreativeProject, DraftNote, LastCreationDraw } from '@/types/creative';
import { makeId } from './random';

export const CHAPTER_STATUS_META: Record<ChapterStatus, { label: string; badgeCls: string }> = {
  outline: { label: '大纲', badgeCls: 'bg-[#d1aa5e]/20 text-[#e8c77e]' },
  drafting: { label: '初稿', badgeCls: 'bg-[#8fb8e8]/20 text-[#b8d6f7]' },
  revising: { label: '改稿中', badgeCls: 'bg-[#e6b84c]/20 text-[#f5d88b]' },
  finalized: { label: '已定稿', badgeCls: 'bg-[#8fd3c8]/20 text-[#bfece2]' },
};

const STATUSES: ChapterStatus[] = ['outline', 'drafting', 'revising', 'finalized'];

export function normalizeChapterStatus(raw: unknown): ChapterStatus {
  return STATUSES.includes(raw as ChapterStatus) ? (raw as ChapterStatus) : 'outline';
}

function cloneNotes(notes: DraftNote[]): DraftNote[] {
  return Array.isArray(notes) ? notes.map((n) => ({ ...n })) : [];
}

/** 从现有扁平字段生成第 1 个章节条目（旧项目自动迁移用） */
export function chapterFromFlatFields(p: Pick<CreativeProject, 'chapterNum' | 'chapterTask' | 'draftInitial' | 'draftEdited' | 'draftNotes' | 'draftAiReport' | 'chapterCardKey' | 'lastDraw' | 'prevChapterEnd' | 'knownInfo' | 'unknownInfo'>, id: string, now: string): ChapterEntry {
  return {
    id,
    num: p.chapterNum || '1',
    title: '',
    task: p.chapterTask || '',
    status: p.draftEdited.trim() ? 'revising' : p.draftInitial.trim() ? 'drafting' : 'outline',
    draftInitial: p.draftInitial || '',
    draftEdited: p.draftEdited || '',
    draftNotes: cloneNotes(p.draftNotes),
    draftAiReport: p.draftAiReport || '',
    chapterCardKey: p.chapterCardKey || '',
    lastDraw: p.lastDraw ? { ...p.lastDraw } : null,
    prevChapterEnd: p.prevChapterEnd || '',
    knownInfo: p.knownInfo || '',
    unknownInfo: p.unknownInfo || '',
    updatedAt: now,
  };
}

function sanitizeOneChapter(raw: unknown): ChapterEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const id = typeof o.id === 'string' && o.id ? o.id : makeId();
  const now = typeof o.updatedAt === 'string' ? o.updatedAt : new Date().toISOString();
  const str = (k: string, fb = '') => (typeof o[k] === 'string' ? (o[k] as string) : fb);
  return {
    id,
    num: str('num', '1') || '1',
    title: str('title'),
    task: str('task'),
    status: normalizeChapterStatus(o.status),
    draftInitial: str('draftInitial'),
    draftEdited: str('draftEdited'),
    draftNotes: Array.isArray(o.draftNotes)
      ? (o.draftNotes as DraftNote[]).filter((n) => n && typeof n === 'object' && typeof n.comment === 'string').map((n) => ({ id: String(n.id || makeId()), quote: String(n.quote || ''), comment: n.comment, tag: String(n.tag || '讨论'), resolved: Boolean(n.resolved) }))
      : [],
    draftAiReport: str('draftAiReport'),
    chapterCardKey: str('chapterCardKey'),
    lastDraw: o.lastDraw && typeof o.lastDraw === 'object' && Array.isArray((o.lastDraw as LastCreationDraw).cards) ? (o.lastDraw as LastCreationDraw) : null,
    prevChapterEnd: str('prevChapterEnd'),
    knownInfo: str('knownInfo'),
    unknownInfo: str('unknownInfo'),
    updatedAt: now,
  };
}

/** 把当前扁平字段写入列表中对应 activeChapterId 的条目（纯函数；内容未变时保持原引用与 updatedAt 不变，避免快照 diff 噪声） */
export function commitActiveChapterToList(list: ChapterEntry[], activeId: string, p: CreativeProject, now = new Date().toISOString()): ChapterEntry[] {
  return list.map((c) => {
    if (c.id !== activeId) return c;
    const same =
      c.num === p.chapterNum &&
      c.task === p.chapterTask &&
      c.draftInitial === p.draftInitial &&
      c.draftEdited === p.draftEdited &&
      c.draftAiReport === p.draftAiReport &&
      c.chapterCardKey === p.chapterCardKey &&
      c.prevChapterEnd === p.prevChapterEnd &&
      c.knownInfo === p.knownInfo &&
      c.unknownInfo === p.unknownInfo &&
      JSON.stringify(c.draftNotes) === JSON.stringify(p.draftNotes) &&
      JSON.stringify(c.lastDraw) === JSON.stringify(p.lastDraw ?? c.lastDraw);
    if (same) return c;
    return {
      ...c,
      num: p.chapterNum,
      task: p.chapterTask,
      draftInitial: p.draftInitial,
      draftEdited: p.draftEdited,
      draftNotes: cloneNotes(p.draftNotes),
      draftAiReport: p.draftAiReport,
      chapterCardKey: p.chapterCardKey,
      lastDraw: p.lastDraw ? { ...p.lastDraw } : c.lastDraw,
      prevChapterEnd: p.prevChapterEnd,
      knownInfo: p.knownInfo,
      unknownInfo: p.unknownInfo,
      updatedAt: now,
    };
  });
}

/** 把章节条目的草稿与任务字段装载为扁平字段（供模板 B/C 与现有组件直接消费） */
export function flatFieldsFromChapter(c: ChapterEntry): Pick<CreativeProject, 'chapterNum' | 'chapterTask' | 'draftInitial' | 'draftEdited' | 'draftNotes' | 'draftAiReport' | 'chapterCardKey' | 'lastDraw' | 'prevChapterEnd' | 'knownInfo' | 'unknownInfo'> {
  return {
    chapterNum: c.num,
    chapterTask: c.task,
    draftInitial: c.draftInitial,
    draftEdited: c.draftEdited,
    draftNotes: cloneNotes(c.draftNotes),
    draftAiReport: c.draftAiReport,
    chapterCardKey: c.chapterCardKey,
    lastDraw: c.lastDraw ? { ...c.lastDraw } : null,
    prevChapterEnd: c.prevChapterEnd,
    knownInfo: c.knownInfo,
    unknownInfo: c.unknownInfo,
  };
}

/**
 * 供 mergeCreativeProject 调用：清洗章节列表并保证「活跃章与扁平字段一致」。
 * 不变量：扁平字段永远代表当前活跃章，因此每次清洗时把扁平字段回填进活跃章条目。
 */
export function reconcileChapters(rawChapters: unknown, rawActiveId: unknown, flatSource: CreativeProject): { chapters: ChapterEntry[]; activeChapterId: string } {
  const parsed = Array.isArray(rawChapters) ? rawChapters.map(sanitizeOneChapter).filter((c): c is ChapterEntry => c !== null) : [];
  if (parsed.length === 0) {
    const fresh = chapterFromFlatFields(flatSource, makeId(), new Date().toISOString());
    return { chapters: [fresh], activeChapterId: fresh.id };
  }
  const activeChapterId = typeof rawActiveId === 'string' && parsed.some((c) => c.id === rawActiveId) ? rawActiveId : parsed[0].id;
  const chapters = commitActiveChapterToList(parsed, activeChapterId, flatSource);
  return { chapters, activeChapterId };
}

function ensureList(project: CreativeProject): ChapterEntry[] {
  if (Array.isArray(project.chapters) && project.chapters.length > 0) {
    return project.chapters.map((c) => ({ ...c, draftNotes: cloneNotes(c.draftNotes) }));
  }
  const fresh = chapterFromFlatFields(project, project.activeChapterId || makeId(), new Date().toISOString());
  return [fresh];
}

function activeIdOrFirst(project: CreativeProject, list: ChapterEntry[]): string {
  return list.some((c) => c.id === project.activeChapterId) ? project.activeChapterId : list[0].id;
}

/** 切换当前活跃章：先把当前桌面草稿提交回原章，再把目标章载入扁平字段 */
export function switchChapter(project: CreativeProject, chapterId: string): CreativeProject {
  const list = ensureList(project);
  const curActiveId = activeIdOrFirst(project, list);
  const committedList = commitActiveChapterToList(list, curActiveId, project);
  const target = committedList.find((c) => c.id === chapterId);
  if (!target) return { ...project, chapters: committedList, activeChapterId: curActiveId };
  return {
    ...project,
    ...flatFieldsFromChapter(target),
    chapters: committedList,
    activeChapterId: target.id,
  };
}

/** 取文本结尾约 maxChars 字作为下一章衔接参考（优先从最后一个非空段落开始） */
export function extractChapterTail(text: string, maxChars = 500): string {
  const clean = text.replace(/\s+$/, '');
  if (!clean) return '';
  const paras = clean.split(/\n\s*\n/).filter((p) => p.trim());
  const lastPara = paras.length ? paras[paras.length - 1].trim() : clean;
  const source = lastPara.length >= Math.min(80, clean.length) ? lastPara : clean;
  return source.slice(-maxChars);
}

function nextChapterNum(list: ChapterEntry[], afterId?: string): string {
  const nums = list.map((c) => {
    const m = String(c.num).match(/\d+/);
    return m ? Number(m[0]) : 0;
  });
  const maxNum = Math.max(0, ...nums);
  const afterIdx = afterId ? list.findIndex((c) => c.id === afterId) : -1;
  if (afterIdx >= 0) {
    const cur = Number(String(list[afterIdx].num).match(/\d+/)?.[0] || 0);
    return String(Math.max(maxNum, cur) + 1);
  }
  return String(maxNum + 1);
}

export interface AddChapterOptions {
  afterId?: string;
  switchTo?: boolean; // 默认 true：新建后立即切换为新章
  num?: string;
  title?: string;
  task?: string;
}

/** 新建一章（默认插到当前章后面并自动带入上一章结尾衔接文本），切到章节创作阶段 */
export function addChapter(project: CreativeProject, opts: AddChapterOptions = {}): CreativeProject {
  const list = ensureList(project);
  const curActiveId = activeIdOrFirst(project, list);
  const committedList = commitActiveChapterToList(list, curActiveId, project);

  const afterId = opts.afterId ?? curActiveId;
  let insertIdx = committedList.findIndex((c) => c.id === afterId);
  if (insertIdx < 0) insertIdx = committedList.length - 1;
  insertIdx = Math.max(0, insertIdx);
  const prev = committedList[insertIdx];

  const now = new Date().toISOString();
  const prevTail = prev ? extractChapterTail(prev.draftEdited.trim() || prev.draftInitial.trim(), 500) : '';
  const entry: ChapterEntry = {
    id: makeId(),
    num: (opts.num || '').trim() || nextChapterNum(committedList, afterId),
    title: opts.title || '',
    task: opts.task || '',
    status: 'outline',
    draftInitial: '',
    draftEdited: '',
    draftNotes: [],
    draftAiReport: '',
    chapterCardKey: '',
    lastDraw: null,
    prevChapterEnd: prevTail,
    knownInfo: '',
    unknownInfo: '',
    updatedAt: now,
  };

  const nextList = [...committedList.slice(0, insertIdx + 1), entry, ...committedList.slice(insertIdx + 1)];
  const base: CreativeProject = { ...project, chapters: nextList, activeChapterId: curActiveId, creativeStage: 'chapter' };
  if (opts.switchTo === false) return base;
  return switchChapter(base, entry.id);
}

/** 更新某章元信息；若改的是当前活跃章的章号/任务，同步镜像到扁平字段供模板 B 立即使用 */
export function updateChapterMeta(project: CreativeProject, chapterId: string, patch: Partial<Pick<ChapterEntry, 'num' | 'title' | 'task' | 'status'>>): CreativeProject {
  const list = ensureList(project);
  const activeId = activeIdOrFirst(project, list);
  const now = new Date().toISOString();
  const nextList = list.map((c) => {
    if (c.id !== chapterId) return c;
    return {
      ...c,
      ...(patch.num !== undefined ? { num: patch.num } : {}),
      ...(patch.title !== undefined ? { title: patch.title } : {}),
      ...(patch.task !== undefined ? { task: patch.task } : {}),
      ...(patch.status !== undefined ? { status: normalizeChapterStatus(patch.status) } : {}),
      updatedAt: now,
    };
  });
  const next: CreativeProject = { ...project, chapters: nextList, activeChapterId: activeId };
  if (chapterId === activeId) {
    if (patch.num !== undefined) next.chapterNum = patch.num;
    if (patch.task !== undefined) next.chapterTask = patch.task;
  }
  return next;
}

/** 删除指定章节（至少保留 1 章）；若删的是当前章则自动切到相邻章并载入其草稿 */
export function deleteChapter(project: CreativeProject, chapterId: string): CreativeProject {
  const list = ensureList(project);
  if (list.length <= 1) return { ...project, chapters: list, activeChapterId: activeIdOrFirst(project, list) };
  const idx = list.findIndex((c) => c.id === chapterId);
  if (idx < 0) return project;

  const activeId = activeIdOrFirst(project, list);
  if (chapterId !== activeId) {
    return { ...project, chapters: list.filter((c) => c.id !== chapterId), activeChapterId: activeId };
  }

  const remaining = list.filter((c) => c.id !== chapterId);
  const neighbor = remaining[Math.min(idx, remaining.length - 1)];
  // 直接装载邻章（被删章已不在列表，无需提交回列表）
  return {
    ...project,
    ...flatFieldsFromChapter(neighbor),
    chapters: remaining,
    activeChapterId: neighbor.id,
  };
}

/** 上移/下移章节排序（delta = -1 上移，1 下移），不改变当前编辑章 */
export function moveChapter(project: CreativeProject, chapterId: string, delta: -1 | 1): CreativeProject {
  const list = ensureList(project);
  const idx = list.findIndex((c) => c.id === chapterId);
  const to = idx + delta;
  if (idx < 0 || to < 0 || to >= list.length) return project;
  const next = [...list];
  const [moved] = next.splice(idx, 1);
  next.splice(to, 0, moved);
  return { ...project, chapters: next };
}

export function chapterWordCount(c: ChapterEntry): number {
  return (c.draftEdited.trim() || c.draftInitial.trim()).length;
}
