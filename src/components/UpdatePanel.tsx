import React, { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw, DownloadCloud, CheckCircle2, AlertTriangle, ExternalLink, RotateCcw, History } from 'lucide-react';
import {
  APP_VERSION, APP_GITHUB_REPO, probeServerUpdater, fetchServerCheck, fetchGithubLatestDirect,
  startServerApply, fetchServerUpdateStatus, rollbackServerUpdate, reloadAppHard,
  type ReleaseInfo,
} from '@/lib/appUpdate';
import { useLocalStorage } from '@/hooks/useLocalStorage';

const AUTO_CHECK_INTERVAL = 12 * 60 * 60 * 1000; // 自动检查最多每 12 小时一次，保护 GitHub API 免费额度

interface Props {
  notice?: (msg: string) => void;
}

export const UpdatePanel: React.FC<Props> = ({ notice }) => {
  const [autoCheck, setAutoCheck] = useLocalStorage<boolean>('astral-update-auto-check', true);
  const [autoApply, setAutoApply] = useLocalStorage<boolean>('astral-update-auto-apply', false);
  const [lastCheckedAt, setLastCheckedAt] = useLocalStorage<string>('astral-update-last-checked-at', '');
  const [lastTag, setLastTag] = useLocalStorage<string>('astral-update-last-tag', '');

  const [serverSupported, setServerSupported] = useState<boolean | null>(null);
  const [serverVersion, setServerVersion] = useState<string>(APP_VERSION);
  const [backupAvailable, setBackupAvailable] = useState(false);
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState<ReleaseInfo | null>(null);
  const [applying, setApplying] = useState(false);
  const [phaseLabel, setPhaseLabel] = useState('');
  const [readyReload, setReadyReload] = useState(false);
  const [errorText, setErrorText] = useState('');
  const [showNotes, setShowNotes] = useState(false);
  const autoApplyTriggeredRef = useRef<string>('');

  const applyServerStatus = useCallback((s: { currentVersion: string; task: { phase: string; message: string; targetTag?: string | null }; backupAvailable: boolean }) => {
    setServerVersion(s.currentVersion || APP_VERSION);
    setBackupAvailable(Boolean(s.backupAvailable));
    if (s.task) {
      setPhaseLabel(s.task.message || '');
      if (s.task.phase === 'done' && s.task.targetTag) {
        setApplying(false);
        setReadyReload(true);
      } else if (s.task.phase === 'error') {
        setApplying(false);
        setErrorText(s.task.message);
      } else if (['downloading', 'verifying', 'swapping'].includes(s.task.phase)) {
        setApplying(true);
      }
    }
  }, []);

  // 初次探测服务器更新桥能力
  useEffect(() => {
    const ctrl = new AbortController();
    void probeServerUpdater(ctrl.signal).then(({ supported, status }) => {
      setServerSupported(supported);
      if (status) {
        applyServerStatus(status);
        if (status.task.phase === 'done' && status.task.targetTag) setReadyReload(true);
      }
    });
    return () => ctrl.abort();
  }, [applyServerStatus]);

  const runCheck = useCallback(async (manual: boolean) => {
    if (checking || applying) return;
    setChecking(true);
    setErrorText('');
    try {
      let info: ReleaseInfo;
      if (serverSupported) {
        info = await fetchServerCheck(APP_GITHUB_REPO);
      } else {
        info = await fetchGithubLatestDirect(APP_GITHUB_REPO, serverVersion);
      }
      setResult(info);
      setLastCheckedAt(new Date().toISOString());
      setLastTag(info.latestTag);
      if (!info.hasUpdate) setReadyReload(false);
      if (manual) notice?.(info.hasUpdate ? `发现新版本 ${info.latestTag}！` : `当前已是最新版本（${info.latestTag}）`);
    } catch (e) {
      setErrorText(e instanceof Error ? e.message : '检查更新失败');
    } finally {
      setChecking(false);
    }
  }, [checking, applying, serverSupported, serverVersion, setLastCheckedAt, setLastTag, notice]);

  // 自动检查：开启且距上次检查超过 12 小时才触发一次
  useEffect(() => {
    if (serverSupported === null || !autoCheck || checking) return;
    const last = lastCheckedAt ? Date.parse(lastCheckedAt) : 0;
    if (Date.now() - last < AUTO_CHECK_INTERVAL) return;
    const t = window.setTimeout(() => { void runCheck(false); }, 1500);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [serverSupported, autoCheck]);

  // 拉取更新后轮询服务端任务状态
  useEffect(() => {
    if (!applying || !serverSupported) return;
    let stopped = false;
    const timer = window.setInterval(async () => {
      try {
        const s = await fetchServerUpdateStatus();
        if (stopped) return;
        applyServerStatus(s);
      } catch { /* 单次轮询失败忽略 */ }
    }, 1000);
    return () => { stopped = true; window.clearInterval(timer); };
  }, [applying, serverSupported, applyServerStatus]);

  const startPullUpdate = useCallback(async () => {
    if (!result || applying || !serverSupported) return;
    if (!result.zipAssetUrl) {
      setErrorText('该 GitHub Release 尚未附带可在线更新的 astal-tarot-*.zip 静态压缩包，请稍等打包完成后重试或手动下载发布包。');
      return;
    }
    setApplying(true); setReadyReload(false); setErrorText(''); setPhaseLabel('正在启动更新任务…');
    try {
      await startServerApply(result.zipAssetUrl, result.latestTag);
    } catch (e) {
      setApplying(false);
      setErrorText(e instanceof Error ? e.message : '启动更新失败');
    }
  }, [result, applying, serverSupported]);

  // 自动拉取更新：开关开启且有新版本时自动拉取一次（按 tag 去重），完成后仍由人确认刷新
  useEffect(() => {
    if (!autoApply || !result?.hasUpdate || !serverSupported || applying || readyReload) return;
    if (autoApplyTriggeredRef.current === result.latestTag) return;
    autoApplyTriggeredRef.current = result.latestTag;
    void startPullUpdate();
  }, [autoApply, result?.hasUpdate, result?.latestTag, serverSupported, applying, readyReload, startPullUpdate]);

  const currentVerDisplay = serverSupported ? serverVersion : APP_VERSION;
  const busy = checking || applying;

  return (
    <div className="space-y-3 rounded-xl border border-[#d4af61]/25 bg-[#0b1b18] p-3" data-update-panel data-server-updater={serverSupported === null ? 'probing' : String(serverSupported)}>
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5 font-semibold text-[#f3e4bf]">
          <DownloadCloud size={14} className="text-[#8fd3c8]" /> 在线更新（GitHub 仓库）
        </div>
        <span className="text-[11px] text-[#bfb399]" data-update-current-version>当前 v{currentVerDisplay}</span>
      </div>

      <div className="space-y-1.5 text-[11px] leading-relaxed text-[#d8ccb2]">
        <label className="flex cursor-pointer items-center gap-2">
          <input type="checkbox" checked={autoCheck} onChange={(e) => setAutoCheck(e.target.checked)} aria-label="开关自动检查更新" className="accent-[#8fd3c8]" />
          <span>自动检查更新（每 12 小时一次，只读 GitHub Release 信息）</span>
        </label>
        <label className="flex cursor-pointer items-center gap-2" title="开启后检测到新版本会自动下载并替换服务器前端文件；完成后仍需你手动点刷新生效，绝不自动刷新打断写作">
          <input type="checkbox" checked={autoApply} onChange={(e) => setAutoApply(e.target.checked)} aria-label="开关自动拉取更新" className="accent-[#d4af61]" />
          <span>自动拉取并安装更新（<b className="text-[#f0d38d]">默认关闭</b>；完成后仍需手动确认刷新）</span>
        </label>
      </div>

      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy} onClick={() => void runCheck(true)} aria-label="检查 GitHub 最新版本" className="inline-flex items-center gap-1 rounded-lg border border-[#d4af61]/45 px-2.5 py-1.5 text-[11px] font-semibold text-[#f0d38d] hover:border-[#d4af61] disabled:opacity-50">
          <RefreshCw size={12} className={checking ? 'animate-spin' : ''} /> {checking ? '检查中…' : '检查更新'}
        </button>

        {serverSupported && result?.hasUpdate && !readyReload && (
          <button type="button" disabled={busy} onClick={() => void startPullUpdate()} aria-label="立即从 GitHub 拉取更新" className="inline-flex items-center gap-1 rounded-lg bg-[#d4af61] px-2.5 py-1.5 text-[11px] font-bold text-[#102220] hover:bg-[#e5c275] disabled:opacity-50">
            <DownloadCloud size={12} /> {applying ? '拉取中…' : `立即拉取更新 ${result.latestTag}`}
          </button>
        )}

        {readyReload && (
          <button type="button" onClick={() => void reloadAppHard()} aria-label="应用更新后刷新页面" className="inline-flex items-center gap-1 rounded-lg bg-[#8fd3c8] px-3 py-1.5 text-[11px] font-bold text-[#102220]">
            <CheckCircle2 size={12} /> 立即刷新生效（请已保存内容）
          </button>
        )}

        {serverSupported && backupAvailable && !applying && (
          <button
            type="button"
            aria-label="回滚上次在线更新"
            onClick={async () => {
              try {
                const msg = await rollbackServerUpdate();
                setReadyReload(true); setErrorText('');
                setPhaseLabel(msg);
              } catch (e) { setErrorText(e instanceof Error ? e.message : '回滚失败'); }
            }}
            className="inline-flex items-center gap-1 rounded-lg border border-white/15 px-2 py-1 text-[11px] text-[#bfb399]"
          >
            <RotateCcw size={11} /> 回滚上次更新
          </button>
        )}

        <a href={result?.htmlUrl || `https://github.com/${APP_GITHUB_REPO}/releases`} target="_blank" rel="noopener noreferrer" aria-label="打开 GitHub Release 页面" className="inline-flex items-center gap-1 rounded-lg border border-white/15 px-2 py-1.5 text-[11px] text-[#8fd3c8]">
          <ExternalLink size={11} /> Release 页
        </a>
      </div>

      {/* 状态说明 */}
      {serverSupported === false && result?.hasUpdate && (
        <p className="rounded-lg bg-[#d4af61]/10 px-2.5 py-1.5 text-[11px] leading-relaxed text-[#f5d88b]">
          当前环境是纯静态托管（未挂载本地更新桥），不能由浏览器直接改写服务器文件。若这是手机原生 APK，请点击右侧「Release 页」下载新版 APK 覆盖安装；若是本地解压发布的旧包，下载最新 zip 解压替换即可（浏览器里的书稿数据保留在本机不受影响）。
        </p>
      )}

      {result && (
        <div className="space-y-1.5 rounded-lg bg-[#0f2621] p-2.5 text-[11px]" data-update-check-result>
          {result.hasUpdate ? (
            <p className="flex items-center gap-1 font-semibold text-[#f0d38d]"><AlertTriangle size={12} /> 发现新版本 {result.latestTag}（当前 v{result.currentVersion}）</p>
          ) : (
            <p className="flex items-center gap-1 text-[#b4f0cf]"><CheckCircle2 size={12} /> 已是最新版本（{result.latestTag}）</p>
          )}
          <div className="flex items-center justify-between text-[#bfb399]">
            <span className="flex items-center gap-1"><History size={10} /> {lastCheckedAt ? new Date(lastCheckedAt).toLocaleString('zh-CN', { hour12: false }) : ''}{lastTag ? ` · 最近标签 ${lastTag}` : ''}</span>
            {result.body.trim() && (
              <button type="button" onClick={() => setShowNotes((v) => !v)} className="text-[#8fd3c8] underline">{showNotes ? '收起日志' : '更新日志'}</button>
            )}
          </div>
          {showNotes && <pre className="max-h-40 overflow-y-auto whitespace-pre-wrap rounded bg-black/30 p-2 font-sans text-[10px] leading-relaxed text-[#d8ccb2]">{result.body}</pre>}
          {!result.zipAssetUrl && result.hasUpdate && <p className="text-[10px] text-[#f5d88b]">提示：该版本尚未附带可自动拉取的 astal-tarot-*.zip 静态包。</p>}
        </div>
      )}

      {phaseLabel && !errorText && (
        <p className={`rounded-lg px-2.5 py-1.5 text-[11px] leading-relaxed ${readyReload ? 'bg-[#8fd3c8]/15 text-[#bfece2]' : 'bg-white/5 text-[#d8ccb2]'}`} data-update-task-phase>{phaseLabel}</p>
      )}
      {errorText && <p className="rounded-lg bg-[#e06c5b]/15 px-2.5 py-1.5 text-[11px] leading-relaxed text-[#ffb4a8]" role="alert">{errorText}</p>}
    </div>
  );
};
