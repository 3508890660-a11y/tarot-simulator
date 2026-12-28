/**
 * AI 自主联网搜索工具（项11）+ 牌布缩放与适应屏幕（项13）端到端验证：
 * - 搜索请求只打到本地 Mock Tavily HTTP 服务（端口 4201），绝不消耗真实搜索额度；
 * - 大模型只打本地 Mock SSE 服务（端口 4200），验证默认关拦截、开启后执行、单批并发上限保护；
 * - 牌布缩放验证加减/滑块/百分比/刷新持久化，以及 13 张黄道十二宫一键「适应屏幕」；
 * - 独立临时 Chrome profile（CDP 9338），跑完自动清理。
 */
import { createServer } from 'node:http';
import { spawn, execSync } from 'node:child_process';
import { readFileSync, existsSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distDir = path.join(root, 'dist');
const profileDir = path.join(root, 'node_modules', '.cache', 'astral-e2e-zoom-ws-profile');
const APP_PORT = 4190, LLM_PORT = 4200, SEARCH_PORT = 4201, CDP_PORT = 9338;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.png': 'image/png' };
const appServer = createServer((req, res) => {
  const u = decodeURIComponent((req.url || '/').split('?')[0]);
  let fp = path.join(distDir, u === '/' ? 'index.html' : u);
  if (!fp.startsWith(distDir) || !existsSync(fp) || u.endsWith('/')) fp = path.join(distDir, 'index.html');
  try { res.writeHead(200, { 'Content-Type': mime[path.extname(fp)] || 'application/octet-stream' }); res.end(readFileSync(fp)); } catch { res.writeHead(404); res.end(); }
});

// 本地 Tavily 协议搜索桩
let searchHits = 0;
const searchQueries = [];
const searchServer = createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    searchHits++;
    let q = '';
    try { q = JSON.parse(body).query || ''; } catch {}
    searchQueries.push(q);
    const payload = {
      results: [
        { title: `政策文件A-${searchHits}`, url: 'https://example.test/ba-a', content: `针对「${q}」：省一等奖保送资格与综合排名规则以当年官方文件为准。` },
        { title: '政策文件B', url: 'https://example.test/ba-b', content: '高校专项计划与竞赛获奖加分不能混为一谈，需核对具体年份细则。' },
      ],
    };
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(payload));
  });
});

const llmServer = createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    let msgs = [];
    try { msgs = JSON.parse(body).messages || []; } catch {}
    const users = msgs.filter((m) => m.role === 'user').map((m) => String(m.content || ''));
    const lastUser = users.length ? users[users.length - 1] : '';

    let content = '普通模拟回复。';
    if (lastUser.includes('--- 工具 1')) {
      if (lastUser.includes('超出搜索限额未执行')) {
        content = '已完成批量检索并按限额截断（模拟总结）。';
      } else if (lastUser.includes('开关未开启')) {
        content = '未开启开关时我不搜索，基于已有知识保守作答（模拟）。';
      } else if (lastUser.includes('联网检索结果')) {
        content = '根据检索结果，保送条件需以官方文件为准（模拟总结）。';
      } else {
        content = '工具批次已收到反馈（模拟）。';
      }
    } else if (lastUser.includes('【E2E批量搜索上限】')) {
      content = '我一次请求三个关键词：\n\n```tool\n[{"name":"web_search","args":{"query":"保送政策A"}},{"name":"web_search","args":{"query":"保送政策B"}},{"name":"web_search","args":{"query":"保送政策C"}}]\n```';
    } else if (lastUser.includes('【E2E联网搜索测试】')) {
      content = '我先查一下现实政策。\n\n```tool\n{"name":"web_search","args":{"query":"竞赛保送现实政策","maxResults":3}}\n```';
    }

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
    try { console.error('[DEBUG tail]', (await evalJs('document.body.innerText')).slice(-1800)); } catch {}
    throw err;
  }
  passed++;
  console.log(`[PASS] ${name}`);
}

