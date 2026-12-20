// ============================================================================
// RegistroFonti.js — Registro unico delle fonti NON-bandi
// v4.28.0 — 2026-08-02 · Fase 1 del piano regia fonti
// (docs/superpowers/plans/2026-08-02-regia-fonti-tassonomia.md)
//
// ARCHITETTURA DECISA (Silvano, 02/08):
//   - FontiBandi_v5 resta il registro dedicato del Radar Bandi
//   - RegistroFonti è il foglio unico per TUTTE le altre categorie:
//     news, lavoro, podcast, video, norme, libri, social — estensibile
//     a categorie future senza cambiare schema
//
// Sostituisce progressivamente: FontiFeed, SocialFonti, FontiPodcast,
// FontiNews, Fonti (legacy). I vecchi fogli NON vengono toccati dalla
// migrazione: restano come archivio finché la verifica non è completa.
//
// Pubbliche: rfSetup(), rfMigra(opts), rfStato(), rfAttiva(), rfDisattiva(),
//            rfLeggi(categoria), rfSelfTest()
// Flag:      USE_REGISTRO_FONTI ('true' → getFeedSources legge da qui)
// ============================================================================

var RF_SHEET = 'RegistroFonti';
var RF_FLAG_PROP = 'USE_REGISTRO_FONTI';

// Schema formale — 24 colonne. Le righe si scrivono SEMPRE per nome colonna.
// v4.28.7 — code review: mancavano Priorita e Tematica. Senza Priorita ogni
// fonte migrata finiva a priorita 2 e il filtro di scanPodcastDiretto
// (NewsScanner.js:404) svuotava la lista nelle settimane dispari; senza
// Tematica i filtri di 2° livello di Podcast e Video si svuotavano.
var RF_HEADERS = [
  'ID', 'Categoria', 'Nome', 'Ente', 'URL_Feed', 'URL_Sito',
  'Formato', 'Lingua', 'Copertura', 'Tier', 'Priorita', 'Tematica',
  'Tipologie', 'Ambiti',
  'Stato', 'Origine', 'DataAggiunta', 'ApprovataDa',
  'UltimaScan', 'UltimoEsito', 'UltimoContenuto',
  'NRecordTotali', 'NRecord30gg', 'FailConsecutivi', 'UltimoErrore', 'Note'
];

// Categorie ammesse oggi. L'elenco è aperto: una categoria nuova si aggiunge
// qui e il registro la accetta senza modifiche di schema.
var RF_CATEGORIE = ['news', 'lavoro', 'podcast', 'video', 'norme', 'libri', 'social'];

// Fonti API strutturate: non hanno un feed RSS ma DEVONO essere consultabili
// nel registro come tutte le altre (requisito: "un ordine formale di fonti").
// Lo scanner resta quello dedicato; la riga serve a visibilità e salute.
var RF_FONTI_API = [
  { categoria: 'lavoro', nome: 'Gazzetta Ufficiale 4a Serie Concorsi', ente: 'IPZS',
    url: 'https://www.gazzettaufficiale.it/30giorni/concorsi', formato: 'api', copertura: 'nazionale', tier: 'A' },
  { categoria: 'libri', nome: 'Open Library Search API', ente: 'Internet Archive',
    url: 'https://openlibrary.org/search.json', formato: 'api', copertura: 'internazionale', tier: 'B' },
  { categoria: 'libri', nome: 'Crossref REST API', ente: 'Crossref',
    url: 'https://api.crossref.org/works', formato: 'api', copertura: 'internazionale', tier: 'B' },
  { categoria: 'libri', nome: 'OpenAlex API', ente: 'OurResearch',
    url: 'https://api.openalex.org/works', formato: 'api', copertura: 'internazionale', tier: 'B' },
  { categoria: 'norme', nome: 'Flusso news → auto-popolamento Norme', ente: 'OCS interno',
    url: 'interno://normeAutoPopolaRun', formato: 'api', copertura: 'nazionale', tier: 'A' },
  { categoria: 'norme', nome: 'ICOM riferimenti normativi', ente: 'ICOM Italia',
    url: 'interno://popolaNormativeICOM', formato: 'api', copertura: 'nazionale', tier: 'A' }
];

// ---------------------------------------------------------------------------
// Infrastruttura
// ---------------------------------------------------------------------------

function _rfNorm_(u) {
  if (typeof _normalizeFeedUrl_ === 'function') return _normalizeFeedUrl_(u);
  return String(u || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/+$/, '');
}

function _rfSheet_(creaSeManca) {
  var ss = getMainSS();
  var sh = ss.getSheetByName(RF_SHEET);
  if (!sh && creaSeManca) {
    sh = ss.insertSheet(RF_SHEET);
    sh.getRange(1, 1, 1, RF_HEADERS.length).setValues([RF_HEADERS])
      .setFontWeight('bold').setBackground('#1E3A8A').setFontColor('#fff');
    sh.setFrozenRows(1);
    Logger.log('[RegistroFonti] foglio creato (' + RF_HEADERS.length + ' colonne)');
  } else if (sh && creaSeManca) {
    // v4.28.7 — se lo schema si arricchisce, aggiunge le colonne mancanti IN
    // CODA senza toccare i dati esistenti (le righe si scrivono per nome).
    var hAttuale = sh.getRange(1, 1, 1, Math.max(1, sh.getLastColumn())).getValues()[0]
      .map(function (x) { return String(x || '').trim(); });
    var mancanti = RF_HEADERS.filter(function (n) { return hAttuale.indexOf(n) < 0; });
    if (mancanti.length) {
      sh.getRange(1, hAttuale.length + 1, 1, mancanti.length).setValues([mancanti])
        .setFontWeight('bold').setBackground('#1E3A8A').setFontColor('#fff');
      Logger.log('[RegistroFonti] colonne aggiunte: ' + mancanti.join(', '));
    }
  }
  return sh;
}

