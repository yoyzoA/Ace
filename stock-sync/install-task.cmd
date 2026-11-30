@echo off
rem Creates the Windows scheduled task: every day at 10:00, only if this PC is on and you're signed in.
rem A run missed because the PC was off is skipped, not run later.
cd /d "%~dp0"
if not exist "%~dp0logs" mkdir "%~dp0logs"
schtasks /create /tn "ACE stock sync" /tr "wscript.exe \"%~dp0run-hidden.vbs\"" /sc daily /st 10:00 /f
if errorlevel 1 (
  echo.
  echo Could not create the task. Right-click install-task.cmd and choose "Run as administrator".
) else (
  echo.
  echo Done. The sync will run every day at 10:00 while this PC is on.
  echo To run it now:   schtasks /run /tn "ACE stock sync"
  echo To remove it:    schtasks /delete /tn "ACE stock sync" /f
)
echo.
pause
