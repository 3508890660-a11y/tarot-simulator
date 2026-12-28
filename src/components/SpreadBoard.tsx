import React from 'react';
import { Hand, RotateCw } from 'lucide-react';
import type { DrawnCard, SpreadDef, SpreadPosition } from '@/types/tarot';
import { TarotCard } from './TarotCard';
import { SpreadGeometry } from './SpreadGeometry';

const cleanName = (name: string) => name.replace(/^\d+\s*/, '');

interface SlotProps {
  pos: SpreadPosition;
  index: number;
  drawn?: DrawnCard;
  isNext?: boolean;
  phase: 'idle' | 'drawing';
  cardWidthPx?: number;
  fluid?: boolean;
  allowRotate?: boolean;
  canRedraw?: boolean;
  onDrawAt: (positionId: string) => void;
  onFlip: (positionId: string) => void;
  onInspect: (positionId: string) => void;
  onRedraw: (positionId: string) => void;
}

export const SpreadPositionSlot: React.FC<SlotProps> = ({
  pos,
  index,
  drawn,
  isNext = false,
  phase,
  cardWidthPx = 96,
  fluid = false,
  allowRotate = false,
  canRedraw = true,
  onDrawAt,
  onFlip,
  onInspect,
  onRedraw,
}) => {
  const clean = cleanName(pos.name);
  const labelColor = pos.accent ?? '#ecd28f';
  const rotated = Boolean(pos.rotate) && allowRotate;

  return (
    <div data-slot-pos={pos.id} className={`flex flex-col items-center ${fluid ? 'w-full' : ''}`} style={fluid ? undefined : { width: cardWidthPx }}>
      <div className="relative w-full">
        {drawn ? (
          rotated ? (
            <div className="relative flex items-center justify-center" style={{ width: cardWidthPx, height: cardWidthPx }}>
              <div className="deal-in" style={{ width: cardWidthPx * 1.6 }}>
                <TarotCard
                  card={drawn.cardId}
                  reversed={drawn.reversed}
                  faceUp={drawn.revealed}
                  size="xs"
                  onClick={() => (drawn.revealed ? onInspect(pos.id) : onFlip(pos.id))}
                  ariaLabel={drawn.revealed ? `${clean}已翻开，点击查看牌义详情` : `${clean}已抽取，点击翻开牌面`}
                />
              </div>
              <span className="pointer-events-none absolute -right-2 -top-3 z-30 flex h-6 w-6 items-center justify-center rounded-full bg-[#d4af61] font-display text-xs font-bold text-[#102220] shadow">
                {index + 1}
              </span>
              {!drawn.revealed && (
                <button
                  type="button"
                  onClick={() => onFlip(pos.id)}
                  aria-label={`翻开${clean}`}
                  className="absolute bottom-0 left-1/2 z-30 -translate-x-1/2 cursor-pointer rounded-full bg-[#0f2421]/95 px-2 py-0.5 text-[10px] text-[#f0d38d] ring-1 ring-[#d4af61]/70"
                >
                  翻开
                </button>
              )}
            </div>
          ) : (
            <div className="deal-in relative">
              <TarotCard
                card={drawn.cardId}
                reversed={drawn.reversed}
                faceUp={drawn.revealed}
                size="sm"
                onClick={() => (drawn.revealed ? onInspect(pos.id) : onFlip(pos.id))}
                ariaLabel={drawn.revealed ? `${clean}已翻开，点击查看牌义详情` : `${clean}已抽取，点击翻开牌面`}
              />
              {!drawn.revealed && (
                <button
                  type="button"
                  onClick={() => onFlip(pos.id)}
                  aria-label={`翻开${clean}`}
                  className="absolute inset-x-1 bottom-2 flex cursor-pointer items-center justify-center gap-1 rounded-full bg-[#0f2421]/92 px-1.5 py-1 text-[10px] font-medium text-[#f0d38d] ring-1 ring-[#d4af61]/60 backdrop-blur transition hover:bg-[#173a34]"
                >
                  <Hand size={10} /> 翻开
                </button>
              )}
            </div>
          )
        ) : phase === 'drawing' ? (
          <button
            type="button"
            onClick={() => onDrawAt(pos.id)}
            aria-label={`为${clean}抽牌`}
            title={`点击为「${clean}」直接抽一张牌 · ${pos.hint}`}
            className={`group relative flex aspect-[5/8] w-full cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border border-dashed p-1.5 text-center transition duration-200 hover:-translate-y-1 ${
              isNext
                ? 'slot-next border-[#d4af61]/85 bg-[#d4af61]/[0.12]'
                : 'border-[#d1aa5e]/40 bg-[#d1aa5e]/[0.04] hover:border-[#d4af61]/80 hover:bg-[#d1aa5e]/[0.1]'
            }`}
          >
            <span className="font-display text-base text-[#d4af61]">{index + 1}</span>
            <svg viewBox="-12 -12 24 24" className="h-4 w-4 text-[#d4af61]/70 transition group-hover:text-[#f2d892]" aria-hidden="true">
              <polygon points="0,-10 2.5,-2.5 10,0 2.5,2.5 0,10 -2.5,2.5 -10,0 -2.5,-2.5" fill="currentColor" />
            </svg>
            <span className={`text-[10px] leading-tight ${isNext ? 'font-semibold text-[#f5d88b]' : 'text-[#b5a98d]'}`}>
              {isNext ? '下一顺位' : '点我抽牌'}
            </span>
          </button>
        ) : (
          <div
            title={pos.hint}
            className="flex aspect-[5/8] w-full flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-[#d1aa5e]/35 bg-[#d1aa5e]/[0.03] p-1.5 text-center"
          >
            <span className="font-display text-base text-[#d4af61]/80">{index + 1}</span>
            <span className="text-[10px] text-[#9c927c]">待抽</span>
          </div>
        )}
        {drawn && !rotated && (
          <span className="pointer-events-none absolute -left-2 -top-2 z-10 flex h-6 min-w-6 items-center justify-center rounded-full border border-[#d4af61]/60 bg-[#102422] px-1 font-display text-xs font-bold text-[#e8c77e] shadow">
            {index + 1}
          </span>
        )}
      </div>

      <div data-slot-label="1" className="mt-2 flex w-max items-center justify-center gap-0.5 whitespace-nowrap text-center text-xs font-semibold leading-tight" style={{ color: labelColor }} title={pos.hint}>
        {pos.accent && <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: pos.accent }} />}
        <span>{clean}</span>
        {drawn && phase === 'drawing' && (
          <button
            type="button"
            onClick={() => onRedraw(pos.id)}
            disabled={!canRedraw}
            aria-label={`重抽${clean}`}
            title={canRedraw ? `为「${clean}」重新抽一张（需重新翻开）` : '牌堆已空，无法重抽'}
            className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-full text-[#bfb399] transition hover:bg-white/10 hover:text-[#f2d892] disabled:cursor-not-allowed disabled:opacity-30"
          >
            <RotateCw size={11} />
          </button>
        )}
      </div>
    </div>
  );
};

