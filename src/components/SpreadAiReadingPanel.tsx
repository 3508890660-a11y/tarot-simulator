import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Sparkles, Square, Copy, Download, Settings2, Check, ChevronDown, ChevronUp, Maximize2, ChevronsRight, Bot, MessageCircleQuestion, Save, PencilLine, RefreshCw, AlertTriangle } from 'lucide-react';
import type { DrawnCard, SpreadDef, TopicId } from '@/types/tarot';
import type { CreativeProject } from '@/types/creative';
import { callChatCompletion, callChatWithAutoContinue, isLengthFinishReason, resolveEndpointUrl } from '@/lib/llmClient';
import { buildContinuationPrompt, clampAutoContinueRounds, mergeContinuationText } from '@/lib/continuation';
import { buildSpreadAiPrompt, buildSpreadFollowUpTurn, appendFollowUpMarkdown, SPREAD_AI_SYSTEM_PROMPT, SPREAD_AI_CREATION_SYSTEM_PROMPT, getSpreadAiStyles, SPREAD_AI_LENGTHS, type SpreadAiStyle, type SpreadAiLength, type SpreadAiMode } from '@/lib/aiSpreadReading';
import { formatReadingMarkdown } from '@/lib/interpret';
import { downloadTextFile } from '@/lib/exportSpread';
import { useLocalStorage } from '@/hooks/useLocalStorage';
import { useApiSettings } from './ApiSettingsContext';
import { MarkdownLite } from './MarkdownLite';
import { TextExpandModal } from './TextExpandModal';

interface Props {
  spread: SpreadDef;
  cards: DrawnCard[];
  topic: TopicId;
  question: string;
  optionA?: string;
  optionB?: string;
  optionC?: string;
  value: string;
  onChange: (text: string) => void;
  onSaveToRecord: (aiReadingText: string) => void;
  showNotice: (msg: string) => void;
  mode?: SpreadAiMode;
  project?: CreativeProject | null;
  onAppendNote?: (text: string) => void;
}

const cardsSignature = (cards: DrawnCard[]) =>
  cards.filter((c) => c.revealed).map((c) => `${c.positionId}:${c.cardId}:${c.reversed ? 'r' : 'u'}`).sort().join(',');

