import React, { useEffect, useRef, useState } from 'react';
import { X, Sparkles, Compass, Flame } from 'lucide-react';
import { CARD_BY_ID } from '@/data/cards';
import { getTopicInsightFor } from '@/lib/interpret';
import { TarotCard } from './TarotCard';
import { useArtMode } from './ArtMode';
import type { TopicId } from '@/types/tarot';

export interface ModalCardInfo {
  cardId: number;
  reversed: boolean;
  positionName?: string;
  positionHint?: string;
}

interface Props {
  info: ModalCardInfo | null;
  topic: TopicId;
  onClose: () => void;
}

export const CardDetailModal: React.FC<Props> = ({ info, topic, onClose }) => {
  const [reversed, setReversed] = useState(info?.reversed ?? false);
  const closeRef = useRef<HTMLButtonElement>(null);
  const { overrides, setOverride, resolve } = useArtMode();

  useEffect(() => {
    if (info) {
      setReversed(info.reversed);
      const prev = document.activeElement as HTMLElement | null;
      document.body.style.overflow = 'hidden';
      const t = setTimeout(() => closeRef.current?.focus(), 20);
      const onKey = (e: KeyboardEvent) => {
        if (e.key === 'Escape') onClose();
      };
      window.addEventListener('keydown', onKey);
      return () => {
        clearTimeout(t);
        window.removeEventListener('keydown', onKey);
        document.body.style.overflow = '';
        prev?.focus?.();
      };
    }
  }, [info, onClose]);

  if (!info) return null;
  const card = CARD_BY_ID.get(info.cardId);
  if (!card) return null;
  const orientation = reversed ? card.rev : card.up;
  const artMode = resolve(card.id);
  const hasArtOverride = overrides[String(card.id)] !== undefined;
  const topicInsight = getTopicInsightFor(card.id, reversed, topic);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="card-modal-title"
        className="fade-up gold-frame relative max-h-[92dvh] w-full max-w-3xl overflow-y-auto rounded-2xl bg-[#122422] text-[#efe4cd] shadow-2xl"
      >
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-[#d1aa5e]/20 bg-[#122422]/95 px-5 py-3.5 backdrop-blur">
          <div className="flex items-center gap-2 text-xs tracking-widest text-[#d8b673]">
            <Sparkles size={14} />
            <span>{card.arcanaLabel} · {card.astro}</span>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="关闭牌义详情"
            className="flex h-11 w-11 sm:h-9 sm:w-9 cursor-pointer items-center justify-center rounded-full border border-[#d1aa5e]/30 text-[#d8b673] transition hover:bg-[#d1aa5e]/15"
          >
            <X size={18} />
          </button>
        </div>

        <div className="grid gap-6 p-5 md:grid-cols-[220px_1fr] md:p-7">
          <div className="flex flex-col items-center gap-3">
            <div className="w-40 sm:w-48 md:w-full">
              <TarotCard card={card} reversed={reversed} faceUp size="xl" />
            </div>
            <div className="inline-flex rounded-full border border-[#d1aa5e]/30 bg-[#0d1b19] p-1 text-sm">
              <button
                type="button"
                onClick={() => setReversed(false)}
                className={`cursor-pointer rounded-full px-4 py-1.5 transition ${!reversed ? 'bg-[#d4af61] font-semibold text-[#102220]' : 'text-[#cbbd9f] hover:text-white'}`}
              >
                正位
              </button>
              <button
                type="button"
                onClick={() => setReversed(true)}
                className={`cursor-pointer rounded-full px-4 py-1.5 transition ${reversed ? 'bg-[#a34336] font-semibold text-white' : 'text-[#cbbd9f] hover:text-white'}`}
              >
                逆位
              </button>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-1.5 text-[11px] text-[#b9ad93]">
              <span>牌面</span>
              {([['illustration', '插画'], ['vector', '矢量']] as const).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setOverride(card.id, value)}
                  aria-pressed={artMode === value}
                  className={`cursor-pointer rounded-full border px-2.5 py-0.5 transition ${artMode === value ? 'border-[#d4af61] bg-[#d4af61]/20 text-[#f2d892]' : 'border-[#d1aa5e]/25 text-[#bfb399] hover:text-white'}`}
                >
                  {label}
                </button>
              ))}
              {hasArtOverride && (
                <button
                  type="button"
                  onClick={() => setOverride(card.id, null)}
                  className="cursor-pointer underline underline-offset-2 hover:text-white"
                >
                  跟随默认
                </button>
              )}
            </div>
            <p className="text-center text-xs text-[#b9ad93]">元素：{card.element} ｜ 对应：{card.astro}</p>
          </div>

          <div className="space-y-5">
            <div>
              <p className="font-display text-xs uppercase tracking-[0.24em] text-[#c8a55d]">{card.enName} · {card.roman}</p>
              <h3 id="card-modal-title" className="mt-1 text-2xl font-bold text-[#f5ead2] sm:text-3xl">
                {card.name}
                <span className={`ml-3 inline-block rounded-md px-2 py-0.5 align-middle text-sm font-normal ${reversed ? 'bg-[#8e382e] text-[#ffe9e4]' : 'bg-[#d4af61]/20 text-[#e5c57d]'}`}>
                  {reversed ? '逆位' : '正位'}
                </span>
              </h3>
            </div>

            {info.positionName && (
              <div className="rounded-xl border border-[#d1aa5e]/30 bg-[#d1aa5e]/10 p-3.5 text-sm leading-relaxed text-[#f1dfb8]">
                <span className="font-semibold">牌位「{info.positionName}」</span>
                {info.positionHint && <span className="text-[#d6c9ac]"> — {info.positionHint}</span>}
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              {orientation.keywords.map((kw) => (
                <span key={kw} className="rounded-full border border-[#d1aa5e]/35 bg-[#d1aa5e]/10 px-3 py-1 text-xs text-[#ecd49b]">
                  {kw}
                </span>
              ))}
            </div>

            <div>
              <h4 className="mb-2 flex items-center gap-1.5 text-sm font-semibold tracking-wider text-[#d8b673]">
                <Flame size={14} /> {reversed ? '逆位牌意' : '正位牌意'}
              </h4>
              <p className="text-[15px] leading-[1.8] text-[#ece2cc]">{orientation.text}</p>
            </div>

            <div className="rounded-xl border border-[#d1aa5e]/25 bg-[#0e1d1b] p-4">
              <h4 className="mb-1.5 flex items-center gap-1.5 text-sm font-semibold text-[#e3c176]">
                <Compass size={14} /> 行动建议
              </h4>
              <p className="text-[15px] leading-[1.8] text-[#efe4cd]">{orientation.advice}</p>
            </div>

            {topicInsight && (
              <div className="rounded-xl border border-[#6da6a0]/30 bg-[#17332f] p-4">
                <h4 className="mb-1 text-sm font-semibold text-[#a8d8cf]">{topicInsight.title}</h4>
                <p className="text-sm leading-[1.8] text-[#d9ece8]">{topicInsight.text}</p>
              </div>
            )}

            <div className="grid gap-2 border-t border-[#d1aa5e]/15 pt-4 text-xs leading-relaxed text-[#bfb399] sm:grid-cols-2">
              <div><span className="text-[#dfc17d]">正位关键词：</span>{card.up.keywords.join(' · ')}</div>
              <div><span className="text-[#d98b80]">逆位关键词：</span>{card.rev.keywords.join(' · ')}</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