/** Riga per NOME colonna — mai posizionale (lezione dello schema slittato). */
function _rfRiga_(header, o) {
  var riga = new Array(header.length);
  for (var i = 0; i < header.length; i++) riga[i] = '';
  function set(col, val) { var j = header.indexOf(col); if (j >= 0 && val !== undefined) riga[j] = val; }
  set('ID', o.id); set('Categoria', o.categoria); set('Nome', o.nome);
  set('Ente', o.ente || ''); set('URL_Feed', o.urlFeed); set('URL_Sito', o.urlSito || '');
  set('Formato', o.formato || 'rss'); set('Lingua', o.lingua || 'it');
  set('Copertura', o.copertura || ''); set('Tier', o.tier || 'B');
  // v4.28.7 — priorità e tematica sono dati OPERATIVI letti dagli scanner:
  // priorità 1 = ogni scansione, 2 = settimane pari (NewsScanner.js:404).
  set('Priorita', Number(o.priorita) || 1);
  set('Tematica', o.tematica || '');
  set('Tipologie', o.tipologie || ''); set('Ambiti', o.ambiti || '');
  set('Stato', o.stato || 'attiva'); set('Origine', o.origine || 'seed');
  set('DataAggiunta', o.dataAggiunta || new Date()); set('ApprovataDa', o.approvataDa || '');
  set('UltimaScan', o.ultimaScan || ''); set('UltimoEsito', o.ultimoEsito || '');
  set('UltimoContenuto', o.ultimoContenuto || '');
  set('NRecordTotali', o.nRecordTotali || 0); set('NRecord30gg', 0);
  set('FailConsecutivi', 0); set('UltimoErrore', ''); set('Note', o.note || '');
  return riga;
}

function _rfIndiceUrl_(sh) {
  var set = {};
  if (!sh || sh.getLastRow() < 2) return set;
  var v = sh.getDataRange().getValues();
  var h = v[0].map(function (x) { return String(x || '').trim(); });
  var iU = h.indexOf('URL_Feed');
  for (var r = 1; r < v.length; r++) { var k = _rfNorm_(v[r][iU]); if (k) set[k] = true; }
  return set;
}

// ---------------------------------------------------------------------------
// Setup e migrazione
// ---------------------------------------------------------------------------

function rfSetup() {
  var sh = _rfSheet_(true);
  return { ok: true, foglio: RF_SHEET, righe: sh.getLastRow() - 1, colonne: RF_HEADERS.length };
}

/**
 * Migra le fonti dai fogli storici al registro unico. Dedup per URL_Feed
 * normalizzata (la prima occorrenza vince, in ordine di priorità dei fogli).
 * I fogli sorgente NON vengono modificati.
 * @param {Object} [opts] {dryRun:boolean}
 */
