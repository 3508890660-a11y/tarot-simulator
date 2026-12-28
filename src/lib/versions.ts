import type { CreativeProject } from '@/types/creative';
import { mergeCreativeProject } from './creativeStorage';
import { diffLines, diffStats, type DiffLine } from './diff';
import { makeId } from './random';

export const SNAPSHOT_SECTIONS = [
  'premiseSummary', 'premiseNotes', 'seedIdea', 'avoidTropes', 'genreTags', 'characters',
  'volumeUnit', 'volumeGoal', 'volumeOutline',
  'ironRules', 'spoilerLines', 'bannedWords', 'infoLocks', 'rules', 'clueTracks',
  'worldOverview', 'worldMode', 'worldNotes', 'worldTaboos', 'worldGlossary',
  'povCharacter', 'personaFlaw', 'chapterNum', 'chapterTask', 'prevChapterEnd', 'chapters', 'activeChapterId',
  'knownInfo', 'unknownInfo', 'referenceNotes',
  'draftInitial', 'draftEdited', 'draftNotes', 'draftAiReport', 'lastAiOutput',
] as const satisfies readonly (keyof CreativeProject)[];

export type SnapshotSectionKey = (typeof SNAPSHOT_SECTIONS)[number];

export const SECTION_LABELS: Record<SnapshotSectionKey, string> = {
  premiseSummary: '开题定稿骨架',
  premiseNotes: '开题准备笔记',
  seedIdea: '点子种子',
  avoidTropes: '避坑套路',
  genreTags: '题材标签',
  characters: '角色档案卡',
  volumeUnit: '当前卷名',
  volumeGoal: '本卷目标',
  volumeOutline: '分卷定稿走法',
  ironRules: '大纲铁律',
  spoilerLines: '边界线 boardline',
  bannedWords: '禁用词',
  infoLocks: '信息锁',
  rules: '风格规则库',
  clueTracks: '伏笔账本',
  worldOverview: '世界观总纲',
  worldMode: '世界观模式',
  worldNotes: '世界观七维笔记',
  worldTaboos: '世界铁律禁忌',
  worldGlossary: '专有名词表',
  povCharacter: '视角人物',
  personaFlaw: '人物心结缺陷',
  chapterNum: '章节号',
  chapterTask: '本章任务',
  chapters: '章节列表（各章草稿/任务/状态）',
  activeChapterId: '当前编辑章节指针',
  prevChapterEnd: '上章结尾',
  knownInfo: '读者已知信息',
  unknownInfo: '读者未知信息',
  referenceNotes: '参考作品资料',
  draftInitial: 'AI 初稿',
  draftEdited: '修改稿',
  draftNotes: '段落批注',
  draftAiReport: '对账报告',
  lastAiOutput: '最近 AI 输出',
};

export type SnapshotReason = 'manual' | 'ai-write' | 'restore' | 'import';

export const SNAPSHOT_REASON_LABELS: Record<SnapshotReason, string> = {
  manual: '手动保存',
  'ai-write': 'AI 修改前自动',
  restore: '恢复前自动备份',
  import: '导入前自动备份',
};

export interface BookVersionSnapshot {
  id: string;
  bookId: string;
  createdAt: string;
  label: string;
  reason: SnapshotReason;
  pinned?: boolean;
  patch: Partial<CreativeProject>;
  charCount: number;
}

export function extractSnapshotPayload(project: CreativeProject): Partial<CreativeProject> {
  const out: Record<string, unknown> = {};
  for (const k of SNAPSHOT_SECTIONS) {
    if (project[k] !== undefined) out[k] = JSON.parse(JSON.stringify(project[k]));
  }
  return out as Partial<CreativeProject>;
}

export function computePatchCharCount(patch: Partial<CreativeProject>): number {
  let total = 0;
  for (const k of SNAPSHOT_SECTIONS) {
    const v = patch[k];
    if (typeof v === 'string') total += v.length;
    else if (v !== undefined) total += JSON.stringify(v).length;
  }
  return total;
}

/** 比较两个快照内容（只限快照区块），返回有差异的区块 key 列表 */
export function diffSnapshotKeys(a: Partial<CreativeProject>, b: Partial<CreativeProject>): SnapshotSectionKey[] {
  const keys: SnapshotSectionKey[] = [];
  for (const k of SNAPSHOT_SECTIONS) {
    if (JSON.stringify(a[k] ?? null) !== JSON.stringify(b[k] ?? null)) keys.push(k);
  }
  return keys;
}

export function defaultSnapshotLabel(project: CreativeProject, reason: SnapshotReason): string {
  const title = project.bookTitle.trim() || '未命名作品';
  const stage = project.creativeStage === 'premise' ? '开题阶段' : project.creativeStage === 'volume' ? '分卷阶段' : '分章阶段';
  if (reason === 'manual') return `手动快照 · ${title} · ${stage}`;
  return `${title}（${stage}）`;
}

