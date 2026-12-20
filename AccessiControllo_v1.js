/**
 * ============================================================================
 * AccessiControllo_v1.js — v4.58.0 (26/11/2026)
 * ----------------------------------------------------------------------------
 * Richiesta di Silvano (fase di test): gli utenti non devono MAI restare fuori
 * per motivi di privacy, e ogni mattina deve arrivare un messaggio che dica se
 * l'accesso funziona.
 *
 * 1. REGISTRO ACCESSI   foglio AccessiLog: ogni richiesta del link di accesso
 *                       (data, email, esito, dettaglio). Conservazione 30 giorni.
 * 2. CONTROLLO MATTINO  ocControlloAccessiMattino (cron 07:00): verifica che il
 *                       login sia aperto, che la quota email basti, che ogni
 *                       utente attivo possa entrare, e riepiloga le ultime 24 ore
 *                       (richieste, esiti, entrate effettive). Email + Telegram.
 * 3. PRIVACY IN UTENTI  colonne PrivacyOK (casella da spuntare a mano per gli
 *                       attivi), PrivacyData, PrivacySolleciti, PrivacyUltimoSollecito.
 *                       Si riempiono anche da sole: consenso dato all'ingresso o
 *                       scelte salvate dalla pagina preferenze.
 * 4. SOLLECITI          ocSollecitiPrivacy (cron 10:00) — SPENTO di default.
 *                       Property OC_SOLLECITI_PRIVACY:
 *                         (assente/off) non fa nulla
 *                         anteprima     calcola chi riceverebbe cosa, non invia
 *                         on            invia: 1° sollecito, 2° dopo 7 giorni,
 *                                       scollegamento 7 giorni dopo il 2°
 *                       Scollegato = Stato 'scollegato', sessioni revocate,
 *                       nessun invio. Può rientrare quando vuole dal riquadro
 *                       «Entra» spuntando l'informativa.
 *                       OC_SOLLECITI_GIORNI (default 7) = intervallo.
 * ============================================================================
 */

var OC_ACC_LOG_SHEET = 'AccessiLog';
var OC_ACC_LOG_HEADERS = ['timestamp', 'email', 'esito', 'dettaglio', 'via'];
var OC_UT_PRIV_COLS = ['PrivacyOK', 'PrivacyData', 'PrivacySolleciti', 'PrivacyUltimoSollecito'];

// ----------------------------------------------------------------------------
// 1. Registro accessi
// ----------------------------------------------------------------------------

