/**
 * 跨平台 Chrome 启动与进程清理辅助（供 6 个零依赖 CDP E2E 脚本共用）：
 * - Windows：taskkill /T /F 杀进程树；Linux/macOS：独立进程组 SIGKILL，保证无残留子进程；
 * - 自动探测 CHROME_PATH / CHROME_BIN 环境变量、Chrome 常见安装路径与 Edge/Chromium 回退；
 * - 支持 GitHub Actions ubuntu-latest 预装的 google-chrome。
 */
import { spawn, execSync } from 'node:child_process';
import { existsSync } from 'node:fs';

export function resolveChromePath() {
  const envPath = process.env.CHROME_PATH || process.env.CHROME_BIN;
  if (envPath && existsSync(envPath)) return envPath;

  const candidates = process.platform === 'win32'
    ? [
        'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
        'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
        'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
        'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
      ]
    : process.platform === 'darwin'
      ? [
          '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
          '/Applications/Chromium.app/Contents/MacOS/Chromium',
        ]
      : [
          '/usr/bin/google-chrome',
          '/usr/bin/google-chrome-stable',
          '/usr/bin/chromium',
          '/usr/bin/chromium-browser',
        ];

  for (const p of candidates) {
    if (existsSync(p)) return p;
  }
  if (process.platform !== 'win32') {
    for (const bin of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser']) {
      try {
        const found = execSync(`command -v ${bin}`, { encoding: 'utf-8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
        if (found) return found;
      } catch { /* next */ }
    }
  }
  throw new Error('未找到 Chrome/Chromium/Edge 浏览器，请安装 Chrome 或设置 CHROME_PATH 环境变量');
}

export function launchChrome(profileDir, cdpPort) {
  const bin = resolveChromePath();
  const proc = spawn(bin, [
    '--headless=new', '--disable-gpu', '--no-sandbox', '--disable-dev-shm-usage',
    `--remote-debugging-port=${cdpPort}`, `--user-data-dir=${profileDir}`,
    '--no-first-run', '--no-default-browser-check', '--disable-extensions',
    '--window-size=1440,1000', 'about:blank',
  ], {
    stdio: 'ignore',
    ...(process.platform !== 'win32' ? { detached: true } : {}),
  });
  return proc;
}

export function stopChrome(proc) {
  if (!proc || !proc.pid) return;
  if (process.platform === 'win32') {
    try { execSync(`taskkill /PID ${proc.pid} /T /F`, { stdio: 'ignore' }); } catch { /* already exited */ }
  } else {
    try { process.kill(-proc.pid, 'SIGKILL'); } catch { /* ignore */ }
    try { proc.kill('SIGKILL'); } catch { /* ignore */ }
  }
}
