/**
 * 防丢稿四件套端到端验证（零测试框架依赖、零真实大模型额度消耗）：
 * - 静态服务托管 dist（端口 4185），本地 Mock SSE 大模型服务（端口 4195）
 * - 独立临时 Chrome profile 无头运行（CDP 直连，端口 9333），跑完自动清理进程与临时目录
 */
import { createServer } from 'node:http';
import { launchChrome, stopChrome } from './e2e-chrome.mjs';
import { readFileSync, existsSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distDir = path.join(root, 'dist');
const profileDir = path.join(root, 'node_modules', '.cache', 'astral-e2e-profile');
const APP_PORT = 4185;
const LLM_PORT = 4195;
const CDP_PORT = 9333;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const mime = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.webp': 'image/webp',
};

const appServer = createServer((req, res) => {
  const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
  let fp = path.join(distDir, urlPath === '/' ? 'index.html' : urlPath);
  if (!fp.startsWith(distDir)) { res.writeHead(403); res.end(); return; }
  if (!existsSync(fp) || urlPath.endsWith('/')) fp = path.join(distDir, 'index.html');
  try {
    const data = readFileSync(fp);
    res.writeHead(200, { 'Content-Type': mime[path.extname(fp)] || 'application/octet-stream' });
    res.end(data);
  } catch {
    res.writeHead(404); res.end('not found');
  }
});

const llmRequests = [];

const llmServer = createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    let lastUser = '';
    try {
      const j = JSON.parse(body);
      const users = (j.messages || []).filter((m) => m.role === 'user');
      lastUser = users.length ? String(users[users.length - 1].content || '') : '';
    } catch { /* ignore */ }

    llmRequests.push({ method: req.method, url: req.url, lastUser: lastUser.slice(0, 160) });
    let content = '收到，本地模拟回复。';
    if (lastUser.includes('--- 工具 1')) {
      content = '已为你完成铁律写入（本地模拟 AI 总结）。';
    } else if (lastUser.includes('【E2E触发AI改铁律】')) {
      const toolCall = '好的，我来更新大纲铁律。\n\n```tool\n{"name":"update_fields","args":{"fields":{"ironRules":"AI工具写入的新铁律OMEGA"}}}\n```';
      content = toolCall;
    }
    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    const chunk1 = { id: 'mock-1', object: 'chat.completion.chunk', created: 1, model: 'mock', choices: [{ index: 0, delta: { content }, finish_reason: null }] };
    const chunk2 = { id: 'mock-1', object: 'chat.completion.chunk', created: 1, model: 'mock', choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] };
    res.write(`data: ${JSON.stringify(chunk1)}\n\n`);
    res.write(`data: ${JSON.stringify(chunk2)}\n\n`);
    res.write('data: [DONE]\n\n');
    res.end();
  });
});

let chromeProc = null;
let ws = null;
let msgId = 0;
const pending = new Map();
const pageErrors = [];

function cdpSend(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++msgId;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
}

