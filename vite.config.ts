import path from "path"
import fs from "node:fs"
import react from "@vitejs/plugin-react"
import { defineConfig, type Plugin } from "vite"
import { inspectAttr } from 'kimi-plugin-inspect-react'
// @ts-expect-error 纯 Node mjs 共享代理模块（无 ts 声明，开发服运行时直接加载）
import { handleWebSearchApi, handleMcpProxyApi } from "./scripts/web-search-core.mjs"
// @ts-expect-error 纯 Node mjs 局域网同步桥（无 ts 声明）
import { handleMobileSyncApi } from "./scripts/mobile-sync-core.mjs"

// 开发模式下提供 /api/web-search 与 /api/mcp-proxy 本地代理，避免浏览器跨域拦截
function webSearchProxyPlugin(): Plugin {
  return {
    name: "astral-web-search-proxy",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.url && req.url.startsWith("/api/mobile-sync")) {
          Promise.resolve(handleMobileSyncApi(req, res)).catch((err: unknown) => {
            if (!res.headersSent) { res.statusCode = 500; res.setHeader("Content-Type", "application/json; charset=utf-8"); }
            res.end(JSON.stringify({ ok: false, error: (err as Error)?.message || String(err) }));
          });
          return;
        }
        next();
      });
      server.middlewares.use((req, res, next) => {
        const isSearch = req.url && req.url.startsWith("/api/web-search")
        const isMcp = req.url && req.url.startsWith("/api/mcp-proxy")
        if (isSearch || isMcp) {
          const fn = isMcp ? handleMcpProxyApi : handleWebSearchApi
          Promise.resolve(fn(req, res)).catch((err: unknown) => {
            if (!res.headersSent) {
              res.statusCode = 500
              res.setHeader("Content-Type", "application/json; charset=utf-8")
            }
            res.end(JSON.stringify({ ok: false, error: (err as Error)?.message || String(err) }))
          })
          return
        }
        next()
      })
    },
  }
}

// 把 PWA manifest 与 Service Worker 固定输出到 dist/mobile/ 根目录，保证 start_url 与离线缓存作用域均为 /mobile/
function mobilePwaFilesPlugin(): Plugin {
  return {
    name: "astral-mobile-pwa-files",
    apply: "build",
    closeBundle() {
      const outMobile = path.resolve(__dirname, "dist", "mobile");
      fs.mkdirSync(outMobile, { recursive: true });
      fs.copyFileSync(path.resolve(__dirname, "mobile/manifest.webmanifest"), path.join(outMobile, "manifest.webmanifest"));
      fs.copyFileSync(path.resolve(__dirname, "mobile/sw.js"), path.join(outMobile, "sw.js"));
      const htmlPath = path.join(outMobile, "index.html");
      let html = fs.readFileSync(htmlPath, "utf-8");
      html = html.replace(/<link rel="manifest" href="[^"]*"\s*\/?>/, '<link rel="manifest" href="./manifest.webmanifest" />');
      fs.writeFileSync(htmlPath, html, "utf-8");
      const assetsDir = path.resolve(__dirname, "dist", "assets");
      if (fs.existsSync(assetsDir)) {
        for (const f of fs.readdirSync(assetsDir)) {
          if (/^manifest-.*\.webmanifest$/.test(f)) fs.rmSync(path.join(assetsDir, f), { force: true });
        }
      }
    },
  }
}

// https://vite.dev/config/
export default defineConfig(({ command }) => ({
  base: './',
  plugins: [
    ...(command === 'serve' ? [inspectAttr(), webSearchProxyPlugin()] : []),
    react(),
    mobilePwaFilesPlugin(),
  ],
  server: {
    port: 3000,
    host: true,
  },
  build: {
    rollupOptions: {
      input: {
        main: path.resolve(__dirname, 'index.html'),
        mobile: path.resolve(__dirname, 'mobile/index.html'),
      },
      output: {
        manualChunks(id) {
          const norm = id.replace(/\\/g, '/');
          if (norm.includes('node_modules')) {
            // 仅 PNG 导出时动态 import('react-dom/server') 使用的服务端渲染器不并入入口静态 chunk，保持按需加载
            if (norm.includes('/react-dom/server') || norm.includes('/react-dom/cjs/react-dom-server')) return undefined;
            if (norm.includes('/react-dom/') || norm.includes('/react/') || norm.includes('/scheduler/')) return 'vendor-react';
            if (norm.includes('lucide-react')) return 'vendor-icons';
            return undefined;
          }
          if (norm.includes('/src/data/majorArcana') || norm.includes('/src/data/minorArcana') || norm.includes('/src/data/archetypes') || norm.includes('/src/data/cards') || norm.includes('/src/data/spreads')) {
            return 'data-tarot';
          }
          return undefined;
        },
      },
    },
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
}))
