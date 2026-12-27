/**
 * SmartFill：把 AI 生成的 Markdown 文本按标题/条目识别为对应工作台区块，
 * 为每个目标分配独立颜色标识，并支持单块/一键全部填入（合并去重或覆盖）。
 */
import type { CreativeProject } from '@/types/creative';
import { getWorldDimensions, resolveWorldDimKey, type WorldMode } from './worldDimensions';

export type FillMode = 'merge' | 'replace';

export interface SmartBlock {
  id: string;
  heading: string;      // 原文标题或首行标签
  targetKey: string;    // 'world:origin' | 'field:ironRules' 等；空串表示未匹配到目标
  targetLabel: string;  // 工作台目标名称（如「核心动力与稀缺资源」）
  shortLabel: string;   // 按钮短标签
  color: string;        // 专属标识色（hex）
  content: string;      // 提取出的干净内容
  listMode: boolean;    // 是否为每行一条的规则类列表（合并时按行去重）
  existingValue: string;
}

interface FieldTargetDef {
  key: string;         // project 字段名
  label: string;
  shortLabel: string;
  color: string;
  listMode: boolean;
  aliases: string[];
}

const FIELD_TARGETS: FieldTargetDef[] = [
  { key: 'worldOverview', label: '世界总纲', shortLabel: '世界总纲', color: '#38bdf8', listMode: false, aliases: ['世界总纲', '一句话底色', '世界一句话底色', '世界底色', '世界底色与核心质感', '世界一句话底色与核心质感', '核心质感'] },
  { key: 'worldTaboos', label: '世界铁律与禁忌', shortLabel: '世界铁律', color: '#fb7185', listMode: true, aliases: ['世界铁律与禁忌', '建议世界铁律', '世界铁律', '现实规则与人物行为禁忌', '世界禁忌', '世界铁律（5 条硬约束）', '世界铁律硬约束'] },
  { key: 'worldGlossary', label: '专有名词与术语表', shortLabel: '名词表', color: '#c084fc', listMode: true, aliases: ['专有名词与术语表', '专有名词与术语表候选', '专有名词', '术语表', '名词表', '场景与制度名词表', '场景与制度专有名词'] },
  { key: 'ironRules', label: '大纲铁律', shortLabel: '大纲铁律', color: '#f59e0b', listMode: true, aliases: ['大纲铁律', '大纲铁律候选', '故事铁律', '核心铁律', '铁律建议'] },
  { key: 'spoilerLines', label: '边界线（boardline）', shortLabel: '边界线', color: '#2dd4bf', listMode: true, aliases: ['边界线', '建议边界线', '信息边界线', 'boardline', '解锁边界', '边界线清单'] },
  { key: 'personaFlaw', label: '人设缺陷与口癖', shortLabel: '人设缺陷', color: '#f472b6', listMode: false, aliases: ['人设缺陷与口癖', '人设缺陷', '主角心结', '核心缺陷', '主角致命缺陷', '主角欲望与致命缺陷'] },
  { key: 'povCharacter', label: '视角角色', shortLabel: '视角角色', color: '#34d399', listMode: false, aliases: ['视角角色', 'pov', '叙事视角'] },
  { key: 'seedIdea', label: '开题点子种子', shortLabel: '点子种子', color: '#22d3ee', listMode: false, aliases: ['点子种子', '开题点子种子', '故事点子'] },
  { key: 'premiseSummary', label: '全书立项骨架（定稿）', shortLabel: '立项骨架', color: '#eab308', listMode: false, aliases: ['全书立项骨架', '立项骨架', '开题骨架', '全书立项定稿骨架', '开题定稿骨架'] },
  { key: 'volumeOutline', label: '本卷走法（定稿）', shortLabel: '本卷走法', color: '#a3e635', listMode: false, aliases: ['本卷走法', '本卷已拍板走法', '分卷骨架', '建议分卷骨架', '本卷细纲'] },
  { key: 'chapterTask', label: '本章任务', shortLabel: '本章任务', color: '#4ade80', listMode: false, aliases: ['本章任务', '本章目标'] },
];

const WORLD_COLORS: Record<string, string> = {
  origin: '#2dd4bf',   // 力量本源 / 核心动力
  power: '#a78bfa',    // 权力制度 / 权力结构
  geography: '#60a5fa',// 地理资源 / 空间地图
  daily: '#fbbf24',    // 日常民俗 / 日常文化
  crack: '#fb7185',    // 冲突裂缝 / 矛盾压力 —— 与 worldTaboos 区分：world 用 #fb923c? 给 crack 专属 #f87171
  faith: '#818cf8',    // 信仰代价 / 价值禁忌
  coreWorld: '#f59e0b',// 核心张力
};
WORLD_COLORS.crack = '#f87171';
WORLD_COLORS.coreWorld = '#e879f9';

