# Osservatorio Culturale — Codebase Map

**Stack**: Google Apps Script (GAS) + HTML/JS frontend + Google Sheets backend
**Versione corrente**: v4.66.0 (Constants.js, 25/12/2026, non ancora pubblicata; in produzione v4.65.3) · base = `clasp pull` del 20/12/2026 (branch gas-sync-2026-12-20). ⚠ Da confermare: numero di deploy attivo e confronto con la cartella locale del PC (vedi docs/ALLINEAMENTO-2026-12-20.md). La cronaca degli sprint (`docs/sprint-archive/CRONACA_SPRINT.md`) descrive la storia fino a v4.18 e non l'elenco completo dei file attuali.
**URL produzione DEFINITIVO** (accesso "Chiunque"): `https://script.google.com/macros/s/AKfycbyUpp_zM0I4vg3AKVXQKsvhwiKUHFP4YOURGjh5a05evdeEQpuOQIjakngeWyfIzVqs/exec`
**URL precedente DEPRECATO** (v4.6.0 e antecedenti): `https://script.google.com/macros/s/AKfycbzpfAFUPEtfHD-zSWmYkhOQ9z_nLyPogWRZhZfCr2Xy6p3Jh8QICSemUHPeEICEIa5O/exec`
**Script ID**: `1VXXzcHRB6kv34Dvqfp5p0x1zMzRtDhSDzmf-jsMtiD2hK2U0gG6uaTPx`
**Owner**: Silvano Straccini · Duemilamusei

---

## 🔒 ARCHIVIO UNICO — regola operativa (decisione di Silvano, 20/12/2026)

**Unica fonte di verità**: GitHub `straccini/Osservatorio-Culturale`, branch `master`. Apps Script è solo la *destinazione* del deploy, non un posto dove si lavora. Non esistono altre copie ufficiali (né cartelle locali parallele, né modifiche nell'editor GAS).

| Momento | Cosa si fa | Strumento (PowerShell, dal PC) |
|---|---|---|
| Inizio giornata | Sincronizza da `master`, crea il branch `lavoro/AAAA-MM-GG`, (opz.) confronta Apps Script live con `master` | `tools\oc-inizio.ps1` [`-ConfrontaLive`] |
| Durante | Si lavora SOLO su quel branch (in locale o in sessione cloud) | — |
| Fine giornata | Diario `docs/diario/AAAA-MM-GG.md` + commit + push del branch. **Nessun deploy** | `tools\oc-chiudi-giornata.ps1 -Nota "..."` |
| Integrazione | Pull Request verso `master` (push diretto su `master` bloccato da `.githooks/pre-push`) | GitHub |
| Deploy | **Solo quando Silvano lo chiede.** Parte da `master`, si ferma se Apps Script è stato modificato fuori dall'archivio, poi tag `deploy-AAAA-MM-GG` | `tools\oc-deploy.ps1` [`-Conferma DEPLOY`] |

**Dopo `oc-deploy.ps1 -Conferma DEPLOY`** (lo script fa `clasp push` e crea il tag, non pubblica la nuova versione), a mano nell'editor Apps Script:
1. **Distribuisci → Gestisci distribuzioni → matita** sulla distribuzione attiva → Versione **«Nuova versione»** → **Distribuisci**. L'URL resta invariato. Non toccare «Eseguito come» e «Chi può accedere».
2. Test in **finestra incognito**.

⚠️ **MAI «+ Nuova distribuzione»**: cambia URL e perdiamo gli utenti.
⚠️ **MAI il cestino** sulla distribuzione attiva.

Le vecchie procedure (web editor, clasp a mano, checklist) sono in `docs/sprint-archive/DEPLOY_PROCEDURE_STORICHE.md`: non usarle.

**Regole per Claude (vincolanti):**
1. A inizio sessione verifico branch e distanza da `origin/master`; i nuovi branch partono SEMPRE da `master`, mai da altre linee.
2. Se emergono altre copie/linee del codice (branch paralleli, cartelle, differenze con Apps Script) mi fermo e lo segnalo: non le uso e non creo nuove linee.
3. A fine lavoro lascio traccia nel diario `docs/diario/` (cosa fatto, cosa resta).
4. **Non eseguo e non propongo `clasp push` o deploy se Silvano non li chiede esplicitamente.** Il deploy è sempre un passo separato.
5. Il lavoro in cloud passa da Pull Request, con le stesse regole del lavoro locale.

---

## ✅ GESTIONE AUTOMATICA DEI MODELLI — ATTIVA

**Stato: ATTIVA** (decisione di Silvano, opzione C). Vale per ogni sessione su questo progetto, senza che l'utente debba chiederlo.

**Regola per Claude**: quando delego lavoro (tool `Agent`, sessioni figlie) scelgo io il modello più economico adeguato, usando gli agenti in `.claude/agents/`. All'inizio di ogni sessione ricordo in una riga che la gestione automatica è attiva. Non posso cambiare il modello della sessione principale (lo sceglie l'utente dal selettore): posso solo assegnare il modello a ciò che delego.

