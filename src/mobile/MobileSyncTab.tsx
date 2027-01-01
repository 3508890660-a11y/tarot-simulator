import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { Smartphone, RefreshCw, ArrowDownToLine, ArrowUpFromLine, Share2, Copy, Upload, FileJson, Link2, ShieldCheck, QrCode } from 'lucide-react';
import { parseFullBackupText } from '@/lib/backup';
import {
  fetchSyncInfo, pullSyncBackup, pushSyncBackup, normalizeServerUrl,
  type MobileSyncStatusResponse,
} from '@/lib/syncBridge';
import { useLocalStorage } from '@/hooks/useLocalStorage';
import type { MobileData } from './shared';
import { BottomSheet, btnMint, btnPrimary, btnSecondary, cardCls, inputCls, labelCls } from './ui';
import { downloadTextFile as downloadTextMobile } from '@/lib/exportSpread';
import { UpdatePanel } from '@/components/UpdatePanel';

const QrScanModal = lazy(() => import('@/components/QrScanModal').then((m) => ({ default: m.QrScanModal })));

async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      return true;
    } catch { return false; }
  }
}

export const MobileSyncTab: React.FC<{ data: MobileData; notice: (msg: string) => void }> = ({ data, notice }) => {
  // 空字符串 = 同源服务（手机扫码电脑局域网地址打开 /mobile/ 时直接零配置连上电脑）
  const [serverInput, setServerInput] = useLocalStorage<string>('astral-mobile-sync-server-url', '');
  const [conn, setConn] = useState<{ state: 'idle' | 'checking' | 'ok' | 'error'; text: string }>({ state: 'idle', text: '' });
  const [status, setStatus] = useState<MobileSyncStatusResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [pendingImport, setPendingImport] = useState<{ text: string; summary: string; label: string } | null>(null);
  const [scanOpen, setScanOpen] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const serverUrl = normalizeServerUrl(serverInput);
  const isHttpPage = typeof window !== 'undefined' && (window.location.protocol === 'http:' || window.location.protocol === 'https:');

  const checkConnection = useCallback(async () => {
    if (!isHttpPage && !normalizeServerUrl(serverInput)) {
      setConn({ state: 'error', text: '当前运行在原生包内，请填写电脑的局域网地址（如 http://192.168.1.5:8080）' });
      return;
    }
    setConn({ state: 'checking', text: '正在连接电脑同步桥…' });
    try {
      const info = await fetchSyncInfo(serverUrl);
      setStatus(info);
      setConn({ state: 'ok', text: `已连上电脑同步桥${info.lanAddresses.length ? `（${info.lanAddresses.join(' / ')}）` : ''}` });
    } catch (e) {
      setConn({ state: 'error', text: e instanceof Error ? e.message : '连接失败，请确认与电脑在同一 Wi-Fi 且已启动本地服务' });
    }
  }, [serverUrl, serverInput, isHttpPage]);

  useEffect(() => {
    if (serverUrl || isHttpPage) void checkConnection();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const previewImportText = (text: string, label: string) => {
    try {
      const p = parseFullBackupText(text);
      const recCount = p.records ? p.records.length : data.records.length;
      const csCount = p.customSpreads ? p.customSpreads.length : data.customSpreads.length;
      const summary = `将恢复 ${p.shelf.books.length} 本书（当前 ${data.shelf.books.length} 本）、${recCount} 条占卜记录、${csCount} 个自定义牌阵。\n导入前会自动留存当前全部数据到「同步前安全快照」并生成版本快照。`;
      setPendingImport({ text, summary, label });
    } catch (e) {
      notice(e instanceof Error ? e.message : '备份文件解析失败');
    }
  };

  const pullFromComputer = async () => {
    setBusy(true);
    try {
      const res = await pullSyncBackup(serverUrl, 'web-to-mobile');
      previewImportText(res.backupText, `来自电脑「${res.meta.fromLabel}」· 推送于 ${new Date(res.meta.updatedAt).toLocaleString('zh-CN', { hour12: false })}`);
    } catch (e) {
      notice(e instanceof Error ? e.message : '拉取失败');
    } finally {
      setBusy(false);
    }
  };

  const pushToComputer = async () => {
    setBusy(true);
    try {
      const text = data.buildFullBackupText();
      const meta = await pushSyncBackup(serverUrl, 'mobile-to-web', text, `手机端（${data.shelf.books.length}本书）`);
      setStatus((prev) => prev ? { ...prev, boxes: { ...prev.boxes, 'mobile-to-web': meta } } : prev);
      notice('已推送到电脑同步信箱！请在电脑 Web 端「保存状态」弹窗点「接收手机数据」');
    } catch (e) {
      notice(e instanceof Error ? e.message : '推送失败');
    } finally {
      setBusy(false);
    }
  };

  const exportFile = () => {
    const text = data.buildFullBackupText();
    downloadTextMobile(text, `星谕全量备份-手机导出-${new Date().toISOString().slice(0, 10)}.json`, 'application/json;charset=utf-8');
    notice('已导出与 Web 端完全兼容的全量备份 JSON');
  };

  const shareFile = async () => {
    const text = data.buildFullBackupText();
    const fname = `星谕全量备份-${new Date().toISOString().slice(0, 10)}.json`;
    const file = new File([text], fname, { type: 'application/json' });
    try {
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: '星谕塔罗备份', text: '星谕塔罗全量备份 JSON，可导入电脑 Web 端' });
        notice('已调起系统分享发送备份');
        return;
      }
    } catch (e) {
      if ((e as Error)?.name === 'AbortError') return;
    }
    exportFile();
  };

  return (
    <div className="space-y-3.5 pb-4" data-mobile-tab-view="sync">
      {/* 当前状态 */}
      <div className={cardCls}>
        <h2 className="flex items-center gap-2 text-base font-bold text-[#f3e4bf]"><Smartphone size={18} className="text-[#8fd3c8]" /> 与电脑 Web 端互通</h2>
        <p className="mt-1.5 text-xs leading-relaxed text-[#bfb399]">
          支持<b>同一 Wi-Fi 局域网一键互推</b>（不经外网），也支持<b>全量备份文件/文本互传</b>。手机与电脑使用同一套备份格式（书架 + 记录 + 版本 + 自定义牌阵）。
        </p>
        <div className="mt-3 grid grid-cols-3 gap-2 rounded-xl bg-[#0b1816] p-2.5 text-center text-xs text-[#d8ccb2]">
          <div><div className="text-base font-bold text-[#f0d38d]">{data.shelf.books.length}</div>本书</div>
          <div><div className="text-base font-bold text-[#f0d38d]">{data.records.length}</div>条记录</div>
          <div><div className="text-base font-bold text-[#f0d38d]">{data.customSpreads.length}</div>自定义牌阵</div>
        </div>
      </div>

      {/* 局域网直连 */}
      <div className={`${cardCls} space-y-3`} data-mobile-lan-panel="true">
        <div className="text-sm font-bold text-[#f0d38d]">方式一 · 同一 Wi-Fi 局域网直连互传</div>
        <div>
          <span className={labelCls}>电脑同步服务地址（通过电脑局域网链接打开本页时留空即可）</span>
          <input
            type="text"
            aria-label="电脑同步服务器地址"
            value={serverInput}
            onChange={(e) => setServerInput(e.target.value)}
            placeholder={isHttpPage ? `默认同源 ${window.location.origin}（留空）` : 'http://192.168.1.5:8080'}
            className={inputCls}
          />
          <div className="mt-1 text-[11px] text-[#9c927c]">当前生效：{serverUrl || (isHttpPage ? `${window.location.origin}（同源）` : '未设置')}</div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button type="button" aria-label="测试局域网连接" onClick={checkConnection} disabled={conn.state === 'checking'} className={btnSecondary}>
            <RefreshCw size={13} className="mr-1 inline" /> {conn.state === 'checking' ? '连接中…' : '连接测试'}
          </button>
          <button type="button" aria-label="手机扫码识别链接" onClick={() => setScanOpen(true)} className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-[#8fd3c8]/45 px-3 py-1.5 text-xs font-semibold text-[#8fd3c8]">
            <QrCode size={14} /> 扫码识别链接
          </button>
          {conn.state === 'ok' && <span className="text-[11px] text-[#b4f0cf]">在线</span>}
        </div>
        {conn.text && (
          <div data-mobile-conn-status={conn.state} className={`rounded-xl border px-3 py-2 text-xs leading-relaxed ${conn.state === 'ok' ? 'border-[#3d7a5a]/50 bg-[#14332b]/60 text-[#b4f0cf]' : conn.state === 'error' ? 'border-[#d96d5f]/45 bg-[#3a1b17]/50 text-[#ffb4a8]' : 'border-white/10 text-[#d8ccb2]'}`}>
            {conn.text}
          </div>
        )}

        {status && (
          <div className="space-y-1 rounded-xl border border-white/10 bg-[#0b1816] p-2.5 text-[11px] text-[#bfb399]">
            <div>电脑推给手机信箱：{status.boxes['web-to-mobile'] ? `最近更新 ${new Date(status.boxes['web-to-mobile']!.updatedAt).toLocaleString('zh-CN', { hour12: false })}（${(status.boxes['web-to-mobile']!.bytes / 1024).toFixed(1)} KB）` : '暂无数据'}</div>
            <div>手机推给电脑信箱：{status.boxes['mobile-to-web'] ? `最近更新 ${new Date(status.boxes['mobile-to-web']!.updatedAt).toLocaleString('zh-CN', { hour12: false })}` : '暂无数据'}</div>
          </div>
        )}

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <button type="button" aria-label="从电脑拉取数据到手机" disabled={busy} onClick={pullFromComputer} className={btnPrimary}>
            <ArrowDownToLine size={15} className="mr-1 inline" /> 从电脑拉取到手机
          </button>
          <button type="button" aria-label="把手机数据推送给电脑" disabled={busy} onClick={pushToComputer} className={btnMint}>
            <ArrowUpFromLine size={15} className="mr-1 inline" /> 推送手机数据给电脑
          </button>
        </div>
        <p className="text-[11px] leading-relaxed text-[#9c927c]">推送后不会直接覆盖对方正在编辑的内容：电脑端会在「保存状态」弹窗里显示收到备份，由你确认后导入（并自动存历史版本快照）。</p>
      </div>

      {/* 文件与文本离线互通 */}
      <div className={`${cardCls} space-y-3`}>
        <div className="text-sm font-bold text-[#f0d38d]">方式二 · 全量备份文件 / 文本互传（无需局域网）</div>
        <p className="text-xs leading-relaxed text-[#bfb399]">通过微信文件传输助手、QQ、邮件或 U 盘把 JSON 文件发到电脑，在电脑「保存状态 → 导入全量备份」里导入即可；反过来电脑导出的备份文件也能直接在这里导入。</p>
        <div className="grid grid-cols-2 gap-2.5">
          <button type="button" aria-label="手机导出全量备份文件" onClick={exportFile} className={btnPrimary}><FileJson size={14} className="mr-1 inline" />导出备份 JSON</button>
          <button type="button" aria-label="手机分享全量备份" onClick={shareFile} className={btnSecondary}><Share2 size={14} className="mr-1 inline" />系统分享发送</button>
          <button type="button" onClick={async () => {
            const ok = await copyText(data.buildFullBackupText());
            notice(ok ? '全量备份文本已复制到剪贴板，可粘贴到聊天工具发送' : '复制失败，请改用导出备份文件');
          }} className={btnSecondary}><Copy size={14} className="mr-1 inline" />复制备份文本</button>
          <button type="button" aria-label="手机选择备份文件导入" onClick={() => fileRef.current?.click()} className={btnSecondary}><Upload size={14} className="mr-1 inline" />导入备份文件</button>
          <input ref={fileRef} type="file" accept=".json,application/json" aria-label="手机备份 JSON 文件选择" className="hidden" onChange={(e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            const reader = new FileReader();
            reader.onload = () => previewImportText(String(reader.result || ''), `文件：${f.name}`);
            reader.readAsText(f, 'utf-8');
            e.target.value = '';
          }} />
        </div>
        <button type="button" onClick={() => setPasteOpen((v) => !v)} aria-expanded={pasteOpen} className="min-h-10 text-xs text-[#bfece2] underline">
          <Link2 size={12} className="mr-1 inline" /> {pasteOpen ? '收起粘贴导入' : '粘贴备份 JSON 文本导入（适合聊天软件复制文本）'}
        </button>
        {pasteOpen && (
          <div className="space-y-2">
            <textarea aria-label="粘贴备份 JSON 文本" rows={5} value={pasteText} onChange={(e) => setPasteText(e.target.value)} placeholder='粘贴完整的 {"format":"astral-full-backup-v1",...} 备份文本' className={`${inputCls} font-mono text-xs`} />
            <button type="button" aria-label="解析粘贴的备份文本" onClick={() => pasteText.trim() ? previewImportText(pasteText.trim(), '粘贴的备份文本') : notice('请先粘贴备份文本')} className={btnSecondary}>解析并预览导入内容</button>
          </div>
        )}
      </div>

      {/* 安全回滚 */}
      <div className={`${cardCls} space-y-2`}>
        <div className="flex items-center gap-1.5 text-xs font-semibold text-[#bfece2]"><ShieldCheck size={14} /> 误操作保护</div>
        <p className="text-[11px] leading-relaxed text-[#9c927c]">每次从电脑拉取或导入备份覆盖前，系统都会先把手机当前的全量数据自动留存一份安全快照。</p>
        <button type="button" aria-label="恢复同步前安全快照" disabled={!data.preSyncBackup} onClick={() => {
          const msg = data.restorePreSyncBackup();
          notice(msg || '暂无可恢复的安全快照');
        }} className={btnSecondary}>一键恢复上次覆盖前的数据</button>
      </div>

      {/* 导入确认弹层 */}
      <UpdatePanel notice={notice} />

      <Suspense fallback={null}>
        <QrScanModal
          open={scanOpen}
          onClose={() => setScanOpen(false)}
          onApplyServerUrl={async (url) => {
            setServerInput(url);
            setConn({ state: 'checking', text: `已填入扫码地址 ${url}，正在连接测试…` });
            try {
              const info = await fetchSyncInfo(url);
              setStatus(info);
              setConn({ state: 'ok', text: `扫码连接成功：已连上电脑同步桥（${url}）` });
              notice('扫码同步地址已应用，连接成功');
            } catch (e) {
              setConn({ state: 'error', text: `已填入扫码地址 ${url}，连接失败：${e instanceof Error ? e.message : '无法连接'}。请确认与电脑同一 Wi-Fi 后点「连接测试」重试。` });
              notice('已填入扫码地址，可稍后手动点连接测试');
            }
          }}
          onImportBackupText={(text, label) => previewImportText(text, label)}
        />
      </Suspense>

      <BottomSheet open={Boolean(pendingImport)} title="确认导入并覆盖当前数据？" onClose={() => setPendingImport(null)}>
        {pendingImport && (
          <div className="space-y-4">
            <div className="rounded-xl border border-[#d4af61]/30 bg-[#0b1816] p-3 text-xs leading-relaxed text-[#e8cf91]">
              来源：{pendingImport.label}
              <pre className="mt-2 whitespace-pre-wrap font-sans text-[#e9dfc8]">{pendingImport.summary}</pre>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <button type="button" onClick={() => setPendingImport(null)} className={btnSecondary}>取消</button>
              <button type="button" aria-label="确认覆盖导入备份" onClick={() => {
                try {
                  const msg = data.applyBackupText(pendingImport.text);
                  setPendingImport(null);
                  notice(msg);
                } catch (e) {
                  notice(e instanceof Error ? e.message : '导入失败');
                }
              }} className={btnPrimary}>确认覆盖导入</button>
            </div>
          </div>
        )}
      </BottomSheet>
    </div>
  );
};
