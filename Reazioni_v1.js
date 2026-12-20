// ============================================================================
// Reazioni_v1.js — Reazioni dei lettori sulle news (livello A, v4.49.0, 06/11/2026)
//
// Progetto: docs/superpowers/specs/2026-11-06-reazioni-news-design.md
//  · foglio ReazioniNews: una riga per persona × notizia, reazione 'pos'|'neg';
//  · conteggi PUBBLICI ma ANONIMI (si vede quanti, non chi);
//  · una sola reazione per utente per notizia: ri-clic la cambia o la toglie;
//  · l'email viene SOLO dalla sessione (_ocEmailDaSessione_), mai dal browser;
//  · si reagisce solo a news VISIBILI (riuso del cancello della raccolta);
//  · interruttore OC_REAZIONI_ATTIVA: '' / 'off' = spento, 'titolare' = solo il
//    super-admin, 'on' = tutti. La imposta Silvano.
//  · RIUSO dall'infrastruttura "La mia raccolta" (stesso namespace globale):
//    _racRisolviChiave_/_racRigaOrigine_ (risoluzione news + copia + visibilità,
//    indipendenti dalla property della raccolta), _racChiaveCella_/_racChiaveDaCella_,
//    _racIndiceFoglio_, _racColonne_, _racChiaveRiga_, _racVisibile_,
//    _racTitoloDiverso_, _racFoglioPer_, _pertKeyNews_, _sanitizeForCell_.
// Prefisso dei nomi: rea / _rea. Prove: tools/qa/test_reazioni.js
// ============================================================================

var REA_SHEET = 'ReazioniNews';
var REA_HEAD = ['idRea', 'email', 'chiaveOrigine', 'titolo', 'url', 'fonte', 'dataContenuto', 'reazione', 'dataReazione'];
var REA_VALORI = ['pos', 'neg'];
var REA_MAX = 500;

/** Crea il foglio ReazioniNews se manca (idempotente). */
function _reaSetup_() {
  var ss = getMainSS();
  var sh = ss.getSheetByName(REA_SHEET);
  if (!sh) {
    try { sh = ss.insertSheet(REA_SHEET); }
    catch (e) { sh = ss.getSheetByName(REA_SHEET); if (!sh) throw e; }
  }
  if (sh.getLastRow() === 0) {
    sh.getRange(1, 1, 1, REA_HEAD.length).setValues([REA_HEAD]).setFontWeight('bold');
    sh.setFrozenRows(1);
    // chiaveOrigine come testo semplice: Sheets non deve convertirla in numero/data/formula
    if (typeof sh.getMaxRows === 'function') sh.getRange(1, REA_HEAD.indexOf('chiaveOrigine') + 1, sh.getMaxRows(), 1).setNumberFormat('@');
  }
  return sh;
}

/** Indice di colonna di ReazioniNews (da REA_HEAD). */
function _reaIdx_(nome) { return REA_HEAD.indexOf(nome); }

/** 'pos'/'neg' se valida, altrimenti '' (= togli reazione). */
function _reaNormVal_(x) { var v = String(x == null ? '' : x).trim().toLowerCase(); return REA_VALORI.indexOf(v) >= 0 ? v : ''; }

/** ISO di una data (o '' ). */
function _reaIso_(d) { return (d instanceof Date && !isNaN(d.getTime())) ? d.toISOString() : (d ? String(d) : ''); }

// ---------------------------------------------------------------- accesso ---

/** true se le reazioni sono attive per questa email (property OC_REAZIONI_ATTIVA). */
function _reaAttivaPer_(email) {
  var v = '';
  try { v = String(PropertiesService.getScriptProperties().getProperty('OC_REAZIONI_ATTIVA') || '').trim().toLowerCase(); } catch (e) {}
  if (v === 'on') return true;
  if (v === 'titolare') {
    var sa = (typeof OC_SUPER_ADMIN_EMAIL !== 'undefined') ? String(OC_SUPER_ADMIN_EMAIL).toLowerCase() : 's.straccini@gmail.com';
    return !!email && String(email).toLowerCase() === sa;
  }
  return false;
}

/** Email dell'utente dalla sessione; '' se il token non è valido. */
function _reaUtente_(token) { return (typeof _ocEmailDaSessione_ === 'function') ? _ocEmailDaSessione_(token) : ''; }

