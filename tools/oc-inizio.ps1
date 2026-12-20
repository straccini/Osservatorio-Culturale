<#
 oc-inizio.ps1 - INIZIO GIORNATA (archivio unico: GitHub, branch master)
 Uso:   .\tools\oc-inizio.ps1                 controllo + branch del giorno da master
        .\tools\oc-inizio.ps1 -ConfrontaLive  in piu': scarica Apps Script (clasp) e lo confronta con master
 Non modifica Apps Script. Si ferma se trova modifiche non salvate o altre copie del codice.
#>
param([switch]$ConfrontaLive)
$ErrorActionPreference = 'Stop'
$root = (git rev-parse --show-toplevel | Select-Object -First 1).Trim()
Set-Location $root
git config core.hooksPath .githooks | Out-Null   # attiva il blocco dei push diretti su master

if (git status --porcelain) {
  Write-Host "STOP: ci sono modifiche non salvate. Esegui prima tools\oc-chiudi-giornata.ps1 (o annullale)." -ForegroundColor Red
  git status --short; exit 1
}
git fetch origin --prune | Out-Null
$oggi = Get-Date -Format 'yyyy-MM-dd'
$br = "lavoro/$oggi"
if (git branch --list $br) {
  git checkout $br | Out-Null
  git merge --no-edit origin/master | Out-Null
} else {
  git checkout -b $br origin/master | Out-Null
}
$dietro = (git rev-list --count "HEAD..origin/master" | Select-Object -First 1)
$avanti = (git rev-list --count "origin/master..HEAD" | Select-Object -First 1)
Write-Host "Branch di lavoro: $br  (avanti di $avanti, indietro di $dietro rispetto a master)" -ForegroundColor Green
$ver = Select-String -Path Constants.js -Pattern "^var OC_VERSION =" | Select-Object -First 1
Write-Host "Versione in archivio: $($ver.Line.Trim())"

if ($ConfrontaLive) {
  . "$PSScriptRoot\oc-lib.ps1"
  $tmp = Join-Path $env:TEMP ("oc-live-" + $oggi)
  if (Test-Path $tmp) { Remove-Item $tmp -Recurse -Force }
  New-Item -ItemType Directory $tmp | Out-Null
  $scriptId = (Get-Content .clasp.json -Raw | ConvertFrom-Json).scriptId
  Push-Location $tmp; clasp clone $scriptId | Out-Null; Pop-Location
  $diff = Confronta-LiveConRiferimento -LiveDir $tmp -Ref 'origin/master'
  if ($diff.Count -eq 0) { Write-Host "OK: Apps Script live coincide con master." -ForegroundColor Green }
  else {
    Write-Host "ATTENZIONE: Apps Script live DIFFERISCE da master ($($diff.Count) file). Qualcuno ha modificato altrove:" -ForegroundColor Red
    $diff | ForEach-Object { Write-Host "  $_" }
    Write-Host "Non lavorare finche non decidi cosa fare (chiedi a Claude di analizzare le differenze)."
    exit 2
  }
}
Write-Host "Pronto. Lavora su questo branch. A fine giornata: tools\oc-chiudi-giornata.ps1"
