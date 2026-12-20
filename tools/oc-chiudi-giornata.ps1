<#
 oc-chiudi-giornata.ps1 - FINE GIORNATA: lascia la traccia del lavoro e la mette in archivio (GitHub).
 Uso:  .\tools\oc-chiudi-giornata.ps1 -Nota "cosa ho fatto / cosa resta"
 Crea/aggiorna docs\diario\AAAA-MM-GG.md, fa il commit e pubblica il branch lavoro/AAAA-MM-GG.
 NON fa merge su master e NON tocca Apps Script (il deploy si fa solo su richiesta: oc-deploy.ps1).
#>
param([string]$Nota = '')
$ErrorActionPreference = 'Stop'
$root = (git rev-parse --show-toplevel | Select-Object -First 1).Trim()
Set-Location $root
$br = (git rev-parse --abbrev-ref HEAD | Select-Object -First 1).Trim()
if ($br -eq 'master' -or $br -eq 'main') {
  Write-Host "STOP: sei su $br. Non si lavora su master: esegui prima tools\oc-inizio.ps1." -ForegroundColor Red; exit 1
}
$oggi = Get-Date -Format 'yyyy-MM-dd'; $ora = Get-Date -Format 'HH:mm'
New-Item -ItemType Directory -Force docs/diario | Out-Null
git add -A
$stat = (git diff --cached --stat | Out-String).Trim()
$commit = (git log origin/master..HEAD --format='- %h %s' | Out-String).Trim()
$ver = (Select-String -Path Constants.js -Pattern "^var OC_VERSION =" | Select-Object -First 1).Line.Trim()
$file = "docs/diario/$oggi.md"
$blocco = @"

## Chiusura $ora - branch ``$br``
**Versione codice:** ``$ver``

**Nota:** $(if ($Nota) { $Nota } else { '(nessuna)' })

**Commit del branch non ancora in master:**
$(if ($commit) { $commit } else { '(nessuno)' })

**Modifiche di questa chiusura:**
``````
$(if ($stat) { $stat } else { '(nessuna)' })
``````
"@
if (-not (Test-Path $file)) { Set-Content -Path $file -Value "# Diario di lavoro - $oggi" -Encoding UTF8 }
Add-Content -Path $file -Value $blocco -Encoding UTF8
git add -A
git commit -m "diario $oggi $ora" | Out-Null
git push -u origin $br
Write-Host "Traccia pubblicata su GitHub (branch $br). Nessun deploy eseguito." -ForegroundColor Green
Write-Host "Per portare il lavoro in master: apri la Pull Request. Per pubblicare su Apps Script: chiedilo a Claude."
