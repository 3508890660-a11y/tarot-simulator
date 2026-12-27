// 星谕塔罗 · 内置搜索引擎代理核心（纯 Node 零依赖，供开发服 Vite 中间件与发布包 start-server.mjs 共用）
// 作用：浏览器跨域限制下由本地服务代为请求搜索引擎与维基百科接口，聚合后返回 JSON 给前端。

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

function decodeEntities(s = '') {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

async function fetchText(url, timeoutMs = 12000, extraHeaders = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': UA, 'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8', ...extraHeaders },
      signal: ctrl.signal,
      redirect: 'follow',
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.text();
  } finally {
    clearTimeout(t);
  }
}

export async function searchWikipedia(rawQuery, maxResults = 4) {
  const q = rawQuery.replace(/[《》]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!q) return [];
  const api = 'https://zh.wikipedia.org/w/api.php';
  const searchUrl = `${api}?action=query&list=search&srsearch=${encodeURIComponent(q)}&srlimit=${Math.max(1, Math.min(8, maxResults))}&format=json&origin=*`;
  const sData = JSON.parse(await fetchText(searchUrl, 6000));
  const hits = sData?.query?.search || [];
  if (!hits.length) return [];
  const titles = hits.map((h) => h.title).join('|');
  const exUrl = `${api}?action=query&prop=extracts&exintro=1&explaintext=1&redirects=1&exchars=900&titles=${encodeURIComponent(titles)}&format=json&origin=*`;
  let extractsByTitle = {};
  try {
    const exData = JSON.parse(await fetchText(exUrl, 5000));
    for (const page of Object.values(exData?.query?.pages || {})) {
      if (page && page.title && page.extract) extractsByTitle[page.title] = page.extract;
    }
  } catch { /* 摘要拉取失败时用搜索摘要兜底 */ }

  return hits.map((h) => {
    const ext = extractsByTitle[h.title] || '';
    const snippet = (ext || decodeEntities(h.snippet || '')).replace(/\n{2,}/g, ' ').trim();
    return {
      title: `维基百科：${h.title}`,
      url: `https://zh.wikipedia.org/wiki/${encodeURIComponent(h.title.replace(/ /g, '_'))}`,
      snippet: snippet.slice(0, 700),
      source: 'wikipedia',
    };
  }).filter((r) => r.snippet);
}

export async function searchBing(rawQuery, maxResults = 4) {
  const url = `https://www.bing.com/search?q=${encodeURIComponent(rawQuery)}&format=rss&setlang=zh-CN&count=${Math.max(4, Math.min(20, maxResults * 2))}`;
  const xml = await fetchText(url);
  const items = xml.match(/<item>[\s\S]*?<\/item>/g) || [];
  const out = [];
  for (const item of items) {
    const pick = (tag) => {
      const m = item.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`));
      return m ? decodeEntities(m[1]) : '';
    };
    const title = pick('title');
    const link = pick('link');
    const desc = pick('description');
    if (title && (desc || link)) out.push({ title, url: link, snippet: desc.slice(0, 600), source: 'bing' });
    if (out.length >= maxResults) break;
  }
  return out;
}

export async function searchDuckDuckGo(rawQuery, maxResults = 4) {
  const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(rawQuery)}`;
  const html = await fetchText(url);
  const linkRe = /<a[^>]*class="[^"]*result__a[^"]*"[^>]*>([\s\S]*?)<\/a>/g;
  const snippetRe = /<(?:a|div)[^>]*class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/(?:a|div)>/g;
  const links = [];
  let m;
  while ((m = linkRe.exec(html)) && links.length < maxResults * 2) {
    const tagFull = m[0];
    const hrefMatch = tagFull.match(/href="([^"]+)"/);
    let href = hrefMatch ? hrefMatch[1] : '';
    try {
      if (href.startsWith('//')) href = 'https:' + href;
      const u = new URL(href);
      const uddg = u.searchParams.get('uddg');
      if (uddg) href = uddg;
    } catch { /* keep href */ }
    links.push({ title: decodeEntities(m[1]), url: href });
  }
  let s;
  const snippets = [];
  while ((s = snippetRe.exec(html)) && snippets.length < links.length) {
    snippets.push(decodeEntities(s[1]));
  }
  return links.slice(0, maxResults).map((l, i) => ({
    title: l.title, url: l.url, snippet: (snippets[i] || '').slice(0, 600), source: 'duckduckgo',
  })).filter((r) => r.snippet || r.title);
}

/** 百度百科开放词条卡接口（带 Referer 免密钥，中文文学作品信息准确且快） */
export async function searchBaiduBaikeBook(rawTitle) {
  const clean = rawTitle.replace(/[《》]/g, '').trim();
  if (!clean) return [];
  const url = `https://baike.baidu.com/api/openapi/BaikeLemmaCardApi?scope=103&format=json&appid=379020&bk_key=${encodeURIComponent(clean)}&bk_length=900`;
  const ref = `https://baike.baidu.com/item/${encodeURIComponent(clean)}`;
  // 接口偶发限流返回 errno，做最多 2 次轻量重试
  let j = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      if (attempt > 0) await new Promise((r) => setTimeout(r, 400));
      const txt = await fetchText(url, 7000, { Referer: attempt === 0 ? ref : 'https://baike.baidu.com/' });
      const parsed = JSON.parse(txt);
      if (parsed && parsed.title && !parsed.errno && (parsed.abstract || parsed.desc)) { j = parsed; break; }
    } catch { /* 下一次重试 */ }
  }
  if (!j) return [];
  const cards = Array.isArray(j.card) ? j.card
    .filter((c) => c && c.name && c.value && !/作品名称|中文名|外文名|别名/.test(c.name))
    .map((c) => {
      const rawV = Array.isArray(c.value) ? c.value.join('、') : String(c.value);
      // 去掉「22.8万25」「7万36」这类正文角标残留，保留正常数字与年份
      const cleaned = decodeEntities(rawV).replace(/<[^>]+>/g, '').replace(/(万|千字|字)\d+$/, '$1').trim();
      return `${String(c.name).replace(/<[^>]+>/g, '')}：${cleaned}`;
    })
    .slice(0, 7).join('；') : '';
  const desc = String(j.desc || '').trim();
  const abstract = String(j.abstract || '').split(/\r?\n\s*\r?\n/).join(' ').trim();
  const nonBookHint = desc && /(电影|电视剧|游戏|歌曲|综艺|动画|漫画|专辑)/.test(desc) && !/(小说|文学|诗集|戏剧|著作)/.test(desc)
    ? `【注意：百科默认匹配到的词条偏向「${desc}」，若作者指的是同名文学作品，请在参考笔记里补充作者与版本说明】`
    : '';
  return [{
    title: `百度百科词条：《${j.title}》（${desc || '百科词条'}）`,
    url: (j.url || `https://baike.baidu.com/item/${encodeURIComponent(clean)}`).replace(/^http:\/\//, 'https://'),
    snippet: [nonBookHint, cards ? `基本信息：${cards}` : '', `内容摘要：${abstract || desc}`].filter(Boolean).join('。').slice(0, 1000),
    source: 'baike',
  }];
}

