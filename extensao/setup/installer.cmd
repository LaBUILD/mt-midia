@echo off
setlocal DisableDelayedExpansion
set "MTMIDIA_SETUP=%~f0"
powershell.exe -NoProfile -Command "$ErrorActionPreference='Stop'; $lines=[IO.File]::ReadAllLines($env:MTMIDIA_SETUP); $a=[Array]::IndexOf($lines,'::BEGIN_MT_SCRIPT'); $b=[Array]::IndexOf($lines,'::BEGIN_MT_HOST'); if($a -lt 0 -or $b -le $a){throw 'Modelo invalido.'}; $code=$lines[($a+1)..($b-1)] -join [Environment]::NewLine; try { & ([scriptblock]::Create($code)); exit 0 } catch { Write-Host ('ERRO: '+$_.Exception.Message) -ForegroundColor Red; exit 1 }"
if errorlevel 1 (echo Instalacao nao concluida. Leia o erro acima.) else (echo Instalacao concluida. Volte para as opcoes da mt.Midia.)
pause
exit /b
::BEGIN_MT_SCRIPT
$ErrorActionPreference = 'Stop'
$id = '__EXTENSION_ID__'
if ($id -notmatch '^[a-p]{32}$') { throw 'ID invalido.' }
Write-Host 'mt.Midia - suporte opcional ao YouTube'
Write-Host 'Verifica Python, yt-dlp, FFmpeg e Deno; usa WinGet somente para os ausentes.'
Write-Host 'Registra o auxiliar no usuario atual. Nenhum servico ou inicializacao automatica.'
Write-Host 'Os instaladores podem exibir termos e solicitar autorizacao do Windows.'
if ((Read-Host 'Continuar? [S/N]') -notmatch '^[sS]$') { throw 'Cancelado pelo usuario.' }
$root = Join-Path $env:LOCALAPPDATA 'mt.Midia\helper'
New-Item -ItemType Directory -Force -Path $root | Out-Null
function Refresh-Path {
    $env:Path = [Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User') + ';' + $env:Path
}
function Find-Python {
    Refresh-Path
    $candidates = @()
    $py = Get-Command py.exe -ErrorAction SilentlyContinue
    if ($py) {
        try { $p = & $py.Source -3 -c 'import sys, tkinter; print(sys.executable)' 2>$null; if ($LASTEXITCODE -eq 0) { $candidates += $p } } catch {}
    }
    $cmd = Get-Command python.exe -ErrorAction SilentlyContinue
    if ($cmd -and $cmd.Source -notmatch '\\WindowsApps\\') { $candidates += $cmd.Source }
    $dirs = @(Get-ChildItem (Join-Path $env:LOCALAPPDATA 'Programs\Python') -Directory -ErrorAction SilentlyContinue | Sort-Object Name -Descending)
    foreach ($dir in $dirs) { $candidates += (Join-Path $dir.FullName 'python.exe') }
    foreach ($candidate in $candidates) {
        if (-not $candidate -or -not (Test-Path -LiteralPath $candidate -PathType Leaf)) { continue }
        try { & $candidate -c 'import sys, tkinter; assert sys.version_info >= (3, 10)' 2>$null; if ($LASTEXITCODE -eq 0) { return $candidate } } catch {}
    }
    return $null
}
function Install-Package($package) {
    $winget = Get-Command winget.exe -ErrorAction SilentlyContinue
    if (-not $winget) { throw 'WinGet ausente. Instale o App Installer pela Microsoft Store e tente novamente.' }
    Write-Host "Instalando $package ..."
    & $winget.Source install --id $package --exact --source winget
    $code = $LASTEXITCODE
    if ($code -ne 0) { Write-Host "WinGet retornou $code. A disponibilidade sera verificada novamente." }
    Refresh-Path
}
$python = Find-Python
if (-not $python) { Install-Package 'Python.Python.3.13'; $python = Find-Python }
if (-not $python) { throw 'Python 3.10+ com Tkinter nao foi encontrado apos a instalacao.' }
Write-Host "Python encontrado: $python"
$all = [IO.File]::ReadAllLines($env:MTMIDIA_SETUP)
$index = [Array]::IndexOf($all,'::BEGIN_MT_HOST')
if ($index -lt 0 -or $index -ge $all.Length - 1) { throw 'Codigo do auxiliar ausente.' }
$hostText = ($all[($index+1)..($all.Length-1)] -join [Environment]::NewLine) + [Environment]::NewLine
$hostPath = Join-Path $root 'host.py'
[IO.File]::WriteAllText($hostPath,$hostText,(New-Object Text.UTF8Encoding($false)))
function Find-Tool($name) {
    $line = ''
    try { $line = & $python $hostPath --find-tool $name 2>$null; if ($LASTEXITCODE -eq 0 -and $line -and (Test-Path -LiteralPath $line)) { return $line } } catch {}
    return $null
}
$packages = [ordered]@{'yt-dlp'='yt-dlp.yt-dlp'; 'ffmpeg'='Gyan.FFmpeg'; 'deno'='DenoLand.Deno'}
foreach ($name in $packages.Keys) {
    $found = Find-Tool $name
    if ($name -eq 'ffmpeg' -and -not (Find-Tool 'ffprobe')) { $found = $null }
    if (-not $found) { Install-Package $packages[$name] } else { Write-Host "$name ja encontrado: $found" }
}
foreach ($name in @('yt-dlp','ffmpeg','ffprobe','deno')) {
    if (-not (Find-Tool $name)) { throw "$name nao encontrado. Confira a instalacao e tente novamente." }
}
& $python $hostPath --register $id
if ($LASTEXITCODE -ne 0) { throw 'Nao foi possivel registrar o auxiliar.' }
::BEGIN_MT_HOST
