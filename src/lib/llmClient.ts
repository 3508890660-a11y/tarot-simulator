import type { CreativeStage } from '@/types/creative';
import { buildContinuationPrompt, clampAutoContinueRounds, mergeContinuationText } from '@/lib/continuation';

export type ApiFormat = 'openai' | 'anthropic';

export interface ApiSettings {
  format: ApiFormat;
  baseUrl: string;
  model: string;
  temperature: number;
  maxTokens: number;
  streamEnabled?: boolean; // 默认开启：SSE/NDJSON 边生成边显示，不支持流式的接口自动回落整段返回
  autoContinue?: boolean; // 默认关闭：首次生成被 max_tokens 截断时自动从断点连续续写
  autoContinueRounds?: number; // 每次自动续写的最大轮数（1–10，默认 3，防跑费）
  persistKey: boolean; // true 存 localStorage；false 只存 sessionStorage（关标签即清）
}

export const DEFAULT_API_SETTINGS: ApiSettings = {
  format: 'openai',
  baseUrl: 'https://api.deepseek.com/v1',
  model: 'deepseek-chat',
  temperature: 0.8,
  maxTokens: 16000,
  streamEnabled: true,
  autoContinue: false,
  autoContinueRounds: 3,
  persistKey: false,
};

export interface ProviderPreset {
  name: string;
  format: ApiFormat;
  baseUrl: string;
  model: string;
  hint: string;
}

