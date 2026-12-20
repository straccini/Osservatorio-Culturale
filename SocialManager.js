// ============================================================================
//  SocialManager.js — Social Wall, fonti social, fonti articoli, seed
// ----------------------------------------------------------------------------
//  Osservatorio Culturale — Sinopia / Silvano Straccini
//  v4.27.33 — Estratto da Codice.js (refactoring modularizzazione)
//
//  Contiene:
//  - getSocialWall, fetchAndCacheSocialWall (cache + RSS aggregator)
//  - getSocialFontiList, addSocialFonte, deleteSocialFonteById, toggleSocialFonteField
//  - _createSocialFontiSheet (setup)
//  - seedSocialFontiIstituzionali, seedSocialFontiV2, correggiSocialFontiFallite
//  - addFontiIstituzionali, addFontiNewsNuove (fonti Fonti sheet)
//  - addFonteArticoli, deleteFonteArticoli (fonti Articoli)
//
//  Dipendenze: getMainSS(), SH, AMBITO_LABEL, getCurrentUser_v44(),
//              _deleteRowById(), _toggleField(), _sheetToObjects(), fetchRSS()
// ============================================================================

function seedSocialFontiV2() {
  Logger.log('=== SEED SOCIAL FONTI V2 ===');
  var ss = getMainSS();
  var sh = ss.getSheetByName('SocialFonti');
  if (!sh) { Logger.log('Foglio SocialFonti non trovato'); return { error: 'SocialFonti non trovato' }; }
  var headers = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
  var iUrl = headers.indexOf('URL');
  var existing = new Set();
  if (sh.getLastRow() > 1) {
    sh.getRange(2, iUrl + 1, sh.getLastRow() - 1, 1).getValues().forEach(function(r) {
      existing.add(String(r[0] || '').trim());
    });
  }
  var seed = [
    { id:'SW40', nome:'Europeana Pro Blog',        url:'https://pro.europeana.eu/blog/rss.xml',        tipo:'istituzione', cat:'Digitale & Patrimonio',  av:'E' },
    { id:'SW41', nome:'NEMO — Musei Europei',      url:'https://www.ne-mo.org/news/rss.xml',           tipo:'associazione', cat:'Musei & Patrimonio',    av:'N' },
    { id:'SW42', nome:'Tafter',                    url:'https://www.tafter.it/feed/',                  tipo:'rivista',     cat:'Gestione Culturale',     av:'T' },
    { id:'SW43', nome:'Museum-iD',                 url:'https://museum-id.com/feed/',                  tipo:'rivista',     cat:'Innovazione Museale',    av:'M' },
    { id:'SW44', nome:'Culture Action Europe',     url:'https://cultureactioneurope.org/feed/',         tipo:'associazione', cat:'Politiche Culturali',   av:'C' },
    { id:'SW45', nome:'Il Giornale dell\'Arte',    url:'https://www.ilgiornaledellarte.com/feed/',     tipo:'rivista',     cat:'Arte & Mostre',          av:'J' },
    { id:'SW46', nome:'OCP Piemonte',              url:'https://www.ocp.piemonte.it/feed/',            tipo:'fondazione',  cat:'Governance & Cultura',   av:'O' },
    { id:'SW47', nome:'Finestre sull\'Arte',       url:'https://www.finestresullarte.info/feed',       tipo:'rivista',     cat:'Arte & Patrimonio',      av:'F' }
  ];
  var aggiunti = 0, skip = 0;
  seed.forEach(function(s) {
    if (existing.has(s.url)) { skip++; return; }
    var row = new Array(headers.length).fill('');
    row[headers.indexOf('ID')]        = s.id;
    row[headers.indexOf('Nome')]      = s.nome;
    row[iUrl]                         = s.url;
    row[headers.indexOf('Tipo')]      = s.tipo;
    row[headers.indexOf('Categoria')] = s.cat;
    row[headers.indexOf('Avatar')]    = s.av;
    row[headers.indexOf('Attiva')]    = true;
    sh.appendRow(row);
    existing.add(s.url);
    aggiunti++;
    Logger.log('[seedSocialV2] OK: ' + s.nome);
  });
  Logger.log('=== Seed SW V2: ' + aggiunti + ' aggiunti, ' + skip + ' skip ===');
  return { ok: true, aggiunti: aggiunti, skip: skip };
}

// ==================================================================
// SOCIAL WALL — v4.28.77 (riscritto)
// ------------------------------------------------------------------
// Prima: il wall leggeva il foglio SocialFonti, svuotato quando le ~50 fonti
// sono state migrate nel RegistroFonti (categoria "social"); in più il lettore
// RSS scartava i post senza <title> (Mastodon, Bluesky) e il fetch avveniva
// DURANTE la richiesta dell'utente (lento, con cache in una ScriptProperty
// troppo piccola per 40 post). Risultato: wall vuoto.
// Ora:
//  - fonti = RegistroFonti (social) + eventuali righe del foglio SocialFonti;
//  - aggiornamento in background (swAggiorna, cron ogni 3 ore) con fetch in
//    parallelo, parser tollerante (post senza titolo, Atom, immagini);
//  - ogni post riceve il punteggio di pertinenza (foglio PertinenzaSocial);
//  - i post stanno nel foglio SocialWall: la pagina e la home leggono da lì,
//    subito, senza mai aspettare i siti esterni.
// ==================================================================
var SW_SHEET = 'SocialWall';
var SW_HEAD = ['Chiave', 'Data', 'Fonte', 'Tipo', 'Categoria', 'Titolo', 'Estratto', 'URL', 'Immagine', 'Pertinenza', 'Motivo', 'Aggiornato'];
var SW_GIORNI = 45;            // finestra dei post
var SW_PER_FONTE = 6;          // post massimi per fonte a ogni aggiornamento
var SW_SOGLIA_MIN = 35;        // sotto: fuori perimetro, mai esposto
var SW_TIPI = { istituzione: 1, museo: 1, fondazione: 1, associazione: 1, rivista: 1, blog: 1, persona: 1, testata: 1 };
var SW_CAT_TIPO = { istituzione: 'Istituzioni', museo: 'Musei', fondazione: 'Fondazioni', associazione: 'Associazioni', rivista: 'Riviste e media', blog: 'Blog e media' };

