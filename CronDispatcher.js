/**
 * ============================================================================
 *  CronDispatcher.js — Consolidamento trigger in un unico dispatcher orario
 * ============================================================================
 *  Autore: Claude (Cowork) per Silvano Straccini / Sinopia — 2026-06-26
 *
 *  Problema: limite GAS di 20 trigger/progetto. Lo schedule approvato
 *  (OC_TRIGGER_SCHEDULE in SetupMaster.js) installa 1 trigger PER job → satura.
 *
 *  Soluzione: UN solo trigger orario (ocCronDispatch) che legge lo STESSO
 *  schedule (job, giorni e ore IDENTICI a quelli approvati) + i job nuovi, e
 *  lancia quelli dovuti all'ora/giorno corrente. ~20 trigger → 1.
 *
 *  SICUREZZA:
 *   - ocCronSetup(true)  = DRY-RUN: mostra il piano, NON tocca nulla.
 *   - ocCronSetup(false) = applica: rimuove SOLO i trigger dei job in schedule
 *     e crea il dispatcher. Ogni trigger NON riconosciuto resta intatto.
 *   - Il dispatcher esegue ogni job in try/catch, con budget tempo e guardia
 *     anti-doppio (una sola esecuzione per ora di clock).
 *
 *  Funzioni pubbliche:
 *    ocCronSetup(dryRun)  — dry-run / applica la consolidazione
 *    ocCronDispatch()     — il dispatcher (target dell'unico trigger orario)
 *    ocCronStato()        — diagnostica: cosa girerebbe adesso
 *    ocTempoRimanenteMs() — v4.59.0: ms che restano prima del limite di 6 minuti
 * ============================================================================
 */

// ============================================================================
// v4.59.0 — TEMPO DI ESECUZIONE CONDIVISO (incidente 30/11/2026)
// Ogni esecuzione GAS dura al massimo 6 minuti (360 s, account consumer) e
// tutti i job della stessa ora la condividono. Il 30/11 fasRunCompleto ha
// consumato tutto il tempo: Google ha interrotto l'esecuzione, il "Retry fonti
// silenti" non è partito e agrRunOggi è saltato senza lasciare traccia.
// _OC_EXEC_T0_ è valutata al caricamento dei file, cioè all'inizio di ogni
// esecuzione (trigger, web app, editor): ogni job può chiedere quanto tempo
// resta DAVVERO, invece di tenere un cronometro proprio che ignora il tempo
// già usato dagli altri job.
// ============================================================================
var _OC_EXEC_T0_ = Date.now();
var OC_EXEC_LIMITE_MS = 330000;    // 360 s meno 30 s di margine per log e salvataggi finali
var OC_CRON_MIN_AVVIO_MS = 90000;  // un job parte solo se restano almeno 90 s
var OC_CRON_RECUPERO_MAX_ORE = 3;  // un job rinviato si recupera entro 3 ore, poi si lascia al giorno dopo
var OC_CRON_PENDENTI_KEY = 'OC_CRON_PENDENTI';

/** Millisecondi che restano prima che Google interrompa questa esecuzione. */
function ocTempoRimanenteMs() {
  return OC_EXEC_LIMITE_MS - (Date.now() - _OC_EXEC_T0_);
}

/** Job non ancora completati dell'ultima esecuzione del dispatcher ({stamp, inCorso, lista:[{fn,t}]}). */
function _ocCronPendentiLeggi_() {
  try {
    var s = PropertiesService.getScriptProperties().getProperty(OC_CRON_PENDENTI_KEY);
    return s ? JSON.parse(s) : null;
  } catch (e) { return null; }
}

function _ocCronPendentiScrivi_(p) {
  try {
    var props = PropertiesService.getScriptProperties();
    if (!p || !p.lista || !p.lista.length) props.deleteProperty(OC_CRON_PENDENTI_KEY);
    else props.setProperty(OC_CRON_PENDENTI_KEY, JSON.stringify(p));
  } catch (e) { Logger.log('ocCronDispatch: pendenti non salvati: ' + e.message); }
}

