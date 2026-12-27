/**
 * 联网搜索核心库（纯函数 + fetch，无 React 依赖）：
 * - 内置搜索引擎（默认零配置）：优先走本地 /api/web-search 代理（维基 + Bing + DDG 聚合），
 *   纯静态托管无本地代理时自动回落浏览器直连维基百科 CORS 接口。
 * - MCP：Streamable HTTP（JSON-RPC initialize -> tools/list 选工具 -> tools/call）。
 * - 搜索 API：Tavily / 博查 Bocha / SearXNG。
 * - 《书名号》识别、参考作品上下文格式化、可选 AI 提炼摘要。
 */
import { callChatCompletion, loadStoredApiKey, DEFAULT_API_SETTINGS, type ApiSettings } from './llmClient';

export type WebSearchMode = 'builtin' | 'mcp' | 'api';
export type BuiltinEngine = 'auto' | 'baike' | 'bing' | 'duckduckgo' | 'wikipedia';
export type SearchApiProvider = 'tavily' | 'bocha' | 'searxng';

export interface WebSearchSettings {
  enabled: boolean; // 总开关（默认开启）
  autoSearchOnGenerate: boolean; // 自动在直连生成与侧边栏对话发送时检索未入库的《》作品（默认开启）
  mode: WebSearchMode;
  builtinEngine: BuiltinEngine;
  mcpUrl: string;
  mcpTool: string; // 留空自动匹配 search/web_search 类工具
  mcpToken?: string; // 凭据单独存储，不写 localStorage 配置明文（按 persistSearchKey）
  apiProvider: SearchApiProvider;
  apiUrl: string; // API 端点（SearXNG 填站点根地址）
  apiKey?: string;
  persistSearchKey: boolean; // 搜索 API 密钥/MCP Token 是否长期存 localStorage（默认 false 存 sessionStorage）
  maxResults: number; // 每部作品返回条数 1–8，默认 4
  aiRefine: boolean; // 是否额外调用当前大模型把检索片段提炼成精简参考卡（默认 false 省 token）
}

export const DEFAULT_WEB_SEARCH_SETTINGS: WebSearchSettings = {
  enabled: true,
  autoSearchOnGenerate: true,
  mode: 'builtin',
  builtinEngine: 'auto',
  mcpUrl: '',
  mcpTool: '',
  mcpToken: '',
  apiProvider: 'tavily',
  apiUrl: 'https://api.tavily.com/search',
  apiKey: '',
  persistSearchKey: false,
  maxResults: 4,
  aiRefine: false,
};

export interface SearchResultItem {
  title: string;
  url?: string;
  snippet: string;
  source: string;
}

export interface SearchResponse {
  engineUsed: string;
  results: SearchResultItem[];
}

export const WEB_SEARCH_STORAGE_KEY = 'astral-web-search-settings-v1';
export const WEB_SEARCH_EVENT = 'astral-web-search-settings-changed';
const WS_SECRET_SESSION = 'astral-ws-secrets-session';
const WS_SECRET_LOCAL = 'astral-ws-secrets-local';

export const API_PROVIDER_PRESETS: Record<SearchApiProvider, { label: string; defaultUrl: string; hint: string }> = {
  tavily: { label: 'Tavily Search API', defaultUrl: 'https://api.tavily.com/search', hint: '专为 AI 设计的搜索 API（tavily.com），按次计费/免费额度' },
  bocha: { label: '博查 Bocha Web Search', defaultUrl: 'https://api.bochaai.com/v1/web-search', hint: '国内中文网页搜索 API（open.bochaai.com）' },
  searxng: { label: 'SearXNG（自建/公共实例）', defaultUrl: '', hint: '填实例地址（需开启 JSON 格式输出，如 https://search.example.com）' },
};

interface StoredSecrets { apiKey?: string; mcpToken?: string; }

function readSecrets(persist?: boolean): StoredSecrets {
  try {
    if (persist) {
      const l = localStorage.getItem(WS_SECRET_LOCAL);
      if (l) return JSON.parse(l);
    }
    const s = sessionStorage.getItem(WS_SECRET_SESSION);
    if (s) return JSON.parse(s);
    const l = localStorage.getItem(WS_SECRET_LOCAL);
    if (l) return JSON.parse(l);
  } catch { /* ignore */ }
  return {};
}

