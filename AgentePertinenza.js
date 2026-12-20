// ============================================================================
// AgentePertinenza.js — Redattore di pertinenza + CANCELLO DI PUBBLICAZIONE
// v4.28.66 (13/10/2026) agente di pertinenza · v4.28.67 cancello unico
// ----------------------------------------------------------------------------
// PROBLEMA (Silvano 13/10): non c'era certezza su cosa viene esposto in app.
// Gli inventari del 13/10 hanno trovato molti controlli SCOLLEGATI (ognuno su
// una categoria o un punto), NESSUN filtro di pertinenza nelle pagine dell'app,
// podcast/video/editoria senza alcun controllo, digest Matrix senza filtri.
//
// SOLUZIONE ORGANICA — un solo controllore per TUTTE le categorie esposte
// (news, bandi, podcast, video, libri, editoria, norme):
//   1) PERIMETRO scritto dell'Osservatorio (PERT_PERIMETRO) + esempi decisi
//      dalla redazione (foglio EsempiPertinenza) → Claude valuta 0-100 a lotti;
//      se l'API non risponde: euristica marcata, stato "da_valutare" (si
//      rivaluta al giro dopo, non è mai un giudizio definitivo);
//   2) STATO DI REVISIONE per ogni contenuto (colonna Revisione, in coda):
//        pubblicato_auto  → AI >= soglia auto                (visibile)
//        in_revisione     → fascia intermedia: in coda alla redazione
//        scartato_auto    → AI < soglia scarto              (nascosto)
//        approvato / rifiutato → decisione della redazione (visibile / nascosto)
//        da_valutare      → solo euristica, da rivalutare  (nascosto a cancello attivo)
//   3) CODA DI REVISIONE: foglio RevisioneContenuti, colonna Decisione = SI/NO.
//      pertApplicaDecisioni() applica le decisioni e le salva come ESEMPI che
//      l'agente usa per giudicare meglio (addestramento in contesto).
//   4) CANCELLO (OC_GATE_ATTIVO=on): le pagine dell'app, la home, il digest
//      Matrix e la newsletter mostrano SOLO pubblicato_auto + approvato
//      (più i contenuti salvati da un utente nella sua area). Nulla viene
//      cancellato o archiviato: nascondere è reversibile.
//
// Pubbliche (con guardia): pertBatchNotturno, pertApplicaDecisioni,
//   pertRiepilogoRevisione, pertAnteprimaNewsletter, gateImposta, gateStato
// ============================================================================

var PERT_SOGLIA_NEWSLETTER = 60;   // newsletter: minimo di pertinenza
var PERT_LOTTO             = 15;   // contenuti per chiamata a Claude
var PERT_COL               = 'Pertinenza';
var PERT_COL_MOT           = 'PertinenzaMotivo';
var PERT_COL_REV           = 'Revisione';
var PERT_EURISTICA         = 'euristica';
var PERT_STATI_VISIBILI    = { pubblicato_auto: true, approvato: true, pubblicato_revisore: true };
var PERT_STATI_ESCLUSI     = { rifiutato: true, scartato_auto: true, scartato_revisore: true };
var PERT_FOGLIO_CODA       = 'RevisioneContenuti';
var PERT_FOGLIO_ESEMPI     = 'EsempiPertinenza';

/** Soglie configurabili (ScriptProperties) — default: auto >= 75, scarto < 35. */
function _pertSoglie_() {
  var p = {};
  try { p = PropertiesService.getScriptProperties().getProperties() || {}; } catch (e) {}
  return { auto: Number(p.OC_PERT_SOGLIA_AUTO) || 75, scarto: Number(p.OC_PERT_SOGLIA_SCARTO) || 35 };
}

var PERT_PERIMETRO =
  'PERIMETRO DELL\'OSSERVATORIO CULTURALE (Sinopia) — si rivolge a professionisti di musei, '
  + 'enti culturali, pubbliche amministrazioni e progettisti culturali.\n'
  + 'DENTRO il perimetro:\n'
  + '- musei, archivi, biblioteche, patrimonio culturale materiale e immateriale, archeologia, restauro e conservazione;\n'
  + '- mostre e programmazione culturale viste con taglio professionale (curatela, allestimento, gestione, prestiti, pubblico);\n'
  + '- politiche culturali, normativa, governance, finanziamenti e bandi per la cultura (PNRR, fondi UE, Ministero, Regioni, fondazioni);\n'
  + '- accessibilità e inclusione nei luoghi della cultura (LIS, CAA, Easy to Read, barriere fisiche e cognitive);\n'
  + '- audience development, mediazione, educazione al patrimonio, partecipazione, welfare culturale;\n'
  + '- digitale, intelligenza artificiale e tecnologie applicate a cultura e musei;\n'
  + '- turismo culturale, valorizzazione di territori e borghi, gastronomia come patrimonio;\n'
  + '- lavoro e professioni culturali, ricerca e dati sul settore, industrie culturali e creative in chiave di sviluppo;\n'
  + '- architettura e design quando legati a patrimonio, musei o rigenerazione culturale.\n'
  + 'FUORI dal perimetro:\n'
  + '- cronaca, politica generale non culturale, economia e finanza generiche, sport;\n'
  + '- moda, celebrità e gossip, anche se citano artisti od opere;\n'
  + '- mercato dell\'arte come notizia di costume (prezzi d\'asta, collezionisti famosi) senza ricadute per istituzioni o professionisti;\n'
  + '- intrattenimento commerciale (film, serie, concerti pop, spettacoli) senza aggancio a politiche o istituzioni culturali;\n'
  + '- viaggi e lifestyle generici, promozione commerciale.\n'
  + 'Per i BANDI: dentro se beneficiari o oggetto riguardano cultura (enti culturali, musei, patrimonio, '
  + 'spettacolo dal vivo, biblioteche, turismo culturale, servizi culturali, restauro); fuori se lavori o '
  + 'forniture generiche, sanità, edilizia ordinaria, sport, agricoltura e simili senza componente culturale.\n'
  + 'Per PODCAST, VIDEO, LIBRI ed EDITORIA: dentro se il tema è utile a chi lavora nella cultura '
  + '(museologia, patrimonio, gestione e politiche culturali, educazione, accessibilità, digitale per la cultura); '
  + 'fuori se intrattenimento generico, divulgazione non culturale, oggetti di collezione senza contenuto professionale.\n'
  + 'SCALA: 80-100 centrale e utile; 60-79 pertinente; 35-59 marginale o generico; 0-34 fuori perimetro.';

// ---------------------------------------------------------------------------
// CANCELLO DI COERENZA REGISTRATO (v4.28.72) — foglio CancelloCoerenza
// Elenco esplicito degli argomenti pertinenti, per area (dalle categorie della
// web app e dalle tematiche arte, cultura, musei, sviluppo sociale a base
// culturale, turismo culturale) + gli argomenti esclusi. La redazione lo può
// modificare nel foglio (colonna Attivo = SI/NO): entrambi gli agenti lo leggono
// a ogni valutazione. Se il foglio manca viene creato con questi valori.
// ---------------------------------------------------------------------------

var PERT_FOGLIO_CANCELLO = 'CancelloCoerenza';
var PERT_CANCELLO_DEFAULT = [
  // [Area, Argomento, Cosa rientra, Tipo INCLUSO/ESCLUSO]
  ['Arte', 'Arti visive e mostre', 'mostre d\'arte, artisti e opere raccontati con taglio culturale, arte contemporanea, fotografia, biennali e fiere come eventi culturali', 'INCLUSO'],
  ['Arte', 'Architettura e design culturale', 'architettura, design e paesaggio come espressione culturale, legati a patrimonio, musei o rigenerazione', 'INCLUSO'],
  ['Cultura', 'Patrimonio e beni culturali', 'patrimonio materiale e immateriale, archeologia, restauro e conservazione, siti e monumenti, UNESCO', 'INCLUSO'],
  ['Cultura', 'Archivi, biblioteche, editoria e lettura', 'archivi, biblioteche, libri e lettura, editoria culturale, pubblicazioni di settore', 'INCLUSO'],
  ['Cultura', 'Spettacolo dal vivo e audiovisivo culturale', 'teatro, danza, musica, festival culturali, cinema d\'autore e audiovisivo con valore culturale', 'INCLUSO'],
  ['Cultura', 'Politiche, normativa e finanziamenti per la cultura', 'politiche culturali, leggi e norme di settore, Ministero, Regioni, PNRR, fondi UE, bandi e finanziamenti per enti culturali', 'INCLUSO'],
  ['Cultura', 'Professioni, formazione e ricerca culturale', 'lavoro e professioni culturali, concorsi, formazione, ricerca, dati e osservatori sul settore', 'INCLUSO'],
  ['Musei', 'Musei e museologia', 'musei, gestione, museologia e museografia, collezioni, allestimenti, prestiti, reti museali', 'INCLUSO'],
  ['Musei', 'Pubblici, educazione e mediazione', 'audience development, educazione museale e al patrimonio, mediazione, visitatori, esperienze di visita', 'INCLUSO'],
  ['Musei', 'Digitale e AI per la cultura', 'digitalizzazione, intelligenza artificiale, tecnologie e piattaforme per musei, archivi e patrimonio', 'INCLUSO'],
  ['Sviluppo sociale a base culturale', 'Welfare culturale e comunità', 'welfare culturale, cultura e salute, partecipazione, co-progettazione, comunità e terzo settore culturale', 'INCLUSO'],
  ['Sviluppo sociale a base culturale', 'Inclusione e accessibilità', 'accessibilità e inclusione nei luoghi della cultura (LIS, CAA, Easy to Read, barriere fisiche e cognitive)', 'INCLUSO'],
  ['Sviluppo sociale a base culturale', 'Rigenerazione a base culturale', 'rigenerazione urbana e territoriale guidata dalla cultura, spazi culturali, centri culturali di comunità', 'INCLUSO'],
  ['Turismo culturale', 'Destinazioni e itinerari culturali', 'turismo culturale, città d\'arte, borghi, cammini, itinerari, capitali della cultura', 'INCLUSO'],
  ['Turismo culturale', 'Valorizzazione dei territori', 'valorizzazione di territori e paesaggi, gastronomia ed enogastronomia come patrimonio, eventi di destinazione culturale', 'INCLUSO'],
  ['Ambiti della web app', 'Identità e narrazione museale', 'identità del museo, posizionamento, marca istituzionale, narrazione e comunicazione culturale', 'INCLUSO'],
  ['Ambiti della web app', 'Programma, mostre e collezioni', 'programmazione culturale, mostre, gestione delle collezioni, servizi al visitatore', 'INCLUSO'],
  ['Ambiti della web app', 'Comunità e welfare culturale', 'engagement delle comunità locali, partecipazione, impatto sociale della cultura', 'INCLUSO'],
  ['Ambiti della web app', 'Digital, AI e governance', 'maturità digitale, governance, fundraising, partnership istituzionali del settore culturale', 'INCLUSO'],
  ['Escluso', 'Cronaca e politica generale', 'cronaca, politica generale non culturale, economia e finanza generiche', 'ESCLUSO'],
  ['Escluso', 'Sport, moda, gossip', 'sport, moda, celebrità e gossip anche se citano artisti od opere', 'ESCLUSO'],
  ['Escluso', 'Mercato dell\'arte come costume', 'prezzi d\'asta e collezionisti famosi senza ricadute per istituzioni o professionisti', 'ESCLUSO'],
  ['Escluso', 'Intrattenimento e promozione commerciale', 'intrattenimento commerciale senza aggancio culturale, pubblicità, offerte, lifestyle generico', 'ESCLUSO']
];

var __pertCancelloCache = null;

