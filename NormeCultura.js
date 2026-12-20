// ============================================================================
//  NormeCultura.js — TAPPA 3: alimentazione automatica sezione "Norme"
// ----------------------------------------------------------------------------
//  Osservatorio Culturale — Sinopia / Silvano Straccini · 2026-07-08
//  Piano: docs/PIANO_SVILUPPO_OCS_2026-07.md (T3 — Normativa cultura)
//
//  SCELTA ARCHITETTURALE (verificata live 2026-07-08):
//   - GU Serie Generale RSS = solo Corte Costituzionale (sentenze/ordinanze),
//     titoli generici → inadeguato al filtro cultura (come GU S5).
//   - EUR-Lex RSS generico = 0 item (serve una ricerca salvata per-account).
//   → Strada scelta dal piano: NON un connettore GU/EUR-Lex fragile, ma
//     (a) alimentare l'agente AG2 con 2 fonti giuridico-culturali verificate,
//     (b) AUTO-POPOLARE il foglio "Norme" dal flusso news già scansionato,
//         filtrando con keyword normative FORTI (decreti, D.Lgs, circolari MiC,
//         direttive UE, GDPR, Art Bonus, WCAG/PEBA, AI Act, standard ICOM…).
//
//  Il foglio Norme (header: ID|Titolo|Fonte|Link|Ambito|Descrizione|DataAggiunta|
//  Stato) era alimentato a mano: ora si arricchisce da solo, in modo additivo.
//
//  PROTOCOLLO: non distruttivo. normeAutoPopola ha dryRun; dedup per link;
//  cap per run; idempotente. Registrabile nel dispatcher (settimanale).
// ============================================================================

// Keyword NORMATIVE forti: un item entra in Norme solo se il TITOLO contiene
// un riferimento normativo esplicito. Il sommario AI tende a inserire frasi
// boilerplate ("normativa vigente", "quadro normativo") che producono falsi positivi.
// v4.28.51 — FIX falsi positivi:
//   - rimosso `normativ` generico (matchava "aggiornamento normativo" in qualsiasi news)
//   - `regolament[oi]` ora richiede qualificazione (UE/europeo/museale/n./codice)
//   - aggiunta `normativa\s+(?:beni|cultura|museal|patrimoni)` come alternativa mirata
var _NORME_RE = /\b(decret[oi]|d\.?\s?lgs|d\.?\s?l\.|d\.?\s?m\.|d\.?p\.?c\.?m|d\.?p\.?r|circolar[ei]|regolamento\s+(?:ue|europeo|museale|n\.?\s*\d|del\s+(?:codice|ministero))|direttiva\s+(?:ue|europea)|legge\s+n|l\.\s?\d|art\.?\s?bonus|art\s+bonus|codice\s+dei\s+beni\s+cultural|d\.?lgs\.?\s*42\/2004|gdpr|privacy\s+by\s+design|wcag|peba\b|eaa\b|european\s+accessibility\s+act|ai\s+act|codice\s+appalti|d\.?lgs\.?\s*36\/2023|terzo\s+settore|d\.?lgs\.?\s*117|linee\s+guida\s+(?:mic|ministeri\w*|agid)|standard\s+icom|luq\b|livelli\s+uniformi|normativa\s+(?:dei\s+)?(?:beni|cultura|museal|patrimoni|bibliotec))/i;

// Contesto CULTURA obbligatorio (evita norme generiche non pertinenti).
// v4.28.51 — rimossi termini troppo generici: `arte`, `creativ`, `editori`, `teatr`,
// `cinema`, `spettacol` sono presenti nella quasi totalità delle news culturali
// e rendevano il filtro irrilevante.
var _NORME_CULTURA_RE = /\b(musei?|museal|patrimoni|beni\s+cultural|bibliotec|archiv|soprintendenz|mic\b|ministero\s+della\s+cultura|accessibilit|restaur|paesagg|espositiv|collezion|unesco|icom)/i;

