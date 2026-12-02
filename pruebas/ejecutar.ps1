# Ejecuta las pruebas de 0613 contra el servidor (npm run dev) y guarda las respuestas en pruebas/resultados.
# Uso:  powershell -ExecutionPolicy Bypass -File pruebas\ejecutar.ps1 [-Url http://localhost:3000] [-Solo "1,2,3"]
param(
  [string]$Url = "http://localhost:3000",
  [string]$Solo = "1,2,3"
)

$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$tests = $Solo -split "," | ForEach-Object { $_.Trim() }
$dir = Split-Path -Parent $MyInvocation.MyCommand.Path
$out = Join-Path $dir "resultados"
New-Item -ItemType Directory -Force $out | Out-Null

function Send-Debate([string]$bodyFile, [string]$name) {
  Write-Host "`n=== $name  ($bodyFile)" -ForegroundColor Cyan
  $target = Join-Path $out "$name.json"
  $code = & curl.exe -s -o $target -w "%{http_code}" -H "Content-Type: application/json" `
    --data-binary "@$(Join-Path $dir $bodyFile)" "$Url/api/debate"
  Write-Host "HTTP $code  ->  $target"
  Get-Content $target -Raw -Encoding UTF8
}

Write-Host "Estado de las integraciones:" -ForegroundColor Cyan
& curl.exe -s "$Url/api/health"; Write-Host ""

if ($tests -contains "1") { Send-Debate "1-debate.json" "1-debate-completo" }
if ($tests -contains "2") { Send-Debate "2-perfil-cambiado.json" "2-perfil-cambiado" }
if ($tests -contains "3") {
  Send-Debate "3a-pregunta-vacia.json" "3a-pregunta-vacia"
  Send-Debate "3b-perfil-desconocido.json" "3b-perfil-desconocido"
}

Write-Host "`nÚltimas líneas del registro del servidor (logs/servidor.log):" -ForegroundColor Cyan
Get-Content (Join-Path $dir "..\logs\servidor.log") -Tail 30 -Encoding UTF8
