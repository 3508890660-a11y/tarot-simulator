/**
 * 二维码/扫码文本载荷解析（纯函数，无 DOM 依赖，方便单元测试）：
 * 把扫到的字符串分类成可执行的安全动作描述，由 UI 让用户确认后再执行，绝不扫到立即覆盖数据或强跳外站。
 */
export type QrPayload =
  | { kind: 'sync-url'; url: string; title: string; hint: string }
  | { kind: 'backup-link'; url: string; title: string; hint: string }
  | { kind: 'backup-json'; text: string; title: string; hint: string }
  | { kind: 'url'; url: string; title: string; hint: string }
  | { kind: 'text'; text: string; title: string; hint: string };

export function parseQrPayload(raw: string): QrPayload {
  const text = String(raw || '').trim();
  if (!text) {
    return { kind: 'text', text: '', title: '空二维码内容', hint: '二维码内没有文本内容' };
  }

  // 1. 自定义同步协议：astral-tarot://sync?server=<urlencoded> 或 astral-sync://<host:port>
  if (/^astral-tarot:\/\//i.test(text)) {
    try {
      const u = new URL(text);
      const server = u.searchParams.get('server');
      if (server && server.trim()) {
        return { kind: 'sync-url', url: server.trim(), title: '电脑同步服务器配置', hint: '二维码携带了电脑同步服务地址，可填入并连接测试' };
      }
    } catch { /* fall through */ }
  }
  if (/^astral-sync:\/\//i.test(text)) {
    const rest = text.replace(/^astral-sync:\/\//i, '').replace(/\/+$/, '');
    if (rest) {
      const url = /^https?:\/\//i.test(rest) ? rest : `http://${rest}`;
      return { kind: 'sync-url', url, title: '电脑同步服务器地址', hint: `将同步服务器设为 ${url} 并测试连接` };
    }
  }

  // 2. 标准 http(s) 链接
  if (/^https?:\/\//i.test(text)) {
    try {
      const u = new URL(text);
      const serverParam = u.searchParams.get('server');
      if (serverParam && serverParam.trim()) {
        return { kind: 'sync-url', url: serverParam.trim(), title: '电脑同步服务器配置链接', hint: '链接参数中带有 server 同步地址，可直接应用' };
      }
      // 手机端页面链接 http://ip:port/mobile/ 本身就是电脑服务器的地址
      if (/\/mobile\/?$/i.test(u.pathname)) {
        return { kind: 'sync-url', url: u.origin, title: '电脑手机端入口链接', hint: `识别为电脑服务的 /mobile/ 链接，将把同步地址设为 ${u.origin}` };
      }
      if (/\.json$/i.test(u.pathname) || /\/api\/mobile-sync\/pull\b/i.test(u.pathname)) {
        return { kind: 'backup-link', url: text, title: '在线备份 JSON 链接', hint: '可从该链接下载备份文本，预览确认后再导入（导入前自动留安全快照）' };
      }
      return { kind: 'url', url: text, title: '网页链接', hint: '可选择在浏览器中打开或复制链接，不会自动跳转' };
    } catch { /* fall through to text */ }
  }

  // 3. 裸 IP 或 host:port（如 192.168.1.5:8080）
  if (/^(\d{1,3}\.){3}\d{1,3}(:\d{1,5})?$/.test(text) || /^[a-z0-9][\w.-]*:\d{2,5}$/i.test(text)) {
    return { kind: 'sync-url', url: `http://${text}`, title: '服务器地址', hint: `识别为服务器地址，将补全 http:// 后设为同步服务地址` };
  }

  // 4. 二维码里直接存了全量备份 JSON 文本
  if (text.startsWith('{')) {
    try {
      const obj = JSON.parse(text) as { shelf?: { books?: unknown[] }; books?: unknown[] };
      if (Array.isArray(obj?.shelf?.books) || Array.isArray(obj?.books)) {
        return { kind: 'backup-json', text, title: '二维码内嵌备份数据', hint: '二维码直接包含备份 JSON，可预览确认后导入恢复' };
      }
    } catch { /* not json */ }
  }

  return { kind: 'text', text, title: '普通文本', hint: '二维码包含普通文本，可复制到剪贴板' };
}
