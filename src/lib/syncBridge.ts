/**
 * 手机端 ↔ Web 端 局域网同步客户端与二维码工具（纯函数 + fetch，无 React 依赖）：
 * - serverUrl 为空字符串时表示「同源访问」（手机通过电脑局域网地址打开 /mobile/ 页面时默认同源，无需手填 IP）；
 * - 两个方向信箱：web-to-mobile（电脑 → 手机）、mobile-to-web（手机 → 电脑）。
 */
import qrcode from 'qrcode-generator';

export type SyncBox = 'web-to-mobile' | 'mobile-to-web';
export const WEB_TO_MOBILE: SyncBox = 'web-to-mobile';
export const MOBILE_TO_WEB: SyncBox = 'mobile-to-web';

export interface SyncBoxMeta {
  box: SyncBox;
  rev: number;
  updatedAt: string;
  fromLabel: string;
  bytes: number;
}

export interface MobileSyncStatusResponse {
  ok: boolean;
  boxes: { 'web-to-mobile': SyncBoxMeta | null; 'mobile-to-web': SyncBoxMeta | null };
}

export interface MobileSyncInfoResponse extends MobileSyncStatusResponse {
  service: string;
  version: number;
  lanAddresses: string[];
}

export interface PullSyncResponse {
  ok: boolean;
  meta: SyncBoxMeta;
  backupText: string;
}

/** 规范化用户输入的服务器地址：空串保持同源；无协议自动补 http://；去掉末尾斜杠与多余路径 */
export function normalizeServerUrl(raw: string): string {
  const t = String(raw || '').trim();
  if (!t) return '';
  const s = /^https?:\/\//i.test(t) ? t : `http://${t}`;
  // 去掉用户误粘贴的 /mobile 或 / 后缀路径（保留协议、主机与端口）
  try {
    const u = new URL(s);
    return `${u.protocol}//${u.host}`;
  } catch {
    return s.replace(/\/+$/, '');
  }
}

export function buildSyncApiUrl(serverUrl: string, endpoint: string): string {
  const base = normalizeServerUrl(serverUrl);
  const ep = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
  return `${base}${ep}`;
}

async function parseJsonResponse<T>(res: Response): Promise<T> {
  const text = await res.text();
  let data: unknown = null;
  try { data = JSON.parse(text); } catch { throw new Error(`同步服务返回非 JSON 内容（HTTP ${res.status}）`); }
  if (!res.ok || !(data as { ok?: boolean })?.ok) {
    const msg = (data as { error?: string })?.error || `HTTP ${res.status}`;
    throw new Error(msg);
  }
  return data as T;
}

export async function fetchSyncInfo(serverUrl: string, signal?: AbortSignal): Promise<MobileSyncInfoResponse> {
  const res = await fetch(buildSyncApiUrl(serverUrl, '/api/mobile-sync/info'), { method: 'GET', signal });
  return parseJsonResponse<MobileSyncInfoResponse>(res);
}

export async function fetchSyncStatus(serverUrl: string, signal?: AbortSignal): Promise<MobileSyncStatusResponse> {
  const res = await fetch(buildSyncApiUrl(serverUrl, '/api/mobile-sync/status'), { method: 'GET', signal });
  return parseJsonResponse<MobileSyncStatusResponse>(res);
}

export async function pushSyncBackup(serverUrl: string, box: SyncBox, backupText: string, fromLabel: string, signal?: AbortSignal): Promise<SyncBoxMeta> {
  const res = await fetch(buildSyncApiUrl(serverUrl, '/api/mobile-sync/push'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ box, backupText, fromLabel }),
    signal,
  });
  const j = await parseJsonResponse<{ ok: boolean; meta: SyncBoxMeta }>(res);
  return j.meta;
}

export async function pullSyncBackup(serverUrl: string, box: SyncBox, signal?: AbortSignal): Promise<PullSyncResponse> {
  const res = await fetch(buildSyncApiUrl(serverUrl, `/api/mobile-sync/pull?box=${encodeURIComponent(box)}`), { method: 'GET', signal });
  return parseJsonResponse<PullSyncResponse>(res);
}

/** 用纯 JS 二维码生成器生成内联 SVG 字符串（不依赖 DOM，可安全直接插入 innerHTML 或 dangerouslySetInnerHTML） */
export function qrSvgMarkup(text: string, sizePx = 168): string {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  const quiet = 3;
  const total = n + quiet * 2;
  let path = '';
  for (let r = 0; r < n; r++) {
    let c = 0;
    while (c < n) {
      if (!qr.isDark(r, c)) { c++; continue; }
      let end = c;
      while (end < n && qr.isDark(r, end)) end++;
      path += `M${c + quiet},${r + quiet}h${end - c}v1h-${end - c}z`;
      c = end;
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" width="${sizePx}" height="${sizePx}" shape-rendering="crispEdges" aria-label="二维码"><rect width="100%" height="100%" fill="#f8f3e3"/><path d="${path}" fill="#102220"/></svg>`;
}
