// ============================================================================
// Commenti_v1.js — Commenti dei lettori su editoriali e news (v4.60.0, 30/11/2026)
//
// Progetto: docs/superpowers/specs/2026-11-30-commenti-lettori-design.md
//  · foglio CommentiLettori: una riga per commento;
//  · MODERAZIONE PREVENTIVA: ogni commento nasce 'attesa' ed è visibile al
//    pubblico solo dopo l'approvazione del titolare (o di un admin);
//  · commenta solo chi ha una sessione: l'email viene SOLO da
//    _ocEmailDaSessione_, mai dal browser, e non è mai mostrata;
//  · si commentano: l'editoriale approvato (tipo 'editoriale', chiave = id del
//    foglio Editoriali) e le news VISIBILI (tipo 'news', chiave come Reazioni);
//  · risposta del titolare facoltativa, visibile sotto il commento;
//  · avviso di nuovo commento su Telegram (_tgSend_, se configurato);
//  · interruttore OC_COMMENTI_ATTIVA: '' / 'off' = spento, 'titolare' = solo il
//    super-admin (collaudo), 'on' = tutti. Si imposta con comTitolare/comOn/comOff.
//  · RIUSO da "La mia raccolta" (namespace globale): _racRigaOrigine_,
//    _racRisolviChiave_, _racChiaveCella_, _racChiaveDaCella_, _racIndiceFoglio_,
//    _racFoglioPer_, _racChiaveRiga_, _racVisibile_, _racTitoloDiverso_.
// Prefisso dei nomi: com / _com. Prove: tools/qa/test_commenti.js
// ============================================================================

var COM_SHEET = 'CommentiLettori';
var COM_HEAD = ['idCom', 'tipo', 'chiave', 'titolo', 'url', 'email', 'nomePubblico', 'testo', 'stato',
                'dataInvio', 'dataModerazione', 'moderatoDa', 'motivo', 'risposta', 'dataRisposta'];
var COM_TIPI = ['editoriale', 'news'];
var COM_STATI = ['attesa', 'pubblicato', 'rifiutato', 'rimosso'];
var COM_MIN_CAR = 10;
var COM_MAX_CAR = 1500;
var COM_MAX_NOME = 60;
var COM_MAX_GIORNO = 5;          // commenti per utente nelle ultime 24 ore
var COM_INTERVALLO_MIN = 2;      // minuti tra un invio e il successivo
var COM_MAX_RIFS = 500;

/** Crea il foglio CommentiLettori se manca (idempotente). */
function _comSetup_() {
  var ss = getMainSS();
  var sh = ss.getSheetByName(COM_SHEET);
  if (!sh) {
    try { sh = ss.insertSheet(COM_SHEET); }
    catch (e) { sh = ss.getSheetByName(COM_SHEET); if (!sh) throw e; }
  }
  if (sh.getLastRow() === 0) {
    sh.getRange(1, 1, 1, COM_HEAD.length).setValues([COM_HEAD]).setFontWeight('bold');
    sh.setFrozenRows(1);
    // chiave come testo semplice: Sheets non deve convertirla in numero/data/formula
    if (typeof sh.getMaxRows === 'function') sh.getRange(1, COM_HEAD.indexOf('chiave') + 1, sh.getMaxRows(), 1).setNumberFormat('@');
  }
  return sh;
}

function _comIdx_(nome) { return COM_HEAD.indexOf(nome); }
function _comIso_(d) { return (d instanceof Date && !isNaN(d.getTime())) ? d.toISOString() : (d ? String(d) : ''); }
function _comTipo_(t) { t = String(t == null ? '' : t).trim().toLowerCase(); return COM_TIPI.indexOf(t) >= 0 ? t : ''; }

/** Testo ripulito: niente caratteri di controllo, spazi compattati, a capo conservati (max 2 di fila). */
function _comPulisci_(s, max) {
  s = String(s == null ? '' : s).replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, ' ');
  s = s.replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  return max ? s.substring(0, max) : s;
}

// ---------------------------------------------------------------- accesso ---

function _comProp_() {
  try { return String(PropertiesService.getScriptProperties().getProperty('OC_COMMENTI_ATTIVA') || '').trim().toLowerCase(); } catch (e) { return ''; }
}
function _comSuperAdmin_() { return (typeof OC_SUPER_ADMIN_EMAIL !== 'undefined') ? String(OC_SUPER_ADMIN_EMAIL).toLowerCase() : 's.straccini@gmail.com'; }