// ANTI-RUMORE: newsletter generiche, alert advocacy USA, notizie estere non IT/UE.
// v4.28.51 — aggiunto anti-rumore italiano (comunicati stampa, inaugurazioni, mostre)
var _NORME_ESCLUDI_RE = /\b(notiziario|newsletter|advocacy\s+alert|take\s+action|congress|appropriations|\bomb\b|federal\s+grant|uniform\s+guidance|invite\s+congress|capitol\s+hill|\bh\.r\.|\bs\.\s?\d+\s+bill|comunicato\s+stampa|inaugurazion|apertura\s+mostra|apre\s+al\s+pubblico|in\s+mostra\s+a)\b/i;

// v4.63.0 — ANTI-RUMORE degli ATTI INTERNI del MiC (fonti normative dirette):
// interpelli e incarichi, graduatorie, mobilità, commissioni giudicatrici,
// nazionalità delle opere audiovisive, comitati ed edizioni nazionali, interventi
// per il personale. Sono atti veri ma non norme per musei e luoghi della cultura.
// Radici SENZA \b finale (con \b «inaugurazion» non escludeva «inaugurazione»).
// Il filtro diventa più severo, non più largo.
var _NORME_ESCLUDI_ATTI_RE = /(interpell|conferimento[^.]{0,40}incaric|incarich?[io]\s+(?:di\s+funzione\s+)?dirigenzial|graduatori|mobilit[aà]\s+(?:estern|intern|volontari)|commissione\s+giudicatrice|nazionalit[aà]\s+(?:italiana|provvisoria)|comitat[oi]\s+nazional[ei]|edizion[ei]\s+nazional|interventi\s+assistenziali|personale\s+del\s+ministero|inaugurazion|call\s+for\s+papers|nomin[ae]\s+(?:del|della|dei|delle|di|a|commission)|allegato\s+decreto|\.(?:xlsx|docx|pdf)\b)/i;

/** Colonne Items (flessibile). */
function _ncCol_(head, names) {
  for (var i = 0; i < names.length; i++) {
    var ix = head.indexOf(names[i]);
    if (ix >= 0) return ix;
  }
  return -1;
}

/**
 * true se il testo è una notizia a rilevanza normativa cultura.
 * v4.28.51 — FIX falsi positivi: la regex normativa (_NORME_RE) si applica
 * SOLO al titolo. Il sommario AI contiene spesso frasi boilerplate
 * ("normativa vigente", "quadro normativo") che producevano falsi positivi.
 * Il contesto cultura (_NORME_CULTURA_RE) si applica a titolo+sommario.
 */
function _ncIsNorma_(titolo, sommario) {
  var t = String(titolo || '').trim();
  var s = String(sommario || '').trim();
  if (!t && !s) return false;
  var tutto = t + ' ' + s;
  if (_NORME_ESCLUDI_RE.test(tutto)) return false;
  if (_NORME_ESCLUDI_ATTI_RE.test(tutto)) return false;   // v4.63.0
  // La keyword normativa DEVE apparire nel titolo (non nel sommario AI)
  if (!_NORME_RE.test(t)) return false;
  // Il contesto cultura può apparire ovunque
  return _NORME_CULTURA_RE.test(tutto);
}

/**
 * Auto-popola il foglio Norme dal foglio Items (news già scansionate).
 * @param {Object} opts { dryRun:bool (default true), cap:number (default 15),
 *                        giorni:number (finestra, default 60) }
 */
