@echo off
rem Double-click to sharpen your store photos to 4K. Keep the window open; close it or press Ctrl+C to stop.
cd /d "%~dp0"
python upscale_4k.py
pause