function rfMigra(opts) {
  opts = opts || {};
  var dryRun = opts.dryRun === true;
  var ss = getMainSS();
  var sh = dryRun ? ss.getSheetByName(RF_SHEET) : _rfSheet_(true);
  var visti = _rfIndiceUrl_(sh);
  var candidate = [];
  var perFoglio = {};

  function proponi(fonte, foglio) {
    var k = _rfNorm_(fonte.urlFeed);
    if (!k || visti[k]) return;
    visti[k] = true;
    candidate.push(fonte);
    perFoglio[foglio] = (perFoglio[foglio] || 0) + 1;
  }

  // 1. FontiFeed — il foglio più recente e completo (rss→news)
  var shF = ss.getSheetByName('FontiFeed');
  if (shF && shF.getLastRow() > 1) {
    var vf = shF.getDataRange().getValues();
    var hf = vf[0].map(function (x) { return String(x || '').trim(); });
    function cf(n) { return hf.indexOf(n); }
    var fTipo = cf('Tipo'), fNome = cf('Nome'), fGr = cf('Gruppo'), fUrl = cf('URL_Feed'),
        fSito = cf('URL_Sito'), fAmb = cf('Ambito'), fCat = cf('Categoria'), fAtt = cf('Attiva'),
        fPri = cf('Priorita'),
        fScan = cf('UltimaScan'), fNTot = cf('NRecordTotali'), fNote = cf('Note');
    var MAPPA_TIPO = { rss: 'news', podcast: 'podcast', video: 'video' };
    for (var r = 1; r < vf.length; r++) {
      var row = vf[r]; if (!row[fUrl]) continue;
      var cat = MAPPA_TIPO[String(row[fTipo] || '').toLowerCase()];
      if (!cat) continue;
      var attiva = (row[fAtt] === true || String(row[fAtt]).toUpperCase() === 'TRUE');
      proponi({
        id: 'RF' + cat.toUpperCase().substring(0, 3) + '_' + r,
        categoria: cat, nome: String(row[fNome] || ''), ente: String(row[fGr] || ''),
        urlFeed: String(row[fUrl] || '').trim(), urlSito: String(row[fSito] || ''),
        formato: cat === 'video' ? 'youtube' : 'rss',
        ambiti: String(row[fAmb] || ''), stato: attiva ? 'attiva' : 'sospesa',
        // v4.28.7 — priorità e tematica COPIATE, non dedotte: la priorità
        // governa la cadenza di scansione dei podcast, la tematica alimenta
        // i filtri di 2° livello delle pagine Podcast e Video
        priorita: Number(row[fPri]) || 1,
        tematica: String((fCat >= 0 ? row[fCat] : '') || ''),
        origine: 'migrazione:FontiFeed', ultimaScan: row[fScan] || '',
        nRecordTotali: Number(row[fNTot] || 0),
        note: String(row[fNote] || ''),
        tipologie: ''
      }, 'FontiFeed');
    }
  }

  // 2. SocialFonti (→ social)
  var shS = ss.getSheetByName('SocialFonti');
  if (shS && shS.getLastRow() > 1) {
    var vs = shS.getDataRange().getValues();
    var hs = vs[0].map(function (x) { return String(x || '').trim(); });
    var sNome = hs.indexOf('Nome'), sUrl = hs.indexOf('URL'), sTipo = hs.indexOf('Tipo'),
        sAtt = hs.indexOf('Attiva'), sNote = hs.indexOf('Note');
    for (var r2 = 1; r2 < vs.length; r2++) {
      var rw = vs[r2]; if (!rw[sUrl]) continue;
      var attS = !(rw[sAtt] === false || String(rw[sAtt]).toLowerCase() === 'false');
      proponi({
        id: 'RFSOC_' + r2, categoria: 'social',
        nome: String(rw[sNome] || ''), urlFeed: String(rw[sUrl] || '').trim(),
        formato: 'rss', stato: attS ? 'attiva' : 'sospesa',
        origine: 'migrazione:SocialFonti',
        note: [String(rw[sTipo] || ''), String(rw[sNote] || '')].filter(Boolean).join(' · ')
      }, 'SocialFonti');
    }
  }

  // 3. FontiPodcast residui (audio→podcast, video→video)
  var shP = ss.getSheetByName('FontiPodcast');
  if (shP && shP.getLastRow() > 1) {
    var vp = shP.getDataRange().getValues();
    var hp = vp[0].map(function (x) { return String(x || '').trim(); });
    // v4.28.9 — schema FU17 (URL/Categoria/NRecordTotali) oltre a quello
    // storico: senza questo la migrazione ignorava tutte le fonti del foglio.
    var pNome = hp.indexOf('Nome'),
        pUrl = (hp.indexOf('URL_RSS') >= 0 ? hp.indexOf('URL_RSS') : hp.indexOf('URL')),
        pTema = (hp.indexOf('Tematica') >= 0 ? hp.indexOf('Tematica') : hp.indexOf('Categoria')),
        pAtt = hp.indexOf('Attiva'), pTipo = hp.indexOf('TipoContenuto'),
        pNum = (hp.indexOf('NumEpisodi') >= 0 ? hp.indexOf('NumEpisodi') : hp.indexOf('NRecordTotali'));
    for (var r3 = 1; r3 < vp.length; r3++) {
      var rp = vp[r3]; if (!rp[pUrl]) continue;
      // v4.28.10 — il tipo si deduce dall'URL, non dall'etichetta: il foglio
      // legacy contiene canali YouTube marcati 'audio' (Brera, MAXXI, MART,
      // Cariplo, Sandretto...). Marcarli podcast li manderebbe al parser
      // sbagliato e nella sezione sbagliata.
      // v4.28.39 — FIX: era `fsTipoDaUrl(u, ...)` con `u` non definita → crash
      var tipoC = (typeof fsTipoDaUrl === 'function')
        ? fsTipoDaUrl(rp[pUrl], (pTipo >= 0 ? rp[pTipo] : ''))
        : ((pTipo >= 0 && String(rp[pTipo]).toLowerCase() === 'video') ? 'video' : 'podcast');
      var attP = !(rp[pAtt] === false || String(rp[pAtt]).toLowerCase() === 'false');
      proponi({
        id: 'RFPOD_' + r3, categoria: tipoC,
        nome: String(rp[pNome] || ''), urlFeed: String(rp[pUrl] || '').trim(),
        formato: tipoC === 'video' ? 'youtube' : 'rss',
        stato: attP ? 'attiva' : 'sospesa', origine: 'migrazione:FontiPodcast',
        nRecordTotali: Number((pNum >= 0 ? rp[pNum] : 0) || 0),
        tematica: String((pTema >= 0 ? rp[pTema] : '') || ''),   // v4.28.7
        priorita: 1,
        note: ''
      }, 'FontiPodcast');
    }
  }

  // 4. Fonti legacy (→ news)
  var shL = ss.getSheetByName('Fonti');
  if (shL && shL.getLastRow() > 1) {
    var vl = shL.getDataRange().getValues();
    var hl = vl[0].map(function (x) { return String(x || '').trim(); });
    var lNome = hl.indexOf('Nome'), lRss = hl.indexOf('RSSURL'), lUrl = hl.indexOf('URL'),
        lAmb = hl.indexOf('Ambito'), lAtt = hl.indexOf('Attiva'), lNum = hl.indexOf('NumItemRaccolti');
    for (var r4 = 1; r4 < vl.length; r4++) {
      var rl = vl[r4];
      var feed = String((lRss >= 0 ? rl[lRss] : '') || (lUrl >= 0 ? rl[lUrl] : '') || '').trim();
      if (!feed) continue;
      var attL = (rl[lAtt] === true || String(rl[lAtt]).toLowerCase() === 'true');
      proponi({
        id: 'RFLEG_' + r4, categoria: 'news',
        nome: String(rl[lNome] || ''), urlFeed: feed,
        urlSito: String((lUrl >= 0 ? rl[lUrl] : '') || ''),
        ambiti: String((lAmb >= 0 ? rl[lAmb] : '') || ''),
        stato: attL ? 'attiva' : 'sospesa', origine: 'migrazione:Fonti',
        nRecordTotali: Number((lNum >= 0 ? rl[lNum] : 0) || 0)
      }, 'Fonti(legacy)');
    }
  }

  // 5. Fonti API strutturate (lavoro, libri, norme) — per consultabilità
  RF_FONTI_API.forEach(function (a, i) {
    proponi({
      id: 'RFAPI_' + i, categoria: a.categoria, nome: a.nome, ente: a.ente,
      urlFeed: a.url, formato: a.formato, copertura: a.copertura, tier: a.tier,
      stato: 'attiva', origine: 'seed:api',
      note: 'Fonte strutturata: lo scanner è dedicato, la riga serve a visibilità e salute'
    }, 'API strutturate');
  });

  // 6. v4.28.39 — Fonti hardcoded (news + podcast + video) mai migrate in nessun foglio.
  // NOTA: le const di Scannerbandi.js e FontiSezioni.js sono file-scoped in V8,
  // quindi li leggiamo con accessor function globali (var) definite qui sotto.
  var _hcSeed = [];
  _rfSeedHardcoded_().forEach(function(s) { _hcSeed.push(s); });
  _hcSeed.forEach(function(s, i) {
    if (!s.url) return;
    proponi({
      id: 'RFHC_' + i, categoria: s.cat, nome: s.nome, urlFeed: String(s.url).trim(),
      formato: s.cat === 'video' ? 'youtube' : 'rss', stato: 'attiva',
      tematica: s.tematica, priorita: 1,
      origine: 'migrazione:hardcoded:' + s.src,
      note: 'Migrata da array hardcoded ' + s.src
    }, 'Hardcoded(' + s.src + ')');
  });

  var rep = {
    ok: true, dryRun: dryRun, totale: candidate.length, perFoglio: perFoglio,
    perCategoria: {},
    esempi: candidate.slice(0, 10).map(function (c) { return c.categoria + ': ' + c.nome; })
  };
  candidate.forEach(function (c) { rep.perCategoria[c.categoria] = (rep.perCategoria[c.categoria] || 0) + 1; });
  if (dryRun || !candidate.length) return rep;

  var righe = candidate.map(function (c) { return _rfRiga_(RF_HEADERS, c); });
  sh.getRange(sh.getLastRow() + 1, 1, righe.length, RF_HEADERS.length).setValues(righe);
  rep.scritte = righe.length;
  Logger.log('[rfMigra] scritte ' + righe.length + ' fonti nel registro unico');
  return rep;
}

// ---------------------------------------------------------------------------
// Lettura per gli scanner + flag
// ---------------------------------------------------------------------------

function isRegistroFontiEnabled_() {
  return String(PropertiesService.getScriptProperties().getProperty(RF_FLAG_PROP)) === 'true';
}
function rfAttiva() { PropertiesService.getScriptProperties().setProperty(RF_FLAG_PROP, 'true'); return { ok: true, flag: true }; }
function rfDisattiva() { PropertiesService.getScriptProperties().setProperty(RF_FLAG_PROP, 'false'); return { ok: true, flag: false }; }

/**
 * Legge le fonti attive di una categoria nel formato che gli scanner già
 * conoscono (_ffShape_-compatibile: nome, urlFeed/url, categoria, priorita...).
 */
