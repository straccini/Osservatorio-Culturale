# Allineamento repository — 20/12/2026

## Esito
`master` (dopo il merge della PR #8) coincide con la **produzione live v4.65.3** (17/12/2026), recuperata con `clasp pull`
del 20/12/2026 e depositata nel branch `gas-sync-2026-12-20`. Il repository GitHub è l'unico archivio di riferimento.

## Due linee di sviluppo erano divergenti
| Linea | Versione | Dove vive |
|---|---|---|
| Produzione reale (PC di Silvano → Apps Script) | **v4.65.3** | `gas-sync-2026-12-20` — è la base ufficiale |
| Lavoro cloud 25/09–08/10 | v4.28.47+ | `fix/collisioni-namespace` (PR #2) — NON in produzione |
| Storia sviluppo fino ad agosto | v4.28.32 | `feat/fonti-feed-unificazione` |
| Snapshot @982 del 20/08 | v4.28.47 | `sync/produzione-20260820` |
| Linea sperimentale | v5.1.9 | `claude/clawhub-gstack-openclaw-install-r7bf0t` |

## Lavoro di ottobre NON presente in produzione (verificato: nessuna funzione ritrovata nel live)
- `SuperAgenteFonti.js` (super-agente fonti, approva/rifiuta candidate)
- `MonitorConnettori.js` (monitor salute connettori + alert Telegram)
- `AgenteNewsBando.js` (agente news→bando via ANAC)
- Altre modifiche di ottobre su file condivisi (newsletter venerdì profilati, rete anti-notizia, fix accenti): **da valutare caso per caso**.
Sono stati tolti dall'albero perché un `clasp push` li ricaricherebbe su Apps Script; restano integri nel branch `fix/collisioni-namespace`.
Eventuali ripristini vanno decisi consapevolmente, uno alla volta.

## Ancora da verificare (serve il PC di Silvano)
1. Numero del deploy attivo (Distribuisci → Gestisci distribuzioni).
2. Confronto cartella locale `C:\Users\sstra\Desktop\01_DUEMILAMUSEI_PROGETTI\Osservatorio Culturale - codice` con il repository.
3. Poi tag `baseline-AAAA-MM-GG`.

## Regola operativa
Git snapshot → `clasp pull` → modifica → `clasp push` → commit. Mai editare in parallelo nell'editor GAS e in locale.
