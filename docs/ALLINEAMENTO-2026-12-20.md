# Allineamento repository — 20/12/2026

## Esito
Il repository GitHub è l'unico archivio di riferimento. Il 20/12/2026 `master` è stato portato al codice **live v4.65.3** (`clasp pull` del 20/12/2026, branch `gas-sync-2026-12-20`, PR #8).

**Stato al 25/12/2026 (lavoro successivo):** **v4.66.0** (pagine di lettura per editoriale e notizia, pagine di servizio uniformate) nel ramo `claude/sharp-cray-6vu4se`, non ancora integrata in `master` né pubblicata.

**Stato al 25/12/2026:** `master` è a **v4.65.5** (editoriale della settimana, pagina Notizia trend, prova Haiku 5.5 spenta; PR #14). Non pubblicata: in produzione resta v4.65.3.

**Stato al 23/12/2026:** `master` è a **v4.65.4**, cioè **avanti rispetto alla produzione (v4.65.3)** per il lavoro prompt-audit (lotti 1-6, PR #11, ramo `lavoro/2026-12-22`). Quelle modifiche **non sono state pubblicate**: nessun `clasp push`, nessun deploy. Il codice live di riferimento resta `gas-sync-2026-12-20`.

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
3. Registrare il punto di partenza dal PC, confrontando il live con il branch del `clasp pull` (non con `master`, che ora è avanti): `tools\oc-deploy.ps1 -RegistraBaseline -Rif origin/gas-sync-2026-12-20`. Finora su GitHub non esiste nessun tag `deploy-*`: senza baseline `oc-deploy.ps1` si rifiuta di pubblicare.

## Regola operativa
Git snapshot → `clasp pull` → modifica → `clasp push` → commit. Mai editare in parallelo nell'editor GAS e in locale.

## Stato PR (20/12/2026)
- #8 fusa (master = live v4.65.3) · #7 chiusa (fix già in produzione) · #2 chiusa (lavoro di ottobre, resta nel branch `fix/collisioni-namespace`).
- Configurazione connettori MCP (ex PR #5) portata su master: `.mcp.json`, `docs/MCP_SETUP.md`, sezione in CLAUDE.md. Le chiavi API stanno solo nelle variabili d'ambiente.

## Aggiornamento 23/12/2026
- Fusa la PR #11 (prompt-audit, lotti 1-6, v4.65.4): `CLAUDE.md` alleggerito, `docs/sprint-archive/`, funzione comune `_claudeApiCall_`, modello da `OC_CLAUDE_MODEL`, output strutturati sui due piloti. Dettagli, punti aperti e piano di collaudo/ritorno indietro in `docs/diario/2026-12-23.md`.
- Nessuna PR aperta. Rami remoti non fusi e non usati: `claude/clawhub-gstack-openclaw-install-r7bf0t`, `claude/mcp-connectors-setup-o4119l` (contenuto già portato con la PR #9), `claude/relaxed-wright-wt29sf`, `fix/collisioni-namespace`, `feat/fonti-feed-unificazione`, `sync/produzione-20260820`.
- Correzione a `tools/oc-deploy.ps1`: `-RegistraBaseline` accetta `-Rif` (default `origin/master`) e mette il tag sul riferimento indicato, perché con `master` avanti rispetto al live il confronto con `master` fallirebbe.