export const PROVIDER_PRESETS: ProviderPreset[] = [
  { name: 'DeepSeek', format: 'openai', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat', hint: 'OpenAI 兼容，浏览器直连' },
  { name: 'Kimi / Moonshot', format: 'openai', baseUrl: 'https://api.moonshot.cn/v1', model: 'moonshot-v1-8k', hint: '模型名可按账号权限修改' },
  { name: 'OpenAI', format: 'openai', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini', hint: '可换你账号可用的模型' },
  { name: 'Claude (Anthropic)', format: 'anthropic', baseUrl: 'https://api.anthropic.com/v1', model: 'claude-sonnet-4-5', hint: '自动附带浏览器直连请求头' },
  { name: '本地 Ollama', format: 'openai', baseUrl: 'http://localhost:11434/v1', model: 'qwen2.5', hint: '本地服务需允许跨域访问' },
  { name: '自定义兼容接口', format: 'openai', baseUrl: '', model: '', hint: '填任意 OpenAI 兼容的 /v1 地址' },
];

const KEY_LOCAL = 'astral-llm-apikey-local';
const KEY_SESSION = 'astral-llm-apikey-session';

export function loadStoredApiKey(preferPersist?: boolean): { key: string; persisted: boolean } {
  try {
    if (preferPersist !== false) {
      const local = localStorage.getItem(KEY_LOCAL);
      if (local) return { key: local, persisted: true };
    }
    const session = sessionStorage.getItem(KEY_SESSION);
    if (session) return { key: session, persisted: false };
    const local = localStorage.getItem(KEY_LOCAL);
    if (local) return { key: local, persisted: true };
  } catch {
    // ignore storage errors
  }
  return { key: '', persisted: false };
}

export function saveApiKeyStorage(key: string, persist: boolean): void {
  try {
    if (persist) {
      if (key.trim()) localStorage.setItem(KEY_LOCAL, key.trim());
      else localStorage.removeItem(KEY_LOCAL);
      sessionStorage.removeItem(KEY_SESSION);
    } else {
      if (key.trim()) sessionStorage.setItem(KEY_SESSION, key.trim());
      else sessionStorage.removeItem(KEY_SESSION);
      localStorage.removeItem(KEY_LOCAL);
    }
  } catch {
    // 私密浏览模式等场景下 storage 不可用：密钥仍保留在内存 state 中供本次使用
  }
}

export function clearStoredApiKeys(): void {
  try {
    localStorage.removeItem(KEY_LOCAL);
    sessionStorage.removeItem(KEY_SESSION);
  } catch { /* ignore */ }
}

export function resolveEndpointUrl(settings: Pick<ApiSettings, 'format' | 'baseUrl'>): string {
  const raw = settings.baseUrl.trim().replace(/\/+$/, '');
  if (!raw) return '';
  if (settings.format === 'openai') {
    if (/\/(chat\/completions|api\/chat|responses)$/i.test(raw)) return raw;
    // 如果用户只填了域名根（如 https://api.openai.com），自动补 /v1
    try {
      const u = new URL(raw);
      if (u.pathname === '' || u.pathname === '/') return `${raw}/v1/chat/completions`;
    } catch { /* fall through */ }
    return `${raw}/chat/completions`;
  }
  if (/\/messages$/i.test(raw)) return raw;
  if (/\/v\d+$/i.test(raw)) return `${raw}/messages`;
  return `${raw}/v1/messages`;
}

export interface ChatRequestOptions {
  settings: ApiSettings;
  apiKey: string;
  prompt: string;
  systemPrompt?: string;
  history?: Array<{ role: 'user' | 'assistant'; content: string }>;
  maxTokensOverride?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
  /** 提供时开启流式读取并实时回调「已累积正文」；若接口返回非流式 JSON 会自动整段返回并最后回调一次 */
  onToken?: (accumulatedText: string) => void;
  onReasoning?: (accumulatedReasoning: string) => void;
  /** 返回模型报告的停止原因（OpenAI finish_reason / Anthropic stop_reason / Ollama done_reason 等） */
  onFinishReason?: (reason: string) => void;
}

type AnyRec = Record<string, unknown>;

/** 从完整响应 JSON 中提取停止原因 */
export function extractFinishReason(data: unknown): string {
  if (!data || typeof data !== 'object') return '';
  const d = data as AnyRec;
  const c0 = Array.isArray(d.choices) ? (d.choices[0] as AnyRec | undefined) : undefined;
  if (c0 && typeof c0.finish_reason === 'string' && c0.finish_reason) return c0.finish_reason;
  if (typeof d.stop_reason === 'string' && d.stop_reason) return d.stop_reason;
  if (d.delta && typeof d.delta === 'object' && typeof (d.delta as AnyRec).stop_reason === 'string' && (d.delta as AnyRec).stop_reason) return String((d.delta as AnyRec).stop_reason);
  if (typeof d.done_reason === 'string' && d.done_reason) return d.done_reason;
  const resp = d.response && typeof d.response === 'object' ? (d.response as AnyRec) : null;
  if (resp?.incomplete_details && typeof (resp.incomplete_details as AnyRec).reason === 'string') {
    return String((resp.incomplete_details as AnyRec).reason);
  }
  if (resp && resp.status === 'incomplete') return 'length';
  const cands = Array.isArray(d.candidates) ? (d.candidates[0] as AnyRec | undefined) : undefined;
  if (cands && typeof cands.finishReason === 'string') return cands.finishReason.toLowerCase();
  return '';
}

/** 判断停止原因是否代表「被 max_tokens 输出上限截断」（而非自然写完） */
export function isLengthFinishReason(reason: string): boolean {
  const r = reason.trim().toLowerCase();
  return r === 'length' || r === 'max_tokens' || r === 'max_output_tokens' || r === 'maxtokenlength';
}

/** 从文本块/多模态块数组中抽取正文文本（自动跳过 thinking/reasoning 块） */
function blocksToText(val: unknown): string {
  if (typeof val === 'string') return val;
  if (!Array.isArray(val)) return '';
  const parts: string[] = [];
  for (const item of val) {
    if (typeof item === 'string') { parts.push(item); continue; }
    if (!item || typeof item !== 'object') continue;
    const o = item as AnyRec;
    const t = o.type as string | undefined;
    if (t === 'thinking' || t === 'reasoning' || t === 'redacted_thinking') continue;
    if (typeof o.text === 'string') parts.push(o.text);
    else if (o.content && Array.isArray(o.content)) {
      const sub = blocksToText(o.content);
      if (sub) parts.push(sub);
    }
  }
  return parts.join('');
}

/** 多协议桥接自适应解析：覆盖 OpenAI / Anthropic / OpenAI Responses / Ollama 原生 / Gemini 及常见自定义桥字段 */
export function extractChatText(data: unknown, prefer: 'openai' | 'anthropic' = 'openai'): string {
  if (!data || typeof data !== 'object') return '';
  const d = data as AnyRec;

  if (prefer === 'anthropic') {
    const anth = blocksToText(d.content);
    if (anth.trim()) return anth;
  }

  // 1. 标准 OpenAI chat/completions
  const choices = d.choices as Array<AnyRec> | undefined;
  if (Array.isArray(choices) && choices[0] && typeof choices[0] === 'object') {
    const c0 = choices[0];
    const msg = c0.message as AnyRec | undefined;
    if (msg && typeof msg === 'object') {
      const txt = typeof msg.content === 'string' ? msg.content : blocksToText(msg.content);
      if (txt.trim()) return txt;
    }
    const delta = c0.delta as AnyRec | undefined;
    if (delta && typeof delta.content === 'string' && delta.content.trim()) return delta.content;
    if (typeof c0.text === 'string' && c0.text.trim()) return c0.text;
  }

  // 2. Anthropic Messages（或网关透传 Anthropic 原生格式）
  if (Array.isArray(d.content)) {
    const anth = blocksToText(d.content);
    if (anth.trim()) return anth;
  } else if (typeof d.content === 'string' && d.content.trim()) {
    return d.content;
  }

  // 3. OpenAI Responses API（output_text 简写或 output 数组）
  if (typeof d.output_text === 'string' && d.output_text.trim()) return d.output_text;
  if (Array.isArray(d.output)) {
    const parts: string[] = [];
    for (const item of d.output) {
      if (!item || typeof item !== 'object') continue;
      const o = item as AnyRec;
      if (typeof o.text === 'string') parts.push(o.text);
      if (Array.isArray(o.content)) {
        const sub = blocksToText(o.content);
        if (sub) parts.push(sub);
      }
    }
    const joined = parts.join('');
    if (joined.trim()) return joined;
  }

  // 4. Ollama 原生接口（/api/generate 与 /api/chat）
  if (typeof d.response === 'string' && d.response.trim()) return d.response;
  if (d.message && typeof d.message === 'object' && typeof (d.message as AnyRec).content === 'string') {
    const mc = (d.message as AnyRec).content as string;
    if (mc.trim()) return mc;
  }

  // 5. Gemini 风格 candidates
  const cands = d.candidates as Array<AnyRec> | undefined;
  if (Array.isArray(cands) && cands[0]) {
    const content = cands[0].content as AnyRec | undefined;
    if (content && Array.isArray(content.parts)) {
      const txt = content.parts.map((p) => (p && typeof p === 'object' && typeof (p as AnyRec).text === 'string' ? (p as AnyRec).text : '')).join('');
      if (txt.trim()) return txt;
    }
  }

  // 6. 常见自定义桥接字段
  for (const k of ['text', 'reply', 'answer', 'output']) {
    const v = d[k];
    if (typeof v === 'string' && v.trim()) return v;
  }
  return '';
}

/** 解析 SSE（data: {...}）或 NDJSON（逐行 JSON）流式返回文本 */
export function extractStreamText(raw: string, prefer: 'openai' | 'anthropic'): string {
  const lines = raw.split(/\r?\n/);
  const chunks: string[] = [];
  let jsonHits = 0;
  for (const rawLine of lines) {
    let line = rawLine.trim();
    if (!line) continue;
    if (line.startsWith('data:')) line = line.slice(5).trim();
    if (!line || line === '[DONE]') continue;
    if (!line.startsWith('{')) continue;
    try {
      const obj = JSON.parse(line) as AnyRec;
      jsonHits++;
      // 常见增量字段
      const choices = obj.choices as Array<AnyRec> | undefined;
      if (Array.isArray(choices) && choices[0]) {
        const c0 = choices[0];
        const delta = c0.delta as AnyRec | undefined;
        if (delta) {
          if (typeof delta.content === 'string') chunks.push(delta.content);
          else if (Array.isArray(delta.content)) chunks.push(blocksToText(delta.content));
        } else {
          const full = extractChatText(obj, prefer);
          if (full) chunks.push(full);
        }
        continue;
      }
      if (obj.type === 'content_block_delta' && obj.delta && typeof (obj.delta as AnyRec).text === 'string') {
        chunks.push((obj.delta as AnyRec).text as string);
        continue;
      }
      if (obj.type === 'response.output_text.delta' && typeof obj.delta === 'string') {
        chunks.push(obj.delta);
        continue;
      }
      if (typeof obj.response === 'string') { chunks.push(obj.response); continue; }
      if (typeof obj.text === 'string') { chunks.push(obj.text); continue; }
      if (typeof obj.content === 'string' && !Array.isArray(obj.choices)) { chunks.push(obj.content); continue; }
      if (Array.isArray(obj.content)) {
        const sub = blocksToText(obj.content);
        if (sub) chunks.push(sub);
      }
    } catch { /* non-JSON line ignored */ }
  }
  return jsonHits > 0 ? chunks.join('') : '';
}

function formatBusinessError(d: AnyRec): string {
  if (d.error) {
    if (typeof d.error === 'string') return d.error;
    if (typeof d.error === 'object') {
      const e = d.error as AnyRec;
      if (typeof e.message === 'string') return e.message + (e.code ? `（code: ${e.code}）` : '');
      return JSON.stringify(e).slice(0, 300);
    }
  }
  if (typeof d.error_msg === 'string') return d.error_msg;
  if (d.success === false && typeof d.message === 'string') return d.message;
  if (d.code !== undefined && d.code !== 0 && d.code !== 200 && d.code !== '0') {
    const m = (typeof d.msg === 'string' && d.msg) || (typeof d.message === 'string' && d.message);
    if (m) return `网关返回错误码 ${d.code}：${m}`;
  }
  if (d.detail) {
    return typeof d.detail === 'string' ? d.detail : JSON.stringify(d.detail).slice(0, 300);
  }
  return '';
}

function explainNoText(raw: string, data: AnyRec | null, endpoint: string, model: string): Error {
  const trimmed = raw.trim();
  if (trimmed.startsWith('<') || /<html[\s>]/i.test(trimmed)) {
    return new Error(`接口返回的是 HTML 网页而不是 JSON 数据——Base URL 很可能填成了网站首页/网页地址，而不是 API 接口地址。\n实际请求地址：${endpoint}\n返回网页开头：${trimmed.slice(0, 240)}`);
  }
  if (data) {
    // 推理模型只产出了思维链但正文为空
    const c0 = Array.isArray(data.choices) ? (data.choices[0] as AnyRec | undefined) : undefined;
    const msg = c0?.message as AnyRec | undefined;
    const finish = (typeof c0?.finish_reason === 'string' && c0.finish_reason) || (typeof data.stop_reason === 'string' && data.stop_reason) || '';
    const reasoningText = msg && typeof msg.reasoning_content === 'string' ? msg.reasoning_content : '';
    const anthThinking = Array.isArray(data.content) && data.content.some((b) => b && typeof b === 'object' && ((b as AnyRec).type === 'thinking'));
    if ((reasoningText.trim() || anthThinking) && (finish === 'length' || finish === 'max_tokens')) {
      return new Error(`推理模型只输出了思考过程，最终正文为空（finish_reason=length）。\n原因：推理模型（如 deepseek-reasoner / R1、QwQ 等）思考消耗了全部最大输出 tokens。请把「最大输出 tokens」调大到 4000 以上再试。\n实际请求地址：${endpoint}`);
    }
    if (msg && typeof msg.refusal === 'string' && msg.refusal.trim()) {
      return new Error(`模型拒绝了本次生成（内容审核 refusal）：${msg.refusal}\n实际请求地址：${endpoint}`);
    }
    const biz = formatBusinessError(data);
    if (biz) {
      return new Error(`接口返回了业务错误（HTTP 200 但包体报错，被桥接包装）：${biz}\n实际请求地址：${endpoint}\n原始返回摘要：${trimmed.slice(0, 300)}`);
    }
    if (reasoningText.trim()) {
      return new Error(`响应里只有 reasoning_content 推理内容、没有最终正文 content（finish_reason=${finish || '未知'}）。请确认模型是否正常完成回答，并把最大输出 tokens 调大（建议 ≥4000）。\n原始返回摘要：${trimmed.slice(0, 300)}`);
    }
    if (finish === 'length') {
      return new Error(`输出因 max_tokens 上限被截断（finish_reason=length）且正文为空。请调大「最大输出 tokens」后重试。`);
    }
  }
  return new Error(`桥接层未能在响应中找到正文文本（已自动尝试 OpenAI choices、Anthropic content、Responses output、Ollama message/response、Gemini candidates 以及 SSE/NDJSON 流格式）。\n实际请求地址：${endpoint}\n请求模型：${model}\n接口原始返回前 420 字（请据此核对桥接输出字段）：\n${raw.slice(0, 420)}`);
}

/** 增量流式解析器：逐行消费 SSE(data:)/NDJSON，将正文增量与推理思考增量分开累积 */
function createStreamAccumulator(prefer: 'openai' | 'anthropic', onToken?: (t: string) => void, onReasoning?: (r: string) => void) {
  let accText = '';
  let accReasoning = '';
  let accFinish = '';
  const feedLine = (rawLine: string) => {
    let line = rawLine.trim();
    if (!line || line.startsWith(':')) return;
    if (line.startsWith('data:')) line = line.slice(5).trim();
    if (!line || line === '[DONE]') return;
    if (!line.startsWith('{')) return;
    let obj: AnyRec;
    try { obj = JSON.parse(line) as AnyRec; } catch { return; }

    const fin = extractFinishReason(obj);
    if (fin) accFinish = fin;
    if (obj.type === 'response.completed' || obj.type === 'response.incomplete') {
      const r = extractFinishReason(obj.response);
      if (r) accFinish = r;
    }

    let addedText = '';
    let addedReason = '';

    // OpenAI 增量 chunk
    const choices = obj.choices as Array<AnyRec> | undefined;
    if (Array.isArray(choices) && choices[0]) {
      const c0 = choices[0];
      if (typeof c0.finish_reason === 'string' && c0.finish_reason) accFinish = c0.finish_reason;
      const delta = c0.delta as AnyRec | undefined;
      if (delta) {
        if (typeof delta.content === 'string') addedText = delta.content;
        else if (Array.isArray(delta.content)) addedText = blocksToText(delta.content);
        if (typeof delta.reasoning_content === 'string') addedReason = delta.reasoning_content;
      } else if (c0.message && typeof c0.message === 'object') {
        // 某些桥接在流模式下也直接给整条 message
        const full = extractChatText(obj, prefer);
        if (full && full.startsWith(accText)) addedText = full.slice(accText.length);
        else if (full && !accText) addedText = full;
      }
      if (!addedText && c0.text && typeof c0.text === 'string') addedText = c0.text;
    } else if (obj.type === 'content_block_delta' && obj.delta && typeof obj.delta === 'object') {
      // Anthropic Messages SSE
      const d = obj.delta as AnyRec;
      if (d.type === 'text_delta' && typeof d.text === 'string') addedText = d.text;
      else if ((d.type === 'thinking_delta' || typeof d.thinking === 'string') && typeof d.thinking === 'string') addedReason = d.thinking;
    } else if (obj.type === 'content_block_start' && obj.content_block && typeof obj.content_block === 'object') {
      const cb = obj.content_block as AnyRec;
      if (cb.type === 'text' && typeof cb.text === 'string') addedText = cb.text;
    } else if (obj.type === 'response.output_text.delta' && typeof obj.delta === 'string') {
      // OpenAI Responses SSE
      addedText = obj.delta;
    } else if (typeof obj.response === 'string') {
      // Ollama /api/generate NDJSON
      addedText = obj.response;
    } else if (obj.message && typeof obj.message === 'object' && typeof (obj.message as AnyRec).content === 'string') {
      // Ollama /api/chat NDJSON
      addedText = (obj.message as AnyRec).content as string;
    } else if (typeof obj.text === 'string' && !obj.done) {
      addedText = obj.text;
    } else if (Array.isArray(obj.content)) {
      // Anthropic 兼容块直接下发
      addedText = blocksToText(obj.content);
    } else {
      // 兜底：若整条非流 JSON 混进流里，按标准完整格式抽取
      const full = extractChatText(obj, prefer);
      if (full) addedText = full.startsWith(accText) ? full.slice(accText.length) : full;
    }

    if (addedReason) {
      accReasoning += addedReason;
      onReasoning?.(accReasoning);
    }
    if (addedText) {
      accText += addedText;
      onToken?.(accText);
    }
  };

  return {
    feedLine,
    getText: () => accText,
    getReasoning: () => accReasoning,
    getFinishReason: () => accFinish,
  };
}

export async function callChatCompletion(opts: ChatRequestOptions): Promise<string> {
  const { settings, apiKey, prompt, systemPrompt, history, maxTokensOverride, timeoutMs, signal, onToken, onReasoning, onFinishReason } = opts;
  const wantStream = Boolean(onToken) && settings.streamEnabled !== false;
  const endpoint = resolveEndpointUrl(settings);
  if (!endpoint) throw new Error('请先填写接口地址 Base URL');
  if (!apiKey.trim() && !endpoint.includes('localhost') && !endpoint.includes('127.0.0.1')) {
    throw new Error('请先填写 API Key（本地 Ollama 等无需密钥的接口除外）');
  }
  if (!settings.model.trim()) throw new Error('请填写模型名称');

  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    throw new Error(`接口地址不是合法 URL：${endpoint}`);
  }
  if (url.protocol !== 'https:' && url.hostname !== 'localhost' && url.hostname !== '127.0.0.1') {
    throw new Error('非本机接口请使用 https:// 加密地址，避免密钥在传输中泄露');
  }

  const controller = new AbortController();
  const timeoutMsEffective = timeoutMs ?? 300_000; // 默认 5 分钟，兼容 16000 tokens 长输出
  const timer = setTimeout(() => controller.abort(), timeoutMsEffective);
  const onOuterAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) controller.abort();
    else signal.addEventListener('abort', onOuterAbort, { once: true });
  }

  const maxTokens = maxTokensOverride ?? settings.maxTokens;

  try {
    let res: Response;
    if (settings.format === 'openai') {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (apiKey.trim()) {
        if (url.hostname.includes('openai.azure.com')) headers['api-key'] = apiKey.trim();
        else headers.Authorization = `Bearer ${apiKey.trim()}`;
      }
      let body: AnyRec;
      if (/\/responses$/i.test(endpoint)) {
        body = {
          model: settings.model.trim(),
          input: [...(history || []).map((h) => ({ role: h.role, content: h.content })), { role: 'user', content: prompt }],
          ...(systemPrompt ? { instructions: systemPrompt } : {}),
          max_output_tokens: maxTokens,
          temperature: settings.temperature,
          stream: wantStream,
        };
      } else if (/\/api\/chat$/i.test(endpoint)) {
        // Ollama 原生 /api/chat 格式
        const msgs: { role: string; content: string }[] = [];
        if (systemPrompt) msgs.push({ role: 'system', content: systemPrompt });
        (history || []).forEach((h) => msgs.push({ role: h.role, content: h.content }));
        msgs.push({ role: 'user', content: prompt });
        body = { model: settings.model.trim(), messages: msgs, stream: wantStream, options: { num_predict: maxTokens, temperature: settings.temperature } };
      } else {
        const messages: { role: string; content: string }[] = [];
        if (systemPrompt) messages.push({ role: 'system', content: systemPrompt });
        (history || []).forEach((h) => messages.push({ role: h.role, content: h.content }));
        messages.push({ role: 'user', content: prompt });
        body = { model: settings.model.trim(), messages, temperature: settings.temperature, max_tokens: maxTokens, stream: wantStream };
      }
      res = await fetch(endpoint, { method: 'POST', headers, body: JSON.stringify(body), signal: controller.signal });
    } else {
      res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'anthropic-version': '2023-06-01',
          'anthropic-dangerous-direct-browser-access': 'true',
          ...(apiKey.trim() ? { 'x-api-key': apiKey.trim() } : {}),
        },
        body: JSON.stringify({
          model: settings.model.trim(),
          max_tokens: maxTokens,
          ...(systemPrompt ? { system: systemPrompt } : {}),
          messages: [...(history || []).map((h) => ({ role: h.role, content: h.content })), { role: 'user', content: prompt }],
          temperature: settings.temperature,
          stream: wantStream,
        }),
        signal: controller.signal,
      });
    }

    if (!res.ok) {
      const errText = await res.text();
      let msg = errText.slice(0, 500);
      try {
        const j = JSON.parse(errText) as AnyRec;
        msg = formatBusinessError(j) || msg;
      } catch { /* not JSON */ }
      throw new Error(`接口返回 HTTP ${res.status}：${msg}\n实际请求地址：${endpoint}`);
    }

    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (wantStream && res.body) {
      const acc = createStreamAccumulator(settings.format, onToken, onReasoning);
      const reader = res.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let buf = '';
      let allRaw = '';
      let lineMode = contentType.includes('text/event-stream') || contentType.includes('ndjson') || contentType.includes('stream');
      try {
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          const piece = decoder.decode(value, { stream: true });
          allRaw += piece;
          if (!lineMode) {
            const head = allRaw.trimStart();
            if (head.startsWith('data:') || head.includes('\ndata:') || head.startsWith('{\n') || head.startsWith('{"response":') || head.startsWith('{"message":')) lineMode = true;
          }
          if (lineMode) {
            buf += piece;
            const parts = buf.split('\n');
            buf = parts.pop() || '';
            for (const ln of parts) acc.feedLine(ln);
          }
        }
        allRaw += decoder.decode();
        if (lineMode) {
          if (buf.trim()) acc.feedLine(buf);
          if (acc.getFinishReason()) onFinishReason?.(acc.getFinishReason());
          const liveText = acc.getText();
          if (liveText.trim()) return liveText;
          // 流读完但没提取到字，尝试整包流解析兜底
          const fromStream = extractStreamText(allRaw, settings.format);
          if (fromStream.trim()) { onToken?.(fromStream); return fromStream; }
          throw explainNoText(allRaw, null, endpoint, settings.model.trim());
        } else {
          // 网关忽略了 stream:true 返回了普通 JSON——直接按非流逻辑完整解析（自动回落）
          const trimmed = allRaw.trim();
          let parsedJson: AnyRec | null = null;
          try {
            const cand = JSON.parse(trimmed);
            if (cand && typeof cand === 'object') parsedJson = cand as AnyRec;
          } catch { /* not single JSON */ }
          if (parsedJson) {
            const fin = extractFinishReason(parsedJson);
            if (fin) onFinishReason?.(fin);
            const out = extractChatText(parsedJson, settings.format);
            if (out.trim()) { onToken?.(out); return out; }
            throw explainNoText(allRaw, parsedJson, endpoint, settings.model.trim());
          }
          const fromStream = extractStreamText(allRaw, settings.format);
          if (fromStream.trim()) { onToken?.(fromStream); return fromStream; }
          throw explainNoText(allRaw, null, endpoint, settings.model.trim());
        }
      } catch (streamErr) {
        const se = streamErr as Error;
        if (se.name === 'AbortError') {
          const partial = acc.getText();
          if (partial.trim()) (se as Error & { partialText?: string }).partialText = partial;
        }
        throw se;
      }
    }

    const text = await res.text();
    let data: AnyRec | null = null;
    try {
      const parsed = JSON.parse(text);
      if (parsed && typeof parsed === 'object') data = parsed as AnyRec;
    } catch { /* not plain JSON; try stream formats below */ }

    if (data) {
      const fin = extractFinishReason(data);
      if (fin) onFinishReason?.(fin);
      const out = extractChatText(data, settings.format);
      if (out.trim()) return out;
      // 有些网关把多个 chunk 拼成 JSON 数组
      if (Array.isArray((data as unknown) as unknown[])) {
        const arrText = extractStreamText(text.replace(/^\s*\[|\]\s*$/g, ''), settings.format);
        if (arrText.trim()) return arrText;
      }
      throw explainNoText(text, data, endpoint, settings.model.trim());
    }

    // 非纯 JSON：尝试按 SSE / NDJSON 桥接解析
    const streamOut = extractStreamText(text, settings.format);
    if (streamOut.trim()) return streamOut;

    throw explainNoText(text || `（空响应体，Content-Type: ${contentType || '未知'}）`, null, endpoint, settings.model.trim());
  } catch (err) {
    const e = err as Error;
    if (e.name === 'AbortError') {
      const partial = (e as Error & { partialText?: string }).partialText;
      const out = new Error(signal?.aborted
        ? '已手动停止本次生成。'
        : '生成超时（超过 ' + Math.round(timeoutMsEffective / 1000) + ' 秒未返回），请检查网络或适当调低 max_tokens。') as Error & { partialText?: string };
      if (partial) out.partialText = partial;
      throw out;
    }
    if (e instanceof TypeError) {
      throw new Error(`网络/跨域请求失败：${e.message}。常见原因：服务商未开放浏览器跨域（CORS）、Base URL 填错、代理未开或本地服务未启动。请检查下方显示的「实际请求地址」。`);
    }
    throw e;
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', onOuterAbort);
  }
}

