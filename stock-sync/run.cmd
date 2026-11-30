@echo off
rem The daily job. Started by Windows Task Scheduler at 10:00 through run-hidden.vbs.
cd /d "%~dp0"
if not exist "%~dp0logs" mkdir "%~dp0logs"
call "%~dp0node-path.cmd"
"%ACE_NODE%" sync.js run >> "%~dp0logs\task-output.log" 2>&1
