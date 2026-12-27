export interface DiffLine {
  type: 'same' | 'del' | 'add';
  text: string;
}

/** 轻量行级 LCS Diff，用于对照 AI 初稿与人的修改稿 */
export function diffLines(oldText: string, newText: string): DiffLine[] {
  const a = oldText.replace(/\r\n/g, '\n').split('\n').filter((l, i, arr) => !(i === arr.length - 1 && l === ''));
  const b = newText.replace(/\r\n/g, '\n').split('\n').filter((l, i, arr) => !(i === arr.length - 1 && l === ''));
  const n = a.length, m = b.length;
  if (n === 0 && m === 0) return [];
  // 保护超大输入：超过 1500 行时退化为简单前后缀对齐 + 中段标记，避免页面卡死
  if (n > 1500 || m > 1500) {
    return [...a.map((text) => ({ type: 'del' as const, text })), ...b.map((text) => ({ type: 'add' as const, text }))];
  }
  const width = m + 1;
  const dp = new Uint32Array((n + 1) * width);
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      const idx = i * width + j;
      dp[idx] = a[i] === b[j] ? dp[(i + 1) * width + (j + 1)] + 1 : Math.max(dp[(i + 1) * width + j], dp[i * width + (j + 1)]);
    }
  }
  const result: DiffLine[] = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) { result.push({ type: 'same', text: a[i] }); i++; j++; }
    else if (dp[(i + 1) * width + j] >= dp[i * width + (j + 1)]) { result.push({ type: 'del', text: a[i] }); i++; }
    else { result.push({ type: 'add', text: b[j] }); j++; }
  }
  while (i < n) { result.push({ type: 'del', text: a[i] }); i++; }
  while (j < m) { result.push({ type: 'add', text: b[j] }); j++; }
  return result;
}

export function diffStats(lines: DiffLine[]) {
  return {
    del: lines.filter((l) => l.type === 'del').length,
    add: lines.filter((l) => l.type === 'add').length,
  };
}
