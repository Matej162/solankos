@echo off
rem Solana Pulse daily job for Windows Task Scheduler: refresh, capture, status. Output in data\logs\<day>.log.
cd /d "%~dp0\..\.."
"C:\Program Files\nodejs\node.exe" node_modules\tsx\dist\cli.mjs scripts\pulse\daily.ts >> data\logs\scheduler.log 2>&1
