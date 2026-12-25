/**
 * GiornaleArchivio_v1.js — OCS news: archivio dei numeri arretrati.
 * v4.52.0 (2026-11-08)
 *
 * Ogni numero viene archiviato come snapshot JSON (file Drive) + PDF già generato,
 * con una riga nel foglio `GiornaleArchivio` (Data = lunedì della settimana).
 * - gioArchiviaSettimana()  → JOB del lunedì 08:00 (e bottone admin "Genera"): compone,
 *   salva JSON+PDF, aggiorna/crea la riga del numero.
 * - giornaleArchivioLista(token)      → elenco per gli utenti (sfogliano/scaricano).
 * - giornaleNumeroArchiviato(token,d) → lo snapshot JSON del numero, per lo sfoglio.
 * - gioArchivioElimina / gioArchivioRigenera (SOLO admin).
 *   "Rigenera" riapplica la grafica attuale allo snapshot salvato (non ricalcola le news) e
 *   recepisce l'editoriale di quella settimana, anche se approvato dopo il lunedì.
 */

var GIO_ARCH_SHEET = 'GiornaleArchivio';
var GIO_ARCH_HEAD = ['Data', 'Titolo', 'CreatoIl', 'JsonFileId', 'PdfFileId'];
var GIO_ARCH_FOLDER = 'GiornaleArchivio';

// -------------------------------------------------------------- utilità ----

function _gioArchSS_() {
  var id = '';
  try { id = PropertiesService.getScriptProperties().getProperty('SHEET_ID') || ''; } catch (e) {}
  return id ? SpreadsheetApp.openById(id) : SpreadsheetApp.getActiveSpreadsheet();
}

/** Foglio archivio (creato con intestazioni se manca). */
function _gioArchFoglio_() {
  var ss = _gioArchSS_(), sh = ss.getSheetByName(GIO_ARCH_SHEET);
  if (!sh) { sh = ss.insertSheet(GIO_ARCH_SHEET); sh.getRange(1, 1, 1, GIO_ARCH_HEAD.length).setValues([GIO_ARCH_HEAD]); }
  return sh;
}

/** Sottocartella Drive per gli snapshot JSON e i PDF archiviati. */
function _gioArchCartella_() {
  var parent = _gioCartellaPdf_();                       // cartella 'Giornale'
  var it = parent.getFoldersByName(GIO_ARCH_FOLDER);
  return it.hasNext() ? it.next() : parent.createFolder(GIO_ARCH_FOLDER);
}

/** yyyy-MM-dd del lunedì della settimana della data (default: oggi). */
function _gioArchLunedi_(d) {
  var tz = Session.getScriptTimeZone() || 'Europe/Rome';
  d = d ? new Date(d) : new Date();
  var dow = Number(Utilities.formatDate(d, tz, 'u'));    // 1=lun … 7=dom
  var mon = new Date(d.getTime() - (dow - 1) * 86400000);
  return Utilities.formatDate(mon, tz, 'yyyy-MM-dd');
}

/**
 * Chiave yyyy-MM-dd di una riga. Il foglio converte da solo '2026-12-07' in una data vera: senza
 * questo passaggio l'elenco mostrava «Mon Dec 07 2026 00:00:00 GMT+0100», l'ordine era sbagliato
 * e rigenerare una settimana creava una seconda riga invece di sostituire la prima.
 */
function _gioArchChiave_(v) {
  if (v && typeof v.getTime === 'function') return isNaN(v.getTime()) ? '' : Utilities.formatDate(v, Session.getScriptTimeZone() || 'Europe/Rome', 'yyyy-MM-dd');
  var s = String(v == null ? '' : v).trim(), m = s.match(/^(\d{4}-\d{2}-\d{2})/);
  if (m) return m[1];
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  return m ? m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2) : s;
}

/** È admin chi chiama? (ruolo admin o super-admin). Per elimina/rigenera. */
function _gioArchAdmin_(token) {
  try {
    if (typeof getCurrentUser_v44 === 'function') {
      var u = getCurrentUser_v44(token) || {};
      if (u.isAdmin) return true;
    }
  } catch (e) {}
  var email = _gioUtente_(token);
  var sa = (typeof OC_SUPER_ADMIN_EMAIL !== 'undefined') ? String(OC_SUPER_ADMIN_EMAIL).toLowerCase() : 's.straccini@gmail.com';
  return !!email && String(email).toLowerCase() === sa;
}

