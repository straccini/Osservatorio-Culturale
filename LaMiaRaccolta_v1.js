// ============================================================================
// LaMiaRaccolta_v1.js — Raccolta personale dei contenuti (v4.47.0, 05/11/2026)
//
// Progetto: docs/superpowers/specs/2026-11-05-la-mia-raccolta-design.md
//  · foglio LaMiaRaccolta: una riga per persona × contenuto, con COPIA dei
//    campi (titolo, sommario, fonte, url, date): il contenuto resta anche se
//    l'originale viene pulito o cancellato;
//  · l'email viene SOLO dalla sessione (_ocEmailDaSessione_), mai dal browser;
//  · un contenuto tolto va nel cestino e si recupera per RAC_CESTINO_GIORNI;
//  · interruttore OC_RACCOLTA_ATTIVA: '' / 'off' = spento, 'titolare' = solo
//    il super-admin, 'on' = tutti. La imposta Silvano.
//  · rif dal browser: l'ID di colonna A quando la lista lo espone; altrimenti
//    il numero di riga PIÙ il titolo (titoloAtteso), che il server confronta
//    per non salvare un contenuto diverso se il foglio è cambiato nel frattempo;
//  · si salvano solo contenuti visibili (cancello Revisione, non archiviati,
//    segnalazioni approvate/pubblicate): vedi _racVisibile_. Per TOGLIERE la
//    visibilità non conta (_racRisolviChiave_);
//  · chiaveOrigine si scrive con il prefisso 'k:' (testo sicuro per Sheets):
//    _racChiaveCella_ / _racChiaveDaCella_.
// Prefisso dei nomi: rac / _rac. Prove: tools/qa/test_raccolta.js
// ============================================================================

var RAC_SHEET = 'LaMiaRaccolta';
var RAC_HEAD = ['idRacc', 'email', 'tipo', 'chiaveOrigine', 'foglioOrigine', 'titolo', 'sommario', 'fonte', 'url',
                'dataContenuto', 'scadenza', 'ambito', 'dataAggiunta', 'stato', 'dataCestino'];
var RAC_TIPI = ['news', 'bando', 'podcast', 'video', 'libro', 'norma', 'editoria', 'segnalazione'];   // = ordine di elenco
var RAC_CESTINO_GIORNI = 30;
var RAC_MAX_SELEZIONE = 500;

/** Foglio di origine di ciascun tipo (null = tipo non gestito). */
function _racFoglioPer_(tipo) {
  switch (String(tipo || '').toLowerCase()) {
    case 'news': case 'item': case 'items': return (typeof SH !== 'undefined' && SH.ITEMS) ? SH.ITEMS : 'Items';
    case 'bando': case 'bandi': return 'Bandi_v5';
    case 'podcast': case 'video': return (typeof SH !== 'undefined' && SH.PODCAST) ? SH.PODCAST : 'Podcast';
    case 'libro': case 'libri': return (typeof SH !== 'undefined' && SH.LIBRI) ? SH.LIBRI : 'Pubblicazioni';
    case 'norma': case 'norme': return 'Norme';
    case 'editoria': return 'Editoria';
    case 'segnalazione': return 'Segnalazioni';
    default: return null;
  }
}

/** Nome canonico del tipo ('item' → 'news', 'libri' → 'libro', …). */
function _racTipo_(tipo) {
  var t = String(tipo || '').toLowerCase();
  if (t === 'item' || t === 'items') return 'news';
  if (t === 'bandi') return 'bando';
  if (t === 'libri') return 'libro';
  if (t === 'norme') return 'norma';
  return RAC_TIPI.indexOf(t) >= 0 ? t : '';
}

/** Indice della prima colonna il cui nome è tra quelli dati, -1 se nessuna. */
function _racCol_(head, nomi) {
  for (var i = 0; i < nomi.length; i++) { var j = head.indexOf(nomi[i]); if (j >= 0) return j; }
  return -1;
}

/** Colonne utili di un foglio di origine, per nome (i fogli hanno schemi diversi). */
function _racColonne_(head) {
  head = head.map(function (h) { return String(h || '').trim(); });
  return {
    id: _racCol_(head, ['ID', 'segnalazioneId']),
    titolo: _racCol_(head, ['Titolo', 'titolo']),
    url: _racCol_(head, ['FonteURL', 'Link', 'UrlBando', 'URL', 'link', 'url']),   // UrlBando = Bandi_v5 (COL_B_HEADERS)
    fonte: _racCol_(head, ['Fonte', 'Ente', 'Editore', 'Serie', 'ente']),
    sommario: _racCol_(head, ['SommarioAI', 'Sommario', 'Descrizione', 'Estratto', 'descrizione']),
    data: _racCol_(head, ['DataPubblicazione', 'DataAggiunta', 'DataRilevamento', 'Data', 'DataAcquisizione', 'dataInvio']),
    scadenza: _racCol_(head, ['Scadenza', 'DataScadenza']),
    ambito: _racCol_(head, ['AmbitoLabel', 'Ambito', 'Tematica', 'Settore']),
    salvato: _racCol_(head, ['Salvato', 'DaAscoltare']),
    revisione: _racCol_(head, ['Revisione']),
    archiviato: _racCol_(head, ['Archiviato']),
    statoRecord: _racCol_(head, ['StatoRecord']),
    statoSeg: _racCol_(head, ['stato'])          // solo minuscolo: Segnalazioni (non 'Stato' di Pubblicazioni)
  };
}