function rfLeggi(categoria) {
  categoria = String(categoria || '').toLowerCase();
  var sh = _rfSheet_(false);
  if (!sh || sh.getLastRow() < 2) return [];
  var v = sh.getDataRange().getValues();
  var h = v[0].map(function (x) { return String(x || '').trim(); });
  function c(n) { return h.indexOf(n); }
  var iCat = c('Categoria'), iNome = c('Nome'), iEnte = c('Ente'), iUrl = c('URL_Feed'),
      iSito = c('URL_Sito'), iForm = c('Formato'), iTier = c('Tier'), iAmb = c('Ambiti'),
      iStato = c('Stato'), iScan = c('UltimaScan'), iNTot = c('NRecordTotali'), iId = c('ID'),
      iPri = c('Priorita'), iTema = c('Tematica');
  var out = [];
  for (var r = 1; r < v.length; r++) {
    var row = v[r];
    if (String(row[iCat]).toLowerCase() !== categoria) continue;
    if (String(row[iStato]).toLowerCase() !== 'attiva') continue;
    if (String(row[iForm]).toLowerCase() === 'api') continue;  // scanner dedicati
    // v4.28.5 — VERIFICA COMPATIBILITÀ (02/08 sera): la forma DEVE passare per
    // _ffShape_, che fornisce anche gli alias MAIUSCOLI (Nome, RSSURL, URL,
    // Ambito) letti da scanSources. Senza, con il flag acceso le news si
    // sarebbero fermate in silenzio. rfLeggi restituisce ESATTAMENTE la stessa
    // forma di FontiFeed: risultati identici, cambia solo la sorgente.
    // v4.28.7 (code review C1+C2) — priorità e tematica si LEGGONO dalla riga,
    // non si deducono dal Tier: dedurle faceva finire tutte le fonti migrate a
    // priorita 2 (scanner podcast a vuoto nelle settimane dispari) e svuotava
    // la tematica (filtri di 2° livello di Podcast e Video). _ffShape_ mappa
    // categoria → tematica, quindi la tematica va passata come `categoria`.
    var base = {
      id: row[iId], nome: String(row[iNome] || ''), gruppo: String(row[iEnte] || row[iNome] || ''),
      tipo: categoria, urlFeed: String(row[iUrl] || '').trim(), urlSito: String(row[iSito] || ''),
      ambito: String(row[iAmb] || ''),
      categoria: (iTema >= 0) ? String(row[iTema] || '') : '',
      priorita: (iPri >= 0 && Number(row[iPri])) ? Number(row[iPri]) : 1,
      attiva: true
    };
    var o = (typeof _ffShape_ === 'function') ? _ffShape_(base) : base;
    o.tier = String(row[iTier] || 'B');
    o.ultimaScan = row[iScan] || '';
    o.nRecTot = Number(row[iNTot] || 0);
    out.push(o);
  }
  return out;
}

/** Scrive esito scansione sul registro (sostituisce i contatori sparsi). */
function rfAggiornaScan(urlFeed, esito, nNuovi, errore) {
  var sh = _rfSheet_(false);
  if (!sh || sh.getLastRow() < 2) return;
  var v = sh.getDataRange().getValues();
  var h = v[0].map(function (x) { return String(x || '').trim(); });
  var iU = h.indexOf('URL_Feed'), k = _rfNorm_(urlFeed);
  for (var r = 1; r < v.length; r++) {
    if (_rfNorm_(v[r][iU]) !== k) continue;
    var riga = r + 1;
    function W(col, val) { var j = h.indexOf(col); if (j >= 0) sh.getRange(riga, j + 1).setValue(val); }
    W('UltimaScan', new Date());
    W('UltimoEsito', esito || (nNuovi > 0 ? 'OK' : 'EMPTY'));
    if (nNuovi > 0) {
      W('UltimoContenuto', new Date());
      W('NRecordTotali', Number(v[r][h.indexOf('NRecordTotali')] || 0) + nNuovi);
      W('FailConsecutivi', 0);
    }
    if (errore) {
      W('UltimoErrore', String(errore).substring(0, 180));
      W('FailConsecutivi', Number(v[r][h.indexOf('FailConsecutivi')] || 0) + 1);
    }
    return;
  }
}

// ---------------------------------------------------------------------------
// CANCELLO DI PARITÀ — v4.28.5
// Lo switch al registro NON deve modificare i risultati (requisito Silvano
// 02/08 sera): questa funzione confronta, per ogni tipo, ciò che gli scanner
// vedrebbero OGGI (FontiFeed) con ciò che vedrebbero DOPO (RegistroFonti).
// Lo switch è autorizzato solo quando mancanti=0 per ogni tipo.
// ---------------------------------------------------------------------------

