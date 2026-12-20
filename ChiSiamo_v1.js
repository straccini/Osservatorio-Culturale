/**
 * ============================================================================
 *  ChiSiamo_v1.js — Testi editabili della pagina "Chi siamo"
 * ----------------------------------------------------------------------------
 *  v1 (2026-06-15) — su richiesta di Silvano.
 *
 *  I testi narrativi chiave della pagina #page-chisiamo possono essere
 *  modificati dall'admin (Impostazioni → scheda "Chi siamo") senza toccare il
 *  codice. Salvati in ScriptProperties come JSON. Se non impostati, il frontend
 *  usa i testi di default già presenti nell'HTML (fallback).
 *
 *  Campi editabili:
 *    titolo, sottotitolo, sinopiaTitolo, sinopiaP1, sinopiaP2,
 *    manifestoTitolo, manifestoP
 *  (è ammesso markup leggero <em>/<b> — contenuto autoriale admin, fidato.)
 *
 *  Funzioni:
 *    getChiSiamoContent()           — lettura pubblica (per il render della pagina)
 *    saveChiSiamoContent(p, token)  — salvataggio admin-gated
 *    resetChiSiamoContent(token)    — ripristina i default (cancella l'override)
 * ============================================================================
 */

var OC_CHISIAMO_PROP   = 'OC_CHISIAMO_CONTENT';
var OC_CHISIAMO_FIELDS = ['titolo','sottotitolo','sinopiaTitolo','sinopiaP1','sinopiaP2','manifestoTitolo','manifestoP'];

