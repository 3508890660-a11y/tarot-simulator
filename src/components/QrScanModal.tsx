import React, { useCallback, useEffect, useRef, useState } from 'react';
import { X, Camera, Image as ImageIcon, Copy, Link2, Upload, RefreshCw } from 'lucide-react';
import { parseQrPayload, type QrPayload } from '@/lib/qrLink';
import { qrSvgMarkup } from '@/lib/syncBridge';

interface Props {
  open: boolean;
  onClose: () => void;
  /** 应用扫码得到的同步服务器地址并测试连接 */
  onApplyServerUrl: (url: string) => Promise<void> | void;
  /** 拿到备份文本后进入既有的「预览确认 + 安全快照」导入流程 */
  onImportBackupText: (text: string, label: string) => void;
}

type DecodeFn = (data: Uint8ClampedArray, width: number, height: number, opts?: { inversionAttempts?: string }) => { data: string } | null;
let cachedDecoder: DecodeFn | null = null;
async function getDecoder(): Promise<DecodeFn> {
  if (cachedDecoder) return cachedDecoder;
  const mod = (await import('jsqr')) as unknown as { default?: DecodeFn } & DecodeFn;
  cachedDecoder = (mod.default || mod) as DecodeFn;
  return cachedDecoder;
}

function decodeCanvas(canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D, decoder: DecodeFn): string | null {
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const code = decoder(img.data, img.width, img.height, { inversionAttempts: 'attemptBoth' });
  return code?.data?.trim() || null;
}

async function copyTextSafe(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = text; document.body.appendChild(ta); ta.select();
      document.execCommand('copy'); document.body.removeChild(ta);
      return true;
    } catch { return false; }
  }
}

