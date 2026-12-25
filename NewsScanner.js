// ============================================================================
// NewsScanner.js — RSS news scanning module
// v4.22 — Extracted from Codice.js (file-organization refactor)
//
// Functions: scanSources, fetchRSS_, processWithAI, saveItem, getItems,
//   getItemsByIds, editSommario, scanPodcastDiretto, scanVideoYoutube,
//   getExistingURLs, updateFonteLastScan, backfillRegioneNews,
//   passaFiltroCulturaMusei_, FONTI_GENERALISTE,
//   _parseRSSItems_, _parseYoutubeAtom_, _xmlText_
//
// Dependencies (global): getMainSS, SH, AMBITO_LABEL, CLAUDE_API_KEY,
//   _initLegacyConsts_, getFeedSources, updateFeedSourceStats,
//   _canonicalUrl_, formatDate, getPodcastSheet, getWeekNumberBandi
// ============================================================================

// v4.19.1 — Fonti generaliste: pubblicano molto off-topic, gate semantico obbligatorio
var FONTI_GENERALISTE = [
  'Il Sole 24 Ore — Cultura',
  'Repubblica — Cultura'
];

/**
 * v4.19.1 — Gate semantico per fonti generaliste.
 * Restituisce true se titolo+testo contiene almeno una keyword core-business
 * (musei, patrimonio, luoghi della cultura…). Case-insensitive.
 * Per le fonti istituzionali (Symbola, ICOM ecc.) questo gate NON viene chiamato.
 */
function passaFiltroCulturaMusei_(titolo, testo) {
  var kw = [
    'museo','musei','mostra','mostre','patrimonio','beni culturali',
    'archeolog','biblioteca','archivio','restauro','collezione','collezioni',
    'esposizione','pinacoteca','fondazione cultural','luoghi della cultura',
    'MiC','soprintendenza','UNESCO','audience','welfare cultural',
    'galleria d','allestiment','curatore','curatrice','museale','museali',
    'conservazione','catalogazione','digitalizzazione patrimonio'
  ];
  var blob = ((titolo || '') + ' ' + (testo || '')).toLowerCase();
  for (var i = 0; i < kw.length; i++) {
    if (blob.indexOf(kw[i].toLowerCase()) !== -1) return true;
  }
  return false;
}

function scanSources() {
  _initLegacyConsts_(); // v4.22 — trigger entry point
  const SS=getMainSS();
  const fonti=getFeedSources('rss');  // FontiFeed: OFF=foglio Fonti (getFonti), ON=FontiFeed
  const sh=SS.getSheetByName(SH.ITEMS);
  const existing=getExistingURLs(sh);
  let added=0;
  // v4.25.9 — ANTI-TIMEOUT: la lista supera il limite GAS (6 min) e le fonti in
  // coda non venivano MAI scansionate ("Exceeded maximum execution time" su
  // Espoarte, 2026-07-06). Fix: (a) rotazione round-robin — ogni run riparte
  // dall'indice dove il precedente si è fermato (checkpoint in ScriptProperties);
  // (b) budget tempo 270s con stop PULITO (le stats della fonte corrente vengono
  // comunque scritte). In 2-3 run consecutivi tutte le fonti vengono coperte.
  const _props = PropertiesService.getScriptProperties();
  const _nF = fonti.length || 1;
  const _startIdx = Number(_props.getProperty('OC_SCAN_RR_IDX') || 0) % _nF;
  const _ordered = fonti.slice(_startIdx).concat(fonti.slice(0, _startIdx));
  const _T0 = Date.now(), _BUDGET_MS = 270000;
  let _processed = 0, _stopBudget = false;
  for(const fonte of _ordered) {
    if (Date.now() - _T0 > _BUDGET_MS) {
      _stopBudget = true;
      Logger.log('[scanSources] Budget tempo esaurito dopo ' + _processed + '/' + _nF +
        ' fonti — la prossima esecuzione riparte da "' + (fonte.Nome || '?') + '"');
      break;
    }
    _processed++;
    try {
      Logger.log(' Fonte: ' + fonte.Nome);
      const rssUrl = fonte.RSSURL || fonte.URL;
      if (!rssUrl) { Logger.log('  ! URL mancante, saltata'); continue; }
      const items = fetchRSS_(rssUrl, fonte);
      if (!items.length) { Logger.log('  -> 0 item (feed vuoto o non valido)'); continue; }
      // v4.19.1 — Flag generalista: gate semantico per Sole/Repubblica
      const isGeneralista = FONTI_GENERALISTE.indexOf(fonte.Nome) !== -1;
      let nuovi = 0, scartati = 0;
      for(const item of items) {
        // v4.18.41 — Dedup at-source con URL canonicalizzato (rimuove utm_*, trailing slash, ecc.)
        const itemKey = (typeof _canonicalUrl_ === 'function') ? _canonicalUrl_(item.url) : item.url;
        if(existing.has(itemKey)) continue;
        // v4.19.1 — Gate semantico: fonti generaliste → solo articoli cultura/musei
        if (isGeneralista && !passaFiltroCulturaMusei_(item.titolo, item.estratto)) {
          scartati++;
          continue;
        }
        Utilities.sleep(600);
        const ai = processWithAI(item.titolo, item.estratto, fonte.Ambito);
        saveItem(sh, item, fonte, ai);
        existing.add(itemKey);
        added++;
        nuovi++;
      }
      Logger.log('  OK ' + nuovi + ' nuovi / ' + items.length + ' trovati' + (scartati ? ' (' + scartati + ' off-topic scartati)' : ''));
      updateFeedSourceStats('rss', fonte, items.length>0?'OK':'EMPTY', items.length, '');
    } catch(err) {
      Logger.log('  ERR fonte "' + fonte.Nome + '": ' + err.message.substring(0,80));
    }
  }
  // v4.25.9 — checkpoint round-robin: il prossimo run riparte da dove ci si è fermati
  // (se il giro è completo, riparte dall'inizio: (start+processed) % n torna a start).
  _props.setProperty('OC_SCAN_RR_IDX', String((_startIdx + _processed) % _nF));
  Logger.log('[scanSources] Run: ' + _processed + '/' + _nF + ' fonti (da idx ' + _startIdx + ')' +
    (_stopBudget ? ' — INTERROTTO per budget, riprende automaticamente' : ' — giro completo') +
    ' · ' + added + ' item nuovi');
  return added;
}

