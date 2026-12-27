import React from 'react';
import type { ArcanaType, TarotCardData } from '@/types/tarot';
import { ART, SuitGlyph, starPoints } from './SuitGlyph';
import { MajorScene } from './MajorScenes';
import { backImageUrl, cardImageUrl, useArtMode } from './ArtMode';
import { AVAILABLE_CARD_ART_SET, HAS_AI_CARD_BACK } from '@/data/availableArt';

const PIP_LAYOUTS: Record<number, [number, number][]> = {
  2: [[100, 74], [100, 186]],
  3: [[100, 62], [62, 188], [138, 188]],
  4: [[62, 64], [138, 64], [62, 190], [138, 190]],
  5: [[62, 62], [138, 62], [100, 127], [62, 192], [138, 192]],
  6: [[62, 58], [138, 58], [62, 127], [138, 127], [62, 196], [138, 196]],
  7: [[62, 54], [138, 54], [100, 90], [62, 127], [138, 127], [62, 200], [138, 200]],
  8: [[62, 52], [138, 52], [100, 86], [62, 126], [138, 126], [100, 166], [62, 202], [138, 202]],
  9: [[58, 56], [100, 56], [142, 56], [58, 127], [100, 127], [142, 127], [58, 198], [100, 198], [142, 198]],
  10: [[54, 54], [146, 54], [100, 80], [54, 102], [146, 102], [54, 154], [146, 154], [100, 176], [54, 204], [146, 204]],
};

const SUIT_COLORS: Record<string, { bg: string; robe: string; land: string }> = {
  wands: { bg: '#f0dcae', robe: '#d78b3d', land: '#c9a568' },
  cups: { bg: '#cde3ea', robe: '#3f85a3', land: '#6ea5bd' },
  swords: { bg: '#dce3e8', robe: '#6b7894', land: '#a8b4c2' },
  pentacles: { bg: '#dce7c8', robe: '#628a52', land: '#8ead70' },
};

const PipScene: React.FC<{ suit: ArcanaType; rank: number }> = ({ suit, rank }) => {
  if (rank === 1) {
    return (
      <g stroke={ART.ink}>
        <rect width="200" height="264" fill={SUIT_COLORS[suit].bg} stroke="none" />
        {/* sunburst */}
        {Array.from({ length: 16 }).map((_, i) => (
          <path key={i} transform={`rotate(${i * 22.5} 100 120)`} d="M100 32 L105 72 L95 72 Z" fill={ART.sun} opacity="0.55" stroke="none" />
        ))}
        <path d="M0 208 Q50 186 100 202 Q150 184 200 206 L200 264 L0 264 Z" fill={SUIT_COLORS[suit].land} strokeWidth="1.2" />
        <circle cx="100" cy="120" r="54" fill="none" stroke={ART.gold} strokeWidth="1.6" strokeDasharray="4 5" />
        <SuitGlyph suit={suit} x={100} y={120} scale={2.15} />
        {/* clouds at base */}
        <path d="M36 226 C26 226 24 214 34 212 C36 202 50 202 52 210 C62 206 70 214 66 222 C76 222 76 232 64 232 Z" fill={ART.cream} strokeWidth="1.2" />
        <path d="M134 226 C124 226 124 216 132 212 C134 202 150 202 152 212 C164 208 170 218 166 224 C176 224 174 232 162 232 Z" fill={ART.cream} strokeWidth="1.2" />
        <path d="M62 244 Q100 234 138 244" fill="none" stroke={ART.gold} strokeWidth="2" />
      </g>
    );
  }
  const pts = PIP_LAYOUTS[rank] || [];
  const scale = rank >= 9 ? 0.78 : rank >= 7 ? 0.84 : 1.0;
  // In swords numbered cards, alternate slightly rotated blades for visual rhythm
  return (
    <g>
      <rect width="200" height="264" fill="#f3e9d2" />
      <rect x="8" y="8" width="184" height="248" rx="4" fill="none" stroke="#cbb27a" strokeWidth="1" />
      {/* subtle central vine flourish */}
      <path d="M100 28 C88 76 112 128 100 176 C92 206 100 226 100 238" fill="none" stroke="#d8c49a" strokeWidth="1.4" />
      {pts.map(([x, y], i) => (
        <SuitGlyph key={i} suit={suit} x={x} y={y} scale={scale} rotate={suit === 'swords' && i % 2 === 1 ? 6 : suit === 'swords' && i % 2 === 0 ? -6 : 0} />
      ))}
    </g>
  );
};

