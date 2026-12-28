import type { CreativeProject } from '@/types/creative';
import { executeProjectTools, type ToolCallSpec, type ToolRunLog } from './agentTools';
import { isReadToolName } from './agentReadTools';
import { isWebSearchToolCall } from './agentWebSearch';
import { SECTION_LABELS, diffSnapshotKeys, extractSnapshotPayload, type SnapshotSectionKey } from './versions';

export type ToolPermissionMode = 'readonly' | 'confirm' | 'auto';

export const PERMISSION_MODE_OPTIONS: { value: ToolPermissionMode; label: string; hint: string }[] = [
  { value: 'readonly', label: '仅读取（可查不改）', hint: 'AI 可以查资料，但所有修改工作台与跳转工具一律拦截' },
  { value: 'confirm', label: '写前问我（需确认）', hint: 'AI 只读查询直接执行；写操作先展示改动清单，你点头才落库' },
  { value: 'auto', label: '完全自主（直改）', hint: 'AI 工具调用直接执行（仍会保留修改前版本快照与一轮撤销）' },
];

export function isToolPermissionMode(v: unknown): v is ToolPermissionMode {
  return v === 'readonly' || v === 'confirm' || v === 'auto';
}

/** 从旧版 boolean 开关迁移初始权限档位 */
export function initialPermissionModeFromLegacy(raw: string | null): ToolPermissionMode {
  return raw === 'false' ? 'readonly' : 'auto';
}

export function permissionModePrompt(mode: ToolPermissionMode): string {
  if (mode === 'readonly') {
    return `\n\n【当前权限模式：仅读取】你只能调用只读查询工具（get_workspace_index、read_project_sections、read_table_state、read_history_records、read_card_library、read_spread_library）获取资料；严禁调用任何写入或界面跳转工具。若确实需要修改工作台内容，请在正文里给出建议文本供用户审阅，或提醒用户把顶部权限下拉框切换为「写前问我」或「完全自主」。`;
  }
  if (mode === 'confirm') {
    return `\n\n【当前权限模式：写入前问我】你可以发起写入或跳转工具，但系统会先向用户展示改动清单并等待确认；被用户拒绝的工具不会执行。若写入被拒，请不要立刻原样重发同一次写入，改用对话正文给出建议或询问调整方向。`;
  }
  return `\n\n【当前权限模式：完全自主】工具调用会在收到后直接执行并回传结果。`;
}

export function partitionToolCalls(calls: ToolCallSpec[]): { readCalls: ToolCallSpec[]; writeCalls: ToolCallSpec[] } {
  const readCalls: ToolCallSpec[] = [];
  const writeCalls: ToolCallSpec[] = [];
  for (const c of calls) {
    // web_search 属于联网只读查询，不修改工作台，归入只读通道（实际是否联网由侧边栏独立开关与异步执行器把关）
    if (isReadToolName(c.name) || isWebSearchToolCall(c.name)) readCalls.push(c);
    else writeCalls.push(c);
  }
  return { readCalls, writeCalls };
}

export function buildBlockedWriteLogs(calls: ToolCallSpec[]): ToolRunLog[] {
  return calls.map((c) => ({
    name: c.name,
    ok: false,
    kind: 'write' as const,
    summary: '已拦截（仅读取模式）',
    result: `当前权限为「仅读取」：${c.name} 属于写入/跳转工具，系统未执行、工作台未发生任何修改。请改用正文给出建议文本或提醒用户切换权限。`,
  }));
}

export function buildUserRejectedLogs(): ToolRunLog[] {
  return [{
    name: 'user_permission_confirm',
    ok: false,
    kind: 'write' as const,
    summary: '用户拒绝了本次写入',
    result: '用户在确认卡片中拒绝了本批写入/跳转操作（工作台未做任何修改）。请勿原样重复发起同一写入；请询问用户想调整什么，或先在对话里给出完整方案供用户复制。',
  }];
}

export interface DryRunItem {
  summary: string;
  detail: string;
  ok: boolean;
}

export interface DryRunPreview {
  writeCount: number;
  changedLabels: string[];
  items: DryRunItem[];
}

const FIELD_PREVIEW_LABELS: Record<string, string> = {
  ironRules: '大纲铁律', spoilerLines: '边界线', premiseSummary: '立项骨架', volumeOutline: '本卷走法',
  worldOverview: '世界总纲', worldTaboos: '世界铁律', draftInitial: 'AI 初稿', draftEdited: '修改稿',
  chapterTask: '本章任务', chapterNum: '章号', bookTitle: '书名', seedIdea: '点子种子',
};

/** 对写操作做一次纯函数「模拟预演」，生成给人看的改动清单（绝不修改外部状态） */
export function buildDryRunPreview(project: CreativeProject, writeCalls: ToolCallSpec[]): DryRunPreview {
  const dry = executeProjectTools(project, writeCalls, undefined);
  const changedKeys = diffSnapshotKeys(extractSnapshotPayload(project), extractSnapshotPayload(dry.nextProject));
  const changedLabels = changedKeys.map((k) => SECTION_LABELS[k as SnapshotSectionKey] || k);

  const items: DryRunItem[] = [];
  for (const call of writeCalls) {
    const log = dry.logs.find((l) => l.name === call.name);
    const a = call.args || {};
    let detail = log ? log.result.slice(0, 220) : '';
    if (call.name === 'update_fields') {
      const fields = (a.fields && typeof a.fields === 'object' ? a.fields : a) as Record<string, unknown>;
      const parts: string[] = [];
      for (const [k, v] of Object.entries(fields)) {
        if (k === 'mode' || k === 'fields' || v === undefined) continue;
        const label = FIELD_PREVIEW_LABELS[k] || k;
        const s = String(v).replace(/\s+/g, ' ').trim();
        parts.push(`${label} ← 「${s.slice(0, 46)}${s.length > 46 ? '…' : ''}」`);
      }
      if (parts.length) detail = `${String(a.mode || 'set') === 'append' ? '追加' : '写入'}：${parts.join('；')}`;
    }
    items.push({ summary: log ? log.summary : call.name, detail, ok: log ? log.ok : true });
  }
  return { writeCount: writeCalls.length, changedLabels, items };
}