export function loadWebSearchSettings(): WebSearchSettings {
  let raw: Partial<WebSearchSettings> = {};
  try {
    const txt = localStorage.getItem(WEB_SEARCH_STORAGE_KEY);
    if (txt) raw = JSON.parse(txt) || {};
  } catch { /* ignore */ }
  const merged: WebSearchSettings = {
    ...DEFAULT_WEB_SEARCH_SETTINGS,
    ...raw,
    maxResults: Math.min(8, Math.max(1, Math.floor(raw.maxResults || 4))),
  };
  const sec = readSecrets(merged.persistSearchKey);
  merged.apiKey = sec.apiKey || '';
  merged.mcpToken = sec.mcpToken || '';
  return merged;
}

export function saveWebSearchSettings(next: WebSearchSettings): void {
  const { apiKey = '', mcpToken = '', ...publicPart } = next;
  try {
    localStorage.setItem(WEB_SEARCH_STORAGE_KEY, JSON.stringify(publicPart));
    const payload: StoredSecrets = { ...(apiKey ? { apiKey } : {}), ...(mcpToken ? { mcpToken } : {}) };
    if (next.persistSearchKey) {
      localStorage.setItem(WS_SECRET_LOCAL, JSON.stringify(payload));
      sessionStorage.removeItem(WS_SECRET_SESSION);
    } else {
      sessionStorage.setItem(WS_SECRET_SESSION, JSON.stringify(payload));
      localStorage.removeItem(WS_SECRET_LOCAL);
    }
  } catch { /* ignore */ }
  try { window.dispatchEvent(new CustomEvent(WEB_SEARCH_EVENT, { detail: next })); } catch { /* non-dom */ }
}

/** 从文本中提取《书名号》内的作品名（去重、保序、去空白与书名号嵌套） */
export function extractBookTitles(text: string): string[] {
  if (!text) return [];
  const re = /《([^《》\r\n]{1,60})》/g;
  const out: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const t = m[1].replace(/^[《\s]+|[》\s]+$/g, '').trim();
    if (t && t.length >= 1 && !out.includes(t)) out.push(t);
  }
  return out;
}

function withTimeout(ms: number, outer?: AbortSignal): { signal: AbortSignal; done: () => void } {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  const onOuter = () => ctrl.abort();
  if (outer) {
    if (outer.aborted) ctrl.abort();
    else outer.addEventListener('abort', onOuter, { once: true });
  }
  return {
    signal: ctrl.signal,
    done: () => { clearTimeout(t); if (outer) outer.removeEventListener('abort', onOuter); },
  };
}

/** 纯静态托管无本地搜索代理时：浏览器直连维基百科 API（支持 CORS origin=*） */
async function searchWikipediaDirectBrowser(query: string, maxResults: number, parentSignal?: AbortSignal): Promise<SearchResultItem[]> {
  const tCtrl = new AbortController();
  const tTimer = setTimeout(() => tCtrl.abort(), 6000);
  const onParentAbort = () => tCtrl.abort();
  if (parentSignal) { if (parentSignal.aborted) tCtrl.abort(); else parentSignal.addEventListener('abort', onParentAbort, { once: true }); }
  const signal = tCtrl.signal;
  try {
  const q = query.replace(/[《》]/g, ' ').replace(/\s+/g, ' ').trim();
  const api = 'https://zh.wikipedia.org/w/api.php';
  const r1 = await fetch(`${api}?action=query&list=search&srsearch=${encodeURIComponent(q)}&srlimit=${maxResults}&format=json&origin=*`, { signal });
  if (!r1.ok) throw new Error(`维基百科直连返回 HTTP ${r1.status}`);
  const d1 = await r1.json();
  const hits: { title: string; snippet?: string }[] = d1?.query?.search || [];
  if (!hits.length) return [];
  const titles = hits.map((h) => h.title).join('|');
  let extMap: Record<string, string> = {};
  try {
    const r2 = await fetch(`${api}?action=query&prop=extracts&exintro=1&explaintext=1&redirects=1&exchars=900&titles=${encodeURIComponent(titles)}&format=json&origin=*`, { signal });
    const d2 = await r2.json();
    for (const p of Object.values(d2?.query?.pages || {}) as { title?: string; extract?: string }[]) {
      if (p.title && p.extract) extMap[p.title] = p.extract;
    }
  } catch { /* use snippet */ }
  return hits.map((h) => ({
    title: `维基百科：${h.title}`,
    url: `https://zh.wikipedia.org/wiki/${encodeURIComponent(h.title.replace(/ /g, '_'))}`,
    snippet: (extMap[h.title] || (h.snippet || '').replace(/<[^>]+>/g, '')).replace(/\n{2,}/g, ' ').trim().slice(0, 700),
    source: 'wikipedia',
  })).filter((r) => r.snippet);
  } finally {
    clearTimeout(tTimer);
    if (parentSignal) parentSignal.removeEventListener('abort', onParentAbort);
  }
}