| Lavoro | Agente | Modello |
|---|---|---|
| Ricerca fonti, bandi, notizie, lettura file, riepiloghi | `ricerca-fonti` | Haiku |
| Codice Osservatorio Culturale (GAS, HTML/JS, Fogli) | `sviluppo-gas` | Sonnet |
| QA e collaudo prima di `clasp push`/deploy (sola lettura) | `qa-osservatorio` | Sonnet |
| Documenti di progettazione culturale (PSPP, bandi, candidature, piani) | `progettazione-culturale` | Sonnet |
| Revisione strategica / decisioni architetturali | `revisione-strategica` | Opus, **solo su richiesta esplicita** |

Regole: (1) nel dubbio, il modello più leggero che garantisca la qualità; se il risultato è debole, riprovo con quello superiore e lo dichiaro. (2) Opus mai senza richiesta o conferma. (3) Le regole su codice funzionante (conferma e snapshot git) restano prevalenti. (4) La tabella è un punto di partenza non misurato: da rivedere dopo qualche settimana d'uso.

---

## Mappa file → responsabilità

### Costanti e configurazione
| File | Responsabilità |
|---|---|
| `appsscript.json` | Manifest GAS (timezone, runtime V8, executeAs, access) |
| `.clasp.json` | Configurazione clasp per push/pull |
| `Constants.js` | **Single source of truth** per ambiti, versione, soglie operative |

### Frontend (HTML)
| File | Ruolo |
|---|---|
| `Index.html` | Container principale, assembla tutti i moduli |
| `Topbar.html` | Header: search globale + breadcrumb + profilo utente |
| `Sidebar.html` | Navigazione laterale: Home/Bandi/News/Podcast/Video/Libri + 5 ambiti + strumenti admin |
| `HomeView.html` | Vista home "rivista digitale": hero + stats bar + bandi + news + podcast+video + libri + ambiti chips |
| `Navigation.html` | **Orchestrator JS frontend**: oggetto globale `OC` con metodi |
| `Styles.html` | CSS — design system editoriale v4.12 (palette carta da museo, dark mode, tipografia) |
| `Digestreader.html` | Pagina dedicata digest reader (link da email digest) |
| `PagineLettura.html` | Pagine `page-editoriale` e `page-notizia` (grafica OCS news, ultimo numero della rivista), oggetto `OC_LETT`; incluso da Index.html |

