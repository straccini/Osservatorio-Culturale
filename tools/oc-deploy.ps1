<#
 oc-deploy.ps1 - PUBBLICA su Apps Script. Da usare SOLO quando Silvano lo chiede.
 Uso:  .\tools\oc-deploy.ps1                      verifica (nessuna modifica)
       .\tools\oc-deploy.ps1 -Conferma DEPLOY     verifica + clasp push + tag
       .\tools\oc-deploy.ps1 -RegistraBaseline [-Rif origin/gas-sync-2026-12-20]
                                                 una tantum: segna lo stato live attuale come punto di partenza.
                                                 -Rif = commit/branch che DEVE coincidere col live (default origin/master).
                                                 Se master e' gia' avanti rispetto al live, usare il branch del clasp pull.
 Regole: si parte solo da master pulito e uguale a GitHub; si ferma se Apps Script e' stato modificato fuori dall'archivio.
#>
param([string]$Conferma = '', [switch]$RegistraBaseline, [string]$Rif = 'origin/master')
$ErrorActionPreference = 'Stop'
$root = (git rev-parse --show-toplevel | Select-Object -First 1).Trim()
Set-Location $root
. "$PSScriptRoot\oc-lib.ps1"
$oggi = Get-Date -Format 'yyyy-MM-dd'

$br = (git rev-parse --abbrev-ref HEAD | Select-Object -First 1).Trim()
if ($br -ne 'master') { Write-Host "STOP: il deploy parte solo da master (ora sei su $br). git checkout master" -ForegroundColor Red; exit 1 }
if (git status --porcelain) { Write-Host "STOP: modifiche non salvate in cartella." -ForegroundColor Red; exit 1 }
git fetch origin --tags --prune | Out-Null
git merge --ff-only origin/master | Out-Null
if ((git rev-parse HEAD) -ne (git rev-parse origin/master)) { Write-Host "STOP: master locale diverso da GitHub." -ForegroundColor Red; exit 1 }

$tmp = Join-Path $env:TEMP ("oc-live-" + $oggi)
if (Test-Path $tmp) { Remove-Item $tmp -Recurse -Force }
New-Item -ItemType Directory $tmp | Out-Null
$scriptId = (Get-Content .clasp.json -Raw | ConvertFrom-Json).scriptId
Push-Location $tmp; clasp clone $scriptId | Out-Null; Pop-Location

if ($RegistraBaseline) {
  $d = Confronta-LiveConRiferimento -LiveDir $tmp -Ref $Rif
  if ($d.Count -gt 0) { Write-Host "STOP: live diverso da $Rif, baseline non registrabile:" -ForegroundColor Red; $d | ForEach-Object { "  $_" }; exit 2 }
  $t = "deploy-baseline-$oggi"; git tag $t $Rif; git push origin $t
  Write-Host "Baseline registrata: $t (live == $Rif)." -ForegroundColor Green; exit 0
}

$ultimo = (git tag --list 'deploy-*' --sort=-creatordate | Select-Object -First 1)
if (-not $ultimo) { Write-Host "STOP: nessun punto di partenza. Prima: oc-deploy.ps1 -RegistraBaseline" -ForegroundColor Red; exit 1 }
$d = Confronta-LiveConRiferimento -LiveDir $tmp -Ref $ultimo
if ($d.Count -gt 0) {
  Write-Host "STOP: Apps Script e' stato modificato dopo l'ultimo deploy ($ultimo). Non sovrascrivo:" -ForegroundColor Red
  $d | ForEach-Object { "  $_" }; exit 2
}
Write-Host "Live coincide con l'ultimo deploy ($ultimo). Cambiamenti che andranno online:" -ForegroundColor Green
git diff --stat $ultimo HEAD -- '*.js' '*.html' appsscript.json
if ($Conferma -ne 'DEPLOY') { Write-Host "`nVerifica finita, NIENTE pubblicato. Per pubblicare: -Conferma DEPLOY"; exit 0 }

clasp status
clasp push
$t = "deploy-$oggi"; if (git tag --list $t) { $t = "deploy-$oggi-" + (Get-Date -Format 'HHmm') }
git tag $t; git push origin $t
Write-Host "`nCodice caricato su Apps Script. ORA, a mano nell'editor:" -ForegroundColor Yellow
Write-Host " Distribuisci > Gestisci distribuzioni > matita > Nuova versione > Distribuisci (URL invariato, mai 'Nuova distribuzione')."
Write-Host " Poi prova in finestra di navigazione in incognito. Tag registrato: $t"