/** Crea il foglio LaMiaRaccolta se manca (idempotente). */
function _racSetup_() {
  var ss = getMainSS();
  var sh = ss.getSheetByName(RAC_SHEET);
  if (!sh) {
    // due prime chiamate in contemporanea: se l'altra l'ha già creato, lo rileggo
    try { sh = ss.insertSheet(RAC_SHEET); }
    catch (e) { sh = ss.getSheetByName(RAC_SHEET); if (!sh) throw e; }
  }
  if (sh.getLastRow() === 0) {
    sh.getRange(1, 1, 1, RAC_HEAD.length).setValues([RAC_HEAD]).setFontWeight('bold');
    sh.setFrozenRows(1);
    // chiaveOrigine come testo semplice: Sheets non deve convertirla in numero, data o formula
    if (typeof sh.getMaxRows === 'function') sh.getRange(1, RAC_HEAD.indexOf('chiaveOrigine') + 1, sh.getMaxRows(), 1).setNumberFormat('@');
  }
  return sh;
}

/**
 * chiaveOrigine nel foglio: sempre con il prefisso 'k:', così una chiave che
 * comincia con = + - @ o che sembra un numero o una data resta testo e si
 * confronta uguale. Le righe vecchie senza prefisso si leggono lo stesso.
 */
function _racChiaveCella_(chiave) { return 'k:' + String(chiave == null ? '' : chiave); }
function _racChiaveDaCella_(cella) { return String(cella || '').replace(/^k:/, ''); }

/**
 * Diagnosi in sola lettura (?op=raccoltaDiagnosi): intestazioni reali del
 * foglio Podcast e quanti contenuti hanno la vecchia casella Salvato spuntata.
 */
function _racDiagnosi_() {
  var ss = getMainSS(), out = { ok: true, podcastHead: [], salvati: {} };
  try { var sp = ss.getSheetByName(_racFoglioPer_('podcast')); if (sp && sp.getLastRow()) out.podcastHead = sp.getRange(1, 1, 1, sp.getLastColumn()).getValues()[0].map(String); } catch (e) { out.errPodcast = e.message; }
  ['news', 'bando', 'podcast', 'libro'].forEach(function (t) {
    try {
      var sh = ss.getSheetByName(_racFoglioPer_(t)); if (!sh || sh.getLastRow() < 2) { out.salvati[t] = 0; return; }
      var v = sh.getDataRange().getValues(), c = _racColonne_(v[0]), n = 0;
      if (c.salvato < 0) { out.salvati[t] = 'colonna assente'; return; }
      for (var r = 1; r < v.length; r++) { var x = v[r][c.salvato]; if (x === true || String(x).toLowerCase() === 'true') n++; }
      out.salvati[t] = n;
    } catch (e) { out.salvati[t] = 'errore: ' + e.message; }
  });
  var shR = ss.getSheetByName(RAC_SHEET);
  out.raccoltaRighe = shR ? Math.max(0, shR.getLastRow() - 1) : 'foglio assente';
  out.interruttore = String(PropertiesService.getScriptProperties().getProperty('OC_RACCOLTA_ATTIVA') || 'off');
  return out;
}

// ---------------------------------------------------------------- accesso ---

/** true se la raccolta è attiva per questa email (property OC_RACCOLTA_ATTIVA). */
function _racAttivaPer_(email) {
  var v = '';
  try { v = String(PropertiesService.getScriptProperties().getProperty('OC_RACCOLTA_ATTIVA') || '').trim().toLowerCase(); } catch (e) {}
  if (v === 'on') return true;
  if (v === 'titolare') {
    var sa = (typeof OC_SUPER_ADMIN_EMAIL !== 'undefined') ? String(OC_SUPER_ADMIN_EMAIL).toLowerCase() : 's.straccini@gmail.com';
    return !!email && String(email).toLowerCase() === sa;
  }
  return false;
}

/** Email dell'utente dalla sessione; '' se il token non è valido. */
function _racUtente_(token) {
  return (typeof _ocEmailDaSessione_ === 'function') ? _ocEmailDaSessione_(token) : '';
}

/** Email se la chiamata è lecita e la raccolta è attiva per lei; altrimenti un oggetto d'errore. */
function _racAccesso_(token, nome) {
  var email = _racUtente_(token);
  if (!email) return { errore: _ocVietato_(nome) };
  if (!_racAttivaPer_(email)) return { errore: { ok: false, error: 'raccolta non attiva' } };
  return { email: email };
}

