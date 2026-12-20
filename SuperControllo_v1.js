/**
 * ============================================================================
 *  SuperControllo_v1.js — Super controllo settimanale (SOLA LETTURA)
 * ============================================================================
 *  Versione: v4.61.6 — 2026-12-08
 *  Autore: Claude per Silvano Straccini / Sinopia
 *
 *  Una sola funzione pubblica, da eseguire dall'editor GAS:
 *    superControlloSettimana()
 *
 *  Che cosa fa: fotografa le attività automatiche della settimana e i loro
 *  risultati, in quattro sezioni leggibili anche da chi non è tecnico:
 *    1. PIANIFICATORE — trigger, dispatcher, job (attivi / sospesi), proprietà
 *    2. FONTI         — salute del RegistroFonti per categoria + fonti bandi
 *    3. RISULTATI     — contenuti nuovi giorno per giorno negli ultimi 7 giorni
 *    4. ALLARMI       — frasi brevi su ciò che non va
 *
 *  REGOLE RISPETTATE (CLAUDE.md, «Regole per i job pianificati»):
 *   - SOLA LETTURA: nessuna scrittura su fogli, proprietà o trigger, nessuna
 *     email, nessun Telegram, nessuna chiamata di rete (niente UrlFetchApp).
 *   - Si leggono solo le colonne necessarie con getRange(2, col, n, 1), mai
 *     getDataRange sui fogli grandi; sui fogli lunghi solo le ultime 3000 righe.
 *   - Il tempo si misura con ocTempoRimanenteMs() (CronDispatcher.js).
 *   - Ogni sezione è in un try/catch separato: se una fallisce le altre
 *     proseguono e la sezione riporta «errore: messaggio».
 *   - Le pause dei feed si leggono con _fasPause_() (lettura pura): NON si usa
 *     _fasFeedInPausa_(url), che cancella le pause scadute (scrive la property).
 *   - Nell'oggetto restituito non ci sono Date: tutte le date sono testo
 *     (Utilities.formatDate, Europe/Rome).
 * ============================================================================
 */

var SCS_TZ = 'Europe/Rome';
var SCS_GIORNI = 7;                 // finestra dei risultati
var SCS_MAX_RIGHE = 3000;           // sui fogli lunghi si leggono solo le ultime N righe
var SCS_SILENTE_GIORNI = 30;        // fonte «silente»: nessun contenuto da oltre 30 giorni
var SCS_FAIL_SOGLIA = 3;            // fonte «in errore»: FailConsecutivi >= 3
var SCS_TEMPO_MINIMO_MS = 60000;    // sotto questo margine le sezioni restanti si saltano

// Job una tantum ancora nello schedule (regola 8) e la property che segna «fatto».
// Ricavate dal codice: AccessiControllo_v1.js, ocAccessiPrimoAvvio (OC_ACCESSI_AVVIATO)
// e ocPrivacyStoriciUnaTantum (OC_PRIV_STORICI_FATTO).
var SCS_UNA_TANTUM = {
  ocAccessiPrimoAvvio: 'OC_ACCESSI_AVVIATO',
  ocPrivacyStoriciUnaTantum: 'OC_PRIV_STORICI_FATTO'
};

// Trigger autonomi noti e voluti (CLAUDE.md, «Trigger automatici»).
var SCS_TRIGGER_NOTI = { keepWarmPing: true, kb_ingestAll_: true };

// ----------------------------------------------------------------------------
// FUNZIONE PUBBLICA
// ----------------------------------------------------------------------------
function superControlloSettimana() {
  if (typeof _ocSoloInterno_ === 'function' && !_ocSoloInterno_()) return _ocVietato_('superControlloSettimana');

  var adesso = new Date();
  var esito = {
    versione: 'v4.61.6',
    generato: _scsData_(adesso, 'dd/MM/yyyy HH:mm'),
    fusoOrario: SCS_TZ,
    riassunto: [],
    pianificatore: null,
    fonti: null,
    risultati: null,
    allarmi: []
  };
  var allarmi = esito.allarmi;

  // 1. PIANIFICATORE
  try {
    esito.pianificatore = _scsPianificatore_(allarmi);
  } catch (e) {
    esito.pianificatore = { esito: 'errore: ' + e.message };
    allarmi.push('Sezione pianificatore non leggibile: ' + e.message);
  }

  // 2. FONTI
  if (_scsTempoOk_()) {
    try {
      esito.fonti = _scsFonti_(allarmi);
    } catch (e2) {
      esito.fonti = { esito: 'errore: ' + e2.message };
      allarmi.push('Sezione fonti non leggibile: ' + e2.message);
    }
  } else {
    esito.fonti = { esito: 'saltata: tempo di esecuzione quasi esaurito' };
  }

  // 3. RISULTATI
  if (_scsTempoOk_()) {
    try {
      esito.risultati = _scsRisultati_(adesso, allarmi);
    } catch (e3) {
      esito.risultati = { esito: 'errore: ' + e3.message };
      allarmi.push('Sezione risultati non leggibile: ' + e3.message);
    }
  } else {
    esito.risultati = { esito: 'saltata: tempo di esecuzione quasi esaurito' };
  }

  // 4. ALLARMI + RIASSUNTO (la sezione allarmi è già stata riempita dalle altre)
  try {
    esito.riassunto = _scsRiassunto_(esito);
  } catch (e4) {
    esito.riassunto = ['Riassunto non disponibile: ' + e4.message];
  }

  // Log: prima il riassunto in italiano, poi il dettaglio completo
  var testo = ['SUPER CONTROLLO DELLA SETTIMANA — ' + esito.generato, ''];
  esito.riassunto.forEach(function (r) { testo.push('• ' + r); });
  testo.push('');
  testo.push(allarmi.length ? 'ALLARMI (' + allarmi.length + '):' : 'ALLARMI: nessuno.');
  allarmi.forEach(function (a) { testo.push('  ! ' + a); });
  Logger.log(testo.join('\n'));
  Logger.log(JSON.stringify(esito, null, 2));
  return esito;
}

