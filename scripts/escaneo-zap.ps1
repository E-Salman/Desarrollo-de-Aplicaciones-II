<#
.SYNOPSIS
    Escaneo pasivo de OWASP ZAP contra la app desplegada, con la sesión de una cuenta QA nueva.
.DESCRIPTION
    Requiere las herramientas de scripts\instalar-herramientas-qa.ps1 y Node 18+.
    Deja zap-inversorar.html y .json en -Salida y resume las alertas por riesgo. Termina con error si hay alguna High.
.EXAMPLE
    powershell -ExecutionPolicy Bypass -File scripts\escaneo-zap.ps1 -Salida $HOME\Downloads\evidencia-zap
#>
param(
    [string]$Base = "http://127.0.0.1:8080/inversorar",
    [string]$Salida = (Join-Path (Split-Path -Parent $PSScriptRoot) "target\zap")
)
$ErrorActionPreference = "Stop"
$repo = Split-Path -Parent $PSScriptRoot
$zap = Join-Path $repo ".tools\qa\zap\ZAP_2.17.0\zap.bat"
if (-not (Test-Path $zap)) { Write-Host "Falta ZAP: correr scripts\instalar-herramientas-qa.ps1" -ForegroundColor Red; exit 1 }
New-Item -ItemType Directory -Force $Salida | Out-Null

# ZAP necesita Java 17+: se usa el de JAVA_HOME, porque el "java" del PATH puede ser más viejo.
$java = if ($env:JAVA_HOME) { Join-Path $env:JAVA_HOME "bin\java.exe" } else { "java" }

$ErrorActionPreference = "Continue"   # node y java escriben en stderr; en PowerShell 5.1 eso cortaría el script
$cookie = & node (Join-Path $PSScriptRoot "sesion-qa.mjs") $Base zap 2>$null
if ($LASTEXITCODE -ne 0 -or -not $cookie) { Write-Host "No se pudo crear la sesión QA" -ForegroundColor Red; exit 1 }
$env:ZAP_BASE = $Base; $env:ZAP_COOKIE = $cookie; $env:ZAP_SALIDA = (Resolve-Path $Salida).Path

# Directorio propio para no mezclar con una instalación de ZAP del usuario.
$dirZap = Join-Path $repo ".tools\qa\zap\home"
Push-Location (Split-Path $zap)
try { & $java -Xmx1g -jar "zap-2.17.0.jar" -cmd -port 18095 -dir $dirZap -autorun (Join-Path $PSScriptRoot "zap-plan.yaml") 2>&1 | ForEach-Object { "$_" } | Out-Host }
finally { Pop-Location; Remove-Item Env:ZAP_COOKIE }
$ErrorActionPreference = "Stop"

$json = Join-Path $Salida "zap-inversorar.json"
if (-not (Test-Path $json)) { Write-Host "ZAP no generó el reporte" -ForegroundColor Red; exit 1 }
$alertas = (Get-Content $json -Raw | ConvertFrom-Json).site | ForEach-Object { $_.alerts }
$alertas | Sort-Object { -[int]$_.riskcode } | ForEach-Object { "{0,-14} {1} ({2} URLs)" -f ($_.riskdesc -split ' ')[0], $_.name, $_.count }
$high = @($alertas | Where-Object { $_.riskcode -eq "3" }).Count
Write-Host ""
Write-Host "Alertas High: $high. Reporte: $(Join-Path $Salida 'zap-inversorar.html')" -ForegroundColor $(if ($high) { "Red" } else { "Green" })
exit $(if ($high) { 1 } else { 0 })