export const QrScanModal: React.FC<Props> = ({ open, onClose, onApplyServerUrl, onImportBackupText }) => {
  const [tab, setTab] = useState<'camera' | 'image'>('camera');
  const [cameraError, setCameraError] = useState('');
  const [imageError, setImageError] = useState('');
  const [scannedRaw, setScannedRaw] = useState('');
  const [result, setResult] = useState<QrPayload | null>(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');

  const videoRef = useRef<HTMLVideoElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const busyRef = useRef(false);
  busyRef.current = busy;

  const acceptDecodedText = useCallback((text: string) => {
    try { navigator.vibrate?.(50); } catch { /* ignore */ }
    setScannedRaw(text);
    setResult(parseQrPayload(text));
    setFeedback('');
  }, []);

  const cameraUsable = typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia);

  useEffect(() => {
    if (!open) {
      setResult(null); setScannedRaw(''); setFeedback(''); setImageError('');
      return;
    }
    if (!cameraUsable) {
      setCameraError('当前页面非 HTTPS / localhost 安全上下文，浏览器禁止调用摄像头。请用「上传二维码图片」识别（手机截屏或保存二维码图片即可），或改用 HTTPS/localhost 地址访问。');
      setTab('image');
    }
  }, [open, cameraUsable]);

  useEffect(() => {
    if (!open || tab !== 'camera' || !cameraUsable || result) return;
    const videoEl = videoRef.current;
    let stream: MediaStream | null = null;
    let cancelled = false;
    let timer: number | null = null;
    let canvas: HTMLCanvasElement | null = null;
    let ctx: CanvasRenderingContext2D | null = null;

    const run = async () => {
      setCameraError('');
      try {
        const decoder = await getDecoder();
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
        if (cancelled) { stream.getTracks().forEach((t) => t.stop()); return; }
        const video = videoEl;
        if (!video) return;
        video.srcObject = stream;
        video.setAttribute('playsinline', 'true');
        await video.play().catch(() => {});
        canvas = document.createElement('canvas');
        ctx = canvas.getContext('2d', { willReadFrequently: true });
        timer = window.setInterval(() => {
          if (cancelled || !video || !canvas || !ctx || video.readyState < 2 || busyRef.current) return;
          const w = video.videoWidth, h = video.videoHeight;
          if (!w || !h) return;
          if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
          ctx.drawImage(video, 0, 0, w, h);
          const text = decodeCanvas(canvas, ctx, decoder);
          if (text) acceptDecodedText(text);
        }, 200);
      } catch (err) {
        if (!cancelled) {
          setCameraError(`摄像头启动失败：${err instanceof Error ? err.message : String(err)}。可改用「上传二维码图片」方式识别。`);
        }
      }
    };
    void run();

    return () => {
      cancelled = true;
      if (timer) window.clearInterval(timer);
      if (stream) stream.getTracks().forEach((t) => t.stop());
      if (videoEl) videoEl.srcObject = null;
    };
  }, [open, tab, cameraUsable, result, acceptDecodedText]);

  const handleImageFile = async (file: File | undefined) => {
    if (!file) return;
    setImageError(''); setFeedback(''); setBusy(true);
    try {
      const decoder = await getDecoder();
      const url = URL.createObjectURL(file);
      try {
        const img = new Image();
        await new Promise<void>((resolve, reject) => {
          img.onload = () => resolve();
          img.onerror = () => reject(new Error('图片读取失败'));
          img.src = url;
        });
        const maxSide = 1600;
        const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('当前环境不支持画布解码');
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const text = decodeCanvas(canvas, ctx, decoder);
        if (!text) {
          setImageError('没有在这张图片里识别出二维码。请确保二维码完整清晰、不被遮挡，或换一张试试。');
          return;
        }
        acceptDecodedText(text);
      } finally {
        URL.revokeObjectURL(url);
      }
    } catch (e) {
      setImageError(e instanceof Error ? e.message : '二维码图片识别失败');
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const pullBackupFromLink = async (url: string) => {
    setBusy(true); setFeedback('');
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`下载失败：HTTP ${res.status}`);
      const text = await res.text();
      JSON.parse(text); // 先确认是 JSON 文本
      onImportBackupText(text, `扫码链接：${url}`);
      onClose();
    } catch (e) {
      setFeedback(`${e instanceof Error ? e.message : '链接读取失败'}。若目标网站不允许跨域下载，可点「浏览器打开」下载 JSON 文件后用「导入备份文件」。`);
    } finally { setBusy(false); }
  };

  // 生成一张示例二维码（同步地址测试/演示用，也是页面里现成的二维码画布来源）
  const sampleUrl = typeof window !== 'undefined' ? window.location.origin + '/mobile/' : '';

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[90] flex items-end justify-center bg-black/70 p-0 backdrop-blur-sm sm:items-center sm:p-4" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-label="扫码识别链接" className="flex max-h-[92vh] w-full max-w-md flex-col overflow-hidden rounded-t-2xl border border-[#d4af61]/40 bg-[#0d211d] text-[#e8e2cf] shadow-2xl sm:rounded-2xl">
        <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
          <div className="text-sm font-bold text-[#f0d38d]">扫码识别链接 / 配置</div>
          <button type="button" onClick={onClose} aria-label="关闭扫码弹窗" className="rounded-full p-1 text-[#bfb399] hover:text-white"><X size={18} /></button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto p-4">
          {!result ? (
            <>
              <div className="grid grid-cols-2 gap-2">
                <button type="button" aria-label="切换到相机扫码" onClick={() => { if (cameraUsable) { setCameraError(''); setTab('camera'); } else setImageError('当前环境不支持摄像头调用（非 HTTPS 安全上下文），请用图片识别。'); }} className={`flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold ${tab === 'camera' ? 'bg-[#d4af61] text-[#102220]' : 'bg-white/5 text-[#d8ccb2]'}`}>
                  <Camera size={14} /> 相机扫码
                </button>
                <button type="button" aria-label="切换到二维码图片识别" onClick={() => setTab('image')} className={`flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold ${tab === 'image' ? 'bg-[#d4af61] text-[#102220]' : 'bg-white/5 text-[#d8ccb2]'}`}>
                  <ImageIcon size={14} /> 二维码图片识别
                </button>
              </div>

              {tab === 'camera' && cameraUsable && (
                <div className="space-y-2">
                  <div className="relative overflow-hidden rounded-xl border border-[#d4af61]/30 bg-black aspect-[4/3]">
                    <video ref={videoRef} className="h-full w-full object-cover" muted playsInline aria-label="扫码摄像头预览" />
                    <div className="pointer-events-none absolute inset-8 rounded-lg border-2 border-[#d4af61]/70" />
                  </div>
                  <p className="text-center text-[11px] text-[#9c927c]">对准二维码保持稳定，识别后会让你确认动作再执行。</p>
                </div>
              )}

              {(cameraError || tab === 'image') && cameraError && (
                <p className="rounded-xl border border-[#d4af61]/35 bg-[#2a2210]/50 p-3 text-xs leading-relaxed text-[#f5d88b]">{cameraError}</p>
              )}

              {tab === 'image' && (
                <div className="space-y-3 rounded-xl border border-dashed border-[#d4af61]/35 bg-[#0a1915] p-4 text-center">
                  <ImageIcon size={32} className="mx-auto text-[#8fd3c8]" />
                  <p className="text-xs leading-relaxed text-[#bfb399]">支持手机截图、相册里保存的二维码图片。无需摄像头权限，<b>http 局域网地址下也能用</b>。</p>
                  <input ref={fileRef} type="file" accept="image/*" aria-label="选择二维码图片文件" className="hidden" onChange={(e) => void handleImageFile(e.target.files?.[0])} />
                  <button type="button" aria-label="选择图片识别二维码" disabled={busy} onClick={() => fileRef.current?.click()} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#d4af61] px-4 text-sm font-bold text-[#102220] disabled:opacity-50">
                    <Upload size={15} /> {busy ? '正在识别…' : '从相册选择二维码图片'}
                  </button>
                  {imageError && <p className="text-xs text-[#ffb4a8]">{imageError}</p>}
                </div>
              )}
            </>
          ) : (
            <div className="space-y-3" data-qr-result-kind={result.kind}>
              <div className="rounded-xl border border-[#8fd3c8]/35 bg-[#0b1b18] p-3">
                <div className="flex items-center gap-1.5 text-xs font-bold text-[#8fd3c8]"><Link2 size={13} /> 识别成功 · {result.title}</div>
                <p className="mt-1.5 text-xs leading-relaxed text-[#d8ccb2]">{result.hint}</p>
                <pre className="mt-2 max-h-28 overflow-y-auto whitespace-pre-wrap break-all rounded-lg bg-black/40 p-2 font-mono text-[11px] text-[#e8cf91]" data-qr-scanned-raw>{scannedRaw.slice(0, 600)}{scannedRaw.length > 600 ? '…' : ''}</pre>
              </div>

              <div className="grid grid-cols-1 gap-2">
                {result.kind === 'sync-url' && (
                  <button type="button" aria-label="应用扫码同步地址" onClick={async () => { setBusy(true); try { await onApplyServerUrl(result.url); onClose(); } finally { setBusy(false); } }} className="min-h-11 rounded-xl bg-[#d4af61] px-3 py-2.5 text-sm font-bold text-[#102220] disabled:opacity-50">
                    填入同步地址并连接
                  </button>
                )}
                {result.kind === 'backup-link' && (
                  <button type="button" aria-label="拉取扫码备份链接" disabled={busy} onClick={() => void pullBackupFromLink(result.url)} className="min-h-11 rounded-xl bg-[#d4af61] px-3 py-2.5 text-sm font-bold text-[#102220] disabled:opacity-50">
                    {busy ? '正在下载…' : '下载该链接的备份并预览导入'}
                  </button>
                )}
                {result.kind === 'backup-json' && (
                  <button type="button" aria-label="导入二维码内嵌备份" onClick={() => { onImportBackupText(result.text, '二维码内嵌备份'); onClose(); }} className="min-h-11 rounded-xl bg-[#d4af61] px-3 py-2.5 text-sm font-bold text-[#102220]">
                    预览并导入此备份
                  </button>
                )}
                {result.kind === 'url' && (
                  <a href={result.url} target="_blank" rel="noopener noreferrer" aria-label="在浏览器打开扫码链接" className="flex min-h-11 items-center justify-center rounded-xl bg-[#d4af61] px-3 py-2.5 text-sm font-bold text-[#102220]">
                    在浏览器中打开链接
                  </a>
                )}
                <div className="grid grid-cols-2 gap-2">
                  <button type="button" onClick={async () => { const ok = await copyTextSafe(scannedRaw); setFeedback(ok ? '已复制到剪贴板' : '复制失败，请长按上方文本复制'); }} className="inline-flex min-h-10 items-center justify-center gap-1 rounded-xl border border-[#d4af61]/40 text-xs text-[#f0d38d]">
                    <Copy size={13} /> 复制原始内容
                  </button>
                  <button type="button" aria-label="继续扫码" onClick={() => { setResult(null); setScannedRaw(''); setFeedback(''); }} className="inline-flex min-h-10 items-center justify-center gap-1 rounded-xl border border-white/15 text-xs text-[#d8ccb2]">
                    <RefreshCw size={13} /> 继续扫下一个
                  </button>
                </div>
              </div>
              {feedback && <p className="text-xs text-[#8fd3c8]">{feedback}</p>}
            </div>
          )}
          {feedback && !result && <p className="text-xs text-[#8fd3c8]">{feedback}</p>}
          {!result && !feedback && sampleUrl && tab === 'camera' && (
            <details className="rounded-lg bg-white/[0.03] px-3 py-2 text-[10px] text-[#9c927c]">
              <summary className="cursor-pointer">没有二维码可扫？查看本页二维码样式示例</summary>
              <div className="mt-2 flex justify-center bg-[#f8f3e3] rounded p-2 w-fit mx-auto" dangerouslySetInnerHTML={{ __html: qrSvgMarkup(sampleUrl, 120) }} />
            </details>
          )}
        </div>
      </div>
    </div>
  );
};