// audit P0-3: interna (_ finale), scarica l'URL ricevuto e non deve essere chiamabile dal browser
function fetchRSS_(url,fonte) {
  try {
    const resp = UrlFetchApp.fetch(url, {
      muteHttpExceptions:true, followRedirects:true, deadline:10,
      headers:{'User-Agent':'Mozilla/5.0 (compatible; Feedfetcher/4.0)'}
    });
    if (resp.getResponseCode() !== 200) {
      Logger.log('  ! HTTP ' + resp.getResponseCode() + ' per ' + url);
      return [];
    }
    const content = resp.getContentText('UTF-8');
    // Verifica che sia effettivamente XML/RSS e non HTML
    if (!content.includes('<?xml') && !content.includes('<rss') && !content.includes('<feed')) {
      Logger.log('  ! Non e un feed RSS valido: ' + url.substring(0,60));
      return [];
    }
    // Pulizia caratteri problematici che causano SAXParseException
    const xml = content
      .replace(/crossorigin="[^"]*"/g,'')
      .replace(/defer="[^"]*"/g,'')
      .replace(/\x00/g,'')
      .replace(/[\x01-\x08\x0B\x0C\x0E-\x1F]/g,'');
    let doc, root, ns;
    try {
      doc = XmlService.parse(xml);
    } catch(parseErr) {
      Logger.log('  ! XML non valido (' + parseErr.message.substring(0,60) + '): ' + url.substring(0,50));
      return [];
    }
    root = doc.getRootElement();
    ns = root.getNamespace();
    let entries = [];
    const channel = root.getChild('channel') || root.getChild('channel',ns);
    if (channel) entries = channel.getChildren('item') || channel.getChildren('item',ns) || [];
    if (!entries.length) entries = root.getChildren('entry',ns) || root.getChildren('entry') || [];
    const items = [];
    for (const entry of entries.slice(0,8)) {
      const get = tag => { try { const el=entry.getChild(tag)||entry.getChild(tag,ns); return el?el.getValue().trim():''; } catch(e){return '';} };
      const titolo = _ocRiparaTesto_(get('title'));   // v4.61.2b — lettere rovinate da doppia codifica
      const link = get('link') || get('id');
      const desc = _ocRiparaTesto_(get('description') || get('summary') || get('content'));
      const pub = get('pubDate') || get('published') || get('updated');
      if (!titolo || !link) continue;
      // --- Estrazione immagine: enclosure → media:thumbnail → media:content → <img> nel desc ---
      let imgUrl = '';
      try {
        const encl = entry.getChild('enclosure') || entry.getChild('enclosure', ns);
        if (encl) {
          const encType = encl.getAttribute('type') ? encl.getAttribute('type').getValue() : '';
          if (!encType || encType.startsWith('image/')) {
            imgUrl = encl.getAttribute('url') ? encl.getAttribute('url').getValue() : '';
          }
        }
      } catch(eImg){}
      if (!imgUrl) {
        try {
          const mediaNs = XmlService.getNamespace('media','http://search.yahoo.com/mrss/');
          const mediaEl = entry.getChild('thumbnail',mediaNs) || entry.getChild('content',mediaNs);
          if (mediaEl) imgUrl = mediaEl.getAttribute('url') ? mediaEl.getAttribute('url').getValue() : '';
        } catch(eMedia){}
      }
      if (!imgUrl && desc) {
        const imgM = desc.match(/<img[^>]+src=["']([^"']+)["']/i);
        if (imgM) imgUrl = imgM[1];
      }
      items.push({
        titolo, url:link, imgUrl,
        estratto: desc.replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').substring(0,600).trim(),
        data: pub ? new Date(pub) : new Date()
      });
    }
    return items;
  } catch(e) {
    Logger.log('  ! fetchRSS errore: ' + e.message.substring(0,80));
    return [];
  }
}

function processWithAI(titolo,estratto,ambito) {
  const ambitoDesc={1:'tendenze museali',2:'accessibilita museale',3:'mostre ed exhibition',4:'progetti culturali di comunita',5:'intelligenza artificiale per la cultura e i musei'};
  const prompt=`Sei esperto di museologia. Analizza per un professionista.
Ambito: ${ambitoDesc[ambito]||'cultura'}
Titolo: ${titolo}
Estratto: ${estratto.substring(0,500)}
Rispondi SOLO JSON (no markdown):
{"sommario":"2-3 frasi italiano max 300 caratteri","tag":["<parola chiave>","<parola chiave>","<parola chiave>"],"score":<intero da 1 a 5>,"tipologia":"<una tra: ricerca, evento, caso, bando>","regione":""}
I testi tra < > sono segnaposto: sostituiscili con il valore che assegni a questa notizia, senza copiarli e senza < >.
Score 1-5. Regione: se il contenuto riguarda una regione italiana specifica scrivi il nome (es. "Puglia", "Toscana"), altrimenti stringa vuota.`;
  try {
    const resp=UrlFetchApp.fetch('https://api.anthropic.com/v1/messages',{
      method:'POST', deadline:30,
      headers:{'x-api-key':CLAUDE_API_KEY,'anthropic-version':'2023-06-01','content-type':'application/json'},
      payload:JSON.stringify(_claudeRichiesta_({model:OC_CLAUDE_MODEL,max_tokens:350,messages:[{role:'user',content:prompt}]})),
      muteHttpExceptions:true
    });
    const data=JSON.parse(resp.getContentText());
    const parsed=JSON.parse(_claudeTesto_(data).replace(/```json|```/g,'').trim());
    return {sommario:parsed.sommario||estratto.substring(0,300),tag:parsed.tag||[],score:parsed.score||3,tipologia:parsed.tipologia||'ricerca',regione:parsed.regione||''};
  } catch(err) { return {sommario:estratto.substring(0,300),tag:[],score:2,tipologia:'ricerca',regione:''}; }
}

