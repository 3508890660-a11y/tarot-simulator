import React, { useMemo, useState } from 'react';
import { Wand2, ChevronDown, ChevronUp, Check, Sparkles, Info } from 'lucide-react';
import type { CreativeProject } from '@/types/creative';
import { detectSmartBlocks, applySmartBlocksToPatch, isBlockAlreadyInTarget, type FillMode } from '@/lib/smartFill';

interface Props {
  text: string;
  project: CreativeProject;
  onPatch: (patch: Partial<CreativeProject>) => void;
  showNotice?: (msg: string) => void;
}

/** 彩色识别 API 输出中对应工作台区块，支持单块/一键全部填入 */
export const SmartFillPanel: React.FC<Props> = ({ text, project, onPatch, showNotice }) => {
  const [open, setOpen] = useState(true);
  const [fillMode, setFillMode] = useState<FillMode>('merge');
  const [lastApplied, setLastApplied] = useState<string[]>([]);

  const blocks = useMemo(() => detectSmartBlocks(text, project), [text, project]);

  if (!text || !text.trim()) return null;

  const notify = (msg: string) => { showNotice?.(msg); };

  const handleOne = (blockId: string) => {
    const target = blocks.find((b) => b.id === blockId);
    if (!target) return;
    const { patch } = applySmartBlocksToPatch(project, [target], fillMode);
    onPatch(patch);
    setLastApplied((prev) => (prev.includes(target.targetLabel) ? prev : [...prev, target.targetLabel]));
    notify(`已${fillMode === 'merge' ? '合并写入' : '覆盖写入'}到「${target.targetLabel}」`);
  };

  const handleAll = () => {
    const { patch, appliedLabels } = applySmartBlocksToPatch(project, blocks, fillMode);
    onPatch(patch);
    setLastApplied(appliedLabels);
    notify(`已一键填入 ${blocks.length} 处工作台内容（${appliedLabels.slice(0, 5).join('、')}${appliedLabels.length > 5 ? ' 等' : ''}）`);
  };

  if (blocks.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-white/15 bg-black/15 px-3 py-2 text-[11px] leading-relaxed text-[#a99e84]" data-smartfill-empty="true">
        <span className="flex items-start gap-1.5">
          <Info size={12} className="mt-0.5 shrink-0 text-[#8f8672]" />
          <span>未识别到可一键填充的目标区块。在提示词里让 AI 用同名标题分段（如 <code>### 核心动力与稀缺资源</code>、<code>### 空间与场景地图</code>、<code>## 世界总纲</code>、<code>## 世界铁律与禁忌</code>）就会出现彩色标识卡片。</span>
        </span>
      </div>
    );
  }

  return (
    <div className="space-y-2.5 rounded-xl border border-[#d4af61]/30 bg-[#0d1f1c] p-3" data-smartfill-panel="true">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className="flex cursor-pointer items-center gap-1.5 text-xs font-bold text-[#f2d892] hover:underline"
        >
          <Sparkles size={13} className="text-[#8fd3c8]" />
          智能识别填充 · 发现 {blocks.length} 处可写入工作台的区块
          {open ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
        </button>
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="inline-flex rounded-md border border-white/15 bg-black/30 p-0.5 text-[10px]">
            <button
              type="button"
              aria-label="填充方式-合并不重复"
              onClick={() => setFillMode('merge')}
              className={`cursor-pointer rounded px-2 py-1 ${fillMode === 'merge' ? 'bg-[#8fd3c8]/20 font-bold text-[#bfece2]' : 'text-[#bfb399]'}`}
            >
              合并（不重复）
            </button>
            <button
              type="button"
              aria-label="填充方式-覆盖原位置"
              onClick={() => setFillMode('replace')}
              className={`cursor-pointer rounded px-2 py-1 ${fillMode === 'replace' ? 'bg-[#e6b84c]/25 font-bold text-[#f5d88b]' : 'text-[#bfb399]'}`}
            >
              覆盖原位置
            </button>
          </div>
          <button
            type="button"
            data-action="smartfill-all"
            onClick={handleAll}
            className="inline-flex cursor-pointer items-center gap-1 rounded-md bg-[#d4af61] px-2.5 py-1.5 text-[11px] font-bold text-[#102220] hover:bg-[#e5c275]"
          >
            <Wand2 size={12} /> 一键全部填入（{blocks.length} 处）
          </button>
        </div>
      </div>

      {open && (
        <>
          <p className="text-[10px] leading-relaxed text-[#9cc9c0]">
            左侧颜色条与徽标代表这段文字将被写入的工作台位置；「合并」模式下非空位置追加内容（规则列表按行去重），「覆盖」则直接替换原位置内容。
          </p>
          <div className="space-y-2">
            {blocks.map((b) => {
              const already = isBlockAlreadyInTarget(b, project);
              return (
                <div
                  key={b.id}
                  data-smart-block={b.targetKey}
                  className="rounded-lg border border-white/10 bg-black/25 p-2.5 transition"
                  style={{ borderLeft: `4px solid ${b.color}` }}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className="rounded px-2 py-0.5 text-[10px] font-bold"
                        style={{ backgroundColor: `${b.color}26`, color: b.color, border: `1px solid ${b.color}55` }}
                        data-target-badge={b.targetKey}
                      >
                        → 工作台：{b.targetLabel}
                      </span>
                      <span className="text-[10px] text-[#8f8672]">原文标题：{b.heading.slice(0, 28)}</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {already && (
                        <span className="inline-flex items-center gap-0.5 text-[10px] text-[#7ee2b8]"><Check size={10} /> 已在目标中</span>
                      )}
                      <button
                        type="button"
                        data-action="smartfill-one"
                        onClick={() => handleOne(b.id)}
                        className="cursor-pointer rounded px-2 py-1 text-[11px] font-semibold transition hover:brightness-110"
                        style={{ backgroundColor: `${b.color}22`, color: b.color, border: `1px solid ${b.color}60` }}
                      >
                        填入「{b.shortLabel}」
                      </button>
                    </div>
                  </div>
                  <p className="mt-1.5 max-h-28 overflow-y-auto whitespace-pre-wrap break-words text-xs leading-relaxed text-[#e8e0cf]">{b.content}</p>
                </div>
              );
            })}
          </div>
          {lastApplied.length > 0 && (
            <p className="text-[10px] text-[#7ee2b8]" role="status" data-smartfill-last-status="true">
              ✓ 最近已写入：{lastApplied.join('、')}（上方设定面板与提示词已同步更新）
            </p>
          )}
        </>
      )}
    </div>
  );
};