// ---------------------------------------------------- riga di origine -------

/**
 * true se il contenuto è pubblicabile e quindi si può mettere in raccolta:
 *  · cancello di revisione (_gateVisibile_, AgentePertinenza.js) se il foglio ha la colonna Revisione;
 *  · Items: Archiviato = true → no;
 *  · StatoRecord 'archiviato' / 'eliminato' → no;
 *  · Segnalazioni: solo 'approved' (moderata) o 'published' (pubblica).
 */
function _racVisibile_(tipo, cols, row) {
  if (cols.revisione >= 0 && typeof _gateVisibile_ === 'function') {
    if (!_gateVisibile_(row[cols.revisione], cols.salvato >= 0 ? row[cols.salvato] : '')) return false;
  }
  if (cols.archiviato >= 0) {
    var a = row[cols.archiviato];
    if (a === true || String(a).trim().toLowerCase() === 'true') return false;
  }
  if (cols.statoRecord >= 0) {
    var sr = String(row[cols.statoRecord] || '').trim().toLowerCase();
    if (sr === 'archiviato' || sr === 'eliminato') return false;
  }
  if (_racTipo_(tipo) === 'segnalazione') {
    if (cols.statoSeg < 0) return false;
    var st = String(row[cols.statoSeg] || '').trim();
    if (st !== 'approved' && st !== 'published') return false;
  }
  return true;
}

/** Titolo confrontabile: spazi compattati, minuscolo. */
function _racNormTitolo_(x) { return String(x == null ? '' : x).replace(/\s+/g, ' ').trim().toLowerCase(); }

/**
 * Cerca la riga: prima per ID di colonna A, poi per numero di riga (≥ 1).
 * Ritorna { row, perIndice } o null.
 */
function _racCercaRiga_(v, c, rif) {
  rif = String(rif == null ? '' : rif).trim();
  if (!rif) return null;
  if (c.id >= 0) for (var r = 1; r < v.length; r++) { if (String(v[r][c.id]).trim() === rif) return { row: v[r], perIndice: false }; }
  if (/^\d+$/.test(rif)) { var n = Number(rif); if (n >= 1 && n < v.length) return { row: v[n], perIndice: true }; }
  return null;
}

/**
 * Data rigorosa: Date valida così com'è; stringa ISO (aaaa-mm-gg…) o
 * gg/mm/aaaa; tutto il resto (numeri, testo, vuoto) → ''.
 */
function _racData_(x) {
  if (x instanceof Date) return isNaN(x.getTime()) ? '' : x;
  if (typeof x !== 'string') return '';
  var s = x.trim(), m, d;
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) { d = new Date(s); return isNaN(d.getTime()) ? '' : d; }
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (m) {
    var gg = Number(m[1]), mm = Number(m[2]) - 1, aa = Number(m[3]);
    d = new Date(aa, mm, gg);
    return (d.getFullYear() === aa && d.getMonth() === mm && d.getDate() === gg) ? d : '';
  }
  return '';
}

/** true se titoloAtteso è dato e NON coincide con il titolo della riga (vale solo per le righe trovate per numero). */
function _racTitoloDiverso_(titoloAtteso, titoloRiga) {
  return typeof titoloAtteso === 'string' && !!titoloAtteso.trim() && _racNormTitolo_(titoloAtteso) !== _racNormTitolo_(titoloRiga);
}

/** Chiave di un contenuto di origine: l'ID di colonna A, altrimenti url+titolo. */
function _racChiaveRiga_(c, row) {
  var id = c.id >= 0 ? String(row[c.id] || '').trim() : '';
  return id || _pertKeyNews_(c.url >= 0 ? String(row[c.url] || '').trim() : '', c.titolo >= 0 ? String(row[c.titolo] || '').trim() : '');
}

/**
 * Trova il contenuto originale SENZA il controllo di visibilità. `rif` è ciò
 * che il browser conosce: l'ID di colonna A oppure il numero di riga usato
 * dalle liste (getNewsListV42 e simili restituiscono id = indice della riga
 * nei valori del foglio, con l'intestazione all'indice 0). Se la riga è
 * trovata per numero e titoloAtteso è dato, il titolo deve coincidere (il
 * foglio può essere cambiato tra la lista e il clic).
 * Ritorna { chiave, foglio, copia, visibile } o null.
 */
