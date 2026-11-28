<#
.SYNOPSIS
    Descarga las herramientas de QA de la entrega final en .tools\qa (ignorado por Git). No usa Docker.

.DESCRIPTION
    - gitleaks: secretos en el historial de Git.
    - k6: prueba de carga (p95 < 500 ms).
    - OWASP ZAP (versión multiplataforma, sin instalador): escaneo de seguridad. Necesita Java 17+.
    - Lighthouse (npm): accesibilidad y rendimiento. Usa el Chrome instalado.
    Las versiones están fijas y cada descarga se verifica contra el SHA-256 publicado en GitHub.
    Se puede repetir: lo que ya está descargado y verificado no se vuelve a bajar.
    También lo corre config\setup-wildfly.ps1 con -HerramientasQA.

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File scripts\instalar-herramientas-qa.ps1
#>
$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"   # sin barra de progreso, Invoke-WebRequest es mucho más rápido
$repo = Split-Path -Parent $PSScriptRoot
$destino = Join-Path $repo ".tools\qa"
New-Item -ItemType Directory -Force $destino | Out-Null

function Paso($texto) { Write-Host ""; Write-Host "==> $texto" -ForegroundColor Cyan }
function Ok($texto) { Write-Host "    OK: $texto" -ForegroundColor Green }
function Falla($texto) { Write-Host ""; Write-Host "ERROR: $texto" -ForegroundColor Red; exit 1 }

# Descarga un .zip, verifica su SHA-256 y lo descomprime en .tools\qa\<carpeta>. Devuelve la carpeta.
function Instalar([string]$nombre, [string]$url, [string]$sha256, [string]$carpeta, [string]$ejecutable) {
    Paso $nombre
    $dir = Join-Path $destino $carpeta
    $listo = Join-Path $dir ".verificado-$sha256"
    if ((Test-Path $listo) -and (Test-Path (Join-Path $dir $ejecutable))) { Ok "ya estaba ($dir)"; return }
    $zip = Join-Path $destino (Split-Path $url -Leaf)
    if (-not ((Test-Path $zip) -and (Get-FileHash $zip -Algorithm SHA256).Hash.ToLower() -eq $sha256)) {
        Write-Host "    Descargando $url"
        Invoke-WebRequest $url -OutFile $zip -UseBasicParsing
    }
    if ((Get-FileHash $zip -Algorithm SHA256).Hash.ToLower() -ne $sha256) {
        Remove-Item $zip -Force
        Falla "$nombre no coincide con el SHA-256 publicado. Reintentar más tarde."
    }
    if (Test-Path $dir) { Remove-Item $dir -Recurse -Force }
    Expand-Archive $zip -DestinationPath $dir
    Remove-Item $zip -Force
    if (-not (Test-Path (Join-Path $dir $ejecutable))) { Falla "No se encontró $ejecutable dentro de $nombre" }
    New-Item -ItemType File $listo | Out-Null
    Ok "descargado y verificado (SHA-256): $(Join-Path $dir $ejecutable)"
}

Instalar "gitleaks 8.30.1" `
    "https://github.com/gitleaks/gitleaks/releases/download/v8.30.1/gitleaks_8.30.1_windows_x64.zip" `
    "d29144deff3a68aa93ced33dddf84b7fdc26070add4aa0f4513094c8332afc4e" "gitleaks" "gitleaks.exe"

Instalar "k6 2.4.0" `
    "https://github.com/grafana/k6/releases/download/v2.4.0/k6-v2.4.0-windows-amd64.zip" `
    "aaa90b3afc336faf90172c7addf45c4f41305f6f188e3d564f79466e80ac68e3" "k6" "k6-v2.4.0-windows-amd64\k6.exe"

Instalar "OWASP ZAP 2.17.0 (unos 290 MB)" `
    "https://github.com/zaproxy/zaproxy/releases/download/v2.17.0/ZAP_2.17.0_Crossplatform.zip" `
    "94c8f767b1c2e94f0db66b3ae56514d5e3f5a728ee1b6c798e0c8fe2d61fbff0" "zap" "ZAP_2.17.0\zap.bat"
$java = if ($env:JAVA_HOME) { Join-Path $env:JAVA_HOME "bin\java.exe" } else { "java" }
$ErrorActionPreference = "Continue"   # java -version escribe en stderr; en PowerShell 5.1 eso cortaría el script
$versionJava = (& $java -version 2>&1 | Select-Object -First 1).ToString()
$ErrorActionPreference = "Stop"
if ($versionJava -notmatch 'version "(\d+)' -or [int]$Matches[1] -lt 17) { Falla "ZAP necesita Java 17 o superior (encontrado: $versionJava)" }

Paso "Lighthouse 13.6.0"
$lh = Join-Path $destino "lighthouse"
$lhCli = Join-Path $lh "node_modules\.bin\lighthouse.cmd"
if (-not (Get-Command npm -ErrorAction SilentlyContinue)) { Falla "Lighthouse necesita Node.js (npm) instalado" }
if (Test-Path $lhCli) { Ok "ya estaba ($lhCli)" }
else {
    # npm verifica la integridad de cada paquete contra el registro.
    & npm install --prefix $lh --no-audit --no-fund --loglevel=error lighthouse@13.6.0
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path $lhCli)) { Falla "No se pudo instalar Lighthouse" }
    Ok "instalado: $lhCli"
}

Write-Host ""
Write-Host "Herramientas de QA listas en $destino" -ForegroundColor Green
