import React from 'react';
import type { SpreadDef } from '@/types/tarot';

export interface GeoSegment {
  from: [number, number];
  to: [number, number];
  color?: string;
  dashed?: boolean;
  opacity?: number;
  width?: number;
}

const GOLD = '#d4af61';

export function getGeometrySegments(spread: SpreadDef): GeoSegment[] {
  const pos = Object.fromEntries(spread.positions.map((p) => [p.id, p]));
  const pt = (id: string): [number, number] => [pos[id]?.x ?? 50, pos[id]?.y ?? 50];
  const seg = (a: string, b: string, extra: Partial<GeoSegment> = {}): GeoSegment => ({
    from: pt(a),
    to: pt(b),
    ...extra,
  });

  switch (spread.layoutKind) {
    case 'timeline': {
      const ids = spread.positions.map((p) => p.id);
      const links = ids.slice(0, -1).map((id, i) => seg(id, ids[i + 1], { opacity: 0.45, width: 1.3 }));
      links.push(seg(ids[0], ids[ids.length - 1], { dashed: true, opacity: 0.2 }));
      return links;
    }
    case 'fourBeat':
      return [
        seg('qi', 'cheng', { color: '#d97745', opacity: 0.65, width: 1.6 }),
        seg('cheng', 'zhuan', { color: '#5aa3c9', opacity: 0.6, width: 1.5 }),
        seg('zhuan', 'he', { color: '#8fd3c8', opacity: 0.65, width: 1.6 }),
        seg('qi', 'he', { dashed: true, opacity: 0.2 }),
      ];
    case 'cross': {
      const P = spread.positions;
      const s = (a: number, b: number, color?: string, op = 0.5, dashed = false): GeoSegment => ({
        from: [P[a].x, P[a].y], to: [P[b].x, P[b].y], color, opacity: op, dashed,
      });
      return [
        s(0, 1, P[0].accent, 0.55), s(1, 2, P[2].accent, 0.55), s(3, 1, undefined, 0.45), s(1, 4, undefined, 0.45),
        s(0, 3, undefined, 0.25, true), s(3, 2, undefined, 0.25, true), s(2, 4, undefined, 0.25, true), s(4, 0, undefined, 0.25, true),
      ];
    }
    case 'mirror':
      return [
        seg('charm', 'type', { opacity: 0.45 }),
        seg('charm', 'block', { opacity: 0.45 }),
        seg('type', 'outlook', { opacity: 0.45, color: '#8fd3c8' }),
        seg('block', 'outlook', { opacity: 0.45, color: '#8fd3c8' }),
        seg('charm', 'outlook', { dashed: true, opacity: 0.2 }),
        seg('type', 'block', { dashed: true, opacity: 0.2 }),
      ];
    case 'branches':
      return [
        seg('self', 'aPath', { color: '#e8c77e', opacity: 0.6, width: 1.4 }),
        seg('aPath', 'aOut', { color: '#e8c77e', opacity: 0.6, width: 1.4 }),
        seg('self', 'bPath', { color: '#8fd3c8', opacity: 0.6, width: 1.4 }),
        seg('bPath', 'bOut', { color: '#8fd3c8', opacity: 0.6, width: 1.4 }),
      ];
    case 'compass':
      return [
        seg('air', 'fire', { opacity: 0.45 }),
        seg('fire', 'water', { opacity: 0.45 }),
        seg('water', 'earth', { opacity: 0.45 }),
        seg('earth', 'air', { opacity: 0.45 }),
        seg('air', 'water', { dashed: true, opacity: 0.28 }),
        seg('earth', 'fire', { dashed: true, opacity: 0.28 }),
      ];
    case 'pyramid':
      return [
        seg('foundation', 'outlook', { opacity: 0.5 }),
        seg('outlook', 'resource', { opacity: 0.5 }),
        seg('foundation', 'resource', { opacity: 0.5 }),
        seg('strategy', 'challenge', { opacity: 0.4 }),
        seg('foundation', 'strategy', { opacity: 0.32 }),
        seg('strategy', 'outlook', { opacity: 0.32 }),
        seg('outlook', 'challenge', { opacity: 0.32 }),
        seg('challenge', 'resource', { opacity: 0.32 }),
        seg('outlook', 'drive', { dashed: true, opacity: 0.2 }),
      ];
    case 'pentagram': {
      const P = spread.positions;
      const starIdx = [0, 2, 4, 1, 3, 0];
      const ringIdx = [0, 1, 2, 3, 4, 0];
      const mk = (arr: number[], dashed: boolean, opacity: number): GeoSegment[] =>
        arr.slice(0, 5).map((a, i) => ({ from: [P[a].x, P[a].y], to: [P[arr[i + 1]].x, P[arr[i + 1]].y], dashed, opacity, width: dashed ? 1.2 : 1.4 }));
      return [...mk(starIdx, false, 0.5), ...mk(ringIdx, true, 0.2)];
    }
    case 'nineGrid': {
      const lines: GeoSegment[] = [
        { from: [35, 8], to: [35, 92], opacity: 0.3 },
        { from: [65, 8], to: [65, 92], opacity: 0.3 },
        { from: [8, 33.3], to: [92, 33.3], opacity: 0.3 },
        { from: [8, 66.7], to: [92, 66.7], opacity: 0.3 },
      ];
      const P = spread.positions;
      const c = 4; // center position index
      [0, 2, 6, 8].forEach((idx) => {
        lines.push({ from: [P[idx].x, P[idx].y], to: [P[c].x, P[c].y], dashed: true, opacity: 0.16 });
      });
      return lines;
    }
    case 'hexagram': {
      const P = spread.positions;
      const pt = (i: number): [number, number] => [P[i].x, P[i].y];
      const segs: GeoSegment[] = [];
      // outer hexagon (faint dashed)
      for (let i = 0; i < 6; i++) {
        segs.push({ from: pt(i), to: pt((i + 1) % 6), dashed: true, opacity: 0.2 });
      }
      // two overlapping triangles: down (0,2,4) and up (3,5,1)
      const triDown = [0, 2, 4, 0];
      const triUp = [3, 5, 1, 3];
      [triDown, triUp].forEach((tri) => {
        for (let i = 0; i < 3; i++) {
          segs.push({ from: pt(tri[i]), to: pt(tri[i + 1]), opacity: 0.6, width: 1.5 });
        }
      });
      // faint spokes to center
      for (let i = 0; i < 6; i++) {
        segs.push({ from: pt(i), to: pt(6), dashed: true, opacity: 0.14 });
      }
      return segs;
    }
    case 'celtic':
      return [
        seg('c4', 'c6', { opacity: 0.3 }),
        seg('c5', 'c3', { opacity: 0.3 }),
        seg('c10', 'c7', { dashed: true, opacity: 0.35 }),
      ];
    case 'diamond':
      return [
        seg('past', 'innerNow', { opacity: 0.6, width: 1.5 }),
        seg('innerNow', 'future', { opacity: 0.6, width: 1.5 }),
        seg('future', 'outerNow', { opacity: 0.6, width: 1.5 }),
        seg('outerNow', 'past', { opacity: 0.6, width: 1.5 }),
        seg('innerNow', 'outerNow', { color: '#8fd3c8', opacity: 0.55, width: 1.4 }),
        seg('past', 'future', { dashed: true, opacity: 0.25 }),
      ];
    case 'triChoice':
      return [
        seg('self', 'aNow', { color: '#e8c77e', opacity: 0.65, width: 1.5 }),
        seg('aNow', 'aOut', { color: '#e8c77e', opacity: 0.6, width: 1.4 }),
        seg('self', 'bNow', { color: '#8fd3c8', opacity: 0.65, width: 1.5 }),
        seg('bNow', 'bOut', { color: '#8fd3c8', opacity: 0.6, width: 1.4 }),
        seg('self', 'cNow', { color: '#5aa3c9', opacity: 0.65, width: 1.5 }),
        seg('cNow', 'cOut', { color: '#5aa3c9', opacity: 0.6, width: 1.4 }),
        seg('aOut', 'bOut', { dashed: true, opacity: 0.22 }),
        seg('bOut', 'cOut', { dashed: true, opacity: 0.22 }),
      ];
    case 'horseshoe': {
      const ids = spread.positions.map((p) => p.id);
      const links = ids.slice(0, -1).map((id, i) => seg(id, ids[i + 1], { color: i === 3 ? '#d4af61' : undefined, opacity: 0.55, width: 1.5 }));
      links.push(seg(ids[0], ids[ids.length - 1], { dashed: true, opacity: 0.18 }));
      links.push(seg('hidden', 'external', { dashed: true, opacity: 0.2 }));
      return links;
    }
    case 'venus':
      return [
        seg('impactOnMe', 'myHeart', { opacity: 0.6, width: 1.5 }),
        seg('myHeart', 'impactOnThem', { opacity: 0.6, width: 1.5 }),
        seg('impactOnThem', 'theirHeart', { opacity: 0.6, width: 1.5 }),
        seg('theirHeart', 'impactOnMe', { opacity: 0.6, width: 1.5 }),
        seg('impactOnThem', 'obstacle', { opacity: 0.5 }),
        seg('obstacle', 'outcome', { opacity: 0.5 }),
        seg('myFuture', 'obstacle', { color: '#8fd3c8', opacity: 0.6, width: 1.4 }),
        seg('obstacle', 'theirFuture', { color: '#8fd3c8', opacity: 0.6, width: 1.4 }),
        seg('myHeart', 'theirHeart', { dashed: true, opacity: 0.22 }),
        seg('myFuture', 'theirFuture', { dashed: true, opacity: 0.2 }),
        seg('obstacle', 'myHeart', { dashed: true, opacity: 0.16 }),
        seg('obstacle', 'theirHeart', { dashed: true, opacity: 0.16 }),
      ];
    case 'zodiac': {
      const outer = spread.positions.slice(0, 12);
      const segs: GeoSegment[] = outer.map((p, i) => ({
        from: [p.x, p.y],
        to: [outer[(i + 1) % 12].x, outer[(i + 1) % 12].y],
        opacity: 0.55,
        width: 1.4,
      }));
      outer.forEach((p, i) => {
        segs.push({ from: [p.x, p.y], to: [50, 50], dashed: i % 2 === 0, opacity: i % 2 === 0 ? 0.22 : 0.14 });
      });
      return segs;
    }
    case 'treeOfLife': {
      const links: [string, string][] = [
        ['kether', 'chokmah'], ['kether', 'binah'], ['kether', 'tiphareth'],
        ['chokmah', 'binah'], ['chokmah', 'chesed'], ['chokmah', 'tiphareth'],
        ['binah', 'geburah'], ['binah', 'tiphareth'],
        ['chesed', 'geburah'], ['chesed', 'tiphareth'], ['chesed', 'netzach'],
        ['geburah', 'tiphareth'], ['geburah', 'hod'],
        ['tiphareth', 'netzach'], ['tiphareth', 'hod'], ['tiphareth', 'yesod'],
        ['netzach', 'hod'], ['netzach', 'yesod'], ['netzach', 'malkuth'],
        ['hod', 'yesod'], ['hod', 'malkuth'], ['yesod', 'malkuth'],
      ];
      return links.map(([a, b]) => seg(a, b, { opacity: a === 'tiphareth' || b === 'tiphareth' ? 0.38 : 0.24, width: 1.15 }));
    }
    case 'shadowV':
      return [
        seg('hide', 'project', { color: '#5aa3c9', opacity: 0.6, width: 1.5 }),
        seg('project', 'wound', { color: '#5aa3c9', opacity: 0.6, width: 1.5 }),
        seg('wound', 'protect', { color: '#d4af61', opacity: 0.65, width: 1.5 }),
        seg('protect', 'light', { color: '#8fd3c8', opacity: 0.6, width: 1.5 }),
        seg('light', 'step', { color: '#8fd3c8', opacity: 0.6, width: 1.5 }),
        seg('hide', 'step', { dashed: true, opacity: 0.24 }),
        seg('project', 'light', { dashed: true, opacity: 0.2 }),
      ];
    case 'crescent': {
      const ids = spread.positions.map((p) => p.id);
      return ids.slice(0, -1).map((id, i) => seg(id, ids[i + 1], { color: i < 3 ? '#e8c77e' : '#8fd3c8', opacity: 0.5, width: 1.5 }))
        .concat([seg('grow', 'how', { dashed: true, opacity: 0.15 }), seg('released', 'grow', { dashed: true, opacity: 0.16 })]);
    }
    case 'yearWheel': {
      const P = spread.positions;
      const segs: GeoSegment[] = P.map((p, i) => ({
        from: [p.x, p.y],
        to: [P[(i + 1) % P.length].x, P[(i + 1) % P.length].y],
        opacity: 0.5,
        width: 1.4,
      }));
      for (let i = 0; i < 4; i++) {
        segs.push({ from: [P[i].x, P[i].y], to: [P[i + 4].x, P[i + 4].y], dashed: true, opacity: 0.24 });
      }
      return segs;
    }
    case 'single':
    case 'custom': {
      const list = spread.positions;
      return list.slice(0, -1).map((p, i) => seg(p.id, list[i + 1].id, { dashed: true, opacity: 0.32, width: 1.2 }));
    }
    default:
      return [];
  }
}

