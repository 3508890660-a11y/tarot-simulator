import React, { useEffect, useMemo, useRef, useState } from 'react';
import { X, Send, Square, Bot, User, Settings2, Maximize2, Copy, Sparkles, AlertTriangle, ChevronsRight, Globe, Loader2, Wrench, Undo2, ShieldCheck } from 'lucide-react';
import type { CreativeProject, AiChatMessage } from '@/types/creative';
import type { LiveTableSnapshot, ReadingRecord } from '@/types/tarot';
import { bookDisplayTitle, type BookShelfBundle } from '@/lib/bookshelf';
import { buildWorkspaceIndex, type ReadToolContext } from '@/lib/agentReadTools';
import { callChatCompletion, callChatWithAutoContinue, isLengthFinishReason } from '@/lib/llmClient';
import { buildContinuationPrompt, clampAutoContinueRounds, mergeContinuationText } from '@/lib/continuation';
import { makeId } from '@/lib/random';
import { useLocalStorage } from '@/hooks/useLocalStorage';
import { useApiSettings } from './ApiSettingsContext';
import { useChatSidebar } from './ChatSidebarContext';
import { MarkdownLite } from './MarkdownLite';
import { TextExpandModal } from './TextExpandModal';
import { WebSearchSettingsModal } from './WebSearchSettingsModal';
import { loadWebSearchSettings, prepareAutoBookContext, extractBookTitles } from '@/lib/webSearch';
import { AGENT_TOOLS_PROMPT, restoreToolUndoSnapshot, parseToolCalls, stripIncompleteToolText, executeProjectTools, buildToolFeedbackPrompt, type AgentWorkspaceCommand, type ToolRunLog, type ToolCallSpec } from '@/lib/agentTools';
import { SECTION_LABELS, diffSnapshotKeys, extractSnapshotPayload, type SnapshotSectionKey } from '@/lib/versions';
import { createChatThread, switchChatThread, renameChatThread, deleteChatThread, activeChatThreadInfo } from '@/lib/chatThreads';
import { PERMISSION_MODE_OPTIONS, isToolPermissionMode, initialPermissionModeFromLegacy, permissionModePrompt, partitionToolCalls, buildBlockedWriteLogs, buildUserRejectedLogs, buildDryRunPreview, type ToolPermissionMode, type DryRunPreview } from '@/lib/toolPermissions';
import { AGENT_WEB_SEARCH_PROMPT, isWebSearchToolCall, extractSearchQuery, runWebSearchQuery, selectWebSearchBatch, buildWebSearchDisabledLogs, buildWebSearchSkippedLog } from '@/lib/agentWebSearch';

type ApplyKey =
  | 'ironAppend' | 'ironReplace'
  | 'spoilerAppend' | 'spoilerReplace'
  | 'premiseReplace' | 'volumeReplace'
  | 'worldTabooAppend' | 'worldOverviewAppend'
  | 'personaReplace' | 'seedAppend';

const APPLY_OPTIONS: { key: ApplyKey; label: string; replace: boolean; fieldLabel: string }[] = [
  { key: 'ironAppend', label: '追加到「大纲铁律」（去重合并）', replace: false, fieldLabel: '大纲铁律' },
  { key: 'ironReplace', label: '替换「大纲铁律」（全部重写）', replace: true, fieldLabel: '大纲铁律' },
  { key: 'spoilerAppend', label: '追加到「边界线」', replace: false, fieldLabel: '边界线' },
  { key: 'spoilerReplace', label: '替换「边界线」', replace: true, fieldLabel: '边界线' },
  { key: 'premiseReplace', label: '写入「全书立项定稿骨架」', replace: true, fieldLabel: '全书立项定稿骨架' },
  { key: 'volumeReplace', label: '写入「本卷已拍板走法」', replace: true, fieldLabel: '本卷走法' },
  { key: 'worldTabooAppend', label: '追加到「世界铁律与禁忌」', replace: false, fieldLabel: '世界铁律与禁忌' },
  { key: 'worldOverviewAppend', label: '追加到「世界总纲」', replace: false, fieldLabel: '世界总纲' },
  { key: 'personaReplace', label: '替换「人设缺陷与口癖」', replace: true, fieldLabel: '人设缺陷' },
  { key: 'seedAppend', label: '追加到「开题点子种子」', replace: false, fieldLabel: '点子种子' },
];

/** 把 AI 输出提炼成干净的每行一条规则（去掉标题、解释性引导句与列表符号） */
function toRuleLines(text: string): string[] {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .filter((l) => !l.startsWith('#'))
    .map((l) => l.replace(/^[-*•]\s*/, '').replace(/^\d+[.、)]\s*/, '').replace(/\*\*/g, '').trim())
    .filter((l) => l.length >= 4)
    .filter((l) => !/^(以下是|下面是|建议如下|好的|根据你)/.test(l) || l.includes('：') && l.length > 25)
    .filter((l) => !(l.endsWith('：') || l.endsWith(':')) || l.length > 18);
  return lines.length ? lines : [text.trim()];
}

function mergeLines(existing: string, incoming: string[]): string {
  const oldLines = existing.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const set = new Set(oldLines.map((l) => l.toLowerCase()));
  const added: string[] = [];
  for (const line of incoming) {
    const k = line.toLowerCase();
    if (!set.has(k)) { set.add(k); added.push(line); }
  }
  return [...oldLines, ...added].join('\n');
}

function buildSystemPrompt(project: CreativeProject, includeContext: boolean, toolsEnabled = false, indexText = '', permissionMode: ToolPermissionMode = 'auto', aiWebSearchTool = false): string {
  const wsPrompt = aiWebSearchTool ? AGENT_WEB_SEARCH_PROMPT : '';
  const base = `你是一位资深长篇小说创作编辑与策划搭档，正在和用户进行「AI 直接对话」。
工作准则：
1. 语言直接、具体、可执行，不堆空泛套话，不吹捧用户；发现设定矛盾要直说并给出换法。
2. 用户拥有最终审美与拍板权，你可以给出 2 个方向的对比，但不要替用户强行决定主题。
3. 当用户要大纲铁律 / 边界线 / 世界铁律时，请尽量用清晰的编号列表每行一条输出短句规则，方便用户一键写入定稿面板；长方案可用 Markdown 标题与小节组织。
4. 纯对话给出的方案默认只是提案；写工具是否直接生效取决于当前「AI 工具权限模式」（仅读取 / 写前问我 / 完全自主），未被系统确认执行成功的写入不要在回复里声称已经改过设定。${
    project.creativeStage === 'premise'
      ? '5. 当前作品处于开题前期准备阶段：用户会做多轮探索与准备，鼓励多给候选方向、对比优劣并列出待验证问题；除非用户明确要求，不要把主角/反派/分卷一次全锁死，也不要催促用户立刻进入分卷。'
      : ''
  }`;
  if (!includeContext) return base + (toolsEnabled ? AGENT_TOOLS_PROMPT + permissionModePrompt(permissionMode) + wsPrompt : '');
  if (toolsEnabled) {
    return `${base}\n\n${indexText || '（目录索引生成中，可用 get_workspace_index 工具获取）'}${AGENT_TOOLS_PROMPT}${permissionModePrompt(permissionMode)}${wsPrompt}`;
  }

  const parts: string[] = [];
  parts.push(`【当前作品】《${project.bookTitle || '未命名作品'}》`);
  if (project.premiseSummary.trim()) parts.push(`【已拍板全书立项骨架】\n${project.premiseSummary.trim().slice(0, 1400)}`);
  if (project.volumeOutline.trim()) parts.push(`【本卷已拍板走法】\n${project.volumeOutline.trim().slice(0, 900)}`);
  if (project.ironRules.trim()) parts.push(`【已锁定大纲铁律（不可违反）】\n${project.ironRules.trim().slice(0, 900)}`);
  if (project.spoilerLines.trim()) parts.push(`【边界线】${project.spoilerLines.trim().slice(0, 500)}`);
  if (project.povCharacter.trim() || project.personaFlaw.trim()) parts.push(`【视角与人设缺陷】${project.povCharacter}：${project.personaFlaw}`.slice(0, 500));
  if ((project.premiseNotes || '').trim()) parts.push(`【作者开题前期准备笔记（尚未锁定的素材积累）】\n${project.premiseNotes.trim().slice(0, 900)}`);
  if ((project.referenceNotes || '').trim()) parts.push(`【参考作品资料笔记（仅用于理解对标气质/结构，不照抄）】\n${project.referenceNotes.trim().slice(0, 1200)}`);
  if (project.worldOverview.trim() || project.worldTaboos.trim()) {
    parts.push(`【世界观总纲】${project.worldOverview.trim().slice(0, 400)}`);
    if (project.worldTaboos.trim()) parts.push(`【世界铁律禁忌】${project.worldTaboos.trim().slice(0, 600)}`);
  }
  const wModeLine = project.worldMode === 'realistic'
    ? '当前世界观模式为「现实/类现实」（七维 id 映射：origin=核心动力与稀缺资源，power=组织与权力结构，geography=空间与场景地图，daily=日常节律与群体文化，crack=现实矛盾与压力源，faith=价值观与心理禁忌，coreWorld=核心张力）'
    : '当前世界观模式为「架空幻想」（七维 id：origin=力量本源，power=权力制度，geography=地理资源，daily=日常民俗，crack=冲突裂缝，faith=信仰代价，coreWorld=核心张力）';
  parts.push(`【世界观维度映射】${wModeLine}`);
  return `${base}\n\n以下是该作品目前已锁定的上下文（你的建议不得与之硬冲突，若用户明确要求改铁律，请提醒这会改动锁定骨架）：\n\n${parts.join('\n\n')}${toolsEnabled ? AGENT_TOOLS_PROMPT + permissionModePrompt(permissionMode) + wsPrompt : ''}`;
}

