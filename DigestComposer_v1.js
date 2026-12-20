// ============================================================================
// DigestComposer_v1.js — Composizione dei digest profilati e Matrix (v4.46.2)
//
// REGOLA EDITORIALE (Silvano, 02/11/2026)
//  · Profilati: i contenuti seguono le tematiche scelte nella "mia area"
//    (ProfiliPro.interessi_dimensioni, D1…D10). Per ogni tematica 3-4 contenuti
//    misti (prima le news, poi i bandi, poi podcast/video/libri); poi si completa
//    con news generali fino ad almeno 10 contenuti (massimo 15).
//    Senza tematiche: composizione da utente ordinario (news generali + bandi).
//  · Matrix: stessa regola, ma le tematiche sono le 3 priorità del report del
//    museo e il criterio è più verticale (parole chiave specifiche della
//    dimensione; a parità, prima i bandi della regione del museo).
//  · Solo contenuti monitorati e recenti, ammessi dal controllo di pertinenza.
//  · Un contenuto usato in un invio ai profilati non si riusa negli invii
//    successivi (registro DigestInviati, coorte 'profilati' / 'matrix').
//
// v4.46.4 (03/11/2026, dopo la prima simulazione reale):
//  · parole chiave confrontate senza accenti (il dizionario Matrix è scritto
//    senza: "identita" non trovava "identità") + parole in più per D1 e D5;
//  · un contenuto entra in una tematica solo se una parola chiave è nel TITOLO
//    (o se il tagger Matrix l'ha già etichettato) e se parla di cultura;
//  · prima i contenuti in italiano; il riempimento ("Altre notizie") solo in
//    italiano e di argomento culturale;
//  · niente appalti di lavori, gare estere che non sono finanziamenti, concorsi
//    per assunzioni;
//  · con 5 o più tematiche 2 contenuti per tema, e mai oltre 15 in tutto.
//
// v4.46.7: invio vero collegato a sendDigestAuto2coorti, dietro l'interruttore
// OC_DC_INVIO (vedi in fondo al file). Finché è spento il modulo SIMULA soltanto
// (dcSimula): legge i fogli, non invia email
// agli utenti e non scrive nel registro. L'invio vero resta quello di prima
// finché la regola non è confermata.
// ============================================================================

var DC_PER_TEMA_MIN = 3, DC_PER_TEMA_MAX = 4;
var DC_TOT_MIN = 10, DC_TOT_MAX = 15;
var DC_GIORNI = { news: 21, bando: 45, podcast: 90, video: 90, libro: 120 };
var DC_RIGHE = { news: 3000, bando: 2500, podcast: 800, libro: 600 };
var DC_DIM_NOMI = { D1: 'Identità e marca', D2: 'Patrimonio e collezioni', D3: 'Spazi e allestimenti',
  D4: 'Programma educativo', D5: 'Servizi al visitatore', D6: 'Maturità digitale', D7: 'Accessibilità',
  D8: 'Audience engagement', D9: 'Governance', D10: 'Welfare culturale' };

/** Titoli di pagina generici presi per errore come notizie (es. "Noticias destacadas"). */
function _dcTitoloGenerico_(t) {
  var s = String(t || '').trim().toLowerCase().replace(/[\s·|:–—-]+$/, '');
  if (s.length < 12) return true;
  return /^(noticias destacadas|noticias|novedades|actualidad|ultime notizie|ultime news|news|notizie|novità|home( ?page)?|in evidenza|comunicati stampa|press releases?|latest news|news and events|eventi|agenda|archivio)$/i.test(s);
}

// Parole in più per le dimensioni con dizionario povero (solo per il compositore).
var DC_KW_EXTRA = {
  D1: { weight3: ['nuova identita visiva', 'nuovo logo', 'museum branding', 'brand museale', 'comunicazione museale', 'marketing culturale'],
        weight2: ['rebrand', 'campagna di comunicazione', 'campagna istituzionale', 'reputazione', 'notorieta', 'branding', 'comunicazione del museo', 'marketing museale'] },
  D5: { weight3: ['esperienza di visita', 'visitor experience', 'ingresso gratuito', 'domenica al museo', 'card musei', 'abbonamento musei', 'nuovi orari'],
        weight2: ['biglietti', 'biglietto', 'orari', 'visite guidate', 'visita guidata', 'museum shop', 'caffetteria', 'audioguide', 'prenotabili', 'prenotazioni', 'aperture straordinarie', 'apertura serale', 'record di visitatori'] }
};

