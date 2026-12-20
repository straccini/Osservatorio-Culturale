/**
 * ============================================================================
 *  Segnalazioni_v1.js — Segnalazioni Community (v4.19.0)
 * ============================================================================
 *  2026-05-30 — Modulo autocontenuto.
 * ============================================================================
 */

var SEG_SHEET = 'Segnalazioni';
var _SEG_TIPI = ['Mostra','Evento','Bando/Opportunita','Progetto','Pubblicazione','Buona pratica','Altro'];
var _SEG_RATE_LIMIT = { perGiorno: 5, minIntervalloMin: 2 };

// ============================================================================
// BOOTSTRAP
// ============================================================================

function ensureSheetSegnalazioni_() {
  var ss = getMainSS();
  var sh = ss.getSheetByName(SEG_SHEET);
  if (sh) { _segEnsureColonnaOgImage_(sh); return { ok:true, action:'exists', rows:sh.getLastRow()-1 }; }
  var h = ['segnalazioneId','email_autore','nome_autore','titolo','descrizione',
    'url','tipo','dimensioni','area_geografica','stato','note_redazione',
    'editor_assegnato','dataInvio','dataDecisione','dataPubblicazione','og_image'];
  sh = ss.insertSheet(SEG_SHEET);
  sh.getRange(1,1,1,h.length).setValues([h]);
  sh.getRange(1,1,1,h.length).setFontWeight('bold').setBackground('#E8F5E9');
  sh.setFrozenRows(1);
  return { ok:true, action:'created', columns:h.length };
}

// v4.27.21 — aggiunge la colonna og_image ai fogli esistenti (retro-compat).
function _segEnsureColonnaOgImage_(sh) {
  try {
    var h = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
    if (h.indexOf('og_image') >= 0) return;
    sh.getRange(1, sh.getLastColumn() + 1).setValue('og_image').setFontWeight('bold').setBackground('#E8F5E9');
  } catch (e) { Logger.log('[seg og_image col] ' + e.message); }
}

/**
 * v4.27.21 — Estrae l'immagine Open Graph (og:image) da una pagina web.
 * Fallback: twitter:image, poi primo <img> significativo. Ritorna URL http(s)
 * dell'immagine o '' se assente/irraggiungibile. Robusto: timeout, muteHttp.
 */
