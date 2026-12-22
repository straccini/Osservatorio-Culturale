# Storico, non usare come riferimento operativo — Cronaca degli sprint

Spostata da `CLAUDE.md`. Descrive la storia fino a v4.18, non lo stato attuale del codice.

## Roadmap pulizia

### ✅ Sprint A (2026-05-03) — Allineamento frontend
- Index.html usa `include()` per Sidebar, Topbar, HomeView
- Dark mode toggle attivo via Topbar.html
- Ambiti sidebar allineati a Constants.js

### ✅ Sprint B (2026-05-03) — Stile editoriale pagine
- Page header editoriale (`.page-head` + `.page-title`) per Bandi, News, Podcast
- Filter chips v4.12 (`.filters` + `.filter-chip` pill)
- Ambito hero 2 colonne bianco editoriale + classe aX dinamica
- renderAmbito completo; renderUltimiBandi aggiunto

### ✅ Sprint C (2026-05-03) — Cleanup e documentazione
- Constants.js OC_VERSION aggiornato a v4.12.3
- CLAUDE.md: versione, deployment, ambiti allineati

### ✅ Sprint D (2026-05-03) — Renderer pagine complete
- loadBandi / loadNews / loadPodcast con cache client
- Filter chip attivi (ambito + urgenti) senza re-fetch
- calcGiorni e ambNum lato client
- loadUltimiBandiHome per sezione home

### ✅ Sprint E (2026-05-03) — Naming e cleanup file
- Rinominato `Stiles.html` → `Styles.html`; include aggiornato
- Eliminato `Index_backup_v43.html`
- sync-oc-to-gas.ps1: pulizia automatica file obsoleti nel target

### ✅ Sprint F (2026-05-03) — MuseMu Matrix integrato
- `MatrixApp.html`: questionario adattivo 43 domande, 10 dimensioni, step intro→anagrafica→domande→sezione11→report
- `Matrix_v1.js`: scoring server-side, profili P1-P5, top3 opportunità, PDF via DocumentApp, email via MailApp
- `Matrix_schema.js`: schema OC_MATRIX_SCHEMA v1.0.2 embedded
- Report finale: barplot dimensioni + top3 + servizi Duemilamusei + roadmap 3 fasi + sezione 12 opt-in
- Cross-link `mx-oc-link` → `OC.go()` per ambiti pertinenti (wired in Navigation.html)
- `#page-matrix-landing`: pagina commerciale con CTA → `OC.go('matrix')`
- Sidebar: "Valuta il tuo museo" (nav-item-matrix); HomeView: promo card con "Inizia ora" + "Scopri di più"
- ⚠️ **Setup obbligatorio (una sola volta da editor GAS)**: eseguire `setupMatrixSheets()` per creare fogli `ResponsesMatrix` e `ContactsMatrix`

### ✅ Sprint G (2026-05-03) — Espansione fonti monitoraggio
- `Scannerbandi.js`: aggiunta `FONTI_ASSOCIAZIONI` (+10 enti: ICOM Italia, Federculture, Symbola, MAB, AMACI, Fitzcarraldo, Compagnia S.Paolo, NEMO, MuseumNext)
- `Scannerbandi.js`: aggiunta `FONTI_NEWS_ISTITUZIONALI` (+10 RSS: ICOM, Federculture, Symbola, Fitzcarraldo, MuseumNext, Artribune, GiornaledelleFondazioni, Tafter, Doppiozero, Patrimonio ER)
- `Codice.js`: aggiunta `addFontiIstituzionali()` — setup one-shot per aggiungere le 10 nuove fonti news al foglio `Fonti`
- ⚠️ **Setup obbligatorio**: eseguire `addFontiIstituzionali()` una volta da editor GAS dopo deploy

