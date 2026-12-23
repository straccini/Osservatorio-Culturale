// ============================================================================
//  LibriDaNews_v1.js — Le news che parlano di UN libro diventano schede Libri
// ----------------------------------------------------------------------------
//  Osservatorio Culturale — Sinopia / Silvano Straccini · v4.43.0 (2026-10-31)
//
//  RICHIESTA (31/10): quando una news parla in modo dettagliato di un libro a
//  contenuto culturale, museale, turistico o di rigenerazione a base culturale,
//  il contenuto va SPOSTATO nella sezione Libri. Le news delle case editrici
//  (fonti con Tipologie = "editore" nel RegistroFonti) sono sempre esaminate.
//
//  FLUSSO
//   1. Candidate: ultime 1.500 righe di Items, non archiviate, non ancora
//      esaminate (colonna LibroCheck vuota), entro `giorni`. Passano se il testo
//      ha segnali da libro (regex) oppure se la fonte è una casa editrice.
//   2. Claude decide a lotti di 10: è davvero su UN libro preciso e pertinente?
//      Se sì estrae titolo, autore, editore, anno, ambito, descrizione.
//      Senza Claude (API giù / limite) il giro si SALTA: niente euristica.
//   3. Applica: nuova riga in Pubblicazioni (Fonte "News: <testata>", Link =
//      articolo) e la news viene nascosta (Archiviato = TRUE). In LibroCheck
//      resta "libro:<ID>" (spostata) oppure "no" (esaminata, non è un libro).
//
//  REVERSIBILE: per riportare una news basta Archiviato = FALSE in Items
//  (e Stato = archiviato sulla scheda in Pubblicazioni).
//  Endpoint: ?op=libriDaNewsDry (anteprima, nessuna scrittura) | libriDaNewsApply
//  Cron: libriDaNewsRun, giornaliero; sospendibile come gli altri agenti.
// ============================================================================

var LDN_FINESTRA_RIGHE = 1500;
var LDN_LOTTO = 10;
var LDN_CAP_DEFAULT = 40;          // candidate per giro (= 4 chiamate Claude)
var LDN_COL_CHECK = 'LibroCheck';

// Segnali da libro nel titolo/sommario (IT + EN). Larghi di proposito: decide Claude.
var LDN_SEGNALI_RE = /\b(libr[oi]|volume|saggio|monografi|catalogo|edit[oa] da|edizion[ei]|casa editrice|editore|in libreria|presentazione del (?:libro|volume|saggio)|present[ai] (?:il|il suo) (?:libro|volume)|pubblicat[oa] da|a cura di|isbn|recension|book|publish|monograph|catalogue|anthology)/i;

/** @private Nomi (minuscoli) delle fonti marcate "editore" nel RegistroFonti. */
function _ldnFontiEditori_() {
  var out = {};
  try {
    var sh = getMainSS().getSheetByName(typeof RF_SHEET !== 'undefined' ? RF_SHEET : 'RegistroFonti');
    if (!sh || sh.getLastRow() < 2) return out;
    var v = sh.getDataRange().getValues();
    var h = v[0].map(function (x) { return String(x || '').trim(); });
    var iNome = h.indexOf('Nome'), iTip = h.indexOf('Tipologie');
    if (iNome < 0 || iTip < 0) return out;
    for (var r = 1; r < v.length; r++) {
      if (/editore/i.test(String(v[r][iTip] || ''))) out[String(v[r][iNome] || '').trim().toLowerCase()] = true;
    }
  } catch (e) { Logger.log('[ldn] fonti editori: ' + e.message); }
  return out;
}

/** @private Forma della risposta di Claude per la classificazione (output strutturato). */
var LDN_SCHEMA_ESITI = {
  type: 'object',
  properties: {
    notizie: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          n: { type: 'integer' },
          libro: { type: 'boolean' },
          titolo: { type: 'string' },
          autore: { type: 'string' },
          editore: { type: 'string' },
          anno: { type: 'string' },
          ambito: { type: 'integer', enum: [1, 2, 3, 4, 5] },
          descrizione: { type: 'string' }
        },
        required: ['n', 'libro'],              // con libro=false bastano questi due
        additionalProperties: false
      }
    }
  },
  required: ['notizie'],
  additionalProperties: false
};