// Job NUOVI (non presenti in OC_TRIGGER_SCHEDULE) gestiti dal dispatcher.
// NB: scanSourcesBatch NON incluso per non sovrapporsi a scanSourcesBisettimanale.
var OC_CRON_EXTRA = [
  // v4.65.3 — prosegue l'invio delle 8 da chi manca; a giro finito esce subito. Resta il primo della lista.
  { fn: '_digestProfilatiRiprendi_', tipo: 'weekly', giorno: ScriptApp.WeekDay.THURSDAY, ore: [9, 10, 11, 12, 13, 14, 15, 16, 17, 18], desc: 'Digest del giovedì: riprende l\'invio ai profilati rimasti' },
  // v4.27.20 — REPORT UNIFICATO (spec Silvano 2026-07-13): un solo controllo e
  // una sola email al giorno. Sostituisce le 3 entry separate:
  //   qaNotturnaGAS (daily 23) + fontiReportGiornaliero (daily 8) +
  //   agenteQualitaBandi (daily 5) → reportUnificatoGiornaliero (daily 8).
  // Le 3 funzioni restano lanciabili a mano dal pannello admin.
  // v4.27.94 — REPORT GIORNALIERO SOSPESO (decisione Silvano 01/08): va
  // riprogettato lunedì. La riga resta qui, disattivata, per riattivarlo
  // togliendo il commento: le funzioni sottostanti (agenteQualitaBandi,
  // _frEsegui_, _qaEsegui_) NON sono toccate e continuano a girare dentro
  // sasRun, quindi archiviazione e pulizia proseguono normalmente.
  // { fn: 'reportUnificatoGiornaliero', tipo: 'daily', ora: 8, desc: 'Report giornaliero unificato: qualità bandi + fonti + QA contenuti (1 email)' },
  { fn: 'scanNewsletterGmail',   tipo: 'weekly', giorno: ScriptApp.WeekDay.MONDAY, ora: 6, desc: 'Ingestione newsletter da Gmail (settimanale)' },
  { fn: 'gioArchiviaSettimana', tipo: 'weekly', giorno: ScriptApp.WeekDay.MONDAY, ora: 8, desc: 'OCS news: compone e archivia il numero della settimana (lunedi 08:00)' },
  // v4.28.2 — SOSPESO (revisione trigger 02/08): la diagnosi fonti per email
  // è resa ridondante dal RegistroFonti (rfStato) e confluirà nel report
  // unico riprogettato lunedì. Riattivare togliendo il commento.
  // { fn: 'agenteFontiMute',       tipo: 'monthdays', giorniMese: [1, 6, 11, 16, 21, 26], ora: 7, desc: 'Fonti mute: diagnosi per-fonte ogni 5 giorni + email' },
  // v4.25.10 — FRESCHEZZA NEWS: run multipli/giorno. Il run delle 07:00 arriva dal
  // base schedule (scanSourcesBisettimanale, ora quotidiano); questi 3 completano
  // il giro round-robin → tutte le fonti coperte più volte al giorno.
  { fn: 'scanSources',           tipo: 'daily',  ore: [11, 15, 19], desc: 'Scan news rotazione (freschezza pomeriggio/sera)' },
  // v4.25.10 — PROFONDITÀ: pubblicazioni/editoria settimanale (sabato mattina)
  { fn: 'pubDiscoveryScan',      tipo: 'weekly', giorno: ScriptApp.WeekDay.SATURDAY, ora: 6, desc: 'Discovery pubblicazioni/editoria (settimanale)' },
  // v4.27.47 — LIBRI: seconda finestra settimanale (piano novità settimanali §Libri:
  // +0 libri/7gg al 21/07 con la sola finestra del sabato)
  { fn: 'pubDiscoveryScan',      tipo: 'weekly', giorno: ScriptApp.WeekDay.WEDNESDAY, ora: 6, desc: 'Discovery pubblicazioni/editoria (2ª finestra, mercoledì)' },
  // T1 Lavoro Cultura — MONITOR dry-run 2×/sett (mer+sab, dopo le uscite GU mar+ven).
  // Report email di cosa AVREBBE raccolto; attivazione piena dopo il periodo di osservazione.
  { fn: 'lavoroCulturaMonitor',  tipo: 'weekly', giorno: ScriptApp.WeekDay.WEDNESDAY, ora: 8, desc: 'Lavoro cultura: scansione GU S4 e salvataggio concorsi (mercoledì)' },
  { fn: 'lavoroCulturaMonitor',  tipo: 'weekly', giorno: ScriptApp.WeekDay.SATURDAY,  ora: 8, desc: 'Lavoro cultura: scansione GU S4 e salvataggio concorsi (sabato)' },
  // T3 Normativa — auto-popola il foglio Norme dal flusso news (filtro normativa+cultura)
  { fn: 'normeAutoPopolaRun',    tipo: 'weekly', giorno: ScriptApp.WeekDay.THURSDAY,  ora: 9, desc: 'Auto-popolamento sezione Norme (settimanale)' },
  // v4.28.1 — TASSONOMIA T1-T10: classificazione notturna dei contenuti attivi
  // senza tipologia (60/run; Claude Haiku con fallback euristico)
  // v4.28.5 — ordine ora 02: prima il job veloce (regione, secondi), poi la
  // tassonomia (minuti di API); il budget 300s del dispatcher li serve entrambi
  // v4.30.0 — IGIENE BANDI senza AI (IgieneBandi.js): archivia scaduti, record entrati da
  // fonti news, scadenze false. Reversibile (DataArchiviazione/Note), fuori dalla lista
  // sospesi; interruttore dedicato OC_IGIENE_BANDI=off. Anteprima: ?op=igieneBandiDry
  { fn: 'ocIgieneBandi', tipo: 'daily', ora: 3, desc: 'Bandi: igiene senza AI (scaduti, record da fonti news, scadenze false) — OC_IGIENE_BANDI' },
  { fn: 'bcvNormalizzaRegione', tipo: 'daily', ora: 2, desc: 'Bandi: normalizza campo Regione (mappa Radar)' },
  { fn: 'txBatchNotturno',       tipo: 'daily', ora: 2, desc: 'Tassonomia T1-T10: classifica contenuti attivi (batch notturno)' },
  // v4.28.66 — Redattore di pertinenza: valuta news/bandi senza punteggio e
  // archivia i chiaramente fuori perimetro (AgentePertinenza.js). Ora 0 libera.
  // v4.28.67 — CANCELLO DI PUBBLICAZIONE: valutazione subito dopo gli scanner
  // (07/11/15/19) così i contenuti nuovi non restano a lungo in attesa; le
  // decisioni della redazione si applicano agli stessi orari; riepilogo alle 9.
  { fn: 'pertBatchNotturno',     tipo: 'daily', ore: [0, 8, 12, 16, 20], desc: 'Cancello: valuta i contenuti nuovi (0-100) e assegna lo stato di revisione' },
  { fn: 'pertApplicaDecisioni',  tipo: 'daily', ore: [8, 12, 16, 20], desc: 'Cancello: applica le decisioni SI/NO della redazione (RevisioneContenuti)' },
  // v4.28.69 — revisore di secondo livello (Claude Opus) sui casi dubbi, subito dopo le valutazioni
  // v4.28.72 — ogni ora (a coda vuota esce subito): il revisore decide col cancello di coerenza registrato
  { fn: 'swAggiorna',            tipo: 'hourly', ore: 3, desc: 'Social wall: scarica le fonti social (RegistroFonti), valuta la pertinenza, aggiorna il foglio SocialWall' },
  { fn: 'pertSecondoParere',     tipo: 'hourly', ore: 1, desc: 'Revisore AI: decide i casi in coda col cancello di coerenza registrato' },
  // v4.58.0 — ACCESSI: controllo del mattino (email + Telegram) e solleciti privacy (spenti: OC_SOLLECITI_PRIVACY)
  { fn: 'ocControlloAccessiMattino', tipo: 'daily', ora: 7, desc: 'Controllo accessi: login aperto, quota, utenti attivi che possono entrare, esiti ultime 24h' },
  // v4.64.6 — ocAccessiPrimoAvvio e ocPrivacyStoriciUnaTantum tolti dal pianificatore (regola 8):
  // hanno già fatto il loro lavoro (OC_ACCESSI_AVVIATO, OC_PRIV_STORICI_FATTO) e giravano ogni ora a vuoto.
  { fn: 'ocSollecitiPrivacy',   tipo: 'daily', ora: 11, desc: 'Solleciti privacy (2, poi scollegamento) — attivi solo con OC_SOLLECITI_PRIVACY=on|anteprima' },
  { fn: 'pertRiepilogoRevisione', tipo: 'daily', ora: 10, desc: 'Cancello: email con i contenuti in attesa di revisione' },
  // v4.28.68 — SUPERCONTROLLO NEWSLETTER: simula le 3 newsletter (registrati,
  // profilati, Matrix) e controlla ogni contenuto PRIMA degli invii (lun 10 richiesta
  // autorizzazione redazionale; gio 08:00 digest profilati/Matrix, v4.46.2). Rapporto via email.
  { fn: 'nlSupercontrollo',      tipo: 'weekly', giorno: ScriptApp.WeekDay.MONDAY,  ora: 9, desc: 'Supercontrollo newsletter prima della richiesta di invio' },
  { fn: 'nlSupercontrollo',      tipo: 'weekly', giorno: ScriptApp.WeekDay.THURSDAY, ora: 6, desc: 'Supercontrollo newsletter prima dei digest profilati e Matrix (gio 8:00)' },
  // v4.28.3 — FASE 3 SCOUT FONTI (spec Silvano 02/08 sera): lavoro continuo
  // e graduale (piccole quote/giorno), ciclo settimanale conferma/scarto,
  // memoria permanente delle decisioni. Nessuna fonte attiva senza approvazione.
  { fn: 'scMinerRun',            tipo: 'daily', ora: 21, desc: 'Scout-Miner: link nelle news + bibliografie pubblicazioni (ora libera: le 05 sono congestionate da fas+agr+sasRunWeekly)' },
  { fn: 'scUniversitaRun',       tipo: 'weekly', giorno: ScriptApp.WeekDay.TUESDAY, ora: 20, desc: 'Scout-Università: atenei cultura/turismo (6/run, giro in ~4 settimane)' },
  { fn: 'scSettimanale',         tipo: 'weekly', giorno: ScriptApp.WeekDay.SUNDAY, ora: 17, desc: 'Scout: riepilogo settimanale candidate da confermare/scartare' },
  // Flusso redazionale (Redazionale_v1.js, spec 2026-07-10): creazione ven 18 →
  // revisione admin → richiesta invio a superadmin lun 10 (o conferma anticipata)
  // QA 20/08/2026 — completa gli invii rimasti a meta' per esaurimento quota
  // giornaliera. Non inizia nulla di nuovo: prosegue solo cio' che e' gia' stato
  // autorizzato, saltando chi ha gia' ricevuto la newsletter.
  // QA 25/08/2026 — le decisioni di Silvano sul foglio FontiCandidate
  // (Stato=approvata/scartata) si applicano da sole ogni mattina: lui edita il
  // foglio e basta, niente piu' esecuzioni manuali dall'editor. Idempotente:
  // la funzione salta le righe gia' processate (DataDecisione valorizzata).
  // v4.59.0 — dalle 06 all'01: alle 06 era in fondo alla fascia più affollata (fino a 12 job)
  // e rischiava di non partire mai. All'01 applica le decisioni prese durante il giorno.
  { fn: 'scApplicaDecisioni', tipo: 'daily', ora: 1, desc: 'Scout: applica le decisioni approvata/scartata dal foglio FontiCandidate' },
  { fn: 'newsletterRiprendiInvii', tipo: 'daily', ora: 7, desc: 'Newsletter: riprende gli invii a tronconi rimasti in sospeso' },
  { fn: 'redazionaleVenerdi',    tipo: 'weekly', giorno: ScriptApp.WeekDay.FRIDAY, ora: 18, desc: 'Redazionale: crea editoriale+bozza digest e avvisa gli admin' },
  { fn: 'redazionaleRitentaEditoriale', tipo: 'daily', ora: 8, desc: 'Redazionale: se l\'editoriale della settimana manca, riprova a generarlo' },
  { fn: 'redazionaleLunedi',     tipo: 'weekly', giorno: ScriptApp.WeekDay.MONDAY, ora: 10, desc: 'Redazionale: scadenza termine → email autorizzazione al superadmin' },
  // v4.27 — Arricchimento bandi: Claude Haiku aggiunge descrizione e tipo appalto
  // ai bandi che ne sono privi. 50 per run, daily ore 3 → ~50/giorno, ~48gg per 2400.
  { fn: 'enrichBandiRadarBatch', tipo: 'daily',  ora: 3,  desc: 'Arricchimento bandi RADAR via Claude AI (50/run)' },
  // v4.27.58 — Deep enrichment: fetch URL + Claude per scadenza/descrizione/importo
  // v4.28.13 — 4 finestre × 40 = 160 tentativi/notte sui bandi senza scadenza
  { fn: 'enrichBandiDeepBatch',  tipo: 'daily',  ora: 1,  desc: 'Deep enrichment bandi: fetch pagina + estrazione scadenza (40/run, ore 01)' },
  { fn: 'enrichBandiDeepBatch',  tipo: 'daily',  ora: 4,  desc: 'Deep enrichment bandi: seconda finestra notturna (40/run, ore 04)' },
  { fn: 'enrichBandiDeepBatch',  tipo: 'daily',  ora: 23, desc: 'Deep enrichment bandi: quarta finestra (40/run, ore 23)' },
  // v4.27 — apiScanTutto compattato: era trigger standalone lun 07:00 (ApiConnettori.js)
  { fn: 'apiScanTutto',          tipo: 'weekly', giorno: ScriptApp.WeekDay.MONDAY, ora: 7, desc: 'API connettori editoria: iTunes + DOAJ + YouTube (lunedi; TED e quotidiano via fasRunCompleto)' },
  // Tappa P — audit mensile salute fonti podcast/video (email all'admin, giorno 1)
  // [ri-innestato v4.27.6: perso nel clobber tra sessioni parallele]
  // v4.28.2 — SOSPESO (revisione trigger 02/08): l'audit podcast/video per
  // email confluisce nel report unico + salute del RegistroFonti.
  // { fn: 'podcastAuditMensile',   tipo: 'monthdays', giorniMese: [1], ora: 9, desc: 'Audit mensile fonti podcast/video mute (email)' },
  // Attivazione una tantum fonti podcast+social (auto-disabilita dopo il 1° run)
  // v4.27.42 — attivazione una tantum fonti design/arte internazionale (segnalazione 2026-07)
  // v4.27.47 — attivazione una tantum canali video internazionali (Louisiana, ARoS, MoMA, Tate)
  // v4.27.48 — pulizia mensile registro anti-ripetizione digest (righe >180gg)
  // v4.28.2 — RIMOSSI i 4 seed one-shot (revisione trigger 02/08): gia'
  // eseguiti (flag OC_*_SEEDED settati), giravano ogni giorno alle 8 a vuoto.
  // discoveryAutoSeedOnce, fontiDesignArteSeedOnce, videoIntlSeedOnce,
  // podcastAttiviSeedOnce — le funzioni restano nel codice.
  { fn: 'ddPrune', tipo: 'monthdays', giorniMese: [1], ora: 4, desc: 'Pulizia registro DigestInviati (>180gg)' },
  // v4.46.3 — seconda finestra scan podcast+video (ore 14) per raddoppiare
  // la copertura del round-robin e colmare il gap delle 50 fonti video ferme.
  { fn: 'scanPodcastBisettimanale', tipo: 'daily', ora: 14, desc: 'Scan podcast+video pomeridiano (raddoppio copertura v4.46.3)' },
  // v4.47.0 — La mia raccolta: il cestino si vuota da solo dopo 30 giorni
  { fn: '_raccoltaPulizia_', tipo: 'daily', ora: 4, desc: 'La mia raccolta: elimina il cestino più vecchio di 30 giorni' },
  // v4.27.50 — attivazione una tantum podcast attivi (The Week in Art, Talk Art)
  // v4.27.52 — social: i post APPROVATI in coda vengono pubblicati (se le API
  // sono configurate) o inoltrati pronti su Telegram (ponte). Mar+ven 10:00.
  { fn: 'socialPubblicaApprovati', tipo: 'weekly', giorno: ScriptApp.WeekDay.TUESDAY, ora: 10, desc: 'Social: pubblica/inoltra i post approvati (martedì)' },
  { fn: 'socialPubblicaApprovati', tipo: 'weekly', giorno: ScriptApp.WeekDay.FRIDAY,  ora: 10, desc: 'Social: pubblica/inoltra i post approvati (venerdì)' },
  // v4.27.59 — Trend: proposta notizia in evidenza ogni ~2 giorni (guardia 44h
  // interna alla funzione) + pulizia proposte non confermate >14gg
  { fn: 'trendProponi', tipo: 'daily', ora: 9, desc: 'Trend: proponi notizia in evidenza via Telegram (ogni ~2gg)' },
  // v4.43.0 — news dedicate a un libro → sezione Libri (dopo gli scanner delle 11)
  { fn: 'libriDaNewsRun', tipo: 'daily', ora: 13, desc: 'Libri: sposta nei Libri le news dedicate a un libro (Claude, 40/giro)' },
  // v4.27.74 — normalizza il campo Regione dei bandi (riempie la mappa del Radar)
  // v4.27.75 — assegna il tier di priorità alle fonti nuove (idempotente)
  { fn: 'frBackfillTier', tipo: 'weekly', giorno: ScriptApp.WeekDay.MONDAY, ora: 4, desc: 'Regia fonti: tier di priorità alle fonti nuove' },
  // v4.27.80 — CANALE RSS BANDI RIATTIVATO. Le 167 fonti di FontiBandi_v5
  // non erano scansionate da NESSUN job: l'ultimo bando RSS risaliva al
  // 04/06. scanFontiUnifiedRss esisteva ma non era mai stato schedulato.
  // Due finestre al giorno, 45 fonti per run: ciclo completo in ~2 giorni
  // restando dentro il limite di 6 minuti per esecuzione.
  // v4.59.0 — 1ª finestra dalle 06 alle 02 (fascia libera; le 06 sono la fascia più affollata)
  { fn: 'bandiRssScanRotazione', tipo: 'daily', ora: 2,  desc: 'Bandi: scansione RSS fonti (rotazione 45/run)' },
  { fn: 'bandiRssScanRotazione', tipo: 'daily', ora: 18, desc: 'Bandi: scansione RSS fonti (2ª finestra)' },
  // v4.27.92 — terza finestra di deep enrichment: dopo la ripulitura delle
  // scadenze false (1057 azzerate il 01/08) restano ~89 bandi attivi senza
  // scadenza. A 15 per esecuzione servivano 3 giorni; con tre finestre
  // (01, 04, 22) la coda si smaltisce in circa 24 ore.
  { fn: 'enrichBandiDeepBatch', tipo: 'daily', ora: 22, desc: 'Deep enrichment bandi: 3ª finestra (recupero scadenze)' },
  // v4.62.0 — CRUSCOTTO ATTIVITÀ (Cruscotto_v1.js): foto serale per il super admin
  // (storico 8 settimane), fine delle pause a tempo delle fonti e messaggio unico
  // della sera. Sola lettura sui contenuti; ~30-60 s. Fascia 22 leggera (l'unico
  // altro job, enrichBandiDeepBatch, è tra gli agenti sospesi).
  { fn: 'cruscottoFotoSerale', tipo: 'daily', ora: 22, desc: 'Cruscotto attività: foto della giornata, storico 8 settimane, messaggio serale unico' }
];

