/**
 * ============================================================================
 *  Constants.gs — Single Source of Truth per costanti condivise OC
 * ============================================================================
 *  Sprint 1.1 (INT-4 · 2026-04-29)
 *  Autore: Silvano Straccini / Sinopia
 *
 *  Scopo: centralizzare in UN SOLO file tutte le costanti condivise tra
 *  backend GAS e frontend HTML. Sostituisce le 4 dichiarazioni duplicate
 *  precedentemente sparse in:
 *    - Sidebar.html        (nomi e colori CSS)
 *    - HomeView.html       (nomi, descrizioni, colori)
 *    - Navigation.html     (oggetto JS AMBITI)
 *    - Codice.js           (AMBITO_LABEL, AMBITO_COLOR)
 *
 *  REGOLA: se un nome/colore/descrizione di ambito cambia, si modifica
 *  qui e basta. Il frontend riceve i dati via getOcConstants() in fase
 *  di hydrate iniziale.
 *
 *  Per la migrazione progressiva, le costanti AMBITO_LABEL e AMBITO_COLOR
 *  restano disponibili come alias backward-compatible (vedi fondo file)
 *  finché tutti i punti di chiamata legacy in Codice.js non sono migrati.
 *
 * ============================================================================
 */

// ============================================================================
// AMBITI TEMATICI (5)
// ============================================================================

/**
 * Source of truth dei 5 ambiti tematici dell'Osservatorio Culturale.
 * Ogni ambito ha: id, num (etichetta breve), nome (titolo lungo),
 * nomeBreve (per badge/tag), descrizione, color (hex), colorCls (var CSS).
 */
// Sprint 1.3 (2026-05-01): rinomina ambiti per allineamento Matrix v1.0.2.
// Codici interni (id, color, colorCls, cssVar) INVARIATI per retrocompatibilita.
// Mappatura ambiti -> dimensioni Matrix:
//   01 -> D1 (Identita) + D8 parz (Audience/storytelling)
//   02 -> D7 (Accessibilita ampliata: fisica/cognitiva/sensoriale/linguistica)
//   03 -> D2+D3+D4+D5 (i fondamentali del mestiere museale)
//   04 -> D8 (Audience) + D10 (Welfare culturale)
//   05 -> D6 (Digital maturity) + D9 (Governance/strategia/fundraising)
var OC_AMBITI = [
  {
    id: 1, num: '01',
    nome:      'Identita e narrazione museale',
    nomeBreve: 'Identita',
    desc:      'Identita del museo, posizionamento strategico, marca istituzionale e narrazione contemporanea. Storytelling, branding museale e visione dinsieme.',
    matrixDims: ['D1','D8'],
    color:     '#6B5C9A',
    colorCls:  'a1',
    cssVar:    '--amb-1'
  },
  {
    id: 2, num: '02',
    nome:      'Inclusione e accessibilita',
    nomeBreve: 'Inclusione',
    desc:      'Accessibilita ampliata: fisica, cognitiva, sensoriale, linguistica. Easy-to-Read, percorsi tattili, sottotitolazione, mediazione plurilingue. Pubblici fragili e diritto culturale.',
    matrixDims: ['D7'],
    color:     '#3F7A5E',
    colorCls:  'a2',
    cssVar:    '--amb-2'
  },
  {
    id: 3, num: '03',
    nome:      'Programma, mostre e collezioni',
    nomeBreve: 'Programma',
    desc:      'Programma educativo, mostre temporanee, gestione collezioni, conservazione, ricerca scientifica, allestimenti permanenti e servizi al visitatore. I fondamentali del mestiere museale.',
    matrixDims: ['D2','D3','D4','D5'],
    color:     '#3C6A95',
    colorCls:  'a3',
    cssVar:    '--amb-3'
  },
  {
    id: 4, num: '04',
    nome:      'Comunita e welfare culturale',
    nomeBreve: 'Comunita',
    desc:      'Audience engagement, comunita locali, partecipazione, welfare culturale e impatto sociale. Programmi per pubblici fragili, partnership territoriali, rigenerazione.',
    matrixDims: ['D8','D10'],
    color:     '#9C6A36',
    colorCls:  'a4',
    cssVar:    '--amb-4'
  },
  {
    id: 5, num: '05',
    nome:      'Digital, AI e governance',
    nomeBreve: 'Digital & Gov',
    desc:      'Maturita digitale, AI applicata al patrimonio, dati e KPI, infrastruttura tecnologica, governance, partnership istituzionali, fundraising e sostenibilita economica.',
    matrixDims: ['D6','D9'],
    color:     '#4A7884',
    colorCls:  'a5',
    cssVar:    '--amb-5'
  }
];

/**
 * v4.24 — Mapping ambiti (1-5) <-> dimensioni Matrix (D1-D10), data-driven da OC_AMBITI.
 * ambitiFromDims('D7,D9') -> [2,5]   (ambiti che contengono almeno una di quelle dim)
 * dimsFromAmbiti([2,5])   -> ['D7','D6','D9']  (dim degli ambiti indicati)
 */
function ambitiFromDims(dimsCsv) {
  var dims = (typeof dimsCsv === 'string' ? dimsCsv.split(',') : (dimsCsv || []))
    .map(function(d){ return String(d).trim().toUpperCase(); }).filter(Boolean);
  if (!dims.length || typeof OC_AMBITI === 'undefined') return [];
  var out = [];
  OC_AMBITI.forEach(function(a){
    var hit = (a.matrixDims || []).some(function(d){ return dims.indexOf(String(d).toUpperCase()) >= 0; });
    if (hit) out.push(a.id);
  });
  return out;
}

function dimsFromAmbiti(ambiti) {
  ambiti = (ambiti || []).map(function(x){ return Number(x); });
  if (typeof OC_AMBITI === 'undefined') return [];
  var set = {};
  OC_AMBITI.forEach(function(a){
    if (ambiti.indexOf(a.id) >= 0) (a.matrixDims || []).forEach(function(d){ set[String(d).toUpperCase()] = true; });
  });
  return Object.keys(set);
}

// ============================================================================
// VERSIONE WEBAPP
// ============================================================================

