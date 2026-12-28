import React, { useMemo, useState } from 'react';
import { History, NotebookPen, RotateCcw, Download, Trash2 } from 'lucide-react';
import type { FeedbackStatus, ReadingRecord } from '@/types/tarot';
import { getSpread, TOPICS } from '@/data/spreads';
import { CARD_BY_ID } from '@/data/cards';
import { formatReadingMarkdown } from '@/lib/interpret';
import { FEEDBACK_STATUS_OPTIONS, filterRecordsForReview, formatReviewCollection, hasReviewContent, isFeedbackStatus } from '@/lib/reviewNotes';
import type { MobileData } from './shared';
import { btnSecondary, cardCls } from './ui';
import { downloadTextFile as downloadTextMobile } from '@/lib/exportSpread';

export const MobileHistoryTab: React.FC<{
  data: MobileData;
  onLoadRecord: (r: ReadingRecord) => void;
  notice: (msg: string) => void;
}> = ({ data, onLoadRecord, notice }) => {
  const { records, updateFeedback, setRecords } = data;
  const [spreadFilter, setSpreadFilter] = useState('all');
  const [onlyReviewed, setOnlyReviewed] = useState(false);

  const presentSpreads = useMemo(() => {
    const ids = new Set(records.map((r) => r.spreadId));
    return Array.from(ids).map((id) => ({ id, name: getSpread(id).name }));
  }, [records]);

  const filtered = useMemo(() => filterRecordsForReview(records, { spreadId: spreadFilter, onlyReviewed }), [records, spreadFilter, onlyReviewed]);
  const reviewable = filtered.filter(hasReviewContent);

  const exportReview = () => {
    if (!reviewable.length) { notice('当前筛选范围还没有复盘内容可导出，先写一条事后反馈吧'); return; }
    downloadTextMobile(formatReviewCollection(reviewable, spreadFilter === 'all' ? '全部牌阵' : getSpread(spreadFilter).name), `塔罗事后复盘集-${reviewable.length}条.md`);
    notice(`已导出 ${reviewable.length} 条复盘笔记`);
  };

  const exportOne = (r: ReadingRecord) => {
    downloadTextMobile(formatReadingMarkdown({
      spread: getSpread(r.spreadId),
      cards: r.cards,
      topic: r.topic,
      question: r.question,
      optionA: r.optionA,
      optionB: r.optionB,
      optionC: r.optionC,
      aiReading: r.aiReading,
      feedback: r.feedback,
      feedbackStatus: r.feedbackStatus,
      feedbackAt: r.feedbackAt,
    }), `塔罗记录-${r.createdAt.slice(0, 10)}.md`);
  };

  return (
    <div className="space-y-3.5 pb-4" data-mobile-tab-view="history">
      <div className={cardCls}>
        <div className="flex items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-base font-bold text-[#f3e4bf]"><History size={17} className="text-[#d4af61]" /> 占卜记录（{records.length}）</h2>
          <button type="button" aria-label="手机导出复盘集" onClick={exportReview} className={btnSecondary}>导出复盘集 .md</button>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2.5 text-xs text-[#d8ccb2]">
          <select aria-label="手机按牌阵筛选记录" value={spreadFilter} onChange={(e) => setSpreadFilter(e.target.value)} className="min-h-10 flex-1 rounded-xl border border-[#d1aa5e]/25 bg-[#0b1816] px-2.5 text-xs text-[#f3e4bf]">
            <option value="all">全部牌阵</option>
            {presentSpreads.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <label className="flex min-h-10 cursor-pointer items-center gap-1.5 text-[#bfece2]">
            <input type="checkbox" checked={onlyReviewed} onChange={(e) => setOnlyReviewed(e.target.checked)} aria-label="手机只看已写复盘" className="accent-[#8fd3c8]" />
            只看已写复盘
          </label>
        </div>
        <p className="mt-2 text-[11px] text-[#9c927c]">与电脑 Web 端「占卜记录」使用同一数据格式，在「互通」页可双向同步或在同一浏览器直接共享。</p>
      </div>

      {filtered.length === 0 ? (
        <div className={`${cardCls} py-12 text-center text-xs text-[#bfb399]`}>没有符合条件的记录。去「占卜」抽一局并全部翻开，或清除筛选。</div>
      ) : (
        filtered.map((r) => {
          const sp = getSpread(r.spreadId);
          const topicName = TOPICS.find((t) => t.id === r.topic)?.name || '综合';
          const posName = (pid: string) => sp.positions.find((p) => p.id === pid)?.name || pid;
          return (
            <article key={r.id} className={cardCls} data-mobile-history-card={r.id}>
              <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#bfb399]">
                <span className="font-semibold text-[#e8c77e]">{sp.name}</span>
                <span>· {topicName}</span>
                <span>· {new Date(r.createdAt).toLocaleDateString('zh-CN')}</span>
                {hasReviewContent(r) && <span className="rounded bg-[#3d7a5a]/30 px-1.5 py-0.5 text-[#b4f0cf]">已复盘</span>}
              </div>
              {r.question && <h3 className="mt-1 text-sm font-semibold text-[#f3e4bf]">「{r.question}」</h3>}
              <div className="mt-2.5 flex flex-wrap gap-1.5 text-[11px] text-[#d8ccb2]">
                {r.cards.map((d, i) => (
                  <span key={`${d.positionId}-${i}`} className="rounded-lg bg-white/5 px-2 py-1">
                    {posName(d.positionId)}：{CARD_BY_ID.get(d.cardId)?.name || `牌#${d.cardId}`}（{d.reversed ? '逆' : '正'}）
                  </span>
                ))}
              </div>
              {/* 事后复盘栏 */}
              <div className="mt-3 rounded-xl border border-[#8fd3c8]/25 bg-[#0c1d1a] p-3">
                <div className="flex items-center justify-between gap-2 text-xs text-[#bfece2]">
                  <span className="inline-flex items-center gap-1 font-semibold"><NotebookPen size={13} /> 事后复盘</span>
                  <select
                    aria-label="手机应验状态"
                    value={r.feedbackStatus || ''}
                    onChange={(e) => {
                      const v = e.target.value;
                      updateFeedback(r.id, { feedbackStatus: isFeedbackStatus(v) ? v as FeedbackStatus : undefined, feedbackAt: new Date().toISOString() });
                    }}
                    className="rounded-lg border border-[#8fd3c8]/30 bg-[#091815] px-2 py-1 text-[11px] text-[#bfece2]"
                  >
                    <option value="">未标记</option>
                    {FEEDBACK_STATUS_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                </div>
                <textarea
                  aria-label="手机事后反馈"
                  rows={2}
                  value={r.feedback || ''}
                  onChange={(e) => updateFeedback(r.id, { feedback: e.target.value, ...(r.feedbackStatus ? {} : { feedbackStatus: 'watching' as FeedbackStatus }), feedbackAt: new Date().toISOString() })}
                  placeholder="几天后回来记录实际发生了什么…"
                  className="mt-2 w-full rounded-lg border border-white/10 bg-[#091815] px-2.5 py-2 text-xs text-[#efe4cd] outline-none"
                />
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button type="button" onClick={() => onLoadRecord(r)} className="inline-flex min-h-10 cursor-pointer items-center gap-1 rounded-xl bg-[#d4af61] px-3 text-xs font-bold text-[#102220]"><RotateCcw size={12} /> 载入牌桌</button>
                <button type="button" onClick={() => exportOne(r)} className="inline-flex min-h-10 cursor-pointer items-center gap-1 rounded-xl border border-white/15 px-3 text-xs text-[#d8ccb2]"><Download size={12} /> 导出</button>
                <button type="button" aria-label="手机删除该记录" onClick={() => { setRecords((prev) => prev.filter((x) => x.id !== r.id)); notice('已删除该条记录'); }} className="ml-auto inline-flex min-h-10 cursor-pointer items-center px-2 text-xs text-[#f0a39a]"><Trash2 size={14} /></button>
              </div>
            </article>
          );
        })
      )}
    </div>
  );
};
