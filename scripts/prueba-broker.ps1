<#
.SYNOPSIS
    Prueba en vivo de que una orden no se pierde si se apaga el broker (WildFly + Artemis embebido).
.DESCRIPTION
    Requiere WildFly corriendo con la app y el simulador del mercado legado (legado\iniciar-mercado.ps1).
    1. Pone el mercado en modo error: la orden falla y queda en la cola esperando el reintento.
    2. Hace una compra chica con una cuenta QA nueva (scripts\prueba-broker.mjs).
    3. Apaga WildFly con el mensaje todavía en la cola.
    4. Pone el mercado en modo normal y vuelve a levantar WildFly en una ventana nueva.
    5. Comprueba que la orden se entregó de nuevo y quedó COMPLETADA.
    La cuenta QA se borra con config\mysql-limpiar-cuentas-qa.sql.
.EXAMPLE
    powershell -ExecutionPolicy Bypass -File scripts\prueba-broker.ps1 -WildflyHome C:\wildfly-41.0.1.Final
#>
param(
    [string]$WildflyHome = $env:WILDFLY_HOME,
    [string]$Base = "http://127.0.0.1:8080/inversorar",
    [string]$Mercado = "http://localhost:8090"
)
$ErrorActionPreference = "Continue"   # node y jboss-cli escriben en stderr
if (-not (Test-Path (Join-Path "$WildflyHome" "bin\standalone.bat"))) { Write-Host "Indicar -WildflyHome (carpeta de WildFly)" -ForegroundColor Red; exit 1 }
$env:NOPAUSE = "true"
$estado = Join-Path $env:TEMP "inversorar-prueba-broker.json"
$log = Join-Path $WildflyHome "standalone\log\server.log"
function Esperar-App { $t0 = Get-Date; do { Start-Sleep 3; try { $c = (Invoke-WebRequest "$Base/login" -UseBasicParsing -TimeoutSec 5).StatusCode } catch { $c = 0 } } until ($c -eq 200 -or ((Get-Date) - $t0).TotalSeconds -gt 180); return $c -eq 200 }

Invoke-WebRequest "$Mercado/modo/error" -UseBasicParsing | Out-Null
$orden = node (Join-Path $PSScriptRoot "prueba-broker.mjs") crear $Base $estado 2>&1
Write-Host "1. $orden (mercado en modo error)"
Start-Sleep -Milliseconds 1500
& (Join-Path $WildflyHome "bin\jboss-cli.bat") --connect --command=:shutdown *> $null
Start-Sleep 4
Write-Host "2. WildFly apagado con la orden en la cola"
Invoke-WebRequest "$Mercado/modo/normal" -UseBasicParsing | Out-Null
Start-Process (Join-Path $WildflyHome "bin\standalone.bat") -ArgumentList "-c", "standalone-full.xml" -WorkingDirectory (Join-Path $WildflyHome "bin")
if (-not (Esperar-App)) { Write-Host "WildFly no volvió a levantar" -ForegroundColor Red; exit 1 }
Write-Host "3. WildFly levantado de nuevo (mercado en modo normal)"
Start-Sleep 8
$final = node (Join-Path $PSScriptRoot "prueba-broker.mjs") estado $Base $estado 2>&1
$id = (Get-Content $estado | ConvertFrom-Json).orden
Select-String -Path $log -Pattern "Orden #$id\b" | ForEach-Object { "   " + $_.Line.Substring(0, [Math]::Min(180, $_.Line.Length)) }
Remove-Item $estado -Force
if ("$final" -match "COMPLETADA") { Write-Host "4. $final : el mensaje sobrevivió al apagado del broker" -ForegroundColor Green; exit 0 }
Write-Host "4. $final" -ForegroundColor Red; exit 1
