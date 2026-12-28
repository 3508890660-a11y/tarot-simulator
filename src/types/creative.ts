import type { DrawnCard, SpreadId } from './tarot';
import { DEFAULT_STYLE_RULES, DEFAULT_BANNED_WORDS } from '@/data/creativePresets';

export type TableMode = 'fortune' | 'creation';
export type CreativeStage = 'premise' | 'volume' | 'chapter';

/** 开题阶段本轮聚焦方向：默认 prep 为前期准备综合发散，不一次把开题做完 */
export type PremiseFocus = 'prep' | 'hooks' | 'world' | 'curve' | 'full';

export interface StyleRule {
  id: string;
  text: string;
  count: number;
  enabled: boolean; // 是否带进模板 B 文风硬规则
}

export interface CluePair {
  id: string;
  anomaly: string; // 异常（原文事实）
  interpretation: string; // 主角给的处理/解释
}

export type ClueStatus = '未回收' | '半收' | '已收' | '允许永久留白';

export interface AiChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
  interrupted?: boolean; // 被手动停止/超时中断，content 为已保留片段（可点「继续写」无缝续接）
  truncated?: boolean;   // 因 max_tokens 上限截断（finish_reason=length/max_tokens），可继续续写
  toolRuns?: { name: string; summary: string; ok: boolean; result: string }[]; // 本轮对话直接执行的工作台工具记录
}

export interface DraftNote {
  id: string;
  quote: string;   // 锚点原文片段（空串代表全文总体批注）
  comment: string; // 批注内容
  tag: string;     // 讨论 / 文风 / 节奏 / 人设 / 逻辑 / 留白
  resolved: boolean;
}

export interface DrawArchiveItem {
  id: string;
  sessionId: string;
  createdAt: string;
  spreadId: SpreadId;
  stage: CreativeStage;
  label: string;
  cards: DrawnCard[];
  aiReading?: string; // 该次抽牌当时的 AI 原型/深度解析（自动从同 session 记录同步或手动补录）
  aiReadingAt?: string;
  note?: string; // 作者对这组抽牌的拍板备注
}

export type CharacterRoleType = '主角' | '核心配角' | '反派' | '对手' | '群像配角';

export interface ChatThread {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  messages: AiChatMessage[];
}

export interface CharacterCard {
  id: string;
  name: string; // 姓名或代号
  roleType: CharacterRoleType; // 角色定位
  appearance: string; // 外形与辨识度记忆点
  desire: string; // 表面欲望：他想要什么
  wound: string; // 心结/内在缺失：内心缺什么
  flaw: string; // 核心缺陷与防御错位：怎样在关键时刻把好事办坏
  voice: string; // 口癖与说话腔调：一句典型台词或语言习惯
  secret: string; // 秘密与底牌：注入提示词时附防剧透约束，严禁未到期说破
  relation: string; // 与主角/视角人物的关系与张力
  arc: string; // 当前弧光阶段/本卷变化刻度
  updatedAt: string;
}

export interface ClueTrack {
  id: string;
  code: string; // F01 等编号
  summary: string;
  plantedAt: string;
  trueMeaning: string;
  plannedPayoff: string;
  status: ClueStatus;
}

export type LockKind = '名字锁' | '道具/线索锁' | '心理刻度锁' | '词语禁令';

export interface InfoLock {
  id: string;
  kind: LockKind;
  content: string;
  unlockAt: string;
}

export interface LastCreationDraw {
  spreadId: SpreadId;
  cards: DrawnCard[];
  updatedAt: string;
}

export type ChapterStatus = 'outline' | 'drafting' | 'revising' | 'finalized';

export interface ChapterEntry {
  id: string;
  num: string; // 章号，如 "1"、"12"
  title: string; // 本章标题（可选）
  task: string; // 本章任务（一句话核心动作与结果）
  status: ChapterStatus; // 大纲 / 初稿 / 改稿中 / 已定稿
  draftInitial: string;
  draftEdited: string;
  draftNotes: DraftNote[];
  draftAiReport: string;
  chapterCardKey: string;
  lastDraw: LastCreationDraw | null;
  prevChapterEnd: string;
  knownInfo: string;
  unknownInfo: string;
  updatedAt: string;
}

export interface CreativeProject {
  bookTitle: string;
  volumeUnit: string;
  povCharacter: string;
  personaFlaw: string;
  characters: CharacterCard[]; // 多角色档案卡（主角/反派/对手/群像配角）
  ironRules: string; // 锁定大纲铁律，每行一条
  spoilerLines: string; // 边界线文本，每行一条
  bannedWords: string; // 禁用词（逗号、顿号或换行分隔）
  infoLocks: InfoLock[];
  prevChapterEnd: string;