/** Email se la chiamata è lecita e le reazioni sono attive; altrimenti oggetto d'errore. */
function _reaAccesso_(token, nome) {
  var email = _reaUtente_(token);
  if (!email) return { errore: _ocVietato_(nome) };
  if (!_reaAttivaPer_(email)) return { errore: { ok: false, error: 'reazioni non attive' } };
  return { email: email };
}

// ----------------------------------------------------------------- cache ----

var __reaConteggi = null;

/** Svuota la cache dei conteggi. */
function _reaInvalidaCache_() {
  __reaConteggi = null;
  try { CacheService.getScriptCache().remove('rea_cont_v1'); } catch (e) {}
}

/**
 * Mappa {chiave: {pos, neg}} di TUTTE le reazioni. Cache 120 s ('rea_cont_v1',
 * solo se < 90 KB). In caso di errore ritorna {} SENZA memorizzarlo (un errore
 * momentaneo non deve azzerare i conteggi per 2 minuti).
 */
function _reaMappaConteggi_() {
  if (__reaConteggi) return __reaConteggi;
  try { var c = CacheService.getScriptCache().get('rea_cont_v1'); if (c) { __reaConteggi = JSON.parse(c); return __reaConteggi; } } catch (e) {}
  var map = {};
  try {
    var sh = getMainSS().getSheetByName(REA_SHEET);
    if (sh && sh.getLastRow() >= 2) {
      var v = sh.getDataRange().getValues(), iC = _reaIdx_('chiaveOrigine'), iR = _reaIdx_('reazione');
      for (var r = 1; r < v.length; r++) {
        var k = _racChiaveDaCella_(v[r][iC]), val = String(v[r][iR] || '').toLowerCase();
        if (!k || REA_VALORI.indexOf(val) < 0) continue;
        var o = map[k] || (map[k] = { pos: 0, neg: 0 }); o[val]++;
      }
    }
  } catch (e) { Logger.log('[rea] conteggi: ' + e.message); return {}; }
  __reaConteggi = map;
  try { var s = JSON.stringify(map); if (s.length < 90000) CacheService.getScriptCache().put('rea_cont_v1', s, 120); } catch (e2) {}
  return map;
}

/** Conteggio fresco (lettura diretta) per una chiave, dopo una scrittura. */
function _reaConteggiChiave_(chiave) {
  var o = { pos: 0, neg: 0 }, sh = getMainSS().getSheetByName(REA_SHEET);
  if (!sh || sh.getLastRow() < 2) return o;
  var v = sh.getDataRange().getValues(), iC = _reaIdx_('chiaveOrigine'), iR = _reaIdx_('reazione');
  for (var r = 1; r < v.length; r++) {
    if (_racChiaveDaCella_(v[r][iC]) !== chiave) continue;
    var val = String(v[r][iR] || '').toLowerCase(); if (o[val] != null) o[val]++;
  }
  return o;
}

// --------------------------------------------------------------- lettura ----

/** Reazioni dell'utente come oggetti (chiaveOrigine senza prefisso 'k:'). */
function _reaVociDi_(email) {
  var sh = getMainSS().getSheetByName(REA_SHEET);
  if (!sh || sh.getLastRow() < 2) return [];
  var v = sh.getDataRange().getValues(), out = [];
  for (var r = 1; r < v.length; r++) {
    if (String(v[r][_reaIdx_('email')]).toLowerCase() !== email) continue;
    var o = {}; REA_HEAD.forEach(function (h, i) { o[h] = v[r][i]; });
    o.chiaveOrigine = _racChiaveDaCella_(o.chiaveOrigine); o._riga = r + 1;
    out.push(o);
  }
  return out;
}

/** Riga (1-based) della reazione di questo utente per questa chiave, 0 se assente. */
function _reaTrovaRiga_(v, email, chiave) {
  var iE = _reaIdx_('email'), iC = _reaIdx_('chiaveOrigine');
  for (var r = 1; r < v.length; r++) {
    if (String(v[r][iE]).toLowerCase() === email && _racChiaveDaCella_(v[r][iC]) === chiave) return r + 1;
  }
  return 0;
}

// --------------------------------------------------------------- scrittura --

/**
 * Imposta/cambia/toglie la reazione dell'utente su una news.
 *  · reazione 'pos'|'neg' = metti/cambia; '' (o uguale alla corrente) = togli.
 *  · per METTERE serve una news visibile; per togliere basta la chiave.
 * Ritorna { ok, chiave, mia:'pos'|'neg'|'', pos, neg }.
 */