/** Fonti del wall: RegistroFonti (categoria social, non sospese) + foglio SocialFonti. Dedup per URL. */
function _swFonti_() {
  var out = [], visti = {};
  var add = function (f) {
    var u = String(f.url || '').trim();
    if (!/^https?:\/\//i.test(u)) return;
    var k = u.toLowerCase().replace(/\/+$/, '');
    if (visti[k]) return;
    visti[k] = true; f.url = u; out.push(f);
  };
  var ss = getMainSS();
  try {
    var sh = ss.getSheetByName(typeof RF_SHEET !== 'undefined' ? RF_SHEET : 'RegistroFonti');
    if (sh && sh.getLastRow() > 1) {
      var v = sh.getDataRange().getValues(), h = v[0].map(function (x) { return String(x || '').trim(); });
      var iCat = h.indexOf('Categoria'), iNome = h.indexOf('Nome'), iUrl = h.indexOf('URL_Feed'), iSito = h.indexOf('URL_Sito');
      for (var r = 1; r < v.length; r++) {
        var row = v[r];
        if (String(row[iCat] || '').toLowerCase().trim() !== 'social') continue;
        // righe migrate con blocco di colonne slittato: lo stato può stare in più colonne
        var spenta = row.some(function (x) { return /^(sospes|disattiv|archiviat|mort|rimoss|eliminat)/i.test(String(x || '').trim()); });
        if (spenta) continue;
        var tipo = '';
        row.forEach(function (x) { var t = String(x || '').toLowerCase().split(/[·,;|]/)[0].trim(); if (!tipo && SW_TIPI[t]) tipo = t; });
        add({ nome: String(row[iNome] || ''), url: String(row[iUrl] || '') || (iSito >= 0 ? String(row[iSito] || '') : ''), tipo: tipo || 'rivista' });
      }
    }
  } catch (e) { Logger.log('[SocialWall] RegistroFonti: ' + e.message); }
  try {
    var shS = ss.getSheetByName('SocialFonti');
    if (shS && shS.getLastRow() > 1) {
      _sheetToObjects('SocialFonti').forEach(function (f) {
        if (f.Attiva === false || String(f.Attiva).toLowerCase() === 'false') return;
        add({ nome: String(f.Nome || ''), url: String(f.URL || ''), tipo: String(f.Tipo || 'rivista').toLowerCase(), categoria: String(f.Categoria || '') });
      });
    }
  } catch (e2) { Logger.log('[SocialWall] SocialFonti: ' + e2.message); }
  return out;
}

/** Testo semplice da HTML (entità comuni comprese). */
function _swTesto_(html) {
  return String(html || '').replace(/<br\s*\/?>/gi, ' ').replace(/<\/p>/gi, ' ').replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&apos;|&#8217;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#8211;|&#8212;/g, '–').replace(/&#\d+;/g, ' ')
    .replace(/\s+/g, ' ').trim();
}

/** Parser tollerante RSS/Atom: accetta post senza titolo (Mastodon, Bluesky), link Atom, immagini. */
function _swParseFeed_(xmlText) {
  var content = String(xmlText || '');
  if (content.indexOf('<rss') < 0 && content.indexOf('<feed') < 0 && content.indexOf('<rdf') < 0 && content.indexOf('<?xml') < 0) return [];
  var xml = content.replace(/\x00/g, '').replace(/[\x01-\x08\x0B\x0C\x0E-\x1F]/g, '');
  var doc; try { doc = XmlService.parse(xml); } catch (e) { return []; }
  var root = doc.getRootElement(), ns = root.getNamespace();
  var mediaNs = XmlService.getNamespace('media', 'http://search.yahoo.com/mrss/');
  var dcNs = XmlService.getNamespace('dc', 'http://purl.org/dc/elements/1.1/');
  var contentNs = XmlService.getNamespace('content', 'http://purl.org/rss/1.0/modules/content/');
  var entries = [];
  var channel = root.getChild('channel') || root.getChild('channel', ns);
  if (channel) entries = channel.getChildren('item');
  if (!entries.length) entries = root.getChildren('item', ns).concat(root.getChildren('item'));   // RDF
  if (!entries.length) entries = root.getChildren('entry', ns);
  var out = [];
  entries.slice(0, SW_PER_FONTE).forEach(function (en) {
    var get = function (tag, nsp) { try { var el = nsp ? en.getChild(tag, nsp) : (en.getChild(tag) || en.getChild(tag, ns)); return el ? el.getValue().trim() : ''; } catch (x) { return ''; } };
    var link = get('link');
    if (!link) {   // Atom: <link rel="alternate" href="...">
      try {
        var links = en.getChildren('link', ns);
        for (var i = 0; i < links.length; i++) {
          var rel = links[i].getAttribute('rel'), href = links[i].getAttribute('href');
          if (href && (!rel || rel.getValue() === 'alternate')) { link = href.getValue(); break; }
        }
      } catch (x2) {}
    }
    if (!link) { var guid = get('guid') || get('id'); if (/^https?:\/\//.test(guid)) link = guid; }
    var descHtml = get('encoded', contentNs) || get('description') || get('summary') || get('content');
    var testo = _swTesto_(descHtml);
    var titolo = _swTesto_(get('title'));
    if (!titolo && testo) {   // post senza titolo: prima frase del testo
      var m = testo.match(/^(.{20,140}?[.!?])(\s|$)/);
      titolo = m ? m[1] : (testo.length > 120 ? testo.substring(0, 117).replace(/\s+\S*$/, '') + '…' : testo);
    }
    if (!titolo || !link) return;
    var img = '';
    try {
      var enc = en.getChild('enclosure') || en.getChild('enclosure', ns);
      if (enc && enc.getAttribute('url')) { var ty = enc.getAttribute('type'); if (!ty || /^image\//.test(ty.getValue())) img = enc.getAttribute('url').getValue(); }
    } catch (x3) {}
    if (!img) {
      try {
        var me = en.getChild('thumbnail', mediaNs) || en.getChild('content', mediaNs);
        if (!me) { var grp = en.getChild('group', mediaNs); if (grp) me = grp.getChild('thumbnail', mediaNs) || grp.getChild('content', mediaNs); }
        if (me && me.getAttribute('url')) { var mt = me.getAttribute('medium') || me.getAttribute('type'); if (!mt || /image/.test(mt.getValue())) img = me.getAttribute('url').getValue(); }
      } catch (x4) {}
    }
    if (!img && descHtml) { var im = descHtml.match(/<img[^>]+src=["']([^"']+)["']/i); if (im) img = im[1]; }
    var pub = get('pubDate') || get('published') || get('updated') || get('date', dcNs);
    var d = pub ? new Date(pub) : null;
    out.push({ titolo: titolo.substring(0, 220), estratto: (testo === titolo ? '' : testo).substring(0, 280), url: link.trim(),
               imgUrl: /^https:\/\//i.test(img) ? img : '', data: (d && !isNaN(d.getTime())) ? d : new Date() });
  });
  return out;
}

/**
 * Aggiorna il wall (cron ogni 3 ore, o a mano): scarica in parallelo tutte le
 * fonti, valuta la pertinenza dei post nuovi, riscrive il foglio SocialWall.
 */
function swAggiorna(opts) {
  opts = opts || {};
  if (typeof _ocSoloInterno_ === 'function' && !_ocSoloInterno_(opts.token)) return _ocVietato_('swAggiorna');
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return { ok: false, motivo: 'aggiornamento già in corso' };
  try {
    var fonti = _swFonti_(), cutoff = Date.now() - SW_GIORNI * 86400000, posts = [], stato = { fonti: fonti.length, ok: 0, vuote: [], errori: [] };
    for (var i = 0; i < fonti.length; i += 15) {
      var lotto = fonti.slice(i, i + 15), risposte = [];
      try {
        risposte = UrlFetchApp.fetchAll(lotto.map(function (f) {
          return { url: f.url, muteHttpExceptions: true, followRedirects: true, headers: { 'User-Agent': 'Mozilla/5.0 (compatible; Feedfetcher/4.0; Osservatorio Culturale)' } };
        }));
      } catch (eF) { lotto.forEach(function (f) { stato.errori.push(f.nome + ': ' + eF.message.substring(0, 60)); }); continue; }
      risposte.forEach(function (resp, j) {
        var f = lotto[j];
        if (resp.getResponseCode() !== 200) { stato.errori.push(f.nome + ': HTTP ' + resp.getResponseCode()); return; }
        var items = _swParseFeed_(resp.getContentText('UTF-8'));
        var recenti = items.filter(function (it) { return it.data.getTime() >= cutoff; });
        if (!recenti.length) { stato.vuote.push(f.nome); return; }
        stato.ok++;
        recenti.forEach(function (it) {
          posts.push({ fonte: f.nome, tipo: f.tipo || 'rivista', categoria: f.categoria || SW_CAT_TIPO[f.tipo] || '', titolo: it.titolo,
                       estratto: it.estratto, url: it.url, imgUrl: it.imgUrl, dataISO: it.data.toISOString() });
        });
      });
    }
    // pertinenza (punteggio memorizzato: ogni post si valuta una volta sola)
    var punti = (typeof _pertPunteggiSocial_ === 'function') ? _pertPunteggiSocial_(posts) : {};
    var visti = {}, righe = [], ora = new Date();
    posts.sort(function (a, b) { return new Date(b.dataISO) - new Date(a.dataISO); });
    posts.forEach(function (p) {
      var k = _pertKeyNews_(p.url, p.titolo);
      if (visti[k]) return; visti[k] = true;
      var e = punti[k] || {};
      righe.push([k, p.dataISO, p.fonte, p.tipo, p.categoria, p.titolo, p.estratto, p.url, p.imgUrl,
                  (e.p != null && !isNaN(e.p)) ? Number(e.p) : '', String(e.motivo || '').substring(0, 200), ora]);
    });
    var ss = getMainSS(), sh = ss.getSheetByName(SW_SHEET);
    if (!sh) { sh = ss.insertSheet(SW_SHEET); sh.setFrozenRows(1); }
    sh.clearContents();
    sh.getRange(1, 1, 1, SW_HEAD.length).setValues([SW_HEAD]).setFontWeight('bold');
    if (righe.length) sh.getRange(2, 1, righe.length, SW_HEAD.length).setValues(righe);
    stato.post = righe.length; stato.aggiornato = ora.toISOString();
    stato.vuote = stato.vuote.slice(0, 40); stato.errori = stato.errori.slice(0, 40);
    try { PropertiesService.getScriptProperties().setProperty('SW_STATO', JSON.stringify({ fonti: stato.fonti, ok: stato.ok, post: stato.post, aggiornato: stato.aggiornato, nVuote: stato.vuote.length, nErrori: stato.errori.length })); } catch (eP) {}
    try { CacheService.getScriptCache().remove('sw_v2'); } catch (eC) {}
    return { ok: true, stato: stato };
  } finally { lock.releaseLock(); }
}

/** Post esposti: dal foglio SocialWall (+ rilanci manuali), senza i fuori perimetro. */
function _swLeggi_() {
  var sh = getMainSS().getSheetByName(SW_SHEET);
  if (!sh || sh.getLastRow() < 2) return null;
  var v = sh.getRange(2, 1, sh.getLastRow() - 1, SW_HEAD.length).getValues();
  var gate = (typeof _gateAttivo_ === 'function') && _gateAttivo_();
  var soglia = gate ? (typeof PERT_SOGLIA_NEWSLETTER !== 'undefined' ? PERT_SOGLIA_NEWSLETTER : 60) : SW_SOGLIA_MIN;
  var posts = [], agg = '';
  v.forEach(function (r) {
    var p = r[9] === '' ? null : Number(r[9]), motivo = String(r[10] || '');
    var ai = typeof _pertEAI_ === 'function' ? _pertEAI_(motivo) : true;
    if (p != null && ai && p < soglia) return;            // giudicato fuori perimetro
    if (gate && (p == null || !ai)) return;              // a cancello attivo solo post valutati
    if (r[11] && !agg) agg = r[11] instanceof Date ? r[11].toISOString() : String(r[11]);
    posts.push({ fonte: String(r[2] || ''), tipo: String(r[3] || 'rivista'), categoria: String(r[4] || ''),
                 avatar: String(r[2] || '?').charAt(0).toUpperCase(), titolo: String(r[5] || ''), estratto: String(r[6] || ''),
                 url: String(r[7] || ''), imgUrl: String(r[8] || ''), dataISO: String(r[1] || ''), p: p });
  });
  return { posts: posts, updatedAt: agg };
}

function getSocialWall() {
  try { var c = CacheService.getScriptCache().get('sw_v2'); if (c) return JSON.parse(c); } catch (e) {}
  var base = _swLeggi_();
  if (!base) {   // prima volta: il foglio non esiste ancora, si aggiorna subito una volta
    try { _ocSegnaFidata_ && _ocSegnaFidata_(); } catch (eS) {}
    try { swAggiorna(); } catch (eA) { Logger.log('[SocialWall] primo aggiornamento: ' + eA.message); }
    base = _swLeggi_() || { posts: [], updatedAt: '' };
  }
  var posts = base.posts.slice();
  try { if (typeof _sw_manualPosts_ === 'function') _sw_manualPosts_().forEach(function (p) { p.p = 100; posts.push(p); }); } catch (eM) {}
  posts.sort(function (a, b) { return new Date(b.dataISO) - new Date(a.dataISO); });
  var seen = {};
  posts = posts.filter(function (p) { if (!p.url || seen[p.url]) return false; seen[p.url] = true; return true; }).slice(0, 120);
  // IN EVIDENZA (home): ultimi 10 giorni, i più pertinenti, una sola voce per fonte, con immagine se possibile
  var dieci = Date.now() - 10 * 86400000, perFonte = {};
  var cand = posts.filter(function (p) { return new Date(p.dataISO).getTime() >= dieci; })
    .sort(function (a, b) { return ((b.p || 50) + (b.imgUrl ? 8 : 0) + (b.rilancio ? 30 : 0)) - ((a.p || 50) + (a.imgUrl ? 8 : 0) + (a.rilancio ? 30 : 0)); });
  var evidenza = [];
  cand.forEach(function (p) { if (evidenza.length < 6 && !perFonte[p.fonte]) { perFonte[p.fonte] = 1; evidenza.push(p); } });
  if (evidenza.length < 4) posts.forEach(function (p) { if (evidenza.length < 4 && evidenza.indexOf(p) < 0) evidenza.push(p); });
  var nFonti = {}; posts.forEach(function (p) { nFonti[p.fonte] = 1; });
  var result = { posts: posts, inEvidenza: evidenza, nFonti: Object.keys(nFonti).length, updatedAt: base.updatedAt || new Date().toISOString() };
  try { var js = JSON.stringify(result); if (js.length < 95000) CacheService.getScriptCache().put('sw_v2', js, 1800); } catch (eC) {}
  return result;
}

/** Compatibilità: il vecchio nome ora esegue l'aggiornamento in background e restituisce il wall. */
function fetchAndCacheSocialWall() {
  try { swAggiorna(); } catch (e) { Logger.log('[SocialWall] ' + e.message); }
  return getSocialWall();
}

/** Stato del wall (sola lettura): fonti, post, ultimo aggiornamento. */
function swStato() {
  var st = {}; try { st = JSON.parse(PropertiesService.getScriptProperties().getProperty('SW_STATO') || '{}'); } catch (e) {}
  var w = _swLeggi_();
  st.esposti = w ? w.posts.length : 0;
  st.fontiTrovate = _swFonti_().length;
  return st;
}

function getSocialFontiList() {
  var SS = getMainSS();
  if (!SS.getSheetByName('SocialFonti')) _createSocialFontiSheet(SS);
  return {fonti: _sheetToObjects('SocialFonti')};
}

function _createSocialFontiSheet(SS) {
  const sh=SS.insertSheet('SocialFonti');
  sh.getRange(1,1,1,8).setValues([['ID','Nome','URL','Tipo','Categoria','Avatar','Attiva','Note']]).setFontWeight('bold').setBackground('#1a1a1a').setFontColor('#fff');
  sh.setFrozenRows(1);
  [['SW1','Artribune','https://www.artribune.com/feed/','rivista','Arte','A',true,''],
   ['SW2','Il Giornale delle Fondazioni','https://www.ilgiornaledellefondazioni.com/feed/','rivista','Cultura','G',true,''],
   ['SW3','ICOM Italia','https://icom-italia.org/feed/','istituzione','Musei','I',true,''],
   ['SW4','Federculture','http://www.federculture.it/feed/','associazione','Cultura','F',true,''],
  ].forEach(r=>sh.appendRow(r));
  return sh;
}

function addSocialFonte(body) {
  var _u = getCurrentUser_v44(); if (!_u || (_u.ruolo !== 'admin' && _u.ruolo !== 'editor')) return { error: 'Riservato a editor/admin' };
  const SS=getMainSS();
  let sh=SS.getSheetByName('SocialFonti'); if(!sh) sh=_createSocialFontiSheet(SS);
  const id='SW'+Date.now();
  sh.appendRow([id,body.nome,body.url,body.tipo||'blog',body.categoria||'',(body.nome||'?').charAt(0).toUpperCase(),true,body.note||'']);
  PropertiesService.getScriptProperties().deleteProperty('SW_CACHE_TIME');
  return {ok:true,id};
}

function deleteSocialFonteById(id) {
  var _u = getCurrentUser_v44(); if (!_u || (_u.ruolo !== 'admin' && _u.ruolo !== 'editor')) return { error: 'Riservato a editor/admin' };
  return _deleteRowById(getMainSS().getSheetByName('SocialFonti'), id);
}
function toggleSocialFonteField(id, field) {
  var _u = getCurrentUser_v44(); if (!_u || (_u.ruolo !== 'admin' && _u.ruolo !== 'editor')) return { error: 'Riservato a editor/admin' };
  return _toggleField(getMainSS().getSheetByName('SocialFonti'), id, field);
}

/**
 * Seed Social Wall — 15 istituzioni fondamentali del settore cultura italiano/europeo.
 * Idempotente: salta le URL già presenti. Eseguire una sola volta dopo deploy.
 */
function seedSocialFontiIstituzionali() {
  const SS = getMainSS();
  let sh = SS.getSheetByName('SocialFonti');
  if (!sh) sh = _createSocialFontiSheet(SS);
  const rows = sh.getDataRange().getValues();
  const existingUrls = new Set(rows.slice(1).map(r => String(r[2]||'').trim()));
  const seed = [
    // Istituzioni MiC e pubblica amministrazione
    { id:'SW10', nome:'MiC — Comunicati',         url:'https://comunicati.cultura.gov.it/feed/',                      tipo:'istituzione',   cat:'Politiche Culturali',    av:'M' },
    { id:'SW11', nome:'MiC — Musei',              url:'https://musei.cultura.gov.it/feed/',                           tipo:'istituzione',   cat:'Musei & Patrimonio',     av:'M' },
    // Reti museali e associazioni
    { id:'SW12', nome:'ICOM Italia',              url:'https://www.icom-italia.org/feed/',                            tipo:'istituzione',   cat:'Musei & Patrimonio',     av:'I' },
    { id:'SW13', nome:'Federculture',             url:'https://www.federculture.it/feed/',                            tipo:'associazione',  cat:'Politiche Culturali',    av:'F' },
    { id:'SW14', nome:'MAB Italia',               url:'https://www.mab-italia.org/feed/',                             tipo:'associazione',  cat:'Musei & Patrimonio',     av:'M' },
    { id:'SW15', nome:'AMACI',                    url:'https://www.amaci.org/feed/',                                  tipo:'associazione',  cat:'Arte Contemporanea',     av:'A' },
    // Fondazioni e centri ricerca
    { id:'SW16', nome:'Fondazione Symbola',       url:'https://symbola.net/feed/',                                    tipo:'fondazione',    cat:'Governance & Cultura',   av:'S' },
    { id:'SW17', nome:'Fondazione Fitzcarraldo',  url:'https://www.fitzcarraldo.it/feed/',                            tipo:'fondazione',    cat:'Gestione Culturale',     av:'F' },
    { id:'SW18', nome:'Fondazione Feltrinelli',   url:'https://fondazionefeltrinelli.it/feed/',                       tipo:'fondazione',    cat:'Politiche Culturali',    av:'F' },
    // Grandi musei italiani con blog/news attivi
    { id:'SW19', nome:'MAXXI Roma',               url:'https://www.maxxi.art/feed/',                                  tipo:'museo',         cat:'Arte Contemporanea',     av:'X' },
    { id:'SW20', nome:'Triennale Milano',         url:'https://www.triennale.org/feed/',                              tipo:'museo',         cat:'Design & Cultura',       av:'T' },
    { id:'SW21', nome:'FAI — Fondo Ambiente',     url:'https://www.fondoambiente.it/feed/',                           tipo:'fondazione',    cat:'Musei & Patrimonio',     av:'F' },
    // Riviste e osservatori settoriali
    { id:'SW22', nome:'Artribune',                url:'https://www.artribune.com/feed/',                              tipo:'rivista',       cat:'Arte & Mostre',          av:'A' },
    { id:'SW23', nome:'Giornale delle Fondazioni',url:'https://www.ilgiornaledellefondazioni.com/feed/',               tipo:'rivista',       cat:'Politiche Culturali',    av:'G' },
    { id:'SW24', nome:'MuseumNext',               url:'https://www.museumnext.com/feed/',                             tipo:'rivista',       cat:'Innovazione Museale',    av:'N' },
    // v5.1.0 — Riviste specializzate arte e cultura
    { id:'SW25', nome:'Exibart',                   url:'https://www.exibart.com/feed/',                                tipo:'rivista',       cat:'Arte & Mostre',          av:'E' },
    { id:'SW26', nome:'Finestre sull\'Arte',       url:'https://www.finestresullarte.info/feed',                       tipo:'rivista',       cat:'Arte & Mostre',          av:'F' },
    { id:'SW27', nome:'Flash Art Italia',          url:'https://flash---art.it/feed/',                                 tipo:'rivista',       cat:'Arte Contemporanea',     av:'F' },
    { id:'SW28', nome:'Doppiozero',                url:'https://www.doppiozero.com/feed',                              tipo:'rivista',       cat:'Cultura & Societa',      av:'D' },
    { id:'SW29', nome:'Secondo Welfare',           url:'https://www.secondowelfare.it/feed/',                          tipo:'rivista',       cat:'Welfare Culturale',      av:'S' },
    { id:'SW30', nome:'Agenda Digitale',           url:'https://www.agendadigitale.eu/feed/',                          tipo:'rivista',       cat:'AI & Cultura',           av:'A' },
    // Istituzioni aggiuntive
    { id:'SW31', nome:'Compagnia di San Paolo',    url:'https://www.compagniadisanpaolo.it/feed/',                     tipo:'fondazione',    cat:'Governance & Cultura',   av:'C' },
    { id:'SW32', nome:'Touring Club Italiano',     url:'https://www.touringclub.it/feed/',                             tipo:'istituzione',   cat:'Turismo Culturale',      av:'T' },
    { id:'SW33', nome:'AIB — Biblioteche',         url:'https://www.aib.it/feed/',                                     tipo:'associazione',  cat:'Gestione Culturale',     av:'A' },
    { id:'SW34', nome:'Treccani Magazine',         url:'https://www.treccani.it/magazine/feed/',                       tipo:'rivista',       cat:'Cultura & Societa',      av:'T' },
    // v4.19.1 — Testate generaliste cultura (filtro semantico in scanSources)
    { id:'SW35', nome:'Il Sole 24 Ore — Cultura', url:'https://www.ilsole24ore.com/rss/cultura.xml',                  tipo:'rivista',       cat:'Cultura & Societa',      av:'S' },
    { id:'SW36', nome:'Repubblica — Cultura',      url:'https://www.repubblica.it/rss/cultura/rss2.0.xml',             tipo:'rivista',       cat:'Cultura & Societa',      av:'R' },
    // v4.25 — Musei, festival, innovazione, accessibilità, territorio
    { id:'SW37', nome:'Palazzo Strozzi Firenze',   url:'https://www.palazzostrozzi.org/feed/',                         tipo:'museo',         cat:'Arte & Mostre',          av:'P' },
    { id:'SW38', nome:'Museo del Novecento Milano',url:'https://www.museodelnovecento.org/feed/',                      tipo:'museo',         cat:'Arte Contemporanea',     av:'9' },
    { id:'SW39', nome:'MUDEC Milano',              url:'https://www.mudec.it/feed/',                                   tipo:'museo',         cat:'Musei & Patrimonio',     av:'M' },
    { id:'SW40', nome:'M9 — Museo del 900 Mestre', url:'https://www.m9museum.it/feed/',                               tipo:'museo',         cat:'Innovazione Museale',    av:'9' },
    { id:'SW41', nome:'Museo Madre Napoli',        url:'https://www.madrenapoli.it/feed/',                             tipo:'museo',         cat:'Arte Contemporanea',     av:'M' },
    { id:'SW42', nome:'Gallerie d\'Italia',         url:'https://gallerieditalia.com/feed/',                            tipo:'museo',         cat:'Musei & Patrimonio',     av:'G' },
    { id:'SW43', nome:'NEMO — Network European Museums', url:'https://www.ne-mo.org/feed/',                            tipo:'istituzione',   cat:'Innovazione Museale',    av:'N' },
    { id:'SW44', nome:'Europa Nostra',             url:'https://www.europanostra.org/feed/',                            tipo:'istituzione',   cat:'Patrimonio & Territorio',av:'E' },
    { id:'SW45', nome:'Fondazione Palazzo Ducale Genova', url:'https://www.palazzoducale.genova.it/feed/',              tipo:'museo',         cat:'Musei & Patrimonio',     av:'P' },
    { id:'SW46', nome:'Museo Civico Bassano',      url:'https://www.museobassano.it/feed/',                            tipo:'museo',         cat:'Musei & Patrimonio',     av:'B' },
    { id:'SW47', nome:'Fondazione Musei Civici Venezia', url:'https://www.visitmuve.it/feed/',                          tipo:'museo',         cat:'Musei & Patrimonio',     av:'V' },
    { id:'SW48', nome:'Museo Nazionale Scienza Milano', url:'https://www.museoscienza.org/feed/',                       tipo:'museo',         cat:'Innovazione Museale',    av:'S' },
    { id:'SW49', nome:'ArtBonus — Cultura Italia',  url:'https://artbonus.gov.it/feed/',                               tipo:'istituzione',   cat:'Politiche Culturali',    av:'A' },
    { id:'SW50', nome:'Che Fare — Innovazione sociale', url:'https://www.che-fare.com/feed/',                           tipo:'rivista',       cat:'Welfare Culturale',      av:'C' },
    { id:'SW51', nome:'cheFare — Cultura e società', url:'https://www.chefare.com/feed/',                               tipo:'rivista',       cat:'Cultura & Societa',      av:'C' },
    { id:'SW52', nome:'Vita — Non profit e sociale', url:'https://www.vita.it/feed/',                                   tipo:'rivista',       cat:'Welfare Culturale',      av:'V' },
    { id:'SW53', nome:'Lettera43 — Cultura',        url:'https://www.lettera43.it/feed/cultura/',                       tipo:'rivista',       cat:'Cultura & Societa',      av:'L' },
    { id:'SW54', nome:'Patrimonio UNESCO Italia',   url:'https://www.sitiunesco.it/feed/',                              tipo:'istituzione',   cat:'Patrimonio & Territorio',av:'U' },
    { id:'SW55', nome:'Italia Nostra',              url:'https://www.italianostra.org/feed/',                            tipo:'associazione',  cat:'Patrimonio & Territorio',av:'I' },
  ];
  let aggiunti = 0, skip = 0;
  seed.forEach(function(f) {
    if (existingUrls.has(f.url)) { skip++; return; }
    sh.appendRow([f.id + '_' + Date.now(), f.nome, f.url, f.tipo, f.cat, f.av, true, '']);
    existingUrls.add(f.url);
    aggiunti++;
    Utilities.sleep(80);
  });
  // Invalida cache social wall
  PropertiesService.getScriptProperties().deleteProperty('SW_CACHE_TIME');
  Logger.log('[OK] seedSocialFontiIstituzionali: ' + aggiunti + ' aggiunte, ' + skip + ' già presenti');
  return { ok: true, aggiunti: aggiunti, skip: skip };
}

/**
 * Corregge feed SocialFonti non funzionanti:
 * - Rimuove URL con dominio morto (economia-cultura.it)
 * - Aggiorna ICOM senza www → con www
 * - Sostituisce ilgiornaledellarte.com (no RSS) con Finestre sull'Arte
 * - Invalida cache SW per forzare refetch
 * Da eseguire una volta dall'editor GAS.
 */
function correggiSocialFontiFallite() {
  const sh = getMainSS().getSheetByName('SocialFonti');
  if (!sh || sh.getLastRow() < 2) { Logger.log('SocialFonti vuoto'); return; }
  const vals = sh.getDataRange().getValues();
  const h = vals[0];
  const iUrl = h.indexOf('URL'); const iNome = h.indexOf('Nome');
  const FIXES = {
    'https://icom-italia.org/feed/':          'https://www.icom-italia.org/feed/',
    'https://www.ilgiornaledellarte.com/feed/':'https://www.finestresullarte.info/blog_feed_rss.php',
  };
  const DEAD  = ['economia-cultura.it'];
  let fixed = 0, deleted = 0;
  for (let i = vals.length - 1; i >= 1; i--) {
    const url = String(vals[i][iUrl]||'');
    if (DEAD.some(d => url.indexOf(d) !== -1)) {
      sh.deleteRow(i + 1); deleted++; continue;
    }
    if (FIXES[url]) {
      sh.getRange(i+1, iUrl+1).setValue(FIXES[url]);
      Logger.log('Corretto: ' + url + ' → ' + FIXES[url]); fixed++;
    }
  }
  PropertiesService.getScriptProperties().deleteProperty('SW_CACHE_TIME');
  Logger.log('correggiSocialFontiFallite: ' + fixed + ' corretti, ' + deleted + ' eliminati');
  return { ok:true, fixed, deleted };
}

// Sprint G (2026-05-03): Aggiunge fonti istituzionali ICOM / Federculture / Symbola + rete
// Eseguire UNA SOLA VOLTA dall'editor GAS dopo deploy.
function addFontiIstituzionali() {
  const SS = getMainSS();
  const sh = SS.getSheetByName(SH.FONTI);
  if (!sh) { Logger.log('Foglio Fonti non trovato'); return 0; }
  const existingUrls = sh.getDataRange().getValues().map(r => String(r[2]||'') + String(r[3]||''));
  // [nome, url_homepage, rss_url, ambito_id, ambito_label]
  // Ambiti: 1=Identità narrazione, 2=Inclusione, 3=Programma/mostre/collezioni, 4=Comunità/welfare, 5=Digital/AI/governance
  const nuoveFonti = [
    { nome:'ICOM Italia',                  url:'https://www.icom-italia.org/',                          rss:'https://www.icom-italia.org/feed/',                          amb:3, lbl:'Programma, mostre e collezioni' },
    { nome:'Federculture',                 url:'https://www.federculture.it/',                          rss:'https://www.federculture.it/feed/',                          amb:4, lbl:'Comunità e welfare culturale' },
    { nome:'Fondazione Symbola',           url:'https://symbola.net/',                                  rss:'https://symbola.net/feed/',                                 amb:5, lbl:'Digital, AI e governance' },
    { nome:'Fondazione Fitzcarraldo',      url:'https://www.fitzcarraldo.it/',                          rss:'https://www.fitzcarraldo.it/feed/',                          amb:4, lbl:'Comunità e welfare culturale' },
    { nome:'MuseumNext',                   url:'https://www.museumnext.com/',                           rss:'https://www.museumnext.com/feed/',                           amb:5, lbl:'Digital, AI e governance' },
    { nome:'Artribune',                    url:'https://www.artribune.com/',                            rss:'https://www.artribune.com/feed/',                            amb:3, lbl:'Programma, mostre e collezioni' },
    { nome:'Il Giornale delle Fondazioni', url:'https://www.ilgiornaledellefondazioni.com/',            rss:'https://www.ilgiornaledellefondazioni.com/feed/',             amb:4, lbl:'Comunità e welfare culturale' },
    { nome:'Tafter Journal',               url:'https://www.tafterjournal.it/',                         rss:'https://www.tafterjournal.it/feed/',                         amb:4, lbl:'Comunità e welfare culturale' },
    { nome:'Doppiozero Cultura',           url:'https://www.doppiozero.com/',                           rss:'https://www.doppiozero.com/feed',                           amb:1, lbl:'Identità e narrazione museale' },
    { nome:'Patrimonio Culturale ER',      url:'https://patrimonioculturale.regione.emilia-romagna.it/',rss:'https://patrimonioculturale.regione.emilia-romagna.it/feed', amb:3, lbl:'Programma, mostre e collezioni' },
  ];
  let added = 0;
  nuoveFonti.forEach(f => {
    const alreadyIn = existingUrls.some(e => e.indexOf(f.url) >= 0 || e.indexOf(f.rss) >= 0);
    if (!alreadyIn) {
      sh.appendRow(['INST' + Date.now(), f.nome, f.url, f.rss, f.amb, f.lbl, true, '', 0]);
      added++;
      Utilities.sleep(200);
    }
  });
  Logger.log('[OK] addFontiIstituzionali: ' + added + ' fonti aggiunte');
  return added;
}

// Sprint N1 (2026-05-05): 10 nuove fonti news qualitative
function addFontiNewsNuove() {
  const SS = getMainSS();
  const sh = SS.getSheetByName(SH.FONTI);
  if (!sh) { Logger.log('Foglio Fonti non trovato'); return 0; }
  const existingUrls = sh.getDataRange().getValues().map(r => String(r[2]||'') + String(r[3]||''));
  const nuoveFonti = [
    { nome:"Finestre sull'Arte",    url:'https://www.finestresullarte.info/',                    rss:'https://www.finestresullarte.info/feed',                    amb:3, lbl:'Programma, mostre e collezioni' },
    { nome:'Exibart',               url:'https://www.exibart.com/',                              rss:'https://www.exibart.com/feed/',                             amb:3, lbl:'Programma, mostre e collezioni' },
    { nome:"Il Giornale dell'Arte", url:'https://www.ilgiornaledellarte.com/',                   rss:'https://www.ilgiornaledellarte.com/feed/',                  amb:3, lbl:'Programma, mostre e collezioni' },
    { nome:'FAI - Fondo Ambiente',  url:'https://www.fondoambiente.it/',                         rss:'https://www.fondoambiente.it/feed/',                        amb:1, lbl:'Identità e narrazione museale' },
    { nome:'MiC Comunicati',        url:'https://comunicati.cultura.gov.it/',                    rss:'https://comunicati.cultura.gov.it/feed/',                   amb:4, lbl:'Comunità e welfare culturale' },
    { nome:'The Art Newspaper',     url:'https://www.theartnewspaper.com/',                      rss:'https://www.theartnewspaper.com/feed',                      amb:3, lbl:'Programma, mostre e collezioni' },
    { nome:'Treccani Magazine',     url:'https://www.treccani.it/magazine/',                     rss:'https://www.treccani.it/magazine/feed/',                    amb:1, lbl:'Identità e narrazione museale' },
    { nome:'Apollo Magazine',       url:'https://www.apollo-magazine.com/',                      rss:'https://www.apollo-magazine.com/feed/',                     amb:3, lbl:'Programma, mostre e collezioni' },
    { nome:'AIB Associaz. Bibl.',   url:'https://www.aib.it/',                                   rss:'https://www.aib.it/feed/',                                 amb:4, lbl:'Comunità e welfare culturale' },
    { nome:'Touring Club Italiano', url:'https://www.touringclub.it/',                           rss:'https://www.touringclub.it/feed/',                          amb:1, lbl:'Identità e narrazione museale' },
  ];
  let added = 0;
  nuoveFonti.forEach(f => {
    const alreadyIn = existingUrls.some(e => e.indexOf(f.url) >= 0 || e.indexOf(f.rss) >= 0);
    if (!alreadyIn) {
      sh.appendRow(['NEWS' + Date.now(), f.nome, f.url, f.rss, f.amb, f.lbl, true, '', 0]);
      added++;
      Utilities.sleep(200);
    }
  });
  Logger.log('[OK] addFontiNewsNuove: ' + added + ' fonti aggiunte');
  return added;
}

// v4.22 — Moved to LibriManager.js: LIBRI_HEADERS, setupPubblicazioniSheet, getLibriList, addLibro, seedLibriMuseologia2026

// (setupPubblicazioniSheet — see LibriManager.js)

// (seedLibriMuseologia2026, getLibriList, addLibro — see LibriManager.js)

// -- FONTI ARTICOLI -------------------------------------------------
function addFonteArticoli(body, token) {
  if (!_ocSoloInterno_(token)) return _ocVietato_('addFonteArticoli'); // audit P0-3: solo admin
  const SS=getMainSS(), sh=SS.getSheetByName(SH.FONTI);
  if(!sh) return {error:'Foglio Fonti non trovato'};
  const id='FA'+Date.now(), amb=parseInt(body.ambito)||1;
  sh.appendRow([id,body.nome,body.url,body.rssurl||body.url,amb,AMBITO_LABEL[amb]||'',true,'',0]);
  return {ok:true,id};
}
function deleteFonteArticoli(id) {
  var _u = getCurrentUser_v44(); if (!_u || (_u.ruolo !== 'admin' && _u.ruolo !== 'editor')) return { error: 'Riservato a editor/admin' };
  return _deleteRowById(getMainSS().getSheetByName(SH.FONTI), id);
}
