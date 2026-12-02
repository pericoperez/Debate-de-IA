# Ejecuta las pruebas contra el servidor (npm run dev). 1-3 (0613) se guardan en pruebas/resultados;
# 4 (ampliación: misma pregunta cambiando solo la personalidad de Mistral) en pruebas/resultados-ampliacion.
# Uso:  powershell -ExecutionPolicy Bypass -File pruebas\ejecutar.ps1 [-Url http://localhost:3000] [-Solo "1,2,3,4"]
param(
  [string]$Url = "http://localhost:3000",
  [string]$Solo = "1,2,3,4"
)

$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$tests = $Solo -split "," | ForEach-Object { $_.Trim() }
$dir = Split-Path -Parent $MyInvocation.MyCommand.Path
$out = Join-Path $dir "resultados"
$outAmpliacion = Join-Path $dir "resultados-ampliacion"
New-Item -ItemType Directory -Force $out, $outAmpliacion | Out-Null

function Send-Debate([string]$bodyFile, [string]$name, [string]$folder = $out) {
  Write-Host "`n=== $name  ($bodyFile)" -ForegroundColor Cyan
  $target = Join-Path $folder "$name.json"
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
if ($tests -contains "4") {
  Send-Debate "4a-ampliacion-esceptica.json" "4a-mistral-esceptica" $outAmpliacion
  Send-Debate "4b-ampliacion-empatica.json" "4b-mistral-empatica" $outAmpliacion
}

Write-Host "`nÚltimas líneas del registro del servidor (logs/servidor.log):" -ForegroundColor Cyan
Get-Content (Join-Path $dir "..\logs\servidor.log") -Tail 30 -Encoding UTF8
