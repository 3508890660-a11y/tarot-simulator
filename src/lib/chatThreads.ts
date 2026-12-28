import type { AiChatMessage, ChatThread, CreativeProject } from '@/types/creative';
import { makeId } from './random';

export function sanitizeAiChatMessages(raw: unknown): AiChatMessage[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((x) => x && typeof x === 'object' && typeof (x as Record<string, unknown>).content === 'string' && ((x as Record<string, unknown>).role === 'user' || (x as Record<string, unknown>).role === 'assistant')).map((x) => {
    const o = x as Record<string, unknown>;
    const rawContent = o.content as string;
    const legacyPartial = rawContent.match(/^(.*?)\n\n\*（已手动停止，以上为已生成片段，可直接采纳或继续修改）\*$/s);
    const content = legacyPartial ? legacyPartial[1] : rawContent;
    const interrupted = o.interrupted === true || Boolean(legacyPartial);
    const truncated = o.truncated === true;
    return {
      id: typeof o.id === 'string' ? o.id : Math.random().toString(36).slice(2),
      role: o.role as 'user' | 'assistant',
      content,
      createdAt: typeof o.createdAt === 'string' ? o.createdAt : new Date().toISOString(),
      ...(interrupted ? { interrupted: true } : {}),
      ...(truncated ? { truncated: true } : {}),
      ...(Array.isArray(o.toolRuns) ? { toolRuns: o.toolRuns.filter((tr): tr is { name: string; summary?: unknown; ok?: unknown; result?: unknown } => Boolean(tr && typeof tr === 'object' && typeof (tr as { name?: unknown }).name === 'string')).map((tr) => ({ name: tr.name, summary: String(tr.summary || ''), ok: Boolean(tr.ok), result: String(tr.result || ''), ...((tr as { kind?: unknown }).kind === 'read' ? { kind: 'read' as const } : {}) })).slice(0, 20) } : {}),
    };
  });
}

export function normalizeThreadTitle(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const t = raw.trim().replace(/\s+/g, ' ').slice(0, 40);
  return t || fallback;
}

/** 生成不撞名的默认线程名（如「对话 1」「对话 2」） */
export function nextDefaultThreadTitle(list: { title: string }[]): string {
  const titles = new Set(list.map((t) => t.title));
  let n = list.length + 1;
  while (titles.has(`对话 ${n}`)) n++;
  return `对话 ${n}`;
}

/** 幂等把活跃线程的实时 aiChat 同步进 chatThreads 列表（内容没变则复用原引用与 updatedAt，避免快照/渲染抖动） */
function commitActiveThread(list: ChatThread[], activeId: string, aiChat: AiChatMessage[], now = new Date().toISOString()): ChatThread[] {
  return list.map((t) => {
    if (t.id !== activeId) return t;
    if (JSON.stringify(t.messages) === JSON.stringify(aiChat)) return t;
    return { ...t, messages: aiChat.map((m) => ({ ...m })), updatedAt: now };
  });
}

/** 供 mergeCreativeProject 调用：清洗并保证「aiChat = 活跃线程 messages」不变量；旧项目无 chatThreads 时自动归入「默认对话」 */
export function reconcileChatThreads(rawThreads: unknown, rawActiveId: unknown, aiChat: AiChatMessage[]): { chatThreads: ChatThread[]; activeChatThreadId: string } {
  const parsed: ChatThread[] = [];
  if (Array.isArray(rawThreads)) {
    for (const item of rawThreads) {
      if (!item || typeof item !== 'object') continue;
      const o = item as Record<string, unknown>;
      const now = new Date().toISOString();
      parsed.push({
        id: typeof o.id === 'string' && o.id ? o.id : makeId(),
        title: normalizeThreadTitle(o.title, '未命名线程'),
        createdAt: typeof o.createdAt === 'string' ? o.createdAt : now,
        updatedAt: typeof o.updatedAt === 'string' ? o.updatedAt : now,
        messages: sanitizeAiChatMessages(o.messages),
      });
    }
  }
  if (!parsed.length) {
    const now = new Date().toISOString();
    const id = typeof rawActiveId === 'string' && rawActiveId ? rawActiveId : makeId();
    return { chatThreads: [{ id, title: '默认对话', createdAt: now, updatedAt: now, messages: aiChat }], activeChatThreadId: id };
  }
  const activeChatThreadId = typeof rawActiveId === 'string' && parsed.some((t) => t.id === rawActiveId) ? rawActiveId : parsed[0].id;
  return { chatThreads: commitActiveThread(parsed, activeChatThreadId, aiChat), activeChatThreadId };
}

