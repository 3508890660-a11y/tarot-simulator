export type ArcanaType = 'major' | 'wands' | 'cups' | 'swords' | 'pentacles';

export type ElementType = '火' | '水' | '风' | '土' | '灵';

export interface CardOrientationInfo {
  keywords: string[];
  text: string;
  advice: string;
}

export interface TarotCardData {
  id: number;
  name: string;
  enName: string;
  arcana: ArcanaType;
  arcanaLabel: string;
  rank: number; // 0-21 major, 1-14 minor
  roman: string;
  suitSymbol?: string;
  element: ElementType;
  astro: string;
  up: CardOrientationInfo;
  rev: CardOrientationInfo;
}

export type BuiltinSpreadId =
  | 'single'
  | 'three'
  | 'relationship'
  | 'peach'
  | 'choice'
  | 'compass'
  | 'pyramid'
  | 'pentacle'
  | 'celtic'
  | 'qicheng'
  | 'calibrate'
  | 'premise'
  | 'ensemble'
  | 'worldbuilding'
  | 'rival'
  | 'hexagramPredict'
  | 'diamond'
  | 'triChoice'
  | 'horseshoe'
  | 'venus'
  | 'zodiac'
  | 'treeOfLife'
  | 'shadowWork'
  | 'newMoon'
  | 'yearWheel';
/** 牌阵 ID：内置为 BuiltinSpreadId 字面量，自定义「我的牌阵」为 custom_ 前缀字符串 */
export type SpreadId = string;
export type SpreadCategory = 'classic' | 'love' | 'decision' | 'career' | 'growth' | 'creation' | 'custom';
export type SpreadLayoutKind =
  | 'single'
  | 'timeline'
  | 'cross'
  | 'mirror'
  | 'branches'
  | 'compass'
  | 'pyramid'
  | 'pentagram'
  | 'celtic'
  | 'fourBeat'
  | 'nineGrid'
  | 'hexagram'
  | 'venus'
  | 'horseshoe'
  | 'triChoice'
  | 'zodiac'
  | 'treeOfLife'
  | 'shadowV'
  | 'diamond'
  | 'crescent'
  | 'yearWheel'
  | 'custom';
export type TopicId = 'general' | 'love' | 'career' | 'wealth' | 'study';
export type DeckPool = 'all' | 'major' | 'minor';

export interface SpreadPosition {
  id: string;
  name: string;
  hint: string;
  x: number; // percent for desktop board
  y: number;
  rotate?: number; // cross card rotation
  accent?: string; // optional element / branch accent color
}

export interface SpreadDef {
  id: SpreadId;
  name: string;
  category: SpreadCategory;
  categoryLabel: string;
  subtitle: string;
  description: string;
  bestFor: string;
  layoutKind: SpreadLayoutKind;
  boardHeight: number;
  cardWidth: number;
  compactLabels?: boolean;
  positions: SpreadPosition[];
}

export interface DrawnCard {
  positionId: string;
  cardId: number;
  reversed: boolean;
  revealed: boolean;
  drawOrder: number;
}

export type FeedbackStatus = 'watching' | 'partial' | 'hit' | 'miss';

export interface ReadingRecord {
  id: string;
  createdAt: string;
  spreadId: SpreadId;
  topic: TopicId;
  question: string;
  optionA?: string;
  optionB?: string;
  optionC?: string;
  deckPool?: DeckPool;
  cards: DrawnCard[];
  aiReading?: string;
  aiReadingAt?: string;
  /** 事后复盘（应验笔记）：文字反馈与应验标记（项15） */
  feedback?: string;
  feedbackStatus?: FeedbackStatus;
  feedbackAt?: string;
}

/** 牌桌实时状态快照：供 AI 对话侧边栏通过只读工具按需读取 */
export interface LiveTableSnapshot {
  mode: 'fortune' | 'creation';
  spreadId: SpreadId;
  phase: 'idle' | 'shuffling' | 'drawing';
  topic: TopicId;
  question: string;
  optionA: string;
  optionB: string;
  optionC: string;
  deckPool: DeckPool;
  reversedRatio: number;
  reversedRandom: boolean;
  remainingCount: number;
  drawn: DrawnCard[];
  aiReading: string;
}