/** true se i commenti sono attivi per questa email ('' = visitatore senza sessione). */
function _comAttivaPer_(email) {
  var v = _comProp_();
  if (v === 'on') return true;
  if (v === 'titolare') return !!email && String(email).toLowerCase() === _comSuperAdmin_();
  return false;
}

/** Email dell'utente dalla sessione; '' se il token non è valido. */
function _comUtente_(token) { return (typeof _ocEmailDaSessione_ === 'function') ? _ocEmailDaSessione_(token) : ''; }

/** true se chi chiama può moderare: super-admin o admin (livello >= 3). */
function _comModeratore_(token, email) {
  if (!email) return false;
  if (String(email).toLowerCase() === _comSuperAdmin_()) return true;
  try {
    if (typeof getRuoloCorrente === 'function') {
      var u = getRuoloCorrente(token || null, null);
      return !!(u && u.email && String(u.email).toLowerCase() === String(email).toLowerCase() && u.livello >= 3);
    }
  } catch (e) {}
  return false;
}

/** Email se la chiamata è lecita e i commenti sono attivi; altrimenti oggetto d'errore. */
function _comAccesso_(token, nome) {
  var email = _comUtente_(token);
  if (!email) return { errore: _ocVietato_(nome) };
  if (!_comAttivaPer_(email)) return { errore: { ok: false, error: 'commenti non attivi' } };
  return { email: email };
}

/** Come _comAccesso_ ma richiede anche il ruolo di moderatore. */
function _comAccessoModeratore_(token, nome) {
  var acc = _comAccesso_(token, nome); if (acc.errore) return acc;
  if (!_comModeratore_(token, acc.email)) return { errore: _ocVietato_(nome) };
  return acc;
}

// ------------------------------------------------------------- contenuti ----

/** Editoriale APPROVATO per id ('' = il più recente approvato). null se non c'è. */
function _comEditoriale_(id) {
  try {
    var ss = (typeof _ed_ss_ === 'function') ? _ed_ss_() : getMainSS();
    var nome = (typeof OC_EDITORIALI_SHEET !== 'undefined') ? OC_EDITORIALI_SHEET : 'Editoriali';
    var sh = ss.getSheetByName(nome); if (!sh || sh.getLastRow() < 2) return null;
    var v = sh.getDataRange().getValues(), H = v[0];
    var iId = H.indexOf('id'), iSt = H.indexOf('stato'), iTit = H.indexOf('titolo');
    if (iId < 0 || iSt < 0) return null;
    id = String(id == null ? '' : id).trim();
    for (var r = v.length - 1; r >= 1; r--) {
      if (String(v[r][iSt]) !== 'approvato') continue;
      if (id && String(v[r][iId]) !== id) continue;
      return { chiave: String(v[r][iId]), titolo: String(v[r][iTit] || ''), url: '' };
    }
  } catch (e) { Logger.log('[com] editoriale: ' + e.message); }
  return null;
}

/**
 * Risolve il contenuto da commentare. Per COMMENTARE serve un contenuto visibile
 * (news) o approvato (editoriale). Ritorna { tipo, chiave, titolo, url } o null.
 */
function _comRisolvi_(tipo, rif, titoloAtteso) {
  tipo = _comTipo_(tipo); if (!tipo) return null;
  if (tipo === 'editoriale') return _comEditoriale_(rif);
  var o = (typeof _racRigaOrigine_ === 'function') ? _racRigaOrigine_('news', rif, titoloAtteso) : null;
  if (!o || !o.chiave) return null;
  var c = o.copia || {};
  return { chiave: o.chiave, titolo: String(c.titolo || ''), url: String(c.url || '') };
}

// ----------------------------------------------------------------- lettura --

/** Righe del foglio come oggetti (con _riga 1-based). Filtro opzionale. */
function _comRighe_(filtro) {
  var sh = getMainSS().getSheetByName(COM_SHEET);
  if (!sh || sh.getLastRow() < 2) return [];
  var v = sh.getDataRange().getValues(), out = [];
  for (var r = 1; r < v.length; r++) {
    var o = {}; COM_HEAD.forEach(function (h, i) { o[h] = v[r][i]; });
    o.chiave = (typeof _racChiaveDaCella_ === 'function') ? _racChiaveDaCella_(o.chiave) : String(o.chiave || '').replace(/^k:/, '');
    o.tipo = String(o.tipo || ''); o.stato = String(o.stato || ''); o._riga = r + 1;
    if (!filtro || filtro(o)) out.push(o);
  }
  return out;
}