/** 桌面牌布背后的仪式几何阵法层：不使用 viewBox，让百分比坐标按真实像素解析，圆与连线比例自然。 */
export const SpreadGeometry: React.FC<{ spread: SpreadDef; dimmed?: boolean }> = ({ spread, dimmed }) => {
  const segments = getGeometrySegments(spread);
  return (
    <svg className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden="true" style={{ opacity: dimmed ? 0.45 : 1 }}>
      {(spread.layoutKind === 'single' || spread.layoutKind === 'compass' || spread.layoutKind === 'mirror') && (
        <g>
          <circle cx="50%" cy={spread.layoutKind === 'single' ? '46%' : '50%'} r={spread.layoutKind === 'single' ? 132 : 128} fill="none" stroke={GOLD} strokeWidth="1" opacity="0.32" />
          <circle cx="50%" cy={spread.layoutKind === 'single' ? '46%' : '50%'} r={spread.layoutKind === 'single' ? 158 : 158} fill="none" stroke={GOLD} strokeWidth="0.9" strokeDasharray="3 7" opacity="0.28" />
          {spread.layoutKind === 'single' && (
            <circle cx="50%" cy="46%" r="108" fill="none" stroke={GOLD} strokeWidth="0.8" opacity="0.24" />
          )}
        </g>
      )}
      {spread.layoutKind === 'nineGrid' && (
        <circle cx="50%" cy="50%" r="205" fill="none" stroke={GOLD} strokeWidth="0.9" strokeDasharray="3 7" opacity="0.22" />
      )}
      {spread.layoutKind === 'hexagram' && (
        <circle cx="50%" cy="50%" r="122" fill="none" stroke={GOLD} strokeWidth="1" opacity="0.3" />
      )}
      {spread.layoutKind === 'zodiac' && (
        <circle cx="50%" cy="50%" r="86" fill="none" stroke={GOLD} strokeWidth="1" strokeDasharray="4 6" opacity="0.28" />
      )}
      {spread.layoutKind === 'venus' && (
        <circle cx="50%" cy="26%" r="88" fill="none" stroke={GOLD} strokeWidth="1" opacity="0.26" />
      )}
      {spread.layoutKind === 'yearWheel' && (
        <circle cx="50%" cy="50%" r="64" fill="none" stroke={GOLD} strokeWidth="0.9" opacity="0.22" />
      )}
      {spread.layoutKind === 'pentagram' && (
        <circle cx="50%" cy="49%" r="158" fill="none" stroke={GOLD} strokeWidth="0.9" strokeDasharray="2 8" opacity="0.2" />
      )}
      {segments.map((s, i) => (
        <line
          key={i}
          x1={`${s.from[0]}%`}
          y1={`${s.from[1]}%`}
          x2={`${s.to[0]}%`}
          y2={`${s.to[1]}%`}
          stroke={s.color ?? GOLD}
          strokeWidth={s.width ?? 1.2}
          strokeDasharray={s.dashed ? '5 6' : undefined}
          opacity={s.opacity ?? 0.4}
          strokeLinecap="round"
        />
      ))}
    </svg>
  );
};