// ----------------------------------------------------------------------------
// 1. PIANIFICATORE
// ----------------------------------------------------------------------------
function _scsPianificatore_(allarmi) {
  var out = { esito: 'ok', trigger: null, dispatcher: null, job: [], unaTantum: [], proprieta: {} };
  var props = PropertiesService.getScriptProperties();

  // 1a. Trigger del progetto
  var dispatcherN = 0, autonomi = [];
  var sched = (typeof _ocCronSchedule_ === 'function') ? _ocCronSchedule_() : [];
  var inSchedule = {};
  sched.forEach(function (t) { if (t && t.fn) inSchedule[t.fn] = true; });
  var modificano = (typeof OC_JOB_MODIFICANO_CONTENUTI !== 'undefined') ? OC_JOB_MODIFICANO_CONTENUTI : {};
  try {
    ScriptApp.getProjectTriggers().forEach(function (t) {
      var fn = String(t.getHandlerFunction());
      var tipo = String(t.getEventType());
      if (fn === 'ocCronDispatch') { dispatcherN++; return; }
      var nota = SCS_TRIGGER_NOTI[fn] ? 'trigger autonomo noto'
        : (modificano[fn] ? 'trigger autonomo che MODIFICA contenuti: NON rispetta la sospensione'
        : (inSchedule[fn] ? 'trigger autonomo di un job già nel dispatcher: gira due volte'
        : 'trigger autonomo fuori dal dispatcher'));
      autonomi.push({ funzione: fn, tipo: tipo, nota: nota });
    });
    out.trigger = { totale: dispatcherN + autonomi.length, dispatcher: dispatcherN, autonomi: autonomi };
  } catch (eT) {
    out.trigger = { errore: eT.message };
  }
  if (out.trigger && !out.trigger.errore) {
    if (dispatcherN === 0) allarmi.push('Nessun trigger ocCronDispatch: i job pianificati non girano.');
    if (dispatcherN > 1) allarmi.push('Trigger ocCronDispatch duplicato (' + dispatcherN + '): i job rischiano di partire due volte.');
    var perFn = {};
    autonomi.forEach(function (a) { perFn[a.funzione] = (perFn[a.funzione] || 0) + 1; });
    Object.keys(perFn).forEach(function (fn) {
      if (SCS_TRIGGER_NOTI[fn]) return;
      allarmi.push('Trigger autonomo ' + fn + (perFn[fn] > 1 ? ' (' + perFn[fn] + ' trigger)' : '') + ' fuori dal dispatcher' +
        (modificano[fn] ? ': modifica contenuti e ignora la sospensione' : (inSchedule[fn] ? ': il job è anche nel dispatcher' : '')) + '.');
    });
  }

  // 1b. Dispatcher: ultimo giro e job pendenti
  var last = props.getProperty('OC_CRON_LAST') || '';
  var disp = { ultimoGiro: last || '—', oreDaUltimoGiro: null, pendenti: null };
  var mLast = /^(\d{4})(\d{2})(\d{2})-(\d{2})$/.exec(last);
  if (mLast) {
    var ultimoMs = _scsMsDaStampRoma_(mLast);
    disp.oreDaUltimoGiro = Math.round((Date.now() - ultimoMs) / 360000) / 10;
    if (disp.oreDaUltimoGiro > 2) allarmi.push('Il dispatcher non gira da ' + disp.oreDaUltimoGiro + ' ore (ultimo giro ' + last + ').');
  } else if (dispatcherN > 0) {
    allarmi.push('OC_CRON_LAST assente: il dispatcher non risulta mai partito.');
  }
  var pend = (typeof _ocCronPendentiLeggi_ === 'function') ? _ocCronPendentiLeggi_() : null;
  if (pend) {
    disp.pendenti = {
      esecuzione: String(pend.stamp || ''),
      inCorso: String(pend.inCorso || ''),
      lista: (pend.lista || []).map(function (x) {
        return { fn: String(x && x.fn || ''), dal: (x && x.t) ? _scsData_(new Date(Number(x.t)), 'dd/MM HH:mm') : '' };
      })
    };
    if (pend.inCorso) allarmi.push('Job interrotto in pendenti: ' + pend.inCorso + ' (esecuzione ' + pend.stamp + ') ha superato i 6 minuti.');
    var altri = disp.pendenti.lista.filter(function (x) { return x.fn && x.fn !== pend.inCorso; });
    if (altri.length) allarmi.push('Job rinviati in attesa di recupero: ' + altri.map(function (x) { return x.fn; }).join(', ') + '.');
  } else {
    disp.pendenti = 'nessuno';
  }
  out.dispatcher = disp;

  // 1c. Job dello schedule con stato effettivo (stesso calcolo di ocCronDispatch)
  var sospesiGen = (typeof _ocAgentiSospesi_ === 'function') ? _ocAgentiSospesi_() : true;
  var visti = {};
  sched.forEach(function (t) {
    if (!t || !t.fn) return;
    var sospeso = !!(modificano[t.fn] && sospesiGen &&
      !((typeof _ocJobAbilitato_ === 'function') && _ocJobAbilitato_(t.fn)));
    var esiste = _scsFunzioneEsiste_(t.fn);
    out.job.push({
      fn: t.fn,
      quando: _scsQuando_(t),
      stato: sospeso ? 'sospeso' : 'attivo',
      funzioneTrovata: esiste,
      descrizione: String(t.desc || '')
    });
    if (visti[t.fn]) return;           // gli allarmi una volta sola per funzione
    visti[t.fn] = true;
    if (sospeso) allarmi.push('Job ' + t.fn + ' sospeso (modifica contenuti; OC_AGENTI_SOSPESI attivo e non in OC_JOB_ABILITATI).');
    if (!esiste) allarmi.push('Job ' + t.fn + ' nello schedule ma la funzione non esiste nel codice.');
  });

  // 1d. Job una tantum ancora in schedule (regola 8)
  Object.keys(SCS_UNA_TANTUM).forEach(function (fn) {
    var chiave = SCS_UNA_TANTUM[fn];
    var val = props.getProperty(chiave);
    var ancora = !!inSchedule[fn];
    out.unaTantum.push({ fn: fn, ancoraInSchedule: ancora, propertyFatto: chiave, fatto: !!val, valore: val ? String(val) : '' });
    if (ancora && val) allarmi.push('Job una tantum ' + fn + ' già eseguito (' + chiave + ') ma ancora nello schedule ogni ora: va tolto (regola 8).');
  });

  // 1e. Proprietà utili (solo valori di configurazione, mai chiavi o segreti)
  var vSosp = props.getProperty('OC_AGENTI_SOSPESI');
  var vAbil = props.getProperty('OC_JOB_ABILITATI');
  var vReg = props.getProperty('USE_REGISTRO_FONTI');
  var vGate = props.getProperty('OC_GATE_ATTIVO');
  out.proprieta = {
    OC_AGENTI_SOSPESI: { valore: vSosp === null ? '(non impostata)' : vSosp,
      significato: sospesiGen ? 'agenti che modificano i contenuti SOSPESI (vale anche se la property manca)' : 'agenti riattivati' },
    OC_JOB_ABILITATI: { valore: vAbil === null ? '(non impostata)' : vAbil,
      significato: 'job che girano anche con la sospensione generale' },
    USE_REGISTRO_FONTI: { valore: vReg === null ? '(non impostata)' : vReg,
      significato: String(vReg) === 'true' ? 'gli scanner leggono e aggiornano il RegistroFonti'
        : 'gli scanner NON usano il RegistroFonti: i suoi esiti non si aggiornano' },
    OC_GATE_ATTIVO: { valore: vGate === null ? '(non impostata)' : vGate,
      significato: vGate === 'on' ? 'cancello di pubblicazione ACCESO' : 'cancello di pubblicazione spento' }
  };
  if (String(vReg) !== 'true') allarmi.push('USE_REGISTRO_FONTI non è "true": gli esiti delle fonti nel RegistroFonti non vengono aggiornati.');

  var nSosp = out.job.filter(function (j) { return j.stato === 'sospeso'; }).length;
  out.conteggi = { voci: out.job.length, attive: out.job.length - nSosp, sospese: nSosp };
  return out;
}