/** Schedule consolidato = approvato (SetupMaster) + nuovi. */
// ============================================================================
// v4.28.67 — SOSPENSIONE AGENTI CHE MODIFICANO I CONTENUTI (decisione Silvano 13/10)
// Per una verifica puntuale di ciò che è esposto in app, i job che archiviano,
// cancellano, riscrivono, arricchiscono o pubblicano contenuti sono FERMI.
// Restano attivi: gli scanner (raccolgono; il nuovo materiale passa dal cancello
// di pubblicazione), il controllore di pertinenza (pertBatchNotturno), le
// decisioni della redazione (pertApplicaDecisioni), keep-warm e newsletter.
// Riattivazione: ScriptProperty OC_AGENTI_SOSPESI = 'off' (op agentiRiattiva).
// Default SOSPESO: vale da subito anche senza impostare la proprietà.
// ============================================================================
var OC_JOB_MODIFICANO_CONTENUTI = {
  sasRun: 'archivia per età, cancella bandi archiviati >20gg, dedup, riattiva fonti, tag Matrix',
  sasRunWeekly: 'auto-approva fonti scoperte (score>=80) e prepara bozza social',
  txBatchNotturno: 'riscrive Tipologia/Aderenza',
  enrichBandiRadarBatch: 'Claude riscrive Sommario/TipoBando dei bandi dal solo titolo',
  enrichBandiDeepBatch: 'Claude riscrive scadenza/sommario/importo dei bandi',
  bcvNormalizzaRegione: 'riscrive la Regione dei bandi',
  frBackfillTier: 'cambia il livello delle fonti (soglie del filtro finale)',
  scApplicaDecisioni: 'aggiunge fonti al registro',
  scMinerRun: 'scout fonti',
  scUniversitaRun: 'scout fonti università',
  trendProponi: 'propone/pubblica la notizia in evidenza',
  redazionaleRitentaEditoriale: 'riprova l\'editoriale mancante',
  libriDaNewsRun: 'sposta nei Libri le news dedicate a un libro (archivia la news)',
  socialPubblicaApprovati: 'pubblica post sui social',
  normeAutoPopolaRun: 'crea schede Norme dalle news',
  qualityCheckBandiAutoDaily: 'archivia bandi duplicati',
  agenteQualitaBandi: 'archivia bandi',
  dedupTuttiIFogli: 'archivia duplicati'
};