### Backend (JS / GS)
| File | Responsabilità | Note |
|---|---|---|
| `Codice.js` | Monolite legacy con 100+ funzioni: routing `doGet`/`doPost`, scanner, mailing, digest, stats | **Da spaccare progressivamente** |
| `Constants.js` | Source of truth costanti (ambiti, versione, soglie) | |
| `Workflow_unified.js` | API unificata `markRead/toggleSaved/archive/restore` + auto trigger | |
| `Sprint0_Module.js` | Refactoring Sprint 0: counter unificati, ScanLog, digest bandi 3gg, alias `sendBandiAlert` | |
| `Addon_v42.js` | Endpoint v4.2: `getHomepageDataV42`, `getAmbitoDataV42`, `getGlobalSearchV42`, `migraBandiAmbito` | Estensione di Codice.gs |
| `Scannerbandi.js` | Modulo scanner bandi dedicato | |
| `UltimiBandi.js` | Endpoint `getUltimiBandiMonitorati`, `getBandiListV42`, `getNewsListV42`, `getPodcastListV42`, `getVideoListV42`, `getLibriListV42` | |
| `CurrentUser_v44.js` | Sistema utenti/ruoli (admin/editor/lettore/guest) | |
| `Admin_v44.js` | Dashboard admin |  |
| `Newsletter_v44.js` | Gestione newsletter (flusso approve via Telegram) | |
| `Telegram_v44.js` | Bot Telegram per notifiche bandi/news | |
| `Newsletter_approve.js` (era Server_v44_doGet_patch.js, rinominato v4.18.39) | Handler approvazione newsletter via link Telegram (`_renderApproveNewsletterPage_`, `_executeApproveNewsletter_`) — già wirato in doGet di Codice.js |

### MuseMu Matrix (questionario autovalutazione)
| File | Responsabilità | Note |
|---|---|---|
| `Matrix_v1.js` | Core Matrix: schema, scoring, report PDF, email, save response/contact | Hook CRM + sessioni |
| `Matrix_schema.js` | Schema completo `OC_MATRIX_SCHEMA` (43 domande, 10 dimensioni, profili P1-P5) | |
| `Matrix_digest.js` | Digest personalizzato per compilatori (top3 gap × contenuti taggati) | Trigger settimanale |
| `Matrix_tagger.js` | Auto-tagging bandi/news/podcast per dimensioni Matrix (colonna MatrixDim) | |
| `Matrix_benchmark_v1.js` | Benchmark dinamico (mediana, p25, p75) su tutte le compilazioni | Cache 6h |
| `Matrix_MiC_v1.js` | Pre-compilazione MiC da fogli esterni + schema supplementare | |

### Sistema Multi-Agente (v4.18.55+)
| File | Responsabilità | Note |
|---|---|---|
| `AgentConfig.js` | Definizioni 5 agenti (AG1-AG5): fonti, frequenze, ambiti, prompt Claude | Single source of truth |
| `AgentScanner.js` | Scanner parametrico: fetch → hash dedup → Claude extraction | Retry con backoff |
| `AgentRouting.js` | Relevance scoring (0-100): regione×dim×tipo×profilo×priorità | Threshold 40 |
| `AgentDigest.js` | Composizione + invio email tematiche per agente/museo | Daily trigger 07:30 |
| `AgentSetup.js` | Bootstrap completo: fonti, profili, seed, trigger, diagnostica | Idempotente |

### CRM & Pipeline Commerciale
| File | Responsabilità | Note |
|---|---|---|
| `CRM_v1.js` | Lead scoring automatico (10-100pt), stati lead→mql→sql→hot→cliente | Alert Telegram ≥30pt |
| `ROC_v1.js` | Bando-driven outreach: triage → match musei → batch email → approvazione | Cap 5-8/mese |
| `Sessioni_v1.js` | Magic-link sessioni permanenti + workspace utente | All permanent v4.18.47 |
| `Prenotazioni_v1.js` | Prenotazione consulenza: form → CRM +5pt → email notifica | |
| `Digest_routing.js` | Digest 2 coorti (generalisti + lead caldi personalizzati) | Trigger lunedì 07:00 |
| `Privacy_v1.js` | UTM tracking (hash anonimo) + right-to-be-forgotten + trasparenza GDPR | |
| `Unsubscribe_v1.js` | Gestione disiscrizioni: link tokenizzati, purge multi-sheet, audit trail | |