export async function searchBuiltinFromBrowser(query: string, settings: WebSearchSettings, signal?: AbortSignal): Promise<SearchResponse> {
  const max = Math.min(8, Math.max(1, settings.maxResults || 4));
  const { signal: s, done } = withTimeout(16000, signal);
  try {
    const res = await fetch(`/api/web-search?q=${encodeURIComponent(query)}&engine=${encodeURIComponent(settings.builtinEngine)}&max=${max}`, { signal: s });
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (res.ok && ct.includes('application/json')) {
      const j = await res.json();
      if (j.ok && Array.isArray(j.results)) {
        if (j.results.length > 0) return { engineUsed: j.engineUsed || '本地搜索引擎', results: j.results };
        // 代理返回 0 条也继续尝试直连维基兜底
      } else if (j.error) {
        throw new Error(j.error);
      }
    }
    if (res.status !== 404 && res.status !== 405) {
      // 代理存在但报错（如搜索引擎临时拦截），尝试直连维基兜底；维基也失败则报告原始代理错误原因
      const wiki = await searchWikipediaDirectBrowser(query, max, s).catch(() => [] as SearchResultItem[]);
      if (wiki.length) return { engineUsed: '维基百科直连（本地搜索代理暂时不可用，已自动兜底）', results: wiki };
      if (!res.ok) throw new Error(`本地搜索代理返回 HTTP ${res.status}（已尝试维基百科直连兜底仍不可用）`);
    }
  } catch (e) {
    // 代理不可达或跨域时尝试直连维基百科
    const wiki = await searchWikipediaDirectBrowser(query, max, s).catch(() => [] as SearchResultItem[]);
    if (wiki.length) return { engineUsed: '维基百科直连（本地搜索代理不可达）', results: wiki };
    throw e;
  } finally {
    done();
  }
  const wiki = await searchWikipediaDirectBrowser(query, max, signal);
  return { engineUsed: '维基百科直连（未配置本地搜索代理）', results: wiki };
}