function saveItem(sh,item,fonte,ai) {
  // v4.61.2b — ripara le lettere rovinate anche quando la news arriva da altri lettori di feed
  item.titolo = _ocRiparaTesto_(item.titolo); item.estratto = _ocRiparaTesto_(item.estratto);
  if (ai && ai.sommario) ai.sommario = _ocRiparaTesto_(ai.sommario);
  const id='I'+Date.now()+'_'+Math.random().toString(36).substr(2,4);
  // v4.28.61 — fonte.Ambito ora può essere un'ETICHETTA (fonti lette dal
  // RegistroFonti) oppure vuoto: normalizza sempre a numero 1-5 per la colonna
  // B (schema storico) e scrivi l'etichetta in C. Se la fonte non ha ambito,
  // deduci dal testo (titolo+sommario+estratto) così le news nascono comunque
  // classificate e il filtro tematiche della pagina News non le esclude.
  // v4.28.63 — ordine allineato a newsBackfillAmbiti: prima il testo
  // dell'articolo, poi l'ambito della fonte (così archivio e nuove news sono
  // classificati con lo stesso criterio).
  var ambN = _ocAmbitoFromTesto_((item.titolo||'') + ' ' + ((ai&&ai.sommario)||'') + ' ' + (item.estratto||'')) ||
             _ocAmbitoNum_(fonte.Ambito);
  // v4.23 SICUREZZA — sanitizza i campi testuali da fonte esterna (RSS/AI) contro la formula injection
  // quando il foglio viene aperto dal titolare (=IMPORTXML, ecc.). Numeri/date/booleani restano intatti.
  sh.appendRow([id,(ambN||''),(ambN?AMBITO_LABEL[ambN]:'')||'',_sanitizeForCell_(fonte.Nome),_sanitizeForCell_(item.url),_sanitizeForCell_(item.titolo),_sanitizeForCell_(item.estratto),_sanitizeForCell_(ai.sommario),'',
    _sanitizeForCell_((ai.tag||[]).join(', ')),ai.score||3,_sanitizeForCell_(ai.tipologia||'ricerca'),formatDate(item.data),formatDate(new Date()),'',false,false,false,false,_sanitizeForCell_(ai.regione||'')]);  // * InclusiNelDigest=false; col 20=Regione
}

// ===========================================================================
// v4.28.61 — Classificazione ambito 1-5 lato server.
// Specchio ESATTO delle funzioni frontend _ambNum_ / _ambFromText_ (Index.html):
// se cambi una regex qui, aggiorna anche l'altra. _ocAmbitoNum_ accetta numeri,
// etichette AMBITO_LABEL e categorie testuali; _ocAmbitoFromTesto_ classifica
// testo libero (titolo+sommario), regole specifiche prima di quelle larghe.
// ===========================================================================
function _ocAmbitoNum_(val) {
  var n = Number(val);
  if (n >= 1 && n <= 5) return n;
  // v4.28.63 — prima il match ESATTO sulle etichette AMBITO_LABEL: l'etichetta 4
  // "Comunita e welfare culturale" contiene "cultur" e la regex dell'ambito 1
  // (testata per prima) la classificava come 1.
  var nl = _ocNormLbl_(val);
  for (var k = 1; k <= 5; k++) { if (nl && nl === _ocNormLbl_(AMBITO_LABEL[k])) return k; }
  var v = String(val || '').toLowerCase();
  if (/identit|narraz|tendenz|posizionamento|branding|storia|cultur|herit/.test(v))         return 1;
  if (/inclus|access|gaming|lis|caa|easy.to.read|disab/.test(v))                           return 2;
  if (/programm|mostr|collezion|restauro|patrimoni|arte|libr|letteratur|cinema|music|teatro|media|radio|musei|museo/.test(v)) return 3;
  if (/comunit|welfare|audience|partecip|sociale|giovani|scuol/.test(v))                    return 4;
  if (/digital|ai\b|govern|fundrais|tecnolog|sostenib|innov|ricerca|accadem/.test(v))       return 5;
  return 0;
}
/**
 * v4.28.63 — true se la colonna `col` (0-based) del foglio contiene ancora gli
 * stessi valori dello snapshot `v` (header incluso) nelle prime v.length righe.
 * Righe aggiunte in coda dopo lo snapshot non contano: la scrittura non le tocca.
 */
function _ocStessaColonna_(sh, col, v) {
  if (sh.getLastRow() < v.length) return false;
  var now = sh.getRange(1, col + 1, v.length, 1).getValues();
  for (var i = 0; i < v.length; i++) {
    if (String(now[i][0]) !== String(v[i][col])) return false;
  }
  return true;
}

/**
 * v4.28.63 — Data → millisecondi. Accetta Date e stringhe di formatDate()
 * ("12 set 2026"); 0 se non interpretabile.
 */
function _ocDataMs_(val) {
  if (val instanceof Date) return isNaN(val) ? 0 : val.getTime();
  var m = String(val || '').trim().toLowerCase().match(/^(\d{1,2})\s+([a-z]{3})\s+(\d{4})$/);
  if (!m) return 0;
  var mesi = ['gen','feb','mar','apr','mag','giu','lug','ago','set','ott','nov','dic'];
  var mi = mesi.indexOf(m[2]);
  return mi < 0 ? 0 : new Date(Number(m[3]), mi, Number(m[1])).getTime();
}

/** Etichetta normalizzata per confronto: minuscolo, senza accenti, senza spazi ai bordi. */
function _ocNormLbl_(s) {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
}
function _ocAmbitoFromTesto_(txt) {
  var v = String(txt || '').toLowerCase();
  if (/inclusi|accessibilit|barrier|\blis\b|braille|easy.to.read|\bcaa\b|disabilit|ipovedent|sordit|autis/.test(v)) return 2;
  if (/intelligenza artificiale|artificial intelligence|chatgpt|chatbot|digitale\b|digitali\b|digitalizzazion|digital\b|realt[aà] (virtuale|aumentata)|metavers|governance|fundraising|tecnolog|innovazion|blockchain|\bnft\b/.test(v)) return 5;
  if (/welfare|comunit[aà]|community|audience|partecipazion|co-?progettazion|volontariat|inclusione sociale|\bscuole?\b|\bgiovani\b/.test(v)) return 4;
  if (/\bmostr[ae]\b|esposizion|exhibition|collezion|restaur|allestiment|\bmuse[oi]\b|museum|patrimon|heritage|archeolog|\barte\b|artist|pittur|scultur|fotografi|architettur|\bdesign\b|biennale|teatro|danza|\bcinema\b|\bmusica\b|festival|\blibr[oi]\b|letteratur|editoria/.test(v)) return 3;
  if (/identit[aà]|narrazion|storytelling|branding|racconto/.test(v)) return 1;
  return 0;
}

/**
 * v4.28.61 — Backfill dell'ambito per le news già in ARCHIVIO senza
 * classificazione (colonna Ambito vuota o non 1-5). Classifica dal testo
 * (Titolo + SommarioAI + Estratto). Scrive numero in Ambito e label in
 * AmbitoLabel. Idempotente: le righe già classificate 1-5 non si toccano.
 * Batch: legge una volta, scrive 2 setValues (colonne intere).
 * @param {Object} [opts] { dryRun:false, cap:20000 }
 */
