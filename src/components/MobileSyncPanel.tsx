import React, { useCallback, useEffect, useState } from 'react';
import { Smartphone, QrCode, UploadCloud, DownloadCloud, RefreshCw, Copy } from 'lucide-react';
import {
  fetchSyncInfo, pushSyncBackup, pullSyncBackup, qrSvgMarkup,
  WEB_TO_MOBILE, MOBILE_TO_WEB,
  type MobileSyncInfoResponse,
} from '@/lib/syncBridge';
import { formatBytes } from '@/lib/backup';

interface Props {
  onBuildFullBackupText: () => string;
  onImportFullBackup: (text: string) => string | Promise<string>;
}

function buildPhoneUrl(info: MobileSyncInfoResponse | null): string {
  if (typeof window === 'undefined') return '';
  const host = window.location.hostname;
  const isLocalLoop = host === 'localhost' || host === '127.0.0.1' || host === '::1';
  const picked = isLocalLoop && info?.lanAddresses?.length ? info.lanAddresses[0] : host;
  const port = window.location.port ? `:${window.location.port}` : '';
  return `${window.location.protocol}//${picked}${port}/mobile/`;
}

/** 电脑端「保存状态」弹窗内的「与手机端互传」面板：扫码入口 + 双向信箱推送与确认接收 */
export const MobileSyncPanel: React.FC<Props> = ({ onBuildFullBackupText, onImportFullBackup }) => {
  const [info, setInfo] = useState<MobileSyncInfoResponse | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [busy, setBusy] = useState<'push' | 'pull' | null>(null);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const refresh = useCallback(async () => {
    try {
      const data = await fetchSyncInfo('');
      setInfo(data);
      setUnavailable(false);
    } catch {
      setUnavailable(true);
    }
  }, []);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => { void refresh(); }, 5000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  const phoneUrl = buildPhoneUrl(info);
  const mobileInbox = info?.boxes?.[MOBILE_TO_WEB] || null;

  const handlePush = async () => {
    setBusy('push'); setErr(''); setMsg('');
    try {
      const meta = await pushSyncBackup('', WEB_TO_MOBILE, onBuildFullBackupText(), '电脑 Web 端');
      setMsg(`已推送到「电脑 → 手机」信箱（第 ${meta.rev} 版）。手机端「互通」页点「从电脑拉取数据到手机」即可拉取。`);
      await refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : '推送失败');
    } finally { setBusy(null); }
  };

  const handleReceive = async () => {
    setBusy('pull'); setErr(''); setMsg('');
    try {
      const res = await pullSyncBackup('', MOBILE_TO_WEB);
      const resultMsg = await onImportFullBackup(res.backupText);
      setMsg(`已接收手机推送：${resultMsg}`);
      await refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : '接收失败');
    } finally { setBusy(null); }
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(phoneUrl);
      setMsg('手机端地址已复制，可发到微信/QQ 后用手机打开');
    } catch {
      setMsg(`请手动输入地址：${phoneUrl}`);
    }
  };

  return (
    <div className="space-y-2.5 rounded-xl border border-[#8fd3c8]/25 bg-[#0b1b18] p-3" data-mobile-sync-panel>
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-1.5 font-semibold text-[#f3e4bf]">
          <Smartphone size={13} className="text-[#8fd3c8]" /> 与手机端互传
        </span>
        <button
          type="button"
          onClick={() => void refresh()}
          title="刷新同步信箱状态"
          aria-label="刷新手机互传状态"
          className="text-[#8fd3c8] hover:text-[#f0d38d]"
        >
          <RefreshCw size={12} />
        </button>
      </div>

      {unavailable ? (
        <p className="text-[11px] leading-relaxed text-[#bfb399]">
          当前服务未挂载局域网同步接口。请用 <code className="text-[#f0d38d]">npm run dev</code> 或发布包里的启动脚本打开，即可扫码互通；也可直接用上方「下载全量备份 / 从备份恢复」文件互传。
        </p>
      ) : (
        <>
          <div className="flex items-center gap-3">
            <div
              className="shrink-0 overflow-hidden rounded-lg border border-[#d1aa5e]/30"
              data-testid="web-mobile-qrcode"
              dangerouslySetInnerHTML={{ __html: phoneUrl ? qrSvgMarkup(phoneUrl, 104) : '' }}
            />
            <div className="min-w-0 space-y-1.5 text-[11px] leading-relaxed text-[#bfb399]">
              <p className="flex items-center gap-1 text-[#e8d5a2]"><QrCode size={11} /> 手机连同一 Wi-Fi 扫码</p>
              <p className="break-all text-[#8fd3c8]" data-mobile-lan-url>{phoneUrl || '正在获取地址…'}</p>
              <button
                type="button"
                onClick={handleCopy}
                aria-label="复制手机端局域网地址"
                className="inline-flex items-center gap-1 rounded border border-[#d1aa5e]/35 px-2 py-1 text-[11px] text-[#f0d38d] hover:border-[#d4af61]"
              >
                <Copy size={11} /> 复制地址
              </button>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void handlePush()}
              aria-label="推送电脑数据给手机"
              className="inline-flex items-center gap-1 rounded-lg bg-[#8fd3c8] px-2.5 py-1.5 text-[11px] font-semibold text-[#102220] hover:bg-[#a6e6dc] disabled:opacity-50"
            >
              <UploadCloud size={12} /> {busy === 'push' ? '推送中…' : '推送给手机'}
            </button>
            {mobileInbox && (
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void handleReceive()}
                aria-label="接收手机推送的数据"
                className="inline-flex items-center gap-1 rounded-lg bg-[#d4af61] px-2.5 py-1.5 text-[11px] font-semibold text-[#102220] hover:bg-[#e5c275] disabled:opacity-50"
              >
                <DownloadCloud size={12} /> {busy === 'pull' ? '接收中…' : `接收手机数据（${formatBytes(mobileInbox.bytes)}）`}
              </button>
            )}
          </div>
          {mobileInbox && (
            <p className="text-[10px] text-[#bfb399]">
              收到来自「{mobileInbox.fromLabel}」的推送（{new Date(mobileInbox.updatedAt).toLocaleTimeString('zh-CN', { hour12: false })}），点击接收后覆盖书架，覆盖前会自动存版本快照。
            </p>
          )}
        </>
      )}

      {(msg || err) && (
        <p className={`rounded-lg px-2.5 py-1.5 text-[11px] leading-relaxed ${err ? 'bg-[#e06c5b]/15 text-[#ffb4a8]' : 'bg-[#8fd3c8]/15 text-[#bfece2]'}`}>
          {err || msg}
        </p>
      )}
    </div>
  );
};
