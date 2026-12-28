/**
 * 章节列表管理（项5）+ AI 写操作三档权限（项8）端到端验证：
 * - 本地 Mock SSE 服务（端口 4197）按指令返回预置工具调用与工具反馈回复，绝不消耗真实 API 额度；
 * - 独立临时 Chrome profile（CDP 端口 9335），跑完自动清理进程与临时目录。
 */
import { createServer } from 'node:http';
import { spawn, execSync } from 'node:child_process';
import { readFileSync, existsSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distDir = path.join(root, 'dist');
const profileDir = path.join(root, 'node_modules', '.cache', 'astral-e2e-chapters-profile');
const APP_PORT = 4187;
const LLM_PORT = 4197;
const CDP_PORT = 9335;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.png': 'image/png' };

const appServer = createServer((req, res) => {
  const u = decodeURIComponent((req.url || '/').split('?')[0]);
  let fp = path.join(distDir, u === '/' ? 'index.html' : u);
  if (!fp.startsWith(distDir) || !existsSync(fp) || u.endsWith('/')) fp = path.join(distDir, 'index.html');
  try { res.writeHead(200, { 'Content-Type': mime[path.extname(fp)] || 'application/octet-stream' }); res.end(readFileSync(fp)); }
  catch { res.writeHead(404); res.end(); }
});

const toolFeedbacks = [];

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

    let content = '收到。';
    if (lastUser.includes('[系统反馈') || lastUser.includes('--- 工具 1')) {
      toolFeedbacks.push(lastUser);
      if (lastUser.includes('拒绝了本次写入')) content = '明白，你已拒绝本次写入，我没有修改工作台，我们可以先讨论方案。';
      else if (lastUser.includes('已拦截（仅读取模式）') || lastUser.includes('未执行、工作台未发生')) content = '已查阅需要的资料；因当前是仅读取模式，写入请求已被拦截未执行。';
      else content = '已按你的指令完成工作台操作（本地模拟回复）。';
    } else if (lastUser.includes('【E2E仅读取混合调用】')) {
      content = '我先查一下铁律和章节。\n\n```tool\n{"name":"read_project_sections","args":{"sections":["ironRules","chapters"]}}\n```\n\n```tool\n{"name":"update_fields","args":{"fields":{"ironRules":"仅读模式不应写入的铁律"}}}\n```';
    } else if (lastUser.includes('【E2E写前确认】')) {
      content = '我来把铁律改成确认后的版本。\n\n```tool\n{"name":"update_fields","args":{"fields":{"ironRules":"确认模式批准的新铁律"}}}\n```';
    } else if (lastUser.includes('【E2E写前拒绝】')) {
      content = '我想试一下另一条铁律。\n\n```tool\n{"name":"update_fields","args":{"fields":{"ironRules":"被拒绝的坏铁律"}}}\n```';
    } else if (lastUser.includes('【E2E完全自主】')) {
      content = '直接写入铁律。\n\n```tool\n{"name":"update_fields","args":{"fields":{"ironRules":"完全自主直写铁律"}}}\n```';
    } else if (lastUser.includes('【E2E新建章节工具】')) {
      content = '为你新建第 3 章。\n\n```tool\n{"name":"set_chapter","args":{"create":true,"num":"3","task":"第三章测试任务","status":"drafting"}}\n```';
    }

    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache' });
    res.write(`data: ${JSON.stringify({ id: 'm1', object: 'chat.completion.chunk', created: 1, model: 'mock', choices: [{ index: 0, delta: { content }, finish_reason: null }] })}\n\n`);
    res.write(`data: ${JSON.stringify({ id: 'm1', object: 'chat.completion.chunk', created: 1, model: 'mock', choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] })}\n\n`);
    res.write('data: [DONE]\n\n');
    res.end();
  });
});

let chromeProc = null, ws = null, msgId = 0;
const pending = new Map();
const pageErrors = [];

function cdpSend(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++msgId; pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
}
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
    try { console.error('[DEBUG tail]', (await evalJs('document.body.innerText')).slice(-1200)); } catch {}
    console.error('[DEBUG toolFeedbacks]', JSON.stringify(toolFeedbacks, null, 2));
    throw err;
  }
  passed++;
  console.log(`[PASS] ${name}`);
}