### Bandi v5 & Fonti
| File | Responsabilità | Note |
|---|---|---|
| `Bandi_v5.js` | Refactoring bandi: schema v5, fonti, dedup fingerprint, quality check auto | Flag `USE_BANDI_V5` |
| `Fonti_v1.js` | Gestione fonti unificata (14 col): CRUD, semaforo, contatori | |
| `FontiMigration_v1.js` | Migrazione fonti: Social→News, Podcast split, schema FU17 | One-shot |
| `Crossref_v1.js` | Cross-reference news×bandi: candidati, approvazione admin | |

### Utility & Infrastruttura
| File | Responsabilità | Note |
|---|---|---|
| `Auth.js` | Autenticazione: `_isCurrentUserAdmin_`, levels, middleware | |
| `Backend_v415.js` | Endpoint backend v4.15 | |
| `Setup_v418.js` | Setup fogli e struttura v4.18 | |
| `KB_v1.js` | Knowledge Base interna | |
| `Sondaggi_v1.js` | Sondaggi utenti | |
| `SvgBando_v1.js` | Generazione SVG preview card bandi | |
| `AdminToken_v1.js` | Token admin per operazioni privilegiate | |
| `Sheet_Cleanup.js` | Utility pulizia fogli (righe vuote, duplicati) | |
| `PagineServizio.js` | Guscio grafico comune delle pagine di `doGet` fuori dal menu (`_ocGuscio_`, `_ocPagina_`) | Solo veste, nessuna logica |

---

## Convenzioni di naming

**Regola per i file nuovi**: niente suffissi `_v44` / `_v42` nei nomi. La versione viene tracciata nell'header del file e in `Constants.js → OC_VERSION`.

**Naming** (per i file, vale per quelli nuovi):
- File backend: `PascalCase.js` (es. `Newsletter.js`, `Telegram.js`, `Admin.js`)
- File frontend: `PascalCase.html` (es. `Sidebar.html`, `Topbar.html`)
- Funzioni pubbliche: `camelCase` (es. `getHomepageData`, `markRead`)
- Funzioni helper private: `_camelCase_` con underscore (es. `_wfConfig_`, `_getAdminSet_`)
- Costanti: `OC_UPPER_SNAKE_CASE` (es. `OC_AMBITI`, `OC_VERSION`)

I file esistenti con suffisso restano così: non vanno rinominati senza richiesta. In caso di rinomina richiesta, sempre con backward-compat alias se chiamati dal frontend.

---

## Connettori MCP (Claude Code)

Il repo dichiara 4 server MCP a scope progetto in `.mcp.json` (caricati automaticamente da Claude Code, sessioni cloud incluse):

Elenco dei server, chiavi richieste e setup: `docs/MCP_SETUP.md`.

---

## Funzioni pubbliche chiamabili da frontend (`google.script.run`)

### Identità e autenticazione
- `getCurrentUser_v44()` — profilo utente corrente

### Dati di pagina (v4.2 redesign)
- `getHomepageDataV42()` — payload completo home (con INT-1: include ora `ultimaScansione` e `nuoviOggi`)
- `getAmbitoDataV42(ambitoId)` — payload pagina ambito singolo
- `getGlobalSearchV42(q)` — ricerca cross-categoria
- `getOcConstants()` — costanti centralizzate (ambiti, versione, soglie)

### Workflow record (v4.7)
- `markRead(tipo, id)` — segna come letto
- `toggleSaved(tipo, id)` — toggle "salvato"
- `archive(tipo, id)` — archivia
- `restore(tipo, id)` — ripristina da archivio
- `autoArchiveOld(tipo, soglia_giorni)` — automatico (chiamato da trigger)
- `autoDeleteVeryOld(tipo, soglia_mesi)` — distruttivo, chiamato manualmente

