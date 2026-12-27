import React from 'react';
import type { ArcanaType } from '@/types/tarot';

export const ART = {
  ink: '#2b241d',
  parchment: '#f1e6cf',
  cream: '#f8f1e1',
  gold: '#d9ab46',
  sun: '#e6b842',
  red: '#bc4b38',
  blue: '#3c6f8e',
  deepBlue: '#213c52',
  teal: '#4c8d7d',
  green: '#63864f',
  darkGreen: '#3d5c39',
  brown: '#8d6140',
  skin: '#edc59f',
  grey: '#8d9199',
  purple: '#755c7d',
};

export function starPoints(cx: number, cy: number, outer: number, inner: number, count = 5, startAngle = -90) {
  const pts: string[] = [];
  for (let i = 0; i < count * 2; i++) {
    const r = i % 2 === 0 ? outer : inner;
    const a = ((startAngle + (i * 180) / count) * Math.PI) / 180;
    pts.push(`${(cx + Math.cos(a) * r).toFixed(2)},${(cy + Math.sin(a) * r).toFixed(2)}`);
  }
  return pts.join(' ');
}

interface GlyphProps {
  suit: ArcanaType;
  x?: number;
  y?: number;
  scale?: number;
  rotate?: number;
}

export const SuitGlyph: React.FC<GlyphProps> = ({ suit, x = 0, y = 0, scale = 1, rotate = 0 }) => {
  return (
    <g transform={`translate(${x} ${y}) rotate(${rotate}) scale(${scale})`} stroke={ART.ink} strokeLinejoin="round" strokeLinecap="round">
      {suit === 'wands' && (
        <g>
          <rect x="-4" y="-30" width="8" height="60" rx="3" fill="#a57649" strokeWidth="1.4" />
          <path d="M-4 -18 L4 -22 M-4 -4 L4 -8 M-4 10 L4 6 M-4 22 L4 18" stroke="#6f4a2c" strokeWidth="1.2" />
          <path d="M3 -20 C12 -26 14 -18 6 -15 Z" fill={ART.green} strokeWidth="1.2" />
          <path d="M-3 -8 C-13 -14 -14 -5 -4 -3 Z" fill={ART.green} strokeWidth="1.2" />
          <path d="M3 8 C13 3 14 12 4 14 Z" fill={ART.green} strokeWidth="1.2" />
          <path d="M-3 20 C-12 16 -13 25 -3 26 Z" fill={ART.green} strokeWidth="1.2" />
        </g>
      )}
      {suit === 'cups' && (
        <g>
          <path d="M-16 -24 L16 -24 C16 -10 9 -4 4 -2 L-4 -2 C-9 -4 -16 -10 -16 -24 Z" fill={ART.gold} strokeWidth="1.5" />
          <path d="M-16 -23 C-22 -21 -22 -11 -12 -10 M16 -23 C22 -21 22 -11 12 -10" fill="none" strokeWidth="1.6" />
          <path d="M-11 -20 L11 -20" stroke="#f5d784" strokeWidth="2" />
          <rect x="-2.5" y="-2" width="5" height="17" fill={ART.gold} strokeWidth="1.4" />
          <path d="M-11 15 L11 15 L14 21 L-14 21 Z" fill={ART.gold} strokeWidth="1.5" />
          <circle cx="0" cy="-14" r="3.5" fill={ART.blue} strokeWidth="1" />
        </g>
      )}
      {suit === 'swords' && (
        <g>
          <path d="M0 -34 L7 -23 L5 12 L-5 12 L-7 -23 Z" fill="#d7dde2" strokeWidth="1.5" />
          <path d="M0 -31 L0 11" stroke="#8f9aa4" strokeWidth="1" />
          <path d="M-16 11 L16 11 L14 16 L-14 16 Z" fill={ART.gold} strokeWidth="1.4" />
          <rect x="-3.5" y="16" width="7" height="15" fill="#7d4e32" strokeWidth="1.3" />
          <circle cx="0" cy="32" r="5" fill={ART.gold} strokeWidth="1.4" />
        </g>
      )}
      {suit === 'pentacles' && (
        <g>
          <circle cx="0" cy="0" r="23" fill={ART.gold} strokeWidth="1.6" />
          <circle cx="0" cy="0" r="18.5" fill="#e6be5a" strokeWidth="1" />
          <polygon points={starPoints(0, 0, 15, 6.2)} fill={ART.green} strokeWidth="1.3" />
          <circle cx="0" cy="0" r="2.5" fill={ART.gold} stroke="none" />
        </g>
      )}
    </g>
  );
};

export const SuitIconSmall: React.FC<{ suit: ArcanaType; size?: number; className?: string }> = ({ suit, size = 18, className }) => {
  if (suit === 'major') {
    return (
      <svg width={size} height={size} viewBox="-20 -20 40 40" className={className} aria-hidden="true">
        <polygon points={starPoints(0, 0, 16, 6.5, 8)} fill="currentColor" />
      </svg>
    );
  }
  return (
    <svg width={size} height={size * 1.5} viewBox="-26 -40 52 80" className={className} aria-hidden="true">
      <SuitGlyph suit={suit} scale={0.9} />
    </svg>
  );
};
