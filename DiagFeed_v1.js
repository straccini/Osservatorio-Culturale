// ============================================================================
//  DiagFeed_v1.js — diagnosi di un feed dall'editor (v4.64.6, 14/12/2026)
// ----------------------------------------------------------------------------
//  Dall'editor: diagFeed('https://…/feed.xml')  →  nel log: codice HTTP, tipo,
//  lunghezza, prime righe, numero di <item>/<entry> grezzi e quanti ne estraggono
//  i parser dell'app (_parseRSSItems_, _parseYoutubeAtom_). Serve quando una
//  fonte risponde da fuori ma lo scanner la segna NON_RSS / NON_ATOM (es. Rai
//  Radio3 Wikiradio, riga 161 del RegistroFonti). Sola lettura: non scrive nulla.
// ============================================================================
function diagFeed(url) {
  if (!_ocSoloInterno_()) return _ocVietato_('diagFeed'); // audit P0-3: solo editor, mai dal browser
  url = String(url || '').trim();
  if (!/^https?:\/\//i.test(url)) { Logger.log('diagFeed: indirizzo non valido'); return null; }
  var out = { url: url };
  try {
    var resp = UrlFetchApp.fetch(url, { muteHttpExceptions: true, followRedirects: true, deadline: 20,
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; OsservatorioRadar/4.0)' } });
    out.codice = resp.getResponseCode();
    var h = resp.getHeaders() || {};
    out.contentType = h['Content-Type'] || h['content-type'] || '';
    var txt = resp.getContentText() || '';
    out.lunghezza = txt.length;
    out.inizio = txt.slice(0, 300).replace(/\s+/g, ' ');
    out.itemGrezzi = (txt.match(/<item[\s>]/gi) || []).length;
    out.entryGrezzi = (txt.match(/<entry[\s>]/gi) || []).length;
    out.primoItemA = txt.search(/<item[\s>]/i);
    try { out.parserRss = (typeof _parseRSSItems_ === 'function') ? _parseRSSItems_(txt.slice(0, 100000)).length : 'n/d'; } catch (e1) { out.parserRss = 'errore: ' + e1.message; }
    try { out.parserAtom = (typeof _parseYoutubeAtom_ === 'function') ? _parseYoutubeAtom_(txt.slice(0, 80000)).length : 'n/d'; } catch (e2) { out.parserAtom = 'errore: ' + e2.message; }
  } catch (e) { out.errore = e.message; }
  Logger.log(JSON.stringify(out, null, 2));
  return out;
}
/** Scorciatoia per il caso aperto del 14/12/2026. */
function diagFeedWikiradio() { return diagFeed('https://giuliomagnifico.github.io/raiplaysound-feed/rss/programmi/wikiradiolevocidellastoria.xml'); }