var OC_VERSION = 'v4.66.0';
var OC_VERSION_DATE = '2026-12-25';
// v4.66.0 — Pagine di lettura per editoriale e notizia in evidenza (grafica OCS news), senza pop-up; foto
// dell'editoriale sempre presente; ultimo numero della rivista da sfogliare e scaricare; pagine di servizio uniformate.
// v4.65.5 — Notizia trend nel menu; editoriale della settimana; ritentativo; Haiku 5.5 con prova (spento).
// v4.65.4 — Notizia trend: voce di menu propria (crea, approva, rigenera). Editoriale mancante: ritentativo quotidiano.
// v4.65.4 — Editoriale: negli invii entra solo quello approvato della settimana (ciclo venerdì-giovedì), mai quello
// precedente. L'allert scatta anche quando manca. Il testo scritto a mano crea una nuova bozza senza sovrascrivere lo storico.
// v4.64.3 — OCS news, pagina Podcast e newsletter: durata dei podcast in ore e minuti (prima compariva in secondi, «3677»).
// v4.64.2 — I link delle email aspettano il riconoscimento dell'account prima di aprire la pagina.
// v4.64.1 — I link delle email (?goto=…) aprono la pagina giusta invece della Home; OCS news mostra un solo
// numero per settimana anche se nel foglio c'è una vecchia riga doppia.
// v4.64.0 — SEZIONE NEWS UNIFORMATA E OCS NEWS RIVISTA. News 7, OCS news e Archivio news hanno la stessa
// testata e le stesse linguette. OCS news: ultimo numero in evidenza, lettore nuovo (pagine o scorrimento),
// date in italiano, niente doppioni quando si rigenera. PDF leggibile: colore solo in testi e filetti, perché
// il convertitore di Google non stampa gli sfondi. Riquadro email ridisegnato. Home: prima scheda del carosello
// dedicata a OCS news. Telefono: larghezza corretta anche nel sito vero; «Lista» del Radar nasconde la mappa.
// v4.63.1 — HOME, RADAR BANDI E TELEFONO (solo interfaccia). Telefono: il menu chiuso non occupa più
// colonna (dalla v4.37.0 le regole desktop di ComponentsV5 scavalcavano quelle di Styles) e il pulsante
// di accesso resta dentro lo schermo. Home: segnaposto di caricamento, riquadri nascosti se i dati non
// arrivano, pausa del carosello, righe apribili da tastiera. Radar: ogni sezione si apre dall'inizio
// (scorre .main-content, non la finestra), date in italiano, importi leggibili, niente indirizzi web
// nei sommari. Prove: node tools/qa/test_bandi_testo.js (16).
// v4.63.0 — FONTI NORMATIVE DIRETTE per la sezione Norme (NormeCultura.js). Il job Norme legge prima
// le fonti della categoria «norme» del RegistroFonti (solo lui: non finiscono in News), poi le news.
// Fonti verificate il 09/12 (40+ feed provati col filtro reale; i feed MiC non esistono più): atti MiC
// e Art Bonus via Google News, Gazzetta Ufficiale Serie Generale. Filtro più SEVERO, non più largo:
// _NORME_ESCLUDI_ATTI_RE toglie interpelli, incarichi, graduatorie, mobilità, commissioni, nomine,
// nazionalità opere, allegati (e ora esclude davvero «inaugurazione»). Pausa automatica 3/7 giorni,
// tempo condiviso, UltimaScan nel registro. Strumenti admin (Impostazioni → Sistema): «Fonti norme ·
// anteprima/aggiungi», «Feed MiC morti · anteprima/sospendi/annulla» (stato sospesa, nessuna riga
// cancellata). Prove: node tools/qa/test_norme_fonti.js (47).
// v4.62.1 — rfConfronto (?diag=confronto, pagina pubblica) è ora davvero in sola lettura: non spegne
// più per qualche istante USE_REGISTRO_FONTI (uno scanner in corso poteva trovare 0 fonti; due
// confronti simultanei potevano lasciare il registro spento). Usa getFeedSources(tipo,
// {ignoraRegistro:true}). Lo «0 fonti» del confronto è atteso: il foglio FontiFeed è archiviato.
// v4.62.0 — CRUSCOTTO ATTIVITÀ del super admin (Impostazioni → Attività, CruscottoV5.html +
// Cruscotto_v1.js). Dati: superControlloSettimana() (SuperControllo_v1.js, sola lettura) e il
// nuovo foglio RegistroCron (una riga per giro del dispatcher). Foto serale alle 22
// (cruscottoFotoSerale) nel foglio CruscottoStorico, 8 settimane, più «Aggiorna ora». «Intervieni»
// con sole azioni reversibili, anteprima, conferma e registro CruscottoInterventi (Annulla):
// fonti ritesta/pausa a tempo/disattiva/sostituisci indirizzo verificato; job rilancia (mai
// sospesi o una tantum) e riattiva agente; scansione news/bandi/podcast. Messaggio unico serale
// (Telegram + email, 3-5 allarmi + link ?apri=cruscotto): i riepiloghi di routine (AGR, fonti
// strutturate, accessi OK, coda di revisione) passano da _ocMsgRoutine_; gli avvisi di problema
// restano immediati. OC_MSG_UNICO=off torna ai messaggi di prima. Seconda verifica di ogni
// allarme prima di mostrarlo (_cruApprofondisci_): job già ripresi → «Risolto»; errori divisi in
// quota/codice/tempo/rete; fonti rilette adesso (max 8 prove) e feed spostati cercati nel sito
// (<link rel=alternate>), con l'indirizzo nuovo precompilato. Ogni allarme ha «Verifica»,
// «Ipotesi di soluzione» e il pulsante consigliato in evidenza (anche nel messaggio serale).
// Menu admin: pulsante «Progettazione AI» (rosso ocra) che apre Progetti Sinopia
// (progettazioneLink, property OC_PROGETTAZIONE_URL) o la versione locale 127.0.0.1:8765.
// Prove: test_cruscotto.js (84), test_supercontrollo.js (58).
// v4.61.5 — fontiAggiungiBatchIstituzioni scrive nel RegistroFonti (categoria news), il registro
// letto dagli scanner: in v4.61.4 cercava il vecchio foglio FontiFeed, che non esiste più.
// v4.61.4 — Fonti delle istituzioni di riferimento (verifica dell'08/12/2026): tolti dallo scanner
// bandi gli indirizzi inesistenti di Federculture, Symbola e Fitzcarraldo (404); alternative di
// Bandi_v5 sui feed vivi; agenti: Fitzcarraldo «Ricerca» sul feed OCP, Symbola sul feed delle sole
// ricerche; tolto il podcast Symbola (404). Nuova fontiAggiungiBatchIstituzioni() (FontiReport.js),
// da eseguire una volta dall'editor: aggiunge a FontiFeed i feed mancanti (Symbola ricerche, ANCI
// Cultura e turismo e Piccoli comuni, OCP, Federculture Rapporto annuale), con dedup.
// v4.61.3 — Lettere rovinate da doppia codifica («ultrÃ», «lâ€™ultima», quadratini al posto
// dell'apostrofo): _ocRiparaTesto_ (TestoRiparo_v1.js) ricostruisce i byte UTF-8 e li rilegge.
// Applicata alla lettura dei feed, al salvataggio (saveItem), ai dati della pagina News e alla
// notizia in copertina. Pulizia del foglio Items dall'editor: riparaTestiNewsAnteprima (non
// scrive) → riparaTestiNewsApplica. Prove: node tools/qa/test_testo_riparo.js (31).
// v4.61.2 — News 7 e Archivio news sul foglio intero: prima la pagina riceveva solo le 500 news
// più recenti (tutte della settimana), così i conteggi di News 7 erano tagliati e l'archivio
// coincideva con l'ultima settimana. Ora getNewsSettimanaV1 dà tutta la settimana e
// getNewsArchivioV1 cerca sul server in tutte le news attive, a pagine da 50 (UltimiBandi.js),
// rispettando OC_ARCHIVIO_NEWS_ACCESSO anche lato server. Azioni minimali sulle news: «Utile» e
// «Salva» a vista, commenti, «Segna come letta» e (solo admin) Archivia/Cestina nel menu «⋯».
// Righe degli assi senza sovrapposizioni (colonna esplicita per «Leggi»).
// v4.64.4 — OCS news, «Da leggere e da ascoltare»: libri a rotazione (prima quelli mai usciti) e
// podcast recenti, solo audio, uno per serie. Esclusi i libri il cui link porta alla sola home page
// dell'editore: nascosti anche nei numeri già usciti (lettore subito, PDF dopo «Rifai il PDF»).
var OC_PRIVACY_VERSION = 'v1.2-2026-11'; // versione testo informativa/consenso (docs/INFORMATIVA_PRIVACY_SINOPIA.md)
var OC_VERSION_NOTES = `v4.66.0 (2026-12-25) — PAGINE DI LETTURA: editoriale e notizia in evidenza in pagine proprie con la grafica di OCS news; editoriale sempre con foto; ultimo numero della rivista da sfogliare e scaricare; pagine di servizio delle email uniformate. Non ancora pubblicata. | v4.65.5 (2026-12-25) — EDITORIALE E NOTIZIA TREND: negli invii entra solo l'editoriale approvato della settimana, con ritentativo se manca; pagina Notizia trend nel menu (crea, approva, rigenera); passaggio a Haiku 5.5 pronto ma spento, con prova di confronto.
v4.65.4 (2026-12-23) — PROMPT E RISPOSTE DEL MODELLO: segnaposto al posto dei valori d'esempio, modello Haiku da un solo punto, risposte a schema per libri da news e tendenze, registro dei token. Non ancora pubblicata. | v4.65.3 (2026-12-17) — DIGEST DEL GIOVEDÌ A TUTTI: l'invio ai profilati si ferma prima del limite di 6 minuti e riprende ogni ora, fino alle 18, da chi non l'ha ancora ricevuto, senza doppioni; le sezioni uguali per tutti si preparano una volta sola. | v4.65.2 (2026-12-16) — SICUREZZA: aggiungere, spegnere, cancellare e scansionare le fonti è ora riservato alla redazione. | v4.65.1 (2026-12-16) — SICUREZZA: le connessioni alle fonti verificano i certificati; alcune funzioni di servizio sulle fonti sono ora riservate alla redazione. | v4.65.0 (2026-12-16) — OCS NEWS, NUOVA GRAFICA: sommario di copertina con i numeri di pagina, foto a tutta larghezza, notizie senza foto con il titolo in grande sul colore dell'asse, libri e podcast più leggibili, quarta di copertina con le fonti del numero; i numeri precedenti si scelgono dalle copertine. Il PDF segue la stessa impaginazione. | v4.64.7 (2026-12-14) — PODCAST: i feed con i titoli racchiusi in CDATA (es. Rai Radio3 Wikiradio) venivano letti come vuoti e segnati NON_RSS; ora le puntate si estraggono correttamente. | v4.64.6 (2026-12-14) — FONTI VIDEO E PIANIFICATORE: corretti gli indirizzi di 11 canali YouTube che non esistevano (Museo Nazionale Romano, Galleria Borghese, MANN, Palazzo Grassi, Fondazione Prada, Compagnia di San Paolo, Fondazione LIA, FAI, Touring Club, Scuola del Patrimonio, Federculture) e aggiunti Pirelli HangarBicocca, OGR Torino, GNAMC e Castello di Rivoli come fonti video; sospesi 27 doppioni e una riga che non era il MoMA. Lo scanner video ritenta una volta quando YouTube risponde 503. Tolti dal pianificatore due job una tantum che giravano ogni ora a vuoto. Nuova diagnosi di un feed dall'editor (diagFeed). | v4.64.5 (2026-12-14) — SCOUT FONTI: le decisioni sulle fonti candidate non creano più doppioni nel registro (controllo dell'indirizzo prima di scrivere, colonna «Importata» separata dalla data di decisione, fonti bandi indirizzate al Radar Bandi, avviso Telegram se una scrittura non resta nel foglio). | v4.62.0 (2026-12-08) — CRUSCOTTO ATTIVITÀ: nuova scheda Impostazioni → Attività, solo per il super admin. Ogni allarme viene ricontrollato prima di essere mostrato e porta «Verifica», «Ipotesi di soluzione» e il pulsante consigliato in evidenza. Nel menu degli amministratori c'è il pulsante «Progettazione AI», che apre la piattaforma Progetti Sinopia. Riepiloga pianificatore, fonti e contenuti nuovi della settimana con semafori, allarmi e storico di 8 settimane (foto ogni sera alle 22, oppure «Aggiorna ora»). Il pulsante «Intervieni» propone solo azioni reversibili (ritestare, mettere in pausa, disattivare o sostituire l'indirizzo di una fonte; rilanciare un job; riattivare un agente; lanciare una scansione), con anteprima, conferma e annullamento. Un solo messaggio serale riassume la giornata; gli avvisi urgenti restano immediati. | v4.61.5 (2026-12-08) — Fonti delle istituzioni: l'aggiunta dei nuovi feed scrive nel RegistroFonti. | v4.61.4 (2026-12-08) — FONTI ISTITUZIONALI: tolti gli indirizzi inesistenti di Federculture, Symbola e Fitzcarraldo; nuovi feed per le ricerche Symbola, ANCI Cultura e turismo e Piccoli comuni, Osservatorio Culturale del Piemonte e Rapporto annuale Federculture. | v4.61.1 (2026-12-03) — News 7 e menu, rifiniture: sommari d'apertura giustificati con la sillabazione italiana; colonne degli assi allineate (i due assi di ogni riga finiscono insieme, piedi «Vedi tutte» sulla stessa linea). Menu: quando il gruppo News si apre, News 7, OCS news e Archivio news compaiono come schede distinte sotto un filetto, la scheda attiva piena. | v4.61.0 (2026-12-03) — SEZIONE NEWS RIORGANIZZATA. (1) «News 7»: la sezione si apre con la notizia trend della settimana a foto piena (come la copertina di OCS news), poi un indice degli assi e le news degli ultimi 7 giorni divise nei 6 assi di OCS news, ciascuno con la sua fascia colore, la notizia d'apertura con titolo grande e citazione, altre 4 news e il pulsante «Vedi tutte» che apre l'archivio filtrato. «Mostre» è una sottocategoria di Programma, mostre e collezioni (riconosciuta dal testo), accanto alla sua categoria e senza doppioni. (2) «Archivio news»: tutte le news attive con i filtri di sempre (parola, asse, compresi Mostre e Altre news, periodo, ordine, esporta). Aperto a tutti; la proprietà OC_ARCHIVIO_NEWS_ACCESSO (tutti | registrati | premium) permetterà di riservarlo. (3) Menu: la voce News diventa un gruppo con News 7, OCS news e Archivio news, che si apre entrando nella sezione e si chiude uscendo. Prove: tools/qa/test_news7.js. | v4.60.3 (2026-12-03) — AREA UTENTI: l'elenco degli utenti tornava vuoto («Nessun utente») dal 26/11. Causa: le colonne privacy aggiunte al foglio Utenti con la v4.58 contengono date vere, e Apps Script non consegna al browser una risposta che contiene date; ora l'elenco converte le date in testo prima di inviarlo. Nuova colonna «Privacy» nella tabella utenti (autorizzata con data, da autorizzare con il numero di solleciti, non richiesta per admin ed editor), filtro «Privacy autorizzata / da autorizzare» e due contatori. La privacy si spunta sempre a mano nel foglio Utenti (colonna PrivacyOK). Prove: tools/qa/test_utenti_privacy.js. | v4.60.2 (2026-11-30) — COMMENTI: il pulsante di moderazione resta sempre visibile al moderatore («Moderazione commenti» quando non c'e' nulla in attesa), cosi' si possono rimuovere o correggere le risposte anche dei commenti gia' pubblicati; nome visibile precompilato con nome e cognome dall'email; colore del pulsante su token (niente bianco puro). Emersi dal collaudo del 30/11 con interruttore 'titolare'. | v4.60.1 (2026-11-30) — CONSULENZA GRATUITA: la voce del menu laterale passa da «Vista generale» a «Strumenti di analisi» con il nome «Consulenza gratuita» (stesso collegamento alla pagina). Pagina ridisegnata con i token V5 (niente colori fissi né angoli arrotondati): intestazione editoriale, i due percorsi affiancati con i passi di ciascuno, destinatari in griglia, collegamenti a contatti e privacy. Testi invariati nella sostanza. | v4.60.0 (2026-11-30) — COMMENTI DEI LETTORI (Commenti_v1.js + CommentiV5.html): commenti su editoriale e news con MODERAZIONE PREVENTIVA (nascono in attesa, visibili solo dopo l'approvazione del titolare o di un admin). Commenta solo chi ha una sessione (email dalla sessione, mai mostrata); con l'interruttore acceso leggono tutti. Risposta della redazione visibile sotto il commento. Avviso Telegram per ogni nuovo commento. Coda di moderazione dal pulsante «commenti da moderare». Limiti: 10-1500 caratteri, 5 al giorno, 2 minuti tra un invio e l'altro. Diritto all'oblio esteso al foglio CommentiLettori; informativa aggiornata (punto 10). Interruttore OC_COMMENTI_ATTIVA (comTitolare / comOn / comOff dall'editor), parte SPENTO. Prove: tools/qa/test_commenti.js. | v4.59.0 (2026-11-30) — JOB PIANIFICATI CHE NON ARRIVAVANO IN FONDO (incidente del 30/11: la scansione fonti delle 5 superava i 6 minuti di Google, il controllo delle fonti silenti non partiva mai e il monitor regionale saltava). (1) TEMPO CONDIVISO: nuova misura unica del tempo rimasto all'esecuzione (ocTempoRimanenteMs), usata dal dispatcher e dalla scansione fonti al posto dei cronometri separati. (2) RECUPERO VERO DEI JOB: un job parte solo se restano almeno 90 secondi; quelli che non partono vengono annotati (OC_CRON_PENDENTI) e ripresi per primi all'ora successiva, entro 3 ore. Se Google interrompe un job, alla volta dopo viene segnalato per nome (registro + Telegram) e i job rimasti dietro di lui ripartono; il job interrotto non viene ripetuto da solo. (3) SCANSIONE FONTI: il controllo delle fonti silenti passa prima dei feed PNRR lenti; ogni feed controlla il tempo rimasto; si convertono solo le 30 voci usate (prima tutte: 393 e 659 per Italia Domani); l'elenco dei bandi già noti legge solo la colonna degli indirizzi. (4) FEED CHE NON RISPONDONO: pausa automatica di 3 giorni (errore di rete) o 7 giorni (404/410), poi nuovo tentativo da solo; MiC Avvisi spento (il sito non pubblica più il feed). (5) ORARI: agrRunOggi dalle 5 alle 13, scApplicaDecisioni dalle 6 all'1, prima scansione RSS bandi dalle 6 alle 2. Prove: tools/qa/test_cron_dispatcher.js, tools/qa/test_fas_fonti.js. | v4.58.2 (2026-11-26) — PrivacyOK spuntato una sola volta (job ocPrivacyStoriciUnaTantum) a tutti gli utenti attivi storici, con data e nota «iscritto storico» e registrazione nel log consensi. | v4.58.1 (2026-11-26) — anche il modulo di accesso della grafica classica usa entraORegistrati: gli utenti in attesa (pending) entrano da qualunque punto. | v4.58.0 (2026-11-26) — CONTROLLO ACCESSI E PRIVACY UTENTI (AccessiControllo_v1.js): (1) registro AccessiLog di ogni richiesta di accesso (30 giorni); (2) ogni mattina alle 7 email (e Telegram) «Accessi OK / da controllare»: login aperto, quota email, utenti attivi che possono entrare, esiti e entrate delle ultime 24 ore; (3) foglio Utenti con colonne PrivacyOK (casella spuntabile a mano), PrivacyData, PrivacySolleciti, PrivacyUltimoSollecito, riempite anche in automatico (consenso all'ingresso, pagina preferenze); (4) solleciti privacy automatici, SPENTI finché OC_SOLLECITI_PRIVACY non vale on/anteprima: 2 solleciti a 7 giorni, poi stato «scollegato» (rientro dal riquadro Entra con la spunta). | v4.57.4 (2026-11-26) — ACCESSO SENZA BLOCCHI: il riquadro «Entra» ora fa davvero login = registrazione (entraORegistrati). Gli utenti già attivi entrano senza spuntare di nuovo l'informativa; chi è già iscritto (newsletter, preferenze privacy, prenotazioni) o in attesa viene attivato come lettore senza ripetere il consenso; solo gli indirizzi nuovi devono spuntare l'informativa (verificata anche lato server). Prima i nuovi ricevevano «Non riusciamo a registrarti ora». Niente email di benvenuto in più: parte solo il link di accesso (risparmio quota). | v4.57.3 (2026-11-23) — CORREZIONI da verifica flussi (sola lettura): (1) ACCESSO — quando l'invio dell'email di accesso non riesce (quota Gmail giornaliera esaurita), il login non dichiara più "link inviato": il lettore ora vede un messaggio chiaro invece di aspettare un'email che non arriva. (2) NEWSLETTER, prestazioni — la foto della "notizia della settimana" (trend + og:image della fonte) viene recuperata UNA sola volta per invio e messa in cache, non più una volta per ogni destinatario: su liste grandi evita il rischio di superare il limite di 6 minuti di Apps Script. (3) Ritocchi digest: il titolo di sezione del mix mostra di nuovo il conteggio (bandi, media, norme…); le "notizie in breve" non si svuotano più quando la notizia in evidenza è priva di URL. Nessuna modifica al digest Matrix. | v4.57.2 (2026-11-19) — GRAFICA v5 PER TUTTI: la shell nuova (sidebar e home v5) ora è attiva per tutti gli utenti. Prima era agganciata a Session.getActiveUser(), vuoto sul deploy anonimo, quindi non si attivava mai in produzione e tutti vedevano il tema classico («grafica vecchia»). Ora v5 è il default; ?v5=0 forza il tema classico. | v4.57.1 (2026-11-19) — NEWSLETTER, immagini: foto solo sull'editoriale (apertura) e sulla notizia della settimana (og:image della fonte); il resto resta senza immagini. Le foto su Google Drive ora usano la forma lh3.googleusercontent.com (Gmail le carica, mentre bloccava i link drive.google.com/thumbnail). Piede senza logo-immagine (marchio testuale). Corretto un bug della data nella notizia in evidenza. | v4.57.0 (2026-11-19) — NEWSLETTER «Traiettorie sottotraccia», veste «rivista contemporanea» (digest lettori e profilati): l'editoriale con la sua foto è ora il PRIMO elemento del numero (apertura a tutta colonna), non più un richiamo in coda. Masthead più forte (etichetta + data, filetto, titolo in grazie grande su due righe, tagline). Occhielli d'ambito come etichette colore piene, titoli delle notizie più grandi, filetti di sezione più marcati. Il richiamo a OCS news chiude il numero prima del piede. Impianto email-safe (tabelle, CSS inline). Il digest Matrix resta invariato. | v4.56.0 (2026-11-12) — COMUNICAZIONE SPECIALE: riquadro riutilizzabile in fondo a newsletter e digest, gestito dal foglio ComunicazioniSpeciali (canali, pubblico, date), personalizzato per destinatario; prima uscita: avviso privacy con link alle preferenze (newsletter del 16/11 e digest della settimana, solo a chi non ha ancora scelto). CONTROLLO INDIRIZZI: rapporto su MailingList, Utenti, ContactsMatrix, CRM_Leads, RichiestePrenotazione (formato, refusi di dominio, duplicati, disiscritti ancora attivi, ruoli admin/editor non previsti, formule nelle celle, indirizzi di prova, iscritti non confermati, Matrix senza consenso); correzioni sicure e dei refusi noti da editor o ?op=indirizziApply. Funzioni da editor: rinnovaPasswordAdminEditor, attiva/disattivaInvioRegolarizzazione. | v4.55.1 (2026-11-12) — Manutenzione Proprietà script: pulizia delle bozze newsletter vecchie (inviate >7 gg, ferme >30 gg; mai quelle con invio da completare né la più recente) da editor o ?op=bozzePulisciDry/Apply; impostaChiaveEndpoint() crea la chiave OC_ENDPOINT_KEY dall editor. | v4.55.0 (2026-11-11) — PRIVACY (stress test GDPR): funzioni che esponevano dati personali chiuse (elenco utenti, coda digest, identità, CRM, avvii di invio); accesso doPost via email limitato al ruolo lettore; chiave endpoint configurabile (OC_ENDPOINT_KEY); limiti anti-abuso su login, contatti, report Matrix; caselle di consenso mai preselezionate; newsletter con consenso separato e doppio opt-in effettivo per le nuove iscrizioni; consensi distinti (newsletter, contenuti personalizzati, proposte commerciali) con pagina «Le tue preferenze privacy» e prova nel ConsensiLog; iscritti esistenti invariati fino alla regolarizzazione (mail dedicata, invio solo su abilitazione); invii a freddo (outreach, ROC, LS3) sospesi; informativa aggiornata (v1.2); scarica/cancella i miei dati dalla pagina Privacy; cancellazione estesa a tutti i fogli; conservazione con anteprima (cancellazione solo su abilitazione); dati ridotti verso Telegram e nei log. | v4.54.0 (2026-11-10) — SICUREZZA EDITORIALE: se l'editoriale della settimana non è approvato, non esce negli invii (newsletter e digest usano solo l'editoriale approvato) e l'admin riceve un allert (Telegram + email) prima dell'invio, in tempo per approvarlo. Nella pagina di autorizzazione dell'invio newsletter compare un avviso chiaro («editoriale non approvato: la newsletter parte senza editoriale; approvalo prima per includerlo»). Nella schermata di gestione dell'editoriale (Approfondimento) la bozza non approvata è sempre mostrata, con nota che non uscirà finché non viene approvata. Nessun editoriale non approvato viene inviato in silenzio. | v4.53.0 (2026-11-09) — Newsletter «Traiettorie sottotraccia» (lettori e digest profilati) ridisegnata su fondo bianco, stile editoriale: testata col nome in grazie e sottotitolo del mix (notizie · bandi · podcast), riquadro elegante che promuove OCS news con il monogramma «O» + punto sinopia, «la notizia della settimana», editoriale come richiamo breve che rimanda al sito, «notizie in breve» per ambito, piede con il logo OCS reale e l'invito all'Osservatorio. Anche il mix (bandi, podcast/video/libri, norme, segnalazioni) usa ora righe compatte in grazie coerenti con le «notizie in breve» (niente più blocco-data dei bandi). Il digest Matrix resta invariato. In home il segno dell'inserto OCS news usa ora il monogramma «O» + punto sinopia. | v4.52.0 (2026-11-08) — OCS news, ARCHIVIO numeri arretrati: ogni numero viene salvato (snapshot + PDF) e compare in un elenco per data nella pagina, aggiornato ogni lunedi alle 08:00 da un nuovo job automatico. Gli utenti sfogliano e scaricano i numeri; solo admin possono eliminare o rigenerare (la rigenerazione riapplica la grafica attuale). | v4.51.3 (2026-11-08) — OCS news, PDF: tutti i titoli (copertina, titoli per asse, risorse correlate, libri, podcast) sono ora link cliccabili con URL assoluto, oltre al link «leggi l'articolo» e alle Note legali. | v4.51.2 (2026-11-08) — OCS news, testo e grafica: corretto l'introduzione (pagina, rivista e PDF) — le notizie NON sono riscritte, sono selezionate e sintetizzate e per ciascuna vale la fonte originale; l'unico testo redazionale è l'editoriale. Ultima facciata: ora chiarisce che è un estratto del portale, non un prodotto editoriale autonomo, con link alle Note legali e privacy. PDF: più foto reali (tetto alzato), penultima pagina «Da leggere & da ascoltare» con i titoli grandi «a metà nel box» e sezioni su fasce colorate. | v4.51.1 (2026-11-08) — OCS news, rifinitura grafica: segno a filetti (due righe + punto sinopia) al posto dei cerchi, in copertina, testatine e box home. Copertina con foto a piena facciata e la scritta OCS bianca sovrapposta. Facciata per asse più graficizzata: fascia colore dell'asse, foto grande, capolettera, citazione estratta. Ultima facciata ora sempre completa (colophon con marchio, assi e data). Il PDF scaricato ha la stessa impaginazione della rivista (HTML→PDF, foto inline, fasce colore, piede). | v4.51.0 (2026-11-08) — OCS news, restyling editoriale: la voce di menu e la testata diventano «OCS news» (sottotitolo «notizie della settimana»). Copertina nuova (niente foto a tutto schermo): marchio OCS news a filetti, foto dell'editoriale e fascia bianca con i sei assi e le anticipazioni. Una facciata per ciascun asse con una notizia (Italia o Mondo), foto con credito, nostro testo esteso, fonte citata con link e piede «Altre risorse su questo asse». In home il blocco OCS news è un box arrotondato con segno grafico (cerchi concentrici) e invito a sfogliare. | v4.50.1 (2026-11-07) — GIORNALE, correzioni: il PDF ora è condiviso (link con accesso in lettura), quindi si scarica anche per chi non è il proprietario; il bottone Scarica PDF offre un link diretto se il browser blocca il popup; il flipbook attende l'arrivo della libreria prima di ripiegare sullo scorrimento. | v4.50.0 (2026-11-06) — IL GIORNALE DELLA SETTIMANA: nuova rivista che impagina le news degli ultimi 7 giorni, riassunte e con le loro foto (recuperate al volo, segnaposto quando mancano), divise per sezione tematica e per provenienza Italia/Europa/Mondo. Versione sfogliabile (flipbook) e PDF scaricabile. Voce di menu "Il Giornale" dietro l'interruttore OC_GIORNALE_ATTIVA (off | titolare | on, parte spento). | v4.49.0 (2026-11-06) — REAZIONI SULLE NEWS (livello A): sotto ogni scheda news due reazioni rapide a pollice — Approvo e Dissento — con conteggio pubblico ma anonimo (si vede quanti, non chi). Una sola reazione per persona per notizia (ri-clic la cambia o la toglie). Nuova sezione "Le mie reazioni" in "La tua area". Nuovo foglio ReazioniNews, dietro l'interruttore OC_REAZIONI_ATTIVA (off | titolare | on, parte spento); incluso in "dimentica i miei dati". Riusa l'infrastruttura di "La mia raccolta". | v4.48.0 (2026-11-06) — AZIONI A ICONE: nelle schede (news, bandi, podcast, video, libri) il menu a tre puntini è sostituito da icone visibili in fila — Letto (✓), Raccolta/Salva (☆/★), Archivia e Cestina (solo admin). Ogni icona ha tooltip e aria-label testuale per l'accessibilità e un'area di tocco ampia. La stella della raccolta diventa piena quando il contenuto è in raccolta. | v4.47.0 (2026-11-06) — LA MIA RACCOLTA: raccolta personale di news, bandi, podcast, video, libri e norme (foglio LaMiaRaccolta con copia dei campi), gestione singola e multipla, cestino 30 giorni, tutto dietro OC_RACCOLTA_ATTIVA (off | titolare | on, parte spento). Le protezioni della vecchia casella Salvato (cancello, Radar, file ARCHIVIO) valgono anche per i contenuti in raccolta; a interruttore «on» la casella non si scrive più. Profilo: un solo pannello a discesa in La tua area, stile V5 per tutti, via la schermata a tempo. Informativa v1.1. | v4.46.7 (2026-11-05) — RIPRISTINO: @1081-@1086 erano state pubblicate di nuovo dalla copia vecchia (codice di agosto v4.28.47 etichettato v4.46.3); torna il codice v4.46.6 con in più le modifiche di quella sessione: gate AI (punteggio < 2 scartato) su podcast e video, niente più salto bisettimanale delle fonti podcast di priorità 2, seconda scansione podcast+video alle 14. DIGEST DEL GIOVEDÌ: il compositore con la regola nuova è collegato all'invio vero dei profilati e dei Matrix dietro l'interruttore OC_DC_INVIO (parte SPENTO: finché è spento parte il digest di prima); chi non ha un digest composto da almeno 10 contenuti riceve quello di prima; i contenuti inviati entrano nel registro DigestInviati e non tornano più; impaginazione v5 con link di disiscrizione; prova ?op=dcProva&dest=N che invia solo al titolare. | v4.46.6 (2026-11-03) — Compositore digest (solo simulazione): la stessa notizia presente più volte nel foglio (link diversi) entra una volta sola; titoli con articoli spagnoli/francesi/tedeschi (los, las, les, des, und…) non passano più per italiani. | v4.46.5 (2026-11-03) — Compositore digest (solo simulazione): la lingua italiana si decide dal titolo (il sommario AI è in italiano anche per articoli stranieri); tolta la parola ambigua «ingressi» da Servizi al visitatore. | v4.46.4 (2026-11-03) — Compositore digest (solo simulazione), dopo la prima simulazione reale: parole chiave confrontate senza accenti + dizionario ampliato per Identità e marca e Servizi al visitatore; tematica solo con parola chiave nel titolo e argomento culturale; prima i contenuti in italiano (lingua decisa dal titolo), riempimento solo italiano e culturale; esclusi appalti di lavori, gare estere non di finanziamento e concorsi per assunzioni; con 5+ tematiche 2 per tema, mai oltre 15; nel modo globale scelgono prima i Matrix e i profilati con tematiche. | v4.46.3 (2026-11-03) — RIPRISTINO: la produzione @1070-@1071 era stata pubblicata da una copia vecchia del codice (v4.28.47 + import scout); torna il codice v4.46.2 con in più ScoutImportOnce.js e op scoutImport20261102. | v4.46.2 (2026-11-02) — Digest profilati e MuseMu Matrix: invio spostato dal martedì alle 7:30 al giovedì alle 8:00; supercontrollo spostato a giovedì 6:00 e ora simula tutti i destinatari reali (non più un campione), con tabella per destinatario nel rapporto email. Nuovo compositore dei digest (DigestComposer_v1.js) con la regola per tematiche della mia area / Matrix (3-4 contenuti per tema, news prima, totale 10-15, niente riuso), per ora solo in simulazione: op dcSimula (&modo=globale|persona, &email=1). | v4.46.1 (2026-10-31) — Segnalazioni: eliminazione singola e multipla come le Norme (selezione, seleziona tutte, elimina selezionate; stato eliminata, recuperabile); moderazione solo nella pagina Segnalazioni (tolto il rimando dalle Impostazioni). | v4.46.0 (2026-10-31) — Segnalazioni: area redazione nella pagina Segnalazioni (solo admin ed editor) con conteggi per stato, approva e pubblica, rifiuta, ritira, ripubblica, cancella e nuova segnalazione con pubblicazione immediata; avviso email e Telegram alla redazione per ogni segnalazione degli utenti; ritiro e cancellazione nascondono anche la news collegata; fix Ripubblica. Impostazioni: la scheda Segnalazioni diventa Trend in evidenza. | v4.45.1 (2026-10-31) — FIX menu Segnalazioni: la pagina restava vuota perché il suo blocco di codice non vedeva gli helper $, esc e hasGAS (errore "$ is not defined"). | v4.45.0 (2026-10-31) — Digest dei profilati e digest MuseMu Matrix in veste v5 (DigestV5.js), guscio comune con la newsletter (testata con logo, piede con preferenze e disiscrizione leggibili); disiscrizione della newsletter del lunedi spostata nel piede; op dgProva. FOCUS EDITORIALE: news prima dei bandi in newsletter, digest, editor bozza, titolo pagina e testi (registrazione, outreach, ruoli, privacy). Ritorno ai modelli precedenti con OC_NL_V5=off. | v4.44.0 (2026-10-31) — Newsletter del lunedì in veste v5 «Graticcio» (NewsletterV5.js): testata compatta, sommario del numero, approfondimento, notizia della settimana, bandi con blocco data, notizie con apertura, sezione unica da ascoltare/guardare/leggere, versione telefono. Ritorno al modello precedente con OC_NL_V5=off. | v4.43.0 (2026-10-31) — Libri potenziati: le news dedicate a un libro (cultura, musei, turismo, rigenerazione) vengono spostate nei Libri da Claude (LibriDaNews_v1.js, op libriDaNewsDry/Apply, cron libriDaNewsRun sospeso fino ad abilitazione); 5 fonti editori/rubriche libri con RSS vivo (op fontiEditoriApply); ricerca Open Library per 12 case editrici specializzate senza feed. | v4.42.0 (2026-10-31) — Norme: manutenzione per admin ed editor (selezione, eliminazione singola e multipla; Stato=eliminato, non reinserite dall'auto-popolamento). | v4.41.0 (2026-10-29) — Chi siamo: riquadro "Il nostro metodo" con PDF caricato dal PC (Impostazioni > Configurazione > Import dati), salvato in Drive OC_ChiSiamo_Metodo; riattivati scout fonti, regione bandi e tier fonti. | v4.40.2 (2026-10-29) — Nuovi op ?op=jobAbilita|jobDisabilita&fn=<job>: riattivano un singolo agente sospeso (property OC_JOB_ABILITATI) senza passare dall'editor. | v4.40.1 (2026-10-29) — Trend: se Claude non risponde (es. limite API esaurito) la proposta salta il giro invece di ripiegare sullo score; motivoSkip esplicito. | v4.35.7 (2026-10-23) — Home v5: striscia numeri spostata in cima (prima riga), sequenza Fonti, News, Bandi, Urgenti, Nuovi oggi; retino del carosello ricolorato (blu + arancio dai colori del logo OCS, diverso dal rosso+blu). | v4.35.6 (2026-10-23) — Carosello spostato subito sotto la notizia della settimana (prima delle colonne News/Bandi), porte riunite in un'unica griglia; aggiunto retino leggerissimo (crosshatch) nei colori del logo OCS (rosso + blu) sul rettangolo. | v4.35.5 (2026-10-23) — Home v5: reintrodotto il carosello "In evidenza" come rettangolo full-width elegante tra le colonne News/Bandi e Segnalazioni/Libri; 3 slide (MuseMu Matrix, PSPP, Consulenza gratuita) con rotazione automatica 8s e puntini, CTA ai rispettivi flussi (matrix / prenotaConsulenza). | v4.35.4 (2026-10-23) — "I miei contenuti" spostato dalla sidebar al menu utente in topbar (voce con lucchetto, prima di Esci). Nuova voce "Consulenza" in Vista generale (sotto Chi siamo) che apre il flusso consulenza gratuita gia sviluppato (OC.prenotaConsulenza). | v4.35.3 (2026-10-23) — Sidebar: gruppo Sezioni come lista piatta con tutte le risorse nella sequenza richiesta (News, Bandi, Lavoro cultura, Video, Podcast, Social Wall, Libri e pubblicazioni, Norme, Segnalazioni, Capitali e candidature); rimosso l'accordion "Altre fonti" (le sue voci ora in piano). Ambiti tematici resta a discesa chiuso, apribile dalla freccetta. | v4.35.2 (2026-10-23) — Diagnostica e override immagine notizia trend: ?k=<chiave>&op=trendImgDiag (mostra ev + risultato estrazione og:image), ?op=trendImgSet&img=URL (imposta manualmente l'immagine della trend corrente, utile se la fonte blocca il fetch lato server, es. Cloudflare). | v4.35.1 (2026-10-23) — Fix immagine Notizia della settimana: _extractOgImage_ con match robusto (attributi in qualunque ordine property/name/itemprop, data-rh dei siti SPA come ArtForum, og:image:secure_url/url + twitter:image, scan 150K, Accept html); getTrendInEvidenza ri-tenta una volta (OGVER) cosi la trend gia pubblicata recupera l'immagine. | v4.35.0 (2026-10-23) — HOME v5: News prima di Bandi (sidebar Sezioni e colonne home: in alto a sinistra News, a destra Bandi). Nuovo blocco full-width "La notizia della settimana" sotto l'editoriale, con immagine (og:image della fonte, estratta una tantum e messa in cache in OC_TREND_EVIDENZA, fallback pigmento) + titolo, fonte/data e link. getTrendInEvidenza arricchito; _extractOgImage_ al publish. | v4.34.1 (2026-10-21) — Sidebar v5 ristilata come il modello: rimosse le icone dalle voci, righe a filetto, voce attiva con tacca vermiglione a sinistra (niente piu' sfondo pieno accent-soft); card strumenti (profilo/matrix) restano bordate senza icona; ambiti tengono il pallino d'ambito. Solo override in ComponentsV5 (flag v5). | v4.34.0 (2026-10-21) — Topbar e footer v5 (override CSS solo nel flag, ComponentsV5; markup condiviso non toccato): tacca d'accento sotto la topbar, breadcrumb pagina in serif; footer ancorato al filetto nero come la riga dei numeri, non piu' card arrotondata. | v4.33.1 (2026-10-21) — Retino sidebar reso visibile (prima opacity:1 + 7%, impercettibile): ora opacity .72 + retino diagonale 14% + lucchetto. Lo stato bloccato si vede solo da vero ospite (setUser('guest') aggiunge .nav-locked). | v4.33.0 (2026-10-21) — SIDEBAR v5: tutte le risorse sempre visibili; le riservate in stato RETINATO (retino + lucchetto, non cliccabili) per l'ospite e attive dopo l'accesso (ComponentsV5, solo flag v5). Gruppo Ambiti tematici spostato in fondo. Tra le sezioni resta aperta all'ospite solo News: rimossi bandi e segnalazioni da _GUEST_PAGES (in home restano come anteprima-vetrina, il click porta al gate). | v4.32.1 (2026-10-21) — FIX Home v5 invisibile: il root di HomeViewV5 aveva class="page hv5" senza "active" (.page{display:none}, .page.active{display:block}) quindi l'intera home restava nascosta e si vedeva solo il footer; ripristinato class="page active hv5". | v4.32.0 (2026-10-21) — HOME v5 "Graticcio" (solo OC_UI_V5_USERS, flag file HomeViewV5.html): editoriale a fascia longitudinale (titolo+incipit sulla foto, fallback pigmento), quattro porte in due colonne (Bandi/News/Segnalazioni/Libri), numeri in fondo (urgenti<=7gg, bandi attivi, nuovi oggi, news, fonti) dai dati reali del payload home. Nessuna foto/logo e niente geo-chip nei bandi della home (kick = tipo+settore). Innesto non invasivo: include ternario + 3 guard in renderHome/renderUltimiBandiHome/renderLibriHome che delegano a window.HV5; home classica invariata per gli altri utenti. | v4.31.0 (2026-10-20) — PIPELINE FONTI → BANDI, Fase B: INGRESSO UNICO (Ingest.js). Tutti i canali che scrivono bandi (RSS, TED/PNRR/OpenCoesione/CKAN/BDNCP/SEDIA/Lombardia/GU, regioni, GAL, scanner v5, inserimento manuale) passano da ingestAppendRiga: gate di contenuto per tutti, dedup per URL normalizzato e per impronta titolo+ente+scadenza qualunque sia il canale, campi di ciclo di vita completati, contatori per canale nel foglio PipelineLog (ingest:RSS, ingest:FAS, ...). Interruttore OC_INGEST_V2=off (torna ad appendRow). ?op=ingestStato. BandiUnify.js (migrazione one-shot esaurita) spostato in legacy/; rami morti dichiarati @deprecated. | v4.30.0 (2026-10-20) — PIPELINE FONTI → BANDI, Fase A (vedi tools/qa/Flusso-Fonti-Bandi-OCS-2026-10-20.pdf): R1 lo scanner RSS schedulato non scriveva mai lo stato della fonte (UltimaScan ferma al 31/07, rotazione sempre sulle stesse 45 fonti, fonti morte mai disattivate): riga trovata per ID; R2 l indicatore Ultimo aggiornamento leggeva la colonna ID al posto di DataRilevamento (sempre vuoto): ora mostra la data dell ultimo bando rilevato e le fonti controllate oggi; I8 la purge degli archiviati non ripiega piu su DataRilevamento (poteva cancellare la notte stessa un bando appena archiviato) e tutti gli archiviatori scrivono DataArchiviazione; L1 LegacyWorkflow usava indici legacy su Bandi_v5 (Sommario/UrlValidato sporcati); L2 connettore Lombardia mai eseguito; I2/I3 contatori Home (nuovi oggi sempre 0, badge settimana contato due volte); B4-B8 registro fonti (addFonteBandi slittato di una colonna, Attiva/Tipo con semantiche diverse, ImportFonti); D4 nuovo job ocIgieneBandi (daily 03, senza AI, interruttore OC_IGIENE_BANDI, anteprima ?op=igieneBandiDry), property OC_JOB_ABILITATI per riattivare un agente alla volta, revisore AI di default su Sonnet; foglio PipelineLog (?op=pipelineLog). | v4.28.78 (2026-10-16) — BANDI SOTTOSOGLIA ANAC (BDNCP) RIPRISTINATI: il connettore leggeva il campo template mentre l API restituisce templates, quindi non salvava mai nulla; inoltre cercava per parola chiave (risultati per somiglianza, quasi tutti scaduti). Ora scorre per data TUTTI i bandi pubblicati negli ultimi giorni (circa 120 al giorno, sopra e sotto soglia) e tiene quelli culturali (titolo + categoria CPV, esclusioni per falsi positivi), regione dalla provincia NUTS o dall ente, link ai documenti di gara nel sommario; ?op=bdncpProva&giorni=3 (senza salvare), ?op=bdncpRecupera&giorni=30. | v4.28.77 (2026-10-16) — SOCIAL WALL ripristinato: le fonti si leggono dal RegistroFonti (categoria social; prima dal foglio SocialFonti, svuotato dalla migrazione = wall vuoto); aggiornamento in background ogni 3 ore (swAggiorna) con fetch in parallelo e parser che accetta i post senza titolo (Mastodon/Bluesky) e le immagini; punteggio di pertinenza per post, fuori perimetro mai esposti; post nel foglio SocialWall (pagina e home immediate); pagina con ricerca, filtri per tipo di fonte con conteggi, ordinamento recenti/rilevanti, sezione In evidenza e immagini nelle card; home con i post in evidenza (uno per fonte); ?op=swAggiorna, ?op=swStato. RADAR rifinito: fuori notizie, interviste, inaugurazioni, webinar ed esiti; i concorsi per posti di lavoro vanno in Lavoro cultura; programmi UE separati dalle gare estere (gara TED senza Paese = Altri Paesi). | v4.28.76 (2026-10-16) — RADAR BANDI riordinato: il server classifica ogni bando per area (Italia con regione standard, programmi UE, gare estere per Paese; prima i bandi TED con livello "UE" e le gare di altri Paesi finivano nella lista Italia); il Radar non espone le voci che non sono bandi (righe di bollettini senza parola chiave di bando, dataset OpenData) ne i bandi esclusi dal controllo di pertinenza (reversibile con OC_RADAR_ESCLUSI=mostra); lista regioni e lista Paesi sotto la mappa di nuovo cliccabili (prima errore silenzioso), secondo clic toglie il filtro, voce Tutta Italia/Tutta Europa, filtro Paese con chip removibile, cambio Italia/Europa azzera regione e Paese; ?op=radarAudit. | v4.28.75 (2026-10-15) — Campione in sola lettura delle decisioni del revisore AI (?op=gateCampione&tipo=NO|SI|DUBBIO&n=30) per verificarne la taratura; i contenuti trovati dagli agenti (AgentScanResults) entrano nella valutazione (categoria agenti): prima uscivano nelle newsletter di profilati e Matrix senza giudizio AI e i pertinenti venivano esclusi dall euristica. | v4.28.74 (2026-10-15) — Diagnostica API Claude (?op=pertTestApi: codice HTTP e messaggio d errore per agente di primo livello e revisore, mai la chiave); FilePulizia: registri corretti (esclusi ROC_TriageLog e AgentScanResults), nuovi passi coerenza (righe vuote, spazi, celle di testo-data) e campione (struttura colonne di un foglio, senza valori personali); parametro foglio nell endpoint. | v4.28.73 (2026-10-15) — PULIZIA FILE + RIPARAZIONE BANDI: _bandoRigaV5_ costruisce la riga dei bandi per nome di colonna, usata da monitor regionale, monitor GAL, scanner legacy, TED, esiti TED e CRUD manuale (prima array posizionali da 26 valori su 27 colonne: Scadenza=AGR/GAL, bandi invisibili e reinseriti ogni giorno); FilePulizia.js con anteprima/applica: backup su Drive, eliminazione/archiviazione fogli legacy, snellimento Items e registri nel file ARCHIVIO, riparazione righe slittate di Bandi_v5 con archiviazione dei doppioni, controllo profondo di tutti i fogli, ordine e colori; ?op=filePulizia&passo=...&applica=1. | v4.28.72 (2026-10-15) — CANCELLO DI COERENZA REGISTRATO (foglio CancelloCoerenza, modificabile dalla redazione): argomenti inclusi per area (Arte, Cultura, Musei, Sviluppo sociale a base culturale, Turismo culturale, ambiti della web app) e argomenti esclusi, letto da agente di primo livello e revisore; il revisore DECIDE (SI se rientra in almeno un argomento incluso, indicandolo; NO se nessuno o solo esclusi; DUBBIO raro); riesame completo della coda non decisa dalla redazione; revisore ogni ora finche la coda non e smaltita. | v4.28.71 (2026-10-14) — RICALIBRAZIONE revisore AI (riscontro redazione: gran parte dei NO da reintegrare): istruzioni allineate al filtro EQUILIBRATO (NO solo se chiaramente fuori perimetro, nel dubbio DUBBIO mai NO, priorita alle decisioni della redazione); riesame automatico una tantum di tutti i NO del revisore senza decisione umana (tornano in coda, i dubbi tornano in_revisione); ?op=gateSecondoParere&riesame=1. | v4.28.70 (2026-10-13) — FileInventario.js: inventario in sola lettura del file Google Sheets (fogli, righe, colonne, celle allocate, moduli che li usano, classe proposta: attivo / legacy da verificare / archiviato / non usato) per la pulizia del file; ?op=fileInventario. | v4.28.69 (2026-10-13) — REVISORE AI di secondo livello (Claude Opus 5.5, fallback server-side) sulla coda dei casi dubbi: decide SI/NO i casi chiari (stati pubblicato_revisore/scartato_revisore, correggibili dalla redazione, mai usati come esempi), lascia alla redazione solo i veri dubbi con parere e priorita ALTA/MEDIA/BASSA; cron 9/13/17/21; la decisione umana prevale sul punteggio anche in newsletter; gateStato conta a parte i bandi scaduti. | v4.28.68 (2026-10-13) — SUPERVISIONE dell agente su tutta l app e sulle 3 newsletter: controllo dei singoli contenuti (_pertContenutoAmmesso_: stato, pertinenza >=60, cancello) in a) registrati (bozza + ricontrollo all invio), b) profilati (news del martedi + contenuti agenti), c) Matrix (bandi/news/podcast per dimensione + agenti); nlSupercontrollo simula le 3 newsletter su un campione e invia il rapporto (lun 9, mar 6); social wall valutato e filtrato (PertinenzaSocial). | v4.28.67 (2026-10-13) — CANCELLO DI PUBBLICAZIONE unico per tutte le categorie (news, bandi, podcast, video, libri, editoria, norme): stato di revisione per contenuto (pubblicato_auto >=75 / in_revisione / scartato_auto <35 / approvato / rifiutato / da_valutare), coda RevisioneContenuti con decisione SI/NO della redazione, esempi EsempiPertinenza usati nel prompt (addestramento), riepilogo email giornaliero; cancello applicato a pagine, home, digest Matrix e newsletter (interruttore OC_GATE_ATTIVO, parte spento); SOSPESI gli agenti che modificano i contenuti (OC_AGENTI_SOSPESI, default on); fix: home top news (ordine per pertinenza/data, prima uscivano le piu vecchie), video fuori dalla pagina Podcast, concorsi fuori dai bandi della home, digest Matrix senza archiviati/scaduti/esiti, norme piu recenti prima, bacini video/libri della newsletter. | v4.28.66 (2026-10-13) — Redattore di pertinenza (AgentePertinenza.js): perimetro scritto dell Osservatorio, valutazione 0-100 di news e bandi con Claude a lotti (euristica di riserva), punteggio salvato nel foglio; la newsletter tiene solo i contenuti >= 60 ordinati per pertinenza (prima sceglieva solo per data) e l email di autorizzazione elenca gli esclusi; batch notturno ore 0 con archiviazione nell app dei fuori perimetro (< 35, solo giudizio AI, mai contenuti salvati) attivabile con interruttore OC_PERT_ARCHIVIA, log PertinenzaLog e ripristino; trigger del dispatcher riconosciuti per uid. | v4.28.65 (2026-10-12) — GDPR e invii: elenco unico disiscritti (UnsubscribeLog) applicato a coorti digest, newsletter, Matrix, agenti, outreach, LS3; disiscrizione azzera gli opt-in in Utenti, verifica la firma e chiede conferma (anti-scanner); reiscrizione solo da conferma email; ciclo redazionale ven-lun unico e bozza inviata mai riaperta (no doppio invio); lock reale su conferma invio; ripresa a tronconi preservata; stop per quota a ogni invio; resi interni getUtentiPerOptIn, deleteMailing, toggleMailingField, getDigestLog; getUtentiList solo admin. | v4.28.64 (2026-10-09) — SICUREZZA fase 1: login admin solo via magic-link; createSessione/sondaggi/Matrix non restituiscono piu token di sessioni esistenti; setAdminEmails, getSessioneByEmail, dati destinatari/lead/profili resi interni; importTsvToSheet solo admin e solo fogli Musei; toggle fonti, dedup, editoriale e profilo identita con controllo token; nuova guardia _ocSoloInterno_ (SicurezzaGuardia.js) in prova su purge, cron setup, pubblicazione social, pulizia fogli. | v4.28.63 (2026-10-08) — Fix classificazione ambiti news: etichetta ambito 4 riconosciuta (prima finiva in 1), saveItem testo prima della fonte (come il backfill), rimosso default 1 in rfBackfillAmbiti, filtro identita solo su ambito strutturato, backfill con controllo anti-disallineamento righe. | v4.25.16 (STABILE, 2026-07-10) — Segnalazioni + flusso redazionale + Lavoro cultura + mix digest. SEGNALAZIONI: fix token getMieSegnalazioni (su deploy anonimo la lista era sempre vuota) + pulsante Segnala iniziativa nel tab Impostazioni. FLUSSO REDAZIONALE (Redazionale_v1.js): creazione VEN 18:00 (editoriale+bozza digest, avviso admin email+Telegram) -> revisione admin fino a LUN 10:00 (solo admin, redattori esclusi) -> richiesta invio al SUPERADMIN via email con bozza definitiva completa (foto+editoriale+digest) e pulsante INVIA, o conferma anticipata; stamp anti-doppio; weeklyNewsletterAuthRequest delega al nuovo flusso; redazionaleSetup rimuove i trigger obsoleti; pannello Digest con Stato/Rigenera mix/Conferma. RIPRISTINO REGRESSIONE (persa in 1ff01773): editorialeSalvaRevisione + _ed_uploadFoto_ + foto/firma in Newsletter+DigestService + colonne firma/foto_url. FIX foto editoriale: compressione client <350KB + watchdog 60s (payload grandi facevano morire google.script.run in silenzio). LAVORO CULTURA: pagina dedicata #page-lavoro con filtri propri (preset + 7 categorie per tipo ente), concorsi tipoBando=lavoro EPURATI dalla pagina Bandi e dalle liste bandi del digest; il blocco 1-opportunita nei digest lettori ora RUOTA senza ripetere le scelte (memoria OC_DIGEST_LAVORO_ROT). MIX DIGEST ESTESO: pannello redazionale con Bandi/News/Podcast/Video/Libri configurabili (0=escludi), sezioni Video e Libri rese nella newsletter. | v4.25.13 (STABILE, 2026-07-08) — Sessione sistema informativo + piano sviluppo. SISTEMA 3 VELOCITA: news quotidiane 4 run/giorno (07/11/15/19) con rotazione round-robin anti-timeout (scanSources riparte dal checkpoint OC_SCAN_RR_IDX, budget 270s), bandi corsia precisione (BandiGate: filtro cultura live + anti-spazzatura menu/legali GAL + normalizzazione link diretto/consulta/ricerca), profondita podcast/video/pubblicazioni. AGENTI QUALITA (via CronDispatcher, +tipo monthdays): agenteQualitaBandi daily 05 (archivia scaduti/junk/non-cultura), agenteFontiMute ogni 5gg con diagnosi per-fonte (HTTP/NON-RSS/FEED-OK=scanner). FIX SCANNER: causa fonti mute = scanSources leggeva legacy Fonti mentre i batch scrivono FontiFeed; risolto con flag + import. T1 LAVORO CULTURA: connettore GU 4a Serie Concorsi (filtro L1 ente + L2 professione da pagina dettaglio), monitor dry-run mer+sab, UI chip + voce sidebar auto-visibile, blocco "1 bando lavoro" nei digest lettori+profilati (non Matrix). T2 ESTERO: SEDIA EU sbloccato (multipart form-data, era [object]/0 estratti -> 18 bandi cultura UE, filtro cultura 12/12 + dedup EN/IT + paginazione), riattivato in FASE 2b daily; +3 fonti internazionali (Res Artis, On the Move, AAM). T3 NORMATIVA: auto-popolamento sezione Norme dal flusso news (doppio match normativa+cultura, anti-rumore newsletter/advocacy USA, self-test 12/12), +2 fonti giuridiche (Artribune Diritto, Fondazione Scuola Patrimonio), settimanale. FIX TED: estrazione oggetto reale appalto da notice-title multilingua (_tedText_ IT>EN) + ente buyer-name + tipologia notice-type + descrizione CPV (era numero pubblicazione + "[object Object]"); bandiPuliziaTedMalformati per storico. FIX CRITICO _fasSaveBando_: scriveva 26 valori su 27 colonne (mancava TipoBando) -> tutte le colonne slittate; ora per indice via COL_B. CONTENUTI: Home+Chi siamo aggiornati (branding OCS), landing Netlify semplificata. Piano sviluppo in docs/PIANO_SVILUPPO_OCS_2026-07.md (T4 social, T5 UX, Tappa P discovery podcast). | v4.24.19 — CKAN: portali estesi da 5 a 22 (tutte le 20 regioni italiane + ANAC + dati.gov.it). Portali non raggiungibili saltati silenziosamente. | v4.24.18 — FIX fonti strutturate: (1) TED: GET restituiva HTTP 202 perché l\'API v3 richiede POST con body JSON (query CPV 92xxx servizi culturali + keyword museo/patrimonio); implementato fasParserTedApiPost(); stato aggiornato da bloccata a in_sviluppo. (2) OpenCoesione: endpoint aggiornato da /api/progetti/ a /api/v2/progetti/ + parametro temi_sintetici=Cultura e turismo (testo non codice numerico) + format=json. (3) CKAN: portali estesi da 2 a 5 (aggiunto Marche, Emilia-Romagna, Toscana); filtro rilevanza calibrato (regex più permissiva + fallback se query contiene cultura/turismo). | v4.24.17 — FIX CRITICO gate lettori: la risposta magic_link_inviato (lettori = ok senza token) cadeva nel ramo errore -> il box mostrava "Errore: sconosciuto" MENTRE il link era stato inviato davvero; il lettore riprovava e riceveva altri link in loop. Ora messaggio verde "Ti abbiamo inviato il link via email - controlla la casella". Stesso fix su _gateDoLoginWith post-registrazione (restava muto su Accesso in corso). NB: tutti i link gia ricevuti dal lettore sono VALIDI e identici (stessa sessione riusata): cliccarne uno qualsiasi fa entrare. | v4.24.16 — FIX grafico Impostazioni > Manutenzione dati: scritte sovrapposte nei 4 bottoni (la classe .btn e inline-flex con white-space:nowrap -> i div interni etichetta+descrizione finivano in riga e straripavano). Ora i bottoni sono card: display block, testo a capo, angoli 10px. | v4.24.15 — Gate Accedi/Registrati: messaggi di errore comprensibili (login_disabilitato/account_non_attivo/quota ecc.) al posto dei codici grezzi. NB: il caso segnalato dal lettore (Errore: login_disabilitato) NON e un bug ma il flag OC_PUBLIC_LOGIN_ENABLED non attivo (fail-closed): per il pilota va ATTIVATO da Impostazioni -> Login pubblico -> Attiva (o eseguendo abilitaLoginPubblico dall editor GAS). | v4.24.14 — FIX stato newsletter fermo su bozza/pending dopo invio riuscito: _updateLogRow_ saltava la scrittura IN SILENZIO se l intestazione del foglio NewsletterLog non combaciava (match esatto) -> ora case-insensitive + auto-riparazione colonne + log. adminConfirmSendWithToken reso IDEMPOTENTE: lock invio_in_corso anti doppio-click; "already sent" ora e una pagina amichevole "Gia inviata" (non un errore) e RIPARA lo Storico; un problema di sola persistenza non maschera piu un invio riuscito (warning in pagina, non errore). | v4.24.13 — FIX "Invia adesso" della pagina di autorizzazione newsletter: il form GET relativo faceva submit all URL transitorio dell iframe googleusercontent (confirm=1 non tornava MAI a doGet -> invio mai eseguito, stato fermo su in_attesa_approvazione = "si blocca"). Ora link assoluto a /exec con target=_top (pattern magic-link). + AUTOMAZIONE LUNEDI 09:00: nuovo trigger weeklyNewsletterAuthRequest (prepara bozza + richiesta autorizzazione su Telegram, NESSUN invio senza conferma), flag OC_NL_LUNEDI_AUTH, attivazione/stato dalla pagina Digest (box "Newsletter lunedi 09:00"); l attivazione rimuove i vecchi invii automatici senza autorizzazione (lunediMattina/sendDigestAuto*). Estratti _generateDigestDraftCore_/_requestSendAuthorizationCore_ senza gate per i trigger. | v4.24.12 — "Richiedi autorizzazione invio" senza confirm()/alert() nativi: esito su toast + box Telegram (con link diretto di fallback se il bot non risponde). Canale Telegram VERIFICATO end-to-end: ping di test ricevuto in chat. | v4.24.11 — Telegram: (SEC) setTelegramConfig ora richiede admin (prima chiunque poteva dirottare le notifiche sul proprio bot via google.script.run; dall editor GAS continua a funzionare); bottone "Test" senza confirm()/alert() nativi, esito inline su #telegramStatus. | v4.24.10 — FIX test reale newsletter lettori: testInviaDigestGeneralista non propagava il token ad adminGenerateDigestDraft (catena interna) -> "draft_failed: forbidden" su deploy anonimo. Trovato testando in-browser. | v4.24.9 — Test digest REALI dalla pagina Digest, senza dialoghi nativi: (1) Lettori: input inline al posto di prompt()/confirm() (congelavano la sandbox sotto automazione); (2) Profilati: NUOVO "Invia test reale (email)" -> testInviaDigestMatrix(email, token): genera e invia subito un digest profilato vero (usa la compilazione Matrix dell email; se assente, l ultima disponibile come campione, segnalato), soggetto [TEST], non tocca la coda, guardia quota email. | v4.24.8 — SWEEP "identita senza token" (3d del report): 31 funzioni admin chiamate dal frontend ricevevano forbidden su deploy anonimo perche _isCurrentUserAdmin_() era senza token (Session vuota). Aggiunto param token a tutte (Bandi_v5 fonti/quality/dedup, AgentSocial coda social, Crossref, AgentSetup diagnostica/test email, login pubblico on/off, config commerciale, Telegram status, migrazione FU17, test magic-link, export archivio, svuota cestino) + helper _tok_() nel frontend e token passato in TUTTI i 31 call-site. SBLOCCATA APPROVAZIONE NEWSLETTER: la pagina del link Telegram pretendeva Session.getActiveUser (sempre vuoto su anonimo) -> "Accesso richiesto" per chiunque; ora autorizza il possesso dell authToken segreto per-bozza (gia verificato), rimosso anche da adminConfirmSendWithToken. Verificati gia a posto: gate "Invia link" in-place (v4.24.5) e fallback ProfiliPro nel routing digest. Tool nuovo: tools/find-unguarded-admin.js. | v4.24.7 — FIX SCOPE login gate: OC._gateDoLogin vive in una IIFE separata da _postLoginApply_/_reloadApp_ -> la chiamata era un ReferenceError SILENZIOSO nel setTimeout ("Accesso riuscito!" ma overlay fermo, nessuna sessione applicata; stessa causa dei vecchi reload-mai-partiti dal gate). Export window._postLoginApply_ + window._wsSondaggiNextHtml_. | v4.24.6 — FIX profilo "Accesso non autorizzato" con sessione valida: con deploy ANONIMO Session.getActiveUser() e sempre vuoto, quindi _proGetUser_/getProfilo/saveProfilo ora ricevono il token di sessione dal frontend (payload.__token / parametro). Stesso pattern token-based del resto dell app. | v4.24.5 — FIX DEFINITIVO login/logout: la sandbox GAS per accessi ANONIMI blocca la navigazione del top frame (window.top.location.href senza effetto) -> il reload post-login non partiva MAI ("Accesso riuscito" ma Ospite) e il logout sembrava morto. Verificato in-browser con test reale (click Esci: chiamate server partite, nessuna navigazione). Ora login e logout sono IN-PLACE: _postLoginApply_ applica sessione+topbar+profilo senza reload e chiude i gate; doLogout passa subito alla UI ospite. La navigazione resta solo come best-effort dentro try/catch. Rimossa la pagina di conferma "Entra in Sinopia" (vicolo cieco). | v4.24.4 — FIX login che restava Ospite dopo "Accesso riuscito" (incognito/browser con storage di terze parti bloccato): il token ora viaggia nell URL al reload (?t=, stesso flusso magic-link) e doGet inietta la sessione server-side; prima il token viveva solo in localStorage, che nell iframe GAS in incognito non sopravvive al reload. + FIX deploy: manifest appsscript.json era scivolato ad access=ANYONE nel target clasp (webapp dietro login Google); ripristinato ANYONE_ANONYMOUS e sync-oc-to-gas.ps1 ora copia/verifica il manifest a ogni run. | v4.24.3 — FIX menu utente topbar: "Accedi / Registrati" compariva anche da loggati (e "Esci" anche da ospiti). Causa: .topbar-user-menu-item { display:block } sovrascriveva l attributo hidden impostato da setUser. Aggiunta regola .topbar-user-menu-item[hidden]{display:none}. | v4.24.2 — Autovalutazione rapida integrata nel funnel dell area personale: voce rimossa dalla sidebar; in La tua area, DOPO la conferma degli ambiti, appare la card "Prossimo passo: autovalutazione rapida" che suggerisce i sondaggi pertinenti agli ambiti scelti (mapping gestione/digital->amb5, accessibilita->amb2, audience->amb1+4, turismo->amb1+3, reti->amb4+5), esclude i gia compilati e si aggiorna live al toggle dei chip. Catalogo completo sempre raggiungibile (link "Tutte le autovalutazioni"). | v4.24.1 — Box di sblocco allineati al funnel: nei 2 modali ("Sblocca salvataggi/workspace" + popup "Sblocca tutte le funzioni") la CTA "Autovalutazione rapida" e sostituita da "Il tuo profilo" (2 min, ambiti di interesse) che porta a La tua area (ospite -> gate registrazione -> area col selettore). "Autovalutazione rapida" resta in sidebar. | v4.24.0 — Profilazione ambiti integrata in "La tua area": selettore 5 ambiti compilabile INLINE (chip toggle, salvataggio immediato via setAmbitoInteresse), invito finche vuoto. Il lettore che sceglie ambiti (senza Matrix) riceve la newsletter GENERALISTA FILTRATA su quegli ambiti (buildDigestHTML con 4o param filterAmbiti + ambiti attaccati ai generalisti in getDigestRecipientsByCohort). Matrix resta PRIORITARIO (digest sui 3 gap). Sidebar invariata; "Il mio profilo" resta per il profilo professionale completo. Helper ambitiFromDims/dimsFromAmbiti in Constants. | v4.23.10 — FIX login super-admin (completa il v4.23.7): il livello di accesso ora deriva ANCHE dall appartenenza alle liste admin/editor, non solo dal ruolo nel foglio Utenti. Prima un super-admin con riga "lettore"/vuota nel foglio otteneva livello 1 -> solo magic-link via email invece del login diretto (= "non mi fa loggare"). Ora super-admin = sempre livello 3 = login diretto col token. | v4.23.9 — FIX collegamento Telegram: i 2 sottosistemi leggevano il token da chiavi diverse (TELEGRAM_TOKEN per alert/bandi/digest/CRM via sendTelegram; TELEGRAM_BOT_TOKEN per autorizzazione invio newsletter via _tgSend_). Con una sola chiave impostata meta delle notifiche falliva (= "collegamento saltato"). Ora ENTRAMBI i mittenti accettano ENTRAMBE le chiavi (fallback). Aggiunta diagnosiTelegram() da eseguire nell editor per verifica + doppio test. | v4.23.8 — FIX anteprima digest "Errore: forbidden" (previewDigestPerEmail non riceveva il token admin -> ora lo passa). Razionalizzazione pagina Digest: legenda d uso + etichette chiare per azione (invio reale verde / crea bozza arancio / solo anteprima blu). Tab Lettori = ciclo completo (test reale via email); tab Profilati = i "test" generano BOZZE in coda, nessun invio; Anteprima per email = solo verifica a campione. | v4.23.7 — FIX accesso super-admin: loginConEmail ora riconosce SEMPRE il super-admin (s.straccini@gmail.com) e usa OC_ADMIN_DEFAULT_ come fallback se OC_ADMIN_EMAILS non e impostata. Prima, con property vuota + login pubblico disattivo, il super-admin restava bloccato fuori. | v4.23.6 — "Chi siamo" semplificato a placeholder (da definire) e brand precedente rimosso da TUTTE le superfici utente (servizi/KB/tassonomia/landing/report -> Sinopia). Restano solo metadati invisibili (commenti-header dei file) e contenuti storici admin (template LS3, KB, seed) che contengono affermazioni di merito da riscrivere editorialmente, non rinominare. | v4.23.5 — A7c completato: link di disiscrizione firmato (per-destinatario) anche nella newsletter admin (prima diceva solo "rispondi al messaggio" = gap GDPR). | v4.23.4 — Link informativa privacy spostati da duemilamusei.it/privacy a sinopiaconsulting.it/privacy (4 link in HomeView/Index + documento). Verificare www vs apex sull hosting. | v4.23.3 — Rebrand: rimossi i riferimenti "Duemilamusei" dalle superfici utente. Brand -> Sinopia (footer/titoli/eyebrow/landing/digest/survey); Titolare e dataController -> Sinopia Srl unipersonale; email -> info@sinopiaconsulting.it. LASCIATI di proposito: riferimenti storici/di merito (Pesaro CIC 2024, studio dal 1988, "Servizi Duemilamusei"/KB), dominio duemilamusei.it (sito + URL privacy), commenti-header dei file e documenti interni. | v4.23.2 — FASE C (igiene sicurezza, additive): utm_handleRedirect ora valida la URL (solo http(s)) ed esegue escape -> niente open-redirect/XSS; sanitizzazione anti-formula sui campi esterni dello scanner news (saveItem); registro trattamenti art.30 in docs. DIFFERITO (non bloccante): schema URL nelle card frontend, rate-limit per-IP, altri scanner (bandi/podcast), dark-mode 3 modali statici, spacchettamento Codice.js. | v4.23.1 — FASE B (UX/grafica, additive): banner di errore sulla home se i contenuti non caricano (con Riprova), CTA "Valuta il tuo museo" nell hero, onerror sulle cover (niente icona rotta), topbar piu pulita su telefono (<=640px nascondi ricerca), fallback versione sidebar allineato, dark-mode del modale di login. DIFFERITO: dark-mode dei 3 modali statici (registrazione/newsletter/prenotazione) — richiede revisione dei colori del testo per evitare scuro-su-scuro. | v4.23.0 — Pre-pilota FASE A. SICUREZZA: gate _requireAdminGSR_ su crm_listLeads/getMailingList/getMailingListSummary/crm_unsubscribe (niente PII a anonimi via google.script.run); crm_notifyHotLead reso interno. PRIVACY: niente email/nome su Telegram; forgetMyData esteso a tutti i fogli con PII; registro ConsensiLog (data+versione) alla registrazione; rimossa falsa promessa cancellazione CRM. PRODUZIONE: guardia quota email sul magic-link. Informativa Sinopia Srl unipersonale in docs/INFORMATIVA_PRIVACY_SINOPIA.md. DIFFERITO (rischio/caller): rinomina crm_recordEvent_ + gate roc_*, footer unsubscribe newsletter admin, FASE B/C. | v4.22.4 — Accessibilita WCAG 2.1 AA (quick wins): contrasto --ink-4 (#A1A1A6 2.6:1 -> #74747A 4.7:1); focus ring VISIBILE su .btn e .br-act (prima ring accent-soft ~1.1:1); login modal _gateOspite con role=dialog + aria-modal + aria-label, input con aria-label, _gateMsg role=alert; menu utente con aria-haspopup/aria-expanded + role=menu. FASE 2 (da fare): tastiera sulle card cliccabili (role=button+tabindex+keydown Enter/Space), focus-trap + Esc nei modali, target tocco >=44px. | v4.22.3 — Logout senza window.confirm() nativo (attrito + bloccava il test automatico del browser; logout immediato). | v4.22.2 — FIX pagina bianca al RE-LOGIN dopo logout: i reload post-login usavano location.reload(), che nella sandbox IFRAME di GAS ricarica l\'URL googleusercontent transitorio, dando pagina bianca. Fix: helper _reloadApp_() che naviga il TOP frame (window.top.location.href, stesso pattern di doLogout) in _gateDoLogin, _gateDoLoginWith e nel bottone Ricarica-e-accedi. | v4.22.1 — Anti "pagina bianca" all\'avvio. (1) KeepWarm_v1.js: self-ping periodico a ?warm=1 (early-return leggero in doGet) per ridurre i cold-start del web app; trigger ogni 5 min via setupKeepWarmTrigger(). (2) Index.html: boot-splash brandizzato Sinopia che copre il lampo di parse client e si auto-nasconde (JS + failsafe CSS a 6s, non puo restare bloccato). Modifiche 100% additive: nessun impatto sul flusso esistente. Da eseguire post-deploy UNA VOLTA: setupKeepWarmTrigger().`;

