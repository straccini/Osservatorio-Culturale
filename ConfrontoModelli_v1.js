// ============================================================================
//  ConfrontoModelli_v1.js — passaggio a Haiku 5.5 con prova di confronto (v4.65.4)
// ----------------------------------------------------------------------------
//  · _claudeRichiesta_: punto unico che adatta le chiamate Haiku al nuovo
//    modello. Senza la property OC_MODELLO_VELOCE non cambia nulla.
//  · L'editoriale resta su Haiku 4.5 (una chiamata a settimana, testo pubblico).
//  · confrontoModelli: stesse notizie, stessi prompt di produzione (pertinenza e
//    tassonomia), due modelli. Scrive solo nel foglio ConfrontoModelli.
// ============================================================================

var OC_CLAUDE_MODEL_NUOVO = 'claude-haiku-5-5';
var OC_PROP_MODELLO = 'OC_MODELLO_VELOCE';
var OC_MODELLO_FORZATO = null;   // usato solo dal confronto
var OC_USO_MODELLO = null;       // contatore token, solo durante il confronto
// $ per milione di token [ingresso, uscita] — listino al 10/12/2026, richieste fino a 100k token
var OC_PREZZI_MODELLO = { 'claude-haiku-4-5-20251001': [1, 5], 'claude-haiku-5-5': [0.10, 0.50] };

/** Adatta una richiesta destinata al modello veloce. Le altre passano invariate. */
function _claudeRichiesta_(p) {
  if (!p || p.model !== OC_CLAUDE_MODEL) return p;
  var m = OC_MODELLO_FORZATO;
  if (!m) { try { m = PropertiesService.getScriptProperties().getProperty(OC_PROP_MODELLO); } catch (e) {} }
  if (m !== OC_CLAUDE_MODEL_NUOVO) return p;
  p.model = m;
  p.thinking = { type: 'disabled' };                 // 5.5 ragiona per default: qui no, come il 4.5
  p.max_tokens = Math.ceil(p.max_tokens * 1.35);     // stesso testo, circa 30% di token in più
  return p;
}

function _claudeUso_(body) {
  if (!OC_USO_MODELLO || !body || !body.usage) return;
  OC_USO_MODELLO.input += Number(body.usage.input_tokens || 0);
  OC_USO_MODELLO.output += Number(body.usage.output_tokens || 0);
}

/** 'nuovo' = le funzioni veloci su Haiku 5.5; 'attuale' = ritorno a 4.5. */
function modelloImposta(quale, token) {
  if (!_ocSoloInterno_(token)) return _ocVietato_('modelloImposta');
  var p = PropertiesService.getScriptProperties();
  if (quale === 'nuovo') p.setProperty(OC_PROP_MODELLO, OC_CLAUDE_MODEL_NUOVO);
  else p.deleteProperty(OC_PROP_MODELLO);
  return { ok: true, modelloVeloce: p.getProperty(OC_PROP_MODELLO) || OC_CLAUDE_MODEL };
}

/** Ultime n notizie non archiviate. */
function _cmCampione_(n) {
  var v = getMainSS().getSheetByName('Items').getDataRange().getValues(), h = v[0];
  var i = function (nome) { return h.indexOf(nome); }, out = [];
  for (var r = v.length - 1; r > 0 && out.length < n; r--) {
    var id = String(v[r][i('ID')] || ''), arch = String(v[r][i('Archiviato')]).toLowerCase() === 'true';
    if (!id || arch) continue;
    out.push({ id: id, key: id, tipo: 'news', titolo: String(v[r][i('Titolo')] || ''),
               fonte: String(v[r][i('Fonte')] || ''),
               testo: String(v[r][i('SommarioAI')] || v[r][i('Estratto')] || '') });
  }
  return out;
}

function _cmEsegui_(modello, campione, esempi) {
  OC_MODELLO_FORZATO = modello;
  OC_USO_MODELLO = { input: 0, output: 0 };
  var pert = {}, tax = {};
  try {
    for (var i = 0; i < campione.length; i += 15) {
      var lotto = campione.slice(i, i + 15);
      var a = _pertClaudeBatch_(lotto, esempi), b = _txClaudeBatch_(lotto);
      Object.keys(a).forEach(function (k) { pert[k] = a[k]; });
      Object.keys(b).forEach(function (k) { tax[k] = b[k]; });
    }
    var prezzo = OC_PREZZI_MODELLO[modello];
    return { pert: pert, tax: tax,
             dollari: (OC_USO_MODELLO.input * prezzo[0] + OC_USO_MODELLO.output * prezzo[1]) / 1e6 };
  } finally {
    OC_MODELLO_FORZATO = null;
    OC_USO_MODELLO = null;
  }
}