function normeAutoPopola(opts) {
  opts = opts || {};
  var dryRun = (opts.dryRun === undefined) ? true : !!opts.dryRun;
  var cap = (opts.cap === undefined) ? 15 : Number(opts.cap);
  var giorni = (opts.giorni === undefined) ? 60 : Number(opts.giorni);
  var rep = { ok: true, dryRun: dryRun, esaminati: 0, candidati: 0, aggiunti: 0, duplicati: 0, dettagli: [] };
  try {
    var ss = (typeof getMainSS === 'function') ? getMainSS() : SpreadsheetApp.getActiveSpreadsheet();
    var shItems = ss.getSheetByName((typeof SH !== 'undefined' && SH && SH.ITEMS) ? SH.ITEMS : 'Items');
    if (!shItems || shItems.getLastRow() < 2) { rep.ok = false; rep.error = 'Items vuoto'; return rep; }

    // Norme esistenti — dedup per link normalizzato
    var shN = ss.getSheetByName(SH_NORME);
    if (!shN) { if (typeof setupNormeSheet === 'function') setupNormeSheet(); shN = ss.getSheetByName(SH_NORME); }
    var esistenti = {};
    if (shN && shN.getLastRow() > 1) {
      var nv = shN.getRange(2, 1, shN.getLastRow() - 1, NORME_HEADER.length).getValues();
      nv.forEach(function(r) { var l = String(r[3] || '').trim().toLowerCase().replace(/\/+$/, ''); if (l) esistenti[l] = true; });
    }

    var soglia = new Date(Date.now() - giorni * 86400000);
    var daAggiungere = [];

    // v4.63.0 — PRIMA le fonti normative dirette (RegistroFonti, categoria
    // «norme»): atti ufficiali, più affidabili delle news. Poi il flusso news.
    if (opts.fonti !== false) _ncDaFontiNorme_(rep, esistenti, soglia, daAggiungere, cap, dryRun);

    var vals = shItems.getDataRange().getValues();
    var head = vals[0].map(function(h){ return String(h||'').trim(); });
    var iTit = _ncCol_(head, ['Titolo','Title']);
    var iLink = _ncCol_(head, ['FonteURL','Link','URL']);
    var iFonte = _ncCol_(head, ['Fonte','Source']);
    var iSomm = _ncCol_(head, ['SommarioAI','Sommario','Estratto','Descrizione']);
    var iData = _ncCol_(head, ['DataPubblicazione','Data','DataAcquisizione']);
    var iAmb = _ncCol_(head, ['Ambito']);
    var iArch = _ncCol_(head, ['Archiviato','archiviato']);
    if (iTit < 0) iTit = 1;

    for (var r = 1; r < vals.length && daAggiungere.length < cap; r++) {
      var row = vals[r];
      if (!row[iTit]) continue;
      if (iArch >= 0 && (row[iArch] === true || String(row[iArch]).toUpperCase() === 'TRUE')) continue;
      rep.esaminati++;

      var titolo = String(row[iTit] || '');
      var somm = iSomm >= 0 ? String(row[iSomm] || '') : '';
      if (!_ncIsNorma_(titolo, somm)) continue;

      // finestra temporale (se disponibile)
      if (iData >= 0 && row[iData]) {
        var d = (row[iData] instanceof Date) ? row[iData] : new Date(row[iData]);
        if (!isNaN(d.getTime()) && d < soglia) continue;
      }
      rep.candidati++;

      var link = iLink >= 0 ? String(row[iLink] || '').trim() : '';
      var linkKey = link.toLowerCase().replace(/\/+$/, '');
      if (!link || esistenti[linkKey]) { rep.duplicati++; continue; }
      esistenti[linkKey] = true;

      var amb = iAmb >= 0 ? String(row[iAmb] || '5') : '5';
      var fonte = iFonte >= 0 ? String(row[iFonte] || '') : '';
      if (rep.dettagli.length < 20) rep.dettagli.push({ titolo: titolo.substring(0, 90), fonte: fonte });
      daAggiungere.push([
        'NRM' + Date.now() + Math.floor(r), titolo.substring(0, 300), fonte, link,
        amb, somm.substring(0, 400), new Date(), 'attivo'
      ]);
      if (daAggiungere.length >= cap) break;
    }

    if (!dryRun && daAggiungere.length) {
      shN.getRange(shN.getLastRow() + 1, 1, daAggiungere.length, NORME_HEADER.length).setValues(daAggiungere);
      SpreadsheetApp.flush();
    }
    rep.aggiunti = dryRun ? 0 : daAggiungere.length;
    rep.candidatiTotali = daAggiungere.length;
    Logger.log('[Norme] esaminati=' + rep.esaminati + ' · candidati=' + rep.candidati +
      ' · nuovi=' + daAggiungere.length + ' · dup=' + rep.duplicati + (dryRun ? ' [DRY-RUN, non scritti]' : ' [SCRITTI]'));
    Logger.log(JSON.stringify(rep, null, 2));
  } catch (e) { rep.ok = false; rep.error = e.message; Logger.log('[Norme] ERR: ' + e.message); }
  return rep;
}