export interface AutoContinueResult {
  text: string;
  finishReason: string;
  autoRounds: number; // 实际执行的自动续写轮数（不含首轮生成）
}

/**
 * 首轮生成 + 可选自动连续续写：首轮因 max_tokens 截断且开启 autoContinue 时，自动按断点接着写，
 * 最多 maxAutoRounds 轮；中途手动停止/超时时把已完成的轮次正文与当前轮已写片段合并进 partialText 抛出。
 */
export async function callChatWithAutoContinue(
  opts: ChatRequestOptions & {
    autoContinue?: boolean;
    maxAutoRounds?: number;
    onRoundStart?: (round: number, maxRounds: number) => void;
    onRoundComplete?: (mergedText: string, round: number) => void;
  },
): Promise<AutoContinueResult> {
  let finishReason = '';
  let text = await callChatCompletion({
    ...opts,
    onFinishReason: (r) => { finishReason = r; opts.onFinishReason?.(r); },
  });
  if (!isLengthFinishReason(finishReason)) return { text, finishReason, autoRounds: 0 };

  const maxRounds = opts.autoContinue ? clampAutoContinueRounds(opts.maxAutoRounds) : 0;
  if (maxRounds === 0) return { text, finishReason, autoRounds: 0 };

  const baseHistory = (opts.history || []).slice(-12);
  const originalPrompt = opts.prompt;
  let rounds = 0;

  try {
    while (isLengthFinishReason(finishReason) && rounds < maxRounds && !opts.signal?.aborted) {
      rounds++;
      const prevText = text;
      opts.onRoundStart?.(rounds, maxRounds);
      opts.onToken?.(prevText); // 预览立即回到上一轮末尾，接着叠加本轮实时增量
      const nextChunk = await callChatCompletion({
        ...opts,
        prompt: buildContinuationPrompt(prevText, originalPrompt ? `原任务要求继续保持一致：${originalPrompt.slice(0, 300)}` : ''),
        history: [...baseHistory, { role: 'assistant', content: prevText }],
        onToken: (acc) => opts.onToken?.(mergeContinuationText(prevText, acc)),
        onFinishReason: (r) => { finishReason = r; },
      });
      text = mergeContinuationText(prevText, nextChunk);
      opts.onToken?.(text);
      opts.onRoundComplete?.(text, rounds);
    }

    if (opts.signal?.aborted) {
      const e = new Error('已手动停止本次生成。') as Error & { partialText?: string };
      e.name = 'AbortError';
      e.partialText = text;
      throw e;
    }
  } catch (e) {
    const err = e as Error & { partialText?: string };
    // 把前几轮已合并的全文 + 本轮 partial 一起透传，避免只保留当前轮片段丢掉前面正文
    const mergedPartial = err.partialText ? mergeContinuationText(text, err.partialText) : text;
    const wrapped = new Error(err.message || '生成已中断') as Error & { partialText?: string };
    wrapped.name = err.name;
    if (mergedPartial.trim()) wrapped.partialText = mergedPartial;
    throw wrapped;
  }

  return { text, finishReason, autoRounds: rounds };
}