function rfConfronto() {
  var out = { ok: true, verdetto: '', perTipo: {} };
  var MAPPA = { rss: 'news', podcast: 'podcast', video: 'video' };
  var pronte = 0, tipi = 0;

  Object.keys(MAPPA).forEach(function (tipo) {
    tipi++;
    var box = { flagFontiFeed: null, baseline: '', fontiOggi: 0, fontiRegistro: 0,
                mancantiNelRegistro: 0, esempiMancanti: [], inPiuNelRegistro: 0,
                campiDiversi: 0, esempiCampiDiversi: [], parita: false };

    // v4.28.7 (code review C3) — BASELINE CORRETTA: la sorgente che gli
    // scanner usano OGGI dipende dal flag per tipo. Se FontiFeed è OFF la
    // produzione legge i fogli legacy, quindi confrontare con _ffReadFromFeed_
    // darebbe un verde falso. Si usa getFeedSources neutralizzando SOLO il
    // flag registro, così la baseline è davvero ciò che gira adesso.
    // v4.62.1 — SOLA LETTURA: prima si spegneva davvero USE_REGISTRO_FONTI
    // per qualche istante (pagina pubblica ?diag=confronto): uno scanner in
    // corso poteva trovare 0 fonti, e due confronti simultanei potevano
    // lasciare il registro spento. Ora si chiede a getFeedSources di
    // ignorare il registro senza scrivere nulla.
    var vecchie = [], nuove = [];
    try {
      box.flagFontiFeed = (typeof isFontiFeedEnabled_ === 'function') ? isFontiFeedEnabled_(tipo) : null;
      vecchie = getFeedSources(tipo, { ignoraRegistro: true });
      box.baseline = box.flagFontiFeed ? 'FontiFeed' : 'legacy';
    } catch (e) { box.errore = e.message; }

    try { nuove = rfLeggi(MAPPA[tipo]); } catch (e2) { box.errore = (box.errore || '') + ' ' + e2.message; }
    box.fontiOggi = vecchie.length;
    box.fontiRegistro = nuove.length;

    function indice(arr) {
      var m = {};
      arr.forEach(function (f) { var k = _rfNorm_(f.urlFeed || f.url); if (k) m[k] = f; });
      return m;
    }
    var mv = indice(vecchie), mn = indice(nuove);

    // (a) fonti che sparirebbero
    Object.keys(mv).forEach(function (k) {
      if (!(k in mn)) {
        box.mancantiNelRegistro++;
        if (box.esempiMancanti.length < 6) box.esempiMancanti.push(mv[k].nome || k);
      }
    });
    Object.keys(mn).forEach(function (k) { if (!(k in mv)) box.inPiuNelRegistro++; });

    // (b) fonti presenti in entrambe ma con CAMPI OPERATIVI diversi: la
    // priorità governa la cadenza di scansione, la tematica i filtri di 2°
    // livello, l'ambito lo smistamento. Un solo campo diverso = risultati
    // diversi, anche con l'elenco delle URL identico.
    Object.keys(mv).forEach(function (k) {
      if (!(k in mn)) return;
      var a = mv[k], b = mn[k], diff = [];
      if ((Number(a.priorita) || 1) !== (Number(b.priorita) || 1)) diff.push('priorita ' + a.priorita + '→' + b.priorita);
      if (String(a.tematica || '') !== String(b.tematica || '')) diff.push('tematica "' + (a.tematica || '') + '"→"' + (b.tematica || '') + '"');
      if (String(a.ambito || '') !== String(b.ambito || '')) diff.push('ambito "' + (a.ambito || '') + '"→"' + (b.ambito || '') + '"');
      if (diff.length) {
        box.campiDiversi++;
        if (box.esempiCampiDiversi.length < 6) box.esempiCampiDiversi.push((a.nome || k) + ': ' + diff.join(', '));
      }
    });

    box.parita = (box.mancantiNelRegistro === 0 && box.campiDiversi === 0);
    if (box.parita) pronte++;
    out.perTipo[tipo] = box;
  });

  out.verdetto = (pronte === tipi)
    ? 'PRONTO: nessuna fonte sparirebbe e nessun campo operativo cambia (priorità, tematica, ambito). Lo switch non modifica i risultati.'
    : 'NON PRONTO: ' + (tipi - pronte) + ' tipo/i con differenze. Vedi mancantiNelRegistro e campiDiversi.';
  out.nota = 'La baseline è la sorgente che gli scanner usano ADESSO (flag FontiFeed per tipo), non FontiFeed a prescindere.';
  return out;
}

// ---------------------------------------------------------------------------
// Stato — la vista d'ordine richiesta: numeri per categoria, non impressioni
// ---------------------------------------------------------------------------

function rfStato() {
  var sh = _rfSheet_(false);
  if (!sh) return { ok: false, errore: 'Registro non ancora creato: eseguire prima Setup' };
  if (sh.getLastRow() < 2) return { ok: true, vuoto: true, flag: isRegistroFontiEnabled_() };
  var v = sh.getDataRange().getValues();
  var h = v[0].map(function (x) { return String(x || '').trim(); });
  function c(n) { return h.indexOf(n); }
  var iCat = c('Categoria'), iStato = c('Stato'), iScan = c('UltimaScan'),
      iUC = c('UltimoContenuto'), iFail = c('FailConsecutivi');
  var ora = Date.now(), per = {};
  for (var r = 1; r < v.length; r++) {
    var cat = String(v[r][iCat] || '?').toLowerCase();
    if (!per[cat]) per[cat] = { totali: 0, attive: 0, quarantena: 0, sospese: 0, morte: 0, scan7gg: 0, contenuto30gg: 0, inErrore: 0 };
    var P = per[cat]; P.totali++;
    var st = String(v[r][iStato] || '').toLowerCase();
    if (st === 'attiva') P.attive++;
    else if (st === 'quarantena') P.quarantena++;
    else if (st === 'morta') P.morte++;
    else P.sospese++;
    function eta(x) { var d = (x instanceof Date) ? x : (x ? new Date(x) : null); return (d && !isNaN(d)) ? (ora - d.getTime()) / 86400000 : null; }
    var eScan = eta(v[r][iScan]); if (eScan !== null && eScan <= 7) P.scan7gg++;
    var eCont = eta(v[r][iUC]); if (eCont !== null && eCont <= 30) P.contenuto30gg++;
    if (Number(v[r][iFail] || 0) >= 3) P.inErrore++;
  }
  return { ok: true, flag: isRegistroFontiEnabled_(), totale: sh.getLastRow() - 1, perCategoria: per };
}

// ---------------------------------------------------------------------------
// v4.28.40 — Riallinea stato attiva/sospesa confrontando coi fogli sorgente
// ---------------------------------------------------------------------------

