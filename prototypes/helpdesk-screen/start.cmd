@echo off
rem Starts the helpdesk screen prototype (Halo sandbox only) and opens it in
rem the browser once it's ready. Bypass applies to this one script, this run.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0serve.ps1" -Open