Tipi supportati: `'bando' | 'item' | 'news' | 'podcast' | 'libro'`.

### Workflow record (legacy, da Codice.js — @deprecated)
- `toggleLettoBando(body)`, `archiviaRecord(body)`, `ripristinaRecord(body)`, `deleteArchiviato(body)`, `deleteArchivioBulk(ids)`, `deleteArchivioTutto()`, `autoArchiviaNotizieVecchie()`, `archiviaNotizieOlderThan(giorni)`, `eliminaArchiviatiTutti()`, `autoArchiviaScaduti()`, `toggleItemField(id,field)`, `setItemField(id,field,value)`

→ Rimangono per backward-compat con le chiamate frontend esistenti. Migrare progressivamente alle nuove funzioni unificate.

### Mailing list e digest
- `getMailingList()`, `saveMailing(body)`, `deleteMailing(id)`, `toggleMailingField(id,field)`
- `sendDigestAuto()` — invio automatico settimanale lunedì
- `sendDigest(itemIds, bandiIds, podcastIds)` — invio manuale
- `bandiEvery3Days()` / `sendBandiAlert()` (alias) — Telegram alert bandi ogni 72h
- `getDigestLog()`

### Dati sezioni rivista digitale
- `getNewsListV42(limit)` — news dal foglio Items (colonna FonteURL per link, DataPubblicazione per data)
- `getPodcastListV42(limit)` — podcast dal foglio Podcast (filtra VID esclusi, StatoRecord≠archiviato)
- `getVideoListV42(limit)` — video dal foglio Podcast (solo ID=VID*, colonna DataPubblicazione)
- `getLibriListV42(limit)` — libri dal foglio Pubblicazioni (isRecente = aggiunto negli ultimi 30gg)
- `getGlobalSearchV42(q)` — ricerca cross-sezione: news, bandi, podcast, video, libri → `{q, news[], bandi[], podcast[], video[], libri[]}`
- `addLibro(body)` — aggiunta manuale libro (editor/admin); doPost action `addLibro`
- `setupPubblicazioniSheet()` — crea foglio Pubblicazioni + seed 10 titoli; doPost action `setupPubblicazioniSheet`

### Setup e amministrazione
- `setupTriggers_v46()` — pulizia + ricreazione trigger Sprint 0
- `setupMatrixSheets()` — obbligatorio, una sola volta da editor GAS: crea i fogli `ResponsesMatrix` e `ContactsMatrix` (MuseMu Matrix)
- `setupSheets()`, `runAllSetupV418()` — bootstrap struttura dati (v4.18.38 — `initSheetsIfMissing` rimossa, sostituita da `runAllSetupV418`)
- `setAdminEmails(csv)`, `setEditorEmails(csv)`, `getAdminEmails()`
- `addFontiIstituzionali()` — aggiunge 10 fonti news istituzionali al foglio Fonti (one-shot)
- `addFontiNewsNuove()` — aggiunge 10 nuove fonti news qualitative (one-shot)
- `addFonteVideoYoutube(body)` — aggiunge canale YouTube alle fonti podcast/video
- `populaSeedVideoYoutubeMusei()` — seed di 21 canali YouTube di musei ed enti culturali (one-shot)

---

## Schema dei fogli Google Sheets usati

**Spreadsheet principale**: aperto via `getMainSS()` (vedi Codice.js)

**Spreadsheet RADAR BANDI**: separato, ID `1cz35EBUY63kLBe3hpkIYG8ReEr6oNwRLwRzzKm_t7t0`, aperto via `getSheetRadar()` (BandiCRUD.js)