/**
 * Prova di confronto su n notizie (default 45). Non tocca Items.
 * Soglie proposte per il passaggio: stesso stato >= 90%, stessa tipologia >= 85%,
 * nessuna risposta mancante. La concordanza non misura la qualità: i casi
 * discordanti vanno letti nel foglio.
 */
function confrontoModelli(n, token) {
  if (!_ocSoloInterno_(token)) return _ocVietato_('confrontoModelli');
  var campione = _cmCampione_(n || 45);
  if (!campione.length) return { ok: false, error: 'nessuna notizia da confrontare' };
  var esempi = _pertEsempiPrompt_(), soglie = _pertSoglie_();
  var A = _cmEsegui_(OC_CLAUDE_MODEL, campione, esempi);
  var B = _cmEsegui_(OC_CLAUDE_MODEL_NUOVO, campione, esempi);
  if (!Object.keys(A.pert).length || !Object.keys(B.pert).length) {
    return { ok: false, error: 'uno dei due modelli non risponde (limite di spesa API?): nessun confronto. Risposte 4.5: '
             + Object.keys(A.pert).length + ', risposte 5.5: ' + Object.keys(B.pert).length };
  }
  var righe = [['ID', 'Titolo', 'Punteggio 4.5', 'Punteggio 5.5', 'Stato 4.5', 'Stato 5.5', 'Tipologia 4.5', 'Tipologia 5.5', 'Discorda', 'Motivo 4.5', 'Motivo 5.5']];
  var k = { nP: 0, stato: 0, scarto: 0, nT: 0, tip: 0, mancanti: 0 };
  campione.forEach(function (x) {
    var p = A.pert[x.id], q = B.pert[x.id], s = A.tax[x.id], t = B.tax[x.id];
    var sp = p ? _pertStatoDa_(p, soglie) : '', sq = q ? _pertStatoDa_(q, soglie) : '';
    var diff = [];
    if (p && q) { k.nP++; k.scarto += Math.abs(p.p - q.p); if (sp === sq) k.stato++; else diff.push('stato'); }
    if (s && t) { k.nT++; if (s.tipologia === t.tipologia) k.tip++; else diff.push('tipologia'); }
    if (!q || !t) { k.mancanti++; diff.push('manca 5.5'); }
    righe.push([x.id, x.titolo.substring(0, 200), p ? p.p : '', q ? q.p : '', sp, sq, s ? s.tipologia : '', t ? t.tipologia : '',
                diff.join(', '), p ? p.motivo : '', q ? q.motivo : '']);
  });
  var ss = getMainSS(), sh = ss.getSheetByName('ConfrontoModelli') || ss.insertSheet('ConfrontoModelli');
  sh.clearContents();
  // apostrofo: un testo che comincia con = + - @ non diventa formula
  righe = righe.map(function (r) { return r.map(function (c) { return typeof c === 'string' && /^[=+\-@]/.test(c) ? "'" + c : c; }); });
  sh.getRange(1, 1, righe.length, righe[0].length).setValues(righe);
  var perc = function (a, b) { return b ? Math.round(100 * a / b) : 0; };
  var esito = {
    ok: true, notizie: campione.length,
    stessoStato: perc(k.stato, k.nP) + '%', scartoMedioPunteggio: k.nP ? Math.round(k.scarto / k.nP) : null,
    stessaTipologia: perc(k.tip, k.nT) + '%', senzaRisposta55: k.mancanti,
    costo45: '$' + A.dollari.toFixed(4), costo55: '$' + B.dollari.toFixed(4),
    risparmio: A.dollari ? Math.round(100 * (1 - B.dollari / A.dollari)) + '%' : 'n.d.',
    superaSoglie: perc(k.stato, k.nP) >= 90 && perc(k.tip, k.nT) >= 85 && k.mancanti === 0,
    dettaglio: 'foglio ConfrontoModelli'
  };
  Logger.log('[confrontoModelli] ' + JSON.stringify(esito));
  return esito;
}