/** SearXNG / Tavily / 博查 搜索 API */
export async function searchViaApi(query: string, settings: WebSearchSettings, signal?: AbortSignal): Promise<SearchResponse> {
  const { signal: s, done } = withTimeout(25000, signal);
  try {
    const provider = settings.apiProvider;
    const key = (settings.apiKey || '').trim();
    if (provider === 'searxng') {
      const base = (settings.apiUrl || '').trim().replace(/\/+$/, '');
      if (!base) throw new Error('请填写 SearXNG 实例地址（API URL）');
      const res = await fetch(`${base}/search?q=${encodeURIComponent(query)}&format=json`, { signal: s });
      const text = await res.text();
      if (!res.ok) throw new Error(`SearXNG 返回 HTTP ${res.status}：${text.slice(0, 200)}（公共实例常关闭 format=json，请换支持 JSON 的实例）`);
      const j = JSON.parse(text);
      const list = Array.isArray(j.results) ? j.results : [];
      return {
        engineUsed: `SearXNG（${base}）`,
        results: list.slice(0, settings.maxResults).map((r: Record<string, unknown>) => ({
          title: String(r.title || '结果'), url: typeof r.url === 'string' ? r.url : undefined,
          snippet: String(r.content || '').slice(0, 600), source: 'searxng',
        })).filter((r: SearchResultItem) => r.snippet || r.title),
      };
    }
    if (!key) throw new Error(`请先填写 ${API_PROVIDER_PRESETS[provider].label} 的 API Key`);
    const url = (settings.apiUrl || API_PROVIDER_PRESETS[provider].defaultUrl).trim();
    const isBocha = provider === 'bocha';
    const body = isBocha
      ? { query, summary: true, count: Math.max(4, settings.maxResults) }
      : { api_key: key, query, max_results: settings.maxResults, search_depth: 'basic' };
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(isBocha ? { Authorization: `Bearer ${key}` } : {}) },
      body: JSON.stringify(body),
      signal: s,
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`${API_PROVIDER_PRESETS[provider].label} 返回 HTTP ${res.status}：${text.slice(0, 300)}`);
    const j = JSON.parse(text);
    if (isBocha) {
      const values: Record<string, unknown>[] = j?.data?.webPages?.value || [];
      return {
        engineUsed: '博查 Bocha Web Search',
        results: values.slice(0, settings.maxResults).map((v) => ({
          title: String(v.name || '网页'), url: typeof v.url === 'string' ? v.url : undefined,
          snippet: String(v.summary || v.snippet || '').slice(0, 600), source: 'bocha',
        })).filter((r: SearchResultItem) => r.snippet),
      };
    }
    const list: Record<string, unknown>[] = Array.isArray(j?.results) ? j.results : [];
    const out: SearchResultItem[] = list.slice(0, settings.maxResults).map((r) => ({
      title: String(r.title || '网页'), url: typeof r.url === 'string' ? r.url : undefined,
      snippet: String(r.content || r.snippet || '').slice(0, 600), source: 'tavily',
    })).filter((r) => r.snippet);
    if (typeof j?.answer === 'string' && j.answer.trim()) {
      out.unshift({ title: 'Tavily AI 摘要', snippet: j.answer.trim().slice(0, 600), source: 'tavily-answer' });
    }
    return { engineUsed: 'Tavily Search API', results: out.slice(0, Math.max(settings.maxResults, 2)) };
  } finally {
    done();
  }
}

/** MCP Streamable HTTP 客户端（兼容 JSON 或 SSE 响应帧） */
type AnyRec = Record<string, unknown>;

async function parseMcpResponseBody(res: Response): Promise<AnyRec | null> {
  const text = await res.text();
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  if (ct.includes('text/event-stream') || text.trimStart().startsWith('event:') || text.includes('\ndata:')) {
    let lastObj: AnyRec | null = null;
    for (const line of text.split(/\r?\n/)) {
      const t = line.trim();
      if (!t.startsWith('data:')) continue;
      const payload = t.slice(5).trim();
      if (!payload || payload === '[DONE]') continue;
      try { lastObj = JSON.parse(payload) as AnyRec; } catch { /* ignore */ }
    }
    return lastObj;
  }
  try { return JSON.parse(text) as AnyRec; } catch { return null; }
}