function rfRiallineaStato(opts) {
  opts = opts || {};
  var dryRun = opts.dryRun === true;
  var ss = getMainSS();
  var sh = ss.getSheetByName(RF_SHEET);
  if (!sh || sh.getLastRow() < 2) return { ok: false, errore: 'RegistroFonti vuoto' };

  // Costruisci set URL attive dai fogli sorgente
  var attiveUrl = {};

  // FontiFeed
  var shF = ss.getSheetByName('FontiFeed');
  if (shF && shF.getLastRow() > 1) {
    var vf = shF.getDataRange().getValues(); var hf = vf[0];
    var fUrl = hf.indexOf('URL_Feed'), fAtt = hf.indexOf('Attiva');
    for (var r = 1; r < vf.length; r++) {
      var att = vf[r][fAtt];
      if (att === true || att === 'TRUE' || att === 'true' || att === 'Sì' || att === 'Si' || att === 'si' || att === 1 || att === '1') {
        attiveUrl[_rfNorm_(vf[r][fUrl])] = true;
      }
    }
  }

  // SocialFonti
  var shS = ss.getSheetByName('SocialFonti');
  if (shS && shS.getLastRow() > 1) {
    var vs = shS.getDataRange().getValues(); var hs = vs[0];
    var sUrl = hs.indexOf('URL'), sAtt = hs.indexOf('Attiva');
    for (var r2 = 1; r2 < vs.length; r2++) {
      var att2 = vs[r2][sAtt];
      if (att2 !== false && att2 !== 'FALSE' && att2 !== 'false' && att2 !== 0) {
        attiveUrl[_rfNorm_(vs[r2][sUrl])] = true;
      }
    }
  }

  // FontiPodcast
  var shP = ss.getSheetByName('FontiPodcast');
  if (shP && shP.getLastRow() > 1) {
    var vp = shP.getDataRange().getValues(); var hp = vp[0];
    var pUrl = (hp.indexOf('URL_RSS') >= 0 ? hp.indexOf('URL_RSS') : hp.indexOf('URL'));
    var pAtt = hp.indexOf('Attiva');
    for (var r3 = 1; r3 < vp.length; r3++) {
      var att3 = vp[r3][pAtt];
      if (att3 === true || att3 === 'TRUE' || att3 === 'true' || att3 === 'Sì' || att3 !== false) {
        attiveUrl[_rfNorm_(vp[r3][pUrl])] = true;
      }
    }
  }

  // Fonti legacy
  var shL = ss.getSheetByName('Fonti');
  if (shL && shL.getLastRow() > 1) {
    var vl = shL.getDataRange().getValues(); var hl = vl[0];
    var lRss = hl.indexOf('RSSURL'), lUrl = hl.indexOf('URL'), lAtt = hl.indexOf('Attiva');
    for (var r4 = 1; r4 < vl.length; r4++) {
      if (vl[r4][lAtt] === true || String(vl[r4][lAtt]).toLowerCase() === 'true') {
        var feed = String(vl[r4][lRss >= 0 ? lRss : lUrl] || '').trim();
        if (feed) attiveUrl[_rfNorm_(feed)] = true;
      }
    }
  }

  // Hardcoded — sempre attive
  var hcFonti = _rfSeedHardcoded_();
  hcFonti.forEach(function(f) { if (f.url) attiveUrl[_rfNorm_(f.url)] = true; });

  // API — sempre attive
  RF_FONTI_API.forEach(function(a) { attiveUrl[_rfNorm_(a.url)] = true; });

  // Ora aggiorna il RegistroFonti
  var v = sh.getDataRange().getValues();
  var h = v[0].map(function(x) { return String(x || '').trim(); });
  var iUrl = h.indexOf('URL_Feed'), iStato = h.indexOf('Stato');
  var attivate = 0, totChecked = 0;

  for (var rr = 1; rr < v.length; rr++) {
    var k = _rfNorm_(v[rr][iUrl]);
    totChecked++;
    if (attiveUrl[k] && String(v[rr][iStato]).toLowerCase() !== 'attiva') {
      if (!dryRun) sh.getRange(rr + 1, iStato + 1).setValue('attiva');
      attivate++;
    }
  }

  return { ok: true, dryRun: dryRun, totChecked: totChecked, attivate: attivate,
           fontiAttiveNeiSorgenti: Object.keys(attiveUrl).length };
}

// ---------------------------------------------------------------------------
// v4.28.41 — Fix campi operativi post-migrazione
// La migrazione ha copiato dati sporchi (log diagnosi in Tematica, numeri in Ambito).
// Questa funzione riallinea i campi confrontando coi fogli sorgente originali.
// ---------------------------------------------------------------------------

function rfFixCampiOperativi(opts) {
  opts = opts || {};
  var dryRun = opts.dryRun === true;
  var ss = getMainSS();
  var sh = ss.getSheetByName(RF_SHEET);
  if (!sh || sh.getLastRow() < 2) return { ok: false, errore: 'RegistroFonti vuoto' };

  var v = sh.getDataRange().getValues();
  var h = v[0].map(function(x) { return String(x || '').trim(); });
  var iUrl = h.indexOf('URL_Feed'), iTema = h.indexOf('Tematica'),
      iAmb = h.indexOf('Ambiti'), iPri = h.indexOf('Priorita'), iOrig = h.indexOf('Origine');

  // Costruisci indice sorgente da FontiFeed (campi ORIGINALI puliti)
  var ffIndex = {};
  var shF = ss.getSheetByName('FontiFeed');
  if (shF && shF.getLastRow() > 1) {
    var vf = shF.getDataRange().getValues(); var hf = vf[0];
    var fUrl = hf.indexOf('URL_Feed'), fAmb = hf.indexOf('Ambito'),
        fAmbL = hf.indexOf('AmbitoLabel'), fPri = hf.indexOf('Priorita'),
        fCat = hf.indexOf('Categoria'), fNote = hf.indexOf('Note');
    for (var r = 1; r < vf.length; r++) {
      var k = _rfNorm_(vf[r][fUrl]);
      if (!k) continue;
      var catVal = fCat >= 0 ? String(vf[r][fCat] || '') : '';
      // Se la categoria contiene log di diagnosi, non è una tematica valida
      var catClean = (catVal.indexOf('[diagnosi') >= 0 || catVal.indexOf('FEED OK') >= 0) ? '' : catVal;
      ffIndex[k] = {
        ambito: fAmbL >= 0 ? String(vf[r][fAmbL] || '') : '',
        ambitoNum: fAmb >= 0 ? vf[r][fAmb] : '',
        priorita: fPri >= 0 ? Number(vf[r][fPri]) || 1 : 1,
        tematica: catClean
      };
    }
  }

  // Indice dalle fonti hardcoded (hanno tematica/ambito puliti)
  var hcIndex = {};
  _rfSeedHardcoded_().forEach(function(s) {
    if (s.url) hcIndex[_rfNorm_(s.url)] = { tematica: s.tematica || '', ambito: '' };
  });

  var fixes = 0, dettagli = [];
  for (var rr = 1; rr < v.length; rr++) {
    var ku = _rfNorm_(v[rr][iUrl]);
    var changed = false;
    var row = rr + 1;

    // Fix 1: tematica con log di diagnosi → pulisci
    var tema = String(v[rr][iTema] || '');
    if (tema.indexOf('[diagnosi') >= 0 || tema.indexOf('FEED OK') >= 0 || tema.indexOf('migrata da FontiPodcast') >= 0) {
      var nuovaTema = '';
      if (hcIndex[ku]) nuovaTema = hcIndex[ku].tematica;
      else if (ffIndex[ku] && ffIndex[ku].tematica) nuovaTema = ffIndex[ku].tematica;
      if (!dryRun) sh.getRange(row, iTema + 1).setValue(nuovaTema);
      changed = true;
    }

    // Fix 2: ambito è un numero → svuota (il numero era l'indice, non l'etichetta)
    var amb = String(v[rr][iAmb] || '');
    if (/^\d+$/.test(amb.trim())) {
      var nuovoAmb = '';
      if (ffIndex[ku] && ffIndex[ku].ambito) nuovoAmb = ffIndex[ku].ambito;
      if (!dryRun) sh.getRange(row, iAmb + 1).setValue(nuovoAmb);
      changed = true;
    }

    // Fix 3: priorità — riallinea con FontiFeed originale
    if (ffIndex[ku] && Number(v[rr][iPri]) !== ffIndex[ku].priorita) {
      if (!dryRun) sh.getRange(row, iPri + 1).setValue(ffIndex[ku].priorita);
      changed = true;
    }

    if (changed) {
      fixes++;
      if (dettagli.length < 10) dettagli.push(String(v[rr][h.indexOf('Nome')] || ku));
    }
  }

  return { ok: true, dryRun: dryRun, fontiCorrette: fixes, totale: v.length - 1, esempi: dettagli };
}