function _ocAccLogSheet_() {
  var ss = getMainSS();
  var sh = ss.getSheetByName(OC_ACC_LOG_SHEET);
  if (!sh) {
    sh = ss.insertSheet(OC_ACC_LOG_SHEET);
    sh.getRange(1, 1, 1, OC_ACC_LOG_HEADERS.length).setValues([OC_ACC_LOG_HEADERS]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  return sh;
}

/** Registra l'esito di una richiesta di accesso. Non deve mai far fallire il login. */
function _ocLogAccesso_(email, r, via) {
  try {
    var esito = (r && r.ok) ? 'ok' : ('errore:' + ((r && r.error) || 'ignoto'));
    var det = (r && r.stato) ? ('stato=' + r.stato) : ((r && r.message) || '');
    _ocAccLogSheet_().appendRow([new Date(), String(email || '').trim().toLowerCase(), esito, String(det).substring(0, 200), via || '']);
  } catch (e) { Logger.log('_ocLogAccesso_: ' + e.message); }
}

/** Tiene solo gli ultimi 30 giorni (chiamata dal controllo del mattino). */
function _ocAccLogPulisci_() {
  try {
    var sh = _ocAccLogSheet_();
    if (sh.getLastRow() < 2) return 0;
    var v = sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues();
    var limite = Date.now() - 30 * 86400000, n = 0;
    for (var i = 0; i < v.length; i++) {
      var d = v[i][0] instanceof Date ? v[i][0] : new Date(v[i][0]);
      if (!isNaN(d.getTime()) && d.getTime() < limite) n++; else break;   // righe in ordine cronologico
    }
    if (n > 0) sh.deleteRows(2, n);
    return n;
  } catch (e) { Logger.log('_ocAccLogPulisci_: ' + e.message); return 0; }
}

// ----------------------------------------------------------------------------
// 2. Colonne privacy nel foglio Utenti
// ----------------------------------------------------------------------------

/** Aggiunge (una volta) le colonne privacy al foglio Utenti, con la casella in PrivacyOK. Idempotente. */
function _ocUtentiColonnePrivacy_() {
  var sh = _getOrCreateUtentiSheet_();
  var lastCol = sh.getLastColumn();
  var h = sh.getRange(1, 1, 1, lastCol).getValues()[0].map(function (x) { return String(x || '').trim(); });
  var aggiunte = [];
  OC_UT_PRIV_COLS.forEach(function (c) {
    if (h.indexOf(c) < 0) {
      lastCol++;
      sh.getRange(1, lastCol).setValue(c).setFontWeight('bold');
      h.push(c);
      aggiunte.push(c);
    }
  });
  var iOk = h.indexOf('PrivacyOK') + 1;
  var righe = Math.max(sh.getMaxRows() - 1, 1);
  if (aggiunte.indexOf('PrivacyOK') >= 0) {
    sh.getRange(2, iOk, righe, 1).insertCheckboxes();
  }
  return { ok: true, aggiunte: aggiunte, colonne: h };
}

/** Indici (0-based) delle colonne Utenti utili, dopo essersi assicurati che esistano. */
function _ocUtentiIdx_(sh) {
  var h = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(function (x) { return String(x || '').trim(); });
  return {
    h: h, email: h.indexOf('Email'), nome: h.indexOf('Nome'), ruolo: h.indexOf('Ruolo'), stato: h.indexOf('Stato'),
    od: h.indexOf('OptInDigest'), ob: h.indexOf('OptInBandi'), om: h.indexOf('OptInMatrix'), note: h.indexOf('Note'),
    ok: h.indexOf('PrivacyOK'), data: h.indexOf('PrivacyData'), soll: h.indexOf('PrivacySolleciti'), ult: h.indexOf('PrivacyUltimoSollecito')
  };
}

function _ocVero_(v) { return v === true || String(v).toUpperCase() === 'TRUE' || v === 1 || v === '1' || String(v).toLowerCase() === 'si' || String(v).toLowerCase() === 'sì'; }

/** Segna in Utenti che l'utente ha autorizzato la privacy (casella + data). */
function _ocUtentiSegnaPrivacy_(email, fonte) {
  try {
    var em = String(email || '').trim().toLowerCase();
    if (!em) return false;
    _ocUtentiColonnePrivacy_();
    var sh = _getOrCreateUtentiSheet_();
    var ix = _ocUtentiIdx_(sh);
    var col = sh.getRange(2, ix.email + 1, Math.max(sh.getLastRow() - 1, 1), 1).getValues();
    for (var i = 0; i < col.length; i++) {
      if (String(col[i][0] || '').trim().toLowerCase() === em) {
        var riga = i + 2;
        if (!_ocVero_(sh.getRange(riga, ix.ok + 1).getValue())) {
          sh.getRange(riga, ix.ok + 1).setValue(true);
          sh.getRange(riga, ix.data + 1).setValue(new Date());
          try { if (typeof _logConsenso_ === 'function') _logConsenso_(em, 'privacy-utenti:' + (fonte || '')); } catch (e2) {}
        }
        return true;
      }
    }
  } catch (e) { Logger.log('_ocUtentiSegnaPrivacy_: ' + e.message); }
  return false;
}

/**
 * Allinea le colonne privacy: spunta PrivacyOK per chi ha già scelto dalla
 * pagina preferenze; mette la data a chi è stato spuntato a mano senza data.
 */
function _ocUtentiAllineaPrivacy_() {
  _ocUtentiColonnePrivacy_();
  var sh = _getOrCreateUtentiSheet_();
  var ix = _ocUtentiIdx_(sh);
  var n = sh.getLastRow() - 1;
  if (n < 1) return { spuntati: 0, datati: 0 };
  var okV = sh.getRange(2, ix.ok + 1, n, 1).getValues();
  var dtV = sh.getRange(2, ix.data + 1, n, 1).getValues();
  var emV = sh.getRange(2, ix.email + 1, n, 1).getValues();
  var pref = (typeof _ocPrefMappa_ === 'function') ? _ocPrefMappa_() : {};
  var spuntati = 0, datati = 0, now = new Date();
  for (var i = 0; i < n; i++) {
    var em = String(emV[i][0] || '').trim().toLowerCase();
    if (!em) continue;
    if (!_ocVero_(okV[i][0]) && pref[em]) { okV[i][0] = true; dtV[i][0] = now; spuntati++; }
    else if (_ocVero_(okV[i][0]) && !dtV[i][0]) { dtV[i][0] = now; datati++; }
  }
  if (spuntati || datati) {
    sh.getRange(2, ix.ok + 1, n, 1).setValues(okV);
    sh.getRange(2, ix.data + 1, n, 1).setValues(dtV);
  }
  return { spuntati: spuntati, datati: datati };
}

// ----------------------------------------------------------------------------
// 3. Diagnosi accesso (sola lettura: nessuna email, nessun rate limit)
// ----------------------------------------------------------------------------

/** Che cosa succederebbe se questa email premesse «Entra»? */
function _ocDiagnosiAccesso_(email, utentiPerEmail, giaIscritto) {
  var em = String(email || '').trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em)) return { entra: false, motivo: 'email_non_valida' };
  var righe = utentiPerEmail[em] || [];
  if (!righe.length) return giaIscritto ? { entra: true, motivo: 'registrato_automaticamente' } : { entra: false, motivo: 'nuovo: serve la spunta' };
  if (righe.length > 1) {
    var stati = righe.map(function (r) { return r.stato; });
    if (stati[0] !== 'attivo' && stati.indexOf('attivo') >= 0) return { entra: false, motivo: 'riga doppia in Utenti: la prima non è attiva (' + stati.join('/') + ')' };
  }
  var s = righe[0].stato;
  if (s === 'attivo') return { entra: true, motivo: 'attivo' };
  if (s === 'pending') return { entra: true, motivo: 'pending: attivato all\'ingresso' };
  if (s === 'scollegato') return { entra: false, motivo: 'scollegato: rientra spuntando l\'informativa' };
  return { entra: false, motivo: 'stato ' + (s || 'vuoto') };
}