const HELPERS = `
window.__setVal = (el, val) => {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, val);
  el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
};
window.__btn = (t, root = document) => [...root.querySelectorAll('button')].find(b => b.offsetParent !== null && b.textContent.includes(t));
true;
`;

async function openSidebar() {
  const isOpen = await evalJs(`document.querySelector('aside[aria-label="AI 直接对话侧边栏"]')?.classList.contains('translate-x-0')`);
  if (!isOpen) {
    await evalJs(`document.querySelector('[aria-label="打开 AI 对话侧边栏顶部按钮"]').click(); true;`);
    await sleep(400);
  }
}

async function sendChat(text) {
  await openSidebar();
  await evalJs(`window.__setVal(document.querySelector('textarea[aria-label="AI 对话输入框"]'), ${JSON.stringify(text)}); true;`);
  await sleep(120);
  await evalJs(`(() => { const b = [...document.querySelectorAll('button')].find(x => x.offsetParent !== null && x.textContent.trim() === '发送' && !x.disabled); b.click(); return true; })()`);
}

async function waitSidebarIdle() {
  await waitFor(`(() => { const a = document.querySelector('aside[aria-label="AI 直接对话侧边栏"]'); return a && a.dataset.running === 'false'; })()`, '侧边栏本轮运行结束');
}