### ✅ Sprint N1 (2026-05-05) — News: card rivista digitale
- `UltimiBandi.js`: `getNewsListV42` — fix colonne `FonteURL` (link articolo) e `DataPubblicazione` (data); aggiunto campo `sommario`
- `Scannerbandi.js`: +10 fonti in `FONTI_NEWS_ISTITUZIONALI` (Finestre sull'Arte, Exibart, Il Giornale dell'Arte, FAI, MiC, The Art Newspaper, Treccani, Apollo, AIB, Touring Club)
- `Codice.js`: aggiunta `addFontiNewsNuove()` — one-shot setup nuove fonti
- `Index.html`: nuova `_newsCardHtml_` con layout `.br-row`; `renderNewsList2` con preset+amb; filtri 2 livelli (`#newsFilters` L1 + `#newsTematicheFilters` L2)
- `Styles.html`: classi `.nr-row`, `.nr-fonte`, `.nr-data`, `.nr-data-right`, `.nr-score`
- ⚠️ **Setup obbligatorio**: eseguire `addFontiNewsNuove()` una volta da editor GAS

### ✅ Sprint N2 (2026-05-05) — Podcast: card rivista digitale
- `UltimiBandi.js`: `getPodcastListV42` — fix colonne `DataPubblicazione` e `Serie`
- `Index.html`: `_podcastCardHtml_` riscritta con `.br-row`; `renderPodcastList2` con 2 livelli; filtri `#podcastFilters` L1 + `#podcastTematicheFilters` L2
- `Styles.html`: classi `.pd-row`, `.pd-recente`, `.pd-show`

### ✅ Sprint N3 (2026-05-05) — Video: pagina dedicata YouTube
- `UltimiBandi.js`: nuova `getVideoListV42(limit)` — legge foglio Podcast, filtra `ID=VID*`, restituisce `canale`, `isRecente`
- `Sidebar.html`: voce "Video" con icona telecamera
- `Index.html`: pagina `#page-video` completa; `_videoCardHtml_`; `renderVideoList`; filtri 2 livelli; `loadVideoList` in `hydrate`
- `Styles.html`: classi `.vd-row`, `.vd-recente`, `.vd-canale`
- Per popolare: dall'editor Apps Script eseguire `populaSeedVideoYoutubeMusei()` (10 canali musei italiani; nel frontend la chiama `seedVideoMusei()`)

### ✅ Sprint N4 (2026-05-05) — Libri: nuova sezione pubblicazioni
- `Codice.js`: `SH.LIBRI = 'Pubblicazioni'`; `setupPubblicazioniSheet()` con 10 seed bibliografici; `getLibriList()`; `addLibro()`; routing doPost
- `UltimiBandi.js`: nuova `getLibriListV42(limit)` — legge foglio Pubblicazioni, `isRecente` = aggiunto negli ultimi 30gg
- `Sidebar.html`: voce "Libri" con icona libro
- `Index.html`: pagina `#page-libri`; `_libroCardHtml_`; `renderLibriList`; form aggiungi libro (admin); `OC.saveLibro()` + `OC.setupLibri()`
- `Styles.html`: classi `.lb-row`, `.lb-editore`, `.lb-autore`, `.lb-anno`, form CSS
- ⚠️ **Setup obbligatorio**: aprire sezione Libri e cliccare "Inizializza foglio" oppure eseguire `setupPubblicazioniSheet()` da editor GAS

### ✅ Sprint N20 (2026-05-05) — Badge archivio sidebar + versione stabile v4.16.1
- `Sidebar.html`: aggiunto `badge-archivio` al nav item "Archivio" — mostra il conteggio totale degli elementi archiviati
- `Index.html`: `renderArchivio` — aggiunta chiamata `setBadge('badge-archivio', all.length)` all'inizio del render; il badge si aggiorna ad ogni caricamento archivio e si azzera/nasconde se archivio vuoto
- Versione bumped a v4.16.1 — primo release stabile con preferiti su tutti i 5 tipi, detail overlay completo, DOM refresh da overlay, archivio con ripristino funzionante