function newsBackfillAmbiti(opts) {
  opts = opts || {};
  var dryRun = opts.dryRun === true;
  var cap = Number(opts.cap) || 20000;
  var ss = (typeof getMainSS === 'function') ? getMainSS() : SpreadsheetApp.getActive();
  var sh = ss.getSheetByName((typeof SH !== 'undefined' && SH && SH.ITEMS) ? SH.ITEMS : 'Items');
  if (!sh || sh.getLastRow() < 2) return { ok: false, errore: 'foglio Items assente o vuoto' };

  var v = sh.getDataRange().getValues();
  var h = v[0].map(function (x) { return String(x || '').trim(); });
  var iAmb = h.indexOf('Ambito'), iLbl = h.indexOf('AmbitoLabel'),
      iTit = h.indexOf('Titolo'), iEst = h.indexOf('Estratto'), iSom = h.indexOf('SommarioAI'),
      iFonte = h.indexOf('Fonte');
  if (iAmb < 0 || iTit < 0) return { ok: false, errore: 'colonne Ambito/Titolo assenti' };

  // v4.28.61 — mappa Fonte(nome) → ambito 1-5, dedotta dal RegistroFonti.
  // Fallback quando il testo dell'articolo non basta (es. titoli ArchDaily in
  // inglese): la fonte è un segnale forte (ArchDaily→3, AgenziaCult→5, ecc.).
  var fonteAmb = {}, fonteNota = {}; // fonteNota: fonti news presenti nel RegistroFonti
  try {
    var shRF = ss.getSheetByName('RegistroFonti');
    if (shRF && shRF.getLastRow() > 1) {
      var vr = shRF.getDataRange().getValues();
      var hr = vr[0].map(function (x) { return String(x || '').trim(); });
      var rNome = hr.indexOf('Nome'), rAmb = hr.indexOf('Ambiti'), rCat = hr.indexOf('Categoria');
      for (var rf = 1; rf < vr.length; rf++) {
        if (rCat >= 0 && String(vr[rf][rCat]).toLowerCase() !== 'news') continue;
        var nm = String(vr[rf][rNome] || '').trim().toLowerCase();
        if (!nm) continue;
        fonteNota[nm] = true;
        var an = _ocAmbitoNum_(vr[rf][rAmb]);
        if (an >= 1) fonteAmb[nm] = an;
      }
    }
  } catch (e) { /* se il registro non è leggibile, si procede col solo testo */ }

  var colAmb = v.slice(1).map(function (r) { return [r[iAmb]]; });
  var colLbl = (iLbl >= 0) ? v.slice(1).map(function (r) { return [r[iLbl]]; }) : null;

  var rep = { ok: true, dryRun: dryRun, esaminate: 0, aggiornate: 0, nonClassificabili: 0,
              giaClassificate: 0, daTesto: 0, daFonte: 0,
              perAmbito: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 }, esempi: [] };

  // v4.28.63 — modalità RICALCOLA: riclassifica anche righe già 1-5 che
  // possono essere state classificate male prima del fix v4.28.63:
  //   (a) news acquisite dal 12/09/2026 (saveItem metteva la fonte prima del testo
  //       e l'etichetta ambito 4 veniva letta come 1);
  //   (b) news con Ambito 1 di una fonte del RegistroFonti che NON è di ambito 1
  //       (bug etichetta 4 nel backfill del 13/09, oppure default 1 della fonte).
  var ricalcola = opts.ricalcola === true;
  var iAcq = h.indexOf('DataAcquisizione');
  var dal = new Date(2026, 8, 12).getTime();
  rep.ricalcola = ricalcola;
  if (ricalcola) { rep.cambiate = 0; rep.svuotate = 0; }

  for (var r = 1; r < v.length && rep.aggiornate < cap; r++) {
    var cur = String(v[r][iAmb] || '').trim();
    var curN = _ocAmbitoNum_(cur);
    var fKey = iFonte >= 0 ? String(v[r][iFonte] || '').trim().toLowerCase() : '';
    var fonteN = fonteAmb[fKey] || 0;
    // (b) solo per fonti DEL REGISTRO: le news di fonti legacy fuori registro
    // con Ambito 1 possono avere una classificazione storica valida.
    var daRicalcolare = ricalcola && curN >= 1 &&
        ((iAcq >= 0 && _ocDataMs_(v[r][iAcq]) >= dal) || (curN === 1 && fonteNota[fKey] === true && fonteN !== 1));
    if (curN >= 1 && !daRicalcolare) { rep.giaClassificate++; continue; } // già 1-5 o etichetta valida
    rep.esaminate++;
    var testo = String(v[r][iTit] || '') + ' ' +
                (iSom >= 0 ? String(v[r][iSom] || '') : '') + ' ' +
                (iEst >= 0 ? String(v[r][iEst] || '') : '');
    var n = _ocAmbitoFromTesto_(testo);      // 1) il testo dell'articolo
    var via = 'testo';
    if (!n) { n = fonteN; via = 'fonte'; }     // 2) l'ambito della fonte
    if (daRicalcolare) {
      if (n === curN) { rep.giaClassificate++; continue; } // invariata
      if (!n) {                                 // il valore veniva solo dal default/bug: svuota
        colAmb[r - 1] = [''];
        if (colLbl) colLbl[r - 1] = [''];
        rep.aggiornate++; rep.svuotate++;
        if (rep.esempi.length < 10) rep.esempi.push(String(v[r][iTit] || '').substring(0, 46) + ' : ' + curN + ' → vuoto');
        continue;
      }
      rep.cambiate++;
    }
    if (!n) { rep.nonClassificabili++; continue; }
    colAmb[r - 1] = [n];
    if (colLbl) colLbl[r - 1] = [AMBITO_LABEL[n] || ''];
    rep.aggiornate++;
    rep.perAmbito[n]++;
    if (via === 'testo') rep.daTesto++; else rep.daFonte++;
    if (rep.esempi.length < 10) rep.esempi.push(String(v[r][iTit] || '').substring(0, 46) + (daRicalcolare ? ' : ' + curN : '') + ' → ' + n + ' (' + via + ')');
  }

  if (!dryRun && rep.aggiornate > 0) {
    // v4.28.63 — lo scanner può aggiungere/cancellare righe durante il backfill:
    // ricontrolla la colonna ID prima di scrivere le colonne intere da snapshot.
    if (!_ocStessaColonna_(sh, 0, v)) {
      return { ok: false, errore: 'Foglio Items modificato durante il backfill: nessuna scrittura, riprovare.' };
    }
    sh.getRange(2, iAmb + 1, colAmb.length, 1).setValues(colAmb);
    if (colLbl) sh.getRange(2, iLbl + 1, colLbl.length, 1).setValues(colLbl);
  }
  rep.totaleRighe = v.length - 1;
  rep.nota = dryRun ? 'Anteprima: nessuna scrittura.' : 'Ambiti scritti in colonna Ambito (numero) e AmbitoLabel (etichetta).';
  return rep;
}