  rules: StyleRule[];
  cluePairs: CluePair[];
  clueTracks: ClueTrack[];

  chapterNum: string;
  chapterTask: string;
  chapters: ChapterEntry[]; // 章节列表（各章独立草稿/任务/状态）；当前活跃章始终与上方扁平字段双向同步
  activeChapterId: string;
  wordMin: number;
  wordMax: number;
  sceneBlocks: number;
  chapterCardKey: string; // 当前 lastDraw 中某张牌的 positionId，或 ''
  knownInfo: string;
  unknownInfo: string;

  choices: Record<string, 'A' | 'B'>; // 人对当前牌局各牌位拍板的候选方向
  lastDraw: LastCreationDraw | null;

  creativeStage: CreativeStage; // premise 开题 -> volume 分卷 -> chapter 分章
  premiseFocus: PremiseFocus; // 本轮开题占卜聚焦方向（默认 prep 前期准备综合发散）
  premiseExtraPrompt: string; // 本轮开题补充/追问要求（如「这轮只对比两个钩子」）
  premiseNotes: string; // 开题前期准备笔记（多轮暂存、灵感素材与待定项，不等于立项定稿）
  referenceNotes: string; // 参考作品联网检索资料与对标笔记（按书保存，自动注入创作提示词）
  seedIdea: string; // 开题点子种子
  genreTags: string[]; // 题材标签
  avoidTropes: string; // 想避开的套路
  premiseSummary: string; // 开题定稿：人拍板后的全书骨架
  volumeGoal: string; // 本卷任务目标
  volumeOutline: string; // 分卷定稿：人拍板后的本卷走法/细纲
  lastAiOutput: string; // 最近一次直连 AI 输出（供编辑拍板）

  worldOverview: string; // 世界观总纲（一句话/一段话底色）
  worldMode: 'realistic' | 'fantasy'; // 世界观模式：realistic 现实/类现实（校园·都市） | fantasy 架空幻想
  worldNotes: Record<string, string>; // 七维位置 id -> 设定定稿笔记
  worldTaboos: string; // 世界铁律与禁忌（每行一条，自动注入各阶段提示词）
  worldGlossary: string; // 世界专有名词/术语表（防 AI 乱起名）

  draftInitial: string; // AI 初稿快照
  draftEdited: string; // 人的修改稿
  draftNotes: DraftNote[]; // 结构化段落批注（自动嵌入模板 C）
  draftAiReport: string; // 模板 C 最近一次 AI 返回报告留档
  drawArchive: DrawArchiveItem[]; // 创作抽牌档案（供工作台回看/带回牌桌）
  aiChat: AiChatMessage[]; // 当前活跃聊天线程的实时消息（与 activeChatThreadId 对应的 chatThreads 条目双向同步）
  chatThreads: ChatThread[]; // 一本书下的多个聊天线程（各自独立上下文与消息记录）
  activeChatThreadId: string;
}

export const DEFAULT_CREATIVE_PROJECT: CreativeProject = {
  bookTitle: '',
  volumeUnit: '第二卷',
  povCharacter: '',
  personaFlaw: '',
  characters: [],
  ironRules: '',
  spoilerLines: '',
  bannedWords: DEFAULT_BANNED_WORDS,
  infoLocks: [],
  prevChapterEnd: '',
  rules: DEFAULT_STYLE_RULES.map((r, i) => ({ id: `preset-${i + 1}`, text: r.text, count: r.count, enabled: true })),
  cluePairs: [],
  clueTracks: [],
  chapterNum: '1',
  chapterTask: '',
  chapters: [],
  activeChapterId: '',
  wordMin: 2400,
  wordMax: 2800,
  sceneBlocks: 3,
  chapterCardKey: '',
  knownInfo: '',
  unknownInfo: '',
  choices: {},
  lastDraw: null,
  creativeStage: 'premise',
  premiseFocus: 'prep',
  premiseExtraPrompt: '',
  premiseNotes: '',
  referenceNotes: '',
  seedIdea: '',
  genreTags: [],
  avoidTropes: '',
  premiseSummary: '',
  volumeGoal: '',
  volumeOutline: '',
  lastAiOutput: '',
  worldOverview: '',
  worldMode: 'fantasy',
  worldNotes: {},
  worldTaboos: '',
  worldGlossary: '',
  draftInitial: '',
  draftEdited: '',
  draftNotes: [],
  draftAiReport: '',
  drawArchive: [],
  aiChat: [],
  chatThreads: [],
  activeChatThreadId: '',
};