/** Descrizione leggibile di quando gira un job dello schedule. */
function _scsQuando_(t) {
  var ore = (t.ore && t.ore.length) ? t.ore : [Number(t.ora)];
  var oreTxt = ore.map(function (h) { return (h < 10 ? '0' : '') + h + ':00'; }).join(', ');
  if (t.tipo === 'hourly') {
    var n = Number(t.ore) || 6;
    return { tipo: 'hourly', testo: n === 1 ? 'ogni ora' : 'ogni ' + n + ' ore' };
  }
  if (t.tipo === 'weekly') {
    var g = (typeof _ocNomeGiorno_ === 'function') ? _ocNomeGiorno_(t.giorno) : String(t.giorno);
    return { tipo: 'weekly', giorno: g, ore: ore, testo: 'ogni ' + g + ' alle ' + oreTxt };
  }
  if (t.tipo === 'monthdays') {
    return { tipo: 'monthdays', giorniMese: t.giorniMese || [], ore: ore,
             testo: 'nei giorni ' + (t.giorniMese || []).join(', ') + ' del mese alle ' + oreTxt };
  }
  return { tipo: 'daily', ore: ore, testo: 'ogni giorno alle ' + oreTxt +
    (t.min ? ' (il dispatcher ignora i minuti: ' + t.min + ')' : '') };
}

