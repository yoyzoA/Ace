@echo off
rem Checks QuickBooks, the database and GitHub. Changes nothing.
cd /d "%~dp0"
call "%~dp0node-path.cmd"
"%ACE_NODE%" sync.js test
echo.
pause
