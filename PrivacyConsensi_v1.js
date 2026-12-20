/**
 * ============================================================================
 *  PrivacyConsensi_v1.js — Consensi granulari, regolarizzazione, diritti, conservazione
 * ----------------------------------------------------------------------------
 *  v4.55.0 (2026-11-11) — Stress test privacy (docs/STRESS_TEST_PRIVACY_2026-11-11.md)
 *  Titolare: Sinopia Srl unipersonale.
 *
 *  PRINCIPIO: nessuna registrazione esistente viene interrotta.
 *   - Chi è entrato PRIMA della data di passaggio (OC_PRIVACY_CUTOFF) continua a
 *     ricevere ciò che riceveva finché non esprime le proprie scelte dalla pagina
 *     «Le tue preferenze privacy» (link nella mail di regolarizzazione e in ogni
 *     piede delle email). Solo se Silvano imposta OC_REGOLARIZZA_SCADENZA, dopo
 *     quella data chi non ha risposto smette di ricevere digest profilati e newsletter.
 *   - Chi entra DOPO la data di passaggio riceve solo ciò a cui ha acconsentito
 *     esplicitamente (newsletter con double opt-in; contenuti profilati; proposte
 *     commerciali: tre consensi distinti, mai preselezionati).
 *
 *  Foglio PreferenzePrivacy (una riga per email, valori TRUE / FALSE / vuoto=non espresso):
 *    email | newsletter | profilazione | commerciale | fonte | versione | aggiornato_il
 *
 *  ScriptProperties (tutte facoltative):
 *    OC_PRIVACY_CUTOFF          data ISO da cui valgono le regole nuove (default 2026-11-12)
 *    OC_REGOLARIZZA_SCADENZA    data ISO oltre la quale chi non ha risposto non riceve più
 *    OC_REGOLARIZZA_INVIO       'on' per abilitare l'invio della mail di regolarizzazione
 *    OC_RETENTION_APPLICA       'on' per permettere la cancellazione effettiva (altrimenti solo anteprima)
 *    OC_OUTBOUND_FREDDO         'on' per riattivare outreach/ROC/LS3 (default: SPENTI)
 *    OC_ENDPOINT_KEY            chiave degli endpoint ?op= (sostituisce la chiave storica)
 * ============================================================================
 */

var OC_PRIV_PREF_SHEET = 'PreferenzePrivacy';
var OC_PRIV_PREF_HEADERS = ['email', 'newsletter', 'profilazione', 'commerciale', 'fonte', 'versione', 'aggiornato_il'];
var OC_PRIV_REG_LOG_SHEET = 'RegolarizzazioneLog';
var OC_PRIVACY_CUTOFF_DEFAULT = '2026-11-12';
var __ocPrefCache = null;

// ----------------------------------------------------------------------------
// 1. Configurazione
// ----------------------------------------------------------------------------

function _ocPrivProp_(k) {
  try { return PropertiesService.getScriptProperties().getProperty(k) || ''; } catch (e) { return ''; }
}

/** Data (Date) da cui valgono le regole di consenso nuove. */
function _ocPrivacyCutoff_() {
  var d = new Date(_ocPrivProp_('OC_PRIVACY_CUTOFF') || OC_PRIVACY_CUTOFF_DEFAULT);
  return isNaN(d.getTime()) ? new Date(OC_PRIVACY_CUTOFF_DEFAULT) : d;
}

/** true se Silvano ha fissato una scadenza di regolarizzazione ed è passata. */
function _ocRegolarizzaScaduta_() {
  var s = _ocPrivProp_('OC_REGOLARIZZA_SCADENZA');
  if (!s) return false;
  var d = new Date(s);
  return !isNaN(d.getTime()) && Date.now() > d.getTime();
}

/** Invii commerciali a freddo (outreach, ROC, LS3): spenti salvo OC_OUTBOUND_FREDDO=on. */
function _ocOutboundFreddoAttivo_() {
  return _ocPrivProp_('OC_OUTBOUND_FREDDO') === 'on';
}

function _ocPrivVersione_() {
  return (typeof OC_PRIVACY_VERSION !== 'undefined') ? OC_PRIVACY_VERSION : 'v1.2-2026-11';
}

// ----------------------------------------------------------------------------
// 2. Archivio preferenze
// ----------------------------------------------------------------------------

function _ocPrefSheet_() {
  var ss = (typeof getMainSS === 'function') ? getMainSS() : SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(OC_PRIV_PREF_SHEET);
  if (!sh) {
    sh = ss.insertSheet(OC_PRIV_PREF_SHEET);
    sh.getRange(1, 1, 1, OC_PRIV_PREF_HEADERS.length).setValues([OC_PRIV_PREF_HEADERS]);
    sh.setFrozenRows(1);
  }
  return sh;
}

function _ocTri_(v) {
  if (v === true || v === 'TRUE' || v === 'true' || v === 1 || v === '1') return true;
  if (v === false || v === 'FALSE' || v === 'false' || v === 0 || v === '0') return false;
  return null;
}

