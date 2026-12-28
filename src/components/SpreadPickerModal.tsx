import React, { useEffect, useRef, useState } from 'react';
import { X, LayoutGrid, Check, Sparkles, Plus, PenLine, Trash2 } from 'lucide-react';
import type { SpreadCategory, SpreadDef, SpreadId } from '@/types/tarot';
import { SPREADS, SPREAD_CATEGORIES } from '@/data/spreads';
import { SpreadMiniDiagram } from './SpreadGeometry';

interface Props {
  open: boolean;
  currentId: SpreadId;
  customSpreads?: SpreadDef[];
  onSelect: (id: SpreadId) => void;
  onClose: () => void;
  onCreateCustom?: () => void;
  onEditCustom?: (spread: SpreadDef) => void;
  onDeleteCustom?: (id: string) => void;
}

export const SpreadPickerModal: React.FC<Props> = ({
  open,
  currentId,
  customSpreads = [],
  onSelect,
  onClose,
  onCreateCustom,
  onEditCustom,
  onDeleteCustom,
}) => {
  const [cat, setCat] = useState<'all' | SpreadCategory>('all');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  const customIds = new Set(customSpreads.map((s) => s.id));
  const allSpreads = [...customSpreads, ...SPREADS.filter((s) => !customIds.has(s.id))];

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
  const list = cat === 'all' ? allSpreads : cat === 'custom' ? customSpreads : allSpreads.filter((s) => s.category === cat);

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
        <div className="flex items-center justify-between gap-3 border-b border-[#d1aa5e]/20 px-5 py-4">
          <div className="flex flex-wrap items-center gap-2.5">
            <LayoutGrid size={18} className="text-[#d4af61]" />
            <h3 id="spread-picker-title" className="text-lg font-semibold text-[#f5e8c9]">选择塔罗牌阵</h3>
            <span className="rounded-full bg-[#d4af61]/15 px-2 py-0.5 text-xs text-[#e8c77e]">{allSpreads.length} 种牌阵</span>
            {onCreateCustom && (
              <button
                type="button"
                aria-label="新建我的牌阵"
                onClick={() => { onCreateCustom(); onClose(); }}
                className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-[#8fd3c8]/15 px-2.5 py-1 text-xs text-[#bfece2] transition hover:bg-[#8fd3c8]/25"
              >
                <Plus size={12} /> 新建我的牌阵
              </button>
            )}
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
                onClick={() => { setCat(c.id); setConfirmDeleteId(null); }}
                className={`min-h-11 cursor-pointer rounded-full border px-3.5 py-1.5 text-xs transition sm:min-h-0 ${
                  cat === c.id
                    ? 'border-[#d4af61] bg-[#d4af61] font-semibold text-[#102220]'
                    : c.id === 'custom'
                      ? 'border-[#8fd3c8]/40 bg-[#8fd3c8]/10 text-[#bfece2] hover:border-[#8fd3c8]/80'
                      : 'border-[#d1aa5e]/25 bg-[#0d1b19] text-[#d8ccb2] hover:border-[#d4af61]/60'
                }`}
              >
                {c.id === 'all' ? `全部 ${allSpreads.length} 种` : c.id === 'custom' ? `我的牌阵${customSpreads.length ? ` ${customSpreads.length}` : ''}` : c.name}
              </button>
            ))}
          </div>
          <span className="text-xs text-[#bfb399]">内置 25 种 + 自定义「我的牌阵」，均支持抽牌、导出与 AI 解析</span>
        </div>

        {list.length === 0 ? (
          <div className="py-14 text-center">
            <p className="text-sm text-[#d8ccb2]">还没有「我的牌阵」。新建空白牌阵自由设计，或从内置 25 种牌阵复制模板后改坐标与牌位含义。</p>
            {onCreateCustom && (
              <button type="button" onClick={() => { onCreateCustom(); onClose(); }} className="mt-4 cursor-pointer rounded-lg bg-[#d4af61] px-4 py-2 text-xs font-bold text-[#102220]">
                + 新建第一个自定义牌阵
              </button>
            )}
          </div>
        ) : (
          <div className="grid flex-1 grid-cols-1 gap-3 overflow-y-auto p-4 sm:grid-cols-2 sm:p-5 lg:grid-cols-3">
            {list.map((s) => {
              const selected = s.id === currentId;
              const isCustom = customIds.has(s.id) || s.category === 'custom';
              return (
                <div
                  key={s.id}
                  className={`group flex flex-col rounded-xl border transition ${
                    selected
                      ? 'border-[#d4af61] bg-[#d4af61]/[0.12] shadow-[0_0_24px_rgba(212,175,97,0.15)]'
                      : isCustom
                        ? 'border-[#8fd3c8]/35 bg-[#0d1f1c] hover:border-[#8fd3c8]/75'
                        : 'border-[#d1aa5e]/20 bg-[#0d1b19] hover:border-[#d4af61]/60 hover:bg-[#102522]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmDeleteId(null);
                      onSelect(s.id);
                      onClose();
                    }}
                    aria-pressed={selected}
                    className="flex flex-1 cursor-pointer gap-3 p-3.5 text-left"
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
                  {isCustom && onEditCustom && onDeleteCustom && (
                    <div className="flex items-center justify-between border-t border-white/10 px-3 py-1.5 text-[11px]">
                      <span className="text-[10px] text-[#9cc9c0]">我的自定义牌阵</span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          aria-label={`编辑自定义牌阵-${s.name}`}
                          onClick={() => { onEditCustom(s); onClose(); }}
                          className="inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[#bfece2] hover:bg-[#8fd3c8]/10"
                        >
                          <PenLine size={11} /> 编辑
                        </button>
                        {confirmDeleteId === s.id ? (
                          <>
                            <button type="button" aria-label={`确认删除牌阵-${s.name}`} onClick={() => { onDeleteCustom(s.id); setConfirmDeleteId(null); }} className="cursor-pointer rounded bg-[#9d3d30] px-1.5 py-0.5 text-white">确认删</button>
                            <button type="button" onClick={() => setConfirmDeleteId(null)} className="cursor-pointer text-[#bfb399]">取消</button>
                          </>
                        ) : (
                          <button
                            type="button"
                            aria-label={`删除自定义牌阵-${s.name}`}
                            onClick={() => setConfirmDeleteId(s.id)}
                            className="inline-flex cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[#f0a39a] hover:bg-[#d96d5f]/10"
                          >
                            <Trash2 size={11} /> 删除
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