export async function searchViaMcp(query: string, settings: WebSearchSettings, signal?: AbortSignal): Promise<SearchResponse> {
  const url = (settings.mcpUrl || '').trim();
  if (!url) throw new Error('请填写 MCP 服务端点 URL（Streamable HTTP 地址）');
  if (!/^https?:\/\//i.test(url)) throw new Error('MCP 端点必须是 http:// 或 https:// 地址');

  const { signal: s, done } = withTimeout(30000, signal);
  try {
    let sessionId = '';
    let rpcId = 0;
    const baseHeaders = (): Record<string, string> => ({
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      'MCP-Protocol-Version': '2025-03-26',
      // Authorization 请求头按用户所填原值发送（兼容 'thb-xxx' 直传令牌与 'Bearer xxx' 两种格式）
      ...(settings.mcpToken?.trim() ? { Authorization: settings.mcpToken.trim() } : {}),
      ...(sessionId ? { 'Mcp-Session-Id': sessionId } : {}),
    });

    let viaLocalProxy = false;
    const sendRpc = async (payload: AnyRec): Promise<Response> => {
      if (!viaLocalProxy) {
        try {
          return await fetch(url, { method: 'POST', headers: baseHeaders(), body: JSON.stringify(payload), signal: s });
        } catch (e) {
          // 直连失败（通常是上游未开 CORS 导致 Failed to fetch）：自动回落同源本地代理 /api/mcp-proxy
          if (e instanceof TypeError || (e as Error)?.name !== 'AbortError') {
            viaLocalProxy = true;
          } else {
            throw e;
          }
        }
      }
      const hdrs: Record<string, string> = {};
      const bh = baseHeaders();
      for (const k of ['Authorization', 'Mcp-Session-Id', 'MCP-Protocol-Version']) {
        if (bh[k]) hdrs[k.toLowerCase()] = bh[k];
      }
      const res = await fetch('/api/mcp-proxy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetUrl: url, headers: hdrs, payload }),
        signal: s,
      });
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (res.status === 404 || (!ct.includes('json') && !ct.includes('event-stream') && res.status !== 202)) {
        throw new Error(`浏览器直连被目标 MCP 跨域策略拦截，且当前环境没有可用的本地代理 /api/mcp-proxy 中转。请在本地运行本应用（npm run dev 或解压包 start-server）后再用该 MCP。`);
      }
      return res;
    };

    const rpc = async (method: string, params?: AnyRec, isNotification = false): Promise<AnyRec | null> => {
      const id = isNotification ? undefined : ++rpcId;
      const res = await sendRpc({ jsonrpc: '2.0', ...(id !== undefined ? { id } : {}), method, ...(params ? { params } : {}) });
      if (res.headers.get('mcp-session-id')) sessionId = res.headers.get('mcp-session-id') || sessionId;
      if (!res.ok) {
        const t = await res.text().catch(() => '');
        throw new Error(`MCP 请求 ${method} 失败 HTTP ${res.status}：${t.slice(0, 300)}`);
      }
      if (isNotification || res.status === 202) return null;
      const data = await parseMcpResponseBody(res);
      if (data && data.error) throw new Error(`MCP 服务报错：${JSON.stringify(data.error).slice(0, 300)}`);
      return data?.result && typeof data.result === 'object' ? (data.result as AnyRec) : data;
    };

    await rpc('initialize', {
      protocolVersion: '2024-11-05',
      capabilities: {},
      clientInfo: { name: 'astral-tarot', version: '0.9.0' },
    });
    try { await rpc('notifications/initialized', undefined, true); } catch { /* 部分服务不严格要求 */ }

    let toolName = (settings.mcpTool || '').trim();
    let toolProps: Record<string, AnyRec> = {};
    const listed = await rpc('tools/list', {});
    const tools = Array.isArray(listed?.tools) ? (listed!.tools as AnyRec[]) : [];
    if (toolName) {
      const match = tools.find((t) => t.name === toolName);
      if (match?.inputSchema && typeof match.inputSchema === 'object') {
        toolProps = ((match.inputSchema as AnyRec).properties || {}) as Record<string, AnyRec>;
      }
    } else {
      const picked = tools.find((t) => /web_search|search|brave|bing|tavily|google|bocha/i.test(String(t.name || ''))) || tools[0];
      if (!picked) throw new Error('MCP 服务未列出任何可用工具（tools/list 为空）');
      toolName = String(picked.name);
      if (picked.inputSchema && typeof picked.inputSchema === 'object') {
        toolProps = ((picked.inputSchema as AnyRec).properties || {}) as Record<string, AnyRec>;
      }
    }

    const keys = Object.keys(toolProps);
    const args: AnyRec = {};
    const qKey = ['query', 'q', 'search', 'keyword', 'keywords', 'text'].find((k) => keys.includes(k));
    if (qKey) args[qKey] = query;
    else if (keys.length > 0) args[keys[0]] = query;
    else args.query = query;
    const cKey = ['max_results', 'count', 'limit', 'num_results', 'top_k'].find((k) => keys.includes(k));
    if (cKey) args[cKey] = settings.maxResults;

    const callRes = await rpc('tools/call', { name: toolName, arguments: args });
    if (callRes?.isError) {
      const errText = Array.isArray(callRes.content) ? (callRes.content as AnyRec[]).map((c) => c.text || '').join(' ') : '';
      throw new Error(`MCP 工具 ${toolName} 执行失败：${errText.slice(0, 300)}`);
    }
    const items: SearchResultItem[] = [];
    if (Array.isArray(callRes?.content)) {
      for (const c of callRes!.content as AnyRec[]) {
        if (typeof c.text === 'string' && c.text.trim()) items.push(...parseMcpTextToItems(c.text, toolName));
        else if (typeof c.title === 'string' && typeof c.url === 'string') items.push({ title: c.title, url: c.url, snippet: String(c.text || ''), source: 'mcp' });
      }
    }
    if (!items.length && callRes?.structuredContent) {
      items.push({ title: `MCP:${toolName} 结构化结果`, snippet: JSON.stringify(callRes.structuredContent).slice(0, 1400), source: 'mcp' });
    }
    const filtered = items.filter((r) => r.snippet.trim()).slice(0, Math.max(settings.maxResults, 6));
    return { engineUsed: `MCP 工具：${toolName}${viaLocalProxy ? '（经本地代理中转）' : ''}`, results: filtered };
  } finally {
    done();
  }
}

