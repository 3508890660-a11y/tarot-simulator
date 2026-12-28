import React, { useEffect } from 'react';
import { X } from 'lucide-react';

export const cardCls = 'rounded-2xl border border-[#d1aa5e]/25 bg-[#122422] p-4 shadow-sm';
export const btnPrimary = 'min-h-11 cursor-pointer rounded-xl bg-[#d4af61] px-4 py-2.5 text-sm font-bold text-[#102220] active:scale-[0.98] transition disabled:opacity-45';
export const btnSecondary = 'min-h-11 cursor-pointer rounded-xl border border-[#d1aa5e]/35 bg-[#0f2421] px-3.5 py-2.5 text-xs text-[#f0d38d] active:scale-[0.98] transition disabled:opacity-45';
export const btnMint = 'min-h-11 cursor-pointer rounded-xl border border-[#8fd3c8]/40 bg-[#102825] px-3.5 py-2.5 text-xs text-[#bfece2] active:scale-[0.98] transition disabled:opacity-45';
export const inputCls = 'w-full rounded-xl border border-[#d1aa5e]/25 bg-[#091815] px-3 py-2.5 text-[15px] text-[#f3e4bf] outline-none focus:border-[#d4af61] placeholder:text-[#8f8672]';
export const labelCls = 'mb-1 block text-xs font-medium text-[#bfb399]';

export const BottomSheet: React.FC<{
  open: boolean;
  title: string;
  onClose: () => void;
  closeAria?: string;
  children: React.ReactNode;
}> = ({ open, title, onClose, closeAria = '关闭底部弹层', children }) => {
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 backdrop-blur-[2px] sm:items-center sm:p-4" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="fade-up flex max-h-[88dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl border-t border-[#d4af61]/40 bg-[#102220] pb-[env(safe-area-inset-bottom)] shadow-2xl sm:rounded-3xl sm:border"
      >
        <div className="mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full bg-[#d4af61]/40" />
        <div className="flex items-center justify-between gap-2 border-b border-[#d1aa5e]/15 px-4 py-3">
          <h3 className="text-base font-bold text-[#f5e4b8]">{title}</h3>
          <button type="button" onClick={onClose} aria-label={closeAria} className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border border-white/10 text-[#d8ccb2] active:bg-white/10">
            <X size={18} />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-4">{children}</div>
      </div>
    </div>
  );
};

export const Toast: React.FC<{ text: string }> = ({ text }) => {
  if (!text) return null;
  return (
    <div role="status" className="fixed bottom-24 left-1/2 z-[80] w-[88vw] max-w-sm -translate-x-1/2 rounded-2xl border border-[#8fd3c8]/45 bg-[#0f2823]/95 px-4 py-3 text-center text-xs leading-relaxed text-[#c9f2ea] shadow-2xl backdrop-blur">
      {text}
    </div>
  );
};