function _racRisolviChiave_(tipo, rif, titoloAtteso) {
  var t = _racTipo_(tipo), nomeFoglio = _racFoglioPer_(t);
  if (!t || !nomeFoglio) return null;
  var sh = getMainSS().getSheetByName(nomeFoglio);
  if (!sh || sh.getLastRow() < 2) return null;
  var v = sh.getDataRange().getValues(), c = _racColonne_(v[0]);
  if (c.titolo < 0) return null;
  var trovata = _racCercaRiga_(v, c, rif);
  if (!trovata) return null;
  var row = trovata.row;
  if (!String(row[c.titolo] || '').trim()) return null;
  if (trovata.perIndice && _racTitoloDiverso_(titoloAtteso, row[c.titolo])) return null;
  var titolo = String(row[c.titolo]).trim(), url = c.url >= 0 ? String(row[c.url] || '').trim() : '';
  return {
    chiave: _racChiaveRiga_(c, row), foglio: nomeFoglio,
    visibile: _racVisibile_(t, c, row),
    copia: {
      titolo: titolo, url: url,
      sommario: c.sommario >= 0 ? String(row[c.sommario] || '').substring(0, 500) : '',
      fonte: c.fonte >= 0 ? String(row[c.fonte] || '') : '',
      dataContenuto: c.data >= 0 ? _racData_(row[c.data]) : '',
      scadenza: c.scadenza >= 0 ? _racData_(row[c.scadenza]) : '',
      ambito: c.ambito >= 0 ? String(row[c.ambito] || '') : ''
    }
  };
}

/**
 * Come _racRisolviChiave_, ma solo per contenuti visibili (si salvano solo
 * quelli: vedi _racVisibile_). Ritorna { chiave, foglio, copia } o null.
 */
function _racRigaOrigine_(tipo, rif, titoloAtteso) {
  var o = _racRisolviChiave_(tipo, rif, titoloAtteso);
  if (!o || !o.visibile) return null;
  return { chiave: o.chiave, foglio: o.foglio, copia: o.copia };
}

// ------------------------------------------------------------ scrittura -----

/** Indici delle colonne di LaMiaRaccolta (da RAC_HEAD). */
function _racIdx_(nome) { return RAC_HEAD.indexOf(nome); }

/** Riga (1-based nel foglio) della voce attiva o cestinata di questo utente per questo contenuto, 0 se assente. */
function _racTrovaRiga_(v, email, tipo, chiave) {
  var iE = _racIdx_('email'), iT = _racIdx_('tipo'), iC = _racIdx_('chiaveOrigine');
  for (var r = 1; r < v.length; r++) {
    if (String(v[r][iE]).toLowerCase() === email && String(v[r][iT]) === tipo && _racChiaveDaCella_(v[r][iC]) === chiave) return r + 1;
  }
  return 0;
}

/** Aggiunge alla raccolta (o la riporta dal cestino). */
function raccoltaAggiungi(tipo, rif, token, titoloAtteso) {
  var acc = _racAccesso_(token, 'raccoltaAggiungi'); if (acc.errore) return acc.errore;
  var t = _racTipo_(tipo); if (!t) return { ok: false, error: 'tipo non gestito: ' + tipo };
  var o = _racRigaOrigine_(t, rif, titoloAtteso); if (!o) return { ok: false, error: 'contenuto non trovato' };
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
    var sh = _racSetup_(), v = sh.getDataRange().getValues();
    var riga = _racTrovaRiga_(v, acc.email, t, o.chiave);
    if (riga) {
      sh.getRange(riga, _racIdx_('stato') + 1, 1, 2).setValues([['raccolta', '']]);
    } else {
      var c = o.copia, san = function (x) { return _sanitizeForCell_(x); };
      sh.appendRow([Utilities.getUuid(), acc.email, t, _racChiaveCella_(o.chiave), o.foglio, san(c.titolo), san(c.sommario), san(c.fonte), san(c.url),
                    c.dataContenuto || '', c.scadenza || '', san(c.ambito), new Date(), 'raccolta', '']);
    }
    _racInvalidaCache_();
    return { ok: true, inRaccolta: true, tipo: t, chiave: o.chiave };
  } catch (e) { return { ok: false, error: e.message }; }
  finally { try { lock.releaseLock(); } catch (_) {} }
}

/**
 * Toglie dalla raccolta (dal pulsante della card): va nel cestino.
 * La chiave si risolve SENZA il controllo di visibilità (un contenuto nascosto
 * o archiviato dopo l'aggiunta si deve poter togliere). Se l'originale non
 * c'è più, `rif` si confronta direttamente con le chiavi dell'utente.
 * Nessuna voce in stato 'raccolta' → { ok:false, error:'non in raccolta' }.
 */
function raccoltaTogli(tipo, rif, token, titoloAtteso) {
  var acc = _racAccesso_(token, 'raccoltaTogli'); if (acc.errore) return acc.errore;
  var t = _racTipo_(tipo); if (!t) return { ok: false, error: 'tipo non gestito: ' + tipo };
  var o = _racRisolviChiave_(t, rif, titoloAtteso);
  var chiave = o ? o.chiave : String(rif == null ? '' : rif).trim();
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
    var sh = _racSetup_(), v = sh.getDataRange().getValues();
    var riga = chiave ? _racTrovaRiga_(v, acc.email, t, chiave) : 0;
    if (!riga || String(v[riga - 1][_racIdx_('stato')]) !== 'raccolta') return { ok: false, error: 'non in raccolta', inRaccolta: false, tipo: t, chiave: String(rif) };   // mai la chiave risolta: rivelerebbe l'ID di una riga nascosta
    sh.getRange(riga, _racIdx_('stato') + 1, 1, 2).setValues([['cestino', new Date()]]);
    _racInvalidaCache_();
    return { ok: true, inRaccolta: false, tipo: t, chiave: chiave };
  } catch (e) { return { ok: false, error: e.message }; }
  finally { try { lock.releaseLock(); } catch (_) {} }
}

