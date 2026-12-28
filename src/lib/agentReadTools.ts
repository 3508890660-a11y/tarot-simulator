/**
 * AI 对话侧边栏 · 全模块按需读取工具（纯函数、只读，绝不修改项目数据）
 * - 目标：让 AI 能读到应用里所有功能的数据（多书书架任意一本书的全部创作字段、实时牌桌、占卜历史记录、78 张牌库、25 种牌阵库），
 *   但通过「目录索引 + 定点工具读取」按需拉取，不一次性把全部内容塞进上下文；
 * - 安全约定：绝不读取或返回任何 API Key / Token；牌桌未翻开牌默认不泄露牌名（除非显式 includeUnrevealed: true）。
 */
import type { CreativeProject, ClueTrack } from '@/types/creative';
import { CHAPTER_STATUS_META } from './chapters';
import type { LiveTableSnapshot, ReadingRecord } from '@/types/tarot';
import { ALL_CARDS, CARD_BY_ID } from '@/data/cards';
import { TOPICS, getSpread, getAllSpreads } from '@/data/spreads';
import { getWorldDimensions } from './worldDimensions';
import { getArchetype } from '@/data/archetypes';
import type { ToolCallSpec, ToolRunLog } from './agentTools';

export interface ReadShelfBookInfo {
  id: string;
  title: string;
  project: CreativeProject;
  updatedAt?: string;
  active?: boolean;
}

export interface ReadToolContext {
  shelfBooks?: ReadShelfBookInfo[];
  records?: ReadingRecord[];
  table?: LiveTableSnapshot | null;
}

const MAX_BUDGET = 45000;
const DEFAULT_BUDGET = 16000;

const clampInt = (v: unknown, def: number, min: number, max: number): number => {
  const n = Number(v);
  if (!Number.isFinite(n)) return def;
  return Math.min(max, Math.max(min, Math.floor(n)));
};

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : v == null ? '' : String(v));

const makeLog = (name: string, ok: boolean, summary: string, result: string): ToolRunLog => ({
  name, ok, summary, result, kind: 'read',
});

export const READ_TOOL_NAMES = [
  'get_workspace_index',
  'read_project_sections',
  'read_table_state',
  'read_history_records',
  'read_card_library',
  'read_spread_library',
] as const;

export function isReadToolName(name: string): boolean {
  return (READ_TOOL_NAMES as readonly string[]).includes(name);
}

const STAGE_LABEL: Record<string, string> = { premise: '① 开题立项', volume: '② 分卷规划', chapter: '③ 分章创作' };

interface SectionSpec {
  id: string;
  label: string;
  aliases: string[];
  render: (p: CreativeProject, args: Record<string, unknown>) => string;
  sizeHint: (p: CreativeProject) => string; // 用于目录索引显示规模
  nonempty: (p: CreativeProject) => boolean;
}

const textSize = (s: string) => (s.trim() ? `${s.trim().length}字` : '空');

const NONEMPTY_STR = (k: keyof CreativeProject) => (p: CreativeProject) => typeof p[k] === 'string' && (p[k] as string).trim().length > 0;

function renderWorldBlock(p: CreativeProject): string {
  const dims = getWorldDimensions(p.worldMode);
  const lines: string[] = [
    `世界观模式：${p.worldMode === 'realistic' ? '现实 / 类现实' : '架空 / 幻想'}`,
    `世界总纲：${p.worldOverview.trim() || '（未填写）'}`,
    '七维笔记：',
    ...dims.map((d) => `- ${d.label}（${d.id}）：${(p.worldNotes[d.id] || '').trim() || '（未填写）'}`),
    `世界铁律与禁忌：\n${p.worldTaboos.trim() || '（未填写）'}`,
    `专有名词与术语表：\n${p.worldGlossary.trim() || '（未填写）'}`,
  ];
  return lines.join('\n');
}

function formatClues(list: ClueTrack[]): string {
  if (!list.length) return '（伏笔账本为空）';
  return list.map((c) => `- [${c.code}]（${c.status}）${c.summary}｜埋设：${c.plantedAt || '未定'}｜真实含义：${c.trueMeaning || '未定'}｜计划回收：${c.plannedPayoff || '未定'}`).join('\n');
}

function formatCardsInline(spreadId: string, cards: { positionId: string; cardId: number; reversed: boolean; revealed?: boolean }[], revealAll = true): string {
  const sp = getSpread(spreadId as never);
  return cards.map((d) => {
    const posName = (sp.positions.find((p) => p.id === d.positionId)?.name || d.positionId).replace(/^\d+\s*/, '');
    const card = CARD_BY_ID.get(d.cardId);
    const revealed = d.revealed !== false || revealAll;
    if (!revealed) return `${posName}位＝[牌背未翻开]`;
    return `${posName}位＝${card ? card.name : `#${d.cardId}`}(${d.reversed ? '逆' : '正'})`;
  }).join('、');
}