function _segEstraiOgImage_(pageUrl) {
  pageUrl = String(pageUrl || '').trim();
  if (!/^https?:\/\//i.test(pageUrl)) return '';
  try {
    var resp = UrlFetchApp.fetch(pageUrl, {
      muteHttpExceptions: true, followRedirects: true, deadline: 12,
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; SinopiaOG/1.0)' }
    });
    if (resp.getResponseCode() !== 200) return '';
    var html = resp.getContentText('UTF-8') || '';
    // og:image / twitter:image (property o name, ordine attributi variabile)
    var m = html.match(/<meta[^>]+(?:property|name)=["']og:image(?::secure_url|:url)?["'][^>]*content=["']([^"']+)["']/i)
         || html.match(/<meta[^>]+content=["']([^"']+)["'][^>]*(?:property|name)=["']og:image["']/i)
         || html.match(/<meta[^>]+(?:property|name)=["']twitter:image(?::src)?["'][^>]*content=["']([^"']+)["']/i);
    var img = m ? m[1].trim() : '';
    if (!img) return '';
    // normalizza relativi / protocol-relative
    if (img.indexOf('//') === 0) img = 'https:' + img;
    else if (img.charAt(0) === '/') {
      var mo = pageUrl.match(/^(https?:\/\/[^\/]+)/i);
      if (mo) img = mo[1] + img;
    }
    if (!/^https?:\/\//i.test(img)) return '';
    return img.substring(0, 500);
  } catch (e) { Logger.log('[seg og:image] ' + e.message); return ''; }
}

// ============================================================================
// FUNZIONI PUBBLICHE — LETTORE (livello >= 1)
// ============================================================================

function inviaSegnalazione(payload) {
  payload = payload || {};
  var user = _segGetUser_(1, payload.token);
  if (!user) return { ok:false, error:'Accedi per inviare una segnalazione.' };
  payload = payload || {};
  if (!payload.titolo || String(payload.titolo).trim().length < 5)
    return { ok:false, error:'Il titolo deve avere almeno 5 caratteri.' };
  if (!payload.descrizione || String(payload.descrizione).trim().length < 20)
    return { ok:false, error:'La descrizione deve avere almeno 20 caratteri.' };
  if (payload.tipo && _SEG_TIPI.indexOf(payload.tipo) === -1)
    return { ok:false, error:'Tipo non valido.' };
  // v4.46.0 — la redazione (admin/editor, livello >= 2) non ha limite di invio
  var redazione = (user.livello || 0) >= 2;
  if (!redazione) {
    var rateCheck = _segCheckRateLimit_(user.email);
    if (!rateCheck.ok) return rateCheck;
  }
  var dimensioni = '';
  if (payload.dimensioni) {
    if (Array.isArray(payload.dimensioni)) {
      dimensioni = payload.dimensioni.filter(function(d){return /^D(10|[1-9])$/.test(d);}).join(',');
    } else { dimensioni = String(payload.dimensioni); }
  } else {
    var testo = String(payload.titolo||'')+' '+String(payload.descrizione||'');
    if (typeof _tagMatrixDim_ === 'function') { try { dimensioni = _tagMatrixDim_(testo)||''; } catch(e){} }
  }
  var ss = getMainSS();
  var sh = ss.getSheetByName(SEG_SHEET);
  if (!sh) { ensureSheetSegnalazioni_(); sh = ss.getSheetByName(SEG_SHEET); }
  _segEnsureColonnaOgImage_(sh);
  // v4.27.22 — immagine caricata dall'utente (facoltativa): va in og_image e ha
  // priorità sull'estrazione automatica al publish. Non blocca l'invio se fallisce.
  var ogImg = '';
  if (payload.fotoDataUrl) {
    try { ogImg = _segUploadFoto_(payload.fotoDataUrl); } catch (eF) { Logger.log('[seg upload foto] ' + eF.message); }
  }
  var id = 'SEG-' + Utilities.getUuid().substring(0,8);
  var now = new Date().toISOString();
  // og_image è l'ultima colonna: costruisco la riga in base agli header per robustezza
  var nCol = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].length;
  var riga = [id, user.email, _sanitizeForCell_(user.nome||''), _sanitizeForCell_(String(payload.titolo).trim()),
    _sanitizeForCell_(String(payload.descrizione).trim()), _sanitizeForCell_(String(payload.url||'').trim()),
    _sanitizeForCell_(payload.tipo||'Altro'), dimensioni, _sanitizeForCell_(String(payload.area_geografica||'').trim()),
    'pending', '', '', now, '', '', ogImg];
  while (riga.length < nCol) riga.push('');
  sh.appendRow(riga.slice(0, nCol));

  // v4.46.0 — inserimento diretto dalla redazione: approvata e pubblicata subito
  if (redazione && payload.pubblicaSubito) {
    _segTransition_(id, 'approved', user.email, 'inserita dalla redazione');
    var pub = pubblicaSegnalazione(id, payload.token);
    return { ok: !!(pub && pub.ok), segnalazioneId: id, pubblicata: !!(pub && pub.ok), error: pub && pub.error, immagine: !!ogImg };
  }
  // v4.46.0 — segnalazione di un utente (non redazione): avvisa admin ed editor
  if (!redazione) {
    try { _segNotificaRedazione_({ id: id, titolo: payload.titolo, tipo: payload.tipo || 'Altro', autore: user.nome || user.email, url: payload.url }); }
    catch (eN) { Logger.log('[seg notifica] ' + eN.message); }
  }
  return { ok:true, segnalazioneId:id, dimensioni:dimensioni, immagine: !!ogImg };
}

/**
 * v4.46.0 — Avviso alla redazione per una nuova segnalazione da approvare:
 * email ad admin ed editor (OC_ADMIN_EMAILS, OC_EDITOR_EMAILS e ruoli admin/editor
 * attivi nel foglio Utenti) + messaggio Telegram. Non blocca mai l'invio.
 */
function _segNotificaRedazione_(sg) {
  var dest = {};
  try { Object.keys(_getAdminSet_()).forEach(function (e) { dest[e] = true; }); } catch (_) {}
  try { Object.keys(_getEditorSet_()).forEach(function (e) { dest[e] = true; }); } catch (_) {}
  try {
    var shU = getMainSS().getSheetByName('Utenti');
    if (shU && shU.getLastRow() > 1) {
      var v = shU.getDataRange().getValues(), h = v[0].map(function (x) { return String(x || '').trim().toLowerCase(); });
      var iE = h.indexOf('email'), iR = h.indexOf('ruolo'), iS = h.indexOf('stato');
      for (var r = 1; r < v.length; r++) {
        var ruolo = String(v[r][iR] || '').toLowerCase(), stato = iS >= 0 ? String(v[r][iS] || '').toLowerCase() : 'attivo';
        if ((ruolo === 'admin' || ruolo === 'editor') && stato === 'attivo' && v[r][iE]) dest[String(v[r][iE]).trim().toLowerCase()] = true;
      }
    }
  } catch (_) {}
  var appUrl = '';
  try { appUrl = (typeof ADMTK_PROD_URL === 'string' && ADMTK_PROD_URL) ? ADMTK_PROD_URL : (ScriptApp.getService().getUrl() || ''); } catch (_) {}
  var link = appUrl ? appUrl + '?goto=segnalazioni' : '';
  var esc = function (s) { return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); };
  var inviati = 0;
  Object.keys(dest).forEach(function (email) {
    try {
      MailApp.sendEmail({
        to: email,
        subject: 'Nuova segnalazione da approvare: ' + String(sg.titolo || '').substring(0, 80),
        htmlBody: '<p style="font-family:Arial,sans-serif;font-size:14px;color:#141210">È arrivata una nuova segnalazione dalla community dell’Osservatorio.</p>' +
          '<p style="font-family:Georgia,serif;font-size:17px;font-weight:bold;color:#141210;margin:12px 0 4px">' + esc(sg.titolo) + '</p>' +
          '<p style="font-family:Arial,sans-serif;font-size:13px;color:#66666C;margin:0">' + esc(sg.tipo) + ' · inviata da ' + esc(sg.autore) + '</p>' +
          (link ? '<p style="margin:18px 0"><a href="' + esc(link) + '" style="display:inline-block;background:#B8351A;color:#ffffff;text-decoration:none;padding:10px 20px;font-family:Arial,sans-serif;font-size:13px;font-weight:bold">Apri la moderazione</a></p>' : '') +
          '<p style="font-family:Arial,sans-serif;font-size:12px;color:#66666C">Ricevi questo avviso perché sei admin o editor dell’Osservatorio Culturale Sinopia.</p>',
        name: 'Osservatorio Culturale'
      });
      inviati++;
    } catch (e) { Logger.log('[seg notifica email] ' + email + ': ' + e.message); }
  });
  if (typeof _tgSend_ === 'function') {
    try { _tgSend_('📮 Nuova segnalazione da approvare\n' + String(sg.titolo || '') + '\n' + String(sg.tipo || '') + ' · da ' + _ocMaschera_(String(sg.autore || '')) + (link ? '\n' + link : '')); } catch (_) {}
  }
  return { inviati: inviati };
}

/**
 * v4.46.1 — Eliminazione singola o multipla (admin + editor), stessa logica
 * delle Norme: non cancella la riga, imposta stato = 'eliminata' (sparisce da
 * pagina, home, coda e News) ed è recuperabile rimettendo lo stato nel foglio.
 * Le news collegate (COMM-xxxx) vengono nascoste.
 * @param {string[]} ids segnalazioneId (max 500)
 */
function eliminaSegnalazioni(ids, token) {
  var user = _segGetUser_(2, token);
  if (!user) return { ok:false, error:'forbidden' };
  ids = (ids || []).map(function (s) { return String(s || '').trim(); }).filter(String).slice(0, 500);
  if (!ids.length) return { ok:false, error:'nessuna segnalazione selezionata' };
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
    var sh = getMainSS().getSheetByName(SEG_SHEET);
    if (!sh || sh.getLastRow() < 2) return { ok:false, error:'foglio Segnalazioni vuoto' };
    var data = sh.getDataRange().getValues(), h = data[0];
    var iId = h.indexOf('segnalazioneId'), iSt = h.indexOf('stato'), iNo = h.indexOf('note_redazione'),
        iEd = h.indexOf('editor_assegnato'), iDd = h.indexOf('dataDecisione');
    var vuole = {}; ids.forEach(function (id) { vuole[id] = true; });
    var now = new Date().toISOString(), eliminate = 0, colonne = [iSt, iNo, iEd, iDd];
    var blocco = data.slice(1).map(function (r) { return colonne.map(function (c) { return r[c]; }); });
    for (var r = 1; r < data.length; r++) {
      var id = String(data[r][iId]).trim();
      if (!vuole[id] || String(data[r][iSt]) === 'eliminata') continue;
      blocco[r - 1] = ['eliminata', 'eliminata da ' + user.email, user.email, now];
      _segArchiviaItem_(id);
      eliminate++;
    }
    // una scrittura per colonna (le 4 colonne non sono contigue)
    if (eliminate) colonne.forEach(function (c, k) {
      sh.getRange(2, c + 1, blocco.length, 1).setValues(blocco.map(function (x) { return [x[k]]; }));
    });
    Logger.log('[eliminaSegnalazioni] ' + eliminate + '/' + ids.length + ' da ' + user.email);
    return { ok:true, eliminate: eliminate, richieste: ids.length };
  } catch (e) {
    return { ok:false, error: e.message };
  } finally {
    try { lock.releaseLock(); } catch (_) {}
  }
}

/** v4.46.0 — Approva e pubblica in un solo passaggio (moderazione). */
function approvaEPubblicaSegnalazione(id, token) {
  var user = _segGetUser_(2, token);
  if (!user) return { ok:false, error:'Non autorizzato.' };
  var t = _segTransition_(id, 'approved', user.email, '');
  if (!t.ok) return t;
  return pubblicaSegnalazione(id, token);
}

/**
 * v4.46.0 — Quando una segnalazione pubblicata viene ritirata o cancellata, anche
 * la news collegata (Items, ID COMM-xxxx) va nascosta: Archiviato = TRUE.
 */
function _segArchiviaItem_(id) {
  try {
    var sh = getMainSS().getSheetByName('Items');
    if (!sh || sh.getLastRow() < 2) return false;
    var key = 'COMM-' + String(id).replace('SEG-', '');
    var head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(function (x) { return String(x || '').trim(); });
    var iArc = head.indexOf('Archiviato');
    if (iArc < 0) return false;
    var ids = sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues();
    for (var r = ids.length - 1; r >= 0; r--) {
      if (String(ids[r][0]) === key) { sh.getRange(r + 2, iArc + 1).setValue(true); return true; }
    }
  } catch (e) { Logger.log('[_segArchiviaItem_] ' + e.message); }
  return false;
}

/** v4.27.22 — Carica su Drive l'immagine (data URL) di una segnalazione e ritorna l'URL thumbnail. */
function _segUploadFoto_(dataUrl) {
  try {
    var m = String(dataUrl).match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,([\s\S]+)$/);
    if (!m) return '';
    var mime = m[1];
    var bytes = Utilities.base64Decode(m[2]);
    var ext = mime.indexOf('png') >= 0 ? 'png' : (mime.indexOf('webp') >= 0 ? 'webp' : 'jpg');
    var blob = Utilities.newBlob(bytes, mime, 'segnalazione_' + Date.now() + '.' + ext);
    var name = 'OC_Segnalazioni_Foto';
    var it = DriveApp.getFoldersByName(name);
    var folder = it.hasNext() ? it.next() : DriveApp.createFolder(name);
    var file = folder.createFile(blob);
    try { file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); } catch (_) {}
    return 'https://drive.google.com/thumbnail?id=' + file.getId() + '&sz=w600';
  } catch (e) { Logger.log('[_segUploadFoto_] ' + e.message); return ''; }
}

// v4.25.14 — FIX: mancava il token di sessione → su deploy anonimo Session è
// vuota e il gate falliva SEMPRE ("Accedi per vedere le tue segnalazioni" anche
// da loggati/superadmin). Stesso pattern dello sweep token v4.24.8.
function getMieSegnalazioni(token) {
  var user = _segGetUser_(1, token);
  if (!user) return { ok:false, error:'Accedi per vedere le tue segnalazioni.' };
  var sh = getMainSS().getSheetByName(SEG_SHEET);
  if (!sh || sh.getLastRow()<2) return { ok:true, segnalazioni:[] };
  var data = sh.getDataRange().getValues();
  var headers = data[0];
  var emailLc = user.email.toLowerCase();
  var risultati = [];
  for (var r=1; r<data.length; r++) {
    if (String(data[r][1]).trim().toLowerCase() === emailLc) {
      var obj = {};
      for (var c=0; c<headers.length; c++) obj[headers[c]] = data[r][c];
      risultati.push(obj);
    }
  }
  risultati.sort(function(a,b){ return String(b.dataInvio||'').localeCompare(String(a.dataInvio||'')); });
  return { ok:true, segnalazioni:risultati };
}

function preTagDimensioni(testo) {
  if (!testo) return { ok:true, dimensioni:'' };
  if (typeof _tagMatrixDim_ !== 'function') return { ok:true, dimensioni:'' };
  try { return { ok:true, dimensioni:_tagMatrixDim_(String(testo))||'' }; }
  catch(e) { return { ok:true, dimensioni:'' }; }
}

// ============================================================================
// FUNZIONI PUBBLICHE — HOME (nessun gating)
// ============================================================================

function getSegnalazioniPubblicate(limit) {
  limit = Number(limit) || 5;
  var sh = getMainSS().getSheetByName(SEG_SHEET);
  if (!sh || sh.getLastRow()<2) return { ok:true, segnalazioni:[] };
  var data = sh.getDataRange().getValues();
  var headers = data[0];
  var iStato = headers.indexOf('stato');
  var pubblicati = [];
  var NO_STATI = { 'eliminata':1, 'pending':1, 'rejected':1, 'rifiutato':1, 'scartato':1, 'spam':1, 'bozza':1, 'draft':1, 'in_revisione':1, 'in_attesa':1, 'in attesa':1, 'da_valutare':1 };
  for (var r=1; r<data.length; r++) {
    var _st = (iStato>=0 ? String(data[r][iStato]||'').trim().toLowerCase() : '');
    if (!NO_STATI[_st]) {
      var obj = {};
      for (var c=0; c<headers.length; c++) obj[headers[c]] = data[r][c];
      delete obj.email_autore;
      pubblicati.push(obj);
    }
  }
  pubblicati.sort(function(a,b){ return String(b.dataPubblicazione||'').localeCompare(String(a.dataPubblicazione||'')); });
  return { ok:true, segnalazioni:pubblicati.slice(0, limit) };
}

// ============================================================================
// FUNZIONI PUBBLICHE — MODERAZIONE (livello >= 2)
// ============================================================================

function getSegnalazioniCoda(stato, token) {
  var user = _segGetUser_(2, token);
  if (!user) return { ok:false, error:'Solo editor e admin possono accedere alla coda.' };
  stato = stato || 'pending';
  var sh = getMainSS().getSheetByName(SEG_SHEET);
  if (!sh || sh.getLastRow()<2) return { ok:true, segnalazioni:[], count:0 };
  var data = sh.getDataRange().getValues();
  var headers = data[0];
  var iStato = headers.indexOf('stato');
  var risultati = [];
  for (var r=1; r<data.length; r++) {
    var sRiga = String(data[r][iStato]).trim();
    if (sRiga === 'eliminata' && stato !== 'eliminata') continue;   // v4.46.1 — le eliminate non tornano in coda
    if (stato==='all' || sRiga===stato) {
      var obj = {};
      for (var c=0; c<headers.length; c++) obj[headers[c]] = data[r][c];
      risultati.push(obj);
    }
  }
  risultati.sort(function(a,b){
    if (a.stato==='pending' && b.stato!=='pending') return -1;
    if (b.stato==='pending' && a.stato!=='pending') return 1;
    return String(b.dataInvio||'').localeCompare(String(a.dataInvio||''));
  });
  return { ok:true, segnalazioni:risultati, count:risultati.length };
}

function approvaSegnalazione(id, note, token) {
  var user = _segGetUser_(2, token);
  if (!user) return { ok:false, error:'Non autorizzato.' };
  return _segTransition_(id, 'approved', user.email, note||'');
}

function rifiutaSegnalazione(id, note, token) {
  var user = _segGetUser_(2, token);
  if (!user) return { ok:false, error:'Non autorizzato.' };
  if (!note || String(note).trim().length < 3)
    return { ok:false, error:'La nota di motivazione e obbligatoria per il rifiuto.' };
  return _segTransition_(id, 'rejected', user.email, note);
}

function pubblicaSegnalazione(id, token) {
  var user = _segGetUser_(2, token);
  if (!user) return { ok:false, error:'Non autorizzato.' };
  var ss = getMainSS();
  var sh = ss.getSheetByName(SEG_SHEET);
  if (!sh) return { ok:false, error:'Foglio Segnalazioni non trovato.' };
  var data = sh.getDataRange().getValues();
  var headers = data[0];
  var iId = headers.indexOf('segnalazioneId');
  var iStato = headers.indexOf('stato');
  var iDataPubb = headers.indexOf('dataPubblicazione');
  var rowIdx = -1, seg = null;
  for (var r=1; r<data.length; r++) {
    if (String(data[r][iId]).trim() === String(id).trim()) {
      rowIdx = r+1; seg = {};
      for (var c=0; c<headers.length; c++) seg[headers[c]] = data[r][c];
      break;
    }
  }
  if (!seg) return { ok:false, error:'Segnalazione non trovata.' };
  // v4.46.0 — anche le ritirate si possono ripubblicare (prima "Ripubblica" falliva sempre)
  var ripubblica = (seg.stato === 'unpublished');
  if (seg.stato !== 'approved' && !ripubblica)
    return { ok:false, error:'Solo segnalazioni approvate o ritirate possono essere pubblicate.' };
  var now = new Date().toISOString();
  sh.getRange(rowIdx, iStato+1).setValue('published');
  sh.getRange(rowIdx, iDataPubb+1).setValue(now);
  // v4.27.21 — miniatura per la home: estrae og:image dal link (se presente e
  // non già estratta). Non blocca la pubblicazione se fallisce.
  _segEnsureColonnaOgImage_(sh);
  var iOg = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].indexOf('og_image');
  if (iOg >= 0 && (seg.url || '').trim() && !String(seg.og_image || '').trim()) {
    try {
      var ogImg = _segEstraiOgImage_(seg.url);
      if (ogImg) { sh.getRange(rowIdx, iOg + 1).setValue(ogImg); seg.og_image = ogImg; }
    } catch (eOg) { Logger.log('[pubblica og:image] ' + eOg.message); }
  }
  // Promuovi in Items
  var shItems = ss.getSheetByName('Items');
  // v4.46.0 — ripubblicazione: la news COMM-xxxx esiste già (archiviata al ritiro), si ripristina
  if (shItems && ripubblica) {
    try {
      var _key = 'COMM-' + String(id).replace('SEG-', '');
      var _h = shItems.getRange(1, 1, 1, shItems.getLastColumn()).getValues()[0].map(function (x) { return String(x || '').trim(); });
      var _iArc = _h.indexOf('Archiviato');
      var _ids = shItems.getRange(2, 1, shItems.getLastRow() - 1, 1).getValues();
      for (var _r = _ids.length - 1; _r >= 0; _r--) {
        if (String(_ids[_r][0]) === _key) { if (_iArc >= 0) shItems.getRange(_r + 2, _iArc + 1).setValue(false); shItems = null; break; }
      }
    } catch (eRp) { Logger.log('[ripubblica item] ' + eRp.message); }
  }
  if (shItems) {
    var itemId = 'COMM-' + String(id).replace('SEG-','');
    shItems.appendRow([itemId, '', '', 'Community', seg.url||'', seg.titolo||'', '',
      seg.descrizione||'', '', '', 7, seg.tipo||'Segnalazione', new Date(), new Date(),
      '', false, false, false, false, seg.dimensioni||'']);
  }
  // Telegram
  if (typeof _tgSend_ === 'function') {
    try {
      var msg = '* Nuova segnalazione community pubblicata*\n'
        + 'Titolo: ' + (seg.titolo||'-') + '\nTipo: ' + (seg.tipo||'-')
        + '\nAutore: ' + (seg.nome_autore||'Community');
      _tgSend_(msg);
    } catch(e){}
  }
  return { ok:true };
}

function unpublishSegnalazione(id, token) {
  var user = _segGetUser_(2, token);
  if (!user) return { ok:false, error:'Non autorizzato.' };
  var res = _segTransition_(id, 'unpublished', user.email, 'ritirata da ' + user.email);
  if (res.ok) _segArchiviaItem_(id);   // v4.46.0 — via anche dalle News
  return res;
}

/**
 * v4.27.21 — Backfill miniature: estrae og:image per le segnalazioni PUBBLICATE
 * che hanno un link ma non ancora un'immagine. Idempotente, cap per run.
 * Lanciabile dal pannello admin. @param {Object} opts { cap:number (default 15) }
 */
function segBackfillOgImage(opts) {
  opts = opts || {};
  var cap = (opts.cap === undefined) ? 15 : Number(opts.cap);
  var rep = { ok: true, esaminate: 0, aggiornate: 0, senzaImmagine: 0, dettagli: [] };
  try {
    var ss = getMainSS();
    var sh = ss.getSheetByName(SEG_SHEET);
    if (!sh || sh.getLastRow() < 2) { rep.ok = false; rep.error = 'foglio vuoto'; return rep; }
    _segEnsureColonnaOgImage_(sh);
    var data = sh.getDataRange().getValues();
    var h = data[0];
    var iStato = h.indexOf('stato'), iUrl = h.indexOf('url'), iOg = h.indexOf('og_image'), iTit = h.indexOf('titolo');
    if (iOg < 0) { rep.ok = false; rep.error = 'colonna og_image assente'; return rep; }
    for (var r = 1; r < data.length && rep.aggiornate < cap; r++) {
      if (String(data[r][iStato]).trim() !== 'published') continue;
      var url = String(data[r][iUrl] || '').trim();
      if (!url || String(data[r][iOg] || '').trim()) continue;
      rep.esaminate++;
      var img = _segEstraiOgImage_(url);
      if (img) {
        sh.getRange(r + 1, iOg + 1).setValue(img);
        rep.aggiornate++;
        if (rep.dettagli.length < 15) rep.dettagli.push({ titolo: String(data[r][iTit] || '').slice(0, 50), img: img });
      } else { rep.senzaImmagine++; }
      Utilities.sleep(150);
    }
    Logger.log('[segBackfillOgImage] esaminate=' + rep.esaminate + ' aggiornate=' + rep.aggiornate + ' senza=' + rep.senzaImmagine);
  } catch (e) { rep.ok = false; rep.error = e.message; }
  return rep;
}

function cancellaSegnalazione(id, token) {
  var user = _segGetUser_(2, token);
  if (!user) return { ok:false, error:'Non autorizzato.' };
  var ss = getMainSS();
  var sh = ss.getSheetByName(SEG_SHEET);
  if (!sh) return { ok:false, error:'Foglio Segnalazioni non trovato.' };
  var data = sh.getDataRange().getValues();
  var headers = data[0];
  var iId = headers.indexOf('segnalazioneId');
  for (var r = 1; r < data.length; r++) {
    if (String(data[r][iId]).trim() === String(id).trim()) {
      sh.deleteRow(r + 1);
      _segArchiviaItem_(id);   // v4.46.0 — la news collegata non resta orfana
      Logger.log('cancellaSegnalazione: rimossa riga ' + (r+1) + ' id=' + id + ' da ' + user.email);
      return { ok:true };
    }
  }
  return { ok:false, error:'Segnalazione non trovata.' };
}

// ============================================================================
// FUNZIONI PRIVATE
// ============================================================================

function _segGetUser_(minLivello, token) {
  if (typeof getRuoloCorrente !== 'function') return null;
  try {
    var user = getRuoloCorrente(token || null, token || null);
    if (!user || !user.email || (user.livello||0) < minLivello) return null;
    return user;
  } catch(e) { return null; }
}

function _segCheckRateLimit_(email) {
  var sh = getMainSS().getSheetByName(SEG_SHEET);
  if (!sh || sh.getLastRow()<2) return { ok:true };
  var data = sh.getDataRange().getValues();
  var emailLc = String(email).trim().toLowerCase();
  var now = new Date();
  var oggi = now.toISOString().split('T')[0];
  var countOggi = 0, ultimoInvio = null;
  for (var r=1; r<data.length; r++) {
    if (String(data[r][1]).trim().toLowerCase() !== emailLc) continue;
    var di = String(data[r][12]||'');
    if (di.indexOf(oggi)===0) countOggi++;
    if (!ultimoInvio || di > ultimoInvio) ultimoInvio = di;
  }
  if (countOggi >= _SEG_RATE_LIMIT.perGiorno)
    return { ok:false, error:'Hai raggiunto il limite di '+_SEG_RATE_LIMIT.perGiorno+' segnalazioni per oggi.' };
  if (ultimoInvio) {
    var diff = (now.getTime() - new Date(ultimoInvio).getTime()) / 60000;
    if (diff < _SEG_RATE_LIMIT.minIntervalloMin)
      return { ok:false, error:'Attendi almeno '+_SEG_RATE_LIMIT.minIntervalloMin+' minuti tra una segnalazione e l altra.' };
  }
  return { ok:true };
}

function _segTransition_(id, nuovoStato, editorEmail, note) {
  var ss = getMainSS();
  var sh = ss.getSheetByName(SEG_SHEET);
  if (!sh) return { ok:false, error:'Foglio non trovato.' };
  var data = sh.getDataRange().getValues();
  var h = data[0];
  var iId=h.indexOf('segnalazioneId'), iSt=h.indexOf('stato'),
      iNo=h.indexOf('note_redazione'), iEd=h.indexOf('editor_assegnato'), iDd=h.indexOf('dataDecisione');
  for (var r=1; r<data.length; r++) {
    if (String(data[r][iId]).trim() === String(id).trim()) {
      var now = new Date().toISOString();
      sh.getRange(r+1, iSt+1).setValue(nuovoStato);
      sh.getRange(r+1, iNo+1).setValue(note||'');
      sh.getRange(r+1, iEd+1).setValue(editorEmail);
      sh.getRange(r+1, iDd+1).setValue(now);
      return { ok:true };
    }
  }
  return { ok:false, error:'Segnalazione non trovata.' };
}
