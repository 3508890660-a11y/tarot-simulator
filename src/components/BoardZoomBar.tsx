import React from 'react';
import { MIN_BOARD_ZOOM, MAX_BOARD_ZOOM, clampBoardZoom } from '@/lib/boardZoom';

interface Props {
  zoom: number;
  onZoomChange: (nextPct: number) => void;
  onFit: () => void;
}

/** 牌布缩放视图工具条（纯展示组件，从 ReadingTable 拆出，项18） */
export const BoardZoomBar: React.FC<Props> = ({ zoom, onZoomChange, onFit }) => {
  const safeZoom = clampBoardZoom(zoom);
  return (
    <div className="flex flex-wrap items-center justify-end gap-2 text-[11px] text-[#d8ccb2]">
      <span className="mr-auto hidden text-[10px] text-[#bfb399] sm:inline">牌布视图（缩放不影响抽牌与导出）</span>
      <button type="button" aria-label="缩小牌布" onClick={() => onZoomChange(clampBoardZoom(safeZoom - 5))} className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border border-[#d1aa5e]/30 text-[#e8cf91] hover:bg-[#d4af61]/15">−</button>
      <input type="range" min={MIN_BOARD_ZOOM} max={MAX_BOARD_ZOOM} step={5} value={safeZoom} aria-label="牌布缩放比例" onChange={(e) => onZoomChange(clampBoardZoom(Number(e.target.value)))} className="h-1.5 w-24 cursor-pointer accent-[#d4af61] sm:w-32" />
      <button type="button" aria-label="放大牌布" onClick={() => onZoomChange(clampBoardZoom(safeZoom + 5))} className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border border-[#d1aa5e]/30 text-[#e8cf91] hover:bg-[#d4af61]/15">＋</button>
      <span data-board-zoom-label="true" className="w-11 text-center font-mono text-[#f0d38d]">{safeZoom}%</span>
      <button type="button" aria-label="牌布适应屏幕" onClick={onFit} className="cursor-pointer rounded-md border border-[#8fd3c8]/35 px-2 py-1 text-[#bfece2] hover:bg-[#8fd3c8]/10">适应屏幕</button>
      <button type="button" aria-label="重置牌布为100%" onClick={() => onZoomChange(100)} className="cursor-pointer rounded-md border border-white/15 px-2 py-1 text-[#d8ccb2] hover:bg-white/5">100%</button>
    </div>
  );
};