function _gioArchTrash_(fileId) {
  if (!fileId) return;
  try { DriveApp.getFileById(String(fileId)).setTrashed(true); } catch (e) {}
}

/** Numero completo e arricchito (stessa composizione di giornaleNumero, senza token). */
function _gioArchNumeroEnriched_(dataKey) {
  var numero = _gioArricchisciFoto_(_gioComponi_());
  numero.titolo = 'Osservatorio Culturale Sinopia';
  numero.sottotitolo = 'notizie della settimana';
  numero.social = _gioSocial_(6);
  numero.libri = _gioLibri_(4, dataKey);
  numero.editoriale = _gioEditoriale_(null, numero.evidenza && numero.evidenza.img);
  numero.podcast = _gioPodcast_(4, dataKey);
  return numero;
}

/** Genera il PDF di uno snapshot (stessa grafica della rivista) e ritorna il fileId. */
function _gioArchGeneraPdf_(numero, dataKey, titolo) {
  var tz = Session.getScriptTimeZone() || 'Europe/Rome';
  var oggi = new Date(dataKey + 'T12:00:00');
  var nome = 'OCS news ' + dataKey;
  var html = _gioPdfHtml_(_gioSenzaDubbi_(numero), oggi, tz);
  var pdf = Utilities.newBlob(html, 'text/html', nome + '.html').getAs('application/pdf').setName(nome + '.pdf');
  var file = _gioArchCartella_().createFile(pdf);
  try { file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); } catch (e) {}
  return file.getId();
}

/** Crea/aggiorna la riga del numero (elimina i vecchi file se sostituisce). */
function _gioArchUpsert_(dataKey, titolo, jsonId, pdfId) {
  _gioArchScordaCopertina_();
  var sh = _gioArchFoglio_(), rows = sh.getDataRange().getValues();
  for (var i = 1; i < rows.length; i++) {
    if (i === _gioArchRiga_(rows, dataKey)) {
      _gioArchTrash_(rows[i][3]); _gioArchTrash_(rows[i][4]);
      sh.getRange(i + 1, 1, 1, 5).setValues([[dataKey, titolo, new Date(), jsonId, pdfId]]);
      return;
    }
  }
  sh.appendRow([dataKey, titolo, new Date(), jsonId, pdfId]);
}

// ------------------------------------------------------- archivia (job) ----

/**
 * Compone il numero della settimana e lo archivia. Idempotente per settimana
 * (ri-archiviare lo stesso lunedì sostituisce snapshot e PDF).
 * Usata dal trigger del lunedì 08:00 e dal bottone admin "Genera il numero".
 */
function gioArchiviaSettimana() {
  var tz = Session.getScriptTimeZone() || 'Europe/Rome';
  var dataKey = _gioArchLunedi_(new Date());
  var numero = _gioArchNumeroEnriched_(dataKey);
  if (!numero || !numero.sezioni || !numero.sezioni.length) return { ok: false, error: 'questa settimana non ci sono abbastanza news' };
  var titolo = 'Numero del ' + Utilities.formatDate(new Date(dataKey + 'T12:00:00'), tz, 'dd/MM/yyyy');
  var jsonFile = _gioArchCartella_().createFile(Utilities.newBlob(JSON.stringify(numero), 'application/json', dataKey + '.json'));
  var pdfId = _gioArchGeneraPdf_(numero, dataKey, titolo);
  _gioArchUpsert_(dataKey, titolo, jsonFile.getId(), pdfId);
  return { ok: true, data: dataKey, titolo: titolo, pdfId: pdfId };
}

// ------------------------------------------------------------- lettura -----

/**
 * Sommario di copertina dell'ultimo numero, per la pagina OCS news e per la slide in Home:
 * { data, dataEstesa, titolo, editoriale, foto, assi:[{ambito,titolo,fonte}] } | null.
 * Niente PDF né testi: la vedono anche gli ospiti. In cache 6 ore, per file dello snapshot.
 */
