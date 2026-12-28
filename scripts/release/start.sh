#!/usr/bin/env sh
cd "$(dirname "$0")" || exit 1
if command -v node >/dev/null 2>&1; then
  exec node start-server.mjs "$@"
elif command -v python3 >/dev/null 2>&1; then
  (
    sleep 1
    if command -v open >/dev/null 2>&1; then open http://127.0.0.1:8080/
    elif command -v xdg-open >/dev/null 2>&1; then xdg-open http://127.0.0.1:8080/
    fi
  ) &
  echo "星谕塔罗已启动: http://127.0.0.1:8080/ （按 Ctrl+C 停止）"
  exec python3 -m http.server 8080 --bind 127.0.0.1
else
  echo "未找到 Node.js 或 Python，请用任意静态服务器托管本目录。"
  exit 1
fi
