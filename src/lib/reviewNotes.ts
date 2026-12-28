/**
 * 占卜事后复盘（应验笔记）纯函数逻辑（项15）：
 * - 历史记录每条可附事后反馈文字与应验标记（观察中/部分应验/应验/未应验）；
 * - 支持按牌阵、按单张塔罗牌、关键词筛选与「只看已写复盘」，并导出复盘集 Markdown。
 */
import type { FeedbackStatus, ReadingRecord } from '@/types/tarot';
import { getSpread, TOPICS } from '@/data/spreads';
import { CARD_BY_ID } from '@/data/cards';

export const FEEDBACK_STATUS_OPTIONS: { value: FeedbackStatus; label: string }[] = [
  { value: 'watching', label: '观察中' },
  { value: 'partial', label: '部分应验' },
  { value: 'hit', label: '应验' },
  { value: 'miss', label: '未应验' },
];

export function isFeedbackStatus(v: unknown): v is FeedbackStatus {
  return v === 'watching' || v === 'partial' || v === 'hit' || v === 'miss';
}

export function feedbackStatusLabel(status?: string): string {
  return FEEDBACK_STATUS_OPTIONS.find((o) => o.value === status)?.label ?? '未标记状态';
}

/** 是否有复盘产出（写了事后反馈文字或主动标记了应验状态） */
export function hasReviewContent(r: ReadingRecord): boolean {
  return Boolean(r.feedback?.trim()) || isFeedbackStatus(r.feedbackStatus);
}

export interface ReviewFilter {
  spreadId?: string; // 'all' 或空为不限
  cardId?: number | null; // 抽到某张牌（任意牌位）
  keyword?: string; // 匹配问题、牌阵名、牌名、AI 解析或事后反馈
  onlyReviewed?: boolean; // 只看填了事后反馈文字的记录
}

export function filterRecordsForReview(records: ReadingRecord[], filter: ReviewFilter = {}): ReadingRecord[] {
  const kw = (filter.keyword || '').trim().toLowerCase();
  const hasSpreadFilter = Boolean(filter.spreadId && filter.spreadId !== 'all');
  const cardId = typeof filter.cardId === 'number' && filter.cardId >= 0 ? filter.cardId : null;

  return (records || []).filter((r) => {
    if (!r || typeof r !== 'object') return false;
    if (filter.onlyReviewed && !(r.feedback || '').trim()) return false;
    if (hasSpreadFilter && r.spreadId !== filter.spreadId) return false;
    if (cardId !== null && !(r.cards || []).some((c) => c.cardId === cardId)) return false;
    if (kw) {
      const sp = getSpread(r.spreadId);
      const cardNames = (r.cards || []).map((c) => CARD_BY_ID.get(c.cardId)?.name || '').join(' ');
      const hay = `${sp.name} ${r.question || ''} ${r.feedback || ''} ${r.aiReading || ''} ${cardNames}`.toLowerCase();
      if (!hay.includes(kw)) return false;
    }
    return true;
  });
}

function cardLineList(r: ReadingRecord): string {
  const sp = getSpread(r.spreadId);
  const posName = (pid: string) => sp.positions.find((p) => p.id === pid)?.name || pid;
  return [...(r.cards || [])]
    .sort((a, b) => (a.drawOrder ?? 0) - (b.drawOrder ?? 0))
    .map((d) => {
      const card = CARD_BY_ID.get(d.cardId);
      return `${posName(d.positionId)}：${card ? card.name : `牌#${d.cardId}`}（${d.reversed ? '逆位' : '正位'}）`;
    })
    .join('；');
}

function summaryByStatus(records: ReadingRecord[]): string {
  const parts = FEEDBACK_STATUS_OPTIONS.map((o) => `${o.label} ${records.filter((r) => r.feedbackStatus === o.value).length} 条`);
  const unmarked = records.filter((r) => !isFeedbackStatus(r.feedbackStatus)).length;
  parts.push(`未标记 ${unmarked} 条`);
  return parts.join(' ｜ ');
}

/** 导出复盘集 Markdown：按传入顺序输出，包含事后反馈全文、当时牌面与解读对照 */
export function formatReviewCollection(records: ReadingRecord[], filterSummary = '未设置额外筛选'): string {
  const exportTime = new Date().toLocaleString('zh-CN', { hour12: false });
  const blocks = records.map((r, i) => {
    const sp = getSpread(r.spreadId);
    const topicName = TOPICS.find((t) => t.id === r.topic)?.name || r.topic || '综合';
    const lines = [
      `## ${i + 1}. ${sp.name} · ${new Date(r.createdAt).toLocaleString('zh-CN', { hour12: false })}`,
      '',
      `- 主题：${topicName}${r.question.trim() ? ` ｜ 问题：${r.question.trim()}` : ''}`,
      `- 抽到的牌：${cardLineList(r)}`,
      `- 应验标记：${feedbackStatusLabel(r.feedbackStatus)}${r.feedbackAt ? `（复盘更新于 ${new Date(r.feedbackAt).toLocaleString('zh-CN', { hour12: false })}）` : ''}`,
      '',
      '### 事后反馈（实际发生了什么）',
      '',
      (r.feedback || '').trim() || '（本条未填写文字复盘，仅标记了应验状态）',
    ];
    if (r.aiReading?.trim()) {
      lines.push('', '### 当时 AI 深度解析（供对照复盘）', '');
      lines.push(...r.aiReading.trim().split(/\r?\n/).map((l) => l.replace(/^#### /, '##### ').replace(/^### /, '#### ').replace(/^## /, '### ')));
    }
    return lines.join('\n');
  });

  return `# 星谕塔罗 · 事后复盘集（共 ${records.length} 条）\n\n导出时间：${exportTime}\n筛选范围：${filterSummary}\n应验分布：${summaryByStatus(records)}\n\n---\n\n${blocks.join('\n\n---\n\n')}\n`;
}