// ----------------------------------------------------------------------------
// 2. FONTI
// ----------------------------------------------------------------------------
function _scsFonti_(allarmi) {
  var out = { esito: 'ok', registro: null, peggiori: [], pauseFeed: null, fontiBandi: null };
  var ss = getMainSS();

  // 2a. RegistroFonti (RegistroFonti.js: RF_SHEET, RF_HEADERS; lettura per nome di colonna)
  try {
    var nomeReg = (typeof RF_SHEET !== 'undefined') ? RF_SHEET : 'RegistroFonti';
    var sh = ss.getSheetByName(nomeReg);
    if (!sh) {
      out.registro = { esito: 'foglio ' + nomeReg + ' assente' };
      allarmi.push('Foglio ' + nomeReg + ' assente.');
    } else {
      out.registro = _scsRegistro_(sh, nomeReg, out, allarmi);
    }
  } catch (eR) {
    out.registro = { esito: 'errore: ' + eR.message };
  }

  // 2b. Pause dei feed delle fonti API (FontiApiStrutturate.js: OC_FAS_FEED_PAUSA)
  try {
    if (typeof _fasPause_ === 'function') {
      var m = _fasPause_(), ora = Date.now(), attive = [], scadute = 0;
      Object.keys(m || {}).forEach(function (u) {
        var p = m[u] || {};
        if (ora < Number(p.fino || 0)) {
          attive.push({ url: u, fino: _scsData_(new Date(Number(p.fino)), 'dd/MM/yyyy'), motivo: String(p.motivo || ''), dal: String(p.dal || '') });
        } else scadute++;
      });
      out.pauseFeed = { attive: attive, scaduteNonAncoraRipulite: scadute,
        nota: 'Lette con _fasPause_() senza toccare la property; le pause scadute vengono tolte dal prossimo giro di fasRunCompleto.' };
      if (attive.length) allarmi.push(attive.length + ' feed delle fonti API in pausa automatica (es. ' + attive[0].url + ').');
    } else {
      out.pauseFeed = { esito: 'funzione _fasPause_ non trovata' };
    }
  } catch (eP) {
    out.pauseFeed = { esito: 'errore: ' + eP.message };
  }

  // 2c. Registro delle fonti bandi (Bandi_v5.js: SH_FONTI_V5 = 'FontiBandi_v5', COL_F_HEADERS)
  try {
    var nomeFB = (typeof SH_FONTI_V5 !== 'undefined') ? SH_FONTI_V5 : 'FontiBandi_v5';
    var shB = ss.getSheetByName(nomeFB);
    if (!shB) {
      out.fontiBandi = { esito: 'foglio ' + nomeFB + ' assente' };
    } else {
      out.fontiBandi = _scsFontiBandi_(shB, nomeFB, allarmi);
    }
  } catch (eB) {
    out.fontiBandi = { esito: 'errore: ' + eB.message };
  }
  return out;
}

/**
 * Salute del RegistroFonti per categoria.
 * Come scrive gli esiti rfAggiornaScan (RegistroFonti.js) — serve per leggerli bene:
 *  - lo chiamano gli scanner tramite updateFeedSourceStats (FontiFeed.js) SOLO se
 *    USE_REGISTRO_FONTI = 'true';
 *  - news (scanSources): chiamato solo quando il feed restituisce voci, sempre con
 *    'OK' ed errore vuoto. Un feed news rotto NON aggiorna nulla: si riconosce da
 *    UltimaScan vecchia, non da UltimoEsito o FailConsecutivi;
 *  - podcast/video (scanPodcastDiretto): 'OK', 'EMPTY', 'HTTP_<codice>', 'NON_RSS',
 *    'ERROR'; con errore FailConsecutivi +1, con voci trovate torna a 0;
 *  - UltimoContenuto = data dell'ultima scansione con voci (non per forza nuove);
 *  - NRecord30gg nasce a 0 e nessuna funzione lo aggiorna: la somma resta 0.
 *  - le righe con Formato 'api' hanno scanner dedicati e non passano da qui:
 *    sono contate a parte e non generano allarmi.
 */
