<#
.SYNOPSIS
    Prueba de carga con k6 (meta: p95 < 500 ms) contra la app desplegada, con N cuentas QA nuevas.
.DESCRIPTION
    Crea una cuenta QA por usuario virtual, espaciando los logins para no chocar con el límite de 20 por minuto
    por IP, corre scripts\carga\k6-carga.js y deja el resumen en -Salida. Las cookies de sesión se borran al
    terminar. Las cuentas se borran con config\mysql-limpiar-cuentas-qa.sql.
.EXAMPLE
    powershell -ExecutionPolicy Bypass -File scripts\prueba-carga.ps1 -Usuarios 20
#>
param(
    [string]$Base = "http://127.0.0.1:8080/inversorar",
    [int]$Usuarios = 20,
    [string]$Salida = (Join-Path (Split-Path -Parent $PSScriptRoot) "target\carga")
)
$ErrorActionPreference = "Stop"
$repo = Split-Path -Parent $PSScriptRoot
$k6 = Join-Path $repo ".tools\qa\k6\k6-v2.4.0-windows-amd64\k6.exe"
if (-not (Test-Path $k6)) { Write-Host "Falta k6: correr scripts\instalar-herramientas-qa.ps1" -ForegroundColor Red; exit 1 }
New-Item -ItemType Directory -Force $Salida | Out-Null

Write-Host "Creando $Usuarios sesiones QA (unos $([math]::Ceiling($Usuarios * 3.2)) s)..."
$ErrorActionPreference = "Continue"   # node escribe en stderr; en PowerShell 5.1 eso cortaría el script
$sesiones = @()
for ($i = 1; $i -le $Usuarios; $i++) {
    $cookie = & node (Join-Path $PSScriptRoot "sesion-qa.mjs") $Base "carga$i" 2>$null
    if ($LASTEXITCODE -ne 0 -or -not $cookie) { Write-Host "No se pudo crear la sesión QA $i" -ForegroundColor Red; exit 1 }
    $sesiones += $cookie
    if ($i -lt $Usuarios) { Start-Sleep -Milliseconds 3200 }
}
$archivo = Join-Path $Salida "sesiones.json"
ConvertTo-Json @($sesiones) | Set-Content $archivo -Encoding ASCII
try {
    & $k6 run --quiet --summary-export (Join-Path $Salida "resumen-k6.json") -e "BASE=$Base" -e "SESIONES=$archivo" `
        (Join-Path $PSScriptRoot "carga\k6-carga.js") 2>&1 | ForEach-Object { "$_" } | Out-Host
    $codigo = $LASTEXITCODE
} finally { Remove-Item $archivo -Force -ErrorAction SilentlyContinue }
Write-Host ""
Write-Host "k6 terminó con código $codigo (99 = algún umbral no se cumplió). Resumen: $(Join-Path $Salida 'resumen-k6.json')" -ForegroundColor $(if ($codigo) { "Red" } else { "Green" })
exit $codigo