// ============================================================================
// SOGLIE OPERATIVE
// ============================================================================

var OC_CLAUDE_MODEL = 'claude-haiku-4-5-20251001';

// ============================================================================
// TASSONOMIA T1–T10 — source of truth (Silvano, 02/08/2026)
// Nota: T4 NON esiste nella numerazione ufficiale, non inventarlo.
// T10 = espressioni culturali pertinenti alla filosofia della webapp ma non
// coperte da T1–T9 (design, arti performative, turismo culturale non-T7...).
// Ogni contenuto riceve una tipologia principale + Aderenza 0–100.
// ============================================================================

var OC_TIPOLOGIE = [
  { cod: 'T1',  nome: 'Riqualificazione, progettazione, musealizzazione spazi della cultura',
    esempi: 'recupero edifici, restauri funzionali, allestimenti, concept museografico', ambito: 3 },
  { cod: 'T2',  nome: 'Sistemi HW/SW e AI per la fruizione di musei e luoghi della cultura',
    esempi: 'piattaforme, app, audioguide AI, virtual center, catalogo digitale, CMS museali', ambito: 5 },
  { cod: 'T3',  nome: 'Accessibilità integrata',
    esempi: 'fisica, cognitiva, sensoriale: LIS, ETR, CAA, Braille semplificato', ambito: 2 },
  { cod: 'T5',  nome: 'Audience, partecipazione, ingaggio, welfare culturale, co-progettazione',
    esempi: 'community engagement, mediazione culturale, edutainment, governance condivisa', ambito: 4 },
  { cod: 'T6',  nome: 'Gestione e valorizzazione patrimonio per EE.PP.',
    esempi: 'piani di gestione, modelli organizzativi, sostenibilità economica', ambito: 5 },
  { cod: 'T7',  nome: 'Sviluppo di asset turistici a base culturale',
    esempi: 'DMC, DMO, valorizzazione borghi, heritage tourism, gastronomia, paesaggio', ambito: 4 },
  { cod: 'T8',  nome: 'Sviluppo territoriale integrato',
    esempi: 'sistemi cultura + turismo + ambiente, GAL, contratti di fiume, distretti', ambito: 4 },
  { cod: 'T9',  nome: 'Creazione e gestione contenuti culturali e museali',
    esempi: 'storytelling, narrazione, didattica, cataloghi, contenuti scientifici', ambito: 1 },
  { cod: 'T10', nome: 'Altre espressioni culturali pertinenti',
    esempi: 'design, arti performative, cinema, musica, editoria culturale', ambito: 0 }
];