/**
 * v4.18.41 — Set di URL già esistenti nel foglio, CANONICALIZZATI per dedup robusto.
 * Usa _canonicalUrl_ (Constants.js): rimuove protocol/www/trailing slash/utm/anchor.
 */
function getExistingURLs(sh) {
  const rows=sh.getDataRange().getValues(), h=rows[0], col=h.indexOf('FonteURL'), urls=new Set();
  for(let i=1;i<rows.length;i++) {
    if(rows[i][col]) {
      const canon = (typeof _canonicalUrl_ === 'function') ? _canonicalUrl_(rows[i][col]) : String(rows[i][col]).trim();
      if (canon) urls.add(canon);
    }
  }
  return urls;
}

function updateFonteLastScan(SS,id,numItem) {
  const sh=SS.getSheetByName(SH.FONTI), rows=sh.getDataRange().getValues(), h=rows[0];
  const idCol=h.indexOf('ID'), scanCol=h.indexOf('UltimaScansione'), numCol=h.indexOf('NumItemRaccolti');
  for(let i=1;i<rows.length;i++) {
    if(rows[i][idCol]===id){ sh.getRange(i+1,scanCol+1).setValue(new Date()); sh.getRange(i+1,numCol+1).setValue((rows[i][numCol]||0)+numItem); break; }
  }
}

/**
 * v4.19.1 — Popola retroattivamente la colonna Regione sulle news esistenti.
 * Usa regex locale (zero chiamate API) per estrarre la regione italiana
 * dal titolo + estratto + sommarioAI. Scrive solo nelle righe con Regione vuota.
 * Idempotente: può essere rieseguita senza danni.
 */
function backfillRegioneNews() {
  var ss = getMainSS();
  var sh = ss.getSheetByName('Items');
  if (!sh || sh.getLastRow() < 2) return { ok:true, totale:0, aggiornate:0, nonTrovate:0 };

  var data = sh.getDataRange().getValues();
  var head = data[0];
  var iTit = head.indexOf('Titolo');
  var iEstr = head.indexOf('Estratto');
  var iSomm = head.indexOf('SommarioAI');

  // Cerca o crea colonna Regione
  var iReg = head.indexOf('Regione');
  if (iReg === -1) {
    iReg = head.length;
    sh.getRange(1, iReg + 1).setValue('Regione');
    Logger.log('[backfillRegioneNews] Creata colonna Regione in posizione ' + (iReg+1));
  }

  var REGIONI = [
    'Abruzzo','Basilicata','Calabria','Campania','Emilia-Romagna','Emilia Romagna',
    'Friuli-Venezia Giulia','Friuli Venezia Giulia','Lazio','Liguria','Lombardia',
    'Marche','Molise','Piemonte','Puglia','Sardegna','Sicilia','Toscana',
    'Trentino-Alto Adige','Trentino Alto Adige','Umbria','Valle d\'Aosta','Veneto'
  ];
  var regNorm = REGIONI.map(function(r) { return { orig: r.replace(/Emilia.Romagna/i,'Emilia-Romagna').replace(/Friuli.Venezia.Giulia/i,'Friuli-Venezia Giulia').replace(/Trentino.Alto.Adige/i,'Trentino-Alto Adige'), low: r.toLowerCase() }; });
  var seen = {};
  regNorm = regNorm.filter(function(r) { if (seen[r.orig]) return false; seen[r.orig] = true; return true; });

  var aggiornate = 0, nonTrovate = 0;
  var updates = [];

  for (var r = 1; r < data.length; r++) {
    var existing = iReg < data[r].length ? String(data[r][iReg] || '').trim() : '';
    if (existing) continue;

    var testo = (String(data[r][iTit] || '') + ' ' + String(data[r][iEstr] || '') + ' ' + String(data[r][iSomm] || '')).toLowerCase();
    var found = '';
    for (var i = 0; i < regNorm.length; i++) {
      if (testo.indexOf(regNorm[i].low) !== -1) {
        found = regNorm[i].orig;
        break;
      }
    }
    if (found) {
      updates.push([r + 1, iReg + 1, found]);
      aggiornate++;
    } else {
      nonTrovate++;
    }
  }

  for (var u = 0; u < updates.length; u++) {
    sh.getRange(updates[u][0], updates[u][1]).setValue(updates[u][2]);
    if (u % 50 === 49) Utilities.sleep(200);
  }

  Logger.log('[backfillRegioneNews] Totale: ' + (data.length - 1) + ' righe, Aggiornate: ' + aggiornate + ', Non trovate: ' + nonTrovate);
  return { ok: true, totale: data.length - 1, aggiornate: aggiornate, nonTrovate: nonTrovate };
}

// ==================================================================
// ITEMS — read/filter/edit
// ==================================================================

function getItems(params) {
  const sh=getMainSS().getSheetByName(SH.ITEMS);
  if(!sh) return {items:[],total:0};
  const rows=sh.getDataRange().getValues(), h=rows[0];
  if(!h||h.length===0) return {items:[],total:0};
  const items=[];
  for(let i=1;i<rows.length;i++) {
    const r=rows[i]; if(!r[0]) continue;
    const item={}; h.forEach((col,idx)=>{item[col]=r[idx];});
    if(params.ambito&&item.Ambito!=params.ambito) continue;
    if(params.score&&item.Score<parseInt(params.score)) continue;
    if(params.stato==='unread'&&item.Letto) continue;
    if(params.stato==='saved'&&!item.Salvato) continue;
    if(params.stato==='archived'&&!item.Archiviato) continue;
    if(params.stato==='digest'&&!item.InclusiNelDigest) continue;
    if(params.stato==='letti'&&!item.Letto) continue;
    if(!params.archived&&item.Archiviato&&params.stato!=='archived'&&params.stato!=='letti') continue;
    if(params.q) {
      const q=params.q.toLowerCase();
      if(!((item.Titolo||'').toLowerCase().includes(q)||(item.Fonte||'').toLowerCase().includes(q)||
           (item.TagAI||'').toLowerCase().includes(q)||(item.SommarioAI||'').toLowerCase().includes(q))) continue;
    }
    if(params.tipo&&item.Tipologia!==params.tipo) continue;
    if(item.SommarioEditato) item.SommarioAI=item.SommarioEditato;
    if(item.DataPubblicazione instanceof Date) item.DataPubblicazione=formatDate(item.DataPubblicazione);
    if(item.DataAcquisizione instanceof Date)  item.DataAcquisizione=formatDate(item.DataAcquisizione);
    if(item.Scadenza instanceof Date) item.Scadenza=formatDate(item.Scadenza);
    items.push(item);
  }
  items.sort((a,b)=>b.Score-a.Score||(a.Letto===b.Letto?0:a.Letto?1:-1));
  return {items, total:items.length};
}