/** Lettura pubblica: ritorna l'oggetto testi salvato, o null se mai impostato (→ default HTML). */
function getChiSiamoContent() {
  try {
    var raw = PropertiesService.getScriptProperties().getProperty(OC_CHISIAMO_PROP);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}

/** Salvataggio admin-gated. payload = oggetto (o JSON string) coi campi editabili. */
function saveChiSiamoContent(payload, token) {
  if (typeof _isCurrentUserAdmin_ !== 'function' || !_isCurrentUserAdmin_(token)) {
    return { ok: false, error: 'forbidden' };
  }
  try {
    var data = (typeof payload === 'string') ? JSON.parse(payload) : (payload || {});
    var clean = {};
    OC_CHISIAMO_FIELDS.forEach(function (k) {
      if (data[k] !== undefined && data[k] !== null) clean[k] = String(data[k]).substring(0, 4000);
    });
    PropertiesService.getScriptProperties().setProperty(OC_CHISIAMO_PROP, JSON.stringify(clean));
    Logger.log('[ChiSiamo] salvato ' + Object.keys(clean).length + ' campi');
    return { ok: true, saved: Object.keys(clean).length, content: clean };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

/** Ripristina i default (rimuove l'override → il frontend torna ai testi dell'HTML). */
function resetChiSiamoContent(token) {
  if (typeof _isCurrentUserAdmin_ !== 'function' || !_isCurrentUserAdmin_(token)) {
    return { ok: false, error: 'forbidden' };
  }
  PropertiesService.getScriptProperties().deleteProperty(OC_CHISIAMO_PROP);
  return { ok: true, reset: true };
}

// ============================================================================
//  v4.41.0 (2026-10-29) — PDF "Il nostro metodo" nella pagina Chi siamo
// ----------------------------------------------------------------------------
//  L'admin carica il PDF dal PC (Impostazioni → Configurazione → Import dati),
//  il file va nella cartella Drive OC_ChiSiamo_Metodo, condiviso in sola
//  lettura con chi ha il link. Un nuovo caricamento sostituisce il precedente
//  (il vecchio finisce nel cestino di Drive, recuperabile 30 giorni).
//  Riferimento in ScriptProperty OC_CHISIAMO_METODO_PDF (JSON).
// ============================================================================

var OC_METODO_PDF_PROP   = 'OC_CHISIAMO_METODO_PDF';
var OC_METODO_PDF_FOLDER = 'OC_ChiSiamo_Metodo';
var OC_METODO_PDF_MAX_MB = 15;

/** @private Riferimento salvato, o null. */
function _metodoPdfRef_() {
  try {
    var raw = PropertiesService.getScriptProperties().getProperty(OC_METODO_PDF_PROP);
    return raw ? JSON.parse(raw) : null;
  } catch (e) { return null; }
}

/** Lettura pubblica: link del PDF metodo per la pagina Chi siamo, o null se assente. */
function getPdfMetodo() {
  var ref = _metodoPdfRef_();
  if (!ref || !ref.id) return null;
  return {
    nome: ref.nome, kb: ref.kb, data: ref.data,
    view: 'https://drive.google.com/file/d/' + ref.id + '/view',
    preview: 'https://drive.google.com/file/d/' + ref.id + '/preview',
    download: 'https://drive.google.com/uc?export=download&id=' + ref.id
  };
}

/**
 * Caricamento admin-gated. dataUrl = "data:application/pdf;base64,..." letto
 * dal browser con FileReader. Sostituisce l'eventuale PDF precedente.
 */
function caricaPdfMetodo(dataUrl, nomeFile, token) {
  if (typeof _isCurrentUserAdmin_ !== 'function' || !_isCurrentUserAdmin_(token)) {
    return { ok: false, error: 'forbidden' };
  }
  try {
    var m = String(dataUrl || '').match(/^data:[^;]*;base64,([\s\S]+)$/);
    if (!m) return { ok: false, error: 'file non leggibile' };
    var bytes = Utilities.base64Decode(m[1]);
    if (bytes.length > OC_METODO_PDF_MAX_MB * 1024 * 1024) {
      return { ok: false, error: 'file troppo grande (max ' + OC_METODO_PDF_MAX_MB + ' MB)' };
    }
    // firma "%PDF" nei primi byte: scarta file rinominati
    if (String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]) !== '%PDF') {
      return { ok: false, error: 'il file non è un PDF valido' };
    }
    var nome = String(nomeFile || 'metodo.pdf').replace(/[\\\/:*?"<>|]/g, '_').substring(0, 120);
    if (!/\.pdf$/i.test(nome)) nome += '.pdf';

    var it = DriveApp.getFoldersByName(OC_METODO_PDF_FOLDER);
    var folder = it.hasNext() ? it.next() : DriveApp.createFolder(OC_METODO_PDF_FOLDER);
    var file = folder.createFile(Utilities.newBlob(bytes, 'application/pdf', nome));
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);

    var prec = _metodoPdfRef_();
    if (prec && prec.id && prec.id !== file.getId()) {
      try { DriveApp.getFileById(prec.id).setTrashed(true); } catch (_) {}
    }
    var ref = { id: file.getId(), nome: nome, kb: Math.round(bytes.length / 1024),
                data: Utilities.formatDate(new Date(), 'Europe/Rome', 'dd/MM/yyyy HH:mm') };
    PropertiesService.getScriptProperties().setProperty(OC_METODO_PDF_PROP, JSON.stringify(ref));
    Logger.log('[ChiSiamo] PDF metodo caricato: ' + nome + ' (' + ref.kb + ' KB)');
    return { ok: true, pdf: getPdfMetodo() };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

/** Rimozione admin-gated: toglie il PDF dalla pagina e lo sposta nel cestino di Drive. */
function rimuoviPdfMetodo(token) {
  if (typeof _isCurrentUserAdmin_ !== 'function' || !_isCurrentUserAdmin_(token)) {
    return { ok: false, error: 'forbidden' };
  }
  var prec = _metodoPdfRef_();
  if (prec && prec.id) { try { DriveApp.getFileById(prec.id).setTrashed(true); } catch (_) {} }
  PropertiesService.getScriptProperties().deleteProperty(OC_METODO_PDF_PROP);
  return { ok: true };
}
