export function randomInt(maxExclusive: number): number {
  if (maxExclusive <= 1) return 0;
  const arr = new Uint32Array(1);
  crypto.getRandomValues(arr);
  return arr[0] % maxExclusive;
}

export function shuffle<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function rollReversed(reversedPercent: number): boolean {
  if (reversedPercent <= 0) return false;
  if (reversedPercent >= 100) return true;
  return randomInt(100) < reversedPercent;
}

/** 纯随机：每张牌独立 50/50 抛硬币（2 为 2 的幂，取模无偏），不施加整局固定比例配额 */
export function rollPureReversed(): boolean {
  return randomInt(2) === 0;
}

export function makeId(): string {
  return `${Date.now().toString(36)}-${randomInt(1e9).toString(36)}`;
}