/** Mappa email → {newsletter, profilazione, commerciale} (null = non espresso). */
function _ocPrefMappa_() {
  if (__ocPrefCache) return __ocPrefCache;
  var map = {};
  try {
    var ss = (typeof getMainSS === 'function') ? getMainSS() : SpreadsheetApp.getActiveSpreadsheet();
    var sh = ss.getSheetByName(OC_PRIV_PREF_SHEET);
    if (sh && sh.getLastRow() > 1) {
      var v = sh.getRange(2, 1, sh.getLastRow() - 1, OC_PRIV_PREF_HEADERS.length).getValues();
      for (var i = 0; i < v.length; i++) {
        var em = String(v[i][0] || '').trim().toLowerCase();
        if (!em) continue;
        map[em] = { newsletter: _ocTri_(v[i][1]), profilazione: _ocTri_(v[i][2]), commerciale: _ocTri_(v[i][3]), riga: i + 2 };
      }
    }
  } catch (e) { Logger.log('_ocPrefMappa_ ERR: ' + e.message); }
  __ocPrefCache = map;
  return map;
}

function _ocPrefLeggi_(email) {
  var em = String(email || '').trim().toLowerCase();
  return em ? (_ocPrefMappa_()[em] || null) : null;
}

/**
 * Salva (upsert) le scelte. I campi non presenti in `scelte` (undefined) restano
 * come erano. Registra ogni modifica anche in ConsensiLog (prova art. 7.1).
 */
function _ocPrefSalva_(email, scelte, fonte) {
  var em = String(email || '').trim().toLowerCase();
  if (!em || em.indexOf('@') < 0) return { ok: false, error: 'email non valida' };
  scelte = scelte || {};
  var lock = LockService.getScriptLock();
  try { lock.waitLock(10000); } catch (e) { return { ok: false, error: 'occupato, riprova' }; }
  try {
    __ocPrefCache = null;
    var sh = _ocPrefSheet_();
    var cur = _ocPrefLeggi_(em);
    var val = function (k) {
      if (scelte[k] === true || scelte[k] === false) return scelte[k];
      return cur ? (cur[k] === null ? '' : cur[k]) : '';
    };
    var row = [em, val('newsletter'), val('profilazione'), val('commerciale'), String(fonte || ''), _ocPrivVersione_(), new Date().toISOString()];
    if (cur) sh.getRange(cur.riga, 1, 1, row.length).setValues([row]);
    else sh.appendRow(row);
    __ocPrefCache = null;
    try {
      if (typeof _logConsenso_ === 'function') {
        _logConsenso_(em, 'preferenze:' + (fonte || '') + ' n=' + row[1] + ' p=' + row[2] + ' c=' + row[3], _ocPrivVersione_());
      }
    } catch (e2) {}
    return { ok: true };
  } finally {
    try { lock.releaseLock(); } catch (e3) {}
  }
}

// ----------------------------------------------------------------------------
// 3. Regole di invio (usate da newsletter, digest, CRM)
// ----------------------------------------------------------------------------

/**
 * Elimina una riga; se Sheets rifiuta (è l'ultima riga non bloccata del foglio)
 * ne svuota il contenuto. Evita che una cancellazione GDPR si interrompa a metà.
 */
function _ocEliminaRiga_(sh, riga) {
  try { sh.deleteRow(riga); }
  catch (e) { sh.getRange(riga, 1, 1, Math.max(1, sh.getLastColumn())).clearContent(); }
}

function _ocDataValida_(d) {
  if (!d) return null;
  var x = (d instanceof Date) ? d : new Date(d);
  return isNaN(x.getTime()) ? null : x;
}

/**
 * true se l'indirizzo NON deve ricevere newsletter/digest generalista.
 * Iscritti storici senza scelta espressa: continuano (salvo scadenza fissata).
 * Iscritti nuovi: sono già filtrati dal double opt-in (Attivo/OptInDigest
 * diventano veri solo alla conferma, che registra newsletter=TRUE).
 */
function _ocNegaNewsletter_(email) {
  var p = _ocPrefLeggi_(email);
  if (p && p.newsletter !== null) return !p.newsletter;
  return _ocRegolarizzaScaduta_();
}

/**
 * true se l'indirizzo può ricevere contenuti PROFILATI (digest Matrix/tematico).
 * @param {Date|string} [dataIngresso] quando la persona è entrata (sessione,
 *        prenotazione, compilazione). Senza data è trattata come storica.
 */
function _ocAmmessoProfilato_(email, dataIngresso) {
  var p = _ocPrefLeggi_(email);
  if (p && p.profilazione !== null) return !!p.profilazione;
  var d = _ocDataValida_(dataIngresso);
  if (d && d.getTime() >= _ocPrivacyCutoff_().getTime()) return false;   // nuovo ingresso senza consenso esplicito
  return !_ocRegolarizzaScaduta_();                                       // storico: invariato fino alla scadenza
}