export const SECTION_SPECS: SectionSpec[] = [
  {
    id: 'basic', label: '基本档案与开题种子',
    aliases: ['basic', '基础', '基本设定', '概况', '作品信息', '种子', '点子', '点子种子', '题材标签', 'bookTitle', 'seedIdea', 'genreTags'],
    nonempty: (p) => Boolean(p.bookTitle.trim() || p.seedIdea.trim() || p.genreTags.length),
    sizeHint: (p) => textSize([p.bookTitle, p.seedIdea, p.genreTags.join(',')].join('')),
    render: (p) => [
      `书名：${p.bookTitle || '（未命名）'}`,
      `当前创作阶段：${STAGE_LABEL[p.creativeStage] || p.creativeStage}`,
      `题材标签：${p.genreTags.join('、') || '（未勾选）'}`,
      `想避开的套路：${p.avoidTropes.trim() || '（未填）'}`,
      `点子种子：${p.seedIdea.trim() || '（未填）'}`,
      `开题聚焦方式：${p.premiseFocus}｜本轮补充要求：${p.premiseExtraPrompt.trim() || '（无）'}`,
      `当前卷次：${p.volumeUnit}｜当前章号：${p.chapterNum}`,
    ].join('\n'),
  },
  {
    id: 'premiseSummary', label: '全书立项骨架（定稿）',
    aliases: ['premiseSummary', '立项骨架', '开题定稿', '全书骨架', '开题骨架', '定稿骨架'],
    nonempty: NONEMPTY_STR('premiseSummary'), sizeHint: (p) => textSize(p.premiseSummary),
    render: (p) => p.premiseSummary.trim() || '（尚未拍板立项定稿）',
  },
  {
    id: 'premiseNotes', label: '开题前期准备笔记',
    aliases: ['premiseNotes', '准备笔记', '开题笔记', '创作笔记', '前期笔记'],
    nonempty: NONEMPTY_STR('premiseNotes'), sizeHint: (p) => textSize(p.premiseNotes),
    render: (p) => p.premiseNotes.trim() || '（准备笔记为空）',
  },
  {
    id: 'premiseAll', label: '开题资料整包',
    aliases: ['premise', '开题', '开题整包', '开题全部'],
    nonempty: (p) => Boolean(p.premiseSummary.trim() || p.premiseNotes.trim() || p.seedIdea.trim()),
    sizeHint: (p) => textSize(p.premiseSummary + p.premiseNotes + p.seedIdea),
    render: (p) => [
      SECTION_SPECS[0].render(p, {}), '', '## 全书立项骨架（定稿）', p.premiseSummary.trim() || '（未拍板）', '', '## 开题前期准备笔记', p.premiseNotes.trim() || '（空）',
    ].join('\n'),
  },
  {
    id: 'volume', label: '本卷目标任务与走法',
    aliases: ['volume', '分卷', '本卷', '分卷规划', '本卷走法与目标'],
    nonempty: (p) => Boolean(p.volumeGoal.trim() || p.volumeOutline.trim()),
    sizeHint: (p) => textSize(p.volumeGoal + p.volumeOutline),
    render: (p) => [`当前卷次：${p.volumeUnit}`, `本卷目标任务：\n${p.volumeGoal.trim() || '（未填）'}`, `本卷已拍板走法：\n${p.volumeOutline.trim() || '（未拍板）'}`].join('\n\n'),
  },
  {
    id: 'character', label: '视角角色与人设缺陷',
    aliases: ['character', '人设', '主角人设', '人物设定', '视角角色', 'pov', '人设缺陷'],
    nonempty: (p) => Boolean(p.povCharacter.trim() || p.personaFlaw.trim()),
    sizeHint: (p) => textSize(p.povCharacter + p.personaFlaw),
    render: (p) => `视角角色：${p.povCharacter.trim() || '（未填）'}\n人设缺陷与口癖：${p.personaFlaw.trim() || '（未填）'}`,
  },
  {
    id: 'ironRules', label: '大纲铁律',
    aliases: ['ironRules', '铁律', '大纲规则'],
    nonempty: NONEMPTY_STR('ironRules'), sizeHint: (p) => textSize(p.ironRules),
    render: (p) => p.ironRules.trim() || '（未设置大纲铁律）',
  },
  {
    id: 'spoilerLines', label: '边界线（boardline）',
    aliases: ['spoilerLines', '边界线', 'boardline', '信息边界'],
    nonempty: NONEMPTY_STR('spoilerLines'), sizeHint: (p) => textSize(p.spoilerLines),
    render: (p) => p.spoilerLines.trim() || '（未设置边界线）',
  },
  {
    id: 'infoLocks', label: '知情锁列表',
    aliases: ['infoLocks', '知情锁', '锁', '信息锁'],
    nonempty: (p) => p.infoLocks.length > 0, sizeHint: (p) => `${p.infoLocks.length}条`,
    render: (p) => p.infoLocks.length
      ? p.infoLocks.map((l, i) => `${i + 1}. 【${l.kind}】${l.content}（计划解锁位置：${l.unlockAt || '未定'}）`).join('\n')
      : '（知情锁列表为空）',
  },
  {
    id: 'world', label: '世界观设定全集',
    aliases: ['world', '世界观', '世界设定', '世界', '设定集'],
    nonempty: (p) => Boolean(p.worldOverview.trim() || p.worldTaboos.trim() || Object.values(p.worldNotes || {}).some((v) => (v || '').trim())),
    sizeHint: (p) => textSize(p.worldOverview + p.worldTaboos + p.worldGlossary + Object.values(p.worldNotes || {}).join('')),
    render: (p) => renderWorldBlock(p),
  },
  {
    id: 'worldNotes', label: '世界七维笔记',
    aliases: ['worldNotes', '七维', '七维笔记'],
    nonempty: (p) => Object.values(p.worldNotes || {}).some((v) => (v || '').trim()),
    sizeHint: (p) => textSize(Object.values(p.worldNotes || {}).join('')),
    render: (p) => {
      const dims = getWorldDimensions(p.worldMode);
      return dims.map((d) => `- ${d.label}（${d.id}）：${(p.worldNotes[d.id] || '').trim() || '（未填）'}`).join('\n');
    },
  },
  {
    id: 'referenceNotes', label: '参考作品与对标笔记',
    aliases: ['referenceNotes', '参考笔记', '参考作品', '对标笔记'],
    nonempty: NONEMPTY_STR('referenceNotes'), sizeHint: (p) => textSize(p.referenceNotes),
    render: (p) => p.referenceNotes.trim() || '（参考作品笔记为空）',
  },
  {
    id: 'clues', label: '伏笔追踪账本',
    aliases: ['clues', 'clueTracks', '伏笔', '伏笔账本', '线索账本'],
    nonempty: (p) => p.clueTracks.length > 0, sizeHint: (p) => `${p.clueTracks.length}条`,
    render: (p) => formatClues(p.clueTracks),
  },
  {
    id: 'cluePairs', label: '线索异常-解释配对',
    aliases: ['cluePairs', '线索配对', '异常解释表'],
    nonempty: (p) => (p.cluePairs || []).length > 0, sizeHint: (p) => `${(p.cluePairs || []).length}对`,
    render: (p) => (p.cluePairs || []).length
      ? p.cluePairs.map((c, i) => `${i + 1}. 异常事实：${c.anomaly} → 主角当前解释：${c.interpretation}`).join('\n')
      : '（线索配对表为空）',
  },
  {
    id: 'chapterPlan', label: '本章计划与信息上限',
    aliases: ['chapterPlan', 'chapter', '本章', '本章任务', '分章', '章节计划'],
    nonempty: (p) => Boolean(p.chapterTask.trim() || p.knownInfo.trim()),
    sizeHint: (p) => textSize(p.chapterTask + p.knownInfo + p.unknownInfo),
    render: (p) => [
      `章号：${p.chapterNum}｜本章任务：${p.chapterTask.trim() || '（未填）'}`,
      `字数目标：${p.wordMin}～${p.wordMax} 字｜场景块数：${p.sceneBlocks}`,
      `本章已知信息：${p.knownInfo.trim() || '（未填）'}`,
      `本章未知/不可提前说破信息：${p.unknownInfo.trim() || '（未填）'}`,
      `上一章结尾衔接：${p.prevChapterEnd.trim() || '（未填）'}`,
      `本章禁用词：${p.bannedWords.trim() || '（未设置）'}`,
      `本章绑定心理机制牌位：${p.chapterCardKey || '（未绑定）'}`,
    ].join('\n'),
  },
  {
    id: 'characters', label: '角色档案卡（多角色欲望/心结/口癖/秘密）',
    aliases: ['characters', '角色', '角色卡', '角色档案', '人物', '人物卡', '多角色', '角色设定', '人物档案', '群像角色'],
    nonempty: (p) => (p.characters || []).length > 0,
    sizeHint: (p) => `${(p.characters || []).length}张卡`,
    render: (p) => {
      const list = p.characters || [];
      if (!list.length) return '（还没有角色档案卡）';
      const rows = list.map((c, i) => {
        const fields: string[] = [];
        if (c.desire.trim()) fields.push(`表面欲望：${c.desire.trim()}`);
        if (c.wound.trim()) fields.push(`心结缺失：${c.wound.trim()}`);
        if (c.flaw.trim()) fields.push(`核心缺陷/防御错位：${c.flaw.trim()}`);
        if (c.voice.trim()) fields.push(`口癖腔调：${c.voice.trim()}`);
        if (c.relation.trim()) fields.push(`与主角关系：${c.relation.trim()}`);
        if (c.arc.trim()) fields.push(`当前弧光：${c.arc.trim()}`);
        if (c.appearance.trim()) fields.push(`外形记忆点：${c.appearance.trim()}`);
        if (c.secret.trim()) fields.push(`秘密与底牌（防剧透）：${c.secret.trim()}`);
        return `${i + 1}. ${c.name || '未命名'} [${c.roleType}]${c.name.trim() && c.name.trim() === p.povCharacter.trim() ? ' ★当前视角人物' : ''}\n   ${fields.join('\n   ') || '（字段待填）'}`;
      });
      return [`共 ${list.length} 张角色档案卡（模板 A/B/C 自动注入并带秘密防剧透约束）`, ...rows].join('\n\n');
    },
  },
  {
    id: 'chapters', label: '章节列表（各章进度与任务）',
    aliases: ['chapters', 'chapterList', '章节', '章节列表', '章节表', '各章进度', '分章列表'],
    nonempty: (p) => (p.chapters || []).length > 0,
    sizeHint: (p) => `${(p.chapters || []).length}章`,
    render: (p) => {
      const list = p.chapters || [];
      if (!list.length) return '（章节列表为空）';
      const finalized = list.filter((c) => c.status === 'finalized').length;
      const head = `共 ${list.length} 章｜已定稿 ${finalized} 章｜当前活跃章：第 ${p.chapterNum} 章（当前活跃章正文用 draftInitial / draftEdited 区块读取）`;
      const rows = list.map((c, i) => {
        const active = c.id === p.activeChapterId ? ' ★当前' : '';
        return `${i + 1}. 第${c.num}章${c.title ? `《${c.title}》` : ''}${active} [${CHAPTER_STATUS_META[c.status].label}]｜任务：${c.task || '（未填）'}｜初稿 ${c.draftInitial.length} 字 / 修改稿 ${c.draftEdited.length} 字${c.draftNotes.length ? `｜批注 ${c.draftNotes.length} 条` : ''}`;
      });
      return [head, ...rows].join('\n');
    },
  },
  {
    id: 'styleRules', label: '文风规则库',
    aliases: ['styleRules', 'rules', '文风规则', '风格规则', '文风库'],
    nonempty: (p) => p.rules.length > 0, sizeHint: (p) => `${p.rules.filter((r) => r.enabled).length}/${p.rules.length}条启用`,
    render: (p) => p.rules.length
      ? p.rules.map((r, i) => `${i + 1}. [${r.enabled ? '已启用' : '已停用'} · 权重/累计 ${r.count}] ${r.text}`).join('\n')
      : '（文风规则库为空）',
  },
  {
    id: 'bannedWords', label: '个人禁用词',
    aliases: ['bannedWords', '禁用词'],
    nonempty: NONEMPTY_STR('bannedWords'), sizeHint: (p) => textSize(p.bannedWords),
    render: (p) => p.bannedWords.trim() || '（未设置禁用词）',
  },
  {
    id: 'choices', label: '牌位方向 A/B 拍板记录',
    aliases: ['choices', '拍板记录', '方向拍板'],
    nonempty: (p) => Object.keys(p.choices || {}).length > 0, sizeHint: (p) => `${Object.keys(p.choices || {}).length}项`,
    render: (p) => {
      const entries = Object.entries(p.choices || {});
      if (!entries.length) return '（当前还没有拍板方向 A/B 的牌位）';
      const spName = p.lastDraw?.spreadId ? getSpread(p.lastDraw.spreadId).name : '';
      return entries.map(([posId, k]) => `- 牌位 ${posId}${spName ? `（${spName}）` : ''}：已选方向 ${k}`).join('\n');
    },
  },
  {
    id: 'lastDraw', label: '最近一次创作抽牌',
    aliases: ['lastDraw', '最近抽牌', '上次抽牌'],
    nonempty: (p) => Boolean(p.lastDraw && p.lastDraw.cards.length), sizeHint: (p) => `${p.lastDraw?.cards.length || 0}张牌`,
    render: (p) => {
      if (!p.lastDraw) return '（暂无创作抽牌记录）';
      const sp = getSpread(p.lastDraw.spreadId);
      return `牌阵：${sp.name}｜时间：${new Date(p.lastDraw.updatedAt).toLocaleString('zh-CN')}\n${formatCardsInline(p.lastDraw.spreadId, p.lastDraw.cards.map((c) => ({ ...c, revealed: true })))}`;
    },
  },
  {
    id: 'drawArchive', label: '创作抽牌档案',
    aliases: ['drawArchive', '抽牌档案', '创作牌局档案', '档案'],
    nonempty: (p) => (p.drawArchive || []).length > 0, sizeHint: (p) => `${(p.drawArchive || []).length}局`,
    render: (p, args) => {
      const list = (p.drawArchive || []).slice(0, clampInt(args.archiveLimit ?? args.limit, 10, 1, 30));
      if (!list.length) return '（创作抽牌档案为空）';
      return list.map((a, i) => {
        const sp = getSpread(a.spreadId);
        const extras: string[] = [];
        if (a.note?.trim()) extras.push(`作者拍板备注：${a.note.trim()}`);
        if (a.aiReading?.trim()) extras.push(`当时的AI解牌结论（共${a.aiReading.trim().length}字）：${a.aiReading.trim().replace(/\s+/g, ' ').slice(0, 360)}${a.aiReading.trim().length > 360 ? '…' : ''}`);
        return `${i + 1}. ${new Date(a.createdAt).toLocaleString('zh-CN')} · ${sp.name}（阶段：${STAGE_LABEL[a.stage] || a.stage}${a.label ? ` · ${a.label}` : ''}）：${formatCardsInline(a.spreadId, a.cards.map((c) => ({ ...c, revealed: true })))}${extras.length ? '\n   ' + extras.join('\n   ') : ''}`;
      }).join('\n');
    },
  },
  {
    id: 'lastAiOutput', label: '最近一次工作台直连 AI 输出',
    aliases: ['lastAiOutput', '上次AI输出', '最近生成', '最近输出'],
    nonempty: NONEMPTY_STR('lastAiOutput'), sizeHint: (p) => textSize(p.lastAiOutput),
    render: (p) => p.lastAiOutput.trim() || '（还没有最近一次的直连 AI 输出）',
  },
  {
    id: 'draftInitial', label: '初稿快照（AI 直出初稿）',
    aliases: ['draftInitial', '初稿', '初稿快照'],
    nonempty: NONEMPTY_STR('draftInitial'), sizeHint: (p) => textSize(p.draftInitial),
    render: (p) => p.draftInitial.trim() || '（初稿快照为空）',
  },
  {
    id: 'draftEdited', label: '修改稿（人工修改稿底稿）',
    aliases: ['draftEdited', '修改稿', '右栏稿', '人改稿'],
    nonempty: NONEMPTY_STR('draftEdited'), sizeHint: (p) => textSize(p.draftEdited),
    render: (p) => p.draftEdited.trim() || '（修改稿为空）',
  },
  {
    id: 'draftAiReport', label: '模板 C AI 改稿报告留档',
    aliases: ['draftAiReport', '改稿报告', 'AI改稿报告'],
    nonempty: NONEMPTY_STR('draftAiReport'), sizeHint: (p) => textSize(p.draftAiReport),
    render: (p) => p.draftAiReport.trim() || '（暂无 AI 改稿报告留档）',
  },
  {
    id: 'draftNotes', label: 'C 稿段落批注',
    aliases: ['draftNotes', '批注', '段落批注', 'C稿批注', 'annotations'],
    nonempty: (p) => p.draftNotes.length > 0, sizeHint: (p) => `${p.draftNotes.length}条`,
    render: (p) => p.draftNotes.length
      ? p.draftNotes.map((n, i) => `${i + 1}. [${n.tag} · ${n.resolved ? '已解决' : '未解决'}] ${n.quote ? `原文锚点「${n.quote}」→ ` : '（全文批注）'}批注：${n.comment}`).join('\n')
      : '（当前没有 C 稿段落批注）',
  },
  {
    id: 'draftAll', label: '改稿全流程资料包',
    aliases: ['draft', 'draftAll', '改稿全部', '草稿与批注'],
    nonempty: (p) => Boolean(p.draftInitial.trim() || p.draftEdited.trim() || p.draftNotes.length || p.draftAiReport.trim()),
    sizeHint: (p) => textSize(p.draftInitial + p.draftEdited + p.draftAiReport) + `+批注${p.draftNotes.length}`,
    render: (p) => [
      '## AI 初稿快照', p.draftInitial.trim() || '（空）', '',
      '## 人工修改稿', p.draftEdited.trim() || '（空）', '',
      '## C 稿段落批注', SECTION_SPECS.find((s) => s.id === 'draftNotes')!.render(p, {}), '',
      '## 模板 C AI 改稿报告', p.draftAiReport.trim() || '（无）',
    ].join('\n'),
  },
];

