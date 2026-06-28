@echo off
title SoulScape
cd /d "%~dp0"

set NODE=node-portable\node.exe
if not exist "%NODE%" set NODE=node

:: Check API key
findstr /C:"sk-placeholder" .env >nul 2>&1
if %ERRORLEVEL% EQU 0 (
    echo ================================================
    echo   WARNING: LLM_API_KEY not configured!
    echo   AI chat will NOT work until you set your key.
    echo   Edit .env file, replace 'sk-placeholder'
    echo   with your DeepSeek API key.
    echo   Get a free key at: https://platform.deepseek.com
    echo ================================================
    echo.
)
findstr /C:"LLM_API_KEY=" .env >nul 2>&1
if %ERRORLEVEL% NEQ 0 (
    echo LLM_API_KEY=sk-placeholder >> .env
    echo LLM_BASE_URL=https://api.deepseek.com >> .env
    echo LLM_MODEL=deepseek-chat >> .env
    echo .env file created with placeholder - please edit it.
    echo.
)

echo Starting SoulScape...
echo URL: http://127.0.0.1:4173
echo.

start http://127.0.0.1:4173
"%NODE%" local-server.mjs
pause