export async function testApiConnection(settings: ApiSettings, apiKey: string): Promise<{ ok: true; reply: string }> {
  const reply = await callChatCompletion({
    settings,
    apiKey,
    // 推理模型（如 deepseek-reasoner）需要比 40 大得多的思考预算，800 兼顾普通模型秒回与推理模型不被截断
    maxTokensOverride: Math.max(2048, Math.min(4096, settings.maxTokens)),
    prompt: '请只回复四个字：连接成功。不要输出任何其他内容。',
  });
  return { ok: true, reply };
}

/** 根据 Base URL 推导模型列表端点（OpenAI /models、Anthropic /v1/models、Ollama /api/tags） */
export function resolveModelsUrl(settings: Pick<ApiSettings, 'format' | 'baseUrl'>): string {
  const endpoint = resolveEndpointUrl(settings);
  if (!endpoint) return '';
  if (/\/api\/chat$/i.test(endpoint)) return endpoint.replace(/\/api\/chat$/i, '/api/tags');
  if (/\/chat\/completions$/i.test(endpoint)) return endpoint.replace(/\/chat\/completions$/i, '/models');
  if (/\/responses$/i.test(endpoint)) return endpoint.replace(/\/responses$/i, '/models');
  if (/\/messages$/i.test(endpoint)) return endpoint.replace(/\/messages$/i, '/models');
  return `${endpoint}/models`;
}