var OC_ADERENZA_SOGLIA = 40;   // sotto: pertinente ma classificazione debole → revisione

var OC_BANDI_URGENTI_DAYS = 7;     // soglia "in scadenza" per la home
var OC_AUTO_ARCH_NEWS_DAYS = 30;   // dopo quanti giorni archiviare news non salvate
var OC_AUTO_ARCH_BANDI_DAYS = 30;  // dopo quanti giorni dalla scadenza archiviare bandi
var OC_AUTO_DELETE_MONTHS = 12;    // dopo quanti mesi eliminare definitivamente archiviati

// v4.20 — Digest dedup e subject centralizzati
var OC_DIGEST_DEDUP_DAYS = 5;
var OC_DIGEST_SUBJECT_NEWSLETTER = 'Sinopia · Digest settimanale';
var OC_DIGEST_SUBJECT_MATRIX = 'Sinopia · Digest personalizzato per il tuo museo';
var OC_DIGEST_SUBJECT_AGENT_PREFIX = 'Sinopia · ';

// v4.18.10 (2026-05-12) — URL del calendario condiviso per prenotazione consulenza gratuita
// FALLBACK statico. Il valore attivo viene letto da ScriptProperties via getCommercialConfig()
// (configurabile da card admin "Setup commerciale" — più professionale di editare codice).
var OC_CALENDAR_URL = 'https://calendar.app.google/SghRRPLHFGcsEzvk7';

