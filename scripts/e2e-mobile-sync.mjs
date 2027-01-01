/**
 * 手机端 PWA + 局域网同步桥与 Web 端互通 端到端测试（零真实 API 额度、零外部网络请求）：
 * - 同一个 Chrome 进程内通过 Target.createBrowserContext 创建 3 个完全隔离存储的设备上下文（模拟手机 A、电脑 B、新手机 C）；
 * - 自建静态服务托管 dist（含 /mobile/ 映射）并挂载 /api/mobile-sync 局域网同步桥；
 * - 覆盖：五 Tab 与牌库、手机抽牌复盘与刷新留存、Web 推送手机拉取与快照回滚、手机推送 Web 确认接收、离线备份文本导入。
 */
import { createServer } from 'node:http';
import { readFileSync, existsSync, rmSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchChrome, stopChrome } from './e2e-chrome.mjs';
// @ts-ignore 纯 Node mjs
import { handleMobileSyncApi } from './mobile-sync-core.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distDir = path.join(root, 'dist');
const cacheRoot = path.join(root, 'node_modules', '.cache');
const profileDir = path.join(cacheRoot, 'astral-e2e-mobile-profile');
const syncDir = path.join(cacheRoot, 'astral-e2e-mobile-sync');
const APP_PORT = 4193, CDP_PORT = 9341;
const ORIGIN = `http://127.0.0.1:${APP_PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const mime = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.png': 'image/png', '.woff2': 'font/woff2',
};

const appServer = createServer((req, res) => {
  if ((req.url || '').startsWith('/api/mobile-sync')) {
    Promise.resolve(handleMobileSyncApi(req, res, { dir: syncDir })).catch((e) => {
      if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, error: String(e?.message || e) }));
    });
    return;
  }
  const u = decodeURIComponent((req.url || '/').split('?')[0]);
  let rel = u === '/' ? '/index.html' : u;
  if (rel === '/mobile' || rel === '/mobile/') rel = '/mobile/index.html';
  let fp = path.join(distDir, rel);
  if (!fp.startsWith(distDir) || !existsSync(fp) || u.endsWith('/')) {
    fp = u.startsWith('/mobile') ? path.join(distDir, 'mobile', 'index.html') : path.join(distDir, 'index.html');
  }
  try {
    res.writeHead(200, { 'Content-Type': mime[path.extname(fp)] || 'application/octet-stream' });
    res.end(readFileSync(fp));
  } catch { res.writeHead(404); res.end('not found'); }
});

const PAGE_HELPERS = `
window.__setVal = (el, val) => {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, val);
  el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
};
window.__byAria = (label) => document.querySelector('[aria-label="' + label + '"]');
window.__btnExact = (t) => [...document.querySelectorAll('button')].find(b => b.offsetParent !== null && b.textContent.trim() === t);
window.__btnText = (t) => [...document.querySelectorAll('button')].find(b => b.offsetParent !== null && b.textContent.includes(t));
window.__idbGet = (key) => new Promise((resolve, reject) => {
  const req = indexedDB.open('astral-tarot-storage', 1);
  req.onsuccess = () => {
    const db = req.result; const tx = db.transaction('kv', 'readonly');
    const g = tx.objectStore('kv').get(key);
    g.onsuccess = () => { const v = g.result; db.close(); resolve(typeof v === 'string' ? v : null); };
    g.onerror = () => { db.close(); reject(g.error); };
  };
  req.onerror = () => reject(req.error);
});
window.__idbPut = (key, val) => new Promise((resolve, reject) => {
  const req = indexedDB.open('astral-tarot-storage', 1);
  req.onsuccess = () => {
    const db = req.result; const tx = db.transaction('kv', 'readwrite');
    tx.objectStore('kv').put(val, key);
    tx.oncomplete = () => { db.close(); resolve(true); };
    tx.onerror = () => { db.close(); reject(tx.error); };
  };
  req.onerror = () => reject(req.error);
});
window.__activeIron = () => {
  const s = JSON.parse(localStorage.getItem('astral-bookshelf-v1') || 'null');
  if (!s) return '';
  const b = s.books.find(x => x.id === s.activeBookId) || s.books[0];
  return (b && b.project && b.project.ironRules) || '';
};
true;
`;

let ws = null, msgId = 0, chromeProc = null;
const pending = new Map();
const pageErrors = [];
const blockedExternal = [];

function cdpSend(method, params = {}, sessionId) {
  return new Promise((resolve, reject) => {
    const id = ++msgId;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify(sessionId ? { id, method, params, sessionId } : { id, method, params }));
  });
}

async function createDevice({ width = 1280, height = 900, mobile = false } = {}) {
  const { browserContextId } = await cdpSend('Target.createBrowserContext', { disposeOnDetach: false });
  const { targetId } = await cdpSend('Target.createTarget', { url: 'about:blank', browserContextId });
  const { sessionId } = await cdpSend('Target.attachToTarget', { targetId, flatten: true });
  await cdpSend('Page.addScriptToEvaluateOnNewDocument', { source: `try{localStorage.setItem('astral-update-auto-check','false')}catch(e){}` }, sessionId);
  await cdpSend('Page.enable', {}, sessionId);
  await cdpSend('Runtime.enable', {}, sessionId);
  await cdpSend('Page.addScriptToEvaluateOnNewDocument', { source: PAGE_HELPERS }, sessionId);
  await cdpSend('Fetch.enable', { patterns: [{ urlPattern: '*' }] }, sessionId);
  if (mobile) {
    await cdpSend('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: true }, sessionId);
    await cdpSend('Emulation.setTouchEmulationEnabled', { enabled: true }, sessionId);
  } else {
    await cdpSend('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false }, sessionId);
  }

  const evalJs = async (expression) => {
    const r = await cdpSend('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, sessionId);
    if (r.exceptionDetails) throw new Error('页面脚本异常: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
    return r.result?.value;
  };
  const waitFor = async (fn, desc, timeout = 20000) => {
    const run = typeof fn === 'string' ? () => evalJs(fn) : fn;
    const start = Date.now(); let lastErr = null;
    while (Date.now() - start < timeout) {
      try { const v = await run(); if (v) return v; } catch (e) { lastErr = e; }
      await sleep(200);
    }
    throw new Error(`等待超时: ${desc}${lastErr ? ' (' + lastErr.message + ')' : ''}`);
  };
  const goto = async (url) => { await cdpSend('Page.navigate', { url }, sessionId); await sleep(400); };
  const reload = async () => { await cdpSend('Page.reload', { ignoreCache: true }, sessionId); await sleep(500); };
  return { sessionId, browserContextId, targetId, evalJs, waitFor, goto, reload };
}

function assert(cond, msg) { if (!cond) throw new Error('断言失败: ' + msg); }
let passed = 0;
async function step(name, fn) {
  await fn();
  passed++;
  console.log(`[PASS] ${name}`);
}

try {
  rmSync(profileDir, { recursive: true, force: true });
  rmSync(syncDir, { recursive: true, force: true });
  mkdirSync(profileDir, { recursive: true });
  await new Promise((r) => appServer.listen(APP_PORT, '127.0.0.1', r));

  chromeProc = launchChrome(profileDir, CDP_PORT);
  let wsUrl = '';
  for (let i = 0; i < 80; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${CDP_PORT}/json/version`);
      wsUrl = (await r.json()).webSocketDebuggerUrl;
      if (wsUrl) break;
    } catch { /* retry */ }
    await sleep(250);
  }
  if (!wsUrl) throw new Error('Chrome CDP 启动超时');
  ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id) {
      const p = pending.get(msg.id);
      if (!p) return;
      pending.delete(msg.id);
      if (msg.error) p.reject(new Error(msg.error.message || JSON.stringify(msg.error)));
      else p.resolve(msg.result || {});
      return;
    }
    if (msg.method === 'Fetch.requestPaused') {
      const { requestId, request } = msg.params;
      const u = request.url;
      const allowed = u.startsWith(ORIGIN) || u.startsWith('data:') || u.startsWith('blob:');
      if (allowed) cdpSend('Fetch.continueRequest', { requestId }, msg.sessionId).catch(() => {});
      else {
        blockedExternal.push(u);
        cdpSend('Fetch.failRequest', { requestId, errorReason: 'Aborted' }, msg.sessionId).catch(() => {});
      }
    } else if (msg.method === 'Runtime.exceptionThrown') {
      pageErrors.push(msg.params.exceptionDetails?.exception?.description || msg.params.exceptionDetails?.text || 'unknown');
    }
  };

  const mobileA = await createDevice({ width: 390, height: 844, mobile: true });
  const desktopB = await createDevice({ width: 1360, height: 900, mobile: false });
  await mobileA.goto(`${ORIGIN}/mobile/`);
  await mobileA.waitFor(`Boolean(window.__byAria && window.__byAria('手机底部导航-占卜'))`, '手机端首屏加载');
  await desktopB.goto(`${ORIGIN}/`);
  await desktopB.waitFor(`Boolean(window.__byAria && window.__byAria('查看本地保存状态与空间'))`, '电脑端首屏加载');

  await step('1. 手机端五 Tab 切换、牌库搜索正逆切换与无横向溢出', async () => {
    const m = mobileA;
    await m.evalJs(`document.querySelector('[data-mobile-nav="library"]').click()`);
    await m.waitFor(`Boolean(document.querySelector('[data-mobile-tab-view="library"]'))`, '牌库视图出现');
    await m.evalJs(`window.__setVal(window.__byAria('手机搜索塔罗牌'), '月亮')`);
    await m.waitFor(`Boolean(window.__byAria('查看月亮'))`, '搜索结果含月亮牌');
    await m.evalJs(`window.__byAria('查看月亮').click()`);
    await m.waitFor(`Boolean(window.__btnExact('逆位'))`, '牌详情弹层出现');
    await m.evalJs(`window.__btnExact('逆位').click()`);
    await sleep(200);
    const revActive = await m.evalJs(`window.__btnExact('逆位').className.includes('bg-[#d4af61]')`);
    assert(revActive, '点击逆位后逆位按钮应高亮');
    await m.evalJs(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); window.__byAria('手机搜索塔罗牌')?.blur();`);

    for (const id of ['table', 'studio', 'history', 'sync', 'table']) {
      await m.evalJs(`document.querySelector('[data-mobile-nav="${id}"]').click()`);
      await m.waitFor(`Boolean(document.querySelector('[data-mobile-tab-view="${id}"]'))`, `Tab ${id} 视图渲染`);
      await sleep(250);
      const sw = await m.evalJs(`document.documentElement.scrollWidth`);
      assert(sw <= 395, `Tab ${id} 页面横向溢出：scrollWidth=${sw}`);
    }
  });

  await step('2. 手机独立会话抽牌自动归档、事后复盘写入并在刷新后保留', async () => {
    const m = mobileA;
    await m.evalJs(`document.querySelector('[data-mobile-nav="table"]').click()`);
    await m.waitFor(`Boolean(window.__byAria('手机开始洗牌'))`, '手机牌桌按钮就绪');
    await m.evalJs(`window.__setVal(window.__byAria('手机占卜问题'), '手机端本周投稿运势如何？')`);
    await m.evalJs(`window.__byAria('手机开始洗牌').click()`);
    await m.waitFor(`Boolean(window.__byAria('手机一键抽完并翻开'))`, '洗牌完成出现抽牌按钮');
    await m.evalJs(`window.__byAria('手机一键抽完并翻开').click()`);
    await m.waitFor(`document.body.innerText.includes('整体解读 · 结构能量速览')`, '整体解读渲染');
    const recCount = await m.evalJs(`JSON.parse(localStorage.getItem('astral-history-v1') || '[]').length`);
    assert(recCount === 1, `手机抽牌应自动记录 1 条占卜，实际 ${recCount}`);
    const cardN = await m.evalJs(`JSON.parse(localStorage.getItem('astral-history-v1'))[0].cards.length`);
    assert(cardN >= 3, `默认牌阵应抽出至少 3 张牌，实际 ${cardN}`);

    await m.evalJs(`document.querySelector('[data-mobile-nav="history"]').click()`);
    await m.waitFor(`Boolean(window.__byAria('手机事后反馈'))`, '复盘输入框出现');
    await m.evalJs(`window.__setVal(window.__byAria('手机事后反馈'), '手机复盘：周五已应验')`);
    await m.evalJs(`window.__setVal(window.__byAria('手机应验状态'), 'hit')`);
    await m.waitFor(`window.__idbGet('astral-history-v1').then(v => v && v.includes('手机复盘：周五已应验'))`, '复盘已落盘 IndexedDB');
    await m.reload();
    await m.waitFor(`Boolean(window.__byAria && window.__byAria('手机底部导航-记录'))`, '手机刷新重载完成');
    await m.evalJs(`document.querySelector('[data-mobile-nav="history"]').click()`);
    await m.waitFor(`window.__byAria('手机事后反馈')?.value === '手机复盘：周五已应验'`, '刷新后复盘内容仍在');
    const statusAfter = await m.evalJs(`window.__byAria('手机应验状态')?.value`);
    assert(statusAfter === 'hit', `刷新后应验状态应为 hit，实际 ${statusAfter}`);
  });

  await step('3. 电脑端二维码与推送 → 手机拉取预览确认 → 安全快照一键回滚', async () => {
    const d = desktopB, m = mobileA;
    // 电脑写入专属铁律标记（同时写 LS 与 IDB 相同内容保证水合一致）
    const marker = 'WEB同步铁律标记XYZ';
    await d.evalJs(`(async () => {
      const s = JSON.parse(localStorage.getItem('astral-bookshelf-v1'));
      const b = s.books.find(x => x.id === s.activeBookId) || s.books[0];
      b.project.ironRules = '${marker}';
      const txt = JSON.stringify(s);
      localStorage.setItem('astral-bookshelf-v1', txt);
      await window.__idbPut('astral-bookshelf-v1', txt);
      return true;
    })()`);
    await d.reload();
    await d.waitFor(`window.__activeIron() === '${marker}'`, '电脑铁律标记已生效');

    await d.evalJs(`window.__byAria('查看本地保存状态与空间').click()`);
    await d.waitFor(`Boolean(document.querySelector('[data-testid="web-mobile-qrcode"] svg'))`, '互传面板二维码 SVG 生成');
    const lanUrl = await d.evalJs(`document.querySelector('[data-mobile-lan-url]')?.textContent || ''`);
    assert(lanUrl.includes('/mobile/'), `局域网手机地址应包含 /mobile/，实际 ${lanUrl}`);
    await d.evalJs(`window.__byAria('推送电脑数据给手机').click()`);
    await d.waitFor(`document.querySelector('[data-mobile-sync-panel]')?.innerText.includes('已推送到「电脑 → 手机」信箱')`, '电脑推送成功提示');

    await m.evalJs(`document.querySelector('[data-mobile-nav="sync"]').click()`);
    await m.waitFor(`Boolean(window.__byAria('从电脑拉取数据到手机'))`, '手机互通页加载');
    await m.evalJs(`window.__byAria('测试局域网连接').click()`);
    await m.waitFor(`document.querySelector('[data-mobile-conn-status], [data-mobile-tab-view="sync"]')?.innerText.includes('已连上电脑同步桥')`, '手机连接测试成功');

    await m.evalJs(`window.__byAria('从电脑拉取数据到手机').click()`);
    await m.waitFor(`Boolean(window.__byAria('确认覆盖导入备份'))`, '手机弹窗预览导入确认');
    await m.evalJs(`window.__byAria('确认覆盖导入备份').click()`);
    await m.waitFor(`window.__activeIron().includes('${marker}')`, '手机已拉取到电脑铁律标记');

    await m.evalJs(`window.__byAria('恢复同步前安全快照').click()`);
    await m.waitFor(`!window.__activeIron().includes('${marker}')`, '一键回滚恢复手机原铁律');
  });

  await step('4. 手机推送 → 电脑确认接收 → 第三台设备离线文本恢复', async () => {
    const m = mobileA, d = desktopB;
    await m.evalJs(`document.querySelector('[data-mobile-nav="studio"]').click()`);
    await m.waitFor(`Boolean(document.querySelector('[data-mobile-tab-view="studio"]'))`, '手机创作工作台打开');
    await m.evalJs(`window.__btnExact('铁律边界').click()`);
    await m.waitFor(`Boolean(window.__byAria('手机大纲铁律'))`, '铁律输入框出现');
    await m.evalJs(`window.__setVal(window.__byAria('手机大纲铁律'), '手机改写的铁律QWE')`);
    await m.waitFor(`window.__activeIron() === '手机改写的铁律QWE'`, '手机端铁律已更新');

    await m.evalJs(`document.querySelector('[data-mobile-nav="sync"]').click()`);
    await m.waitFor(`Boolean(window.__byAria('把手机数据推送给电脑'))`, '互通推送按钮可见');
    await m.evalJs(`window.__byAria('把手机数据推送给电脑').click()`);
    await m.waitFor(`document.body.innerText.includes('已推送到电脑同步信箱')`, '手机推送成功提示');

    // 电脑端弹窗如果已被点击外部关闭则重新打开
    await d.evalJs(`if (!document.querySelector('[data-mobile-sync-panel]')) window.__byAria('查看本地保存状态与空间').click()`);
    await d.waitFor(`Boolean(window.__byAria('接收手机推送的数据'))`, '电脑检测到手机来信按钮（5 秒轮询内出现）', 12000);
    await d.evalJs(`window.__byAria('接收手机推送的数据').click()`);
    await d.waitFor(`document.querySelector('[data-mobile-sync-panel]')?.innerText.includes('已接收手机推送：')`, '电脑接收完成提示');
    await d.waitFor(`window.__idbGet('astral-bookshelf-v1').then(v => v && v.includes('手机改写的铁律QWE'))`, '电脑接收后铁律已持久化到 IndexedDB');
    await d.reload();
    await d.waitFor(`window.__activeIron() === '手机改写的铁律QWE'`, '电脑刷新后手机铁律仍在');

    // 第三台全新手机：仅通过粘贴备份 JSON 文本恢复
    const freshC = await createDevice({ width: 390, height: 844, mobile: true });
    await freshC.goto(`${ORIGIN}/mobile/`);
    await freshC.waitFor(`Boolean(window.__byAria && window.__byAria('手机底部导航-互通'))`, '第三台手机首屏加载');
    await freshC.evalJs(`document.querySelector('[data-mobile-nav="sync"]').click()`);
    await freshC.waitFor(`Boolean(window.__btnText('粘贴备份 JSON 文本导入'))`, '粘贴导入折叠按钮出现');
    await freshC.evalJs(`window.__btnText('粘贴备份 JSON 文本导入').click()`);
    await freshC.waitFor(`Boolean(window.__byAria('粘贴备份 JSON 文本'))`, '粘贴文本框出现');
    await freshC.evalJs(`(async () => {
      const res = await fetch('/api/mobile-sync/pull?box=mobile-to-web').then(r => r.json());
      window.__setVal(window.__byAria('粘贴备份 JSON 文本'), res.backupText);
      return true;
    })()`);
    await freshC.evalJs(`window.__byAria('解析粘贴的备份文本').click()`);
    await freshC.waitFor(`Boolean(window.__byAria('确认覆盖导入备份'))`, '文本解析预览确认弹窗');
    await freshC.evalJs(`window.__byAria('确认覆盖导入备份').click()`);
    await freshC.waitFor(`window.__activeIron() === '手机改写的铁律QWE'`, '离线粘贴文本恢复出相同铁律');
  });

  assert(pageErrors.length === 0, `浏览器运行期未捕获异常：${pageErrors.join(' | ')}`);
  assert(blockedExternal.length === 0, `不应产生任何外部网络请求：${blockedExternal.join(' | ')}`);
  console.log(`\n手机端与 Web 互通 E2E 全部通过（${passed}/4 组）`);
} catch (err) {
  console.error('[FAIL]', err?.stack || err);
  try { console.error('[pageErrors]', pageErrors); } catch {}
  process.exitCode = 1;
} finally {
  try { if (ws) ws.close(); } catch {}
  if (chromeProc) stopChrome(chromeProc);
  try { appServer.closeAllConnections?.(); appServer.close(); } catch {}
  await sleep(400);
  try { rmSync(profileDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {}
  try { rmSync(syncDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {}
}
