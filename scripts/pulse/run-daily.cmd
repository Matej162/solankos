@echo off
rem Solana Pulse daily job for Windows Task Scheduler: refresh, catch-up, capture, graduated, status.
rem Output in data\logs\<day>.log (each step) and data\logs\scheduler.log (this wrapper).
cd /d "%~dp0\..\.."
if not exist data\logs mkdir data\logs
"C:\Program Files\nodejs\node.exe" node_modules\tsx\dist\cli.mjs scripts\pulse\daily.ts >> data\logs\scheduler.log 2>&1
