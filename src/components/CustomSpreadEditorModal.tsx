import React, { useEffect, useRef, useState } from 'react';
import { X, Plus, Trash2, ArrowUp, ArrowDown, LayoutGrid, Copy, Save, RotateCcw } from 'lucide-react';
import type { SpreadDef } from '@/types/tarot';
import { SPREADS } from '@/data/spreads';
import {
  MAX_CUSTOM_POSITIONS, MIN_CUSTOM_POSITIONS, appendCustomPosition, moveCustomPositionOrder,
  removeCustomPosition, toCustomSpread,
} from '@/lib/customSpreads';
import { SpreadMiniDiagram } from './SpreadGeometry';

interface Props {
  initialDraft: SpreadDef;
  onSave: (draft: SpreadDef, saveAsNew: boolean) => void;
  onClose: () => void;
}

interface DragState {
  posId: string;
  startClientX: number;
  startClientY: number;
  origX: number;
  origY: number;
}

function presetPositions(spread: SpreadDef, kind: 'row' | 'grid' | 'circle'): SpreadDef {
  const n = spread.positions.length;
  if (!n) return spread;
  const positions = spread.positions.map((p, i) => {
    let x = p.x, y = p.y;
    if (kind === 'row') {
      x = n === 1 ? 50 : Math.round((14 + (i * 72) / (n - 1)) * 10) / 10;
      y = 50;
    } else if (kind === 'grid') {
      const cols = n <= 4 ? (n <= 2 ? n : 2) : n <= 9 ? 3 : 4;
      const rows = Math.ceil(n / cols);
      const col = i % cols;
      const row = Math.floor(i / cols);
      x = Math.round(((col + 1) * 100) / (cols + 1));
      y = Math.round(14 + ((row + 0.5) * 72) / rows);
    } else {
      const angle = (Math.PI * 2 * i) / n - Math.PI / 2;
      x = Math.round((50 + Math.cos(angle) * 32) * 10) / 10;
      y = Math.round((50 + Math.sin(angle) * 30) * 10) / 10;
    }
    return { ...p, x, y };
  });
  return { ...spread, positions };
}