const CourtScene: React.FC<{ suit: ArcanaType; rank: number }> = ({ suit, rank }) => {
  const colors = SUIT_COLORS[suit];
  const isHorse = rank === 12;
  const isQueen = rank === 13;
  const isKing = rank === 14;
  return (
    <g stroke={ART.ink} strokeLinejoin="round" strokeLinecap="round">
      <rect width="200" height="264" fill={colors.bg} stroke="none" />
      {/* sky clouds / motifs */}
      <path d="M12 40 Q30 22 48 40 M152 34 Q170 18 190 36" fill="none" stroke="#ffffff" strokeWidth="4" opacity="0.55" />
      {/* ground */}
      <path d={`M0 206 Q50 ${suit === 'cups' ? 190 : 198} 100 206 Q150 ${suit === 'wands' ? 182 : 198} 200 204 L200 264 L0 264 Z`} fill={colors.land} strokeWidth="1.2" />
      {suit === 'cups' && <path d="M0 232 Q40 224 80 232 T160 232 T220 232 L200 264 L0 264 Z" fill={ART.blue} opacity="0.55" />}
      {suit === 'pentacles' && [20, 46, 158, 182].map((x, i) => <circle key={i} cx={x} cy={226 + (i % 2) * 10} r="4" fill={ART.red} strokeWidth="0.8" />)}
      {suit === 'swords' && <path d="M14 120 L54 112 M150 92 L192 82" stroke={ART.grey} strokeWidth="1.5" />}

      {isHorse ? (
        <g>
          {/* horse body */}
          <path d="M28 204 C24 176 52 164 96 166 L122 156 L136 126 L154 126 L154 142 L172 152 L162 162 L148 162 L138 186 L142 222 L130 222 L124 194 L64 194 L54 222 L42 222 L44 198 Z" fill={suit === 'wands' ? '#b97647' : suit === 'pentacles' ? '#4e5559' : ART.cream} strokeWidth="1.6" />
          <path d="M34 172 Q16 164 20 196" fill="none" stroke={colors.robe} strokeWidth="7" />
          <path d="M134 126 L138 112 L146 126 Z" fill={ART.gold} strokeWidth="1.2" />
          {/* rider torso */}
          <circle cx="104" cy="98" r="13" fill={ART.skin} strokeWidth="1.4" />
          <path d="M92 90 L116 90 L114 80 L92 80 Z" fill={ART.grey} strokeWidth="1.3" />
          <path d="M104 80 Q108 64 124 66" fill="none" stroke={colors.robe} strokeWidth="5" />
          <path d="M88 110 L120 110 L126 166 L82 166 Z" fill={colors.robe} strokeWidth="1.5" />
          <path d="M120 120 L142 94" stroke={ART.skin} strokeWidth="7" />
          <SuitGlyph suit={suit} x={148} y={84} scale={1.05} rotate={suit === 'swords' ? 0 : -10} />
        </g>
      ) : (
        <g>
          {/* throne for queen & king */}
          {(isQueen || isKing) && (
            <g>
              <path d="M52 74 Q100 52 148 74 L152 214 L48 214 Z" fill="#b89258" strokeWidth="1.6" />
              <path d="M60 84 Q100 68 140 84 L140 168 L60 168 Z" fill="#d6c096" strokeWidth="1.2" />
              <circle cx="56" cy="72" r="8" fill={ART.gold} strokeWidth="1.3" />
              <circle cx="144" cy="72" r="8" fill={ART.gold} strokeWidth="1.3" />
            </g>
          )}
          {/* figure */}
          <circle cx="100" cy={isKing || isQueen ? 102 : 88} r={isKing || isQueen ? 13 : 12} fill={ART.skin} strokeWidth="1.4" />
          {/* hair */}
          <path d={`M${100 - 13} ${isKing || isQueen ? 98 : 84} C${100 - 14} ${isKing || isQueen ? 80 : 68} ${100 + 14} ${isKing || isQueen ? 80 : 68} ${100 + 13} ${isKing || isQueen ? 98 : 84}`} fill="#6d4830" strokeWidth="1.2" />
          {/* crown or beret */}
          {(isKing || isQueen) ? (
            <path d="M88 90 L84 74 L94 81 L100 68 L106 81 L116 74 L112 90 Z" fill={ART.gold} strokeWidth="1.4" />
          ) : (
            <path d="M87 80 Q100 64 116 80 Z" fill={colors.robe} strokeWidth="1.4" />
          )}
          {/* robe */}
          {isKing || isQueen ? (
            <path d="M78 118 L122 118 L136 212 L64 212 Z" fill={colors.robe} strokeWidth="1.6" />
          ) : (
            <path d="M82 104 L118 104 L124 172 L76 172 Z" fill={colors.robe} strokeWidth="1.6" />
          )}
          <path d="M86 122 L114 122" stroke={ART.gold} strokeWidth="4" />
          {!isKing && !isQueen && (
            <path d="M78 168 L74 214 M118 168 L126 214" stroke={ART.skin} strokeWidth="8" />
          )}
          {/* arms + suit glyph */}
          <path d="M118 122 L140 140" stroke={ART.skin} strokeWidth="7" />
          <SuitGlyph suit={suit} x={146} y={isKing || isQueen ? 122 : 132} scale={isQueen ? 1.35 : 1.15} />
          {isKing && (
            <g>
              <circle cx="74" cy="140" r="9" fill={ART.gold} strokeWidth="1.3" />
              <path d="M60 200 Q76 192 92 200" fill="none" stroke={ART.ink} strokeWidth="1.4" />
            </g>
          )}
          {isQueen && <path d="M68 190 C62 178 74 174 76 184 C82 178 88 188 80 196 Z" fill={ART.red} strokeWidth="1" />}
        </g>
      )}
    </g>
  );
};