/** Svuota la cache delle chiavi protette (Compito 7). */
function _racInvalidaCache_() {
  __racProtette = null;
  try { CacheService.getScriptCache().remove('rac_protette_v1'); } catch (e) {}
}
var __racProtette = null;


// --------------------------------------------------------------- lettura ----

/** Legge le voci dell'utente come oggetti. */
function _racVociDi_(email) {
  var sh = getMainSS().getSheetByName(RAC_SHEET);
  if (!sh || sh.getLastRow() < 2) return [];
  var v = sh.getDataRange().getValues(), out = [];
  for (var r = 1; r < v.length; r++) {
    if (String(v[r][_racIdx_('email')]).toLowerCase() !== email) continue;
    var o = {}; RAC_HEAD.forEach(function (h, i) { o[h] = v[r][i]; });
    o.chiaveOrigine = _racChiaveDaCella_(o.chiaveOrigine);   // senza il prefisso 'k:'
    o._riga = r + 1;
    out.push(o);
  }
  return out;
}

/**
 * Insieme {chiave:true} dei contenuti presenti nei fogli di origine indicati
 * (una lettura per foglio). Ogni foglio sta in CacheService per 300 s
 * ('rac_presenti_v1:' + nome, solo se il JSON è < 90 KB) e la cache non viene
 * invalidata: il dato è solo informativo, quindi `originaleAssente` in
 * raccoltaElenco può essere in ritardo fino a 5 minuti.
 * Nota: il limite di 90 KB fa sì che la cache aiuti in pratica solo i fogli
 * piccoli; Items lo supera, quindi per Items è una lettura a ogni chiamata.
 */
function _racOriginaliPresenti_(fogliNomi) {
  var set = {}, ss = getMainSS(), cache = null;
  try { cache = CacheService.getScriptCache(); } catch (e) {}
  fogliNomi.forEach(function (nome) {
    var chiaveCache = 'rac_presenti_v1:' + nome, delFoglio = null;
    try { var js = cache && cache.get(chiaveCache); if (js) delFoglio = JSON.parse(js); } catch (e) { delFoglio = null; }
    if (!delFoglio) {
      delFoglio = {};
      try {
        var sh = ss.getSheetByName(nome); if (!sh || sh.getLastRow() < 2) return;
        var v = sh.getDataRange().getValues(), c = _racColonne_(v[0]);
        for (var r = 1; r < v.length; r++) {
          if (c.id >= 0 && v[r][c.id]) delFoglio[String(v[r][c.id]).trim()] = true;
          if (c.titolo >= 0) delFoglio[_pertKeyNews_(c.url >= 0 ? v[r][c.url] : '', v[r][c.titolo])] = true;
        }
        try { var s = JSON.stringify(delFoglio); if (cache && s.length < 90000) cache.put(chiaveCache, s, 300); } catch (e2) {}
      } catch (e) { Logger.log('[rac] originali ' + nome + ': ' + e.message); return; }
    }
    for (var k in delFoglio) set[k] = true;
  });
  return set;
}

function _racIso_(d) { return (d instanceof Date && !isNaN(d.getTime())) ? d.toISOString() : (d ? String(d) : ''); }

/**
 * Raccolta (o cestino) dell'utente. opts.cestino = true per il cestino.
 * Ordine: tipo secondo RAC_TIPI, poi dal più recente aggiunto.
 */