/** Minuscolo e senza accenti, per confrontare testi e parole chiave. */
function _dcNorm_(s) {
  s = String(s || '').toLowerCase();
  try { s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, ''); } catch (e) {}
  return s.replace(/[\u2019\u2018`]/g, "'");
}

/** Punteggio di una dimensione su un testo già normalizzato (pesi del tagger Matrix + parole in più). */
function _dcPunteggioDim_(testoNorm, dim) {
  var base = (typeof OC_MATRIX_KEYWORDS !== 'undefined') ? OC_MATRIX_KEYWORDS[dim] : null;
  var extra = DC_KW_EXTRA[dim] || {};
  if (!base && !extra.weight3) return 0;
  base = base || {};
  var sc = 0;
  var conta = function (lista, peso) { (lista || []).forEach(function (kw) { if (_kwMatch_(testoNorm, _dcNorm_(kw))) sc += peso; }); };
  conta(base.weight3, 3); conta(extra.weight3, 3);
  conta(base.weight2, 2); conta(extra.weight2, 2);
  conta(base.weight1, 1);
  return sc;
}

/** Il testo parla di cultura? (evita "Amazon esaurisce il cloud" nella Maturità digitale) */
function _dcCulturale_(testoNorm) {
  return /\b(muse[oi]|museal\w*|museum\w*|patrimoni\w*|heritage|cultur\w*|mostr[ae]|esposizion\w*|exhibition\w*|collezion\w*|archiv\w*|bibliotec\w*|librar\w*|arte|arti|artist\w*|art|gallerie?|galleria|teatr\w*|spettacol\w*|restaur\w*|archeolog\w*|monument\w*|festival|fondazion\w*|curator\w*|beni culturali|unesco|biennale|opere?|cinema|musica|editoria|libr[oi])\b/.test(testoNorm);
}

/**
 * Lingua italiana (euristica su parole frequenti). Decide il TITOLO: il sommario
 * è spesso scritto in italiano dall'AI anche per articoli stranieri. Solo se il
 * titolo non dà indizi si guarda anche il sommario.
 */
var DC_PAROLE_IT = ['il', 'lo', 'della', 'delle', 'degli', 'dei', 'che', 'per', 'gli', 'nel', 'nella', 'alla', 'alle', 'sono', 'questo', 'questa', 'anche', 'tra', 'piu', 'come', 'ai', 'dal', 'dalla', 'di', 'e', 'un', 'una', 'si', 'non', 'al', 'da', 'con', 'sul', 'sulla', 'dopo', 'verso', 'tutti'];
// articoli e congiunzioni che in italiano non esistono: nel titolo contano doppio
var DC_PAROLE_FORTI = ['los', 'las', 'les', 'des', 'und', 'que', 'y'];
var DC_PAROLE_ALTRE = ['el', 'los', 'las', 'y', 'que', 'por', 'para', 'de', 'sobre', 'fin', 'ano', 'the', 'and', 'of', 'to', 'with', 'is', 'are', 'for', 'from', 'at', 'on', 'by', 'your', 'why', 'how', 'new', 'this', 'its', 'can', 'will', 'les', 'des', 'et', 'est', 'une', 'du', 'au', 'aux', 'und', 'der', 'die', 'das', 'em', 'os', 'do', 'en', 'se', 'het', 'van'];
function _dcItaliano_(titoloNorm, testoNorm) {
  var conta = function (s, parole) {
    var t = ' ' + String(s || '').replace(/[^a-z' ]+/g, ' ').replace(/'/g, ' ') + ' ', n = 0;
    parole.forEach(function (w) { var i = 0; while ((i = t.indexOf(' ' + w + ' ', i)) >= 0) { n++; i++; } });
    return n;
  };
  var it = conta(titoloNorm, DC_PAROLE_IT), al = conta(titoloNorm, DC_PAROLE_ALTRE) + conta(titoloNorm, DC_PAROLE_FORTI);
  if (al > it) return false;
  if (it > al) return true;
  var it2 = conta(testoNorm, DC_PAROLE_IT), al2 = conta(testoNorm, DC_PAROLE_ALTRE);
  return it2 >= 2 && it2 > al2;
}

/** Bandi da tenere fuori dai digest: lavori, gare estere che non sono finanziamenti, concorsi per assunzioni. */
function _dcBandoFuori_(titolo, tipoBando) {
  var t = _dcNorm_(titolo), tipo = _dcNorm_(tipoBando).trim();
  if (tipo === 'lavori' || /\blavori di (costruzione|ristrutturazione|manutenzione|ampliamento)\b/.test(t)) return true;
  var estero = /^(spagna|francia|belgio|germania|austria|portogallo|grecia|polonia|paesi bassi|olanda|svezia|finlandia|danimarca|irlanda|lussemburgo|romania|bulgaria|ungheria|cechia|repubblica ceca|slovacchia|slovenia|croazia|estonia|lettonia|lituania|malta|cipro|norvegia|svizzera)\s*[\u2013\u2014-]/.test(t);
  if (estero && tipo !== 'finanziamento') return true;
  if (/\b(concorso|selezione pubblica|assunzion\w*|tempo (in)?determinato|ricercator\w*|posti di)\b/.test(t)
      && !/concorso (di idee|di progettazione|internazionale di progettazione)/.test(t)) return true;
  return false;
}

function _dcData_(v) {
  if (v instanceof Date) return v;
  if (!v) return null;
  var s = String(v).trim(), m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  var d = m ? new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1])) : new Date(s);
  return isNaN(d.getTime()) ? null : d;
}

/**
 * Bacino dei contenuti candidati: letto UNA volta per esecuzione.
 * Ogni voce: {chiave, tipo, titolo, link, fonte, sommario, data, dims{D:punteggio}, regione, scadenza}
 */
function _dcBacino_() {
  var out = [], visti = {}, scarti = { generici: 0, vecchi: 0, nonAttivi: 0, scaduti: 0, bandiFuori: 0, pertinenza: 0, doppi: 0 };
  var oggi = Date.now();
  ['news', 'bando', 'podcast', 'libro'].forEach(function (t) {
    try {
      var cfg = _pertConfig_(t);
      if (!cfg.sh || cfg.sh.getLastRow() < 2) return;
      var tot = cfg.sh.getLastRow() - 1, n = Math.min(tot, DC_RIGHE[t]);
      var h = cfg.sh.getRange(1, 1, 1, cfg.sh.getLastColumn()).getValues()[0].map(function (x) { return String(x || '').trim(); });
      var v = cfg.sh.getRange(tot - n + 2, 1, n, h.length).getValues();
      var c = cfg.colonne(h);
      var col = function (nomi) { for (var i = 0; i < nomi.length; i++) { var j = h.indexOf(nomi[i]); if (j >= 0) return j; } return -1; };
      var iData = (t === 'bando') ? COL_B.DATA_RILEVAMENTO - 1
                : col(['DataAcquisizione', 'DataRilevamento', 'DataPubblicazione', 'DataInserimento', 'DataAggiunta', 'Data']);
      var iDim = h.indexOf('MatrixDim'), iReg = col(['Regione']), iTipoB = (t === 'bando') ? COL_B.TIPO_BANDO - 1 : -1;
      for (var r = v.length - 1; r >= 0; r--) {
        var row = v[r];
        var titolo = String(row[c.iTit] || '').trim();
        if (!titolo) continue;
        if (_dcTitoloGenerico_(titolo)) { scarti.generici++; continue; }
        // la stessa notizia può essere nel foglio più volte (link diversi): si tiene la riga più recente
        var chiaveTit = _dcNorm_(titolo).replace(/[^a-z0-9]+/g, ' ').trim();
        if (visti[chiaveTit]) { scarti.doppi++; continue; }
        if (!cfg.attivo(row, c)) { scarti.nonAttivi++; continue; }
        var tipo = (cfg.categoria ? cfg.categoria(row, c) : t);
        var d = iData >= 0 ? _dcData_(row[iData]) : null;
        if (d && oggi - d.getTime() > (DC_GIORNI[tipo] || 60) * 86400000) { scarti.vecchi++; continue; }
        var scad = null;
        if (t === 'bando') {
          scad = _dcData_(row[c.iScad]);
          if (!scad || scad.getTime() < oggi - 86400000) { scarti.scaduti++; continue; }
          if (_dcBandoFuori_(titolo, row[iTipoB])) { scarti.bandiFuori++; continue; }
        }
        visti[chiaveTit] = true;
        var item = { id: String(row[c.iId] || ''), titolo: titolo, link: c.iLink >= 0 ? String(row[c.iLink] || '') : '',
                     fonte: cfg.fonte(row, c), sommario: cfg.testo(row, c).substring(0, 400) };
        var verdetto = _pertContenutoAmmesso_(item);
        if (!verdetto.ok) { scarti.pertinenza++; continue; }
        var testo = _dcNorm_(titolo + ' ' + item.sommario), tit = _dcNorm_(titolo);
        var dims = {}, dimsTitolo = {};
        Object.keys(DC_DIM_NOMI).forEach(function (D) {
          var s = _dcPunteggioDim_(testo, D); if (s) dims[D] = s;
          var st = _dcPunteggioDim_(tit, D); if (st) dimsTitolo[D] = st;
        });
        // il tag del tagger Matrix (se presente) vale come corrispondenza specifica, anche nel titolo
        if (iDim >= 0) String(row[iDim] || '').split(',').forEach(function (D) { D = D.trim(); if (DC_DIM_NOMI[D]) { dims[D] = Math.max(dims[D] || 0, 3); dimsTitolo[D] = Math.max(dimsTitolo[D] || 0, 1); } });
        item.dimsTitolo = dimsTitolo;
        item.italiano = _dcItaliano_(tit, testo);
        item.culturale = _dcCulturale_(testo);
        item.p = (verdetto.p != null && !isNaN(verdetto.p)) ? Number(verdetto.p) : null;
        item.chiave = (typeof _ddChiave_ === 'function') ? _ddChiave_(tipo === 'bando' ? 'bando' : (tipo === 'news' ? 'news' : tipo), item) : (tipo + ':' + titolo.toLowerCase());
        item.tipo = tipo; item.data = d; item.dims = dims; item.scadenza = scad;
        item.regione = iReg >= 0 ? String(row[iReg] || '') : '';
        out.push(item);
      }
    } catch (e) { Logger.log('[dcBacino] ' + t + ': ' + e.message); }
  });
  // dal più recente
  out.sort(function (a, b) { return (b.data ? b.data.getTime() : 0) - (a.data ? a.data.getTime() : 0); });
  return { voci: out, scarti: scarti };
}

/**
 * Compone un digest.
 * @param {Array} temi  codici D1…D10 (vuoto = utente ordinario)
 * @param {Object} bacino  risultato di _dcBacino_
 * @param {Object} usati   chiavi già uscite (registro + invii precedenti dello stesso giro)
 * @param {Object} [o]     { verticale:bool (Matrix), regione:'' }
 * @return {{blocchi:Array, totale:number, mancanti:Array}}
 */
function _dcComponi_(temi, bacino, usati, o) {
  o = o || {};
  var presi = {}, blocchi = [], mancanti = [], fonti = {};
  var soglia = o.verticale ? 3 : 2;   // Matrix: serve una parola chiave specifica
  var libero = function (x) { return !usati[x.chiave] && !presi[x.chiave] && (fonti[x.fonte] || 0) < 2; };
  var prendi = function (x, lista) { presi[x.chiave] = true; if (x.fonte) fonti[x.fonte] = (fonti[x.fonte] || 0) + 1; lista.push(x); };
  var regioneMuseo = String(o.regione || '').toLowerCase();
  var ordina = function (lista, D) {
    return lista.slice().sort(function (a, b) {
      if (!!a.italiano !== !!b.italiano) return a.italiano ? -1 : 1;   // prima l'italiano
      var ra = (regioneMuseo && a.regione && a.regione.toLowerCase() === regioneMuseo) ? 1 : 0;
      var rb = (regioneMuseo && b.regione && b.regione.toLowerCase() === regioneMuseo) ? 1 : 0;
      if (ra !== rb) return rb - ra;
      if (o.verticale && (b.dims[D] || 0) !== (a.dims[D] || 0)) return (b.dims[D] || 0) - (a.dims[D] || 0);
      return (b.data ? b.data.getTime() : 0) - (a.data ? a.data.getTime() : 0);
    });
  };
  // con molte tematiche si scende a 2 per tema, per restare entro il massimo
  var perTemaMin = (temi || []).length >= 5 ? 2 : DC_PER_TEMA_MIN, perTemaMax = perTemaMin + 1;
  var maxTemi = Math.max(1, Math.floor(DC_TOT_MAX / perTemaMin));
  (temi || []).slice(0, maxTemi).forEach(function (D) {
    // parola chiave nel titolo + punteggio sufficiente su titolo e sommario + argomento culturale
    var adatti = bacino.voci.filter(function (x) { return (x.dims[D] || 0) >= soglia && (x.dimsTitolo[D] || 0) > 0 && x.culturale; });
    var perTipo = function (tipi) { return ordina(adatti.filter(function (x) { return tipi.indexOf(x.tipo) >= 0 && libero(x); }), D); };
    var lista = [];
    // ricetta per tematica: 2 news, 1 bando, 1 tra podcast/video/libri
    perTipo(['news']).slice(0, 2).forEach(function (x) { prendi(x, lista); });
    perTipo(['bando']).slice(0, 1).forEach(function (x) { prendi(x, lista); });
    perTipo(['podcast', 'video', 'libro']).slice(0, 1).forEach(function (x) { prendi(x, lista); });
    // se manca un tipo si completa con quello che c'è, fino al minimo
    perTipo(['news', 'bando', 'podcast', 'video', 'libro']).forEach(function (x) { if (lista.length < perTemaMin) prendi(x, lista); });
    var ordineTipo = { news: 0, bando: 1, podcast: 2, video: 2, libro: 2 };
    lista.sort(function (a, b) { return ordineTipo[a.tipo] - ordineTipo[b.tipo]; });   // prima le news
    if (lista.length < perTemaMin) mancanti.push(D + ' (' + lista.length + '/' + perTemaMin + ')');
    var tenuti = lista.slice(0, perTemaMax);
    lista.slice(perTemaMax).forEach(function (x) { delete presi[x.chiave]; if (x.fonte) fonti[x.fonte]--; });
    blocchi.push({ tema: D, nome: DC_DIM_NOMI[D] || D, contenuti: tenuti });
  });
  var totale = function () { return blocchi.reduce(function (s, b) { return s + b.contenuti.length; }, 0); };
  // utente ordinario: un piccolo blocco di bandi dopo le notizie
  var generali = [], bandiGen = [];
  var obiettivo = Math.max(DC_TOT_MIN, Math.min(DC_TOT_MAX, totale() + (temi && temi.length ? 4 : 12)));
  bacino.voci.forEach(function (x) {
    if (totale() + generali.length + bandiGen.length >= obiettivo || !libero(x)) return;
    // riempimento: solo notizie in italiano e di argomento culturale
    if (x.tipo === 'news' && x.italiano && x.culturale) prendi(x, generali);
    else if (!(temi && temi.length) && x.tipo === 'bando' && bandiGen.length < 3) prendi(x, bandiGen);
  });
  if (generali.length) blocchi.push({ tema: 'gen', nome: 'Altre notizie dalla settimana', contenuti: generali });
  if (bandiGen.length) blocchi.push({ tema: 'bandi', nome: 'Bandi aperti', contenuti: bandiGen });
  // mai oltre il massimo: si accorciano prima le notizie generali, poi gli ultimi blocchi tematici
  for (var i = blocchi.length - 1; i >= 0 && totale() > DC_TOT_MAX; i--) {
    while (blocchi[i].contenuti.length > (blocchi[i].tema === 'gen' ? 0 : 2) && totale() > DC_TOT_MAX) blocchi[i].contenuti.pop();
  }
  blocchi = blocchi.filter(function (b) { return b.contenuti.length; });
  return { blocchi: blocchi, totale: totale(), mancanti: mancanti };
}

/**
 * Composizione di tutti i digest di un giro (usata dalla simulazione e dall'invio).
 * Ritorna [{ l, isMx, temi, regione, etichetta, c }] nell'ordine di scelta:
 * nel modo globale chi ha tematiche sceglie per primo (Matrix, poi profilati con
 * tematiche), così il riempimento di chi non ne ha non consuma i contenuti tematici.
 * Chi resta fuori dal tempo massimo non è nella lista (riceve il digest di prima).
 */
function _dcPiano_(lead, bacino, modo, t0, budgetMs, giaUsatiGiro) {
  var giaUsciti = { profilati: _ddSentSet_('profilati'), matrix: _ddSentSet_('matrix') };
  var usatiGiro = giaUsatiGiro || {}, piano = [];   // v4.65.3: contenuti dei giri precedenti dello stesso giorno
  var profili = lead.map(function (l) {
    var isMx = !!(l.matrixCompletato && l.responseId), temi = [], regione = '', etichetta = '';
    try {
      if (isMx) {
        var rep = getMatrixReport(l.responseId);
        temi = ((rep && rep.top3Opportunities) || []).slice(0, 3).map(function (x) { return x.dimensionCode; });
        regione = (rep && rep.museumProfile && (rep.museumProfile.regione || rep.museumProfile.region)) || '';
        etichetta = (rep && rep.museumName) || '';
      } else {
        var p = _proFindByEmail_(l.email);
        temi = String((p && p.interessi_dimensioni) || '').split(',').map(function (s) { return s.trim(); }).filter(function (s) { return DC_DIM_NOMI[s]; });
      }
    } catch (e) {}
    return { l: l, isMx: isMx, temi: temi, regione: regione, etichetta: etichetta };
  });
  var priorita = function (x) { return x.isMx ? 0 : (x.temi.length ? 1 : 2); };
  profili.sort(function (a, b) { return priorita(a) - priorita(b); });
  profili.forEach(function (pr) {
    if (Date.now() - t0 > budgetMs) return;
    var registro = giaUsciti[pr.isMx ? 'matrix' : 'profilati'];
    var usati = {};
    Object.keys(registro).forEach(function (k) { usati[k] = true; });
    if (modo === 'globale') Object.keys(usatiGiro).forEach(function (k) { usati[k] = true; });
    pr.c = _dcComponi_(pr.temi, bacino, usati, { verticale: pr.isMx, regione: pr.regione });
    if (modo === 'globale') pr.c.blocchi.forEach(function (b) { b.contenuti.forEach(function (x) { usatiGiro[x.chiave] = true; }); });
    piano.push(pr);
  });
  return piano;
}

/**
 * SIMULAZIONE (sola lettura) dei digest profilati e Matrix con la regola nuova.
 * @param {Object} [opts] { modo:'globale'|'persona', email:bool (rapporto all'admin), token }
 *   modo 'globale': un contenuto dato a un profilato non va più a nessun altro;
 *   modo 'persona': lo stesso contenuto può andare a più persone, mai due volte alla stessa.
 */
function dcSimula(opts) {
  if (!_ocSoloInterno_(opts && opts.token)) return _ocVietato_('dcSimula');
  opts = opts || {};
  var t0 = Date.now(), modo = opts.modo === 'persona' ? 'persona' : 'globale';
  __pertIndice = null;
  var bacino = _dcBacino_();
  var rec = _getDigestRecipientsByCohort_();
  var lead = (rec && rec.leadCaldi) || [];
  var piano = _dcPiano_(lead, bacino, modo, t0, 270000);
  var utenti = [];
  piano.forEach(function (pr) {
    var l = pr.l, isMx = pr.isMx, temi = pr.temi, etichetta = pr.etichetta, c = pr.c;
    var n = 0; c.blocchi.forEach(function (b) { n += b.contenuti.length; });
    utenti.push({
      utente: String(l.email || '').replace(/^(.{3}).*(@.*)$/, '$1…$2'), tipo: isMx ? 'Matrix' : 'Profilato',
      museo: etichetta, temi: temi.map(function (D) { return D + ' ' + DC_DIM_NOMI[D]; }),
      totale: n, sottoMinimo: n < DC_TOT_MIN, temiScoperti: c.mancanti,
      blocchi: c.blocchi.map(function (b) {
        return { nome: b.nome, contenuti: b.contenuti.map(function (x) {
          return { tipo: x.tipo, titolo: x.titolo.substring(0, 110), fonte: x.fonte.substring(0, 40),
                   data: x.data ? Utilities.formatDate(x.data, 'Europe/Rome', 'dd/MM') : '' };
        }) };
      })
    });
  });
  var conta = function (t) { return bacino.voci.filter(function (x) { return x.tipo === t; }).length; };
  var out = {
    ok: true, modo: modo, durataSec: Math.round((Date.now() - t0) / 1000),
    completo: utenti.length === lead.length,
    bacino: { news: conta('news'), bandi: conta('bando'), podcast: conta('podcast'), video: conta('video'), libri: conta('libro'), scartati: bacino.scarti },
    destinatari: lead.length, simulati: utenti.length,
    sottoMinimo: utenti.filter(function (u) { return u.sottoMinimo; }).length,
    senzaTemi: utenti.filter(function (u) { return !u.temi.length; }).length,
    utenti: utenti
  };
  if (opts.email) { try { _dcEmailSimulazione_(out); out.email = true; } catch (e) { out.emailErrore = e.message; } }
  return out;
}

function _dcEmailSimulazione_(r) {
  var esc = function (s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;'); };
  var nomiTipo = { news: 'News', bando: 'Bando', podcast: 'Podcast', video: 'Video', libro: 'Libro' };
  var html = '<div style="font-family:Arial,sans-serif;max-width:720px;font-size:13px;line-height:1.5">'
    + '<h2 style="color:#8B3A1F;margin:0 0 6px">Simulazione digest profilati e Matrix</h2>'
    + '<p>Regola nuova, modo <b>' + esc(r.modo) + '</b>. Nessuna email inviata agli utenti, nessun contenuto segnato come usato.</p>'
    + '<p>Bacino recente e pertinente: <b>' + r.bacino.news + '</b> news · <b>' + r.bacino.bandi + '</b> bandi · '
    + r.bacino.podcast + ' podcast · ' + r.bacino.video + ' video · ' + r.bacino.libri + ' libri.<br>'
    + 'Destinatari: <b>' + r.destinatari + '</b> (simulati ' + r.simulati + ') · sotto i ' + DC_TOT_MIN + ' contenuti: <b>' + r.sottoMinimo + '</b> · senza tematiche: ' + r.senzaTemi + '</p>';
  r.utenti.forEach(function (u) {
    html += '<div style="border-top:1px solid #E6DED2;margin-top:14px;padding-top:8px' + (u.sottoMinimo ? ';background:#FBEDEA' : '') + '">'
      + '<b>' + esc(u.utente) + '</b> · ' + u.tipo + (u.museo ? ' · ' + esc(u.museo) : '') + ' · <b>' + u.totale + '</b> contenuti<br>'
      + '<span style="color:#666">Tematiche: ' + esc(u.temi.length ? u.temi.join(', ') : 'nessuna (utente ordinario)') + '</span>'
      + (u.temiScoperti.length ? '<br><span style="color:#A33">Tematiche con pochi contenuti: ' + esc(u.temiScoperti.join(', ')) + '</span>' : '');
    u.blocchi.forEach(function (b) {
      html += '<div style="margin:6px 0 0 8px"><i>' + esc(b.nome) + '</i><br>'
        + b.contenuti.map(function (x) { return '· [' + nomiTipo[x.tipo] + '] ' + esc(x.titolo) + ' <span style="color:#888">— ' + esc(x.fonte) + ' ' + esc(x.data) + '</span>'; }).join('<br>')
        + '</div>';
    });
    html += '</div>';
  });
  html += '</div>';
  var dest = (typeof _redSuperadmin_ === 'function') ? _redSuperadmin_() : Session.getEffectiveUser().getEmail();
  MailApp.sendEmail({ to: dest, subject: '[OCS] Simulazione digest profilati e Matrix — ' + r.destinatari + ' destinatari', htmlBody: html });
}

// ============================================================================
// v4.46.7 — INVIO VERO con la regola nuova (giovedì, Coorte B)
//
// Interruttore: property OC_DC_INVIO = 'on' (parte SPENTO). Spento, il giovedì
// parte il digest di prima. Acceso, sendDigestAuto2coorti usa per ciascun
// profilato e museo Matrix il digest composto qui; chi resta fuori (tempo
// finito, meno di 10 contenuti) riceve il digest di prima.
// Ogni contenuto inviato entra nel registro DigestInviati (coorte 'profilati'
// o 'matrix') subito dopo l'invio di quella email, quindi non torna più.
// ============================================================================

function _dcInvioAttivo_() {
  try { return PropertiesService.getScriptProperties().getProperty('OC_DC_INVIO') === 'on'; } catch (e) { return false; }
}

/**
 * Prepara i digest del giro (modo globale), senza inviare e senza scrivere.
 * v4.65.3 — `valutati` (facoltativo): oggetto riempito con le email esaminate in tempo;
 * chi manca non è stato esaminato e l'invio del giovedì lo lascia al giro dopo.
 * @return {Object} { email minuscola: { html, oggetto, coorte, gruppi, tipo, totale } }
 */
function _dcPreparaInvio_(lead, budgetMs, valutati) {
  var t0 = Date.now();
  __pertIndice = null;
  var bacino = _dcBacino_();
  var piano = _dcPiano_(lead || [], bacino, 'globale', t0, budgetMs || 150000, valutati ? _ddChiaviDiOggi_() : null);
  var out = {};
  piano.forEach(function (pr) {
    if (valutati) valutati[String(pr.l.email || '').trim().toLowerCase()] = true;
    var n = 0, gruppi = {};
    pr.c.blocchi.forEach(function (b) { b.contenuti.forEach(function (x) { n++; (gruppi[x.tipo] = gruppi[x.tipo] || []).push(x); }); });
    if (n < DC_TOT_MIN) return;   // troppo poco: resta il digest di prima
    out[String(pr.l.email || '').trim().toLowerCase()] = {
      html: _dcHtml_(pr, n), oggetto: _dcOggetto_(pr, n), coorte: pr.isMx ? 'matrix' : 'profilati',
      gruppi: gruppi, tipo: pr.isMx ? 'matrix' : (pr.temi.length ? 'tematico' : 'ordinario'), totale: n
    };
  });
  return out;
}

/** Oggetto dell'email; '' = oggetto generico del digest. */
function _dcOggetto_(pr, n) {
  if (pr.isMx) return 'Sinopia · Il tuo digest personalizzato sui contenuti del tuo museo';
  if (!pr.temi.length) return '';
  var nomi = pr.temi.map(function (D) { return DC_DIM_NOMI[D]; });
  return 'Sinopia · ' + n + ' contenuti sui tuoi temi: ' + nomi.slice(0, 2).join(', ') + (nomi.length > 2 ? ' e altri' : '');
}

/** Impaginazione v5 del digest composto: una sezione per blocco, news poi bandi poi media. */
function _dcHtml_(pr, n) {
  var appUrl = '';
  try { appUrl = ScriptApp.getService().getUrl() || ''; } catch (_) {}
  var nome = String(pr.etichetta || pr.l.nome || '').trim();
  var temi = pr.temi.map(function (D) { return DC_DIM_NOMI[D]; });
  var dd = function (d) { return d ? Utilities.formatDate(d, 'Europe/Rome', 'dd/MM/yyyy') : ''; };
  var media = { podcast: 'Da ascoltare', video: 'Da guardare', libro: 'Da leggere' };
  var P = [];
  P.push(_nl5Apri_('Il tuo digest — Osservatorio Culturale Sinopia', n + ' contenuti' + (temi.length ? ' sui tuoi temi: ' + temi.join(', ') : ' della settimana')));
  P.push(_nl5Testata_(_dv5Oggi_(),
    'traiettorie <span style="font-style:italic;font-weight:500;color:' + NL5.accent + ';">sottotraccia</span>',
    (nome ? 'Buongiorno ' + _nl5h_(nome) + ', ecco' : 'Ecco') + (pr.isMx ? ' la selezione settimanale sulle priorità del tuo museo.' : temi.length ? ' la tua selezione settimanale sui temi che segui.' : ' la selezione settimanale dell’Osservatorio.')));
  if (temi.length) P.push(_nl5Riepilogo_(pr.isMx ? 'Le priorità del tuo museo' : 'I tuoi temi', _nl5h_(temi.join('  ·  '))));
  var prima = true;
  pr.c.blocchi.forEach(function (b) {
    P.push(_nl5Sezione_(b.nome, b.contenuti.length));
    b.contenuti.forEach(function (x, i) {
      var ultimo = i === b.contenuti.length - 1;
      if (x.tipo === 'bando') P.push(_nl5Bando_({ titolo: x.titolo, url: x.link, scadenza: x.scadenza }, false, ultimo));
      else if (media[x.tipo]) P.push(_nl5Media_(media[x.tipo], NL5.cobalt, x.titolo, x.link, [x.fonte, dd(x.data)], ultimo));
      else { P.push(_nl5Notizia_({ titolo: x.titolo, url: x.link, sommario: x.sommario, fonte: x.fonte, data: dd(x.data) }, prima, ultimo)); prima = false; }
    });
  });
  P.push(_nl5Invito_('Tutte le notizie, i bandi e le analisi<br>ti aspettano nell’Osservatorio.',
    appUrl || 'https://sinopia.netlify.app/', 'Apri l’Osservatorio', (appUrl || 'https://sinopia.netlify.app/') + '?goto=segnala', 'Segnala un progetto'));
  P.push(_nl5Piede_(appUrl, pr.isMx
      ? 'Questo è il <b>digest settimanale</b> dell’Osservatorio Culturale Sinopia, costruito sulle priorità emerse dalla valutazione del tuo museo.'
      : 'Questo è il <b>digest settimanale</b> dell’Osservatorio Culturale Sinopia' + (temi.length ? ', costruito sui temi che hai scelto nella tua area.' : '.'),
    pr.l.email, appUrl ? appUrl + '#profilo-agenti' : ''));
  P.push(_nl5Chiudi_());
  return P.join('');
}

/**
 * Prova (?op=dcProva&dest=N): compone il giro come il giovedì e invia SOLO al
 * titolare il digest del destinatario n. N (1 = il primo nell'ordine di scelta).
 * Nessun invio agli utenti, nessuna scrittura nel registro.
 */
function dcProva(opts) {
  if (!_ocSoloInterno_(opts && opts.token)) return _ocVietato_('dcProva');
  opts = opts || {};
  var rec = _getDigestRecipientsByCohort_();
  var pronti = _dcPreparaInvio_((rec && rec.leadCaldi) || [], 240000);
  var chiavi = Object.keys(pronti);
  var i = Math.max(1, Math.min(chiavi.length, Number(opts.dest) || 1)) - 1;
  if (!chiavi.length) return { ok: false, error: 'nessun digest composto' };
  var d = pronti[chiavi[i]];
  var titolare = 's.straccini@gmail.com';
  GmailApp.sendEmail(titolare, '[PROVA ' + (i + 1) + '/' + chiavi.length + ' · ' + d.tipo + '] ' + (d.oggetto || 'Digest della settimana'), 'Visualizza in HTML.',
    { htmlBody: d.html, name: 'Sinopia · Osservatorio Culturale' });
  return { ok: true, inviataA: titolare, destinatario: (i + 1) + ' di ' + chiavi.length, tipo: d.tipo, totale: d.totale,
           composti: chiavi.map(function (k, j) { return (j + 1) + ' ' + pronti[k].tipo + ' ' + pronti[k].totale; }) };
}