function getItemsByIds(ids) {
  if(!ids||!ids.length) return [];
  const sh=getMainSS().getSheetByName(SH.ITEMS);
  const rows=sh.getDataRange().getValues(), h=rows[0];
  const items=[];
  for(let i=1;i<rows.length;i++) {
    const r=rows[i]; if(!r[0]||!ids.includes(r[0])) continue;
    const item={}; h.forEach((col,idx)=>{item[col]=r[idx];});
    if(item.SommarioEditato) item.SommarioAI=item.SommarioEditato;
    if(item.DataPubblicazione instanceof Date) item.DataPubblicazione=formatDate(item.DataPubblicazione);
    if(item.Scadenza instanceof Date) item.Scadenza=formatDate(item.Scadenza);
    items.push(item);
  }
  return items;
}

function editSommario(body) {
  if(!body.id||!body.sommario) return {error:'Campi mancanti'};
  return setItemField(body.id,'SommarioEditato',body.sommario);
}

// ==================================================================
// SCANNER PODCAST DIRETTO — parse RSS 2.0 senza Claude API
// ==================================================================
function scanPodcastDiretto() {
  var SS;
  try {
    var sheetId = PropertiesService.getScriptProperties().getProperty('SHEET_ID');
    SS = SpreadsheetApp.getActiveSpreadsheet() || (sheetId ? SpreadsheetApp.openById(sheetId) : null);
  } catch(e) {
    var sid2 = PropertiesService.getScriptProperties().getProperty('SHEET_ID');
    SS = sid2 ? SpreadsheetApp.openById(sid2) : null;
  }
  if (!SS) { Logger.log('ERR scanPodcastDiretto: nessun foglio'); return 0; }

  var shPod = SS.getSheetByName('Podcast');
  if (!shPod) {
    shPod = SS.insertSheet('Podcast');
    var h2 = ['ID','DataRilevamento','Titolo','Serie','Autore','Tematica','Durata','DataPubblicazione','Link','SommarioAI','TagAI','Score','Fonte','Ascoltato','DaAscoltare','InclusiNelDigest','StatoRecord'];
    shPod.getRange(1,1,1,h2.length).setValues([h2]).setFontWeight('bold').setBackground('#5B2D8E').setFontColor('#fff');
    shPod.setFrozenRows(1);
  }

  // v4.18.41 — Dedup via URL canonicalizzato
  var existing = new Set();
  if (shPod.getLastRow() > 1) {
    shPod.getRange(2, 9, shPod.getLastRow()-1, 1).getValues().forEach(function(r){
      if (r[0]) {
        var k = (typeof _canonicalUrl_ === 'function') ? _canonicalUrl_(r[0]) : String(r[0]).trim();
        if (k) existing.add(k);
      }
    });
  }

  var oggi = new Date();
  var settimanaAnno = getWeekNumberBandi(oggi);
  var totalNuovi = 0;

  // v4.46.3 — rimosso filtro bisettimanale (priorita 2 skip settimane dispari):
  // con 105 fonti il round-robin copre gia a rotazione, il filtro dimezzava la copertura.
  var tutteLeFonti = getFeedSources('podcast');

  // v4.28.11 — ROTAZIONE A BUDGET. Le fonti podcast sono passate da 12 a 97
  // (migrazione del 02/08): una scansione sequenziale con attesa fra una fonte
  // e l'altra non sta nei 6 minuti di GAS e morirebbe PRIMA di arrivare ai
  // video. Ogni run copre una fetta partendo da dove si era fermato il run
  // precedente; il checkpoint garantisce che nel giro di pochi run tutte le
  // fonti siano coperte, senza che nessuna resti sistematicamente scoperta.
  var _t0Pod = Date.now();
  var _budgetPod = (typeof scanPodcastDiretto.budgetMs === 'number') ? scanPodcastDiretto.budgetMs : 180000;
  var _propsPod = PropertiesService.getScriptProperties();
  var _idxPod = Number(_propsPod.getProperty('OC_POD_RR_IDX') || 0);
  if (_idxPod >= tutteLeFonti.length) _idxPod = 0;
  var _ordinate = tutteLeFonti.slice(_idxPod).concat(tutteLeFonti.slice(0, _idxPod));
  var _esaminate = 0;
  tutteLeFonti = _ordinate;

  Logger.log('scanPodcastDiretto: ' + tutteLeFonti.length + ' fonti, riparto da indice ' + _idxPod);

  // v4.25 — Rimosso raiplaysound.it dalla blocklist (feed RSS funzionanti, molti contenuti culturali)
  var SKIP_DOMAINS = ['feeds.spreaker.com/user'];

  tutteLeFonti.forEach(function(fonte) {
    // budget: quando scade si esce e il prossimo run riparte da qui
    if (Date.now() - _t0Pod > _budgetPod) return;
    _esaminate++;
    var skipThis = SKIP_DOMAINS.some(function(d) { return fonte.url.indexOf(d) !== -1; });
    if (skipThis) { Logger.log(' SKIP (dominio bloccato): ' + fonte.nome + ' — ' + fonte.url); return; }
    try {
      Logger.log(' PodcastDiretto: ' + fonte.nome);
      var resp = UrlFetchApp.fetch(fonte.url, {
        muteHttpExceptions: true, followRedirects: true, deadline: 10,
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; OsservatorioRadar/4.0)' }
      });
      if (resp.getResponseCode() !== 200) {
        Logger.log('  ! HTTP ' + resp.getResponseCode());
        // v4.28.11 — l'esito si REGISTRA sempre: senza questo una fonte in
        // errore resta indistinguibile da una che non è mai stata guardata
        _podStat_(fonte, 'HTTP_' + resp.getResponseCode(), 0, 'HTTP ' + resp.getResponseCode());
        return;
      }
      var xml = resp.getContentText().slice(0, 100000);
      var items = _parseRSSItems_(xml);
      if (!items.length) { Logger.log('  -> 0 episodi'); _podStat_(fonte, 'NON_RSS', 0, 'nessun item nel feed'); return; }
      var nuovi = 0;
      items.slice(0, 20).forEach(function(ep) {
        if (!ep.titolo) return;
        var link = ep.link || '';
        var epKey = link ? ((typeof _canonicalUrl_ === 'function') ? _canonicalUrl_(link) : link) : '';
        if (epKey && existing.has(epKey)) return;
        // v4.46.3 — Gate AI: scoring e filtro pertinenza (come le news)
        var ai = { sommario: ep.sommario || '', tag: [], score: 3, tipologia: 'ricerca', regione: '' };
        try {
          if (typeof processWithAI === 'function' && typeof CLAUDE_API_KEY !== 'undefined' && CLAUDE_API_KEY) {
            ai = processWithAI(ep.titolo, ep.sommario || ep.titolo, fonte.ambito || 1);
          }
        } catch(_aiErr) { Logger.log('  AI skip: ' + _aiErr.message); }
        if (ai.score < 2) { Logger.log('  SCARTATO (score ' + ai.score + '): ' + ep.titolo); return; }
        var id = 'POD' + Date.now() + '_' + Math.random().toString(36).substr(2,4);
        shPod.appendRow([
          id, new Date(), ep.titolo, fonte.nome, ep.autore||fonte.nome,
          fonte.tematica||'Musei & Patrimonio', ep.durata||'',
          ep.data ? new Date(ep.data) : '', link,
          (typeof _sanitizeForCell_ === 'function' ? _sanitizeForCell_(ai.sommario) : ai.sommario) || '',
          (ai.tag||[]).join(', '), ai.score, fonte.nome,
          false, false, false, 'attivo'
        ]);
        if (epKey) existing.add(epKey);
        nuovi++;
        Utilities.sleep(50);
      });
      Logger.log('  -> ' + nuovi + ' nuovi da ' + fonte.nome);
      _podStat_(fonte, nuovi > 0 ? 'OK' : 'EMPTY', nuovi, '');
      totalNuovi += nuovi;
    } catch(e) {
      Logger.log('  ERR ' + fonte.nome + ': ' + e.message);
      _podStat_(fonte, 'ERROR', 0, e.message);
    }
    Utilities.sleep(300);
  });

  // checkpoint per il run successivo
  _propsPod.setProperty('OC_POD_RR_IDX', String((_idxPod + _esaminate) % Math.max(1, _ordinate.length)));
  Logger.log('=== scanPodcastDiretto: ' + totalNuovi + ' nuovi episodi da ' + _esaminate + '/' +
             _ordinate.length + ' fonti esaminate (checkpoint salvato) ===');
  return totalNuovi;
}