export function createVersionSnapshot(
  bookId: string,
  project: CreativeProject,
  label: string,
  reason: SnapshotReason,
  id: string = makeId(),
  now: string = new Date().toISOString(),
): BookVersionSnapshot {
  const patch = extractSnapshotPayload(project);
  return {
    id,
    bookId,
    createdAt: now,
    label: label.trim().slice(0, 120) || defaultSnapshotLabel(project, reason),
    reason,
    patch,
    charCount: computePatchCharCount(patch),
  };
}

/** 把快照中的内容区块还原到当前项目上（保留当前对话记录、抽牌档案、桌上最后一局等非快照字段） */
export function applySnapshotToProject(current: CreativeProject, snapshot: BookVersionSnapshot): CreativeProject {
  const payload = extractSnapshotPayload({ ...current, ...snapshot.patch } as CreativeProject);
  return mergeCreativeProject({ ...current, ...payload });
}

/**
 * 新快照置顶插入：
 * - 与最新一条快照内容完全一致时跳过，避免空快照刷屏；
 * - 超过 maxPerBook 时只裁剪「未置顶」的旧快照，置顶快照永久保留。
 */
export function addVersionSnapshot(list: BookVersionSnapshot[], entry: BookVersionSnapshot, maxPerBook = 100): BookVersionSnapshot[] {
  const cleanList = Array.isArray(list) ? list : [];
  if (cleanList.length > 0 && diffSnapshotKeys(cleanList[0].patch, entry.patch).length === 0) {
    return cleanList;
  }
  const next = [entry, ...cleanList];
  const pinnedCount = next.filter((s) => s.pinned).length;
  const keepUnpinned = Math.max(0, maxPerBook - pinnedCount);
  const unpinnedIds = new Set(next.filter((s) => !s.pinned).slice(0, keepUnpinned).map((s) => s.id));
  return next.filter((s) => (s.pinned ? true : unpinnedIds.has(s.id)));
}

export interface SnapshotSectionDiff {
  key: SnapshotSectionKey;
  label: string;
  lines: DiffLine[];
  add: number;
  del: number;
  currentText: string;
  snapshotText: string;
}

function stringifyForDiff(v: unknown): string {
  if (typeof v === 'string') return v;
  if (v === undefined || v === null) return '';
  return JSON.stringify(v, null, 2);
}

/** 对比「当前工作台」与「快照」的差异：del 为当前内容，add 为恢复后快照内容 */
export function buildSnapshotDiffs(currentProject: CreativeProject, snapshot: BookVersionSnapshot): SnapshotSectionDiff[] {
  const out: SnapshotSectionDiff[] = [];
  for (const k of SNAPSHOT_SECTIONS) {
    const curVal = currentProject[k];
    const snapVal = snapshot.patch[k];
    if (JSON.stringify(curVal ?? null) === JSON.stringify(snapVal ?? null)) continue;
    const currentText = stringifyForDiff(curVal);
    const snapshotText = stringifyForDiff(snapVal);
    const lines = diffLines(currentText, snapshotText);
    const st = diffStats(lines);
    out.push({ key: k, label: SECTION_LABELS[k], lines, add: st.add, del: st.del, currentText, snapshotText });
  }
  return out;
}

export function parseVersionSnapshot(raw: unknown): BookVersionSnapshot | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.id !== 'string' || !o.id || !o.patch || typeof o.patch !== 'object' || Array.isArray(o.patch)) return null;
  const patch: Partial<CreativeProject> = {};
  for (const k of SNAPSHOT_SECTIONS) {
    if (k in (o.patch as Record<string, unknown>)) {
      (patch as Record<string, unknown>)[k] = JSON.parse(JSON.stringify((o.patch as Record<string, unknown>)[k]));
    }
  }
  const reasons: SnapshotReason[] = ['manual', 'ai-write', 'restore', 'import'];
  return {
    id: o.id,
    bookId: typeof o.bookId === 'string' ? o.bookId : '',
    createdAt: typeof o.createdAt === 'string' ? o.createdAt : new Date().toISOString(),
    label: typeof o.label === 'string' && o.label.trim() ? o.label.slice(0, 120) : '历史快照',
    reason: reasons.includes(o.reason as SnapshotReason) ? (o.reason as SnapshotReason) : 'manual',
    ...(o.pinned === true ? { pinned: true } : {}),
    patch,
    charCount: typeof o.charCount === 'number' && Number.isFinite(o.charCount) ? o.charCount : computePatchCharCount(patch),
  };
}

export function sanitizeVersionMap(raw: unknown): Record<string, BookVersionSnapshot[]> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, BookVersionSnapshot[]> = {};
  for (const [bookId, arr] of Object.entries(raw as Record<string, unknown>)) {
    if (!Array.isArray(arr)) continue;
    const list = arr.map(parseVersionSnapshot).filter((s): s is BookVersionSnapshot => s !== null).map((s) => ({ ...s, bookId: s.bookId || bookId }));
    if (list.length) out[bookId] = list;
  }
  return out;
}
