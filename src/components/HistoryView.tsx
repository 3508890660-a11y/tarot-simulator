import React, { useState } from 'react';
import { History, RotateCcw, Trash2, Download, ChevronDown, ChevronUp, Sparkles } from 'lucide-react';
import type { ReadingRecord } from '@/types/tarot';
import { CARD_BY_ID } from '@/data/cards';
import { TOPICS, getSpread } from '@/data/spreads';
import { buildOverallReading, formatReadingMarkdown } from '@/lib/interpret';
import { MarkdownLite } from './MarkdownLite';
import { TarotCard } from './TarotCard';

interface Props {
  records: ReadingRecord[];
  onLoad: (record: ReadingRecord) => void;
  onDelete: (id: string) => void;
  onClearAll: () => void;
  onOpenCard: (info: { cardId: number; reversed: boolean; positionName?: string; positionHint?: string }) => void;
}

export const HistoryView: React.FC<Props> = ({ records, onLoad, onDelete, onClearAll, onOpenCard }) => {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);

  const exportOne = (r: ReadingRecord) => {
    const spread = getSpread(r.spreadId);
    const text = formatReadingMarkdown({
      spread,
      cards: r.cards,
      topic: r.topic,
      question: r.question,
      optionA: r.optionA,
      optionB: r.optionB,
      optionC: r.optionC,
      aiReading: r.aiReading,
    });
    const blob = new Blob([text], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `塔罗记录-${r.createdAt.slice(0, 10)}-${spread.name}.md`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <section className="space-y-5">
      <div className="gold-frame flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-[#122422] p-4 sm:p-6">
        <div>
          <h2 className="flex items-center gap-2 text-xl font-semibold text-[#f3e4bf]">
            <History size={19} className="text-[#d4af61]" /> 占卜记录
          </h2>
          <p className="mt-1 text-xs text-[#bfb399]">
            全部牌面翻开后自动保存在当前浏览器（最多保留 50 条）。清除浏览器数据会同步清空记录。
          </p>
        </div>
        {records.length > 0 && (
          <div className="flex items-center gap-2">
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

      {records.length === 0 ? (
        <div className="gold-frame rounded-2xl bg-[#122422] py-16 text-center">
          <Sparkles className="mx-auto text-[#d4af61]/50" size={32} />
          <p className="mt-3 text-sm text-[#d8ccb2]">还没有占卜记录</p>
          <p className="mt-1 text-xs text-[#9c927c]">去「占卜牌桌」完成一次抽牌并翻开全部牌面，记录会自动出现在这里。</p>
        </div>
      ) : (
        <div className="space-y-4">
          {records.map((r) => {
            const spread = getSpread(r.spreadId);
            const topicName = TOPICS.find((t) => t.id === r.topic)?.name ?? '综合';
            const expanded = expandedId === r.id;
            return (
              <article key={r.id} className="gold-frame rounded-2xl bg-[#122422] p-4 sm:p-5">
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
                      title="导出 Markdown"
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
        </div>
      )}
    </section>
  );
};
