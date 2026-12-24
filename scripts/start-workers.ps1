# 启动一统天下 7 个工人（仅启动当前未运行的；已运行但无调试端口的不会强杀）
$ErrorActionPreference = 'SilentlyContinue'
function Start-WithArgs([string]$exe, [string[]]$argv) {
  $name = [System.IO.Path]::GetFileNameWithoutExtension($exe)
  if (Get-Process -Name $name -ErrorAction SilentlyContinue) { Write-Host ("[skip] " + $name + ' already running'); return }
  if (-not (Test-Path $exe)) { Write-Host ("[missing] " + $exe); return }
  Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue
  Start-Process -FilePath $exe -ArgumentList $argv -WorkingDirectory (Split-Path $exe)
  Write-Host ("[started] " + $name + ' ' + ($argv -join ' '))
}
# Marvis: latest version dir, port 9333
$mvRoot = 'C:\Program Files\Tencent\Marvis\Application'
$mvDir = Get-ChildItem $mvRoot -Directory | Where-Object { $_.Name -match '^[0-9]' } | Sort-Object { [version]($_.Name -replace '[^0-9.]','') } -Descending | Select-Object -First 1
if ($mvDir) { Start-WithArgs (Join-Path $mvDir.FullName 'Marvis.exe') @('--remote-debugging-port=9333') } else { Write-Host '[missing] Marvis' }
# WorkBuddy: env port only
$wbExe = Join-Path $env:LOCALAPPDATA 'Programs\WorkBuddy\WorkBuddy.exe'
if (-not (Get-Process -Name WorkBuddy -ErrorAction SilentlyContinue) -and (Test-Path $wbExe)) {
  Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue; Remove-Item Env:NODE_OPTIONS -ErrorAction SilentlyContinue
  $env:WORKBUDDY_REMOTE_DEBUGGING_PORT = '9440'
  Start-Process -FilePath $wbExe -WorkingDirectory (Split-Path $wbExe); Write-Host '[started] WorkBuddy port 9440'
} else { Write-Host '[skip] WorkBuddy already running' }
Start-WithArgs (Join-Path $env:LOCALAPPDATA 'Programs\Chatbox\Chatbox.exe') @('--remote-debugging-port=9450')
Start-WithArgs (Join-Path $env:LOCALAPPDATA 'Doubao\Application\Doubao.exe') @('--remote-debugging-port=9451')
Start-WithArgs (Join-Path $env:LOCALAPPDATA 'Programs\AutoClaw2\AutoClaw2.exe') @('--remote-debugging-port=9452')
Start-WithArgs (Join-Path $env:LOCALAPPDATA 'Programs\Trae CN\Trae CN.exe') @('--remote-debugging-port=9453')
Start-WithArgs 'C:\Program Files\@raccoonoffice-desktop\商汤小浣熊.exe' @('--remote-debugging-port=9454')
Write-Host 'Done. 如某客户端已运行但无调试端口，请完全退出后重跑本脚本。'