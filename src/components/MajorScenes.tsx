import React from 'react';
import { ART, SuitGlyph, starPoints } from './SuitGlyph';

const strokeProps = { stroke: ART.ink, strokeLinejoin: 'round' as const, strokeLinecap: 'round' as const };

const Stars: React.FC<{ points: [number, number, number?][] }> = ({ points }) => (
  <g {...strokeProps} strokeWidth="1">
    {points.map(([x, y, r = 7], i) => (
      <polygon key={i} points={starPoints(x, y, r, r * 0.4, 8)} fill={ART.sun} />
    ))}
  </g>
);

const Cloud: React.FC<{ x: number; y: number; scale?: number; fill?: string }> = ({ x, y, scale = 1, fill = ART.cream }) => (
  <path
    transform={`translate(${x} ${y}) scale(${scale})`}
    d="M-32 8 C-42 8 -44 -4 -34 -6 C-36 -18 -20 -22 -14 -14 C-8 -26 10 -24 12 -12 C24 -16 32 -6 28 2 C38 2 38 12 28 12 L-32 12 Z"
    fill={fill}
    {...strokeProps}
    strokeWidth="1.3"
  />
);

const Hills: React.FC<{ y?: number; fill?: string }> = ({ y = 210, fill = '#a8b884' }) => (
  <g>
    <path d={`M0 ${y} Q50 ${y - 28} 105 ${y - 6} Q155 ${y - 30} 200 ${y - 12} L200 264 L0 264 Z`} fill={fill} {...strokeProps} strokeWidth="1.2" />
    <path d={`M0 ${y + 22} Q70 ${y + 2} 140 ${y + 20} Q175 ${y + 8} 200 ${y + 14} L200 264 L0 264 Z`} fill={ART.green} opacity="0.45" />
  </g>
);

const SunFace: React.FC<{ x: number; y: number; r: number; rays?: number }> = ({ x, y, r, rays = 16 }) => (
  <g transform={`translate(${x} ${y})`}>
    {Array.from({ length: rays }).map((_, i) => {
      const a = (i * 360) / rays;
      const long = i % 2 === 0;
      return (
        <path
          key={i}
          transform={`rotate(${a})`}
          d={`M-4 ${-r - 2} L0 ${-r - (long ? 26 : 15)} L4 ${-r - 2} Z`}
          fill={long ? ART.sun : ART.red}
          {...strokeProps}
          strokeWidth="1"
        />
      );
    })}
    <circle r={r} fill={ART.sun} {...strokeProps} strokeWidth="1.6" />
    <circle cx={-r * 0.3} cy={-r * 0.12} r="1.7" fill={ART.ink} />
    <circle cx={r * 0.3} cy={-r * 0.12} r="1.7" fill={ART.ink} />
    <path d={`M${-r * 0.3} ${r * 0.28} Q0 ${r * 0.45} ${r * 0.3} ${r * 0.28}`} fill="none" {...strokeProps} strokeWidth="1.4" />
  </g>
);

const Pillar: React.FC<{ x: number; y: number; h: number; fill: string }> = ({ x, y, h, fill }) => (
  <g>
    <rect x={x - 11} y={y} width="22" height={h} fill={fill} {...strokeProps} strokeWidth="1.4" />
    <rect x={x - 15} y={y - 7} width="30" height="7" fill={ART.grey} {...strokeProps} strokeWidth="1.4" />
    <rect x={x - 15} y={y + h} width="30" height="8" fill={ART.grey} {...strokeProps} strokeWidth="1.4" />
  </g>
);

const Person: React.FC<{ x: number; y: number; robe: string; scale?: number; crown?: boolean; staff?: boolean; halo?: boolean }> = ({ x, y, robe, scale = 1, crown, staff, halo }) => (
  <g transform={`translate(${x} ${y}) scale(${scale})`} {...strokeProps} strokeWidth="1.5">
    {halo && <circle cx="0" cy="-48" r="22" fill="none" stroke={ART.gold} strokeWidth="2.5" />}
    <path d="M-14 -28 C-22 0 -26 28 -24 46 L24 46 C26 28 22 0 14 -28 Z" fill={robe} />
    <path d="M-8 -26 L0 12 L8 -26" fill="none" strokeWidth="1.2" />
    <path d="M-14 -24 L-24 -6 M14 -24 L24 -8" fill="none" strokeWidth="4" stroke={ART.skin} />
    <circle cx="0" cy="-44" r="11" fill={ART.skin} />
    <path d="M-11 -46 C-10 -58 10 -58 11 -46" fill="#6b4b32" />
    {crown && <path d="M-11 -53 L-13 -66 L-5 -59 L0 -69 L5 -59 L13 -66 L11 -53 Z" fill={ART.gold} />}
    {staff && <line x1="26" y1="-62" x2="26" y2="50" stroke={ART.brown} strokeWidth="3.2" />}
  </g>
);