// v4.18.18 (2026-05-13) — URL PDF Musei Sensibili (documento strategico scaricabile dalla home)
// Stesso pattern: fallback statico + valore dinamico in ScriptProperties.
var OC_MUSEI_SENSIBILI_URL = '';

// v4.18.33 (2026-05-13) — URL branding visivo (logo sidebar + immagine hero home)
// Caricare i file su Drive con permission "Chiunque con link può visualizzare"
// e incollare l'URL nella card admin "Setup commerciale".
// Formato URL Drive supportato: drive.google.com/file/d/{ID}/view oppure /uc?id={ID}
//
// ⚠ PRE GO-LIVE: chiamare saveCommercialConfig({calendarUrl, museiSensibiliUrl, logoUrl, heroImageUrl})
//   dalla card admin "Setup commerciale" per popolare tutti e 4 i valori.
//   Senza questa configurazione, logo, hero, calendario e PDF Musei Sensibili
//   resteranno vuoti in produzione. La funzione è definita più avanti in questo file (riga ~299).
var OC_LOGO_URL = '';
var OC_HERO_IMAGE_URL = '';

// ScriptProperty keys
var OC_PROP_KEY_COMMERCIAL = 'OC_COMMERCIAL_CONFIG_V1';

// ============================================================================
// API PUBBLICA — chiamata da Navigation.html in fase di hydrate
// ============================================================================