function parseMcpTextToItems(text: string, toolName: string): SearchResultItem[] {
  // 若返回是 JSON 数组字符串，直接解析其中的 title/url/snippet 字段
  const trimmed = text.trim();
  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed);
      const arr = Array.isArray(parsed) ? parsed : (Array.isArray(parsed.results) ? parsed.results : [parsed]);
      const mapped: SearchResultItem[] = [];
      for (const o of arr) {
        if (!o || typeof o !== 'object') continue;
        const r = o as AnyRec;
        const sn = String(r.snippet || r.content || r.description || r.text || r.summary || '');
        mapped.push({ title: String(r.title || r.name || 'MCP 结果'), url: typeof r.url === 'string' ? r.url : (typeof r.link === 'string' ? r.link : undefined), snippet: sn.slice(0, 600), source: 'mcp' });
      }
      if (mapped.some((m) => m.snippet)) return mapped;
    } catch { /* plain markdown */ }
  }
  // Tavily MCP 常见编号格式：`1. **标题**\n   URL: https://...\n   Score: ...\n   正文片段`
  const numberedBlocks = [...text.matchAll(/(?:^|\n)\s*\d+[.、]\s*\*\*([^*\n]+)\*\*\s*\n([\s\S]*?)(?=\n\s*\d+[.、]\s*\*\*|$)/g)];
  if (numberedBlocks.length) {
    return numberedBlocks.map((m) => {
      const title = m[1].trim();
      const rest = m[2];
      const urlMatch = rest.match(/URL:\s*(\S+)/i) || rest.match(/(https?:\/\/[^\s)]+)/);
      const body = rest
        .replace(/^\s*URL:\s*\S+.*$/im, '')
        .replace(/^\s*Score:\s*[^\n]+$/im, '')
        .replace(/订阅更新|\d+有用\+\d+|\.\.\./g, ' ')
        .replace(/\\(?=[\u4e00-\u9fa5])/g, '')
        .replace(/\s+/g, ' ')
        .trim();
      return { title, url: urlMatch ? urlMatch[1] : undefined, snippet: body.slice(0, 600), source: 'mcp' };
    }).filter((r) => r.snippet);
  }
  // Markdown 列表形式：- [标题](url) 描述 或按编号拆条
  const mdLinks = [...text.matchAll(/(?:^|\n)\s*(?:[-*]|\d+[.、)]?)\s*\[([^\]]+)\]\((https?:[^)\s]+)\)\s*([^\n]*)/g)];
  if (mdLinks.length) {
    return mdLinks.map((m) => ({ title: m[1], url: m[2], snippet: m[3].trim(), source: 'mcp' }));
  }
  return [{ title: `MCP:${toolName} 检索结果`, snippet: text.trim().slice(0, 2000), source: 'mcp' }];
}

