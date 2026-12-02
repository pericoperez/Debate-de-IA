# Levanta todo lo necesario para que la web de Vercel llegue al Ollama de este PC:
#   1) Ollama   2) proxy con token (tunel/ollama-proxy.mjs)   3) túnel de Cloudflare
# y, como la URL del túnel gratuito cambia cada vez, la guarda en Vercel (OLLAMA_URL) y vuelve a desplegar.
#
# Uso (desde la carpeta del proyecto):
#   powershell -ExecutionPolicy Bypass -File tunel\iniciar.ps1
#   powershell -ExecutionPolicy Bypass -File tunel\iniciar.ps1 -SinDesplegar   # solo levanta el túnel
#
# Deja abiertas las ventanas que se crean (proxy y túnel). Si se cierran, la web mostrará
# "Error en Ollama" hasta que vuelvas a ejecutar este script.
param([switch]$SinDesplegar)

$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
Set-Location $root
New-Item -ItemType Directory -Force "logs" | Out-Null

function Test-Url([string]$url, [hashtable]$headers = @{}) {
  try { Invoke-WebRequest -UseBasicParsing $url -Headers $headers -TimeoutSec 3 | Out-Null; return $true } catch { return $false }
}

# 1) Ollama
$ollama = "$env:LOCALAPPDATA\Programs\Ollama\ollama.exe"
if (-not (Test-Url "http://127.0.0.1:11434/api/version")) {
  Write-Host "Arrancando Ollama..." -ForegroundColor Cyan
  Start-Process $ollama -ArgumentList "serve" -WindowStyle Minimized
  for ($i = 0; $i -lt 30 -and -not (Test-Url "http://127.0.0.1:11434/api/version"); $i++) { Start-Sleep 1 }
}
if (-not (Test-Url "http://127.0.0.1:11434/api/version")) { throw "Ollama no arranca." }
Write-Host "OK  Ollama en marcha" -ForegroundColor Green

# 2) Proxy con token
$token = (Get-Content ".env.local" -Encoding UTF8 | Where-Object { $_ -like "OLLAMA_PROXY_TOKEN=*" }) -replace "^OLLAMA_PROXY_TOKEN=", ""
if (-not $token) { throw "Falta OLLAMA_PROXY_TOKEN en .env.local" }
$auth = @{ Authorization = "Bearer $token" }
if (-not (Test-Url "http://127.0.0.1:11500/api/version" $auth)) {
  Write-Host "Arrancando el proxy con token..." -ForegroundColor Cyan
  Start-Process "node" -ArgumentList "tunel/ollama-proxy.mjs" -WorkingDirectory $root -WindowStyle Minimized
  for ($i = 0; $i -lt 20 -and -not (Test-Url "http://127.0.0.1:11500/api/version" $auth); $i++) { Start-Sleep 1 }
}
if (-not (Test-Url "http://127.0.0.1:11500/api/version" $auth)) { throw "El proxy no arranca." }
Write-Host "OK  Proxy en http://127.0.0.1:11500" -ForegroundColor Green

# 3) Túnel de Cloudflare (se cierra el anterior para no dejar dos abiertos)
Get-Process cloudflared -ErrorAction SilentlyContinue | Stop-Process -Force
$log = Join-Path $root "logs\cloudflared.log"
Remove-Item $log -ErrorAction SilentlyContinue
$cf = (Get-Command cloudflared -ErrorAction SilentlyContinue).Source
if (-not $cf) { $cf = "C:\Program Files (x86)\cloudflared\cloudflared.exe" }
Write-Host "Abriendo el túnel..." -ForegroundColor Cyan
Start-Process $cf -ArgumentList "tunnel --no-autoupdate --url http://127.0.0.1:11500 --logfile `"$log`"" -WindowStyle Minimized
$url = $null
for ($i = 0; $i -lt 60 -and -not $url; $i++) {
  Start-Sleep 1
  if (Test-Path $log) { $url = (Select-String -Path $log -Pattern "https://[a-z0-9-]+\.trycloudflare\.com" | Select-Object -First 1).Matches.Value }
}
if (-not $url) { throw "No se obtuvo la URL del túnel. Mira logs\cloudflared.log" }
for ($i = 0; $i -lt 30 -and -not (Test-Url "$url/api/version" $auth); $i++) { Start-Sleep 2 }
if (-not (Test-Url "$url/api/version" $auth)) { throw "El túnel no responde todavía: $url" }
Write-Host "OK  Túnel activo (URL guardada en logs\cloudflared.log)" -ForegroundColor Green

if ($SinDesplegar) { Write-Host "`nTúnel listo. No se ha cambiado Vercel."; exit 0 }

# 4) Guardar la nueva URL en Vercel y redesplegar
Write-Host "Actualizando OLLAMA_URL en Vercel y desplegando (1-2 min)..." -ForegroundColor Cyan
# El valor se pasa por stdin desde Node: una tubería de Windows PowerShell añadiría caracteres invisibles.
node -e "require('child_process').execSync('npx --yes vercel@latest env add OLLAMA_URL production --sensitive --force', { input: process.argv[1], stdio: ['pipe', 'ignore', 'inherit'] })" $url
if ($LASTEXITCODE -ne 0) { throw "No se pudo guardar OLLAMA_URL en Vercel." }
npx --yes vercel@latest deploy --prod --yes | Out-Null
if ($LASTEXITCODE -ne 0) { throw "El despliegue en Vercel ha fallado. Revisa: npx vercel inspect <url> --logs" }
# Tras desplegar, Vercel tarda unos segundos en servir la versión nueva: se reintenta hasta 1 minuto.
$health = $null
for ($i = 0; $i -lt 12; $i++) {
  try { $health = Invoke-RestMethod "https://debate-de-ia.vercel.app/api/health" -TimeoutSec 30 } catch { $health = $null }
  if ($health.ollama.reachable -and $health.ollama.modelInstalled) { break }
  Start-Sleep 5
}
if ($health.ollama.reachable -and $health.ollama.modelInstalled) {
  Write-Host "`nLISTO: https://debate-de-ia.vercel.app ya llega a DeepSeek a través del túnel." -ForegroundColor Green
} else {
  Write-Host "`nVercel desplegado, pero /api/health no ve Ollama todavía:" -ForegroundColor Yellow
  $health.ollama | Format-List
}