export const MajorScene: React.FC<{ id: number }> = ({ id }) => {
  switch (id) {
    case 0: // Fool
      return (
        <g {...strokeProps}>
          <rect width="200" height="264" fill="#cfe2e8" stroke="none" />
          <SunFace x={158} y={44} r={22} rays={16} />
          <path d="M0 200 Q40 175 95 195 Q150 180 200 150 L200 264 L0 264 Z" fill="#b7c892" strokeWidth="1.2" />
          <path d="M120 190 L178 182 L196 264 L92 264 Z" fill="#9b8f79" strokeWidth="1.4" />
          <Cloud x={46} y={48} scale={0.85} />
          <g transform="translate(95 138) rotate(-10)">
            <line x1="-20" y1="-10" x2="34" y2="-78" stroke={ART.brown} strokeWidth="4" />
            <path d="M26 -76 C42 -86 54 -70 42 -60 C34 -56 26 -62 26 -76 Z" fill={ART.purple} strokeWidth="1.5" />
            <circle cx="0" cy="-38" r="11" fill={ART.skin} strokeWidth="1.5" />
            <path d="M-12 -42 C-8 -58 12 -56 13 -42 Z" fill={ART.red} strokeWidth="1.4" />
            <circle cx="12" cy="-56" r="3.5" fill={ART.gold} />
            <path d="M-14 -26 L14 -28 L22 16 L-18 18 Z" fill={ART.gold} strokeWidth="1.6" />
            <path d="M-12 -22 L12 -24 M-14 -10 L15 -12 M-16 3 L18 1" stroke={ART.red} strokeWidth="2" />
            <path d="M-10 16 L-14 58 L-4 58 L0 20 M8 16 L20 52 L28 48 L16 14" fill="#4d6f8d" strokeWidth="1.6" />
            <path d="M-14 58 L-22 62 L-4 62 Z M20 52 L24 62 L31 53 Z" fill={ART.brown} strokeWidth="1.4" />
            <circle cx="-12" cy="2" r="5" fill={ART.cream} />
          </g>
          <path d="M48 224 C42 210 50 202 56 212 C60 202 70 210 62 224 Z" fill={ART.cream} strokeWidth="1.2" />
          <circle cx="54" cy="218" r="3" fill={ART.red} stroke="none" />
          {/* small white dog */}
          <g transform="translate(64 212)">
            <ellipse cx="0" cy="0" rx="14" ry="8" fill={ART.cream} strokeWidth="1.3" />
            <circle cx="12" cy="-8" r="7" fill={ART.cream} strokeWidth="1.3" />
            <path d="M14 -13 L18 -6 L11 -5 Z" fill="#b49a72" strokeWidth="1" />
            <path d="M-13 -3 Q-22 -12 -18 -16" fill="none" strokeWidth="2.5" />
            <line x1="-7" y1="6" x2="-8" y2="16" strokeWidth="2.5" />
            <line x1="7" y1="6" x2="8" y2="16" strokeWidth="2.5" />
          </g>
        </g>
      );
    case 1: // Magician
      return (
        <g {...strokeProps}>
          <rect width="200" height="264" fill="#d8e4dc" stroke="none" />
          <path d="M0 198 Q60 180 120 192 Q165 182 200 194 L200 264 L0 264 Z" fill="#7da069" strokeWidth="1.2" />
          {Array.from({ length: 9 }).map((_, i) => <circle key={i} cx={12 + i * 22} cy={224 + (i % 2) * 10} r="6" fill={ART.red} strokeWidth="1" />)}
          <g transform="translate(100 62)" fill="none" stroke={ART.gold} strokeWidth="3">
            <ellipse cx="-11" cy="0" rx="11" ry="7" /><ellipse cx="11" cy="0" rx="11" ry="7" />
          </g>
          <Person x={100} y={130} robe={ART.cream} scale={1.35} halo={false} />
          <path d="M82 100 L118 100 L132 162 L68 162 Z" fill={ART.red} {...strokeProps} strokeWidth="1.5" />
          <path d="M112 106 L124 52" stroke={ART.brown} strokeWidth="3.5" />
          <circle cx="125" cy="49" r="4.5" fill={ART.gold} />
          <path d="M88 112 L62 156" stroke={ART.skin} strokeWidth="7" />
          <rect x="44" y="164" width="112" height="10" fill={ART.brown} strokeWidth="1.5" />
          <path d="M50 174 L48 218 M150 174 L152 218" stroke={ART.brown} strokeWidth="6" />
          <SuitGlyph suit="pentacles" x={72} y={156} scale={0.33} />
          <SuitGlyph suit="cups" x={98} y={156} scale={0.35} />
          <SuitGlyph suit="swords" x={124} y={154} scale={0.32} />
        </g>
      );
    case 2: // High Priestess
      return (
        <g {...strokeProps}>
          <rect width="200" height="264" fill="#dfe7e5" stroke="none" />
          <path d="M25 0 Q70 40 100 20 Q130 40 175 0 L175 214 L25 214 Z" fill={ART.blue} opacity="0.85" strokeWidth="1.5" />
          <path d="M25 0 Q60 65 78 214 L25 214 Z M175 0 Q140 65 122 214 L175 214 Z" fill={ART.deepBlue} strokeWidth="1.2" />
          <Pillar x={42} y={24} h={192} fill="#26282e" />
          <Pillar x={158} y={24} h={192} fill="#f4efe4" />
          <text x="42" y="70" textAnchor="middle" fontSize="15" fill="#eee" fontFamily="serif">B</text>
          <text x="158" y="70" textAnchor="middle" fontSize="15" fill="#222" fontFamily="serif">J</text>
          <path d="M60 214 Q100 200 140 214 L140 236 L60 236 Z" fill="#cbb994" strokeWidth="1.2" />
          <path d="M112 232 A22 22 0 1 1 96 198 A17 17 0 1 0 112 232 Z" fill={ART.gold} strokeWidth="1.4" />
          <Person x={100} y={128} robe={ART.blue} scale={1.4} crown />
          <path d="M86 88 L114 88 L120 160 L80 160 Z" fill={ART.cream} strokeWidth="1.3" />
          <rect x="82" y="122" width="36" height="26" rx="2" fill="#e5d4ae" strokeWidth="1.3" />
          <text x="100" y="141" textAnchor="middle" fontSize="14" fill={ART.ink} fontFamily="serif">TORA</text>
          <circle cx="100" cy="76" r="9" fill={ART.cream} strokeWidth="1.3" />
        </g>
      );
    case 3: // Empress
      return (
        <g {...strokeProps}>
          <rect width="200" height="264" fill="#dce8cf" stroke="none" />
          <Hills y={196} fill="#b8cb8e" />
          {Array.from({ length: 22 }).map((_, i) => (
            <path key={i} d={`M${i * 10} 264 L${i * 10 + 3} 214 M${i * 10 + 3} 222 l-5 -6 M${i * 10 + 3} 228 l5 -6`} stroke="#8e7a2d" strokeWidth="1.8" fill="none" />
          ))}
          {/* shield with venus */}
          <path d="M132 132 C160 126 168 152 158 174 C148 188 132 186 128 170 C124 152 124 136 132 132 Z" fill="#c93f33" strokeWidth="1.6" />
          <circle cx="146" cy="151" r="6" fill="none" stroke={ART.gold} strokeWidth="2.2" />
          <path d="M146 157 L146 170 M140 164 L152 164" stroke={ART.gold} strokeWidth="2.2" />
          {/* throne cushions */}
          <path d="M54 168 Q100 152 142 168 L146 198 L50 198 Z" fill="#c96058" strokeWidth="1.6" />
          <path d="M64 120 Q100 102 136 120 L140 170 L60 170 Z" fill="#d47368" strokeWidth="1.5" />
          <Person x={100} y={132} robe="#e8e0c9" scale={1.3} />
          <path d="M88 130 Q100 152 114 130 L122 168 L78 168 Z" fill={ART.purple} strokeWidth="1.3" />
          {/* star crown */}
          {Array.from({ length: 12 }).map((_, i) => {
            const a = (Math.PI * (180 + i * 15)) / 180;
            return <circle key={i} cx={100 + Math.cos(a) * 21} cy={72 + Math.sin(a) * 21} r="3" fill={ART.sun} strokeWidth="0.8" />;
          })}
          <path d="M112 122 L130 76" stroke={ART.gold} strokeWidth="3" />
          <circle cx="131" cy="73" r="5" fill={ART.gold} strokeWidth="1.2" />
          <path d="M28 206 C22 182 34 170 38 186 C46 176 50 192 40 208 Z" fill={ART.green} strokeWidth="1.2" />
        </g>
      );
    case 4: // Emperor
      return (
        <g {...strokeProps}>
          <rect width="200" height="264" fill="#ead9c2" stroke="none" />
          <path d="M0 170 L30 110 L62 158 L95 90 L135 156 L170 102 L200 160 L200 210 L0 210 Z" fill="#b88964" strokeWidth="1.2" />
          {/* ram throne */}
          <rect x="48" y="80" width="104" height="126" rx="6" fill="#c99855" strokeWidth="1.8" />
          <circle cx="54" cy="82" r="10" fill={ART.gold} strokeWidth="1.4" />
          <circle cx="146" cy="82" r="10" fill={ART.gold} strokeWidth="1.4" />
          <path d="M50 118 C34 108 34 134 48 130 M150 118 C166 108 166 134 152 130" fill="none" stroke={ART.red} strokeWidth="5" />
          <Person x={100} y={130} robe={ART.red} scale={1.4} crown />
          <path d="M86 128 L114 128 L112 152 L88 152 Z" fill="#dfd7c5" strokeWidth="1.2" />
          <path d="M120 110 L126 64" stroke={ART.gold} strokeWidth="3.5" />
          <path d="M119 64 C119 52 135 52 132 62 C130 68 122 68 119 64 Z" fill={ART.gold} strokeWidth="1.4" />
          <circle cx="77" cy="154" r="10" fill={ART.gold} strokeWidth="1.4" />
          <path d="M52 198 L148 198 L158 224 L42 224 Z" fill="#a97840" strokeWidth="1.5" />
        </g>
      );
    case 5: // Hierophant
      return (
        <g {...strokeProps}>
          <rect width="200" height="264" fill="#e9dfcb" stroke="none" />
          <Pillar x={30} y={20} h={196} fill="#c7a36b" />
          <Pillar x={170} y={20} h={196} fill="#c7a36b" />
          <path d="M18 20 Q100 -8 182 20 L182 40 L18 40 Z" fill="#b88b4f" strokeWidth="1.5" />
          <rect x="54" y="182" width="92" height="14" fill="#c7a36b" strokeWidth="1.4" />
          <rect x="48" y="196" width="104" height="14" fill="#b8935c" strokeWidth="1.4" />
          <Person x={100} y={114} robe={ART.red} scale={1.3} crown />
          <path d="M88 94 L112 94 L110 136 L90 136 Z" fill={ART.cream} strokeWidth="1" />
          <path d="M100 100 L100 124 M92 110 L108 110" stroke={ART.gold} strokeWidth="3" />
          <path d="M126 130 L126 58 M118 68 L134 68 M120 76 L132 76" stroke={ART.gold} strokeWidth="3.2" />
          {/* two acolytes */}
          <g>
            <circle cx="70" cy="162" r="9" fill={ART.skin} strokeWidth="1.3" />
            <path d="M56 212 L58 174 L82 174 L84 212 Z" fill="#8e8373" strokeWidth="1.4" />
            <path d="M60 184 L80 178 M60 194 L80 188" stroke={ART.red} strokeWidth="3" />
            <circle cx="130" cy="162" r="9" fill={ART.skin} strokeWidth="1.3" />
            <path d="M116 212 L118 174 L142 174 L144 212 Z" fill={ART.red} strokeWidth="1.4" />
            <path d="M120 182 L140 194" stroke={ART.cream} strokeWidth="4" />
          </g>
          {/* crossed keys */}
          <path d="M86 212 L114 234 M114 212 L86 234" stroke={ART.gold} strokeWidth="3.5" />
          <circle cx="85" cy="211" r="4" fill="none" stroke={ART.gold} strokeWidth="2.4" />
          <circle cx="115" cy="211" r="4" fill="none" stroke={ART.gold} strokeWidth="2.4" />
        </g>
      );
    case 6: // Lovers
      return (
        <g {...strokeProps}>
          <rect width="200" height="264" fill="#d5e6ec" stroke="none" />
          <SunFace x={100} y={46} r={25} rays={20} />
          <path d="M0 176 Q45 140 90 174 Q145 136 200 170 L200 264 L0 264 Z" fill="#7fa578" strokeWidth="1.2" />
          {/* angel */}
          <g transform="translate(100 104)">
            <path d="M-18 -8 C-46 -34 -54 -4 -32 12 Z M18 -8 C46 -34 54 -4 32 12 Z" fill={ART.purple} strokeWidth="1.5" />
            <path d="M-15 -6 L15 -6 L20 30 L-20 30 Z" fill={ART.purple} strokeWidth="1.5" />
            <circle cx="0" cy="-18" r="11" fill={ART.skin} strokeWidth="1.4" />
            <circle cx="0" cy="-18" r="17" fill="none" stroke={ART.gold} strokeWidth="2.5" />
          </g>
          {/* trees */}
          <path d="M36 214 L38 132 M162 214 L162 130" stroke={ART.brown} strokeWidth="6" />
          <circle cx="38" cy="130" r="28" fill={ART.green} strokeWidth="1.4" />
          {[0, 1, 2, 3, 4, 5].map((i) => <circle key={i} cx={24 + (i % 3) * 13} cy={118 + Math.floor(i / 3) * 18} r="5" fill={ART.red} strokeWidth="1" />)}
          <circle cx="162" cy="128" r="26" fill={ART.teal} strokeWidth="1.4" />
          {[0, 1, 2, 3].map((i) => <path key={i} d={`M${150 + i * 8} ${120 + i * 4} c-8 -6 -8 6 0 8`} fill="none" stroke={ART.cream} strokeWidth="1.8" />)}
          {/* figures */}
          <circle cx="66" cy="160" r="10" fill={ART.skin} strokeWidth="1.3" />
          <path d="M56 172 L76 172 L82 226 L50 226 Z" fill={ART.skin} strokeWidth="1.4" />
          <path d="M56 172 L66 186 L76 172" fill={ART.green} strokeWidth="1.2" />
          <circle cx="134" cy="160" r="10" fill={ART.skin} strokeWidth="1.3" />
          <path d="M124 172 L144 172 L150 226 L118 226 Z" fill={ART.skin} strokeWidth="1.4" />
          <path d="M124 184 L144 184" stroke={ART.gold} strokeWidth="4" />
        </g>
      );
    case 7: // Chariot
      return (
        <g {...strokeProps}>
          <rect width="200" height="264" fill="#cddde6" stroke="none" />
          <path d="M0 182 L36 140 L70 178 L118 132 L164 176 L200 142 L200 264 L0 264 Z" fill="#b7c4c9" strokeWidth="1.2" />
          {/* canopy */}
          <rect x="48" y="46" width="104" height="10" fill={ART.gold} strokeWidth="1.4" />
          {[0, 1, 2, 3, 4].map((i) => <polygon key={i} points={starPoints(60 + i * 20, 51, 4, 1.8, 5)} fill={ART.deepBlue} stroke="none" />)}
          <path d="M52 56 L52 170 M148 56 L148 170" stroke={ART.grey} strokeWidth="4" />
          <path d="M46 56 Q100 36 154 56 Z" fill={ART.deepBlue} strokeWidth="1.4" />
          {/* chariot box */}
          <path d="M50 156 L150 156 L160 202 L40 202 Z" fill={ART.gold} strokeWidth="1.8" />
          <rect x="62" y="164" width="76" height="28" fill={ART.teal} strokeWidth="1.4" />
          {/* stars */}
          {[0, 1, 2].map((i) => <circle key={i} cx={74 + i * 26} cy={146} r="6" fill={ART.gold} strokeWidth="1.2" />)}
          {/* rider */}
          <Person x={100} y={114} robe={ART.cream} scale={1.05} crown />
          <path d="M86 82 L92 70 L97 78 L103 68 L109 78 L114 70 L116 82 Z" fill={ART.gold} strokeWidth="1.2" />
          {/* sphinxes */}
          <g transform="translate(66 212)">
            <ellipse cx="0" cy="6" rx="24" ry="13" fill="#262b2e" strokeWidth="1.5" />
            <circle cx="14" cy="-6" r="11" fill="#262b2e" strokeWidth="1.5" />
            <path d="M6 -12 L22 -12" stroke={ART.cream} strokeWidth="2.5" />
          </g>
          <g transform="translate(134 212)">
            <ellipse cx="0" cy="6" rx="24" ry="13" fill="#ece4d2" strokeWidth="1.5" />
            <circle cx="-14" cy="-6" r="11" fill="#ece4d2" strokeWidth="1.5" />
            <path d="M-22 -12 L-6 -12" stroke={ART.ink} strokeWidth="2.5" />
          </g>
        </g>
      );
    case 8: // Strength
      return (
        <g {...strokeProps}>
          <rect width="200" height="264" fill="#f0e3c8" stroke="none" />
          <SunFace x={156} y={40} r={16} rays={12} />
          <Hills y={188} fill="#c5d092" />
          <g transform="translate(100 44)" fill="none" stroke={ART.gold} strokeWidth="3">
            <ellipse cx="-10" cy="0" rx="10" ry="6.5" /><ellipse cx="10" cy="0" rx="10" ry="6.5" />
          </g>
          {/* woman */}
          <path d="M78 108 Q100 98 118 108 L130 196 Q98 210 68 196 Z" fill={ART.cream} strokeWidth="1.5" />
          <circle cx="98" cy="90" r="13" fill={ART.skin} strokeWidth="1.5" />
          <path d="M84 88 C80 68 118 66 114 90 C110 102 88 102 84 88 Z" fill="#b5653c" strokeWidth="1.3" />
          <path d="M86 120 Q120 114 138 142" fill="none" stroke={ART.skin} strokeWidth="7" />
          <path d="M110 122 Q134 132 146 152" fill="none" stroke={ART.skin} strokeWidth="7" />
          {/* lion */}
          <g transform="translate(138 164)">
            <path d="M-26 -16 C-8 -34 26 -28 34 -6 C42 12 34 38 12 40 L-24 40 Z" fill="#d89b43" strokeWidth="1.6" />
            <circle cx="12" cy="-14" r="24" fill="#a95433" strokeWidth="1.5" />
            <circle cx="14" cy="-12" r="15" fill="#d89b43" strokeWidth="1.4" />
            <circle cx="9" cy="-15" r="1.6" fill={ART.ink} stroke="none" />
            <path d="M14 -8 L18 -8 M12 -3 Q16 2 20 -3" fill="none" strokeWidth="1.4" />
            <path d="M-20 38 L-24 54 M-8 38 L-8 54 M22 36 L26 54" stroke="#d89b43" strokeWidth="6" />
          </g>
          {Array.from({ length: 8 }).map((_, i) => (
            <circle key={i} cx={32 + i * 18} cy={216 + (i % 3) * 9} r="4.5" fill={ART.red} strokeWidth="1" />
          ))}
        </g>
      );
    case 9: // Hermit
      return (
        <g {...strokeProps}>
          <rect width="200" height="264" fill="#c8d2d6" stroke="none" />
          <path d="M0 264 L0 188 L88 88 L130 154 L166 118 L200 176 L200 264 Z" fill="#8999a4" strokeWidth="1.4" />
          <path d="M88 88 L70 110 L86 106 L98 116 L108 106 Z" fill="#f4f6f7" strokeWidth="1.2" />
          <path d="M0 238 L74 172 L126 206 L200 164 L200 264 L0 264 Z" fill="#6d7d8c" strokeWidth="1.4" />
          {/* lantern glow */}
          <circle cx="72" cy="122" r="28" fill={ART.sun} opacity="0.32" stroke="none" />
          <Person x={106} y={154} robe="#686d78" scale={1.5} staff />
          <path d="M86 92 L126 92 L134 166 L78 166 Z" fill="#525964" strokeWidth="1.4" />
          {/* hood & beard */}
          <path d="M90 106 Q106 78 122 106 L116 122 L96 122 Z" fill="#5b626e" strokeWidth="1.4" />
          <path d="M98 112 L114 112 L108 132 Z" fill="#ece6da" strokeWidth="1.2" />
          <line x1="72" y1="120" x2="92" y2="130" stroke={ART.brown} strokeWidth="2.5" />
          {/* lantern */}
          <polygon points="58,114 86,114 90,136 54,136" fill={ART.gold} strokeWidth="1.5" />
          <polygon points="61,119 83,119 85,132 59,132" fill="#fff0a6" strokeWidth="1" />
          <polygon points={starPoints(72, 126, 6, 2.5, 6)} fill={ART.red} stroke="none" />
          <path d="M64 114 Q72 102 80 114" fill="none" strokeWidth="1.8" />
        </g>
      );
    case 10: // Wheel of Fortune
      return (
        <g {...strokeProps}>
          <rect width="200" height="264" fill="#e7d6ac" stroke="none" />
          <Cloud x={30} y={36} scale={0.8} /><Cloud x={168} y={42} scale={0.85} />
          <g transform="translate(100 132)">
            <circle r="66" fill={ART.gold} strokeWidth="2" />
            <circle r="52" fill="#f3e7cb" strokeWidth="1.6" />
            <circle r="24" fill={ART.gold} strokeWidth="1.5" />
            {Array.from({ length: 8 }).map((_, i) => (
              <line key={i} x1="0" y1="-24" x2="0" y2="-52" transform={`rotate(${i * 45})`} strokeWidth="2" />
            ))}
            <polygon points={starPoints(0, 0, 18, 7.5, 8)} fill={ART.red} strokeWidth="1" />
            <text x="0" y="-55" textAnchor="middle" fontSize="12" fill={ART.ink} fontFamily="serif">A</text>
            <text x="57" y="4" textAnchor="middle" fontSize="12" fill={ART.ink} fontFamily="serif">R</text>
            <text x="0" y="62" textAnchor="middle" fontSize="12" fill={ART.ink} fontFamily="serif">O</text>
            <text x="-57" y="4" textAnchor="middle" fontSize="12" fill={ART.ink} fontFamily="serif">T</text>
          </g>
          {/* four corner winged creatures */}
          {[[28, 24], [172, 24], [28, 228], [172, 228]].map(([x, y], i) => (
            <g key={i} transform={`translate(${x} ${y})`}>
              <path d="M-16 -10 L16 -10 L12 14 L-12 14 Z" fill={[ART.red, ART.blue, ART.green, ART.purple][i]} strokeWidth="1.2" />
              <circle cx="0" cy="-14" r="8" fill={ART.gold} strokeWidth="1.2" />
              <path d="M-14 -2 L-24 -16 M14 -2 L24 -16" strokeWidth="1.5" />
            </g>
          ))}
          {/* serpent descending & anubis rising */}
          <path d="M52 70 C34 100 38 156 54 184" fill="none" stroke={ART.red} strokeWidth="8" />
          <circle cx="52" cy="68" r="6" fill={ART.red} strokeWidth="1.4" />
          <path d="M146 190 C164 158 160 102 146 78" fill="none" stroke={ART.teal} strokeWidth="8" />
          <circle cx="145" cy="75" r="7" fill={ART.gold} strokeWidth="1.4" />
          {/* sphinx on top */}
          <path d="M74 50 Q100 24 126 50 Z" fill="#d58f45" strokeWidth="1.4" />
          <circle cx="100" cy="32" r="9" fill="#d58f45" strokeWidth="1.4" />
        </g>
      );
    case 11: // Justice
      return (
        <g {...strokeProps}>
          <rect width="200" height="264" fill="#d8e2dc" stroke="none" />
          <Pillar x={36} y={20} h={200} fill="#d2c4a7" />
          <Pillar x={164} y={20} h={200} fill="#d2c4a7" />
          <path d="M18 20 L182 20 L182 38 L18 38 Z" fill="#bfae8b" strokeWidth="1.5" />
          <path d="M60 38 L140 38 L134 204 L66 204 Z" fill="#c65b44" strokeWidth="1.5" />
          <Person x={100} y={126} robe={ART.red} scale={1.4} crown />
          {/* sword */}
          <path d="M132 66 L138 66 L138 154 L132 154 Z" fill="#dfe5e8" strokeWidth="1.3" />
          <path d="M135 40 L140 66 L130 66 Z" fill="#dfe5e8" strokeWidth="1.3" />
          <path d="M120 148 L150 148" stroke={ART.gold} strokeWidth="4" />
          {/* scales */}
          <line x1="68" y1="88" x2="68" y2="146" stroke={ART.gold} strokeWidth="3" />
          <path d="M42 92 L94 92" stroke={ART.gold} strokeWidth="3" />
          <path d="M48 92 L40 116 L56 116 Z M88 92 L80 116 L96 116 Z" fill={ART.gold} strokeWidth="1.3" />
          <path d="M72 110 L106 110 L118 168 L62 168 Z" fill={ART.teal} strokeWidth="1.4" />
          <path d="M72 128 L104 128" stroke={ART.gold} strokeWidth="3" />
        </g>
      );
    case 12: // Hanged Man
      return (
        <g {...strokeProps}>
          <rect width="200" height="264" fill="#d7e5e7" stroke="none" />
          <Hills y={226} fill="#8da884" />
          {/* tree */}
          <path d="M22 236 L28 34 M48 56 L178 56 M32 98 L60 68" fill="none" stroke={ART.brown} strokeWidth="10" />
          {Array.from({ length: 16 }).map((_, i) => <ellipse key={i} cx={20 + (i % 4) * 9} cy={34 + Math.floor(i / 4) * 28} rx="9" ry="6" fill={ART.green} strokeWidth="1" />)}
          {Array.from({ length: 10 }).map((_, i) => <ellipse key={i} cx={60 + i * 12} cy={48} rx="10" ry="7" fill={ART.green} strokeWidth="1" />)}
          <line x1="142" y1="58" x2="112" y2="102" stroke={ART.cream} strokeWidth="2.2" />
          {/* inverted figure */}
          <g transform="translate(112 110)">
            <path d="M-6 -58 L10 -10 L-4 -4 L-16 -52 Z" fill={ART.red} strokeWidth="1.5" />
            <path d="M-4 -22 L28 -34" stroke={ART.blue} strokeWidth="9" />
            <circle cx="28" cy="-35" r="4" fill={ART.blue} strokeWidth="1" />
            <path d="M-22 0 L20 0 L24 46 C10 54 -10 54 -24 46 Z" fill={ART.blue} strokeWidth="1.6" />
            <circle cx="0" cy="60" r="13" fill={ART.skin} strokeWidth="1.4" />
            <circle cx="0" cy="60" r="20" fill="none" stroke={ART.sun} strokeWidth="2.5" />
            <path d="M-12 52 Q0 76 12 52" fill="#9c6b3c" strokeWidth="1.2" />
            <path d="M-14 10 L-28 34 M14 10 L26 34" stroke={ART.blue} strokeWidth="8" />
          </g>
        </g>
      );
    case 13: // Death
      return (
        <g {...strokeProps}>
          <rect width="200" height="264" fill="#c4d5dc" stroke="none" />
          <path d="M0 154 L44 114 L84 152 L138 106 L200 152 L200 264 L0 264 Z" fill="#9cb0ba" strokeWidth="1.2" />
          <path d="M152 126 L166 68 L176 126 Z" fill={ART.gold} opacity="0.7" stroke="none" />
          <path d="M0 204 Q60 186 120 204 Q160 194 200 204 L200 264 L0 264 Z" fill="#8c866f" strokeWidth="1.2" />
          {/* river */}
          <path d="M0 218 Q60 210 120 220 Q165 212 200 218 L200 236 Q130 230 70 238 L0 234 Z" fill={ART.blue} stroke="none" />
          {/* black horse */}
          <path d="M46 200 C38 168 56 150 80 152 L102 142 L114 116 L128 118 L126 132 L140 140 L128 150 L120 162 L130 196 L120 198 L110 174 L72 178 L64 202 Z" fill="#f2efe6" strokeWidth="1.6" />
          <path d="M74 176 L66 210 M104 174 L112 210" stroke={ART.cream} strokeWidth="5" />
          {/* skeleton armor */}
          <path d="M82 118 L106 118 L110 156 L78 156 Z" fill={ART.grey} strokeWidth="1.5" />
          <circle cx="95" cy="104" r="11" fill="#eceae4" strokeWidth="1.4" />
          <path d="M84 100 L106 100 M86 94 L104 94" stroke={ART.ink} strokeWidth="2" />
          <circle cx="91" cy="104" r="2" fill={ART.ink} /><circle cx="99" cy="104" r="2" fill={ART.ink} />
          {/* black banner with white rose */}
          <line x1="112" y1="126" x2="136" y2="38" stroke={ART.ink} strokeWidth="3" />
          <path d="M134 40 L76 32 L86 76 L134 66 Z" fill="#23272c" strokeWidth="1.6" />
          <circle cx="105" cy="54" r="11" fill={ART.cream} strokeWidth="1.3" />
          <polygon points={starPoints(105, 54, 8, 4, 5)} fill={ART.cream} strokeWidth="1.2" />
          {/* kneeling figures */}
          <circle cx="50" cy="218" r="7" fill={ART.skin} strokeWidth="1.2" />
          <path d="M38 238 Q50 220 62 238 Z" fill={ART.red} strokeWidth="1.2" />
          {/* white rose on ground */}
          <circle cx="152" cy="222" r="6" fill={ART.cream} strokeWidth="1.2" />
        </g>
      );
    case 14: // Temperance
      return (
        <g {...strokeProps}>
          <rect width="200" height="264" fill="#dce7dc" stroke="none" />
          <path d="M120 190 L152 112 L182 190 Z" fill="#aab8c2" strokeWidth="1.2" />
          <path d="M0 200 Q80 184 200 204 L200 264 L0 264 Z" fill="#8fb383" strokeWidth="1.2" />
          {/* wings */}
          <path d="M86 116 C40 80 22 114 52 156 L86 150 Z M114 116 C160 80 178 114 148 156 L114 150 Z" fill={ART.red} strokeWidth="1.5" />
          <path d="M84 118 C50 96 38 116 56 146 Z M116 118 C150 96 162 116 144 146 Z" fill={ART.purple} strokeWidth="1.2" />
          <Person x={100} y={128} robe={ART.cream} scale={1.35} halo />
          <polygon points="100,126 109,140 91,140" fill="#e09038" strokeWidth="1.2" />
          {/* jugs */}
          <path d="M68 132 L88 138 L86 152 L64 146 Z" fill={ART.gold} strokeWidth="1.4" />
          <path d="M114 166 L134 158 L138 174 L116 182 Z" fill={ART.gold} strokeWidth="1.4" />
          <path d="M66 146 Q82 156 120 168" fill="none" stroke={ART.blue} strokeWidth="3.5" />
          <path d="M40 236 Q100 218 160 236" fill="none" stroke={ART.blue} strokeWidth="10" />
          <circle cx="48" cy="218" r="4" fill={ART.sun} /><circle cx="56" cy="224" r="4" fill={ART.sun} />
        </g>
      );
    case 15: // Devil
      return (
        <g {...strokeProps}>
          <rect width="200" height="264" fill="#3a2b2a" stroke="none" />
          {/* bat wings */}
          <path d="M88 110 C50 44 20 58 32 110 L44 98 L54 118 L66 106 L76 126 L90 124 Z" fill="#5b3434" stroke={ART.ink} strokeWidth="1.5" />
          <path d="M112 110 C150 44 180 58 168 110 L156 98 L146 118 L134 106 L124 126 L110 124 Z" fill="#5b3434" stroke={ART.ink} strokeWidth="1.5" />
          {/* inverted pentagram */}
          <polygon points={starPoints(100, 58, 16, 6.5, 5, 90)} fill={ART.cream} strokeWidth="1.2" />
          {/* devil body */}
          <path d="M80 100 L120 100 L132 160 L68 160 Z" fill="#5c4a44" stroke={ART.ink} strokeWidth="1.6" />
          <circle cx="100" cy="86" r="18" fill="#6b4d43" stroke={ART.ink} strokeWidth="1.5" />
          <path d="M86 76 L76 48 L94 68 M114 76 L124 48 L106 68" fill="#d4c5a2" stroke={ART.ink} strokeWidth="1.4" />
          <circle cx="93" cy="84" r="2.8" fill={ART.sun} /><circle cx="107" cy="84" r="2.8" fill={ART.sun} />
          {/* pitchfork & torch */}
          <path d="M124 118 L156 88 M152 82 L162 94 M154 86 L148 78" stroke={ART.gold} strokeWidth="3" fill="none" />
          <path d="M76 126 C66 108 58 104 54 112" fill="none" stroke={ART.gold} strokeWidth="3" />
          <path d="M54 112 C44 100 52 92 56 98 C60 92 64 104 54 112 Z" fill={ART.sun} strokeWidth="1.2" />
          {/* pedestal */}
          <rect x="56" y="158" width="88" height="26" fill="#4b423d" stroke={ART.ink} strokeWidth="1.6" />
          {/* chained figures */}
          <g transform="translate(72 198)">
            <circle cx="0" cy="-22" r="9" fill={ART.skin} stroke={ART.ink} strokeWidth="1.2" />
            <path d="M-11 -12 L11 -12 L14 24 L-14 24 Z" fill="#c46b4e" stroke={ART.ink} strokeWidth="1.4" />
            <path d="M-4 -20 Q0 -14 4 -20" stroke={ART.gold} strokeWidth="2" fill="none" />
          </g>
          <g transform="translate(128 198)">
            <circle cx="0" cy="-22" r="9" fill={ART.skin} stroke={ART.ink} strokeWidth="1.2" />
            <path d="M-11 -12 L11 -12 L14 24 L-14 24 Z" fill="#8a6f55" stroke={ART.ink} strokeWidth="1.4" />
            <path d="M-4 -20 Q0 -14 4 -20" stroke={ART.gold} strokeWidth="2" fill="none" />
          </g>
          <path d="M72 178 Q100 166 128 178" fill="none" stroke="#a9a29a" strokeWidth="2.5" strokeDasharray="4 3" />
        </g>
      );
    case 16: // Tower
      return (
        <g {...strokeProps}>
          <rect width="200" height="264" fill="#29384b" stroke="none" />
          <Stars points={[[24, 24, 4], [176, 30, 5], [150, 76, 3.5], [36, 86, 4]]} />
          {/* lightning */}
          <path d="M186 8 L136 46 L154 50 L98 92 L118 56 L102 52 L138 8 Z" fill={ART.sun} strokeWidth="1.4" />
          {/* tower */}
          <path d="M74 80 L126 80 L136 246 L64 246 Z" fill="#b9b3a7" strokeWidth="1.8" />
          <path d="M66 78 L134 78 L140 66 L126 58 L100 52 L74 58 L60 66 Z" fill={ART.gold} strokeWidth="1.6" />
          {/* falling crown */}
          <path d="M128 24 L142 14 L150 28 L164 22 L158 44 Z" fill={ART.gold} strokeWidth="1.5" transform="rotate(28 146 28)" />
          <rect x="92" y="112" width="16" height="28" rx="8" fill="#29384b" strokeWidth="1.3" />
          {/* flames */}
          {[[68, 92], [126, 104], [66, 152], [124, 172], [96, 80], [118, 142]].map(([x, y], i) => (
            <path key={i} d={`M${x - 8} ${y + 10} C${x - 14} ${y - 4} ${x} ${y - 14} ${x} ${y - 22} C${x + 4} ${y - 10} ${x + 14} ${y} ${x + 6} ${y + 12} Z`} fill={i % 2 ? ART.sun : ART.red} strokeWidth="1.2" />
          ))}
          {/* falling people */}
          <g transform="translate(46 142) rotate(-38)">
            <circle cx="0" cy="-16" r="8" fill={ART.skin} strokeWidth="1.3" />
            <path d="M-10 -8 L10 -8 L12 26 L-12 26 Z" fill={ART.red} strokeWidth="1.4" />
            <path d="M-10 -4 L-22 -18 M10 -4 L20 -20" stroke={ART.skin} strokeWidth="5" />
          </g>
          <g transform="translate(154 178) rotate(32)">
            <circle cx="0" cy="-16" r="8" fill={ART.skin} strokeWidth="1.3" />
            <path d="M-10 -8 L10 -8 L12 26 L-12 26 Z" fill={ART.blue} strokeWidth="1.4" />
            <path d="M-10 -4 L-22 -18 M10 -4 L20 -20" stroke={ART.skin} strokeWidth="5" />
          </g>
        </g>
      );
    case 17: // Star
      return (
        <g {...strokeProps}>
          <rect width="200" height="264" fill="#2b4b63" stroke="none" />
          <polygon points={starPoints(100, 52, 28, 10, 8)} fill={ART.sun} strokeWidth="1.4" />
          {[[40, 40], [158, 34], [30, 90], [168, 88], [62, 24], [136, 104], [24, 128]].map(([x, y], i) => (
            <polygon key={i} points={starPoints(x, y, i === 5 ? 13 : 11, 4.2, 8)} fill="#e8e2cf" strokeWidth="1.2" />
          ))}
          <Hills y={184} fill="#6e8b72" />
          <path d="M104 198 Q134 190 160 202 Q180 210 200 204 L200 264 L96 264 Z" fill={ART.blue} strokeWidth="1.2" />
          <path d="M0 204 Q48 190 100 204 L96 264 L0 264 Z" fill="#98b17b" strokeWidth="1.2" />
          {/* tree & ibis */}
          <path d="M32 192 L34 136" stroke={ART.brown} strokeWidth="4" />
          <circle cx="34" cy="130" r="17" fill={ART.green} strokeWidth="1.3" />
          <path d="M30 122 C44 120 46 134 36 136" fill="none" stroke={ART.cream} strokeWidth="3" />
          {/* kneeling woman */}
          <g transform="translate(94 158)">
            <circle cx="0" cy="-24" r="10" fill={ART.skin} strokeWidth="1.3" />
            <path d="M-10 -14 L10 -14 L16 20 L-14 22 Z" fill={ART.skin} strokeWidth="1.4" />
            <path d="M-12 16 L-34 36 L-10 38 M12 18 L26 42 L46 40" fill="none" stroke={ART.skin} strokeWidth="9" />
            {/* two jugs */}
            <path d="M-32 20 L-20 24 L-22 36 L-36 32 Z" fill={ART.gold} strokeWidth="1.3" />
            <path d="M26 26 L40 24 L42 38 L28 40 Z" fill={ART.gold} strokeWidth="1.3" />
            <path d="M-28 34 Q-38 48 -30 62 M36 38 Q52 46 54 58" fill="none" stroke="#8fd0e8" strokeWidth="3" />
          </g>
        </g>
      );
    case 18: // Moon
      return (
        <g {...strokeProps}>
          <rect width="200" height="264" fill="#23394f" stroke="none" />
          {/* moon face */}
          <g transform="translate(100 50)">
            <circle r="28" fill={ART.gold} strokeWidth="1.5" />
            <path d="M6 -26 A27 27 0 1 0 6 26 A21 21 0 1 1 6 -26 Z" fill="#f4d77c" strokeWidth="1" />
            <path d="M-16 -8 L-10 -8 M-18 4 L-10 4 M-15 12 Q-11 15 -8 12" stroke={ART.ink} strokeWidth="1.5" fill="none" />
            {Array.from({ length: 16 }).map((_, i) => (
              <path key={i} transform={`rotate(${i * 22.5})`} d="M0 -32 L4 -46 L-4 -46 Z" fill={i % 2 ? ART.gold : ART.sun} strokeWidth="0.8" />
            ))}
          </g>
          <path d="M0 176 Q60 158 120 176 Q166 164 200 176 L200 264 L0 264 Z" fill="#7f9168" strokeWidth="1.3" />
          {/* two towers */}
          {[38, 162].map((x) => (
            <g key={x}>
              <rect x={x - 13} y={112} width="26" height="74" fill="#a7a8a3" strokeWidth="1.5" />
              <path d={`M${x - 17} 112 L${x + 17} 112 L${x + 17} 104 L${x + 11} 104 L${x + 11} 108 L${x - 11} 108 L${x - 11} 104 L${x - 17} 104 Z`} fill="#8c8e8b" strokeWidth="1.3" />
              <rect x={x - 5} y={126} width="10" height="18" fill="#23394f" strokeWidth="1.2" />
            </g>
          ))}
          {/* winding path & water */}
          <path d="M92 264 Q80 220 106 198 Q126 182 98 172 Q84 168 100 164 Q120 160 98 156" fill="none" stroke={ART.sun} strokeWidth="10" opacity="0.75" />
          <path d="M0 228 Q50 222 100 230 Q150 238 200 228 L200 264 L0 264 Z" fill={ART.blue} strokeWidth="1.4" />
          {/* crayfish */}
          <ellipse cx="100" cy="234" rx="10" ry="7" fill={ART.red} strokeWidth="1.3" />
          <path d="M92 230 L84 224 L86 232 M108 230 L116 224 L114 232" fill={ART.red} strokeWidth="1.5" />
          {/* two dogs/wolves */}
          {[68, 132].map((x, i) => (
            <g key={x} transform={`translate(${x} 186) scale(${i ? -1 : 1} 1)`}>
              <ellipse cx="0" cy="6" rx="14" ry="7" fill={i ? '#c5a474' : '#b7b0a2'} strokeWidth="1.3" />
              <circle cx="11" cy="-2" r="6" fill={i ? '#c5a474' : '#b7b0a2'} strokeWidth="1.3" />
              <path d="M8 -7 L10 -13 L14 -7" fill={i ? '#c5a474' : '#b7b0a2'} strokeWidth="1.2" />
              <path d="M12 -2 L19 -4" strokeWidth="2" />
              <line x1="-8" y1="12" x2="-8" y2="20" strokeWidth="2.5" />
              <line x1="8" y1="12" x2="8" y2="20" strokeWidth="2.5" />
            </g>
          ))}
        </g>
      );
    case 19: // Sun
      return (
        <g {...strokeProps}>
          <rect width="200" height="264" fill="#b9dce8" stroke="none" />
          <SunFace x={100} y={56} r={34} rays={24} />
          <rect x="0" y="190" width="200" height="74" fill="#9ec07a" stroke="none" />
          {/* garden wall */}
          <rect x="0" y="166" width="200" height="30" fill="#c4b08c" strokeWidth="1.4" />
          {Array.from({ length: 4 }).map((_, i) => (
            <g key={i} transform={`translate(${26 + i * 48} 154)`}>
              <line x1="0" y1="12" x2="0" y2="-12" stroke={ART.green} strokeWidth="2.5" />
              <circle cx="0" cy="-16" r="13" fill={ART.sun} strokeWidth="1.2" />
              <circle cx="0" cy="-16" r="5" fill="#6b4324" strokeWidth="1" />
            </g>
          ))}
          {/* white horse */}
          <path d="M44 218 C40 192 64 184 96 188 L120 180 L128 160 L144 162 L142 176 L154 184 L140 192 L134 206 L140 236 L128 236 L120 214 L74 216 L64 238 L52 238 L54 218 Z" fill={ART.cream} strokeWidth="1.6" />
          <path d="M48 196 Q30 188 34 212" fill="none" stroke={ART.cream} strokeWidth="7" />
          {/* child with banner */}
          <line x1="132" y1="188" x2="106" y2="90" stroke={ART.brown} strokeWidth="3" />
          <path d="M108 92 L172 100 L168 132 L106 122 Z" fill={ART.red} strokeWidth="1.5" />
          <circle cx="96" cy="136" r="11" fill={ART.skin} strokeWidth="1.4" />
          <path d="M86 132 Q96 120 108 134" fill={ART.sun} strokeWidth="1.2" />
          <path d="M88 148 L106 148 L112 182 L84 182 Z" fill={ART.skin} strokeWidth="1.4" />
          <path d="M90 180 L84 198 M106 180 L112 194" stroke={ART.skin} strokeWidth="7" />
          <path d="M84 154 Q70 158 66 174" fill="none" stroke={ART.skin} strokeWidth="6" />
        </g>
      );
    case 20: // Judgement
      return (
        <g {...strokeProps}>
          <rect width="200" height="264" fill="#cfdde4" stroke="none" />
          {/* clouds */}
          <Cloud x={42} y={44} scale={1} /><Cloud x={156} y={36} scale={1.1} />
          {/* archangel */}
          <g transform="translate(108 82)">
            <path d="M-16 -6 C-52 -34 -58 4 -26 18 Z M16 -6 C52 -34 58 4 26 18 Z" fill={ART.cream} strokeWidth="1.4" />
            <circle cx="0" cy="-22" r="11" fill={ART.skin} strokeWidth="1.3" />
            <circle cx="0" cy="-22" r="16" fill="none" stroke={ART.gold} strokeWidth="2" />
            <path d="M-14 -10 L14 -10 L18 24 L-18 24 Z" fill={ART.blue} strokeWidth="1.5" />
            {/* trumpet */}
            <path d="M-4 -20 L-52 2 L-48 14 L-2 -12 Z" fill={ART.gold} strokeWidth="1.4" />
            <path d="M-48 -4 L-60 16 L-40 20 Z" fill={ART.gold} strokeWidth="1.4" />
            <path d="M-50 6 L-30 -14 L-26 -8 L-46 10 Z" fill={ART.cream} strokeWidth="1" />
          </g>
          <path d="M0 202 Q60 184 120 202 Q166 188 200 202 L200 264 L0 264 Z" fill="#8ea78e" strokeWidth="1.2" />
          {/* coffins */}
          {[36, 100, 164].map((x, i) => (
            <g key={x} transform={`translate(${x} ${212 - (i === 1 ? 8 : 0)})`}>
              <path d="M-20 14 L20 14 L16 34 L-16 34 Z" fill="#8d7d68" strokeWidth="1.4" />
              <circle cx="0" cy="-6" r="8" fill={ART.skin} strokeWidth="1.2" />
              <path d="M-10 4 L10 4 L14 16 L-14 16 Z" fill={ART.cream} strokeWidth="1.2" />
              <path d="M-8 4 L-14 -10 M8 4 L14 -10" stroke={ART.skin} strokeWidth="4" />
            </g>
          ))}
        </g>
      );
    case 21: // World
    default:
      return (
        <g {...strokeProps}>
          <rect width="200" height="264" fill="#c9dfe6" stroke="none" />
          {/* laurel wreath */}
          <ellipse cx="100" cy="132" rx="56" ry="92" fill="none" stroke={ART.green} strokeWidth="13" />
          <ellipse cx="100" cy="132" rx="56" ry="92" fill="none" stroke={ART.ink} strokeWidth="1.5" strokeDasharray="5 5" />
          <path d="M64 36 Q100 22 136 36" fill="none" stroke={ART.purple} strokeWidth="7" />
          <path d="M64 228 Q100 242 136 228" fill="none" stroke={ART.purple} strokeWidth="7" />
          {/* dancer */}
          <g transform="translate(100 126)">
            <circle cx="0" cy="-40" r="12" fill={ART.skin} strokeWidth="1.4" />
            <path d="M-12 -46 Q0 -60 12 -44" fill="#8b5a36" strokeWidth="1.2" />
            <path d="M-12 -26 L12 -26 L16 22 L-14 22 Z" fill={ART.skin} strokeWidth="1.5" />
            <path d="M-12 -24 C-30 -42 -34 -18 -24 -4 L-8 2 Z" fill={ART.purple} strokeWidth="1.3" />
            <path d="M-8 20 L-20 60 L-10 64 L2 28 M8 20 L20 48 L28 38" fill="none" stroke={ART.skin} strokeWidth="8" />
            <line x1="-28" y1="-18" x2="-18" y2="-34" stroke={ART.gold} strokeWidth="3" />
            <line x1="26" y1="-8" x2="30" y2="-28" stroke={ART.gold} strokeWidth="3" />
          </g>
          {/* four living creatures */}
          {[[24, 28, ART.brown], [176, 28, ART.gold], [24, 232, ART.blue], [176, 232, ART.red]].map(([x, y, c], i) => (
            <g key={i} transform={`translate(${x} ${y})`}>
              <circle cx="0" cy="0" r="14" fill={c as string} strokeWidth="1.3" />
              <circle cx="-4" cy="-2" r="1.6" fill={ART.cream} stroke="none" />
              <circle cx="4" cy="-2" r="1.6" fill={ART.cream} stroke="none" />
            </g>
          ))}
        </g>
      );
  }
};
