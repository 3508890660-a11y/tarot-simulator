/**
 * 多角色档案卡（项6）+ 抽牌档案存 AI 解读与拍板备注（项7）端到端验证：
 * 本地 Mock SSE 模型（端口 4198）零真实 API 额度；独立临时 Chrome profile（CDP 9336），跑完自动清理。
 */
import { createServer } from 'node:http';
import { spawn, execSync } from 'node:child_process';
import { readFileSync, existsSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distDir = path.join(root, 'dist');
const profileDir = path.join(root, 'node_modules', '.cache', 'astral-e2e-char-profile');
const APP_PORT = 4188, LLM_PORT = 4198, CDP_PORT = 9336;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.png': 'image/png' };
const appServer = createServer((req, res) => {
  const u = decodeURIComponent((req.url || '/').split('?')[0]);
  let fp = path.join(distDir, u === '/' ? 'index.html' : u);
  if (!fp.startsWith(distDir) || !existsSync(fp) || u.endsWith('/')) fp = path.join(distDir, 'index.html');
  try { res.writeHead(200, { 'Content-Type': mime[path.extname(fp)] || 'application/octet-stream' }); res.end(readFileSync(fp)); } catch { res.writeHead(404); res.end(); }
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
    try { const j = JSON.parse(body); const users = (j.messages || []).filter((m) => m.role === 'user'); lastUser = users.length ? String(users[users.length - 1].content || '') : ''; } catch {}

    let content = '# 原型张力解析\n\n本局原型张力指向公开对抗，星币缺失代表现实代价滞后，建议第二卷补足物质线。';
    if (lastUser.includes('--- 工具 1')) {
      toolFeedbacks.push(lastUser);
      content = '已完成角色卡工具操作（本地模拟回复）。';
    } else if (lastUser.includes('【E2E批量建角色】')) {
      content = '为你批量建立两张群像卡。\n\n```tool\n{"name":"upsert_character","args":{"characters":[{"name":"顾星河","roleType":"核心配角","desire":"保住社团活动室","wound":"怕被朋友抛下"},{"name":"林小满","roleType":"群像配角","desire":"考进前五十"}]}}\n```';
    } else if (lastUser.includes('【E2E更新角色卡】')) {
      content = '给顾星河补充缺陷。\n\n```tool\n{"name":"upsert_character","args":{"name":"顾星河","flaw":"过度讲义气替人背锅"}}\n```';
    } else if (lastUser.includes('【E2E读角色卡】')) {
      content = '我来读取角色档案。\n\n```tool\n{"name":"read_project_sections","args":{"sections":["characters"]}}\n```';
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
    try { console.error('[DEBUG tail]', (await evalJs('document.body.innerText')).slice(-1400)); } catch {}
    console.error('[DEBUG toolFeedbacks]', JSON.stringify(toolFeedbacks.slice(-3), null, 2));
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
window.__idbGet = (key) => new Promise((resolve, reject) => {
  const req = indexedDB.open('astral-tarot-storage', 1);
  req.onsuccess = () => {
    const db = req.result;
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

async function sendChat(text) {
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
    await sleep(1200);

    await step('1. 角色卡新建/填字段/刷新持久/设为视角人物/注入模板 B/删前自动快照（项6）', async () => {
      await openStudioTab('角色档案');
      assert(await evalJs(`!!document.querySelector('[data-character-roster]')`), '角色档案页打开');

      // 新建第 1 张卡：夏栀
      await evalJs(`window.__btn('新建角色卡', document.querySelector('[data-character-roster]'))?.click(); true;`);
      await sleep(300);
      const fillCard = async (oldName, newName, role, desire, secret) => {
        await evalJs(`(() => {
          const card = document.querySelector('[data-character-card=${JSON.stringify(oldName)}]') || [...document.querySelectorAll('[data-character-card]')].find(el => el.querySelector('input').value === ${JSON.stringify(oldName)});
          const inputs = card.querySelectorAll('input[type="text"]');
          window.__setVal(inputs[0], ${JSON.stringify(newName)});
          return true;
        })()`);
        await sleep(150);
        await evalJs(`(() => {
          const card = [...document.querySelectorAll('[data-character-card]')].find(el => el.querySelector('input').value === ${JSON.stringify(newName)});
          window.__setVal(card.querySelector('select'), ${JSON.stringify(role)});
          const tas = card.querySelectorAll('textarea');
          window.__setVal(tas[0], ${JSON.stringify(desire)});
          window.__setVal(tas[7], ${JSON.stringify(secret)});
          return true;
        })()`);
        await sleep(250);
      };

      await fillCard('新角色1', '夏栀', '主角', '想成为首席调查员', '她母亲其实是当年档案签字人');
      await evalJs(`window.__btn('新建角色卡', document.querySelector('[data-character-roster]'))?.click(); true;`);
      await sleep(300);
      await fillCard('新角色2', '沈聿', '反派', '掩盖实验事故', '');

      await cdpSend('Page.reload');
      await waitFor(`!!document.querySelector('[aria-label="查看本地保存状态与空间"]')`, '刷新完成');
      await evalJs(HELPERS);
      await sleep(1000);
      await openStudioTab('角色档案');
      assert(await evalJs(`document.querySelectorAll('[data-character-card]').length`) === 2, '刷新后 2 张角色卡持久保留');
      assert(await evalJs(`[...document.querySelectorAll('[data-character-card]')].some(c => c.innerText.includes('她母亲其实是当年档案签字人') || [...c.querySelectorAll('textarea')].some(t => t.value.includes('档案签字人')))`), '秘密字段刷新后完整保留');

      // 设为视角人物
      await evalJs(`(() => { const card = document.querySelector('[data-character-card="夏栀"]'); window.__btn('设为视角人物', card)?.click(); return true; })()`);
      await sleep(500);
      const p = await evalJs(`window.__readProject()`);
      assert(p.povCharacter === '夏栀', 'povCharacter 已更新为夏栀，实际 ' + p.povCharacter);

      // 模板 B 预览包含角色卡块
      await openStudioTab('初稿·模板BC与改稿');
      const preTexts = await evalJs(`[...document.querySelectorAll('pre')].map(x => x.textContent).join('\\n')`);
      assert(preTexts.includes('【多角色档案卡') && preTexts.includes('她母亲其实是当年档案签字人') && preTexts.includes('沈聿'), '模板 B 预览包含两张角色卡与秘密防剧透内容');

      // 删除沈聿并自动存版本快照
      await openStudioTab('角色档案');
      await evalJs(`document.querySelector('button[aria-label="删除沈聿角色卡"]')?.click(); true;`);
      await sleep(200);
      await evalJs(`(() => { const card = document.querySelector('[data-character-card="沈聿"]'); window.__btnExact ? null : null; const b = [...card.querySelectorAll('button')].find(x => x.textContent.trim() === '确认删'); b?.click(); return true; })()`);
      await sleep(700);
      assert(await evalJs(`document.querySelectorAll('[data-character-card]').length`) === 1, '删除后剩 1 张角色卡');
      const vers = await evalJs(`window.__idbGet('astral-book-versions-v1')`);
      assert(vers && vers.includes('删除角色卡前自动备份'), '删角色前自动生成了版本快照');
    });

    await step('2. AI upsert_character 批量建群像、merge 更新不清空旧字段、read 工具读取（项6）', async () => {
      await evalJs(`(async () => {
        const cfg = { format: 'openai', baseUrl: 'http://127.0.0.1:${LLM_PORT}/v1', model: 'mock-model', temperature: 0.8, maxTokens: 16000, streamEnabled: true, autoContinue: false, autoContinueRounds: 3, persistKey: false };
        localStorage.setItem('astral-api-settings-v1', JSON.stringify(cfg));
        sessionStorage.setItem('astral-llm-apikey-session', 'mock-char-key');
        await window.__idbPut('astral-api-settings-v1', JSON.stringify(cfg));
        return true;
      })()`);
      await cdpSend('Page.reload');
      await waitFor(`!!document.querySelector('[aria-label="打开 AI 对话侧边栏顶部按钮"]')`, '配置 Mock API 后重载');
      await evalJs(HELPERS);
      await sleep(1000);
      await evalJs(`document.querySelector('[aria-label="打开 AI 对话侧边栏顶部按钮"]').click(); true;`);
      await sleep(500);
      await evalJs(`window.__setVal(document.querySelector('select[aria-label="AI 工具权限模式"]'), 'auto'); true;`);
      await sleep(200);

      await sendChat('【E2E批量建角色】');
      await waitFor(async () => {
        const p = await evalJs(`window.__readProject()`);
        return p.characters.length === 3 && p.characters.some((c) => c.name === '顾星河') && p.characters.some((c) => c.name === '林小满');
      }, 'AI 批量建 2 张角色卡成功（总数 1→3）');

      await sendChat('【E2E更新角色卡】');
      await waitFor(async () => {
        const p = await evalJs(`window.__readProject()`);
        const c = p.characters.find((x) => x.name === '顾星河');
        return c && c.flaw === '过度讲义气替人背锅' && c.desire === '保住社团活动室';
      }, 'AI 同名 merge 更新只改缺陷、保留原欲望且总数仍为 3');
      const pAfter = await evalJs(`window.__readProject()`);
      assert(pAfter.characters.length === 3, '更新后角色总数仍为 3');

      await sendChat('【E2E读角色卡】');
      await waitFor(async () => {
        const lastFb = toolFeedbacks[toolFeedbacks.length - 1] || '';
        return lastFb.includes('角色档案卡') && lastFb.includes('顾星河') && lastFb.includes('过度讲义气替人背锅');
      }, 'AI 通过 read_project_sections(characters) 读到最新角色内容');
    });

    await step('3. 创作抽牌自动归档 → AI 解析自动同步进档案 → 写拍板备注 → 刷新完整保留（项7）', async () => {
      // 回牌桌切创作模式并抽满翻开
      await evalJs(`(() => { [...document.querySelectorAll('nav[aria-label="主导航"] button')].find(x => x.textContent.includes('占卜牌桌'))?.click(); return true; })()`);
      await sleep(400);
      await evalJs(`window.__btn('小说创作 · 结构约束')?.click(); true;`);
      await sleep(400);
      await evalJs(`document.querySelector('[aria-label="开始洗牌并准备抽牌"]')?.click() || window.__btn('洗牌开始占卜')?.click(); true;`);
      await sleep(600);
      await evalJs(`window.__btn('全部抽完并翻开')?.click(); true;`);

      await waitFor(async () => {
        const p = await evalJs(`window.__readProject()`);
        return (p.drawArchive || []).length >= 1;
      }, '全翻后自动归档到抽牌档案');
      const arcBefore = await evalJs(`window.__readProject()`);
      const targetSessionId = arcBefore.drawArchive[0].sessionId;

      // 点右栏 AI 解析牌阵
      await waitFor(`!!document.querySelector('button[data-action="ai-spread-run"]')`, 'AI 解析牌阵按钮可用');
      await evalJs(`document.querySelector('button[data-action="ai-spread-run"]').click(); true;`);

      await waitFor(`(async () => {
        const p = await window.__readProject();
        const item = (p.drawArchive || []).find(x => x.sessionId === ${JSON.stringify(targetSessionId)});
        return !!(item && item.aiReading && item.aiReading.includes('本局原型张力指向公开对抗'));
      })()`, 'AI 解析生成后自动同步进创作抽牌档案条目');

      // 到工作台抽牌档案查看并写拍板备注
      await openStudioTab('抽牌档案');
      assert(await evalJs(`document.body.innerText.includes('当时的 AI 解牌结论')`), '档案卡片显示「当时的 AI 解牌结论」');
      await evalJs(`(() => { const s = [...document.querySelectorAll('summary')].find(x => x.textContent.includes('当时的 AI 解牌结论')); s?.click(); return true; })()`);
      await sleep(300);
      assert(await evalJs(`document.body.innerText.includes('本局原型张力指向公开对抗')`), '展开后能看到 AI 解析正文');

      const taVal = '拍板采用公开对抗线，秘密压到第二卷';
      await evalJs(`(() => { const ta = document.querySelector('textarea[aria-label*="拍板备注"]'); window.__setVal(ta, ${JSON.stringify(taVal)}); return !!ta; })()`);
      await sleep(1000);

      await cdpSend('Page.reload');
      await waitFor(`!!document.querySelector('[aria-label="查看本地保存状态与空间"]')`, '刷新完成');
      await evalJs(HELPERS);
      await sleep(1000);
      await openStudioTab('抽牌档案');
      assert(await evalJs(`[...document.querySelectorAll('textarea[aria-label*="拍板备注"]')].some(t => t.value === ${JSON.stringify(taVal)})`), '刷新后拍板备注完整保留');
      assert(await evalJs(`document.body.innerText.includes('当时的 AI 解牌结论')`), '刷新后 AI 解牌结论依然在档案中');
    });

    assert(pageErrors.length === 0, '不应有未捕获页面异常: ' + pageErrors.slice(0, 3).join(' | '));
    console.log(`\n角色与抽牌档案全部 ${passed} 组端到端测试通过，且无未捕获页面异常！`);
  } finally {
    try { if (ws) ws.close(); } catch {}
    if (chromeProc) { try { execSync(`taskkill /PID ${chromeProc.pid} /T /F`, { stdio: 'ignore' }); } catch {} }
    appServer.close(); llmServer.close();
    try { rmSync(profileDir, { recursive: true, force: true, maxRetries: 6, retryDelay: 300 }); } catch {}
  }
}

main().catch((e) => { console.error('[E2E FAILED]', e); process.exit(1); });