const SPEC_BY_ID = new Map<string, SectionSpec>();
const ALIAS_TO_ID = new Map<string, string>();
for (const s of SECTION_SPECS) {
  SPEC_BY_ID.set(s.id, s);
  ALIAS_TO_ID.set(s.id.toLowerCase(), s.id);
  for (const a of s.aliases) ALIAS_TO_ID.set(a.toLowerCase(), s.id);
}
// 额外字段级别名，便于模型精确点名单个字段
const EXTRA_ALIASES: Record<string, string> = {
  volumeGoal: '__field:volumeGoal', 本卷目标: '__field:volumeGoal', 本卷目标任务: '__field:volumeGoal',
  volumeOutline: '__field:volumeOutline', 本卷走法: '__field:volumeOutline',
  worldOverview: '__field:worldOverview', 世界总纲: '__field:worldOverview', 世界观总纲: '__field:worldOverview',
  worldTaboos: '__field:worldTaboos', 世界铁律: '__field:worldTaboos', 世界铁律与禁忌: '__field:worldTaboos',
  worldGlossary: '__field:worldGlossary', 名词表: '__field:worldGlossary', 术语表: '__field:worldGlossary', 专有名词: '__field:worldGlossary',
  povCharacter: '__field:povCharacter', personaFlaw: '__field:personaFlaw',
  avoidTropes: '__field:avoidTropes', 想避开的套路: '__field:avoidTropes',
  knownInfo: '__field:knownInfo', unknownInfo: '__field:unknownInfo', prevChapterEnd: '__field:prevChapterEnd',
  chapterTask: '__field:chapterTask', chapterNum: '__field:chapterNum',
  seedIdea: '__field:seedIdea',
};
for (const [k, v] of Object.entries(EXTRA_ALIASES)) ALIAS_TO_ID.set(k.toLowerCase(), v);