/** Testo del cancello di coerenza per i prompt (dal foglio, con creazione al primo uso). */
function _pertCancelloTesto_() {
  if (__pertCancelloCache) return __pertCancelloCache;
  var righe = PERT_CANCELLO_DEFAULT;
  try {
    var ss = getMainSS();
    var sh = ss.getSheetByName(PERT_FOGLIO_CANCELLO);
    if (!sh) {
      sh = ss.insertSheet(PERT_FOGLIO_CANCELLO);
      sh.getRange(1, 1, 1, 5).setValues([['Area', 'Argomento', 'Cosa rientra', 'Tipo', 'Attivo']]).setFontWeight('bold');
      sh.getRange(2, 1, PERT_CANCELLO_DEFAULT.length, 5).setValues(PERT_CANCELLO_DEFAULT.map(function (r) { return r.concat(['SI']); }));
      sh.setFrozenRows(1);
    }
    if (sh.getLastRow() > 1) {
      var v = sh.getRange(2, 1, sh.getLastRow() - 1, 5).getValues()
        .filter(function (r) { return r[1] && String(r[4] || 'SI').toUpperCase() !== 'NO'; });
      if (v.length) righe = v;
    }
  } catch (e) { Logger.log('[Cancello] lettura: ' + e.message); }
  var inc = righe.filter(function (r) { return String(r[3]).toUpperCase() !== 'ESCLUSO'; });
  var esc = righe.filter(function (r) { return String(r[3]).toUpperCase() === 'ESCLUSO'; });
  var fmt = function (r) { return '- ' + r[0] + ': ' + r[1] + ' — ' + r[2]; };
  __pertCancelloCache = 'CANCELLO DI COERENZA DELL\'OSSERVATORIO CULTURALE (Sinopia) — pubblico: professionisti di musei, '
    + 'enti culturali, pubbliche amministrazioni, progettisti culturali.\n'
    + 'ARGOMENTI INCLUSI (un contenuto è pertinente se rientra in almeno uno):\n' + inc.map(fmt).join('\n') + '\n'
    + 'ARGOMENTI ESCLUSI:\n' + esc.map(fmt).join('\n') + '\n'
    + 'Per i BANDI: pertinenti se beneficiari o oggetto riguardano la cultura (enti culturali, musei, patrimonio, spettacolo, '
    + 'biblioteche, turismo culturale, servizi culturali, restauro); non pertinenti lavori o forniture generiche senza componente culturale.\n'
    + 'SCALA: 80-100 centrale e utile; 60-79 pertinente; 35-59 marginale o generico; 0-34 fuori perimetro.';
  return __pertCancelloCache;
}

// ---------------------------------------------------------------------------
// Valutazione: Claude a lotti (con esempi della redazione) + euristica di riserva
// ---------------------------------------------------------------------------

/** Esempi decisi dalla redazione (ultimi 12 SI + 12 NO) da mettere nel prompt. */
function _pertEsempiPrompt_() {
  try {
    var sh = getMainSS().getSheetByName(PERT_FOGLIO_ESEMPI);
    if (!sh || sh.getLastRow() < 2) return '';
    var v = sh.getRange(2, 1, sh.getLastRow() - 1, 6).getValues();   // Data, Categoria, Titolo, Fonte, Decisione, Nota
    var si = [], no = [];
    for (var i = v.length - 1; i >= 0 && (si.length < 12 || no.length < 12); i--) {
      var d = String(v[i][4] || '').toUpperCase();
      var riga = '- (' + v[i][1] + ') ' + String(v[i][2] || '').substring(0, 120) + (v[i][5] ? ' — nota redazione: ' + String(v[i][5]).substring(0, 100) : '');
      if (d === 'SI' && si.length < 12) si.push(riga);
      if (d === 'NO' && no.length < 12) no.push(riga);
    }
    if (!si.length && !no.length) return '';
    return '\nDECISIONI DELLA REDAZIONE (esempi da seguire per tarare il giudizio):\n'
      + (si.length ? 'PUBBLICATI (pertinenti):\n' + si.join('\n') + '\n' : '')
      + (no.length ? 'RIFIUTATI (non pertinenti):\n' + no.join('\n') + '\n' : '');
  } catch (e) { return ''; }
}

/**
 * items: [{key, tipo, titolo, testo, fonte}]
 * @return mappa key → {p:0-100, motivo}; {} se l'API non risponde.
 */
