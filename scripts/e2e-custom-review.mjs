/**
 * 自定义牌阵编辑器（项14）+ 事后复盘应验笔记（项15）端到端验证：
 * - 全部大模型请求打本地 Mock SSE（端口 4202），零真实额度；
 * - 验证拖动坐标（CDP Input.dispatchMouseEvent 真实鼠标事件）、增删牌位、保存持久化、自定义牌阵抽牌与 AI 解析提示词；
 * - 验证事后反馈栏自动保存、刷新不丢、upsertRecord 再保存不覆盖反馈、按牌阵/牌筛选与复盘集 .md 实际下载文件内容。
 */
import { createServer } from 'node:http';
import { launchChrome, stopChrome } from './e2e-chrome.mjs';
import { readFileSync, existsSync, rmSync, readdirSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distDir = path.join(root, 'dist');
const profileDir = path.join(root, 'node_modules', '.cache', 'astral-e2e-custom-review-profile');
const downloadDir = path.join(root, 'node_modules', '.cache', 'astral-e2e-review-downloads');
const APP_PORT = 4191, LLM_PORT = 4202, CDP_PORT = 9339;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.png': 'image/png' };
const appServer = createServer((req, res) => {
  const u = decodeURIComponent((req.url || '/').split('?')[0]);
  let fp = path.join(distDir, u === '/' ? 'index.html' : u);
  if (!fp.startsWith(distDir) || !existsSync(fp) || u.endsWith('/')) fp = path.join(distDir, 'index.html');
  try { res.writeHead(200, { 'Content-Type': mime[path.extname(fp)] || 'application/octet-stream' }); res.end(readFileSync(fp)); } catch { res.writeHead(404); res.end(); }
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
    llmRequests.push(body);
    const content = '自定义牌阵 AI 模拟解析：已结合全部自定义牌位含义给出结论。';
    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache' });
    res.write(`data: ${JSON.stringify({ id: 'm1', object: 'chat.completion.chunk', created: 1, model: 'mock', choices: [{ index: 0, delta: { content }, finish_reason: null }] })}\n\n`);
    res.write(`data: ${JSON.stringify({ id: 'm1', object: 'chat.completion.chunk', created: 1, model: 'mock', choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`);
    res.end();
  });
});

