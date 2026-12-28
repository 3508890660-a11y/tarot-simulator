@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
title 星谕塔罗 - 本地服务

where node >nul 2>nul
if %errorlevel%==0 (
  node start-server.mjs %*
  pause
  exit /b %errorlevel%
)

where python >nul 2>nul
if %errorlevel%==0 (
  echo 未检测到 Node.js，改用 Python 启动本地服务...
  start "" "http://127.0.0.1:8080/"
  python -m http.server 8080 --bind 127.0.0.1
  pause
  exit /b %errorlevel%
)

echo [提示] 未检测到 Node.js 或 Python。
echo 请安装 Node.js 后重新双击本文件，或将本目录部署到任意静态服务器。
pause
