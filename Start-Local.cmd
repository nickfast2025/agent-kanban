@echo off
setlocal EnableExtensions DisableDelayedExpansion
set "BOARD=%~dp0plugins\agent-kanban\skills\agent-kanban\scripts\handoff.py"
set "PYTHONUTF8=1"
set "PYTHONDONTWRITEBYTECODE=1"

if not exist "%BOARD%" goto missing
python.exe -c "import sys; sys.exit(sys.version_info < (3, 10))" >nul 2>&1
if not errorlevel 1 (
    set "RUNNER=python.exe"
    goto launch
)
py.exe -3 -c "import sys; sys.exit(sys.version_info < (3, 10))" >nul 2>&1
if errorlevel 1 goto nopython
set "RUNNER=py.exe -3"

:launch
rem Use Python for Unicode console output without changing the shell code page.
echo [Agent Kanban] Opening the local board. Keep this window open. Choose English or Chinese from the globe menu.
%RUNNER% -c "print('[Agent Kanban] \u6b63\u5728\u5237\u65b0\u5e76\u6253\u5f00\u672c\u5730\u9762\u677f\u3002'); print('\u8bf7\u4fdd\u7559\u6b64\u7a97\u53e3\u3002\u5173\u95ed\u7a97\u53e3\u5373\u53ef\u7ed3\u675f\u672c\u6b21\u670d\u52a1\u3002')"
%RUNNER% -u "%BOARD%" panel --recent 100 --workspace --live --open
set "RC=%ERRORLEVEL%"
if "%RC%"=="0" goto finish
echo.
echo [Agent Kanban] Server stopped. Check the message above. Exit code %RC%.
%RUNNER% -c "print('\u9762\u677f\u542f\u52a8\u5931\u8d25\u6216\u5df2\u4e2d\u65ad\u3002\u8bf7\u67e5\u770b\u4e0a\u65b9\u63d0\u793a\uff0c\u9000\u51fa\u7801\u4e3a %RC%\u3002')"
goto wait

:missing
echo [Agent Kanban] Missing program file. Check that you extracted the whole project.
echo "%BOARD%"
set "RC=2"
goto wait

:nopython
echo [Agent Kanban] Python 3.10 or newer is required. Check python or py on PATH.
set "RC=3"

:wait
echo Press any key to close this window.
pause >nul

:finish
exit /b %RC%