/**
 * Indice della riga valida per una settimana: la più recente. Fino alla v4.63 rigenerare un numero
 * aggiungeva una seconda riga per la stessa data, e quelle righe nel foglio ci sono ancora.
 */
function _gioArchRiga_(rows, data) {
  var k = _gioArchChiave_(data), scelta = -1, quando = -1;
  if (!k) return -1;
  for (var i = 1; i < rows.length; i++) {
    if (_gioArchChiave_(rows[i][0]) !== k) continue;
    var t = rows[i][2] ? new Date(rows[i][2]).getTime() || 0 : 0;
    if (t >= quando) { quando = t; scelta = i; }
  }
  return scelta;
}
function _gioArchCopertinaUltima_(rows) {
  var cache = null; try { cache = CacheService.getScriptCache(); } catch (e0) {}
  // dalla Home (senza righe già lette) risponde la cache: niente foglio aperto a ogni visita
  if (!rows && cache) { try { var pronta = cache.get('gio_cop_ultima'); if (pronta) return JSON.parse(pronta); } catch (e1) {} }
  rows = rows || _gioArchFoglio_().getDataRange().getValues();
  var k = '', id = '';
  for (var i = 1; i < rows.length; i++) {
    var d = _gioArchChiave_(rows[i][0]);
    if (d && rows[i][3] && d > k && _gioArchRiga_(rows, d) === i) { k = d; id = String(rows[i][3]); }
  }
  if (!id) return null;
  var c = _gioArchCopertinaDi_(id, k, cache);
  try { if (cache) cache.put('gio_cop_ultima', JSON.stringify(c), 3600); } catch (e2) {}
  return c;
}
/** Copertina (titolo, foto, assi) di un numero archiviato; in cache 6 ore. */
function _gioArchCopertinaDi_(id, dataKey, cache) {
  var ck = 'gio_cop_v1:' + id;
  try { var hit = cache && cache.get(ck); if (hit) return JSON.parse(hit); } catch (e) {}
  var c = _gioCopertina_(JSON.parse(DriveApp.getFileById(id).getBlob().getDataAsString()), dataKey);
  try { if (cache) cache.put(ck, JSON.stringify(c), 21600); } catch (e2) {}
  return c;
}
/** Titolo e foto di copertina dei numeri in elenco. Al massimo 4 secondi: gli altri arrivano alla visita dopo, dalla cache. */
function _gioArchCopertine_(numeri, idDi) {
  var cache = null, inizio = Date.now(); try { cache = CacheService.getScriptCache(); } catch (e0) {}
  for (var i = 1; i < numeri.length && i <= 24 && Date.now() - inizio < 4000; i++) {   // il primo ha già la sua
    try { var c = _gioArchCopertinaDi_(idDi[numeri[i].data], numeri[i].data, cache); numeri[i].copertina = { titolo: c.titolo, foto: c.foto }; } catch (e) {}
  }
}
function _gioArchScordaCopertina_(jsonId) {
  try { var c = CacheService.getScriptCache(); c.remove('gio_cop_ultima'); c.remove('gio_usciti_v1'); if (jsonId) c.remove('gio_cop_v1:' + jsonId); } catch (e) {}
}
/**
 * Titoli di libri e podcast degli ultimi 16 numeri: [{ d: 'yyyy-MM-dd', t: [titoli] }]. In cache 6 ore.
 * I libri mai verificabili non contano: nei numeri vecchi sono nascosti.
 */