interface Props {
  project: CreativeProject;
  onUpdateProject: (updater: (prev: CreativeProject) => CreativeProject) => void;
  onWorkspaceCommand?: (cmd: AgentWorkspaceCommand) => void;
  bookShelf?: BookShelfBundle;
  records?: ReadingRecord[];
  getLiveTable?: () => LiveTableSnapshot | null;
  /** AI 或快捷写入即将修改内容区块前触发：把修改前的项目状态存为持久版本快照 */
  onAutoSnapshot?: (beforeProject: CreativeProject, label: string) => void;
}

function buildSnapshotLabelForChange(before: CreativeProject, after: CreativeProject, prefix: string): string | null {
  const keys = diffSnapshotKeys(extractSnapshotPayload(before), extractSnapshotPayload(after));
  if (keys.length === 0) return null;
  const names = keys.slice(0, 3).map((k) => SECTION_LABELS[k as SnapshotSectionKey] || k);
  const suffix = keys.length > 3 ? ` 等 ${keys.length} 处` : '';
  return `${prefix}：${names.join('、')}${suffix}`;
}

/** 存入聊天记录与界面的工具卡片只保留预览摘要，完整读取原文只在当轮工具循环发给模型，避免占用后续上下文与 localStorage */
function compactToolRuns(runs: ToolRunLog[]): ToolRunLog[] {
  return runs.map((r) => ({
    ...r,
    result: r.result.length > 480 ? `${r.result.slice(0, 480)}\n…（预览已折叠；完整内容已提供给模型用于本轮分析）` : r.result,
  }));
}