/** 内置搜索总入口：engine = 'auto' | 'bing' | 'duckduckgo' | 'wikipedia' | 'baike' */
export async function searchBuiltin(query, engine = 'auto', maxResults = 4) {
  const limit = Math.max(1, Math.min(8, Number(maxResults) || 4));
  if (!query || !query.trim()) throw new Error('搜索关键词不能为空');
  // 提取纯书名：避免把《》或多余后缀喂给搜索引擎造成分词偏移
  const cleanTitle = (query.match(/《([^《》]+)》/)?.[1] || query).replace(/作品|简介|主题|小说/g, '').replace(/\s+/g, ' ').trim() || query.replace(/[《》]/g, '').trim();

  if (engine === 'wikipedia') {
    const r = await searchWikipedia(cleanTitle, limit).catch(() => []);
    if (r.length) return { engineUsed: '维基百科（本地代理）', results: r };
    const b = await searchBing(cleanTitle, limit).catch(() => []);
    return { engineUsed: '维基百科暂不可达，已回落 Bing 网页（本地代理）', results: b };
  }
  if (engine === 'baike') {
    const r = await searchBaiduBaikeBook(cleanTitle);
    if (r.length) return { engineUsed: '百度百科词条卡（本地代理）', results: r };
    const b = await searchBing(cleanTitle, limit).catch(() => []);
    return { engineUsed: '百度百科暂缺精确词条，已回落 Bing 网页（本地代理）', results: b };
  }
  if (engine === 'bing') {
    const r = await searchBing(cleanTitle, limit);
    return { engineUsed: 'Bing 网页搜索（本地代理）', results: r };
  }
  if (engine === 'duckduckgo') {
    const r = await searchDuckDuckGo(cleanTitle, limit);
    return { engineUsed: 'DuckDuckGo 网页搜索（本地代理）', results: r };
  }

  // auto：百度百科词条卡（作者/体裁/内容简介最权威快速） + 纯书名 Bing 网页结果 + 5 秒内可达的维基百科 并行聚合
  const [baikeRes, bingRes, wikiRes] = await Promise.allSettled([
    searchBaiduBaikeBook(cleanTitle),
    searchBing(cleanTitle, limit + 2),
    searchWikipedia(cleanTitle, 2),
  ]);
  const baike = baikeRes.status === 'fulfilled' ? baikeRes.value : [];
  const bing = bingRes.status === 'fulfilled' ? bingRes.value : [];
  const wiki = wikiRes.status === 'fulfilled' ? wikiRes.value : [];

  // 合并策略：百科词条卡 1 条 + 维基百科 1～2 条 + Bing 网页结果补齐至 limit（总条数保证百科卡不被挤掉）
  const cap = Math.max(limit, baike.length ? limit + 1 : limit);
  const merged = [];
  const seen = new Set();
  const push = (item) => {
    const key = item.title.replace(/^维基百科：/, '').replace(/^百度百科词条：《[^》]+》（.*）$/, '$1').replace(/[\s_（）()《》·]/g, '').slice(0, 16);
    if (seen.has(key) || merged.length >= cap) return;
    seen.add(key);
    merged.push(item);
  };
  baike.forEach(push);
  wiki.slice(0, 2).forEach(push);
  bing.forEach(push);
  if (merged.length < 2) {
    // 兜底再试一次剩余渠道
    const rest = [...baike, ...bing, ...wiki];
    rest.forEach((item) => { if (merged.length < cap) merged.push(item); });
  }
  if (merged.length === 0) {
    const ddg = await searchDuckDuckGo(cleanTitle, limit).catch(() => []);
    return { engineUsed: 'DuckDuckGo（本地代理兜底）', results: ddg };
  }
  const parts = [];
  if (baike.length) parts.push('百度百科');
  if (wiki.length) parts.push('维基百科');
  if (bing.length) parts.push('Bing 网页');
  return { engineUsed: `${parts.join(' + ') || '搜索引擎'}（本地代理）`, results: merged.slice(0, cap) };
}

