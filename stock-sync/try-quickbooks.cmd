@echo off
rem Step 1 test: reads QuickBooks only and saves the item list to qb-items-preview.csv.
rem Changes nothing in QuickBooks or on the website. No database or GitHub settings needed.
cd /d "%~dp0"
call "%~dp0node-path.cmd"
"%ACE_NODE%" sync.js try-qb
echo.
if exist "%~dp0qb-items-preview.csv" echo Opening the list in Excel... & start "" "%~dp0qb-items-preview.csv"
pause
