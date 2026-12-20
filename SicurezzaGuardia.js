/**
 * ================================================================
 * OSSERVATORIO CULTURALE — SicurezzaGuardia.js  (v4.28.64)
 * ----------------------------------------------------------------
 * Guardia per le funzioni server "interne" (manutenzione, setup,
 * cron, scanner) che NON devono essere richiamabili da un visitatore
 * anonimo via google.script.run.
 *
 * Con deploy ANYONE_ANONYMOUS ogni funzione senza "_" finale è
 * esposta al browser. Rinominarle tutte le toglierebbe dal menu
 * "Esegui" dell'editor e romperebbe trigger/cron registrati per nome:
 * la guardia invece si mette come prima riga e lascia passare solo:
 *   1) editor GAS e trigger  → Session.getActiveUser() = proprietario
 *   2) chiamate già verificate nella stessa esecuzione (pannello admin
 *      adminRunTool / adminRunMaint, endpoint ?op= con chiave)
 *      → _ocSegnaFidata_() imposta il flag
 *   3) token admin passato esplicitamente
 *
 * Uso:
 *   function miaFunzioneManutenzione(opts, token) {
 *     if (!_ocSoloInterno_(token)) return _ocVietato_();
 *     ...
 *   }
 *
 * NB: il flag vive solo per l'esecuzione corrente (ogni chiamata
 * google.script.run / trigger riparte da false) e si imposta solo con
 * _ocSegnaFidata_(), che è privata (non richiamabile dal browser).
 * ================================================================
 */

var __ocChiamataFidata = false;

/** Da chiamare SOLO dopo aver verificato token admin o chiave endpoint. */
function _ocSegnaFidata_() {
  __ocChiamataFidata = true;
}

/** true se lo script gira come il suo proprietario (editor GAS, trigger). */
function _ocContestoProprietario_() {
  try {
    var attivo = Session.getActiveUser().getEmail();
    var effettivo = Session.getEffectiveUser().getEmail();
    return !!attivo && attivo === effettivo;
  } catch (e) {
    return false;
  }
}

/**
 * v4.28.66 — true se l'evento è quello di un trigger installabile del
 * progetto: l'uid deve corrispondere a un trigger esistente (un visitatore
 * che passa un oggetto finto via google.script.run non conosce gli uid).
 */
function _ocDaTrigger_(e) {
  try {
    if (!e || !e.triggerUid) return false;
    var uid = String(e.triggerUid);
    return ScriptApp.getProjectTriggers().some(function (t) { return String(t.getUniqueId()) === uid; });
  } catch (err) {
    return false;
  }
}

/** true se la chiamata è interna/fidata (vedi intestazione). */
function _ocSoloInterno_(token) {
  if (__ocChiamataFidata) return true;
  if (_ocContestoProprietario_()) return true;
  try {
    if (token && typeof _isCurrentUserAdmin_ === 'function' && _isCurrentUserAdmin_(token)) return true;
  } catch (e) {}
  return false;
}

/**
 * Email (minuscola) della sessione valida associata al token, '' se assente.
 * Per le funzioni che agiscono "sul proprio profilo": l'email va presa da
 * qui, mai da un parametro inviato dal browser.
 */
function _ocEmailDaSessione_(token) {
  try {
    if (!token || typeof validaSessione !== 'function') return '';
    var s = validaSessione(token);
    return (s && s.valid && s.email) ? String(s.email).toLowerCase().trim() : '';
  } catch (e) {
    return '';
  }
}

/**
 * v4.55.0 PRIVACY — Maschera un'email per i log (art. 5.1.f GDPR):
 * "mario.rossi@ente.it" -> "ma***@ente.it". Valori non-email: primi 3 caratteri + ***.
 */
function _ocMaschera_(v) {
  var s = String(v == null ? '' : v).trim();
  if (!s) return '';
  var at = s.indexOf('@');
  if (at > 0) return s.substring(0, Math.min(2, at)) + '***' + s.substring(at);
  return s.substring(0, 3) + '***';
}

/**
 * v4.55.0 PRIVACY — Chiave degli endpoint di manutenzione ?op=...&k=...
 * Se la ScriptProperty OC_ENDPOINT_KEY è impostata vale SOLO quella; altrimenti
 * resta valida la chiave storica (compatibilità: link e attività programmate
 * già in uso continuano a funzionare finché Silvano non imposta la property).
 */
function _ocChiaveEndpointValida_(k) {
  if (!k) return false;
  var prop = '';
  try { prop = PropertiesService.getScriptProperties().getProperty('OC_ENDPOINT_KEY') || ''; } catch (e) {}
  var attesa = prop || 'sinopia2026';   // storica: smette di valere appena si imposta OC_ENDPOINT_KEY
  return String(k) === attesa;
}

/**
 * Risposta standard per chiamata non autorizzata. Il log serve a scoprire
 * subito un falso rifiuto (es. un trigger non riconosciuto come proprietario):
 * cercare "[GUARDIA]" nelle Esecuzioni GAS.
 */
function _ocVietato_(nome) {
  try { Logger.log('[GUARDIA] rifiutata chiamata non interna' + (nome ? ': ' + nome : '')); } catch (e) {}
  return { ok: false, error: 'forbidden' };
}

/**
 * Pulsanti "Manutenzione" di Impostazioni (prima chiamavano la funzione
 * direttamente dal browser, senza token). Elenco chiuso di azioni.
 */
function adminRunMaint(fnName, token) {
  if (typeof _isCurrentUserAdmin_ !== 'function' || !_isCurrentUserAdmin_(token)) return _ocVietato_();
  _ocSegnaFidata_();
  switch (String(fnName || '')) {
    case 'dedupTuttiIFogli':   return dedupTuttiIFogli();
    case 'qualityCheckBandi':  return qualityCheckBandi(null, token);
    case 'verificaFontiBandi': return verificaFontiBandi();
    default:                   return { ok: false, error: 'azione non prevista: ' + fnName };
  }
}

/**
 * Diagnostica della guardia (lanciare dall'editor E dal browser anonimo):
 * dall'editor deve dare interno=true, da anonimo interno=false.
 * Non restituisce email: solo esiti booleani.
 */
function ocGuardiaDiagnosi() {
  var attivo = '', effettivo = '';
  try { attivo = Session.getActiveUser().getEmail(); } catch (e) {}
  try { effettivo = Session.getEffectiveUser().getEmail(); } catch (e) {}
  return {
    utenteAttivoPresente: !!attivo,
    proprietario: !!attivo && attivo === effettivo,
    interno: _ocSoloInterno_()
  };
}