interface BoardProps {
  spread: SpreadDef;
  cards: DrawnCard[];
  phase: 'idle' | 'drawing';
  onDrawAt: (positionId: string) => void;
  onFlip: (positionId: string) => void;
  onInspect: (positionId: string) => void;
  onRedraw: (positionId: string) => void;
  canRedraw: boolean;
  optionA?: string;
  optionB?: string;
  optionC?: string;
}

export const SpreadBoard: React.FC<BoardProps> = ({
  spread,
  cards,
  phase,
  onDrawAt,
  onFlip,
  onInspect,
  onRedraw,
  canRedraw,
  optionA,
  optionB,
  optionC,
}) => {
  const byPos = (id: string) => cards.find((c) => c.positionId === id);
  const nextId = spread.positions.find((p) => !byPos(p.id))?.id;
  const isWideCeltic = spread.layoutKind === 'celtic';
  const P = spread.positions;

  const slot = (posId: string) => {
    const pos = P.find((p) => p.id === posId)!;
    return (
      <SpreadPositionSlot
        key={posId}
        pos={pos}
        index={P.indexOf(pos)}
        drawn={byPos(posId)}
        isNext={nextId === posId}
        phase={phase}
        fluid
        allowRotate={false}
        canRedraw={canRedraw}
        onDrawAt={onDrawAt}
        onFlip={onFlip}
        onInspect={onInspect}
        onRedraw={onRedraw}
      />
    );
  };

  return (
    <div>
      {/* Desktop geometric canvas: exact card centers aligned to geometry lines */}
      <div
        data-spread-canvas="desktop" className={`relative w-full ${isWideCeltic ? 'hidden xl:block' : 'hidden lg:block'}`}
        style={{ height: spread.boardHeight }}
      >
        <SpreadGeometry spread={spread} dimmed={phase === 'idle'} />
        {P.map((pos, i) => {
          const drawnCard = byPos(pos.id);
          if (pos.rotate) {
            return (
              <div
                key={pos.id}
                style={{ left: `${pos.x}%`, top: `${pos.y}%`, zIndex: byPos('c1') || drawnCard ? 25 : 5 }}
                className="absolute flex -translate-x-1/2 -translate-y-1/2 items-center justify-center"
                title={pos.hint}
                data-pos-id={pos.id}
              >
                <div className="relative flex items-center justify-center" style={{ width: spread.cardWidth, height: spread.cardWidth }}>
                  <div style={{ width: spread.cardWidth * 1.6 }} className="rotate-90">
                    {drawnCard ? (
                      <RotatedCard drawn={drawnCard} pos={pos} onFlip={onFlip} onInspect={onInspect} />
                    ) : phase === 'drawing' && byPos('c1') ? (
                      <button
                        type="button"
                        onClick={() => onDrawAt(pos.id)}
                        aria-label="为交叉挑战抽牌"
                        className={`flex aspect-[5/8] w-full cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border border-dashed transition hover:-translate-y-1 ${nextId === pos.id ? 'slot-next border-[#d4af61]/85 bg-[#d4af61]/15' : 'border-[#d1aa5e]/50 bg-[#d1aa5e]/10'}`}
                      >
                        <span className="font-display text-sm text-[#f2d892]">2</span>
                        <span className="text-[10px] text-[#e8cf91]">点我抽</span>
                      </button>
                    ) : (
                      <div
                        title={byPos('c1') ? pos.hint : '先抽取 1 号核心处境，再抽 2 号交叉挑战'}
                        className={`flex aspect-[5/8] w-full flex-col items-center justify-center rounded-xl border border-dashed text-xs ${phase === 'drawing' && !byPos('c1') ? 'pointer-events-none border-[#d1aa5e]/25 bg-[#d1aa5e]/[0.03] text-[#9c927c]/70' : 'border-[#d1aa5e]/35 bg-[#d1aa5e]/[0.04] text-[#b5a98d]'}`}
                      >
                        <span>2</span>
                        {phase === 'drawing' && !byPos('c1') && <span className="mt-0.5 text-[9px]">后抽交叉牌</span>}
                      </div>
                    )}
                  </div>
                  <span className="pointer-events-none absolute -right-2 -top-3 z-30 flex h-6 w-6 items-center justify-center rounded-full bg-[#d4af61] font-display text-xs font-bold text-[#102220] shadow">2</span>
                </div>
              </div>
            );
          }
          return (
            <div
              key={pos.id}
              style={{ left: `${pos.x}%`, top: `calc(${pos.y}% - 11px)`, zIndex: 10 }}
              data-pos-id={pos.id} className="absolute -translate-x-1/2 -translate-y-1/2"
            >
              <SpreadPositionSlot
                pos={pos}
                index={i}
                drawn={drawnCard}
                isNext={nextId === pos.id}
                phase={phase}
                cardWidthPx={spread.cardWidth}
                allowRotate={false}
                canRedraw={canRedraw}
                onDrawAt={onDrawAt}
                onFlip={onFlip}
                onInspect={onInspect}
                onRedraw={onRedraw}
              />
            </div>
          );
        })}
      </div>

      {/* Mobile & tablet responsive shapes */}
      <div className={`${isWideCeltic ? 'xl:hidden' : 'lg:hidden'} py-2`}>
        {spread.layoutKind === 'single' && <div className="flex justify-center">{slot(P[0].id)}</div>}
        {(spread.layoutKind === 'timeline' || spread.layoutKind === 'fourBeat') && (
          <div className={`grid ${P.length === 4 ? 'grid-cols-2 gap-y-6' : 'grid-cols-3'} items-start justify-items-center gap-x-4 gap-y-4 px-1 sm:gap-x-6`}>
            {P.map((p) => <div key={p.id} className="w-full max-w-[128px]">{slot(p.id)}</div>)}
          </div>
        )}
        {spread.layoutKind === 'cross' && (
          <div className="grid grid-cols-2 items-start justify-items-center gap-x-4 gap-y-5 sm:grid-cols-5 sm:items-center">
            {[P[3], P[0], P[1], P[2], P[4]].map((p) => <div key={p.id} className="w-full max-w-[110px]">{slot(p.id)}</div>)}
          </div>
        )}
        {spread.layoutKind === 'mirror' && (
          <div className="mx-auto grid max-w-md grid-cols-2 items-start justify-items-center gap-x-4 gap-y-6">
            {P.map((p) => <div key={p.id} className="w-full max-w-[132px]">{slot(p.id)}</div>)}
          </div>
        )}
        {spread.layoutKind === 'branches' && (
          <div className="flex flex-col items-center gap-4">
            <div className="w-28 sm:w-32">{slot('self')}</div>
            <div className="grid w-full grid-cols-2 gap-3 sm:gap-5">
              {[
                { label: `路径 A · ${optionA?.trim() || '选项 A'}`, ids: ['aPath', 'aOut'], color: '#e8c77e' },
                { label: `路径 B · ${optionB?.trim() || '选项 B'}`, ids: ['bPath', 'bOut'], color: '#8fd3c8' },
              ].map((br) => (
                <div key={br.ids[0]} className="rounded-xl border border-[#d1aa5e]/25 bg-black/15 p-2.5 sm:p-3">
                  <div className="mb-2 truncate text-center text-xs font-semibold" style={{ color: br.color }} title={br.label}>{br.label}</div>
                  <div className="grid grid-cols-1 justify-items-center gap-4 sm:grid-cols-2">
                    {br.ids.map((id) => <div key={id} className="w-full max-w-[108px]">{slot(id)}</div>)}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
        {spread.layoutKind === 'compass' && (
          <div className="mx-auto grid max-w-md grid-cols-3 items-center justify-items-center gap-x-3 gap-y-4">
            <div style={{ gridColumn: 2, gridRow: 1 }} className="w-full max-w-[104px]">{slot('air')}</div>
            <div style={{ gridColumn: 1, gridRow: 2 }} className="w-full max-w-[104px]">{slot('earth')}</div>
            <div style={{ gridColumn: 2, gridRow: 2 }} className="w-full max-w-[104px]">{slot('core')}</div>
            <div style={{ gridColumn: 3, gridRow: 2 }} className="w-full max-w-[104px]">{slot('fire')}</div>
            <div style={{ gridColumn: 2, gridRow: 3 }} className="w-full max-w-[104px]">{slot('water')}</div>
          </div>
        )}
        {spread.layoutKind === 'pyramid' && (
          <div className="space-y-5">
            <div className="flex justify-center"><div className="w-24 sm:w-28">{slot('outlook')}</div></div>
            <div className="mx-auto grid max-w-xs grid-cols-2 justify-items-center gap-4">
              <div className="w-24 sm:w-28">{slot('strategy')}</div>
              <div className="w-24 sm:w-28">{slot('challenge')}</div>
            </div>
            <div className="grid grid-cols-3 justify-items-center gap-3">
              {['foundation', 'drive', 'resource'].map((id) => <div key={id} className="w-full max-w-[108px]">{slot(id)}</div>)}
            </div>
          </div>
        )}
        {spread.layoutKind === 'pentagram' && P.length >= 5 && (
          <div className="mx-auto grid max-w-sm grid-cols-3 items-start justify-items-center gap-x-3 gap-y-4">
            <div style={{ gridColumn: 2, gridRow: 1 }} className="w-full max-w-[100px]">{slot(P[0].id)}</div>
            <div style={{ gridColumn: 1, gridRow: 2 }} className="w-full max-w-[100px]">{slot(P[4].id)}</div>
            <div style={{ gridColumn: 3, gridRow: 2 }} className="w-full max-w-[100px]">{slot(P[1].id)}</div>
            <div style={{ gridColumn: 1, gridRow: 3 }} className="w-full max-w-[100px]">{slot(P[3].id)}</div>
            <div style={{ gridColumn: 3, gridRow: 3 }} className="w-full max-w-[100px]">{slot(P[2].id)}</div>
          </div>
        )}
        {spread.layoutKind === 'nineGrid' && (
          <div className="mx-auto grid max-w-md grid-cols-3 items-start justify-items-center gap-x-3 gap-y-5">
            {P.map((p) => <div key={p.id} className="w-full max-w-[106px]">{slot(p.id)}</div>)}
          </div>
        )}
        {spread.layoutKind === 'hexagram' && P.length >= 7 && (
          <div className="space-y-4">
            <div className="mx-auto grid max-w-md grid-cols-2 items-start justify-items-center gap-x-6 gap-y-5">
              {P.slice(0, 6).map((p) => <div key={p.id} className="w-full max-w-[118px]">{slot(p.id)}</div>)}
            </div>
            <div className="flex justify-center"><div className="w-32">{slot(P[6].id)}</div></div>
          </div>
        )}
        {spread.layoutKind === 'celtic' && (
          <div className="grid grid-cols-2 items-start justify-items-center gap-x-4 gap-y-6 sm:grid-cols-5">
            {P.map((p) => <div key={p.id} className="w-full max-w-[116px]">{slot(p.id)}</div>)}
          </div>
        )}
        {spread.layoutKind === 'diamond' && (
          <div className="space-y-4">
            <div className="flex justify-center"><div className="w-28">{slot(P[0].id)}</div></div>
            <div className="mx-auto grid max-w-xs grid-cols-2 justify-items-center gap-4">
              <div className="w-full max-w-[120px]">{slot(P[1].id)}</div>
              <div className="w-full max-w-[120px]">{slot(P[2].id)}</div>
            </div>
            <div className="flex justify-center"><div className="w-28">{slot(P[3].id)}</div></div>
          </div>
        )}
        {spread.layoutKind === 'triChoice' && (
          <div className="space-y-4">
            <div className="flex justify-center"><div className="w-28">{slot('self')}</div></div>
            <div className="grid grid-cols-3 items-start gap-2 sm:gap-4">
              {[
                { title: `路径 A · ${optionA?.trim() || '选项 A'}`, short: '路径 A', ids: ['aNow', 'aOut'], color: '#e8c77e' },
                { title: `路径 B · ${optionB?.trim() || '选项 B'}`, short: '路径 B', ids: ['bNow', 'bOut'], color: '#8fd3c8' },
                { title: `路径 C · ${optionC?.trim() || '选项 C'}`, short: '路径 C', ids: ['cNow', 'cOut'], color: '#5aa3c9' },
              ].map((col) => (
                <div key={col.short} title={col.title} className="rounded-xl border border-[#d1aa5e]/25 bg-black/15 p-2 text-center">
                  <div className="mb-2 truncate text-xs font-semibold" style={{ color: col.color }}>{col.title}</div>
                  <div className="space-y-3">
                    {col.ids.map((id) => <div key={id} className="mx-auto w-full max-w-[104px]">{slot(id)}</div>)}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
        {spread.layoutKind === 'venus' && (
          <div className="mx-auto grid max-w-sm grid-cols-3 items-start justify-items-center gap-x-3 gap-y-4">
            <div style={{ gridColumn: 2, gridRow: 1 }} className="w-full max-w-[98px]">{slot('impactOnMe')}</div>
            <div style={{ gridColumn: 1, gridRow: 2 }} className="w-full max-w-[98px]">{slot('myHeart')}</div>
            <div style={{ gridColumn: 3, gridRow: 2 }} className="w-full max-w-[98px]">{slot('theirHeart')}</div>
            <div style={{ gridColumn: 2, gridRow: 3 }} className="w-full max-w-[98px]">{slot('impactOnThem')}</div>
            <div style={{ gridColumn: 1, gridRow: 4 }} className="w-full max-w-[98px]">{slot('myFuture')}</div>
            <div style={{ gridColumn: 2, gridRow: 4 }} className="w-full max-w-[98px]">{slot('obstacle')}</div>
            <div style={{ gridColumn: 3, gridRow: 4 }} className="w-full max-w-[98px]">{slot('theirFuture')}</div>
            <div style={{ gridColumn: 2, gridRow: 5 }} className="w-full max-w-[104px]">{slot('outcome')}</div>
          </div>
        )}
        {['horseshoe', 'shadowV', 'crescent', 'yearWheel', 'zodiac', 'treeOfLife'].includes(spread.layoutKind) && (
          <div className={`mx-auto grid ${spread.layoutKind === 'zodiac' || spread.layoutKind === 'treeOfLife' ? 'max-w-lg grid-cols-3' : 'max-w-md grid-cols-2 sm:grid-cols-3'} items-start justify-items-center gap-x-3 gap-y-5`}>
            {P.map((p) => <div key={p.id} className="w-full max-w-[110px]">{slot(p.id)}</div>)}
          </div>
        )}
        {spread.layoutKind === 'custom' && (
          <div className={`mx-auto grid items-start justify-items-center gap-x-3 gap-y-5 ${P.length === 1 ? 'max-w-[180px] grid-cols-1' : P.length === 2 ? 'max-w-xs grid-cols-2' : 'max-w-md grid-cols-2 sm:grid-cols-3'}`}>
            {P.map((p) => <div key={p.id} className="w-full max-w-[120px]">{slot(p.id)}</div>)}
          </div>
        )}
      </div>

      {phase === 'drawing' && (
        <p className="mt-3 text-center text-xs text-[#b5a98d]">
          {isWideCeltic ? '第 2 张「交叉挑战」横向压于核心牌上 · ' : ''}点击任意空牌位可直接抽入该位置；已翻开的牌点击可看详情
        </p>
      )}
    </div>
  );
};

const RotatedCard: React.FC<{
  drawn: DrawnCard;
  pos: SpreadPosition;
  onFlip: (id: string) => void;
  onInspect: (id: string) => void;
}> = ({ drawn, pos, onFlip, onInspect }) => (
  <div className="deal-in relative">
    <TarotCard
      card={drawn.cardId}
      reversed={drawn.reversed}
      faceUp={drawn.revealed}
      size="xs"
      onClick={() => (drawn.revealed ? onInspect(pos.id) : onFlip(pos.id))}
      ariaLabel={drawn.revealed ? `交叉挑战已翻开，点击查看牌义详情` : `交叉挑战已抽取，点击翻开牌面`}
    />
    {!drawn.revealed && (
      <span className="pointer-events-none absolute inset-0 flex items-center justify-center rounded-xl bg-black/25 text-[11px] font-semibold text-[#f5d88b]">
        点击翻开
      </span>
    )}
  </div>
);