/** 处理 POST /api/mcp-proxy：本地同源转发浏览器 JSON-RPC 到远程 MCP，绕过上游未开启 CORS 的限制 */
export async function handleMcpProxyApi(req, res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.statusCode = 405;
    res.end(JSON.stringify({ error: 'MCP 代理仅支持 POST' }));
    return;
  }
  let raw = '';
  req.on('data', (chunk) => {
    raw += chunk;
    if (raw.length > 2_000_000) { try { req.destroy(); } catch {} }
  });
  req.on('end', async () => {
    let targetUrl = '';
    let payload = null;
    try {
      const parsed = JSON.parse(raw || '{}');
      targetUrl = String(parsed.targetUrl || '').trim();
      payload = parsed.payload;
    } catch {
      res.statusCode = 400;
      res.end(JSON.stringify({ error: 'MCP 代理请求体不是合法 JSON' }));
      return;
    }
    try {
      const u = new URL(targetUrl);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('协议须为 http/https');
      if (u.hostname === '169.254.169.254' || u.hostname === 'metadata.google.internal') throw new Error('禁止访问云元数据地址');
    } catch (e) {
      res.statusCode = 400;
      res.end(JSON.stringify({ error: `targetUrl 不合法：${e?.message || e}` }));
      return;
    }

    const fwdHeaders = {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
    };
    let bodyHeaders = {};
    try { bodyHeaders = JSON.parse(raw || '{}').headers || {}; } catch { /* ignore */ }
    for (const h of ['authorization', 'mcp-session-id', 'mcp-protocol-version']) {
      const val = bodyHeaders[h] || req.headers[h];
      if (val) fwdHeaders[h] = String(val);
    }

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 35000);
    try {
      const up = await fetch(targetUrl, {
        method: 'POST',
        headers: fwdHeaders,
        body: JSON.stringify(payload),
        signal: ctrl.signal,
        redirect: 'follow',
      });
      const text = await up.text();
      const ct = up.headers.get('content-type') || 'application/json; charset=utf-8';
      res.statusCode = up.status;
      res.setHeader('Content-Type', ct);
      const sid = up.headers.get('mcp-session-id');
      if (sid) res.setHeader('mcp-session-id', sid);
      res.end(text);
    } catch (e) {
      res.statusCode = 502;
      res.end(JSON.stringify({ error: `本地代理连接目标 MCP 失败：${e?.message || e}` }));
    } finally {
      clearTimeout(timer);
    }
  });
}

/** 处理 GET /api/web-search?q=...&engine=...&max=... */
export async function handleWebSearchApi(req, res) {
  const u = new URL(req.url, 'http://127.0.0.1');
  const q = (u.searchParams.get('q') || '').trim();
  const engine = u.searchParams.get('engine') || 'auto';
  const max = Number(u.searchParams.get('max') || 4);
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  if (!q) {
    res.statusCode = 400;
    res.end(JSON.stringify({ error: '缺少搜索关键词 q' }));
    return;
  }
  try {
    const data = await searchBuiltin(q, engine, max);
    res.statusCode = 200;
    res.end(JSON.stringify({ ok: true, query: q, ...data }));
  } catch (e) {
    res.statusCode = 502;
    res.end(JSON.stringify({ ok: false, error: e?.message || String(e) }));
  }
}