export async function searchWeb(query: string, settings: WebSearchSettings, signal?: AbortSignal): Promise<SearchResponse> {
  if (settings.mode === 'mcp') return searchViaMcp(query, settings, signal);
  if (settings.mode === 'api') return searchViaApi(query, settings, signal);
  return searchBuiltinFromBrowser(query, settings, signal);
}

/** 可选：用当前配置的大模型把多来源片段提炼为精简作品参考卡 */
async function refineBookInfoWithAi(title: string, rawSummary: string, signal?: AbortSignal): Promise<string> {
  let llmSettings: ApiSettings = { ...DEFAULT_API_SETTINGS };
  try {
    const raw = JSON.parse(localStorage.getItem('astral-api-settings-v1') || 'null');
    if (raw && typeof raw === 'object') llmSettings = { ...DEFAULT_API_SETTINGS, ...raw };
  } catch { /* default */ }
  const apiKey = loadStoredApiKey(llmSettings.persistKey).key;
  const isLocal = /localhost|127\.0\.0.1/.test(llmSettings.baseUrl);
  if (!apiKey.trim() && !isLocal) throw new Error('未配置大模型 API Key，无法执行 AI 提炼（可在联网搜索设置中关闭「AI 提炼」）');
  return callChatCompletion({
    settings: llmSettings,
    apiKey,
    maxTokensOverride: 1500,
    signal,
    prompt: `下面是关于作品《${title}》的联网检索片段。请提炼成一张不超过 320 字的「参考作品速览卡」，包含：作者/出处（若片段有提及）、作品题材与核心气质、叙事结构或最鲜明的特色、可借鉴的创作母题（只提炼共性，不鼓励抄袭情节）。若片段互相矛盾请指出，不要编造片段里没有的事实。\n\n${rawSummary.slice(0, 5000)}`,
  });
}

export interface BookSearchOutcome {
  title: string;
  markdown: string; // 可直接存入 referenceNotes 的干净 Markdown 笔记
  contextText: string; // 用于即时注入模型 prompt 的文本
  engineUsed: string;
  links: { title: string; url?: string }[];
}

export async function searchOneBook(title: string, settings: WebSearchSettings, signal?: AbortSignal): Promise<BookSearchOutcome> {
  const clean = title.trim().replace(/^[《]+|[》]+$/g, '');
  const webQ = settings.mode === 'builtin' ? clean : `${clean} 小说 作品 简介 主题`;
  const resp = await searchWeb(webQ, settings, signal);
  if (!resp.results.length) {
    throw new Error(`未检索到《${clean}》的有效资料（当前渠道：${resp.engineUsed}）`);
  }
  const links = resp.results.slice(0, settings.maxResults).map((r) => ({ title: r.title.slice(0, 80), url: r.url }));
  let bodyMd = resp.results.slice(0, settings.maxResults).map((r, i) => {
    const linkPart = r.url ? `（${r.url}）` : '';
    return `${i + 1}. ${r.title.replace(/\n/g, ' ').slice(0, 90)}${linkPart}：${r.snippet.replace(/\s+/g, ' ').slice(0, 520)}`;
  }).join('\n');

  if (settings.aiRefine) {
    const refined = await refineBookInfoWithAi(clean, bodyMd, signal);
    bodyMd = `**AI 提炼速览**：${refined.trim()}\n\n<details>\n<summary>原始检索来源</summary>\n\n${bodyMd}\n\n</details>`;
  }

  const mdBlock = `### 《${clean}》\n> 来源：${resp.engineUsed} · 检索于 ${new Date().toLocaleString('zh-CN')}\n${bodyMd}`;
  const contextText = `◆ 《${clean}》（来源：${resp.engineUsed}）\n${bodyMd}`.slice(0, 2400);
  return { title: clean, markdown: mdBlock, contextText, engineUsed: resp.engineUsed, links };
}