const HELPERS = `
window.__setVal = (el, val) => {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, val);
  el.dispatchEvent(new Event('input', { bubbles: true }));
};
window.__setSelect = (sel, val) => {
  const s = typeof sel === 'string' ? document.querySelector(sel) : sel;
  if (!s) return false;
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s, val);
  s.dispatchEvent(new Event('change', { bubbles: true }));
  return true;
};
window.__btn = (t, root = document) => [...root.querySelectorAll('button')].find(b => b.offsetParent !== null && b.textContent.includes(t));
window.__btnExact = (t, root = document) => [...root.querySelectorAll('button')].find(b => b.offsetParent !== null && b.textContent.trim() === t);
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

async function openStudioTab(name) {
  await evalJs(`(() => { const b = [...document.querySelectorAll('nav[aria-label="主导航"] button')].find(x => x.textContent.includes('创作工作台')); if (b) b.click(); return true; })()`);
  await waitFor(`!!document.querySelector('[aria-label="打开本书历史版本快照"]')`, '工作台打开');
  await evalJs(`(() => { const b = [...document.querySelectorAll('[role="tablist"] button')].find(x => x.textContent.includes(${JSON.stringify(name)})); if (b) b.click(); return true; })()`);
  await sleep(350);
}

async function goDraftPlain() {
  await openStudioTab('初稿·模板BC与改稿');
  await evalJs(`(() => { const g = document.querySelector('[aria-label="修改稿视图模式"]'); if (g) { const bs = [...g.querySelectorAll('button')]; bs[bs.length - 1].click(); } return true; })()`);
  await waitFor(`!!document.querySelector('textarea[aria-label="我的修改稿纯文本编辑"]')`, '纯文本修改稿编辑框');
}

async function readProjectField(field) {
  return evalJs(`window.__readProject().then(p => JSON.stringify(p[${JSON.stringify(field)}] ?? null))`).then((s) => JSON.parse(s));
}

async function setChatMode(mode) {
  await evalJs(`window.__setSelect('select[aria-label="AI 工具权限模式"]', ${JSON.stringify(mode)}); true;`);
  await sleep(250);
}

async function sendChatText(text) {
  await evalJs(`(() => { const t = document.querySelector('textarea[aria-label="AI 对话输入框"]'); window.__setVal(t, ${JSON.stringify(text)}); return true; })()`);
  await sleep(150);
  const ok = await evalJs(`(() => { const b = [...document.querySelectorAll('button')].find(x => x.offsetParent !== null && x.textContent.trim() === '发送' && !x.disabled); if (b) { b.click(); return true; } return false; })()`);
  assert(ok, '点击了发送按钮');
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
    await cdpSend('Page.enable');
    await cdpSend('Runtime.enable');
    await cdpSend('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });

    await cdpSend('Page.navigate', { url: `http://127.0.0.1:${APP_PORT}/` });
    await waitFor(`!!document.querySelector('[aria-label="查看本地保存状态与空间"]')`, '首页加载');
    await evalJs(HELPERS);
    await sleep(1200);

    await step('1. 章节迁移、写第 1 章、新建第 2 章（自动带上章结尾）、切回恢复草稿并刷新持久（项5）', async () => {
      await openStudioTab('章节列表');
      assert(await evalJs(`!!document.querySelector('[data-chapter-board="true"]')`), '章节列表看板出现');
      assert(await evalJs(`document.querySelectorAll('[data-chapter-card]').length`) === 1, '旧默认项目迁移为 1 章');

      await goDraftPlain();
      await evalJs(`window.__setVal(document.querySelector('textarea[placeholder*="夏栀发布公开长评"]'), '第1章任务：公开长评发布'); true;`);
      await evalJs(`window.__setVal(document.querySelector('textarea[aria-label="我的修改稿纯文本编辑"]'), '第1章正文，最后一句是她推开了那扇门ABC'); true;`);
      await sleep(600);

      await openStudioTab('章节列表');
      assert(await evalJs(`document.querySelector('textarea[aria-label="第1章任务"]').value`) === '第1章任务：公开长评发布', '章节卡实时同步了扁平任务字段');

      await evalJs(`window.__btn('新建下一章', document.querySelector('[data-chapter-board]'))?.click(); true;`);
      await sleep(600);
      assert(await evalJs(`document.querySelectorAll('[data-chapter-card]').length`) === 2, '新建后共 2 张章节卡');

      await goDraftPlain();
      const ch2State = await evalJs(`(() => {
        const numInput = document.querySelector('input[type="text"]');
        return {
          barText: document.querySelector('[data-active-chapter-bar]').innerText,
          task: document.querySelector('textarea[placeholder*="夏栀发布公开长评"]').value,
          draft: document.querySelector('textarea[aria-label="我的修改稿纯文本编辑"]').value,
        };
      })()`);
      assert(ch2State.barText.includes('第 2 章'), '当前章节切换条显示第 2 章');
      assert(ch2State.task === '' && ch2State.draft === '', '第 2 章任务与修改稿独立为空');
      const ch2PrevEnd = await readProjectField('prevChapterEnd');
      assert(ch2PrevEnd.includes('那扇门ABC'), '第 2 章自动带入第 1 章修改稿结尾，实际 ' + ch2PrevEnd);

      // 通过顶条下拉切回第 1 章
      await evalJs(`(() => { const s = document.querySelector('select[aria-label="快速切换当前章节"]'); const opt = [...s.options].find(o => o.textContent.includes('第 1 章')); window.__setSelect(s, opt.value); return true; })()`);
      await sleep(600);
      assert(await evalJs(`document.querySelector('textarea[placeholder*="夏栀发布公开长评"]').value`) === '第1章任务：公开长评发布', '切回第 1 章任务恢复');
      assert(await evalJs(`document.querySelector('textarea[aria-label="我的修改稿纯文本编辑"]').value`) === '第1章正文，最后一句是她推开了那扇门ABC', '切回第 1 章修改稿恢复');

      // 再次切到第 2 章并刷新验证持久化
      await evalJs(`(() => { const s = document.querySelector('select[aria-label="快速切换当前章节"]'); const opt = [...s.options].find(o => o.textContent.includes('第 2 章')); window.__setSelect(s, opt.value); return true; })()`);
      await sleep(900);
      await cdpSend('Page.reload');
      await waitFor(`!!document.querySelector('[aria-label="查看本地保存状态与空间"]')`, '刷新完成');
      await evalJs(HELPERS);
      await sleep(1000);
      await goDraftPlain();
      assert(await evalJs(`document.querySelector('[data-active-chapter-bar]').innerText.includes('第 2 章')`), '刷新后当前活跃章仍是第 2 章');
      const savedList = await readProjectField('chapters');
      assert(savedList.length === 2 && savedList[0].draftEdited.includes('那扇门ABC'), '刷新后两章及各自草稿完整保留在书架里');
    });

    await step('2. 权限「仅读取」：只读工具照常执行、写入工具被拦截且铁律不变（项8）', async () => {
      await evalJs(`(async () => {
        const cfg = { format: 'openai', baseUrl: 'http://127.0.0.1:${LLM_PORT}/v1', model: 'mock-model', temperature: 0.8, maxTokens: 16000, streamEnabled: true, autoContinue: false, autoContinueRounds: 3, persistKey: false };
        localStorage.setItem('astral-api-settings-v1', JSON.stringify(cfg));
        sessionStorage.setItem('astral-llm-apikey-session', 'mock-key-2');
        await window.__idbPut('astral-api-settings-v1', JSON.stringify(cfg));
        return true;
      })()`);
      await cdpSend('Page.reload');
      await waitFor(`!!document.querySelector('[aria-label="打开 AI 对话侧边栏顶部按钮"]')`, '配置后重载');
      await evalJs(HELPERS);
      await sleep(800);

      const prevIron = await readProjectField('ironRules');
      await evalJs(`document.querySelector('[aria-label="打开 AI 对话侧边栏顶部按钮"]').click(); true;`);
      await sleep(500);
      await setChatMode('readonly');
      await sendChatText('【E2E仅读取混合调用】');

      await waitFor(`document.body.innerText.includes('已查阅需要的资料；因当前是仅读取模式')`, '仅读取轮次完成最终回复');
      assert(toolFeedbacks.length >= 1, '只读工具执行后产生了工具反馈请求（只读未被一刀切关闭）');
      assert(toolFeedbacks[0].includes('已拦截'), '工具反馈中明确包含写入被拦截日志');
      const ironNow = await readProjectField('ironRules');
      assert(ironNow === prevIron, `仅读取模式下铁律未被改动（仍为 ${JSON.stringify(ironNow)}）`);
      assert(await evalJs(`document.body.innerText.includes('已拦截（仅读取模式）')`), '侧边栏工具卡片显示「已拦截（仅读取模式）」');
    });

    await step('3. 权限「写前问我」：先弹确认卡不落地 → 允许后写入并自动快照（项8）', async () => {
      const beforeIron = await readProjectField('ironRules');
      await setChatMode('confirm');
      await sendChatText('【E2E写前确认】');
      await waitFor(`!!document.querySelector('[data-tool-confirm-card]')`, '写前确认卡片出现');

      const cardText = await evalJs(`document.querySelector('[data-tool-confirm-card]').innerText`);
      assert(cardText.includes('大纲铁律') && cardText.includes('确认模式批准的新铁律'), '确认卡展示涉及区块与预演内容');
      assert(await readProjectField('ironRules') === beforeIron, '点击允许前铁律尚未改变（模拟预演无副作用）');

      await evalJs(`document.querySelector('[aria-label="确认允许本次 AI 写入"]').click(); true;`);
      await waitFor(`!document.querySelector('[data-tool-confirm-card]')`, '确认卡关闭');
      await waitFor(async () => (await readProjectField('ironRules')) === '确认模式批准的新铁律', '批准后铁律写入成功');
      await waitFor(async () => {
        const snaps = await evalJs(`window.__idbGet('astral-book-versions-v1')`);
        return snaps && snaps.includes('ai-write');
      }, '批准后生成 AI 写前自动快照');
    });

    await step('4. 权限「写前问我」：点拒绝 → 不写库并把拒绝原因回传给模型（项8）', async () => {
      await setChatMode('confirm');
      await sendChatText('【E2E写前拒绝】');
      await waitFor(`!!document.querySelector('[data-tool-confirm-card]')`, '拒绝测试确认卡出现');
      await evalJs(`document.querySelector('[aria-label="拒绝本次 AI 写入"]').click(); true;`);
      await waitFor(`document.body.innerText.includes('我已拒绝本次修改') || document.body.innerText.includes('你没有修改工作台') || document.body.innerText.includes('未做任何修改，我们可以先讨论方案') || document.body.innerText.includes('你拒绝了本次写入') || document.body.innerText.includes('我已拒绝') || document.body.innerText.includes('我没有修改工作台')`, '拒绝后模型基于反馈给出回复');
      await sleep(600);
      assert(await readProjectField('ironRules') === '确认模式批准的新铁律', '拒绝后铁律保持原值未被污染');
    });

    await step('5. 权限「完全自主」+ AI set_chapter 工具直接建章并切换（项8 + 项5）', async () => {
      await setChatMode('auto');
      await sendChatText('【E2E完全自主】');
      await sleep(300);
      assert(await evalJs(`!document.querySelector('[data-tool-confirm-card]')`), '完全自主模式不弹确认卡');
      await waitFor(async () => (await readProjectField('ironRules')) === '完全自主直写铁律', '完全自主模式直接写入铁律');

      await sendChatText('【E2E新建章节工具】');
      await waitFor(async () => (await readProjectField('chapterTask')) === '第三章测试任务', 'AI set_chapter 建章并写入任务');
      const chs = await readProjectField('chapters');
      assert(chs.length === 3 && chs.some((c) => String(c.num) === '3' && c.task === '第三章测试任务'), '章节列表中新增第 3 章且任务正确');
    });

    assert(pageErrors.length === 0, '不应有未捕获页面异常: ' + pageErrors.slice(0, 3).join(' | '));
    console.log(`\n章节与权限全部 ${passed} 组端到端测试通过，且无未捕获页面异常！`);
  } finally {
    try { if (ws) ws.close(); } catch {}
    if (chromeProc) { try { execSync(`taskkill /PID ${chromeProc.pid} /T /F`, { stdio: 'ignore' }); } catch {} }
    appServer.close(); llmServer.close();
    try { rmSync(profileDir, { recursive: true, force: true, maxRetries: 6, retryDelay: 300 }); } catch {}
  }
}

main().catch((e) => { console.error('[E2E FAILED]', e); process.exit(1); });
