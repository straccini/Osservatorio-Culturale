/**
 * Ingest.js — v4.31.0 (20/10/2026) — INGRESSO UNICO dei bandi in Bandi_v5
 * ============================================================================
 * Fase B della pipeline fonti → bandi (tools/qa/Flusso-Fonti-Bandi-OCS-2026-10-20.pdf).
 *
 * PRIMA: otto funzioni scrivevano righe in Bandi_v5 con appendRow, ciascuna con il
 * proprio dedup (URL, titolo, fingerprint titolo+URL) e il gate di contenuto
 * applicato solo in due casi. ORA ogni canale costruisce la riga come faceva
 * (schema COL_B) e la consegna a ingestAppendRiga(), che da sola:
 *   1. applica il gate di contenuto (bandoIngressoValido_) — tranne inserimento manuale;
 *   2. calcola l'impronta "fp2:" (titolo + ente + scadenza) e scarta i doppioni
 *      per URL normalizzato O per impronta, qualunque sia il canale di provenienza;
 *   3. completa i campi di ciclo di vita (DataRilevamento, StatoRecord, Status);
 *   4. scrive la riga e tiene i contatori per canale;
 *   5. a fine corsa (ingestChiudi) annota tutto nel foglio PipelineLog.
 *
 * Canali serviti: RSS (ScannerRssSpecializzato), FAS (TED/PNRR/OpenCoesione/CKAN/BDNCP/
 * SEDIA/Lombardia/GU 4ª serie), AGR (regioni), GAL, V5 (scanFontiTutte, manuale), MANUALE (UI).
 *
 * Interruttore: script property OC_INGEST_V2 = off → ingestAppendRiga torna a un
 * semplice appendRow (comportamento precedente), senza gate né impronta.
 * Diagnostica: ?k=…&op=ingestStato (contatori dell'esecuzione corrente e indice dedup).
 * ============================================================================
 */

var OC_INGEST_PROP = 'OC_INGEST_V2';
var _ingestIndice_ = null;       // { url: {}, fp: {}, righe: n } — costruito una volta per esecuzione
var _ingestContatori_ = {};      // per canale: { ricevuti, scritti, scartatiGate, duplicatiUrl, duplicatiFp, errori }

function ingestAttivo_() {
  try { return PropertiesService.getScriptProperties().getProperty(OC_INGEST_PROP) !== 'off'; } catch (e) { return true; }
}

