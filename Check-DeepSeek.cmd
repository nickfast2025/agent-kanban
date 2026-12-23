@echo off
setlocal EnableExtensions DisableDelayedExpansion
set "PYTHONUTF8=1"
set "PYTHONDONTWRITEBYTECODE=1"
title Claude Code - DeepSeek
python.exe -B "%~dp0plugins\agent-kanban\skills\agent-kanban\scripts\ds_cli.py"
echo.
pause