let chromeProc = null, ws = null, msgId = 0;
const pending = new Map();
const pageErrors = [];
const cdpSend = (method, params = {}) => new Promise((resolve, reject) => { const id = ++msgId; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
async function evalJs(expression) {
  const r = await cdpSend('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error('页面脚本异常: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
  return r.result?.value;
}
async function waitFor(fn, desc, timeout = 20000) {
  const run = typeof fn === 'string' ? () => evalJs(fn) : fn;
  const start = Date.now(); let lastErr = null;
  while (Date.now() - start < timeout) {
    try { const v = await run(); if (v) return v; } catch (e) { lastErr = e; }
    await sleep(200);
  }
  throw new Error(`等待超时: ${desc}${lastErr ? ' (' + lastErr.message + ')' : ''}`);
}
function assert(cond, msg) { if (!cond) throw new Error('断言失败: ' + msg); }
let passed = 0;
async function step(name, fn) {
  try { await fn(); } catch (err) {
    try { console.error('[DEBUG tail]', (await evalJs('document.body.innerText')).slice(-2000)); } catch {}
    throw err;
  }
  passed++;
  console.log(`[PASS] ${name}`);
}

function findNewFile(beforeSet, prefix) {
  const files = readdirSync(downloadDir).filter((f) => f.startsWith(prefix) && !beforeSet.has(f) && !f.endsWith('.crdownload'));
  return files.length ? path.join(downloadDir, files[0]) : null;
}

const HELPERS = `
window.__setVal = (el, val) => {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, val);
  el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : el.type === 'number' || el.type === 'range' ? 'input' : 'input', { bubbles: true }));
};
window.__btn = (t, root = document) => [...root.querySelectorAll('button')].find(b => b.offsetParent !== null && b.textContent.includes(t));
window.__btnExact = (t, root = document) => [...root.querySelectorAll('button')].find(b => b.offsetParent !== null && b.textContent.trim() === t);
window.__readRecords = () => JSON.parse(localStorage.getItem('astral-history-v1') || '[]');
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
true;
`;

async function readRecordsIdb() {
  return evalJs(`new Promise((resolve) => {
    const req = indexedDB.open('astral-tarot-storage', 1);
    req.onsuccess = () => {
      const db = req.result; const tx = db.transaction('kv', 'readonly');
      const g = tx.objectStore('kv').get('astral-history-v1');
      g.onsuccess = () => { db.close(); resolve(g.result ? JSON.parse(g.result) : []); };
      g.onerror = () => { db.close(); resolve([]); };
    };
    req.onerror = () => resolve([]);
  })`);
}

async function main() {
  rmSync(profileDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  rmSync(downloadDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  mkdirSync(downloadDir, { recursive: true });
  await new Promise((r) => appServer.listen(APP_PORT, '127.0.0.1', r));
  await new Promise((r) => llmServer.listen(LLM_PORT, '127.0.0.1', r));
  chromeProc = launchChrome(profileDir, CDP_PORT);

  try {
    await waitFor(async () => { try { return (await fetch(`http://127.0.0.1:${CDP_PORT}/json/version`)).ok; } catch { return false; } }, 'Chrome CDP 启动');
    const targets = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json();
    ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
    await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); }
      else if (m.method === 'Runtime.exceptionThrown') pageErrors.push(m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text || 'err');
      else if (m.method === 'Fetch.requestPaused') {
        const url = m.params.request?.url || '';
        if (url.startsWith('http://127.0.0.1:') || url.startsWith('data:') || url.startsWith('blob:')) {
          cdpSend('Fetch.continueRequest', { requestId: m.params.requestId }).catch(() => {});
        } else {
          cdpSend('Fetch.failRequest', { requestId: m.params.requestId, errorReason: 'BlockedByClient' }).catch(() => {});
        }
      }
    };
    await cdpSend('Page.enable'); await cdpSend('Runtime.enable');
    await cdpSend('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
    const origOnMessage = ws.onmessage;
    try {
      await cdpSend('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: downloadDir });
    } catch {
      await cdpSend('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloadDir });
    }
    await cdpSend('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });

    await cdpSend('Page.navigate', { url: `http://127.0.0.1:${APP_PORT}/` });
    await waitFor(`!!document.querySelector('button[aria-label="自定义牌阵编辑器"]')`, '首页加载');
    await evalJs(HELPERS);
    await sleep(1000);

    await step('1. 自定义牌阵编辑器：模板复制、增删改、真实鼠标拖动坐标、保存与刷新持久（项14）', async () => {
      await evalJs(`(async () => {
        const cfg = { format: 'openai', baseUrl: 'http://127.0.0.1:${LLM_PORT}/v1', model: 'mock-model', temperature: 0.8, maxTokens: 16000, streamEnabled: true, autoContinue: false, persistKey: false };
        localStorage.setItem('astral-api-settings-v1', JSON.stringify(cfg));
        sessionStorage.setItem('astral-llm-apikey-session', 'mock-custom-key');
        await window.__idbPut('astral-api-settings-v1', JSON.stringify(cfg));
        return true;
      })()`);

      await evalJs(`document.querySelector('button[aria-label="自定义牌阵编辑器"]').click(); true;`);
      await waitFor(`!!document.querySelector('[role="dialog"][aria-label="自定义牌阵编辑器"]')`, '编辑器弹窗打开');

      // 先测试名称为空拦截
      await evalJs(`window.__setVal(document.querySelector('input[aria-label="自定义牌阵名称"]'), ''); true;`);
      await evalJs(`document.querySelector('button[aria-label="保存自定义牌阵"]').click(); true;`);
      assert(await evalJs(`!!document.querySelector('[data-custom-save-error]')`), '名称为空保存被拦截并提示');

      await evalJs(`window.__setVal(document.querySelector('input[aria-label="自定义牌阵名称"]'), '我的三方复盘'); true;`);
      // 复制内置「三张牌」模板（名称保持草稿名）
      await evalJs(`window.__setVal(document.querySelector('select[aria-label="内置牌阵模板选择"]'), 'three'); true;`);
      await evalJs(`document.querySelector('button[aria-label="载入内置牌阵模板"]').click(); true;`);
      await sleep(150);
      assert(await evalJs(`document.querySelectorAll('[data-editor-pos]').length`) === 3, '模板复制后变为模板牌位数 3');
      assert(await evalJs(`document.querySelector('input[aria-label="自定义牌阵名称"]').value`) === '我的三方复盘', '复制模板保留自定义名称');

      // 改第 1 个牌位名称与含义（列表输入框）
      await evalJs(`window.__setVal(document.querySelector('[data-pos-name-input]'), '核心课题'); true;`);
      await evalJs(`window.__setVal(document.querySelectorAll('[data-pos-hint-input]')[0], '这件事最核心的矛盾是什么？'); true;`);

      // 添加第 4 个牌位并自动选中
      await evalJs(`document.querySelector('button[aria-label="添加牌位"]').click(); true;`);
      await sleep(150);
      assert(await evalJs(`document.querySelectorAll('[data-editor-pos]').length`) === 4, '添加后变 4 个牌位');
      await evalJs(`window.__setVal(document.querySelector('input[aria-label="当前牌位名称"]'), '外部变量'); true;`);
      await evalJs(`window.__setVal(document.querySelector('textarea[aria-label="当前牌位含义"]'), '计划之外的突发变量是什么？'); true;`);

      // 真实鼠标拖动第 1 个牌位
      const before = await evalJs(`(() => { const el = document.querySelectorAll('[data-editor-pos]')[0]; const r = el.getBoundingClientRect(); return { x: r.left + r.width/2, y: r.top + r.height/2, posX: parseFloat(el.style.left), posY: parseFloat(el.style.top) }; })()`);
      await cdpSend('Input.dispatchMouseEvent', { type: 'mousePressed', x: before.x, y: before.y, button: 'left', clickCount: 1, buttons: 1 });
      await sleep(60);
      await cdpSend('Input.dispatchMouseEvent', { type: 'mouseMoved', x: before.x + 90, y: before.y - 45, button: 'left', buttons: 1 });
      await sleep(60);
      await cdpSend('Input.dispatchMouseEvent', { type: 'mouseReleased', x: before.x + 90, y: before.y - 45, button: 'left', clickCount: 1, buttons: 0 });
      await sleep(200);
      const afterDrag = await evalJs(`(() => { const el = document.querySelectorAll('[data-editor-pos]')[0]; return { posX: parseFloat(el.style.left), posY: parseFloat(el.style.top) }; })()`);
      assert(afterDrag.posX !== before.posX && afterDrag.posY !== before.posY, `真实鼠标拖拽后坐标改变：(${before.posX},${before.posY}) → (${afterDrag.posX},${afterDrag.posY})`);

      // 精确数字输入第 4 牌位坐标（先选中第 4 牌位）
      await evalJs(`document.querySelectorAll('[data-pos-name-input]')[3].focus(); true;`);
      await sleep(150);
      assert(await evalJs(`document.querySelector('input[aria-label="当前牌位名称"]').value`) === '外部变量', '第 4 个牌位已被选中');
      await evalJs(`window.__setVal(document.querySelector('input[aria-label="当前牌位X坐标"]'), '78'); window.__setVal(document.querySelector('input[aria-label="当前牌位Y坐标"]'), '64'); true;`);
      await sleep(100);
      assert(await evalJs(`document.querySelectorAll('[data-editor-pos]')[3].style.left`) === '78%', '第 4 牌位 X 精确坐标为 78%');

      await evalJs(`document.querySelector('button[aria-label="保存自定义牌阵"]').click(); true;`);
      await waitFor(`!document.querySelector('[role="dialog"][aria-label="自定义牌阵编辑器"]')`, '保存后编辑器关闭');
      await sleep(400);
      const currentTitle = await evalJs(`document.querySelector('[data-board-zoom-wrap]')?.parentElement?.innerText.includes('我的三方复盘') || document.body.innerText.includes('我的三方复盘')`);
      assert(currentTitle, '保存后牌桌自动切换到「我的三方复盘」');
      const customId = await evalJs(`JSON.parse(localStorage.getItem('astral-spread-id'))`);
      assert(String(customId).startsWith('custom_'), '当前 spreadId 为 custom_ 前缀');
      assert(await evalJs(`document.querySelectorAll('[data-spread-canvas="desktop"] > div[data-pos-id]').length`) === 4, '桌面画布渲染出 4 个自定义牌位');

      // 持久化检查
      await sleep(700);
      await cdpSend('Page.reload');
      await sleep(900);
      await evalJs(HELPERS);
      await waitFor(`!!document.querySelector('button[aria-label="自定义牌阵编辑器"]')`, '刷新后加载');
      await sleep(1200);
      assert(JSON.parse(await evalJs(`localStorage.getItem('astral-spread-id')`)) === customId, '刷新后仍是自定义牌阵');
      assert(await evalJs(`document.querySelectorAll('[data-spread-canvas="desktop"] > div[data-pos-id]').length`) === 4, '刷新后自定义牌阵 4 个牌位原样渲染');

      // 牌阵选择弹窗检查「我的牌阵」分类与 26 种总数
      await evalJs(`window.__btn('牌阵库').click(); true;`);
      await waitFor(`!!document.querySelector('#spread-picker-title')`, '牌阵库弹窗打开');
      assert(await evalJs(`document.querySelector('#spread-picker-title').parentElement.innerText.includes('26 种牌阵')`), '牌阵库总数显示 26 种（内置 25 + 我的 1）');
      await evalJs(`[...document.querySelectorAll('button')].find(b => b.textContent.trim().startsWith('我的牌阵')).click(); true;`);
      await sleep(150);
      assert(await evalJs(`!!document.querySelector('button[aria-label="编辑自定义牌阵-我的三方复盘"]')`), '「我的牌阵」分类下显示该牌阵与编辑入口');
      await evalJs(`document.querySelector('button[aria-label="关闭牌阵选择"]').click(); true;`);
      return customId;
    });

    let savedCustomId = '';
    // 保存 customId 供后续步骤断言使用（从第 1 步内读取一次）
    savedCustomId = JSON.parse(await evalJs(`localStorage.getItem('astral-spread-id')`));
    const pos4Id = await evalJs(`document.querySelectorAll('[data-spread-canvas="desktop"] > div[data-pos-id]')[3].getAttribute('data-pos-id')`);

    await step('2. 自定义牌阵完整抽牌、Mock AI 解析（提示词含自定义牌位含义）、入记录与导出清单（项14）', async () => {
      await evalJs(`document.querySelector('button[aria-label="开始洗牌并准备抽牌"]').click(); true;`);
      await sleep(400);
      await evalJs(`window.__btnExact('跳过动画直接抽牌')?.click(); true;`);
      await sleep(300);
      await evalJs(`window.__btn('全部抽完并翻开').click(); true;`);
      await waitFor(`window.__readRecords().some(r => r.spreadId === ${JSON.stringify(savedCustomId)} && r.cards.length === 4 && r.cards.every(c => c.revealed))`, '自定义牌阵抽满翻开并自动入占卜记录');
      await sleep(700);
      const recs = await readRecordsIdb();
      assert(recs.some((r) => r.spreadId === savedCustomId), '占卜记录已双写落盘到 IndexedDB');

      await waitFor(`!!document.querySelector('button[data-action="ai-spread-run"]')`, '懒加载 AI 解析按钮就绪');
      await evalJs(`document.querySelector('button[data-action="ai-spread-run"]').scrollIntoView({ block: 'center' }); true;`);
      await sleep(150);
      await evalJs(`document.querySelector('button[data-action="ai-spread-run"]').click(); true;`);
      await waitFor(`document.body.innerText.includes('自定义牌阵 AI 模拟解析')`, 'Mock AI 解析完成');
      await waitFor(`window.__readRecords().some(r => r.spreadId === ${JSON.stringify(savedCustomId)} && (r.aiReading || '').includes('自定义牌阵 AI 模拟解析'))`, 'AI 解析自动写入对应占卜记录');
      const promptBody = llmRequests[llmRequests.length - 1] || '';
      assert(promptBody.includes('外部变量') && promptBody.includes('计划之外的突发变量是什么？'), '发给 AI 的提示词包含自定义牌位名称「外部变量」与自定义含义');

      // 导出仅牌阵清单 .md（自定义牌阵走同一导出通道）
      const beforeFiles = new Set(readdirSync(downloadDir));
      const listBtn = await evalJs(`(() => { const b = window.__btnExact('牌阵清单 .md'); if (!b) return false; b.scrollIntoView({ block: 'center' }); b.click(); return true; })()`);
      assert(listBtn, '点击导出「牌阵清单 .md」');
      const f = await waitFor(() => Promise.resolve(findNewFile(beforeFiles, '星谕塔罗-牌阵清单-我的三方复盘')), '自定义牌阵清单 .md 落盘');
      const txt = readFileSync(f, 'utf-8');
      assert(txt.includes('外部变量') && txt.includes('我的三方复盘'), '导出的牌阵清单包含自定义牌位与牌阵名');

      // 自定义牌局 AI 解析后保存，再测项15复盘
      await sleep(800);
    });

    await step('3. 事后复盘（应验笔记）：写反馈、刷新持久、再保存不覆盖、筛选与导出复盘集（项15）', async () => {
      // 额外注入两条已知牌面的历史记录用于按牌/按牌阵筛选验证
      const customRec = (await readRecordsIdb()).find((r) => r.spreadId === savedCustomId);
      assert(customRec, '找到自定义牌阵那条自动记录');
      await evalJs(`(async () => {
        const cur = JSON.parse(localStorage.getItem('astral-history-v1') || '[]');
        const extra1 = {
          id: 'e2e-seed-fool', createdAt: '2026-12-20T08:00:00.000Z', spreadId: 'single', topic: 'general', question: '愚人问题标记',
          cards: [{ positionId: 'p1', cardId: 0, reversed: false, revealed: true, drawOrder: 0 }],
        };
        const extra2 = {
          id: 'e2e-seed-star', createdAt: '2026-12-21T08:00:00.000Z', spreadId: 'three', topic: 'career', question: '星星问题标记',
          cards: [{ positionId: 'p1', cardId: 17, reversed: false, revealed: true, drawOrder: 0 }],
        };
        const list = [cur[0], extra2, extra1, ...cur.slice(1)];
        const raw = JSON.stringify(list);
        localStorage.setItem('astral-history-v1', raw);
        await new Promise((resolve, reject) => {
          const req = indexedDB.open('astral-tarot-storage', 1);
          req.onsuccess = () => { const db = req.result; const tx = db.transaction('kv', 'readwrite'); tx.objectStore('kv').put(raw, 'astral-history-v1'); tx.oncomplete = () => { db.close(); resolve(true); }; tx.onerror = () => reject(tx.error); };
          req.onerror = () => reject(req.error);
        });
        return true;
      })()`);
      await cdpSend('Page.reload');
      await sleep(900);
      await evalJs(HELPERS);
      await waitFor(`!!document.querySelector('[aria-label="查看本地保存状态与空间"]')`, '重载完成');
      await sleep(1200);
      await evalJs(`window.__btn('占卜记录').click(); true;`);
      await waitFor(`!!document.querySelector('[data-review-filter-bar]')`, '进入占卜记录且筛选条出现');

      const targetRecId = customRec.id;
      const blockSel = `[data-feedback-block="${targetRecId}"] textarea[aria-label="事后反馈内容"]`;
      assert(await evalJs(`document.querySelector('[data-review-badge="none"]') !== null`), '未复盘记录显示「待复盘」徽标');

      await evalJs(`window.__setVal(document.querySelector(${JSON.stringify(blockSel)}), '三天后项目拿到了外部注资，正好对上外部变量那张牌！'); true;`);
      await sleep(500);
      await evalJs(`(() => { const b = document.querySelector('[data-feedback-block=${targetRecId}] select[aria-label="应验状态"]'); window.__setVal(b, 'hit'); return true; })()`);
      await sleep(700);
      assert(await evalJs(`document.querySelector('[data-feedback-block="${targetRecId}"]').parentElement.querySelector('[data-review-badge="done"]').innerText.includes('应验')`), '卡片徽标变为「已复盘 · 应验」');

      // 刷新后复盘持久保留
      await cdpSend('Page.reload');
      await sleep(900);
      await evalJs(HELPERS);
      await waitFor(`!!document.querySelector('[aria-label="查看本地保存状态与空间"]')`, '刷新后加载');
      await sleep(1200);
      await evalJs(`window.__btn('占卜记录').click(); true;`);
      await waitFor(`document.querySelector(${JSON.stringify(blockSel)})?.value.includes('外部注资')`, '刷新后事后反馈内容完整保留');

      // 牌桌「再保存」覆盖测试：载入该记录到牌桌并点保存记录，反馈不能被冲掉
      await evalJs(`[...document.querySelectorAll('[data-history-card="${targetRecId}"] button')].find(b => b.textContent.includes('载入牌桌')).click(); true;`);
      await sleep(1200);
      const onTable = await evalJs(`document.querySelector('[data-spread-canvas="desktop"]') !== null`);
      assert(onTable, '已载入自定义牌局回到牌桌');
      await evalJs(`window.__btnExact('已自动保存')?.click(); window.__btnExact('保存记录')?.click(); true;`);
      await sleep(800);
      const recAfterSave = (await readRecordsIdb()).find((r) => r.id === targetRecId);
      assert(recAfterSave && recAfterSave.feedback.includes('外部注资'), '牌桌重新保存记录不会清空已写的复盘反馈');

      // 回到历史页做筛选与导出
      await evalJs(`window.__btn('占卜记录').click(); true;`);
      await waitFor(`!!document.querySelector('[data-review-filter-bar]')`, '回到占卜记录页');

      // 按牌阵筛选（自定义牌阵）
      await evalJs(`window.__setVal(document.querySelector('select[aria-label="按牌阵筛选复盘"]'), ${JSON.stringify(savedCustomId)}); true;`);
      await sleep(250);
      assert(await evalJs(`document.querySelector('[data-review-filter-count]').innerText.includes('筛出 1 /')`), '按自定义牌阵筛选只剩 1 条');

      // 按牌筛选：愚人 cardId=0 在 seed-fool（如抽到的牌里恰好没有愚人则筛出 0；单独筛选验证）
      await evalJs(`window.__setVal(document.querySelector('select[aria-label="按牌阵筛选复盘"]'), 'all'); window.__setVal(document.querySelector('select[aria-label="按牌筛选复盘"]'), '0'); true;`);
      await sleep(250);
      assert(await evalJs(`document.body.innerText.includes('愚人问题标记')`), '按愚人（cardId=0）筛选命中含愚人的记录且不含自定义记录问题');
      assert(!(await evalJs(`document.body.innerText.includes('星星问题标记')`)), '按牌筛选时不包含不含该牌的记录');

      // 勾选只看已写复盘 → 愚人那条未写反馈应被排除 → 筛出 0 条
      // 先用唯一问题文本「愚人问题标记」锁定范围（避免随机抽出的自定义记录恰好含愚人 cardId=0 导致结果非确定性）
      await evalJs(`window.__setVal(document.querySelector('select[aria-label="按牌筛选复盘"]'), 'all'); window.__setVal(document.querySelector('input[aria-label="复盘关键词筛选"]'), '愚人问题标记'); true;`);
      await sleep(250);
      assert(await evalJs(`document.querySelector('[data-review-filter-count]').innerText.includes('筛出 1 /')`), '按愚人问题标记关键词锁定到唯一未复盘种子记录');
      await evalJs(`document.querySelector('input[aria-label="只看写了事后反馈的记录"]').click(); true;`);
      await sleep(250);
      assert(await evalJs(`document.querySelector('[data-review-filter-count]').innerText.includes('筛出 0 /')`), '叠加「只看已写复盘」后未写反馈的愚人记录被排除');

      // 空范围导出复盘集 → 提示不下载文件
      const beforeEmptyDl = new Set(readdirSync(downloadDir));
      await evalJs(`document.querySelector('button[aria-label="导出复盘集"]').click(); true;`);
      await sleep(500);
      assert(await evalJs(`document.querySelector('[data-review-tip]')?.innerText.includes('还没有可导出的复盘笔记')`), '无复盘内容时给出明确提示而不下载空文件');
      assert(!findNewFile(beforeEmptyDl, '塔罗事后复盘集'), '空范围没有产生复盘集下载文件');

      // 清除筛选 → 按关键词/牌阵筛选到已复盘记录 → 导出复盘集
      await evalJs(`document.querySelector('button[aria-label="清除复盘筛选条件"]').click(); true;`);
      await sleep(250);
      await evalJs(`window.__setVal(document.querySelector('input[aria-label="复盘关键词筛选"]'), '外部注资'); true;`);
      await sleep(250);
      assert(await evalJs(`document.querySelector('[data-review-filter-count]').innerText.includes('筛出 1 /')`), '关键词「外部注资」只匹配到复盘文字本身的那条记录');

      const beforeReviewDl = new Set(readdirSync(downloadDir));
      await evalJs(`document.querySelector('button[aria-label="导出复盘集"]').click(); true;`);
      const reviewFile = await waitFor(() => Promise.resolve(findNewFile(beforeReviewDl, '塔罗事后复盘集')), '复盘集 .md 下载落盘');
      const reviewText = readFileSync(reviewFile, 'utf-8');
      assert(reviewText.includes('事后复盘集（共 1 条）') && reviewText.includes('三天后项目拿到了外部注资') && reviewText.includes('应验标记：应验'), '复盘集文件包含事后反馈正文与应验状态');
      assert(!reviewText.includes('星星问题标记'), '筛选外的未复盘记录没有被混入复盘集');

      // 单条导出包含「事后复盘与应验笔记」章节
      const beforeOneDl = new Set(readdirSync(downloadDir));
      await evalJs(`document.querySelector('button[aria-label="导出该次记录"]').click(); true;`);
      const oneFile = await waitFor(() => Promise.resolve(findNewFile(beforeOneDl, '塔罗记录-')), '单条记录导出落盘');
      assert(readFileSync(oneFile, 'utf-8').includes('## 事后复盘与应验笔记'), '单条导出 Markdown 含事后复盘章节');
    });

    assert(pageErrors.length === 0, '不应有未捕获页面异常: ' + pageErrors.slice(0, 3).join(' | '));
    console.log(`\n自定义牌阵与事后复盘全部 ${passed} 组端到端测试通过，Mock 模型零真实额度！`);
  } finally {
    try { if (ws) ws.close(); } catch {}
    stopChrome(chromeProc);
    appServer.close(); llmServer.close();
    try { rmSync(profileDir, { recursive: true, force: true, maxRetries: 6, retryDelay: 300 }); } catch {}
    try { rmSync(downloadDir, { recursive: true, force: true, maxRetries: 6, retryDelay: 300 }); } catch {}
  }
}

main().catch((e) => { console.error('[E2E FAILED]', e); process.exit(1); });
