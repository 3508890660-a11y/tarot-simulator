import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { HardDriveDownload, CheckCircle2, AlertTriangle, RefreshCw, ShieldCheck, Database, Upload } from 'lucide-react';
import {
  getStorageStatus, initPersistentStorage, refreshQuotaEstimate, retryStorageSave, subscribeStorageStatus,
} from '@/lib/persistentStore';
import { formatBytes, isQuotaCritical } from '@/lib/backup';
import { MobileSyncPanel } from './MobileSyncPanel';
import { UpdatePanel } from './UpdatePanel';

interface Props {
  onExportFullBackup: () => void;
  /** 读取备份文件 JSON 文本并执行恢复，返回展示给用户的提示文案（失败抛出 Error） */
  onImportFullBackup?: (text: string) => string | Promise<string>;
  /** 生成当前完整书架与记录的全量备份文本（用于直接推送给手机，不触发下载） */
  onBuildFullBackupText?: () => string;
}

/** 顶栏「保存状态」徽标 + 下拉详情；当发生存储降级/失败时额外提供全局横幅 */
export const StorageStatusBadge: React.FC<Props> = ({ onExportFullBackup, onImportFullBackup, onBuildFullBackupText }) => {
  const status = useSyncExternalStore(subscribeStorageStatus, getStorageStatus);
  const [open, setOpen] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [importMsg, setImportMsg] = useState('');
  const [importError, setImportError] = useState(false);
  const [confirmText, setConfirmText] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    initPersistentStorage();
    refreshQuotaEstimate(true);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const handleRetry = async () => {
    setRetrying(true);
    await retryStorageSave();
    setRetrying(false);
  };

  const saving = status.pendingCount > 0 || status.phase === 'booting';
  const isError = status.phase === 'error';
  const isDegraded = status.phase === 'degraded';
  const ratio = status.usageBytes !== null && status.quotaBytes ? Math.min(100, (status.usageBytes / status.quotaBytes) * 100) : null;
  const quotaCritical = isQuotaCritical(status.usageBytes, status.quotaBytes);

  return (
    <div ref={boxRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label="查看本地保存状态与空间"
        title={isError ? '保存失败：点击查看并立即导出备份' : isDegraded ? '存储降级提醒：点击查看详情' : '自动保存状态（IndexedDB 大容量本地存储）'}
        className={`flex h-10 items-center gap-1.5 rounded-full border px-2.5 text-xs transition sm:px-3 ${
          isError
            ? 'border-[#e06c5b] bg-[#3a1712] text-[#ffb4a8]'
            : isDegraded
              ? 'border-[#d4af61]/70 bg-[#2c2310] text-[#f5d88b]'
              : 'border-[#d1aa5e]/25 text-[#bfb399] hover:border-[#d4af61]/60 hover:text-[#f3e4bf]'
        }`}
      >
        {isError ? <AlertTriangle size={13} /> : isDegraded ? <AlertTriangle size={13} /> : <CheckCircle2 size={13} className={saving ? 'text-[#c8a55d]' : 'text-[#8fd3c8]'} />}
        <span className="hidden md:inline">{isError ? '保存失败' : isDegraded ? '存储降级' : saving ? '保存中…' : '已保存'}</span>
      </button>

      {open && (
        <div className="absolute right-0 top-12 z-50 max-h-[calc(100vh-4rem)] w-[23rem] max-w-[calc(100vw-2rem)] space-y-3 overflow-y-auto rounded-2xl border border-[#d1aa5e]/35 bg-[#10201d] p-4 text-xs text-[#d8ccb2] shadow-2xl">
          <div className="flex items-center gap-2 font-semibold text-[#f3e4bf]">
            <Database size={14} className="text-[#8fd3c8]" /> 本地保存与防丢保护
          </div>
          <div className="space-y-1.5 leading-relaxed">
            <p>
              存储引擎：
              {status.backend === 'indexeddb'
                ? <span className="text-[#8fd3c8]">IndexedDB 大容量存储（可达数百 MB）</span>
                : status.backend === 'local-only'
                  ? <span className="text-[#f5d88b]">降级 localStorage（约 5~10 MB 上限）</span>
                  : <span className="text-[#c8a55d]">正在初始化…</span>}
            </p>
            <p>最近落盘：{status.lastSavedAt ? new Date(status.lastSavedAt).toLocaleTimeString('zh-CN', { hour12: false }) : '尚未写入'}</p>
          </div>

          {status.usageBytes !== null && status.quotaBytes !== null && (
            <div className="space-y-1">
              <div className="flex justify-between text-[11px] text-[#bfb399]">
                <span>浏览器存储占用</span>
                <span>{formatBytes(status.usageBytes)} / {formatBytes(status.quotaBytes)}</span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-black/40">
                <div className={`h-full rounded-full ${quotaCritical ? 'bg-[#e06c5b]' : 'bg-[#8fd3c8]'}`} style={{ width: `${Math.max(1, ratio || 0)}%` }} />
              </div>
            </div>
          )}

          {status.persisted !== null && (
            <p className="flex items-start gap-1.5 text-[11px] text-[#bfb399]">
              <ShieldCheck size={12} className="mt-0.5 shrink-0 text-[#8fd3c8]" />
              {status.persisted ? '已获浏览器持久化保护，不容易被系统自动清理。' : '浏览器未开启持久保护；清理浏览器数据仍会清空存档，建议定期导出备份。'}
            </p>
          )}

          {status.localMirrorFull && status.phase === 'ready' && (
            <p className="rounded-lg bg-[#8fd3c8]/10 px-2.5 py-2 text-[11px] leading-relaxed text-[#bfece2]">
              localStorage 镜像已满，但主数据已完整写入 IndexedDB 大容量存储，刷新不会丢失。
            </p>
          )}

          {status.lastError && (
            <p className={`rounded-lg px-2.5 py-2 text-[11px] leading-relaxed ${isError ? 'bg-[#e06c5b]/15 text-[#ffb4a8]' : 'bg-[#d4af61]/15 text-[#f5d88b]'}`}>
              {status.lastError}
            </p>
          )}

          <div className="flex flex-wrap gap-2 pt-1">
            <button
              type="button"
              onClick={() => { void handleRetry(); }}
              disabled={retrying}
              className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-[#d1aa5e]/35 px-2.5 py-1.5 text-xs text-[#f0d38d] hover:border-[#d4af61] disabled:opacity-50"
            >
              <RefreshCw size={12} className={retrying ? 'animate-spin' : ''} /> 立即保存
            </button>
            <button
              type="button"
              onClick={() => { onExportFullBackup(); }}
              className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-[#d4af61] px-2.5 py-1.5 text-xs font-semibold text-[#102220] hover:bg-[#e5c275]"
            >
              <HardDriveDownload size={12} /> 下载全量备份
            </button>
            {onImportFullBackup && (
              <>
                <input
                  ref={fileRef}
                  type="file"
                  accept=".json,application/json"
                  className="hidden"
                  aria-label="选择全量备份 JSON 文件"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (!f) return;
                    try {
                      const text = await f.text();
                      setImportMsg(''); setImportError(false);
                      setConfirmText(text);
                    } catch {
                      setImportError(true); setImportMsg('读取备份文件失败');
                    }
                  }}
                />
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-[#d1aa5e]/35 px-2.5 py-1.5 text-xs text-[#f0d38d] hover:border-[#d4af61]"
                >
                  <Upload size={12} /> 从备份恢复
                </button>
              </>
            )}
          </div>

          {confirmText !== null && onImportFullBackup && (
            <div className="space-y-2 rounded-xl border border-[#d4af61]/40 bg-[#d4af61]/10 p-2.5 text-[11px] leading-relaxed text-[#f5d88b]">
              <p>恢复会用备份文件覆盖当前书架{status.backend !== 'booting' ? '与占卜记录' : ''}（当前各书内容会先自动存为版本快照）。确认导入？</p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      const msg = await onImportFullBackup(confirmText);
                      setImportError(false); setImportMsg(msg); setConfirmText(null);
                    } catch (err) {
                      setImportError(true); setImportMsg(err instanceof Error ? err.message : '备份文件无法解析');
                    }
                  }}
                  className="cursor-pointer rounded bg-[#d4af61] px-2.5 py-1 font-semibold text-[#102220]"
                >
                  确认恢复
                </button>
                <button type="button" onClick={() => setConfirmText(null)} className="cursor-pointer rounded border border-white/20 px-2.5 py-1 text-[#d8ccb2]">取消</button>
              </div>
            </div>
          )}
          {importMsg && (
            <p className={`rounded-lg px-2.5 py-2 text-[11px] leading-relaxed ${importError ? 'bg-[#e06c5b]/15 text-[#ffb4a8]' : 'bg-[#8fd3c8]/15 text-[#bfece2]'}`}>{importMsg}</p>
          )}

          {onBuildFullBackupText && onImportFullBackup && (
            <MobileSyncPanel onBuildFullBackupText={onBuildFullBackupText} onImportFullBackup={onImportFullBackup} />
          )}

          <UpdatePanel />
        </div>
      )}
    </div>
  );
};

