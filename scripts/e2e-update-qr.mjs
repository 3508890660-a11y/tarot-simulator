/**
 * 手机端扫码识别链接 + GitHub 在线自动更新 端到端测试（第 8 套）：
 * - 全程零外部网络请求：CDP Fetch 拦截非 127.0.0.1 请求一律中止并记录；二维码图片由内置纯 Node PNG 编码器生成；
 * - 更新包由本地动态构造 zip 并由本地 HTTP 提供，服务端真实下载解压替换到临时目录，实测热替换、回滚、缓存清理刷新闭环。
 */
import { createServer } from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import qrcode from 'qrcode-generator';
import { launchChrome, stopChrome } from './e2e-chrome.mjs';
// @ts-ignore 纯 Node mjs
import { handleMobileSyncApi } from './mobile-sync-core.mjs';
// @ts-ignore 纯 Node mjs
import { createAppUpdateManager, handleAppUpdateApi } from './app-updater-core.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distDir = path.join(root, 'dist');
const cacheDir = path.join(root, 'node_modules', '.cache');
const profileDir = path.join(cacheDir, 'astral-e2e-update-qr-profile');
const sandboxDir = path.join(cacheDir, 'astral-e2e-update-sandbox');
const siteRoot = path.join(sandboxDir, 'site');
const syncDataDir = path.join(cacheDir, 'astral-e2e-update-sync-data');
const APP_PORT = 4195, CDP_PORT = 9343;
const ORIGIN = `http://127.0.0.1:${APP_PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- 纯 Node 最小 zip 构造（用于本地 Mock Release 压缩包） ----------
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  return (c ^ 0xffffffff) >>> 0;
}
function makeZip(files) {
  const parts = [], centrals = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const nb = Buffer.from(name, 'utf8'), data = Buffer.from(content, 'utf8');
    const comp = zlib.deflateRawSync(data), crc = crc32(data);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(8, 8);
    lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(data.length, 22);
    lh.writeUInt16LE(nb.length, 26); lh.writeUInt16LE(0, 28);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(8, 10);
    ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(data.length, 24);
    ch.writeUInt16LE(nb.length, 28); ch.writeUInt32LE((0o100644 << 16) >>> 0, 38); ch.writeUInt32LE(offset, 42);
    parts.push(lh, nb, comp); centrals.push(Buffer.concat([ch, nb]));
    offset += lh.length + nb.length + comp.length;
  }
  const cd = Buffer.concat(centrals), eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(Object.keys(files).length, 8); eocd.writeUInt16LE(Object.keys(files).length, 10);
  eocd.writeUInt32LE(cd.length, 12); eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, cd, eocd]);
}

// ---------- 纯 Node PNG 编码器（灰度二值二维码图片） ----------
function makeQrPngBuffer(text, scale = 8, quiet = 4) {
  const qr = qrcode(0, 'M');
  qr.addData(text); qr.make();
  const n = qr.getModuleCount(), total = (n + quiet * 2) * scale;
  const raw = Buffer.alloc((total + 1) * total);
  let p = 0;
  for (let y = 0; y < total; y++) {
    raw[p++] = 0; // filter none
    const row = Math.floor(y / scale) - quiet;
    for (let x = 0; x < total; x++) {
      const col = Math.floor(x / scale) - quiet;
      const dark = row >= 0 && row < n && col >= 0 && col < n && qr.isDark(row, col);
      const v = dark ? 0 : 255;
      // RGB 三通道，保留清晰对比
      raw[p++] = v; raw[p++] = v; raw[p++] = v;
      raw[p] = 255; p += 4;
    }
  }
  // 上面按 RGBA 4 字节写了但 stride 按 3 字节错了：直接用 RGB 3 字节重新干净写
  const rawRgb = Buffer.alloc((total * 3 + 1) * total);
  let q = 0;
  for (let y = 0; y < total; y++) {
    rawRgb[q++] = 0;
    const row = Math.floor(y / scale) - quiet;
    for (let x = 0; x < total; x++) {
      const col = Math.floor(x / scale) - quiet;
      const dark = row >= 0 && row < n && col >= 0 && col < n && qr.isDark(row, col);
      const v = dark ? 0 : 255;
      rawRgb[q++] = v; rawRgb[q++] = v; rawRgb[q++] = v;
    }
  }
  void raw;
  function chunk(type, data) {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length, 0);
    const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const c = Buffer.alloc(4); c.writeUInt32BE(crc32(td), 0);
    return Buffer.concat([len, td, c]);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(total, 0); ihdr.writeUInt32BE(total, 4);
  ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0; // 8bit RGB
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(rawRgb)), chunk('IEND', Buffer.alloc(0)),
  ]);
}

const updateZip = makeZip({
  'astral-tarot-v0.99.0/index.html': '<!doctype html><html><body><h1 id="new-version-flag">UPDATED-TO-v0.99.0</h1></body></html>',
  'astral-tarot-v0.99.0/mobile/index.html': '<!doctype html><html><body><h1 id="mobile-updated-flag">MOBILE-UPDATED-v0.99.0</h1></body></html>',
  'astral-tarot-v0.99.0/assets/updated.txt': 'updated asset',
  'astral-tarot-v0.99.0/VERSION.txt': 'Version: v0.99.0\n',
});

const manager = createAppUpdateManager({
  rootDir: siteRoot, currentVersion: '0.22.0', apiBase: `${ORIGIN}/gh-api`, allowLocalUrls: true,
});

const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webmanifest': 'application/manifest+json' };
const appServer = createServer((req, res) => {
  const u = (req.url || '/').split('?')[0];
  if (u.startsWith('/api/app-update')) { void handleAppUpdateApi(req, res, manager); return; }
  if (u.startsWith('/api/mobile-sync')) { void handleMobileSyncApi(req, res, { dir: syncDataDir }); return; }
  if (u.startsWith('/gh-api/repos/')) {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({
      tag_name: 'v0.99.0', name: 'v0.99.0 自动更新测试版', body: '这是本地模拟的更新日志：扫码与在线更新验证。',
      html_url: `${ORIGIN}/release-page`, published_at: new Date().toISOString(),
      assets: [{ name: 'astral-tarot-v0.99.0.zip', browser_download_url: `${ORIGIN}/mock-asset.zip` }],
    }));
    return;
  }
  if (u === '/mock-asset.zip') { res.writeHead(200, { 'Content-Type': 'application/zip' }); res.end(updateZip); return; }
  const rel = u === '/' ? '/index.html' : u === '/mobile' || u === '/mobile/' ? '/mobile/index.html' : u;
  let fp = path.join(siteRoot, rel);
  if (!fp.startsWith(siteRoot) || !fs.existsSync(fp) || fs.statSync(fp).isDirectory()) {
    fp = path.join(siteRoot, u.startsWith('/mobile') ? 'mobile/index.html' : 'index.html');
  }
  try { res.writeHead(200, { 'Content-Type': mime[path.extname(fp)] || 'application/octet-stream' }); res.end(fs.readFileSync(fp)); } catch { res.writeHead(404); res.end(); }
});

let chromeProc = null, ws = null, msgId = 0;
const pending = new Map();
const pageErrors = [];
const externalRequests = [];
const qrPngPath = path.join(cacheDir, 'e2e-qr-sync-link.png');

const cdpSend = (method, params = {}) => new Promise((resolve, reject) => { const id = ++msgId; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
async function evalJs(expression) {
  const r = await cdpSend('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error('页面脚本异常: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
  return r.result?.value;
}
async function waitFor(fn, desc, timeout = 20000) {
  const run = typeof fn === 'string' ? () => evalJs(fn) : fn;
  const start = Date.now();
  while (Date.now() - start < timeout) {
    try { const v = await run(); if (v) return v; } catch { /* retry */ }
    await sleep(180);
  }
  throw new Error('等待超时: ' + desc);
}
function assert(cond, msg) { if (!cond) throw new Error('断言失败: ' + msg); }
let passed = 0;
async function step(name, fn) {
  try { await fn(); } catch (e) {
    try {
      console.error('[DEBUG url]', await evalJs('window.location.href'));
      console.error('[DEBUG activeTab]', await evalJs(`document.querySelector('[data-mobile-nav][aria-current="page"]')?.textContent`));
      console.error('[DEBUG bodyTail]', (await evalJs('document.body.innerText')).slice(-1200));
    } catch (de) { console.error('debug err', de.message); }
    throw e;
  }
  passed++; console.log(`[PASS] ${name}`);
}

try {
  rmClean();
  fs.mkdirSync(profileDir, { recursive: true });
  fs.mkdirSync(syncDataDir, { recursive: true });
  fs.cpSync(distDir, siteRoot, { recursive: true });
  fs.writeFileSync(path.join(siteRoot, 'sync-data-marker-keep.txt'), 'SYNC-DATA-SHOULD-NEVER-BE-TOUCHED');

  // 生成二维码图片：内容为电脑手机端局域网链接 http://127.0.0.1:4195/mobile/
  const qrText = `${ORIGIN}/mobile/`;
  fs.writeFileSync(qrPngPath, makeQrPngBuffer(qrText));

  await new Promise((r) => appServer.listen(APP_PORT, '127.0.0.1', r));
  chromeProc = launchChrome(profileDir, CDP_PORT);
  let wsUrl = '';
  for (let i = 0; i < 80; i++) {
    try { const j = await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`).then((r) => r.json()); const page = j.find((t) => t.type === 'page'); if (page?.webSocketDebuggerUrl) { wsUrl = page.webSocketDebuggerUrl; break; } } catch {}
    await sleep(250);
  }
  if (!wsUrl) throw new Error('Chrome CDP 启动超时');
  ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id) {
      const p = pending.get(msg.id); if (!p) return; pending.delete(msg.id);
      if (msg.error) p.reject(new Error(msg.error.message)); else p.resolve(msg.result || {});
      return;
    }
    if (msg.method === 'Fetch.requestPaused') {
      const { requestId, request } = msg.params;
      if (request.url.startsWith('https://api.github.com/repos/')) {
        cdpSend('Fetch.fulfillRequest', { requestId, responseCode: 200, responseHeaders: [{ name: 'Content-Type', value: 'application/json' }], body: Buffer.from(JSON.stringify({ tag_name: 'v0.99.0', assets: [] })).toString('base64') });
      } else if (request.url.startsWith(ORIGIN) || request.url.startsWith('data:') || request.url.startsWith('blob:')) {
        cdpSend('Fetch.continueRequest', { requestId });
      } else {
        externalRequests.push(request.url);
        cdpSend('Fetch.failRequest', { requestId, errorReason: 'Aborted' });
      }
    } else if (msg.method === 'Runtime.exceptionThrown') {
      pageErrors.push(msg.params.exceptionDetails?.exception?.description || msg.params.exceptionDetails?.text);
    }
  };
  await cdpSend('Page.enable'); await cdpSend('Runtime.enable'); await cdpSend('DOM.enable');
  await cdpSend('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
  await cdpSend('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await cdpSend('Emulation.setTouchEmulationEnabled', { enabled: true });
  await cdpSend('Page.navigate', { url: `${ORIGIN}/mobile/` });

  const PAGE_HELPERS = `
window.__byAria = (l) => document.querySelector('[aria-label="' + l + '"]');
window.__btnExact = (t) => [...document.querySelectorAll('button')].find(b => b.offsetParent !== null && b.textContent.trim() === t);
true;`;
  await cdpSend('Page.addScriptToEvaluateOnNewDocument', { source: PAGE_HELPERS });
  await evalJs(PAGE_HELPERS);

  await step('1. 手机端二维码图片识别：解析同步链接、确认后自动填地址并连通测试', async () => {
    await waitFor(`Boolean(window.__byAria && window.__byAria('手机底部导航-互通'))`, '手机端首屏加载');
    await evalJs(`document.querySelector('[data-mobile-nav="sync"]').click()`);
    await waitFor(`Boolean(window.__byAria('手机扫码识别链接'))`, '互通页扫码按钮出现');
    // 自动拉取更新开关默认关闭
    const autoApplyChecked = await evalJs(`window.__byAria('开关自动拉取更新').checked`);
    assert(autoApplyChecked === false, '自动拉取并安装更新必须默认关闭');

    await evalJs(`window.__byAria('手机扫码识别链接').click()`);
    await waitFor(`Boolean(document.querySelector('[role="dialog"][aria-label="扫码识别链接"]'))`, '扫码弹窗打开');
    await evalJs(`window.__byAria('切换到二维码图片识别').click()`);
    await waitFor(`Boolean(window.__byAria('选择二维码图片文件'))`, '二维码图片上传 input 出现');

    const doc = await cdpSend('DOM.getDocument', { depth: 1 });
    const q = await cdpSend('DOM.querySelector', { nodeId: doc.root.nodeId, selector: 'input[aria-label="选择二维码图片文件"]' });
    assert(q.nodeId > 0, '未找到二维码文件 input 节点');
    await cdpSend('DOM.setFileInputFiles', { nodeId: q.nodeId, files: [qrPngPath] });

    await waitFor(`Boolean(document.querySelector('[data-qr-result-kind]'))`, 'jsQR 解码出二维码结果');
    const kind = await evalJs(`document.querySelector('[data-qr-result-kind]').getAttribute('data-qr-result-kind')`);
    assert(kind === 'sync-url', `识别结果类型应为 sync-url，实际 ${kind}`);
    await evalJs(`window.__byAria('应用扫码同步地址').click()`);
    await waitFor(`window.__byAria('电脑同步服务器地址').value === '${ORIGIN}'`, '扫码地址已自动填入同步服务器输入框');
    await waitFor(`Boolean(document.querySelector('[data-mobile-conn-status="ok"]'))`, '填入后自动连接同步桥成功');
  });

  await step('2. 在线自动检查更新 → 服务端拉取热替换 → 一键回滚 → 再次更新并刷新闭环', async () => {
    // 自动检查（1.5s 延迟触发）或手动点击检查更新
    await evalJs(`if (!document.querySelector('[data-update-check-result]')) window.__byAria('检查 GitHub 最新版本').click()`);
    await waitFor(`document.querySelector('[data-update-check-result]')?.innerText.includes('v0.99.0')`, '检查到新版本 v0.99.0 卡片出现');
    await waitFor(`Boolean(window.__byAria('立即从 GitHub 拉取更新'))`, '出现立即拉取更新按钮');
    await evalJs(`window.__byAria('立即从 GitHub 拉取更新').click()`);

    await waitFor(`Boolean(window.__byAria('应用更新后刷新页面'))`, '服务端热替换完成出现立即刷新生效按钮', 40000);
    assert(fs.readFileSync(path.join(siteRoot, 'index.html'), 'utf-8').includes('UPDATED-TO-v0.99.0'), '磁盘 index.html 已被替换为新版');
    assert(fs.existsSync(path.join(siteRoot, 'sync-data-marker-keep.txt')), '更新绝不能删除原有自定义文件');

    // 先测一键回滚 + 刷新恢复旧版手机应用
    await evalJs(`window.__byAria('回滚上次在线更新').click()`);
    await waitFor(`document.querySelector('[data-update-task-phase]')?.innerText.includes('已回滚到')`, '回滚完成提示出现');
    await evalJs(`window.__byAria('应用更新后刷新页面').click()`);
    await waitFor(`window.location.search.includes('_v=') && Boolean(document.querySelector('[data-mobile-nav="table"]'))`, '回滚刷新跳转完成后旧版手机应用正常加载');
    assert(!fs.readFileSync(path.join(siteRoot, 'index.html'), 'utf-8').includes('UPDATED-TO-v0.99.0'), '回滚后 index.html 恢复原内容');

    // 再重新检查并拉取更新 → 刷新进入 v0.99.0 新页面
    await evalJs(`window.__byAria('手机底部导航-互通').click()`);
    await waitFor(`document.querySelector('[data-update-panel]')?.getAttribute('data-server-updater') === 'true'`, '互通页更新面板探测本地更新桥就绪');
    await evalJs(`window.__byAria('检查 GitHub 最新版本').click()`);
    await waitFor(`Boolean(window.__byAria('立即从 GitHub 拉取更新'))`, '再次检查出新版拉取按钮');
    await evalJs(`window.__byAria('立即从 GitHub 拉取更新').click()`);
    await waitFor(`Boolean(window.__byAria('应用更新后刷新页面'))`, '第二次热替换完成', 40000);
    await evalJs(`window.__byAria('应用更新后刷新页面').click()`);
    await waitFor(`(document.getElementById('new-version-flag') || document.getElementById('mobile-updated-flag'))?.textContent.includes('v0.99.0')`, '刷新后浏览器真实加载到 GitHub 新版 HTML');
    assert(fs.existsSync(path.join(siteRoot, 'sync-data-marker-keep.txt')), '二次更新后本地数据文件仍完好');
  });

  assert(pageErrors.length === 0, '浏览器未捕获异常：' + pageErrors.join(' | '));
  assert(externalRequests.length === 0, '产生了外部网络请求：' + externalRequests.join(' | '));
  console.log(`\n扫码链接与 GitHub 在线更新 E2E 全部通过（${passed}/2 组）`);
} catch (err) {
  console.error('[FAIL]', err?.stack || err);
  process.exitCode = 1;
} finally {
  try { if (ws) ws.close(); } catch {}
  if (chromeProc) stopChrome(chromeProc);
  try { appServer.closeAllConnections?.(); appServer.close(); } catch {}
  await sleep(400);
  rmClean(true);
}

function rmClean(keepDirs = false) {
  const targets = [profileDir, syncDataDir, ...(keepDirs ? [] : [sandboxDir])];
  for (const t of targets) {
    try { fs.rmSync(t, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {}
  }
  // 也清理根目录外层沙箱（含 .astral-update-backups）
  try { fs.rmSync(sandboxDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {}
}