export const ChatSidebar: React.FC<Props> = ({ project, onUpdateProject, onWorkspaceCommand, bookShelf, records = [], getLiveTable, onAutoSnapshot }) => {
  const { open, closeChat, preset } = useChatSidebar();
  const { settings, apiKey, openSettings, updateSettings } = useApiSettings();
  const [streamingText, setStreamingText] = useState('');
  const [streamingReason, setStreamingReason] = useState('');
  const [includeContext, setIncludeContext] = useLocalStorage<boolean>('astral-chat-include-context', true);
  const [input, setInput] = useState('');
  const [running, setRunning] = useState(false);
  const [continuingId, setContinuingId] = useState<string | null>(null);
  const [autoRound, setAutoRound] = useState<{ round: number; max: number } | null>(null);
  const [wsSettingsOpen, setWsSettingsOpen] = useState(false);
  const [searchingTitles, setSearchingTitles] = useState<string[]>([]);
  const [permissionMode, setPermissionMode] = useLocalStorage<ToolPermissionMode>(
    'astral-chat-permission-mode',
    initialPermissionModeFromLegacy(typeof localStorage !== 'undefined' ? localStorage.getItem('astral-chat-tools-enabled') : null),
  );
  const permissionModeRef = useRef<ToolPermissionMode>(permissionMode);
  useEffect(() => { permissionModeRef.current = permissionMode; }, [permissionMode]);
  const [aiWebSearchTool, setAiWebSearchTool] = useLocalStorage<boolean>('astral-chat-ai-websearch-tool', false);
  const aiWebSearchToolRef = useRef(aiWebSearchTool);
  useEffect(() => { aiWebSearchToolRef.current = aiWebSearchTool; }, [aiWebSearchTool]);
  // 三档权限下都启用只读工具与索引目录；写工具在各档位循环内按规则拦截或请求确认
  const toolsEnabled = true;
  const [pendingToolConfirm, setPendingToolConfirm] = useState<DryRunPreview | null>(null);
  const pendingConfirmResolveRef = useRef<((ok: boolean) => void) | null>(null);
  const [liveToolRuns, setLiveToolRuns] = useState<ToolRunLog[]>([]);
  const [toolStatusText, setToolStatusText] = useState('');
  const [undoSnapshot, setUndoSnapshot] = useState<CreativeProject | null>(null);
  const projectRef = useRef(project);
  projectRef.current = project;
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [confirmApply, setConfirmApply] = useState<{ msgId: string; key: ApplyKey } | null>(null);
  const [expandMsg, setExpandMsg] = useState<AiChatMessage | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const timerRef = useRef<number | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const handledPresetRef = useRef<number>(0);
  const sendRef = useRef<(text: string, retry?: boolean) => Promise<void>>(async () => {});

  const messages = project.aiChat || [];
  const pageScopeKey = `${bookShelf?.activeBookId || 'cur'}:${activeChatThreadInfo(project).id}`;
  const [msgPageState, setMsgPageState] = useState<{ scope: string; count: number }>({ scope: pageScopeKey, count: 40 });
  const visibleMsgCount = msgPageState.scope === pageScopeKey ? msgPageState.count : 40;
  const visibleMessages = useMemo(() => messages.slice(Math.max(0, messages.length - visibleMsgCount)), [messages, visibleMsgCount]);
  const hiddenMsgCount = Math.max(0, messages.length - visibleMessages.length);
  const isLocalEndpoint = /localhost|127\.0\.0.1/.test(settings.baseUrl);

  const makeReadCtx = (proj: CreativeProject): ReadToolContext => {
    let shelfBooks: ReadToolContext['shelfBooks'] = [];
    if (bookShelf) {
      try {
        const state = bookShelf.exportShelfData();
        shelfBooks = state.books.map((b) => ({
          id: b.id,
          title: bookDisplayTitle(b),
          project: b.id === bookShelf.activeBookId ? proj : b.project,
          updatedAt: b.updatedAt,
          active: b.id === bookShelf.activeBookId,
        }));
      } catch {
        shelfBooks = [];
      }
    }
    if (!shelfBooks.length) shelfBooks = [{ id: 'current', title: proj.bookTitle || '未命名作品', project: proj, active: true }];
    return { shelfBooks, records, table: getLiveTable ? getLiveTable() : null };
  };

  const notify = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice((prev) => (prev === msg ? '' : prev)), 3200);
  };

  useEffect(() => {
    if (listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight;
  }, [messages.length, open, running, project.activeChatThreadId]);

  useEffect(() => {
    return () => { abortRef.current?.abort(); pendingConfirmResolveRef.current?.(false); pendingConfirmResolveRef.current = null; if (timerRef.current) window.clearInterval(timerRef.current); };
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('[aria-label="大窗阅读与编辑"], [aria-labelledby="api-modal-title"]')) closeChat();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, closeChat]);

  useEffect(() => {
    if (!preset || preset.nonce === handledPresetRef.current) return;
    handledPresetRef.current = preset.nonce;
    if (preset.autoSend && !running) {
      void sendRef.current(preset.text);
    } else {
      setInput(preset.text);
      setTimeout(() => inputRef.current?.focus(), 80);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preset]);

  const [threadRenaming, setThreadRenaming] = useState(false);
  const [threadRenameInput, setThreadRenameInput] = useState('');
  const [threadConfirmDel, setThreadConfirmDel] = useState(false);
  const activeThread = activeChatThreadInfo(project);
  const threadList = project.chatThreads || [];
  const threadBusyTitle = running ? 'AI 正在回复中，点「停止」后可切换/新建线程，避免回复串到新线程' : undefined;

  const handleSwitchThread = (threadId: string) => {
    if (running || threadId === activeThread.id) return;
    setThreadRenaming(false);
    setThreadConfirmDel(false);
    onUpdateProject((prev) => switchChatThread(prev, threadId));
  };
  const handleCreateThread = () => {
    if (running) { notify('AI 正在回复中，请先点「停止」再新建线程'); return; }
    setThreadRenaming(false);
    setThreadConfirmDel(false);
    onUpdateProject((prev) => createChatThread(prev));
    notify('已新建并切换到一个空白对话线程，旧对话仍保留在上方线程列表中');
  };
  const handleCommitRenameThread = () => {
    const v = threadRenameInput.trim();
    if (v) onUpdateProject((prev) => renameChatThread(prev, activeThread.id, v));
    setThreadRenaming(false);
  };
  const handleDeleteThread = () => {
    if (running || threadList.length <= 1) return;
    if (!threadConfirmDel) { setThreadConfirmDel(true); return; }
    setThreadConfirmDel(false);
    setThreadRenaming(false);
    onUpdateProject((prev) => deleteChatThread(prev, activeThread.id));
    notify('已删除当前聊天线程（不影响本书正文与设定）');
  };

  const answerToolConfirm = (ok: boolean) => {
    const resolve = pendingConfirmResolveRef.current;
    pendingConfirmResolveRef.current = null;
    setPendingToolConfirm(null);
    if (resolve) resolve(ok);
  };

  const doRequest = async (promptText: string, historySource: AiChatMessage[], appendUser: boolean) => {
    if (running) return;
    setError('');
    if (!apiKey.trim() && !isLocalEndpoint) {
      setError('还没有配置 API Key。请先点右上角「API 设置」填写接口地址与密钥。');
      return;
    }
    if (!promptText.trim()) return;

    if (appendUser) {
      const uMsg: AiChatMessage = { id: makeId(), role: 'user', content: promptText.trim(), createdAt: new Date().toISOString() };
      onUpdateProject((prev) => ({ ...prev, aiChat: [...(prev.aiChat || []), uMsg] }));
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setStreamingText('');
    setStreamingReason('');
    setContinuingId(null);
    setAutoRound(null);
    setLiveToolRuns([]);
    setToolStatusText('');
    setRunning(true);
    setElapsed(0);
    const t0 = Date.now();
    timerRef.current = window.setInterval(() => setElapsed(Math.floor((Date.now() - t0) / 1000)), 500);
    const maxAuto = settings.autoContinue === true ? clampAutoContinueRounds(settings.autoContinueRounds) : 0;

    const turnMsgId = makeId();
    let turnNarrative = '';
    const turnLogs: ToolRunLog[] = [];
    let turnUndoSaved = false;

    const upsertTurnMessage = (extra?: Partial<AiChatMessage>) => {
      const msg: AiChatMessage = {
        id: turnMsgId, role: 'assistant',
        content: turnNarrative || (turnLogs.length ? '（已执行工作台工具操作）' : ''),
        createdAt: new Date().toISOString(),
        ...(turnLogs.length ? { toolRuns: [...turnLogs] } : {}),
        ...(extra || {}),
      };
      onUpdateProject((prev) => {
        const list = prev.aiChat || [];
        return list.some((x) => x.id === turnMsgId)
          ? { ...prev, aiChat: list.map((x) => x.id === turnMsgId ? { ...x, ...msg } : x) }
          : { ...prev, aiChat: [...list, msg] };
      });
    };

    try {
      let extraWebBlock = '';
      const wsCfg = loadWebSearchSettings();
      const notesNow = projectRef.current.referenceNotes || '';
      const needTitles = (wsCfg.enabled && wsCfg.autoSearchOnGenerate)
        ? extractBookTitles(promptText.trim()).filter((t) => !notesNow.includes(t)).slice(0, 3)
        : [];
      if (needTitles.length) {
        setSearchingTitles(needTitles);
        try {
          const ws = await prepareAutoBookContext(promptText.trim(), notesNow, controller.signal);
          extraWebBlock = ws.contextBlock;
          if (ws.searched.length) notify(`已联网检索参考作品：${ws.searched.map((t) => `《${t}》`).join('、')} 并附入本次对话`);
          const errList = Object.keys(ws.errors);
          if (errList.length && !controller.signal.aborted) notify(`《${errList.join('》《')}》未检索到资料，已按现有信息继续对话`);
        } catch { /* 搜索失败不阻塞对话 */ }
        setSearchingTitles([]);
        if (controller.signal.aborted) throw new Error('已手动停止本次生成。');
      }

      const sysPrompt = buildSystemPrompt(projectRef.current, includeContext, toolsEnabled, buildWorkspaceIndex(projectRef.current, makeReadCtx(projectRef.current)), permissionModeRef.current, aiWebSearchToolRef.current) + (extraWebBlock ? `\n\n${extraWebBlock}` : '');
      let apiHistory = historySource.slice(-20).map((m) => ({ role: m.role, content: m.content }));
      let currentPrompt = promptText.trim();
      let truncated = false;
      let autoRoundsTotal = 0;
      let webSearchCountTotal = 0;

      // Agent 循环：模型可多次发出工具调用，执行后自动回传结果，最多执行 6 轮工具批次
      for (let round = 0; round < 7; round++) {
        setToolStatusText(round > 0 ? 'AI 正在根据工具执行结果整理回复…' : '');
        const res = await callChatWithAutoContinue({
          settings,
          apiKey,
          prompt: currentPrompt,
          systemPrompt: sysPrompt,
          history: apiHistory,
          signal: controller.signal,
          autoContinue: settings.autoContinue === true,
          maxAutoRounds: maxAuto,
          onRoundStart: (r, max) => setAutoRound({ round: r, max }),
          onToken: (acc) => setStreamingText(toolsEnabled ? stripIncompleteToolText(acc) : acc),
          onReasoning: (r) => setStreamingReason(r),
        });
        if (isLengthFinishReason(res.finishReason)) truncated = true;
        autoRoundsTotal += res.autoRounds;

        const parsed: { cleanText: string; calls: ToolCallSpec[] } = toolsEnabled
          ? parseToolCalls(res.text)
          : { cleanText: res.text, calls: [] };
        if (parsed.cleanText) turnNarrative = turnNarrative ? `${turnNarrative}\n\n${parsed.cleanText}` : parsed.cleanText;

        if (parsed.calls.length === 0) break;
        if (round >= 6) {
          turnNarrative = `${turnNarrative}\n\n*（本轮工具自动执行已达 6 轮上限，剩余调用未自动执行，可再发一句「继续」让我接着处理）*`;
          break;
        }

        const batchLogs: ToolRunLog[] = [];
        const { readCalls, writeCalls } = partitionToolCalls(parsed.calls);
        const syncReadCalls = readCalls.filter((c) => !isWebSearchToolCall(c.name));
        const webCalls = readCalls.filter((c) => isWebSearchToolCall(c.name));

        // 1. 同步只读查询工具在三档权限下都直接执行（web_search 异步走下方分支，不进 executeProjectTools）
        if (syncReadCalls.length > 0) {
          const rExec = executeProjectTools(projectRef.current, syncReadCalls, makeReadCtx(projectRef.current));
          projectRef.current = rExec.nextProject;
          onUpdateProject(() => rExec.nextProject);
          batchLogs.push(...rExec.logs);
        }

        // 1b. AI 自主联网搜索：受独立开关（默认关）与单批/单轮限额保护，复用现有搜索配置
        if (webCalls.length > 0) {
          if (!aiWebSearchToolRef.current) {
            batchLogs.push(...buildWebSearchDisabledLogs(webCalls));
          } else {
            const { toRun, skippedCount } = selectWebSearchBatch(webCalls, webSearchCountTotal);
            if (toRun.length > 0) setToolStatusText(`正在联网检索 ${toRun.length} 个关键词（复用当前搜索配置）…`);
            for (const wc of toRun) {
              const q = extractSearchQuery(wc.args);
              try {
                const log = await runWebSearchQuery(q, wc.args?.maxResults, controller.signal);
                batchLogs.push(log);
              } catch (err) {
                if (controller.signal.aborted) throw new DOMException('Aborted', 'AbortError');
                const msg = err instanceof Error ? err.message : String(err);
                batchLogs.push({ name: 'web_search', ok: false, kind: 'read', summary: '联网检索失败', result: `${msg}（可在侧边栏「联网搜索设置」检查引擎 / MCP / API 配置或切内置搜索）` });
              }
              webSearchCountTotal += 1;
            }
            if (skippedCount > 0) batchLogs.push(buildWebSearchSkippedLog(skippedCount));
          }
        }

        // 2. 写入与跳转工具按「仅读取 / 写前问我 / 完全自主」分档处理
        if (writeCalls.length > 0) {
          const modeNow = permissionModeRef.current;
          if (modeNow === 'readonly') {
            batchLogs.push(...buildBlockedWriteLogs(writeCalls));
          } else {
            let approved = true;
            if (modeNow === 'confirm') {
              const preview = buildDryRunPreview(projectRef.current, writeCalls);
              setToolStatusText('等待你确认 AI 请求的写入操作…');
              approved = await new Promise<boolean>((resolve) => {
                pendingConfirmResolveRef.current = resolve;
                setPendingToolConfirm(preview);
              });
              pendingConfirmResolveRef.current = null;
              setPendingToolConfirm(null);
              if (controller.signal.aborted) throw new DOMException('Aborted', 'AbortError');
            }

            if (approved) {
              const wExec = executeProjectTools(projectRef.current, writeCalls, makeReadCtx(projectRef.current));
              if (!turnUndoSaved) {
                try { setUndoSnapshot(JSON.parse(JSON.stringify(projectRef.current)) as CreativeProject); } catch { /* ignore */ }
                if (onAutoSnapshot) {
                  try {
                    const label = buildSnapshotLabelForChange(projectRef.current, wExec.nextProject, 'AI 修改前自动备份');
                    if (label) onAutoSnapshot(projectRef.current, label);
                  } catch { /* 快照失败不阻塞工具执行 */ }
                }
                turnUndoSaved = true;
              }
              projectRef.current = wExec.nextProject;
              onUpdateProject(() => wExec.nextProject);
              for (const cmd of wExec.workspaceCmds) {
                if (onWorkspaceCommand) onWorkspaceCommand(cmd);
              }
              batchLogs.push(...wExec.logs);
            } else {
              batchLogs.push(...buildUserRejectedLogs());
            }
          }
        }

        turnLogs.push(...batchLogs);
        setLiveToolRuns(compactToolRuns(turnLogs));
        setToolStatusText(batchLogs.some((l) => l.kind === 'read') && batchLogs.every((l) => l.kind === 'read') ? '已取回所需资料，AI 正在阅读并继续处理…' : '已处理工具批次，AI 正在读取执行结果继续处理…');
        upsertTurnMessage({ toolRuns: compactToolRuns(turnLogs) });

        apiHistory = [...apiHistory, { role: 'assistant', content: res.text }];
        currentPrompt = buildToolFeedbackPrompt(batchLogs);
      }

      const finalMsg: AiChatMessage = {
        id: turnMsgId,
        role: 'assistant',
        content: turnNarrative || '（已完成工作台操作，详见上方工具执行记录）',
        createdAt: new Date().toISOString(),
        ...(turnLogs.length ? { toolRuns: compactToolRuns(turnLogs) } : {}),
        ...(truncated ? { truncated: true } : {}),
      };
      onUpdateProject((prev) => {
        const list = prev.aiChat || [];
        return list.some((x) => x.id === turnMsgId)
          ? { ...prev, aiChat: list.map((x) => x.id === turnMsgId ? finalMsg : x) }
          : { ...prev, aiChat: [...list, finalMsg] };
      });
      if (turnLogs.length > 0) {
        const hasW = turnLogs.some((l) => l.kind !== 'read');
        notify(hasW ? `AI 已执行 ${turnLogs.length} 项工具操作；如改动不满意可点顶栏「撤销AI改动」一键还原` : `AI 已按需查阅 ${turnLogs.length} 次工作台资料并整理回答（未改动你的设定）`);
      } else if (truncated) {
        notify(autoRoundsTotal > 0
          ? `已自动续写 ${autoRoundsTotal} 轮仍未写完（已保留全部内容），可手动点「继续写」继续`
          : '已写到单次输出上限被截断，点该条回复下方「继续写」可无缝续接');
      } else if (autoRoundsTotal > 0) {
        notify(`已自动连续续写 ${autoRoundsTotal} 轮并自然写完`);
      }
    } catch (e) {
      const partial = (e as Error & { partialText?: string }).partialText;
      const partialClean = partial ? (toolsEnabled ? parseToolCalls(partial).cleanText || partial : partial) : '';
      if ((partialClean && partialClean.trim()) || turnNarrative || turnLogs.length) {
        const manualStop = controller.signal.aborted;
        const mergedText = [turnNarrative, partialClean].filter((x) => x && x.trim()).join('\n\n');
        const aMsg: AiChatMessage = {
          id: turnMsgId, role: 'assistant', content: mergedText || '（已执行部分工作台操作）',
          interrupted: manualStop ? true : undefined, createdAt: new Date().toISOString(),
          ...(turnLogs.length ? { toolRuns: compactToolRuns(turnLogs) } : {}),
        };
        onUpdateProject((prev) => {
          const list = prev.aiChat || [];
          return list.some((x) => x.id === turnMsgId)
            ? { ...prev, aiChat: list.map((x) => x.id === turnMsgId ? aMsg : x) }
            : { ...prev, aiChat: [...list, aMsg] };
        });
        if (manualStop) notify('已手动停止，并保留了已生成内容；点「继续写」可接着写');
        else setError(`生成中途超时，已为你保留已写出的部分（下方消息可点「继续写」接着写）。\n${(e as Error).message}`);
      } else if (controller.signal.aborted) {
        notify('已手动停止本次生成（停止时模型尚未写出正文）');
        setError('');
      } else {
        setError((e as Error).message);
      }
    } finally {
      setStreamingText('');
      setStreamingReason('');
      setAutoRound(null);
      setSearchingTitles([]);
      setLiveToolRuns([]);
      setToolStatusText('');
      setRunning(false);
      if (timerRef.current) window.clearInterval(timerRef.current);
      abortRef.current = null;
    }
  };

  /** 断点续写：把目标 assistant 消息放进 history 末尾，让模型接着它自己的上文往下写，完成后合并回原气泡 */
  const doContinue = async (target: AiChatMessage) => {
    if (running) return;
    setError('');
    if (!apiKey.trim() && !isLocalEndpoint) {
      setError('还没有配置 API Key。请先点右上角「API 设置」填写接口地址与密钥。');
      return;
    }
    const all = project.aiChat || [];
    const idx = all.findIndex((m) => m.id === target.id);
    if (idx < 0 || !target.content.trim()) return;

    const controller = new AbortController();
    abortRef.current = controller;
    setStreamingText('');
    setStreamingReason('');
    setContinuingId(target.id);
    setRunning(true);
    setElapsed(0);
    const t0 = Date.now();
    timerRef.current = window.setInterval(() => setElapsed(Math.floor((Date.now() - t0) / 1000)), 500);
    let lastFinish = '';

    const mergeInto = (addition: string, flags: { interrupted?: boolean; truncated?: boolean }) => {
      onUpdateProject((prev) => ({
        ...prev,
        aiChat: (prev.aiChat || []).map((x) => {
          if (x.id !== target.id) return x;
          const next: AiChatMessage = {
            id: x.id, role: x.role, content: mergeContinuationText(x.content, addition), createdAt: x.createdAt,
          };
          if (flags.interrupted) next.interrupted = true;
          if (flags.truncated) next.truncated = true;
          return next;
        }),
      }));
    };

    try {
      const history = all.slice(Math.max(0, idx - 19), idx + 1).map((m) => ({ role: m.role, content: m.content }));
      const reply = await callChatCompletion({
        settings,
        apiKey,
        prompt: buildContinuationPrompt(target.content),
        systemPrompt: buildSystemPrompt(project, includeContext, toolsEnabled, buildWorkspaceIndex(project, makeReadCtx(project)), permissionModeRef.current, aiWebSearchToolRef.current),
        history,
        signal: controller.signal,
        onToken: (acc) => setStreamingText(acc),
        onReasoning: (r) => setStreamingReason(r),
        onFinishReason: (r) => { lastFinish = r; },
      });
      const stillTruncated = isLengthFinishReason(lastFinish);
      mergeInto(reply, { truncated: stillTruncated });
      notify(stillTruncated ? '已接着写了一段，但仍碰到单次输出上限；可再次点「继续写」往下写' : '已无缝接回上文并续写完成');
    } catch (e) {
      const partial = (e as Error & { partialText?: string }).partialText;
      if (partial && partial.trim()) {
        mergeInto(partial, { interrupted: true });
        if (controller.signal.aborted) notify('已停止续写，新写出的片段已并入该条回复，可再次点「继续写」');
        else setError(`续写超时，已把新写出的部分并入该条回复，可再次点「继续写」。\n${(e as Error).message}`);
      } else {
        setError(`续写未完成（原回复已保留）：\n${(e as Error).message}`);
      }
    } finally {
      setStreamingText('');
      setStreamingReason('');
      setContinuingId(null);
      setRunning(false);
      if (timerRef.current) window.clearInterval(timerRef.current);
      abortRef.current = null;
    }
  };

  sendRef.current = (text: string, retry = false) => {
    if (retry) {
      // 重试最后一条用户消息（历史去掉最后一条 user）
      const lastIdx = [...messages].map((m, i) => (m.role === 'user' ? i : -1)).filter((i) => i >= 0).pop() ?? -1;
      if (lastIdx < 0) return Promise.resolve();
      return doRequest(messages[lastIdx].content, messages.slice(0, lastIdx), false);
    }
    return doRequest(text, messages, true);
  };

  const doApply = (key: ApplyKey, content: string) => {
    const opt = APPLY_OPTIONS.find((o) => o.key === key);
    if (!opt) return;
    if (opt.replace && onAutoSnapshot) {
      try { onAutoSnapshot(projectRef.current, `快捷替换「${opt.fieldLabel}」前自动备份`); } catch { /* ignore */ }
    }
    onUpdateProject((prev) => {
      const next = { ...prev };
      switch (key) {
        case 'ironAppend': next.ironRules = mergeLines(prev.ironRules, toRuleLines(content)); break;
        case 'ironReplace': next.ironRules = toRuleLines(content).join('\n'); break;
        case 'spoilerAppend': next.spoilerLines = mergeLines(prev.spoilerLines, toRuleLines(content)); break;
        case 'spoilerReplace': next.spoilerLines = toRuleLines(content).join('\n'); break;
        case 'premiseReplace': next.premiseSummary = content.trim(); break;
        case 'volumeReplace': next.volumeOutline = content.trim(); break;
        case 'worldTabooAppend': next.worldTaboos = mergeLines(prev.worldTaboos, toRuleLines(content)); break;
        case 'worldOverviewAppend': next.worldOverview = prev.worldOverview.trim() ? `${prev.worldOverview.trim()}\n\n${content.trim()}` : content.trim(); break;
        case 'personaReplace': next.personaFlaw = content.trim(); break;
        case 'seedAppend': next.seedIdea = prev.seedIdea.trim() ? `${prev.seedIdea.trim()}\n${content.trim()}` : content.trim(); break;
      }
      return next;
    });
    setConfirmApply(null);
    notify(`已${opt.replace ? '写入' : '追加'}到「${opt.fieldLabel}」，已自动进入后续提示词`);
  };

  const handleApplySelect = (msg: AiChatMessage, key: ApplyKey) => {
    if (!key) return;
    const opt = APPLY_OPTIONS.find((o) => o.key === key)!;
    const currentVal = key.startsWith('iron') ? project.ironRules
      : key.startsWith('spoiler') ? project.spoilerLines
      : key === 'premiseReplace' ? project.premiseSummary
      : key === 'volumeReplace' ? project.volumeOutline
      : key.startsWith('worldTaboo') ? project.worldTaboos
      : key === 'personaReplace' ? project.personaFlaw : '';
    if (opt.replace && currentVal.trim()) {
      setConfirmApply({ msgId: msg.id, key });
      return;
    }
    doApply(key, msg.content);
  };

  const renderToolRuns = (runs: ToolRunLog[]) => (
    <div className="mb-2 space-y-1.5" data-tool-runs="true">
      {runs.map((r, i) => (
        <div key={`${r.name}-${i}`} className={`rounded-lg border px-2.5 py-1.5 text-[11px] leading-relaxed ${r.ok ? 'border-[#3d7a5a]/45 bg-[#14332b]/70 text-[#b4f0cf]' : 'border-[#d96d5f]/45 bg-[#3a1b17]/40 text-[#ffb4a8]'}`}>
          <div className="flex items-center gap-1.5 font-semibold">
            <Wrench size={11} className="shrink-0" />
            <span className="rounded bg-white/10 px-1 py-0.5 text-[9px] font-normal text-[#d8ccb2]">{r.kind === 'read' ? '只读查阅' : '工作台操作'}</span>
            {r.ok ? '' : '未成功：'}{r.summary}
          </div>
          <div className="mt-0.5 break-words text-[10px] text-[#c8d8cf]">{r.result}</div>
        </div>
      ))}
    </div>
  );

  const modeBadge = permissionMode === 'readonly' ? '权限：仅读取' : permissionMode === 'confirm' ? '权限：写前问我' : '权限：完全自主';
  const contextBadges = useMemo(() => {
    if (toolsEnabled) return [modeBadge, '全模块目录索引', 'AI 按需工具读取正文（含其他书/牌桌/历史/牌库）', ...(aiWebSearchTool ? ['AI 可自主联网搜索'] : [])];
    return [
      project.premiseSummary.trim() ? '立项骨架' : '',
      project.volumeOutline.trim() ? '本卷走法' : '',
      project.ironRules.trim() ? '大纲铁律' : '',
      project.spoilerLines.trim() ? '边界线' : '',
      (project.worldOverview.trim() || project.worldTaboos.trim()) ? '世界观' : '',
    ].filter(Boolean);
  }, [project, toolsEnabled, modeBadge, aiWebSearchTool]);

  const QUICK_PROMPTS = [
    { label: '提炼大纲铁律', text: '请根据当前立项骨架、人设缺陷、世界观与边界线，提炼 3～5 条「最少而硬」的大纲铁律。要求每条具体、客观可核对、写正文绝不能违背，用编号列表每行一条输出，不要写解释段落。' },
    { label: '骨架冲突体检', text: '请对当前立项骨架做一次反向冲突体检：对照大纲铁律、边界线和世界观铁律，找出最多 5 个最容易写崩的冲突点（标硬冲突/软摩擦），每条附一句具体可落地的修正建议。' },
    { label: '整理边界线', text: '请从当前骨架中整理 3～5 条「边界线」（哪些名字、真相、道具或心理刻度必须压到哪一卷才能解锁），用编号列表每行一条输出，写明压到何时与禁止提前出现什么。' },
  ];

  return (
    <>
      <ChatFloatingButton visible={!open} />
      <aside
        aria-label="AI 直接对话侧边栏"
        aria-hidden={!open}
        data-running={running ? 'true' : 'false'}
        className={`fixed inset-y-0 right-0 z-40 flex w-[430px] max-w-[95vw] flex-col border-l border-[#d4af61]/35 bg-[#0e1f1c] shadow-2xl transition-transform duration-200 ${open ? 'translate-x-0' : 'translate-x-full pointer-events-none'}`}
      >
        {/* Header */}
        <div className="border-b border-[#d1aa5e]/20 bg-[#122825] px-4 py-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#d4af61]/20 text-[#f2d892]"><Bot size={17} /></span>
              <div>
                <h3 className="text-sm font-bold text-[#f5e4b8]">AI 创作对话助手</h3>
                <p className="text-[10px] text-[#9cc9c0]">当前作品：《{project.bookTitle || '未命名作品'}》 · 对话按书独立保存</p>
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              <button type="button" onClick={() => setWsSettingsOpen(true)} aria-label="对话打开联网搜索设置" title="联网搜索设置（《》作品检索）" className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border border-[#8fd3c8]/30 text-[#bfece2] hover:bg-[#8fd3c8]/10">
                <Globe size={15} />
              </button>
              <button type="button" onClick={openSettings} aria-label="对话打开 API 设置" title="API 设置" className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border border-[#d1aa5e]/25 text-[#e8c77e] hover:bg-[#d4af61]/10">
                <Settings2 size={14} />
              </button>
              <button type="button" onClick={closeChat} aria-label="收起 AI 对话侧边栏" className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border border-white/15 text-[#d8ccb2] hover:bg-white/5">
                <X size={15} />
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex cursor-pointer items-center gap-1.5 text-[#bfece2]" title={toolsEnabled ? '开启工具操作时只预载全模块目录索引（区块 key 与字数规模），AI 按需用工具读取正文；关闭工具操作则回退预载核心定稿全文' : '工具操作已关闭：将预载本书核心定稿与摘要全文'}>
                <input type="checkbox" aria-label="携带本书上下文" checked={includeContext} onChange={(e) => setIncludeContext(e.target.checked)} className="accent-[#8fd3c8]" />
                {toolsEnabled ? '携带索引目录' : '携带本书上下文'}
              </label>
              <label className="flex cursor-pointer items-center gap-1 text-[#f0d38d]">
                <input type="checkbox" aria-label="侧边栏快速开关流式" checked={settings.streamEnabled !== false} onChange={(e) => updateSettings({ streamEnabled: e.target.checked })} className="accent-[#d4af61]" />
                流式
              </label>
              <label className="flex cursor-pointer items-center gap-1 text-[#bfece2]" title={`触到单次输出上限时自动接着写（默认关闭；每次最多 ${clampAutoContinueRounds(settings.autoContinueRounds)} 轮，可在 API 设置调整轮数）`}>
                <input type="checkbox" aria-label="侧边栏快速开关自动续写" checked={settings.autoContinue === true} onChange={(e) => updateSettings({ autoContinue: e.target.checked })} className="accent-[#d4af61]" />
                自动续写
              </label>
              <label className="flex cursor-pointer items-center gap-1 text-[#8fd3c8]" title="开启后 AI 可在对话中主动调用 web_search 工具联网查资料（复用地球图标里的搜索引擎/MCP/Tavily 设置）。默认关闭防额外消耗搜索额度；单轮最多 4 次查询保护">
                <input type="checkbox" aria-label="开启 AI 自主联网搜索工具" checked={aiWebSearchTool} onChange={(e) => setAiWebSearchTool(e.target.checked)} className="accent-[#8fd3c8]" />
                AI 自主联网
              </label>
              <label className="flex items-center gap-1 text-[#f2d892]" title={PERMISSION_MODE_OPTIONS.find((o) => o.value === permissionMode)?.hint || ''}>
                <ShieldCheck size={12} className="shrink-0" />
                <select
                  aria-label="AI 工具权限模式"
                  value={permissionMode}
                  onChange={(e) => {
                    const v = e.target.value;
                    if (isToolPermissionMode(v)) {
                      setPermissionMode(v);
                      // 切到「仅读取」时若有挂起的写入确认，直接拒绝以继续对话
                      if (v === 'readonly' && pendingConfirmResolveRef.current) {
                        pendingConfirmResolveRef.current(false);
                        pendingConfirmResolveRef.current = null;
                        setPendingToolConfirm(null);
                      }
                    }
                  }}
                  className="cursor-pointer rounded-md border border-[#d1aa5e]/35 bg-[#0b1816] px-1.5 py-0.5 text-[11px] text-[#f2d892]"
                >
                  {PERMISSION_MODE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </label>
            </div>
            <div className="flex items-center gap-2">
              {undoSnapshot && (
                <button
                  type="button"
                  aria-label="撤销上轮AI工作台改动"
                  onClick={() => { onUpdateProject((prev) => restoreToolUndoSnapshot(prev, undoSnapshot)); setUndoSnapshot(null); notify('已撤销上一轮 AI 对话对工作台做的全部改动（对话记录已保留）'); }}
                  className="inline-flex cursor-pointer items-center gap-1 rounded bg-[#e6b84c]/20 px-2 py-0.5 font-semibold text-[#f5d88b] hover:bg-[#e6b84c]/30"
                >
                  <Undo2 size={11} /> 撤销AI改动
                </button>
              )}
              {confirmClear ? (
                <span className="flex items-center gap-1">
                  <button type="button" title="只清空当前聊天线程的消息，其他线程不受影响" onClick={() => { onUpdateProject((prev) => ({ ...prev, aiChat: [] })); setConfirmClear(false); }} className="cursor-pointer font-semibold text-[#ffb4a8]">确认清空</button>
                  <button type="button" onClick={() => setConfirmClear(false)} className="cursor-pointer text-[#9c927c]">取消</button>
                </span>
              ) : (
                messages.length > 0 && <button type="button" onClick={() => setConfirmClear(true)} className="cursor-pointer text-[#9c927c] hover:text-[#ffb4a8]">清空当前对话</button>
              )}
            </div>
          </div>
          {includeContext && contextBadges.length > 0 && (
            <div className="flex flex-wrap gap-1 text-[10px]">
              <span className="text-[#8f8672]">已携带：</span>
              {contextBadges.map((b) => <span key={b} className="rounded bg-[#8fd3c8]/10 px-1.5 py-0.5 text-[#bfece2]">{b}</span>)}
            </div>
          )}
          {/* 多聊天线程切换条：同一本书下分主题隔离上下文 */}
          <div className="space-y-1.5 rounded-xl border border-[#d1aa5e]/20 bg-black/20 px-2.5 py-2 text-[11px]" data-chat-threads-bar="true">
            <div className="flex flex-wrap items-center gap-1.5">
              <select
                aria-label="切换当前聊天线程"
                value={activeThread.id}
                disabled={running}
                title={threadBusyTitle || '按主题分开聊天，各线程上下文互不污染（如：开题脑洞 / 分卷细纲 / 改稿讨论）'}
                onChange={(e) => handleSwitchThread(e.target.value)}
                className="min-w-0 flex-1 cursor-pointer rounded-lg border border-[#d1aa5e]/30 bg-[#091512] px-2 py-1 text-[11px] text-[#f3e4bf] disabled:opacity-50"
              >
                {threadList.map((t) => {
                  const cnt = t.id === activeThread.id ? messages.length : t.messages.length;
                  return <option key={t.id} value={t.id}>{t.title}（{cnt} 条）</option>;
                })}
                {!threadList.some((t) => t.id === activeThread.id) && <option value={activeThread.id}>{activeThread.title}（{messages.length} 条）</option>}
              </select>
              <button type="button" disabled={running} title={threadBusyTitle || '新建一个独立上下文的新对话线程'} onClick={handleCreateThread} className="cursor-pointer rounded-lg bg-[#d4af61] px-2 py-1 font-semibold text-[#102220] hover:bg-[#e5c275] disabled:opacity-40">+ 新对话</button>
              {threadRenaming ? (
                <button type="button" onClick={handleCommitRenameThread} className="cursor-pointer rounded-lg border border-[#8fd3c8]/40 px-2 py-1 text-[#bfece2]">确定</button>
              ) : (
                <button
                  type="button"
                  disabled={running}
                  aria-label="重命名当前聊天线程"
                  onClick={() => { setThreadRenameInput(activeThread.title); setThreadRenaming(true); setThreadConfirmDel(false); }}
                  className="cursor-pointer rounded-lg border border-[#d1aa5e]/30 px-2 py-1 text-[#f0d38d] hover:border-[#d4af61] disabled:opacity-40"
                >重命名</button>
              )}
              {threadList.length > 1 && (
                <button
                  type="button"
                  disabled={running}
                  onClick={handleDeleteThread}
                  title="删除当前聊天线程（至少保留 1 个线程）"
                  className={`cursor-pointer rounded-lg px-2 py-1 disabled:opacity-40 ${threadConfirmDel ? 'bg-[#9d3d30] font-semibold text-white' : 'border border-[#d1aa5e]/25 text-[#d8ccb2] hover:text-[#ffb4a8]'}`}
                >{threadConfirmDel ? '确认删线程' : '删除'}</button>
              )}
            </div>
            {threadRenaming && (
              <input
                type="text"
                aria-label="聊天线程名称输入框"
                value={threadRenameInput}
                onChange={(e) => setThreadRenameInput(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') handleCommitRenameThread(); if (e.key === 'Escape') setThreadRenaming(false); }}
                onBlur={handleCommitRenameThread}
                placeholder="给这个线程起个主题名，如：开题脑洞 / 第 2 卷细纲"
                className="w-full rounded-lg border border-[#d4af61]/40 bg-[#091512] px-2 py-1 text-[11px] text-[#f3e4bf] focus:outline-none"
              />
            )}
          </div>
        </div>

        {/* Messages */}
        <div ref={listRef} className="flex-1 space-y-3 overflow-y-auto p-3.5" aria-live="polite">
          {messages.length === 0 && (
            <div className="space-y-3 rounded-xl border border-dashed border-[#d4af61]/25 bg-black/15 p-4 text-xs leading-relaxed text-[#d8ccb2]">
              <p className="font-semibold text-[#f2d892]">直接聊，聊完一键写回定稿区</p>
              <p>这里的对话和牌桌是同一个项目：AI 能看到你当前书的立项骨架、大纲铁律、边界线和世界观。聊出满意结论后，点每条回复下方的「应用到…」即可写回铁律、骨架等位置。</p>
              <div className="space-y-1.5 pt-1">
                <div className="text-[11px] text-[#9cc9c0]">点下方快捷任务可直接开始：</div>
                {QUICK_PROMPTS.map((q) => (
                  <button
                    key={q.label}
                    type="button"
                    onClick={() => void doRequest(q.text, messages, true)}
                    disabled={running}
                    className="block w-full cursor-pointer rounded-lg border border-[#d1aa5e]/25 bg-[#122825] px-2.5 py-2 text-left text-[11px] text-[#f0d38d] hover:border-[#d4af61] disabled:opacity-50"
                  >
                    ✦ {q.label}（基于当前骨架直接生成）
                  </button>
                ))}
              </div>
            </div>
          )}

          {hiddenMsgCount > 0 && (
            <div className="flex justify-center pt-1">
              <button
                type="button"
                onClick={() => setMsgPageState({ scope: pageScopeKey, count: visibleMsgCount + 50 })}
                className="cursor-pointer rounded-full border border-[#d1aa5e]/30 bg-[#122422] px-3 py-1.5 text-[11px] text-[#e8c77e] hover:border-[#d4af61]"
              >
                加载更早的 {Math.min(50, hiddenMsgCount)} 条对话（已折叠 {hiddenMsgCount} 条 / 共 {messages.length} 条）
              </button>
            </div>
          )}

          {visibleMessages.map((m) => {
            const isContinuingThis = running && continuingId === m.id;
            const needsContinue = Boolean(m.interrupted || m.truncated);
            return (
            <div key={m.id} className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}>
              <div className={`mb-1 flex items-center gap-1 text-[10px] text-[#8f8672]`}>
                {m.role === 'user' ? <User size={10} /> : <Bot size={10} className="text-[#8fd3c8]" />} {m.role === 'user' ? '你' : 'AI 助手'}
                {m.role === 'assistant' && needsContinue && !isContinuingThis && (
                  <span data-incomplete-badge={m.interrupted ? 'interrupted' : 'truncated'} className="ml-1 rounded bg-[#e6b84c]/20 px-1.5 py-0.5 text-[10px] font-semibold text-[#f5d88b]">
                    {m.interrupted ? '⏸ 已手动停止·片段已保留' : '✂ 已达输出上限截断'}
                  </span>
                )}
                {isContinuingThis && <span className="ml-1 text-[#8fd3c8]">· 正在从断点续写</span>}
              </div>
              <div className={`max-w-[94%] rounded-xl px-3 py-2.5 ${m.role === 'user' ? 'bg-[#1e4a42] text-[#f3e4bf]' : 'border border-[#d1aa5e]/20 bg-[#122520] text-[#efe6d2]'}`}>
                {m.role === 'user' ? (
                  <p className="whitespace-pre-wrap break-words text-xs leading-relaxed">{m.content}</p>
                ) : (
                  <>
                    <div className="max-h-[420px] overflow-y-auto">
                      {isContinuingThis && streamingReason && !streamingText && (
                        <details open className="mb-2 rounded-lg bg-black/25 p-2 text-[10px] text-[#a99e84]">
                          <summary className="cursor-pointer text-[#c8bfa4]">模型思考过程（{streamingReason.length} 字）</summary>
                          <p className="mt-1 whitespace-pre-wrap break-words leading-relaxed">{streamingReason}</p>
                        </details>
                      )}
                      <MarkdownLite text={isContinuingThis && streamingText ? mergeContinuationText(m.content, streamingText) : m.content} className="!text-xs !leading-6" />
                      {isContinuingThis && <span className="mt-1 inline-block h-3.5 w-1.5 animate-pulse bg-[#8fd3c8] align-middle" aria-label="续写光标" />}
                    </div>
                    {m.toolRuns && m.toolRuns.length > 0 && renderToolRuns(m.toolRuns)}
                    <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-white/5 pt-2">
                      {needsContinue ? (
                        <button
                          type="button"
                          data-action="continue-message"
                          aria-label="继续写该条回复"
                          onClick={() => void doContinue(m)}
                          disabled={running}
                          className="inline-flex cursor-pointer items-center gap-1 rounded bg-[#d4af61] px-2 py-0.5 text-[10px] font-bold text-[#102220] hover:bg-[#e5c275] disabled:opacity-50"
                        >
                          <ChevronsRight size={11} /> 继续写
                        </button>
                      ) : (
                        <button
                          type="button"
                          data-action="continue-message"
                          aria-label="续写该条回复"
                          title="从该条回复结尾接着往下写"
                          onClick={() => void doContinue(m)}
                          disabled={running}
                          className="inline-flex cursor-pointer items-center gap-1 rounded border border-[#d1aa5e]/30 px-1.5 py-0.5 text-[10px] text-[#e8c77e] hover:bg-[#d4af61]/10 disabled:opacity-50"
                        >
                          <ChevronsRight size={10} /> 续写
                        </button>
                      )}
                      <button type="button" onClick={() => setExpandMsg(m)} aria-label="放大阅读该条回复" className="inline-flex cursor-pointer items-center gap-1 rounded border border-[#d1aa5e]/25 px-1.5 py-0.5 text-[10px] text-[#f0d38d] hover:bg-[#d4af61]/10">
                        <Maximize2 size={10} /> 放大阅读
                      </button>
                      <button type="button" onClick={() => { navigator.clipboard?.writeText(m.content).catch(() => {}); notify('已复制该条回复'); }} className="inline-flex cursor-pointer items-center gap-1 rounded border border-white/10 px-1.5 py-0.5 text-[10px] text-[#bfb399] hover:text-white">
                        <Copy size={10} /> 复制
                      </button>
                      <select
                        aria-label="将回复应用到定稿"
                        value=""
                        onChange={(e) => { if (e.target.value) handleApplySelect(m, e.target.value as ApplyKey); }}
                        className="ml-auto cursor-pointer rounded border border-[#8fd3c8]/40 bg-[#0d2420] px-1.5 py-0.5 text-[10px] font-semibold text-[#bfece2]"
                      >
                        <option value="">应用到…</option>
                        {APPLY_OPTIONS.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
                      </select>
                    </div>
                    {confirmApply?.msgId === m.id && (
                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#e6b84c]/40 bg-[#2c2210] p-2 text-[11px] text-[#f5d88b]">
                        <span>这会替换当前已有的「{APPLY_OPTIONS.find((o) => o.key === confirmApply.key)?.fieldLabel}」，确认？</span>
                        <div className="flex gap-2">
                          <button type="button" onClick={() => doApply(confirmApply.key, m.content)} className="cursor-pointer rounded bg-[#e6b84c] px-2 py-0.5 font-bold text-[#161207]">确认写入</button>
                          <button type="button" onClick={() => setConfirmApply(null)} className="cursor-pointer text-[#bfb399]">取消</button>
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>
            );
          })}

          {running && liveToolRuns.length > 0 && (
            <div className="rounded-xl border border-[#3d7a5a]/35 bg-[#0e2520] p-2.5">
              {renderToolRuns(liveToolRuns)}
              {toolStatusText && <p className="text-[11px] text-[#9cc9c0]">{toolStatusText}</p>}
            </div>
          )}

          {running && !continuingId && (streamingText || streamingReason) && (
            <div className="flex flex-col items-start">
              <div className="mb-1 flex items-center gap-1 text-[10px] text-[#8fd3c8]">
                <Bot size={10} /> AI 助手 · 正在输出
                {autoRound && <span className="ml-1 rounded bg-[#d4af61]/20 px-1.5 py-0.5 font-semibold text-[#f0d38d]" data-auto-round={`${autoRound.round}/${autoRound.max}`}>自动续写 {autoRound.round}/{autoRound.max} 轮</span>}
              </div>
              <div data-streaming="true" className="max-w-[94%] rounded-xl border border-[#8fd3c8]/35 bg-[#122520] px-3 py-2.5">
                {streamingReason && (
                  <details open className="mb-2 rounded-lg bg-black/25 p-2 text-[10px] text-[#a99e84]">
                    <summary className="cursor-pointer text-[#c8bfa4]">模型思考过程（{streamingReason.length} 字，不计入正文）</summary>
                    <p className="mt-1 whitespace-pre-wrap break-words leading-relaxed">{streamingReason}</p>
                  </details>
                )}
                {streamingText ? (
                  <>
                    <MarkdownLite text={streamingText} className="!text-xs !leading-6" />
                    <span className="inline-block h-3.5 w-1.5 animate-pulse bg-[#8fd3c8] align-middle" aria-label="流式光标" />
                  </>
                ) : (
                  <p className="text-xs text-[#9cc9c0]">思考中，马上开始写正文……</p>
                )}
              </div>
            </div>
          )}

          {running && !continuingId && !streamingText && !streamingReason && (
            <div className="flex items-center gap-2 rounded-lg bg-black/25 px-3 py-2 text-xs text-[#bfece2]" role="status">
              <Sparkles size={13} className="animate-pulse text-[#8fd3c8]" /> 正在思考与生成（已等待 {elapsed}s）……
            </div>
          )}

          {searchingTitles.length > 0 && (
            <div className="flex items-center gap-2 rounded-lg border border-[#8fd3c8]/30 bg-[#153a32]/70 px-3 py-2 text-xs text-[#bfece2]" role="status" data-searching-books="true">
              <Loader2 size={13} className="animate-spin text-[#8fd3c8]" />
              正在联网检索参考作品：{searchingTitles.map((t) => `《${t}》`).join('、')}，完成后自动附给模型……
            </div>
          )}

          {notice && <div className="rounded-lg border border-[#8fd3c8]/40 bg-[#153a32] px-3 py-2 text-xs text-[#bfece2]" role="status">✓ {notice}</div>}

          {error && (
            <div className="space-y-2 rounded-xl border border-[#d96d5f]/50 bg-[#3a1b17]/60 p-3 text-xs leading-relaxed text-[#ffb4a8]" role="alert">
              <div className="flex items-start gap-1.5"><AlertTriangle size={14} className="mt-0.5 shrink-0" /><span className="whitespace-pre-wrap break-words">{error}</span></div>
              <div className="flex flex-wrap gap-2 pt-1">
                {!running && messages.some((m) => m.role === 'user') && (
                  <button type="button" onClick={() => void sendRef.current('', true)} className="cursor-pointer rounded bg-[#d4af61]/20 px-2.5 py-1 font-semibold text-[#f2d892]">重试上一条提问</button>
                )}
                <button type="button" onClick={openSettings} className="cursor-pointer underline">打开 API 设置</button>
              </div>
            </div>
          )}
        </div>

        {/* Input area */}
        <div className="border-t border-[#d1aa5e]/20 bg-[#122825] p-3 space-y-2">
          {pendingToolConfirm && (
            <div className="space-y-2.5 rounded-xl border border-[#d4af61]/60 bg-[#2b2310] p-3 text-xs text-[#f5d88b] shadow-lg" data-tool-confirm-card="true" role="alertdialog" aria-label="AI 写入操作确认">
              <div className="flex items-center gap-1.5 font-bold text-[#f8e2a8]">
                <ShieldCheck size={14} /> AI 请求执行 {pendingToolConfirm.writeCount} 项写操作（当前「写前问我」模式）
              </div>
              {pendingToolConfirm.changedLabels.length > 0 && (
                <div className="flex flex-wrap gap-1 text-[10px]">
                  <span className="text-[#d8ccb2]">涉及区块：</span>
                  {pendingToolConfirm.changedLabels.map((lbl) => <span key={lbl} className="rounded bg-[#d4af61]/25 px-1.5 py-0.5 text-[#f8e2a8]">{lbl}</span>)}
                </div>
              )}
              <ul className="max-h-36 space-y-1.5 overflow-y-auto pr-1 text-[11px] leading-relaxed">
                {pendingToolConfirm.items.map((it, idx) => (
                  <li key={idx} className={it.ok ? 'text-[#f3e4bf]' : 'text-[#ffb4a8]'}>
                    <div className="font-semibold">• {it.summary}</div>
                    {it.detail && <div className="pl-3 text-[#d8ccb2]">{it.detail}</div>}
                  </li>
                ))}
              </ul>
              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                <button
                  type="button"
                  aria-label="确认允许本次 AI 写入"
                  onClick={() => answerToolConfirm(true)}
                  className="cursor-pointer rounded-lg bg-[#d4af61] px-3 py-1.5 text-xs font-bold text-[#102220] hover:bg-[#e5c275]"
                >
                  允许执行
                </button>
                <button
                  type="button"
                  aria-label="拒绝本次 AI 写入"
                  onClick={() => answerToolConfirm(false)}
                  className="cursor-pointer rounded-lg border border-[#ffb4a8]/50 bg-black/25 px-3 py-1.5 text-xs text-[#ffc2b8] hover:bg-[#9d3d30]/30"
                >
                  拒绝本次
                </button>
                <button
                  type="button"
                  title="把权限切到「完全自主」并允许本次写入"
                  onClick={() => { setPermissionMode('auto'); permissionModeRef.current = 'auto'; answerToolConfirm(true); }}
                  className="ml-auto cursor-pointer text-[10px] text-[#bfb399] hover:text-[#f8e2a8] hover:underline"
                >
                  切为完全自主并执行
                </button>
              </div>
            </div>
          )}
          <div className="flex flex-wrap gap-1">
            {QUICK_PROMPTS.map((q) => (
              <button
                key={q.label}
                type="button"
                disabled={running}
                onClick={() => void doRequest(q.text, messages, true)}
                className="cursor-pointer rounded-full border border-[#d1aa5e]/25 px-2 py-0.5 text-[10px] text-[#e8c77e] hover:bg-[#d4af61]/15 disabled:opacity-40"
              >
                ✦ {q.label}
              </button>
            ))}
          </div>
          <textarea
            ref={inputRef}
            rows={3}
            aria-label="AI 对话输入框"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); if (!running) { void doRequest(input, messages, true); setInput(''); } }
            }}
            placeholder={permissionMode === 'readonly' ? '当前「仅读取」：AI 可查资料回答，不会修改工作台（Ctrl+Enter 发送）' : permissionMode === 'confirm' ? '当前「写前问我」：可吩咐改工作台，写入前会弹确认卡（Ctrl+Enter 发送）' : '可聊想法，也可直接吩咐：「把力量本源填成…」「进入分卷阶段」（Ctrl+Enter 发送）'}
            className="w-full rounded-xl border border-[#d1aa5e]/30 bg-[#091512] px-3 py-2 text-xs leading-relaxed text-[#f1e7d1] placeholder:text-[#8f8672] focus:border-[#d4af61] focus:outline-none"
          />
          <div className="flex items-center justify-between gap-2 text-[10px] text-[#8f8672]">
            <span className="truncate">当前模型：{settings.model || '未设置'}</span>
            {running ? (
              <button type="button" onClick={() => { abortRef.current?.abort(); answerToolConfirm(false); }} className="inline-flex min-h-9 cursor-pointer items-center gap-1 rounded-lg bg-[#b84a39] px-3 py-1.5 text-xs font-bold text-white">
                <Square size={11} /> 停止
              </button>
            ) : (
              <button
                type="button"
                disabled={!input.trim()}
                onClick={() => { const t = input; setInput(''); void doRequest(t, messages, true); }}
                className="inline-flex min-h-9 cursor-pointer items-center gap-1 rounded-lg bg-[#d4af61] px-4 py-1.5 text-xs font-bold text-[#102220] hover:bg-[#e5c275] disabled:opacity-40"
              >
                <Send size={12} /> 发送
              </button>
            )}
          </div>
        </div>
      </aside>

      <WebSearchSettingsModal open={wsSettingsOpen} onClose={() => setWsSettingsOpen(false)} />

      {expandMsg && (
        <TextExpandModal title="AI 对话回复（阅读）" value={expandMsg.content} onClose={() => setExpandMsg(null)} />
      )}
    </>
  );
};

const ChatFloatingButton: React.FC<{ visible: boolean }> = ({ visible }) => {
  const { openChat } = useChatSidebar();
  if (!visible) return null;
  return (
    <button
      type="button"
      onClick={() => openChat()}
      aria-label="打开 AI 对话侧边栏"
      className="fixed bottom-5 right-5 z-30 inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[#f2d892]/50 bg-[#d4af61] px-4 py-2.5 text-xs font-bold text-[#102220] shadow-xl transition hover:bg-[#e5c275]"
    >
      <Bot size={15} /> AI 对话
    </button>
  );
};