async function evalJs(expression) {
  const r = await cdpSend('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) {
    throw new Error('页面脚本异常: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
  }
  return r.result?.value;
}

async function waitFor(fn, desc, timeout = 20000) {
  const run = typeof fn === 'string' ? () => evalJs(fn) : fn;
  const start = Date.now();
  let lastErr = null;
  while (Date.now() - start < timeout) {
    try {
      const v = await run();
      if (v) return v;
    } catch (e) { lastErr = e; }
    await sleep(250);
  }
  throw new Error(`等待超时: ${desc}${lastErr ? ' (' + lastErr.message + ')' : ''}`);
}

let passed = 0;
async function step(name, fn) {
  try {
    await fn();
  } catch (err) {
    try {
      const dump = await evalJs(`(() => {
        const t = document.body.innerText;
        const idx = t.lastIndexOf('AI 助手');
        return t.slice(Math.max(0, t.length - 1800));
      })()`);
      console.error('[DEBUG sidebar/page tail]\n', dump);
    } catch { /* ignore */ }
    console.error('[DEBUG llmRequests]', JSON.stringify(llmRequests, null, 2));
    try {
      const ironDump = await evalJs(`(async () => {
        const ls = JSON.parse(localStorage.getItem('astral-bookshelf-v1') || '{}');
        const idb = JSON.parse((await window.__idbGet('astral-bookshelf-v1')) || '{}');
        const getP = (s) => (s.books || []).find(b => b.id === s.activeBookId)?.project || {};
        const t = [...document.querySelectorAll('textarea')].find(x => x.placeholder.includes('这一卷必须'));
        const vers = JSON.parse((await window.__idbGet('astral-book-versions-v1')) || '{}');
        const vList = Object.values(vers).flat().map(s => ({ label: s.label, reason: s.reason, iron: s.patch.ironRules }));
        return JSON.stringify({ lsIron: getP(ls).ironRules, idbIron: getP(idb).ironRules, domIron: t ? t.value : 'no-dom', vList });
      })()`);
      console.error('[DEBUG ironRules]', ironDump);
      const trace = await evalJs(`(window.__shelfTrace || []).slice(-25)`);
      console.error('[DEBUG shelfTrace]', JSON.stringify(trace));
      const extra = await evalJs(`(async () => {
        const alertEl = document.querySelector('[data-storage-alert]');
        const badge = document.querySelector('[aria-label="查看本地保存状态与空间"]');
        let directOk = null;
        try { directOk = await window.__idbPut('__probe_key', '1'); } catch (e) { directOk = 'ERR:' + e; }
        return JSON.stringify({ alert: alertEl ? alertEl.innerText : null, badgeText: badge ? badge.innerText : null, directOk });
      })()`);
      console.error('[DEBUG storageState]', extra);
      console.error('[DEBUG pageErrors]', JSON.stringify(pageErrors.slice(0, 10)));
      const chatDump = await evalJs(`(() => { try { const s = JSON.parse(localStorage.getItem('astral-bookshelf-v1') || '{}'); const p = (s.books || []).find(b => b.id === s.activeBookId)?.project || {}; const c = p.aiChat || []; return JSON.stringify({ n: c.length, last: (c[c.length - 1]?.content || '').slice(0, 60), hasTrigger: c.some(m => m.content.includes('E2E触发')) }); } catch (e) { return String(e); } })()`);
      console.error('[DEBUG lsAiChat]', chatDump);
      const pdbg = await evalJs(`JSON.stringify({ q: window.__pstoreDebug ? window.__pstoreDebug() : null, sched: (window.__schedLog || []).filter(x => x.k === 'astral-bookshelf-v1').slice(-15) })`);
      console.error('[DEBUG pstore]', pdbg);
    } catch { /* ignore */ }
    throw err;
  }
  passed++;
  console.log(`[PASS] ${name}`);
}

function assert(cond, msg) {
  if (!cond) throw new Error('断言失败: ' + msg);
}

// 页面内通用辅助（字符串注入，所有返回均为可 JSON 序列化值）
const PAGE_HELPERS = `
window.__setVal = (el, val) => {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, val);
  el.dispatchEvent(new Event('input', { bubbles: true }));
};
window.__btn = (text, root = document) => [...root.querySelectorAll('button')].find(b => b.offsetParent !== null && b.textContent.includes(text));
window.__btnExact = (text, root = document) => [...root.querySelectorAll('button')].find(b => b.offsetParent !== null && b.textContent.trim() === text);
window.__idbGet = (key) => new Promise((resolve, reject) => {
  const req = indexedDB.open('astral-tarot-storage', 1);
  req.onsuccess = () => {
    const db = req.result;
    if (!db.objectStoreNames.contains('kv')) { db.close(); resolve(null); return; }
    const tx = db.transaction('kv', 'readonly');
    const g = tx.objectStore('kv').get(key);
    g.onsuccess = () => { const v = g.result; db.close(); resolve(typeof v === 'string' ? v : null); };
    g.onerror = () => { db.close(); reject(g.error); };
  };
  req.onerror = () => reject(req.error);
});
window.__idbPut = (key, val) => new Promise((resolve, reject) => {
  const req = indexedDB.open('astral-tarot-storage', 1);
  req.onsuccess = () => {
    const db = req.result;
    const tx = db.transaction('kv', 'readwrite');
    tx.objectStore('kv').put(val, key);
    tx.oncomplete = () => { db.close(); resolve(true); };
    tx.onerror = () => { db.close(); reject(tx.error); };
  };
  req.onerror = () => reject(req.error);
});
true;
`;

async function goToStudio() {
  await evalJs(`(() => { const b = [...document.querySelectorAll('nav[aria-label="主导航"] button')].find(x => x.textContent.includes('创作工作台')); if (b) b.click(); return !!b; })()`);
  await waitFor(`!!document.querySelector('[aria-label="打开本书历史版本快照"]')`, '创作工作台加载');
}

async function openStudioTab(name) {
  await evalJs(`(() => { const b = [...document.querySelectorAll('[role="tablist"] button')].find(x => x.textContent.includes(${JSON.stringify(name)})); if (b) b.click(); return !!b; })()`);
  await sleep(400);
}

async function getIronTextareaValue() {
  return evalJs(`(() => { const t = [...document.querySelectorAll('textarea')].find(x => x.placeholder.includes('这一卷必须')); return t ? t.value : null; })()`);
}

async function setIronRules(val) {
  await evalJs(`(() => { const t = [...document.querySelectorAll('textarea')].find(x => x.placeholder.includes('这一卷必须')); if (t) window.__setVal(t, ${JSON.stringify(val)}); return !!t; })()`);
  await sleep(250);
}

async function getDraftEditedLength() {
  return evalJs(`(() => { const t = document.querySelector('textarea[aria-label="我的修改稿纯文本编辑"]'); return t ? t.value.length : -1; })()`);
}

async function goDraftPlainEditor() {
  await openStudioTab('初稿·模板BC与改稿');
  await evalJs(`(() => { const g = document.querySelector('[aria-label="修改稿视图模式"]'); if (g) { const bs = [...g.querySelectorAll('button')]; bs[bs.length - 1].click(); } return !!g; })()`);
  await waitFor(`!!document.querySelector('textarea[aria-label="我的修改稿纯文本编辑"]')`, '修改稿纯文本编辑框');
}

async function main() {
  if (!existsSync(path.join(distDir, 'index.html'))) throw new Error('dist 不存在，请先运行 npm run build');
  rmSync(profileDir, { recursive: true, force: true });

  await new Promise((r) => appServer.listen(APP_PORT, '127.0.0.1', r));
  await new Promise((r) => llmServer.listen(LLM_PORT, '127.0.0.1', r));

  chromeProc = launchChrome(profileDir, CDP_PORT);

  try {
    await waitFor(async () => {
      try { const r = await fetch(`http://127.0.0.1:${CDP_PORT}/json/version`); return r.ok; } catch { return false; }
    }, 'Chrome CDP 启动', 15000);

    const targets = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json();
    const pageTarget = targets.find((t) => t.type === 'page');
    ws = new WebSocket(pageTarget.webSocketDebuggerUrl);
    await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && pending.has(msg.id)) {
        const p = pending.get(msg.id); pending.delete(msg.id);
        if (msg.error) p.reject(new Error(msg.error.message)); else p.resolve(msg.result);
      } else if (msg.method === 'Runtime.exceptionThrown') {
        pageErrors.push(msg.params.exceptionDetails?.exception?.description || msg.params.exceptionDetails?.text || 'unknown');
      }
    };

    await cdpSend('Runtime.enable');
    await cdpSend('Page.addScriptToEvaluateOnNewDocument', { source: `try{localStorage.setItem('astral-update-auto-check','false')}catch(e){}` });
    await cdpSend('Page.addScriptToEvaluateOnNewDocument', {
      source: `window.__shelfTrace = [];
        const __origPutTrace = IDBObjectStore.prototype.put;
        IDBObjectStore.prototype.put = function(val, key) {
          if (key === 'astral-bookshelf-v1' || key === 'astral-book-versions-v1') {
            try {
              if (key === 'astral-bookshelf-v1') {
                const s = JSON.parse(val); const b = s.books.find(x => x.id === s.activeBookId);
                window.__shelfTrace.push({ t: Math.round(performance.now()), kind: 'shelf', iron: String(b?.project?.ironRules || '').slice(0, 40) });
              } else {
                const v = JSON.parse(val);
                window.__shelfTrace.push({ t: Math.round(performance.now()), kind: 'vers', n: Object.values(v).reduce((acc, a) => acc + a.length, 0) });
              }
            } catch (e) {}
          }
          return __origPutTrace.call(this, val, key);
        };`,
    });
    await cdpSend('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
    await cdpSend('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });

    await cdpSend('Page.navigate', { url: `http://127.0.0.1:${APP_PORT}/` });
    await waitFor(`!!document.querySelector('[aria-label="查看本地保存状态与空间"]')`, '首页与保存状态徽标加载');
    await evalJs(PAGE_HELPERS);

    await step('1. IndexedDB 主存储自动接管（书架、桌面牌局均已写入 IDB）', async () => {
      await waitFor(async () => {
        return await evalJs(`(async () => {
          const shelf = await window.__idbGet('astral-bookshelf-v1');
          const sess = await window.__idbGet('astral-table-session-v1');
          return !!shelf && !!sess;
        })()`);
      }, 'IDB 键写入完成');
    });

    await step('2. 牌桌抽了 2 张未翻开的牌后刷新页面，桌面牌局原样恢复（项4）', async () => {
      await evalJs(`document.querySelector('[aria-label="开始洗牌并准备抽牌"]')?.click() || window.__btn('洗牌开始占卜')?.click(); true;`);
      await sleep(600);
      await evalJs(`window.__btn('随机抽入下一顺位')?.click(); true;`);
      await sleep(300);
      await evalJs(`window.__btn('随机抽入下一顺位')?.click(); true;`);
      await sleep(400);

      const before = await evalJs(`JSON.parse(localStorage.getItem('astral-table-session-v1'))`);
      assert(before.drawn.length === 2, '刷新前已抽 2 张牌，实际 ' + before.drawn.length);
      assert(before.drawn.every((d) => d.revealed === false), '两张牌均未翻开');
      const beforeIds = before.drawn.map((d) => `${d.cardId}:${d.reversed}`).join(',');

      await cdpSend('Page.reload');
      await waitFor(`!!document.querySelector('[aria-label="查看本地保存状态与空间"]')`, '刷新后页面重载');
      await evalJs(PAGE_HELPERS);
      await sleep(1000);

      const after = await evalJs(`JSON.parse(localStorage.getItem('astral-table-session-v1'))`);
      assert(after.drawn.length === 2, '刷新后仍保留 2 张牌');
      assert(after.drawn.map((d) => `${d.cardId}:${d.reversed}`).join(',') === beforeIds, '刷新后牌面与正逆位完全一致');
      assert(after.phase === 'drawing', '刷新后仍处于抽牌阶段 phase=drawing，实际 ' + after.phase);
      const hintVisible = await evalJs(`document.body.innerText.includes('部分牌已落位但尚未翻开')`);
      assert(hintVisible, '界面上显示「部分牌已落位但尚未翻开」提示');
    });

    await step('3. localStorage 被塞满时，30 万字级大稿仍写入 IndexedDB 且刷新不丢（项1）', async () => {
      await goToStudio();
      await goDraftPlainEditor();
      // 用无业务含义的填充键把 localStorage 填满
      const filled = await evalJs(`(() => {
        try {
          const chunk = 'Z'.repeat(200 * 1024);
          let n = 0;
          while (true) { localStorage.setItem('__e2e_filler_' + n, chunk); n++; if (n > 60) break; }
        } catch (e) {}
        return Object.keys(localStorage).filter(k => k.startsWith('__e2e_filler_')).length;
      })()`);
      assert(filled > 0, 'localStorage 已填充触发容量边界，填充块数 ' + filled);

      const bigMark = 'END_MARK_300K_SAFE';
      const bigDraft = '长'.repeat(300 * 1024) + bigMark;
      await evalJs(`window.__setVal(document.querySelector('textarea[aria-label="我的修改稿纯文本编辑"]'), ${JSON.stringify(bigDraft)}); true;`);
      await sleep(1800);

      const check = await evalJs(`(async () => {
        const idbRaw = await window.__idbGet('astral-bookshelf-v1');
        const idbShelf = JSON.parse(idbRaw);
        const proj = idbShelf.books.find(b => b.id === idbShelf.activeBookId).project;
        return {
          idbHasDraft: proj.draftEdited.endsWith(${JSON.stringify(bigMark)}) && proj.draftEdited.length > 300000,
          localMirrorHasDraft: (localStorage.getItem('astral-bookshelf-v1') || '').includes(${JSON.stringify(bigMark)}),
          alertVisible: !!document.querySelector('[data-storage-alert="error"]'),
        };
      })()`);
      assert(check.idbHasDraft, 'IndexedDB 已保存 30 万字修改稿');
      assert(!check.localMirrorHasDraft, '确认 localStorage 确实写满未存下（证明兜底有效）');
      assert(!check.alertVisible, '只要 IndexedDB 写成功就不误报红色保存失败告警');

      await cdpSend('Page.reload');
      await waitFor(`!!document.querySelector('[aria-label="查看本地保存状态与空间"]')`, '刷新重载');
      await evalJs(PAGE_HELPERS);
      await goToStudio();
      await goDraftPlainEditor();
      const len = await getDraftEditedLength();
      assert(len > 300 * 1024, `刷新后修改稿仍完整（长度 ${len}）`);

      // 清理 localStorage 填充，恢复正常镜像
      await evalJs(`Object.keys(localStorage).filter(k => k.startsWith('__e2e_filler_')).forEach(k => localStorage.removeItem(k)); true;`);
      await sleep(600);
    });

    await step('4. 双写同时失败时弹出红色告警横幅，恢复空间后重试即消除（项1）', async () => {
      await evalJs(`(() => {
        window.__origPut = IDBObjectStore.prototype.put;
        IDBObjectStore.prototype.put = function() { throw new DOMException('quota full simulated', 'QuotaExceededError'); };
        const chunk = 'Q'.repeat(200 * 1024);
        try { for (let i = 0; i < 60; i++) localStorage.setItem('__e2e_fill2_' + i, chunk); } catch (e) {}
        return true;
      })()`);
      // 触发一次修改稿编辑
      const prevLen = await getDraftEditedLength();
      await evalJs(`(() => { const t = document.querySelector('textarea[aria-label="我的修改稿纯文本编辑"]'); window.__setVal(t, t.value + '追加一段'); return true; })()`);
      await waitFor(`!!document.querySelector('[data-storage-alert="error"]')`, '红色保存失败横幅出现', 10000);
      const bannerText = await evalJs(`document.querySelector('[data-storage-alert="error"]').innerText`);
      assert(bannerText.includes('备份'), '告警横幅包含紧急备份按钮');

      // 恢复 IDB 与 localStorage 空间，点击「重试保存」
      await evalJs(`(() => {
        IDBObjectStore.prototype.put = window.__origPut;
        Object.keys(localStorage).filter(k => k.startsWith('__e2e_fill2_')).forEach(k => localStorage.removeItem(k));
        const banner = document.querySelector('[data-storage-alert="error"]');
        window.__btn('重试保存', banner)?.click();
        return true;
      })()`);
      await waitFor(`!document.querySelector('[data-storage-alert]')`, '重试后告警横幅消除', 10000);
      assert(prevLen > 0, '前置修改稿存在');
    });

    await step('5. 手动版本快照：保存 → 差异对比 → 恢复（并自动备份恢复前状态）（项3）', async () => {
      await goToStudio();
      await openStudioTab('铁律与边界线');
      await setIronRules('初始铁律ALPHA');
      await evalJs(`document.querySelector('[aria-label="打开本书历史版本快照"]').click(); true;`);
      await waitFor(`!!document.querySelector('[aria-label="版本历史快照"]')`, '版本历史弹窗打开');

      await evalJs(`window.__setVal(document.querySelector('input[aria-label="新版本备注名称"]'), '里程碑铁律v1'); true;`);
      await evalJs(`window.__btnExact('保存', document.querySelector('[aria-label="版本历史快照"]'))?.click(); true;`);
      await sleep(400);

      await evalJs(`document.querySelector('[aria-label="关闭版本历史弹窗"]').click(); true;`);
      await sleep(300);
      await setIronRules('手改铁律BETA');

      await evalJs(`document.querySelector('[aria-label="打开本书历史版本快照"]').click(); true;`);
      await sleep(500);
      const diffText = await evalJs(`document.querySelector('[aria-label="版本历史快照"]').innerText`);
      assert(diffText.includes('大纲铁律') && diffText.includes('手改铁律BETA'), '对比视图显示大纲铁律差异与当前文本');

      await evalJs(`window.__btn('恢复此版本', document.querySelector('[aria-label="版本历史快照"]'))?.click(); true;`);
      await sleep(250);
      await evalJs(`window.__btnExact('确认恢复', document.querySelector('[aria-label="版本历史快照"]'))?.click(); true;`);
      await sleep(600);

      const restoredVal = await getIronTextareaValue();
      assert(restoredVal === '初始铁律ALPHA', '回滚后铁律恢复为 ALPHA，实际 ' + restoredVal);

      await evalJs(`document.querySelector('[aria-label="关闭版本历史弹窗"]')?.click(); true;`);
      await sleep(600);
      const snaps = await evalJs(`window.__idbGet('astral-book-versions-v1').then(r => JSON.parse(r))`);
      const activeId = await evalJs(`JSON.parse(localStorage.getItem('astral-bookshelf-v1')).activeBookId`);
      const list = snaps[activeId] || [];
      assert(list.some((s) => s.reason === 'manual' && s.label === '里程碑铁律v1'), '存在手动版本快照');
      assert(list.some((s) => s.reason === 'restore'), '存在恢复前自动备份快照');
    });

    await step('6. AI 写工具执行前自动落持久版本快照，刷新后仍在（项3）', async () => {
      // 配置本地 Mock API（写 localStorage + IDB，密钥放 sessionStorage）
      await evalJs(`(async () => {
        const cfg = { format: 'openai', baseUrl: 'http://127.0.0.1:${LLM_PORT}/v1', model: 'mock-model', temperature: 0.8, maxTokens: 16000, streamEnabled: true, autoContinue: false, autoContinueRounds: 3, persistKey: false };
        localStorage.setItem('astral-api-settings-v1', JSON.stringify(cfg));
        sessionStorage.setItem('astral-llm-apikey-session', 'mock-e2e-key');
        await window.__idbPut('astral-api-settings-v1', JSON.stringify(cfg));
        return true;
      })()`);
      await cdpSend('Page.reload');
      await waitFor(`!!document.querySelector('[aria-label="打开 AI 对话侧边栏顶部按钮"]')`, '刷新完成');
      await evalJs(PAGE_HELPERS);

      await evalJs(`(async () => { document.querySelector('[aria-label="打开 AI 对话侧边栏顶部按钮"]').click(); const t0 = Date.now(); while (!document.querySelector('textarea[aria-label="AI 对话输入框"]') && Date.now() - t0 < 10000) await new Promise(r => setTimeout(r, 60)); return !!document.querySelector('textarea[aria-label="AI 对话输入框"]'); })()`);
      await sleep(500);
      await evalJs(`window.__setVal(document.querySelector('input[aria-label="新版本备注名称"]') || [...document.querySelectorAll('textarea')].find(t => t.placeholder.includes('发送')), '【E2E触发AI改铁律】'); true;`);
      await sleep(200);
      const clicked = await evalJs(`(() => { const b = [...document.querySelectorAll('button')].find(x => x.offsetParent !== null && x.textContent.trim() === '发送' && !x.disabled); if (b) { b.click(); return true; } return false; })()`);
      assert(clicked, '点击发送按钮');

      await waitFor(async () => {
        return await evalJs(`(async () => {
          try {
            const s = JSON.parse((await window.__idbGet('astral-bookshelf-v1')) || '{}');
            const p = s.books && s.books.find(b => b.id === s.activeBookId)?.project;
            return !!p && typeof p.ironRules === 'string' && p.ironRules.includes('AI工具写入的新铁律OMEGA');
          } catch { return false; }
        })()`);
      }, 'AI 工具把新铁律写入项目', 20000);

      await waitFor(async () => {
        return await evalJs(`window.__idbGet('astral-book-versions-v1').then(r => {
          const m = JSON.parse(r || '{}');
          return Object.values(m).some(arr => arr.some(s => s.reason === 'ai-write' && s.patch && s.patch.ironRules && s.patch.ironRules !== 'AI工具写入的新铁律OMEGA'));
        })`);
      }, 'IndexedDB 中出现 AI 修改前自动快照');

      await cdpSend('Page.reload');
      await waitFor(`!!document.querySelector('[aria-label="打开 AI 对话侧边栏顶部按钮"]')`, '再次刷新完成');
      await evalJs(PAGE_HELPERS);
      await sleep(1000);
      const stillThere = await evalJs(`window.__idbGet('astral-book-versions-v1').then(r => {
        const m = JSON.parse(r || '{}');
        return Object.values(m).some(arr => arr.some(s => s.reason === 'ai-write'));
      })`);
      assert(stillThere, '刷新后 AI 自动快照依然保存在 IndexedDB 中');
    });

    await step('7. 硬截断移除与分页：42 局抽牌档案、85 条 AI 对话、60 条占卜记录完整保留（项2）', async () => {
      await evalJs(`(async () => {
        const shelf = JSON.parse(await window.__idbGet('astral-bookshelf-v1') || localStorage.getItem('astral-bookshelf-v1'));
        const b = shelf.books.find(x => x.id === shelf.activeBookId);
        b.project.drawArchive = Array.from({ length: 42 }, (_, i) => ({
          id: 'arc-' + i, sessionId: 'sess-' + i, createdAt: new Date(Date.now() - i * 60000).toISOString(),
          spreadId: 'three', stage: 'premise', label: '档案#' + i, cards: [],
        }));
        b.project.aiChat = Array.from({ length: 85 }, (_, i) => ({
          id: 'chat-' + i, role: i % 2 ? 'assistant' : 'user', content: '【MSG-' + String(i).padStart(3, '0') + '】', createdAt: new Date().toISOString(),
        }));
        const shelfRaw = JSON.stringify(shelf);
        localStorage.setItem('astral-bookshelf-v1', shelfRaw);
        await window.__idbPut('astral-bookshelf-v1', shelfRaw);

        const recs = Array.from({ length: 60 }, (_, i) => ({
          id: 'rec-' + i, spreadId: 'three', topic: 'general', question: '问题' + i, cards: [], createdAt: new Date(Date.now() - i * 3600000).toISOString(),
        }));
        const recRaw = JSON.stringify(recs);
        localStorage.setItem('astral-history-v1', recRaw);
        await window.__idbPut('astral-history-v1', recRaw);
        return true;
      })()`);

      await cdpSend('Page.reload');
      await waitFor(`!!document.querySelector('[aria-label="查看本地保存状态与空间"]')`, '分页测试数据载入刷新');
      await evalJs(PAGE_HELPERS);
      await sleep(1500);

      // 触发一次项目更新，验证 mergeCreativeProject 不会再把 42/85 截断
      await goToStudio();
      await openStudioTab('铁律与边界线');
      await setIronRules((await getIronTextareaValue()) + '\n触发一次保存');
      await sleep(1000);
      const counts = await evalJs(`(async () => {
        const s = JSON.parse(await window.__idbGet('astral-bookshelf-v1'));
        const p = s.books.find(x => x.id === s.activeBookId).project;
        return { arc: p.drawArchive.length, chat: p.aiChat.length };
      })()`);
      assert(counts.arc === 42 && counts.chat === 85, `落库后仍有 42 档案 / 85 对话，实际 ${counts.arc}/${counts.chat}`);

      // 抽牌档案分页
      await openStudioTab('抽牌档案');
      const countArchiveDom = `document.querySelectorAll('button').length && [...document.querySelectorAll('button')].filter(b => b.textContent.includes('在牌桌还原此局')).length`;
      const n0 = await evalJs(countArchiveDom);
      assert(n0 === 12, `抽牌档案首屏显示 12 局，实际 ${n0}`);
      await evalJs(`window.__btn('再显示 20 局')?.click(); true;`);
      await sleep(300);
      const n1 = await evalJs(countArchiveDom);
      assert(n1 === 32, `再显示 20 局后为 32 局，实际 ${n1}`);
      await evalJs(`window.__btnExact('全部展开')?.click(); true;`);
      await sleep(300);
      const n2 = await evalJs(countArchiveDom);
      assert(n2 === 42, `全部展开为 42 局，实际 ${n2}`);

      // 历史记录分页
      await evalJs(`(() => { [...document.querySelectorAll('nav[aria-label="主导航"] button')].find(x => x.textContent.includes('占卜记录'))?.click(); return true; })()`);
      await sleep(600);
      const h0 = await evalJs(`[...document.querySelectorAll('button')].filter(b => b.textContent.includes('载入牌桌')).length`);
      assert(h0 === 24, `占卜记录首屏显示 24 条，实际 ${h0}`);
      assert(await evalJs(`!!window.__btn('导出全部 (60)')`), '存在「导出全部 (60)」按钮');
      await evalJs(`window.__btnExact('全部展开')?.click(); true;`);
      await sleep(300);
      const h1 = await evalJs(`[...document.querySelectorAll('button')].filter(b => b.textContent.includes('载入牌桌')).length`);
      assert(h1 === 60, `历史记录全部展开为 60 条，实际 ${h1}`);

      // AI 对话分页
      await evalJs(`(async () => { document.querySelector('[aria-label="打开 AI 对话侧边栏顶部按钮"]').click(); const t0 = Date.now(); while (!document.querySelector('textarea[aria-label="AI 对话输入框"]') && Date.now() - t0 < 10000) await new Promise(r => setTimeout(r, 60)); return !!document.querySelector('textarea[aria-label="AI 对话输入框"]'); })()`);
      await sleep(600);
      const chatState = await evalJs(`(() => {
        const btn = window.__btn('加载更早的');
        const txt = document.body.innerText;
        return { hasBtn: !!btn, btnText: btn ? btn.textContent : '', hasFirst: txt.includes('【MSG-000】'), hasLast: txt.includes('【MSG-084】') };
      })()`);
      assert(chatState.hasBtn && chatState.btnText.includes('45'), 'AI 对话顶部出现折叠 45 条的加载按钮：' + chatState.btnText);
      assert(!chatState.hasFirst && chatState.hasLast, 'AI 对话默认只渲染最近 40 条');
      await evalJs(`window.__btn('加载更早的')?.click(); true;`);
      await sleep(300);
      assert(await evalJs(`document.body.innerText.includes('【MSG-000】')`), '点击加载更早后最早的消息 MSG-000 显示出来');
    });

    assert(pageErrors.length === 0, '整个 E2E 过程中不应有未捕获页面异常: ' + pageErrors.slice(0, 3).join(' | '));
    console.log(`\n全部 ${passed} 组端到端测试通过，且无未捕获页面异常！`);
  } finally {
    try { if (ws) ws.close(); } catch { /* ignore */ }
    if (chromeProc) {
      stopChrome(chromeProc);
    }
    appServer.close();
    llmServer.close();
    try { rmSync(profileDir, { recursive: true, force: true, maxRetries: 6, retryDelay: 300 }); } catch { /* ignore */ }
  }
}

main().catch((e) => {
  console.error('[E2E FAILED]', e);
  process.exit(1);
});
