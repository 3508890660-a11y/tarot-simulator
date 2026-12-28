import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.astraltarot.mobile',
  appName: '星谕塔罗',
  webDir: 'dist-mobile',
  bundledWebRuntime: false,
  server: {
    // 使用 https 本地源；局域网 http 同步通过 AndroidManifest usesCleartextTraffic 放行
    androidScheme: 'https',
  },
  android: {
    // 允许应用内 WebView 向电脑局域网 http:// 地址发起同步请求
    allowMixedContent: true,
  },
};

export default config;