/**
 * v4.30.0 D4 — lista di job che girano ANCHE con gli agenti sospesi:
 * property OC_JOB_ABILITATI = nomi separati da virgola (es. bcvNormalizzaRegione,enrichBandiDeepBatch).
 * Permette di riattivare un agente alla volta senza spegnere la sospensione generale.
 */
function _ocJobAbilitati_() {
  try {
    return String(PropertiesService.getScriptProperties().getProperty('OC_JOB_ABILITATI') || '')
      .split(',').map(function (s) { return s.trim(); }).filter(function (s) { return !!s; });
  } catch (e) { return []; }
}
function _ocJobAbilitato_(fn) { return _ocJobAbilitati_().indexOf(fn) >= 0; }

function _ocAgentiSospesi_() {
  try { return PropertiesService.getScriptProperties().getProperty('OC_AGENTI_SOSPESI') !== 'off'; } catch (e) { return true; }
}

/** op agentiSospendi / agentiRiattiva — stato e interruttore. */
function ocAgentiImposta(sospesi, token) {
  if (!_ocSoloInterno_(token)) return _ocVietato_('ocAgentiImposta');
  PropertiesService.getScriptProperties().setProperty('OC_AGENTI_SOSPESI', sospesi ? 'on' : 'off');
  return ocAgentiStato();
}
/**
 * v4.40.2 — op jobAbilita / jobDisabilita: aggiunge o toglie UN job dalla
 * property OC_JOB_ABILITATI senza passare dall'editor. Accetta solo nomi
 * presenti in OC_JOB_MODIFICANO_CONTENUTI.
 */
