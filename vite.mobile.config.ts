import path from 'path';
import fs from 'node:fs';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// 专供 Capacitor 原生壳打包的构建配置：根目录扁平输出 dist-mobile/index.html（base './' 保证 file/https 本地协议加载资源）
const APP_PKG = JSON.parse(fs.readFileSync(path.resolve(__dirname, 'package.json'), 'utf-8'));

export default defineConfig({
  root: path.resolve(__dirname, 'mobile'),
  base: './',
  define: {
    __APP_VERSION__: JSON.stringify(APP_PKG.version),
    __APP_GITHUB_REPO__: JSON.stringify('3508890660-a11y/tarot-simulator'),
  },
  publicDir: path.resolve(__dirname, 'public'),
  plugins: [
    react(),
    {
      name: 'astral-capacitor-manifest-adjust',
      closeBundle() {
        const outRoot = path.resolve(__dirname, 'dist-mobile');
        // 让原生包内 manifest 图标与入口都指向根目录相对路径
        const m = JSON.parse(fs.readFileSync(path.join(__dirname, 'mobile/manifest.webmanifest'), 'utf-8'));
        m.start_url = './index.html';
        m.scope = './';
        m.icons = m.icons.map((i: { src: string }) => ({ ...i, src: i.src.replace(/^\.\.\//, '') }));
        fs.writeFileSync(path.join(outRoot, 'manifest.webmanifest'), JSON.stringify(m, null, 2), 'utf-8');
      },
    },
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  build: {
    outDir: path.resolve(__dirname, 'dist-mobile'),
    emptyOutDir: true,
    target: 'es2022',
    chunkSizeWarningLimit: 600,
  },
});
