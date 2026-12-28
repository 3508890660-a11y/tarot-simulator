import type { DrawnCard } from '@/types/tarot';

export const TABLE_SESSION_KEY = 'astral-table-session-v1';

export type PersistedPhase = 'idle' | 'shuffling' | 'drawing';

export interface PersistedTableSession {
  spreadId: string;
  question: string;
  aiReading: string;
  optionA: string;
  optionB: string;
  optionC: string;
  phase: PersistedPhase;
  remainingDeck: number[];
  drawn: DrawnCard[];
  sessionId: string;
  sessionDate: string;
}

export interface TableSanitizeOptions {
  /** 根据 spreadId 返回该牌阵合法 positionId 列表；未知牌阵返回 null */
  positionIdsFor: (spreadId: string) => string[] | null;
  /** 当前牌堆候选卡 id（按期望剩余顺序给出） */
  availablePool: number[];
  defaultSessionId: string;
  defaultDate: string;
}

const str = (v: unknown, fallback = '') => (typeof v === 'string' ? v : fallback);

/**
 * 清洗从存储恢复的桌面牌局，纯函数：
 * - 剔除未知牌位、重复牌位、重复卡牌、越界 cardId；
 * - remainingDeck 只保留合法且未被抽走的牌；若恢复为 drawing 但剩余牌为空且还有空牌位，自动用剩余可用牌补齐；
 * - shuffling 属于瞬时动画状态，刷新后恢复为 drawing（避免永远卡在洗牌动画里）。
 */
export function sanitizeTableSession(raw: unknown, opts: TableSanitizeOptions): PersistedTableSession | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const spreadId = str(o.spreadId);
  const validPos = opts.positionIdsFor(spreadId);
  if (!validPos || validPos.length === 0) return null;
  const validPosSet = new Set(validPos);
  const poolSet = new Set(opts.availablePool);

  const seenPos = new Set<string>();
  const seenCards = new Set<number>();
  const drawn: DrawnCard[] = [];
  if (Array.isArray(o.drawn)) {
    for (const item of o.drawn) {
      if (!item || typeof item !== 'object') continue;
      const c = item as Record<string, unknown>;
      const posId = str(c.positionId);
      const cardId = c.cardId;
      if (!validPosSet.has(posId) || seenPos.has(posId)) continue;
      if (typeof cardId !== 'number' || !Number.isInteger(cardId) || cardId < 0 || cardId > 77 || seenCards.has(cardId)) continue;
      seenPos.add(posId);
      seenCards.add(cardId);
      drawn.push({
        positionId: posId,
        cardId,
        reversed: Boolean(c.reversed),
        revealed: Boolean(c.revealed),
        drawOrder: typeof c.drawOrder === 'number' && Number.isFinite(c.drawOrder) ? c.drawOrder : drawn.length,
      });
    }
  }

  let remainingDeck: number[] = [];
  const remSeen = new Set<number>();
  if (Array.isArray(o.remainingDeck)) {
    for (const id of o.remainingDeck) {
      if (typeof id !== 'number' || !poolSet.has(id) || seenCards.has(id) || remSeen.has(id)) continue;
      remSeen.add(id);
      remainingDeck.push(id);
    }
  }

  const phase: PersistedPhase = (o.phase === 'drawing' || o.phase === 'shuffling') ? 'drawing' : 'idle';
  if (phase === 'drawing') {
    if (remainingDeck.length === 0 && drawn.length < validPos.length) {
      remainingDeck = opts.availablePool.filter((id) => !seenCards.has(id));
    }
  }

  return {
    spreadId,
    question: str(o.question),
    aiReading: str(o.aiReading),
    optionA: str(o.optionA, '选项 A'),
    optionB: str(o.optionB, '选项 B'),
    optionC: str(o.optionC, '选项 C'),
    phase,
    remainingDeck,
    drawn,
    sessionId: str(o.sessionId, opts.defaultSessionId) || opts.defaultSessionId,
    sessionDate: str(o.sessionDate, opts.defaultDate) || opts.defaultDate,
  };
}

export function serializeTableSession(s: PersistedTableSession): string {
  return JSON.stringify(s);
}

export function parseTableSessionRaw(text: string | null, opts: TableSanitizeOptions): PersistedTableSession | null {
  if (!text) return null;
  try {
    return sanitizeTableSession(JSON.parse(text), opts);
  } catch {
    return null;
  }
}
