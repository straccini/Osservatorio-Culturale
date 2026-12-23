# oc-riordina.ps1 - riordino locale di Osservatorio Culturale (una sola cartella di produzione).
# Senza -Esegui mostra solo il PIANO, non modifica nulla.
# Con -Esegui: per ogni copia vecchia fa prima il backup (bundle git + patch; tar.gz con -ConTar),
# poi la sposta (o la copia, se sta dentro un altro progetto) nell'ARCHIVIO. Non cancella niente.
# Con -SpecchioLive: scarica in sola lettura il codice online di Apps Script (serve clasp login).
param([switch]$Esegui, [switch]$SpecchioLive, [switch]$ConTar)
$ErrorActionPreference = 'Stop'

$base   = 'C:\Users\sstra\Desktop\01_DUEMILAMUSEI_PROGETTI'
$radice = Join-Path $base 'OSSERVATORIO_CULTURALE'
$prod   = Join-Path $radice 'PRODUZIONE\Osservatorio-Culturale'
$data   = Get-Date -Format 'yyyy-MM-dd'
$arch   = Join-Path $radice "ARCHIVIO\$data"
$bk     = Join-Path $radice "BACKUP\$data"
$repo   = 'https://github.com/straccini/Osservatorio-Culturale'
$scriptId = '1VXXzcHRB6kv34Dvqfp5p0x1zMzRtDhSDzmf-jsMtiD2hK2U0gG6uaTPx'

function Fai($descr, [scriptblock]$blocco) {
  if ($Esegui) { & $blocco; Write-Host "[FATTO]  $descr" } else { Write-Host "[PIANO]  $descr" }
}

# Copie vecchie note. Modo 'copia' = resta anche dov'e (sta dentro un altro progetto).
$mm   = "$base\musemu matrix"
$docs = 'C:\Users\sstra\Documents\Claude\Projects\Osservatorio Culturale'
$arc  = 'C:\Users\sstra\Desktop\OSSERVATORIO\ARCHIVIO_Osservatorio_copie-vecchie'
$vecchie = @(
  # Copie "vive" dentro altri progetti: si COPIANO nell'archivio, l'originale resta dov'e.
  @{ P = "$mm\oc-codebase";                         Modo = 'copia'  },
  @{ P = "$mm\oc-codebase-lavoro-2026-08-04";       Modo = 'copia'  },
  @{ P = "$mm\Osservatorio Culturale - codice";     Modo = 'copia'  },
  @{ P = "$docs\gas_project";                       Modo = 'copia'  },
  @{ P = "$docs\gas_project-audit-notturno";        Modo = 'copia'  },
  @{ P = "$docs\gas_project-audit-urgente";         Modo = 'copia'  },
  @{ P = "$docs\gas_project-partner-t1";            Modo = 'copia'  },
  # Backup e archivi gia etichettati come vecchi: si SPOSTANO nell'archivio.
  @{ P = "$mm\oc-codebase-backup-2026-04-29";       Modo = 'sposta' },
  @{ P = "$mm\oc-codebase-backup-2026-06-06-1458";  Modo = 'sposta' },
  @{ P = "$mm\oc-codebase-backup-2026-07-18";       Modo = 'sposta' },
  @{ P = "$mm\oc-codebase-backup-2026-08-01";       Modo = 'sposta' },
  @{ P = "$mm\oc-codebase-backup-2026-08-02-sera";  Modo = 'sposta' },
  @{ P = "$mm\oc-codebase-backup-20260610-1248";    Modo = 'sposta' },
  @{ P = "$mm\oc-codebase-backup-20260718-1730";    Modo = 'sposta' },
  @{ P = 'C:\Users\sstra\Desktop\OC-produzione_ARCHIVIO_2026-10-02'; Modo = 'sposta' },
  @{ P = "$arc\gas_project_backup_948_20260811_102201"; Modo = 'sposta' },
  @{ P = "$arc\gas_project_COPIA-VECCHIA_2026-11-05";   Modo = 'sposta' }
)