/** Forma pubblica di un commento: MAI l'email. */
function _comPubblico_(o) {
  return { id: String(o.idCom), nome: String(o.nomePubblico || 'Lettore'), testo: String(o.testo || ''),
           data: _comIso_(o.dataModerazione || o.dataInvio), risposta: String(o.risposta || ''), dataRisposta: _comIso_(o.dataRisposta) };
}

var __comConteggi = null;
function _comInvalidaCache_() { __comConteggi = null; try { CacheService.getScriptCache().remove('com_cont_v1'); } catch (e) {} }

/** Mappa {tipo:chiave → numero di commenti pubblicati}. Cache 120 s (errore = {} non memorizzato). */
function _comMappaConteggi_() {
  if (__comConteggi) return __comConteggi;
  try { var c = CacheService.getScriptCache().get('com_cont_v1'); if (c) { __comConteggi = JSON.parse(c); return __comConteggi; } } catch (e) {}
  var map = {};
  try {
    _comRighe_(function (o) { return o.stato === 'pubblicato'; }).forEach(function (o) {
      var k = o.tipo + ':' + o.chiave; map[k] = (map[k] || 0) + 1;
    });
  } catch (e) { Logger.log('[com] conteggi: ' + e.message); return {}; }
  __comConteggi = map;
  try { var s = JSON.stringify(map); if (s.length < 90000) CacheService.getScriptCache().put('com_cont_v1', s, 120); } catch (e2) {}
  return map;
}

/** Per il browser: stato dei commenti per chi chiama. Mai un errore. */
function commentiConfig(token) {
  var email = _comUtente_(token), attiva = _comAttivaPer_(email);
  return { ok: true, attiva: attiva, puoCommentare: attiva && !!email,
           moderatore: attiva && _comModeratore_(token, email), minCar: COM_MIN_CAR, maxCar: COM_MAX_CAR };
}

/**
 * Commenti pubblicati di un contenuto, dal più vecchio. Con interruttore 'on'
 * li vede anche chi non ha sessione. Chi ha sessione vede anche i propri in attesa.
 * tipo 'editoriale' + rif '' = editoriale corrente.
 */
function commentiElenco(tipo, rif, token, titoloAtteso) {
  var email = _comUtente_(token);
  if (!_comAttivaPer_(email)) return { ok: true, attiva: false, commenti: [], mieiInAttesa: [] };
  tipo = _comTipo_(tipo); if (!tipo) return { ok: false, error: 'tipo non valido' };
  var cont = _comRisolvi_(tipo, rif, titoloAtteso);
  if (!cont) return { ok: true, attiva: true, assente: true, commenti: [], mieiInAttesa: [] };
  var righe = _comRighe_(function (o) { return o.tipo === tipo && o.chiave === cont.chiave; });
  var pub = righe.filter(function (o) { return o.stato === 'pubblicato'; }).map(_comPubblico_);
  pub.sort(function (a, b) { return String(a.data).localeCompare(String(b.data)); });
  var miei = email ? righe.filter(function (o) { return o.stato === 'attesa' && String(o.email).toLowerCase() === email; })
    .map(function (o) { return { id: String(o.idCom), testo: String(o.testo || ''), data: _comIso_(o.dataInvio) }; }) : [];
  return { ok: true, attiva: true, tipo: tipo, chiave: cont.chiave, titolo: cont.titolo,
           puoCommentare: !!email, commenti: pub, mieiInAttesa: miei };
}

/** Numero di commenti pubblicati per le card news: rifs = [{rif, titolo?}] → { stato: {'item:RIF': n} }. */
function commentiConteggi(rifs, token) {
  var email = _comUtente_(token);
  if (!_comAttivaPer_(email)) return { ok: true, attiva: false, stato: {} };
  rifs = (rifs || []).slice(0, COM_MAX_RIFS);
  var map = _comMappaConteggi_(), stato = {};
  var ss = getMainSS(), f = _racIndiceFoglio_(ss, _racFoglioPer_('news'));
  rifs.forEach(function (q) {
    q = q || {};
    var k = 'item:' + String(q.rif), rif = String(q.rif == null ? '' : q.rif).trim(), row = null;
    if (rif && Object.prototype.hasOwnProperty.call(f.idMap, rif)) row = f.v[f.idMap[rif]];
    else if (/^\d+$/.test(rif)) {
      var n = Number(rif);
      if (n >= 1 && n < f.v.length) { row = f.v[n]; if (f.c.titolo >= 0 && _racTitoloDiverso_(q.titolo, row[f.c.titolo])) row = null; }
    }
    if (!row || !_racVisibile_('news', f.c, row)) { stato[k] = 0; return; }
    stato[k] = map['news:' + _racChiaveRiga_(f.c, row)] || 0;
  });
  return { ok: true, attiva: true, stato: stato };
}