### ✅ Sprint N19 (2026-05-05) — DOM refresh da detail overlay + helper _refreshCurrentList_
- `Index.html`: `_refreshCurrentList_()` — nuovo helper che rileva la pagina attiva dal DOM (`.page.active`) e ri-renderizza la lista dalla cache corrispondente; garantisce che la card scompaia dalla lista anche quando l'azione (archivio o cestino) è stata lanciata dall'overlay di dettaglio (dove `el=null`)
- `Index.html`: `archiveItem` callback — aggiunto `if (!card) _refreshCurrentList_()` dopo l'invalidazione cache; la card ora scompare dalla lista dietro all'overlay senza dover navigare via e tornare
- `Index.html`: `trashItem` — aggiunto `if (!card) _refreshCurrentList_()` (sincrono, prima dell'aggiornamento badge cestino); stessa correzione per il cestino

### ✅ Sprint N18 (2026-05-05) — Detail overlay: ★ Salva + fix archiveItem cache
- `Index.html`: `_renderDetail_` — aggiunto bottone ★ Salva (`act-save`/`act-save-on`) tra "Letto" e "Archivia"; stato iniziale da `d.salvato`; chiama `OC.saveCard(_wfTipo, id, this)` — ora il ★ è disponibile anche dall'overlay di dettaglio per tutti i 5 tipi
- `Index.html`: `saveCard` — riscritta per supportare due contesti: card list (`br-act-save-on`, icone ★/☆) e detail overlay (`act-save-on`, testo "★ Salvato"/"☆ Salva"); rileva il contesto dalla classe `act-save`
- `Index.html`: `archiveItem` callback — aggiunto `_cacheArchivio = null` dopo l'archiviazione (oltre all'invalidazione della cache per tipo già esistente); forza reload dell'archivio al prossimo accesso

### ✅ Sprint N17 (2026-05-05) — Fix isRecente bandi + badge urgenti sidebar
- `UltimiBandi.js`: `_mapBando_` — aggiunto calcolo `isRecente` (dataRil entro 30gg); prima il campo era assente → chip "Ultimi rilevati" in pagina Bandi restituiva sempre 0 risultati
- `Sidebar.html`: aggiunto `<span class="nav-badge" id="badge-bandi-urgenti">` al nav item "Radar Bandi" — attiva il badge urgenti già calcolato da `renderSidebarBadges` (chiamata via `data.badges.bandiUrgenti` da `getHomepageDataV42`)
- `Index.html`: `renderBandiList` — label contatore (`bandiCount`) ora descrittiva per preset: "X salvati" / "X rilevati negli ultimi 30gg" / "X in scadenza entro 10gg" invece del generico "X di Y bandi"

### ✅ Sprint N16 (2026-05-05) — Preferiti: estensione a bandi, podcast, video
- `UltimiBandi.js`: `_radarBandiRows_` — aggiunto `iSalv = _findCol_(...)` e campo `salvato` nella riga push; `_mapBando_` — aggiunto `salvato: x.salvato === true || ...` nell'oggetto restituito
- `UltimiBandi.js`: `getPodcastListV42` — aggiunto `iSalv`, `salvPod` in push, `salvato: !!x.salvato` nel map output
- `UltimiBandi.js`: `getVideoListV42` — aggiunto `iSalv`, `salvVid` in push, `salvato: !!x.salvato` nel map output
- `Index.html`: `_brRowHtml_` (bandi) — aggiunto bottone `★ Salva` (`br-act-save`) con stato iniziale da `b.salvato`; `saveCard('bando', id, this)`
- `Index.html`: `_podcastCardHtml_` — aggiunto bottone `★ Salva` con stato da `p.salvato`; `saveCard('podcast', id, this)`
- `Index.html`: `_videoCardHtml_` — aggiunto bottone `★ Salva` con stato da `v.salvato`; `saveCard('video', id, this)`
- `Index.html`: `renderBandiList` — aggiunto `if (preset === 'salvati' && !b.salvato) return`
- `Index.html`: `renderPodcastList2` — aggiunto `if (preset === 'salvati' && !p.salvato) return`
- `Index.html`: `renderVideoList` — aggiunto `if (preset === 'salvati' && !v.salvato) return`
- `Index.html`: `#bandiFilters`, `#podcastFilters`, `#videoFilters` — aggiunto chip `★ Salvati` (`data-preset="salvati"`) a ciascuna barra filtri