function ensureThreads(project: CreativeProject): { list: ChatThread[]; activeId: string } {
  if (Array.isArray(project.chatThreads) && project.chatThreads.length > 0) {
    const activeId = project.chatThreads.some((t) => t.id === project.activeChatThreadId) ? project.activeChatThreadId : project.chatThreads[0].id;
    return { list: project.chatThreads.map((t) => ({ ...t })), activeId };
  }
  const id = project.activeChatThreadId || makeId();
  const now = new Date().toISOString();
  return { list: [{ id, title: '默认对话', createdAt: now, updatedAt: now, messages: [...(project.aiChat || [])] }], activeId: id };
}

/** 切换到目标聊天线程：先提交当前线程消息，再载入目标线程的 aiChat */
export function switchChatThread(project: CreativeProject, threadId: string): CreativeProject {
  const { list, activeId } = ensureThreads(project);
  const committed = commitActiveThread(list, activeId, project.aiChat || []);
  const target = committed.find((t) => t.id === threadId);
  if (!target) return { ...project, chatThreads: committed, activeChatThreadId: activeId };
  return { ...project, chatThreads: committed, activeChatThreadId: target.id, aiChat: target.messages.map((m) => ({ ...m })) };
}

/** 新建一个空消息聊天线程并切换过去 */
export function createChatThread(project: CreativeProject, title?: string): CreativeProject {
  const { list, activeId } = ensureThreads(project);
  const committed = commitActiveThread(list, activeId, project.aiChat || []);
  const now = new Date().toISOString();
  const t: ChatThread = {
    id: makeId(),
    title: normalizeThreadTitle(title, nextDefaultThreadTitle(committed)),
    createdAt: now,
    updatedAt: now,
    messages: [],
  };
  return { ...project, chatThreads: [...committed, t], activeChatThreadId: t.id, aiChat: [] };
}

export function renameChatThread(project: CreativeProject, threadId: string, newTitle: string): CreativeProject {
  const clean = normalizeThreadTitle(newTitle, '');
  if (!clean) return project;
  const { list } = ensureThreads(project);
  return { ...project, chatThreads: list.map((t) => (t.id === threadId ? { ...t, title: clean, updatedAt: new Date().toISOString() } : t)) };
}

/** 删除聊天线程（至少保留 1 个；删当前线程则自动切到相邻线程并载入其消息） */
export function deleteChatThread(project: CreativeProject, threadId: string): CreativeProject {
  const { list, activeId } = ensureThreads(project);
  if (list.length <= 1) return { ...project, chatThreads: list, activeChatThreadId: activeId };
  const idx = list.findIndex((t) => t.id === threadId);
  if (idx < 0) return project;
  const remaining = list.filter((t) => t.id !== threadId);
  if (threadId !== activeId) return { ...project, chatThreads: remaining, activeChatThreadId: activeId };
  const neighbor = remaining[Math.min(idx, remaining.length - 1)];
  return { ...project, chatThreads: remaining, activeChatThreadId: neighbor.id, aiChat: neighbor.messages.map((m) => ({ ...m })) };
}

export function activeChatThreadInfo(project: CreativeProject): { id: string; title: string } {
  const list = Array.isArray(project.chatThreads) ? project.chatThreads : [];
  const active = list.find((t) => t.id === project.activeChatThreadId) || list[0];
  return { id: active?.id || project.activeChatThreadId || '', title: active?.title || '默认对话' };
}
