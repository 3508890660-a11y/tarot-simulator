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

export type DiffDisplayRow =
  | { kind: 'line'; line: DiffLine; key: string }
  | { kind: 'gap'; count: number; hidden: DiffLine[]; key: string };

/** 折叠连续未变化长行，保留上下各 context 行上下文，避免长初稿 diff 卡屏 */
export function collapseDiffLines(lines: DiffLine[], context = 2): DiffDisplayRow[] {
  const rows: DiffDisplayRow[] = [];
  let i = 0;
  while (i < lines.length) {
    if (lines[i].type !== 'same') {
      rows.push({ kind: 'line', line: lines[i], key: `l${i}` });
      i++;
      continue;
    }
    let j = i;
    while (j < lines.length && lines[j].type === 'same') j++;
    const runLen = j - i;
    if (runLen <= context * 2 + 1) {
      for (let k = i; k < j; k++) rows.push({ kind: 'line', line: lines[k], key: `l${k}` });
    } else {
      for (let k = i; k < i + context; k++) rows.push({ kind: 'line', line: lines[k], key: `l${k}` });
      rows.push({ kind: 'gap', count: runLen - context * 2, hidden: lines.slice(i + context, j - context), key: `g${i}` });
      for (let k = j - context; k < j; k++) rows.push({ kind: 'line', line: lines[k], key: `l${k}` });
    }
    i = j;
  }
  return rows;
}