function ocJobAbilitaImposta(fn, abilita, token) {
  if (!_ocSoloInterno_(token)) return _ocVietato_('ocJobAbilitaImposta');
  fn = String(fn || '').trim();
  if (!OC_JOB_MODIFICANO_CONTENUTI[fn]) return { ok: false, errore: 'job sconosciuto: ' + fn, ammessi: Object.keys(OC_JOB_MODIFICANO_CONTENUTI) };
  var lista = _ocJobAbilitati_().filter(function (s) { return s !== fn; });
  if (abilita) lista.push(fn);
  PropertiesService.getScriptProperties().setProperty('OC_JOB_ABILITATI', lista.join(','));
  return { ok: true, job: fn, abilitato: !!abilita, jobAbilitati: _ocJobAbilitati_() };
}

function ocAgentiStato() {
  var trig = [];
  try {
    trig = ScriptApp.getProjectTriggers().map(function (t) {
      var fn = t.getHandlerFunction();
      return { funzione: fn, tipo: String(t.getEventType()),
               nota: fn === 'ocCronDispatch' ? 'dispatcher (rispetta la sospensione)'
                   : (OC_JOB_MODIFICANO_CONTENUTI[fn] ? 'TRIGGER AUTONOMO: NON sospeso dal dispatcher' : 'fuori dispatcher') };
    });
  } catch (e) { trig = [{ errore: e.message }]; }
  return { sospesi: _ocAgentiSospesi_(), jobAbilitati: _ocJobAbilitati_(), igieneBandi: _ocIgieneAttiva_(), jobSospesi: OC_JOB_MODIFICANO_CONTENUTI, triggerInstallati: trig };
}