### ✅ Sprint N15 (2026-05-05) — Archivio: fix ripristino + chip sync + titoli cliccabili
- `Index.html`: `restoreFromArchivio(tipo, id, el)` — nuova funzione che chiama GAS `restore(tipo, id)`, rimuove la card dal DOM archivio, aggiorna `_cacheArchivio`, invalida la cache del tipo corretto (`_cacheBandi`/`_cacheNews`/ecc.) perché l'elemento ricompaia nella lista, mostra toast; aggiunta all'API pubblica `OC`
- `Index.html`: `_archivioCardHtml_` — bottone Ripristina aggiornato da `OC.restoreItem` a `OC.restoreFromArchivio` (fix bug critico: prima la chiamata GAS `restore()` non veniva mai eseguita)
- `Index.html`: `_archivioCardHtml_` — titolo card ora cliccabile come link se `it.link` è disponibile (`<a>` con `event.stopPropagation()`)
- `Index.html`: `renderArchivio` — aggiunta chiamata `_syncChips_('archivioFilters', _filterArchivioTipo, 'tipo')` a fine render per allineare chip attivo al filtro corrente

### ✅ Sprint N14 (2026-05-05) — Ricerca cliccabile, sync filtri, fix race condition stats
- `Index.html`: `renderHome` — rimosse 2 righe che resettavano `statVideo`/`statLibri` a `—` dopo che hydrate le aveva già populate correttamente (race condition risolta)
- `Index.html`: risultati ricerca (`renderSearchResults`) — tutte e 5 le card (bandi, news, podcast, video, libri) ora hanno `onclick` sulla riga intera; link "Apri/Leggi/Ascolta/Guarda" hanno `event.stopPropagation()` per evitare doppio trigger; onclick apre URL esterno se disponibile, altrimenti apre detail overlay
- `Index.html`: `_syncChips_(barId, activeVal, dataAttr)` — nuovo helper che sincronizza la classe `.active` sui chip filtro con lo stato corrente del filtro (`_filterBandi`, `_filterNews`, ecc.); chiamato al termine di ogni `renderBandiList`, `renderNewsList2`, `renderPodcastList2`, `renderVideoList`, `renderLibriList` — risolve disallineamento visivo chip al ritorno su una pagina già filtrata

### ✅ Sprint N13 (2026-05-05) — Home stats, dark mode, mobile responsive
- `Index.html`: `hydrate()` — fetch video con `getVideoListV42(300)` e libri con `getLibriListV42(500)` (prima erano 4); popola `_cacheVideo`/`_cacheLibri` al caricamento iniziale (evita re-fetch alla navigazione) e aggiorna `statVideo`/`statLibri` con il totale reale (prima mostravano `4` invece del conteggio effettivo)
- `Index.html`: `renderVideoHome` e `renderLibriHome` — rimossa duplicazione aggiornamento stat (ora gestito da `hydrate`)
- `Styles.html`: dark mode per tutti i bottoni azione — `[data-theme="dark"] .br-act-read/arch/trash/save/save-on` con colori adattati (verde/ambra/rosso/grigio desaturati su fondo scuro)
- `Styles.html`: `@media (max-width:900px)` — `.br-row` passa a singola colonna; `.br-right` e `.br-acts` in riga da sinistra; `.home-pv-grid` singola colonna; `.st-kpi-grid` a 2 colonne; `.st-info-grid` singola colonna

### ✅ Sprint N12 (2026-05-05) — Cestino: fix completo + azioni card
- `Index.html`: `trashItem` — `.closest` esteso con `.br-row`; selettore titolo esteso con `.br-title` → le nuove card scompaiono correttamente dalla lista
- `Index.html`: `loadCestino` riscritta — usa layout `.br-row` con badge tipo, titolo barrato, bottone Ripristina (`br-act-read`)
- `Index.html`: `restoreItem` riscritta — rimossa chiamata GAS errata (`restore()` su item mai archiviato); ora rimuove card dal DOM cestino e ri-renderizza la lista corretta dalla cache; `_TIPO_LBL_CT` e `_TIPO_PAGE_CT` come lookup interni
- `Index.html`: `archiveItem` callback — invalida la cache del tipo corretto (`_cacheBandi`, `_cacheNews`, `_cachePodcast`, `_cacheVideo`, `_cacheLibri`) così la card non ricompare al prossimo render
- `Index.html`: `archiveCard`/`deleteCard` — riscritta con helper `_reloadByTipo_` che gestisce tutti e 5 i tipi (aggiunto video e libro, prima ignorati)

