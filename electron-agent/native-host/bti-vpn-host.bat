@echo off
REM BTI VPN Native Messaging Host wrapper
REM Chrome requires a native executable on Windows. This batch file launches
REM the Node.js host script using the Node.js runtime.
node "%~dp0bti-vpn-host.js"
