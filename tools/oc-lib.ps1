# Funzioni condivise (non eseguire da solo).
# git scrive in UTF-8: senza questa riga le lettere accentate risultano "modificate".
try { [Console]::OutputEncoding = [Text.Encoding]::UTF8 } catch {}
function Normalizza([string]$t) { return ($t -replace "`r`n", "`n") }

# Confronta i file di codice scaricati da Apps Script con un riferimento git (branch o tag).
# Restituisce l'elenco delle differenze (modificati / solo live / solo repository).
function Confronta-LiveConRiferimento {
  param([string]$LiveDir, [string]$Ref)
  $esclusi = '^(docs|tools|\.githooks|\.claude|\.clawhub|memory|node_modules|landing-netlify)/'
  $ext = '\.(js|gs|html)$|^appsscript\.json$'
  $repo = @{}
  git ls-tree -r --name-only $Ref | Where-Object { $_ -match $ext -and $_ -notmatch $esclusi } | ForEach-Object { $repo[$_] = $true }
  $out = @()
  $live = Get-ChildItem $LiveDir -Recurse -File | Where-Object { $_.Name -match $ext } | Where-Object { $_.FullName -notmatch '\\\.git\\' }
  foreach ($f in $live) {
    $rel = $f.FullName.Substring($LiveDir.Length).TrimStart('\','/').Replace('\','/') -replace '\.gs$','.js'
    if (-not $repo.ContainsKey($rel)) { $out += "solo su Apps Script: $rel"; continue }
    $a = Normalizza ([IO.File]::ReadAllText($f.FullName))
    $b = Normalizza ((git show "${Ref}:$rel") -join "`n")
    if ($a.TrimEnd() -ne $b.TrimEnd()) { $out += "modificato: $rel" }
    $repo.Remove($rel)
  }
  foreach ($k in $repo.Keys) { $out += "solo nel repository: $k" }
  return $out
}