/**
 * Restituisce al frontend tutte le costanti utili per il rendering.
 * Chiamata via google.script.run.getOcConstants() in fase di hydrate.
 *
 * @return {Object}
 *   {
 *     ambiti:  Array<{id,num,nome,nomeBreve,desc,color,colorCls,cssVar}>,
 *     version: { number, date, notes },
 *     soglie:  { bandiUrgentiDays, autoArchNewsDays, ... }
 *   }
 */
function getOcConstants() {
  // v4.28.36: lettura singola property commerciale (1 PropertiesService call anziché 4)
  var _cc = {};
  try { var _raw = PropertiesService.getScriptProperties().getProperty(OC_PROP_KEY_COMMERCIAL); if (_raw) _cc = JSON.parse(_raw); } catch(e){}
  return {
    ambiti: OC_AMBITI,
    version: {
      number: OC_VERSION,
      date:   OC_VERSION_DATE,
      notes:  OC_VERSION_NOTES
    },
    soglie: {
      bandiUrgentiDays:  OC_BANDI_URGENTI_DAYS,
      autoArchNewsDays:  OC_AUTO_ARCH_NEWS_DAYS,
      autoArchBandiDays: OC_AUTO_ARCH_BANDI_DAYS,
      autoDeleteMonths:  OC_AUTO_DELETE_MONTHS
    },
    // v4.18.10/v4.18.18/v4.18.33 — Config commerciale (priorità: ScriptProperties → fallback Constants.js)
    // v4.28.36: lettura singola della property commerciale (era 4 getProperty separate)
    calendarUrl:        _cc.calendarUrl        || OC_CALENDAR_URL,
    museiSensibiliUrl:  _cc.museiSensibiliUrl   || OC_MUSEI_SENSIBILI_URL,
    logoUrl:            _normalizeDriveUrl_(_cc.logoUrl || OC_LOGO_URL),
    heroImageUrl:       _normalizeDriveUrl_(_cc.heroImageUrl || OC_HERO_IMAGE_URL)
  };
}