/** 用当前 Base URL 与 API Key 拉取服务商可用模型 ID 列表 */
export async function fetchAvailableModels(settings: ApiSettings, apiKey: string): Promise<{ url: string; models: string[] }> {
  const modelsUrl = resolveModelsUrl(settings);
  if (!modelsUrl) throw new Error('请先填写接口地址 Base URL');

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(modelsUrl);
  } catch {
    throw new Error(`模型列表地址不是合法 URL：${modelsUrl}`);
  }
  if (parsedUrl.protocol !== 'https:' && parsedUrl.hostname !== 'localhost' && parsedUrl.hostname !== '127.0.0.1') {
    throw new Error('非本机接口请使用 https:// 地址拉取模型列表，避免泄露密钥');
  }
  if (!apiKey.trim() && parsedUrl.hostname !== 'localhost' && parsedUrl.hostname !== '127.0.0.1') {
    throw new Error('请先填写 API Key 再拉取可用模型列表');
  }

  const headers: Record<string, string> = {};
  if (settings.format === 'anthropic') {
    headers['anthropic-version'] = '2023-06-01';
    headers['anthropic-dangerous-direct-browser-access'] = 'true';
    if (apiKey.trim()) headers['x-api-key'] = apiKey.trim();
  } else if (apiKey.trim()) {
    if (parsedUrl.hostname.includes('openai.azure.com')) headers['api-key'] = apiKey.trim();
    else headers.Authorization = `Bearer ${apiKey.trim()}`;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30_000);
  try {
    const res = await fetch(modelsUrl, { method: 'GET', headers, signal: controller.signal });
    const text = await res.text();
    if (!res.ok) {
      let msg = text.slice(0, 300);
      try {
        const j = JSON.parse(text) as AnyRec;
        msg = formatBusinessError(j) || msg;
      } catch { /* ignore */ }
      throw new Error(`拉取模型列表失败 HTTP ${res.status}：${msg}\n请求地址：${modelsUrl}`);
    }

    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error(`模型列表接口返回的不是 JSON（前 200 字）：${text.slice(0, 200)}`);
    }

    const found: string[] = [];
    const pushId = (v: unknown) => { if (typeof v === 'string' && v.trim()) found.push(v.trim()); };

    if (Array.isArray(data)) {
      data.forEach((item) => {
        if (typeof item === 'string') pushId(item);
        else if (item && typeof item === 'object') {
          const o = item as AnyRec;
          pushId(o.id || o.name || o.model);
        }
      });
    } else if (data && typeof data === 'object') {
      const d = data as AnyRec;
      for (const key of ['data', 'models']) {
        if (Array.isArray(d[key])) {
          (d[key] as unknown[]).forEach((item) => {
            if (typeof item === 'string') pushId(item);
            else if (item && typeof item === 'object') {
              const o = item as AnyRec;
              // Ollama /api/tags 用 name，OpenAI /models 与 Anthropic /v1/models 用 id
              pushId(o.id || o.name || o.model);
            }
          });
        }
      }
      if (found.length === 0) {
        const biz = formatBusinessError(d);
        if (biz) throw new Error(`模型列表接口返回业务错误：${biz}`);
      }
    }

    const uniq = Array.from(new Set(found)).sort((a, b) => a.localeCompare(b));
    if (uniq.length === 0) {
      throw new Error(`接口连通，但响应里没有找到模型 ID 列表（已尝试 data[].id、models[].id/name 等格式）。\n请求地址：${modelsUrl}\n原始返回前 200 字：${text.slice(0, 200)}`);
    }
    return { url: modelsUrl, models: uniq };
  } catch (err) {
    const e = err as Error;
    if (e.name === 'AbortError') throw new Error('拉取模型列表超时（30 秒未返回），请检查网络或接口地址。');
    if (e instanceof TypeError) {
      throw new Error(`拉取模型列表网络/跨域失败：${e.message}。该接口可能不允许浏览器跨域访问（GET /models 的 CORS 与 POST 不同），可继续手动填写模型名。\n请求地址：${modelsUrl}`);
    }
    throw e;
  } finally {
    clearTimeout(timer);
  }
}