function _gioArchUsciti_() {
  var cache = null; try { cache = CacheService.getScriptCache(); var pronta = cache.get('gio_usciti_v1'); if (pronta) return JSON.parse(pronta); } catch (e0) {}
  var rows = _gioArchFoglio_().getDataRange().getValues(), voci = [], intero = true;
  for (var i = 1; i < rows.length; i++) {
    var d = _gioArchChiave_(rows[i][0]);
    if (d && rows[i][3] && _gioArchRiga_(rows, d) === i) voci.push({ d: d, id: String(rows[i][3]) });
  }
  voci.sort(function (a, b) { return a.d < b.d ? 1 : -1; });
  var out = voci.slice(0, 16).map(function (v) {
    try {
      var num = _gioSenzaDubbi_(JSON.parse(DriveApp.getFileById(v.id).getBlob().getDataAsString()));
      return { d: v.d, t: (num.libri || []).concat(num.podcast || []).map(function (x) { return _gioChiave_(x.titolo); }) };
    } catch (e) { intero = false; Logger.log('_gioArchUsciti_ ' + v.d + ': ' + e.message); return { d: v.d, t: [] }; }
  });
  try { if (cache && intero) cache.put('gio_usciti_v1', JSON.stringify(out), 21600); } catch (e2) {}
  return out;
}
function _gioCopertina_(numero, dataKey) {
  var ed = numero.editoriale && numero.editoriale.titolo ? numero.editoriale : null, ev = numero.evidenza || null;
  function http(u) { u = String(u || ''); return /^https?:\/\//i.test(u) ? u : ''; }
  var usata = ev ? (ev.id || ev.url || ev.titolo) : '';
  var assi = (numero.sezioni || []).map(function (s) {
    var voci = []; ['IT', 'MONDO', 'EU'].forEach(function (g) { voci = voci.concat((s.geo && s.geo[g]) || []); });
    var v = voci.filter(function (x) { return (x.id || x.url || x.titolo) !== usata; })[0];
    return v ? { ambito: Number(s.ambito) || 0, titolo: _gioTaglia_(v.titolo, 90), fonte: String(v.fonte || '') } : null;
  }).filter(Boolean);
  return { data: dataKey, dataEstesa: _gioDataEstesa_(dataKey), titolo: String((ed || ev || {}).titolo || ''), editoriale: !!ed,
           foto: (ed && http(ed.foto)) || (ev && http(ev.img)) || '', assi: assi };
}

/** Elenco dei numeri archiviati (più recente in alto), per gli utenti attivi. */
function giornaleArchivioLista(token) {
  var email = _gioUtente_(token);
  if (!email) return _ocVietato_('giornaleArchivioLista');
  if (!_gioAttivaPer_(email)) return { ok: true, attiva: false, numeri: [] };
  var sh = _gioArchFoglio_(), rows = sh.getDataRange().getValues(), out = [], idDi = {};
  for (var i = 1; i < rows.length; i++) {
    var d = _gioArchChiave_(rows[i][0]); if (!d || _gioArchRiga_(rows, d) !== i) continue;
    var pdfId = String(rows[i][4] || '');
    idDi[d] = String(rows[i][3] || '');
    out.push({
      data: d, titolo: 'Numero del ' + _gioDataEstesa_(d),
      creatoIl: rows[i][2] ? new Date(rows[i][2]).toISOString() : '',
      pdfUrl: pdfId ? ('https://drive.google.com/uc?export=download&id=' + pdfId) : ''
    });
  }
  out.sort(function (a, b) { return a.data < b.data ? 1 : (a.data > b.data ? -1 : 0); });
  _gioArchCopertine_(out, idDi);
  return { ok: true, attiva: true, admin: _gioArchAdmin_(token), copertina: (function () { try { return _gioArchCopertinaUltima_(rows); } catch (e) { return null; } })(), numeri: out };
}

/** Lo snapshot JSON di un numero archiviato, per lo sfoglio. */
function giornaleNumeroArchiviato(token, data) {
  var email = _gioUtente_(token);
  if (!email) return _ocVietato_('giornaleNumeroArchiviato');
  if (!_gioAttivaPer_(email)) return { ok: true, attiva: false };
  var sh = _gioArchFoglio_(), rows = sh.getDataRange().getValues();
  for (var i = 1; i < rows.length; i++) {
    if (i === _gioArchRiga_(rows, data)) {
      try {
        var num = _gioSenzaDubbi_(JSON.parse(DriveApp.getFileById(String(rows[i][3])).getBlob().getDataAsString()));
        num.ok = true; num.attiva = true; num.dataKey = _gioArchChiave_(rows[i][0]);
        num.pdfUrl = rows[i][4] ? ('https://drive.google.com/uc?export=download&id=' + rows[i][4]) : '';
        return num;
      } catch (e) { return { ok: false, error: 'numero non leggibile' }; }
    }
  }
  return { ok: false, error: 'numero non trovato' };
}

// --------------------------------------------------------- admin (gate) ----

/** SOLO admin: elimina un numero archiviato (riga + snapshot + PDF). */
function gioArchivioElimina(token, data) {
  if (!_gioArchAdmin_(token)) return _ocVietato_('gioArchivioElimina');
  var sh = _gioArchFoglio_(), rows = sh.getDataRange().getValues();
  var tolte = 0;   // dal basso: anche le vecchie righe doppie della stessa settimana, che altrimenti riapparirebbero
  for (var i = rows.length - 1; i >= 1; i--) {
    if (_gioArchChiave_(rows[i][0]) === _gioArchChiave_(data)) {
      _gioArchTrash_(rows[i][3]); _gioArchTrash_(rows[i][4]);
      sh.deleteRow(i + 1); tolte++;
    }
  }
  if (!tolte) return { ok: false, error: 'numero non trovato' };
  _gioArchScordaCopertina_();
  return { ok: true, data: String(data) };
}

/** Aggiorna l'editoriale dello snapshot (approvato o rivisto dopo l'uscita). true se è cambiato. */
function _gioArchAggiornaEditoriale_(numero, dataKey) {
  var nuovo = _gioEditoriale_(new Date(dataKey + 'T12:00:00'), numero.evidenza && numero.evidenza.img);
  var vecchio = numero.editoriale;
  if (!nuovo) return false;
  if (!nuovo.delCiclo && vecchio && vecchio.titolo && vecchio.delCiclo !== false) return false;   // mai sostituire quello della settimana con uno precedente
  numero.editoriale = nuovo;
  return true;
}

/** SOLO admin: rigenera il PDF riapplicando la grafica attuale allo snapshot salvato. */
function gioArchivioRigenera(token, data) {
  if (!_gioArchAdmin_(token)) return _ocVietato_('gioArchivioRigenera');
  var sh = _gioArchFoglio_(), rows = sh.getDataRange().getValues();
  for (var i = 1; i < rows.length; i++) {
    if (i === _gioArchRiga_(rows, data)) {
      try {
        var json = DriveApp.getFileById(String(rows[i][3]));
        var numero = JSON.parse(json.getBlob().getDataAsString());
        var chiave = _gioArchChiave_(rows[i][0]);
        var titolo = String(rows[i][1] || ('Numero del ' + chiave));
        if (_gioArchAggiornaEditoriale_(numero, chiave)) {   // prima del PDF, che filtra lo snapshot in memoria
          json.setContent(JSON.stringify(numero));
          _gioArchScordaCopertina_(String(rows[i][3]));
        }
        var pdfId = _gioArchGeneraPdf_(numero, chiave, titolo);
        _gioArchTrash_(rows[i][4]);   // il vecchio PDF si toglie solo a quello nuovo fatto
        sh.getRange(i + 1, 5).setValue(pdfId);
        return { ok: true, data: String(data), pdfId: pdfId };
      } catch (e) { return { ok: false, error: e.message }; }
    }
  }
  return { ok: false, error: 'numero non trovato' };
}

/** Admin (dal browser): compone e archivia il numero di oggi. Il trigger usa gioArchiviaSettimana(). */
function gioArchiviaOraAdmin(token) {
  if (!_gioArchAdmin_(token)) return _ocVietato_('gioArchiviaOraAdmin');
  return gioArchiviaSettimana();
}

// ----------------------------------------------------------- diagnosi ------

/** Diagnosi sola lettura dell'archivio (per ?op=gioArchivioElenco). */
function _gioArchDiagnosi_() {
  var sh = _gioArchFoglio_(), rows = sh.getDataRange().getValues(), out = [];
  for (var i = 1; i < rows.length; i++) {
    if (!String(rows[i][0])) continue;
    out.push({ data: _gioArchChiave_(rows[i][0]), titolo: String(rows[i][1] || ''), haJson: !!rows[i][3], haPdf: !!rows[i][4] });
  }
  out.sort(function (a, b) { return a.data < b.data ? 1 : -1; });
  return { totale: out.length, numeri: out };
}