/**
 * v4.18.41 (2026-05-15) — Canonicalizza un URL per uso in chiavi di deduplicazione.
 *
 * Normalizza: lowercase, rimuove www., protocollo, trailing slash, anchor,
 * parametri di tracking (utm_*, fbclid, gclid, msclkid, ref, source, share).
 * Stessa risorsa con varianti diverse → stessa chiave.
 *
 * Esempi:
 *   https://www.Example.com/Articolo/?utm_source=feed#top
 *   http://example.com/Articolo
 *   → "example.com/articolo"
 *
 * @param {string} url
 * @return {string} URL canonicalizzato (chiave di dedup) — '' se url vuoto
 */
function _canonicalUrl_(url) {
  if (!url) return '';
  var u = String(url).trim().toLowerCase();
  // Rimuovi protocollo
  u = u.replace(/^https?:\/\//, '');
  // Rimuovi www.
  u = u.replace(/^www\./, '');
  // Rimuovi anchor (#frammenti)
  u = u.replace(/#.*$/, '');
  // Rimuovi parametri di tracking
  u = u.replace(/[?&](utm_[a-z]+|fbclid|gclid|msclkid|ref|source|share|mc_cid|mc_eid|_ga|_gl)=[^&]*/g, '');
  // Pulisci ?& orfani residui
  u = u.replace(/\?&/, '?').replace(/&&+/g, '&').replace(/\?$/, '').replace(/&$/, '');
  // Rimuovi trailing slash (dopo aver tolto query)
  u = u.replace(/\/+$/, '');
  return u;
}

/**
 * v4.18.35 — Risolve URL Drive in data URI per embed in <img src>.
 *
 * Apps Script iframe blocca quasi tutti gli endpoint Drive (thumbnail, uc?export=view, lh3…)
 * per anti-clickjacking. Soluzione: leggere il file via DriveApp server-side e
 * ritornare il binario come data:image/...;base64,... — embeddato nel payload getOcConstants.
 *
 * Se il file non è accessibile via DriveApp (es. file di altro proprietario senza condivisione
 * esplicita), fallback all'URL Drive normalizzato (potrebbe comunque non rendere).
 *
 * @param {string} url - URL Drive in qualunque forma
 * @return {string} data URI oppure URL fallback
 */
function _normalizeDriveUrl_(url) {
  if (!url) return '';
  var s = String(url).trim();
  if (/^data:image\//i.test(s)) return s; // già data URI

  // Estrai ID Drive da tutte le forme note
  var id = '';
  var m = s.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/);
  if (m) id = m[1];
  if (!id) { var m2 = s.match(/[?&]id=([a-zA-Z0-9_-]+)/); if (m2) id = m2[1]; }
  if (!id) return s; // URL esterno, non Drive

  // Cache lookup (6h) — evita re-encoding ad ogni getOcConstants
  var cache = null, cacheKey = 'oc_asset_v1_' + id;
  try { cache = CacheService.getScriptCache(); } catch(_){}
  if (cache) {
    var cached = cache.get(cacheKey);
    if (cached) return cached;
  }

  // Prova a leggere via DriveApp e ritornare data URI
  try {
    var file = DriveApp.getFileById(id);
    var blob = file.getBlob();
    var mime = blob.getContentType() || 'image/png';
    if (mime.indexOf('image/') !== 0) return s; // non è un'immagine
    var b64 = Utilities.base64Encode(blob.getBytes());
    var dataUri = 'data:' + mime + ';base64,' + b64;
    // Cache solo se < 100KB (limite CacheService per chiave)
    if (cache && dataUri.length < 99000) {
      try { cache.put(cacheKey, dataUri, 21600); } catch(_){}
    }
    return dataUri;
  } catch(e) {
    Logger.log('_normalizeDriveUrl_ DriveApp fallita per ID=' + id + ': ' + e.message);
    return 'https://drive.google.com/thumbnail?id=' + id + '&sz=w1600';
  }
}

// ============================================================================
// v4.18.18 (2026-05-13) — CONFIG COMMERCIALE DINAMICA (ScriptProperties)
// ----------------------------------------------------------------------------
// Permette di configurare URL operativi (calendario consulenza, PDF Musei Sensibili,
// e in futuro altri) direttamente dalla card admin senza editare codice/deployare.
// Storage: chiave OC_PROP_KEY_COMMERCIAL in ScriptProperties (JSON).
// ============================================================================

/**
 * Helper privato: legge un campo dalla config commerciale (ScriptProperties),
 * fallback al valore statico passato come default.
 */
function _getCommercialField_(field, defaultValue) {
  try {
    var raw = PropertiesService.getScriptProperties().getProperty(OC_PROP_KEY_COMMERCIAL);
    if (!raw) return defaultValue || '';
    var cfg = JSON.parse(raw);
    return (cfg && typeof cfg[field] === 'string' && cfg[field]) ? cfg[field] : (defaultValue || '');
  } catch(e) { return defaultValue || ''; }
}

/**
 * Endpoint admin: ritorna la config commerciale attuale (per popolare form).
 */
function getCommercialConfig(token) {
  if (typeof _isCurrentUserAdmin_ === 'function' && !_isCurrentUserAdmin_(token)) return { ok:false, error:'forbidden' };
  try {
    var raw = PropertiesService.getScriptProperties().getProperty(OC_PROP_KEY_COMMERCIAL);
    var cfg = raw ? JSON.parse(raw) : {};
    return {
      ok: true,
      calendarUrl: cfg.calendarUrl || OC_CALENDAR_URL || '',
      museiSensibiliUrl: cfg.museiSensibiliUrl || OC_MUSEI_SENSIBILI_URL || '',
      logoUrl: cfg.logoUrl || OC_LOGO_URL || '',
      heroImageUrl: cfg.heroImageUrl || OC_HERO_IMAGE_URL || '',
      lastUpdate: cfg.lastUpdate || ''
    };
  } catch(e) { return { ok:false, error: e.message }; }
}

/**
 * Endpoint admin: salva la config commerciale in ScriptProperties.
 * @param {Object} payload — { calendarUrl, museiSensibiliUrl, logoUrl, heroImageUrl }
 */
function saveCommercialConfig(payload, token) {
  if (typeof _isCurrentUserAdmin_ === 'function' && !_isCurrentUserAdmin_(token || (payload && payload.__token))) return { ok:false, error:'forbidden' };
  try {
    payload = payload || {};
    // Validazione URL (basic): se non vuoti, devono iniziare con http(s):// (data URI accettati per i 2 visual)
    var cal  = String(payload.calendarUrl || '').trim();
    var ms   = String(payload.museiSensibiliUrl || '').trim();
    var lg   = String(payload.logoUrl || '').trim();
    var hi   = String(payload.heroImageUrl || '').trim();
    function isUrlOk(u) { return /^https?:\/\//i.test(u) || /^data:image\//i.test(u); }
    if (cal && !/^https?:\/\//i.test(cal)) return { ok:false, error:'URL calendario non valido' };
    if (ms  && !/^https?:\/\//i.test(ms))  return { ok:false, error:'URL Musei Sensibili non valido' };
    if (lg  && !isUrlOk(lg))               return { ok:false, error:'URL logo non valido' };
    if (hi  && !isUrlOk(hi))               return { ok:false, error:'URL immagine hero non valido' };

    // v4.25.13 — calendarUrl NON modificabile da webapp (hardcoded in OC_CALENDAR_URL)
    var cfg = {
      calendarUrl: OC_CALENDAR_URL,
      museiSensibiliUrl: ms,
      logoUrl: lg,
      heroImageUrl: hi,
      lastUpdate: new Date().toISOString()
    };
    PropertiesService.getScriptProperties().setProperty(OC_PROP_KEY_COMMERCIAL, JSON.stringify(cfg));
    Logger.log('saveCommercialConfig OK: cal=' + (cal?'set':'empty') + ' ms=' + (ms?'set':'empty') + ' lg=' + (lg?'set':'empty') + ' hi=' + (hi?'set':'empty'));
    return { ok:true, calendarUrl:cal, museiSensibiliUrl:ms, logoUrl:lg, heroImageUrl:hi, lastUpdate:cfg.lastUpdate };
  } catch(e) { return { ok:false, error: e.message }; }
}

// v4.18.39 (audit 2026-05-14) — Rimossa getAmbitoById(id): helper definito ma mai chiamato.
//   Se necessario in futuro, lookup diretto: OC_AMBITI.filter(a => a.id === Number(id))[0]

// ============================================================================
// NOTA SU ALIAS BACKWARD-COMPATIBLE
// ----------------------------------------------------------------------------
// In una prima versione di questo file erano presenti le dichiarazioni:
//   var AMBITO_LABEL = { ... };
//   var AMBITO_COLOR = { ... };
//   var AMBITO_DESC  = { ... };
// concepite come alias backward-compatible per non dover migrare subito i
// call site legacy. Sono state RIMOSSE perché in Google Apps Script tutti i
// file .gs condividono lo stesso namespace globale, e Codice.gs dichiara già
// `const AMBITO_LABEL` e `const AMBITO_COLOR` (vedi Codice.gs righe 42 e 47).
// La doppia dichiarazione causava SyntaxError "Identifier 'AMBITO_LABEL' has
// already been declared" bloccando l'intero progetto.
//
// Per ora i call site legacy continuano a usare le costanti dichiarate in
// Codice.gs. La migrazione progressiva verso OC_AMBITI / getAmbitoById /
// getOcConstants() avverrà nei prossimi sprint, sostituendo i riferimenti
// uno alla volta nei file che li usano (Codice.gs, Addon_v42.gs,
// Sprint0_Module.gs).
// ============================================================================

// ============================================================================
// LANDING PUBBLICA — flag per servire LandingPublic.html come homepage anonima
// ============================================================================

/** Attiva la landing pubblica come homepage di default per utenti anonimi. */
function enablePublicLanding() {
  PropertiesService.getScriptProperties().setProperty('OC_PUBLIC_LANDING', 'true');
  Logger.log('Landing pubblica ATTIVATA. URL base servira LandingPublic.html per anonimi.');
  return { ok: true, status: 'enabled' };
}

/** Disattiva la landing pubblica (torna a servire la webapp completa). */
function disablePublicLanding() {
  PropertiesService.getScriptProperties().deleteProperty('OC_PUBLIC_LANDING');
  Logger.log('Landing pubblica DISATTIVATA. URL base servira la webapp completa.');
  return { ok: true, status: 'disabled' };
}

// ============================================================================
// E1 — EDITORIALE SETTIMANALE "CAPO REDATTORE" (v4.22)
// ============================================================================

/** Nome foglio per le bozze editoriali */
var OC_EDITORIALI_SHEET = 'Editoriali';

/** Headers del foglio Editoriali */
var OC_EDITORIALI_HEADERS = [
  'id','settimana','data_generazione','titolo','testo',
  'pilastri_json','stato','approvato_da','data_approvazione','note',
  'firma','foto_url'  // v4.25.14 — RIPRISTINO regressione 1ff01773 (da 2775252c)
];

/** Fonti considerate autorevoli — il brief dà peso a contenuti da queste fonti */
var OC_FONTI_AUTOREVOLI = [
  'symbola', 'fitzcarraldo', 'federculture',
  'icom', 'icom italia', 'nemo',
  'mic', 'ministero della cultura',
  'fondazione cariplo', 'compagnia di san paolo',
  'artribune', 'il giornale dell\'arte',
  'museumnext', 'aib',
  'treccani', 'iccd'
];

/** Parametri editoriale */
var OC_EDITORIALE_CONFIG = {
  MIN_PAROLE: 250,
  MAX_PAROLE: 400,
  FINESTRA_SETTIMANA_GG: 7,     // contenuti degli ultimi 7 giorni
  FINESTRA_MEDIA_SETTIMANE: 4,  // media di confronto per delta trend
  MAX_ENTITA_BRIEF: 10,         // top entità per il brief
  MAX_NORME_BRIEF: 5,
  MAX_STUDI_BRIEF: 5,
  MAX_DINAMICO_BRIEF: 4,
  MAX_NEWS_AUTOREVOLI_BRIEF: 6
};

// ============================================================================
// FINE Constants.gs
// ============================================================================