/** v4.28.11 — registra l'esito di scansione di una fonte podcast/video. */
function _podStat_(fonte, esito, nRecord, errore) {
  try {
    if (typeof updateFeedSourceStats === 'function') {
      updateFeedSourceStats(fonte.tipo === 'video' ? 'video' : 'podcast', fonte, esito, nRecord, errore);
    }
  } catch (e) { Logger.log('  [stat] ' + e.message); }
}

// ==================================================================
// SCANNER VIDEO YOUTUBE
// ==================================================================
function scanVideoYoutube() {
  var SS;
  try {
    var sheetId = PropertiesService.getScriptProperties().getProperty('SHEET_ID');
    SS = SpreadsheetApp.getActiveSpreadsheet() || (sheetId ? SpreadsheetApp.openById(sheetId) : null);
  } catch(e) {
    var sid = PropertiesService.getScriptProperties().getProperty('SHEET_ID');
    SS = sid ? SpreadsheetApp.openById(sid) : null;
  }
  if (!SS) { Logger.log('ERR scanVideoYoutube: nessun foglio'); return 0; }

  var shPod = SS.getSheetByName('Podcast');
  if (!shPod) {
    shPod = SS.insertSheet('Podcast');
    var h = ['ID','DataRilevamento','Titolo','Serie','Autore','Tematica','Durata','DataPubblicazione','Link','SommarioAI','TagAI','Score','Fonte','Ascoltato','DaAscoltare','InclusiNelDigest','StatoRecord'];
    shPod.getRange(1,1,1,h.length).setValues([h]).setFontWeight('bold').setBackground('#5B2D8E').setFontColor('#fff');
    shPod.setFrozenRows(1);
  }

  // v4.18.41 — Dedup via URL canonicalizzato
  var existing = new Set();
  if (shPod.getLastRow() > 1) {
    shPod.getRange(2, 9, shPod.getLastRow()-1, 1).getValues().forEach(function(r){
      if (r[0]) {
        var k = (typeof _canonicalUrl_ === 'function') ? _canonicalUrl_(r[0]) : String(r[0]).trim();
        if (k) existing.add(k);
      }
    });
  }

  var fontiVideo = getFeedSources('video');
  if (!fontiVideo.length) {
    Logger.log('scanVideoYoutube: nessuna fonte video');
    return 0;
  }
  // v4.28.11 — stessa rotazione a budget dei podcast (da 0 a 27 canali)
  var _t0Vid = Date.now();
  var _budgetVid = (typeof scanVideoYoutube.budgetMs === 'number') ? scanVideoYoutube.budgetMs : 120000;
  var _propsVid = PropertiesService.getScriptProperties();
  var _idxVid = Number(_propsVid.getProperty('OC_VID_RR_IDX') || 0);
  if (_idxVid >= fontiVideo.length) _idxVid = 0;
  fontiVideo = fontiVideo.slice(_idxVid).concat(fontiVideo.slice(0, _idxVid));
  var _esamVid = 0;

  Logger.log('scanVideoYoutube: ' + fontiVideo.length + ' canali, riparto da indice ' + _idxVid);

  var totalNuovi = 0;
  fontiVideo.forEach(function(fonte) {
    if (Date.now() - _t0Vid > _budgetVid) return;
    _esamVid++;
    try {
      Logger.log(' Video: ' + fonte.nome);
      var resp = UrlFetchApp.fetch(fonte.url, {
        muteHttpExceptions: true, followRedirects: true, deadline: 10,
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; OsservatorioRadar/4.0)' }
      });
      // v4.64.6 — YouTube risponde 503/429 ai server di Google a intermittenza: un secondo
      // tentativo dopo 1,5 s con User-Agent da browser evita di segnare errori su feed vivi.
      if (resp.getResponseCode() === 503 || resp.getResponseCode() === 429) {
        Utilities.sleep(1500);
        resp = UrlFetchApp.fetch(fonte.url, {
          muteHttpExceptions: true, followRedirects: true, deadline: 10,
          headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36' }
        });
      }
      if (resp.getResponseCode() !== 200) {
        Logger.log('  ! HTTP ' + resp.getResponseCode() + ' per ' + fonte.url);
        _podStat_({ nome: fonte.nome, urlFeed: fonte.url || fonte.urlFeed, tipo: 'video', ID: fonte.id },
                  'HTTP_' + resp.getResponseCode(), 0, 'HTTP ' + resp.getResponseCode());
        return;
      }
      var xml = resp.getContentText().slice(0, 80000);
      var entries = _parseYoutubeAtom_(xml);
      if (!entries.length) {
        Logger.log('  -> 0 video estratti');
        _podStat_({ nome: fonte.nome, urlFeed: fonte.url || fonte.urlFeed, tipo: 'video', ID: fonte.id },
                  'NON_ATOM', 0, 'feed non parsabile come Atom YouTube');
        return;
      }
      var nuovi = 0;
      entries.forEach(function(v) {
        if (!v.titolo || !v.link) return;
        var vKey = (typeof _canonicalUrl_ === 'function') ? _canonicalUrl_(v.link) : v.link;
        if (existing.has(vKey)) return;
        // v4.46.3 — Gate AI: scoring e filtro pertinenza (come le news)
        var ai = { sommario: '', tag: [], score: 3, tipologia: 'ricerca', regione: '' };
        try {
          if (typeof processWithAI === 'function' && typeof CLAUDE_API_KEY !== 'undefined' && CLAUDE_API_KEY) {
            ai = processWithAI(v.titolo, v.descrizione || v.titolo, fonte.ambito || 1);
          }
        } catch(_aiErr) { Logger.log('  AI skip: ' + _aiErr.message); }
        if (ai.score < 2) { Logger.log('  SCARTATO (score ' + ai.score + '): ' + v.titolo); return; }
        var id = 'VID' + Date.now() + '_' + Math.random().toString(36).substr(2,4);
        shPod.appendRow([
          id, new Date(), v.titolo, fonte.nome, v.autore||fonte.nome,
          fonte.tematica, '',
          v.data ? new Date(v.data) : '',
          v.link,
          (typeof _sanitizeForCell_ === 'function' ? _sanitizeForCell_(ai.sommario) : ai.sommario) || '',
          (ai.tag||[]).join(', '), ai.score,
          fonte.nome, false, false, false, 'attivo'
        ]);
        existing.add(vKey);
        nuovi++;
        Utilities.sleep(50);
      });
      Logger.log('  -> ' + nuovi + ' nuovi video da ' + fonte.nome);
      _podStat_({ nome: fonte.nome, urlFeed: fonte.url || fonte.urlFeed, tipo: 'video', ID: fonte.id },
                nuovi > 0 ? 'OK' : 'EMPTY', nuovi, '');
      totalNuovi += nuovi;
    } catch(e) {
      Logger.log('  ERR ' + fonte.nome + ': ' + e.message);
      _podStat_({ nome: fonte.nome, urlFeed: fonte.url || fonte.urlFeed, tipo: 'video', ID: fonte.id },
                'ERROR', 0, e.message);
    }
    Utilities.sleep(500);
  });

  _propsVid.setProperty('OC_VID_RR_IDX', String((_idxVid + _esamVid) % Math.max(1, fontiVideo.length)));
  Logger.log('=== scanVideoYoutube: ' + totalNuovi + ' nuovi video da ' + _esamVid + '/' +
             fontiVideo.length + ' canali (checkpoint salvato) ===');
  return totalNuovi;
}

