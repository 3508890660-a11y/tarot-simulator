import React, { useEffect, useState } from 'react';
import { X, BookOpen, PenLine, Copy, Download, Check } from 'lucide-react';
import { MarkdownLite } from './MarkdownLite';
import { downloadTextFile } from '@/lib/exportSpread';

interface Props {
  title: string;
  value: string;
  onChange?: (text: string) => void;
  onClose: () => void;
  defaultMode?: 'read' | 'edit';
  extraFooter?: React.ReactNode;
}

/** 大窗阅读 / 编辑弹窗：给长篇开题骨架、定稿与 AI 长回复充足的可读空间 */
export const TextExpandModal: React.FC<Props> = ({ title, value, onChange, onClose, defaultMode = 'read', extraFooter }) => {
  const [mode, setMode] = useState<'read' | 'edit'>(value.trim() ? defaultMode : 'edit');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/75 p-2 backdrop-blur-sm sm:p-5"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div role="dialog" aria-modal="true" aria-label="大窗阅读与编辑" className="fade-up gold-frame flex max-h-[95dvh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-[#122422] text-[#efe4cd] shadow-2xl">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#d1aa5e]/20 px-4 py-3 sm:px-6">
          <h3 className="text-sm font-bold text-[#f5e4b8] sm:text-base">{title}</h3>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-[#d1aa5e]/30 bg-[#0b1816] p-0.5" role="group" aria-label="阅读或编辑模式切换">
              <button
                type="button"
                aria-pressed={mode === 'read'}
                onClick={() => setMode('read')}
                className={`inline-flex min-h-9 cursor-pointer items-center gap-1 rounded-md px-3 py-1 text-xs font-semibold ${mode === 'read' ? 'bg-[#d4af61] text-[#102220]' : 'text-[#d8ccb2]'}`}
              >
                <BookOpen size={12} /> 舒适阅读
              </button>
              {onChange && (
                <button
                  type="button"
                  aria-pressed={mode === 'edit'}
                  onClick={() => setMode('edit')}
                  className={`inline-flex min-h-9 cursor-pointer items-center gap-1 rounded-md px-3 py-1 text-xs font-semibold ${mode === 'edit' ? 'bg-[#d4af61] text-[#102220]' : 'text-[#d8ccb2]'}`}
                >
                  <PenLine size={12} /> 直接编辑
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={async () => { try { await navigator.clipboard.writeText(value); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* ignore */ } }}
              className="inline-flex min-h-9 cursor-pointer items-center gap-1 rounded-lg border border-white/15 px-2.5 py-1 text-xs text-[#d8ccb2] hover:bg-white/5"
            >
              {copied ? <Check size={12} /> : <Copy size={12} />} {copied ? '已复制' : '复制'}
            </button>
            <button
              type="button"
              onClick={() => downloadTextFile(value, `${title.replace(/[\\/:*?"<>|]/g, '_')}.md`, 'text/markdown;charset=utf-8')}
              className="inline-flex min-h-9 cursor-pointer items-center gap-1 rounded-lg border border-white/15 px-2.5 py-1 text-xs text-[#d8ccb2] hover:bg-white/5"
            >
              <Download size={12} /> 下载 .md
            </button>
            <button type="button" onClick={onClose} aria-label="关闭大窗" className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-[#d1aa5e]/30 text-[#d8b673] hover:bg-[#d1aa5e]/15">
              <X size={16} />
            </button>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-hidden bg-[#0c1917] p-3 sm:p-6">
          {mode === 'read' ? (
            <div className="h-[62dvh] overflow-y-auto rounded-xl bg-[#091512] p-4 leading-8 sm:p-8">
              <div className="mx-auto max-w-3xl">
                {value.trim() ? <MarkdownLite text={value} className="!text-[15px] !leading-8" /> : <p className="text-sm text-[#8f8672]">（内容为空）</p>}
              </div>
            </div>
          ) : (
            <textarea
              aria-label="放大文本编辑框"
              value={value}
              onChange={(e) => onChange?.(e.target.value)}
              className="h-[62dvh] w-full rounded-xl border border-[#d1aa5e]/30 bg-[#091512] p-4 font-mono text-sm leading-7 text-[#f5ead2] focus:border-[#d4af61] focus:outline-none sm:p-6"
              placeholder="在这里舒适地编辑长文本……"
            />
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#d1aa5e]/20 bg-[#122422] px-4 py-3 sm:px-6">
          <span className="text-[11px] text-[#9c927c]">{onChange ? '编辑内容实时自动保存到当前作品' : '只读查看'} · 共 {value.length} 字符</span>
          <div className="flex flex-wrap items-center gap-2">
            {extraFooter}
            <button type="button" onClick={onClose} className="min-h-10 cursor-pointer rounded-lg bg-[#d4af61] px-5 py-1.5 text-xs font-bold text-[#102220] hover:bg-[#e5c275]">完成</button>
          </div>
        </div>
      </div>
    </div>
  );
};