/** CRM: nessun punteggio commerciale a chi si è disiscritto o ha negato il consenso commerciale. */
function _ocCrmAmmesso_(id) {
  var s = String(id || '').trim().toLowerCase();
  if (s.indexOf('@') < 0) return true;           // ID pseudonimo (response_id): nessuna email da verificare
  if (typeof _ocEDisiscritto_ === 'function' && _ocEDisiscritto_(s)) return false;
  var p = _ocPrefLeggi_(s);
  // Chi ha una riga preferenze è nel regime nuovo: serve il consenso commerciale esplicito.
  if (p) return p.commerciale === true;
  // Storici senza scelta: invariati fino all'eventuale scadenza di regolarizzazione.
  return !_ocRegolarizzaScaduta_();
}

// ----------------------------------------------------------------------------
// 4. Link firmato e pagina «Le tue preferenze privacy»
// ----------------------------------------------------------------------------

function _ocPrefSig_(email) {
  var em = String(email || '').trim().toLowerCase();
  var secret = (typeof _unsubSecret_ === 'function') ? _unsubSecret_() : '';
  var raw = Utilities.computeHmacSha256Signature('pref:' + em, secret);
  return Utilities.base64EncodeWebSafe(raw).replace(/=+$/, '');
}

function _ocPrefSigOk_(email, sig) {
  if (!email || !sig) return false;
  var atteso = _ocPrefSig_(email);
  if (String(sig).length !== atteso.length) return false;
  var diff = 0;
  for (var i = 0; i < atteso.length; i++) diff |= atteso.charCodeAt(i) ^ String(sig).charCodeAt(i);
  return diff === 0;
}

/** URL della pagina preferenze (stessa base dei link di disiscrizione). */
function _ocPrefUrl_(email) {
  var em = String(email || '').trim().toLowerCase();
  if (!em) return '#';
  var base = _ocPrivProp_('OC_APP_PUBLIC_URL');
  if (!base) { try { base = ScriptApp.getService().getUrl() || ''; } catch (e) {} }
  if (!base) return '#';
  return base + (base.indexOf('?') >= 0 ? '&' : '?') + 'action=privacy&e=' + encodeURIComponent(em) + '&s=' + _ocPrefSig_(em);
}