export const SpreadAiReadingPanel: React.FC<Props> = ({
  spread, cards, topic, question, optionA, optionB, optionC, value, onChange, onSaveToRecord, showNotice,
  mode = 'fortune', project = null, onAppendNote,
}) => {
  const isCreation = mode === 'creation';
  const stylesList = getSpreadAiStyles(mode);
  const sysPrompt = isCreation ? SPREAD_AI_CREATION_SYSTEM_PROMPT : SPREAD_AI_SYSTEM_PROMPT;
  const { settings, apiKey, openSettings, updateSettings } = useApiSettings();
  const [style, setStyle] = useLocalStorage<SpreadAiStyle>(isCreation ? 'astral-ai-creation-spread-style' : 'astral-ai-spread-style', isCreation ? 'origin' : 'full');
  const [length, setLength] = useLocalStorage<SpreadAiLength>('astral-ai-spread-length', 'standard');
  const [extraContext, setExtraContext] = useState('');
  const [followQ, setFollowQ] = useState('');
  const [followStreaming, setFollowStreaming] = useState('');
  const [modeRunning, setModeRunning] = useState<null | 'main' | 'followup' | 'continue'>(null);
  const [elapsed, setElapsed] = useState(0);
  const [incomplete, setIncomplete] = useState(false);
  const [autoRound, setAutoRound] = useState<{ round: number; max: number } | null>(null);
  const [reasoning, setReasoning] = useState('');
  const [showReasoning, setShowReasoning] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [showPrompt, setShowPrompt] = useState(false);
  const [expandOpen, setExpandOpen] = useState(false);
  const [editMode, setEditMode] = useState(false);
  const [resultSig, setResultSig] = useState('');
  const [lastSavedAt, setLastSavedAt] = useState('');
  const [copied, setCopied] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const timerRef = useRef<number | null>(null);
  const mainPromptRef = useRef('');
  const valueRef = useRef(value);
  valueRef.current = value;

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      if (timerRef.current) window.clearInterval(timerRef.current);
    };
  }, []);

  const hasAnyRevealed = cards.some((c) => c.revealed);
  const allRevealed = spread.positions.every((p) => cards.some((c) => c.positionId === p.id && c.revealed));
  const isLocalEndpoint = /localhost|127\.0\.0\.1/.test(settings.baseUrl);
  const curSig = cardsSignature(cards);
  const stale = Boolean(value.trim() && resultSig && resultSig !== curSig);

  const currentPrompt = useMemo(
    () => (hasAnyRevealed ? buildSpreadAiPrompt({ spread, cards, topic, question, optionA, optionB, optionC, style, length, extraContext, mode, project }) : ''),
    [spread, cards, topic, question, optionA, optionB, optionC, style, length, extraContext, hasAnyRevealed, mode, project],
  );

  const notify = (msg: string) => {
    setNotice(msg);
    showNotice(msg);
  };

  const startTimers = () => {
    setElapsed(0);
    const t0 = Date.now();
    timerRef.current = window.setInterval(() => setElapsed(Math.floor((Date.now() - t0) / 1000)), 500);
  };
  const stopTimers = () => {
    if (timerRef.current) window.clearInterval(timerRef.current);
    timerRef.current = null;
  };

  const runMain = async (isContinue = false) => {
    if (modeRunning) return;
    if (!hasAnyRevealed) { setError('请先翻开至少一张牌，再进行 AI 解析。'); return; }
    setError('');
    setNotice('');
    if (!apiKey.trim() && !isLocalEndpoint) {
      openSettings();
      setError('还没有配置 API Key，已为你打开 API 设置；填写保存后再点「AI 解析牌阵」。也可以点「复制提示词」贴到你自己的网页版 AI 里解读。');
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setModeRunning(isContinue ? 'continue' : 'main');
    setAutoRound(null);
    setReasoning('');
    startTimers();

    const baseText = isContinue ? valueRef.current : '';
    const promptToSend = isContinue ? buildContinuationPrompt(baseText) : currentPrompt;
    if (!isContinue) {
      mainPromptRef.current = currentPrompt;
      onChange('');
      valueRef.current = '';
    }
    const maxAuto = settings.autoContinue === true ? clampAutoContinueRounds(settings.autoContinueRounds) : 0;
    let latestText = baseText;
    const applyText = (t: string) => { latestText = t; valueRef.current = t; onChange(t); };

    try {
      if (isContinue) {
        let finishReason = '';
        const contText = await callChatCompletion({
          settings,
          apiKey,
          prompt: promptToSend,
          systemPrompt: sysPrompt,
          history: [{ role: 'assistant', content: baseText }],
          signal: controller.signal,
          onToken: (acc) => applyText(mergeContinuationText(baseText, acc)),
          onReasoning: (r) => setReasoning(r),
          onFinishReason: (r) => { finishReason = r; },
        });
        applyText(mergeContinuationText(baseText, contText));
        const cut = isLengthFinishReason(finishReason);
        setIncomplete(cut);
        onSaveToRecord(mergeContinuationText(baseText, contText));
        setLastSavedAt(new Date().toLocaleTimeString('zh-CN'));
        notify(cut ? '续写后又碰到单次输出上限，可继续点「继续写」。' : '已无缝续写完成，并同步更新到占卜记录。');
      } else {
        const res = await callChatWithAutoContinue({
          settings,
          apiKey,
          prompt: promptToSend,
          systemPrompt: sysPrompt,
          signal: controller.signal,
          autoContinue: settings.autoContinue === true,
          maxAutoRounds: maxAuto,
          onRoundStart: (r, max) => setAutoRound({ round: r, max }),
          onToken: (acc) => applyText(acc),
          onReasoning: (r) => setReasoning(r),
          onRoundComplete: (merged) => applyText(merged),
        });
        applyText(res.text);
        const cut = isLengthFinishReason(res.finishReason);
        setIncomplete(cut);
        setResultSig(curSig);
        onSaveToRecord(res.text);
        setLastSavedAt(new Date().toLocaleTimeString('zh-CN'));
        notify(cut
          ? '已写到单次输出上限被截断（解析已自动存入记录），可点「继续写」接着解读。'
          : res.autoRounds > 0
            ? `已自动续写 ${res.autoRounds} 轮并自然写完，解析已自动附入「占卜记录」。`
            : 'AI 解析已完成，并自动附入「占卜记录」（历史页与导出文档均可查看）。');
      }
    } catch (e) {
      const partial = (e as Error & { partialText?: string }).partialText;
      const kept = partial && partial.trim() ? (isContinue ? mergeContinuationText(baseText, partial) : partial) : latestText;
      if (kept && kept.trim()) {
        applyText(kept);
        setResultSig(curSig);
        setIncomplete(true);
        onSaveToRecord(kept);
        setLastSavedAt(new Date().toLocaleTimeString('zh-CN'));
        if (controller.signal.aborted) notify('已手动停止，保留已写出的解析内容（已存记录）；可点「继续写」接着写。');
        else setError(`生成中断（已保留已写出的内容）：${(e as Error).message}`);
      } else if (controller.signal.aborted) {
        setIncomplete(false);
        notify('已手动停止本次解析（尚未写出正文）。');
      } else {
        setError((e as Error).message);
      }
    } finally {
      setModeRunning(null);
      setAutoRound(null);
      stopTimers();
      abortRef.current = null;
    }
  };

  const runFollowUp = async () => {
    const q = followQ.trim();
    if (!q || modeRunning || !valueRef.current.trim()) return;
    setError('');
    setNotice('');
    if (!apiKey.trim() && !isLocalEndpoint) {
      openSettings();
      setError('请先填写 API Key 后再追问。');
      return;
    }
    const controller = new AbortController();
    abortRef.current = controller;
    setModeRunning('followup');
    setFollowStreaming('');
    setReasoning('');
    startTimers();

    const basePrompt = mainPromptRef.current || currentPrompt;
    const followTurn = buildSpreadFollowUpTurn({ basePrompt, currentReading: valueRef.current, followQuestion: q, mode });
    const promptToSend = followTurn.prompt;
    let latest = '';
    try {
      const res = await callChatWithAutoContinue({
        settings,
        apiKey,
        prompt: promptToSend,
        systemPrompt: sysPrompt,
        history: followTurn.history,
        signal: controller.signal,
        autoContinue: settings.autoContinue === true,
        maxAutoRounds: settings.autoContinue === true ? clampAutoContinueRounds(settings.autoContinueRounds) : 0,
        onRoundStart: (r, max) => setAutoRound({ round: r, max }),
        onToken: (acc) => { latest = acc; setFollowStreaming(acc); },
        onReasoning: (r) => setReasoning(r),
        onRoundComplete: (merged) => { latest = merged; setFollowStreaming(merged); },
      });
      latest = res.text || latest;
      if (!latest.trim()) latest = followStreaming;
      if (latest.trim()) {
        const combined = appendFollowUpMarkdown(valueRef.current, q, latest.trim());
        onChange(combined);
        valueRef.current = combined;
        onSaveToRecord(combined);
        setLastSavedAt(new Date().toLocaleTimeString('zh-CN'));
        setFollowQ('');
        notify('追问解答已追加到 AI 解析末尾，并同步更新到占卜记录。');
      }
      if (isLengthFinishReason(res.finishReason)) {
        notify('追问解答触及单次输出上限，可在下方把问题拆小一点再问一次。');
      }
    } catch (e) {
      const partial = (e as Error & { partialText?: string }).partialText || latest;
      if (partial && partial.trim()) {
        const combined = appendFollowUpMarkdown(valueRef.current, q, partial.trim());
        onChange(combined);
        valueRef.current = combined;
        onSaveToRecord(combined);
        setFollowQ('');
        notify('追问已停止，已保留写出的部分解答并追加到解析中。');
      } else if (!controller.signal.aborted) {
        setError(`追问失败：${(e as Error).message}`);
      } else {
        notify('已停止本次追问。');
      }
    } finally {
      setModeRunning(null);
      setFollowStreaming('');
      setAutoRound(null);
      stopTimers();
      abortRef.current = null;
    }
  };

  const handleCopyPrompt = async () => {
    if (!currentPrompt) return;
    try { await navigator.clipboard.writeText(`${sysPrompt}\n\n${currentPrompt}`); showNotice('AI 解析提示词（含角色准则 + 牌阵详情）已复制，可贴到任意网页 AI'); }
    catch { showNotice('复制失败，请展开下方「本次解析提示词」手动全选复制'); setShowPrompt(true); }
  };

  const handleCopyResult = async () => {
    if (!value.trim()) return;
    try { await navigator.clipboard.writeText(value); setCopied(true); setTimeout(() => setCopied(false), 2000); showNotice('AI 解析全文已复制'); }
    catch { showNotice('复制失败，可使用「放大」窗口内的复制按钮'); }
  };

  const handleExport = () => {
    const md = formatReadingMarkdown({ spread, cards, topic, question, optionA, optionB, optionC, aiReading: value });
    downloadTextFile(md, `星谕塔罗-AI解析-${spread.name}-${new Date().toISOString().slice(0, 10)}.md`);
    showNotice('已导出含 AI 解析与单牌明细的 Markdown 文件');
  };

  if (!hasAnyRevealed) return null;

  return (
    <section id="spread-ai-reading-panel" data-spread-ai-panel="true" className="space-y-3 rounded-xl border border-[#8fd3c8]/35 bg-[#0c201d] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 text-sm font-bold tracking-wider text-[#8fd3c8]">
          <Bot size={16} /> {isCreation ? 'AI 解析牌阵 · 创作原型' : 'AI 解析牌阵'}
        </h3>
        <span className="text-[10px] text-[#9cc9c0]">{isCreation ? '原型动作 · A/B 深化 · 铁律约束 · 自由追问' : '大模型按你的问题与牌位关系深读'}</span>
      </div>

      {/* 风格选择 */}
      <div>
        <div className="mb-1.5 text-[11px] font-semibold text-[#e8c77e]">{isCreation ? '解析视角' : '解析风格'}</div>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label={isCreation ? "AI 创作解析风格" : "AI 解析风格"}>
          {stylesList.map((s) => (
            <button
              key={s.id}
              type="button"
              aria-pressed={style === s.id}
              aria-label={isCreation ? `解析视角-${s.label}` : `解析风格-${s.label}`}
              title={s.hint}
              onClick={() => setStyle(s.id)}
              className={`cursor-pointer rounded-md border px-2 py-1 text-[11px] transition ${style === s.id ? 'border-[#8fd3c8] bg-[#8fd3c8]/20 font-semibold text-[#d2f5ee]' : 'border-white/10 text-[#bfb399] hover:border-[#8fd3c8]/40'}`}
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>

      {/* 篇幅 + 模型行 */}
      <div className="flex flex-wrap items-center gap-2 text-[11px]">
        <label className="flex items-center gap-1.5 text-[#d8ccb2]">
          篇幅
          <select
            aria-label="解析篇幅"
            value={length}
            onChange={(e) => setLength(e.target.value as SpreadAiLength)}
            className="rounded-md border border-[#d1aa5e]/30 bg-[#0a1715] px-2 py-1 text-xs text-[#f2d892] outline-none focus:border-[#d4af61]"
          >
            {SPREAD_AI_LENGTHS.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
          </select>
        </label>
        <span className="ml-auto flex items-center gap-1.5 text-[#9cc9c0]">
          <span className="max-w-[120px] truncate" title={settings.model}>{settings.model || '未设模型'}</span>
          <button type="button" onClick={openSettings} aria-label="AI 解析打开 API 设置" title="打开 API 设置" className="cursor-pointer rounded p-1 text-[#e8c77e] hover:bg-white/10">
            <Settings2 size={12} />
          </button>
        </span>
      </div>

      <label className="block">
        <span className="mb-1 block text-[11px] font-semibold text-[#e8c77e]">{isCreation ? '创作聚焦 / 补充要求（选填，铁律与边界线自动带入）' : '补充背景 / 特别关注点（选填）'}</span>
        <textarea
          aria-label="AI 解析补充背景"
          value={extraContext}
          onChange={(e) => setExtraContext(e.target.value)}
          rows={2}
          placeholder={isCreation ? '例：重点看女主这一卷为什么一直不行动；或给「转」位找一个不狗血的转折动作……' : '例：和对方异地三个月，最近在冷战；或刚离职一个月，纠结要不要换城市……'}
          className="w-full resize-y rounded-lg border border-white/10 bg-[#091714] px-2.5 py-1.5 text-xs leading-relaxed text-[#efe6d2] outline-none placeholder:text-[#6f7d77] focus:border-[#8fd3c8]/50"
        />
      </label>

      <div className="flex flex-wrap gap-2">
        {modeRunning === 'main' ? (
          <button
            type="button"
            data-action="ai-spread-stop"
            onClick={() => abortRef.current?.abort()}
            className="inline-flex min-h-10 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-[#b84a39] px-3 py-2 text-xs font-bold text-white"
          >
            <Square size={12} /> 停止解析（已等待 {elapsed}s）
          </button>
        ) : (
          <button
            type="button"
            data-action="ai-spread-run"
            onClick={() => void runMain(false)}
            disabled={Boolean(modeRunning)}
            className="inline-flex min-h-10 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-[#8fd3c8] px-3 py-2 text-xs font-bold text-[#0b2420] transition hover:bg-[#a6e5dc] disabled:opacity-50"
          >
            <Sparkles size={13} /> {value.trim() ? '重新解析牌阵' : 'AI 解析牌阵'}
          </button>
        )}
        <button
          type="button"
          data-action="ai-spread-copy-prompt"
          onClick={() => void handleCopyPrompt()}
          title="复制角色准则与完整牌阵提示词，可贴到网页版 AI 使用"
          className="inline-flex min-h-10 cursor-pointer items-center justify-center gap-1 rounded-lg border border-[#8fd3c8]/35 px-2.5 py-2 text-xs text-[#bfece2] hover:bg-[#8fd3c8]/10"
        >
          <Copy size={12} /> 复制提示词
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[10px] text-[#9cc9c0]">
        <button type="button" onClick={() => setShowPrompt((v) => !v)} aria-expanded={showPrompt} className="inline-flex cursor-pointer items-center gap-0.5 text-[#e8c77e] hover:underline">
          本次提示词 {showPrompt ? <ChevronUp size={11} /> : <ChevronDown size={11} />}
        </button>
        <span>·</span>
        <label className="flex cursor-pointer items-center gap-1" title="开启后触到单次输出上限自动接着写（默认关闭）">
          <input type="checkbox" checked={settings.autoContinue === true} onChange={(e) => updateSettings({ autoContinue: e.target.checked })} className="accent-[#8fd3c8]" />
          自动续写
        </label>
        <span className="ml-auto truncate">接口：{resolveEndpointUrl(settings).replace(/^https?:\/\//, '').slice(0, 38)}</span>
      </div>

      {showPrompt && (
        <pre className="max-h-48 overflow-y-auto whitespace-pre-wrap break-words rounded-lg border border-white/10 bg-black/30 p-2.5 text-[11px] leading-relaxed text-[#c8bfae]">{currentPrompt}</pre>
      )}

      {!allRevealed && (
        <p className="text-[11px] text-[#e8c77e]/90">提示：还有牌位未翻开，当前解析只基于已翻开的牌；全部翻开后重新解析会得到完整牌阵结论。</p>
      )}
      {stale && (
        <p className="flex items-center gap-1 rounded-md border border-[#e6b84c]/35 bg-[#2b210d] px-2 py-1 text-[11px] text-[#f5d88b]">
          <AlertTriangle size={12} /> 桌面牌面在解析后有过变动（重抽/翻开新牌），如需一致请点「重新解析牌阵」。
        </p>
      )}
      {error && (
        <div role="alert" className="rounded-lg border border-[#ff9c8a]/40 bg-[#3b1713] px-3 py-2 text-xs leading-relaxed text-[#ffc2b8]">{error}</div>
      )}
      {notice && !error && (
        <div role="status" data-ai-spread-status="true" className="rounded-lg border border-[#8fd3c8]/30 bg-[#12352d] px-3 py-2 text-[11px] leading-relaxed text-[#bfece2]">{notice}</div>
      )}

      {modeRunning === 'continue' && !value.trim() && (
        <p className="text-xs text-[#bfece2]">正在续写中（{elapsed}s）……</p>
      )}

      {(value.trim() || (modeRunning === 'main' && followStreaming === '')) && (
        <div className="space-y-2.5 rounded-lg border border-[#8fd3c8]/25 bg-[#091815] p-3">
          <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-white/5 pb-2">
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <span className="font-semibold text-[#8fd3c8]">{isCreation ? 'AI 创作原型解读' : 'AI 牌阵解读'}</span>
              {incomplete && !modeRunning && <span className="rounded bg-[#e6b84c]/20 px-1.5 py-0.5 text-[10px] font-semibold text-[#f5d88b]">未写完</span>}
              {lastSavedAt && <span className="text-[10px] text-[#8ab8ae]">已存记录 {lastSavedAt}</span>}
            </div>
            <div className="flex flex-wrap items-center gap-1">
              <button type="button" onClick={() => setExpandOpen(true)} aria-label="放大阅读AI牌阵解析" className="inline-flex cursor-pointer items-center gap-0.5 rounded border border-white/15 px-1.5 py-1 text-[10px] text-[#d8ccb2] hover:bg-white/10">
                <Maximize2 size={10} /> 放大
              </button>
              <button type="button" onClick={() => setEditMode((v) => !v)} aria-label="切换编辑AI牌阵解析" className={`inline-flex cursor-pointer items-center gap-0.5 rounded border px-1.5 py-1 text-[10px] ${editMode ? 'border-[#d4af61] text-[#f2d892]' : 'border-white/15 text-[#d8ccb2] hover:bg-white/10'}`}>
                <PencilLine size={10} /> {editMode ? '预览' : '编辑'}
              </button>
              <button type="button" onClick={() => void handleCopyResult()} className="inline-flex cursor-pointer items-center gap-0.5 rounded border border-white/15 px-1.5 py-1 text-[10px] text-[#d8ccb2] hover:bg-white/10">
                {copied ? <Check size={10} /> : <Copy size={10} />} {copied ? '已复制' : '复制'}
              </button>
              <button type="button" onClick={handleExport} aria-label="导出含AI解析的Markdown" className="inline-flex cursor-pointer items-center gap-0.5 rounded border border-[#d4af61]/40 px-1.5 py-1 text-[10px] text-[#f2d892] hover:bg-[#d4af61]/15">
                <Download size={10} /> 导出
              </button>
              <button
                type="button"
                data-action="ai-spread-save"
                onClick={() => { onSaveToRecord(value); setLastSavedAt(new Date().toLocaleTimeString('zh-CN')); notify('已保存当前 AI 解析到「占卜记录」。'); }}
                title="把（含你手动修改后的）解析文本写入本局占卜记录"
                className="inline-flex cursor-pointer items-center gap-0.5 rounded border border-[#8fd3c8]/40 px-1.5 py-1 text-[10px] text-[#bfece2] hover:bg-[#8fd3c8]/15"
              >
                <Save size={10} /> 存记录
              </button>
              {isCreation && onAppendNote && value.trim() && (
                <button
                  type="button"
                  data-action="ai-spread-to-notes"
                  onClick={() => onAppendNote(value)}
                  title="把当前解析追加到作品的「创作准备笔记」，不覆盖已拍板定稿骨架"
                  className="inline-flex cursor-pointer items-center gap-0.5 rounded border border-[#d4af61]/45 px-1.5 py-1 text-[10px] text-[#f2d892] hover:bg-[#d4af61]/15"
                >
                  暂存笔记
                </button>
              )}
            </div>
          </div>

          {autoRound && modeRunning === 'main' && (
            <p className="text-[10px] text-[#8fd3c8]">自动连续续写第 {autoRound.round}/{autoRound.max} 轮…</p>
          )}
          {reasoning && (
            <div className="rounded border border-white/10 bg-black/20 px-2 py-1 text-[10px] text-[#bfb399]">
              <button type="button" onClick={() => setShowReasoning((v) => !v)} className="cursor-pointer font-semibold text-[#a99e84] hover:text-[#f2d892]">
                模型思考过程（{showReasoning ? '收起' : '展开'}，不计入解析正文）
              </button>
              {showReasoning && <pre className="mt-1 max-h-32 overflow-y-auto whitespace-pre-wrap font-sans leading-relaxed text-[#a99e84]">{reasoning}</pre>}
            </div>
          )}

          {editMode ? (
            <textarea
              aria-label="编辑 AI 牌阵解析"
              value={value}
              onChange={(e) => onChange(e.target.value)}
              rows={14}
              className="w-full resize-y rounded border border-[#d1aa5e]/30 bg-[#0d1f1c] p-2 text-xs leading-relaxed text-[#efe6d2] outline-none focus:border-[#d4af61]"
            />
          ) : (
            <div className="text-xs [&_h3]:text-sm [&_p]:leading-relaxed" data-ai-spread-result="true">
              <MarkdownLite text={value} className="!space-y-2 !text-xs" />
              {modeRunning === 'main' && <span className="inline-block h-3 w-1.5 animate-pulse bg-[#8fd3c8]" />}
            </div>
          )}

          {incomplete && !modeRunning && (
            <button
              type="button"
              data-action="ai-spread-continue"
              onClick={() => void runMain(true)}
              className="inline-flex w-full cursor-pointer items-center justify-center gap-1 rounded-lg border border-[#e6b84c]/50 bg-[#e6b84c]/15 px-3 py-2 text-xs font-semibold text-[#f5d88b] hover:bg-[#e6b84c]/25"
            >
              <ChevronsRight size={13} /> 继续写（从断点无缝续接解析）
            </button>
          )}

          {/* 追问区 */}
          <div className="border-t border-white/10 pt-2.5">
            <div className="mb-1.5 flex items-center gap-1 text-[11px] font-semibold text-[#e8c77e]">
              <MessageCircleQuestion size={12} /> 针对这局牌继续追问 AI
            </div>
            {followStreaming && modeRunning === 'followup' && (
              <div className="mb-2 rounded-lg border border-[#8fd3c8]/25 bg-black/20 p-2.5">
                <MarkdownLite text={followStreaming} className="!space-y-1.5 !text-xs" />
                <span className="inline-block h-3 w-1.5 animate-pulse bg-[#8fd3c8]" />
              </div>
            )}
            {modeRunning === 'followup' && !followStreaming && (
              <p className="mb-2 text-[11px] text-[#bfece2]">AI 正在结合牌面思考追问（{elapsed}s）……</p>
            )}
            <div className="flex items-end gap-1.5">
              <textarea
                aria-label="牌阵追问输入框"
                value={followQ}
                onChange={(e) => setFollowQ(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void runFollowUp(); } }}
                rows={2}
                disabled={Boolean(modeRunning)}
                placeholder={isCreation ? '例：反派这位如果选 B 不黑化，还能怎么制造压迫感？/ 哪张牌适合当伏笔先压着不说？（Ctrl+Enter 发送）' : '例：那 A 选项具体卡在哪一步？/ 过去位这张逆位牌是说他以前受过伤吗？（Ctrl+Enter 发送）'}
                className="flex-1 resize-y rounded-lg border border-white/10 bg-[#0b1b18] px-2 py-1.5 text-xs leading-relaxed text-[#efe6d2] outline-none placeholder:text-[#6f7d77] focus:border-[#8fd3c8]/50"
              />
              {modeRunning === 'followup' ? (
                <button type="button" onClick={() => abortRef.current?.abort()} aria-label="停止本次牌阵追问" className="inline-flex min-h-9 cursor-pointer items-center gap-1 rounded-lg bg-[#b84a39] px-2.5 py-1.5 text-xs font-bold text-white">
                  <Square size={11} /> 停止
                </button>
              ) : (
                <button
                  type="button"
                  data-action="ai-spread-followup-send"
                  onClick={() => void runFollowUp()}
                  disabled={Boolean(modeRunning) || !followQ.trim()}
                  className="inline-flex min-h-9 cursor-pointer items-center gap-1 rounded-lg bg-[#d4af61] px-3 py-1.5 text-xs font-bold text-[#102220] disabled:opacity-40"
                >
                  <RefreshCw size={11} /> 追问
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {expandOpen && (
        <TextExpandModal
          title={`${spread.name} · AI 解析`}
          value={value}
          onChange={(t) => { onChange(t); valueRef.current = t; }}
          defaultMode="read"
          onClose={() => setExpandOpen(false)}
          extraFooter={
            <button
              type="button"
              onClick={() => { onSaveToRecord(valueRef.current); setLastSavedAt(new Date().toLocaleTimeString('zh-CN')); setExpandOpen(false); notify('已将编辑后的解析保存到「占卜记录」。'); }}
              className="cursor-pointer rounded-lg bg-[#8fd3c8] px-3 py-1.5 text-xs font-bold text-[#102220]"
            >
              保存修改到记录
            </button>
          }
        />
      )}
    </section>
  );
};