function resolveSectionKey(raw: string): string | null {
  const k = raw.trim();
  if (!k) return null;
  if (ALIAS_TO_ID.has(k.toLowerCase())) return ALIAS_TO_ID.get(k.toLowerCase())!;
  // 支持直接传任意 CreativeProject 字符串字段 key
  if (k.length < 40) return `__field:${k}`;
  return null;
}

function renderSectionByKey(key: string, p: CreativeProject, args: Record<string, unknown>): { label: string; text: string } {
  if (key.startsWith('__field:')) {
    const fk = key.slice(8) as keyof CreativeProject;
    const v = p[fk];
    if (typeof v === 'string') return { label: `字段 ${String(fk)}`, text: v.trim() || '（空）' };
    if (v !== undefined) return { label: `字段 ${String(fk)}`, text: JSON.stringify(v, null, 2) };
    return { label: String(fk), text: '（该字段不存在或为空）' };
  }
  const spec = SPEC_BY_ID.get(key)!;
  return { label: spec.label, text: spec.render(p, args) };
}

function formatSectionDirectory(project: CreativeProject): string {
  const groups: [string, string[]][] = [
    ['开题与分卷', ['basic', 'premiseSummary', 'premiseNotes', 'volume', 'character', 'referenceNotes']],
    ['规则与边界', ['ironRules', 'spoilerLines', 'infoLocks', 'styleRules', 'bannedWords']],
    ['世界观', ['worldOverview', 'world', 'worldNotes', 'worldTaboos', 'worldGlossary']],
    ['伏笔与线索', ['clues', 'cluePairs']],
    ['本章与改稿', ['chapterPlan', 'choices', 'lastAiOutput', 'draftInitial', 'draftEdited', 'draftAiReport', 'draftNotes', 'draftAll']],
    ['抽牌档案', ['lastDraw', 'drawArchive']],
  ];
  const wFieldKeys = new Set(['worldOverview', 'worldTaboos', 'worldGlossary']);
  return groups.map(([gname, keys]) => {
    const items = keys.map((k) => {
      if (wFieldKeys.has(k)) {
        const v = (project as unknown as Record<string, string>)[k] || '';
        const lbl = k === 'worldOverview' ? '世界总纲' : k === 'worldTaboos' ? '世界铁律' : '名词表';
        return `${k}(${lbl}·${textSize(v)})`;
      }
      const spec = SPEC_BY_ID.get(k)!;
      return `${k}(${spec.label}·${spec.sizeHint(project)})`;
    });
    return `- ${gname}：${items.join(' | ')}`;
  }).join('\n');
}