// --------------------------------------------------------------- scrittura --

/** Limite di frequenza: null se si può inviare, altrimenti messaggio. */
function _comLimite_(righe, email, ora) {
  var mie = righe.filter(function (o) { return String(o.email).toLowerCase() === email; });
  var giorno = 0, ultima = 0;
  mie.forEach(function (o) {
    var t = (o.dataInvio instanceof Date) ? o.dataInvio.getTime() : new Date(o.dataInvio).getTime();
    if (isNaN(t)) return;
    if (ora - t < 86400000) giorno++;
    if (t > ultima) ultima = t;
  });
  if (giorno >= COM_MAX_GIORNO) return 'Hai raggiunto il limite di ' + COM_MAX_GIORNO + ' commenti in 24 ore.';
  if (ultima && ora - ultima < COM_INTERVALLO_MIN * 60000) return 'Attendi qualche minuto prima di inviare un altro commento.';
  return null;
}

/** Avviso al titolare su Telegram (best effort: un errore non blocca l'invio). */
function _comAvvisa_(cont, tipo, nome, testo) {
  try {
    if (typeof _tgSend_ !== 'function') return false;
    var esc = (typeof _tgEsc_ === 'function') ? _tgEsc_ : function (s) { return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); };
    var t = String(testo || ''); if (t.length > 300) t = t.substring(0, 300) + '…';
    var msg = '💬 <b>Nuovo commento da moderare</b>\n'
      + (tipo === 'editoriale' ? 'Editoriale: ' : 'News: ') + '<b>' + esc(cont.titolo || '(senza titolo)') + '</b>\n'
      + 'Da: ' + esc(nome) + '\n\n«' + esc(t) + '»\n\nApprovalo dall\'Osservatorio: «Commenti da moderare».';
    var r = _tgSend_(msg);
    return !!(r && r.ok);
  } catch (e) { return false; }
}

/**
 * Invia un commento. Nasce in stato 'attesa' (visibile solo all'autore e ai moderatori).
 * consenso = true se il lettore ha accettato regole e informativa.
 * Ritorna { ok, id, stato:'attesa' } oppure { ok:false, error }.
 */
function commentoInvia(tipo, rif, testo, nomePubblico, consenso, token, titoloAtteso) {
  var acc = _comAccesso_(token, 'commentoInvia'); if (acc.errore) return acc.errore;
  tipo = _comTipo_(tipo); if (!tipo) return { ok: false, error: 'tipo non valido' };
  if (consenso !== true && String(consenso) !== 'true') return { ok: false, error: 'Per commentare occorre accettare le regole e l\'informativa.' };
  var t = _comPulisci_(testo);
  if (t.length < COM_MIN_CAR) return { ok: false, error: 'Il commento è troppo breve.' };
  if (t.length > COM_MAX_CAR) return { ok: false, error: 'Il commento supera i ' + COM_MAX_CAR + ' caratteri.' };
  var nome = _comPulisci_(nomePubblico, COM_MAX_NOME).replace(/\n/g, ' ');
  if (!nome || nome.indexOf('@') >= 0) nome = 'Lettore';     // mai un indirizzo email come nome pubblico
  var cont = _comRisolvi_(tipo, rif, titoloAtteso);
  if (!cont) return { ok: false, error: 'contenuto non trovato' };
  var lock = LockService.getScriptLock(), id = '';
  try {
    lock.waitLock(20000);
    var sh = _comSetup_(), righe = _comRighe_(), ora = Date.now();
    var lim = _comLimite_(righe, acc.email, ora); if (lim) return { ok: false, error: lim };
    var san = function (x) { return _sanitizeForCell_(x); };
    id = Utilities.getUuid();
    var chiaveCella = (typeof _racChiaveCella_ === 'function') ? _racChiaveCella_(cont.chiave) : ('k:' + cont.chiave);
    sh.appendRow([id, tipo, chiaveCella, san(cont.titolo), san(cont.url), acc.email, san(nome), san(t), 'attesa',
                  new Date(ora), '', '', '', '', '']);
  } catch (e) { return { ok: false, error: e.message }; }
  finally { try { lock.releaseLock(); } catch (_) {} }
  _comAvvisa_(cont, tipo, nome, t);      // fuori dal lock: la rete può essere lenta
  return { ok: true, id: id, stato: 'attesa' };
}

