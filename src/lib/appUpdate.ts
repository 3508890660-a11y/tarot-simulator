/**
 * GitHub 自动更新客户端模块：
 * - 检查更新：优先走本地 Node 更新桥 /api/app-update/check（服务端原生 https 直连，不受浏览器系统代理影响）；
 *   纯静态托管时回退到浏览器直连 GitHub REST API（支持 CORS）。
 * - 拉取并替换更新：本地服务器支持更新桥时，服务端下载 Release 的 astal-tarot-*.zip 并安全热替换静态资源；
 *   完成后只提示用户「刷新页面生效」，绝不自动刷新打断正在写作的内容。
 */
export const APP_VERSION = typeof __APP_VERSION__ !== 'undefined' && __APP_VERSION__ ? __APP_VERSION__ : '0.0.0';
export const APP_GITHUB_REPO = typeof __APP_GITHUB_REPO__ !== 'undefined' && __APP_GITHUB_REPO__ ? __APP_GITHUB_REPO__ : '3508890660-a11y/tarot-simulator';

export interface ReleaseInfo {
  currentVersion: string;
  latestTag: string;
  version: string;
  hasUpdate: boolean;
  name: string;
  body: string;
  htmlUrl: string;
  publishedAt: string | null;
  zipAssetUrl: string | null;
  zipAssetName: string | null;
  repo: string;
}

export interface UpdateTaskState {
  phase: 'idle' | 'downloading' | 'verifying' | 'swapping' | 'done' | 'error';
  message: string;
  startedAt: string | null;
  finishedAt: string | null;
  targetTag: string | null;
}

export interface ServerUpdateStatus {
  ok: boolean;
  currentVersion: string;
  task: UpdateTaskState;
  backupAvailable: boolean;
}

export function compareVersions(a: string, b: string): number {
  const clean = (s: string) => s.trim().replace(/^v/i, '').split('-')[0].split('.').map((x) => parseInt(x, 10) || 0);
  const pa = clean(a), pb = clean(b);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] || 0, y = pb[i] || 0;
    if (x !== y) return x > y ? 1 : -1;
  }
  return 0;
}

export function computeHasUpdate(currentVersion: string, latestTag: string): boolean {
  const tagVer = latestTag.trim().replace(/^v/i, '');
  if (!/^\d+(\.\d+)*$/.test(tagVer)) return false;
  return compareVersions(tagVer, currentVersion) > 0;
}

/** 探测本地 Node 服务是否挂载了在线更新器（纯静态托管返回 supported=false） */
export async function probeServerUpdater(signal?: AbortSignal): Promise<{ supported: boolean; status: ServerUpdateStatus | null }> {
  try {
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), 4000);
    const onAbort = () => ctrl.abort();
    signal?.addEventListener('abort', onAbort, { once: true });
    try {
      const res = await fetch('/api/app-update/status', { method: 'GET', signal: ctrl.signal, cache: 'no-store' });
      if (!res.ok) return { supported: false, status: null };
      const j = await res.json() as ServerUpdateStatus;
      if (!j || j.ok !== true || !j.task || typeof j.currentVersion !== 'string') return { supported: false, status: null };
      return { supported: true, status: j };
    } finally {
      window.clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    }
  } catch {
    return { supported: false, status: null };
  }
}

export function normalizeGithubReleaseJson(data: Record<string, unknown>, currentVersion: string, repo: string): ReleaseInfo {
  const tag = String(data.tag_name || '').trim();
  const assets = Array.isArray(data.assets) ? data.assets as { name?: string; browser_download_url?: string }[] : [];
  const zipAsset = assets.find((a) => /^astral-tarot-.*\.zip$/i.test(a.name || '')) || assets.find((a) => /\.zip$/i.test(a.name || '') && !/source/i.test(a.name || ''));
  return {
    currentVersion,
    latestTag: tag || 'unknown',
    version: tag.replace(/^v/i, ''),
    hasUpdate: computeHasUpdate(currentVersion, tag),
    name: String(data.name || tag),
    body: String(data.body || '').slice(0, 6000),
    htmlUrl: String(data.html_url || `https://github.com/${repo}/releases`),
    publishedAt: typeof data.published_at === 'string' ? data.published_at : null,
    zipAssetUrl: zipAsset?.browser_download_url || null,
    zipAssetName: zipAsset?.name || null,
    repo,
  };
}

/** 浏览器直连 GitHub REST API 检查最新 release（纯静态托管回退路径） */
export async function fetchGithubLatestDirect(repo: string, currentVersion: string, signal?: AbortSignal): Promise<ReleaseInfo> {
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)) throw new Error('仓库名格式不正确');
  const res = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
    method: 'GET',
    headers: { Accept: 'application/vnd.github+json' },
    signal,
  });
  if (res.status === 403 || res.status === 429) throw new Error('GitHub API 访问频次达到上限，请稍后再试（可稍后点检查更新）');
  if (!res.ok) throw new Error(`GitHub 返回 HTTP ${res.status}`);
  const data = await res.json() as Record<string, unknown>;
  return normalizeGithubReleaseJson(data, currentVersion, repo);
}

/** 通过本地服务器检查 GitHub 更新 */
export async function fetchServerCheck(repo?: string, signal?: AbortSignal): Promise<ReleaseInfo> {
  const res = await fetch('/api/app-update/check', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(repo ? { repo } : {}),
    signal,
  });
  const j = await res.json() as { ok: boolean; result?: ReleaseInfo; error?: string };
  if (!res.ok || !j.ok || !j.result) throw new Error(j.error || `检查更新失败（HTTP ${res.status}）`);
  return j.result;
}

export async function startServerApply(assetUrl: string, tag: string): Promise<void> {
  const res = await fetch('/api/app-update/apply', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ assetUrl, tag }),
  });
  const j = await res.json() as { ok?: boolean; error?: string };
  if (!res.ok || !j.ok) throw new Error(j.error || `启动更新失败（HTTP ${res.status}）`);
}

export async function fetchServerUpdateStatus(): Promise<ServerUpdateStatus> {
  const res = await fetch('/api/app-update/status', { method: 'GET', cache: 'no-store' });
  if (!res.ok) throw new Error(`读取更新状态失败（HTTP ${res.status}）`);
  return res.json() as Promise<ServerUpdateStatus>;
}

export async function rollbackServerUpdate(): Promise<string> {
  const res = await fetch('/api/app-update/rollback', { method: 'POST' });
  const j = await res.json() as { ok?: boolean; message?: string; error?: string };
  if (!res.ok || !j.ok) throw new Error(j.message || j.error || '回滚失败');
  return j.message || '已回滚到更新前版本';
}

/** 清理 PWA 离线缓存并带时间戳参数刷新，保证拿到新版的 index.html 与静态资源 */
export async function reloadAppHard(): Promise<void> {
  try {
    if ('caches' in window) {
      const keys = await window.caches.keys();
      await Promise.all(keys.filter((k) => k.startsWith('astral-mobile-shell')).map((k) => window.caches.delete(k)));
    }
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.unregister()));
    }
  } catch { /* 缓存清理失败不阻塞刷新 */ }
  const u = new URL(window.location.href);
  u.searchParams.set('_v', String(Date.now()));
  window.location.replace(u.toString());
}