function raccoltaElenco(token, opts) {
  opts = opts || {};
  var email = _racUtente_(token);
  if (!email) return _ocVietato_('raccoltaElenco');
  if (!_racAttivaPer_(email)) return { ok: true, attiva: false, voci: [], totale: 0, cestino: 0, conteggi: {} };
  var tutte = _racVociDi_(email), statoVoluto = opts.cestino ? 'cestino' : 'raccolta';
  var voci = tutte.filter(function (x) { return String(x.stato) === statoVoluto; });
  voci.sort(function (a, b) {
    var ta = RAC_TIPI.indexOf(a.tipo), tb = RAC_TIPI.indexOf(b.tipo);
    if (ta !== tb) return ta - tb;
    var da = a.dataAggiunta instanceof Date ? a.dataAggiunta.getTime() : 0, db = b.dataAggiunta instanceof Date ? b.dataAggiunta.getTime() : 0;
    return db - da;
  });
  var fogliNomi = {}; voci.forEach(function (x) { fogliNomi[x.foglioOrigine] = true; });
  var presenti = _racOriginaliPresenti_(Object.keys(fogliNomi));
  var conteggi = {}; RAC_TIPI.forEach(function (t) { conteggi[t] = 0; });
  var out = voci.map(function (x) {
    conteggi[x.tipo] = (conteggi[x.tipo] || 0) + 1;
    var giorniRimasti = null;
    if (statoVoluto === 'cestino' && x.dataCestino instanceof Date) giorniRimasti = Math.max(0, RAC_CESTINO_GIORNI - Math.floor((Date.now() - x.dataCestino.getTime()) / 86400000));
    return { id: x.idRacc, tipo: x.tipo, chiave: x.chiaveOrigine, titolo: x.titolo, sommario: x.sommario, fonte: x.fonte, url: x.url,
             dataContenuto: _racIso_(x.dataContenuto), scadenza: _racIso_(x.scadenza), ambito: x.ambito, dataAggiunta: _racIso_(x.dataAggiunta),
             stato: x.stato, giorniRimasti: giorniRimasti,
             originaleAssente: !(presenti[String(x.chiaveOrigine)] || presenti[_pertKeyNews_(x.url, x.titolo)]) };
  });
  return { ok: true, attiva: true, voci: out, totale: out.length, conteggi: conteggi,
           cestino: tutte.filter(function (x) { return String(x.stato) === 'cestino'; }).length };
}

/** Un foglio di origine letto una volta: valori, colonne e mappa {ID: indice di riga}. */
function _racIndiceFoglio_(ss, nome) {
  var sh = ss.getSheetByName(nome);
  var v = sh && sh.getLastRow() >= 2 ? sh.getDataRange().getValues() : [[]];
  var c = _racColonne_(v[0]), idMap = {};
  if (c.id >= 0) for (var r = 1; r < v.length; r++) {
    var id = String(v[r][c.id]).trim();
    if (id && !Object.prototype.hasOwnProperty.call(idMap, id)) idMap[id] = r;         // il primo vince, come _racCercaRiga_
  }
  return { v: v, c: c, idMap: idMap };
}

/**
 * Stato per le card visibili: rifs = [{tipo, rif, titolo?}] → { stato: { k: true|false } }
 * con k = q.tipo + ':' + q.rif ESATTAMENTE come inviati (es. 'item:12' resta 'item:12').
 * `titolo` (facoltativo) vale come titoloAtteso quando rif è un numero di riga.
 * Una lettura per foglio di origine (mappa ID → riga), una del foglio raccolta.
 */
function raccoltaStato(rifs, token) {
  var email = _racUtente_(token);
  if (!email) return _ocVietato_('raccoltaStato');
  if (!_racAttivaPer_(email)) return { ok: true, attiva: false, stato: {} };
  rifs = (rifs || []).slice(0, RAC_MAX_SELEZIONE);
  var mie = {}; _racVociDi_(email).forEach(function (x) { if (String(x.stato) === 'raccolta') mie[x.tipo + '|' + x.chiaveOrigine] = true; });
  var ss = getMainSS(), fogli = {}, stato = {};
  rifs.forEach(function (q) {
    q = q || {};
    var t = _racTipo_(q.tipo), k = String(q.tipo) + ':' + String(q.rif);
    var nome = _racFoglioPer_(t); if (!t || !nome) { stato[k] = false; return; }
    var f = fogli[nome] || (fogli[nome] = _racIndiceFoglio_(ss, nome));
    var rif = String(q.rif == null ? '' : q.rif).trim(), row = null;
    if (rif && Object.prototype.hasOwnProperty.call(f.idMap, rif)) row = f.v[f.idMap[rif]];
    else if (/^\d+$/.test(rif)) {
      var n = Number(rif);
      if (n >= 1 && n < f.v.length) {
        row = f.v[n];
        if (f.c.titolo >= 0 && _racTitoloDiverso_(q.titolo, row[f.c.titolo])) row = null;
      }
    }
    if (!row || !_racVisibile_(t, f.c, row)) { stato[k] = false; return; }
    stato[k] = !!mie[t + '|' + _racChiaveRiga_(f.c, row)];
  });
  return { ok: true, attiva: true, stato: stato };
}


// ----------------------------------------------------------------- cestino --

