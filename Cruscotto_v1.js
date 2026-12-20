/**
 * ============================================================================
 *  Cruscotto_v1.js — Cruscotto attività del super admin (v4.62.0, 2026-12-08)
 * ============================================================================
 *  Decisioni di Silvano (08/12/2026):
 *   1. Aggiornamento: ogni sera alle 22 una «foto» della giornata salvata nel
 *      foglio CruscottoStorico (8 settimane), più il pulsante «Aggiorna ora».
 *   2. Intervieni: SOLO azioni reversibili, con anteprima, conferma e registro
 *      (foglio CruscottoInterventi). Niente viene cancellato.
 *   3. Messaggi: un solo messaggio serale (Telegram + email) con 3-5 allarmi e
 *      il link al cruscotto. I riepiloghi di routine del giorno confluiscono
 *      qui (_ocMsgRoutine_); gli avvisi urgenti restano immediati.
 *      Interruttore: property OC_MSG_UNICO = 'off' torna ai messaggi di prima.
 *
 *  Dati: superControlloSettimana() (SuperControllo_v1.js, sola lettura) +
 *  foglio RegistroCron (una riga per giro del dispatcher, CronDispatcher.js).
 *
 *  Funzioni chiamate dal browser (solo super admin, verificato lato server):
 *    cruscottoLeggi(token)                  ultima foto + storico + interventi
 *    cruscottoAggiornaOra(token)            rifà la foto subito
 *    cruscottoAnteprima(token, azione)      descrive l'azione, non scrive
 *    cruscottoEsegui(token, azione, conferma)
 *    cruscottoAnnulla(token, idIntervento)  rimette com'era
 *  Job: cruscottoFotoSerale (dispatcher, ogni giorno alle 22).
 *  Nessuna funzione restituisce oggetti Date (regola v4.60.3).
 * ============================================================================
 */

var CRU_STORICO = 'CruscottoStorico';
var CRU_STORICO_HEADERS = ['Data', 'Generato', 'Semaforo', 'NAllarmi', 'Riepilogo', 'Foto'];
var CRU_INTERVENTI = 'CruscottoInterventi';
var CRU_INTERVENTI_HEADERS = ['ID', 'Quando', 'Azione', 'Oggetto', 'Prima', 'Dopo', 'Esito', 'Annullamento', 'Annullato'];
var CRU_GIORNI_STORICO = 56;          // 8 settimane
var CRU_PAUSE_KEY = 'OC_CRU_PAUSE';   // pause a tempo delle fonti: { chiave: {registro,url,fino,prima} }
var CRU_BUFFER_KEY = 'OC_MSG_BUFFER'; // righe di routine del giorno per il messaggio serale
var CRU_MAX_CELLA = 48000;            // limite pratico di una cella di Sheets (50.000)
var CRU_TZ = 'Europe/Rome';

// Job che il pulsante «Rilancia» o «Scansione» può far partire (elenco chiuso)
var CRU_SCANSIONI = {
  news: { fn: 'scanSources', etichetta: 'scansione delle news' },
  bandi: { fn: 'bandiRssScanRotazione', etichetta: 'scansione RSS dei bandi' },
  podcastVideo: { fn: 'scanPodcastBisettimanale', etichetta: 'scansione di podcast e video' }
};

// ----------------------------------------------------------------------------
// Accesso
// ----------------------------------------------------------------------------
function _cruEmailSuper_() {
  return String((typeof OC_SUPER_ADMIN_EMAIL !== 'undefined') ? OC_SUPER_ADMIN_EMAIL : '').toLowerCase().trim();
}

/** true solo per il super admin (sessione) o per il proprietario dello script (editor). */
function _cruSuper_(token) {
  try { if (typeof _ocContestoProprietario_ === 'function' && _ocContestoProprietario_()) return true; } catch (e) {}
  var em = (typeof _ocEmailDaSessione_ === 'function') ? _ocEmailDaSessione_(token) : '';
  return !!em && !!_cruEmailSuper_() && em === _cruEmailSuper_();
}

function _cruOra_(formato) { return Utilities.formatDate(new Date(), CRU_TZ, formato || 'dd/MM/yyyy HH:mm'); }

/**
 * Pulsante «Progettazione AI» del menu admin: restituisce gli indirizzi della
 * piattaforma (Progetti Sinopia). Solo admin. L'indirizzo condiviso si cambia
 * con la proprietà OC_PROGETTAZIONE_URL, senza toccare il codice.
 */