// ----------------------------------------------------------------------------
// 4. Controllo del mattino
// ----------------------------------------------------------------------------

function ocControlloAccessiMattino() {
  if (!_ocSoloInterno_()) return _ocVietato_('ocControlloAccessiMattino');
  var r = _ocControlloAccessi_();
  var html = _ocControlloAccessiHtml_(r);
  var dest = (typeof OC_SUPER_ADMIN_EMAIL !== 'undefined') ? OC_SUPER_ADMIN_EMAIL : 's.straccini@gmail.com';
  // v4.62.0 — MESSAGGIO UNICO (Cruscotto_v1.js): se è tutto in ordine il riepilogo
  // va nel messaggio della sera; se c'è un problema email e Telegram partono subito.
  if (r.tuttoOk && typeof _ocMsgUnicoAttivo_ === 'function' && _ocMsgUnicoAttivo_() && typeof _ocMsgRoutine_ === 'function') {
    _ocMsgRoutine_('✅ Accessi OK · ieri ' + r.ultime24h.richieste + ' richieste, ' + r.ultime24h.ok + ' link inviati, ' + r.ultime24h.falliti + ' falliti, ' + r.ultime24h.entrate + ' entrate');
    r.rinviatoAlMessaggioSerale = true;
    Logger.log(JSON.stringify(r));
    return r;
  }
  try {
    MailApp.sendEmail({
      to: dest,
      subject: (r.tuttoOk ? '✅ Accessi OK' : '⚠️ Accessi: da controllare') + ' · Osservatorio ' + Utilities.formatDate(new Date(), 'Europe/Rome', 'dd/MM'),
      htmlBody: html,
      name: 'Sinopia · Controllo accessi'
    });
    r.emailInviata = true;
  } catch (e) { r.emailInviata = false; r.erroreEmail = e.message; }
  try {
    if (typeof _tgSend_ === 'function') {
      _tgSend_((r.tuttoOk ? '✅ <b>Accessi OK</b>' : '⚠️ <b>Accessi da controllare</b>')
        + '\nIeri: ' + r.ultime24h.richieste + ' richieste, ' + r.ultime24h.ok + ' link inviati, ' + r.ultime24h.falliti + ' falliti, ' + r.ultime24h.entrate + ' entrate.'
        + (r.problemi.length ? '\n• ' + r.problemi.join('\n• ') : ''));
    }
  } catch (e) {}
  Logger.log(JSON.stringify(r));
  return r;
}

