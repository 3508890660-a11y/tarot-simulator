import React, { useEffect, useState } from 'react';
import { X, Globe, Search, CheckCircle2, AlertTriangle, Loader2, Settings2 } from 'lucide-react';
import type { BuiltinEngine, SearchApiProvider, WebSearchMode } from '@/lib/webSearch';
import { API_PROVIDER_PRESETS, searchOneBook } from '@/lib/webSearch';
import { useWebSearchSettings } from '@/hooks/useWebSearchSettings';

interface Props {
  open: boolean;
  onClose: () => void;
}

export const WebSearchSettingsModal: React.FC<Props> = ({ open, onClose }) => {
  const [saved, saveSettings] = useWebSearchSettings();
  const [draft, setDraft] = useState(saved);
  const [testQuery, setTestQuery] = useState('《百年孤独》');
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string; lines?: string[] } | null>(null);

  useEffect(() => {
    if (open) {
      setDraft(saved);
      setTestResult(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { saveSettings(draft); onClose(); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, draft]);

  if (!open) return null;

  const handleSave = () => { saveSettings(draft); onClose(); };

  const handleTest = async () => {
    const q = testQuery.trim() || '《百年孤独》';
    setTesting(true);
    setTestResult(null);
    try {
      const outcome = await searchOneBook(q.replace(/^[《]+|[》]+$/g, ''), draft);
      setTestResult({
        ok: true,
        text: `检索成功（渠道：${outcome.engineUsed}），已整理出可注入提示词的参考资料：`,
        lines: outcome.links.slice(0, 3).map((l) => `• ${l.title}${l.url ? ` — ${l.url.slice(0, 60)}` : ''}`),
      });
    } catch (e) {
      setTestResult({ ok: false, text: (e as Error).message });
    } finally {
      setTesting(false);
    }
  };

  const setMode = (mode: WebSearchMode) => setDraft((p) => ({ ...p, mode }));
  const changeProvider = (apiProvider: SearchApiProvider) => {
    setDraft((p) => ({
      ...p,
      apiProvider,
      apiUrl: API_PROVIDER_PRESETS[apiProvider].defaultUrl || (p.apiUrl && !Object.values(API_PROVIDER_PRESETS).some((x) => x.defaultUrl && x.defaultUrl === p.apiUrl) ? p.apiUrl : ''),
    }));
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-3 backdrop-blur-sm sm:p-6" onClick={(e) => { if (e.target === e.currentTarget) handleSave(); }}>
      <div role="dialog" aria-modal="true" aria-labelledby="ws-modal-title" className="fade-up gold-frame flex max-h-[92dvh] w-full max-w-xl flex-col overflow-hidden rounded-2xl bg-[#122422] text-[#efe4cd] shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#d1aa5e]/20 px-5 py-4">
          <h3 id="ws-modal-title" className="flex items-center gap-2 text-base font-bold text-[#f5e4b8]"><Globe size={17} className="text-[#8fd3c8]" /> 联网搜索与参考作品检索</h3>
          <button type="button" onClick={handleSave} aria-label="关闭联网搜索设置" className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-[#d1aa5e]/30 text-[#d8b673] hover:bg-[#d1aa5e]/15"><X size={16} /></button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5 text-xs leading-relaxed">
          <p className="rounded-xl border border-[#8fd3c8]/25 bg-[#8fd3c8]/[0.06] p-3 text-[#bce8df]">
            自动识别你输入中的<strong>《书名号》作品名</strong>（如《百年孤独》《卡拉马佐夫兄弟》），检索相关作品信息辅助 AI 理解你的对标与借鉴意图。搜索结果仅作气质/结构参考，不会照抄进正文。
          </p>

          <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-[#8fd3c8]/30 bg-[#0d211e] p-3">
            <input type="checkbox" aria-label="启用联网搜索功能" checked={draft.enabled} onChange={(e) => setDraft({ ...draft, enabled: e.target.checked })} className="mt-0.5 accent-[#8fd3c8]" />
            <span><strong className="text-[#d8f3ee]">启用联网搜索功能</strong><br /><span className="text-[#9cc9c0]">关闭后不再联网检索，面板中的手动检索按钮与生成时自动检索同时停用。</span></span>
          </label>
          <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-white/10 bg-black/15 p-3">
            <input type="checkbox" aria-label="生成时自动检索未入库的书名号作品" checked={draft.autoSearchOnGenerate} disabled={!draft.enabled} onChange={(e) => setDraft({ ...draft, autoSearchOnGenerate: e.target.checked })} className="mt-0.5 accent-[#d4af61]" />
            <span><strong className="text-[#f0d38d]">生成 / 对话发送时自动检索（《》触发）</strong><br /><span className="text-[#bfb399]">当输入或本次提示词里出现《作品名》且尚未记录在「参考作品笔记」中时，先联网检索再把资料附给 AI。单次最多自动检索 3 部，防止误贴长文触发大量搜索。</span></span>
          </label>

          {/* 模式切换 */}
          <div>
            <div className="mb-2 font-semibold text-[#c8a55d]">搜索渠道方式</div>
            <div className="grid grid-cols-3 gap-2">
              {([
                { key: 'builtin', label: '搜索引擎（默认）', sub: '免费零配置' },
                { key: 'mcp', label: 'MCP 服务', sub: '接入你的搜索 MCP' },
                { key: 'api', label: '搜索 API', sub: 'Tavily / 博查 / SearXNG' },
              ] as const).map((m) => (
                <button key={m.key} type="button" onClick={() => setMode(m.key)} aria-pressed={draft.mode === m.key} className={`cursor-pointer rounded-xl border p-2.5 text-center transition ${draft.mode === m.key ? 'border-[#d4af61] bg-[#d4af61]/15 text-[#f5d88b]' : 'border-[#d1aa5e]/20 bg-[#0d1b19] text-[#bfb399] hover:border-[#d4af61]/50'}`}>
                  <div className="font-bold">{m.label}</div>
                  <div className="mt-0.5 text-[10px] text-[#9c927c]">{m.sub}</div>
                </button>
              ))}
            </div>
          </div>

          {draft.mode === 'builtin' && (
            <div className="space-y-2 rounded-xl border border-[#d1aa5e]/20 bg-[#0d1b19] p-3">
              <label className="block text-[#c8a55d]">内置搜索方式
                <select aria-label="内置搜索引擎选择" value={draft.builtinEngine} onChange={(e) => setDraft({ ...draft, builtinEngine: e.target.value as BuiltinEngine })} className="mt-1 w-full rounded-lg border border-[#d1aa5e]/30 bg-[#091512] px-3 py-2 text-xs text-[#f1e7d1]">
                  <option value="auto">智能聚合（推荐）：百度百科作品卡 + Bing 网页 + 可达时的维基百科</option>
                  <option value="baike">百度百科词条卡（中文文学作品信息最准、最快）</option>
                  <option value="bing">Bing 网页搜索（纯网页引擎结果）</option>
                  <option value="duckduckgo">DuckDuckGo 网页搜索</option>
                  <option value="wikipedia">仅维基百科（适合查经典文学作品资料）</option>
                </select>
              </label>
              <p className="text-[11px] text-[#9cc9c0]">本地运行（npm run dev 或解压包 start-server）时通过内置 <code>/api/web-search</code> 代理访问搜索引擎，无需任何密钥；若部署在无本地代理的纯静态空间，会自动回落维基百科浏览器直连。</p>
            </div>
          )}

          {draft.mode === 'mcp' && (
            <div className="space-y-3 rounded-xl border border-[#d1aa5e]/20 bg-[#0d1b19] p-3">
              <label className="block text-[#c8a55d]">MCP Streamable HTTP 端点 URL
                <input type="text" aria-label="MCP 端点 URL" value={draft.mcpUrl} onChange={(e) => setDraft({ ...draft, mcpUrl: e.target.value })} placeholder="如 http://127.0.0.1:3000/mcp 或 https://your-mcp.example.com/mcp" className="mt-1 w-full rounded-lg border border-[#d1aa5e]/30 bg-[#091512] px-3 py-2 text-xs text-[#f1e7d1] placeholder:text-[#8f8672]" />
              </label>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block text-[#c8a55d]">工具名（留空自动匹配）
                  <input type="text" aria-label="MCP 工具名" value={draft.mcpTool} onChange={(e) => setDraft({ ...draft, mcpTool: e.target.value })} placeholder="自动匹配 web_search / search" className="mt-1 w-full rounded-lg border border-[#d1aa5e]/30 bg-[#091512] px-3 py-2 text-xs text-[#f1e7d1]" />
                </label>
                <label className="block text-[#c8a55d]">Authorization 请求头值（可选）
                  <input type="password" aria-label="MCP Authorization 请求头值" value={draft.mcpToken || ''} onChange={(e) => setDraft({ ...draft, mcpToken: e.target.value })} placeholder="原样发送，如 thb-xxx 或 Bearer sk-xxx" className="mt-1 w-full rounded-lg border border-[#d1aa5e]/30 bg-[#091512] px-3 py-2 text-xs text-[#f1e7d1] placeholder:text-[#8f8672]" />
                </label>
              </div>
              <p className="text-[11px] text-[#9cc9c0]">通过标准 MCP 协议先 initialize、再 tools/list 选工具、最后 tools/call 调用。若远程 MCP 未开启浏览器跨域（CORS），会自动改走本应用本地服务 /api/mcp-proxy 中转（开发预览或解压包启动时可用）。</p>
            </div>
          )}

          {draft.mode === 'api' && (
            <div className="space-y-3 rounded-xl border border-[#d1aa5e]/20 bg-[#0d1b19] p-3">
              <label className="block text-[#c8a55d]">搜索 API 服务商
                <select aria-label="搜索 API 服务商" value={draft.apiProvider} onChange={(e) => changeProvider(e.target.value as SearchApiProvider)} className="mt-1 w-full rounded-lg border border-[#d1aa5e]/30 bg-[#091512] px-3 py-2 text-xs text-[#f1e7d1]">
                  {(Object.keys(API_PROVIDER_PRESETS) as SearchApiProvider[]).map((k) => <option key={k} value={k}>{API_PROVIDER_PRESETS[k].label}</option>)}
                </select>
              </label>
              <p className="text-[11px] text-[#9cc9c0]">{API_PROVIDER_PRESETS[draft.apiProvider].hint}</p>
              <label className="block text-[#c8a55d]">API 地址
                <input type="text" aria-label="搜索 API 地址" value={draft.apiUrl} onChange={(e) => setDraft({ ...draft, apiUrl: e.target.value })} placeholder={draft.apiProvider === 'searxng' ? '如 https://search.example.com' : API_PROVIDER_PRESETS[draft.apiProvider].defaultUrl} className="mt-1 w-full rounded-lg border border-[#d1aa5e]/30 bg-[#091512] px-3 py-2 text-xs text-[#f1e7d1]" />
              </label>
              <label className="block text-[#c8a55d]">API Key（SearXNG 通常留空）
                <input type="password" aria-label="搜索 API Key" value={draft.apiKey || ''} onChange={(e) => setDraft({ ...draft, apiKey: e.target.value })} placeholder="粘贴搜索服务的密钥" className="mt-1 w-full rounded-lg border border-[#d1aa5e]/30 bg-[#091512] px-3 py-2 text-xs text-[#f1e7d1]" />
              </label>
            </div>
          )}

          {(draft.mode !== 'builtin') && (
            <label className="flex cursor-pointer items-center gap-2 text-[11px] text-[#bfb399]">
              <input type="checkbox" checked={draft.persistSearchKey} onChange={(e) => setDraft({ ...draft, persistSearchKey: e.target.checked })} className="accent-[#d4af61]" />
              在本机浏览器长期保存搜索密钥（不勾则仅当前标签会话保存，关闭即清）
            </label>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="text-[#c8a55d]">每部作品检索资料条数（1～8）
              <input type="number" aria-label="每部作品检索资料条数" min={1} max={8} value={draft.maxResults} onChange={(e) => setDraft({ ...draft, maxResults: Math.min(8, Math.max(1, Number(e.target.value) || 4)) })} className="mt-1 w-full rounded-lg border border-[#d1aa5e]/30 bg-[#0b1816] px-3 py-2 text-xs text-[#f1e7d1]" />
            </label>
            <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-white/10 bg-black/15 p-2.5 text-[#d8ccb2]">
              <input type="checkbox" aria-label="启用 AI 提炼搜索摘要" checked={draft.aiRefine} onChange={(e) => setDraft({ ...draft, aiRefine: e.target.checked })} className="mt-0.5 accent-[#d4af61]" />
              <span><strong className="text-[#f0d38d]">用 AI 提炼搜索摘要</strong>（默认关）<br /><span className="text-[10px] text-[#9cc9c0]">勾选后每次检索额外调用一次你已配置的大模型压缩成参考卡；不勾则直接使用检索原文片段（更省 token）。</span></span>
            </label>
          </div>

          {/* 测试搜索 */}
          <div className="space-y-2 rounded-xl border border-[#8fd3c8]/25 bg-[#0d211e] p-3">
            <div className="font-semibold text-[#bfece2]">测试当前搜索渠道（只测搜索，不消耗大模型额度）</div>
            <div className="flex gap-2">
              <input type="text" aria-label="搜索测试关键词" value={testQuery} onChange={(e) => setTestQuery(e.target.value)} placeholder="输入作品名，如：百年孤独" className="min-w-0 flex-1 rounded-lg border border-[#d1aa5e]/30 bg-[#091512] px-3 py-2 text-xs text-[#f1e7d1]" />
              <button type="button" onClick={handleTest} disabled={testing || !draft.enabled} aria-label="执行测试搜索" className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg bg-[#8fd3c8] px-3 py-2 font-semibold text-[#0b2420] hover:bg-[#a6e5da] disabled:opacity-50">
                {testing ? <Loader2 size={13} className="animate-spin" /> : <Search size={13} />} {testing ? '检索中…' : '测试搜索'}
              </button>
            </div>
            {testResult && (
              <div className={`rounded-lg border p-2.5 text-[11px] leading-relaxed ${testResult.ok ? 'border-[#8fd3c8]/40 bg-[#153a32] text-[#bfece2]' : 'border-[#d96d5f]/50 bg-[#3a1b17]/60 text-[#ffb4a8]'}`} role={testResult.ok ? 'status' : 'alert'}>
                <div className="flex items-start gap-1.5">{testResult.ok ? <CheckCircle2 size={13} className="mt-0.5 shrink-0" /> : <AlertTriangle size={13} className="mt-0.5 shrink-0" />}<span className="whitespace-pre-wrap break-words">{testResult.text}</span></div>
                {testResult.lines?.map((l, i) => <div key={i} className="mt-1 break-all text-[10px] text-[#9cc9c0]">{l}</div>)}
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#d1aa5e]/20 px-5 py-4">
          <span className="flex items-center gap-1 text-[11px] text-[#8f8672]"><Settings2 size={11} /> 保存后立即作用于开题、对话与参考笔记检索</span>
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="min-h-11 cursor-pointer rounded-lg border border-white/15 px-4 py-2 text-xs text-[#bfb399] hover:text-white">取消</button>
            <button type="button" onClick={handleSave} className="min-h-11 cursor-pointer rounded-lg bg-[#d4af61] px-5 py-2 text-xs font-bold text-[#102220] hover:bg-[#e5c275]">保存并关闭</button>
          </div>
        </div>
      </div>
    </div>
  );
};