export const CustomSpreadEditorModal: React.FC<Props> = ({ initialDraft, onSave, onClose }) => {
  const [draft, setDraft] = useState<SpreadDef>(() => ({ ...initialDraft, positions: initialDraft.positions.map((p) => ({ ...p })) }));
  const [selectedId, setSelectedId] = useState<string>(initialDraft.positions[0]?.id || '');
  const [error, setError] = useState('');
  const [templateId, setTemplateId] = useState(SPREADS[0]?.id || 'three');
  const boardRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragState | null>(null);

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !dragRef.current) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  const selectedIndex = Math.max(0, draft.positions.findIndex((p) => p.id === selectedId));
  const selected = draft.positions[selectedIndex] || draft.positions[0];

  const updatePos = (posId: string, patch: Partial<{ name: string; hint: string; x: number; y: number }>) => {
    setDraft((prev) => ({ ...prev, positions: prev.positions.map((p) => (p.id === posId ? { ...p, ...patch } : p)) }));
  };

  const clampPct = (v: number, min: number, max: number) => Math.round(Math.max(min, Math.min(max, v)) * 10) / 10;

  const handleSaveClick = (saveAsNew: boolean) => {
    const cleanName = draft.name.trim();
    if (!cleanName) {
      setError('牌阵名称不能为空，请填写后再保存。');
      return;
    }
    if (!draft.positions.length) {
      setError('至少需要保留 1 个牌位。');
      return;
    }
    setError('');
    onSave({ ...draft, name: cleanName }, saveAsNew);
  };

  const previewHeight = Math.round(draft.boardHeight * 0.72);
  const boxW = Math.max(44, Math.round(draft.cardWidth * 0.62));
  const boxH = Math.round(boxW * 1.55);

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/75 p-2 backdrop-blur-sm sm:p-5" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="自定义牌阵编辑器"
        className="fade-up gold-frame flex max-h-[94dvh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl bg-[#0f201d] text-[#efe4cd] shadow-2xl"
      >
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#d1aa5e]/20 bg-[#122825] px-4 py-3 sm:px-5">
          <div className="flex items-center gap-2">
            <LayoutGrid size={18} className="text-[#d4af61]" />
            <h3 className="text-base font-bold text-[#f5e8c9] sm:text-lg">自定义牌阵编辑器 · 我的牌阵</h3>
            <span className="rounded-full bg-[#d4af61]/15 px-2 py-0.5 text-[10px] text-[#e8c77e]">{draft.positions.length} 个牌位（顺序即抽牌顺序）</span>
          </div>
          <button type="button" onClick={onClose} aria-label="关闭自定义牌阵编辑器" className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-[#d1aa5e]/30 text-[#d8b673] hover:bg-[#d1aa5e]/15">
            <X size={16} />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
          {/* Meta */}
          <div className="grid grid-cols-1 gap-3 rounded-xl border border-[#d1aa5e]/20 bg-[#122825] p-3.5 md:grid-cols-2">
            <label className="block text-xs text-[#bfb399]">
              <span className="mb-1 block font-semibold text-[#f0d38d]">牌阵名称（必填）</span>
              <input type="text" aria-label="自定义牌阵名称" value={draft.name} onChange={(e) => { setDraft({ ...draft, name: e.target.value }); if (e.target.value.trim()) setError(''); }} maxLength={50} placeholder="例如：灵感三问、职场站队五牌阵" className="w-full rounded-lg border border-[#d1aa5e]/30 bg-[#0b1816] px-3 py-2 text-sm text-[#f3e4bf] outline-none focus:border-[#d4af61]" />
            </label>
            <label className="block text-xs text-[#bfb399]">
              <span className="mb-1 block font-semibold text-[#f0d38d]">适用场景一句话（会显示在牌阵库与 AI 提示里）</span>
              <input type="text" aria-label="自定义牌阵适用场景" value={draft.bestFor} onChange={(e) => setDraft({ ...draft, bestFor: e.target.value })} maxLength={120} placeholder="例如：选题卡壳时的破局点排查" className="w-full rounded-lg border border-[#d1aa5e]/30 bg-[#0b1816] px-3 py-2 text-sm text-[#f3e4bf] outline-none focus:border-[#d4af61]" />
            </label>
            <label className="block text-xs text-[#bfb399] md:col-span-2">
              <span className="mb-1 block font-semibold text-[#f0d38d]">牌阵说明</span>
              <textarea aria-label="自定义牌阵说明" rows={2} value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} maxLength={600} className="w-full rounded-lg border border-[#d1aa5e]/30 bg-[#0b1816] px-3 py-2 text-xs leading-relaxed text-[#efe4cd] outline-none focus:border-[#d4af61]" />
            </label>
            <label className="flex items-center justify-between gap-3 text-xs text-[#bfb399]">
              <span>桌面画布高度 <b className="text-[#f0d38d]">{draft.boardHeight}px</b></span>
              <input type="range" min={420} max={1000} step={20} value={draft.boardHeight} aria-label="牌布画布高度" onChange={(e) => setDraft({ ...draft, boardHeight: Number(e.target.value) })} className="w-44 cursor-pointer accent-[#d4af61]" />
            </label>
            <label className="flex items-center justify-between gap-3 text-xs text-[#bfb399]">
              <span>牌位卡片大小 <b className="text-[#f0d38d]">{draft.cardWidth}px</b></span>
              <input type="range" min={70} max={130} step={2} value={draft.cardWidth} aria-label="牌位卡片大小" onChange={(e) => setDraft({ ...draft, cardWidth: Number(e.target.value) })} className="w-44 cursor-pointer accent-[#d4af61]" />
            </label>
          </div>

          {/* Toolbar: presets + template clone */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#d1aa5e]/15 bg-[#0b1816] px-3 py-2 text-xs text-[#bfb399]">
            <div className="flex flex-wrap items-center gap-2">
              <span>快速排布：</span>
              <button type="button" aria-label="一键横排牌位" onClick={() => setDraft((d) => presetPositions(d, 'row'))} className="cursor-pointer rounded-md border border-white/15 px-2 py-1 hover:border-[#d4af61]/60">横排</button>
              <button type="button" aria-label="一键网格排列" onClick={() => setDraft((d) => presetPositions(d, 'grid'))} className="cursor-pointer rounded-md border border-white/15 px-2 py-1 hover:border-[#d4af61]/60">网格</button>
              <button type="button" aria-label="一键圆环排列" onClick={() => setDraft((d) => presetPositions(d, 'circle'))} className="cursor-pointer rounded-md border border-white/15 px-2 py-1 hover:border-[#d4af61]/60">圆环</button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span>从内置牌阵复制模板：</span>
              <select aria-label="内置牌阵模板选择" value={templateId} onChange={(e) => setTemplateId(e.target.value)} className="rounded-md border border-[#d1aa5e]/30 bg-[#0f201d] px-2 py-1 text-xs text-[#f3e4bf]">
                {SPREADS.map((s) => <option key={s.id} value={s.id}>{s.name}（{s.positions.length}张）</option>)}
              </select>
              <button
                type="button"
                aria-label="载入内置牌阵模板"
                onClick={() => {
                  const tpl = SPREADS.find((s) => s.id === templateId);
                  if (!tpl) return;
                  const next = toCustomSpread(tpl, draft.id, draft.name);
                  setDraft(next);
                  setSelectedId(next.positions[0]?.id || '');
                }}
                className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-[#8fd3c8]/35 px-2 py-1 text-[#bfece2] hover:bg-[#8fd3c8]/10"
              >
                <Copy size={11} /> 复制模板替换当前牌位
              </button>
            </div>
          </div>

          {/* Board + selected position inspector */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_300px]">
            <div>
              <p className="mb-1.5 text-xs text-[#bfb399]">在牌布上<strong className="text-[#f0d38d]">按住拖动牌位</strong>即可改坐标；点击牌位可在右侧精修；也可键盘方向键微调（Shift 步进 5%）。</p>
              <div
                ref={boardRef}
                data-custom-board="true"
                className="relative w-full overflow-hidden rounded-2xl border border-[#d4af61]/35 bg-[radial-gradient(circle_at_50%_45%,rgba(212,175,97,0.12),rgba(9,24,21,0.96)_70%)]"
                style={{ height: previewHeight }}
              >
                <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
                  {draft.positions.slice(0, -1).map((p, i) => {
                    const next = draft.positions[i + 1];
                    return <line key={p.id} x1={p.x} y1={p.y} x2={next.x} y2={next.y} stroke="#d4af61" strokeWidth="1.2" strokeDasharray="4 5" vectorEffect="non-scaling-stroke" opacity="0.35" />;
                  })}
                </svg>
                {draft.positions.map((pos, i) => {
                  const isSel = pos.id === selectedId;
                  return (
                    <div
                      key={pos.id}
                      data-editor-pos={pos.id}
                      role="button"
                      tabIndex={0}
                      aria-label={`牌位${i + 1}${pos.name}`}
                      aria-pressed={isSel}
                      onClick={() => setSelectedId(pos.id)}
                      onKeyDown={(e) => {
                        const step = e.shiftKey ? 5 : 1;
                        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                          e.preventDefault();
                          const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
                          const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
                          updatePos(pos.id, { x: clampPct(pos.x + dx, 6, 94), y: clampPct(pos.y + dy, 8, 92) });
                        }
                      }}
                      onPointerDown={(e) => {
                        if (e.button !== 0) return;
                        setSelectedId(pos.id);
                        try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignore */ }
                        dragRef.current = { posId: pos.id, startClientX: e.clientX, startClientY: e.clientY, origX: pos.x, origY: pos.y };
                        e.preventDefault();
                      }}
                      onPointerMove={(e) => {
                        const d = dragRef.current;
                        if (!d || d.posId !== pos.id) return;
                        if (Math.abs(e.clientX - d.startClientX) < 2 && Math.abs(e.clientY - d.startClientY) < 2) return;
                        const rect = boardRef.current?.getBoundingClientRect();
                        if (!rect || rect.width <= 0 || rect.height <= 0) return;
                        const nx = clampPct(d.origX + ((e.clientX - d.startClientX) / rect.width) * 100, 6, 94);
                        const ny = clampPct(d.origY + ((e.clientY - d.startClientY) / rect.height) * 100, 8, 92);
                        updatePos(pos.id, { x: nx, y: ny });
                      }}
                      onPointerUp={(e) => {
                        try { if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
                        dragRef.current = null;
                      }}
                      onPointerCancel={() => { dragRef.current = null; }}
                      style={{ left: `${pos.x}%`, top: `${pos.y}%`, width: boxW, minHeight: boxH }}
                      className={`absolute flex -translate-x-1/2 -translate-y-1/2 cursor-move touch-none select-none flex-col items-center justify-center rounded-xl border p-1.5 text-center shadow-lg transition-shadow ${isSel ? 'z-20 border-[#f2d892] bg-[#213d36] ring-2 ring-[#d4af61]/70' : 'z-10 border-[#d1aa5e]/45 bg-[#102420] hover:border-[#d4af61]'}`}
                    >
                      <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#d4af61] font-display text-[11px] font-bold text-[#102220]">{i + 1}</span>
                      <span className="mt-1 line-clamp-2 text-[11px] font-semibold leading-tight text-[#f3e4bf]">{pos.name}</span>
                      <span className="mt-0.5 font-mono text-[9px] text-[#9cc9c0]">{Math.round(pos.x)},{Math.round(pos.y)}</span>
                    </div>
                  );
                })}
              </div>
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  aria-label="添加牌位"
                  disabled={draft.positions.length >= MAX_CUSTOM_POSITIONS}
                  onClick={() => {
                    const next = appendCustomPosition(draft);
                    setDraft(next);
                    const added = next.positions[next.positions.length - 1];
                    if (added) setSelectedId(added.id);
                  }}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[#d4af61] px-3 py-1.5 text-xs font-bold text-[#102220] transition hover:bg-[#e5c275] disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Plus size={14} /> 添加牌位（{draft.positions.length}/{MAX_CUSTOM_POSITIONS}）
                </button>
                <span className="text-[11px] text-[#9c927c]">提示：移动端窄屏会自动排成整齐网格，桌面端与 PNG 导出严格按坐标摆放。</span>
              </div>
            </div>

            {/* Selected position inspector */}
            {selected && (
              <div className="space-y-3 self-start rounded-xl border border-[#d1aa5e]/25 bg-[#122825] p-3.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-[#f0d38d]">当前选中 · 牌位 {selectedIndex + 1}</span>
                  <button type="button" aria-label="删除当前选中牌位" disabled={draft.positions.length <= MIN_CUSTOM_POSITIONS} onClick={() => { const next = removeCustomPosition(draft, selected.id); setDraft(next); setSelectedId(next.positions[0]?.id || ''); }} className="inline-flex cursor-pointer items-center gap-1 rounded border border-[#d96d5f]/40 px-2 py-1 text-[#f0a39a] hover:bg-[#d96d5f]/10 disabled:opacity-35">
                    <Trash2 size={11} /> 删除
                  </button>
                </div>
                <label className="block text-[#bfb399]">
                  <span className="mb-1 block">牌位名称</span>
                  <input type="text" aria-label="当前牌位名称" value={selected.name} onChange={(e) => updatePos(selected.id, { name: e.target.value })} maxLength={40} className="w-full rounded-lg border border-[#d1aa5e]/30 bg-[#0b1816] px-2.5 py-1.5 text-sm text-[#f3e4bf] outline-none focus:border-[#d4af61]" />
                </label>
                <label className="block text-[#bfb399]">
                  <span className="mb-1 block">牌位含义 / 这一张牌回答的问题（会进入解读与 AI 提示词）</span>
                  <textarea aria-label="当前牌位含义" rows={4} value={selected.hint} onChange={(e) => updatePos(selected.id, { hint: e.target.value })} maxLength={500} className="w-full rounded-lg border border-[#d1aa5e]/30 bg-[#0b1816] px-2.5 py-1.5 text-xs leading-relaxed text-[#efe4cd] outline-none focus:border-[#d4af61]" />
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label className="block text-[#bfb399]">
                    <span className="mb-1 block">横向 X %</span>
                    <input type="number" min={6} max={94} step={1} aria-label="当前牌位X坐标" value={selected.x} onChange={(e) => updatePos(selected.id, { x: clampPct(Number(e.target.value), 6, 94) })} className="w-full rounded-lg border border-[#d1aa5e]/30 bg-[#0b1816] px-2 py-1.5 font-mono text-xs text-[#f3e4bf]" />
                  </label>
                  <label className="block text-[#bfb399]">
                    <span className="mb-1 block">纵向 Y %</span>
                    <input type="number" min={8} max={92} step={1} aria-label="当前牌位Y坐标" value={selected.y} onChange={(e) => updatePos(selected.id, { y: clampPct(Number(e.target.value), 8, 92) })} className="w-full rounded-lg border border-[#d1aa5e]/30 bg-[#0b1816] px-2 py-1.5 font-mono text-xs text-[#f3e4bf]" />
                  </label>
                </div>
                <div className="rounded-lg border border-white/10 bg-[#0b1816] p-2.5">
                  <div className="mb-1 text-[10px] text-[#bfb399]">牌阵缩略预览（同牌阵库小图标）</div>
                  <div className="flex justify-center"><SpreadMiniDiagram spread={draft} size={110} /></div>
                </div>
              </div>
            )}
          </div>

          {/* All positions list: order & meanings */}
          <div className="rounded-xl border border-[#d1aa5e]/20 bg-[#0b1816] p-3">
            <div className="mb-2 text-xs font-semibold text-[#f0d38d]">牌位顺序与含义速填（上移/下移只调抽牌顺序与编号，不改变牌布坐标）</div>
            <div className="space-y-2">
              {draft.positions.map((p, i) => (
                <div key={p.id} className={`grid grid-cols-1 items-center gap-2 rounded-lg border px-2.5 py-2 sm:grid-cols-[28px_180px_1fr_auto] ${p.id === selectedId ? 'border-[#d4af61]/50 bg-[#d4af61]/5' : 'border-white/5 bg-[#102420]'}`}>
                  <button type="button" onClick={() => setSelectedId(p.id)} aria-label={`选中第${i + 1}个牌位`} className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full bg-[#d4af61] font-display text-xs font-bold text-[#102220]">{i + 1}</button>
                  <input type="text" aria-label={`牌位${i + 1}名称`} data-pos-name-input={p.id} value={p.name} onChange={(e) => updatePos(p.id, { name: e.target.value })} onFocus={() => setSelectedId(p.id)} maxLength={40} placeholder="牌位名称" className="rounded-md border border-white/10 bg-[#0b1816] px-2 py-1.5 text-xs text-[#f3e4bf] outline-none focus:border-[#d4af61]" />
                  <input type="text" aria-label={`牌位${i + 1}含义`} data-pos-hint-input={p.id} value={p.hint} onChange={(e) => updatePos(p.id, { hint: e.target.value })} onFocus={() => setSelectedId(p.id)} maxLength={500} placeholder="牌位含义（抽牌与 AI 解析时展示）" className="rounded-md border border-white/10 bg-[#0b1816] px-2 py-1.5 text-xs text-[#d8ccb2] outline-none focus:border-[#d4af61]" />
                  <div className="flex items-center gap-1 justify-self-end">
                    <button type="button" aria-label={`第${i + 1}个牌位上移`} disabled={i === 0} onClick={() => setDraft((d) => moveCustomPositionOrder(d, p.id, -1))} title="抽牌顺序前移" className="cursor-pointer rounded border border-white/10 p-1 text-[#d8ccb2] hover:border-[#d4af61]/50 disabled:opacity-30"><ArrowUp size={12} /></button>
                    <button type="button" aria-label={`第${i + 1}个牌位下移`} disabled={i === draft.positions.length - 1} onClick={() => setDraft((d) => moveCustomPositionOrder(d, p.id, 1))} title="抽牌顺序后移" className="cursor-pointer rounded border border-white/10 p-1 text-[#d8ccb2] hover:border-[#d4af61]/50 disabled:opacity-30"><ArrowDown size={12} /></button>
                    <button type="button" aria-label={`删除第${i + 1}个牌位`} disabled={draft.positions.length <= MIN_CUSTOM_POSITIONS} onClick={() => { setDraft((d) => removeCustomPosition(d, p.id)); }} title="删除此牌位" className="cursor-pointer rounded border border-[#d96d5f]/30 p-1 text-[#f0a39a] hover:bg-[#d96d5f]/10 disabled:opacity-30"><Trash2 size={12} /></button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {error && <div role="alert" data-custom-save-error="true" className="rounded-lg border border-[#d96d5f]/50 bg-[#3a1b17]/60 px-3 py-2 text-xs text-[#ffb4a8]">{error}</div>}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#d1aa5e]/20 bg-[#122825] px-4 py-3 sm:px-5">
          <span className="text-[11px] text-[#9cc9c0]">保存后自动切换到该牌阵，可像内置牌阵一样抽牌、AI 解析、导出清单与 PNG。</span>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={onClose} className="cursor-pointer rounded-lg border border-white/20 px-3 py-2 text-xs text-[#d8ccb2] hover:bg-white/5">取消</button>
            <button type="button" aria-label="另存为新自定义牌阵" onClick={() => handleSaveClick(true)} className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-[#8fd3c8]/40 px-3 py-2 text-xs text-[#bfece2] hover:bg-[#8fd3c8]/10">
              <RotateCcw size={13} /> 另存为新牌阵
            </button>
            <button type="button" aria-label="保存自定义牌阵" onClick={() => handleSaveClick(false)} className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[#d4af61] px-4 py-2 text-xs font-bold text-[#102220] hover:bg-[#e5c275]">
              <Save size={14} /> 保存我的牌阵
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