/** Wrapper attivazione piena per il dispatcher (scrive davvero). */
function normeAutoPopolaRun() {
  return normeAutoPopola({ dryRun: false, cap: 15, giorni: 30 });
}

// ============================================================================
//  v4.63.0 — FONTI NORMATIVE DIRETTE (09/12/2026)
// ----------------------------------------------------------------------------
//  Verifica del 09/12 (40+ feed provati con _ncIsNorma_): nessun feed di testata
//  o istituzione dà norme che passano il filtro (titoli giornalistici); i feed
//  MiC non esistono più. Portano atti veri solo: gli atti MiC indicizzati da
//  Google News, l'Art Bonus normativo e la Gazzetta Ufficiale Serie Generale
//  (solo i titoli «MINISTERO DELLA CULTURA - DECRETO …»).
//  Stanno nel RegistroFonti con categoria «norme»: li legge SOLO questo job,
//  non gli scanner News (così interpelli e atti interni non finiscono in News).
//  Si gestiscono dal registro come le altre fonti (Stato ≠ attiva = ferma).
// ============================================================================

var NORME_FONTI_ORIGINE = 'norme-2026-12';
var NORME_FONTI_PROPOSTE = [
  { nome: 'Atti MiC - decreti e circolari (Google News)', ente: 'Ministero della cultura', ambito: 5,
    url: 'https://news.google.com/rss/search?q=site%3Acultura.gov.it%20(decreto%20OR%20circolare)%20when%3A60d&hl=it&gl=IT&ceid=IT:it' },
  { nome: 'Art Bonus normativo (Google News)', ente: 'Google News', ambito: 5,
    url: 'https://news.google.com/rss/search?q=%22art%20bonus%22%20(legge%20OR%20manovra%20OR%20decreto%20OR%20%22credito%20d%20imposta%22)%20when%3A60d&hl=it&gl=IT&ceid=IT:it' },
  { nome: 'Gazzetta Ufficiale - Serie Generale', ente: 'IPZS', ambito: 5,
    url: 'https://www.gazzettaufficiale.it/rss/SG' }
];
// Feed MiC morti (09/12/2026: dominio inesistente, 404, 404).
var NORME_FEED_MIC_MORTI = [
  'https://comunicati.cultura.gov.it/feed/',
  'https://cultura.gov.it/feed/',
  'https://cultura.gov.it/comunicati/avvisi/feed'
];
var NORME_STATO_MORTO = 'sospesa';
var NORME_FEED_MAX_VOCI = 100;        // Google News ne dà al massimo 100
var NORME_FEED_MARGINE_MS = 90000;    // regola 2 dei job: mai una chiamata di rete sotto i 90 s