/** 生成紧凑的全工作台「目录索引」：只带区块 key 与规模、书架书目和实时牌桌/记录一句话概览，不带长正文 */
export function buildWorkspaceIndex(project: CreativeProject, ctx: ReadToolContext = {}): string {
  const stageLabel = STAGE_LABEL[project.creativeStage] || project.creativeStage;
  const lines: string[] = [
    '【全工作台按需读取索引（只有目录与规模，不含长文全文）】',
    `当前活跃作品：《${project.bookTitle || '未命名作品'}》｜阶段：${stageLabel}｜世界模式：${project.worldMode === 'realistic' ? '现实/类现实' : '架空/幻想'}｜卷次：${project.volumeUnit}｜章号：${project.chapterNum}｜章节列表共 ${(project.chapters || []).length} 章｜角色档案卡 ${(project.characters || []).length} 张｜当前聊天线程「${(project.chatThreads || []).find((t) => t.id === project.activeChatThreadId)?.title || '默认对话'}」（共 ${(project.chatThreads || []).length} 个线程）`,
    '当前作品可读区块目录（调用 read_project_sections 时把左侧英文 key 放进 sections 数组即可精准读取；也支持中文别名）：',
    formatSectionDirectory(project),
  ];

  const books = ctx.shelfBooks?.length
    ? ctx.shelfBooks
    : [{ id: 'current', title: project.bookTitle || '未命名作品', project, active: true }];
  lines.push('书架全部作品（可跨书读取，write 工具只改当前活跃书）：');
  for (const b of books.slice(0, 20)) {
    const bp = b.project;
    const isCur = Boolean(b.active) || (!ctx.shelfBooks && true);
    lines.push(`- ${isCur ? '【当前活跃】' : ''}《${b.title || bp.bookTitle || '未命名作品'}》（bookId: ${b.id}）· ${STAGE_LABEL[bp.creativeStage] || bp.creativeStage} · 骨架${textSize(bp.premiseSummary)} / 铁律${bp.ironRules.split(/\r?\n/).filter(Boolean).length}条 / 初稿${textSize(bp.draftInitial)} / 修改稿${textSize(bp.draftEdited)}`);
  }

  const t = ctx.table;
  if (t) {
    const sp = getSpread(t.spreadId);
    const rev = t.drawn.filter((d) => d.revealed).length;
    lines.push(`当前实时牌桌（read_table_state 可读取明细与AI解析）：${t.mode === 'creation' ? '小说创作' : '日常占卜'}模式 · ${sp.name}（共${sp.positions.length}位，已抽${t.drawn.length}张、已翻开${rev}张）${t.question.trim() ? `｜问题：${t.question.trim().slice(0, 50)}` : ''}${t.aiReading.trim() ? '｜已有AI解析(可读取)' : ''}`);
  } else {
    lines.push('当前实时牌桌：快照未连接（可稍后再调 read_table_state 尝试）');
  }

  const recs = ctx.records || [];
  if (recs.length) {
    const latest = recs[0];
    lines.push(`占卜历史记录：共 ${recs.length} 条（read_history_records 可检索），最新一条：${new Date(latest.createdAt).toLocaleDateString('zh-CN')} ${getSpread(latest.spreadId).name}${latest.question ? `「${latest.question.slice(0, 24)}」` : ''}${latest.aiReading ? '（含AI解析）' : ''}`);
  } else {
    lines.push('占卜历史记录：当前 0 条');
  }

  lines.push('提示：塔罗牌库 78 张牌可用 read_card_library 检索，内置牌阵与自定义「我的牌阵」结构可用 read_spread_library 查询。');
  return lines.join('\n');
}

function resolveTargetProject(args: Record<string, unknown>, activeProject: CreativeProject, ctx: ReadToolContext): { project: CreativeProject; label: string; error?: string } {
  const target = str(args.bookId || args.book || args.bookTitle || args.title);
  if (!target) return { project: activeProject, label: `当前活跃作品《${activeProject.bookTitle || '未命名作品'}》` };

  const books = ctx.shelfBooks || [];
  const tLower = target.toLowerCase();
  const found = books.find((b) => b.id.toLowerCase() === tLower)
    || books.find((b) => (b.title || '').toLowerCase() === tLower || (b.project.bookTitle || '').toLowerCase() === tLower)
    || books.find((b) => (b.title || '').includes(target) || (b.project.bookTitle || '').includes(target));

  if (!found) {
    if (target === activeProject.bookTitle || target === '当前' || target.toLowerCase() === 'current' || target.toLowerCase() === 'active') {
      return { project: activeProject, label: `当前活跃作品《${activeProject.bookTitle || '未命名作品'}》` };
    }
    const avail = books.map((b) => `${b.id}（《${b.title || b.project.bookTitle}》）`).join('、') || '仅当前作品';
    return { project: activeProject, label: '', error: `书架里没找到名为/id 为「${target}」的书。可选书籍：${avail}` };
  }
  const isActive = Boolean(found.active) || (activeProject.bookTitle && found.project.bookTitle === activeProject.bookTitle);
  return {
    project: isActive ? activeProject : found.project,
    label: `书架作品《${found.title || found.project.bookTitle || '未命名作品'}》（${isActive ? '当前活跃书' : '非当前打开的书，只读引用'}）`,
  };
}

export interface SectionPageSlice {
  start: number; // 0-based 起始下标（含）
  end: number; // 结束下标（不含，最后返回字符下标为 end - 1）
  total: number;
  slice: string;
  hasMore: boolean;
  nextOffset: number;
}

/** 纯函数分页：从 offset 起最多截取 maxChars 字，并给出下次续读精确 offset（nextOffset） */
export function paginateSectionText(text: string, offset: number, maxChars: number): SectionPageSlice {
  const total = text.length;
  const start = Math.min(total, Math.max(0, Math.floor(Number.isFinite(offset) ? offset : 0)));
  const limit = Math.max(1, Math.floor(maxChars));
  const end = Math.min(total, start + limit);
  const slice = start >= total ? '' : text.slice(start, end);
  const hasMore = end < total;
  return { start, end, total, slice, hasMore, nextOffset: end };
}