/** @private Chiede a Claude quali candidate sono libri. null = API non disponibile. */
function _ldnClassifica_(lotto, apiKey) {
  var lista = lotto.map(function (c, i) {
    return (i + 1) + '. [' + c.fonte + '] ' + c.titolo + (c.testo ? '\n   ' + c.testo.substring(0, 500) : '');
  }).join('\n');
  var prompt = 'Sei il redattore della sezione LIBRI dell\'Osservatorio Culturale Sinopia (musei, patrimonio, '
    + 'luoghi della cultura, turismo culturale, rigenerazione a base culturale, politiche culturali).\n\n'
    + 'Per ogni notizia decidi se parla IN MODO DETTAGLIATO di UN libro preciso (uscita, presentazione, '
    + 'recensione, intervista sul libro, catalogo di mostra) con un titolo identificabile, E se quel libro '
    + 'è pertinente ai temi sopra.\n'
    + 'Rispondi libro=false se: il libro è solo citato di passaggio; si parla di fiere, premi o classifiche in '
    + 'generale; è narrativa o saggistica senza legame con cultura, patrimonio, musei, turismo o territori; '
    + 'è un articolo scientifico o una rivista.\n\n'
    + 'NOTIZIE:\n' + lista + '\n\n'
    + 'In "notizie" metti un oggetto per notizia, nello stesso ordine, con questa forma:\n'
    + '{"notizie":[{"n":1,"libro":true,"titolo":"titolo del libro","autore":"Nome Cognome o AA.VV.","editore":"",'
    + '"anno":"<anno di pubblicazione, 4 cifre>","ambito":<intero da 1 a 5>,"descrizione":"max 40 parole in italiano sul contenuto del libro"}, '
    + '{"n":2,"libro":false}]}\n'
    + 'ambito: 1 identità e narrazione, 2 inclusione e accessibilità, 3 programma mostre collezioni, '
    + '4 comunità welfare turismo e territori, 5 digitale AI governance. Lascia "" i campi che non conosci.\n'
    + 'I testi tra < > sono segnaposto: sostituiscili con i dati del libro, senza copiarli e senza < >.';
  var model = (typeof OC_CLAUDE_MODEL !== 'undefined') ? OC_CLAUDE_MODEL : 'claude-haiku-4-5-20251001';
  var r = _claudeApiCall_(apiKey, model, prompt, 2500, 2, LDN_SCHEMA_ESITI);
  if (r.fallback) return null;
  var js = (typeof _cleanParseJson_ === 'function') ? _cleanParseJson_(r.text) : null;
  return (js && Array.isArray(js.notizie)) ? js.notizie : [];   // vuoto/troncato: lotto "saltato"
}

/**
 * Esamina le news recenti e sposta nei Libri quelle dedicate a un libro.
 * @param {Object} opts { dryRun: bool, giorni: int (default 30), cap: int (default 40) }
 */
