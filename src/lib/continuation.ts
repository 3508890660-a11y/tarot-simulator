/**
 * 断点续写辅助：生成「无缝接着写」提示词、把续写片段合并回原文，以及自动续写轮数保护。
 * 纯函数模块，不依赖 DOM，便于直接单元测试。
 */

/** 限制自动续写最大轮数在 1–10 之间，默认 3 */
export function clampAutoContinueRounds(n?: number): number {
  const v = Math.floor(Number(n) || 3);
  return Math.min(10, Math.max(1, v));
}


/** 构造续写提示词：模型收到的 messages 末尾依次是 assistant(已写片段) -> user(本提示词) */
export function buildContinuationPrompt(existingText: string, extraInstruction = ''): string {
  const tail = existingText.trimEnd().slice(-600);
  return `你上一条回复因为中断或单次输出上限没有写完。下面是你已经写出的最后一段（结尾可能断在半句或半个词上）：

「……${tail}」

请严格紧接上面的断点继续往下写，要求：
1. 直接输出后续正文本身，不要写「好的」「以下是继续内容」等任何开场白、解释或复述。
2. 不要重复上面已经写过的句子或段落；如果末尾是半句话或半个词，直接从断字处把那句话接完。
3. 保持原有的标题层级、编号序列与文风：若上文是编号列表或分节方案，请从本该出现的下一个编号/小节继续，不要从头重新编号，也不要只给总结。
${extraInstruction.trim() ? `\n补充要求：${extraInstruction.trim()}` : ''}`;
}

/** 自动续写专用轻量指令：完整已写正文已通过上一条 assistant 消息提供，无需在 user 消息里再重复 600 字尾部 */
export function buildContinuationInstruction(extraInstruction = ''): string {
  return `请紧接你上一条回复的末尾断点继续往下写，要求：
1. 直接输出后续正文本身，不要写「好的」「以下是继续内容」等任何开场白、解释或复述。
2. 不要重复上面已经写过的句子或段落；如果末尾是半句话或半个词，直接从断字处把那句话接完。
3. 严格遵守最开始给你的原任务版式、字数、横线分隔或小节编号要求：若上文是编号列表或分节方案，请从本该出现的下一个编号/小节继续，不要从头重新编号，也不要只给总结。${extraInstruction.trim() ? `\n补充要求：${extraInstruction.trim()}` : ''}`;
}

export interface RoleMessage { role: 'user' | 'assistant'; content: string }

/**
 * 构造严格 user/assistant 交替的自动续写历史：
 * 保留前序有效上下文对（最近最多 4 对完整 user/assistant）+ 本轮原任务 user + 已写正文 assistant，
 * 既不丢首轮牌面/任务上下文，又保证相邻角色绝不重复（兼容 Anthropic 严格交替校验）。
 */
export function buildAutoContinueHistory(baseHistory: RoleMessage[] | undefined, originalPrompt: string, prevText: string): RoleMessage[] {
  const pairs: { u: RoleMessage; a: RoleMessage }[] = [];
  let pendingUser: RoleMessage | null = null;
  for (const m of baseHistory || []) {
    if (!m || (m.role !== 'user' && m.role !== 'assistant') || !String(m.content || '').trim()) continue;
    if (m.role === 'user') pendingUser = m;
    else if (m.role === 'assistant' && pendingUser) { pairs.push({ u: pendingUser, a: m }); pendingUser = null; }
  }
  const tailPairs = pairs.slice(-4);
  const out: RoleMessage[] = [];
  for (const p of tailPairs) out.push(p.u, p.a);
  out.push({ role: 'user', content: originalPrompt || '（继续原任务）' }, { role: 'assistant', content: prevText });
  return out;
}

const LEAD_IN_RE = /^(?:(?:好的|没问题|当然)[，,。!！\s]*)?(?:以下|下面)?(?:是)?(?:为你)?(?:继续|续写|接着写|后续)(?:的)?(?:正文|内容|部分|片段|回复|回答)?(?:如下)?[：:][ \t]*/;

/** 把续写得到的增量文本干净地合并到 base 末尾 */
export function mergeContinuationText(base: string, addition: string): string {
  if (!addition) return base;
  if (!base) return addition.replace(LEAD_IN_RE, '').trimStart();

  let body = addition.replace(/^\uFEFF/, '').replace(LEAD_IN_RE, '');
  // 先去掉模型可能带的前导空行/空格
  const leading = body.match(/^\s*/)?.[0] || '';
  body = body.slice(leading.length);
  if (!body.trim()) return base;

  // 去掉模型不自觉复述的上文末尾重叠片段（最大 160 字，最短 3 字；base 原有内容始终保留）
  const baseTrimEnd = base.replace(/[ \t]+$/, '');
  const maxOverlap = Math.min(baseTrimEnd.length, body.length, 160);
  for (let k = maxOverlap; k >= 3; k--) {
    const tailSlice = baseTrimEnd.slice(-k);
    if (tailSlice.trim().length >= 3 && body.startsWith(tailSlice)) {
      body = body.slice(k).replace(/^[ \t]*/, '');
      break;
    }
  }

  // 判断衔接处是否需要换行：base 末尾在句中（非标点非换行）时直接紧接断字，避免半句被拆成两段
  const endsWithNewline = baseTrimEnd.endsWith('\n');
  const baseLast = baseTrimEnd.slice(-1);
  const midSentence = !endsWithNewline && !/[。！？!?…—”’」』）)】\]》>`~：:；;]/u.test(baseLast);

  let sep = '';
  if (endsWithNewline) {
    sep = leading.includes('\n\n') || leading.includes('\r\n\r\n') ? '\n' : '';
  } else if (!midSentence && (leading.includes('\n') || leading.includes('\r'))) {
    sep = '\n';
  } else if (midSentence && /[A-Za-z0-9]$/.test(baseTrimEnd) && /^[A-Za-z0-9]/.test(body)) {
    sep = ' ';
  }

  return baseTrimEnd + sep + body;
}