function _pertClaudeBatch_(items, esempi) {
  var apiKey = (typeof _claudeKey_ === 'function') ? _claudeKey_() : null;
  if (!apiKey || !items.length) return {};
  var elenco = items.map(function (it, i) {
    return (i + 1) + '. [' + it.key + '] (' + it.tipo + ') ' + String(it.titolo || '').substring(0, 180)
      + (it.fonte ? ' — fonte: ' + String(it.fonte).substring(0, 60) : '')
      + (it.testo ? ' — ' + String(it.testo).substring(0, 320) : '');
  }).join('\n');
  var prompt = _pertCancelloTesto_() + '\n' + (esempi || '') + '\n'   // v4.28.72 — stesso cancello registrato del revisore
    + 'Valuta la pertinenza di ciascun contenuto rispetto al perimetro (0-100) e indica in massimo '
    + '12 parole il motivo. Giudica il contenuto, non la fama della fonte.\n\n'
    + 'Contenuti:\n' + elenco + '\n\n'
    + 'Rispondi SOLO con un array JSON valido, un elemento per contenuto, stesso id:\n'
    + '[{"id":"<id>","pertinenza":0-100,"motivo":"..."}]';
  try {
    var resp = UrlFetchApp.fetch('https://api.anthropic.com/v1/messages', {
      method: 'post', muteHttpExceptions: true,
      headers: { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      payload: JSON.stringify({
        model: (typeof OC_CLAUDE_MODEL !== 'undefined' ? OC_CLAUDE_MODEL : 'claude-haiku-4-5-20251001'),
        max_tokens: 2000,
        messages: [{ role: 'user', content: prompt }]
      })
    });
    if (resp.getResponseCode() !== 200) { Logger.log('[Pertinenza] HTTP ' + resp.getResponseCode()); return {}; }
    var body = JSON.parse(resp.getContentText());
    var txt = (body.content && body.content[0] && body.content[0].text) || '';
    var m = txt.match(/\[[\s\S]*\]/);
    if (!m) return {};
    var out = {};
    JSON.parse(m[0]).forEach(function (o) {
      var p = Number(o && o.pertinenza);
      if (!o || !o.id || isNaN(p)) return;
      out[String(o.id)] = { p: Math.max(0, Math.min(100, Math.round(p))), motivo: String(o.motivo || '').substring(0, 120) };
    });
    return out;
  } catch (e) {
    Logger.log('[Pertinenza] errore API: ' + e.message);
    return {};
  }
}

/** Euristica di riserva: punteggio PROVVISORIO (stato da_valutare), mai definitivo. */
function _pertEuristica_(testo) {
  var v = String(testo || '').toLowerCase();
  var pos = v.match(/muse[oi]|museum|patrimon|heritage|archeolog|restaur|conservazion|bibliotec|archivi|beni culturali|mostra|esposizion|curator|allestiment|politiche culturali|ministero della cultura|\bmic\b|pnrr|bando|avviso pubblico|finanziament|fondazion|accessibilit|inclusion|\blis\b|audience|mediazion|educazione al patrimonio|welfare culturale|digitalizzazion|intelligenza artificiale|turismo culturale|borgh|unesco|capitale (italiana|europea) della cultura|spettacolo dal vivo|teatro|festival culturale|industrie (culturali|creative)/g) || [];
  var neg = v.match(/calcio|serie a\b|campionato|gossip|celebrit|influencer|moda|fashion|sfilata|red carpet|borsa|spread|cronaca nera|omicidio|incidente|meteo|oroscopo|ricetta|shopping|box office|reality|asta record|battuto all'asta/g) || [];
  var p;
  if (pos.length && !neg.length) p = Math.min(80, 60 + 5 * pos.length);
  else if (pos.length && neg.length) p = 50;
  else if (neg.length) p = 25;
  else p = 45;
  return { p: p, motivo: PERT_EURISTICA + ' (' + pos.length + ' termini culturali)' };
}

/** Valuta una lista di items: Claude a lotti, euristica dove l'API non risponde. */
function _pertValuta_(items) {
  var out = {}, esempi = items.length ? _pertEsempiPrompt_() : '';
  for (var i = 0; i < items.length; i += PERT_LOTTO) {
    var lotto = items.slice(i, i + PERT_LOTTO);
    var esiti = _pertClaudeBatch_(lotto, esempi);
    lotto.forEach(function (it) {
      out[it.key] = esiti[it.key] || _pertEuristica_(it.titolo + ' ' + it.testo + ' ' + it.fonte);
    });
  }
  return out;
}

function _pertEAI_(motivo) { return String(motivo || '').indexOf(PERT_EURISTICA) !== 0; }

/** Stato di revisione assegnato dal giudizio dell'agente. */
function _pertStatoDa_(e, soglie) {
  if (!e) return '';
  if (!_pertEAI_(e.motivo)) return 'da_valutare';
  soglie = soglie || _pertSoglie_();
  if (e.p >= soglie.auto) return 'pubblicato_auto';
  if (e.p < soglie.scarto) return 'scartato_auto';
  return 'in_revisione';
}

// ---------------------------------------------------------------------------
// CANCELLO — visibilità nelle pagine dell'app (usato dai provider)
// ---------------------------------------------------------------------------

var __gateCache = null;
function _gateAttivo_() {
  if (__gateCache !== null) return __gateCache;
  try { __gateCache = PropertiesService.getScriptProperties().getProperty('OC_GATE_ATTIVO') === 'on'; }
  catch (e) { __gateCache = false; }
  return __gateCache;
}

/**
 * true se il contenuto può essere mostrato. A cancello spento: sempre.
 * A cancello attivo: solo pubblicato_auto/approvato, oppure se salvato
 * da un utente (non spariscono dalla sua area personale).
 */
function _gateVisibile_(statoRevisione, salvato) {
  if (!_gateAttivo_()) return true;
  if (salvato === true || String(salvato).toLowerCase() === 'true') return true;
  return !!PERT_STATI_VISIBILI[String(statoRevisione || '').trim()];
}

/** Indice (0-based) della colonna Revisione in un header, -1 se assente. */
function _gateColonna_(head) {
  for (var i = 0; i < head.length; i++) if (String(head[i] || '').trim() === PERT_COL_REV) return i;
  return -1;
}

function gateImposta(attivo, token) {
  if (!_ocSoloInterno_(token)) return _ocVietato_('gateImposta');
  PropertiesService.getScriptProperties().setProperty('OC_GATE_ATTIVO', attivo ? 'on' : 'off');
  __gateCache = null;
  return gateStato();
}

/** Conteggi per categoria e stato: base per decidere quando attivare il cancello. */
function gateStato() {
  var out = { cancelloAttivo: _gateAttivo_(), soglie: _pertSoglie_(), categorie: {} };
  ['news', 'bando', 'podcast', 'libro', 'editoria', 'norma', 'agenti'].forEach(function (t) {
    try {
      var cfg = _pertConfig_(t);
      if (!cfg.sh || cfg.sh.getLastRow() < 2) { out.categorie[t] = { assente: true }; return; }
      var v = cfg.sh.getDataRange().getValues();
      var h = v[0].map(function (x) { return String(x || '').trim(); });
      var c = cfg.colonne(h), iR = h.indexOf(PERT_COL_REV);
      var cnt = { attivi: 0, nonValutati: 0 };
      var finestra = cfg.finestra ? Math.max(1, v.length - cfg.finestra) : 1;
      for (var r = finestra; r < v.length; r++) {
        if (!v[r][c.iId] || !cfg.attivo(v[r], c)) continue;
        // i bandi scaduti non sono mai esposti né valutati: contati a parte
        if (!cfg.daValutare(v[r], c)) { cnt.scadutiNonEsposti = (cnt.scadutiNonEsposti || 0) + 1; continue; }
        cnt.attivi++;
        var s = iR >= 0 ? String(v[r][iR] || '') : '';
        if (!s) cnt.nonValutati++; else cnt[s] = (cnt[s] || 0) + 1;
      }
      out.categorie[t] = cnt;
    } catch (e) { out.categorie[t] = { errore: e.message }; }
  });
  return out;
}

// ---------------------------------------------------------------------------
// Configurazione per categoria
// ---------------------------------------------------------------------------

function _pertKeyNews_(url, titolo) {
  var u = String(url || '').trim().toLowerCase().replace(/[?#].*$/, '').replace(/\/+$/, '').replace(/^https?:\/\/(www\.)?/, '');
  return u || ('t:' + String(titolo || '').trim().toLowerCase().substring(0, 120));
}

function _pertBool_(x) { return x === true || String(x).toLowerCase() === 'true'; }

function _pertConfig_(tipo) {
  var ss = getMainSS();
  var col = function (h, nomi) { for (var i = 0; i < nomi.length; i++) { var j = h.indexOf(nomi[i]); if (j >= 0) return j; } return -1; };
  var sheetName = function (key, def) { return (typeof SH !== 'undefined' && SH && SH[key]) ? SH[key] : def; };
  var base = {
    chiave: function (row, c) { return _pertKeyNews_(c.iLink >= 0 ? row[c.iLink] : '', row[c.iTit]); },
    salvato: function (row, c) { return c.iSalv >= 0 && _pertBool_(row[c.iSalv]); },
    fonte: function (row, c) { return c.iFonte >= 0 ? String(row[c.iFonte] || '') : ''; },
    testo: function (row, c) { return c.iTxt >= 0 ? String(row[c.iTxt] || '') : ''; },
    daValutare: function () { return true; },
    categoria: function () { return tipo; }
  };
  var cfg;
  if (tipo === 'news') {
    cfg = { sh: ss.getSheetByName(sheetName('ITEMS', 'Items')), foglio: 'Items', tipo: 'news', finestra: 1500,
      colonne: function (h) {
        return { iId: h.indexOf('ID'), iTit: h.indexOf('Titolo'), iLink: h.indexOf('FonteURL'), iFonte: h.indexOf('Fonte'),
                 iTxt: col(h, ['SommarioAI', 'Estratto']), iEst: h.indexOf('Estratto'), iArch: h.indexOf('Archiviato'), iSalv: h.indexOf('Salvato') };
      },
      attivo: function (row, c) { return !_pertBool_(row[c.iArch]); },
      testo: function (row, c) { return String((c.iTxt >= 0 && row[c.iTxt]) || (c.iEst >= 0 && row[c.iEst]) || ''); },
      // segnalazioni della community: già moderate da un umano
      statoFisso: function (row, c) { return /^COMM-/i.test(String(row[c.iId] || '')) ? 'approvato' : ''; }
    };
  } else if (tipo === 'bando') {
    cfg = { sh: ss.getSheetByName('Bandi_v5'), foglio: 'Bandi_v5', tipo: 'bando',
      colonne: function (h) {
        return { iId: COL_B.ID - 1, iTit: COL_B.TITOLO - 1, iFonte: COL_B.ENTE - 1, iTxt: COL_B.SOMMARIO - 1,
                 iSett: COL_B.SETTORE - 1, iStato: COL_B.STATO_RECORD - 1, iStatus: COL_B.STATUS - 1,
                 iSalv: COL_B.SALVATO - 1, iScad: COL_B.SCADENZA - 1, iLink: COL_B.URL_BANDO - 1 };
      },
      chiave: function (row, c) { return String(row[c.iId] || ''); },
      attivo: function (row, c) {
        return String(row[c.iStato] || '').toLowerCase() !== 'archiviato' && String(row[c.iStatus] || '').toLowerCase() !== 'esito';
      },
      testo: function (row, c) { return String(row[c.iTxt] || '') + (row[c.iSett] ? ' — settore: ' + row[c.iSett] : ''); },
      // i bandi già scaduti non vengono mostrati: inutile valutarli
      daValutare: function (row, c) {
        var s = row[c.iScad]; var d = (s instanceof Date) ? s : (s ? new Date(s) : null);
        return !(d && !isNaN(d.getTime()) && d.getTime() < Date.now() - 86400000);
      }
    };
  } else if (tipo === 'podcast') {   // foglio Podcast: podcast + video (ID VID…)
    cfg = { sh: ss.getSheetByName(sheetName('PODCAST', 'Podcast')), foglio: 'Podcast', tipo: 'podcast',
      colonne: function (h) {
        return { iId: h.indexOf('ID'), iTit: h.indexOf('Titolo'), iLink: col(h, ['Link', 'URL', 'Url']), iFonte: col(h, ['Serie', 'Fonte']),
                 iTxt: col(h, ['SommarioAI', 'Tematica']), iStato: col(h, ['StatoRecord', 'Stato_Record']), iSalv: col(h, ['Salvato', 'DaAscoltare']) };
      },
      attivo: function (row, c) { return c.iStato < 0 || String(row[c.iStato] || '').toLowerCase() !== 'archiviato'; },
      categoria: function (row, c) { return String(row[c.iId] || '').indexOf('VID') === 0 ? 'video' : 'podcast'; }
    };
  } else if (tipo === 'libro') {
    cfg = { sh: ss.getSheetByName(sheetName('LIBRI', 'Pubblicazioni')), foglio: 'Pubblicazioni', tipo: 'libro',
      colonne: function (h) {
        return { iId: h.indexOf('ID'), iTit: h.indexOf('Titolo'), iLink: col(h, ['Link', 'URL']), iFonte: col(h, ['Editore', 'Autore', 'Fonte']),
                 iTxt: col(h, ['Descrizione', 'Tematica']), iStato: col(h, ['Stato', 'StatoRecord']), iSalv: h.indexOf('Salvato') };
      },
      attivo: function (row, c) { return c.iStato < 0 || String(row[c.iStato] || '').toLowerCase() !== 'archiviato'; }
    };
  } else if (tipo === 'editoria') {
    cfg = { sh: ss.getSheetByName('Editoria'), foglio: 'Editoria', tipo: 'editoria',
      colonne: function (h) {
        return { iId: h.indexOf('ID'), iTit: h.indexOf('Titolo'), iLink: col(h, ['URL', 'Link']), iFonte: col(h, ['Fonte', 'Autore']),
                 iTxt: col(h, ['Note', 'Categoria']), iTipo: h.indexOf('Tipo'), iSalv: -1 };
      },
      attivo: function () { return true; },
      testo: function (row, c) { return (c.iTipo >= 0 ? '[' + row[c.iTipo] + '] ' : '') + (c.iTxt >= 0 ? String(row[c.iTxt] || '') : ''); }
    };
  } else if (tipo === 'agenti') {
    // v4.28.75 — contenuti trovati dagli agenti (AgentScanResults): escono nelle
    // newsletter dei profilati e Matrix, quindi vanno valutati come gli altri
    cfg = { sh: ss.getSheetByName('AgentScanResults'), foglio: 'AgentScanResults', tipo: 'agenti', finestra: 1500,
      colonne: function (h) {
        return { iId: h.indexOf('ID'), iTit: h.indexOf('Titolo'), iLink: h.indexOf('URL'), iFonte: col(h, ['FonteNome', 'Fonte']),
                 iTxt: h.indexOf('SommarioAI'), iTipo: h.indexOf('Tipo'), iArch: h.indexOf('Archiviato'), iSalv: h.indexOf('Salvato') };
      },
      attivo: function (row, c) { return c.iArch < 0 || !_pertBool_(row[c.iArch]); },
      testo: function (row, c) { return (c.iTipo >= 0 && row[c.iTipo] ? '[' + row[c.iTipo] + '] ' : '') + (c.iTxt >= 0 ? String(row[c.iTxt] || '') : ''); }
    };
  } else {   // norma
    cfg = { sh: ss.getSheetByName(typeof SH_NORME !== 'undefined' ? SH_NORME : 'Norme'), foglio: 'Norme', tipo: 'norma',
      colonne: function (h) {
        return { iId: h.indexOf('ID') >= 0 ? h.indexOf('ID') : 0, iTit: col(h, ['Titolo']) >= 0 ? col(h, ['Titolo']) : 1,
                 iLink: col(h, ['Link', 'URL']) >= 0 ? col(h, ['Link', 'URL']) : 3, iFonte: col(h, ['Fonte']) >= 0 ? col(h, ['Fonte']) : 2,
                 iTxt: col(h, ['Descrizione']) >= 0 ? col(h, ['Descrizione']) : 5, iStato: col(h, ['Stato']) >= 0 ? col(h, ['Stato']) : 7, iSalv: -1 };
      },
      attivo: function (row, c) { var s = String(row[c.iStato] || '').toLowerCase(); return s !== 'archiviato' && s !== 'eliminato'; } // v4.42.0
    };
  }
  for (var k in base) if (!cfg[k]) cfg[k] = base[k];
  if (!cfg.statoFisso) cfg.statoFisso = function () { return ''; };
  return cfg;
}

// ---------------------------------------------------------------------------
// Fogli di servizio: colonne, coda, esempi
// ---------------------------------------------------------------------------

function _pertColonne_(sh) {
  var head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(function (x) { return String(x || '').trim(); });
  var out = {};
  [['iP', PERT_COL], ['iM', PERT_COL_MOT], ['iR', PERT_COL_REV]].forEach(function (p) {
    var i = head.indexOf(p[1]);
    if (i < 0) { i = sh.getLastColumn(); sh.getRange(1, i + 1).setValue(p[1]).setFontWeight('bold'); head.push(p[1]); }
    out[p[0]] = i;
  });
  return out;
}

function _pertCodaSheet_() {
  var ss = getMainSS();
  var sh = ss.getSheetByName(PERT_FOGLIO_CODA);
  if (!sh) {
    sh = ss.insertSheet(PERT_FOGLIO_CODA);
    sh.getRange(1, 1, 1, 12).setValues([['Data', 'Categoria', 'Foglio', 'ID', 'Titolo', 'Fonte', 'Link',
      'PunteggioAgente', 'MotivoAgente', 'Decisione', 'Nota', 'Applicata']]).setFontWeight('bold').setBackground('#F1E6D6');
    sh.setFrozenRows(1);
    sh.setColumnWidth(5, 420); sh.setColumnWidth(9, 260); sh.setColumnWidth(11, 220);
    try {
      var regola = SpreadsheetApp.newDataValidation().requireValueInList(['SI', 'NO'], true).setAllowInvalid(false).build();
      sh.getRange(2, 10, 5000, 1).setDataValidation(regola);
    } catch (e) {}
  }
  return sh;
}

function _pertEsempiSheet_() {
  var ss = getMainSS();
  var sh = ss.getSheetByName(PERT_FOGLIO_ESEMPI);
  if (!sh) {
    sh = ss.insertSheet(PERT_FOGLIO_ESEMPI);
    sh.getRange(1, 1, 1, 7).setValues([['Data', 'Categoria', 'Titolo', 'Fonte', 'Decisione', 'Nota', 'PunteggioAgente']]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  return sh;
}

// ---------------------------------------------------------------------------
// Batch: valuta i contenuti senza stato, assegna lo stato, accoda i dubbi
// ---------------------------------------------------------------------------

/**
 * @param {Object} [opts] { dryRun, capNews:90, capBandi:45, capAltri:40, solo:'news'|... , token }
 */
function pertBatchNotturno(opts) {
  if (!_ocSoloInterno_(opts && opts.token)) return _ocVietato_('pertBatchNotturno');
  opts = opts || {};
  var cap = { news: opts.capNews || 90, bando: opts.capBandi || 45 };
  var rep = { ok: true, dryRun: opts.dryRun === true, perCategoria: {} };
  var cat = opts.solo ? [opts.solo] : ['news', 'bando', 'podcast', 'libro', 'editoria', 'norma', 'agenti'];
  var inizio = Date.now();
  cat.forEach(function (t) {
    if (Date.now() - inizio > 240000) { rep.perCategoria[t] = { rinviato: 'tempo esaurito, al prossimo giro' }; return; }
    try { rep.perCategoria[t] = _pertBatchFoglio_(t, cap[t] || opts.capAltri || 40, opts); }
    catch (e) { rep.perCategoria[t] = { ok: false, errore: e.message }; }
  });
  Logger.log('[Pertinenza] ' + JSON.stringify(Object.keys(rep.perCategoria).map(function (k) { return k + ':' + (rep.perCategoria[k].riepilogo || rep.perCategoria[k].errore || rep.perCategoria[k].rinviato || ''); })));
  return rep;
}

function _pertBatchFoglio_(tipo, cap, opts) {
  var dryRun = opts.dryRun === true;
  var cfg = _pertConfig_(tipo);
  if (!cfg.sh || cfg.sh.getLastRow() < 2) return { ok: false, errore: 'foglio ' + cfg.foglio + ' assente o vuoto' };
  var pc = dryRun ? null : _pertColonne_(cfg.sh);
  var v = cfg.sh.getDataRange().getValues();
  var h = v[0].map(function (x) { return String(x || '').trim(); });
  var c = cfg.colonne(h);
  var iP = pc ? pc.iP : h.indexOf(PERT_COL), iM = pc ? pc.iM : h.indexOf(PERT_COL_MOT), iR = pc ? pc.iR : h.indexOf(PERT_COL_REV);
  var soglie = _pertSoglie_();
  var limite = cfg.finestra ? Math.max(1, v.length - cfg.finestra) : 1;

  // candidati: attivi, senza stato o "da_valutare", dai più recenti (in fondo al foglio)
  var cand = [], fissi = [];
  for (var r = v.length - 1; r >= limite && cand.length < cap; r--) {
    if (!v[r][c.iId] || !cfg.attivo(v[r], c) || !cfg.daValutare(v[r], c)) continue;
    var st = iR >= 0 ? String(v[r][iR] || '') : '';
    if (st && st !== 'da_valutare') continue;
    var fisso = cfg.statoFisso(v[r], c);
    if (fisso) { fissi.push({ r: r, stato: fisso }); continue; }
    cand.push({ r: r, key: String(v[r][c.iId]), tipo: cfg.categoria(v[r], c), titolo: String(v[r][c.iTit] || ''),
                testo: cfg.testo(v[r], c), fonte: cfg.fonte(v[r], c) });
  }
  var rep = { ok: true, dryRun: dryRun, foglio: cfg.foglio, candidati: cand.length + fissi.length };
  if (dryRun) { rep.riepilogo = cfg.foglio + ': ' + rep.candidati + ' da valutare'; return rep; }

  var esiti = _pertValuta_(cand);
  var colP = v.slice(1).map(function (row) { return [iP < row.length ? row[iP] : '']; });
  var colM = v.slice(1).map(function (row) { return [iM < row.length ? row[iM] : '']; });
  var colR = v.slice(1).map(function (row) { return [iR < row.length ? row[iR] : '']; });
  var conta = { pubblicato_auto: 0, in_revisione: 0, scartato_auto: 0, da_valutare: 0, approvato: 0 };
  var coda = [], ora = new Date();
  fissi.forEach(function (f) { colR[f.r - 1] = [f.stato]; conta[f.stato] = (conta[f.stato] || 0) + 1; });
  cand.forEach(function (x) {
    var e = esiti[x.key]; if (!e) return;
    var stato = _pertStatoDa_(e, soglie);
    colP[x.r - 1] = [e.p]; colM[x.r - 1] = [e.motivo]; colR[x.r - 1] = [stato];
    conta[stato] = (conta[stato] || 0) + 1;
    if (stato === 'in_revisione') {
      coda.push([ora, x.tipo, cfg.foglio, x.key, x.titolo.substring(0, 300), x.fonte.substring(0, 80),
                 String(c.iLink >= 0 ? v[x.r][c.iLink] || '' : '').substring(0, 300), e.p, e.motivo, '', '', '']);
    }
  });
  if (cand.length || fissi.length) {
    if (!_ocStessaColonna_(cfg.sh, c.iId, v)) {
      return { ok: false, foglio: cfg.foglio, errore: 'foglio modificato durante la valutazione: nessuna scrittura, riprovare' };
    }
    cfg.sh.getRange(2, iP + 1, colP.length, 1).setValues(colP);
    cfg.sh.getRange(2, iM + 1, colM.length, 1).setValues(colM);
    cfg.sh.getRange(2, iR + 1, colR.length, 1).setValues(colR);
    if (coda.length) {
      var shC = _pertCodaSheet_();
      shC.getRange(shC.getLastRow() + 1, 1, coda.length, 12).setValues(coda);
    }
  }
  rep.stati = conta;
  rep.riepilogo = cfg.foglio + ': ' + cand.length + ' valutati → ' + conta.pubblicato_auto + ' pubblicati, ' +
    conta.in_revisione + ' in revisione, ' + conta.scartato_auto + ' scartati, ' + conta.da_valutare + ' da rivalutare' +
    (fissi.length ? ', ' + fissi.length + ' già moderati' : '');
  return rep;
}

// ---------------------------------------------------------------------------
// Decisioni della redazione → stato + esempi di addestramento
// ---------------------------------------------------------------------------

/** Applica le decisioni SI/NO scritte nel foglio RevisioneContenuti. */
function pertApplicaDecisioni(opts) {
  if (!_ocSoloInterno_(opts && opts.token)) return _ocVietato_('pertApplicaDecisioni');
  var shC = getMainSS().getSheetByName(PERT_FOGLIO_CODA);
  if (!shC || shC.getLastRow() < 2) return { ok: true, applicate: 0 };
  var q = shC.getRange(2, 1, shC.getLastRow() - 1, 12).getValues();
  var perFoglio = {}, daSegnare = [];
  q.forEach(function (row, i) {
    var dec = String(row[9] || '').trim().toUpperCase();
    // una decisione umana vale anche sopra quella del revisore AI (che resta correggibile)
    if ((dec !== 'SI' && dec !== 'NO') || (row[11] && String(row[11]).indexOf('revisore') !== 0)) return;
    (perFoglio[row[2]] = perFoglio[row[2]] || []).push({ i: i, id: String(row[3]), dec: dec, row: row });
  });
  var tipoDi = { Items: 'news', Bandi_v5: 'bando', Podcast: 'podcast', Pubblicazioni: 'libro', Editoria: 'editoria', Norme: 'norma', AgentScanResults: 'agenti' };
  var esempi = [], ora = new Date(), applicate = 0, nonTrovate = 0;
  Object.keys(perFoglio).forEach(function (foglio) {
    var cfg = _pertConfig_(tipoDi[foglio] || 'news');
    if (!cfg.sh) return;
    var pc = _pertColonne_(cfg.sh);
    var v = cfg.sh.getDataRange().getValues();
    var c = cfg.colonne(v[0].map(function (x) { return String(x || '').trim(); }));
    var riga = {};
    for (var r = 1; r < v.length; r++) riga[String(v[r][c.iId])] = r + 1;
    perFoglio[foglio].forEach(function (d) {
      var nr = riga[d.id];
      if (!nr) { daSegnare.push([d.i, 'riga non trovata']); nonTrovate++; return; }
      cfg.sh.getRange(nr, pc.iR + 1).setValue(d.dec === 'SI' ? 'approvato' : 'rifiutato');
      esempi.push([ora, d.row[1], d.row[4], d.row[5], d.dec, d.row[10], d.row[7]]);
      daSegnare.push([d.i, ora]); applicate++;
    });
  });
  daSegnare.forEach(function (s) { shC.getRange(s[0] + 2, 12).setValue(s[1]); });
  if (esempi.length) {
    var shE = _pertEsempiSheet_();
    shE.getRange(shE.getLastRow() + 1, 1, esempi.length, 7).setValues(esempi);
  }
  return { ok: true, applicate: applicate, nonTrovate: nonTrovate, nuoviEsempi: esempi.length };
}

// ---------------------------------------------------------------------------
// REVISORE DI SECONDO LIVELLO (v4.28.69) — riesame dei casi dubbi con un
// modello più capace. Decide i casi chiari (SI/NO, stati *_revisore, sempre
// correggibili dalla redazione e mai usati come esempi di addestramento);
// lascia alla redazione solo i veri dubbi, con parere e PRIORITÀ di esposizione.
// ---------------------------------------------------------------------------

var PERT_LOTTO_REVISORE = 10;

function _pertModelloRevisore_() {
  // v4.30.0 D4 — default Sonnet (prima Opus ogni ora: unico job AI non sospeso, costo non presidiato).
  // Per tornare a Opus: property OC_PERT_MODELLO_REVISORE = claude-opus-5-5
  try { return PropertiesService.getScriptProperties().getProperty('OC_PERT_MODELLO_REVISORE') || 'claude-sonnet-4-6'; }
  catch (e) { return 'claude-sonnet-4-6'; }
}

/** items: [{key, tipo, titolo, testo, fonte, p, motivo}] → mappa key → {decisione, motivo}. */
function _pertRevisoreBatch_(items, esempi) {
  var apiKey = (typeof _claudeKey_ === 'function') ? _claudeKey_() : null;
  if (!apiKey || !items.length) return {};
  var elenco = items.map(function (it, i) {
    return (i + 1) + '. [' + it.key + '] (' + it.tipo + ') ' + String(it.titolo || '').substring(0, 200)
      + (it.fonte ? ' — fonte: ' + String(it.fonte).substring(0, 60) : '')
      + (it.testo ? ' — ' + String(it.testo).substring(0, 500) : '')
      + ' — primo giudizio: ' + it.p + '/100 (' + String(it.motivo || '').substring(0, 80) + ')';
  }).join('\n');
  // v4.28.72 — il revisore DECIDE in base al CANCELLO DI COERENZA registrato
  // (foglio CancelloCoerenza: argomenti pertinenti per area + argomenti esclusi).
  // Istruzione Silvano 15/10: argomenti dalle categorie della web app e dalle
  // tematiche arte, cultura, musei, sviluppo sociale a base culturale, turismo culturale.
  var prompt = _pertCancelloTesto_() + '\n' + (esempi || '') + '\n'
    + 'Sei il REVISORE della redazione e DECIDI tu la pubblicazione, applicando il CANCELLO DI COERENZA qui sopra.\n'
    + 'Per ciascun contenuto:\n'
    + '- "SI" se rientra in ALMENO UN argomento INCLUSO (anche in modo indiretto o divulgativo): indica quale in "argomento";\n'
    + '- "NO" se non rientra in nessun argomento incluso, oppure rientra solo in argomenti ESCLUSI: in "argomento" scrivi l\'esclusione;\n'
    + '- "DUBBIO" SOLO se il contenuto è davvero in bilico tra un argomento incluso e uno escluso (caso raro).\n'
    + 'Le decisioni della redazione riportate sopra hanno la precedenza: casi simili vanno decisi allo stesso modo. '
    + 'Motivo in massimo 15 parole.\n\n'
    + 'Contenuti:\n' + elenco + '\n\n'
    + 'Rispondi SOLO con un array JSON valido, un elemento per contenuto, stesso id:\n'
    + '[{"id":"<id>","decisione":"SI|NO|DUBBIO","argomento":"<area: argomento>","motivo":"..."}]';
  try {
    var resp = UrlFetchApp.fetch('https://api.anthropic.com/v1/messages', {
      method: 'post', muteHttpExceptions: true,
      headers: { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01', 'content-type': 'application/json',
                 'anthropic-beta': 'server-side-fallback-2026-07-01' },
      payload: JSON.stringify({
        model: _pertModelloRevisore_(),
        max_tokens: 4000,
        output_config: { effort: 'low' },
        fallbacks: 'default',
        messages: [{ role: 'user', content: prompt }]
      })
    });
    if (resp.getResponseCode() !== 200) { Logger.log('[Revisore] HTTP ' + resp.getResponseCode() + ' ' + resp.getContentText().substring(0, 200)); return {}; }
    var body = JSON.parse(resp.getContentText());
    if (body.stop_reason === 'refusal') return {};
    var txt = (body.content || []).filter(function (b) { return b.type === 'text'; }).map(function (b) { return b.text; }).join('\n');
    var m = txt.match(/\[[\s\S]*\]/);
    if (!m) return {};
    var out = {};
    JSON.parse(m[0]).forEach(function (o) {
      var d = String(o && o.decisione || '').toUpperCase();
      if (!o || !o.id || ['SI', 'NO', 'DUBBIO'].indexOf(d) < 0) return;
      var arg = String(o.argomento || '').substring(0, 60);
      out[String(o.id)] = { decisione: d, argomento: arg, motivo: (arg ? '[' + arg + '] ' : '') + String(o.motivo || '').substring(0, 120) };
    });
    return out;
  } catch (e) {
    Logger.log('[Revisore] errore API: ' + e.message);
    return {};
  }
}

/**
 * v4.28.74 — Diagnostica dell'accesso all'API di Claude (sola lettura): una
 * chiamata minima per ciascun modello usato. Restituisce codice HTTP e messaggio
 * d'errore dell'API (MAI la chiave). Serve quando gli agenti ripiegano tutti
 * sull'euristica / "non risposti".
 */
function pertTestApi(token) {
  if (!_ocSoloInterno_(token)) return _ocVietato_('pertTestApi');
  var apiKey = (typeof _claudeKey_ === 'function') ? _claudeKey_() : null;
  if (!apiKey) return { ok: false, errore: 'CLAUDE_API_KEY assente nelle ScriptProperties' };
  var prova = function (model, extra) {
    var payload = { model: model, max_tokens: 64, messages: [{ role: 'user', content: 'Rispondi solo: ok' }] };
    for (var k in (extra || {})) payload[k] = extra[k];
    try {
      var r = UrlFetchApp.fetch('https://api.anthropic.com/v1/messages', {
        method: 'post', muteHttpExceptions: true,
        headers: { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
        payload: JSON.stringify(payload)
      });
      var body = {}; try { body = JSON.parse(r.getContentText()); } catch (e) {}
      return { modello: model, http: r.getResponseCode(),
               esito: r.getResponseCode() === 200 ? 'OK' : ((body.error && body.error.type) || 'errore'),
               messaggio: (body.error && body.error.message) ? String(body.error.message).substring(0, 240) : '' };
    } catch (e) { return { modello: model, http: 0, esito: 'eccezione', messaggio: e.message }; }
  };
  return { ok: true,
           primoLivello: prova(typeof OC_CLAUDE_MODEL !== 'undefined' ? OC_CLAUDE_MODEL : 'claude-haiku-4-5-20251001'),
           revisore: prova(_pertModelloRevisore_(), { output_config: { effort: 'low' } }) };
}

/** Priorità di esposizione: news recenti e bandi in scadenza vicina prima. */
function _pertPriorita_(tipo, row, h) {
  var giorni = function (v) { var d = (v instanceof Date) ? v : (v ? new Date(v) : null); return (d && !isNaN(d.getTime())) ? (d.getTime() - Date.now()) / 86400000 : null; };
  if (tipo === 'bando') {
    var g = giorni(row[(typeof COL_B !== 'undefined' ? COL_B.SCADENZA : 13) - 1]);
    return (g !== null && g <= 60) ? 'ALTA' : (g !== null && g <= 150 ? 'MEDIA' : 'BASSA');
  }
  var iD = h.indexOf('DataAcquisizione') >= 0 ? h.indexOf('DataAcquisizione') : h.indexOf('DataRilevamento');
  var v = iD >= 0 ? row[iD] : '';
  var ms = (v instanceof Date) ? v.getTime() : ((typeof _ocDataMs_ === 'function' ? _ocDataMs_(v) : 0) || new Date(v).getTime() || 0);
  var eta = ms ? (Date.now() - ms) / 86400000 : 999;
  return eta <= 14 ? 'ALTA' : (eta <= 45 ? 'MEDIA' : 'BASSA');
}

/**
 * v4.28.75 — Campione in sola lettura delle decisioni del revisore AI senza
 * decisione della redazione (per verificarne la taratura). Solo titoli, fonte,
 * categoria e motivo: nessun dato personale.
 * @param {Object} [opts] { tipo:'NO'|'SI'|'DUBBIO', n:30, token }
 */
function pertCampioneRevisore(opts) {
  opts = opts || {};
  if (!_ocSoloInterno_(opts.token)) return _ocVietato_('pertCampioneRevisore');
  var tipo = String(opts.tipo || 'NO').toUpperCase(), n = Math.min(Number(opts.n) || 30, 100);
  var shC = getMainSS().getSheetByName(PERT_FOGLIO_CODA);
  if (!shC || shC.getLastRow() < 2) return { ok: true, totale: 0, campione: [] };
  var q = shC.getRange(2, 1, shC.getLastRow() - 1, 14).getValues();
  var sel = q.filter(function (r) {
    if (r[9]) return false;                                      // già decisa dalla redazione
    var app = String(r[11] || ''), par = String(r[13] || '');
    if (tipo === 'DUBBIO') return par.indexOf('dubbio:') === 0;
    return app === 'revisore AI: ' + tipo;
  });
  // campione distribuito su tutta la lista (non solo i primi)
  var passo = Math.max(1, Math.floor(sel.length / n)), out = [];
  for (var i = 0; i < sel.length && out.length < n; i += passo) {
    var r = sel[i];
    out.push({ categoria: r[1], titolo: String(r[4] || '').substring(0, 160), fonte: String(r[5] || '').substring(0, 60),
               punteggio: r[7], parere: String(r[13] || '').substring(0, 200) });
  }
  return { ok: true, tipo: tipo, totale: sel.length, campione: out };
}

/**
 * Riesamina i casi in coda (senza decisione) con il revisore di secondo livello.
 * @param {Object} [opts] { cap:60, token }
 */
function pertSecondoParere(opts) {
  if (!_ocSoloInterno_(opts && opts.token)) return _ocVietato_('pertSecondoParere');
  opts = opts || {};
  var cap = Math.min(Number(opts.cap) || 60, 150);
  var shC = getMainSS().getSheetByName(PERT_FOGLIO_CODA);
  if (!shC || shC.getLastRow() < 2) return { ok: true, esaminati: 0 };
  if (shC.getRange(1, 13).getValue() !== 'Priorita') shC.getRange(1, 13, 1, 2).setValues([['Priorita', 'ParereRevisore']]).setFontWeight('bold');
  var q = shC.getRange(2, 1, shC.getLastRow() - 1, 14).getValues();
  // v4.28.71 — RIESAME dei NO del revisore con le istruzioni ricalibrate (una
  // volta sola): le righe "revisore AI: NO" senza decisione umana tornano in
  // coda di riesame. Le decisioni scritte dalla redazione restano intatte.
  var props = PropertiesService.getScriptProperties();
  // v4.28.72 — RIESAME COMPLETO col cancello di coerenza registrato (una volta):
  // tornano in riesame tutte le righe SENZA decisione della redazione, tranne
  // quelle già pubblicate dal revisore (i suoi NO e i DUBBI vengono rivalutati).
  if (props.getProperty('OC_PERT_RIESAME_V3') !== 'fatto' || opts.riesameNo) {
    var colL = q.map(function (r) { return [r[11], r[12], r[13]]; }), riaperti = 0;
    q.forEach(function (r, i) {
      if (r[9]) return;                                        // decisione umana: intoccabile
      var app = String(r[11] || '');
      if (app === 'revisore AI: SI') return;                   // già pubblicato dal revisore
      if (app && app.indexOf('revisore') !== 0) return;        // già applicato (decisione umana)
      if (app || r[12] || r[13]) { colL[i] = ['', '', '']; r[11] = ''; r[12] = ''; r[13] = ''; riaperti++; }
    });
    if (riaperti) shC.getRange(2, 12, colL.length, 3).setValues(colL);
    props.setProperty('OC_PERT_RIESAME_V3', 'fatto');
    props.setProperty('OC_PERT_RIESAME_V2', 'fatto');
    Logger.log('[Revisore] riesame col cancello registrato: ' + riaperti + ' righe riaperte');
  }
  var daFare = [];
  for (var i = 0; i < q.length && daFare.length < cap; i++) {
    if (q[i][9] || q[i][11] || q[i][13]) continue;   // già deciso, applicato o già riesaminato
    daFare.push({ i: i, row: q[i] });
  }
  if (!daFare.length) return { ok: true, esaminati: 0, nota: 'nessun caso da riesaminare' };

  // testo completo e riga sorgente per ogni contenuto
  var tipoDi = { Items: 'news', Bandi_v5: 'bando', Podcast: 'podcast', Pubblicazioni: 'libro', Editoria: 'editoria', Norme: 'norma', AgentScanResults: 'agenti' };
  var fonti = {};
  daFare.forEach(function (d) {
    var f = d.row[2];
    if (fonti[f] || !tipoDi[f]) return;
    var cfg = _pertConfig_(tipoDi[f]);
    if (!cfg.sh) return;
    var v = cfg.sh.getDataRange().getValues();
    var h = v[0].map(function (x) { return String(x || '').trim(); });
    var c = cfg.colonne(h), riga = {};
    for (var r = 1; r < v.length; r++) riga[String(v[r][c.iId])] = r;
    fonti[f] = { cfg: cfg, v: v, h: h, c: c, riga: riga, pc: _pertColonne_(cfg.sh) };
  });
  var items = daFare.map(function (d) {
    var F = fonti[d.row[2]], r = F ? F.riga[String(d.row[3])] : null;
    return { key: 'q' + d.i, tipo: d.row[1], titolo: String(d.row[4] || ''), fonte: String(d.row[5] || ''),
             testo: (F && r) ? F.cfg.testo(F.v[r], F.c) : '', p: d.row[7], motivo: d.row[8], _d: d, _F: F, _r: r };
  });

  var esempi = _pertEsempiPrompt_(), inizio = Date.now();
  var rep = { ok: true, esaminati: 0, si: 0, no: 0, dubbi: 0, nonRisposti: 0, modello: _pertModelloRevisore_() };
  for (var k = 0; k < items.length; k += PERT_LOTTO_REVISORE) {
    if (Date.now() - inizio > 240000) { rep.rinviati = items.length - k; break; }
    var lotto = items.slice(k, k + PERT_LOTTO_REVISORE);
    var esiti = _pertRevisoreBatch_(lotto, esempi);
    lotto.forEach(function (it) {
      var e = esiti[it.key];
      if (!e) { rep.nonRisposti++; return; }
      rep.esaminati++;
      var nr = it._d.i + 2;
      if (e.decisione === 'DUBBIO') {
        var prio = (it._F && it._r) ? _pertPriorita_(it._F.cfg.tipo, it._F.v[it._r], it._F.h) : 'MEDIA';
        shC.getRange(nr, 13, 1, 2).setValues([[prio, 'dubbio: ' + e.motivo]]);
        // v4.28.71 — se era stato escluso dal revisore (prima della ricalibrazione), torna "in revisione"
        if (it._F && it._r && String(it._F.cfg.sh.getRange(it._r + 1, it._F.c.iId + 1).getValue()) === String(it._d.row[3])) {
          var _stPrima = String(it._F.cfg.sh.getRange(it._r + 1, it._F.pc.iR + 1).getValue() || '');
          if (_stPrima === 'scartato_revisore') it._F.cfg.sh.getRange(it._r + 1, it._F.pc.iR + 1).setValue('in_revisione');
        }
        rep.dubbi++;
        return;
      }
      if (it._F && it._r) {
        // scrive lo stato solo se la riga sorgente è ancora la stessa
        var rigaFoglio = it._r + 1;
        if (String(it._F.cfg.sh.getRange(rigaFoglio, it._F.c.iId + 1).getValue()) === String(it._d.row[3])) {
          it._F.cfg.sh.getRange(rigaFoglio, it._F.pc.iR + 1).setValue(e.decisione === 'SI' ? 'pubblicato_revisore' : 'scartato_revisore');
        }
      }
      shC.getRange(nr, 12, 1, 3).setValues([['revisore AI: ' + e.decisione, '', e.motivo]]);
      if (e.decisione === 'SI') rep.si++; else rep.no++;
    });
  }
  Logger.log('[Revisore] ' + JSON.stringify(rep));
  return rep;
}

/** Email giornaliera alla redazione: quanti contenuti attendono una decisione. */
function pertRiepilogoRevisione(opts) {
  if (!_ocSoloInterno_(opts && opts.token)) return _ocVietato_('pertRiepilogoRevisione');
  var shC = getMainSS().getSheetByName(PERT_FOGLIO_CODA);
  if (!shC || shC.getLastRow() < 2) return { ok: true, inAttesa: 0 };
  var q = shC.getRange(2, 1, shC.getLastRow() - 1, 14).getValues();
  var perCat = {}, perPrio = {}, tot = 0, revSi = 0, revNo = 0, daRiesaminare = 0;
  q.forEach(function (row) {
    var app = String(row[11] || '');
    if (app === 'revisore AI: SI') revSi++;
    if (app === 'revisore AI: NO') revNo++;
    if (!row[9] && !row[11]) {
      perCat[row[1]] = (perCat[row[1]] || 0) + 1; tot++;
      if (row[12]) perPrio[row[12]] = (perPrio[row[12]] || 0) + 1; else daRiesaminare++;
    }
  });
  var rep = { ok: true, inAttesa: tot, perCategoria: perCat, perPriorita: perPrio, nonAncoraRiesaminati: daRiesaminare,
              decisiDalRevisore: { si: revSi, no: revNo } };
  if (!tot || (opts && opts.senzaEmail)) return rep;
  // v4.62.0 — MESSAGGIO UNICO (Cruscotto_v1.js): il riepilogo quotidiano della coda
  // va nel messaggio della sera. Lanciato a mano (opts presente) l'email parte subito.
  if (!opts && typeof _ocMsgUnicoAttivo_ === 'function' && _ocMsgUnicoAttivo_() && typeof _ocMsgRoutine_ === 'function') {
    _ocMsgRoutine_('🗂 Revisione contenuti: ' + tot + ' in attesa (ALTA ' + (perPrio.ALTA || 0) + ', MEDIA ' + (perPrio.MEDIA || 0) + ', BASSA ' + (perPrio.BASSA || 0) + ') · foglio ' + PERT_FOGLIO_CODA);
    rep.rinviatoAlMessaggioSerale = true;
    return rep;
  }
  try {
    var url = getMainSS().getUrl() + '#gid=' + shC.getSheetId();
    var dest = (typeof _redSuperadmin_ === 'function') ? _redSuperadmin_() : Session.getEffectiveUser().getEmail();
    MailApp.sendEmail({
      to: dest,
      subject: '[OCS] Revisione contenuti: ' + tot + ' in attesa di decisione',
      htmlBody: '<div style="font-family:Arial,sans-serif;max-width:600px">'
        + '<h3 style="color:#8B3A1F">Contenuti in attesa di revisione: ' + tot + '</h3>'
        + '<p>' + Object.keys(perCat).map(function (k) { return k + ': <b>' + perCat[k] + '</b>'; }).join(' · ') + '</p>'
        + '<p>Priorità: ' + ['ALTA', 'MEDIA', 'BASSA'].map(function (k) { return k + ' <b>' + (perPrio[k] || 0) + '</b>'; }).join(' · ') + ' — <b>parti dalle ALTA</b> (ordina il foglio per la colonna Priorita).<br>Il revisore AI ha già deciso da solo ' + revSi + ' pubblicazioni e ' + revNo + ' esclusioni (correggibili scrivendo SI/NO nella colonna Decisione).</p>'
        + '<p>Apri il foglio, scrivi <b>SI</b> (pubblica) o <b>NO</b> (non pubblicare) nella colonna <b>Decisione</b>; '
        + 'se vuoi aggiungi una <b>Nota</b> col motivo: l\'agente la userà per giudicare meglio i casi simili.</p>'
        + '<p><a href="' + url + '" style="display:inline-block;background:#8B3A1F;color:#fff;padding:10px 20px;border-radius:6px;text-decoration:none">Apri RevisioneContenuti</a></p>'
        + '<p style="font-size:12px;color:#888">Le decisioni vengono applicate in automatico più volte al giorno. Finché non decidi, il contenuto non è visibile in app.</p></div>'
    });
    rep.email = dest;
  } catch (e) { rep.emailErrore = e.message; }
  return rep;
}

// ---------------------------------------------------------------------------
// Newsletter: filtro di pertinenza + cancello sulla bozza
// ---------------------------------------------------------------------------

/**
 * Filtra una lista della bozza. tipo: 'news' | 'bando' | 'podcast' | 'libro'.
 * Usa punteggio e stato del foglio; i contenuti senza punteggio (max maxLive)
 * vengono valutati subito e salvati con il loro stato.
 * @return {Object} { tenuti: [...ordinati per pertinenza], esclusi: [...] }
 */
function _pertFiltraPerNewsletter_(lista, tipo, maxLive) {
  lista = lista || [];
  if (!lista.length) return { tenuti: [], esclusi: [] };
  maxLive = (maxLive === undefined) ? 30 : maxLive;
  var cfg = _pertConfig_(tipo);
  var mappa = {}, righe = {};
  var c = null;
  try {
    if (cfg.sh && cfg.sh.getLastRow() > 1) {
      var v = cfg.sh.getDataRange().getValues();
      var h = v[0].map(function (x) { return String(x || '').trim(); });
      c = cfg.colonne(h);
      var iP = h.indexOf(PERT_COL), iM = h.indexOf(PERT_COL_MOT), iR = h.indexOf(PERT_COL_REV);
      for (var r = 1; r < v.length; r++) {
        var k = cfg.chiave(v[r], c); if (!k) continue;
        righe[k] = { riga: r + 1, id: String(v[r][c.iId] || '') };
        var p = iP >= 0 ? v[r][iP] : '';
        if (p !== '' && p != null && !isNaN(Number(p))) {
          mappa[k] = { p: Number(p), motivo: String(iM >= 0 ? v[r][iM] : ''), stato: String(iR >= 0 ? v[r][iR] || '' : '') };
        } else if (iR >= 0 && v[r][iR]) {
          mappa[k] = { p: PERT_STATI_VISIBILI[String(v[r][iR])] ? 100 : 0, motivo: 'stato ' + v[r][iR], stato: String(v[r][iR]) };
        }
      }
    }
  } catch (eR) { Logger.log('[Pertinenza] lettura foglio: ' + eR.message); }

  var chiaveDi = function (x) { return tipo === 'bando' ? String(x.id || '') : _pertKeyNews_(x.link, x.titolo); };
  var mancanti = [];
  lista.forEach(function (x) {
    var k = chiaveDi(x);
    if (!mappa[k] && mancanti.length < maxLive) {
      mancanti.push({ key: k, tipo: cfg.tipo, titolo: String(x.titolo || ''),
                      testo: String(x.sommario || x.descrizione || '') + (x.settore ? ' — settore: ' + x.settore : ''),
                      fonte: String(x.fonte || x.ente || x.serie || '') });
    }
  });
  if (mancanti.length) {
    var nuovi = _pertValuta_(mancanti), soglie = _pertSoglie_();
    var pc = null;
    try { pc = (cfg.sh && c) ? _pertColonne_(cfg.sh) : null; } catch (eC) {}
    var coda = [];
    Object.keys(nuovi).forEach(function (k) {
      var e = nuovi[k]; e.stato = _pertStatoDa_(e, soglie); mappa[k] = e;
      var rr = righe[k];
      if (!pc || !rr) return;
      try {   // scrive solo se la riga è ancora la stessa (ID invariato)
        if (String(cfg.sh.getRange(rr.riga, c.iId + 1).getValue()) !== rr.id) return;
        cfg.sh.getRange(rr.riga, pc.iP + 1).setValue(e.p);
        cfg.sh.getRange(rr.riga, pc.iM + 1).setValue(e.motivo);
        cfg.sh.getRange(rr.riga, pc.iR + 1).setValue(e.stato);
        if (e.stato === 'in_revisione') {
          var it = mancanti.filter(function (m) { return m.key === k; })[0] || {};
          coda.push([new Date(), cfg.tipo, cfg.foglio, rr.id, String(it.titolo || '').substring(0, 300), String(it.fonte || '').substring(0, 80), '', e.p, e.motivo, '', '', '']);
        }
      } catch (eW) {}
    });
    if (coda.length) { try { var shC = _pertCodaSheet_(); shC.getRange(shC.getLastRow() + 1, 1, coda.length, 12).setValues(coda); } catch (eQ) {} }
  }

  var gate = _gateAttivo_();
  var tenuti = [], esclusi = [];
  lista.forEach(function (x, i) {
    var e = mappa[chiaveDi(x)] || _pertEuristica_(String(x.titolo || '') + ' ' + String(x.sommario || '') + ' ' + String(x.fonte || x.ente || ''));
    x.pertinenza = e.p; x.pertMotivo = e.motivo; x._ord = i;
    var visibile = !gate || !!PERT_STATI_VISIBILI[e.stato || ''];
    if (PERT_STATI_ESCLUSI[e.stato || '']) visibile = false;
    var _decisoUmanoORevisore = (e.stato === 'approvato' || e.stato === 'pubblicato_revisore');
    (visibile && (e.p >= PERT_SOGLIA_NEWSLETTER || _decisoUmanoORevisore) ? tenuti : esclusi).push(x);
  });
  tenuti.sort(function (a, b) { return (b.pertinenza - a.pertinenza) || (a._ord - b._ord); });
  esclusi.sort(function (a, b) { return b.pertinenza - a.pertinenza; });
  tenuti.forEach(function (x) { delete x._ord; });
  esclusi.forEach(function (x) { delete x._ord; });
  return { tenuti: tenuti, esclusi: esclusi };
}

/** Riassunto compatto degli esclusi da salvare nella bozza (limite proprietà 9KB). */
function _pertRiassuntoEsclusi_(esclusi, max) {
  return (esclusi || []).slice(0, max || 8).map(function (x) {
    return { tipo: x._pertTipo || '', titolo: String(x.titolo || '').substring(0, 70),
             fonte: String(x.fonte || x.ente || '').substring(0, 30),
             p: x.pertinenza, motivo: String(x.pertMotivo || '').substring(0, 60) };
  });
}

/** Blocco HTML per l'email di autorizzazione del lunedì. */
function _pertHtmlEsclusi_(draft) {
  var es = (draft && draft.esclusiPertinenza) || [];
  if (!es.length) return '';
  var esc = function (s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); };
  return '<div style="font-family:Arial,sans-serif;max-width:640px;margin:14px auto;padding:14px 16px;background:#F7F3EC;border:1px solid #D4BFA0;border-radius:10px">'
    + '<div style="font-size:13px;font-weight:700;color:#5C4332;margin-bottom:6px">Esclusi dal filtro di pertinenza (soglia ' + PERT_SOGLIA_NEWSLETTER + '/100)</div>'
    + '<div style="font-size:12px;color:#6B5418;margin-bottom:8px">Non sono nella newsletter. Se uno ti sembra pertinente, approvalo nel foglio RevisioneContenuti: l\'agente imparerà dal caso.</div>'
    + es.map(function (x) {
        return '<div style="font-size:12.5px;line-height:1.5;color:#3A2818;padding:3px 0;border-top:1px solid #E8DDCB">'
          + '<b>' + esc(x.p) + '</b> · ' + esc(x.tipo) + ' · ' + esc(x.titolo) + (x.fonte ? ' <span style="color:#8B5E2B">(' + esc(x.fonte) + ')</span>' : '')
          + '<br><span style="color:#8B5E2B;font-style:italic">' + esc(x.motivo) + '</span></div>';
      }).join('')
    + '</div>';
}

// ---------------------------------------------------------------------------
// SUPERVISIONE NEWSLETTER (v4.28.68) — controllo dei SINGOLI contenuti delle
// tre newsletter: a) registrati (redazionale), b) profilati (martedì,
// tematici + agenti), c) profilati Matrix (per dimensione + agenti).
// Ogni contenuto è cercato nell'indice di esposizione (stato + punteggio
// assegnati dal controllore) e ammesso solo se:
//   - non rifiutato / scartato dall'agente;
//   - pertinenza >= PERT_SOGLIA_NEWSLETTER (se valutato);
//   - a cancello attivo: pubblicato o approvato (i non valutati restano fuori);
//   - a cancello spento e non valutato: euristica >= soglia.
// ---------------------------------------------------------------------------

var __pertIndice = null;
var __pertAudit = null;   // raccoglie gli esclusi durante una simulazione

/** Indice chiave → {stato, p, motivo, foglio, id} costruito una volta per esecuzione. */
function _pertIndiceEsposizione_() {
  if (__pertIndice) return __pertIndice;
  var idx = {};
  ['news', 'bando', 'podcast', 'libro', 'agenti'].forEach(function (t) {
    try {
      var cfg = _pertConfig_(t);
      if (!cfg.sh || cfg.sh.getLastRow() < 2) return;
      var v = cfg.sh.getDataRange().getValues();
      var h = v[0].map(function (x) { return String(x || '').trim(); });
      var c = cfg.colonne(h);
      var iP = h.indexOf(PERT_COL), iM = h.indexOf(PERT_COL_MOT), iR = h.indexOf(PERT_COL_REV);
      for (var r = 1; r < v.length; r++) {
        if (!v[r][c.iId]) continue;
        var rec = { stato: iR >= 0 ? String(v[r][iR] || '') : '', p: (iP >= 0 && v[r][iP] !== '' && v[r][iP] != null) ? Number(v[r][iP]) : null,
                    motivo: iM >= 0 ? String(v[r][iM] || '') : '', foglio: cfg.foglio, id: String(v[r][c.iId]),
                    attivo: cfg.attivo(v[r], c) };
        var kUrl = _pertKeyNews_(c.iLink >= 0 ? v[r][c.iLink] : '', '');
        var kTit = _pertKeyNews_('', v[r][c.iTit]);
        if (kUrl && kUrl.indexOf('t:') !== 0) idx[kUrl] = rec;
        if (kTit && !idx[kTit]) idx[kTit] = rec;
        idx['id:' + rec.id] = rec;
      }
    } catch (e) { Logger.log('[Supervisione] indice ' + t + ': ' + e.message); }
  });
  __pertIndice = idx;
  return idx;
}

/** Verdetto su un singolo contenuto di newsletter: {ok, motivo, p}. */
function _pertContenutoAmmesso_(x) {
  var idx = _pertIndiceEsposizione_();
  var link = x.link || x.url || x.Link || x.URL || x.FonteURL || '';
  var xid = String(x.id || x.ID || '');
  // id numerico = numero di riga (provider dell'app), non un ID del foglio: si usa link/titolo
  var rec = (xid && !/^\d+$/.test(xid) && idx['id:' + xid]) || idx[_pertKeyNews_(link, '')] || idx[_pertKeyNews_('', x.titolo || x.Titolo || '')] || null;
  if (rec) {
    if (!rec.attivo) return { ok: false, motivo: 'archiviato/non attivo', p: rec.p };
    if (PERT_STATI_ESCLUSI[rec.stato]) return { ok: false, motivo: rec.stato + (rec.motivo ? ': ' + rec.motivo : ''), p: rec.p };
    if (rec.p != null && !isNaN(rec.p) && rec.p < PERT_SOGLIA_NEWSLETTER && rec.stato !== 'approvato' && rec.stato !== 'pubblicato_revisore') return { ok: false, motivo: 'pertinenza ' + rec.p + (rec.motivo ? ' (' + rec.motivo + ')' : ''), p: rec.p };
    if (_gateAttivo_() && !PERT_STATI_VISIBILI[rec.stato]) return { ok: false, motivo: rec.stato ? 'in attesa: ' + rec.stato : 'non ancora valutato', p: rec.p };
    return { ok: true, p: rec.p };
  }
  if (_gateAttivo_()) return { ok: false, motivo: 'non presente tra i contenuti valutati', p: null };
  var e = _pertEuristica_(String(x.titolo || x.Titolo || '') + ' ' + String(x.sommario || x.descrizione || ''));
  return e.p >= PERT_SOGLIA_NEWSLETTER ? { ok: true, p: e.p } : { ok: false, motivo: 'non valutato, euristica ' + e.p, p: e.p };
}

/**
 * Filtra una lista di contenuti destinata a una newsletter.
 * @param {Array} lista  contenuti (news, bandi, podcast, video, libri, agenti)
 * @param {string} canale 'registrati' | 'profilati' | 'matrix'
 * @param {string} [dove] etichetta per il rapporto (es. 'D7 bandi', 'agenti')
 */
function _pertControllaDigest_(lista, canale, dove) {
  if (!lista || !lista.length) return lista || [];
  var tenuti = [];
  lista.forEach(function (x) {
    var v = _pertContenutoAmmesso_(x);
    if (v.ok) { tenuti.push(x); return; }
    if (__pertAudit) {
      var k = canale || '?';
      __pertAudit[k] = __pertAudit[k] || { esclusi: [] };
      if (__pertAudit[k].esclusi.length < 40) __pertAudit[k].esclusi.push({ dove: dove || '', titolo: String(x.titolo || x.Titolo || '').substring(0, 90), motivo: v.motivo });
      __pertAudit[k].nEsclusi = (__pertAudit[k].nEsclusi || 0) + 1;
    }
  });
  return tenuti;
}

/**
 * Social wall (v4.28.68): valuta i post dei feed esterni (memorizzando il
 * punteggio nel foglio PertinenzaSocial, così ogni post si valuta una volta)
 * e, a cancello attivo, tiene solo quelli >= PERT_SOGLIA_NEWSLETTER.
 */
function _pertFiltraSocial_(posts) {
  if (!posts || !posts.length) return posts || [];
  var mappa = _pertPunteggiSocial_(posts);
  var key = function (p) { return _pertKeyNews_(p.url, p.titolo); };
  if (!_gateAttivo_()) return posts;
  return posts.filter(function (p) { var e = mappa[key(p)]; return e && _pertEAI_(e.motivo) && e.p >= PERT_SOGLIA_NEWSLETTER; });
}

/**
 * v4.28.77 — Punteggi di pertinenza dei post social: chiave → {p, motivo}.
 * Riusa quelli memorizzati in PertinenzaSocial; valuta con l'AI al massimo
 * 60 post nuovi per volta (gli altri al giro successivo).
 */
function _pertPunteggiSocial_(posts) {
  if (!posts || !posts.length) return {};
  var ss = getMainSS();
  var sh = ss.getSheetByName('PertinenzaSocial');
  if (!sh) {
    sh = ss.insertSheet('PertinenzaSocial');
    sh.getRange(1, 1, 1, 6).setValues([['Chiave', 'Data', 'Titolo', 'Fonte', 'Pertinenza', 'Motivo']]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  var mappa = {};
  if (sh.getLastRow() > 1) {
    sh.getRange(2, 1, sh.getLastRow() - 1, 6).getValues().forEach(function (r) {
      if (r[0] && _pertEAI_(r[5])) mappa[String(r[0])] = { p: Number(r[4]), motivo: String(r[5] || '') };
    });
  }
  var key = function (p) { return _pertKeyNews_(p.url, p.titolo); };
  var mancanti = posts.filter(function (p) { return !mappa[key(p)]; }).slice(0, 60).map(function (p) {
    return { key: key(p), tipo: 'social', titolo: String(p.titolo || ''), testo: String(p.estratto || ''), fonte: String(p.fonte || '') };
  });
  if (mancanti.length) {
    var nuovi = _pertValuta_(mancanti), righe = [], ora = new Date();
    mancanti.forEach(function (m) {
      var e = nuovi[m.key]; if (!e) return;
      mappa[m.key] = e;
      if (_pertEAI_(e.motivo)) righe.push([m.key, ora, m.titolo.substring(0, 200), m.fonte.substring(0, 60), e.p, e.motivo]);
    });
    if (righe.length) sh.getRange(sh.getLastRow() + 1, 1, righe.length, 6).setValues(righe);
  }
  return mappa;
}

/**
 * Ricontrollo della bozza redazionale AL MOMENTO DELL'INVIO: se tra la
 * creazione (venerdì) e l'invio un contenuto è stato rifiutato o scartato,
 * esce dalla newsletter. Restituisce il numero di contenuti tolti.
 */
function _pertRicontrollaBozza_(draft) {
  if (!draft) return 0;
  __pertIndice = null;   // indice fresco: decisioni dell'ultimo minuto incluse
  var tolti = 0;
  ['news', 'bandiUrgenti', 'bandiRecenti', 'podcast', 'video', 'libri'].forEach(function (k) {
    var l = draft[k] || [];
    var ok = _pertControllaDigest_(l, 'registrati', k);
    tolti += l.length - ok.length;
    draft[k] = ok;
  });
  return tolti;
}

/**
 * SUPERCONTROLLO delle tre newsletter, prima degli invii, senza inviare nulla.
 * a) registrati: la bozza redazionale corrente, contenuto per contenuto;
 * b) profilati: il bacino news del giovedì + i contenuti agenti di tutti i destinatari;
 * c) Matrix: il digest completo di ogni destinatario Matrix (v4.46.2: tutti, non più un campione).
 * Rapporto per email alla redazione (opts.senzaEmail per non inviarlo).
 * @param {Object} [opts] { campione:0 (=tutti), senzaEmail:false, token }
 */
function nlSupercontrollo(opts) {
  if (!_ocSoloInterno_(opts && opts.token)) return _ocVietato_('nlSupercontrollo');
  opts = opts || {};
  // v4.46.2 — di default simula TUTTI i destinatari reali (prima campione 5, max 15).
  // Guardia di tempo: oltre ~4,5 minuti si ferma e il rapporto dice quanti ne ha simulati.
  var n = Number(opts.campione) > 0 ? Number(opts.campione) : 100000;
  var t0 = Date.now(), BUDGET_MS = 270000;
  var fuoriTempo = function () { return Date.now() - t0 > BUDGET_MS; };
  var mascheraEmail = function (e) { e = String(e || ''); var at = e.indexOf('@'); return at > 2 ? e.substring(0, 3) + '…' + e.substring(at) : e; };
  __pertAudit = {}; __pertIndice = null;
  var rep = { ok: true, ts: new Date().toISOString(), cancelloAttivo: _gateAttivo_(), soglia: PERT_SOGLIA_NEWSLETTER,
              registrati: {}, profilati: {}, matrix: {} };

  // a) REGISTRATI — bozza redazionale della settimana
  try {
    var dId = PropertiesService.getScriptProperties().getProperty((typeof RED_PROP_DRAFT !== 'undefined') ? RED_PROP_DRAFT : 'OC_RED_WEEK_DRAFT');
    var d = (dId && typeof _loadDraft_ === 'function') ? _loadDraft_(dId) : null;
    if (!d) rep.registrati = { nota: 'nessuna bozza della settimana' };
    else {
      var sez = { news: d.news, bandiUrgenti: d.bandiUrgenti, bandiRecenti: d.bandiRecenti, podcast: d.podcast, video: d.video, libri: d.libri };
      var tot = 0, ok = 0;
      Object.keys(sez).forEach(function (k) {
        var l = sez[k] || []; tot += l.length;
        ok += _pertControllaDigest_(l, 'registrati', k).length;
      });
      rep.registrati = { bozza: d.id, stato: d.stato, contenuti: tot, conformi: ok };
    }
  } catch (eA) { rep.registrati = { errore: eA.message }; }

  // b) PROFILATI — bacino news del martedì + contenuti agenti (campione)
  try {
    var rec = (typeof _getDigestRecipientsByCohort_ === 'function') ? _getDigestRecipientsByCohort_() : { leadCaldi: [] };
    var prof = (rec.leadCaldi || []).filter(function (l) { return !(l.matrixCompletato && l.responseId); });
    var pool = [];
    try {
      var shI = getMainSS().getSheetByName('Items'), vI = shI.getDataRange().getValues(), hI = vI[0];
      var iD = hI.indexOf('InclusiNelDigest'), iA = hI.indexOf('Archiviato'), iId = hI.indexOf('ID');
      var ids = []; for (var r = 1; r < vI.length; r++) if (vI[r][iId] && vI[r][iD] && !vI[r][iA]) ids.push(vI[r][iId]);
      pool = (ids.length && typeof getItemsByIds === 'function') ? getItemsByIds(ids) : [];
    } catch (eP) {}
    var poolOk = _pertControllaDigest_(pool.map(function (x) { return { id: x.ID, titolo: x.Titolo, link: x.FonteURL, sommario: x.SommarioAI }; }), 'profilati', 'news del giovedì').length;
    var agTot = 0, agOk = 0, simP = 0, perUtenteP = [];
    prof.slice(0, n).forEach(function (l) {
      if (fuoriTempo()) return;
      simP++;
      try {
        var ag = (typeof getAllAgentContentForUser === 'function') ? getAllAgentContentForUser(l.email, 3) : null;
        var items = (ag && ag.allItems) || [];
        var okU = _pertControllaDigest_(items, 'profilati', 'agenti').length;
        agTot += items.length; agOk += okU;
        perUtenteP.push({ utente: mascheraEmail(l.email), contenuti: items.length, conformi: okU });
      } catch (eG) { perUtenteP.push({ utente: mascheraEmail(l.email), errore: eG.message }); }
    });
    rep.profilati = { destinatari: prof.length, simulati: simP, newsBacino: pool.length, newsConformi: poolOk,
                      contenutiAgenti: agTot, agentiConformi: agOk,
                      senzaContenuti: perUtenteP.filter(function (u) { return !u.contenuti; }).length };
    rep.profilatiDettaglio = perUtenteP;
  } catch (eB) { rep.profilati = { errore: eB.message }; }

  // c) MATRIX — digest completo di un campione (generato col filtro, poi ricontrollato)
  try {
    var recM = (typeof _getDigestRecipientsByCohort_ === 'function') ? _getDigestRecipientsByCohort_() : { leadCaldi: [] };
    var mx = (recM.leadCaldi || []).filter(function (l) { return l.matrixCompletato && l.responseId; });
    var mTot = 0, mOk = 0, vuoti = 0, esempi = [], simM = 0, perUtenteM = [];
    mx.slice(0, n).forEach(function (l) {
      if (fuoriTempo()) return;
      simM++;
      try {
        var g = generateDigestForUser(l.email, l.responseId, { save: false, markSent: false, includeAgentContent: true, soloContenuti: true });
        if (!g || !g.contenuti) return;
        var all = g.contenuti;
        if (!all.length) vuoti++;
        mTot += all.length;
        // ricontrollo indipendente di ciò che uscirebbe (deve risultare tutto conforme)
        var okM = all.filter(function (x) { return _pertContenutoAmmesso_(x).ok; }).length;
        mOk += okM;
        if (esempi.length < 6 && all.length) esempi.push(String(all[0].titolo || '').substring(0, 80));
        perUtenteM.push({ utente: mascheraEmail(l.email), contenuti: all.length, conformi: okM,
                          titoli: all.slice(0, 5).map(function (x) { return String(x.titolo || '').substring(0, 70); }) });
      } catch (eM) { perUtenteM.push({ utente: mascheraEmail(l.email), errore: eM.message }); }
    });
    rep.matrix = { destinatari: mx.length, simulati: simM, contenutiInUscita: mTot, conformi: mOk,
                   digestVuoti: vuoti, esempiInUscita: esempi };
    rep.matrixDettaglio = perUtenteM;
  } catch (eC) { rep.matrix = { errore: eC.message }; }

  rep.completo = !fuoriTempo() && (rep.profilati.simulati === rep.profilati.destinatari) && (rep.matrix.simulati === rep.matrix.destinatari);
  rep.durataSec = Math.round((Date.now() - t0) / 1000);
  rep.esclusi = __pertAudit; __pertAudit = null;
  rep.verdetto = (rep.matrix.contenutiInUscita === rep.matrix.conformi) ? 'contenuti in uscita conformi' : 'ATTENZIONE: contenuti non conformi in uscita';
  if (!opts.senzaEmail) { try { _nlSupercontrolloEmail_(rep); rep.email = true; } catch (eE) { rep.emailErrore = eE.message; } }
  return rep;
}

function _nlSupercontrolloEmail_(rep) {
  var esc = function (s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;'); };
  var blocco = function (nome, o, esclusi) {
    var righe = Object.keys(o || {}).map(function (k) { return k + ': <b>' + esc(Array.isArray(o[k]) ? o[k].join(' · ') : o[k]) + '</b>'; }).join('<br>');
    var ex = (esclusi && esclusi.esclusi) || [];
    return '<h3 style="color:#8B3A1F;margin:18px 0 6px">' + nome + '</h3><div style="font-size:13px;line-height:1.6">' + righe + '</div>'
      + (ex.length ? '<div style="font-size:12px;color:#6B5418;margin-top:6px">Esclusi dal controllo (' + (esclusi.nEsclusi || ex.length) + '):<br>'
        + ex.slice(0, 40).map(function (x) { return '· [' + esc(x.dove) + '] ' + esc(x.titolo) + ' — <i>' + esc(x.motivo) + '</i>'; }).join('<br>') + '</div>' : '');
  };
  // v4.46.2 — tabella per destinatario (email mascherata): quanti contenuti riceverebbe ciascuno
  var tabella = function (titolo, righe) {
    if (!righe || !righe.length) return '';
    return '<h4 style="margin:12px 0 4px;font-size:13px">' + titolo + '</h4><table style="border-collapse:collapse;font-size:12px;width:100%">'
      + '<tr style="background:#F3EDE4"><th align="left" style="padding:3px 6px">Destinatario</th><th style="padding:3px 6px">Contenuti</th><th style="padding:3px 6px">Conformi</th><th align="left" style="padding:3px 6px">Primi titoli</th></tr>'
      + righe.map(function (u) {
          var vuoto = !u.errore && !u.contenuti;
          return '<tr style="border-top:1px solid #E6DED2' + (vuoto || u.errore ? ';background:#FBEDEA' : '') + '">'
            + '<td style="padding:3px 6px">' + esc(u.utente) + '</td>'
            + '<td align="center" style="padding:3px 6px">' + (u.errore ? 'errore' : esc(u.contenuti)) + '</td>'
            + '<td align="center" style="padding:3px 6px">' + (u.errore ? '—' : esc(u.conformi)) + '</td>'
            + '<td style="padding:3px 6px;color:#555">' + esc(u.errore || (u.titoli || []).join(' · ')) + '</td></tr>';
        }).join('') + '</table>';
  };
  var dest = (typeof _redSuperadmin_ === 'function') ? _redSuperadmin_() : Session.getEffectiveUser().getEmail();
  MailApp.sendEmail({
    to: dest,
    subject: '[OCS] Supercontrollo newsletter — ' + rep.verdetto,
    htmlBody: '<div style="font-family:Arial,sans-serif;max-width:680px">'
      + '<p>Controllo dei singoli contenuti delle tre newsletter prima degli invii (soglia pertinenza ' + rep.soglia
      + ', cancello ' + (rep.cancelloAttivo ? 'ATTIVO' : 'spento') + '). Simulazione su '
      + (rep.completo ? '<b>tutti</b> i destinatari reali' : '<b>parte</b> dei destinatari (tempo esaurito: vedi "simulati")')
      + ', senza inviare nulla agli utenti. Durata: ' + rep.durataSec + ' s.</p>'
      + blocco('a) Registrati — newsletter redazionale', rep.registrati, rep.esclusi && rep.esclusi.registrati)
      + blocco('b) Profilati — digest del giovedì', rep.profilati, rep.esclusi && rep.esclusi.profilati)
      + tabella('Profilati: contenuti per destinatario', rep.profilatiDettaglio)
      + blocco('c) Profilati Matrix — giovedì alle 8', rep.matrix, rep.esclusi && rep.esclusi.matrix)
      + tabella('Matrix: digest per destinatario', rep.matrixDettaglio)
      + '<p style="font-size:12px;color:#888;margin-top:18px">Gli esclusi NON escono nelle newsletter. Per far entrare un contenuto escluso, approvalo nel foglio RevisioneContenuti.</p></div>'
  });
}

// ---------------------------------------------------------------------------
// Taratura: anteprima sui candidati reali, senza scrivere nulla
// ---------------------------------------------------------------------------

function pertAnteprimaNewsletter(opts) {
  if (!_ocSoloInterno_(opts && opts.token)) return _ocVietato_('pertAnteprimaNewsletter');
  opts = opts || {};
  var nN = Math.min(Number(opts.news) || 40, 60), nB = Math.min(Number(opts.bandi) || 20, 40);
  var news = (typeof getNewsListV42 === 'function') ? getNewsListV42(nN) : [];
  var bandi = (typeof getUltimiBandiMonitorati === 'function') ? getUltimiBandiMonitorati(nB) : [];
  var items = news.map(function (x, i) {
    return { key: 'n' + i, tipo: 'news', titolo: String(x.titolo || ''), testo: String(x.sommario || ''), fonte: String(x.fonte || '') };
  }).concat(bandi.map(function (x, i) {
    return { key: 'b' + i, tipo: 'bando', titolo: String(x.titolo || ''), testo: String(x.sommario || '') + (x.settore ? ' — settore: ' + x.settore : ''), fonte: String(x.ente || '') };
  }));
  var esiti = _pertValuta_(items), soglie = _pertSoglie_();
  var righe = items.map(function (it) {
    var e = esiti[it.key];
    return { tipo: it.tipo, p: e.p, esito: _pertStatoDa_(e, soglie), titolo: it.titolo.substring(0, 90), fonte: it.fonte.substring(0, 40), motivo: e.motivo };
  });
  righe.sort(function (a, b) { return a.p - b.p; });
  var conta = function (t, es) { return righe.filter(function (r) { return r.tipo === t && r.esito === es; }).length; };
  var stati = ['pubblicato_auto', 'in_revisione', 'scartato_auto', 'da_valutare'];
  var riep = { news: {}, bandi: {} };
  stati.forEach(function (s) { riep.news[s] = conta('news', s); riep.bandi[s] = conta('bando', s); });
  return { ok: true, soglie: soglie, riepilogo: riep, righe: righe };
}

/** Riporta a "non valutato" lo stato di contenuti (per rivalutarli): opts {foglio, ids:[...]}. */
function pertRipristina(opts) {
  if (!_ocSoloInterno_(opts && opts.token)) return _ocVietato_('pertRipristina');
  opts = opts || {};
  var tipoDi = { Items: 'news', Bandi_v5: 'bando', Podcast: 'podcast', Pubblicazioni: 'libro', Editoria: 'editoria', Norme: 'norma', AgentScanResults: 'agenti' };
  var ids = (opts.ids || []).map(String);
  if (!opts.foglio || !tipoDi[opts.foglio] || !ids.length) return { ok: false, errore: 'indicare foglio e ids' };
  var cfg = _pertConfig_(tipoDi[opts.foglio]);
  var pc = _pertColonne_(cfg.sh);
  var v = cfg.sh.getDataRange().getValues();
  var c = cfg.colonne(v[0].map(function (x) { return String(x || '').trim(); }));
  var n = 0;
  for (var r = 1; r < v.length; r++) {
    if (ids.indexOf(String(v[r][c.iId])) < 0) continue;
    cfg.sh.getRange(r + 1, pc.iR + 1).setValue(''); n++;
  }
  return { ok: true, riportatiANonValutato: n };
}