export const VectorFront: React.FC<{ card: TarotCardData }> = ({ card }) => (
  <svg viewBox="0 0 200 264" preserveAspectRatio="xMidYMid slice" className="block h-full w-full" aria-hidden="true">
    {card.arcana === 'major' ? <MajorScene id={card.id} /> : card.rank <= 10 ? <PipScene suit={card.arcana} rank={card.rank} /> : <CourtScene suit={card.arcana} rank={card.rank} />}
  </svg>
);

export const VectorBackArt: React.FC = () => {
  const uid = React.useId().replace(/:/g, '');
  const latticeId = `lattice-${uid}`;
  const glowId = `glow-${uid}`;
  return (
  <svg viewBox="0 0 200 320" className="block h-full w-full" aria-hidden="true">
    <defs>
      <pattern id={latticeId} width="20" height="20" patternUnits="userSpaceOnUse">
        <path d="M10 0 L20 10 L10 20 L0 10 Z" fill="none" stroke="#c9a45b" strokeWidth="0.45" opacity="0.32" />
        <circle cx="10" cy="10" r="1.2" fill="#c9a45b" opacity="0.35" />
      </pattern>
      <radialGradient id={glowId} cx="50%" cy="50%" r="60%">
        <stop offset="0%" stopColor="#22444c" />
        <stop offset="100%" stopColor="#10232b" />
      </radialGradient>
    </defs>
    <rect width="200" height="320" fill={`url(#${glowId})`} />
    <rect width="200" height="320" fill={`url(#${latticeId})`} />
    <rect x="7" y="7" width="186" height="306" rx="8" fill="none" stroke="#d4af61" strokeWidth="2" />
    <rect x="13" y="13" width="174" height="294" rx="5" fill="none" stroke="#c9a45b" strokeWidth="0.8" opacity="0.85" />
    <circle cx="100" cy="160" r="66" fill="#122b32" stroke="#d4af61" strokeWidth="1.4" />
    <circle cx="100" cy="160" r="58" fill="none" stroke="#c9a45b" strokeWidth="0.7" />
    <polygon points={starPoints(100, 160, 56, 23, 8)} fill="none" stroke="#d4af61" strokeWidth="1.1" />
    <polygon points={starPoints(100, 160, 38, 15, 8, -67.5)} fill="none" stroke="#e2c278" strokeWidth="0.9" />
    <path d="M110 144 A17 17 0 1 0 110 176 A13 13 0 1 1 110 144 Z" fill="#e2c278" />
    <circle cx="100" cy="160" r="4" fill="#e2c278" />
    {/* corner ornaments */}
    {[[22, 22, 0], [178, 22, 90], [178, 298, 180], [22, 298, 270]].map(([x, y, r], i) => (
      <g key={i} transform={`translate(${x} ${y}) rotate(${r})`} fill="none" stroke="#d4af61" strokeWidth="1.1">
        <path d="M0 18 Q0 0 18 0 M4 22 Q4 4 22 4" />
        <circle cx="9" cy="9" r="2.5" fill="#d4af61" />
      </g>
    ))}
  </svg>
  );
};

/** AI 插画层：加载失败时回落到矢量牌面，保证任何时候都有牌面可看。 */
const Illustration: React.FC<{ src: string; fallback: React.ReactNode; eager?: boolean }> = ({ src, fallback, eager }) => {
  const [failed, setFailed] = React.useState(false);
  if (failed) return <>{fallback}</>;
  return (
    <img
      src={src}
      alt=""
      draggable={false}
      loading={eager ? 'eager' : 'lazy'}
      decoding="async"
      onError={() => setFailed(true)}
      className="block h-full w-full select-none object-cover"
    />
  );
};

export const CardFrontArt: React.FC<{ card: TarotCardData; eager?: boolean }> = ({ card, eager }) => {
  const { resolve } = useArtMode();
  const vector = <VectorFront card={card} />;
  if (resolve(card.id) === 'vector' || !AVAILABLE_CARD_ART_SET.has(card.id)) return vector;
  return <Illustration key={cardImageUrl(card.id)} src={cardImageUrl(card.id)} fallback={vector} eager={eager} />;
};

export const CardBackArt: React.FC = () => {
  const { mode } = useArtMode();
  const vector = <VectorBackArt />;
  if (mode === 'vector' || !HAS_AI_CARD_BACK) return vector;
  return <Illustration src={backImageUrl()} fallback={vector} />;
};
