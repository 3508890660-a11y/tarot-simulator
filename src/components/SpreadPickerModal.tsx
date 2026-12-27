import React, { useEffect, useRef, useState } from 'react';
import { X, LayoutGrid, Check, Sparkles } from 'lucide-react';
import type { SpreadCategory, SpreadId } from '@/types/tarot';
import { SPREADS, SPREAD_CATEGORIES } from '@/data/spreads';
import { SpreadMiniDiagram } from './SpreadGeometry';

interface Props {
  open: boolean;
  currentId: SpreadId;
  onSelect: (id: SpreadId) => void;
  onClose: () => void;
}

export const SpreadPickerModal: React.FC<Props> = ({ open, currentId, onSelect, onClose }) => {
  const [cat, setCat] = useState<'all' | SpreadCategory>('all');
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    setCat('all');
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
  }, [open, onClose]);

  if (!open) return null;
  const list = SPREADS.filter((s) => cat === 'all' || s.category === cat);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-3 backdrop-blur-sm sm:p-6"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="spread-picker-title"
        className="fade-up gold-frame flex max-h-[92dvh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-[#122422] text-[#efe4cd] shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-[#d1aa5e]/20 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <LayoutGrid size={18} className="text-[#d4af61]" />
            <h3 id="spread-picker-title" className="text-lg font-semibold text-[#f5e8c9]">选择塔罗牌阵</h3>
            <span className="rounded-full bg-[#d4af61]/15 px-2 py-0.5 text-xs text-[#e8c77e]">{SPREADS.length} 种牌阵</span>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="关闭牌阵选择"
            className="flex h-11 w-11 cursor-pointer items-center justify-center rounded-full border border-[#d1aa5e]/30 text-[#d8b673] transition hover:bg-[#d1aa5e]/15 sm:h-9 sm:w-9"
          >
            <X size={18} />
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#d1aa5e]/15 px-5 py-3">
          <div className="flex flex-wrap gap-2" role="group" aria-label="按场景筛选牌阵">
            {SPREAD_CATEGORIES.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setCat(c.id)}
                className={`min-h-11 cursor-pointer rounded-full border px-3.5 py-1.5 text-xs transition sm:min-h-0 ${
                  cat === c.id
                    ? 'border-[#d4af61] bg-[#d4af61] font-semibold text-[#102220]'
                    : 'border-[#d1aa5e]/25 bg-[#0d1b19] text-[#d8ccb2] hover:border-[#d4af61]/60'
                }`}
              >
                {c.id === 'all' ? `全部 ${SPREADS.length} 种` : c.name}
              </button>
            ))}
          </div>
          <span className="text-xs text-[#bfb399]">每种牌阵拥有专属几何摆法与解读视角</span>
        </div>

        <div className="grid flex-1 grid-cols-1 gap-3 overflow-y-auto p-4 sm:grid-cols-2 sm:p-5 lg:grid-cols-3">
          {list.map((s) => {
            const selected = s.id === currentId;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => {
                  onSelect(s.id);
                  onClose();
                }}
                aria-pressed={selected}
                className={`group flex cursor-pointer gap-3 rounded-xl border p-3.5 text-left transition ${
                  selected
                    ? 'border-[#d4af61] bg-[#d4af61]/[0.12] shadow-[0_0_24px_rgba(212,175,97,0.15)]'
                    : 'border-[#d1aa5e]/20 bg-[#0d1b19] hover:border-[#d4af61]/60 hover:bg-[#102522]'
                }`}
              >
                <div className="flex shrink-0 flex-col items-center justify-center">
                  <SpreadMiniDiagram spread={s} size={84} />
                  <span className="mt-1 rounded-full bg-white/5 px-2 py-0.5 text-[10px] text-[#c8bfa4]">{s.positions.length} 张</span>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-1">
                    <span className="truncate text-[15px] font-semibold text-[#f3e4bf] group-hover:text-[#f7d98e]">{s.name}</span>
                    {selected && (
                      <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-[#d4af61] px-1.5 py-0.5 text-[10px] font-bold text-[#102220]">
                        <Check size={10} /> 当前
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 text-[11px] text-[#c8a55d]">{s.subtitle} · {s.categoryLabel}</div>
                  <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-[#bfb399]">{s.description}</p>
                  <div className="mt-2 flex items-center gap-1 text-[10px] text-[#9fc9be]">
                    <Sparkles size={10} /> {s.bestFor}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
