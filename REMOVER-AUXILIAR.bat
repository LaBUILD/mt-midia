@echo off
setlocal
echo Remova o suporte nas opcoes da extensao antes de continuar.
echo Este script remove o registro do auxiliar para Chrome e Edge, inclusive outros IDs da mt.Midia.
echo Nao remove Python, yt-dlp, FFmpeg ou Deno.
choice /C SN /M "Continuar"
if errorlevel 2 exit /b 0
reg delete "HKCU\Software\Google\Chrome\NativeMessagingHosts\com.mtmidia.helper" /f >nul 2>nul
reg delete "HKCU\Software\Microsoft\Edge\NativeMessagingHosts\com.mtmidia.helper" /f >nul 2>nul
choice /C SN /M "Remover tambem a pasta local do auxiliar"
if errorlevel 2 goto done
if exist "%LOCALAPPDATA%\mt.Midia\helper" rmdir /s /q "%LOCALAPPDATA%\mt.Midia\helper"
:done
echo Concluido.
pause