export function executeReadTool(call: ToolCallSpec, activeProject: CreativeProject, ctx: ReadToolContext = {}): ToolRunLog {
  const name = call.name;
  const a = (call.args && typeof call.args === 'object' ? call.args : {}) as Record<string, unknown>;

  if (name === 'get_workspace_index') {
    return makeLog(name, true, '读取工作台目录索引', buildWorkspaceIndex(activeProject, ctx));
  }

  if (name === 'read_project_sections') {
    const rawList: unknown[] = Array.isArray(a.sections) ? a.sections
      : Array.isArray(a.keys) ? a.keys
      : Array.isArray(a.fields) ? a.fields
      : [a.section ?? a.key ?? a.sections ?? a.keys ?? a.fields].filter(Boolean);
    const requested = rawList.map((x) => str(x)).filter(Boolean);
    const budget = clampInt(a.maxChars, DEFAULT_BUDGET, 500, MAX_BUDGET);

    const target = resolveTargetProject(a, activeProject, ctx);
    if (target.error) return makeLog(name, false, '未找到目标作品', target.error);
    if (!requested.length) {
      return makeLog(name, true, '查看可读区块目录', `${target.label}\n未指定 sections，以下是该书可读区块 key（把需要的 key 传入 sections 数组重读即可）：\n${formatSectionDirectory(target.project)}`);
    }

    const seen = new Set<string>();
    const keys: string[] = [];
    const unknown: string[] = [];
    for (const r of requested) {
      const rk = resolveSectionKey(r);
      if (!rk) { unknown.push(r); continue; }
      if (rk.startsWith('__field:')) {
        const fk = rk.slice(8);
        if (!Object.prototype.hasOwnProperty.call(target.project, fk)) { unknown.push(r); continue; }
        keys.push(rk);
      } else if (!seen.has(rk)) {
        seen.add(rk);
        keys.push(rk);
      }
    }

    const chunks: string[] = [];
    const renderedLabels: string[] = [];
    const offsetParam = Number.isFinite(Number(a.offset)) ? Math.max(0, Math.floor(Number(a.offset))) : 0;
    let used = 0;
    let budgetStopped = false;
    for (const k of keys) {
      const { label, text } = renderSectionByKey(k, target.project, a);
      const keyName = k.startsWith('__field:') ? k.slice(8) : k;
      const remaining = budget - used;
      if (remaining <= 120) { budgetStopped = true; break; }

      // 预留表头与续读提示空间，确保单块正文切片落在预算内
      const sliceBudget = Math.max(60, remaining - 260);
      const page = paginateSectionText(text, offsetParam, sliceBudget);
      const rangeNote = page.total > 0
        ? (page.total > sliceBudget || offsetParam > 0 ? `［第 ${page.start + 1}–${page.end} 字 / 共 ${page.total} 字］` : `（共 ${page.total} 字）`)
        : '';
      const header = `### ${label}（区块 key: ${keyName}）${rangeNote}`;
      let body = '';
      if (page.start >= page.total && page.total > 0) {
        body = `（offset=${page.start} 已达到或超过本区块总长度 ${page.total} 字，没有更多内容）`;
      } else if (text.length === 0) {
        body = text || '（空）';
      } else {
        body = page.slice;
      }

      let contNote = '';
      if (page.hasMore) {
        contNote = `\n…（本次已返回第 ${page.start + 1}～${page.end} 字，后面还剩 ${page.total - page.end} 字未读。续读请调用 read_project_sections，传 sections: ["${keyName}"]、offset: ${page.nextOffset}；不要从头重读）`;
      } else if (offsetParam > 0 && page.total > 0) {
        contNote = `\n（本区块到此结束，全部 ${page.total} 字已读完）`;
      }

      chunks.push(`${header}\n${body}${contNote}`);
      renderedLabels.push(label);
      used += (header + body + contNote).length;

      // 若本区块还没读完或后面还有区块未装下，标记预算耗尽让循环停止
      if (page.hasMore || (keys.length > 1 && budget - used < 200 && keys.indexOf(k) < keys.length - 1)) {
        if (budget - used < 200) budgetStopped = true;
      }
    }

    const skippedNote = budgetStopped
      ? `\n\n*（已接近本轮 maxChars=${budget} 字符预算，后续未列出的区块未返回；请分次调用 read_project_sections 继续读取）*` : '';
    const unknownNote = unknown.length ? `\n\n未识别的区块/字段名：${unknown.join('、')}（请改用目录中的英文 key，如 premiseNotes / ironRules / draftEdited / clues / drawArchive）` : '';
    const ok = renderedLabels.length > 0 || chunks.length > 0;
    return makeLog(
      name, ok,
      ok ? `读取 ${chunks.length} 个区块` : '无有效区块',
      `${target.label}\n\n${chunks.join('\n\n') || '（未读取到有效内容）'}${skippedNote}${unknownNote}`,
    );
  }

  if (name === 'read_table_state') {
    const t = ctx.table;
    if (!t) return makeLog(name, false, '牌桌快照不可用', '暂时拿不到实时牌桌快照。若用户正在其他标签页（如创作工作台或历史页），牌桌仍保留在后台但可能尚未渲染同步，可让用户切回占卜牌桌后再读，或改读 project 的 lastDraw / drawArchive。');
    const sp = getSpread(t.spreadId);
    const topicName = TOPICS.find((x) => x.id === t.topic)?.name || t.topic;
    const includeMeaning = a.includeMeaning === true;
    const includeAiReading = a.includeAiReading !== false;
    const allowUnrevealed = a.includeUnrevealed === true;
    const phaseLabel = t.phase === 'idle' ? '牌布预览/未开抽' : t.phase === 'shuffling' ? '正在洗牌' : '抽牌进行中';

    const lines: string[] = [
      `牌桌模式：${t.mode === 'creation' ? '小说创作 · 结构约束' : '日常占卜 · 自由解读'}`,
      `当前牌阵：${sp.name}（${sp.subtitle}，共 ${sp.positions.length} 个牌位）｜阶段：${phaseLabel}`,
      `主题：${topicName}${t.question.trim() ? `｜问题：${t.question.trim()}` : '｜问题：（未填写）'}`,
      `${t.mode === 'fortune' && (t.spreadId === 'choice' || t.spreadId === 'triChoice') ? `选项定义：A = ${t.optionA}；B = ${t.optionB}${t.spreadId === 'triChoice' ? `；C = ${t.optionC}` : ''}\n` : ''}牌堆范围：${t.deckPool === 'all' ? '混合 78 张' : t.deckPool === 'major' ? '仅大阿卡纳 22 张' : '仅小阿卡纳 56 张'}｜逆位设置：${t.reversedRandom ? '纯随机 50/50' : `固定概率 ${t.reversedRatio}%`}｜剩余牌堆 ${t.remainingCount} 张`,
      '',
      '## 各牌位当前桌面状态',
    ];
    sp.positions.forEach((pos, idx) => {
      const d = t.drawn.find((c) => c.positionId === pos.id);
      if (!d) { lines.push(`${idx + 1}. ${pos.name}（${pos.hint}）：空位未抽取`); return; }
      if (!d.revealed && !allowUnrevealed) {
        lines.push(`${idx + 1}. ${pos.name}（${pos.hint}）：已抽牌但【牌背朝上未翻开】（默认不偷看未翻开牌面；用户明确要求看牌背下是什么时可传 includeUnrevealed: true）`);
        return;
      }
      const card = CARD_BY_ID.get(d.cardId);
      const orient = d.reversed ? '逆位' : '正位';
      let line = `${idx + 1}. ${pos.name}（${pos.hint}）：${card?.name || d.cardId}（${orient}）`;
      if (card) {
        line += `｜关键词：${(d.reversed ? card.rev.keywords : card.up.keywords).join('、')}`;
        if (includeMeaning) line += `｜牌意要点：${(d.reversed ? card.rev.text : card.up.text).slice(0, 120)}`;
      }
      if (!d.revealed) line += '（注：此牌当前在桌面上仍是牌背未翻开，应作者要求透露）';
      lines.push(line);
    });

    if (includeAiReading) {
      lines.push('', '## 当前牌桌右侧的 AI 解析牌阵文本', t.aiReading.trim() || '（当前牌桌还没有生成 AI 解析）');
    }
    const revCount = t.drawn.filter((d) => d.revealed).length;
    return makeLog(name, true, `读取当前牌桌（已翻 ${revCount}/${t.drawn.length} 张）`, lines.join('\n'));
  }

  if (name === 'read_history_records') {
    const all = ctx.records || [];
    const limit = clampInt(a.limit, 5, 1, 20);
    const kw = str(a.keyword).toLowerCase();
    const sid = str(a.spreadId || a.spread);
    const includeAi = a.includeAiReading !== false;
    const budget = clampInt(a.maxChars, DEFAULT_BUDGET, 500, MAX_BUDGET);

    const matched = all.filter((r) => {
      const sp = getSpread(r.spreadId);
      if (sid && !(r.spreadId === sid || sp.name.includes(sid))) return false;
      if (!kw) return true;
      const hay = `${sp.name} ${r.question} ${r.optionA || ''} ${r.optionB || ''} ${r.optionC || ''} ${r.aiReading || ''} ${r.feedback || ''} ${formatCardsInline(r.spreadId, r.cards.map((c) => ({ ...c, revealed: true })))}`.toLowerCase();
      return hay.includes(kw);
    });

    if (!matched.length) {
      return makeLog(name, true, '历史记录无匹配项', `在全部 ${all.length} 条占卜记录里没有匹配到条件（spread=${sid || '不限'}，keyword=${kw || '不限'}）的记录。可放宽条件重试。`);
    }

    const picked = matched.slice(0, limit);
    const out: string[] = [`共 ${all.length} 条历史占卜记录，本次检索命中 ${matched.length} 条，按时间从新到旧返回前 ${picked.length} 条：`];
    let used = 0;
    let truncated = false;
    for (const r of picked) {
      const sp = getSpread(r.spreadId);
      const topicName = TOPICS.find((x) => x.id === r.topic)?.name || r.topic;
      const parts = [
        `### 记录 ${new Date(r.createdAt).toLocaleString('zh-CN')} · ${sp.name}`,
        `主题：${topicName}${r.question.trim() ? `｜问题：${r.question.trim()}` : ''}${r.optionA || r.optionB ? `\n选项：A = ${r.optionA || '选项 A'}；B = ${r.optionB || '选项 B'}${r.spreadId === 'triChoice' ? `；C = ${r.optionC || '选项 C'}` : ''}` : ''}`,
        `牌面（共 ${r.cards.length} 张，正逆以抽取记录为准）：${formatCardsInline(r.spreadId, r.cards.map((c) => ({ ...c, revealed: true })))}`,
      ];
      if (r.feedback?.trim() || r.feedbackStatus) parts.push(`事后复盘（应验反馈）：${r.feedback?.trim() || '（未填文字，已标记状态）'}${r.feedbackStatus ? `［状态：${r.feedbackStatus}］` : ''}`);
      if (includeAi && r.aiReading?.trim()) parts.push(`AI 深度解析原文：\n${r.aiReading.trim()}`);
      else if (r.aiReading?.trim()) parts.push('（本条存有 AI 深度解析；当前 includeAiReading=false 未附全文，需要时可指定该条附近的关键词再读一次）');
      const block = parts.join('\n');
      if (used + block.length > budget) {
        const rem = budget - used;
        if (rem > 150) out.push(block.slice(0, rem) + '\n…（本条因 maxChars 预算截断）');
        truncated = true;
        break;
      }
      out.push(block);
      used += block.length;
    }
    if (truncated) out.push('*（已达 maxChars 字符预算，其余命中记录未展开；可调小 limit 分批读取）*');
    return makeLog(name, true, `检索占卜记录（返回 ${out.length - 1} 条摘要）`.replace(/摘要/, includeAi ? '条记录' : '条简目'), out.join('\n\n'));
  }

  if (name === 'read_card_library') {
    const suitRaw = str(a.suit || a.arcana);
    const suitMap: Record<string, string> = {
      major: 'major', 大阿卡纳: 'major', 大牌: 'major',
      wands: 'wands', 权杖: 'wands', 权杖牌: 'wands',
      cups: 'cups', 圣杯: 'cups', 圣杯牌: 'cups',
      swords: 'swords', 宝剑: 'swords', 宝剑牌: 'swords',
      pentacles: 'pentacles', 星币: 'pentacles', 钱币: 'pentacles', 星币牌: 'pentacles',
    };
    const arcFilter = suitMap[suitRaw] || suitMap[suitRaw.toLowerCase()] || '';
    const q = str(a.query || a.keyword || a.name).toLowerCase();
    const limit = clampInt(a.limit, 6, 1, 20);
    const full = a.detail === 'full' || a.full === true;

    if (!q && !arcFilter) {
      const majors = ALL_CARDS.filter((c) => c.arcana === 'major').map((c) => c.name).join('、');
      return makeLog(name, true, '牌库检索目录概览', `共 78 张韦特塔罗：22 大阿尔卡纳 + 56 小阿尔卡纳（权杖/圣杯/宝剑/星币各 14 张，含数字牌 Ace~10 与宫廷牌侍从/骑士/王后/国王）。\n22 张大阿尔卡纳名单：${majors}\n\n请传 query（如「月亮」「高塔」「逆位」「限制」等牌名或关键词）或 suit（major / wands / cups / swords / pentacles 或中文花色名）+ limit 来定点读取牌面含义；长正文传 detail: "full"，只要关键词与建议保持默认 brief 即可。`);
    }

    const matched = ALL_CARDS.filter((c) => {
      if (arcFilter && c.arcana !== arcFilter) return false;
      if (!q) return true;
      return c.name.toLowerCase().includes(q) || c.enName.toLowerCase().includes(q)
        || c.up.keywords.some((k) => k.toLowerCase().includes(q)) || c.rev.keywords.some((k) => k.toLowerCase().includes(q))
        || (a.searchText === true && (c.up.text.includes(q) || c.rev.text.includes(q)));
    });

    if (!matched.length) return makeLog(name, true, '未找到匹配牌卡', `没有找到匹配「${a.query || ''} ${a.suit || ''}」的塔罗牌。可换用牌名（如 高塔、圣杯三、The Moon）或关键词再查。`);
    const picked = matched.slice(0, limit);
    const cardsOut = picked.map((c) => {
      const arch = getArchetype(c, false);
      const head = `### ${c.name}（${c.enName}）· ${c.arcanaLabel} · 元素 ${c.element} · 占星对应 ${c.astro || '无'}`;
      if (full) {
        return [head, `正位关键词：${c.up.keywords.join('、')}\n正位牌意：${c.up.text}\n正位建议：${c.up.advice}`, `逆位关键词：${c.rev.keywords.join('、')}\n逆位牌意：${c.rev.text}\n逆位建议：${c.rev.advice}`].join('\n');
      }
      return [head, `正位：关键词 ${c.up.keywords.join('、')}｜建议：${c.up.advice}`, `逆位：关键词 ${c.rev.keywords.join('、')}｜建议：${c.rev.advice}`, `创作原型提示：顺原型=${arch.action}｜防御错位=${arch.defensive}｜直译误区=${arch.trap}`].join('\n');
    });
    return makeLog(name, true, `检索塔罗牌库（命中 ${matched.length} 张，返回 ${picked.length}）`, `命中 ${matched.length} 张牌（当前为 ${full ? '完整牌意' : '关键词与原型精简'}模式），返回前 ${picked.length} 张：\n\n${cardsOut.join('\n\n')}`);
  }

  if (name === 'read_spread_library') {
    const allSpreads = getAllSpreads();
    const q = str(a.spreadId || a.spread || a.query || a.name || a.id).toLowerCase();
    if (q) {
      const exact = allSpreads.find((s) => s.id.toLowerCase() === q || s.name.toLowerCase() === q);
      const list = exact ? [exact] : allSpreads.filter((s) => s.id.toLowerCase().includes(q) || s.name.toLowerCase().includes(q) || s.name.replace(/\s+/g, '').includes(q));
      if (list.length) {
        const shown = list.slice(0, 4);
        const blocks = shown.map((sp) => [
          `### ${sp.name}（spreadId: ${sp.id}）· ${sp.categoryLabel} · ${sp.positions.length} 张`,
          `说明：${sp.description}\n适用：${sp.bestFor}`,
          ...sp.positions.map((p, i) => `${i + 1}. [${p.id}] ${p.name}：${p.hint}`),
        ].join('\n'));
        return makeLog(name, true, `查询牌阵结构（${shown.length} 个）`, blocks.join('\n\n') + (list.length > 4 ? `\n\n（还有 ${list.length - 4} 个相近牌阵未展开，可指定更准确名称）` : ''));
      }
    }
    const catalog = allSpreads.map((s) => `- spreadId: ${s.id}｜${s.name}｜${s.categoryLabel}｜${s.positions.length}张｜${s.bestFor}`).join('\n');
    return makeLog(name, true, `读取 ${allSpreads.length} 种牌阵目录`, `全部 ${allSpreads.length} 种牌阵目录（内置 25 种 + 我的自定义牌阵；把精确 spreadId 或名称作为 query 再调用本工具可拿到每个牌位的详细含义）：\n${catalog}${q ? `\n\n（注：刚才没有找到与「${q}」匹配的牌阵，故返回完整目录供选择）` : ''}`);
  }

  return makeLog(name, false, '未知读取工具', `没有名为 ${name} 的只读工具。`);
}