/** Cambia stato a più voci dell'utente in una sola scrittura per colonna. */
function _racCambiaStato_(ids, token, nome, statoDa, statoA) {
  var acc = _racAccesso_(token, nome); if (acc.errore) return acc.errore;
  ids = (ids || []).map(function (s) { return String(s || '').trim(); }).filter(String);
  if (!ids.length) return { ok: false, error: 'nessun elemento selezionato' };
  if (ids.length > RAC_MAX_SELEZIONE) return { ok: false, error: 'troppi elementi (massimo ' + RAC_MAX_SELEZIONE + ')' };
  var vuole = {}; ids.forEach(function (id) { vuole[id] = true; });
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
    var sh = _racSetup_(); if (sh.getLastRow() < 2) return { ok: true, richieste: ids.length, spostate: 0, ripristinate: 0 };
    var v = sh.getDataRange().getValues(), iId = _racIdx_('idRacc'), iE = _racIdx_('email'), iS = _racIdx_('stato'), iD = _racIdx_('dataCestino');
    var n = 0, now = new Date();
    var stati = v.slice(1).map(function (r) { return [r[iS]]; }), date = v.slice(1).map(function (r) { return [r[iD]]; });
    for (var r = 1; r < v.length; r++) {
      if (!vuole[String(v[r][iId])] || String(v[r][iE]).toLowerCase() !== acc.email || String(v[r][iS]) !== statoDa) continue;
      stati[r - 1] = [statoA]; date[r - 1] = [statoA === 'cestino' ? now : '']; n++;
    }
    if (n) { sh.getRange(2, iS + 1, stati.length, 1).setValues(stati); sh.getRange(2, iD + 1, date.length, 1).setValues(date); _racInvalidaCache_(); }
    return { ok: true, richieste: ids.length, spostate: statoA === 'cestino' ? n : 0, ripristinate: statoA === 'cestino' ? 0 : n };
  } catch (e) { return { ok: false, error: e.message }; }
  finally { try { lock.releaseLock(); } catch (_) {} }
}

/** Sposta nel cestino una o più voci (ids = idRacc). */
function raccoltaCestina(ids, token) { return _racCambiaStato_(ids, token, 'raccoltaCestina', 'raccolta', 'cestino'); }

/** Riporta in raccolta una o più voci del cestino. */
function raccoltaRipristina(ids, token) { return _racCambiaStato_(ids, token, 'raccoltaRipristina', 'cestino', 'raccolta'); }

/**
 * Cancella le righe (1-based, in ordine crescente) di LaMiaRaccolta: blocchi
 * contigui con deleteRows, dal basso per non spostare gli indici. Se si
 * dovrebbero togliere TUTTE le righe di dati (nDati), GAS non lo permette
 * (non si cancellano tutte le righe non bloccate): allora si svuota il contenuto.
 */
function _racEliminaRighe_(sh, righe, nDati) {
  if (!righe.length) return;
  if (righe.length === nDati) { sh.getRange(2, 1, nDati, RAC_HEAD.length).clearContent(); return; }
  for (var i = righe.length - 1; i >= 0;) {
    var fine = righe[i], inizio = fine;
    while (i > 0 && righe[i - 1] === inizio - 1) { i--; inizio--; }
    i--;
    if (typeof sh.deleteRows === 'function') sh.deleteRows(inizio, fine - inizio + 1);
    else for (var r = fine; r >= inizio; r--) sh.deleteRow(r);
  }
}

/** Elimina definitivamente il cestino dell'utente (a blocchi contigui). */
function raccoltaSvuotaCestino(token) {
  var acc = _racAccesso_(token, 'raccoltaSvuotaCestino'); if (acc.errore) return acc.errore;
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
    var sh = _racSetup_(); if (sh.getLastRow() < 2) return { ok: true, eliminate: 0 };
    var v = sh.getDataRange().getValues(), iE = _racIdx_('email'), iS = _racIdx_('stato'), righe = [];
    for (var r = 1; r < v.length; r++) {
      if (String(v[r][iE]).toLowerCase() === acc.email && String(v[r][iS]) === 'cestino') righe.push(r + 1);
    }
    _racEliminaRighe_(sh, righe, v.length - 1);
    if (righe.length) _racInvalidaCache_();
    return { ok: true, eliminate: righe.length };
  } catch (e) { return { ok: false, error: e.message }; }
  finally { try { lock.releaseLock(); } catch (_) {} }
}

// ------------------------------------------------- pulizia e configurazione ---

/** Job notturno (CronDispatcher): elimina le voci in cestino da oltre RAC_CESTINO_GIORNI. */
function _raccoltaPulizia_() {
  // sotto il lock dello script come gli altri scrittori: _racCambiaStato_ riscrive
  // colonne intere per posizione, un deleteRows nel mezzo sposterebbe le righe
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
    var sh = getMainSS().getSheetByName(RAC_SHEET);
    if (!sh || sh.getLastRow() < 2) return { ok: true, eliminate: 0 };
    var v = sh.getDataRange().getValues(), iS = _racIdx_('stato'), iD = _racIdx_('dataCestino');
    var limite = Date.now() - RAC_CESTINO_GIORNI * 86400000, righe = [];
    for (var r = 1; r < v.length; r++) {
      var d = v[r][iD];
      if (String(v[r][iS]) === 'cestino' && d instanceof Date && d.getTime() < limite) righe.push(r + 1);
    }
    _racEliminaRighe_(sh, righe, v.length - 1);
    var n = righe.length;
    if (n) _racInvalidaCache_();
    Logger.log('[raccoltaPulizia] eliminate ' + n);
    return { ok: true, eliminate: n };
  } finally { try { lock.releaseLock(); } catch (_) {} }
}