function _scsRegistro_(sh, nome, outFonti, allarmi) {
  var n = sh.getLastRow() - 1;
  if (n < 1) return { esito: 'ok', foglio: nome, righe: 0, perCategoria: {} };
  var h = _scsIntestazione_(sh);
  var col = function (k) { return h.indexOf(k) + 1; };
  var nomiCol = ['Categoria', 'Nome', 'URL_Feed', 'Formato', 'Stato', 'UltimaScan', 'UltimoEsito',
                 'UltimoContenuto', 'NRecord30gg', 'FailConsecutivi', 'UltimoErrore'];
  var C = {}, mancanti = [];
  nomiCol.forEach(function (k) {
    C[k] = col(k) > 0 ? _scsColonna_(sh, col(k), 2, n) : null;
    if (!C[k]) mancanti.push(k);
  });
  if (!C.Categoria || !C.Stato) return { esito: 'colonne Categoria/Stato assenti', foglio: nome, colonneMancanti: mancanti };

  var ora = Date.now(), per = {}, candidati = [];
  function v(k, i) { return C[k] ? C[k][i] : ''; }
  for (var i = 0; i < n; i++) {
    var cat = String(v('Categoria', i) || '?').trim().toLowerCase() || '?';
    if (!per[cat]) per[cat] = { attive: 0, attiveApi: 0, scansionate7gg: 0, maiScansionate: 0,
                                esitoNonOk: 0, valoriEsito: {}, fail3piu: 0, silenti: 0, sommaNRecord30gg: 0 };
    var P = per[cat];
    if (String(v('Stato', i)).trim().toLowerCase() !== 'attiva') continue;
    if (String(v('Formato', i)).trim().toLowerCase() === 'api') { P.attiveApi++; continue; }
    P.attive++;
    var eScan = _scsEtaGiorni_(v('UltimaScan', i), ora);
    var eCont = _scsEtaGiorni_(v('UltimoContenuto', i), ora);
    var esitoTxt = String(v('UltimoEsito', i) || '').trim();
    var fail = Number(v('FailConsecutivi', i) || 0) || 0;
    if (eScan === null) P.maiScansionate++;
    else if (eScan <= SCS_GIORNI) P.scansionate7gg++;
    if (esitoTxt && esitoTxt.toUpperCase() !== 'OK') {
      P.esitoNonOk++;
      P.valoriEsito[esitoTxt] = (P.valoriEsito[esitoTxt] || 0) + 1;
    }
    if (fail >= SCS_FAIL_SOGLIA) P.fail3piu++;
    var silente = (eCont === null || eCont > SCS_SILENTE_GIORNI);
    if (silente) P.silenti++;
    P.sommaNRecord30gg += Number(v('NRecord30gg', i) || 0) || 0;

    // punteggio «messa peggio»: errori consecutivi, esito, scansione vecchia, silenzio
    var punti = fail * 10 + (esitoTxt && esitoTxt.toUpperCase() !== 'OK' && esitoTxt.toUpperCase() !== 'EMPTY' ? 5 : 0) +
                (eScan === null ? 15 : Math.min(30, Math.floor(eScan))) + (silente ? 5 : 0);
    if (fail > 0 || silente || eScan === null || eScan > 3) {
      candidati.push({ punti: punti, categoria: cat, nome: String(v('Nome', i) || ''), url: String(v('URL_Feed', i) || ''),
        failConsecutivi: fail, ultimoEsito: esitoTxt, ultimaScan: _scsTestoData_(v('UltimaScan', i)),
        ultimoContenuto: _scsTestoData_(v('UltimoContenuto', i)),
        ultimoErrore: String(v('UltimoErrore', i) || '').substring(0, 120) });
    }
  }
  candidati.sort(function (a, b) { return b.punti - a.punti; });
  outFonti.peggiori = candidati.slice(0, 25).map(function (c) {
    return { categoria: c.categoria, Nome: c.nome, URL_Feed: c.url, FailConsecutivi: c.failConsecutivi,
             UltimoEsito: c.ultimoEsito, UltimaScan: c.ultimaScan, UltimoContenuto: c.ultimoContenuto, UltimoErrore: c.ultimoErrore };
  });

  // allarmi per categoria
  Object.keys(per).forEach(function (cat) {
    var P = per[cat];
    if (!P.attive) return;
    if (P.fail3piu) allarmi.push(P.fail3piu + ' fonti ' + cat + ' in errore da ' + SCS_FAIL_SOGLIA + '+ scansioni.');
    var nonScan = P.attive - P.scansionate7gg;
    if (nonScan > 0) allarmi.push(nonScan + ' fonti ' + cat + ' attive su ' + P.attive + ' non scansionate con successo negli ultimi ' + SCS_GIORNI + ' giorni' +
      (P.maiScansionate ? ' (' + P.maiScansionate + ' mai)' : '') + '.');
    if (P.silenti && P.silenti >= Math.ceil(P.attive / 2)) allarmi.push(P.silenti + ' fonti ' + cat + ' su ' + P.attive + ' silenti da oltre ' + SCS_SILENTE_GIORNI + ' giorni.');
  });

  return {
    esito: 'ok', foglio: nome, righe: n, colonneMancanti: mancanti, perCategoria: per,
    comeLeggere: 'news: un feed rotto non aggiorna il registro (UltimaScan resta vecchia); podcast/video: esiti OK, EMPTY, HTTP_<codice>, NON_RSS, ERROR. ' +
      'NRecord30gg non è aggiornato da nessuna funzione (resta 0). Le righe Formato=api sono contate in attiveApi e non valutate.'
  };
}