/** 存储降级或失败时的页面顶部醒目提示条（仅在异常时渲染） */
export const StorageAlertBanner: React.FC<Props> = ({ onExportFullBackup }) => {
  const status = useSyncExternalStore(subscribeStorageStatus, getStorageStatus);
  if (status.phase !== 'error' && status.phase !== 'degraded') return null;
  const isError = status.phase === 'error';
  return (
    <div
      role="alert"
      data-storage-alert={status.phase}
      className={`border-b px-4 py-2.5 text-xs sm:px-6 ${isError ? 'border-[#e06c5b]/50 bg-[#3a1712] text-[#ffd0c8]' : 'border-[#d4af61]/40 bg-[#2c2310] text-[#f5d88b]'}`}
    >
      <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3">
        <span className="flex items-center gap-2 leading-relaxed">
          <AlertTriangle size={14} className="shrink-0" />
          {status.lastError || (isError ? '本地保存失败，请立即导出备份。' : '本地存储处于降级模式，建议导出备份。')}
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => { void retryStorageSave(); }}
            className="cursor-pointer rounded-lg border border-current/40 px-2.5 py-1 text-xs hover:bg-white/10"
          >
            重试保存
          </button>
          <button
            type="button"
            onClick={onExportFullBackup}
            className="cursor-pointer rounded-lg bg-[#d4af61] px-3 py-1 font-semibold text-[#102220] hover:bg-[#e5c275]"
          >
            下载全量紧急备份
          </button>
        </div>
      </div>
    </div>
  );
};