// ---------------------------------------------------------------------------
// v4.28.42 — Archivia fogli legacy (rinomina con prefisso * per 2 settimane)
// ---------------------------------------------------------------------------

function rfArchiviaFogliLegacy(opts) {
  opts = opts || {};
  var dryRun = opts.dryRun === true;
  var ss = getMainSS();
  var FOGLI_LEGACY = [
    'Fonti',           // news RSS legacy → ora in RegistroFonti (cat: news)
    'FontiFeed',       // intermedio unificato → ora in RegistroFonti
    'FontiPodcast',    // podcast legacy → ora in RegistroFonti (cat: podcast/video)
    'FontiNews',       // pianificato mai usato → ora in RegistroFonti
    'FontiVideo',      // pianificato mai usato → ora in RegistroFonti
    'SocialFonti'      // social wall → ora in RegistroFonti (cat: social)
  ];
  var rinominati = [], giaStar = [], nonTrovati = [];
  FOGLI_LEGACY.forEach(function(nome) {
    var sh = ss.getSheetByName(nome);
    var shStar = ss.getSheetByName('* ' + nome + ' (non utilizzare)');
    if (shStar) { giaStar.push(nome); return; }
    if (!sh) { nonTrovati.push(nome); return; }
    if (!dryRun) sh.setName('* ' + nome + ' (non utilizzare)');
    rinominati.push(nome);
  });
  return { ok: true, dryRun: dryRun, rinominati: rinominati, giaStar: giaStar, nonTrovati: nonTrovati,
           nota: 'I fogli rinominati restano visibili come archivio per 2 settimane. Poi si cancellano.' };
}

// ---------------------------------------------------------------------------
// Self-test
// ---------------------------------------------------------------------------

function rfSelfTest() {
  var pass = 0, fail = 0, falliti = [];
  function eq(nome, atteso, ottenuto) {
    if (String(atteso) === String(ottenuto)) pass++;
    else { fail++; falliti.push(nome + ': atteso ' + atteso + ', ottenuto ' + ottenuto); }
  }
  // riga per nome colonna con header riordinato
  var hdr = ['Stato', 'URL_Feed', 'ID', 'Categoria', 'Tier'];
  var riga = _rfRiga_(hdr, { id: 'X', categoria: 'podcast', urlFeed: 'http://a', stato: 'quarantena', tier: 'A' });
  eq('riga.Stato', 'quarantena', riga[0]);
  eq('riga.URL_Feed', 'http://a', riga[1]);
  eq('riga.ID', 'X', riga[2]);
  eq('riga.Categoria', 'podcast', riga[3]);
  eq('riga.Tier', 'A', riga[4]);
  // default stato attiva
  var r2 = _rfRiga_(['Stato'], { id: 'Y', categoria: 'news', urlFeed: 'u' });
  eq('stato default', 'attiva', r2[0]);
  // normalizzazione URL
  eq('norm URL', _rfNorm_('https://x.it/f/'), _rfNorm_('http://x.it/f'));
  // schema: nessuna colonna duplicata
  var seen = {}, dup = 0;
  RF_HEADERS.forEach(function (n) { if (seen[n]) dup++; seen[n] = 1; });
  eq('header senza duplicati', 0, dup);
  // categorie: tutte le API seed hanno categoria valida
  var catKo = RF_FONTI_API.filter(function (a) { return RF_CATEGORIE.indexOf(a.categoria) < 0; }).length;
  eq('API seed con categoria valida', 0, catKo);
  // REGRESSIONE v4.28.5: la forma di rfLeggi deve includere gli alias
  // MAIUSCOLI (Nome, RSSURL, URL) che scanSources legge. Senza il passaggio
  // per _ffShape_, con il flag acceso le news si fermavano in silenzio.
  if (typeof _ffShape_ === 'function') {
    var forma = _ffShape_({ id: 'T', nome: 'Prova', tipo: 'news', urlFeed: 'https://x.it/f' });
    eq('alias RSSURL presente', 'https://x.it/f', forma.RSSURL);
    eq('alias Nome presente', 'Prova', forma.Nome);
    eq('alias url presente', 'https://x.it/f', forma.url);
  }
  return { ok: fail === 0, pass: pass, fail: fail, totale: pass + fail, falliti: falliti };
}

// ---------------------------------------------------------------------------
// v4.28.39 — Seed fonti hardcoded (Scannerbandi.js const sono file-scoped)
// Questa funzione è var→globale, così rfMigra() può leggerle.
// ---------------------------------------------------------------------------
var _rfSeedHardcoded_ = function() {
  var out = [];
  // Legge gli array da Scannerbandi.js tramite accessor globali
  var arrays = [
    { fn: '_rfGetFontiNewsIstituzionali_', cat: 'news', src: 'FONTI_NEWS_ISTITUZIONALI' },
    { fn: '_rfGetFontiArticoliArte_',      cat: 'news', src: 'FONTI_ARTICOLI_ARTE' },
    { fn: '_rfGetFontiAICultura_',         cat: 'news', src: 'FONTI_AI_CULTURA' },
    { fn: '_rfGetFontiPodcast_',           cat: 'podcast', src: 'FONTI_PODCAST' },
    { fn: '_rfGetCanaliVideo_',            cat: 'video', src: 'FS_CANALI_VIDEO' }
  ];
  arrays.forEach(function(a) {
    var getter = (typeof this[a.fn] === 'function') ? this[a.fn] : null;
    if (!getter) return;
    var fonti = getter();
    if (!fonti || !fonti.length) return;
    fonti.forEach(function(f) {
      if (!f.url) return;
      out.push({
        cat: a.cat, nome: f.nome, url: f.url,
        tematica: f.tematica || f.ambito || f.cat || 'cultura',
        src: a.src
      });
    });
  });
  return out;
};

// ---------------------------------------------------------------------------
// v4.28.60 — Backfill colonna 'Ambiti' per le fonti NEWS (fix filtro tematiche)
//
// PROBLEMA: 475 delle 500 news più recenti in Items hanno Ambito vuoto, quindi
// il filtro "Tutte le tematiche" della pagina News esclude quasi tutto. Causa:
// le fonti news migrate nel RegistroFonti hanno la colonna 'Ambiti' vuota
// (il valore numerico 1-5 della migrazione è finito sotto la colonna 'Origine'
// per un disallineamento di schema, e rfFixCampiOperativi svuota i numeri).
//
// La colonna 'Ambiti' contiene ETICHETTE (vedi rfFixCampiOperativi Fix 2, che
// cancella i numeri): scriviamo quindi AMBITO_LABEL[n]. Il frontend riclassifica
// l'etichetta col regex di _ambNum_, e saveItem la propaga alle nuove news.
//
// Ordine di assegnazione per ogni fonte senza ambito:
//   1) mappa esplicita per testata (curata a mano, la più affidabile)
//   2) parole chiave su Nome + Tematica
//   3) valore 1-5 recuperato dalla colonna 'Origine' (curatela della migrazione)
//   (v4.28.63: rimosso il default 1 — le fonti non classificabili restano vuote)
// Idempotente: le etichette già presenti non vengono toccate.
// ---------------------------------------------------------------------------