function reazioneImposta(rif, reazione, token, titoloAtteso) {
  var acc = _reaAccesso_(token, 'reazioneImposta'); if (acc.errore) return acc.errore;
  var val = _reaNormVal_(reazione);
  var o = (typeof _racRigaOrigine_ === 'function') ? _racRigaOrigine_('news', rif, titoloAtteso) : null;   // solo news visibili
  var chiave = o ? o.chiave : '';
  if (!chiave) {   // togliere: risolvo senza visibilità, altrimenti uso rif come chiave
    var o2 = (typeof _racRisolviChiave_ === 'function') ? _racRisolviChiave_('news', rif, titoloAtteso) : null;
    chiave = o2 ? o2.chiave : String(rif == null ? '' : rif).trim();
  }
  if (!chiave) return { ok: false, error: 'contenuto non trovato' };
  if (val && !o) return { ok: false, error: 'contenuto non trovato' };   // non si reagisce a una news non visibile
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
    var sh = _reaSetup_(), v = sh.getDataRange().getValues();
    var riga = _reaTrovaRiga_(v, acc.email, chiave), iR = _reaIdx_('reazione'), iD = _reaIdx_('dataReazione'), mia = '';
    if (riga) {
      var cur = String(v[riga - 1][iR] || '').toLowerCase();
      if (val === '' || val === cur) { sh.deleteRow(riga); mia = ''; }       // toggle: togli
      else { sh.getRange(riga, iR + 1, 1, 2).setValues([[val, new Date()]]); mia = val; }   // cambia
    } else if (val) {
      var c = o.copia, san = function (x) { return _sanitizeForCell_(x); };
      sh.appendRow([Utilities.getUuid(), acc.email, _racChiaveCella_(chiave), san(c.titolo), san(c.url), san(c.fonte), c.dataContenuto || '', val, new Date()]);
      mia = val;
    }
    _reaInvalidaCache_();
    var cnt = _reaConteggiChiave_(chiave);
    return { ok: true, chiave: chiave, mia: mia, pos: cnt.pos, neg: cnt.neg };
  } catch (e) { return { ok: false, error: e.message }; }
  finally { try { lock.releaseLock(); } catch (_) {} }
}

/** Toglie una reazione dall'area personale (per idRea). */
function reazioneRimuovi(idRea, token) {
  var acc = _reaAccesso_(token, 'reazioneRimuovi'); if (acc.errore) return acc.errore;
  idRea = String(idRea == null ? '' : idRea).trim(); if (!idRea) return { ok: false, error: 'id mancante' };
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
    var sh = _reaSetup_(); if (sh.getLastRow() < 2) return { ok: true, rimossa: false };
    var v = sh.getDataRange().getValues(), iId = _reaIdx_('idRea'), iE = _reaIdx_('email');
    for (var r = 1; r < v.length; r++) {
      if (String(v[r][iId]) === idRea && String(v[r][iE]).toLowerCase() === acc.email) {
        sh.deleteRow(r + 1); _reaInvalidaCache_(); return { ok: true, rimossa: true };
      }
    }
    return { ok: true, rimossa: false };
  } catch (e) { return { ok: false, error: e.message }; }
  finally { try { lock.releaseLock(); } catch (_) {} }
}

// --------------------------------------------------------------- conteggi ---

/**
 * Conteggi per le card visibili: rifs = [{rif, titolo?}] → { stato: { 'item:ID': {pos,neg,mia} } }
 * con la chiave = 'item:' + rif ESATTAMENTE come inviato. mia = reazione dell'utente ('' se nessuna).
 * Una lettura del foglio news (mappa ID→riga), una della mappa conteggi (cache), una delle voci utente.
 */
function reazioniConteggi(rifs, token) {
  var email = _reaUtente_(token);
  if (!(!!email && _reaAttivaPer_(email))) return { ok: true, attiva: false, stato: {} };
  rifs = (rifs || []).slice(0, REA_MAX);
  var map = _reaMappaConteggi_();
  var mie = {}; _reaVociDi_(email).forEach(function (x) { mie[x.chiaveOrigine] = String(x.reazione || '').toLowerCase(); });
  var ss = getMainSS(), nome = _racFoglioPer_('news'), f = _racIndiceFoglio_(ss, nome), stato = {};
  rifs.forEach(function (q) {
    q = q || {};
    var k = 'item:' + String(q.rif), rif = String(q.rif == null ? '' : q.rif).trim(), row = null;
    if (rif && Object.prototype.hasOwnProperty.call(f.idMap, rif)) row = f.v[f.idMap[rif]];
    else if (/^\d+$/.test(rif)) {
      var n = Number(rif);
      if (n >= 1 && n < f.v.length) { row = f.v[n]; if (f.c.titolo >= 0 && _racTitoloDiverso_(q.titolo, row[f.c.titolo])) row = null; }
    }
    if (!row || !_racVisibile_('news', f.c, row)) { stato[k] = { pos: 0, neg: 0, mia: '', assente: true }; return; }
    var chiave = _racChiaveRiga_(f.c, row), cnt = map[chiave] || { pos: 0, neg: 0 };
    stato[k] = { pos: cnt.pos || 0, neg: cnt.neg || 0, mia: mie[chiave] || '' };
  });
  return { ok: true, attiva: true, stato: stato };
}

