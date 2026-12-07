@echo off
cd /d "%~dp0"
if not exist node_modules\@anthropic-ai\sdk call npm install
start "" http://localhost:5178
rem keeps the server running; it restarts itself (exit code 3) when its own code changes
set TRACKFORGE_SUPERVISED=1
:run
node server.js
if %errorlevel%==3 goto run