/** L'autore ritira un proprio commento ancora in attesa. */
function commentoRitira(idCom, token) {
  var acc = _comAccesso_(token, 'commentoRitira'); if (acc.errore) return acc.errore;
  idCom = String(idCom == null ? '' : idCom).trim(); if (!idCom) return { ok: false, error: 'id mancante' };
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
    var sh = _comSetup_(), v = sh.getDataRange().getValues(), iId = _comIdx_('idCom'), iE = _comIdx_('email'), iS = _comIdx_('stato');
    for (var r = 1; r < v.length; r++) {
      if (String(v[r][iId]) === idCom && String(v[r][iE]).toLowerCase() === acc.email && String(v[r][iS]) === 'attesa') {
        sh.deleteRow(r + 1); return { ok: true, ritirato: true };
      }
    }
    return { ok: true, ritirato: false };
  } catch (e) { return { ok: false, error: e.message }; }
  finally { try { lock.releaseLock(); } catch (_) {} }
}

// ------------------------------------------------------------- moderazione --

/** Coda per i moderatori: in attesa (dal più vecchio) + ultimi 30 moderati. */
function commentiCoda(token) {
  var acc = _comAccessoModeratore_(token, 'commentiCoda'); if (acc.errore) return acc.errore;
  var tutte = _comRighe_();
  var forma = function (o) {
    return { id: String(o.idCom), tipo: o.tipo, titolo: String(o.titolo || ''), url: String(o.url || ''),
             nome: String(o.nomePubblico || ''), autore: (typeof _ocMaschera_ === 'function') ? _ocMaschera_(o.email) : '',
             testo: String(o.testo || ''), stato: o.stato, dataInvio: _comIso_(o.dataInvio),
             dataModerazione: _comIso_(o.dataModerazione), motivo: String(o.motivo || ''), risposta: String(o.risposta || '') };
  };
  var attesa = tutte.filter(function (o) { return o.stato === 'attesa'; }).map(forma)
    .sort(function (a, b) { return String(a.dataInvio).localeCompare(String(b.dataInvio)); });
  var moderati = tutte.filter(function (o) { return o.stato !== 'attesa'; }).map(forma)
    .sort(function (a, b) { return String(b.dataModerazione || b.dataInvio).localeCompare(String(a.dataModerazione || a.dataInvio)); }).slice(0, 30);
  return { ok: true, attesa: attesa, moderati: moderati, totaleAttesa: attesa.length };
}

/** Solo il numero di commenti in attesa (per il badge del moderatore). */
function commentiInAttesa(token) {
  var email = _comUtente_(token);
  if (!email || !_comAttivaPer_(email) || !_comModeratore_(token, email)) return { ok: true, n: 0, moderatore: false };
  return { ok: true, n: _comRighe_(function (o) { return o.stato === 'attesa'; }).length, moderatore: true };
}

/**
 * Modera un commento. azione: 'pubblica' | 'rifiuta' | 'rimuovi' | 'rispondi'.
 * motivo: nota interna (rifiuta/rimuovi). risposta: testo visibile sotto il commento
 * (con 'pubblica' o 'rispondi'; stringa vuota con 'rispondi' = togli la risposta).
 */