/** Fonti attive della categoria «norme» con un feed vero (non le righe interno://). */
function _ncFontiNorme_() {
  if (typeof rfLeggi !== 'function') return [];
  return rfLeggi('norme').filter(function (f) { return /^https?:\/\//i.test(String(f.urlFeed || '')); });
}

/** Pausa attiva del feed (modello _fasFeedInPausa_), in sola lettura. */
function _ncInPausa_(url) {
  try {
    if (typeof _fasPause_ !== 'function') return null;
    var p = _fasPause_()[url];
    return (p && Date.now() < Number(p.fino || 0)) ? p : null;
  } catch (e) { return null; }
}

function _ncTesto_(s) {
  var t = String(s || '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
  return (typeof _ocRiparaTesto_ === 'function') ? _ocRiparaTesto_(t) : t;
}

/**
 * Legge un feed RSS/Atom: { ok, codice, voci:[{titolo, link, desc, data, fonte}], errore }.
 * Solo title/description/summary: il content:encoded della Gazzetta contiene il testo
 * dell'atto e farebbe passare decreti non culturali («patrimonio» dello Stato…).
 */
function _ncLeggiFeed_(url) {
  var resp;
  try {
    resp = UrlFetchApp.fetch(url, { muteHttpExceptions: true, followRedirects: true,
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; Feedfetcher/4.0)' } });
  } catch (e) { return { ok: false, codice: 0, errore: String(e.message || e).slice(0, 80), voci: [] }; }
  var codice = resp.getResponseCode();
  if (codice !== 200) return { ok: false, codice: codice, errore: 'HTTP ' + codice, voci: [] };
  var xml = String(resp.getContentText('UTF-8') || '').replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '');
  if (xml.indexOf('<rss') < 0 && xml.indexOf('<feed') < 0) return { ok: false, codice: codice, errore: 'non è un feed', voci: [] };
  var root;
  try { root = XmlService.parse(xml).getRootElement(); }
  catch (e2) { return { ok: false, codice: codice, errore: 'XML non valido', voci: [] }; }
  var ns = root.getNamespace();
  var canale = root.getChild('channel') || root.getChild('channel', ns);
  var voci = canale ? canale.getChildren('item') : root.getChildren('entry', ns);
  var gnews = /news\.google\./i.test(url);
  var out = [];
  for (var i = 0; i < voci.length && out.length < NORME_FEED_MAX_VOCI; i++) {
    var v = voci[i];
    var get = function (tag) { try { var el = v.getChild(tag) || v.getChild(tag, ns); return el ? el.getValue() : ''; } catch (e) { return ''; } };
    var titolo = _ncTesto_(get('title'));
    var link = String(get('link') || '').trim();
    if (!link) { try { var l = v.getChild('link', ns); if (l && l.getAttribute('href')) link = l.getAttribute('href').getValue(); } catch (e3) {} }
    if (!titolo || !link) continue;
    var fonte = _ncTesto_(get('source'));
    // Google News aggiunge « - Testata» in coda al titolo: la testata va nella colonna Fonte
    if (gnews && fonte && titolo.slice(-(fonte.length + 3)) === ' - ' + fonte) titolo = titolo.slice(0, -(fonte.length + 3)).trim();
    var pub = get('pubDate') || get('published') || get('updated');
    var d = pub ? new Date(pub) : null;
    out.push({ titolo: titolo, link: link, desc: _ncTesto_(get('description') || get('summary')),
               data: (d && !isNaN(d.getTime())) ? d : null, fonte: fonte });
  }
  return { ok: true, codice: codice, voci: out };
}

/** Aggiunge a daAggiungere le norme trovate nelle fonti dirette (rispetta tempo, pause, cap). */
function _ncDaFontiNorme_(rep, esistenti, soglia, daAggiungere, cap, dryRun) {
  rep.fonti = [];
  var fonti = _ncFontiNorme_();
  for (var fi = 0; fi < fonti.length; fi++) {
    var f = fonti[fi], es = { nome: f.nome, esito: '', voci: 0, candidati: 0, nuovi: 0 };
    rep.fonti.push(es);
    if (daAggiungere.length >= cap) { es.esito = 'saltata: limite di ' + cap + ' schede raggiunto'; continue; }
    var pausa = _ncInPausa_(f.urlFeed);
    if (pausa) { es.esito = 'in pausa fino al ' + new Date(Number(pausa.fino)).toISOString().slice(0, 10); continue; }
    if (typeof ocTempoRimanenteMs === 'function' && ocTempoRimanenteMs() < NORME_FEED_MARGINE_MS) { es.esito = 'rinviata: poco tempo'; continue; }
    var lett = _ncLeggiFeed_(f.urlFeed);
    if (!lett.ok) {
      es.esito = 'errore: ' + lett.errore;
      if (!dryRun && typeof _fasFeedMettiInPausa_ === 'function') {
        _fasFeedMettiInPausa_(f.urlFeed, (lett.codice === 404 || lett.codice === 410) ? 7 : 3, 'Norme: ' + lett.errore);
      }
      // registro: UltimaScan/UltimoEsito, così il cruscotto vede lo stato vero della fonte
      if (!dryRun && typeof rfAggiornaScan === 'function') { try { rfAggiornaScan(f.urlFeed, lett.codice ? 'HTTP_' + lett.codice : 'ERROR', 0, lett.errore); } catch (eA) {} }
      continue;
    }
    if (!dryRun && typeof _fasFeedRiuscito_ === 'function') _fasFeedRiuscito_(f.urlFeed);
    es.esito = 'ok';
    es.voci = lett.voci.length;
    var amb = (typeof _ocAmbitoNum_ === 'function' && _ocAmbitoNum_(f.ambito)) || 5;
    for (var vi = 0; vi < lett.voci.length && daAggiungere.length < cap; vi++) {
      var v = lett.voci[vi];
      if (!_ncIsNorma_(v.titolo, v.desc)) continue;
      if (v.data && v.data < soglia) continue;
      rep.candidati++; es.candidati++;
      var key = v.link.toLowerCase().replace(/\/+$/, '');
      if (esistenti[key]) { rep.duplicati++; continue; }
      esistenti[key] = true;
      es.nuovi++;
      var fonteNome = v.fonte || f.nome;
      if (rep.dettagli.length < 20) rep.dettagli.push({ titolo: v.titolo.substring(0, 90), fonte: fonteNome, da: f.nome });
      daAggiungere.push(['NRM' + Date.now() + 'F' + fi + '_' + vi, v.titolo.substring(0, 300), fonteNome, v.link,
                         amb, v.desc.substring(0, 400), new Date(), 'attivo']);
    }
    if (!dryRun && typeof rfAggiornaScan === 'function') { try { rfAggiornaScan(f.urlFeed, es.voci ? 'OK' : 'EMPTY', es.nuovi, ''); } catch (eB) {} }
  }
}

/**
 * Inserisce nel RegistroFonti (categoria «norme») le 3 fonti normative verificate il 09/12.
 * Predefinito: ANTEPRIMA (non scrive). { applica: true } per scrivere. Ogni feed è
 * riletto e saltato se non risponde o se è già nel registro: rilanciarla non crea doppioni.
 * Per toglierne una: nel RegistroFonti mettere Stato = sospesa.
 */
function normeFontiAggiungi(opts) {
  if (typeof _ocSoloInterno_ === 'function' && !_ocSoloInterno_()) return _ocVietato_('normeFontiAggiungi');
  opts = opts || {};
  var applica = opts.applica === true;
  var sh = (typeof _rfSheet_ === 'function') ? _rfSheet_(false) : null;
  if (!sh) return { ok: false, error: 'RegistroFonti assente' };
  var header = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(function (x) { return String(x || '').trim(); });
  var presenti = _rfIndiceUrl_(sh);
  var etichetta = function (n) { return (typeof AMBITO_LABEL !== 'undefined' && AMBITO_LABEL[n]) ? AMBITO_LABEL[n] : ''; };
  var righe = [];
  var esiti = NORME_FONTI_PROPOSTE.map(function (c) {
    if (presenti[_rfNorm_(c.url)]) return { nome: c.nome, esito: 'saltata: già presente' };
    var lett = _ncLeggiFeed_(c.url);
    if (!lett.ok) return { nome: c.nome, esito: 'saltata: ' + lett.errore };
    var passano = lett.voci.filter(function (v) { return _ncIsNorma_(v.titolo, v.desc); });
    var esito = { nome: c.nome, esito: applica ? 'AGGIUNTA' : 'da aggiungere', voci: lett.voci.length,
                  passanoIlFiltro: passano.length,
                  esempi: passano.slice(0, 3).map(function (v) { return v.titolo.substring(0, 100); }) };
    if (applica) {
      righe.push(_rfRiga_(header, {
        id: 'RF' + Date.now() + righe.length, categoria: 'norme', nome: c.nome, ente: c.ente,
        urlFeed: c.url, urlSito: (/^https?:\/\/[^\/]+/i.exec(c.url) || [''])[0], formato: 'rss',
        lingua: 'it', copertura: 'nazionale', tier: 'A', priorita: 1, ambiti: etichetta(c.ambito),
        stato: 'attiva', origine: NORME_FONTI_ORIGINE,
        note: 'v4.63.0 — letta solo dal job Norme; feed verificato il 09/12/2026'
      }));
      presenti[_rfNorm_(c.url)] = true;
    }
    return esito;
  });
  if (righe.length) sh.getRange(sh.getLastRow() + 1, 1, righe.length, header.length).setValues(righe);
  var out = { ok: true, anteprima: !applica, aggiunte: righe.length, totale: NORME_FONTI_PROPOSTE.length, esiti: esiti };
  Logger.log('normeFontiAggiungi: ' + JSON.stringify(out));
  return out;
}

/**
 * Feed MiC morti nel RegistroFonti: anteprima (predefinito), { applica: true } li mette
 * in Stato «sospesa» (gli scanner leggono solo le fonti «attiva»), { ripristina: true }
 * riporta ad «attiva» solo quelli sospesi da qui. Non cancella nessuna riga.
 */
function normeFeedMicMorti(opts) {
  if (typeof _ocSoloInterno_ === 'function' && !_ocSoloInterno_()) return _ocVietato_('normeFeedMicMorti');
  opts = opts || {};
  var applica = opts.applica === true, ripristina = opts.ripristina === true;
  var sh = (typeof _rfSheet_ === 'function') ? _rfSheet_(false) : null;
  if (!sh) return { ok: false, error: 'RegistroFonti assente' };
  if (sh.getLastRow() < 2) return { ok: true, trovati: [] };
  var v = sh.getDataRange().getValues();
  var h = v[0].map(function (x) { return String(x || '').trim(); });
  var iU = h.indexOf('URL_Feed'), iS = h.indexOf('Stato'), iN = h.indexOf('Note'), iNome = h.indexOf('Nome'), iC = h.indexOf('Categoria');
  if (iU < 0 || iS < 0) return { ok: false, error: 'colonne URL_Feed/Stato assenti' };
  var morti = {};
  NORME_FEED_MIC_MORTI.forEach(function (u) { morti[_rfNorm_(u)] = true; });
  var MARCA = '[v4.63.0 feed MiC morto]';
  var trovati = [], cambiati = 0;
  for (var r = 1; r < v.length; r++) {
    if (!morti[_rfNorm_(v[r][iU])]) continue;
    var stato = String(v[r][iS] || ''), nota = iN >= 0 ? String(v[r][iN] || '') : '';
    var x = { riga: r + 1, nome: iNome >= 0 ? String(v[r][iNome]) : '', categoria: iC >= 0 ? String(v[r][iC]) : '', url: String(v[r][iU]), statoPrima: stato };
    var nuovo = null;
    if (ripristina && stato === NORME_STATO_MORTO && nota.indexOf(MARCA) >= 0) nuovo = 'attiva';
    else if (!ripristina && stato.toLowerCase() === 'attiva') nuovo = NORME_STATO_MORTO;
    x.statoDopo = nuovo || stato;
    if (nuovo && (applica || ripristina)) {
      sh.getRange(r + 1, iS + 1).setValue(nuovo);
      if (iN >= 0) sh.getRange(r + 1, iN + 1).setValue(nuovo === 'attiva' ? nota.replace(MARCA, '').trim() : (nota + ' ' + MARCA).trim());
      cambiati++;
    }
    trovati.push(x);
  }
  var out = { ok: true, anteprima: !(applica || ripristina), ripristino: ripristina, trovati: trovati, cambiati: cambiati };
  if (applica && cambiati) out.annulla = 'normeFeedMicMorti({ ripristina: true })';
  Logger.log('normeFeedMicMorti: ' + JSON.stringify(out));
  return out;
}

/**
 * T3 — Batch fonti NORMATIVA verificate live (curl, 2026-07-08).
 *  - Artribune Diritto (category/professioni/diritto/feed) — beni culturali,
 *    diritto d'autore, AI e diritto, 10 item.
 *  - Fondazione Scuola del Patrimonio — formazione/normativa patrimonio, 10 item.
 * Ambito 5 (Digital, AI e governance). Ripassano dal gate fontiAggiungiFeedVerificato.
 */
function fontiAggiungiBatchNormativa() {
  var candidati = [
    { url: 'https://www.artribune.com/category/professioni/diritto/feed/', nome: 'Artribune — Diritto', ambito: 5 },
    { url: 'https://www.fondazionescuolapatrimonio.it/feed/',              nome: 'Fondazione Scuola Patrimonio', ambito: 5 }
  ];
  var esiti = candidati.map(function(c) {
    var r = fontiAggiungiFeedVerificato(c.url, c.nome, c.ambito, 'Normativa-T3 2026-07');
    return { nome: c.nome, esito: r && r.ok ? 'AGGIUNTA' : ('saltata: ' + ((r && r.error) || '?')) };
  });
  var aggiunte = esiti.filter(function(e) { return e.esito === 'AGGIUNTA'; }).length;
  Logger.log('fontiAggiungiBatchNormativa: ' + aggiunte + '/' + candidati.length + '\n' + JSON.stringify(esiti, null, 2));
  return { ok: true, aggiunte: aggiunte, totale: candidati.length, esiti: esiti };
}

// ============================================================================
//  SELF-TEST — nessuna scrittura: verifica il classificatore normativa+cultura
// ============================================================================
function normeCulturaSelfTest() {
  var casi = [
    { t: 'Nuovo decreto MiC sui Livelli Uniformi di Qualità dei musei', s: '', att: true },
    { t: 'Circolare del Ministero della Cultura sull\'Art Bonus 2026', s: '', att: true },
    { t: 'Beni culturali e diritto d\'autore: la nuova direttiva UE', s: 'regolamento europeo', att: true },
    { t: 'WCAG 2.2 e accessibilità dei siti museali', s: 'obblighi PEBA', att: true },
    { t: 'AI Act: impatti sulla gestione museale', s: 'regolamento europeo intelligenza artificiale musei', att: true },
    // NON normativa cultura → esclusi
    { t: 'Grande mostra di Caravaggio a Roma', s: 'esposizione dipinti', att: false },
    { t: 'Nuovo decreto sulla sanità pubblica', s: 'ospedali e ASL', att: false },
    { t: 'Il museo inaugura un nuovo allestimento', s: 'sale interattive', att: false },
    { t: 'Regolamento UE sui dazi doganali industriali', s: 'commercio', att: false },
    // Rumore reale rilevato nel dry-run 2026-07-08 → deve essere ESCLUSO
    { t: 'NOTIZIARIO N. 6/2026', s: 'Federculture aggiornamenti normativa cultura', att: false },
    { t: 'July Advocacy Alert: Take Action on the Proposed Rule on Federal Grants, Invite Congress', s: 'museum advocacy', att: false },
    { t: 'A Future of "Uniform Guidance"', s: 'federal grant museums regulation', att: false }
  ];
  var pass = 0, fail = 0;
  casi.forEach(function(c) {
    var got = _ncIsNorma_(c.t, c.s);
    var ok = got === c.att;
    if (ok) pass++; else fail++;
    Logger.log((ok ? 'PASS' : 'FAIL') + ' [' + (got ? 'NORMA' : 'no') + ' vs ' + (c.att ? 'NORMA' : 'no') + '] ' + c.t.substring(0, 60));
  });
  Logger.log('=== normeCulturaSelfTest: ' + pass + '/' + (pass + fail) + ' PASS ===');
  return { ok: fail === 0, pass: pass, fail: fail };
}