function _ocCronSchedule_() {
  var base = (typeof OC_TRIGGER_SCHEDULE !== 'undefined') ? OC_TRIGGER_SCHEDULE : [];
  return base.concat(OC_CRON_EXTRA);
}

/** WeekDay (enum) per indice 1=Lun..7=Dom (formato 'u'). */
function _ocWeekDay_(dow) {
  var W = ScriptApp.WeekDay;
  return [null, W.MONDAY, W.TUESDAY, W.WEDNESDAY, W.THURSDAY, W.FRIDAY, W.SATURDAY, W.SUNDAY][dow];
}

/** Un job è dovuto all'ora H (0-23), giorno settimana dow (1-7), giorno mese dom (1-31)? */
function _ocCronDovuto_(t, H, dow, dom) {
  if (t.tipo === 'hourly') return (H % (Number(t.ore) || 6)) === 0;
  var ore = (t.ore && t.ore.length) ? t.ore : [Number(t.ora)];
  if (ore.indexOf(H) < 0) return false;
  if (t.tipo === 'weekly') return t.giorno === _ocWeekDay_(dow);
  // v4.25 — 'monthdays': gira nei giorni del mese indicati (es. [1,6,11,16,21,26] ≈ ogni 5gg)
  if (t.tipo === 'monthdays') return (t.giorniMese || []).indexOf(Number(dom)) >= 0;
  return true; // daily
}