/** Il controllo vero e proprio (sola lettura, salvo pulizia log e allineamento colonne privacy). */
function _ocControlloAccessi_() {
  var r = { ts: new Date().toISOString(), versione: (typeof OC_VERSION !== 'undefined' ? OC_VERSION : ''), problemi: [], avvisi: [] };

  // a) login aperto
  r.loginPubblico = (typeof isPublicLoginEnabled_ === 'function') ? isPublicLoginEnabled_() : null;
  if (r.loginPubblico === false) r.problemi.push('Login pubblico CHIUSO (OC_PUBLIC_LOGIN_ENABLED non è true): nessun lettore può entrare.');

  // b) quota email
  try { r.quotaEmail = MailApp.getRemainingDailyQuota(); } catch (e) { r.quotaEmail = null; }
  if (r.quotaEmail !== null && r.quotaEmail < 10) r.problemi.push('Quota email quasi esaurita (' + r.quotaEmail + ' rimaste): i link di accesso potrebbero non partire.');

  // c) link di accesso costruibile
  try { r.linkEsempio = _buildMagicLink_('PROVA').replace(/t=PROVA$/, 't=…'); } catch (e) { r.linkEsempio = ''; }
  if (!/^https:\/\//.test(r.linkEsempio || '')) r.problemi.push('Impossibile costruire il link di accesso (URL dell\'app non disponibile).');

  // d) colonne privacy + allineamento
  try { r.allineamentoPrivacy = _ocUtentiAllineaPrivacy_(); } catch (e) { r.avvisi.push('Allineamento colonne privacy: ' + e.message); }

  // e) utenti: ognuno degli attivi deve poter entrare
  var perEmail = {}, conteggio = { attivo: 0, pending: 0, scollegato: 0, sospeso: 0, rifiutato: 0, altro: 0 };
  var privacy = { autorizzati: 0, daAutorizzare: 0, solleciti1: 0, solleciti2: 0 };
  try {
    var sh = _getOrCreateUtentiSheet_();
    var ix = _ocUtentiIdx_(sh);
    var v = sh.getDataRange().getValues();
    for (var i = 1; i < v.length; i++) {
      var em = String(v[i][ix.email] || '').trim().toLowerCase();
      if (!em) continue;
      var st = String(v[i][ix.stato] || '').trim().toLowerCase();
      (perEmail[em] = perEmail[em] || []).push({ stato: st, riga: i + 1 });
      if (conteggio.hasOwnProperty(st)) conteggio[st]++; else conteggio.altro++;
      if (st === 'attivo') {
        if (ix.ok >= 0 && _ocVero_(v[i][ix.ok])) privacy.autorizzati++; else privacy.daAutorizzare++;
        var ns = ix.soll >= 0 ? Number(v[i][ix.soll] || 0) : 0;
        if (ns === 1) privacy.solleciti1++; else if (ns >= 2) privacy.solleciti2++;
      }
      if (String(v[i][ix.email]) !== String(v[i][ix.email]).trim()) r.avvisi.push('Riga ' + (i + 1) + ': email con spazi (' + _ocMaschera_(em) + ') — funziona, ma conviene correggerla.');
    }
  } catch (e) { r.problemi.push('Foglio Utenti non leggibile: ' + e.message); }
  r.utenti = conteggio;
  r.privacy = privacy;

  var bloccati = [];
  Object.keys(perEmail).forEach(function (em) {
    var righe = perEmail[em];
    var unoAttivo = righe.some(function (x) { return x.stato === 'attivo'; });
    if (!unoAttivo) return;
    var d = _ocDiagnosiAccesso_(em, perEmail, false);
    if (!d.entra) bloccati.push(em + ' — ' + d.motivo);
  });
  r.attiviBloccati = bloccati;
  if (bloccati.length) r.problemi.push(bloccati.length + ' utenti attivi non riuscirebbero a entrare: ' + bloccati.slice(0, 10).join('; '));

  // f) ultime 24 ore: richieste di accesso e entrate effettive
  var u = { richieste: 0, ok: 0, falliti: 0, motivi: {}, falliteDettaglio: [], entrate: 0 };
  var limite = Date.now() - 86400000;
  try {
    var shL = _ocAccLogSheet_();
    if (shL.getLastRow() > 1) {
      var lv = shL.getRange(2, 1, shL.getLastRow() - 1, OC_ACC_LOG_HEADERS.length).getValues();
      for (var k = lv.length - 1; k >= 0; k--) {
        var d = lv[k][0] instanceof Date ? lv[k][0] : new Date(lv[k][0]);
        if (isNaN(d.getTime()) || d.getTime() < limite) break;
        u.richieste++;
        if (lv[k][2] === 'ok') u.ok++;
        else {
          u.falliti++;
          var mot = String(lv[k][2]).replace(/^errore:/, '');
          u.motivi[mot] = (u.motivi[mot] || 0) + 1;
          if (u.falliteDettaglio.length < 15) u.falliteDettaglio.push(Utilities.formatDate(d, 'Europe/Rome', 'dd/MM HH:mm') + ' ' + lv[k][1] + ' → ' + mot + (lv[k][3] ? ' (' + lv[k][3] + ')' : ''));
        }
      }
    }
  } catch (e) { r.avvisi.push('Registro accessi: ' + e.message); }
  try {
    var shS = _getOrCreateSessioniSheet_();
    if (shS.getLastRow() > 1) {
      var sv = shS.getRange(2, 9, shS.getLastRow() - 1, 1).getValues();
      for (var j = 0; j < sv.length; j++) {
        var ls = sv[j][0] instanceof Date ? sv[j][0] : new Date(sv[j][0]);
        if (!isNaN(ls.getTime()) && ls.getTime() >= limite) u.entrate++;
      }
    }
  } catch (e) { r.avvisi.push('Sessioni: ' + e.message); }
  r.ultime24h = u;
  // fallimenti che indicano un guasto (non un errore dell'utente)
  var guasti = ['quota_email', 'invio_email', 'login_disabilitato'];
  guasti.forEach(function (g) { if (u.motivi[g]) r.problemi.push(u.motivi[g] + ' accessi falliti per «' + g + '» nelle ultime 24 ore.'); });
  Object.keys(u.motivi).forEach(function (m) {
    if (guasti.indexOf(m) < 0 && ['email_non_valida', 'serve_consenso', 'troppe_richieste', 'email_mancante'].indexOf(m) < 0) {
      r.problemi.push(u.motivi[m] + ' accessi falliti per «' + m + '» nelle ultime 24 ore.');
    }
  });

  r.solleciti = _ocPrivProp_('OC_SOLLECITI_PRIVACY') || 'off';
  r.logPuliti = _ocAccLogPulisci_();
  r.tuttoOk = r.problemi.length === 0;
  return r;
}

function _ocControlloAccessiHtml_(r) {
  var esc = function (s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); };
  var li = function (arr) { return arr.length ? '<ul style="padding-left:18px;margin:6px 0">' + arr.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' : '<p style="margin:6px 0;color:#3F7A5E">Nessuno.</p>'; };
  var u = r.ultime24h || {};
  var motivi = Object.keys(u.motivi || {}).map(function (m) { return m + ': ' + u.motivi[m]; });
  return '<div style="font-family:Arial,sans-serif;font-size:14px;color:#2a2522;max-width:640px">'
    + '<h2 style="font-family:Georgia,serif;font-weight:500;margin:0 0 6px">' + (r.tuttoOk ? '✅ Tutto a posto: gli utenti possono entrare' : '⚠️ Ci sono problemi di accesso') + '</h2>'
    + '<p style="color:#6b625c;margin:0 0 14px">Controllo del ' + esc(Utilities.formatDate(new Date(), 'Europe/Rome', 'dd/MM/yyyy HH:mm')) + ' · app ' + esc(r.versione) + '</p>'
    + '<h3 style="margin:14px 0 4px">Problemi</h3>' + li(r.problemi)
    + '<h3 style="margin:14px 0 4px">Ultime 24 ore</h3>'
    + '<p style="margin:4px 0">Richieste del link: <b>' + (u.richieste || 0) + '</b> · link inviati: <b>' + (u.ok || 0) + '</b> · non riuscite: <b>' + (u.falliti || 0) + '</b> · persone entrate nell\'app: <b>' + (u.entrate || 0) + '</b></p>'
    + (motivi.length ? '<p style="margin:4px 0">Motivi: ' + esc(motivi.join(' · ')) + '</p>' : '')
    + (u.falliteDettaglio && u.falliteDettaglio.length ? '<p style="margin:8px 0 2px">Dettaglio (per aiutare chi non è entrato):</p>' + li(u.falliteDettaglio) : '')
    + '<h3 style="margin:14px 0 4px">Sistema</h3>'
    + '<p style="margin:4px 0">Login pubblico: <b>' + (r.loginPubblico ? 'aperto' : 'CHIUSO') + '</b> · quota email residua: <b>' + esc(r.quotaEmail) + '</b></p>'
    + '<p style="margin:4px 0">Utenti — attivi: ' + r.utenti.attivo + ' · in attesa: ' + r.utenti.pending + ' · scollegati: ' + r.utenti.scollegato + ' · sospesi: ' + r.utenti.sospeso + '</p>'
    + '<h3 style="margin:14px 0 4px">Privacy (attivi)</h3>'
    + '<p style="margin:4px 0">Autorizzati (PrivacyOK): <b>' + r.privacy.autorizzati + '</b> · da autorizzare: <b>' + r.privacy.daAutorizzare + '</b>'
    + ' · con 1 sollecito: ' + r.privacy.solleciti1 + ' · con 2: ' + r.privacy.solleciti2 + '</p>'
    + '<p style="margin:4px 0">Solleciti automatici: <b>' + esc(r.solleciti) + '</b> (property OC_SOLLECITI_PRIVACY: off / anteprima / on)</p>'
    + (r.avvisi.length ? '<h3 style="margin:14px 0 4px">Avvisi minori</h3>' + li(r.avvisi.slice(0, 15)) : '')
    + '<p style="color:#8a817a;font-size:12px;margin-top:18px">Per spuntare a mano la privacy di un utente attivo: foglio Utenti, colonna PrivacyOK.</p>'
    + '</div>';
}

// ----------------------------------------------------------------------------
// 5. Solleciti privacy (SPENTI di default)
// ----------------------------------------------------------------------------

function ocSollecitiPrivacy() {
  if (!_ocSoloInterno_()) return _ocVietato_('ocSollecitiPrivacy');
  var modo = _ocPrivProp_('OC_SOLLECITI_PRIVACY') || 'off';
  if (modo !== 'on' && modo !== 'anteprima') return { ok: true, modo: 'off' };
  return _ocSollecitiEsegui_(modo === 'on');
}

/** Anteprima manuale (dall'editor): chi riceverebbe il 1°, il 2° sollecito e chi verrebbe scollegato. */
function anteprimaSollecitiPrivacy() {
  if (!_ocSoloInterno_()) return _ocVietato_('anteprimaSollecitiPrivacy');
  var r = _ocSollecitiEsegui_(false);
  Logger.log(JSON.stringify(r, null, 2));
  return r;
}

function _ocSollecitiEsegui_(invia) {
  _ocUtentiAllineaPrivacy_();
  var giorni = Number(_ocPrivProp_('OC_SOLLECITI_GIORNI')) || 7;
  var sh = _getOrCreateUtentiSheet_();
  var ix = _ocUtentiIdx_(sh);
  var v = sh.getDataRange().getValues();
  var adminSet = {};
  try {
    ((PropertiesService.getScriptProperties().getProperty('OC_ADMIN_EMAILS') || '') + ',' + (PropertiesService.getScriptProperties().getProperty('OC_EDITOR_EMAILS') || '') + ',' + OC_SUPER_ADMIN_EMAIL)
      .toLowerCase().split(',').forEach(function (e) { if (e.trim()) adminSet[e.trim()] = true; });
  } catch (e) {}
  var quota = 0;
  try { quota = MailApp.getRemainingDailyQuota(); } catch (e) {}
  var cap = invia ? Math.max(0, Math.min(Number(_ocPrivProp_('OC_SOLLECITI_CAP')) || 30, quota - 20)) : 9999;
  var out = { ok: true, invia: invia, giorni: giorni, primo: [], secondo: [], scollegati: [], inAttesa: 0, saltatiPerQuota: 0 };
  var now = Date.now(), inviati = 0;

  for (var i = 1; i < v.length; i++) {
    var em = String(v[i][ix.email] || '').trim().toLowerCase();
    var st = String(v[i][ix.stato] || '').trim().toLowerCase();
    var ruolo = String(v[i][ix.ruolo] || '').trim().toLowerCase();
    if (!em || st !== 'attivo' || ruolo === 'admin' || ruolo === 'editor' || adminSet[em]) continue;
    if (_ocVero_(v[i][ix.ok])) continue;
    var n = Number(v[i][ix.soll] || 0);
    var ult = v[i][ix.ult] ? new Date(v[i][ix.ult]) : null;
    var trascorsi = (ult && !isNaN(ult.getTime())) ? (now - ult.getTime()) / 86400000 : 9999;
    var riga = i + 1;

    if (n >= 2) {
      if (trascorsi < giorni) { out.inAttesa++; continue; }
      out.scollegati.push(_ocMaschera_(em));
      if (invia) _ocScollegaUtente_(sh, ix, riga, em);
      continue;
    }
    if (n === 1 && trascorsi < giorni) { out.inAttesa++; continue; }
    var quale = n + 1;
    (quale === 1 ? out.primo : out.secondo).push(_ocMaschera_(em));
    if (!invia) continue;
    if (inviati >= cap) { out.saltatiPerQuota++; continue; }
    try {
      MailApp.sendEmail({
        to: em,
        subject: (quale === 1 ? 'Conferma la privacy per continuare' : 'Ultimo promemoria: conferma la privacy') + ' · Osservatorio Culturale',
        htmlBody: _ocSollecitoHtml_(em, quale, giorni),
        name: 'Sinopia · Osservatorio Culturale',
        replyTo: 'sinopiaconsulting@gmail.com'
      });
      sh.getRange(riga, ix.soll + 1).setValue(quale);
      sh.getRange(riga, ix.ult + 1).setValue(new Date());
      inviati++;
    } catch (e) { Logger.log('sollecito ' + _ocMaschera_(em) + ': ' + e.message); }
  }
  out.inviati = inviati;
  return out;
}

/** Scollega: Stato 'scollegato', opt-in a false, sessioni revocate. Reversibile dal riquadro «Entra». */
function _ocScollegaUtente_(sh, ix, riga, email) {
  sh.getRange(riga, ix.stato + 1).setValue('scollegato');
  [ix.od, ix.ob, ix.om].forEach(function (c) { if (c >= 0) sh.getRange(riga, c + 1).setValue(false); });
  if (ix.note >= 0) {
    var nota = String(sh.getRange(riga, ix.note + 1).getValue() || '');
    sh.getRange(riga, ix.note + 1).setValue((nota ? nota + ' | ' : '') + 'scollegato ' + Utilities.formatDate(new Date(), 'Europe/Rome', 'dd/MM/yyyy') + ': privacy non confermata dopo 2 solleciti');
  }
  try {
    var shS = _getOrCreateSessioniSheet_();
    if (shS.getLastRow() > 1) {
      var sv = shS.getRange(2, 2, shS.getLastRow() - 1, 1).getValues();
      for (var j = 0; j < sv.length; j++) {
        if (String(sv[j][0] || '').trim().toLowerCase() === email) shS.getRange(j + 2, 10).setValue(true);
      }
    }
  } catch (e) { Logger.log('_ocScollegaUtente_ sessioni: ' + e.message); }
  try { if (typeof _logConsenso_ === 'function') _logConsenso_(email, 'scollegato:privacy-non-confermata'); } catch (e2) {}
}

function _ocSollecitoHtml_(email, n, giorni) {
  var url = _ocPrefUrl_(email);
  var esc = _ocPrivH_;
  var testo = n === 1
    ? '<p>per continuare a usare la tua area sull\'<b>Osservatorio Culturale</b> ti chiediamo di confermare di aver letto l\'informativa privacy e di indicare che cosa desideri ricevere. Basta un clic.</p>'
    : '<p>non abbiamo ancora ricevuto la tua conferma sulla privacy. <b>Se non confermi entro ' + giorni + ' giorni il tuo account verrà scollegato</b>: non riceverai più comunicazioni. Potrai rientrare quando vuoi dal pulsante «Entra» del sito, accettando l\'informativa.</p>';
  return '<!DOCTYPE html><html><body style="margin:0;background:#faf8f5;padding:24px 12px">'
    + '<div style="max-width:600px;margin:0 auto;background:#fff;border:1px solid #e5e1d8;border-radius:10px;padding:28px;font-family:Arial,Helvetica,sans-serif;color:#2a2522;font-size:15px;line-height:1.6">'
    + '<div style="font-family:Georgia,serif;font-size:22px;margin-bottom:12px">' + (n === 1 ? 'Conferma la privacy' : 'Ultimo promemoria') + '</div>'
    + '<p>Gentile lettrice, gentile lettore,</p>' + testo
    + '<p style="text-align:center;margin:26px 0"><a href="' + esc(url) + '" style="display:inline-block;background:#935851;color:#fff;padding:14px 28px;border-radius:8px;text-decoration:none;font-weight:bold">Conferma e scegli le preferenze</a></p>'
    + '<p>Grazie,<br>Silvano Straccini<br><span style="color:#6b625c">Sinopia · Osservatorio Culturale</span></p>'
    + '</div>' + _ocPiedePrivacyHtml_(email, '#8a817a') + '</body></html>';
}

// ----------------------------------------------------------------------------
// 6. Primo avvio: alla prima ora utile dopo la pubblicazione crea le colonne
//    privacy in Utenti e manda subito il primo controllo (poi non fa più nulla).
// ----------------------------------------------------------------------------
function ocAccessiPrimoAvvio() {
  if (!_ocSoloInterno_()) return _ocVietato_('ocAccessiPrimoAvvio');
  var p = PropertiesService.getScriptProperties();
  if (p.getProperty('OC_ACCESSI_AVVIATO')) return { ok: true, gia: true };
  p.setProperty('OC_ACCESSI_AVVIATO', new Date().toISOString());
  _ocUtentiColonnePrivacy_();
  return ocControlloAccessiMattino();
}

/**
 * v4.58.2 — Una sola volta: gli utenti già attivi sono iscritti storici e hanno
 * già autorizzato la privacy (decisione del titolare, 26/11/2026). Spunta
 * PrivacyOK con data e nota «iscritto storico» a tutti gli attivi non ancora
 * spuntati e registra il consenso nel log. Poi non fa più nulla.
 */
function ocPrivacyStoriciUnaTantum() {
  if (!_ocSoloInterno_()) return _ocVietato_('ocPrivacyStoriciUnaTantum');
  var p = PropertiesService.getScriptProperties();
  if (p.getProperty('OC_PRIV_STORICI_FATTO')) return { ok: true, gia: true };
  _ocUtentiColonnePrivacy_();
  var sh = _getOrCreateUtentiSheet_();
  var ix = _ocUtentiIdx_(sh);
  var n = sh.getLastRow() - 1;
  if (n < 1) { p.setProperty('OC_PRIV_STORICI_FATTO', new Date().toISOString() + ' n=0'); return { ok: true, spuntati: 0 }; }
  var emV = sh.getRange(2, ix.email + 1, n, 1).getValues();
  var stV = sh.getRange(2, ix.stato + 1, n, 1).getValues();
  var okV = sh.getRange(2, ix.ok + 1, n, 1).getValues();
  var dtV = sh.getRange(2, ix.data + 1, n, 1).getValues();
  var ntV = ix.note >= 0 ? sh.getRange(2, ix.note + 1, n, 1).getValues() : null;
  var now = new Date(), spuntati = [];
  for (var i = 0; i < n; i++) {
    var em = String(emV[i][0] || '').trim().toLowerCase();
    if (!em) continue;
    if (String(stV[i][0] || '').trim().toLowerCase() !== 'attivo') continue;
    if (_ocVero_(okV[i][0])) continue;
    okV[i][0] = true;
    dtV[i][0] = now;
    if (ntV) {
      var nota = String(ntV[i][0] || '');
      if (nota.indexOf('iscritto storico') < 0) ntV[i][0] = (nota ? nota + ' | ' : '') + 'privacy: iscritto storico';
    }
    spuntati.push(em);
  }
  if (spuntati.length) {
    sh.getRange(2, ix.ok + 1, n, 1).setValues(okV);
    sh.getRange(2, ix.data + 1, n, 1).setValues(dtV);
    if (ntV) sh.getRange(2, ix.note + 1, n, 1).setValues(ntV);
    spuntati.forEach(function (em) {
      try { if (typeof _logConsenso_ === 'function') _logConsenso_(em, 'privacy-utenti:iscritto-storico'); } catch (e) {}
    });
  }
  p.setProperty('OC_PRIV_STORICI_FATTO', now.toISOString() + ' n=' + spuntati.length);
  Logger.log('ocPrivacyStoriciUnaTantum: spuntati ' + spuntati.length);
  return { ok: true, spuntati: spuntati.length };
}

/** Da eseguire nell'editor quando si vuole il controllo subito (stessa email del mattino). */
function controlloAccessiOra() {
  if (!_ocSoloInterno_()) return _ocVietato_('controlloAccessiOra');
  return ocControlloAccessiMattino();
}
