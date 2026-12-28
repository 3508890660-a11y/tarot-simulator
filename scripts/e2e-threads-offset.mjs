/**
 * 多聊天线程（项10）+ read_project_sections offset 分页续读（项9）端到端验证：
 * - 本地 Mock SSE 模型（端口 4199）记录每次请求体 messages，断言发给模型的对话历史按线程隔离、分页请求精确带 offset；
 * - 零真实 API 额度；独立临时 Chrome profile（CDP 9337），跑完自动清理。
 */
import { createServer } from 'node:http';
import { spawn, execSync } from 'node:child_process';
import { readFileSync, existsSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distDir = path.join(root, 'dist');
const profileDir = path.join(root, 'node_modules', '.cache', 'astral-e2e-threads-profile');
const APP_PORT = 4189, LLM_PORT = 4199, CDP_PORT = 9337;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.png': 'image/png' };
const appServer = createServer((req, res) => {
  const u = decodeURIComponent((req.url || '/').split('?')[0]);
  let fp = path.join(distDir, u === '/' ? 'index.html' : u);
  if (!fp.startsWith(distDir) || !existsSync(fp) || u.endsWith('/')) fp = path.join(distDir, 'index.html');
  try { res.writeHead(200, { 'Content-Type': mime[path.extname(fp)] || 'application/octet-stream' }); res.end(readFileSync(fp)); } catch { res.writeHead(404); res.end(); }
});

const allRequests = [];
let pagingFeedbackCount = 0;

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
    allRequests.push({ lastUser, userContents: users, allText: users.join('\n') });

    let content = '普通模拟回复。';
    if (lastUser.includes('--- 工具 1')) {
      // 分页工具反馈：模拟模型根据返回末尾的「offset: N」提示继续拉下一页
      const isDraftPage = lastUser.includes('draftEdited') && lastUser.includes('offset:');
      if (isDraftPage && pagingFeedbackCount < 2) {
        pagingFeedbackCount++;
        if (pagingFeedbackCount === 1) {
          const m = lastUser.match(/offset: (\d+)/);
          const nextOffset = m ? Number(m[1]) : 4000;
          content = `我接着读下一页。\n\n\`\`\`tool\n{"name":"read_project_sections","args":{"sections":["draftEdited"],"offset":${nextOffset},"maxChars":4000}}\n\`\`\``;
        } else {
          content = '分页续读验证完成，已按精确 offset 读到后半段。';
        }
      } else {
        content = '工具已执行完毕（本地模拟）。';
      }
    } else if (lastUser.includes('【E2E续读长初稿】')) {
      pagingFeedbackCount = 0;
      content = '我先读第一段。\n\n```tool\n{"name":"read_project_sections","args":{"sections":["draftEdited"],"offset":0,"maxChars":4000}}\n```';
    } else if (lastUser.includes('线程A提问')) {
      content = '【A线程回答】开题脑洞已记下';
    } else if (lastUser.includes('线程B提问')) {
      content = '【B线程回答】分卷细纲已记下';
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
    try { console.error('[DEBUG tail]', (await evalJs('document.body.innerText')).slice(-1500)); } catch {}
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
window.__btnExact = (t, root = document) => [...root.querySelectorAll('button')].find(b => b.offsetParent !== null && b.textContent.trim() === t);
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
window.__readProject = async () => {
  const raw = (await window.__idbGet('astral-bookshelf-v1')) || localStorage.getItem('astral-bookshelf-v1');
  const s = JSON.parse(raw);
  return s.books.find(b => b.id === s.activeBookId).project;
};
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

async function main() {
  rmSync(profileDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  await new Promise((r) => appServer.listen(APP_PORT, '127.0.0.1', r));
  await new Promise((r) => llmServer.listen(LLM_PORT, '127.0.0.1', r));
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
    await sleep(1000);

    await step('1. 同书多聊天线程：上下文互不污染、重命名、切换、刷新持久、删线程与清当前线程（项10）', async () => {
      await evalJs(`(async () => {
        const cfg = { format: 'openai', baseUrl: 'http://127.0.0.1:${LLM_PORT}/v1', model: 'mock-model', temperature: 0.8, maxTokens: 16000, streamEnabled: true, autoContinue: false, autoContinueRounds: 3, persistKey: false };
        localStorage.setItem('astral-api-settings-v1', JSON.stringify(cfg));
        sessionStorage.setItem('astral-llm-apikey-session', 'mock-thread-key');
        await window.__idbPut('astral-api-settings-v1', JSON.stringify(cfg));
        return true;
      })()`);
      await cdpSend('Page.reload');
      await waitFor(`!!document.querySelector('[aria-label="打开 AI 对话侧边栏顶部按钮"]')`, '配置后重载');
      await evalJs(HELPERS);
      await sleep(900);

      await openSidebar();
      assert(await evalJs(`!!document.querySelector('[data-chat-threads-bar]')`), '侧边栏出现多线程工具条');

      // 默认线程聊 A
      await sendChat('线程A提问：开题想写校园悬疑');
      await waitFor(`document.body.innerText.includes('【A线程回答】开题脑洞已记下')`, '线程 A 回复完成');
      await waitFor(async () => (await evalJs(`window.__readProject()`)).aiChat.length === 2, '默认线程含一问一答 2 条消息已落盘');

      // 新建线程 B
      await evalJs(`window.__btnExact('+ 新对话')?.click(); true;`);
      await sleep(500);
      const pNew = await evalJs(`window.__readProject()`);
      assert(pNew.chatThreads.length === 2 && pNew.aiChat.length === 0, '新建后切到空线程，原线程 2 条消息保留在 chatThreads');

      await sendChat('线程B提问：分卷细纲怎么排');
      await waitFor(`document.body.innerText.includes('【B线程回答】分卷细纲已记下')`, '线程 B 回复完成');

      // 验证发给模型的 B 请求历史里没有 A 的内容（真正上下文隔离）
      const bReq = allRequests.filter((r) => r.lastUser.includes('线程B提问')).pop();
      assert(bReq && bReq.allText.includes('线程B提问') && !bReq.allText.includes('线程A提问') && !bReq.allText.includes('【A线程回答】'), 'B 线程发给模型的 user 历史完全不含 A 线程内容');

      // 重命名当前线程为「分卷细纲讨论」
      await evalJs(`document.querySelector('button[aria-label="重命名当前聊天线程"]')?.click(); true;`);
      await sleep(200);
      await evalJs(`window.__setVal(document.querySelector('input[aria-label="聊天线程名称输入框"]'), '分卷细纲讨论'); true;`);
      await evalJs(`window.__btnExact('确定')?.click(); true;`);
      await sleep(500);
      assert(await evalJs(`document.querySelector('select[aria-label="切换当前聊天线程"] option:checked')?.textContent.includes('分卷细纲讨论')`), '下拉选中项标题变为「分卷细纲讨论」');

      // 切回第一个线程 → 显示 A 不显示 B；再切回 B → 显示 B 不显示 A
      const thread1Id = pNew.chatThreads[0].id;
      await evalJs(`window.__setVal(document.querySelector('select[aria-label="切换当前聊天线程"]'), ${JSON.stringify(thread1Id)}); true;`);
      await sleep(600);
      const tail1 = await evalJs(`document.body.innerText`);
      assert(tail1.includes('【A线程回答】') && !tail1.includes('【B线程回答】'), '切到线程 1 后界面只显示 A 的对话');
      const curBId = pNew.chatThreads[1].id;
      await evalJs(`window.__setVal(document.querySelector('select[aria-label="切换当前聊天线程"]'), ${JSON.stringify(curBId)}); true;`);
      await sleep(600);
      const tailB = await evalJs(`document.body.innerText`);
      assert(tailB.includes('【B线程回答】') && !tailB.includes('【A线程回答】'), '切回线程 B 后界面只显示 B 的对话');

      // 刷新后活跃线程仍是「分卷细纲讨论」且消息保留
      await cdpSend('Page.reload');
      await waitFor(`!!document.querySelector('[aria-label="打开 AI 对话侧边栏顶部按钮"]')`, '刷新完成');
      await evalJs(HELPERS);
      await sleep(1000);
      await openSidebar();
      const pAfterReload = await evalJs(`window.__readProject()`);
      assert(pAfterReload.chatThreads.length === 2, '刷新后仍有 2 个线程');
      assert(await evalJs(`document.querySelector('select[aria-label="切换当前聊天线程"] option:checked')?.textContent.includes('分卷细纲讨论')`), '刷新后活跃线程仍是「分卷细纲讨论」');
      assert(await evalJs(`document.body.innerText.includes('【B线程回答】')`), '刷新后 B 线程消息保留');

      // 删除当前 B 线程 → 自动切回线程 1 且 A 消息还在
      await evalJs(`window.__btnExact('删除')?.click(); true;`);
      await sleep(200);
      await evalJs(`window.__btnExact('确认删线程')?.click(); true;`);
      await sleep(700);
      const pAfterDel = await evalJs(`window.__readProject()`);
      assert(pAfterDel.chatThreads.length === 1 && pAfterDel.aiChat.length === 2 && pAfterDel.aiChat.some((m) => m.content.includes('【A线程回答】')), '删除当前线程后自动切到幸存线程且其对话完整');

      // 清空当前对话只清空当前线程（chatThreads 内同步清空）
      await evalJs(`window.__btn('清空当前对话')?.click(); true;`);
      await sleep(200);
      await evalJs(`window.__btnExact('确认清空')?.click(); true;`);
      await sleep(800);
      await waitFor(async () => {
        const p = await evalJs(`window.__readProject()`);
        const active = p.chatThreads.find((t) => t.id === p.activeChatThreadId);
        return p.aiChat.length === 0 && active && active.messages.length === 0;
      }, '清空当前对话后 aiChat 与当前活跃线程 messages 同步清空并落盘');
    });

    await step('2. AI 对话内 read_project_sections offset 两轮精确续读长初稿（项9）', async () => {
      const longText = '甲'.repeat(18000) + '中间界标MID18000' + '乙'.repeat(18000) + 'END_MARK';
      await evalJs(`(async () => {
        const s = JSON.parse(await window.__idbGet('astral-bookshelf-v1') || localStorage.getItem('astral-bookshelf-v1'));
        const b = s.books.find(x => x.id === s.activeBookId);
        b.project.draftEdited = ${JSON.stringify(longText)};
        const raw = JSON.stringify(s);
        localStorage.setItem('astral-bookshelf-v1', raw);
        await window.__idbPut('astral-bookshelf-v1', raw);
        return true;
      })()`);
      await cdpSend('Page.reload');
      await waitFor(`!!document.querySelector('[aria-label="打开 AI 对话侧边栏顶部按钮"]')`, '长初稿注入后重载');
      await evalJs(HELPERS);
      await sleep(1200);

      const draftToolLogs = () => allRequests.filter((r) => r.lastUser.includes('draftEdited'));
      await sendChat('【E2E续读长初稿】');
      await waitFor(`document.body.innerText.includes('分页续读验证完成，已按精确 offset 读到后半段')`, '两轮分页续读完成');

      const fb1 = allRequests.filter((r) => r.lastUser.includes('--- 工具 1') && r.lastUser.includes('draftEdited'));
      assert(fb1.length >= 2, '至少产生了 2 次包含 draftEdited 分页结果的工具反馈请求');
      const page1Text = fb1[0].lastUser;
      const page2Text = fb1[1].lastUser;
      assert(page1Text.includes('［第 1–') && page1Text.includes('offset:'), '第一页从第 1 字开始并给出续读 offset');
      const m = page1Text.match(/offset: (\d+)/);
      const nextOffset = Number(m[1]);
      assert(nextOffset >= 3000 && nextOffset < 18000, '第一页精确建议的 nextOffset 在合理区间，实际 ' + nextOffset);
      assert(page2Text.includes(`［第 ${nextOffset + 1}–`), `第二次读取从第 ${nextOffset + 1} 字接续而非从头重读`);
      assert(!page2Text.includes('［第 1–'), '第二次读取结果不再从第 1 字开始');
    });

    assert(pageErrors.length === 0, '不应有未捕获页面异常: ' + pageErrors.slice(0, 3).join(' | '));
    console.log(`\n多线程与 offset 全部 ${passed} 组端到端测试通过，且无未捕获页面异常！`);
  } finally {
    try { if (ws) ws.close(); } catch {}
    if (chromeProc) { try { execSync(`taskkill /PID ${chromeProc.pid} /T /F`, { stdio: 'ignore' }); } catch {} }
    appServer.close(); llmServer.close();
    try { rmSync(profileDir, { recursive: true, force: true, maxRetries: 6, retryDelay: 300 }); } catch {}
  }
}

main().catch((e) => { console.error('[E2E FAILED]', e); process.exit(1); });
