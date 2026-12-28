/**
 * 「我的牌阵」（自定义牌阵）纯函数模型与清洗逻辑（项14）：
 * - 所有自定义牌阵 id 统一 `custom_` 前缀，layoutKind 固定 `'custom'`、category 固定 `'custom'`，
 *   桌面画布严格按 positions 的 x/y 百分比摆放，移动端走通用自适应网格，不依赖内置牌阵的特殊位置 id。
 * - 本模块不反向 import data/spreads，保证纯函数、零循环依赖，可直接进 node:test 单测。
 */
import type { SpreadDef, SpreadPosition } from '@/types/tarot';

export const CUSTOM_SPREADS_STORAGE_KEY = 'astral-custom-spreads-v1';
export const CUSTOM_SPREAD_PREFIX = 'custom_';
export const MIN_CUSTOM_POSITIONS = 1;
export const MAX_CUSTOM_POSITIONS = 24;
export const MAX_CUSTOM_SPREADS = 100;

function clamp(n: unknown, min: number, max: number, fallback: number): number {
  const v = Number(n);
  if (!Number.isFinite(v)) return fallback;
  return Math.max(min, Math.min(max, Math.round(v * 10) / 10));
}

export function isCustomSpreadId(id: unknown): id is string {
  return typeof id === 'string' && id.startsWith(CUSTOM_SPREAD_PREFIX);
}

export function generateCustomSpreadId(existingIds: string[] = [], seed?: string): string {
  const taken = new Set(existingIds);
  const baseSeed = seed && seed.trim() ? seed.trim() : Date.now().toString(36);
  let candidate = `${CUSTOM_SPREAD_PREFIX}${baseSeed}`;
  let i = 2;
  while (taken.has(candidate)) {
    candidate = `${CUSTOM_SPREAD_PREFIX}${baseSeed}_${i}`;
    i += 1;
  }
  return candidate;
}

export function uniqueCustomName(base: string, existingNames: string[]): string {
  const clean = (base || '').trim() || '我的自定义牌阵';
  const taken = new Set(existingNames.map((n) => n.trim().toLowerCase()));
  if (!taken.has(clean.toLowerCase())) return clean;
  let i = 2;
  while (taken.has(`${clean} (${i})`.toLowerCase())) i += 1;
  return `${clean} (${i})`;
}

/** 为新增牌位分配不冲突的位置 id（p1、p2…） */
export function allocatePositionId(positions: SpreadPosition[]): string {
  const used = new Set(positions.map((p) => p.id));
  let i = 1;
  while (used.has(`p${i}`)) i += 1;
  return `p${i}`;
}

function ensureUniquePosIds(raw: unknown[]): string[] {
  const used = new Set<string>();
  const out: string[] = [];
  for (let i = 0; i < raw.length; i++) {
    const p = raw[i] as Partial<SpreadPosition> | null;
    let id = p && typeof p.id === 'string' ? p.id.trim() : '';
    if (!id || used.has(id)) {
      let n = i + 1;
      let candidate = `p${n}`;
      while (used.has(candidate)) { n += 1; candidate = `p${n}`; }
      id = candidate;
    }
    used.add(id);
    out.push(id);
  }
  return out;
}

function normalizePositions(rawList: unknown): SpreadPosition[] {
  if (!Array.isArray(rawList)) return [];
  const sliced = rawList.slice(0, MAX_CUSTOM_POSITIONS).filter((p) => p && typeof p === 'object');
  const ids = ensureUniquePosIds(sliced);
  return sliced.map((p, i) => {
    const o = p as Partial<SpreadPosition>;
    const pos: SpreadPosition = {
      id: ids[i],
      name: String(o.name ?? '').trim().slice(0, 40) || `牌位 ${i + 1}`,
      hint: String(o.hint ?? '').slice(0, 500),
      x: clamp(o.x, 6, 94, 50),
      y: clamp(o.y, 8, 92, 50),
    };
    if (o.accent && typeof o.accent === 'string') pos.accent = o.accent;
    return pos;
  });
}

/** 把任意牌阵（内置 25 种或其他自定义）转成草稿用的「我的牌阵」结构（深拷贝、剥离旋转特殊逻辑） */
export function toCustomSpread(source: SpreadDef, id: string, name?: string): SpreadDef {
  const positions = normalizePositions(source.positions).map(({ ...p }) => p);
  return {
    id,
    name: (name ?? source.name).trim().slice(0, 50) || source.name,
    category: 'custom',
    categoryLabel: '我的牌阵',
    subtitle: `${positions.length} 张 · 自定义`,
    description: String(source.description || '自己设计的牌阵：每个牌位的含义与位置都可自由调整。').slice(0, 600),
    bestFor: String(source.bestFor || '个人专属问题结构 · 自定义抽牌与解读').slice(0, 120),
    layoutKind: 'custom',
    boardHeight: Math.round(clamp(source.boardHeight, 420, 1000, 560)),
    cardWidth: Math.round(clamp(source.cardWidth, 70, 130, 96)),
    compactLabels: positions.length >= 10 ? true : source.compactLabels,
    positions,
  };
}

