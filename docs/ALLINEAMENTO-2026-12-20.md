# Allineamento repository — 20/12/2026

## Esito
Il repository GitHub è l'unico archivio di riferimento. Il codice di `master` ora coincide con la linea di produzione
`fix/collisioni-namespace` (v4.28.47+, ultimo commit 08/10/2026), che discende dallo snapshot `sync/produzione-20260820` (@982).

## Linee storiche (tutte conservate come branch remoti e tag locali `archivio/*`)
| Linea | Versione | Nota |
|---|---|---|
| master precedente | v4.18.63 | codice di maggio, obsoleto |
| feat/fonti-feed-unificazione | v4.28.32 | 508 commit, storia fino al 06/08 (storia non collegata alle altre) |
| sync/produzione-20260820 | v4.28.47 | snapshot clasp clone @982 |
| fix/collisioni-namespace | v4.28.47+ | PR #2, lavoro 25/09–08/10 |
| claude/clawhub-gstack-openclaw-install | v5.1.9 | linea sperimentale, NON integrata |
| PR #7 relaxed-wright | — | superata: scanSources con budget 270s già in produzione (NewsScanner.js) |
| PR #5 mcp-connectors | — | solo configurazione, da portare a parte |

## Ancora da verificare (richiede il PC di Silvano)
1. `clasp pull` della versione LIVE in una cartella nuova e diff con questo repository.
2. Confronto con la cartella locale `C:\Users\sstra\Desktop\01_DUEMILAMUSEI_PROGETTI\Osservatorio Culturale - codice`.
3. Dopo il confronto: un solo deploy dal repository e tag `baseline-AAAA-MM-GG`.

## Regola operativa
Git snapshot → `clasp pull` → modifica → `clasp push` → commit. Mai editare in parallelo nell'editor GAS e in locale.
