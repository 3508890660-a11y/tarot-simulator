import React, { useMemo, useState } from 'react';
import { History, RotateCcw, Trash2, Download, ChevronDown, ChevronUp, Sparkles, NotebookPen, X } from 'lucide-react';
import type { FeedbackStatus, ReadingRecord } from '@/types/tarot';
import { ALL_CARDS, CARD_BY_ID } from '@/data/cards';
import { TOPICS, getSpread } from '@/data/spreads';
import { buildOverallReading, formatReadingMarkdown } from '@/lib/interpret';
import { FEEDBACK_STATUS_OPTIONS, filterRecordsForReview, formatReviewCollection, hasReviewContent, isFeedbackStatus } from '@/lib/reviewNotes';
import { MarkdownLite } from './MarkdownLite';
import { TarotCard } from './TarotCard';

interface Props {
  records: ReadingRecord[];
  onLoad: (record: ReadingRecord) => void;
  onDelete: (id: string) => void;
  onClearAll: () => void;
  onOpenCard: (info: { cardId: number; reversed: boolean; positionName?: string; positionHint?: string }) => void;
  onUpdateFeedback?: (id: string, patch: { feedback?: string; feedbackStatus?: FeedbackStatus; feedbackAt?: string }) => void;
}

export const HistoryView: React.FC<Props> = ({ records, onLoad, onDelete, onClearAll, onOpenCard, onUpdateFeedback }) => {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [visibleCount, setVisibleCount] = useState(24);
  const [filterSpread, setFilterSpread] = useState('all');
  const [filterCard, setFilterCard] = useState('all');
  const [filterKw, setFilterKw] = useState('');
  const [onlyReviewed, setOnlyReviewed] = useState(false);
  const [reviewTip, setReviewTip] = useState('');


  const presentSpreadIds = useMemo(() => {
    const seen = new Set<string>();
    for (const r of records) seen.add(r.spreadId);
    return Array.from(seen).map((id) => ({ id, name: getSpread(id).name })).sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
  }, [records]);

  const filteredRecords = useMemo(() => filterRecordsForReview(records, {
    spreadId: filterSpread,
    cardId: filterCard === 'all' ? null : Number(filterCard),
    keyword: filterKw,
    onlyReviewed,
  }), [records, filterSpread, filterCard, filterKw, onlyReviewed]);

  const visibleRecords = filteredRecords.slice(0, visibleCount);

  const downloadMarkdown = (text: string, filename: string) => {
    const blob = new Blob([text], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const toMarkdown = (r: ReadingRecord) => formatReadingMarkdown({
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
  });

  const exportAll = () => {
    const parts = records.map(toMarkdown);
    const text = `# 星谕塔罗 · 占卜记录合集（共 ${records.length} 条）\n\n导出时间：${new Date().toLocaleString('zh-CN', { hour12: false })}\n\n---\n\n` + parts.join('\n\n---\n\n');
    downloadMarkdown(text, `星谕占卜记录全集-${records.length}条-${new Date().toISOString().slice(0, 10)}.md`);
  };

  const exportReviewCollection = () => {
    const target = filteredRecords.filter(hasReviewContent);
    if (!target.length) {
      setReviewTip('当前筛选范围内还没有可导出的复盘笔记：请先在某条记录下方写「事后反馈」或标记应验状态，或放宽筛选条件。');
      return;
    }
    const filterDescParts: string[] = [];
    if (filterSpread !== 'all') filterDescParts.push(`牌阵=${getSpread(filterSpread).name}`);
    if (filterCard !== 'all') filterDescParts.push(`包含牌=${CARD_BY_ID.get(Number(filterCard))?.name || filterCard}`);
    if (filterKw.trim()) filterDescParts.push(`关键词=${filterKw.trim()}`);
    if (onlyReviewed) filterDescParts.push('只看写了文字反馈');
    const desc = filterDescParts.length ? filterDescParts.join('、') : `全部记录中的已复盘条目（共 ${records.length} 条记录）`;
    downloadMarkdown(formatReviewCollection(target, desc), `塔罗事后复盘集-${target.length}条-${new Date().toISOString().slice(0, 10)}.md`);
    setReviewTip(`已按当前筛选导出 ${target.length} 条复盘笔记（含事后反馈、牌面与当时解读对照）。`);
  };

  const exportOne = (r: ReadingRecord) => {
    const spread = getSpread(r.spreadId);
    downloadMarkdown(toMarkdown(r), `塔罗记录-${r.createdAt.slice(0, 10)}-${spread.name}.md`);
  };

  const clearFilters = () => {
    setFilterSpread('all');
    setFilterCard('all');
    setFilterKw('');
    setOnlyReviewed(false);
    setVisibleCount(24);
  };

  const hasActiveFilter = filterSpread !== 'all' || filterCard !== 'all' || filterKw.trim() !== '' || onlyReviewed;
  const reviewedCount = records.filter(hasReviewContent).length;

  return (
    <section className="space-y-5">
      <div className="gold-frame flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-[#122422] p-4 sm:p-6">
        <div>
          <h2 className="flex items-center gap-2 text-xl font-semibold text-[#f3e4bf]">
            <History size={19} className="text-[#d4af61]" /> 占卜记录
          </h2>
          <p className="mt-1 text-xs text-[#bfb399]">
            全部牌面翻开后自动保存（当前共 {records.length} 条，其中 <b className="text-[#bfece2]">{reviewedCount}</b> 条已写复盘，不限条数，存于浏览器 IndexedDB 大容量存储）。过几天回来补写「事后反馈」，沉淀自己的牌感。
          </p>
        </div>
        {records.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              aria-label="导出复盘集"
              onClick={exportReviewCollection}
              title="按当前筛选导出含事后反馈与应验标记的复盘集（含当时解读对照）"
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[#d4af61] px-3 py-1.5 text-xs font-bold text-[#102220] transition hover:bg-[#e5c275]"
            >
              <NotebookPen size={13} /> 导出复盘集 .md
            </button>
            <button
              type="button"
              onClick={exportAll}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[#d1aa5e]/30 px-3 py-1.5 text-xs text-[#f0d38d] transition hover:border-[#d4af61]"
            >
              <Download size={13} /> 导出全部 ({records.length}) .md
            </button>
            {confirmClear ? (
              <>
                <span className="text-xs text-[#f0a39a]">确定清空全部记录？</span>
                <button
                  type="button"
                  onClick={() => { onClearAll(); setConfirmClear(false); }}
                  className="cursor-pointer rounded-lg bg-[#9d3d30] px-3 py-1.5 text-xs font-semibold text-white"
                >
                  确认清空
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="cursor-pointer rounded-lg border border-white/20 px-3 py-1.5 text-xs text-[#d8ccb2]"
                >
                  取消
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[#d1aa5e]/30 px-3 py-1.5 text-xs text-[#d8ccb2] transition hover:border-[#d96d5f]/60 hover:text-[#f0a39a]"
              >
                <Trash2 size={13} /> 清空记录
              </button>
            )}
          </div>
        )}
      </div>

      {reviewTip && (
        <div role="status" data-review-tip="true" className="flex items-center justify-between gap-3 rounded-xl border border-[#8fd3c8]/35 bg-[#102824] px-4 py-2.5 text-xs text-[#bfece2]">
          <span>{reviewTip}</span>
          <button type="button" aria-label="关闭复盘提示" onClick={() => setReviewTip('')} className="cursor-pointer text-[#9cc9c0] hover:text-white"><X size={13} /></button>
        </div>
      )}

      {records.length === 0 ? (
        <div className="gold-frame rounded-2xl bg-[#122422] py-16 text-center">
          <Sparkles className="mx-auto text-[#d4af61]/50" size={32} />
          <p className="mt-3 text-sm text-[#d8ccb2]">还没有占卜记录</p>
          <p className="mt-1 text-xs text-[#9c927c]">去「占卜牌桌」完成一次抽牌并翻开全部牌面，记录会自动出现在这里。</p>
        </div>
      ) : (
        <div className="space-y-4">
          {/* 复盘筛选工具条 */}
          <div data-review-filter-bar="true" className="flex flex-wrap items-end gap-3 rounded-2xl border border-[#d1aa5e]/20 bg-[#0c1b19] p-4 text-xs text-[#bfb399]">
            <label className="block min-w-[140px]">
              <span className="mb-1 block text-[11px] text-[#d8ccb2]">按牌阵筛选</span>
              <select aria-label="按牌阵筛选复盘" value={filterSpread} onChange={(e) => { setFilterSpread(e.target.value); setVisibleCount(24); }} className="w-full cursor-pointer rounded-lg border border-[#d1aa5e]/25 bg-[#0f2421] px-2.5 py-1.5 text-xs text-[#f3e4bf]">
                <option value="all">全部牌阵</option>
                {presentSpreadIds.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </label>
            <label className="block min-w-[140px]">
              <span className="mb-1 block text-[11px] text-[#d8ccb2]">按抽到的牌筛选</span>
              <select aria-label="按牌筛选复盘" value={filterCard} onChange={(e) => { setFilterCard(e.target.value); setVisibleCount(24); }} className="w-full cursor-pointer rounded-lg border border-[#d1aa5e]/25 bg-[#0f2421] px-2.5 py-1.5 text-xs text-[#f3e4bf]">
                <option value="all">全部塔罗牌（78 张）</option>
                {ALL_CARDS.map((c) => <option key={c.id} value={String(c.id)}>{c.name}</option>)}
              </select>
            </label>
            <label className="block min-w-[180px] flex-1">
              <span className="mb-1 block text-[11px] text-[#d8ccb2]">关键词（搜问题 / 牌名 / 复盘内容）</span>
              <input type="search" aria-label="复盘关键词筛选" value={filterKw} onChange={(e) => { setFilterKw(e.target.value); setVisibleCount(24); }} placeholder="输入关键词…" className="w-full rounded-lg border border-[#d1aa5e]/25 bg-[#0f2421] px-2.5 py-1.5 text-xs text-[#f3e4bf] outline-none focus:border-[#d4af61]" />
            </label>
            <label className="flex h-[34px] cursor-pointer items-center gap-1.5 text-[#bfece2]">
              <input type="checkbox" aria-label="只看写了事后反馈的记录" checked={onlyReviewed} onChange={(e) => { setOnlyReviewed(e.target.checked); setVisibleCount(24); }} className="accent-[#8fd3c8]" />
              只看已写复盘
            </label>
            <div className="flex items-center gap-2 text-[11px] text-[#9c927c]">
              <span data-review-filter-count="true">筛出 {filteredRecords.length} / {records.length} 条</span>
              {hasActiveFilter && (
                <button type="button" onClick={clearFilters} aria-label="清除复盘筛选条件" className="cursor-pointer text-[#e8c77e] hover:underline">清除筛选</button>
              )}
            </div>
          </div>

          {filteredRecords.length === 0 ? (
            <div className="rounded-2xl border border-[#d1aa5e]/20 bg-[#122422] py-12 text-center text-xs text-[#bfb399]">
              没有符合筛选条件的占卜记录。
              <button type="button" onClick={clearFilters} className="ml-2 cursor-pointer text-[#e8c77e] hover:underline">清除筛选查看全部</button>
            </div>
          ) : (
            <>
              {visibleRecords.map((r) => {
                const spread = getSpread(r.spreadId);
                const topicName = TOPICS.find((t) => t.id === r.topic)?.name ?? '综合';
                const expanded = expandedId === r.id;
                return (
                  <article key={r.id} className="gold-frame rounded-2xl bg-[#122422] p-4 sm:p-5" data-history-card={r.id}>
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2 text-xs text-[#bfb399]">
                          <span className="font-semibold text-[#e8c77e]">{spread.name}</span>
                          <span>·</span>
                          <span>{topicName}主题</span>
                          {r.deckPool && r.deckPool !== 'all' && (
                            <>
                              <span>·</span>
                              <span className="rounded bg-[#8fd3c8]/15 px-1.5 py-0.5 text-[10px] text-[#8fd3c8]">{r.deckPool === 'major' ? '大阿卡纳牌堆' : '小阿卡纳牌堆'}</span>
                            </>
                          )}
                          <span>·</span>
                          <time>{new Date(r.createdAt).toLocaleString('zh-CN', { hour12: false })}</time>
                          {hasReviewContent(r) ? (
                            <span data-review-badge="done" className="rounded bg-[#3d7a5a]/30 px-1.5 py-0.5 text-[10px] text-[#b4f0cf]">已复盘{isFeedbackStatus(r.feedbackStatus) ? ` · ${FEEDBACK_STATUS_OPTIONS.find((o) => o.value === r.feedbackStatus)?.label}` : ''}</span>
                          ) : (
                            <span data-review-badge="none" className="rounded bg-white/5 px-1.5 py-0.5 text-[10px] text-[#9c927c]">待复盘</span>
                          )}
                        </div>
                        {r.question && <h3 className="mt-1.5 text-base font-semibold text-[#f3e4bf]">「{r.question}」</h3>}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onLoad(r)}
                          className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[#d4af61] px-3 py-1.5 text-xs font-bold text-[#102220] transition hover:bg-[#e5c275]"
                        >
                          <RotateCcw size={13} /> 载入牌桌
                        </button>
                        <button
                          type="button"
                          onClick={() => exportOne(r)}
                          aria-label="导出该次记录"
                          title="导出 Markdown（含事后反馈）"
                          className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-[#d1aa5e]/30 px-2.5 py-1.5 text-xs text-[#d8ccb2] transition hover:border-[#d4af61]"
                        >
                          <Download size={13} /> 导出
                        </button>
                        <button
                          type="button"
                          onClick={() => onDelete(r.id)}
                          aria-label="删除该条记录"
                          title="删除记录"
                          className="inline-flex cursor-pointer items-center rounded-lg border border-[#d1aa5e]/20 p-1.5 text-[#bfb399] transition hover:border-[#d96d5f]/60 hover:text-[#f0a39a]"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </div>

                    <div className="mt-4 flex flex-wrap gap-3">
                      {spread.positions.map((pos, i) => {
                        const d = r.cards.find((c) => c.positionId === pos.id);
                        if (!d) return null;
                        const card = CARD_BY_ID.get(d.cardId)!;
                        return (
                          <div key={`${pos.id}-${i}`} className="w-16 text-center sm:w-20">
                            <TarotCard
                              card={card}
                              reversed={d.reversed}
                              faceUp={d.revealed}
                              size="xs"
                              onClick={() => onOpenCard({
                                cardId: card.id,
                                reversed: d.reversed,
                                positionName: pos.name,
                                positionHint: pos.hint,
                              })}
                              ariaLabel={`查看${pos.name}的${card.name}`}
                            />
                            <div className="mt-1 truncate text-[10px] text-[#bfb399]">{pos.name.replace(/^\d+\s*/, '')}</div>
                          </div>
                        );
                      })}
                    </div>

                    {/* 事后复盘 · 应验笔记栏（始终可见，无需展开解读） */}
                    <div data-feedback-block={r.id} className="mt-4 rounded-xl border border-[#8fd3c8]/25 bg-[#0c1d1a] p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="inline-flex items-center gap-1.5 font-semibold text-[#bfece2]"><NotebookPen size={13} /> 事后复盘 · 应验笔记</span>
                        <div className="flex items-center gap-2">
                          {r.feedbackAt && r.feedback && <span className="text-[10px] text-[#8fb8af]">已自动保存 {new Date(r.feedbackAt).toLocaleString('zh-CN', { hour12: false })}</span>}
                          <select
                            aria-label="应验状态"
                            value={r.feedbackStatus || ''}
                            onChange={(e) => {
                              if (!onUpdateFeedback) return;
                              const v = e.target.value;
                              onUpdateFeedback(r.id, { feedbackStatus: isFeedbackStatus(v) ? v : undefined, feedbackAt: new Date().toISOString() });
                            }}
                            className="cursor-pointer rounded-md border border-[#8fd3c8]/30 bg-[#091815] px-2 py-1 text-[11px] text-[#bfece2]"
                          >
                            <option value="">未标记状态</option>
                            {FEEDBACK_STATUS_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                          </select>
                        </div>
                      </div>
                      <textarea
                        aria-label="事后反馈内容"
                        rows={2}
                        value={r.feedback || ''}
                        placeholder="过几天回来写：实际发生了什么？哪张牌或哪个位置对上了现实，哪些没有？（自动保存，随复盘集与全量备份导出）"
                        onChange={(e) => {
                          if (!onUpdateFeedback) return;
                          onUpdateFeedback(r.id, {
                            feedback: e.target.value,
                            ...(r.feedbackStatus ? {} : { feedbackStatus: 'watching' as FeedbackStatus }),
                            feedbackAt: new Date().toISOString(),
                          });
                        }}
                        className="mt-2 w-full rounded-lg border border-white/10 bg-[#091815] px-3 py-2 text-xs leading-relaxed text-[#efe4cd] outline-none placeholder:text-[#8f8672] focus:border-[#8fd3c8]/60"
                      />
                    </div>

                    <button
                      type="button"
                      onClick={() => setExpandedId(expanded ? null : r.id)}
                      aria-expanded={expanded}
                      className="mt-4 inline-flex cursor-pointer items-center gap-1 text-xs text-[#e8c77e] hover:underline"
                    >
                      {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />} {expanded ? '收起整体解读' : (r.aiReading?.trim() ? '展开整体解读与 AI 解析' : '展开整体解读')}
                    </button>
                    {expanded && (
                      <div className="mt-3 space-y-2.5 rounded-xl bg-[#0c1a18] p-4 text-[13px] leading-[1.85] text-[#e9dfc8]">
                        {buildOverallReading({ spread, cards: r.cards, topic: r.topic, question: r.question, optionA: r.optionA, optionB: r.optionB, optionC: r.optionC }).map((p, idx) => (
                          <p key={idx}>{p}</p>
                        ))}
                        {r.aiReading?.trim() && (
                          <div className="mt-3 rounded-lg border border-[#8fd3c8]/30 bg-[#091815] p-3" data-history-ai-reading="true">
                            <div className="mb-2 flex items-center justify-between text-xs font-semibold text-[#8fd3c8]">
                              <span>✦ AI 深度解析</span>
                              <span className="text-[10px] font-normal text-[#9cc9c0]">{r.aiReadingAt ? new Date(r.aiReadingAt).toLocaleString('zh-CN') : ''}</span>
                            </div>
                            <MarkdownLite text={r.aiReading} className="!text-xs" />
                          </div>
                        )}
                      </div>
                    )}
                  </article>
                );
              })}
              {filteredRecords.length > visibleCount && (
                <div className="flex flex-wrap items-center justify-center gap-3 rounded-2xl border border-[#d1aa5e]/20 bg-[#122422] py-4 text-xs text-[#bfb399]">
                  <span>已显示 {visibleRecords.length} / {filteredRecords.length} 条</span>
                  <button type="button" onClick={() => setVisibleCount((c) => c + 30)} className="cursor-pointer rounded-lg bg-[#d4af61] px-3 py-1.5 font-semibold text-[#102220]">
                    再加载 30 条
                  </button>
                  <button type="button" onClick={() => setVisibleCount(filteredRecords.length)} className="cursor-pointer rounded-lg border border-[#d1aa5e]/35 px-3 py-1.5 text-[#f0d38d] hover:border-[#d4af61]">
                    全部展开
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </section>
  );
};
