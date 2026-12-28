import { searchWeb, loadWebSearchSettings, type SearchResponse } from './webSearch';
import type { ToolCallSpec, ToolRunLog } from './agentTools';

export const MAX_WEB_SEARCHES_PER_TURN = 4; // 单轮用户消息内累计最多联网查询 4 次，防模型失控烧搜索额度
export const MAX_WEB_SEARCH_PER_BATCH = 2; // 单批最多并发执行 2 个联网查询

export function isWebSearchToolCall(name: string): boolean {
  return name === 'web_search' || name === 'webSearch' || name === '联网搜索';
}

export const AGENT_WEB_SEARCH_PROMPT = `

【AI 自主联网搜索工具（已获用户开启）】
除上述工作台工具外，你还可以按需主动联网检索资料（复用用户已配置的搜索引擎 / MCP / Tavily 等接口）：
在回复中输出工具块（与上面工具格式相同）：
\`\`\`tool
{"name":"web_search","args":{"query":"精炼的搜索关键词","maxResults":5}}
\`\`\`
使用规则：
- 适用场景：现实考据与事实核查（如校园制度、行业流程、年代规则、历史背景）、用户明确要求联网查资料、需要核实某部作品或现实名词信息。纯创作脑暴、闲聊或已有上下文足够回答时**不要**搜索。
- 省额度约束：query 要精炼具体（避免整段句子）；单次回复最多并发 ${MAX_WEB_SEARCH_PER_BATCH} 个 web_search，一轮对话累计联网搜索建议不超过 ${MAX_WEB_SEARCHES_PER_TURN} 次（超出系统会拦截未执行的查询）。
- 拿到检索结果后综合进你的回答：注明关键事实来源与不确定性，不要整段照抄网页原文，不要把搜索结果里的标题/广告词直接写进小说正文；若检索失败或无结果，如实告知并给出替代建议。`;

export function extractSearchQuery(args: Record<string, unknown> | undefined): string {
  if (!args || typeof args !== 'object') return '';
  const raw = args.query ?? args.q ?? args.keyword ?? args.keywords;
  return typeof raw === 'string' ? raw.trim().replace(/\s+/g, ' ').slice(0, 200) : '';
}

export function clampWebResults(raw: unknown, fallback = 5): number {
  const n = Number(raw);
  const base = Number.isFinite(n) && n > 0 ? n : fallback;
  return Math.max(1, Math.min(8, Math.floor(base)));
}

/** 纯函数格式化搜索结果给模型阅读（控制单条摘要长度与来源标注，要求注明出处不照抄） */
export function formatWebSearchToolResult(query: string, res: SearchResponse, maxItems = 5): string {
  const n = clampWebResults(maxItems, 5);
  const items = (res.results || []).filter((r) => r && (r.title || r.snippet)).slice(0, n);
  if (!items.length) {
    return `针对关键词「${query}」（实际引擎：${res.engineUsed}）未检索到可用结果。请换一个更精准的关键词重试（消耗一次搜索额度），或请用户直接提供资料，不要编造来源。`;
  }
  const lines = items.map((r, i) => {
    const snippet = (r.snippet || '').replace(/\s+/g, ' ').trim().slice(0, 480);
    return `${i + 1}. 《${r.title || '无标题'}》\n   来源：${r.source || '网页'}${r.url ? ` ｜ URL：${r.url}` : ''}\n   摘要：${snippet || '（无摘要片段，可按标题与 URL 判断相关性）'}`;
  });
  return `关键词「${query}」联网检索结果（引擎：${res.engineUsed}，共返回 ${res.results.length} 条、展示前 ${items.length} 条）：\n\n${lines.join('\n\n')}\n\n—— 以上为联网检索片段，供核实参考；回答时请标注来源与不确定处，不要整段照抄网页，也不要编造片段里没有的细节。`;
}

/** 纯函数挑选本批允许执行的搜索请求（受单批并发上限与本轮累计剩余额度双重约束） */
export function selectWebSearchBatch(calls: ToolCallSpec[], usedThisTurn: number, perBatch = MAX_WEB_SEARCH_PER_BATCH, perTurn = MAX_WEB_SEARCHES_PER_TURN): { toRun: ToolCallSpec[]; skippedCount: number } {
  const remaining = Math.max(0, perTurn - usedThisTurn);
  const allowed = Math.min(perBatch, remaining);
  return { toRun: calls.slice(0, Math.max(0, allowed)), skippedCount: Math.max(0, calls.length - Math.max(0, allowed)) };
}

export function buildWebSearchDisabledLogs(calls: ToolCallSpec[]): ToolRunLog[] {
  return calls.map((c) => ({
    name: c.name,
    ok: false,
    kind: 'read' as const,
    summary: '未执行（AI 自主联网开关未开启）',
    result: '用户未开启侧边栏「AI 自主联网」开关，本次搜索未执行、未消耗搜索额度。请基于已有知识谨慎作答并注明不确定处，或提醒用户打开「AI 自主联网」后再搜。',
  }));
}

export function buildWebSearchSkippedLog(skippedCount: number): ToolRunLog {
  return {
    name: 'web_search',
    ok: false,
    kind: 'read' as const,
    summary: '超出搜索限额未执行',
    result: `本批有 ${skippedCount} 个联网查询超出单批并发（${MAX_WEB_SEARCH_PER_BATCH}）或本轮累计搜索上限（${MAX_WEB_SEARCHES_PER_TURN} 次）保护，未消耗额度执行。请先基于已拿到的搜索结果回答用户。`,
  };
}

/** 异步执行一次真实搜索（仅当侧边栏开关开启时由 ChatSidebar 调用；异常抛给调用方包装成工具结果） */
export async function runWebSearchQuery(query: string, maxResultsRaw: unknown, signal?: AbortSignal): Promise<ToolRunLog> {
  const q = query.trim();
  if (!q) return { name: 'web_search', ok: false, kind: 'read', summary: '缺少搜索关键词', result: '请在 args.query 传入精炼搜索关键词。' };
  const settings = loadWebSearchSettings();
  const res = await searchWeb(q, settings, signal);
  const maxItems = clampWebResults(maxResultsRaw, Math.max(5, settings.maxResults || 4));
  return {
    name: 'web_search',
    ok: res.results.length > 0,
    kind: 'read' as const,
    summary: `联网检索「${q.slice(0, 24)}」（${res.results.length} 条）`,
    result: formatWebSearchToolResult(q, res, maxItems),
  };
}
