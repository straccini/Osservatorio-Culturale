/**
 * IgieneBandi.js — v4.30.0 (20/10/2026)
 * ============================================================================
 * Igiene quotidiana dei bandi SENZA intelligenza artificiale e SENZA cancellazioni:
 *   1. cleanupBandiV5Scaduti(0)   → StatoRecord='archiviato' per i bandi con scadenza passata
 *   2. bcvPuliziaCanaleNews()     → archivia i record entrati da fonti di natura "news"
 *   3. bcvAzzeraScadenzeFalse()   → scadenze ≤ data di rilevamento: solo conteggio finché OC_IGIENE_SCADENZE_FALSE≠on
 * Tutte le azioni sono reversibili: l'archiviazione scrive DataArchiviazione, l'azzeramento
 * annota la data precedente in Note. La cancellazione fisica resta a bcvPurgeArchiviati (sasRun, sospeso).
 *
 * Schedulazione: CronDispatcher daily ore 03 (fuori dalla lista OC_JOB_MODIFICANO_CONTENUTI).
 * Interruttore:  script property OC_IGIENE_BANDI = off → il job non scrive nulla.
 * Anteprima:     ?k=…&op=igieneBandiDry  (dryRun: nessuna scrittura)
 *
 * PipelineLog — foglio di tracciamento dei job della pipeline fonti → bandi
 * (una riga per esecuzione: data, job, esito, riepilogo JSON). Letto da ?op=pipelineLog.
 * ============================================================================
 */

var OC_PIPELINE_LOG_SHEET = 'PipelineLog';

function _ocIgieneAttiva_() {
  try { return PropertiesService.getScriptProperties().getProperty('OC_IGIENE_BANDI') !== 'off'; } catch (e) { return true; }
}

function ocIgieneBandi(opts) {
  opts = opts || {};
  var dry = !!opts.dryRun;
  var t0 = Date.now();
  var rep = { ok: true, dryRun: dry, inizio: new Date().toISOString() };
  if (!dry && !_ocIgieneAttiva_()) {
    rep.saltato = 'OC_IGIENE_BANDI=off';
    _ocPipelineLog_('ocIgieneBandi', rep);
    return rep;
  }
  try {
    // 1. scaduti → archiviato (nessuna anteprima disponibile nella funzione esistente)
    if (dry) rep.scaduti = { dryRun: true, nota: 'cleanupBandiV5Scaduti non ha anteprima: in esecuzione reale archivia i bandi con scadenza passata' };
    else rep.scaduti = (typeof cleanupBandiV5Scaduti === 'function') ? cleanupBandiV5Scaduti(0) : { ok: false, error: 'cleanupBandiV5Scaduti assente' };
    // 2. record entrati da fonti news
    rep.recordDaFontiNews = (typeof bcvPuliziaCanaleNews === 'function') ? bcvPuliziaCanaleNews({ dryRun: dry }) : { ok: false, error: 'bcvPuliziaCanaleNews assente' };
    // 3. scadenze false — SOLO CONTEGGIO finché OC_IGIENE_SCADENZE_FALSE non è 'on':
    //    azzerare la scadenza fa riemergere nella pagina Bandi record oggi nascosti come
    //    "scaduti" (atti di concessione, determine): prima va verificato il campione.
    var _azzeraOn = false;
    try { _azzeraOn = PropertiesService.getScriptProperties().getProperty('OC_IGIENE_SCADENZE_FALSE') === 'on'; } catch (eP) {}
    rep.scadenzeFalse = (typeof bcvAzzeraScadenzeFalse === 'function') ? bcvAzzeraScadenzeFalse({ dryRun: dry || !_azzeraOn }) : { ok: false, error: 'bcvAzzeraScadenzeFalse assente' };
    if (!_azzeraOn) rep.scadenzeFalse.nota = 'solo conteggio: attivare con OC_IGIENE_SCADENZE_FALSE=on';
    // cache Home: dopo le scritture i contatori cambiano
    if (!dry) { try { CacheService.getScriptCache().remove('oc_hp_v6'); } catch (eC) {} }
  } catch (e) {
    rep.ok = false; rep.errore = e.message;
  }
  rep.durataMs = Date.now() - t0;
  Logger.log('[ocIgieneBandi] ' + JSON.stringify(_ocPipelineRiassunto_(rep)));
  if (!dry) _ocPipelineLog_('ocIgieneBandi', rep);
  return rep;
}

/** Riduce un report alle sole cifre (per il log). */
function _ocPipelineRiassunto_(rep) {
  var out = {};
  Object.keys(rep || {}).forEach(function (k) {
    var v = rep[k];
    if (v === null || v === undefined) return;
    if (typeof v === 'object') {
      var sub = {};
      Object.keys(v).forEach(function (j) { if (typeof v[j] === 'number' || typeof v[j] === 'boolean') sub[j] = v[j]; if (j === 'error' || j === 'errore') sub[j] = String(v[j]).substring(0, 120); });
      out[k] = sub;
    } else if (typeof v === 'number' || typeof v === 'boolean') out[k] = v;
    else out[k] = String(v).substring(0, 120);
  });
  return out;
}

/** Appende una riga al foglio PipelineLog (lo crea alla prima esecuzione). Mai bloccante. */
function _ocPipelineLog_(job, rep) {
  try {
    var ss = (typeof getMainSS === 'function') ? getMainSS() : SpreadsheetApp.getActiveSpreadsheet();
    var sh = ss.getSheetByName(OC_PIPELINE_LOG_SHEET);
    if (!sh) {
      sh = ss.insertSheet(OC_PIPELINE_LOG_SHEET);
      sh.getRange(1, 1, 1, 5).setValues([['Data', 'Job', 'Esito', 'Riepilogo', 'DurataMs']]).setFontWeight('bold');
      sh.setFrozenRows(1);
    }
    var esito = (rep && rep.ok === false) ? 'ERRORE' : ((rep && rep.saltato) ? 'SALTATO' : 'OK');
    sh.appendRow([new Date(), String(job || ''), esito, JSON.stringify(_ocPipelineRiassunto_(rep)).substring(0, 4000), Number(rep && rep.durataMs) || '']);
    // il foglio non cresce all'infinito: oltre 3000 righe si tolgono le più vecchie
    var lr = sh.getLastRow();
    if (lr > 3000) sh.deleteRows(2, lr - 3000);
  } catch (e) { Logger.log('[PipelineLog] ' + e.message); }
}

/** Ultime n righe del PipelineLog (sola lettura, per ?op=pipelineLog). */
function ocPipelineLogUltimi(n) {
  n = Math.max(1, Math.min(200, Number(n) || 30));
  var ss = (typeof getMainSS === 'function') ? getMainSS() : SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(OC_PIPELINE_LOG_SHEET);
  if (!sh || sh.getLastRow() < 2) return { ok: true, righe: [] };
  var lr = sh.getLastRow(), da = Math.max(2, lr - n + 1);
  var vals = sh.getRange(da, 1, lr - da + 1, 5).getValues();
  return { ok: true, righe: vals.reverse().map(function (r) {
    return { data: (r[0] instanceof Date) ? Utilities.formatDate(r[0], 'Europe/Rome', 'dd/MM/yyyy HH:mm') : String(r[0]), job: r[1], esito: r[2], riepilogo: r[3], durataMs: r[4] };
  }) };
}