foreach ($v in $vecchie) {
  if (-not (Test-Path -LiteralPath $v.P)) { Write-Host "[SALTATA] non esiste: $($v.P)"; continue }
  $nome  = Split-Path $v.P -Leaf
  $padre = Split-Path $v.P -Parent
  $tar   = Join-Path $bk "$nome.tar.gz"

  Fai "backup di '$nome' in $bk (bundle git con tutti i commit + patch delle modifiche; tar.gz solo con -ConTar)" {
    New-Item -ItemType Directory -Force -Path $bk | Out-Null
    if ($ConTar) {
      & tar.exe -czf $tar -C $padre $nome
      if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $tar) -or (Get-Item -LiteralPath $tar).Length -eq 0) {
        throw "Backup tar fallito per ${nome} - mi fermo senza spostare nulla."
      }
    }
    if (Test-Path -LiteralPath (Join-Path $v.P '.git')) {
      $bundle = Join-Path $bk "$nome.bundle"
      git -C $v.P bundle create $bundle --all
      if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $bundle)) {
        throw "Bundle git fallito per ${nome} - mi fermo senza spostare nulla."
      }
      git -C $v.P diff HEAD | Set-Content -Encoding UTF8 (Join-Path $bk "$nome-modifiche.patch")
    }
  }

  Fai "$($v.Modo) '$nome' in $arch" {
    New-Item -ItemType Directory -Force -Path $arch | Out-Null
    $dest = Join-Path $arch $nome
    if (Test-Path -LiteralPath $dest) { throw "Esiste gia ${dest} - mi fermo." }
    if ($v.Modo -eq 'sposta') { Move-Item -LiteralPath $v.P -Destination $dest }
    else { Copy-Item -LiteralPath $v.P -Destination $dest -Recurse }
  }
}

# --- Unica cartella di produzione: clone di master ---
if (Test-Path -LiteralPath (Join-Path $prod '.git')) {
  Write-Host "[OK]     clone di produzione gia presente: $prod"
} else {
  Fai "clone di master in $prod" {
    New-Item -ItemType Directory -Force -Path (Split-Path $prod -Parent) | Out-Null
    git clone $repo $prod
  }
}
if ($Esegui -and (Test-Path -LiteralPath (Join-Path $prod '.git'))) {
  git -C $prod checkout master
  git -C $prod pull origin master
  git -C $prod config core.hooksPath .githooks
  Write-Host '--- Controllo del clone di produzione:'
  git -C $prod remote -v
  git -C $prod status -sb
  Select-String -Path (Join-Path $prod 'Constants.js') -Pattern 'OC_VERSION = ' | Select-Object -First 1
}

# --- Specchio dell'online (sola lettura) ---
if ($SpecchioLive) {
  $live = Join-Path $radice 'LIVE_SPECCHIO'
  Fai "specchio dell'online (Apps Script) in $live - SOLA LETTURA" {
    New-Item -ItemType Directory -Force -Path $live | Out-Null
    Push-Location $live
    try {
      if (Test-Path '.clasp.json') { clasp pull } else { clasp clone $scriptId }
    } finally { Pop-Location }
  }
}

# --- Leggimi ---
Fai "scrivo LEGGIMI.txt in $radice" {
  New-Item -ItemType Directory -Force -Path $radice | Out-Null
  @(
    "OSSERVATORIO CULTURALE - struttura locale (riordinata il $data)",
    '',
    'PRODUZIONE\Osservatorio-Culturale  = UNICA cartella di lavoro (clone di GitHub master). Si lavora solo qui.',
    'LIVE_SPECCHIO                      = copia dell''online di Apps Script, SOLA LETTURA (solo per confronto).',
    'ARCHIVIO\<data>                    = vecchie copie spostate. Non usare, non deployare da qui.',
    'BACKUP\<data>                      = per ogni vecchia copia: .tar.gz completo, .bundle git (tutti i commit) e .patch delle modifiche.',
    '',
    'Regole: tools\oc-inizio.ps1 a inizio giornata, tools\oc-chiudi-giornata.ps1 a fine giornata,',
    'tools\oc-deploy.ps1 solo quando si decide il deploy. Mai "+ Nuova distribuzione" in Apps Script.'
  ) | Set-Content -Encoding UTF8 (Join-Path $radice 'LEGGIMI.txt')
}

Write-Host ''
Write-Host '--- Altre cartelle che sembrano copie dell''Osservatorio (solo elenco, non toccate):'
Get-ChildItem -Path "$HOME\Desktop", "$HOME\Documents" -Recurse -Depth 4 -Filter 'Constants.js' -File -ErrorAction SilentlyContinue |
  Where-Object { $_.DirectoryName -notlike "$radice*" -and (Select-String -Path $_.FullName -Pattern 'OC_VERSION' -Quiet) } |
  ForEach-Object { $_.DirectoryName }

if (-not $Esegui) { Write-Host "`nQuesto era solo il PIANO. Per applicarlo: .\oc-riordina.ps1 -Esegui" }