// ----------------------------------------------------------------------------
// DISPATCHER — unico trigger orario
// ----------------------------------------------------------------------------
function ocCronDispatch(e) {
  // v4.28.66 — se a chiamare è davvero il trigger orario (uid verificato tra i
  // trigger del progetto) i job con guardia _ocSoloInterno_ possono girare,
  // indipendentemente da cosa restituisce Session.getActiveUser() nei trigger.
  if (typeof _ocDaTrigger_ === 'function' && _ocDaTrigger_(e)) _ocSegnaFidata_();
  var tz = Session.getScriptTimeZone() || 'Europe/Rome';
  var now = new Date();
  var H = Number(Utilities.formatDate(now, tz, 'H'));
  var dow = Number(Utilities.formatDate(now, tz, 'u')); // 1=Lun..7=Dom
  var dom = Number(Utilities.formatDate(now, tz, 'd')); // 1-31 giorno del mese
  var stamp = Utilities.formatDate(now, tz, 'yyyyMMdd-HH');

  var props = PropertiesService.getScriptProperties();
  if (props.getProperty('OC_CRON_LAST') === stamp) { Logger.log('ocCronDispatch: già eseguito per ' + stamp); return; }
  props.setProperty('OC_CRON_LAST', stamp);

  // v4.59.0 — 1) RECUPERO dall'esecuzione precedente. Prima i job "rinviati"
  // erano persi per la giornata (il log diceva "slittano" ma nessuno li
  // riprendeva). Ora restano in OC_CRON_PENDENTI e ripartono per primi.
  // Il job che Google ha INTERROTTO (inCorso) non viene ripetuto: se ha
  // sforato una volta sforerebbe di nuovo. Viene segnalato per nome.
  var adesso = Date.now();
  var prec = _ocCronPendentiLeggi_();
  var interrotto = '', recupero = [], scaduti = [];
  if (prec && prec.stamp !== stamp && prec.lista && prec.lista.length) {
    interrotto = String(prec.inCorso || '');
    prec.lista.forEach(function (it) {
      if (!it || !it.fn || it.fn === interrotto) return;
      if (adesso - Number(it.t || 0) > OC_CRON_RECUPERO_MAX_ORE * 3600000) scaduti.push(it.fn);
      else recupero.push({ fn: it.fn, t: Number(it.t) || adesso, recupero: true });
    });
    if (interrotto) {
      Logger.log('ocCronDispatch: job INTERROTTO dal limite di 6 minuti (esecuzione ' + prec.stamp + '): ' + interrotto + ' — non ripetuto in automatico');
      try {
        if (typeof _tgSend_ === 'function') _tgSend_('⏱ *Job interrotto*: ' + interrotto + ' ha superato i 6 minuti (esecuzione ' + prec.stamp + ').' +
          (recupero.length ? ' Recupero ora: ' + recupero.map(function (x) { return x.fn; }).join(', ') : ''));
      } catch (_tg) {}
    }
    if (scaduti.length) Logger.log('ocCronDispatch: rinviati da oltre ' + OC_CRON_RECUPERO_MAX_ORE + ' ore, lasciati al giorno dopo: [' + scaduti.join(', ') + ']');
  }

  // 2) LISTA DI LAVORO: prima i recuperi, poi i job dovuti adesso (senza doppioni)
  var sched = _ocCronSchedule_();
  var daFare = recupero.slice(), visti = {};
  recupero.forEach(function (x) { visti[x.fn] = true; });
  for (var i = 0; i < sched.length; i++) {
    var t = sched[i];
    if (!_ocCronDovuto_(t, H, dow, dom)) continue;
    if (!/^[A-Za-z0-9_]+$/.test(t.fn) || visti[t.fn]) continue;
    visti[t.fn] = true;
    daFare.push({ fn: t.fn, t: adesso, recupero: false });
  }

  // 3) ESECUZIONE con segnalibro: OC_CRON_PENDENTI dice sempre cosa manca e
  // quale job è in corso, così un'interruzione di Google lascia una traccia.
  var stato = { stamp: stamp, inCorso: '', lista: daFare.map(function (x) { return { fn: x.fn, t: x.t }; }) };
  function togli(fn) { stato.lista = stato.lista.filter(function (x) { return x.fn !== fn; }); }
  _ocCronPendentiScrivi_(stato);

  var eseguiti = [], falliti = [], sospesi = [], rinviati = [], recuperati = [];
  for (var k = 0; k < daFare.length; k++) {
    var job = daFare[k];
    // v4.28.67 — agenti che modificano i contenuti: sospesi per la verifica
    if (OC_JOB_MODIFICANO_CONTENUTI[job.fn] && _ocAgentiSospesi_() && !_ocJobAbilitato_(job.fn)) { sospesi.push(job.fn); togli(job.fn); continue; } // v4.30.0 D4
    // v4.59.0 — si parte solo con tempo sufficiente; il resto passa all'ora dopo
    if (ocTempoRimanenteMs() < OC_CRON_MIN_AVVIO_MS) {
      rinviati = stato.lista.map(function (x) { return x.fn; });
      Logger.log('ocCronDispatch: tempo quasi esaurito, rinviati all\'ora successiva: [' + rinviati.join(', ') + ']');
      break;
    }
    stato.inCorso = job.fn;
    _ocCronPendentiScrivi_(stato);
    // v4.28.36: dispatch diretto senza eval() — più sicuro e veloce
    try {
      var _fn = this[job.fn] || (typeof globalThis !== 'undefined' ? globalThis[job.fn] : null);
      if (typeof _fn === 'function') _fn(); else throw new Error('funzione non trovata: ' + job.fn);
      eseguiti.push(job.fn);
      if (job.recupero) recuperati.push(job.fn);
    } catch (e) { falliti.push(job.fn + ': ' + e.message); Logger.log('ocCronDispatch ' + job.fn + ' ERR: ' + e.message); }
    stato.inCorso = '';
    togli(job.fn);
    _ocCronPendentiScrivi_(stato);
  }
  _ocCronPendentiScrivi_(stato);

  Logger.log('ocCronDispatch ' + stamp + ' — eseguiti: [' + eseguiti.join(', ') + ']' +
    (falliti.length ? ' | falliti: [' + falliti.join(' ; ') + ']' : '') +
    (sospesi.length ? ' | sospesi: [' + sospesi.join(', ') + ']' : '') +
    (recuperati.length ? ' | recuperati: [' + recuperati.join(', ') + ']' : '') +
    (rinviati.length ? ' | rinviati: [' + rinviati.join(', ') + ']' : '') +
    (interrotto ? ' | interrotto prima: ' + interrotto : ''));
  // v4.62.0 — registro persistente dei giri (cruscotto attività del super admin)
  _ocCronRegistra_({ stamp: stamp, eseguiti: eseguiti, falliti: falliti, sospesi: sospesi, rinviati: rinviati,
                     recuperati: recuperati, interrotto: interrotto, durataSec: Math.round((Date.now() - _OC_EXEC_T0_) / 1000) });
  return { ora: stamp, eseguiti: eseguiti, falliti: falliti, sospesi: sospesi,
           recuperati: recuperati, rinviati: rinviati, interrottoPrima: interrotto, scaduti: scaduti };
}