// ==================================================================
// XML/RSS Parsers
// ==================================================================

// Parser Atom YouTube — estrae titolo, link, data, autore da ogni <entry>
function _parseYoutubeAtom_(xml) {
  var entries = [];
  var entryRe = /<entry[\s>]([\s\S]*?)<\/entry>/gi;
  var match;
  while ((match = entryRe.exec(xml)) !== null) {
    var block = match[1];
    var titolo = _xmlText_(block, 'title') || _xmlText_(block, 'media:title') || '';
    var link = '';
    var lm = block.match(/rel=["']alternate["'][^>]*href=["']([^"']+)["']/) ||
             block.match(/href=["']([^"']+)["'][^>]*rel=["']alternate["']/);
    if (lm) link = lm[1];
    if (!link) {
      var vidId = block.match(/yt:videoId>(.*?)<\/yt:videoId>/i);
      if (vidId) link = 'https://www.youtube.com/watch?v=' + vidId[1].trim();
    }
    var data = _xmlText_(block, 'published') || _xmlText_(block, 'updated') || '';
    var autore = _xmlText_(block, 'name') || '';
    if (titolo && link) entries.push({ titolo: titolo, link: link, data: data, autore: autore });
  }
  return entries;
}

function _xmlText_(block, tag) {
  var m = block.match(new RegExp('<' + tag + '[^>]*>([\\s\\S]*?)<\\/' + tag + '>', 'i'));
  // v4.64.7 — prima si apre il CDATA, poi si tolgono i tag: altrimenti <![CDATA[titolo]]> sparisce intero
  return m ? m[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]+>/g,'').replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').trim() : '';
}

// Parser RSS 2.0 standard — estrae titolo, link, data, autore, durata, sommario da ogni <item>
function _parseRSSItems_(xml) {
  var items = [];
  var itemRe = /<item[\s>]([\s\S]*?)<\/item>/gi;
  var match;
  while ((match = itemRe.exec(xml)) !== null) {
    var block = match[1];
    var titolo = _xmlText_(block, 'title') || '';
    var link = _xmlText_(block, 'link') || '';
    if (!link) {
      var em = block.match(/enclosure[^>]+url=["']([^"']+)["']/i);
      if (em) link = em[1];
    }
    link = link.replace(/<!\[CDATA\[|\]\]>/g,'').trim();
    var dataTxt = _xmlText_(block, 'pubDate') || _xmlText_(block, 'published') || '';
    var durata = _xmlText_(block, 'itunes:duration') || '';
    var autore = _xmlText_(block, 'itunes:author') || _xmlText_(block, 'author') || '';
    var sommario = (_xmlText_(block, 'itunes:summary') || _xmlText_(block, 'description') || '').slice(0, 300);
    var dataObj = null;
    if (dataTxt) {
      try { dataObj = new Date(dataTxt); if (isNaN(dataObj.getTime())) dataObj = null; } catch(e2) {}
    }
    if (titolo) items.push({ titolo: titolo, link: link, data: dataObj, autore: autore, durata: durata, sommario: sommario });
  }
  return items;
}