/** Fonti bandi (FontiBandi_v5): esiti scritti da _updateFonteStatoV5_ (Bandi_v5.js). */
function _scsFontiBandi_(sh, nome, allarmi) {
  var n = sh.getLastRow() - 1;
  if (n < 1) return { esito: 'ok', foglio: nome, righe: 0 };
  var h = _scsIntestazione_(sh);
  var F = (typeof COL_F !== 'undefined') ? COL_F : {};
  function c(nomeCol, fallback) { var j = h.indexOf(nomeCol); return j >= 0 ? j + 1 : (fallback || 0); }
  var cAtt = c('Attiva', F.ATTIVA), cScan = c('UltimaScan', F.ULTIMA_SCANSIONE), cEs = c('UltimoEsito', F.ULTIMO_ESITO),
      cFail = c('FailConsecutivi', F.FAIL_CONSECUTIVI), cErr = c('UltimoErrore', F.ULTIMO_ERRORE),
      cNome = c('Nome', F.NOME), cUrl = c('URL', F.URL);
  if (!cAtt || !cScan || !cEs) return { esito: 'colonne di stato assenti: controllo non possibile', foglio: nome };
  var att = _scsColonna_(sh, cAtt, 2, n), scan = _scsColonna_(sh, cScan, 2, n), es = _scsColonna_(sh, cEs, 2, n),
      fail = cFail ? _scsColonna_(sh, cFail, 2, n) : null, err = cErr ? _scsColonna_(sh, cErr, 2, n) : null,
      nomi = cNome ? _scsColonna_(sh, cNome, 2, n) : null, url = cUrl ? _scsColonna_(sh, cUrl, 2, n) : null;
  var ora = Date.now();
  var r = { esito: 'ok', foglio: nome, righe: n, attive: 0, scansionate7gg: 0, maiScansionate: 0, esitoNonOk: 0,
            valoriEsito: {}, fail3piuAttive: 0, autoDisattivateDopoErrori: 0, peggiori: [],
            comeLeggere: 'Esiti: OK, HTTP_ERR, EMPTY, PARSE_ERR, NETWORK, DISABLED. Dopo ' + SCS_FAIL_SOGLIA +
              ' errori consecutivi la fonte si disattiva da sola (Attiva=false).' };
  var cand = [];
  for (var i = 0; i < n; i++) {
    var attiva = (att[i] === true || String(att[i]).toUpperCase() === 'TRUE');
    var f = fail ? (Number(fail[i] || 0) || 0) : 0;
    if (!attiva) { if (f >= SCS_FAIL_SOGLIA) r.autoDisattivateDopoErrori++; continue; }
    r.attive++;
    var e = _scsEtaGiorni_(scan[i], ora), t = String(es[i] || '').trim();
    if (e === null) r.maiScansionate++; else if (e <= SCS_GIORNI) r.scansionate7gg++;
    if (t && t.toUpperCase() !== 'OK') { r.esitoNonOk++; r.valoriEsito[t] = (r.valoriEsito[t] || 0) + 1; }
    if (f >= SCS_FAIL_SOGLIA) r.fail3piuAttive++;
    if (f > 0 || e === null || e > SCS_GIORNI) {
      cand.push({ punti: f * 10 + (e === null ? 15 : Math.min(30, Math.floor(e))),
        Nome: nomi ? String(nomi[i] || '') : '', URL: url ? String(url[i] || '') : '', FailConsecutivi: f,
        UltimoEsito: t, UltimaScan: _scsTestoData_(scan[i]), UltimoErrore: err ? String(err[i] || '').substring(0, 120) : '' });
    }
  }
  cand.sort(function (a, b) { return b.punti - a.punti; });
  r.peggiori = cand.slice(0, 10).map(function (x) { delete x.punti; return x; });
  var nonScan = r.attive - r.scansionate7gg;
  if (nonScan > 0) allarmi.push(nonScan + ' fonti bandi attive su ' + r.attive + ' non scansionate negli ultimi ' + SCS_GIORNI + ' giorni.');
  if (r.fail3piuAttive) allarmi.push(r.fail3piuAttive + ' fonti bandi attive in errore da ' + SCS_FAIL_SOGLIA + '+ scansioni.');
  return r;
}

// ----------------------------------------------------------------------------
// 3. RISULTATI — contenuti nuovi giorno per giorno
// ----------------------------------------------------------------------------
function _scsRisultati_(adesso, allarmi) {
  var S = (typeof SH !== 'undefined' && SH) ? SH : {};
  var F = [
    // nome reale del foglio e colonna data d'inserimento, ricavati dal codice (vedi rapporto)
    { chiave: 'news', etichetta: 'news', foglio: S.ITEMS || 'Items', colonna: 'DataAcquisizione', ripiego: 14, attesa: 'giornaliera' },
    { chiave: 'bandi', etichetta: 'bandi', foglio: (typeof SH_BANDI_V5 !== 'undefined') ? SH_BANDI_V5 : 'Bandi_v5',
      colonna: 'DataRilevamento', ripiego: (typeof COL_B !== 'undefined' && COL_B.DATA_RILEVAMENTO) || 3, attesa: 'giornaliera' },
    { chiave: 'podcastVideo', etichetta: 'podcast e video', foglio: S.PODCAST || 'Podcast', colonna: 'DataRilevamento', ripiego: 2, attesa: 'giornaliera' },
    { chiave: 'pubblicazioni', etichetta: 'pubblicazioni', foglio: S.LIBRI || 'Pubblicazioni', colonna: 'DataAggiunta', ripiego: 11, attesa: 'settimanale' },
    { chiave: 'editoria', etichetta: 'editoria', foglio: (typeof API_SHEET_EDITORIA !== 'undefined') ? API_SHEET_EDITORIA : 'Editoria',
      colonna: 'DataRilevamento', ripiego: 8, attesa: 'settimanale' },
    { chiave: 'norme', etichetta: 'norme', foglio: (typeof SH_NORME !== 'undefined') ? SH_NORME : 'Norme', colonna: 'DataAggiunta', ripiego: 7, attesa: 'settimanale' }
  ];

  // i 7 giorni: oggi e i 6 precedenti, in ordine dal più vecchio
  var giorni = [];
  for (var g = SCS_GIORNI - 1; g >= 0; g--) giorni.push(_scsData_(new Date(adesso.getTime() - g * 86400000), 'yyyy-MM-dd'));
  var oggi = giorni[giorni.length - 1];

  var ss = getMainSS();
  var out = { esito: 'ok', giorni: giorni, nota: 'Il giorno di oggi è parziale.', fogli: {} };
  F.forEach(function (f) {
    if (!_scsTempoOk_()) { out.fogli[f.chiave] = { esito: 'saltato: tempo quasi esaurito' }; return; }
    try {
      out.fogli[f.chiave] = _scsContaFoglio_(ss, f, giorni, allarmi, oggi);
    } catch (e) {
      out.fogli[f.chiave] = { foglio: f.foglio, esito: 'errore: ' + e.message };
    }
  });
  return out;
}