/** 把标题清洗后匹配目标（返回 targetKey 与 listMode、颜色等） */
function matchHeadingToTarget(rawHeading: string, mode: WorldMode): { targetKey: string; listMode: boolean } | null {
  // 同时匹配完整标题与去掉括号注释后的主体名
  const normalized = rawHeading.replace(/^[\s#*]+|[\s*]+$/g, '').replace(/^\d+[.、\s]+/, '').trim();
  const stripParen = (s: string) => s.replace(/[（(][^）)]*[）)]/g, '').trim();
  const candidates = [normalized, stripParen(normalized)].map((s) => s.toLowerCase()).filter(Boolean);
  const headPart = (normalized.split(/[：:]/)[0] || '').trim().toLowerCase();
  candidates.push(headPart);

  // 1. 世界七维（按当前模式优先，再兼容另一模式名）
  const dims = getWorldDimensions(mode);
  for (const d of dims) {
    for (const c of candidates) {
      if (c === d.label.toLowerCase() || c === d.shortLabel.toLowerCase()) {
        return { targetKey: `world:${d.id}`, listMode: false };
      }
    }
  }
  const dimId = resolveWorldDimKey(normalized) || (headPart ? resolveWorldDimKey(headPart) : null);
  if (dimId) return { targetKey: `world:${dimId}`, listMode: false };

  // 2. 普通字段目标（按定义顺序：worldOverview / worldTaboos 等在 ironRules 之前，避免「世界铁律」误配「铁律」）
  for (const ft of FIELD_TARGETS) {
    for (const c of candidates) {
      if (!c) continue;
      if (ft.aliases.some((a) => a.toLowerCase() === c)) {
        return { targetKey: `field:${ft.key}`, listMode: ft.listMode };
      }
    }
  }
  // 模糊包含（仅标题较短且明确包含完整别名时）
  for (const ft of FIELD_TARGETS) {
    if (normalized.length <= 22 && ft.aliases.some((a) => a.length >= 3 && normalized.toLowerCase().includes(a.toLowerCase()))) {
      return { targetKey: `field:${ft.key}`, listMode: ft.listMode };
    }
  }
  // 七维模糊包含（如「七维设定：力量本源」）
  for (const d of dims) {
    if (normalized.length <= 20 && (normalized.includes(d.shortLabel) || normalized.includes(d.label))) {
      return { targetKey: `world:${d.id}`, listMode: false };
    }
  }
  return null;
}

function getMetaForTarget(targetKey: string, mode: WorldMode): { label: string; shortLabel: string; color: string } {
  if (targetKey.startsWith('world:')) {
    const id = targetKey.slice(6);
    const d = getWorldDimensions(mode).find((x) => x.id === id);
    const fallback = getWorldDimensions('fantasy').find((x) => x.id === id);
    const use = d || fallback!;
    return { label: use.label, shortLabel: use.shortLabel, color: WORLD_COLORS[id] || '#8fd3c8' };
  }
  const key = targetKey.slice(6);
  const ft = FIELD_TARGETS.find((f) => f.key === key)!;
  return { label: ft.label, shortLabel: ft.shortLabel, color: ft.color };
}

/** 规则列表类文本提取干净的每行规则（去列表符号、粗体，保留正文） */
export function cleanRuleLines(text: string): string[] {
  return text.split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .filter((l) => !/^([-*•]|\d+[.、)])\s*$/.test(l))
    .map((l) => l.replace(/^[-*•]\s+/, '').replace(/^\d+[.、)]\s*/, '').replace(/\*\*/g, '').replace(/^[-—]{3,}$/, '').trim())
    .filter((l) => l.length >= 3 && !l.startsWith('#'))
    .filter((l) => !/^(建议|以下|下面|注：)/.test(l) || l.includes('：'));
}

export function mergeUniqueLines(existing: string, incoming: string[]): string {
  const oldLines = existing.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const set = new Set(oldLines.map((l) => l.replace(/\*\*/g, '').trim()));
  const added: string[] = [];
  for (const line of incoming) {
    const k = line.replace(/\*\*/g, '').trim();
    if (!set.has(k)) { set.add(k); added.push(line); }
  }
  return [...oldLines, ...added].join('\n');
}

function readExistingValue(project: CreativeProject, targetKey: string): string {
  if (targetKey.startsWith('world:')) return (project.worldNotes || {})[targetKey.slice(6)] || '';
  const key = targetKey.slice(6) as keyof CreativeProject;
  const v = project[key];
  return typeof v === 'string' ? v : '';
}