var OC_PROGETTAZIONE_URL_PREDEF = 'https://claude.ai/artifact/CAiBHdJduP65rVcwFmX3rU';
var OC_PROGETTAZIONE_LOCALE = 'http://127.0.0.1:8765';
function progettazioneLink(token) {
  if (!_ocSoloInterno_(token)) return _ocVietato_('progettazioneLink');
  var u = '';
  try { u = String(PropertiesService.getScriptProperties().getProperty('OC_PROGETTAZIONE_URL') || '').trim(); } catch (e) {}
  if (!/^https:\/\//i.test(u)) u = OC_PROGETTAZIONE_URL_PREDEF;
  return { ok: true, condivisa: u, locale: OC_PROGETTAZIONE_LOCALE };
}

function _cruFoglio_(nome, headers) {
  var ss = getMainSS();
  var sh = ss.getSheetByName(nome);
  if (!sh) {
    sh = ss.insertSheet(nome);
    sh.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  return sh;
}

// ----------------------------------------------------------------------------
// 1. LETTURA PER IL BROWSER
// ----------------------------------------------------------------------------
/** Il browser chiede se mostrare la scheda «Attività» (non rivela altro). */
function cruscottoVisibile(token) {
  return { visibile: _cruSuper_(token) };
}

function cruscottoLeggi(token) {
  if (!_cruSuper_(token)) return _ocVietato_('cruscottoLeggi');
  var out = { ok: true, foto: null, storico: [], interventi: [], pause: [], msgUnico: _ocMsgUnicoAttivo_(), versione: (typeof OC_VERSION !== 'undefined' ? OC_VERSION : '') };
  try {
    var sh = getMainSS().getSheetByName(CRU_STORICO);
    if (sh && sh.getLastRow() >= 2) {
      var n = sh.getLastRow() - 1, da = Math.max(2, sh.getLastRow() - CRU_GIORNI_STORICO + 1);
      var righe = sh.getRange(da, 1, sh.getLastRow() - da + 1, 5).getValues();
      out.storico = righe.map(function (r) {
        var riep = {}; try { riep = JSON.parse(String(r[4] || '{}')); } catch (e) {}
        return { data: _cruTesto_(r[0]), generato: _cruTesto_(r[1]), semaforo: String(r[2] || ''), nAllarmi: Number(r[3]) || 0, riepilogo: riep };
      });
      var ultima = sh.getRange(sh.getLastRow(), 6).getValue();
      try { out.foto = JSON.parse(String(ultima || 'null')); } catch (e) { out.foto = null; out.erroreFoto = 'foto illeggibile'; }
      out.righeStorico = n;
    }
  } catch (e) { out.erroreStorico = e.message; }
  try { out.interventi = _cruInterventiRecenti_(20); } catch (e) { out.erroreInterventi = e.message; }
  try {
    var p = _cruPause_();
    out.pause = Object.keys(p).map(function (k) { return { registro: p[k].registro, url: p[k].url, nome: p[k].nome || '', fino: _cruTesto_(new Date(Number(p[k].fino))) }; });
  } catch (e) {}
  return out;
}

function cruscottoAggiornaOra(token) {
  if (!_cruSuper_(token)) return _ocVietato_('cruscottoAggiornaOra');
  var foto = _cruCostruisci_();
  _cruSalvaFoto_(foto);
  return cruscottoLeggi(token);
}

// ----------------------------------------------------------------------------
// 2. FOTO (snapshot)
// ----------------------------------------------------------------------------
function _cruCostruisci_() {
  if (typeof _ocSegnaFidata_ === 'function') _ocSegnaFidata_(); // il chiamante è già verificato
  var sc = (typeof superControlloSettimana === 'function') ? superControlloSettimana() : { allarmi: ['superControlloSettimana assente'] };
  var giri = {};
  try { giri = _cruGiri_(7); } catch (e) { giri = { esito: 'errore: ' + e.message }; }
  var allarmi = _cruAllarmi_(sc, giri);
  var sem = { pianificatore: 'verde', fonti: 'verde', risultati: 'verde' };
  allarmi.forEach(function (a) {
    if (!sem[a.sezione]) return;
    if (a.gravita === 'rosso') sem[a.sezione] = 'rosso';
    else if (a.gravita === 'giallo' && sem[a.sezione] === 'verde') sem[a.sezione] = 'giallo';
  });
  var gen = (sem.pianificatore === 'rosso' || sem.fonti === 'rosso' || sem.risultati === 'rosso') ? 'rosso'
          : ((sem.pianificatore === 'giallo' || sem.fonti === 'giallo' || sem.risultati === 'giallo') ? 'giallo' : 'verde');
  var P = sc.pianificatore || {};
  return {
    generato: _cruOra_(), data: _cruOra_('yyyy-MM-dd'),
    versione: (typeof OC_VERSION !== 'undefined' ? OC_VERSION : ''),
    semaforo: gen, semafori: sem,
    riassunto: sc.riassunto || [],
    pianificatore: {
      esito: P.esito || '', trigger: P.trigger || null, dispatcher: P.dispatcher || null,
      conteggi: P.conteggi || null, proprieta: P.proprieta || null, unaTantum: P.unaTantum || [],
      job: (P.job || []).map(function (j) { return { fn: j.fn, quando: (j.quando && j.quando.testo) || '', stato: j.stato, descrizione: String(j.descrizione || '').slice(0, 140) }; })
    },
    giri: giri,
    fonti: sc.fonti || null,
    risultati: sc.risultati || null,
    allarmi: allarmi,
    altreSegnalazioni: (sc.allarmi || []).slice(0, 60)
  };
}

function _cruSalvaFoto_(foto) {
  var sh = _cruFoglio_(CRU_STORICO, CRU_STORICO_HEADERS);
  var json = JSON.stringify(foto);
  if (json.length > CRU_MAX_CELLA) {           // alleggerisce le parti lunghe, mai gli allarmi
    var f2 = JSON.parse(json);
    if (f2.pianificatore) f2.pianificatore.job = [];
    f2.altreSegnalazioni = (f2.altreSegnalazioni || []).slice(0, 15);
    if (f2.fonti && f2.fonti.peggiori) f2.fonti.peggiori = f2.fonti.peggiori.slice(0, 10);
    f2.alleggerita = true;
    json = JSON.stringify(f2);
    if (json.length > CRU_MAX_CELLA) json = JSON.stringify({ generato: foto.generato, semaforo: foto.semaforo, semafori: foto.semafori, allarmi: foto.allarmi.slice(0, 30), riassunto: foto.riassunto, alleggerita: true });
  }
  var riep = { allarmiRossi: foto.allarmi.filter(function (a) { return a.gravita === 'rosso'; }).length, nuovi: {} };
  try {
    var fg = (foto.risultati && foto.risultati.fogli) || {};
    Object.keys(fg).forEach(function (k) { if (fg[k] && fg[k].totale7gg !== undefined) riep.nuovi[k] = fg[k].totale7gg; });
  } catch (e) {}
  sh.appendRow(["'" + foto.data, "'" + foto.generato, foto.semaforo, foto.allarmi.length, JSON.stringify(riep), json]);
}

/** Toglie le righe più vecchie di 8 settimane da storico e registro dei giri. */
function _cruPulisci_() {
  var ss = getMainSS(), esito = {};
  var limite = Utilities.formatDate(new Date(Date.now() - CRU_GIORNI_STORICO * 86400000), CRU_TZ, 'yyyyMMdd');
  [[CRU_STORICO, function (v) { return String(v).replace(/-/g, ''); }],
   [(typeof OC_CRON_REGISTRO_SHEET !== 'undefined' ? OC_CRON_REGISTRO_SHEET : 'RegistroCron'), function (v) { return String(v).slice(0, 8); }]
  ].forEach(function (x) {
    var sh = ss.getSheetByName(x[0]);
    if (!sh || sh.getLastRow() < 2) return;
    var col = sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues();
    var vecchie = 0;
    for (var i = 0; i < col.length; i++) { if (x[1](_cruTesto_(col[i][0])) < limite) vecchie++; else break; }
    if (vecchie > 0) sh.deleteRows(2, vecchie);   // righe di registro tecnico, non contenuti
    esito[x[0]] = vecchie;
  });
  return esito;
}

// ----------------------------------------------------------------------------
// 3. REGISTRO DEI GIRI (RegistroCron)
// ----------------------------------------------------------------------------
function _cruGiri_(giorni) {
  var nome = (typeof OC_CRON_REGISTRO_SHEET !== 'undefined') ? OC_CRON_REGISTRO_SHEET : 'RegistroCron';
  var sh = getMainSS().getSheetByName(nome);
  var out = { esito: 'ok', giri: 0, perGiorno: {}, perJob: {}, problemi: [] };
  if (!sh || sh.getLastRow() < 2) { out.esito = 'registro vuoto: si riempie dal primo giro dopo la pubblicazione'; return out; }
  var n = Math.min(sh.getLastRow() - 1, giorni * 24 + 24);
  var righe = sh.getRange(sh.getLastRow() - n + 1, 1, n, 8).getValues();
  var dal = Utilities.formatDate(new Date(Date.now() - giorni * 86400000), CRU_TZ, 'yyyyMMdd-HH');
  var adesso = Date.now();
  righe.forEach(function (r) {
    var stamp = _cruTesto_(r[0]);
    if (!stamp || stamp < dal) return;
    out.giri++;
    var g = stamp.slice(0, 4) + '-' + stamp.slice(4, 6) + '-' + stamp.slice(6, 8);
    var G = out.perGiorno[g] || (out.perGiorno[g] = { giri: 0, eseguiti: 0, falliti: 0, rinviati: 0, interrotti: 0, durataMax: 0 });
    G.giri++;
    var lista = function (x) { return String(x || '').split(' ; ').map(function (s) { return s.trim(); }).filter(String); };
    var es = lista(r[1]), fa = lista(r[2]), ri = lista(r[4]), interr = String(r[6] || '').trim();
    G.eseguiti += es.length; G.falliti += fa.length; G.rinviati += ri.length; if (interr) G.interrotti++;
    G.durataMax = Math.max(G.durataMax, Number(r[7]) || 0);
    var ora = stamp.slice(9, 11) + ':00 del ' + stamp.slice(6, 8) + '/' + stamp.slice(4, 6);
    es.forEach(function (fn) { out.perJob[fn] = { ultimo: ora, esito: 'ok', stamp: stamp }; });
    ri.forEach(function (fn) { out.perJob[fn] = { ultimo: ora, esito: 'rinviato', stamp: stamp }; });
    fa.forEach(function (x) {
      var i = x.indexOf(':'), fn = i > 0 ? x.slice(0, i) : x, err = i > 0 ? x.slice(i + 1).trim() : '';
      out.perJob[fn] = { ultimo: ora, esito: 'fallito', errore: err.slice(0, 160), stamp: stamp };
      out.problemi.push({ tipo: 'fallito', fn: fn, quando: ora, stamp: stamp, errore: err.slice(0, 160) });
    });
    if (interr) {
      out.perJob[interr] = { ultimo: ora, esito: 'interrotto', stamp: stamp };
      out.problemi.push({ tipo: 'interrotto', fn: interr, quando: ora, stamp: stamp });
    }
  });
  out.problemi = out.problemi.slice(-40);
  return out;
}

// ----------------------------------------------------------------------------
// 4. ALLARMI STRUTTURATI (con le azioni del pulsante «Intervieni»)
// ----------------------------------------------------------------------------
// Job che producono ciascun tipo di contenuto (per la verifica dei «giorni a zero»)
var CRU_AREA_JOB = { news: 'scanSources', bandi: 'bandiRssScanRotazione', podcastVideo: 'scanPodcastBisettimanale',
                     pubblicazioni: 'pubDiscoveryScan', editoria: 'apiScanTutto', norme: 'normeAutoPopolaRun' };
var CRU_CAT_JOB = { news: 'scanSources', podcast: 'scanPodcastBisettimanale', video: 'scanPodcastBisettimanale' };
var CRU_VERIFICHE_RETE_MAX = 8;   // prove di rete per foto (fonti), sempre dentro il tempo rimasto

/**
 * Allarmi del cruscotto. Ogni allarme passa da una SECONDA VERIFICA prima di
 * essere mostrato (_cruApprofondisci_): cosa è stato ricontrollato, un'ipotesi
 * di soluzione e il pulsante consigliato (consigliata = indice in azioni, -1 se
 * serve un intervento nel codice). Gli allarmi già risolti scendono a «info».
 */
function _cruAllarmi_(sc, giri) {
  var A = [];
  function add(sezione, gravita, testo, azioni, dettaglio, meta) {
    A.push({ id: 'A' + (A.length + 1), sezione: sezione, gravita: gravita, testo: testo, azioni: azioni || [], dettaglio: dettaglio || '',
             meta: meta || {}, verifica: '', ipotesi: '', consigliata: -1 });
  }
  var P = sc.pianificatore || {};
  var sched = {};
  (P.job || []).forEach(function (j) { sched[j.fn] = j; });
  function azioneJob(fn, etichetta) {
    if (!fn || !sched[fn]) return null;
    if (sched[fn].stato === 'sospeso') return { tipo: 'jobRiattiva', fn: fn, etichetta: 'Riattiva ' + fn };
    return { tipo: 'jobRilancia', fn: fn, etichetta: etichetta || 'Rilancia ' + fn };
  }

  // Pianificatore: dispatcher
  var trig = P.trigger || {};
  if (trig.dispatcher === 0) add('pianificatore', 'rosso', 'Il pianificatore orario non è installato: nessun job automatico sta girando.', [], '', { tipo: 'dispatcherAssente' });
  if (trig.dispatcher > 1) add('pianificatore', 'giallo', 'Il pianificatore orario è installato ' + trig.dispatcher + ' volte: i job rischiano di partire due volte.', [], '', { tipo: 'dispatcherDoppio' });
  var D = P.dispatcher || {};
  if (D.oreDaUltimoGiro !== null && D.oreDaUltimoGiro > 2) add('pianificatore', 'rosso', 'Il pianificatore non gira da ' + D.oreDaUltimoGiro + ' ore.', [], '', { tipo: 'dispatcherFermo' });

  // Pianificatore: job falliti / interrotti nelle ultime 24 ore (dal registro dei giri)
  var ieri = Utilities.formatDate(new Date(Date.now() - 86400000), CRU_TZ, 'yyyyMMdd-HH');
  var visti = {};
  ((giri && giri.problemi) || []).slice().reverse().forEach(function (p) {
    if (p.stamp < ieri || visti[p.fn + p.tipo]) return;
    visti[p.fn + p.tipo] = true;
    if (p.tipo === 'interrotto') {
      add('pianificatore', 'rosso', 'Il job ' + p.fn + ' è stato interrotto alle ' + p.quando + ' perché ha superato i 6 minuti.', [], '', { tipo: 'jobInterrotto', fn: p.fn, stamp: p.stamp });
    } else {
      var az = [];
      if (sched[p.fn] && sched[p.fn].stato !== 'sospeso') az.push({ tipo: 'jobRilancia', fn: p.fn, etichetta: 'Rilancia ora' });
      add('pianificatore', 'rosso', 'Il job ' + p.fn + ' è fallito alle ' + p.quando + '.', az, p.errore || '', { tipo: 'jobFallito', fn: p.fn, stamp: p.stamp, errore: p.errore || '' });
    }
  });
  // Job rinviati in attesa di recupero
  var pend = D.pendenti && D.pendenti.lista ? D.pendenti.lista : [];
  pend.forEach(function (x) {
    if (!x.fn || x.fn === D.pendenti.inCorso || visti[x.fn + 'rinviato']) return;
    visti[x.fn + 'rinviato'] = true;
    add('pianificatore', 'giallo', 'Il job ' + x.fn + ' è stato rinviato per mancanza di tempo (dal ' + x.dal + ').',
        sched[x.fn] && sched[x.fn].stato !== 'sospeso' ? [{ tipo: 'jobRilancia', fn: x.fn, etichetta: 'Rilancia ora' }] : [], '', { tipo: 'jobRinviato', fn: x.fn });
  });
  // Job sospesi: un solo avviso informativo, con «Riattiva» per ciascuno
  var nomiSosp = {};
  (P.job || []).forEach(function (j) { if (j.stato === 'sospeso') nomiSosp[j.fn] = true; });
  var nS = Object.keys(nomiSosp).length;
  if (nS) {
    add('pianificatore', 'info', (nS === 1 ? '1 agente che modifica i contenuti è sospeso' : nS + ' agenti che modificano i contenuti sono sospesi') + ' per scelta (verifica del 13/10).',
        Object.keys(nomiSosp).map(function (fn) { return { tipo: 'jobRiattiva', fn: fn, etichetta: 'Riattiva ' + fn }; }), '', { tipo: 'sospesi' });
  }
  (P.unaTantum || []).forEach(function (u) {
    if (u.ancoraInSchedule && u.fatto) add('pianificatore', 'info', 'Il job una tantum ' + u.fn + ' è già stato eseguito ma gira ancora ogni ora a vuoto.', [], '', { tipo: 'unaTantum', fn: u.fn });
  });

  // Fonti del RegistroFonti messe peggio
  var Fo = sc.fonti || {};
  var nFonti = 0;
  (Fo.peggiori || []).forEach(function (f) {
    var fail = Number(f.FailConsecutivi) || 0, es = String(f.UltimoEsito || '').toUpperCase();
    var morta = /HTTP_(404|410)/.test(es);
    if (!(fail >= 3 || morta) || nFonti >= 10) return;
    nFonti++;
    add('fonti', morta || fail >= 5 ? 'rosso' : 'giallo',
        'Fonte ' + f.categoria + ' «' + (f.Nome || f.URL_Feed) + '»: ' + (es || 'errore') + ', ' + fail + ' errori di fila.',
        _cruAzioniFonte_('RF', f.URL_Feed, f.Nome), (f.UltimoErrore || '') + (f.UltimaScan ? ' · ultima scansione ' + f.UltimaScan : ''),
        { tipo: 'fonte', registro: 'RF', url: f.URL_Feed, esito: es });
  });
  var FB = Fo.fontiBandi || {};
  (FB.peggiori || []).slice(0, 5).forEach(function (f) {
    if ((Number(f.FailConsecutivi) || 0) < 3) return;
    add('fonti', 'giallo', 'Fonte bandi «' + (f.Nome || f.URL) + '»: ' + (f.UltimoEsito || 'errore') + ', ' + f.FailConsecutivi + ' errori di fila.',
        _cruAzioniFonte_('FB', f.URL, f.Nome), f.UltimoErrore || '', { tipo: 'fonte', registro: 'FB', url: f.URL, esito: String(f.UltimoEsito || '').toUpperCase() });
  });
  if (Fo.registro && Fo.registro.perCategoria) {
    var pc = Fo.registro.perCategoria;
    Object.keys(pc).forEach(function (c) {
      var x = pc[c];
      if (!x.attive) return;
      var non = x.attive - x.scansionate7gg;
      var azC = [];
      if (CRU_CAT_JOB[c]) { var aj = (c === 'news') ? { tipo: 'scansione', area: 'news', etichetta: 'Lancia la scansione delle news' } : { tipo: 'scansione', area: 'podcastVideo', etichetta: 'Lancia la scansione di podcast e video' }; azC.push(aj); }
      if (non > Math.max(3, x.attive * 0.3)) add('fonti', 'giallo', non + ' fonti ' + c + ' su ' + x.attive + ' non lette negli ultimi 7 giorni.', azC, '',
        { tipo: 'categoriaNonLetta', categoria: c, non: non, attive: x.attive });
    });
  }
  ((Fo.pauseFeed && Fo.pauseFeed.attive) || []).forEach(function (p) {
    add('fonti', 'info', 'Feed in pausa automatica fino al ' + p.fino + ': ' + p.url, [], p.motivo || '', { tipo: 'pausaFeed' });
  });

  // Risultati: giorni a zero
  var R = (sc.risultati && sc.risultati.fogli) || {};
  var giorniTot = (sc.risultati && sc.risultati.giorni) || [];
  Object.keys(R).forEach(function (k) {
    var r = R[k];
    if (!r || r.totale7gg === undefined) return;
    var etich = { news: 'news', bandi: 'bandi', podcastVideo: 'podcast e video', pubblicazioni: 'pubblicazioni', editoria: 'editoria', norme: 'norme' }[k] || k;
    var giornaliero = (k === 'news' || k === 'bandi' || k === 'podcastVideo');
    var serie = 0;
    for (var q = giorniTot.length - 2; q >= 0; q--) { if (r.perGiorno && r.perGiorno[giorniTot[q]]) break; serie++; }
    var az = [];
    if (CRU_SCANSIONI[k]) az.push({ tipo: 'scansione', area: k, etichetta: 'Lancia la ' + CRU_SCANSIONI[k].etichetta });
    else { var aj2 = azioneJob(CRU_AREA_JOB[k]); if (aj2) az.push(aj2); }
    var meta = { tipo: 'zero', area: k, etichetta: etich, serie: serie };
    if (giornaliero && serie >= 1) {
      add('risultati', (k === 'news' || serie >= 2) ? 'rosso' : 'giallo', 'Nessuna novità in ' + etich + ' da ' + serie + (serie === 1 ? ' giorno.' : ' giorni.'), az, '', meta);
    } else if (!giornaliero && !r.totale7gg) {
      add('risultati', 'giallo', 'Nessuna novità in ' + etich + ' negli ultimi 7 giorni.', az, '', meta);
    }
  });

  _cruApprofondisci_(A, sc, giri, sched);

  var ordine = { rosso: 0, giallo: 1, info: 2 };
  A.sort(function (a, b) { return ordine[a.gravita] - ordine[b.gravita]; });
  A.forEach(function (a) { delete a.meta; });
  return A;
}

// ----------------------------------------------------------------------------
// 4b. SECONDA VERIFICA E IPOTESI DI SOLUZIONE
// ----------------------------------------------------------------------------
function _cruTempoRete_() {
  return (typeof ocTempoRimanenteMs !== 'function') || ocTempoRimanenteMs() > 120000;
}

function _cruIndice_(a, tipo) {
  for (var i = 0; i < a.azioni.length; i++) if (a.azioni[i].tipo === tipo) return i;
  return -1;
}

/** Riduce un allarme a «risolto»: resta visibile come informazione. */
function _cruRisolto_(a, verifica) {
  a.gravita = 'info';
  a.testo = 'Risolto: ' + a.testo.charAt(0).toLowerCase() + a.testo.slice(1);
  a.verifica = verifica;
  a.ipotesi = 'Nessun intervento: si è sistemato da solo.';
  a.consigliata = -1;
}

function _cruApprofondisci_(A, sc, giri, sched) {
  var perJob = (giri && giri.perJob) || {};
  var registroGiovane = !giri || (giri.giri || 0) < 24;
  var props = (sc.pianificatore && sc.pianificatore.proprieta) || {};
  var usaRegistro = !props.USE_REGISTRO_FONTI || String(props.USE_REGISTRO_FONTI.valore) === 'true';
  var stato = { prove: 0 };
  function ultimo(fn) { var j = perJob[fn]; return j ? 'ultimo giro ' + j.ultimo + ': ' + ({ ok: 'riuscito', fallito: 'fallito', rinviato: 'rinviato', interrotto: 'interrotto' }[j.esito] || j.esito) : ''; }

  A.forEach(function (a) {
    var m = a.meta || {};
    try {
      switch (m.tipo) {
        case 'dispatcherAssente':
        case 'dispatcherFermo':
          a.verifica = 'Ultimo giro registrato: ' + ((sc.pianificatore && sc.pianificatore.dispatcher && sc.pianificatore.dispatcher.ultimoGiro) || 'nessuno') + '.';
          a.ipotesi = 'Il trigger orario è stato tolto o Google lo ha disattivato dopo errori ripetuti. Si reinstalla dall\'editor di Apps Script eseguendo ocCronSetup(false): da qui non è possibile, serve l\'editor.';
          break;
        case 'dispatcherDoppio':
          a.ipotesi = 'Dall\'editor eseguire ocCronSetup(false): toglie i doppioni e lascia un solo trigger orario.';
          break;
        case 'jobFallito': {
          var pj = perJob[m.fn];
          if (pj && pj.esito === 'ok' && pj.stamp > m.stamp) { _cruRisolto_(a, 'Il giro successivo (' + pj.ultimo + ') è andato a buon fine.'); break; }
          a.verifica = 'Nessun giro riuscito dopo l\'errore' + (pj ? ' (' + ultimo(m.fn) + ')' : '') + '. Errore: «' + String(m.errore || 'non registrato').slice(0, 120) + '».';
          var e = String(m.errore || '');
          if (/too many times|quota|Service invoked|limite giornaliero|Bandwidth/i.test(e)) {
            a.ipotesi = 'È finita una quota giornaliera di Google (email, chiamate di rete o servizio). Rilanciarlo ora fallirebbe di nuovo: la quota si azzera nella notte e il job riparte da solo.';
          } else if (/is not defined|non trovata|is not a function|Cannot read|undefined/i.test(e)) {
            a.ipotesi = 'È un errore nel codice, non un problema passeggero: un rilancio fallirebbe allo stesso modo. Va corretto il programma: chieda a Claude di guardare ' + m.fn + '.';
          } else if (/Exceeded maximum execution|Tempo|timed out|timeout/i.test(e)) {
            a.ipotesi = 'Il job ha finito il tempo. Rilanciato da solo, senza gli altri job della fascia, di solito ce la fa; se succede spesso va reso più corto.';
            a.consigliata = _cruIndice_(a, 'jobRilancia');
          } else if (/Address unavailable|DNS|Request failed|fetch|SSL|connessione|returned code 5/i.test(e)) {
            a.ipotesi = 'Un sito esterno non ha risposto. È quasi sempre passeggero: un rilancio adesso verifica se il sito è tornato.';
            a.consigliata = _cruIndice_(a, 'jobRilancia');
          } else {
            a.ipotesi = 'Errore non classificato. Un rilancio dice se si ripete: se fallisce di nuovo allo stesso modo serve una correzione nel codice.';
            a.consigliata = _cruIndice_(a, 'jobRilancia');
          }
          break;
        }
        case 'jobInterrotto': {
          var pi = perJob[m.fn];
          if (pi && pi.esito === 'ok' && pi.stamp > m.stamp) { _cruRisolto_(a, 'Al giro successivo (' + pi.ultimo + ') il job si è chiuso in tempo.'); break; }
          var durMax = 0;
          Object.keys((giri && giri.perGiorno) || {}).forEach(function (g) { durMax = Math.max(durMax, giri.perGiorno[g].durataMax || 0); });
          a.verifica = 'Non risulta un giro riuscito dopo l\'interruzione. Durata massima di un giro nella settimana: ' + durMax + ' s su 330 disponibili.';
          a.ipotesi = 'Il job, da solo o insieme agli altri della stessa ora, supera i 6 minuti. Rilanciarlo non serve: va spostato in un\'ora più libera o gli va fatto lavorare un lotto più piccolo. Chieda a Claude di farlo (regole 6 e 7).';
          break;
        }
        case 'jobRinviato': {
          var pr = perJob[m.fn];
          if (pr && pr.esito === 'ok') { _cruRisolto_(a, 'Il job è stato recuperato: ' + ultimo(m.fn) + '.'); break; }
          a.verifica = pr ? ultimo(m.fn) + '.' : 'Nel registro non c\'è ancora un giro riuscito.';
          a.ipotesi = 'La sua ora è troppo carica: il pianificatore lo riprende entro 3 ore. Se il recupero non arriva, un rilancio adesso lo fa girare da solo.';
          a.consigliata = _cruIndice_(a, 'jobRilancia');
          break;
        }
        case 'sospesi':
          a.ipotesi = 'È la sospensione decisa il 13/10 per verificare i contenuti esposti. Non serve intervenire: si riattiva un agente solo quando serve il suo lavoro (per esempio normeAutoPopolaRun per le norme).';
          break;
        case 'unaTantum':
          a.ipotesi = 'Costa poco ma occupa il pianificatore ogni ora. Va tolto dallo schedule nel codice: chieda a Claude (regola 8).';
          break;
        case 'pausaFeed':
          a.ipotesi = 'Pausa automatica dopo un errore: il feed viene ritentato alla scadenza. Nessun intervento.';
          break;
        case 'fonte':
          _cruVerificaFonte_(a, m, stato);
          break;
        case 'categoriaNonLetta': {
          var jc = CRU_CAT_JOB[m.categoria];
          if (!usaRegistro) {
            a.gravita = 'info';
            a.verifica = 'USE_REGISTRO_FONTI non è attivo: il RegistroFonti non viene aggiornato dagli scanner.';
            a.ipotesi = 'Il numero non è affidabile, non indica fonti rotte. Per avere il dato vero va attivata la proprietà USE_REGISTRO_FONTI=true.';
            break;
          }
          a.verifica = jc ? ('Lo scanner ' + jc + ': ' + (ultimo(jc) || 'nessun giro nel registro') + '.') : 'Nessuno scanner associato a questa categoria.';
          if (jc && perJob[jc] && perJob[jc].esito === 'ok') {
            a.ipotesi = 'Lo scanner gira, quindi queste fonti non danno voci nuove: feed spenti, spostati o che non pubblicano più.' +
              (m.categoria === 'news' ? ' Per le news un feed rotto non lascia errori, quindi va controllato l\'elenco in Impostazioni → Salute.' : '') +
              ' Un giro adesso aggiorna le date di lettura.';
          } else {
            a.ipotesi = 'Lo scanner non ha girato o è fallito: prima di guardare le fonti va fatto ripartire lui.';
          }
          a.consigliata = a.azioni.length ? 0 : -1;
          break;
        }
        case 'zero': {
          var jz = CRU_AREA_JOB[m.area], st = jz && sched[jz], pz = jz && perJob[jz];
          if (st && st.stato === 'sospeso') {
            a.verifica = 'Il job che produce le ' + m.etichetta + ' (' + jz + ') è tra gli agenti sospesi.';
            a.ipotesi = 'Le ' + m.etichetta + ' non arrivano perché l\'agente è fermo dal 13/10. Se le vuole di nuovo, va riattivato: il pulsante lo fa e si può annullare.';
            a.consigliata = _cruIndice_(a, 'jobRiattiva');
            break;
          }
          if (!jz || !st) { a.verifica = 'Nessun job del pianificatore associato.'; a.ipotesi = 'Va controllato a mano da dove arrivano questi contenuti.'; break; }
          if (!pz) {
            a.verifica = registroGiovane ? 'Il registro dei giri è troppo recente per sapere se ' + jz + ' ha girato.' : 'Nel registro dei giri non c\'è nessuna esecuzione di ' + jz + ' negli ultimi 7 giorni.';
            a.ipotesi = 'Lanciarlo adesso dice subito se lo scanner funziona e se le fonti hanno novità.';
          } else if (pz.esito !== 'ok') {
            a.verifica = 'Lo scanner ' + jz + ' non arriva in fondo: ' + ultimo(jz) + '.';
            a.ipotesi = 'Il problema è lo scanner, non le fonti: veda l\'allarme del pianificatore su ' + jz + '. Un rilancio verifica se era passeggero.';
          } else {
            a.verifica = 'Lo scanner ' + jz + ' gira regolarmente (' + ultimo(jz) + ').';
            a.ipotesi = (m.area === 'news')
              ? 'Lo scanner gira ma non trova novità: è probabile che molte fonti news siano rotte o filtrate. Controlli le fonti in rosso qui sopra; un giro adesso dice se il problema persiste.'
              : 'Lo scanner gira: semplicemente le fonti non hanno pubblicato. Nessun intervento urgente.';
            if (m.area !== 'news') { a.consigliata = -1; break; }
          }
          a.consigliata = a.azioni.length ? 0 : -1;
          break;
        }
      }
    } catch (e) {
      a.verifica = 'Verifica non riuscita: ' + e.message;
    }
  });
}

/**
 * Seconda verifica di una fonte: la rilegge adesso e, se è morta, cerca nel sito
 * il feed nuovo (<link rel="alternate">). Massimo 3 chiamate per fonte e
 * CRU_VERIFICHE_RETE_MAX in tutto, sempre con almeno 120 s di tempo rimasto.
 */
function _cruVerificaFonte_(a, m, stato) {
  if (stato.prove >= CRU_VERIFICHE_RETE_MAX || !_cruTempoRete_()) {
    a.verifica = 'Non ricontrollata ora (tempo o numero di prove esauriti): vale l\'ultimo esito della scansione.';
    a.ipotesi = 'Prema «Ritesta» per sapere se risponde adesso.';
    a.consigliata = _cruIndice_(a, 'fonteRitesta');
    return;
  }
  stato.prove++;
  var t = _cruProvaFeed_(m.url, true);
  if (t.feed) {
    a.gravita = 'info';
    a.testo = 'Tornata a funzionare: ' + a.testo.charAt(0).toLowerCase() + a.testo.slice(1);
    a.verifica = 'Riletta adesso: risponde ed è un feed valido (' + t.voci + ' voci).';
    a.ipotesi = 'Era un problema passeggero. Nessun intervento: alla prossima scansione gli errori tornano a zero.';
    a.consigliata = -1;
    return;
  }
  a.verifica = 'Riletta adesso: ' + t.motivo + '.';
  // cerca un feed alternativo: prima nella pagina avuta, poi nella home del sito
  var cand = (t.alternativi || []).slice();
  if (!cand.length && stato.prove < CRU_VERIFICHE_RETE_MAX && _cruTempoRete_() && /^(404|410|200|301|302)$/.test(String(t.codice))) {
    var home = String(m.url).replace(/^(https?:\/\/[^\/?#]+).*$/i, '$1/');
    if (home !== m.url) { stato.prove++; cand = (_cruProvaFeed_(home, true).alternativi || []); }
  }
  var trovato = null;
  for (var i = 0; i < cand.length && i < 2 && !trovato; i++) {
    if (_cruNorm_(cand[i]) === _cruNorm_(m.url) || stato.prove >= CRU_VERIFICHE_RETE_MAX || !_cruTempoRete_()) continue;
    stato.prove++;
    var tc = _cruProvaFeed_(cand[i]);
    if (tc.feed) trovato = { url: cand[i], voci: tc.voci };
  }
  if (trovato) {
    a.verifica += ' Il sito indica un feed nuovo che funziona: ' + trovato.url + ' (' + trovato.voci + ' voci).';
    a.ipotesi = 'Il feed è stato spostato. Sostituendo l\'indirizzo la fonte torna attiva; il vecchio resta nelle note e si può annullare.';
    var k = _cruIndice_(a, 'fonteSostituisciUrl');
    if (k >= 0) { a.azioni[k].nuovoUrl = trovato.url; a.azioni[k].etichetta = 'Sostituisci con il feed nuovo'; }
    a.consigliata = k;
    return;
  }
  if (/^(404|410)$/.test(String(t.codice))) {
    a.ipotesi = 'Il feed non esiste più e il sito non ne indica uno nuovo. Conviene disattivarla (si può riattivare) oppure, se conosce il nuovo indirizzo, sostituirlo.';
    a.consigliata = _cruIndice_(a, 'fonteDisattiva');
  } else if (/^(401|403|429)$/.test(String(t.codice))) {
    a.ipotesi = 'Il sito rifiuta la lettura automatica dai server di Google. Una pausa di 7 giorni evita tentativi inutili; se il blocco resta, va disattivata.';
    a.consigliata = _cruIndice_(a, 'fontePausa');
  } else if (t.codice === 200) {
    a.ipotesi = 'L\'indirizzo porta a una pagina, non a un feed, e non ne indica uno. Se conosce il feed giusto lo sostituisca; altrimenti la disattivi.';
    a.consigliata = _cruIndice_(a, 'fonteDisattiva');
  } else {
    a.ipotesi = 'Il sito non risponde (o risponde con un errore del server). Spesso è temporaneo: una pausa di 7 giorni evita di sprecare il tempo delle scansioni e poi la fonte riparte da sola.';
    a.consigliata = _cruIndice_(a, 'fontePausa');
  }
}

function _cruAzioniFonte_(registro, url, nome) {
  if (!url) return [];
  var b = { registro: registro, url: String(url), nome: String(nome || '') };
  return [
    Object.assign({ tipo: 'fonteRitesta', etichetta: 'Ritesta' }, b),
    Object.assign({ tipo: 'fontePausa', giorni: 7, etichetta: 'Pausa 7 giorni' }, b),
    Object.assign({ tipo: 'fonteDisattiva', etichetta: 'Disattiva' }, b),
    Object.assign({ tipo: 'fonteSostituisciUrl', etichetta: 'Sostituisci indirizzo' }, b)
  ];
}

// ----------------------------------------------------------------------------
// 5. INTERVIENI — anteprima, esecuzione, annullamento
// ----------------------------------------------------------------------------
function cruscottoAnteprima(token, azione) {
  if (!_cruSuper_(token)) return _ocVietato_('cruscottoAnteprima');
  try { return _cruAzione_(azione, false); } catch (e) { return { ok: false, error: e.message }; }
}

function cruscottoEsegui(token, azione, conferma) {
  if (!_cruSuper_(token)) return _ocVietato_('cruscottoEsegui');
  if (conferma !== true) return { ok: false, error: 'serve la conferma' };
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return { ok: false, error: 'un altro intervento è in corso, riprovi tra poco' };
  try {
    var r;
    try { r = _cruAzione_(azione, true); } catch (e) { r = { ok: false, error: e.message, descrizione: String(azione && azione.tipo || '') }; }
    r.idIntervento = _cruRegistra_(azione, r);
    return r;
  } finally { lock.releaseLock(); }
}

function cruscottoAnnulla(token, idIntervento) {
  if (!_cruSuper_(token)) return _ocVietato_('cruscottoAnnulla');
  var sh = getMainSS().getSheetByName(CRU_INTERVENTI);
  if (!sh || sh.getLastRow() < 2) return { ok: false, error: 'registro vuoto' };
  var ids = sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues();
  for (var i = ids.length - 1; i >= 0; i--) {
    if (String(ids[i][0]) !== String(idIntervento)) continue;
    var riga = i + 2;
    var v = sh.getRange(riga, 1, 1, 9).getValues()[0];
    if (v[8]) return { ok: false, error: 'intervento già annullato il ' + _cruTesto_(v[8]) };
    var inv = null; try { inv = JSON.parse(String(v[7] || 'null')); } catch (e) {}
    if (!inv) return { ok: false, error: 'questo intervento non ha nulla da annullare' };
    var r;
    try { r = _cruAzione_(inv, true, true); } catch (e2) { r = { ok: false, error: e2.message }; }
    if (r.ok) sh.getRange(riga, 9).setValue("'" + _cruOra_());
    r.annulla = null; // un annullamento non si annulla a sua volta: si rifà l'azione
    r.idIntervento = _cruRegistra_(Object.assign({ annullaDi: idIntervento }, inv), r);
    return r;
  }
  return { ok: false, error: 'intervento non trovato' };
}

/**
 * Cuore delle azioni. applica=false → solo anteprima (nessuna scrittura).
 * daAnnulla=true solo da cruscottoAnnulla: rimettere il vecchio indirizzo di una
 * fonte non richiede che risponda (era quello rotto); dal browser non si può chiedere.
 */
function _cruAzione_(a, applica, daAnnulla) {
  a = a || {};
  var tipo = String(a.tipo || '');
  if (tipo === 'fonteRitesta') return _cruFonteRitesta_(a);
  if (tipo === 'fontePausa' || tipo === 'fonteDisattiva' || tipo === 'fonteRiattiva') return _cruFonteStato_(a, applica);
  if (tipo === 'fonteSostituisciUrl') return _cruFonteUrl_(a, applica, daAnnulla === true);
  if (tipo === 'jobRiattiva' || tipo === 'jobSospendi') return _cruJobAbilita_(a, applica);
  if (tipo === 'jobRilancia') return _cruJobRilancia_(String(a.fn || ''), applica, false);
  if (tipo === 'scansione') {
    var s = CRU_SCANSIONI[String(a.area || '')];
    if (!s) return { ok: false, error: 'area di scansione sconosciuta' };
    return _cruJobRilancia_(s.fn, applica, true);
  }
  return { ok: false, error: 'azione sconosciuta: ' + tipo };
}

// --- Fonti ------------------------------------------------------------------
function _cruNorm_(u) {
  if (typeof _rfNorm_ === 'function') return _rfNorm_(u);
  return String(u || '').trim().toLowerCase().replace(/\/+$/, '');
}

/** Trova la riga della fonte. RF = RegistroFonti, FB = FontiBandi_v5. */
function _cruTrovaFonte_(registro, url) {
  var ss = getMainSS();
  var nome = registro === 'FB' ? ((typeof SH_FONTI_V5 !== 'undefined') ? SH_FONTI_V5 : 'FontiBandi_v5') : ((typeof RF_SHEET !== 'undefined') ? RF_SHEET : 'RegistroFonti');
  var sh = ss.getSheetByName(nome);
  if (!sh || sh.getLastRow() < 2) throw new Error('foglio ' + nome + ' assente');
  var h = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(function (x) { return String(x || '').trim(); });
  var c = registro === 'FB'
    ? { url: h.indexOf('URL') + 1, stato: h.indexOf('Attiva') + 1, nome: h.indexOf('Nome') + 1, fail: h.indexOf('FailConsecutivi') + 1, note: 0 }
    : { url: h.indexOf('URL_Feed') + 1, stato: h.indexOf('Stato') + 1, nome: h.indexOf('Nome') + 1, fail: h.indexOf('FailConsecutivi') + 1, note: h.indexOf('Note') + 1 };
  if (!c.url || !c.stato) throw new Error('colonne URL/stato non trovate in ' + nome);
  var urls = sh.getRange(2, c.url, sh.getLastRow() - 1, 1).getValues();
  var k = _cruNorm_(url);
  for (var i = 0; i < urls.length; i++) {
    if (_cruNorm_(urls[i][0]) === k) {
      var riga = i + 2;
      return { sh: sh, foglio: nome, riga: riga, col: c, url: String(urls[i][0]),
               stato: sh.getRange(riga, c.stato).getValue(), nome: c.nome ? String(sh.getRange(riga, c.nome).getValue() || '') : '' };
    }
  }
  throw new Error('fonte non trovata in ' + nome + ': ' + url);
}

function _cruStatoTesto_(registro, v) {
  if (registro === 'FB') return (v === true || String(v).toUpperCase() === 'TRUE') ? 'attiva' : 'non attiva';
  return String(v || '');
}

function _cruFonteRitesta_(a) {
  var url = String(a.url || '');
  var t = _cruProvaFeed_(url);
  return { ok: true, sola: true, descrizione: 'Prova di lettura di ' + url, esito: t, prima: '', dopo: '',
           messaggio: t.feed ? 'La fonte risponde ed è un feed valido (' + t.codice + ', ' + t.voci + ' voci).' : 'La fonte non dà un feed valido: ' + t.motivo + '.' };
}

/** Prova un indirizzo: codice HTTP, se è un feed RSS/Atom, numero di voci. Solo http(s) pubblici. */
function _cruProvaFeed_(url, scopri) {
  if (!/^https?:\/\/[^\s\/]+\.[a-z]{2,}(\/|$|\?)/i.test(url)) return { feed: false, codice: 0, voci: 0, motivo: 'indirizzo non valido' };
  var host = url.replace(/^https?:\/\//i, '').split(/[\/?#:]/)[0].toLowerCase();
  if (/^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(host) || /^172\.(1[6-9]|2\d|3[01])\./.test(host) || /^\d+\.\d+\.\d+\.\d+$/.test(host))
    return { feed: false, codice: 0, voci: 0, motivo: 'indirizzo non ammesso' };
  try {
    var r = UrlFetchApp.fetch(url, { muteHttpExceptions: true, followRedirects: true, headers: { 'User-Agent': 'Mozilla/5.0 (compatible; OsservatorioCulturale/1.0)' } });
    var code = r.getResponseCode(), body = String(r.getContentText() || '').slice(0, 400000);
    var feed = code === 200 && /<rss[\s>]|<feed[\s>]|<rdf:RDF/i.test(body.slice(0, 3000));
    var voci = (body.match(/<item[\s>]/gi) || []).length + (body.match(/<entry[\s>]/gi) || []).length;
    var out = { feed: feed, codice: code, voci: voci, motivo: code !== 200 ? 'risposta HTTP ' + code : (feed ? '' : 'la pagina non è un feed RSS/Atom') };
    if (scopri && !feed) out.alternativi = _cruScopriFeed_(body, url);
    return out;
  } catch (e) {
    return { feed: false, codice: 0, voci: 0, motivo: 'errore di rete: ' + String(e.message).slice(0, 120) };
  }
}

/** Indirizzi dei feed dichiarati in una pagina HTML (<link rel="alternate" type="application/rss+xml|atom+xml">). */
function _cruScopriFeed_(html, base) {
  var out = [], re = /<link\s[^>]*>/gi, m;
  var origine = String(base).replace(/^(https?:\/\/[^\/?#]+).*$/i, '$1');
  while ((m = re.exec(String(html || '').slice(0, 200000))) && out.length < 4) {
    var tag = m[0];
    if (!/rel=["']?alternate/i.test(tag) || !/application\/(rss|atom)\+xml/i.test(tag)) continue;
    var h = (/href=["']([^"']+)["']/i.exec(tag) || [])[1];
    if (!h) continue;
    h = h.replace(/&amp;/g, '&');
    if (/^\/\//.test(h)) h = 'https:' + h;
    else if (/^\//.test(h)) h = origine + h;
    else if (!/^https?:/i.test(h)) continue;
    if (/comments\/feed/i.test(h)) continue;          // i feed dei commenti non sono la fonte
    if (out.indexOf(h) < 0) out.push(h);
  }
  return out;
}

function _cruFonteStato_(a, applica) {
  var reg = a.registro === 'FB' ? 'FB' : 'RF';
  var f = _cruTrovaFonte_(reg, a.url);
  var prima = _cruStatoTesto_(reg, f.stato);
  var tipo = a.tipo;
  var giorni = Math.min(30, Math.max(1, Number(a.giorni) || 7));
  var nuovo = (tipo === 'fonteRiattiva') ? (reg === 'FB' ? true : 'attiva') : (reg === 'FB' ? false : 'sospesa');
  var dopo = _cruStatoTesto_(reg, nuovo);
  var desc = tipo === 'fontePausa' ? 'Mette in pausa per ' + giorni + ' giorni la fonte «' + (f.nome || f.url) + '» (' + f.foglio + ', riga ' + f.riga + '). Alle 22 del giorno di scadenza torna com\'era.'
           : tipo === 'fonteDisattiva' ? 'Disattiva la fonte «' + (f.nome || f.url) + '» (' + f.foglio + ', riga ' + f.riga + '). La riga resta nel foglio e si può riattivare.'
           : 'Riattiva la fonte «' + (f.nome || f.url) + '» (' + f.foglio + ', riga ' + f.riga + ').';
  var res = { ok: true, descrizione: desc, prima: 'stato: ' + prima, dopo: 'stato: ' + dopo };
  if (tipo !== 'fonteRiattiva' && prima === dopo) res.avviso = 'La fonte è già in questo stato.';
  if (!applica) return res;
  f.sh.getRange(f.riga, f.col.stato).setValue(nuovo);
  if (tipo === 'fonteRiattiva' && f.col.fail) f.sh.getRange(f.riga, f.col.fail).setValue(0);
  if (f.col.note) _cruAggiungiNota_(f, '[cruscotto ' + _cruOra_('dd/MM/yyyy') + '] ' + (tipo === 'fontePausa' ? 'pausa ' + giorni + ' gg' : tipo === 'fonteDisattiva' ? 'disattivata' : 'riattivata'));
  var pause = _cruPause_(), key = reg + '|' + _cruNorm_(f.url);
  if (tipo === 'fontePausa') pause[key] = { registro: reg, url: f.url, nome: f.nome, fino: Date.now() + giorni * 86400000, prima: f.stato };
  else delete pause[key];
  _cruPauseScrivi_(pause);
  if (tipo === 'fonteRiattiva') res.annulla = (prima === 'attiva') ? null : { tipo: 'fonteDisattiva', registro: reg, url: f.url, nome: f.nome };
  else res.annulla = (prima === 'attiva') ? { tipo: 'fonteRiattiva', registro: reg, url: f.url, nome: f.nome } : null; // se non era attiva, «annulla» non deve attivarla
  return res;
}

function _cruFonteUrl_(a, applica, ripristino) {
  var reg = a.registro === 'FB' ? 'FB' : 'RF';
  var nuovo = String(a.nuovoUrl || '').trim();
  if (!nuovo) return { ok: false, error: 'serve il nuovo indirizzo' };
  var f = _cruTrovaFonte_(reg, a.url);
  if (_cruNorm_(nuovo) === _cruNorm_(f.url)) return { ok: false, error: 'il nuovo indirizzo è uguale a quello attuale' };
  try { _cruTrovaFonte_(reg, nuovo); return { ok: false, error: 'il nuovo indirizzo è già presente in ' + f.foglio }; } catch (e) {}
  var t = ripristino ? { feed: true, voci: 0, ripristino: true } : _cruProvaFeed_(nuovo);
  var res = { ok: true, descrizione: 'Sostituisce l\'indirizzo della fonte «' + (f.nome || f.url) + '» (' + f.foglio + ', riga ' + f.riga + ') e azzera gli errori. Il vecchio indirizzo resta nel registro e nelle note.',
              prima: f.url, dopo: nuovo, verifica: t };
  if (!t.feed) { res.ok = false; res.error = 'Il nuovo indirizzo non è verificato: ' + t.motivo + '. Non lo sostituisco.'; return res; }
  if (!applica) return res;
  f.sh.getRange(f.riga, f.col.url).setValue(nuovo);
  if (f.col.fail) f.sh.getRange(f.riga, f.col.fail).setValue(0);
  if (f.col.note) _cruAggiungiNota_(f, '[cruscotto ' + _cruOra_('dd/MM/yyyy') + '] indirizzo precedente: ' + f.url);
  res.annulla = { tipo: 'fonteSostituisciUrl', registro: reg, url: nuovo, nuovoUrl: f.url, nome: f.nome };
  return res;
}

function _cruAggiungiNota_(f, testo) {
  var cella = f.sh.getRange(f.riga, f.col.note);
  var v = String(cella.getValue() || '');
  cella.setValue((v ? v + ' | ' : '') + testo);
}

function _cruPause_() {
  try { return JSON.parse(PropertiesService.getScriptProperties().getProperty(CRU_PAUSE_KEY) || '{}') || {}; } catch (e) { return {}; }
}
function _cruPauseScrivi_(p) {
  var props = PropertiesService.getScriptProperties();
  if (!p || !Object.keys(p).length) props.deleteProperty(CRU_PAUSE_KEY);
  else props.setProperty(CRU_PAUSE_KEY, JSON.stringify(p));
}

/** Rimette com'erano le fonti con la pausa scaduta. Lo chiama la foto serale. */
function _cruRipristinaPause_() {
  var p = _cruPause_(), ora = Date.now(), fatte = [];
  Object.keys(p).forEach(function (k) {
    var x = p[k];
    if (ora < Number(x.fino || 0)) return;
    try {
      var f = _cruTrovaFonte_(x.registro, x.url);
      f.sh.getRange(f.riga, f.col.stato).setValue(x.prima === undefined ? (x.registro === 'FB' ? true : 'attiva') : x.prima);
      if (f.col.note) _cruAggiungiNota_(f, '[cruscotto ' + _cruOra_('dd/MM/yyyy') + '] fine pausa');
      fatte.push(x.nome || x.url);
      _cruRegistra_({ tipo: 'finePausa', registro: x.registro, url: x.url }, { ok: true, descrizione: 'Fine pausa automatica', prima: 'stato: sospesa', dopo: 'stato: ' + _cruStatoTesto_(x.registro, x.prima) });
    } catch (e) { Logger.log('[Cruscotto] fine pausa non riuscita per ' + x.url + ': ' + e.message); }
    delete p[k];
  });
  _cruPauseScrivi_(p);
  return fatte;
}

// --- Job --------------------------------------------------------------------
function _cruJobAbilita_(a, applica) {
  var fn = String(a.fn || '');
  var M = (typeof OC_JOB_MODIFICANO_CONTENUTI !== 'undefined') ? OC_JOB_MODIFICANO_CONTENUTI : {};
  if (!M[fn]) return { ok: false, error: 'si possono riattivare solo gli agenti sospesi: ' + fn + ' non lo è' };
  var abil = a.tipo === 'jobRiattiva';
  var gia = (typeof _ocJobAbilitato_ === 'function') && _ocJobAbilitato_(fn);
  var res = { ok: true,
    descrizione: (abil ? 'Riattiva' : 'Sospende di nuovo') + ' l\'agente ' + fn + ' (' + M[fn] + '). ' + (abil ? 'Girerà agli orari del pianificatore, anche con la sospensione generale.' : 'Tornerà fermo come gli altri agenti sospesi.'),
    prima: gia ? 'abilitato' : 'sospeso', dopo: abil ? 'abilitato' : 'sospeso' };
  if (gia === abil) res.avviso = 'È già ' + (abil ? 'abilitato' : 'sospeso') + '.';
  if (!applica) return res;
  if (typeof _ocSegnaFidata_ === 'function') _ocSegnaFidata_();
  var r = ocJobAbilitaImposta(fn, abil);
  if (!r || r.ok === false) return { ok: false, error: (r && (r.errore || r.error)) || 'impostazione non riuscita' };
  res.annulla = { tipo: abil ? 'jobSospendi' : 'jobRiattiva', fn: fn };
  return res;
}

/** Rilancia un job dello schedule o una scansione. Mai un job sospeso o una tantum. */
function _cruJobRilancia_(fn, applica, scansione) {
  if (!/^[A-Za-z0-9_]+$/.test(fn)) return { ok: false, error: 'nome non valido' };
  var sched = (typeof _ocCronSchedule_ === 'function') ? _ocCronSchedule_() : [];
  var inSched = sched.some(function (t) { return t && t.fn === fn; });
  if (!inSched) return { ok: false, error: fn + ' non è un job del pianificatore' };
  var M = (typeof OC_JOB_MODIFICANO_CONTENUTI !== 'undefined') ? OC_JOB_MODIFICANO_CONTENUTI : {};
  if (M[fn] && (typeof _ocAgentiSospesi_ !== 'function' || _ocAgentiSospesi_()) && !((typeof _ocJobAbilitato_ === 'function') && _ocJobAbilitato_(fn)))
    return { ok: false, error: fn + ' è sospeso: prima va riattivato' };
  if (/UnaTantum|PrimoAvvio/.test(fn)) return { ok: false, error: 'i job una tantum non si rilanciano da qui' };
  var g = (typeof globalThis !== 'undefined') ? globalThis : this;
  if (typeof g[fn] !== 'function') return { ok: false, error: 'funzione non trovata: ' + fn };
  var res = { ok: true, descrizione: (scansione ? 'Lancia adesso ' : 'Rilancia adesso il job ') + fn + '. Il lavoro è lo stesso del giro automatico: raccoglie, non cancella. Può durare fino a qualche minuto.',
              prima: '', dopo: '', annulla: null };
  if (!applica) return res;
  if (typeof _ocSegnaFidata_ === 'function') _ocSegnaFidata_();
  var t0 = Date.now();
  try {
    var out = g[fn]();
    res.durataSec = Math.round((Date.now() - t0) / 1000);
    res.messaggio = 'Completato in ' + res.durataSec + ' s.';
    try { if (out && typeof out === 'object') res.riepilogo = JSON.stringify(out).slice(0, 600); } catch (e) {}
  } catch (e) {
    return { ok: false, error: fn + ' si è fermato: ' + e.message, descrizione: res.descrizione };
  }
  return res;
}

// --- Registro interventi ------------------------------------------------------
function _cruRegistra_(azione, r) {
  try {
    var sh = _cruFoglio_(CRU_INTERVENTI, CRU_INTERVENTI_HEADERS);
    var id = 'INT-' + Utilities.formatDate(new Date(), CRU_TZ, 'yyyyMMdd-HHmmss') + '-' + Math.floor(Math.random() * 1000);
    var ogg = azione.fn || azione.area || azione.url || '';
    if (azione.annullaDi) ogg = 'annulla ' + azione.annullaDi + ': ' + ogg;
    sh.appendRow([id, "'" + _cruOra_(), String(azione.tipo || ''), String(ogg).slice(0, 300),
                  String(r.prima || '').slice(0, 300), String(r.dopo || '').slice(0, 300),
                  r.ok ? ('ok' + (r.messaggio ? ': ' + r.messaggio : '')) : ('errore: ' + (r.error || '')),
                  r.ok && r.annulla ? JSON.stringify(r.annulla) : '', '']);
    return id;
  } catch (e) { Logger.log('[Cruscotto] registro interventi non scritto: ' + e.message); return ''; }
}

function _cruInterventiRecenti_(n) {
  var sh = getMainSS().getSheetByName(CRU_INTERVENTI);
  if (!sh || sh.getLastRow() < 2) return [];
  var k = Math.min(n, sh.getLastRow() - 1);
  return sh.getRange(sh.getLastRow() - k + 1, 1, k, 9).getValues().reverse().map(function (r) {
    return { id: String(r[0]), quando: _cruTesto_(r[1]), azione: String(r[2]), oggetto: String(r[3]), prima: String(r[4]), dopo: String(r[5]),
             esito: String(r[6]), annullabile: !!r[7] && !r[8], annullato: _cruTesto_(r[8]) };
  });
}

// ----------------------------------------------------------------------------
// 6. JOB SERALE (ore 22) e MESSAGGIO UNICO
// ----------------------------------------------------------------------------
function cruscottoFotoSerale() {
  if (typeof _ocSoloInterno_ === 'function' && !_ocSoloInterno_()) return _ocVietato_('cruscottoFotoSerale');
  var esito = { pause: [], pulizia: null, foto: false, messaggio: false };
  try { esito.pause = _cruRipristinaPause_(); } catch (e) { Logger.log('[Cruscotto] pause: ' + e.message); }
  var foto = null;
  try { foto = _cruCostruisci_(); _cruSalvaFoto_(foto); esito.foto = true; } catch (e) { Logger.log('[Cruscotto] foto non riuscita: ' + e.message); }
  try { esito.pulizia = _cruPulisci_(); } catch (e) { Logger.log('[Cruscotto] pulizia: ' + e.message); }
  try { esito.messaggio = _cruMessaggioSerale_(foto, esito.pause); } catch (e) { Logger.log('[Cruscotto] messaggio: ' + e.message); }
  Logger.log('[Cruscotto] foto serale: ' + JSON.stringify(esito));
  return esito;
}

function _cruLink_() {
  var base = (typeof ADMTK_PROD_URL === 'string' && ADMTK_PROD_URL) ? ADMTK_PROD_URL : '';
  return base ? base + '?apri=cruscotto' : '';
}

function _cruEsc_(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

function _cruMessaggioSerale_(foto, pauseFinite) {
  var link = _cruLink_();
  var buf = _ocMsgBufferLeggi_();
  var icona = { rosso: '🔴', giallo: '🟡', verde: '🟢' };
  var righe = [];
  var top = foto ? foto.allarmi.filter(function (a) { return a.gravita !== 'info'; }).slice(0, 5) : [];
  if (!foto) righe.push('⚠️ La foto della giornata non è riuscita: aprire il cruscotto e premere «Aggiorna ora».');
  top.forEach(function (a) {
    var cons = (a.consigliata >= 0 && a.azioni[a.consigliata]) ? ' → consigliato: «' + a.azioni[a.consigliata].etichetta + '»'
             : (a.ipotesi && /Claude|codice|editor/.test(a.ipotesi) ? ' → serve una correzione nel codice' : '');
    righe.push((a.gravita === 'rosso' ? '🔴 ' : '🟡 ') + a.testo + cons);
  });
  if (foto && !top.length) righe.push('Nessun allarme: pianificatore, fonti e risultati sono in ordine.');
  var nuovi = [];
  try {
    var fg = (foto && foto.risultati && foto.risultati.fogli) || {}, oggi = foto.risultati.giorni[foto.risultati.giorni.length - 1];
    [['news', 'news'], ['bandi', 'bandi'], ['podcastVideo', 'podcast e video']].forEach(function (x) {
      if (fg[x[0]] && fg[x[0]].perGiorno) nuovi.push(x[1] + ' ' + (fg[x[0]].perGiorno[oggi] || 0));
    });
  } catch (e) {}
  var tit = (foto ? icona[foto.semaforo] + ' ' : '') + 'Osservatorio · stato delle attività ' + _cruOra_('dd/MM');
  // Telegram (HTML)
  var tg = '<b>' + _cruEsc_(tit) + '</b>\n' + righe.map(_cruEsc_).join('\n') +
    (nuovi.length ? '\n\nNovità di oggi: ' + _cruEsc_(nuovi.join(', ')) : '') +
    (pauseFinite && pauseFinite.length ? '\nFonti tornate attive dopo la pausa: ' + _cruEsc_(pauseFinite.join(', ')) : '') +
    (buf.length ? '\n\n<b>Riepiloghi della giornata</b>\n' + buf.slice(0, 12).map(function (x) { return '• ' + x; }).join('\n') + (buf.length > 12 ? '\n… e altri ' + (buf.length - 12) : '') : '') +
    (link ? '\n\n<a href="' + _cruEsc_(link) + '">Apri il cruscotto</a>' : '');
  var okTg = false;
  try { if (typeof _tgSend_ === 'function') { var r = _tgSend_(tg.slice(0, 4000)); okTg = !!(r && r.ok); } } catch (e) {}
  // Email
  var okMail = false;
  try {
    var html = '<div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.5;color:#222">'
      + '<h2 style="font-size:18px;margin:0 0 10px">' + _cruEsc_(tit) + '</h2>'
      + '<ul style="padding-left:18px">' + righe.map(function (x) { return '<li>' + _cruEsc_(x) + '</li>'; }).join('') + '</ul>'
      + (nuovi.length ? '<p>Novità di oggi: ' + _cruEsc_(nuovi.join(', ')) + '</p>' : '')
      + (buf.length ? '<p><b>Riepiloghi della giornata</b><br>' + buf.map(function (x) { return x.replace(/<(?!\/?b>)[^>]*>/g, ''); }).join('<br>') + '</p>' : '')
      + (link ? '<p><a href="' + _cruEsc_(link) + '" style="color:#9b3b2f;font-weight:bold">Apri il cruscotto</a> (Impostazioni → Attività, da super admin)</p>' : '')
      + '<p style="color:#888;font-size:12px">Gli avvisi urgenti (job interrotti, news ferme) arrivano subito, non solo qui.</p></div>';
    MailApp.sendEmail({ to: _cruEmailSuper_(), subject: tit, htmlBody: html, name: 'Sinopia · Cruscotto' });
    okMail = true;
  } catch (e) { Logger.log('[Cruscotto] email non inviata: ' + e.message); }
  _ocMsgBufferSvuota_();
  return { telegram: okTg, email: okMail, righe: righe.length, riepiloghi: buf.length };
}

/** Messaggio unico attivo? (property OC_MSG_UNICO = 'off' lo spegne). */
function _ocMsgUnicoAttivo_() {
  try { return PropertiesService.getScriptProperties().getProperty('OC_MSG_UNICO') !== 'off'; } catch (e) { return true; }
}

/**
 * Riepilogo di ROUTINE: con il messaggio unico attivo non parte subito, va nel
 * messaggio serale. Gli avvisi urgenti NON passano da qui: usano _tgSend_.
 */
function _ocMsgRoutine_(testo) {
  if (!_ocMsgUnicoAttivo_()) { if (typeof _tgSend_ === 'function') return _tgSend_(testo); return { ok: false }; }
  try {
    var props = PropertiesService.getScriptProperties();
    var b = []; try { b = JSON.parse(props.getProperty(CRU_BUFFER_KEY) || '[]') || []; } catch (e) { b = []; }
    var riga = String(testo || '').replace(/\*/g, '').replace(/\s*\n+\s*/g, ' · ').trim().slice(0, 280);
    if (riga) b.push(_cruOra_('HH:mm') + ' ' + riga);
    if (b.length > 40) b = b.slice(-40);
    var s = JSON.stringify(b);
    while (s.length > 8500 && b.length > 1) { b.shift(); s = JSON.stringify(b); }
    props.setProperty(CRU_BUFFER_KEY, s);
    return { ok: true, rinviato: 'messaggio serale' };
  } catch (e) {
    if (typeof _tgSend_ === 'function') return _tgSend_(testo);
    return { ok: false };
  }
}
function _ocMsgBufferLeggi_() {
  try { return JSON.parse(PropertiesService.getScriptProperties().getProperty(CRU_BUFFER_KEY) || '[]') || []; } catch (e) { return []; }
}
function _ocMsgBufferSvuota_() {
  try { PropertiesService.getScriptProperties().deleteProperty(CRU_BUFFER_KEY); } catch (e) {}
}

// ----------------------------------------------------------------------------
// Utilità
// ----------------------------------------------------------------------------
function _cruTesto_(x) {
  if (x === null || x === undefined || x === '') return '';
  if (Object.prototype.toString.call(x) === '[object Date]') return isNaN(x.getTime()) ? '' : Utilities.formatDate(x, CRU_TZ, 'dd/MM/yyyy HH:mm');
  return String(x);
}