function _scsContaFoglio_(ss, f, giorni, allarmi, oggi) {
  var sh = ss.getSheetByName(f.foglio);
  if (!sh) {
    allarmi.push('Foglio ' + f.foglio + ' (' + f.etichetta + ') assente.');
    return { foglio: f.foglio, esito: 'foglio assente' };
  }
  var last = sh.getLastRow();
  var h = _scsIntestazione_(sh);
  var j = h.indexOf(f.colonna);
  var col = j >= 0 ? j + 1 : f.ripiego;
  var r = { foglio: f.foglio, colonna: j >= 0 ? f.colonna : ('colonna ' + col + ' (intestazione "' + f.colonna + '" non trovata)'),
            righeTotali: Math.max(0, last - 1), righeLette: 0, perGiorno: {}, totale7gg: 0, giorniAZero: [], dateNonLeggibili: 0, esito: 'ok' };
  giorni.forEach(function (d) { r.perGiorno[d] = 0; });
  if (last < 2) {
    r.giorniAZero = giorni.slice();
  } else {
    var inizio = Math.max(2, last - SCS_MAX_RIGHE + 1);
    var n = last - inizio + 1;
    r.righeLette = n;
    var vals = _scsColonna_(sh, col, inizio, n);
    var primaChiave = null;
    for (var i = 0; i < vals.length; i++) {
      if (vals[i] === '' || vals[i] === null) continue;
      var k = _scsChiaveGiorno_(vals[i]);
      if (!k) { r.dateNonLeggibili++; continue; }
      if (primaChiave === null) primaChiave = k;
      if (r.perGiorno.hasOwnProperty(k)) { r.perGiorno[k]++; r.totale7gg++; }
    }
    // se anche la prima riga letta è dentro la finestra, 3000 righe non bastano e il conteggio è per difetto
    if (inizio > 2 && primaChiave && primaChiave >= giorni[0]) r.avviso = 'le ultime ' + SCS_MAX_RIGHE + ' righe non coprono tutta la settimana: conteggi per difetto';
    giorni.forEach(function (d) { if (!r.perGiorno[d]) r.giorniAZero.push(d); });
  }

  // allarmi: giorni consecutivi a zero contati dai giorni completi (ieri e prima)
  if (f.attesa === 'giornaliera') {
    var serie = 0;
    for (var q = giorni.length - 2; q >= 0; q--) { if (r.perGiorno[giorni[q]]) break; serie++; }
    if (serie >= 1) allarmi.push('Nessun contenuto nuovo in ' + f.etichetta + ' da ' + serie + (serie === 1 ? ' giorno' : ' giorni') + ' (foglio ' + f.foglio + ').');
  } else if (!r.totale7gg) {
    allarmi.push('Nessun contenuto nuovo in ' + f.etichetta + ' negli ultimi ' + SCS_GIORNI + ' giorni (foglio ' + f.foglio + ').');
  }
  if (r.dateNonLeggibili > 0 && r.dateNonLeggibili >= r.righeLette / 2) {
    allarmi.push('Foglio ' + f.foglio + ': ' + r.dateNonLeggibili + ' date non leggibili nella colonna ' + r.colonna + '.');
  }
  return r;
}

// ----------------------------------------------------------------------------
// RIASSUNTO in italiano
// ----------------------------------------------------------------------------
function _scsRiassunto_(e) {
  var r = [];
  var P = e.pianificatore || {};
  if (P.esito === 'ok') {
    var trig = P.trigger || {};
    r.push('Pianificatore: ' + (trig.dispatcher ? 'dispatcher attivo' : 'dispatcher ASSENTE') +
      (P.dispatcher ? ', ultimo giro ' + P.dispatcher.ultimoGiro : '') +
      '; trigger autonomi: ' + ((trig.autonomi || []).map(function (a) { return a.funzione; }).join(', ') || 'nessuno') + '.');
    if (P.conteggi) r.push('Job in programma: ' + P.conteggi.voci + ' voci, ' + P.conteggi.attive + ' attive e ' + P.conteggi.sospese + ' sospese.');
  } else r.push('Pianificatore: ' + (P.esito || 'non letto') + '.');

  var Fo = e.fonti || {};
  if (Fo.esito === 'ok' && Fo.registro && Fo.registro.perCategoria) {
    var pc = Fo.registro.perCategoria;
    var parti = Object.keys(pc).filter(function (c) { return pc[c].attive; }).map(function (c) {
      return c + ' ' + pc[c].scansionate7gg + '/' + pc[c].attive + ' scansionate' + (pc[c].fail3piu ? ', ' + pc[c].fail3piu + ' in errore' : '');
    });
    r.push('Fonti (RegistroFonti, ultimi 7 giorni): ' + (parti.join('; ') || 'nessuna fonte attiva') + '.');
    if (Fo.fontiBandi && Fo.fontiBandi.attive !== undefined) {
      r.push('Fonti bandi: ' + Fo.fontiBandi.scansionate7gg + '/' + Fo.fontiBandi.attive + ' scansionate, ' + Fo.fontiBandi.fail3piuAttive + ' in errore.');
    }
  } else r.push('Fonti: ' + (Fo.esito || 'non lette') + '.');

  var R = e.risultati || {};
  if (R.esito === 'ok') {
    var righe = Object.keys(R.fogli || {}).map(function (k) {
      var x = R.fogli[k];
      if (x.totale7gg === undefined) return k + ' ' + x.esito;
      return k + ' ' + x.totale7gg + (x.giorniAZero.length ? ' (' + x.giorniAZero.length + ' giorni a zero)' : '');
    });
    r.push('Contenuti nuovi negli ultimi 7 giorni: ' + righe.join('; ') + '.');
  } else r.push('Risultati: ' + (R.esito || 'non letti') + '.');

  r.push(e.allarmi.length ? 'Allarmi: ' + e.allarmi.length + ' (elenco qui sotto).' : 'Nessun allarme.');
  return r;
}