/** URL normalizzato per il confronto: minuscolo, senza schema/www, senza utm_*, senza slash finale. */
function ingestUrlChiave_(u) {
  u = String(u || '').trim().toLowerCase();
  if (!u) return '';
  u = u.replace(/^https?:\/\//, '').replace(/^www\./, '');
  u = u.replace(/[?&](utm_[a-z]+|fbclid|gclid)=[^&#]*/g, '').replace(/[?&]$/, '');
  u = u.replace(/#.*$/, '').replace(/\/+$/, '');
  return u;
}

/** Impronta di contenuto: titolo + ente + scadenza (ISO) normalizzati, SHA-256 esadecimale, prefisso fp2. */
function ingestFingerprint_(titolo, ente, scadenza) {
  var norm = function (s) { return String(s || '').toLowerCase().replace(/[^a-z0-9àèéìòù]+/g, ' ').trim(); };
  var sc = '';
  if (scadenza instanceof Date && !isNaN(scadenza.getTime())) sc = Utilities.formatDate(scadenza, 'Europe/Rome', 'yyyy-MM-dd');
  else if (scadenza) { var d = new Date(scadenza); if (!isNaN(d.getTime())) sc = Utilities.formatDate(d, 'Europe/Rome', 'yyyy-MM-dd'); }
  var base = norm(titolo).substring(0, 160) + '|' + norm(ente).substring(0, 60) + '|' + sc;
  var dig = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, base, Utilities.Charset.UTF_8);
  return 'fp2:' + dig.map(function (b) { var h = (b < 0 ? b + 256 : b).toString(16); return h.length === 1 ? '0' + h : h; }).join('').substring(0, 32);
}

/** Indice dedup (URL + impronta) letto UNA volta per esecuzione dal foglio. */
function ingestIndice_(sh) {
  if (_ingestIndice_) return _ingestIndice_;
  var idx = { url: {}, fp: {}, righe: 0 };
  try {
    var lr = sh.getLastRow();
    if (lr >= 2) {
      var nCol = Math.max(COL_B.URL_BANDO, COL_B.FINGERPRINT);
      var vals = sh.getRange(2, 1, lr - 1, nCol).getValues();
      for (var r = 0; r < vals.length; r++) {
        var u = ingestUrlChiave_(vals[r][COL_B.URL_BANDO - 1]);
        if (u) idx.url[u] = true;
        var f = String(vals[r][COL_B.FINGERPRINT - 1] || '');
        if (f) idx.fp[f] = true;
        idx.righe++;
      }
    }
  } catch (e) { Logger.log('[ingest] indice: ' + e.message); }
  _ingestIndice_ = idx;
  return idx;
}

function ingestContatore_(canale) {
  canale = String(canale || 'ALTRO');
  if (!_ingestContatori_[canale]) _ingestContatori_[canale] = { ricevuti: 0, scritti: 0, scartatiGate: 0, duplicatiUrl: 0, duplicatiFp: 0, errori: 0 };
  return _ingestContatori_[canale];
}

/**
 * Scrive una riga (schema COL_B) in Bandi_v5 passando da gate e dedup.
 * @param {Sheet}  sh    foglio Bandi_v5
 * @param {Array}  riga  array già costruito dal canale (indici COL_B)
 * @param {Object} ctx   { canale, fonteId, fonteNome, senzaGate }
 * @return {Object} { ok, motivo } — ok=true solo se la riga è stata scritta
 */
function ingestAppendRiga(sh, riga, ctx) {
  ctx = ctx || {};
  var c = ingestContatore_(ctx.canale);
  c.ricevuti++;
  if (!ingestAttivo_()) { sh.appendRow(riga); c.scritti++; return { ok: true, motivo: 'legacy' }; }
  try {
    var titolo = String(riga[COL_B.TITOLO - 1] || '');
    var ente = String(riga[COL_B.ENTE - 1] || '');
    var url = String(riga[COL_B.URL_BANDO - 1] || '');
    var scad = riga[COL_B.SCADENZA - 1];

    // 1. gate di contenuto (non per l'inserimento manuale dalla UI)
    if (!ctx.senzaGate && typeof bandoIngressoValido_ === 'function' &&
        !bandoIngressoValido_({ titolo: titolo, sommario: String(riga[COL_B.SOMMARIO - 1] || ''), ente: ente })) {
      c.scartatiGate++;
      return { ok: false, motivo: 'gate' };
    }
    // 2. dedup per URL e per impronta, qualunque sia il canale
    var idx = ingestIndice_(sh);
    var uk = ingestUrlChiave_(url);
    if (uk && idx.url[uk]) { c.duplicatiUrl++; return { ok: false, motivo: 'duplicato_url' }; }
    var fp = ingestFingerprint_(titolo, ente, scad);
    if (idx.fp[fp]) { c.duplicatiFp++; return { ok: false, motivo: 'duplicato_fp' }; }
    if (!riga[COL_B.FINGERPRINT - 1]) riga[COL_B.FINGERPRINT - 1] = fp;
    // 3. campi di ciclo di vita
    if (!riga[COL_B.DATA_RILEVAMENTO - 1]) riga[COL_B.DATA_RILEVAMENTO - 1] = new Date();
    if (!riga[COL_B.STATO_RECORD - 1]) riga[COL_B.STATO_RECORD - 1] = 'attivo';
    if (!riga[COL_B.STATUS - 1]) riga[COL_B.STATUS - 1] = 'Nuovo';
    if (!riga[COL_B.FONTE_ID - 1] && ctx.fonteId) riga[COL_B.FONTE_ID - 1] = String(ctx.fonteId);
    if (!riga[COL_B.FONTE_NOME - 1] && ctx.fonteNome) riga[COL_B.FONTE_NOME - 1] = String(ctx.fonteNome);
    // 4. scrittura
    sh.appendRow(riga);
    if (uk) idx.url[uk] = true;
    idx.fp[fp] = true;
    idx.righe++;
    c.scritti++;
    return { ok: true, motivo: 'scritto' };
  } catch (e) {
    c.errori++;
    Logger.log('[ingest] ' + (ctx.canale || '') + ': ' + e.message);
    return { ok: false, motivo: 'errore: ' + e.message };
  }
}

/**
 * Chiude la corsa di un canale: scrive i contatori nel PipelineLog e li azzera.
 * Da chiamare alla fine di ogni entry-point schedulato (dopo il report del canale).
 * @param {string} canale  RSS | FAS | AGR | GAL | V5
 * @param {Object} [extra] cifre del report del canale da allegare (solo numeri/booleani)
 */
function ingestChiudi(canale, extra) {
  var c = _ingestContatori_[canale];
  var rep = { ok: true, canale: canale, ingestV2: ingestAttivo_() };
  if (c) { Object.keys(c).forEach(function (k) { rep[k] = c[k]; }); }
  if (extra) { Object.keys(extra).forEach(function (k) { if (typeof extra[k] === 'number' || typeof extra[k] === 'boolean') rep[k] = extra[k]; }); }
  if (typeof _ocPipelineLog_ === 'function') _ocPipelineLog_('ingest:' + canale, rep);
  delete _ingestContatori_[canale];
  if (c && c.scritti > 0) { try { CacheService.getScriptCache().remove('oc_hp_v6'); } catch (eC) {} } // la Home vede subito i nuovi
  return rep;
}

/** Stato per la diagnostica (?op=ingestStato). */
function ingestStato() {
  return { attivo: ingestAttivo_(), interruttore: OC_INGEST_PROP + '=off per disattivare',
           contatoriCorrenti: _ingestContatori_, indiceCaricato: !!_ingestIndice_, righeIndicizzate: _ingestIndice_ ? _ingestIndice_.righe : 0 };
}
