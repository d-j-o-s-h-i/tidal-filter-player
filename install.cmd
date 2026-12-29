@echo off
rem Close TIDAL first. Installs / updates the TIDAL Filter Player hook.
python "%~dp0apply_patch.py" %*
pause