function libriDaNews(opts) {
  opts = opts || {};
  var dryRun = opts.dryRun !== false;           // di default anteprima
  var giorni = Number(opts.giorni) || 30;
  var cap = Math.min(Number(opts.cap) || LDN_CAP_DEFAULT, 120);
  var rep = { ok: true, dryRun: dryRun, esaminate: 0, libri: [], nonLibri: 0, saltate: 0, motivoSkip: '' };

  var apiKey = (typeof _claudeKey_ === 'function') ? _claudeKey_() : '';
  if (!apiKey || typeof _claudeApiCall_ !== 'function') { rep.motivoSkip = 'Claude non configurato: giro saltato'; return rep; }

  var lock = LockService.getScriptLock();
  if (!dryRun && !lock.tryLock(30000)) { rep.ok = false; rep.motivoSkip = 'altro giro in corso'; return rep; }
  try {
    var ss = getMainSS();
    var shI = ss.getSheetByName((typeof SH !== 'undefined' && SH.ITEMS) ? SH.ITEMS : 'Items');
    var shL = ss.getSheetByName((typeof SH !== 'undefined' && SH.LIBRI) ? SH.LIBRI : 'Pubblicazioni');
    if (!shI || !shL) { rep.ok = false; rep.motivoSkip = 'fogli Items/Pubblicazioni assenti'; return rep; }

    var lastC = shI.getLastColumn();
    var head = shI.getRange(1, 1, 1, lastC).getValues()[0].map(function (x) { return String(x || '').trim(); });
    var iTit = _findCol_(head, ['Titolo']), iFon = _findCol_(head, ['Fonte']),
        iUrl = _findCol_(head, ['FonteURL', 'Link', 'URL']), iSom = _findCol_(head, ['SommarioAI', 'Sommario']),
        iEst = _findCol_(head, ['Estratto']), iArc = _findCol_(head, ['Archiviato']),
        iDat = _findCol_(head, ['DataAcquisizione', 'DataPubblicazione', 'Data']),
        iChk = head.indexOf(LDN_COL_CHECK);
    if (iTit < 0 || iArc < 0) { rep.ok = false; rep.motivoSkip = 'colonne Titolo/Archiviato non trovate in Items'; return rep; }
    if (iChk < 0) {
      if (dryRun) { iChk = -1; }
      else { iChk = lastC; shI.getRange(1, iChk + 1).setValue(LDN_COL_CHECK).setFontWeight('bold'); lastC++; }
    }

    var n = Math.min(LDN_FINESTRA_RIGHE, shI.getLastRow() - 1);
    if (n < 1) return rep;
    var r0 = shI.getLastRow() - n + 1;
    var v = shI.getRange(r0, 1, n, lastC).getValues();
    var editori = _ldnFontiEditori_();
    var cutoff = Date.now() - giorni * 86400000;

    var cand = [];
    for (var i = v.length - 1; i >= 0 && cand.length < cap; i--) {   // dalle più recenti
      var row = v[i];
      if (!row[iTit]) continue;
      if (row[iArc] === true || String(row[iArc]).toUpperCase() === 'TRUE') continue;
      if (iChk >= 0 && String(row[iChk] || '')) continue;
      var d = iDat >= 0 ? row[iDat] : '';
      var dt = (d instanceof Date) ? d : (typeof _trParseData_ === 'function' ? _trParseData_(d) : (d ? new Date(d) : null));
      if (dt && dt.getTime() < cutoff) continue;
      var fonte = iFon >= 0 ? String(row[iFon] || '') : '';
      var testo = (iSom >= 0 ? String(row[iSom] || '') : '') || (iEst >= 0 ? String(row[iEst] || '') : '');
      var daEditore = !!editori[fonte.trim().toLowerCase()];
      if (!daEditore && !LDN_SEGNALI_RE.test(String(row[iTit]) + ' ' + testo)) continue;
      cand.push({ riga: r0 + i, titolo: String(row[iTit]), fonte: fonte, link: iUrl >= 0 ? String(row[iUrl] || '') : '',
                  testo: testo, editore: daEditore });
    }
    rep.esaminate = cand.length;
    if (!cand.length) return rep;

    var indice = (typeof _pub_buildExistingIndex_ === 'function') ? _pub_buildExistingIndex_(shL) : null;
    var nuoveRighe = [], marcature = [];   // marcature: {riga, check, archivia}
    var ts = Date.now();

    for (var b = 0; b < cand.length; b += LDN_LOTTO) {
      var lotto = cand.slice(b, b + LDN_LOTTO);
      var esiti = _ldnClassifica_(lotto, apiKey);
      if (esiti === null) {                       // API giù: fermo il giro, il resto riprova domani
        rep.motivoSkip = 'Claude non risponde (es. limite API esaurito): giro interrotto';
        rep.saltate += cand.length - b;
        break;
      }
      lotto.forEach(function (c, k) {
        var e = null;
        for (var q = 0; q < esiti.length; q++) if (Number(esiti[q].n) === k + 1) { e = esiti[q]; break; }
        if (!e) { rep.saltate++; return; }       // risposta incompleta: riprova al prossimo giro
        if (!e.libro || !String(e.titolo || '').trim()) { rep.nonLibri++; marcature.push({ riga: c.riga, check: 'no' }); return; }
        var libro = { titolo: String(e.titolo).substring(0, 300), link: c.link, doi: '', isbn: '' };
        var dup = indice && _pub_isDuplicate_(libro, indice);
        var amb = Number(e.ambito); if (!(amb >= 1 && amb <= 5)) amb = 3;
        var id = 'NWL' + (ts++).toString(36).toUpperCase();
        var info = { news: c.titolo, fonte: c.fonte, libro: libro.titolo, autore: String(e.autore || ''),
                     editore: String(e.editore || ''), anno: String(e.anno || ''), ambito: amb, duplicato: !!dup };
        rep.libri.push(info);
        if (dup) { marcature.push({ riga: c.riga, check: 'libro:gia-presente', archivia: true }); return; }
        var san = (typeof _sanitizeForCell_ === 'function') ? _sanitizeForCell_ : function (s) { return s; };
        nuoveRighe.push([id, san(libro.titolo), san(info.autore), san(info.editore), san(info.anno), amb,
          (typeof AMBITO_LABEL !== 'undefined' ? AMBITO_LABEL[amb] : '') || '',
          san(String(e.descrizione || '').substring(0, 600)), san(c.link), '', new Date(),
          san('News: ' + c.fonte), 'attivo', 70, false, false]);
        if (indice) { indice.titles.add(_pub_titleFingerprint_(libro.titolo)); if (c.link) indice.urls.add(c.link.toLowerCase().trim()); }
        marcature.push({ riga: c.riga, check: 'libro:' + id, archivia: true });
      });
    }

    if (dryRun) return rep;

    // Scritture: prima le schede libro (un blocco), poi le news (cella per cella, poche)
    if (nuoveRighe.length) shL.getRange(shL.getLastRow() + 1, 1, nuoveRighe.length, nuoveRighe[0].length).setValues(nuoveRighe);
    marcature.forEach(function (m) {
      shI.getRange(m.riga, iChk + 1).setValue(m.check);
      if (m.archivia) shI.getRange(m.riga, iArc + 1).setValue(true);
    });
    rep.spostate = marcature.filter(function (m) { return m.archivia; }).length;
    rep.schedeCreate = nuoveRighe.length;
    Logger.log('[libriDaNews] ' + JSON.stringify({ esaminate: rep.esaminate, schede: rep.schedeCreate, spostate: rep.spostate, no: rep.nonLibri }));
    return rep;
  } catch (e) {
    rep.ok = false; rep.errore = e.message; return rep;
  } finally {
    if (!dryRun) { try { lock.releaseLock(); } catch (_) {} }
  }
}