export function detectSmartBlocks(text: string, project: CreativeProject): SmartBlock[] {
  if (!text || !text.trim()) return [];
  const mode: WorldMode = project.worldMode === 'realistic' ? 'realistic' : 'fantasy';
  const lines = text.split(/\r?\n/);
  const rawBlocks: { heading: string; bodyLines: string[] }[] = [];
  let cur: { heading: string; bodyLines: string[] } | null = null;

  for (const line of lines) {
    const hm = line.match(/^(#{1,4})\s+(.+)$/);
    if (hm) {
      if (cur) rawBlocks.push(cur);
      cur = { heading: hm[2].trim(), bodyLines: [] };
    } else if (cur) {
      cur.bodyLines.push(line);
    } else if (line.trim()) {
      // 首个标题前的引言文本：若能识别目标则作为独立块，否则忽略引言
      const before = { heading: line.trim().replace(/^[-*]\s*/, ''), bodyLines: [] as string[] };
      if (matchHeadingToTarget(before.heading, mode)) cur = before;
    }
  }
  if (cur) rawBlocks.push(cur);

  const out: SmartBlock[] = [];
  let idx = 0;
  for (const b of rawBlocks) {
    // 去掉正文末尾分割线
    while (b.bodyLines.length && /^\s*(-{3,}|\*{3,})\s*$/.test(b.bodyLines[b.bodyLines.length - 1])) b.bodyLines.pop();
    const rawBody = b.bodyLines.join('\n').trim();
    const m = matchHeadingToTarget(b.heading, mode);
    if (!m || !rawBody) continue;
    // 防止父级标题把子标题文本误抓（bodyLines 只含直属正文，### 已拆新块，天然安全）
    const meta = getMetaForTarget(m.targetKey, mode);
    let content = rawBody;
    if (m.listMode) {
      const lines2 = cleanRuleLines(rawBody);
      // 如果清洗后为空但原文非空，保留原文本
      if (lines2.length) content = lines2.join('\n');
      // 若列表区块内只有一行描述性短句而非规则，也允许作为单条规则
    }
    if (!content.trim()) continue;
    idx++;
    out.push({
      id: `sb-${idx}-${m.targetKey.replace(':', '-')}`,
      heading: b.heading,
      targetKey: m.targetKey,
      targetLabel: meta.label,
      shortLabel: meta.shortLabel,
      color: meta.color,
      content: content.trim(),
      listMode: m.listMode,
      existingValue: readExistingValue(project, m.targetKey),
    });
  }
  return out;
}

/** 把一组 SmartBlock 应用到项目 patch（mode: merge 合并不重复 / replace 覆盖原位置） */
export function applySmartBlocksToPatch(
  project: CreativeProject,
  blocks: SmartBlock[],
  mode: FillMode = 'merge',
): { patch: Partial<CreativeProject>; appliedLabels: string[]; skippedCount: number } {
  const worldNotes = { ...(project.worldNotes || {}) };
  const fieldUpdates: Record<string, string> = {};
  const appliedLabels: string[] = [];
  let skippedCount = 0;

  const isWorld = (k: string) => k.startsWith('world:');
  const readTargetCurrent = (k: string) => isWorld(k) ? (worldNotes[k.slice(6)] || '') : (fieldUpdates[k.slice(6)] ?? readExistingValue(project, k));

  for (const b of blocks) {
    if (!b.targetKey || !b.content.trim()) { skippedCount++; continue; }
    const cur = readTargetCurrent(b.targetKey);
    let nextVal = '';
    if (mode === 'replace') {
      nextVal = b.content.trim();
    } else if (b.listMode) {
      nextVal = mergeUniqueLines(cur, cleanRuleLines(b.content));
    } else {
      nextVal = cur.trim() ? `${cur.trim()}\n${b.content.trim()}` : b.content.trim();
    }
    if (!nextVal.trim()) { skippedCount++; continue; }
    if (isWorld(b.targetKey)) worldNotes[b.targetKey.slice(6)] = nextVal;
    else fieldUpdates[b.targetKey.slice(6)] = nextVal;
    if (!appliedLabels.includes(b.targetLabel)) appliedLabels.push(b.targetLabel);
  }

  const patch: Partial<CreativeProject> = { ...(fieldUpdates as Partial<CreativeProject>), worldNotes };
  return { patch, appliedLabels, skippedCount };
}

/** 判断某个块的内容当前是否已包含在目标字段里（用于显示「已填入」状态） */
export function isBlockAlreadyInTarget(block: SmartBlock, project: CreativeProject): boolean {
  const cur = readExistingValue(project, block.targetKey);
  if (!cur.trim() || !block.targetKey) return false;
  if (block.listMode) {
    const lines = cleanRuleLines(block.content);
    return lines.length > 0 && lines.every((l) => cur.includes(l.slice(0, Math.min(18, l.length))));
  }
  return cur.includes(block.content.trim().slice(0, Math.min(24, block.content.trim().length)));
}