// ----------------------------------------------------------------------------
// Utilità (sola lettura)
// ----------------------------------------------------------------------------

/** true se resta abbastanza tempo per una sezione (ocTempoRimanenteMs, CronDispatcher.js). */
function _scsTempoOk_() {
  if (typeof ocTempoRimanenteMs !== 'function') return true;
  return ocTempoRimanenteMs() > SCS_TEMPO_MINIMO_MS;
}

/** Intestazione del foglio (riga 1), ripulita. */
function _scsIntestazione_(sh) {
  var nc = Math.max(1, sh.getLastColumn());
  return sh.getRange(1, 1, 1, nc).getValues()[0].map(function (x) { return String(x || '').trim(); });
}

/** Una sola colonna, come array piatto (getRange(riga, col, n, 1)). */
function _scsColonna_(sh, col, riga, n) {
  if (!col || n < 1) return [];
  return sh.getRange(riga, col, n, 1).getValues().map(function (r) { return r[0]; });
}

function _scsData_(d, formato) {
  return Utilities.formatDate(d, SCS_TZ, formato);
}

/** Data della cella in testo dd/MM/yyyy HH:mm, '' se vuota o illeggibile. */
function _scsTestoData_(x) {
  var d = _scsADate_(x);
  return d ? _scsData_(d, 'dd/MM/yyyy HH:mm') : (x ? String(x) : '');
}

/** Età in giorni di una cella data, null se vuota o illeggibile. */
function _scsEtaGiorni_(x, ora) {
  var d = _scsADate_(x);
  return d ? (ora - d.getTime()) / 86400000 : null;
}

var SCS_MESI = { gen: 1, feb: 2, mar: 3, apr: 4, mag: 5, giu: 6, lug: 7, ago: 8, set: 9, ott: 10, nov: 11, dic: 12 };

/** Converte una cella in Date (Date, 'yyyy-MM-dd', 'dd/MM/yyyy', '8 dic 2026' di formatDate). */
function _scsADate_(x) {
  if (x === null || x === undefined || x === '') return null;
  if (x instanceof Date) return isNaN(x.getTime()) ? null : x;
  if (typeof x === 'number') return null;
  var k = _scsChiaveGiorno_(x);
  if (k) return new Date(k + 'T12:00:00Z');
  var d = new Date(String(x));
  return isNaN(d.getTime()) ? null : d;
}

/**
 * Chiave del giorno 'yyyy-MM-dd' in Europe/Rome.
 * Formati che si trovano nei fogli (ricavati dal codice):
 *  - Date (Bandi_v5, Podcast, Pubblicazioni, Norme: new Date());
 *  - '8 dic 2026' (Items.DataAcquisizione: formatDate in Codice.js), che Sheets
 *    può anche aver trasformato in Date;
 *  - 'yyyy-MM-dd' (Editoria e TED: api_oggi_ in ApiConnettori.js);
 *  - 'dd/MM/yyyy' per sicurezza.
 */
function _scsChiaveGiorno_(x) {
  if (x instanceof Date) return isNaN(x.getTime()) ? '' : _scsData_(x, 'yyyy-MM-dd');
  var s = String(x || '').trim();
  if (!s) return '';
  var p2 = function (n) { n = Number(n); return (n < 10 ? '0' : '') + n; };
  var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return m[1] + '-' + m[2] + '-' + m[3];
  m = /^(\d{1,2})\s+([a-z]{3})[a-z]*\.?\s+(\d{4})/i.exec(s);
  if (m && SCS_MESI[m[2].toLowerCase()]) return m[3] + '-' + p2(SCS_MESI[m[2].toLowerCase()]) + '-' + p2(m[1]);
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(s);
  if (m) return m[3] + '-' + p2(m[2]) + '-' + p2(m[1]);
  var d = new Date(s);
  return isNaN(d.getTime()) ? '' : _scsData_(d, 'yyyy-MM-dd');
}

/** Millisecondi dell'ora di OC_CRON_LAST (yyyyMMdd-HH, ora di Roma), con correzione del fuso. */
function _scsMsDaStampRoma_(m) {
  var utc = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), 0, 0);
  // scarto tra Roma e UTC in quel momento (es. +0100 / +0200)
  var z = _scsData_(new Date(utc), 'Z');
  var mz = /^([+-])(\d{2})(\d{2})$/.exec(String(z || ''));
  var scarto = mz ? (mz[1] === '-' ? -1 : 1) * (Number(mz[2]) * 60 + Number(mz[3])) * 60000 : 0;
  return utc - scarto;
}

/** true se nel progetto esiste una funzione globale con questo nome. */
function _scsFunzioneEsiste_(nome) {
  try {
    var g = (typeof globalThis !== 'undefined') ? globalThis : this;
    return typeof g[nome] === 'function';
  } catch (e) { return false; }
}