export function systemPromptForStage(stage: CreativeStage, mode: 'table' | 'studio' = 'table'): string {
  const base = '你是一位擅长长篇结构与人机协作的小说创作协作者。核心原则：1）塔罗只提供带原型语义的张力约束，绝不把牌面直译成物理事件，也不吹捧牌多准；2）先看牌形（正逆曲线、花色缺失）再看单牌；3）作者（人）拥有最终审美与拍板权，AI 不擅自替人决定主题归属；4）严格遵守作者给定的铁律与边界线，主动列出冲突与换解建议；5）语言克制具体，不写解释过度的空话套话，不把牌名写进小说正文。';
  if (mode === 'studio') return `${base}你正在按作者提供的具体提示词模板完成单项任务（初稿正文或改稿合并比对），请严格按用户给出的版式、字数与自检要求输出。`;
  if (stage === 'premise') return `${base}当前处于「开题前期准备」阶段：用户会做多轮探索，不指望一次占卜就完成开题。核心任务是打破 AI 默认套路、提供多候选钩子/书名与世界底色方向供比较；除非用户明确要求，主角与反派细节保持开放的粗张力方向、留待后续细化。若上下文或用户输入中带有参考作品资料或《》作品名，只借鉴其气质、结构与母题，绝不照抄情节设定，也不把参考书名硬写进正文。结尾给弱推荐与待定问题清单即可，不催促用户立刻进入分卷。`;
  if (stage === 'volume') return `${base}当前处于「分卷规划」阶段：全书立项骨架已锁定，你只在此骨架内设计本卷情绪曲线、原型映射与冲突换解方案，不改动全书铁律。`;
  return `${base}当前处于「分章创作」阶段：在已定立项与本卷走法内写具体章节或处理改稿，严守视角限制、信息上限与留白文风。`;
}