/** 牌阵缩略几何示意图：用于牌阵选择器与桌面标题旁的预览。 */
export const SpreadMiniDiagram: React.FC<{ spread: SpreadDef; size?: number; className?: string }> = ({
  spread,
  size = 96,
  className = '',
}) => {
  const segments = getGeometrySegments(spread);
  const cardW = Math.max(7, Math.min(15, Math.round(spread.cardWidth / 7.5)));
  const cardH = cardW * 1.45;
  return (
    <svg
      viewBox="0 0 120 112"
      width={size}
      height={Math.round((size * 112) / 120)}
      className={className}
      aria-hidden="true"
    >
      {segments.map((s, i) => (
        <line
          key={i}
          x1={s.from[0] * 1.2}
          y1={s.from[1] * 1.12}
          x2={s.to[0] * 1.2}
          y2={s.to[1] * 1.12}
          stroke={s.color ?? GOLD}
          strokeWidth={s.dashed ? 0.8 : 1.2}
          strokeDasharray={s.dashed ? '2 2' : undefined}
          opacity="0.5"
        />
      ))}
      {spread.positions.map((p) => {
        const cx = p.x * 1.2;
        const cy = p.y * 1.12;
        const w = p.rotate ? cardH : cardW;
        const h = p.rotate ? cardW : cardH;
        return (
          <rect
            key={p.id}
            x={cx - w / 2}
            y={cy - h / 2}
            width={w}
            height={h}
            rx="1.8"
            fill={p.accent ? `${p.accent}33` : 'rgba(212,175,97,0.2)'}
            stroke={p.accent ?? '#d4af61'}
            strokeWidth="1"
          />
        );
      })}
    </svg>
  );
};