### ✅ Sprint N11 (2026-05-05) — Preferiti + fix filterBandi
- `UltimiBandi.js`: `getNewsListV42` — aggiunto campo `salvato` (colonna `Salvato` del foglio Items); `getLibriListV42` — aggiunto campo `salvato` (colonna `Salvato` del foglio Pubblicazioni)
- `Index.html`: `_newsCardHtml_` e `_libroCardHtml_` — aggiunto bottone ★ (`br-act-save`) con stato iniziale da `n.salvato`/`b.salvato`; classe `br-act-save-on` per elementi già salvati
- `Index.html`: `saveCard(tipo, id, el)` — riscritta con toast feedback e toggle visuale del bottone (★ ↔ ☆ + classe `br-act-save-on`)
- `Index.html`: `OC.filterBandi(preset)` — riscritta: naviga a bandi, imposta `_filterBandi.preset` (mappa `'urgenti'` → `'urgenti10'`), sincronizza chip attivo nella UI, ri-renderizza da cache
- `Index.html`: chip "★ Salvati" aggiunto a `#newsFilters` e `#libriFilters`; preset `'salvati'` gestito in `renderNewsList2` e `renderLibriList` (filtra `n.salvato === true`)
- `Index.html`: `archiveItem` e `markItemRead` — `.closest` esteso con `.br-row` (correggeva bug silenzioso: le nuove card non venivano rimosse/marcate visualmente)
- `Styles.html`: classi `.br-act-save`, `.br-act-save-on`, `.br-act-save:hover`, `.br-act-save-on:hover`

### ✅ Sprint N10 (2026-05-05) — Detail overlay completo + Pannello Guida
- `Index.html`: `openDetail` esteso con `_CACHE_MAP` per tutti e 5 i tipi (`_cacheVideo`, `_cacheLibri`); `_PAGE_MAP` per navigazione fallback corretta
- `Index.html`: `_renderDetail_` — label tipo dinamica (`_TIPO_LBL`); meta grid adattiva (canale/editore/autore/anno per tipo); link label adattiva (`_LINK_LBL`); bottoni azione per tipo (libro senza Cestino; etichetta Visto/Ascoltato/Letto corretta)
- `Index.html`: `OC.openVideo` e `OC.openLibro` aggiunti all'API pubblica
- `Index.html`: `#oc-guida-overlay` + `#oc-guida-panel` — pannello slide-in con sezioni Navigazione, Ambiti, Ricerca, Azioni, Setup admin, Supporto; `OC.openGuida()` / `OC.closeGuida()`; `data-action="openGuida"` della sidebar ora funzionante
- `Styles.html`: CSS `#oc-guida-overlay`, `#oc-guida-panel`, `.guida-section`, `.guida-h3`, `.guida-list`

### ✅ Sprint N9 (2026-05-05) — Statistiche + fix export archivio
- `Index.html`: nuova `#page-stats` con `loadStatsPage()` (3 chiamate parallele: `getStats`, `getVideoListV42`, `getLibriListV42`) e `renderStatsPage()` — KPI grid 5 tipi, barre per ambito (news), top 5 tematiche podcast, info scanner
- `Index.html`: `exportArchivio()` riscritta — usa `_cacheArchivio` se disponibile (zero re-fetch), altrimenti scarica tutti e 5 i tipi; colonne CSV estese (autore/canale/serie)
- `Index.html`: `PAGE_TITLES.stats = 'Statistiche'`; dispatch `if (page==='stats') loadStatsPage()`
- `Styles.html`: classi `.st-kpi-grid`, `.st-kpi-card`, `.st-kpi-val`, `.st-kpi-label`, `.st-section-title`, `.st-ambiti`, `.st-amb-row`, `.st-bar-wrap`, `.st-bar`, `.st-info-grid`, `.st-info-card`