async function main() {
  rmSync(profileDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  await new Promise((r) => appServer.listen(APP_PORT, '127.0.0.1', r));
  await new Promise((r) => llmServer.listen(LLM_PORT, '127.0.0.1', r));
  await new Promise((r) => searchServer.listen(SEARCH_PORT, '127.0.0.1', r));
  chromeProc = spawn('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', [
    '--headless=new', '--disable-gpu', '--no-sandbox', '--disable-dev-shm-usage',
    `--remote-debugging-port=${CDP_PORT}`, `--user-data-dir=${profileDir}`,
    '--no-first-run', '--no-default-browser-check', '--window-size=1440,1000', 'about:blank',
  ], { stdio: 'ignore' });

  try {
    await waitFor(async () => { try { return (await fetch(`http://127.0.0.1:${CDP_PORT}/json/version`)).ok; } catch { return false; } }, 'Chrome CDP 启动');
    const targets = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json();
    ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
    await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); }
      else if (m.method === 'Runtime.exceptionThrown') pageErrors.push(m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text || 'err');
    };
    await cdpSend('Page.enable'); await cdpSend('Runtime.enable');
    await cdpSend('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });

    await cdpSend('Page.navigate', { url: `http://127.0.0.1:${APP_PORT}/` });
    await waitFor(`!!document.querySelector('[aria-label="查看本地保存状态与空间"]')`, '首页加载');
    await evalJs(HELPERS);
    await sleep(1200);

    await step('1. 牌布缩放：加减/滑块/重置、刷新持久化与黄道十二宫「适应屏幕」（项13）', async () => {
      assert(await evalJs(`document.querySelector('[data-board-zoom]')?.getAttribute('data-board-zoom')`) === '100', '初始牌布缩放为 100');
      await evalJs(`document.querySelector('button[aria-label="放大牌布"]').click(); true;`);
      await sleep(150);
      await evalJs(`document.querySelector('button[aria-label="放大牌布"]').click(); true;`);
      await waitFor(`document.querySelector('[data-board-zoom-label]')?.textContent.trim() === '110%'`, '两次放大后显示 110%');
      const zoomStyle = await evalJs(`getComputedStyle(document.querySelector('[data-board-zoom]')).zoom`);
      assert(Number(zoomStyle) > 1.09 && Number(zoomStyle) < 1.11, 'CSS zoom 实际生效为 1.1，实得 ' + zoomStyle);

      await evalJs(`window.__setVal(document.querySelector('input[aria-label="牌布缩放比例"]'), '75'); true;`);
      await waitFor(`document.querySelector('[data-board-zoom-label]')?.textContent.trim() === '75%'`, '滑块调到 75%');
      await sleep(800);
      await cdpSend('Page.reload');
      await waitFor(`!!document.querySelector('[data-board-zoom-label]')`, '刷新后牌桌加载');
      await sleep(1000);
      assert(await evalJs(`document.querySelector('[data-board-zoom-label]')?.textContent.trim()`) === '75%', '刷新后牌布缩放仍为 75%（持久化生效）');

      await evalJs(`document.querySelector('button[aria-label="重置牌布为100%"]').click(); true;`);
      await waitFor(`document.querySelector('[data-board-zoom-label]')?.textContent.trim() === '100%'`, '重置回 100%');

      // 切换为 13 张黄道十二宫牌阵（localStorage + IDB 同步写入 JSON 序列化值）
      await evalJs(`(async () => {
        const v = JSON.stringify('zodiac');
        localStorage.setItem('astral-spread-id', v);
        await new Promise((resolve, reject) => {
          const req = indexedDB.open('astral-tarot-storage', 1);
          req.onsuccess = () => { const db = req.result; const tx = db.transaction('kv', 'readwrite'); tx.objectStore('kv').put(v, 'astral-spread-id'); tx.oncomplete = () => { db.close(); resolve(true); }; tx.onerror = () => reject(tx.error); };
          req.onerror = () => reject(req.error);
        });
        return true;
      })()`);
      await cdpSend('Page.reload');
      await waitFor(`document.querySelector('[data-board-zoom-label]') && document.body.innerText.includes('黄道十二宫')`, '切换到黄道十二宫后加载');
      await sleep(1000);
      await evalJs(`document.querySelector('button[aria-label="牌布适应屏幕"]').click(); true;`);
      await waitFor(async () => {
        const z = Number(await evalJs(`document.querySelector('[data-board-zoom]')?.getAttribute('data-board-zoom')`));
        return Number.isFinite(z) && z < 100 && z >= 55;
      }, '适应屏幕后缩放自动降到 55%–95% 区间');
      const fitZ = Number(await evalJs(`document.querySelector('[data-board-zoom]')?.getAttribute('data-board-zoom')`));
      console.log('   黄道十二宫适应屏幕推荐缩放 =', fitZ + '%');
    });

    await step('2. AI 自主联网搜索：默认关闭零请求拦截 → 开启后走本地搜索桩执行（项11）', async () => {
      await evalJs(`(async () => {
        const cfg = { format: 'openai', baseUrl: 'http://127.0.0.1:${LLM_PORT}/v1', model: 'mock-model', temperature: 0.8, maxTokens: 16000, streamEnabled: true, autoContinue: false, autoContinueRounds: 3, persistKey: false };
        localStorage.setItem('astral-api-settings-v1', JSON.stringify(cfg));
        sessionStorage.setItem('astral-llm-apikey-session', 'mock-ws-key');
        localStorage.setItem('astral-web-search-settings-v1', JSON.stringify({ enabled: true, autoSearchOnGenerate: false, mode: 'api', apiProvider: 'tavily', apiUrl: 'http://127.0.0.1:${SEARCH_PORT}/search', persistSearchKey: true, maxResults: 4 }));
        localStorage.setItem('astral-ws-secrets-local', JSON.stringify({ apiKey: 'local-mock-tavily-key' }));
        localStorage.removeItem('astral-chat-ai-websearch-tool');
        await new Promise((resolve, reject) => {
          const req = indexedDB.open('astral-tarot-storage', 1);
          req.onsuccess = () => {
            const db = req.result; const tx = db.transaction('kv', 'readwrite');
            tx.objectStore('kv').put(JSON.stringify(cfg), 'astral-api-settings-v1');
            tx.objectStore('kv').delete('astral-chat-ai-websearch-tool');
            tx.oncomplete = () => { db.close(); resolve(true); }; tx.onerror = () => reject(tx.error);
          };
          req.onerror = () => reject(req.error);
        });
        return true;
      })()`);
      await cdpSend('Page.reload');
      await waitFor(`!!document.querySelector('[aria-label="打开 AI 对话侧边栏顶部按钮"]')`, '写入搜索与 LLM 配置后重载');
      await evalJs(HELPERS);
      await sleep(1000);
      await openSidebar();

      const cbSel = `document.querySelector('input[aria-label="开启 AI 自主联网搜索工具"]')`;
      assert(await evalJs(`${cbSel} && ${cbSel}.checked`) === false, '「AI 自主联网」开关默认处于关闭状态');

      // 默认关闭时模型即使乱发 web_search 也被拦截，绝不发搜索请求
      await sendChat('【E2E联网搜索测试】第一问');
      await waitFor(`document.body.innerText.includes('未开启开关时我不搜索，基于已有知识保守作答')`, '默认关闭时返回保守作答');
      await waitSidebarIdle();
      assert(searchHits === 0, '开关未开启时搜索服务收到 0 次请求（实际 ' + searchHits + '）');
      assert(await evalJs(`document.body.innerText.includes('未执行（AI 自主联网开关未开启）')`), '工具卡片显示开关未开启拦截原因');

      // 打开开关
      await evalJs(`${cbSel}.click(); true;`);
      await sleep(300);
      assert(await evalJs(`${cbSel}.checked`) === true, '勾选后开关变为开启');
      await waitFor(`localStorage.getItem('astral-chat-ai-websearch-tool') === 'true'`, '开关选择持久化到 localStorage');
      assert(await evalJs(`document.body.innerText.includes('AI 可自主联网搜索')`), '上下文徽标提示 AI 可自主联网搜索');

      // 再发一次 → 真正打 1 次本地搜索桩并回填给模型
      await sendChat('【E2E联网搜索测试】第二问');
      await waitFor(`document.body.innerText.includes('根据检索结果，保送条件需以官方文件为准（模拟总结）。')`, '开启后模型基于检索结果作答');
      await waitSidebarIdle();
      assert(searchHits === 1, '开启后搜索桩恰好收到 1 次请求（实际 ' + searchHits + '）');
      assert(searchQueries[0] === '竞赛保送现实政策', '发送给搜索接口的 query 正确，实际 ' + JSON.stringify(searchQueries));
      assert(await evalJs(`document.body.innerText.includes('政策文件A-1') && document.body.innerText.includes('https://example.test/ba-a')`), '工具执行结果包含检索标题与来源 URL 并展示在侧边栏');
    });

    await step('3. 搜索额度保护：模型单批发 3 个搜索请求时按每批上限只执行 2 个（项11）', async () => {
      const before = searchHits;
      await sendChat('【E2E批量搜索上限】');
      await waitFor(`document.body.innerText.includes('已完成批量检索并按限额截断（模拟总结）。')`, '批量检索限额后模型完成总结');
      await waitSidebarIdle();
      assert(searchHits - before === 2, `单批 3 个 web_search 只执行 2 个（实际新增 ${searchHits - before} 次）`);
      assert(await evalJs(`document.body.innerText.includes('超出搜索限额未执行')`), '被限额的 1 个查询产生明确跳过日志反馈给模型');
      // 搜索是只读操作：工具卡片只读标记存在（最近一条回复的卡片里包含「只读查阅」）
      assert(await evalJs(`(() => { const cards = [...document.querySelectorAll('[data-tool-runs]')]; const last = cards[cards.length - 1]; return last && last.innerText.includes('只读查阅') && last.innerText.includes('联网检索'); })()`), '联网检索卡片标记为只读查阅');
    });

    assert(pageErrors.length === 0, '不应有未捕获页面异常: ' + pageErrors.slice(0, 3).join(' | '));
    console.log(`\n牌布缩放与 AI 自主联网全部 ${passed} 组端到端测试通过，且全程仅访问本地搜索桩零真实额度！`);
  } finally {
    try { if (ws) ws.close(); } catch {}
    if (chromeProc) { try { execSync(`taskkill /PID ${chromeProc.pid} /T /F`, { stdio: 'ignore' }); } catch {} }
    appServer.close(); llmServer.close(); searchServer.close();
    try { rmSync(profileDir, { recursive: true, force: true, maxRetries: 6, retryDelay: 300 }); } catch {}
  }
}

main().catch((e) => { console.error('[E2E FAILED]', e); process.exit(1); });