/** Per il browser: la raccolta è attiva per chi chiama? Mai un errore (serve a decidere l'interfaccia). */
function raccoltaConfig(token) {
  var email = _racUtente_(token);
  return { ok: true, attiva: !!email && _racAttivaPer_(email), tipi: RAC_TIPI.slice(), giorniCestino: RAC_CESTINO_GIORNI };
}

// -------------------------------------------------------------- protezioni --

/**
 * {chiave:true} dei contenuti in almeno una raccolta (stato 'raccolta'): ID e
 * chiave url+titolo (questa serve ai fogli senza colonna ID). Cache 10 minuti.
 * Se la lettura fallisce ritorna {} SENZA memorizzarlo né metterlo in cache:
 * un errore momentaneo non deve togliere la protezione per 10 minuti.
 * Corsa inevitabile: un lettore che ha letto prima di una scrittura può
 * rimettere in cache la fotografia vecchia dopo l'invalidazione (fino a 600 s).
 */
function _racChiaviProtette_() {
  if (__racProtette) return __racProtette;
  try { var c = CacheService.getScriptCache().get('rac_protette_v1'); if (c) { __racProtette = JSON.parse(c); return __racProtette; } } catch (e) {}
  var set = {};
  try {
    var sh = getMainSS().getSheetByName(RAC_SHEET);
    if (sh && sh.getLastRow() >= 2) {
      var v = sh.getDataRange().getValues(), iS = _racIdx_('stato'), iC = _racIdx_('chiaveOrigine'), iU = _racIdx_('url'), iT = _racIdx_('titolo');
      for (var r = 1; r < v.length; r++) {
        if (String(v[r][iS]) !== 'raccolta') continue;
        set[_racChiaveDaCella_(v[r][iC])] = true;
        set[_pertKeyNews_(v[r][iU], v[r][iT])] = true;
      }
    }
  } catch (e) { Logger.log('[rac] protette: ' + e.message); return {}; }
  __racProtette = set;
  try { var s = JSON.stringify(set); if (s.length < 90000) CacheService.getScriptCache().put('rac_protette_v1', s, 600); } catch (e2) {}
  return set;
}

/**
 * true se il contenuto è in almeno una raccolta personale. Sostituisce la
 * vecchia casella globale Salvato nelle tre protezioni (cancello, Radar,
 * file ARCHIVIO). Si passa l'ID di colonna A; url e titolo contano solo
 * quando l'ID è vuoto (fogli o righe senza ID).
 */
function _racProtetto_(id, url, titolo) {
  var set = _racChiaviProtette_();
  var k = String(id == null ? '' : id).trim();
  if (k) return !!set[k];             // con un ID conta solo l'ID: url o titoli generici non allargano la protezione
  if (url || titolo) return !!set[_pertKeyNews_(url, titolo)];
  return false;
}

// ---------------------------------------------------------------- interruttore ---
// v4.47.0 — scorciatoie da lanciare con "Esegui" dall'editor Apps Script: l'elenco
// delle Proprietà script si ferma a 50 voci (tutte OC_NL_DRAFT_*) e non permette di
// aggiungere OC_RACCOLTA_ATTIVA a mano. Dopo l'esecuzione, il registro mostra l'esito.

/** Attiva "La mia raccolta" solo per il super-admin (prova con il tuo account). */
function racTitolare() {
  PropertiesService.getScriptProperties().setProperty('OC_RACCOLTA_ATTIVA', 'titolare');
  if (typeof _racInvalidaCache_ === 'function') { try { _racInvalidaCache_(); } catch (e) {} }
  Logger.log('OC_RACCOLTA_ATTIVA = titolare');
  return 'OC_RACCOLTA_ATTIVA = titolare';
}

/** Attiva "La mia raccolta" per tutti gli utenti. */
function racOn() {
  PropertiesService.getScriptProperties().setProperty('OC_RACCOLTA_ATTIVA', 'on');
  if (typeof _racInvalidaCache_ === 'function') { try { _racInvalidaCache_(); } catch (e) {} }
  Logger.log('OC_RACCOLTA_ATTIVA = on');
  return 'OC_RACCOLTA_ATTIVA = on';
}

/** Spegne "La mia raccolta" (l'app torna come prima; il foglio resta intatto). */
function racOff() {
  PropertiesService.getScriptProperties().deleteProperty('OC_RACCOLTA_ATTIVA');
  if (typeof _racInvalidaCache_ === 'function') { try { _racInvalidaCache_(); } catch (e) {} }
  Logger.log('OC_RACCOLTA_ATTIVA rimossa (spenta)');
  return 'OC_RACCOLTA_ATTIVA rimossa (spenta)';
}