function _ocPrivH_(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/** Pagina servita da doGet (?action=privacy&e=…&s=…). Salva via google.script.run. */
function _ocPaginaPreferenze_(params) {
  var email = String(params.e || '').trim().toLowerCase();
  var sig = String(params.s || '');
  var ok = _ocPrefSigOk_(email, sig);
  var head = '<!DOCTYPE html><html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
    + '<title>Le tue preferenze privacy · Sinopia</title><style>'
    + 'body{font-family:Georgia,"Times New Roman",serif;background:#faf8f5;color:#2a2522;margin:0;padding:32px 16px}'
    + '.box{max-width:620px;margin:0 auto;background:#fff;border:1px solid #e5e1d8;border-radius:10px;padding:28px}'
    + 'h1{font-size:24px;margin:0 0 8px}p,li,label{font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.55}'
    + '.opt{display:flex;gap:12px;align-items:flex-start;padding:14px 0;border-top:1px solid #eee}.opt input{width:20px;height:20px;margin-top:3px;flex:none}'
    + '.btn{display:inline-block;background:#935851;color:#fff;border:0;border-radius:8px;padding:12px 22px;font-size:15px;cursor:pointer;margin:8px 8px 0 0}'
    + '.btn2{background:#fff;color:#935851;border:1px solid #935851}.small{font-size:12.5px;color:#6b625c}#esito{margin-top:14px;font-weight:bold}'
    + '</style></head><body><div class="box">';
  if (!ok) {
    return head + '<h1>Link non valido</h1><p>Il link non è valido o è stato modificato. Usa il link ricevuto per email '
      + 'oppure scrivi a sinopiaconsulting@gmail.com.</p></div></body></html>';
  }
  var p = _ocPrefLeggi_(email) || {};
  var chk = function (v) { return v === true ? ' checked' : ''; };   // solo scelte GIÀ espresse dall'interessato: mai preselezione
  var scad = _ocPrivProp_('OC_REGOLARIZZA_SCADENZA');
  return head
    + '<h1>Le tue preferenze privacy</h1>'
    + '<p>Indirizzo: <b>' + _ocPrivH_(email) + '</b></p>'
    + '<p>Abbiamo aggiornato l\'<a href="' + _ocPrivH_(_ocInformativaUrl_()) + '" target="_blank" rel="noopener">informativa privacy</a> '
    + 'dell\'Osservatorio Culturale (titolare: Sinopia Srl unipersonale). Scegli liberamente che cosa vuoi ricevere: '
    + 'ogni consenso è facoltativo e puoi cambiarlo quando vuoi da questa stessa pagina.</p>'
    + '<div class="opt"><input type="checkbox" id="n"' + chk(p.newsletter) + '><label for="n"><b>Newsletter e digest settimanale</b><br>'
    + 'Notizie, bandi, podcast e approfondimenti selezionati dalla redazione.</label></div>'
    + '<div class="opt"><input type="checkbox" id="p"' + chk(p.profilazione) + '><label for="p"><b>Contenuti personalizzati</b><br>'
    + 'Usiamo le informazioni che ci hai dato (es. questionario Matrix, temi di interesse, ruolo) per selezionare i contenuti più utili per te.</label></div>'
    + '<div class="opt"><input type="checkbox" id="c"' + chk(p.commerciale) + '><label for="c"><b>Proposte di servizi Sinopia</b><br>'
    + 'Inviti a webinar, colloqui gratuiti e proposte di consulenza professionale. Possiamo valutare le tue interazioni per proporti servizi pertinenti.</label></div>'
    + '<button class="btn" onclick="salva(false)">Salva le mie scelte</button>'
    + '<button class="btn btn2" onclick="salva(true)">Non voglio ricevere nulla</button>'
    + '<div id="esito"></div>'
    + '<p class="small">' + (scad ? 'Se non esprimi una scelta entro il ' + _ocPrivH_(scad) + ', dopo quella data riceverai comunicazioni solo se le avrai confermate. ' : 'Finché non esprimi una scelta continui a ricevere le comunicazioni attuali. ')
    + 'Per accedere ai tuoi dati, scaricarli o cancellarli puoi usare l\'area personale dell\'Osservatorio o scrivere a sinopiaconsulting@gmail.com.</p>'
    + '<script>'
    + 'var E=' + JSON.stringify(email) + ',S=' + JSON.stringify(sig) + ';'
    + 'function salva(nulla){var b=document.querySelectorAll("button");for(var i=0;i<b.length;i++)b[i].disabled=true;'
    + 'var s=nulla?{newsletter:false,profilazione:false,commerciale:false}:{newsletter:document.getElementById("n").checked,profilazione:document.getElementById("p").checked,commerciale:document.getElementById("c").checked};'
    + 'if(nulla){document.getElementById("n").checked=false;document.getElementById("p").checked=false;document.getElementById("c").checked=false;}'
    + 'google.script.run.withSuccessHandler(function(r){document.getElementById("esito").textContent=(r&&r.ok)?"Scelte salvate. Grazie.":"Errore: "+((r&&r.error)||"riprova");for(var i=0;i<b.length;i++)b[i].disabled=false;})'
    + '.withFailureHandler(function(){document.getElementById("esito").textContent="Errore di rete, riprova.";for(var i=0;i<b.length;i++)b[i].disabled=false;})'
    + '.privacySalvaPreferenze(E,S,s);}'
    + '</script></div></body></html>';
}

function _ocInformativaUrl_() {
  var base = _ocPrivProp_('OC_APP_PUBLIC_URL');
  if (!base) { try { base = ScriptApp.getService().getUrl() || ''; } catch (e) {} }
  return base ? base + (base.indexOf('?') >= 0 ? '&' : '?') + 'apri=privacy' : '#';
}

/**
 * PUBBLICA (google.script.run dalla pagina preferenze). Protetta dalla firma
 * HMAC del link: solo chi ha ricevuto l'email può cambiare le scelte.
 */
function privacySalvaPreferenze(email, sig, scelte) {
  var em = String(email || '').trim().toLowerCase();
  if (!_ocPrefSigOk_(em, sig)) return { ok: false, error: 'link non valido' };
  if (_rateLimited_('pref_' + em.substring(0, 120), 20, 3600)) return { ok: false, error: 'troppe richieste' };
  scelte = scelte || {};
  var s = { newsletter: scelte.newsletter === true, profilazione: scelte.profilazione === true, commerciale: scelte.commerciale === true };
  var r = _ocPrefSalva_(em, s, 'pagina_preferenze');
  if (!r.ok) return r;
  _ocAllineaOptIn_(em, s);
  try { if (typeof _ocUtentiSegnaPrivacy_ === 'function') _ocUtentiSegnaPrivacy_(em, 'pagina_preferenze'); } catch (e) {}   // v4.58.0
  return { ok: true };
}

/** Allinea i flag storici (Utenti, MailingList, CRM) alle scelte espresse. */
function _ocAllineaOptIn_(email, s) {
  var em = String(email || '').trim().toLowerCase();
  var ss = (typeof getMainSS === 'function') ? getMainSS() : SpreadsheetApp.getActiveSpreadsheet();
  try { if (typeof _setOptInDigestUtente_ === 'function') _setOptInDigestUtente_(em, !!s.newsletter); } catch (e) {}
  // Utenti.OptInMatrix = contenuti profilati
  try {
    var shU = ss.getSheetByName('Utenti');
    if (shU && shU.getLastRow() > 1) {
      var v = shU.getDataRange().getValues(), h = v[0].map(function (x) { return String(x || '').trim(); });
      var iE = h.indexOf('Email'), iM = h.indexOf('OptInMatrix'), iB = h.indexOf('OptInBandi');
      for (var r = 1; r < v.length; r++) {
        if (String(v[r][iE] || '').trim().toLowerCase() !== em) continue;
        if (iM >= 0) shU.getRange(r + 1, iM + 1).setValue(!!s.profilazione);
        if (iB >= 0) shU.getRange(r + 1, iB + 1).setValue(!!s.newsletter);
      }
    }
  } catch (e2) { Logger.log('_ocAllineaOptIn_ Utenti: ' + e2.message); }
  // MailingList: newsletter sì → confermato e attivo; no → non attivo
  try {
    var shM = ss.getSheetByName((typeof SH !== 'undefined' && SH.MAILING) || 'MailingList');
    if (shM && shM.getLastRow() > 1) {
      var m = shM.getDataRange().getValues(), hm = m[0].map(function (x) { return String(x || '').trim(); });
      var jE = hm.indexOf('Email'), jA = hm.indexOf('Attivo'), jS = hm.indexOf('Stato');
      for (var k = 1; k < m.length; k++) {
        if (String(m[k][jE] || '').trim().toLowerCase() !== em) continue;
        if (jA >= 0) shM.getRange(k + 1, jA + 1).setValue(!!s.newsletter);
        if (jS >= 0 && s.newsletter) shM.getRange(k + 1, jS + 1).setValue('confermato');
      }
    }
  } catch (e3) { Logger.log('_ocAllineaOptIn_ Mailing: ' + e3.message); }
  // CRM: niente consenso commerciale → stato unsubscribed (lo scoring si ferma)
  if (!s.commerciale) {
    try {
      var shC = ss.getSheetByName('CRM_Leads');
      if (shC && shC.getLastRow() > 1) {
        var c = shC.getDataRange().getValues();
        for (var j = 1; j < c.length; j++) {
          if (String(c[j][1]).toLowerCase().trim() === em || String(c[j][0]).toLowerCase().trim() === em) {
            shC.getRange(j + 1, 11).setValue('unsubscribed');
          }
        }
      }
    } catch (e4) {}
  }
}

/** Riga di piede privacy da aggiungere alle email (titolare + preferenze). */
function _ocPiedePrivacyHtml_(email, colore) {
  var col = colore || '#888';
  var url = email ? _ocPrefUrl_(email) : '#';
  return '<div style="font-size:10.5px;color:' + col + ';line-height:1.5;margin-top:8px;text-align:center">'
    + 'Titolare del trattamento: Sinopia Srl unipersonale · Deruta (PG) · P.IVA 03766660546 · '
    + '<a href="' + _ocPrivH_(_ocInformativaUrl_()) + '" style="color:' + col + ';text-decoration:underline">Informativa privacy</a>'
    + (email ? ' · <a href="' + _ocPrivH_(url) + '" style="color:' + col + ';text-decoration:underline">Gestisci le tue preferenze</a>' : '')
    + '</div>';
}

// ----------------------------------------------------------------------------
// 5. Mail di regolarizzazione (iscritti storici)
// ----------------------------------------------------------------------------

/** Elenco destinatari: tutte le persone già presenti, senza scelta espressa e non disiscritte. */
function _ocRegolarizzaDestinatari_() {
  var ss = (typeof getMainSS === 'function') ? getMainSS() : SpreadsheetApp.getActiveSpreadsheet();
  var set = {};
  function aggiungi(nome, colEmail, filtro) {
    var sh = ss.getSheetByName(nome);
    if (!sh || sh.getLastRow() < 2) return;
    var v = sh.getDataRange().getValues(), h = v[0].map(function (x) { return String(x || '').trim(); });
    var iE = h.indexOf(colEmail);
    if (iE < 0) return;
    for (var r = 1; r < v.length; r++) {
      var em = String(v[r][iE] || '').trim().toLowerCase();
      if (!em || em.indexOf('@') < 0) continue;
      if (filtro && !filtro(v[r], h)) continue;
      set[em] = true;
    }
  }
  aggiungi('Utenti', 'Email', function (row, h) { return String(row[h.indexOf('Stato')] || '') === 'attivo'; });
  aggiungi((typeof SH !== 'undefined' && SH.MAILING) || 'MailingList', 'Email', function (row, h) { var a = row[h.indexOf('Attivo')]; return a === true || String(a).toLowerCase() === 'true'; });
  aggiungi('Sessioni_v1', 'email', function (row, h) { return String(row[h.indexOf('revoked')]).toLowerCase() !== 'true'; });
  aggiungi('RichiestePrenotazione', 'email', function (row, h) { var s = String(row[h.indexOf('stato_followup')] || '').toLowerCase(); return s !== 'archiviato' && s !== 'rifiutato'; });
  aggiungi('ContactsMatrix', 'email', null);

  var inviati = {};
  var shL = ss.getSheetByName(OC_PRIV_REG_LOG_SHEET);
  if (shL && shL.getLastRow() > 1) {
    shL.getRange(2, 2, shL.getLastRow() - 1, 1).getValues().forEach(function (x) { inviati[String(x[0] || '').toLowerCase()] = true; });
  }
  var pref = _ocPrefMappa_();
  return Object.keys(set).filter(function (em) {
    if (typeof _ocEDisiscritto_ === 'function' && _ocEDisiscritto_(em)) return false;   // ha già detto no: non lo ricontattiamo
    if (pref[em]) return false;                                                         // ha già scelto
    return !inviati[em];
  }).sort();
}

function _ocRegolarizzaHtml_(email) {
  var url = _ocPrefUrl_(email);
  var scad = _ocPrivProp_('OC_REGOLARIZZA_SCADENZA');
  return '<!DOCTYPE html><html><body style="margin:0;background:#faf8f5;padding:24px 12px">'
    + '<div style="max-width:600px;margin:0 auto;background:#fff;border:1px solid #e5e1d8;border-radius:10px;padding:28px;font-family:Arial,Helvetica,sans-serif;color:#2a2522;font-size:15px;line-height:1.6">'
    + '<div style="font-family:Georgia,serif;font-size:22px;margin-bottom:12px">Le tue preferenze sull\'Osservatorio Culturale</div>'
    + '<p>Gentile lettrice, gentile lettore,</p>'
    + '<p>ricevi questo messaggio perché sei registrato all\'<b>Osservatorio Culturale</b> di Sinopia, perché hai compilato il questionario Matrix '
    + 'o perché ci hai chiesto un colloquio o un\'informazione.</p>'
    + '<p>Abbiamo aggiornato la nostra <b>informativa privacy</b> per renderla più chiara e completa, e da oggi ti chiediamo di scegliere '
    + '<b>separatamente</b> che cosa desideri ricevere:</p>'
    + '<ul style="padding-left:20px"><li>la newsletter e il digest settimanale;</li>'
    + '<li>i contenuti personalizzati in base al tuo profilo o al questionario Matrix;</li>'
    + '<li>le proposte di servizi e iniziative di Sinopia.</li></ul>'
    + '<p><b>La tua registrazione resta valida</b> e non devi registrarti di nuovo: basta un clic per indicare le tue scelte.</p>'
    + '<p style="text-align:center;margin:26px 0"><a href="' + _ocPrivH_(url) + '" style="display:inline-block;background:#935851;color:#fff;padding:14px 28px;border-radius:8px;text-decoration:none;font-weight:bold">Scegli le tue preferenze</a></p>'
    + '<p>' + (scad
      ? 'Fino al <b>' + _ocPrivH_(scad) + '</b> continuerai a ricevere le comunicazioni attuali; dopo quella data invieremo solo ciò che avrai confermato.'
      : 'Finché non indichi le tue scelte continuerai a ricevere le comunicazioni attuali.')
    + ' Puoi cambiare idea in qualsiasi momento dal link presente in fondo a ogni nostra email.</p>'
    + '<p>Grazie per la fiducia,<br>Silvano Straccini<br><span style="color:#6b625c">Sinopia · Osservatorio Culturale</span></p>'
    + '</div>' + _ocPiedePrivacyHtml_(email, '#8a817a')
    + '<div style="max-width:600px;margin:6px auto 0;font-size:10.5px;color:#8a817a;text-align:center;font-family:Arial,sans-serif">'
    + 'Questa è una comunicazione di servizio sul trattamento dei tuoi dati, inviata una sola volta.</div>'
    + '</body></html>';
}

/** Anteprima (admin): conteggio destinatari, campione mascherato, HTML d'esempio. */
function privacyRegolarizzaAnteprima(token) {
  if (!_ocSoloInterno_(token)) return _ocVietato_('privacyRegolarizzaAnteprima');
  var dest = _ocRegolarizzaDestinatari_();
  return {
    ok: true,
    destinatari: dest.length,
    campione: dest.slice(0, 10).map(function (e) { return _ocMaschera_(e); }),
    invioAbilitato: _ocPrivProp_('OC_REGOLARIZZA_INVIO') === 'on',
    scadenza: _ocPrivProp_('OC_REGOLARIZZA_SCADENZA') || '(non fissata: nessuno smette di ricevere)',
    quotaResidua: (function () { try { return MailApp.getRemainingDailyQuota(); } catch (e) { return null; } })(),
    html: _ocRegolarizzaHtml_('esempio@dominio.it')
  };
}

/**
 * Invio a lotti della mail di regolarizzazione. Richiede: admin/proprietario,
 * OC_REGOLARIZZA_INVIO=on e opts.conferma === true. Non invia mai due volte
 * allo stesso indirizzo (RegolarizzazioneLog). Lascia 15 email di margine sulla quota.
 */
function privacyRegolarizzaInvia(opts) {
  opts = opts || {};
  if (!_ocSoloInterno_(opts.token)) return _ocVietato_('privacyRegolarizzaInvia');
  if (_ocPrivProp_('OC_REGOLARIZZA_INVIO') !== 'on') return { ok: false, error: 'Invio non abilitato: impostare la ScriptProperty OC_REGOLARIZZA_INVIO=on' };
  if (opts.conferma !== true) return { ok: false, error: 'Serve conferma esplicita (conferma:true)' };
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return { ok: false, error: 'Altro invio in corso' };
  try {
    var ss = (typeof getMainSS === 'function') ? getMainSS() : SpreadsheetApp.getActiveSpreadsheet();
    var shL = ss.getSheetByName(OC_PRIV_REG_LOG_SHEET);
    if (!shL) { shL = ss.insertSheet(OC_PRIV_REG_LOG_SHEET); shL.appendRow(['timestamp', 'email', 'esito']); shL.setFrozenRows(1); }
    var dest = _ocRegolarizzaDestinatari_();
    var quota = 0;
    try { quota = MailApp.getRemainingDailyQuota(); } catch (e) {}
    var cap = Math.max(0, Math.min(Number(opts.cap) || 40, quota - 15));
    var inviati = 0, errori = 0;
    for (var i = 0; i < dest.length && inviati < cap; i++) {
      try {
        MailApp.sendEmail({
          to: dest[i],
          subject: 'Le tue preferenze sull\'Osservatorio Culturale · Sinopia',
          htmlBody: _ocRegolarizzaHtml_(dest[i]),
          name: 'Sinopia · Osservatorio Culturale',
          replyTo: 'sinopiaconsulting@gmail.com'
        });
        shL.appendRow([new Date().toISOString(), dest[i], 'inviata']);
        inviati++;
      } catch (e2) {
        errori++;
        Logger.log('regolarizza ' + _ocMaschera_(dest[i]) + ': ' + e2.message);
      }
    }
    return { ok: true, inviati: inviati, errori: errori, restanti: Math.max(0, dest.length - inviati - errori), quotaUsabile: cap };
  } finally {
    try { lock.releaseLock(); } catch (e3) {}
  }
}

// ----------------------------------------------------------------------------
// 6. Diritti: accesso/portabilità (art. 15/20) e cancellazione dall'area personale
// ----------------------------------------------------------------------------

var OC_PRIV_FOGLI_PERSONALI = [
  'Utenti', 'Sessioni_v1', 'MailingList', 'ContactsMatrix', 'CRM_Leads', 'RichiestePrenotazione',
  'SondaggiMirati', 'ProfiloAgenti', 'ProfiliPro', 'Segnalazioni', 'LaMiaRaccolta', 'ReazioniNews',
  'PreferenzePrivacy', 'ConsensiLog', 'UnsubscribeLog', 'DigestSentLog', 'AgentDeliveryLog',
  'DigestQueue', 'OutreachSequence', 'LS3_Outreach', 'ROC_Outreach', 'RegolarizzazioneLog', 'AccessiLog'
];

/** Esporta in JSON tutte le righe che contengono l'email della sessione corrente. */
function privacyEsportaMieiDati(token) {
  var em = (typeof _ocEmailDaSessione_ === 'function') ? _ocEmailDaSessione_(token) : '';
  if (!em) return { ok: false, error: 'Accesso richiesto' };
  if (_rateLimited_('export_' + em.substring(0, 120), 5, 3600)) return { ok: false, error: 'Troppe richieste, riprova tra un\'ora' };
  var ss = (typeof getMainSS === 'function') ? getMainSS() : SpreadsheetApp.getActiveSpreadsheet();
  var out = { titolare: 'Sinopia Srl unipersonale', generato_il: new Date().toISOString(), email: em, dati: {} };
  OC_PRIV_FOGLI_PERSONALI.forEach(function (nome) {
    var sh = ss.getSheetByName(nome === 'MailingList' && typeof SH !== 'undefined' && SH.MAILING ? SH.MAILING : nome);
    if (!sh || sh.getLastRow() < 2) return;
    var v = sh.getDataRange().getValues(), h = v[0].map(function (x) { return String(x || ''); });
    var righe = [];
    for (var r = 1; r < v.length; r++) {
      var hit = false;
      for (var c = 0; c < v[r].length; c++) { if (String(v[r][c]).toLowerCase().trim() === em) { hit = true; break; } }
      if (!hit) continue;
      var o = {};
      h.forEach(function (k, j) {
        if (/^(token|HtmlBlob)$/i.test(k)) return;      // segreti tecnici e copie HTML: non esportati
        var val = v[r][j];
        o[k || ('col' + (j + 1))] = (val instanceof Date) ? val.toISOString() : val;
      });
      righe.push(o);
    }
    if (righe.length) out.dati[nome] = righe;
  });
  return { ok: true, json: JSON.stringify(out, null, 2) };
}

/** Cancellazione dall'area personale: l'email è presa SOLO dalla sessione. */
function privacyCancellaMieiDati(token, conferma) {
  if (conferma !== 'CANCELLA') return { ok: false, error: 'Conferma mancante' };
  var em = (typeof _ocEmailDaSessione_ === 'function') ? _ocEmailDaSessione_(token) : '';
  if (!em) return { ok: false, error: 'Accesso richiesto' };
  return forgetMyData(em, token);
}

// ----------------------------------------------------------------------------
// 7. Conservazione (art. 5.1.e) — anteprima di default, cancella solo se abilitata
// ----------------------------------------------------------------------------

var OC_PRIV_RETENTION_REGOLE = [
  { foglio: 'RichiestePrenotazione', colData: 'timestamp', mesi: 12, nota: 'percorsi gratuiti: 12 mesi (informativa §14)', escludi: function (row, h) { var s = String(row[h.indexOf('stato_followup')] || '').toLowerCase(); return s === 'cliente' || s === 'contrattualizzato'; } },
  { foglio: 'SondaggiMirati', colData: 'timestamp', mesi: 12, nota: 'percorsi gratuiti: 12 mesi' },
  { foglio: 'Sessioni_v1', colData: 'last_seen', mesi: 6, nota: 'sessioni revocate/inattive', solo: function (row, h) { return String(row[h.indexOf('revoked')]).toLowerCase() === 'true'; } },
  { foglio: 'DigestSentLog', colData: 'DataInvio', mesi: 12, nota: 'log invii' },
  { foglio: 'AgentDeliveryLog', colData: 'timestamp', mesi: 12, nota: 'log invii agenti' },
  { foglio: 'UtmLog', colData: 'timestamp', mesi: 12, nota: 'log click' }
];

function privacyRetention(opts) {
  opts = opts || {};
  if (!_ocSoloInterno_(opts.token)) return _ocVietato_('privacyRetention');
  var applica = opts.applica === true && _ocPrivProp_('OC_RETENTION_APPLICA') === 'on';
  var ss = (typeof getMainSS === 'function') ? getMainSS() : SpreadsheetApp.getActiveSpreadsheet();
  var rep = { ok: true, modalita: applica ? 'CANCELLAZIONE' : 'anteprima (nessuna modifica)', fogli: [] };
  OC_PRIV_RETENTION_REGOLE.forEach(function (rg) {
    var sh = ss.getSheetByName(rg.foglio);
    var info = { foglio: rg.foglio, regola: rg.mesi + ' mesi — ' + rg.nota, scaduti: 0, cancellati: 0 };
    if (!sh || sh.getLastRow() < 2) { info.nota = 'foglio assente o vuoto'; rep.fogli.push(info); return; }
    var v = sh.getDataRange().getValues(), h = v[0].map(function (x) { return String(x || '').trim(); });
    var iD = h.indexOf(rg.colData);
    if (iD < 0) { info.nota = 'colonna data "' + rg.colData + '" assente: saltato'; rep.fogli.push(info); return; }
    var limite = new Date(); limite.setMonth(limite.getMonth() - rg.mesi);
    var righe = [];
    for (var r = 1; r < v.length; r++) {
      var d = _ocDataValida_(v[r][iD]);
      if (!d || d.getTime() >= limite.getTime()) continue;
      if (rg.solo && !rg.solo(v[r], h)) continue;
      if (rg.escludi && rg.escludi(v[r], h)) continue;
      righe.push(r + 1);
    }
    info.scaduti = righe.length;
    if (applica) {
      for (var k = righe.length - 1; k >= 0; k--) { _ocEliminaRiga_(sh, righe[k]); info.cancellati++; }
    }
    rep.fogli.push(info);
  });
  return rep;
}

// ----------------------------------------------------------------------------
// 8. Diagnostica (solo booleani e conteggi, nessun dato personale)
// ----------------------------------------------------------------------------

function privacyStato(token) {
  if (!_ocSoloInterno_(token)) return _ocVietato_('privacyStato');
  var pref = _ocPrefMappa_();
  var n = Object.keys(pref);
  return {
    ok: true,
    versioneInformativa: _ocPrivVersione_(),
    cutoff: _ocPrivacyCutoff_().toISOString().substring(0, 10),
    scadenzaRegolarizzazione: _ocPrivProp_('OC_REGOLARIZZA_SCADENZA') || null,
    invioRegolarizzazioneAbilitato: _ocPrivProp_('OC_REGOLARIZZA_INVIO') === 'on',
    retentionApplicabile: _ocPrivProp_('OC_RETENTION_APPLICA') === 'on',
    outboundFreddoAttivo: _ocOutboundFreddoAttivo_(),
    chiaveEndpointDedicata: !!_ocPrivProp_('OC_ENDPOINT_KEY'),
    segretoFirmeImpostato: !!_ocPrivProp_('OC_UNSUB_SECRET'),
    preferenzeEspresse: n.length,
    newsletterSi: n.filter(function (k) { return pref[k].newsletter === true; }).length,
    profilazioneSi: n.filter(function (k) { return pref[k].profilazione === true; }).length,
    commercialeSi: n.filter(function (k) { return pref[k].commerciale === true; }).length,
    regolarizzazioneDaInviare: _ocRegolarizzaDestinatari_().length
  };
}