### Fogli principali
- `Items` — news rilevate · header: `ID, Ambito, AmbitoLabel, Fonte, FonteURL, Titolo, Estratto, SommarioAI, SommarioEditato, TagAI, Score, Tipologia, DataPubblicazione, DataAcquisizione, Scadenza, Letto, Salvato, Archiviato, InclusiNelDigest`
- `RADAR BANDI` — bandi (Spreadsheet separato ID `1cz35EBUY63kLBe3hpkIYG8ReEr6oNwRLwRzzKm_t7t0`) · header: `Data_Rilevamento, Titolo, Ente, Settore, Ambito, Scadenza, Link, StatoRecord, ...`
- `Podcast` — podcast **e video** (ID=VID* per i video) · header: `ID, DataRilevamento, Titolo, Serie, Autore, Tematica, Durata, DataPubblicazione, Link, SommarioAI, TagAI, Score, Fonte, Ascoltato, DaAscoltare, InclusiNelDigest, StatoRecord`
- `Pubblicazioni` ★ Sprint N4 — libri/pubblicazioni curate · header: `ID, Titolo, Autore, Editore, Anno, Ambito, Tematica, Descrizione, Link, Copertina_URL, DataAggiunta, Fonte, Stato, Score, Letto, Salvato`
- `Fonti` — fonti RSS attive · header: `ID, Nome, URL, RSSURL, Ambito, AmbitoLabel, Attiva, UltimaScansione, NumItemRaccolti`
- `MailingList` — destinatari digest
- `DigestLog` ★ Sprint 0 — log digest inviati
- `ScanLog` ★ Sprint 0 — log scansioni
- `SocialFonti`, `FontiBandi` — fonti dedicate per categoria

### ⚠️ Colonne critiche per i mapper (bug storici risolti Sprint N1-N2)
- **Items**: URL articolo → colonna `FonteURL` (non `Link`/`URL`); data → `DataPubblicazione` (non `Data`)
- **Podcast**: data → `DataPubblicazione` (non `Data_Pubblicazione`); show/canale → `Serie` (non `Show`)
- **Video**: stesso foglio Podcast, filtro `String(ID).startsWith('VID')`

### Fogli ScriptProperties usati
- `OC_ADMIN_EMAILS` — CSV email admin (default: `s.straccini@gmail.com`)
- `OC_EDITOR_EMAILS` — CSV email editor
- `OC_NL_DRAFT_<draftId>` — bozze newsletter in attesa di approvazione

---

## 5 Ambiti tematici (definiti in `Constants.js`)

| ID | Num | Nome | nomeBreve | Colore | CSS var |
|---|---|---|---|---|---|
| 1 | 01 | Identità e narrazione museale | Identità | `#6B5C9A` | `--amb-1` |
| 2 | 02 | Inclusione e accessibilità | Inclusione | `#3F7A5E` | `--amb-2` |
| 3 | 03 | Programma, mostre e collezioni | Programma | `#3C6A95` | `--amb-3` |
| 4 | 04 | Comunità e welfare culturale | Comunità | `#9C6A36` | `--amb-4` |
| 5 | 05 | Digital, AI e governance | Digital & Gov | `#4A7884` | `--amb-5` |

**Convergenza con MuseMu Matrix**: ogni ambito mappa a una o più dimensioni del modello di autovalutazione musei (vedi progetto MuseMu Matrix).

---

## Trigger automatici attivi (impostati da `setupTriggers_v46`)

| Funzione | Frequenza | Ora |
|---|---|---|
| `scanSources` | ogni 6h | continuo |
| `scanBandiAutomatico` (se esiste) | ogni 6h | continuo |
| `scanPodcast` (se esiste) | ogni 24h | 03:00 |
| `lunediMattina` (digest settimanale) | settimanale | lunedì 07:00 |
| `bandiEvery3Days` / `sendBandiAlert` | ogni 72h | continuo |

---

## Roadmap pulizia
Cronaca degli sprint (A-G, N1-N20, fino a v4.18): `docs/sprint-archive/CRONACA_SPRINT.md`.