/** 手动批量检索多部《》作品（顺序执行，避免免费搜索接口限流） */
export async function searchBookTitles(
  titles: string[],
  settings: WebSearchSettings,
  opts?: { onProgress?: (current: string, done: number, total: number) => void; signal?: AbortSignal },
): Promise<{ outcomes: BookSearchOutcome[]; errors: Record<string, string> }> {
  const outcomes: BookSearchOutcome[] = [];
  const errors: Record<string, string> = {};
  const unique = Array.from(new Set(titles.map((t) => t.trim()).filter(Boolean)));
  for (let i = 0; i < unique.length; i++) {
    opts?.onProgress?.(unique[i], i, unique.length);
    try {
      outcomes.push(await searchOneBook(unique[i], settings, opts?.signal));
    } catch (e) {
      errors[unique[i]] = (e as Error)?.message || String(e);
    }
  }
  return { outcomes, errors };
}

/** 将检索得到的 Markdown 笔记块按《书名》幂等写入 referenceNotes（同名作品替换旧段，不同作品追加） */
export function upsertReferenceNotes(existing: string, newBlocks: string[]): string {
  let text = (existing || '').trim();
  for (const block of newBlocks) {
    const m = block.match(/^###\s*《([^《》]+)》/m);
    if (!m) {
      text = text ? `${text}\n\n${block.trim()}` : block.trim();
      continue;
    }
    const title = m[1].trim();
    const headerEsc = `### 《${title}》`;
    if (!text.includes(headerEsc)) {
      text = text ? `${text}\n\n${block.trim()}` : block.trim();
      continue;
    }
    // 用逐行扫描替换该作品的整段（从该 ### 《title》 行到下一个 ### 《 或文末）
    const lines = text.split('\n');
    const startIdx = lines.findIndex((l) => l.trim() === headerEsc);
    if (startIdx < 0) { text = `${text}\n\n${block.trim()}`; continue; }
    let endIdx = lines.length;
    for (let i = startIdx + 1; i < lines.length; i++) {
      if (/^###\s*《/.test(lines[i])) { endIdx = i; break; }
    }
    const nextLines = [...lines.slice(0, startIdx), ...block.trim().split('\n'), '', ...lines.slice(endIdx)];
    text = nextLines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  }
  return text;
}

/** 生成/对话发送前自动检索：跳过 referenceNotes 中已有资料的书，单次最多自动检索 3 部防失控 */
export async function prepareAutoBookContext(
  textToScan: string,
  existingNotes: string,
  signal?: AbortSignal,
): Promise<{ contextBlock: string; searched: string[]; errors: Record<string, string>; skippedAlreadyKnown: string[] }> {
  const settings = loadWebSearchSettings();
  const empty = { contextBlock: '', searched: [] as string[], errors: {} as Record<string, string>, skippedAlreadyKnown: [] as string[] };
  if (!settings.enabled || !settings.autoSearchOnGenerate) return empty;

  const allTitles = extractBookTitles(textToScan);
  if (!allTitles.length) return empty;
  const notes = existingNotes || '';
  const needSearch = allTitles.filter((t) => !notes.includes(t));
  const skippedAlreadyKnown = allTitles.filter((t) => notes.includes(t));
  const toRun = needSearch.slice(0, 3); // 单次最多自动检索 3 部

  if (!toRun.length) return { ...empty, skippedAlreadyKnown };

  const { outcomes, errors } = await searchBookTitles(toRun, settings, { signal });
  const blocks = outcomes.map((o) => o.contextText);
  const contextBlock = blocks.length
    ? `【联网检索参考作品资料（用户在文中用《》标注了参考作品）】\n以下资料来自实时联网检索，仅供你理解用户所指作品的气质、题材、结构与母题；请把它作为理解用户意图的参考，不要照抄具体情节设定，不要把书名硬写进小说正文；若资料与用户的构思冲突，以用户构思为准。\n\n${blocks.join('\n\n')}`
    : '';
  return { contextBlock, searched: outcomes.map((o) => o.title), errors, skippedAlreadyKnown };
}
