import React, { useState } from 'react';
import { Maximize2, BookOpen, PenLine, Lock } from 'lucide-react';
import { MarkdownLite } from './MarkdownLite';
import { TextExpandModal } from './TextExpandModal';

interface Props {
  title: string;
  value: string;
  onChange: (text: string) => void;
  placeholder?: string;
  badge?: string;
}

/** 已定稿骨架卡片：默认舒适阅读视图，可内联编辑或打开大窗阅读/编辑 */
export const LockedSummaryCard: React.FC<Props> = ({ title, value, onChange, placeholder, badge }) => {
  const [mode, setMode] = useState<'read' | 'edit'>('read');
  const [expand, setExpand] = useState(false);

  return (
    <div className="space-y-2.5 rounded-xl border border-[#d4af61]/35 bg-[#122520] p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-bold text-[#f2d892]">
          <Lock size={12} className="text-[#d4af61]" /> {title}
          {badge && <span className="rounded bg-[#d4af61]/15 px-1.5 py-0.5 text-[10px] font-normal text-[#e8c77e]">{badge}</span>}
        </div>
        <div className="flex items-center gap-1.5">
          <div className="inline-flex rounded-md border border-[#d1aa5e]/25 bg-[#0b1816] p-0.5">
            <button
              type="button"
              aria-pressed={mode === 'read'}
              onClick={() => setMode('read')}
              className={`inline-flex cursor-pointer items-center gap-1 rounded px-2 py-0.5 text-[11px] ${mode === 'read' ? 'bg-[#d4af61]/25 text-[#f2d892]' : 'text-[#bfb399]'}`}
            >
              <BookOpen size={10} /> 阅读
            </button>
            <button
              type="button"
              aria-pressed={mode === 'edit'}
              onClick={() => setMode('edit')}
              className={`inline-flex cursor-pointer items-center gap-1 rounded px-2 py-0.5 text-[11px] ${mode === 'edit' ? 'bg-[#d4af61]/25 text-[#f2d892]' : 'text-[#bfb399]'}`}
            >
              <PenLine size={10} /> 编辑
            </button>
          </div>
          <button
            type="button"
            onClick={() => setExpand(true)}
            aria-label={`大窗阅读编辑-${title}`}
            title="在大窗口中舒适阅读或编辑"
            className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-[#8fd3c8]/35 bg-[#8fd3c8]/10 px-2 py-1 text-[11px] text-[#bfece2] hover:bg-[#8fd3c8]/20"
          >
            <Maximize2 size={11} /> 放大
          </button>
        </div>
      </div>

      {mode === 'read' ? (
        <div
          onClick={() => setExpand(true)}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => { if (e.key === 'Enter') setExpand(true); }}
          title="点击展开大窗阅读/编辑"
          className="min-h-[110px] max-h-72 cursor-pointer overflow-y-auto rounded-lg bg-[#091512] p-3 text-[13px] leading-7 transition hover:border-[#d4af61]/40"
        >
          {value.trim() ? <MarkdownLite text={value} className="!text-[13px] !leading-7" /> : <p className="text-xs text-[#8f8672]">{placeholder || '（暂无定稿内容，点击此处直接输入或生成后采纳）'}</p>}
        </div>
      ) : (
        <textarea
          aria-label={`内联编辑-${title}`}
          rows={8}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className="w-full rounded-lg border border-[#d1aa5e]/25 bg-[#091512] p-3 text-xs leading-relaxed text-[#f1e7d1] focus:border-[#d4af61] focus:outline-none"
        />
      )}

      {expand && (
        <TextExpandModal
          title={title}
          value={value}
          onChange={onChange}
          onClose={() => setExpand(false)}
        />
      )}
    </div>
  );
};
