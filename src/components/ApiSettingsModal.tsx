import React, { useEffect, useRef, useState } from 'react';
import { X, Eye, EyeOff, KeyRound, PlugZap, CheckCircle2, AlertTriangle, Trash2, RefreshCw, ListChecks } from 'lucide-react';
import type { ApiSettings } from '@/lib/llmClient';
import { DEFAULT_API_SETTINGS, PROVIDER_PRESETS, resolveEndpointUrl, testApiConnection, clearStoredApiKeys, fetchAvailableModels, resolveModelsUrl } from '@/lib/llmClient';
import { useApiSettings } from './ApiSettingsContext';

export const ApiSettingsModal: React.FC = () => {
  const { settings, apiKey, settingsOpen, closeSettings, saveAll } = useApiSettings();
  const [draft, setDraft] = useState<ApiSettings>(settings);
  const [keyInput, setKeyInput] = useState(apiKey);
  const [showKey, setShowKey] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [models, setModels] = useState<string[]>([]);
  const [modelsUrlUsed, setModelsUrlUsed] = useState('');
  const [fetchingModels, setFetchingModels] = useState(false);
  const [modelsError, setModelsError] = useState('');
  const [modelFilter, setModelFilter] = useState('');
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (settingsOpen) {
      setModels([]);
      setModelsError('');
      setModelFilter('');
      setModelsUrlUsed('');
    }
  }, [settingsOpen]);

  useEffect(() => {
    if (settingsOpen) {
      setDraft({ ...settings });
      setKeyInput(apiKey);
      setTestResult(null);
      document.body.style.overflow = 'hidden';
      const t = setTimeout(() => closeRef.current?.focus(), 20);
      const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') handleSaveAndClose(); };
      window.addEventListener('keydown', onKey);
      return () => {
        clearTimeout(t);
        window.removeEventListener('keydown', onKey);
        document.body.style.overflow = '';
      };
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settingsOpen]);

  if (!settingsOpen) return null;

  const handleSaveAndClose = () => {
    saveAll({ ...draft, baseUrl: draft.baseUrl.trim(), model: draft.model.trim() }, keyInput);
  };

  const applyPreset = (p: (typeof PROVIDER_PRESETS)[number]) => {
    setDraft((prev) => ({ ...prev, format: p.format, baseUrl: p.baseUrl || prev.baseUrl, model: p.model || prev.model }));
    setTestResult(null);
    setModels([]);
    setModelsError('');
  };

  const handleFetchModels = async () => {
    setFetchingModels(true);
    setModelsError('');
    try {
      const r = await fetchAvailableModels(draft, keyInput);
      setModels(r.models);
      setModelsUrlUsed(r.url);
      setModelFilter('');
      // 若当前模型不在列表里且列表非空，保持用户原输入不擅自改，由下拉框选择填入
    } catch (e) {
      setModelsError((e as Error).message);
    } finally {
      setFetchingModels(false);
    }
  };

  const filteredModels = modelFilter.trim()
    ? models.filter((m) => m.toLowerCase().includes(modelFilter.trim().toLowerCase()))
    : models;

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    const t0 = performance.now();
    try {
      const r = await testApiConnection(draft, keyInput);
      setTestResult({ ok: true, text: `连接成功（耗时 ${((performance.now() - t0) / 1000).toFixed(1)}s），模型回复：${r.reply.trim().slice(0, 60)}` });
    } catch (e) {
      setTestResult({ ok: false, text: (e as Error).message });
    } finally {
      setTesting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-3 backdrop-blur-sm sm:p-6"
      onClick={(e) => { if (e.target === e.currentTarget) handleSaveAndClose(); }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="api-modal-title"
        className="fade-up gold-frame flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-[#122422] text-[#efe4cd] shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-[#d1aa5e]/20 px-5 py-4">
          <div className="flex items-center gap-2 text-base font-bold text-[#f5e4b8]">
            <KeyRound size={17} className="text-[#d4af61]" /> <h3 id="api-modal-title">外部大模型 API 直连设置</h3>
          </div>
          <button ref={closeRef} type="button" onClick={handleSaveAndClose} aria-label="关闭 API 设置" className="flex h-10 w-10 cursor-pointer items-center justify-center rounded-full border border-[#d1aa5e]/30 text-[#d8b673] hover:bg-[#d1aa5e]/15">
            <X size={17} />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          <p className="rounded-xl border border-[#8fd3c8]/25 bg-[#8fd3c8]/[0.06] p-3 text-xs leading-relaxed text-[#bce8df]">
            密钥只从你的浏览器直接发往你填写的接口地址，不经过本应用任何中转服务器。默认只在当前标签会话内存/sessionStorage 保存，关闭标签即清除。
          </p>

          <div>
            <div className="mb-2 text-xs font-semibold text-[#c8a55d]">快速填入服务商预设（点击后仍可修改）</div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {PROVIDER_PRESETS.map((p) => (
                <button
                  key={p.name}
                  type="button"
                  onClick={() => applyPreset(p)}
                  className={`cursor-pointer rounded-xl border p-2.5 text-left transition ${draft.baseUrl === p.baseUrl && draft.format === p.format ? 'border-[#d4af61] bg-[#d4af61]/10' : 'border-[#d1aa5e]/20 bg-[#0d1b19] hover:border-[#d4af61]/60'}`}
                >
                  <div className="text-xs font-semibold text-[#f2d892]">{p.name}</div>
                  <div className="mt-0.5 text-[10px] text-[#a99e84]">{p.hint}</div>
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="text-xs text-[#c8a55d]">接口格式
              <select
                aria-label="接口格式"
                value={draft.format}
                onChange={(e) => {
                  const format = e.target.value as ApiSettings['format'];
                  setDraft((prev) => ({
                    ...prev,
                    format,
                    baseUrl: format === 'anthropic' ? 'https://api.anthropic.com/v1' : (prev.baseUrl.includes('anthropic') ? DEFAULT_API_SETTINGS.baseUrl : prev.baseUrl),
                    model: format === 'anthropic' && prev.model === DEFAULT_API_SETTINGS.model ? 'claude-sonnet-4-5' : prev.model,
                  }));
                }}
                className="mt-1 w-full rounded-lg border border-[#d1aa5e]/30 bg-[#0b1816] px-3 py-2.5 text-sm text-[#f1e7d1]"
              >
                <option value="openai">OpenAI 兼容（/chat/completions）</option>
                <option value="anthropic">Anthropic Messages（/v1/messages）</option>
              </select>
            </label>
            <div className="text-xs text-[#c8a55d]">模型名称 Model
              <div className="mt-1 flex gap-1.5">
                <input type="text" aria-label="模型名称 Model" value={draft.model} onChange={(e) => setDraft({ ...draft, model: e.target.value })} placeholder="可手填或点右侧拉取" className="min-w-0 flex-1 rounded-lg border border-[#d1aa5e]/30 bg-[#0b1816] px-3 py-2.5 text-sm text-[#f1e7d1] placeholder:text-[#8f8672]" />
                <button
                  type="button"
                  onClick={handleFetchModels}
                  disabled={fetchingModels}
                  aria-label="拉取可用模型列表"
                  title={`用当前接口地址与密钥请求模型列表（${resolveModelsUrl(draft) || '先填 Base URL'}）`}
                  className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-lg border border-[#8fd3c8]/40 bg-[#8fd3c8]/10 px-2.5 py-2 text-xs font-semibold text-[#bfece2] hover:bg-[#8fd3c8]/20 disabled:opacity-50"
                >
                  <RefreshCw size={13} className={fetchingModels ? 'animate-spin' : ''} /> {fetchingModels ? '拉取中' : models.length ? '重拉' : '拉取模型'}
                </button>
              </div>
            </div>
          </div>

          {modelsError && (
            <div className="flex items-start gap-2 rounded-xl border border-[#d96d5f]/50 bg-[#3a1b17]/50 p-3 text-xs leading-relaxed text-[#ffb4a8]" role="alert">
              <AlertTriangle size={15} className="mt-0.5 shrink-0" />
              <span className="whitespace-pre-wrap break-words">{modelsError}</span>
            </div>
          )}
          {models.length > 0 && !modelsError && (
            <div className="space-y-2 rounded-xl border border-[#8fd3c8]/30 bg-[#102825] p-3 text-xs" aria-label="拉取到的模型选择区">
              <div className="flex flex-wrap items-center justify-between gap-1 text-[#bfece2]">
                <span className="flex items-center gap-1 font-semibold"><ListChecks size={13} /> 已拉取到 {models.length} 个可用模型，选一个直接填入</span>
                <span className="max-w-full truncate text-[10px] text-[#8fbab2]" title={modelsUrlUsed}>{modelsUrlUsed}</span>
              </div>
              {models.length > 12 && (
                <input
                  type="text"
                  aria-label="筛选模型列表"
                  value={modelFilter}
                  onChange={(e) => setModelFilter(e.target.value)}
                  placeholder={`筛选关键字（当前显示 ${filteredModels.length}/${models.length}）…`}
                  className="w-full rounded-lg border border-[#d1aa5e]/25 bg-[#0b1816] px-2.5 py-1.5 text-xs text-[#f1e7d1] placeholder:text-[#8f8672]"
                />
              )}
              <select
                aria-label="选择拉取到的模型"
                value={models.includes(draft.model) ? draft.model : ''}
                onChange={(e) => { if (e.target.value) setDraft({ ...draft, model: e.target.value }); }}
                className="w-full rounded-lg border border-[#8fd3c8]/35 bg-[#0b1816] px-3 py-2 text-xs text-[#f3e4bf]"
              >
                <option value="">{draft.model ? `当前填入：${draft.model}（点此改选列表模型）` : '请选择要使用的模型 ID'}</option>
                {filteredModels.map((m) => <option key={m} value={m}>{m}{m === draft.model ? ' ✓' : ''}</option>)}
              </select>
            </div>
          )}

          <div>
            <label className="block text-xs text-[#c8a55d]">接口地址 Base URL
              <input type="text" aria-label="接口地址 Base URL" value={draft.baseUrl} onChange={(e) => setDraft({ ...draft, baseUrl: e.target.value })} placeholder="如 https://api.deepseek.com/v1" className="mt-1 w-full rounded-lg border border-[#d1aa5e]/30 bg-[#0b1816] px-3 py-2.5 text-sm text-[#f1e7d1] placeholder:text-[#8f8672]" />
            </label>
            <p className="mt-1 break-all text-[11px] text-[#8fd3c8]">实际请求地址：{resolveEndpointUrl(draft) || '（待填写）'}</p>
          </div>

          <div>
            <label className="block text-xs text-[#c8a55d]">API Key（本地 Ollama 等无密钥服务可留空）
              <div className="mt-1 flex gap-2">
                <input
                  type={showKey ? 'text' : 'password'}
                  aria-label="API Key"
                  value={keyInput}
                  onChange={(e) => setKeyInput(e.target.value)}
                  autoComplete="off"
                  placeholder="粘贴你的密钥（sk-...）"
                  className="flex-1 rounded-lg border border-[#d1aa5e]/30 bg-[#0b1816] px-3 py-2.5 text-sm text-[#f1e7d1] placeholder:text-[#8f8672]"
                />
                <button type="button" onClick={() => setShowKey((v) => !v)} aria-label={showKey ? '隐藏密钥' : '显示密钥'} className="flex w-11 cursor-pointer items-center justify-center rounded-lg border border-[#d1aa5e]/30 text-[#d8ccb2]">
                  {showKey ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
            </label>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
              <label className="flex cursor-pointer items-center gap-1.5 text-xs text-[#bfb399]">
                <input
                  type="checkbox"
                  checked={draft.persistKey}
                  onChange={(e) => setDraft({ ...draft, persistKey: e.target.checked })}
                  className="accent-[#d4af61]"
                />
                在本机浏览器长期保存密钥（不勾则关标签即清）
              </label>
              <button
                type="button"
                onClick={() => { clearStoredApiKeys(); setKeyInput(''); setDraft({ ...draft, persistKey: false }); setTestResult({ ok: true, text: '已清除本地保存的密钥，点击「保存并关闭」后生效。' }); }}
                className="inline-flex cursor-pointer items-center gap-1 text-xs text-[#d98b80] hover:underline"
              >
                <Trash2 size={11} /> 清除已存密钥
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <label className="text-xs text-[#c8a55d]">创造性 temperature：{draft.temperature.toFixed(1)}
              <input type="range" min={0.1} max={1.5} step={0.1} value={draft.temperature} onChange={(e) => setDraft({ ...draft, temperature: Number(e.target.value) })} aria-label="temperature 创造性" className="mt-2 w-full" />
              <span className="text-[10px] text-[#a99e84]">抽牌映射建议 0.7～0.9，严格按格式改稿可调低到 0.4～0.6</span>
            </label>
            <label className="text-xs text-[#c8a55d]">最大输出 tokens（max_tokens）
              <input type="number" min={256} max={128000} step={1024} value={draft.maxTokens} onChange={(e) => setDraft({ ...draft, maxTokens: Math.max(256, Number(e.target.value) || 16000) })} className="mt-1 w-full rounded-lg border border-[#d1aa5e]/30 bg-[#0b1816] px-3 py-2 text-sm text-[#f1e7d1]" />
            </label>
          </div>

          {/(reasoner|deepseek-r1|\br1\b|\bo1\b|\bo3\b|qwq|thinking|reasoning)/i.test(draft.model) && draft.maxTokens < 4000 && (
            <p className="rounded-xl border border-[#e09245]/40 bg-[#3a2612]/30 px-3 py-2 text-[11px] leading-relaxed text-[#f5d2a1]">
              检测到你填的是推理模型：这类模型会先消耗 token 进行思考。当前 max_tokens 低于 4000，容易出现「只输出思考、正文为空」的情况，建议调到 4000～8000。
            </p>
          )}

          {testResult && (
            <div className={`flex items-start gap-2 rounded-xl border p-3 text-xs leading-relaxed ${testResult.ok ? 'border-[#8fd3c8]/40 bg-[#17332f] text-[#bfece2]' : 'border-[#d96d5f]/50 bg-[#3a1b17]/50 text-[#ffb4a8]'}`}>
              {testResult.ok ? <CheckCircle2 size={16} className="mt-0.5 shrink-0" /> : <AlertTriangle size={16} className="mt-0.5 shrink-0" />}
              <span className="whitespace-pre-wrap break-words">{testResult.text}</span>
            </div>
          )}

          <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-[#8fd3c8]/25 bg-[#0d211e] p-3 text-xs text-[#c6f0e7]">
            <input
              type="checkbox"
              aria-label="开启流式边出字边看"
              checked={draft.streamEnabled !== false}
              onChange={(e) => setDraft({ ...draft, streamEnabled: e.target.checked })}
              className="mt-0.5 accent-[#8fd3c8]"
            />
            <span>
              <strong className="block text-[#d8f3ee]">流式输出（边生成边显示文字）</strong>
              开启后模型边写边出字（SSE / NDJSON），长章节不用干等整段返回；若服务商不支持流式会自动回落整段返回，推理模型的思考过程单独展示不混入正文。
            </span>
          </label>

          <div className={`rounded-xl border p-3 text-xs space-y-2.5 ${draft.autoContinue ? 'border-[#d4af61]/45 bg-[#231c0e]' : 'border-[#d1aa5e]/25 bg-[#0d1b19]'}`}>
            <label className="flex cursor-pointer items-start gap-2.5 text-[#efe4cd]">
              <input
                type="checkbox"
                aria-label="开启自动连续续写"
                checked={draft.autoContinue === true}
                onChange={(e) => setDraft({ ...draft, autoContinue: e.target.checked })}
                className="mt-0.5 accent-[#d4af61]"
              />
              <span>
                <strong className="block text-[#f5d88b]">自动连续续写（默认关闭）</strong>
                <span className="text-[#bfb399]">开启后，首次生成若被单次输出上限（max_tokens）截断，会自动从断点接着往下写，直到自然写完或用完下方轮数保护。长正文更省心，但会连续消耗多轮 token，随时可点「停止」中断。手动点「继续写」始终只写一轮。</span>
              </span>
            </label>
            {draft.autoContinue && (
              <label className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-black/25 px-3 py-2 text-[11px] text-[#f0d38d]">
                <span>每次最多自动续写轮数（防跑费保护）</span>
                <input
                  type="number"
                  aria-label="每次最多自动续写轮数"
                  min={1}
                  max={10}
                  value={draft.autoContinueRounds ?? 3}
                  onChange={(e) => setDraft({ ...draft, autoContinueRounds: Math.min(10, Math.max(1, Number(e.target.value) || 1)) })}
                  className="w-20 rounded border border-[#d4af61]/40 bg-[#0b1816] px-2 py-1 text-center text-xs text-[#f1e7d1]"
                />
              </label>
            )}
          </div>

          {draft.format === 'anthropic' || draft.baseUrl.includes('anthropic') ? (
            <p className="text-[11px] leading-relaxed text-[#a99e84]">已自动附带 Anthropic 官方浏览器直连头（anthropic-dangerous-direct-browser-access）。模型名请确保与控制台可用 ID 一致。</p>
          ) : null}
          <p className="text-[11px] leading-relaxed text-[#a99e84]">跨域提示：浏览器直连要求服务商允许 CORS。若遇到跨域拦截报错，可在本机跑一个转发代理或改用本地 Ollama（配置 OLLAMA_ORIGINS）。</p>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[#d1aa5e]/20 px-5 py-4">
          <button
            type="button"
            onClick={handleTest}
            disabled={testing}
            className="mr-auto inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg border border-[#d4af61]/50 bg-[#d4af61]/10 px-4 py-2 text-xs font-semibold text-[#f2d892] transition hover:bg-[#d4af61]/20 disabled:opacity-50"
          >
            <PlugZap size={14} /> {testing ? '正在测试连接…' : '测试连接'}
          </button>
          <button type="button" onClick={closeSettings} className="min-h-11 cursor-pointer rounded-lg border border-white/15 px-4 py-2 text-xs text-[#bfb399] hover:text-white">取消</button>
          <button type="button" onClick={handleSaveAndClose} className="min-h-11 cursor-pointer rounded-lg bg-[#d4af61] px-5 py-2 text-xs font-bold text-[#102220] hover:bg-[#e5c275]">保存并关闭</button>
        </div>
      </div>
    </div>
  );
};