export function createBlankCustomSpread(id: string): SpreadDef {
  return {
    id,
    name: '我的自定义牌阵',
    category: 'custom',
    categoryLabel: '我的牌阵',
    subtitle: '3 张 · 自定义',
    description: '自己设计的牌阵：拖动牌位调整坐标、增删牌位、逐位填写牌位含义，保存后像内置牌阵一样抽牌、导出与交给 AI 解析。',
    bestFor: '个人专属问题结构 · 自定义抽牌与复盘',
    layoutKind: 'custom',
    boardHeight: 560,
    cardWidth: 96,
    positions: [
      { id: 'p1', name: '1 核心处境', hint: '这件事当前最核心的状态与能量是什么？', x: 50, y: 26 },
      { id: 'p2', name: '2 关键阻力', hint: '最需要留意的阻力、盲区或内在卡点在哪里？', x: 28, y: 70 },
      { id: 'p3', name: '3 行动建议', hint: '接下来最值得采取的一步行动或心态调整是什么？', x: 72, y: 70 },
    ],
  };
}

/** 在编辑器里新增一个牌位（自动放在板面中上部并做螺旋偏移避免与现有牌完全重叠） */
export function appendCustomPosition(spread: SpreadDef): SpreadDef {
  if (spread.positions.length >= MAX_CUSTOM_POSITIONS) return spread;
  const id = allocatePositionId(spread.positions);
  const count = spread.positions.length;
  const angle = count * 2.39996; // 黄金角散开
  const radius = 12 + Math.min(18, count * 1.2);
  const x = clamp(50 + Math.cos(angle) * radius, 12, 88, 50);
  const y = clamp(42 + Math.sin(angle) * radius, 14, 86, 45);
  const idx = count + 1;
  return {
    ...spread,
    subtitle: `${idx} 张 · 自定义`,
    positions: [...spread.positions, { id, name: `${idx} 牌位`, hint: '这个牌位代表什么？请填写牌位含义或提问。', x, y }],
  };
}

export function removeCustomPosition(spread: SpreadDef, positionId: string): SpreadDef {
  if (spread.positions.length <= MIN_CUSTOM_POSITIONS) return spread;
  const positions = spread.positions.filter((p) => p.id !== positionId);
  return { ...spread, subtitle: `${positions.length} 张 · 自定义`, positions };
}

export function moveCustomPositionOrder(spread: SpreadDef, positionId: string, delta: number): SpreadDef {
  const idx = spread.positions.findIndex((p) => p.id === positionId);
  const target = idx + delta;
  if (idx < 0 || target < 0 || target >= spread.positions.length) return spread;
  const next = [...spread.positions];
  const [item] = next.splice(idx, 1);
  next.splice(target, 0, item);
  return { ...spread, positions: next };
}

/** 持久化数据清洗：保证 id 合法且唯一、牌位 1～24 个、坐标与画布参数在安全范围内 */
export function sanitizeCustomSpread(raw: unknown): SpreadDef | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const o = raw as Partial<SpreadDef>;
  if (!isCustomSpreadId(o.id)) return null;
  const positions = normalizePositions(o.positions);
  if (positions.length < MIN_CUSTOM_POSITIONS) return null;
  return {
    id: o.id,
    name: String(o.name || '').trim().slice(0, 50) || '未命名自定义牌阵',
    category: 'custom',
    categoryLabel: '我的牌阵',
    subtitle: `${positions.length} 张 · 自定义`,
    description: String(o.description || '').slice(0, 600) || '自定义牌阵',
    bestFor: String(o.bestFor || '').slice(0, 120) || '自定义抽牌与复盘',
    layoutKind: 'custom',
    boardHeight: Math.round(clamp(o.boardHeight, 420, 1000, 560)),
    cardWidth: Math.round(clamp(o.cardWidth, 70, 130, 96)),
    ...(o.compactLabels !== undefined ? { compactLabels: Boolean(o.compactLabels) } : {}),
    positions,
  };
}

export function sanitizeCustomSpreads(raw: unknown): SpreadDef[] {
  if (!Array.isArray(raw)) return [];
  const out: SpreadDef[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    const clean = sanitizeCustomSpread(item);
    if (!clean || seen.has(clean.id)) continue;
    seen.add(clean.id);
    out.push(clean);
    if (out.length >= MAX_CUSTOM_SPREADS) break;
  }
  return out;
}

export function upsertCustomSpread(list: SpreadDef[], spread: SpreadDef): SpreadDef[] {
  const clean = sanitizeCustomSpread(spread);
  if (!clean) return list;
  const idx = list.findIndex((s) => s.id === clean.id);
  if (idx >= 0) return list.map((s) => (s.id === clean.id ? clean : s));
  return [clean, ...list].slice(0, MAX_CUSTOM_SPREADS);
}

export function deleteCustomSpread(list: SpreadDef[], id: string): SpreadDef[] {
  return list.filter((s) => s.id !== id);
}