// ----------------------------------------------------------------------------
// v4.62.0 — REGISTRO DEI GIRI: una riga per ogni esecuzione del dispatcher nel
// foglio RegistroCron. Serve al cruscotto attività (Cruscotto_v1.js), che prima
// non aveva storico: gli esiti andavano solo nel log e su Telegram.
// Non deve mai fermare il dispatcher: ogni errore viene solo annotato nel log.
// La pulizia (righe oltre 8 settimane) la fa la foto serale del cruscotto.
// ----------------------------------------------------------------------------
var OC_CRON_REGISTRO_SHEET = 'RegistroCron';
var OC_CRON_REGISTRO_HEADERS = ['Stamp', 'Eseguiti', 'Falliti', 'Sospesi', 'Rinviati', 'Recuperati', 'InterrottoPrima', 'DurataSec'];
function _ocCronRegistra_(r) {
  try {
    if (typeof getMainSS !== 'function') return;
    var ss = getMainSS();
    var sh = ss.getSheetByName(OC_CRON_REGISTRO_SHEET);
    if (!sh) {
      sh = ss.insertSheet(OC_CRON_REGISTRO_SHEET);
      sh.getRange(1, 1, 1, OC_CRON_REGISTRO_HEADERS.length).setValues([OC_CRON_REGISTRO_HEADERS]).setFontWeight('bold');
      sh.setFrozenRows(1);
    }
    var j = function (a) { return String((a || []).join(' ; ')).slice(0, 4000); };
    sh.appendRow(["'" + r.stamp, j(r.eseguiti), j(r.falliti), j(r.sospesi), j(r.rinviati), j(r.recuperati), String(r.interrotto || ''), Number(r.durataSec) || 0]);
  } catch (e) { Logger.log('ocCronDispatch: registro non scritto: ' + e.message); }
}

// ----------------------------------------------------------------------------
// SETUP — dry-run / applica
// ----------------------------------------------------------------------------
function ocCronSetup(dryRun) {
  if (dryRun === false && !_ocSoloInterno_()) return _ocVietato_('ocCronSetup'); // v4.28.64 SEC
  if (dryRun === undefined) dryRun = true;
  var sched = _ocCronSchedule_();
  var schedFns = {}; sched.forEach(function(t) { schedFns[t.fn] = true; });

  var triggers = ScriptApp.getProjectTriggers();
  var inSchedule = [], dispatcherEsistenti = [], altri = [];
  triggers.forEach(function(tr) {
    var fn = tr.getHandlerFunction();
    if (fn === 'ocCronDispatch') dispatcherEsistenti.push(tr);
    else if (schedFns[fn]) inSchedule.push(fn);
    else altri.push(fn);
  });

  var piano = {
    triggerAttuali: triggers.length,
    jobInSchedule_daAccorpareNelDispatcher: inSchedule,
    triggerNonRiconosciuti_PRESERVATI: altri,
    dispatcherDaCreare: 1,
    triggerFinaliStimati: 1 + altri.length,
    quandoGiranoIJob: sched.map(function(t) {
      return { fn: t.fn, tipo: t.tipo, ore: t.ore ? t.ore : t.ora, giorno: t.giorno ? _ocNomeGiorno_(t.giorno) : '-' };
    })
  };

  if (dryRun) {
    Logger.log('ocCronSetup [DRY-RUN] — nessuna modifica applicata:\n' + JSON.stringify(piano, null, 2));
    return { dryRun: true, piano: piano };
  }

  // APPLICA
  var rimossi = 0, rimossiNomi = [];
  ScriptApp.getProjectTriggers().forEach(function(tr) {
    var fn = tr.getHandlerFunction();
    if (fn === 'ocCronDispatch' || schedFns[fn]) { ScriptApp.deleteTrigger(tr); rimossi++; rimossiNomi.push(fn); }
  });
  ScriptApp.newTrigger('ocCronDispatch').timeBased().everyHours(1).create();
  PropertiesService.getScriptProperties().deleteProperty('OC_CRON_LAST');
  // Ri-leggi per sapere cosa resta davvero
  var restanti = ScriptApp.getProjectTriggers().map(function(tr) { return tr.getHandlerFunction(); });
  Logger.log('ocCronSetup APPLICATO: rimossi ' + rimossi + ' [' + rimossiNomi.join(',') + ']. Restanti: [' + restanti.join(',') + ']');
  return { dryRun: false, rimossi: rimossi, rimossiNomi: rimossiNomi, dispatcherCreati: 1, restanti: restanti, schedFnKeys: Object.keys(schedFns) };
}

function _ocNomeGiorno_(wd) {
  var W = ScriptApp.WeekDay;
  var map = [[W.MONDAY, 'Lun'], [W.TUESDAY, 'Mar'], [W.WEDNESDAY, 'Mer'], [W.THURSDAY, 'Gio'], [W.FRIDAY, 'Ven'], [W.SATURDAY, 'Sab'], [W.SUNDAY, 'Dom']];
  for (var i = 0; i < map.length; i++) if (wd === map[i][0]) return map[i][1];
  return String(wd);
}

/** Diagnostica: quali job risulterebbero dovuti adesso (senza eseguirli). */
function ocCronStato() {
  var tz = Session.getScriptTimeZone() || 'Europe/Rome';
  var now = new Date();
  var H = Number(Utilities.formatDate(now, tz, 'H'));
  var dow = Number(Utilities.formatDate(now, tz, 'u'));
  var dom = Number(Utilities.formatDate(now, tz, 'd'));
  var dovuti = _ocCronSchedule_().filter(function(t) { return _ocCronDovuto_(t, H, dow, dom); }).map(function(t) { return t.fn; });
  var triggerDispatcher = ScriptApp.getProjectTriggers().filter(function(t) { return t.getHandlerFunction() === 'ocCronDispatch'; }).length;
  var rep = { adesso: Utilities.formatDate(now, tz, 'EEE HH:mm'), dispatcherAttivo: triggerDispatcher > 0, jobDovutiOra: dovuti, ultimoRun: PropertiesService.getScriptProperties().getProperty('OC_CRON_LAST') || '—',
              pendenti: _ocCronPendentiLeggi_() }; // v4.59.0 — job rinviati o interrotti in attesa di recupero
  Logger.log('ocCronStato: ' + JSON.stringify(rep, null, 2));
  return rep;
}