var RF_AMBITI_MAPPA_FONTI = [
  { re: /iidea|archeolab|\baiem\b/i,                                                        amb: 2 },
  { re: /agenda dig|ai news|mit technology|we make money|culture digitali|europeana|cordis|tafter|agcult|agenziacult/i, amb: 5 },
  { re: /symbola|federculture|fondazion|welfare|europa creativa|europafacile|anci |cultural found|coe culture/i,        amb: 4 },
  { re: /artribune|exibart|archdaily|designboom|hyperallergic|artspecialday|frizzifrizzi|artnet|artnews|artforum|artsy|flash art|arte\.it|itinerari arte|finestre sull|giornale dell'arte|art newspaper|v&a|artefatti|domus|patrimonio culturale/i, amb: 3 }
];

/** Parole chiave su nome+tematica della fonte (specifiche prima di generiche). */
function _rfAmbitoDaTesto_(t) {
  var v = String(t || '').toLowerCase();
  if (/inclusi|accessib|gaming|disabilit|\blis\b|\bcaa\b/.test(v))                         return 2;
  if (/\bai\b|intelligenza|digital|tecnolog|innovaz|governance|fundrais/.test(v))          return 5;
  if (/welfare|comunit|partecipaz|audience|sociale/.test(v))                               return 4;
  if (/mostr|exhib|\barte\b|\bart\b|museo|musei|museum|patrimoni|heritage|archeolog|design|architett|cinema|teatro|music|libr|editoria|letteratur/.test(v)) return 3;
  if (/identit|narrazion|storytelling|tendenz/.test(v))                                    return 1;
  return 0;
}

function rfBackfillAmbiti(opts) {
  opts = opts || {};
  var dryRun = opts.dryRun === true;
  var sh = _rfSheet_(false);
  if (!sh || sh.getLastRow() < 2) return { ok: false, errore: 'RegistroFonti assente o vuoto' };

  var v = sh.getDataRange().getValues();
  var h = v[0].map(function (x) { return String(x || '').trim(); });
  var iCat = h.indexOf('Categoria'), iNome = h.indexOf('Nome'), iAmb = h.indexOf('Ambiti'),
      iTema = h.indexOf('Tematica'), iOrig = h.indexOf('Origine');
  if (iCat < 0 || iNome < 0 || iAmb < 0) return { ok: false, errore: 'colonne Categoria/Nome/Ambiti assenti' };

  var ricalcola = opts.ricalcola === true;
  var rep = { ok: true, dryRun: dryRun, ricalcola: ricalcola, esaminate: 0, aggiornate: 0, invariate: 0,
              nonClassificabili: 0, svuotate: 0,
              perAmbito: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 }, esempi: [] };
  // batch write: 1 setValues sull'intera colonna anziché N setValue (v4.28.44)
  var colAmb = v.slice(1).map(function (row) { return [row[iAmb]]; });

  for (var r = 1; r < v.length; r++) {
    if (String(v[r][iCat] || '').toLowerCase() !== 'news') continue;
    rep.esaminate++;

    var attuale = String(v[r][iAmb] || '').trim();
    // v4.28.63 — ricalcola: le fonti con etichetta ambito 1 possono averla avuta
    // dal vecchio default; si rivalutano (e si svuotano se non classificabili).
    var rivaluta = ricalcola && attuale === String(AMBITO_LABEL[1]);
    if (attuale && !/^\d+$/.test(attuale) && !rivaluta) { rep.invariate++; continue; } // etichetta già presente
    if (rivaluta) attuale = '';

    var nome = String(v[r][iNome] || '');
    var tema = iTema >= 0 ? String(v[r][iTema] || '') : '';
    var orig = iOrig >= 0 ? String(v[r][iOrig] || '').trim() : '';

    var n = 0;
    if (/^[1-5]$/.test(attuale)) n = Number(attuale); // numero già in colonna → traduci in etichetta
    if (!n) { for (var m = 0; m < RF_AMBITI_MAPPA_FONTI.length; m++) { if (RF_AMBITI_MAPPA_FONTI[m].re.test(nome)) { n = RF_AMBITI_MAPPA_FONTI[m].amb; break; } } }
    if (!n) n = _rfAmbitoDaTesto_(nome + ' ' + tema);
    if (!n && /^[1-5]$/.test(orig)) n = Number(orig);
    // v4.28.63 — niente più default 1: una fonte non classificabile resta senza
    // ambito, così saveItem classifica le sue news dal testo dell'articolo.
    if (rivaluta && n === 1) { rep.invariate++; continue; }
    if (rivaluta && !n) {
      colAmb[r - 1] = [''];
      rep.aggiornate++; rep.svuotate++;
      if (rep.esempi.length < 12) rep.esempi.push(nome + ' : 1 → vuoto');
      continue;
    }
    if (!n) { rep.nonClassificabili++; continue; }

    var label = (typeof AMBITO_LABEL !== 'undefined' && AMBITO_LABEL[n]) ? AMBITO_LABEL[n] : String(n);
    colAmb[r - 1] = [label];
    rep.aggiornate++;
    rep.perAmbito[n]++;
    if (rep.esempi.length < 12) rep.esempi.push(nome + ' → ' + n + ' (' + label + ')');
  }

  if (!dryRun && rep.aggiornate > 0) {
    // v4.28.63 — scrittura a colonna intera da snapshot: se nel frattempo le
    // righe sono cambiate (aggiunte/cancellate/riordinate) i valori finirebbero
    // sulle righe sbagliate. Ricontrolla la colonna Nome e annulla se diversa.
    if (!_ocStessaColonna_(sh, iNome, v)) {
      return { ok: false, errore: 'RegistroFonti modificato durante il backfill: nessuna scrittura, riprovare.' };
    }
    sh.getRange(2, iAmb + 1, colAmb.length, 1).setValues(colAmb);
  }
  rep.nota = dryRun ? 'Anteprima: nessuna scrittura. Le NUOVE news erediteranno l\'ambito dalla fonte; le news già in archivio restano classificate dal fallback frontend.' :
                      'Ambiti scritti. Le news raccolte d\'ora in poi nascono classificate.';
  return rep;
}