// ---------------------------------------------------------------------------
// Case editrici specializzate come fonti news (RegistroFonti, Tipologie=editore)
// ---------------------------------------------------------------------------
// Verifica del 31/10/2026 su 38 editori e rubriche: solo questi hanno un feed
// RSS vivo e aggiornato. Gli altri (Electa, Skira, Silvana, Il Mulino,
// FrancoAngeli, Olschki, Quodlibet, Donzelli, Gangemi, Sagep, L'Erma, Allemandi,
// Marsilio, Edifir…) senza feed utile sono seguiti dalla ricerca per editore
// di PubDiscovery_v1.js (_PUB_QUERIES_ con campo publisher).
var LDN_EDITORI_RSS = [
  { nome: 'Carocci editore',               url: 'https://www.carocci.it/feed/',                         sito: 'https://www.carocci.it',     ambito: 1 },
  { nome: 'Nardini Editore',               url: 'https://www.nardinieditore.it/feed/',                  sito: 'https://www.nardinieditore.it', ambito: 3 },
  { nome: 'Clueb',                         url: 'https://www.clueb.it/feed/',                           sito: 'https://www.clueb.it',       ambito: 1 },
  { nome: 'Il Sole 24 Ore — Cultura Libri', url: 'https://www.ilsole24ore.com/rss/cultura--libri.xml',  sito: 'https://www.ilsole24ore.com', ambito: 1 },
  { nome: 'Artribune — Editoria',          url: 'https://www.artribune.com/editoria/feed/',             sito: 'https://www.artribune.com',  ambito: 3 }
];

/**
 * Aggiunge al RegistroFonti (categoria news, Tipologie "editore") le case
 * editrici con feed vivo. Ri-verifica ogni feed dal server, dedup per URL.
 * Le loro news passano sempre dal riconoscimento libri.
 */
function fontiAggiungiEditori(opts) {
  opts = opts || {};
  var sh = _rfSheet_(true);
  var hr = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(function (x) { return String(x || '').trim(); });
  var esist = _rfIndiceUrl_(sh);
  var esiti = [];
  LDN_EDITORI_RSS.forEach(function (f, k) {
    if (esist[_rfNorm_(f.url)]) { esiti.push({ nome: f.nome, esito: 'già presente' }); return; }
    var ok = false, err = '';
    try {
      var resp = UrlFetchApp.fetch(f.url, { muteHttpExceptions: true, followRedirects: true, deadline: 15,
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; Feedfetcher/4.0)' } });
      var ct = resp.getResponseCode() === 200 ? (resp.getContentText('UTF-8') || '') : '';
      ok = /<rss|<feed/.test(ct);
      if (!ok) err = 'HTTP ' + resp.getResponseCode() + (ct ? ' / non è un feed' : '');
    } catch (e) { err = e.message; }
    if (!ok) { esiti.push({ nome: f.nome, esito: 'scartata: ' + err }); return; }
    if (!opts.dryRun) {
      var riga = _rfRiga_(hr, {
        id: 'RFED_' + Date.now() + '_' + k, categoria: 'news', nome: f.nome, ente: f.nome,
        urlFeed: f.url, urlSito: f.sito, formato: 'rss', tier: 'B', priorita: 1,
        tipologie: 'editore', ambiti: (typeof AMBITO_LABEL !== 'undefined' ? AMBITO_LABEL[f.ambito] : '') || '',
        stato: 'attiva', origine: 'editori-specializzati v4.43.0', approvataDa: 'Silvano (richiesta 31/10/2026)',
        note: 'Casa editrice/rubrica libri: le news passano dal riconoscimento libri (LibriDaNews_v1.js)'
      });
      sh.getRange(sh.getLastRow() + 1, 1, 1, hr.length).setValues([riga]);
    }
    esiti.push({ nome: f.nome, esito: opts.dryRun ? 'da aggiungere' : 'aggiunta' });
  });
  return { ok: true, dryRun: !!opts.dryRun, esiti: esiti };
}

/** CRON giornaliero (sospeso finché non abilitato con ?op=jobAbilita&fn=libriDaNewsRun). */
function libriDaNewsRun() {
  return libriDaNews({ dryRun: false, giorni: 30, cap: LDN_CAP_DEFAULT });
}
