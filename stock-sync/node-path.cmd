@echo off
rem Picks the bundled Node.js that matches this Windows (64-bit or 32-bit).
set "ACE_NODE=%~dp0node-x86\node.exe"
if /i "%PROCESSOR_ARCHITECTURE%"=="AMD64" set "ACE_NODE=%~dp0node-x64\node.exe"
if /i "%PROCESSOR_ARCHITEW6432%"=="AMD64" set "ACE_NODE=%~dp0node-x64\node.exe"