function commentoModera(idCom, azione, motivo, risposta, token) {
  var acc = _comAccessoModeratore_(token, 'commentoModera'); if (acc.errore) return acc.errore;
  idCom = String(idCom == null ? '' : idCom).trim(); if (!idCom) return { ok: false, error: 'id mancante' };
  azione = String(azione || '').trim().toLowerCase();
  var nuovo = { pubblica: 'pubblicato', rifiuta: 'rifiutato', rimuovi: 'rimosso', rispondi: null };
  if (!Object.prototype.hasOwnProperty.call(nuovo, azione)) return { ok: false, error: 'azione non valida' };
  var risp = (risposta == null) ? null : _comPulisci_(risposta, COM_MAX_CAR);
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
    var sh = _comSetup_(), v = sh.getDataRange().getValues(), iId = _comIdx_('idCom');
    for (var r = 1; r < v.length; r++) {
      if (String(v[r][iId]) !== idCom) continue;
      var riga = v[r].slice(), ora = new Date(), san = function (x) { return _sanitizeForCell_(x); };
      if (azione === 'rispondi') {
        if (String(riga[_comIdx_('stato')]) !== 'pubblicato') return { ok: false, error: 'si risponde solo a un commento pubblicato' };
        riga[_comIdx_('risposta')] = risp ? san(risp) : ''; riga[_comIdx_('dataRisposta')] = risp ? ora : '';
      } else {
        riga[_comIdx_('stato')] = nuovo[azione];
        riga[_comIdx_('dataModerazione')] = ora;
        riga[_comIdx_('moderatoDa')] = acc.email;
        if (azione !== 'pubblica') riga[_comIdx_('motivo')] = san(_comPulisci_(motivo, 300));
        if (azione === 'pubblica' && risp) { riga[_comIdx_('risposta')] = san(risp); riga[_comIdx_('dataRisposta')] = ora; }
      }
      sh.getRange(r + 1, 1, 1, COM_HEAD.length).setValues([riga]);
      _comInvalidaCache_();
      return { ok: true, id: idCom, stato: String(riga[_comIdx_('stato')]) };
    }
    return { ok: false, error: 'commento non trovato' };
  } catch (e) { return { ok: false, error: e.message }; }
  finally { try { lock.releaseLock(); } catch (_) {} }
}

// --------------------------------------------------------------- privacy ----

/** Cancella tutti i commenti di una email (usato da forgetMyData). Ritorna quanti. */
function _comDimentica_(email) {
  email = String(email || '').toLowerCase().trim(); if (!email) return 0;
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
    var sh = getMainSS().getSheetByName(COM_SHEET); if (!sh || sh.getLastRow() < 2) return 0;
    var v = sh.getDataRange().getValues(), iE = _comIdx_('email'), n = 0;
    for (var r = v.length - 1; r >= 1; r--) {
      if (String(v[r][iE]).toLowerCase() !== email) continue;
      if (typeof _ocEliminaRiga_ === 'function') _ocEliminaRiga_(sh, r + 1); else sh.deleteRow(r + 1);
      n++;
    }
    if (n) _comInvalidaCache_();
    return n;
  } catch (e) { return 0; }
  finally { try { lock.releaseLock(); } catch (_) {} }
}

// ---------------------------------------------------------------- diagnosi --

/** Diagnosi in sola lettura. */
function _comDiagnosi_() {
  var out = { ok: true };
  try {
    var righe = _comRighe_(); out.righe = righe.length;
    out.perStato = {}; COM_STATI.forEach(function (s) { out.perStato[s] = righe.filter(function (o) { return o.stato === s; }).length; });
  } catch (e) { out.righe = 'errore: ' + e.message; }
  out.interruttore = _comProp_() || 'off';
  out.telegram = (typeof _tgToken_ === 'function' && typeof _tgChat_ === 'function') ? !!(_tgToken_() && _tgChat_()) : false;
  return out;
}

/** Dall'editor: stampa la diagnosi nei log. */
function commentiDiagnosi() { var d = _comDiagnosi_(); Logger.log(JSON.stringify(d)); return d; }

// ---------------------------------------------------------------- interruttore ---
// Scorciatoie "Esegui" dall'editor Apps Script (le Proprietà script si fermano a 50 voci).

/** Attiva i commenti solo per il super-admin (collaudo con il tuo account). */
function comTitolare() {
  PropertiesService.getScriptProperties().setProperty('OC_COMMENTI_ATTIVA', 'titolare');
  _comInvalidaCache_(); Logger.log('OC_COMMENTI_ATTIVA = titolare'); return 'OC_COMMENTI_ATTIVA = titolare';
}

/** Attiva i commenti per tutti. */
function comOn() {
  PropertiesService.getScriptProperties().setProperty('OC_COMMENTI_ATTIVA', 'on');
  _comInvalidaCache_(); Logger.log('OC_COMMENTI_ATTIVA = on'); return 'OC_COMMENTI_ATTIVA = on';
}

/** Spegne i commenti (il foglio resta, nulla viene cancellato). */
function comOff() {
  PropertiesService.getScriptProperties().deleteProperty('OC_COMMENTI_ATTIVA');
  _comInvalidaCache_(); Logger.log('OC_COMMENTI_ATTIVA rimossa (spenta)'); return 'OC_COMMENTI_ATTIVA rimossa (spenta)';
}