/** Elenco delle reazioni dell'utente per l'area personale (recenti prima). */
function reazioniElenco(token) {
  var email = _reaUtente_(token);
  if (!email) return _ocVietato_('reazioniElenco');
  if (!_reaAttivaPer_(email)) return { ok: true, attiva: false, voci: [], totale: 0 };
  var voci = _reaVociDi_(email).map(function (x) {
    return { id: x.idRea, chiave: x.chiaveOrigine, titolo: x.titolo, url: x.url, fonte: x.fonte,
             dataContenuto: _reaIso_(x.dataContenuto), reazione: String(x.reazione || '').toLowerCase(), data: _reaIso_(x.dataReazione) };
  });
  voci.sort(function (a, b) { return String(b.data || '').localeCompare(String(a.data || '')); });
  return { ok: true, attiva: true, voci: voci, totale: voci.length };
}

/** Per il browser: le reazioni sono attive per chi chiama? Mai un errore. */
function reazioniConfig(token) {
  var email = _reaUtente_(token);
  return { ok: true, attiva: !!email && _reaAttivaPer_(email), set: 'pollici' };
}

// --------------------------------------------------------------- privacy ----

/** Cancella tutte le reazioni di una email (usato da forgetMyData). Ritorna quante. */
function _reaDimentica_(email) {
  email = String(email || '').toLowerCase().trim(); if (!email) return 0;
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
    var sh = getMainSS().getSheetByName(REA_SHEET); if (!sh || sh.getLastRow() < 2) return 0;
    var v = sh.getDataRange().getValues(), iE = _reaIdx_('email'), n = 0;
    for (var r = v.length - 1; r >= 1; r--) { if (String(v[r][iE]).toLowerCase() === email) { sh.deleteRow(r + 1); n++; } }
    if (n) _reaInvalidaCache_();
    return n;
  } catch (e) { return 0; }
  finally { try { lock.releaseLock(); } catch (_) {} }
}

// ---------------------------------------------------------------- diagnosi --

/** Diagnosi in sola lettura (?op=reazioniDiagnosi). */
function _reaDiagnosi_() {
  var out = { ok: true };
  try { var sh = getMainSS().getSheetByName(REA_SHEET); out.righe = sh ? Math.max(0, sh.getLastRow() - 1) : 'foglio assente'; }
  catch (e) { out.righe = 'errore: ' + e.message; }
  out.interruttore = String(PropertiesService.getScriptProperties().getProperty('OC_REAZIONI_ATTIVA') || 'off');
  return out;
}

// ---------------------------------------------------------------- interruttore ---
// Scorciatoie "Esegui" dall'editor Apps Script (le Proprietà script si fermano a 50 voci).

/** Attiva le reazioni solo per il super-admin (prova con il tuo account). */
function reaTitolare() {
  PropertiesService.getScriptProperties().setProperty('OC_REAZIONI_ATTIVA', 'titolare');
  _reaInvalidaCache_(); Logger.log('OC_REAZIONI_ATTIVA = titolare'); return 'OC_REAZIONI_ATTIVA = titolare';
}

/** Attiva le reazioni per tutti gli utenti. */
function reaOn() {
  PropertiesService.getScriptProperties().setProperty('OC_REAZIONI_ATTIVA', 'on');
  _reaInvalidaCache_(); Logger.log('OC_REAZIONI_ATTIVA = on'); return 'OC_REAZIONI_ATTIVA = on';
}

/** Spegne le reazioni (l'app torna come prima; il foglio resta). */
function reaOff() {
  PropertiesService.getScriptProperties().deleteProperty('OC_REAZIONI_ATTIVA');
  _reaInvalidaCache_(); Logger.log('OC_REAZIONI_ATTIVA rimossa (spenta)'); return 'OC_REAZIONI_ATTIVA rimossa (spenta)';
}