### ✅ Sprint N8 (2026-05-05) — Archivio: upgrade completo
- `Workflow_unified.js`: `_wfConfig_` esteso con casi `video` (foglio Podcast, StatoRecord text) e `libro` (foglio Pubblicazioni, Stato text) — abilita `restore()` per entrambi i tipi
- `Workflow_unified.js`: `getArchivedItems` estesa per `tipo='video'` (filtra VID* da Podcast) e `tipo='libro'` (legge Pubblicazioni); fix `podcast`: usa `Serie` e `DataPubblicazione` (colonne reali)
- `Index.html`: `#archivioFilters` — chip Video + Libri aggiunti; click handler esteso per `archivioFilters` con `_filterArchivioTipo`
- `Index.html`: `loadArchivio()` riscritta — 5 chiamate parallele, `_cacheArchivio`, `renderArchivio()` con filtro tipo
- `Index.html`: `_archivioCardHtml_()` — nuova funzione card `.br-row` con badge tipo colorato, badge fonte, link, bottone Ripristina; `renderArchivio()` applica filtro tipo su cache

### ✅ Sprint N7 (2026-05-05) — Pagina Ambito: Video + Libri
- `Addon_v42.js`: `getAmbitoDataV42` estesa con video (`getVideoListV42` filtrato per ambito) e libri (`getLibriListV42` filtrato per ambito) → payload `{news, bandi, podcast, video, libri}`
- `Index.html`: `#page-ambito` — KPI bar estesa da 3 a 5 contatori (aggiunto Video + Libri); aggiunte sezioni `#ambitoVideoList` e `#ambitoLibriList` con skeleton + empty state
- `Index.html`: `renderAmbito()` riscritta con helper `_fill_` generico; gestisce tutti e 5 i tipi usando i renderer già esistenti (`_videoCardHtml_`, `_libroCardHtml_`)
- `renderAmbitiCounters`: totale chip home include anche `a.video` e `a.libri`

### ✅ Sprint N6 (2026-05-05) — Ricerca Globale
- `Addon_v42.js`: `getGlobalSearchV42` estesa con video (foglio Podcast, VID*) e libri (foglio Pubblicazioni) → ritorna `{q, news, bandi, podcast, video, libri}`
- `Index.html`: nuova `#page-search` con barra ricerca inline + `id="searchResults"`; `loadSearch(q)` + `renderSearchResults(data)` + `_srGroup_()` helper; `OC.search(q)` riscritta per navigare a `search` e chiamare `loadSearch`; `PAGE_TITLES.search = 'Ricerca'`
- Risultati raggruppati per tipo (Bandi / News / Podcast / Video / Libri) con badge colorati e link diretti; header gruppo con etichetta + contatore pill
- `Styles.html`: classi `.sr-query-bar`, `.sr-hint`, `.sr-group`, `.sr-group-head`, `.sr-group-label`, `.sr-group-count`, `.sr-row`, `.sr-badge` (con varianti `.bando`, `.urgente`)
- Compatibile con hero search Home + global search Topbar (entrambi chiamano `OC.search()`)

### ✅ Sprint N5 (2026-05-05) — Home: rivista digitale
- `HomeView.html`: redesign completo — stats bar (5 pill bandi/news/podcast/video/libri); sezione "News segnalate" (8 righe); griglia "Podcast + Video" 2 colonne (4+4); sezione "Libri" (4 righe); ambiti compatti come chips con contatore
- `Index.html`: `renderHome` aggiornato per stats bar; nuove `renderVideoHome` e `renderLibriHome`; `hydrate` carica anche `getVideoListV42(4)` e `getLibriListV42(4)`; `renderAmbitiCounters` aggiornato per `.hamb-chip`
- `Styles.html`: classi `.home-stats-bar`, `.hstat`, `.home-pv-grid`, `.hamb-chip`, `.hamb-num`, `.hamb-name`, `.hamb-count`
