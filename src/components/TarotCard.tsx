import React from 'react';
import type { TarotCardData } from '@/types/tarot';
import { CARD_BY_ID } from '@/data/cards';
import { CardBackArt, CardFrontArt } from './CardArt';
import { useArtMode } from './ArtMode';

interface TarotCardProps {
  card?: TarotCardData | number;
  reversed?: boolean;
  faceUp?: boolean;
  onClick?: () => void;
  className?: string;
  ariaLabel?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  highlight?: boolean;
  hideBadge?: boolean;
}

type Size = NonNullable<TarotCardProps['size']>;

const NAME_SIZE: Record<Size, string> = {
  xs: 'text-[8.5px]',
  sm: 'text-[10px]',
  md: 'text-[11.5px]',
  lg: 'text-[13px]',
  xl: 'text-[15px]',
};

const ROMAN_SIZE: Record<Size, string> = {
  xs: 'text-[7px] px-1 py-px',
  sm: 'text-[8px] px-1 py-0.5',
  md: 'text-[10px] px-1.5 py-0.5',
  lg: 'text-[11px] px-1.5 py-0.5',
  xl: 'text-[13px] px-2 py-1',
};

const EN_SIZE: Record<Size, string> = {
  xs: 'hidden',
  sm: 'hidden',
  md: 'text-[6.5px]',
  lg: 'text-[7.5px]',
  xl: 'text-[8px] mt-0.5',
};

const BADGE_SIZE: Record<Size, string> = {
  xs: 'text-[6px] px-0.5 py-px',
  sm: 'text-[8px] px-1 py-0.5',
  md: 'text-[10px] px-1.5 py-0.5',
  lg: 'text-[11px] px-1.5 py-0.5',
  xl: 'text-[12px] px-2 py-0.5',
};

export const TarotCard: React.FC<TarotCardProps> = ({
  card,
  reversed = false,
  faceUp = true,
  onClick,
  className = '',
  ariaLabel,
  size = 'md',
  highlight = false,
  hideBadge = false,
}) => {
  const resolved = typeof card === 'number' ? CARD_BY_ID.get(card) : card;
  const isInteractive = Boolean(onClick);
  const { resolve } = useArtMode();
  const isVector = resolved ? resolve(resolved.id) === 'vector' : false;

  const inner = (
    <div className={`tarot-flip-inner ${faceUp ? 'is-flipped' : ''}`}>
      {/* 牌背 */}
      <div className="tarot-face tarot-back overflow-hidden rounded-[inherit] shadow-[0_10px_24px_rgba(0,0,0,0.45)] ring-1 ring-[#d4af61]/60">
        <CardBackArt />
        <div className="pointer-events-none absolute inset-[4%] rounded-[4px] border border-[#e6c67d]/35" aria-hidden="true" />
      </div>

      {/* 牌面：插画满版铺开，牌名与序号以金线压边 */}
      <div className={`tarot-face tarot-front overflow-hidden rounded-[inherit] bg-[#17130f] shadow-[0_12px_28px_rgba(0,0,0,0.5)] ring-1 ring-[#d4af61] ${isVector ? 'tarot-front-vector' : ''}`}>
        <div className={`absolute inset-0 transition-transform duration-300 ${reversed ? 'rotate-180' : ''}`}>
          {resolved ? <CardFrontArt card={resolved} eager={size === 'xl'} /> : null}
        </div>
        <div className="tarot-scrim-top pointer-events-none absolute inset-x-0 top-0" aria-hidden="true" />
        <div className="tarot-scrim-bottom pointer-events-none absolute inset-x-0 bottom-0" aria-hidden="true" />
        <div className="pointer-events-none absolute inset-[3.5%] rounded-[3px] border border-[#e6c67d]/45" aria-hidden="true" />

        <div className="relative flex h-full flex-col justify-between p-[6%]">
          <div className="flex items-start justify-between leading-none">
            <span className={`tarot-cartouche font-display font-bold tracking-tight ${ROMAN_SIZE[size]}`}>
              {resolved?.roman ?? ''}
            </span>
            {reversed && !hideBadge && (
              <span className={`rounded-sm bg-[#9d3d30] font-semibold leading-none text-[#fff6e5] shadow-sm ${BADGE_SIZE[size]}`}>
                逆位
              </span>
            )}
          </div>

          <div className="text-center leading-tight">
            <div className={`tarot-name font-serif font-semibold tracking-wide ${NAME_SIZE[size]}`}>
              {resolved?.name}
            </div>
            <div className={`tarot-en uppercase tracking-[0.18em] ${EN_SIZE[size]}`}>
              {resolved?.enName}
            </div>
          </div>
        </div>
      </div>
    </div>
  );

  const wrapperClass = `tarot-card ${isInteractive ? 'tarot-interactive' : ''} ${highlight ? 'tarot-highlight' : ''} ${className}`;

  if (isInteractive) {
    return (
      <button type="button" onClick={onClick} aria-label={ariaLabel ?? (resolved ? `${resolved.name}${reversed ? '（逆位）' : '（正位）'}` : '牌背')} className={`${wrapperClass} cursor-pointer text-left`}>
        {inner}
      </button>
    );
  }
  return <div className={wrapperClass} aria-label={resolved ? resolved.name : '牌背'}>{inner}</div>;
};