export const READ_TOOLS_PROMPT = `

【全模块按需读取权限（可读取应用内所有功能的数据，不必一次性塞进上下文）】
你可以读取整个星谕塔罗应用里各个功能的数据，而不只是当前书的几个摘要字段。系统提示词里给你的【全工作台按需读取索引】只包含目录 key 与字数/条数规模、书架书目概览和牌桌一句话状态；需要具体内容时，请主动调用下面的只读工具定点拉取（只读工具绝不修改用户数据）。

可用只读工具列表：
R1. get_workspace_index — 重新获取最新全工作台目录索引。args: {}（刚改过工作台后想刷新索引时可用）。
R2. read_project_sections — 按区块 key 定点读取某本书的创作内容（最常用）。args: {"sections": ["区块key1", "区块key2"], "bookId": "可选：书架其他书的 id 或书名（不填默认当前活跃书）", "maxChars": 可选字符上限默认16000, "offset": 可选起始字符下标默认0（长文分页续读用，建议一次只传1个长区块）, "archiveLimit": 可选，读抽牌档案时返回最近几局（默认10）}
   常用 sections 区块 key：
   - basic（书名/题材/开题种子/想避开的套路）、premiseSummary（立项骨架定稿）、premiseNotes（开题准备笔记）、premiseAll（开题资料整包）
   - volume（本卷目标与走法）、character（视角角色与人设缺陷）、ironRules（大纲铁律）、spoilerLines（边界线 boardline）、infoLocks（知情锁明细）
   - world（世界观全集：总纲+七维+铁律+术语表）、worldNotes（仅七维）、worldOverview、worldTaboos、worldGlossary、referenceNotes（《》参考作品资料笔记）
   - clues（伏笔账本明细：编号/状态/真实含义/计划回收）、cluePairs（异常-解释线索配对）
   - chapterPlan（本章任务/已知未知信息/上一章结尾/字数与禁用词）、styleRules（文风规则库）、bannedWords、choices（牌位 A/B 拍板）
   - lastDraw（最近一次创作抽牌）、drawArchive（创作抽牌档案）、lastAiOutput（工作台最近一次直连 AI 输出原文）
   - draftInitial（AI 初稿快照）、draftEdited（人工修改稿）、draftAiReport（AI 改稿报告留档）、draftNotes（C 稿段落批注）、draftAll（改稿全流程整包，较长慎用）
   - chapters（章节列表各章任务与进度）、characters（多角色档案卡）
   也可以直接传单个字段英文名或中文别名（如 "volumeGoal"、"初稿"、"批注"、"伏笔"、"知情锁"）。
R3. read_table_state — 读取占卜牌桌当前实时状态。args: {"includeMeaning": false(是否附每张已翻牌意要点), "includeAiReading": true(是否附右栏当前 AI 解析全文), "includeUnrevealed": false(默认不偷看未翻开牌面，仅当用户明确要看未翻开牌时才设 true)}
   能读到：当前是日常占卜还是小说创作模式、牌阵名、主题与问题、选项定义、牌堆与逆位设置、每个牌位抽到了什么牌与正逆位、当前已生成的 AI 解析文本。
R4. read_history_records — 检索「占卜记录」里的历史牌局（含过去保存的 AI 解析）。args: {"limit": 默认5最大20, "keyword": "可选：按问题/牌阵/牌名/解析文字模糊筛选", "spreadId": "可选：按牌阵筛选", "includeAiReading": true(只想先扫目录省 token 可设 false)}
R5. read_card_library — 检索 78 张韦特塔罗牌库。args: {"query": "牌名或关键词如 月亮 / 限制", "suit": "可选 major/wands/cups/swords/pentacles 或中文花色", "limit": 默认6最大20, "detail": "brief(默认，关键词+建议+原型提示) 或 full(完整正逆位牌意正文)"}
R6. read_spread_library — 查询牌阵库结构（内置 25 种 + 用户保存的自定义「我的牌阵」）。args: {"query": "可选：牌阵 id 或名称；不填返回全部牌阵目录"}。可用来确认 navigate 工具可用的 spreadId（含 custom_ 开头的自定义牌阵 id）与牌位含义。

按需读取策略（重要）：
- 需要哪块读哪块，不要一上来就把 draftAll、全部历史、整副牌库无差别拉全；比如用户问「我这章伏笔有没有漏」，先读 clues + chapterPlan + 相关前文，而不是把全部项目倒出来。
- 互不依赖的多个读取请求请在**同一条回复里一次性输出多个工具块**（一轮并行执行），减少来回轮数。
- 长文（如初稿、修改稿）可能有几千字，只需读哪部分就传对应单个区块 key（不要默认拉 draftAll）；若返回末尾提示「续读请传 offset: N」，下一次必须带上同一个 offset: N 精准读后半段（续读时 sections 一次只放这一个区块，不要不带 offset 从头重读浪费上下文）。
- 本轮已经拿到且没有被你修改过的资料，不要重复调用工具再读一遍；信息足够回答后就直接给用户答案。
- 只有读取（没有调用写工具）时，你是「查阅了资料」，不要在回复里谎称已经修改或写入了工作台字段。`;
