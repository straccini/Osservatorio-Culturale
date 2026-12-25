// ============================================================================
// Giornale_v1.js — Il Giornale della settimana (v4.50.0, 06/11/2026)
//
// Progetto: docs/superpowers/specs/2026-11-06-giornale-settimanale-design.md
//  · rivista dalle news degli ULTIMI 7 GIORNI: riassunte, con foto, divise per
//    SEZIONE TEMATICA (Ambito 1-5) e, dentro, per PROVENIENZA Italia/Europa/Mondo;
//  · due usi: versione sfogliabile (GiornaleV5.html) + PDF scaricabile (Doc→PDF);
//  · foto recuperate al volo (og:image) con segnaposto grafico quando mancano;
//  · interruttore OC_GIORNALE_ATTIVA (off | titolare | on), parte spento.
// Riuso: getNewsListV42 (UltimiBandi), _dcItaliano_ (DigestComposer), AMBITO_LABEL/
//   AMBITO_COLOR (Codice), _extractOgImage_ (AgentSocial), pattern PDF (Matrix_v1).
// Prefisso nomi: gio / _gio. Prove: tools/qa/test_giornale.js
// ============================================================================

var GIO_SHEET_PDF = 'Giornale';          // cartella Drive per i PDF (via _gioCartellaPdf_)
var GIO_GIORNI = 7;                       // finestra: ultimi N giorni
var GIO_MAX_SEZIONE = 10;                 // pezzi mostrati per tematica (il resto in coda)
var GIO_MAX_FOTO_FETCH = 24;             // tetto di recuperi og:image per generazione
var GIO_AMBITI = [1, 2, 3, 4, 5];
var GIO_GEO_ORDINE = ['IT', 'EU', 'MONDO'];
var GIO_GEO_NOME = { IT: 'Italia', EU: 'Europa', MONDO: 'Mondo' };

// ccTLD europei → EU (il .it è trattato come IT)
var GIO_TLD = { it: 'IT',
  es: 'EU', fr: 'EU', de: 'EU', pt: 'EU', nl: 'EU', be: 'EU', at: 'EU', ch: 'EU', ie: 'EU',
  se: 'EU', dk: 'EU', fi: 'EU', no: 'EU', pl: 'EU', gr: 'EU', cz: 'EU', hu: 'EU', ro: 'EU',
  uk: 'EU', eu: 'EU', lu: 'EU', si: 'EU', sk: 'EU', hr: 'EU', bg: 'EU', lt: 'EU', lv: 'EU',
  ee: 'EU', is: 'EU', mt: 'EU', cy: 'EU' };
// marcatori forti di inglese nel titolo → tende a Mondo (se non c'è segnale europeo)
var GIO_PAROLE_EN = ['the', 'and', 'of', 'for', 'with', 'from', 'how', 'why', 'new', 'your', 'this'];

// Nomi e colori degli assi, gli stessi della v5 (TokensV5.html). AMBITO_LABEL/AMBITO_COLOR di
// Codice.js restano alla palette precedente e senza accenti perché servono anche ai confronti.
// I numeri archiviati contengono i valori vecchi: a video e in stampa si parte sempre dal numero dell'asse.
var GIO_ASSI = {
  1: { l: 'Identità e narrazione museale', c: '#5B3BC4' },
  2: { l: 'Inclusione e accessibilità', c: '#1F7A5E' },
  3: { l: 'Programma, mostre e collezioni', c: '#2653B8' },
  4: { l: 'Comunità e welfare culturale', c: '#8F5212' },
  5: { l: 'Digital, AI e governance', c: '#236D84' }
};
var GIO_COLOPHON = 'OCS news è un estratto del portale Osservatorio Culturale Sinopia, non un prodotto editoriale autonomo. Ogni settimana seleziona e sintetizza le notizie di cultura, ordinate per asse tematico e provenienza. Le notizie non sono riscritte: per ciascuna fa fede la fonte originale. L\'unico testo redazionale è l\'editoriale.';
function _gioAmbLabel_(n) { return GIO_ASSI[n] ? GIO_ASSI[n].l : 'Altre notizie'; }
function _gioAmbColor_(n) { return GIO_ASSI[n] ? GIO_ASSI[n].c : '#66666C'; }
/** Numero dell'ambito (1-5) da una voce news; 0 se ignoto. */
function _gioAmbNum_(v) {
  var a = parseInt(String(v && v.ambito || '').replace(/[^0-9]/g, ''), 10);
  return (a >= 1 && a <= 5) ? a : 0;
}

// ------------------------------------------------------------- geografia ----

/** TLD (sigla paese) dal dominio di un url. '' se non ricavabile. */
function _gioTld_(url) {
  var m = String(url || '').match(/^https?:\/\/([^\/]+)/i);
  if (!m) return '';
  var host = m[1].toLowerCase().replace(/:\d+$/, '');
  var p = host.split('.'); if (p.length < 2) return '';
  return p[p.length - 1];
}

/** Titolo "inglese" in modo marcato? (almeno 2 marcatori EN). */
function _gioInglese_(titoloNorm) {
  var t = ' ' + String(titoloNorm || '').replace(/[^a-z' ]+/g, ' ') + ' ', n = 0;
  GIO_PAROLE_EN.forEach(function (w) { if (t.indexOf(' ' + w + ' ') >= 0) n++; });
  return n >= 2;
}

/**
 * Provenienza di una notizia → 'IT' | 'EU' | 'MONDO'.
 *  1) regione italiana valorizzata → IT;
 *  2) titolo in italiano (_dcItaliano_) → IT;
 *  3) TLD del dominio: .it → IT, ccTLD europeo → EU;
 *  4) lingua: titolo marcatamente inglese → MONDO; altrimenti (altra lingua europea) → EU;
 *  5) default → MONDO.
 */
function _gioGeoNews_(fonte, url, titolo, regione) {
  if (String(regione || '').trim()) return 'IT';
  var tn = String(titolo || '').toLowerCase();
  if (typeof _dcItaliano_ === 'function') { try { if (_dcItaliano_(tn, '')) return 'IT'; } catch (e) {} }
  var tld = _gioTld_(url);
  if (tld && GIO_TLD[tld]) return GIO_TLD[tld];
  if (_gioInglese_(tn)) return 'MONDO';
  // non italiano, non inglese marcato, TLD generico (.com/.org): probabile lingua europea
  return (tld === 'com' || tld === 'org' || tld === 'net' || tld === '') ? 'MONDO' : 'EU';
}

// --------------------------------------------------------------- bacino -----

/** News degli ultimi GIO_GIORNI (riusa getNewsListV42, filtra isRecente). */
function _gioRecenti_() {
  if (typeof getNewsListV42 !== 'function') return [];
  var tutte = getNewsListV42(600) || [];
  return tutte.filter(function (x) { return x && x.isRecente; });
}

/**
 * Compone il numero della settimana (SENZA recupero foto al volo: img = quella
 * salvata se c'è, altrimenti '' → il chiamante arricchisce; senza foto la pagina resta di solo testo).
 * Ritorna { data, totale, evidenza, sezioni:[{ambito,label,color,totale,geo:{IT:[],EU:[],MONDO:[]},extra}] }.
 */
function _gioComponi_(voci) {
  voci = voci || _gioRecenti_();
  var sez = {}; GIO_AMBITI.forEach(function (a) { sez[a] = { ambito: a, label: _gioAmbLabel_(a), color: _gioAmbColor_(a), totale: 0, geo: { IT: [], EU: [], MONDO: [] }, extra: 0 }; });
  var altri = { ambito: 0, label: _gioAmbLabel_(0), color: _gioAmbColor_(0), totale: 0, geo: { IT: [], EU: [], MONDO: [] }, extra: 0 };
  var evidenza = null, maxScore = -1;
  voci.forEach(function (v) {
    var a = _gioAmbNum_(v), s = sez[a] || altri;
    var geo = _gioGeoNews_(v.fonte, v.link || v.url, v.titolo, v.regione);
    var voce = {
      id: String(v.id || ''), titolo: String(v.titolo || ''), sommario: String(v.sommario || ''),
      fonte: String(v.fonte || ''), url: String(v.link || v.url || ''), data: String(v.data || ''),
      estratto: String(v.estratto || v.sommarioAI || v.SommarioAI || v.Estratto || ''),
      ambito: a, score: Number(v.score) || 0, geo: geo, img: String(v.img || '')
    };
    s.geo[geo].push(voce); s.totale++;
    if (voce.score > maxScore && voce.titolo) { maxScore = voce.score; evidenza = voce; }
  });
  // ordina dentro ogni fascia per score desc, applica il tetto per sezione
  var sezioni = GIO_AMBITI.map(function (a) { return sez[a]; }).concat([altri]).filter(function (s) { return s.totale > 0; });
  sezioni.forEach(function (s) {
    var tot = 0;
    GIO_GEO_ORDINE.forEach(function (g) {
      s.geo[g].sort(function (x, y) { return y.score - x.score; });
    });
    // tetto per sezione, mantenendo la ripartizione geo
    var restanti = GIO_MAX_SEZIONE;
    GIO_GEO_ORDINE.forEach(function (g) {
      if (restanti <= 0) { s.extra += s.geo[g].length; s.geo[g] = []; return; }
      if (s.geo[g].length > restanti) { s.extra += s.geo[g].length - restanti; s.geo[g] = s.geo[g].slice(0, restanti); }
      restanti -= s.geo[g].length; tot += s.geo[g].length;
    });
    s.mostrate = tot;
  });
  return { data: new Date().toISOString(), totale: voci.length, evidenza: evidenza, sezioni: sezioni };
}

/** Tutte le voci (piatte) di un numero composto, per arricchire le foto. */
function _gioVociPiatte_(numero) {
  var out = [];
  (numero.sezioni || []).forEach(function (s) { GIO_GEO_ORDINE.forEach(function (g) { (s.geo[g] || []).forEach(function (v) { out.push(v); }); }); });
  if (numero.evidenza) out.unshift(numero.evidenza);
  return out;
}

/** Recupera le foto og:image (fino a GIO_MAX_FOTO_FETCH) per le voci senza img. Chi non ha foto resta senza: niente riquadri finti. */
function _gioArricchisciFoto_(numero) {
  var voci = _gioVociPiatte_(numero), cache = null, fatte = 0;
  try { cache = CacheService.getScriptCache(); } catch (e) {}
  voci.forEach(function (v) {
    if (v.img) return;
    var ck = 'gio_img_v1:' + (v.url || v.id);
    var hit = null; try { hit = cache && cache.get(ck); } catch (e) {}
    if (hit != null) { v.img = hit; }
    else if (fatte < GIO_MAX_FOTO_FETCH && v.url && typeof _extractOgImage_ === 'function') {
      var r = {}; try { r = _extractOgImage_(v.url) || {}; } catch (e) { r = {}; }
      v.img = String(r.imageUrl || ''); fatte++;
      try { if (cache) cache.put(ck, v.img, 86400); } catch (e) {}
    }
  });
  return numero;
}

// ------------------------------------------------------------- accesso -----

/** Attivo per questa email? (property OC_GIORNALE_ATTIVA). */
/**
 * Editoriale del numero: quello approvato del ciclo di `rif` (default: adesso); se manca,
 * l'ultimo approvato fino a quel momento, con la sua data (`delCiclo: false`). La rivista lo
 * mostra sempre; le email restano sulla regola della settimana (getEditorialeSettimana_).
 * `testo` è completo: finisce nello snapshot del numero.
 */
function _gioEditoriale_(rif, imgEvidenza) {
  try {
    if (typeof getEditorialeSettimana_ !== 'function') return null;
    var e = getEditorialeSettimana_(rif || null), delCiclo = !!(e && e.titolo);
    if (!delCiclo) {
      if (!rif) e = (typeof getEditorialeCorrente === 'function') ? getEditorialeCorrente() : null;
      else e = _ed_ultimoApprovato_(function (H, riga) {
        var i = H.indexOf('data_approvazione'), j = H.indexOf('data_generazione');
        var q = (i >= 0 && riga[i]) || (j >= 0 && riga[j]) || '';
        return !!q && _ed_ciclo_(q) <= _ed_ciclo_(rif);
      });
    }
    if (!e || !e.titolo) return null;
    var par = _gioParagrafi_(e.testo), t = par.join(' '), data = '';
    var quando = e.data ? new Date(e.data) : null;
    if (quando && !isNaN(quando.getTime())) data = Utilities.formatDate(quando, 'Europe/Rome', 'yyyy-MM-dd');
    var foto = String(e.foto || '') || (typeof _ed_risolviFoto_ === 'function' ? _ed_risolviFoto_('', imgEvidenza) : String(imgEvidenza || ''));
    return { titolo: String(e.titolo), firma: String(e.firma || ''), settimana: String(e.settimana || ''),
             foto: foto, data: data, delCiclo: delCiclo, testo: par.join('\n\n'),
             incipit: t.length > 240 ? t.slice(0, 239).replace(/\s+\S*$/, '') + '\u2026' : t };
  } catch (e2) { Logger.log('_gioEditoriale_: ' + e2.message); return null; }
}

/** Testo dell'editoriale in paragrafi, senza segni di markdown né «Tempo di lettura». Gemella in GiornaleV5.html. */
function _gioParagrafi_(testo) {
  return String(testo || '').split(/\n+/).map(function (p) {
    return _gioIncipit_(p.replace(/^\s*#+\s*/, '').replace(/\*\*/g, '').replace(/\s+/g, ' ').trim()).trim();
  }).filter(Boolean);
}

/** «L'editoriale [del 4 dicembre 2026] [di Nome]»: la data compare se non è della settimana. */
function _gioOcchielloEd_(ed) {
  return 'L\u2019editoriale' + (ed.delCiclo === false && ed.data ? ' del ' + _gioDataEstesa_(ed.data) : '')
    + (ed.firma ? (' di ' + ed.firma).replace(/^ di (la )?redazione/i, ' della redazione') : '');
}

/**
 * Divide i paragrafi in facciate di stampa senza perdere testo: taglia a fine frase (o a parola).
 * cap1/cap = righe disponibili sulla prima facciata e sulle successive; perRiga = caratteri per riga.
 */
function _gioSpezzaEditoriale_(paragrafi, cap1, cap, perRiga) {
  var pag = [[]], usate = 0, coda = paragrafi.slice();
  while (coda.length) {
    var p = coda.shift(), qui = pag[pag.length - 1], max = pag.length === 1 ? cap1 : cap;
    var righe = Math.ceil(p.length / perRiga);
    if (usate + righe <= max) { qui.push(p); usate += righe + 0.6; continue; }
    var spazio = Math.floor(max - usate) * perRiga;
    if (spazio >= perRiga * 3 || !qui.length) {
      var testa = p.slice(0, spazio), m = testa.match(/^[\s\S]*[.!?\u2026\u00bb](?=\s)/);
      var k = m && m[0].length > spazio * 0.5 ? m[0].length : testa.lastIndexOf(' ');
      if (k <= 0) k = spazio;
      qui.push(p.slice(0, k).trim());
      coda.unshift(p.slice(k).trim());
    } else coda.unshift(p);
    pag.push([]); usate = 0;
  }
  return pag.filter(function (x) { return x.length; });
}

/**
 * Libri per l'ultima facciata (v4.64.4): mai i titoli il cui link porta solo alla home page
 * dell'editore (nessuno può controllarli), e a rotazione, prima quelli mai usciti nella rivista.
 * Fino alla v4.64.3 contava solo lo Score: ogni numero riportava gli stessi quattro titoli.
 */
function _gioLibri_(n, escludi) {
  n = n || 4;
  try {
    if (typeof getLibriList !== 'function') return [];
    var usciti = _gioGiaUsciti_(escludi), visti = {};
    var l = ((getLibriList({}) || {}).libri || []).filter(function (x) {
      var k = _gioChiave_(x.Titolo);
      if (!k || visti[k] || _gioSoloHome_(x.Link)) return false;
      if (typeof _gateVisibile_ === 'function' && !_gateVisibile_(x.Revisione, x.Salvato)) return false;
      return (visti[k] = true);
    });
    l.sort(function (a, b) {
      return _gioCfr_(usciti[_gioChiave_(a.Titolo)] || '', usciti[_gioChiave_(b.Titolo)] || '')
        || (b.Link ? 1 : 0) - (a.Link ? 1 : 0)
        || (Number(b.Pertinenza) || 0) - (Number(a.Pertinenza) || 0)
        || (Number(b.Score) || 0) - (Number(a.Score) || 0);
    });
    return l.slice(0, n).map(function (x) {
      return { titolo: String(x.Titolo || ''), autore: String(x.Autore || ''),
               editore: String(x.Editore || ''), anno: String(x.Anno || ''),
               url: String(x.Link || ''), img: String(x.Copertina_URL || '') };
    });
  } catch (e) { Logger.log('_gioLibri_: ' + e.message); return []; }
}

function _gioCfr_(a, b) { return a < b ? -1 : (a > b ? 1 : 0); }
function _gioChiave_(t) { return String(t || '').toLowerCase().replace(/\s+/g, ' ').trim(); }
/** Il link è solo la home page di un sito («https://www.carocci.it»)? Un link vuoto non lo è. */
function _gioSoloHome_(u) { return /^https?:\/\/[^\/?#]+\/?$/i.test(String(u || '').trim()); }
/** Nasconde dai numeri già usciti i libri non controllabili. Lo snapshot salvato non cambia. */
function _gioSenzaDubbi_(numero) {
  if (numero && numero.libri) numero.libri = numero.libri.filter(function (b) { return !_gioSoloHome_(b && b.url); });
  return numero;
}
/** Titoli di libri e podcast già usciti: { titolo: data dell'ultimo numero }. `escludi` = il numero che si sta componendo. */
function _gioGiaUsciti_(escludi) {
  var out = {};
  try {
    (typeof _gioArchUsciti_ === 'function' ? _gioArchUsciti_() : []).forEach(function (u) {
      if (u.d === escludi) return;
      u.t.forEach(function (k) { if (!out[k] || u.d > out[k]) out[k] = u.d; });
    });
  } catch (e) { Logger.log('_gioGiaUsciti_: ' + e.message); }
  return out;
}

/** Durata di un podcast leggibile: i feed danno secondi («3677») oppure «1:01:17». → «1 h 1 min». */
function _gioDurata_(v) {
  var s = String(v == null ? '' : v).trim(), p = s.split(':').map(Number), sec = 0;
  if (!s || /\b1899\b/.test(s)) return '';   // 1899: il foglio ha letto la durata come data
  if (p.some(isNaN)) return s;
  p.forEach(function (n) { sec = sec * 60 + n; });
  var m = Math.round(sec / 60), o = Math.floor(m / 60);
  if (m < 1) return '';
  return o ? (o + ' h' + (m % 60 ? ' ' + (m % 60) + ' min' : '')) : (m + ' min');
}

/** Data in millisecondi da Date, «10 dic 2026», «10/12/2026 …» o ISO; 0 se illeggibile. */
function _gioQuando_(v) {
  if (v && typeof v.getTime === 'function') return v.getTime() || 0;
  var s = String(v || '').trim().toLowerCase(), M = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];
  var m = s.match(/^(\d{1,2}) ([a-z]{3})[a-z]* (\d{4})/);
  if (m && M.indexOf(m[2]) >= 0) return new Date(Number(m[3]), M.indexOf(m[2]), Number(m[1])).getTime();
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (m) return new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1])).getTime();
  return new Date(v).getTime() || 0;
}
/** È davvero un episodio da ascoltare? Nel foglio Podcast ci sono anche video e articoli di testate. */
function _gioAudio_(x) {
  var u = String(x.Link || '');
  if (!/^https?:/i.test(u) || /youtube\.com|youtu\.be/i.test(u) || /^VID/.test(String(x.ID || ''))) return false;
  return !!String(x.Durata || '').trim() || /spotify|spreaker|acast|podtrac|omny|soundcloud|podcast|\.mp3/i.test(u);
}

/**
 * Podcast per l'ultima facciata (v4.64.4): episodi audio pubblicati da poco, non ancora usciti
 * nella rivista, uno per serie. Se non bastano si allarga al passato e poi alle stesse serie.
 */
function _gioPodcast_(n, escludi) {
  n = n || 4;
  try {
    if (typeof getPodcasts !== 'function') return [];
    var usciti = _gioGiaUsciti_(escludi), visti = {}, serie = {}, scelti = [], ora = Date.now();
    var p = ((getPodcasts({}) || {}).podcasts || []).filter(function (x) {
      var k = _gioChiave_(x.Titolo);
      return k && !visti[k] && _gioAudio_(x) && (visti[k] = true);
    }).map(function (x) {
      var q = _gioQuando_(x.DataPubblicazione) || _gioQuando_(x.DataRilevamento), gg = (ora - q) / 86400000;
      return { x: x, q: q, u: usciti[_gioChiave_(x.Titolo)] || '', fascia: gg <= 15 ? 0 : (gg <= 60 ? 1 : 2), s: _gioChiave_(x.Serie || x.Autore) };
    });
    p.sort(function (a, b) {
      return _gioCfr_(a.u, b.u) || a.fascia - b.fascia
        || (a.fascia < 2 ? (Number(b.x.Pertinenza) || 0) - (Number(a.x.Pertinenza) || 0) : 0) || b.q - a.q;
    });
    p.forEach(function (v) { if (scelti.length < n && !serie[v.s]) { serie[v.s] = true; scelti.push(v); } });
    p.forEach(function (v) { if (scelti.length < n && scelti.indexOf(v) < 0) scelti.push(v); });
    return scelti.map(function (v) {
      return { titolo: String(v.x.Titolo || ''), serie: String(v.x.Serie || v.x.Autore || ''),
               durata: String(v.x.Durata || ''), url: String(v.x.Link || '') };
    });
  } catch (e) { Logger.log('_gioPodcast_: ' + e.message); return []; }
}

/** Post del Social Wall per il Giornale (max 6, i piu' pertinenti, una voce per fonte). */
function _gioSocial_(n) {
  n = n || 6;
  try {
    if (typeof getSocialWall !== 'function') return [];
    var w = getSocialWall() || {};
    var src = (w.inEvidenza && w.inEvidenza.length) ? w.inEvidenza : (w.posts || []);
    return src.slice(0, n).map(function (p) {
      return { titolo: String(p.titolo || ''), estratto: String(p.estratto || ''),
               fonte: String(p.fonte || ''), url: String(p.url || ''),
               img: String(p.imgUrl || ''), data: String(p.dataISO || '').slice(0, 10) };
    }).filter(function (p) { return p.titolo && p.url; });
  } catch (e) { return []; }
}

function _gioAttivaPer_(email) {
  var v = '';
  try { v = String(PropertiesService.getScriptProperties().getProperty('OC_GIORNALE_ATTIVA') || '').trim().toLowerCase(); } catch (e) {}
  if (v === 'on') return true;
  if (v === 'titolare') {
    var sa = (typeof OC_SUPER_ADMIN_EMAIL !== 'undefined') ? String(OC_SUPER_ADMIN_EMAIL).toLowerCase() : 's.straccini@gmail.com';
    var email2 = String(email || '').toLowerCase();
    return !!email2 && email2 === sa;
  }
  return false;
}
function _gioUtente_(token) { return (typeof _ocEmailDaSessione_ === 'function') ? _ocEmailDaSessione_(token) : ''; }

/** Config per il browser: il Giornale è attivo per chi chiama? Mai un errore. */
function giornaleConfig(token) {
  var email = _gioUtente_(token), attiva = !!email && _gioAttivaPer_(email);
  // «pubblica»: la rivista è accesa per tutti, quindi la Home può presentarla anche agli ospiti
  // (per sfogliarla serve comunque la registrazione). La copertina è solo il sommario, senza PDF.
  var pubblica = false; try { pubblica = _gioAttivaPer_('') === true; } catch (e) {}
  var copertina = null;
  if (attiva || pubblica) { try { copertina = _gioArchCopertinaUltima_(); } catch (e2) {} }
  return { ok: true, attiva: attiva, pubblica: pubblica, giorni: GIO_GIORNI, copertina: copertina };
}

/** Il numero della settimana (JSON) per la vista sfogliabile. Con foto arricchite. */
function giornaleNumero(token) {
  var email = _gioUtente_(token);
  if (!email) return _ocVietato_('giornaleNumero');
  if (!_gioAttivaPer_(email)) return { ok: true, attiva: false };
  try {
    var numero = _gioArricchisciFoto_(_gioComponi_());
    numero.ok = true; numero.attiva = true;
    numero.titolo = 'Osservatorio Culturale Sinopia';
    numero.sottotitolo = 'notizie della settimana';
    numero.social = _gioSocial_(6);   // v4.51: pagina Social Wall nel numero
    var settimana = (typeof _gioArchLunedi_ === 'function') ? _gioArchLunedi_() : '';   // il numero in corso non esclude sé stesso
    numero.libri = _gioLibri_(4, settimana);
    numero.editoriale = _gioEditoriale_(null, numero.evidenza && numero.evidenza.img);
    numero.podcast = _gioPodcast_(4, settimana);
    return numero;
  } catch (e) { return { ok: false, error: e.message }; }
}

// ------------------------------------------------------------- PDF ----------

/** Cartella Drive per i PDF del Giornale (creata se manca). */
function _gioCartellaPdf_() {
  var it = DriveApp.getFoldersByName(GIO_SHEET_PDF);
  return it.hasNext() ? it.next() : DriveApp.createFolder(GIO_SHEET_PDF);
}

/**
 * Genera il PDF del numero (pattern Documento→PDF, come generateMatrixReportPDF).
 * Ritorna { ok, fileId, fileUrl, downloadUrl }.
 */
function gioGeneraPDF(token) {
  var email = _gioUtente_(token);
  if (!email) return _ocVietato_('gioGeneraPDF');
  if (!_gioAttivaPer_(email)) return { ok: false, error: 'giornale non attivo' };
  try {
    var numero = _gioArricchisciFoto_(_gioComponi_());
    var settimana = (typeof _gioArchLunedi_ === 'function') ? _gioArchLunedi_() : '';   // il numero in corso non esclude sé stesso
    numero.libri = _gioLibri_(4, settimana);
    numero.podcast = _gioPodcast_(4, settimana);
    numero.editoriale = _gioEditoriale_(null, numero.evidenza && numero.evidenza.img);
    var oggi = new Date(), tz = Session.getScriptTimeZone() || 'Europe/Rome';
    var nome = 'OCS news anteprima ' + Utilities.formatDate(oggi, tz, 'yyyy-MM-dd');
    var html = _gioPdfHtml_(numero, oggi, tz);
    var pdf = Utilities.newBlob(html, 'text/html', nome + '.html').getAs('application/pdf').setName(nome + '.pdf');
    var file = _gioCartellaPdf_().createFile(pdf);
    // la web app gira come proprietario: il file nasce privato. Senza condivisione
    // qualsiasi altro utente che apre il link di download riceve "accesso negato".
    try { file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); } catch (e) {}
    return { ok: true, fileId: file.getId(), fileUrl: file.getUrl(), downloadUrl: 'https://drive.google.com/uc?export=download&id=' + file.getId() };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

/** Larghezza e altezza di un'immagine PNG/JPEG/GIF letta dai suoi byte; null se il formato non è fra questi. */
function _gioImgMisure_(b) {
  function u(i) { return b[i] & 255; }
  if (!b || b.length < 24) return null;
  if (u(0) === 0x89 && u(1) === 0x50) return { w: u(16) * 16777216 + u(17) * 65536 + u(18) * 256 + u(19), h: u(20) * 16777216 + u(21) * 65536 + u(22) * 256 + u(23) };
  if (u(0) === 0x47 && u(1) === 0x49) return { w: u(6) + u(7) * 256, h: u(8) + u(9) * 256 };
  if (u(0) !== 0xFF || u(1) !== 0xD8) return null;
  var i = 2;
  while (i + 9 < b.length) {
    if (u(i) !== 0xFF) { i++; continue; }
    var m = u(i + 1);
    if (m >= 0xC0 && m <= 0xCF && m !== 0xC4 && m !== 0xC8 && m !== 0xCC) return { w: u(i + 7) * 256 + u(i + 8), h: u(i + 5) * 256 + u(i + 6) };
    if (m === 0xFF) { i++; continue; }
    i += 2 + u(i + 2) * 256 + u(i + 3);
  }
  return null;
}

/**
 * Scarica una foto per il PDF → { src, w, h } | null. Solo PNG, JPEG e GIF: il convertitore
 * non stampa gli altri formati. Tetto condiviso sul numero di foto.
 */
function _gioImgData_(url, budget) {
  url = String(url || '');
  if (!/^https?:\/\//i.test(url)) return null;
  if (budget && budget.n >= 14) return null;
  try {
    var res = UrlFetchApp.fetch(url, { muteHttpExceptions: true, followRedirects: true });
    if (res.getResponseCode() !== 200) return null;
    var blob = res.getBlob(), ct = blob.getContentType() || '';
    if (ct.indexOf('image/') !== 0) return null;
    var byte = blob.getBytes(), m = _gioImgMisure_(byte);
    if (!m || m.w < 40 || m.h < 40 || byte.length > 5000000) return null;
    if (budget) budget.n++;
    return { src: 'data:' + ct + ';base64,' + Utilities.base64Encode(byte), w: m.w, h: m.h };
  } catch (e) { return null; }
}

/**
 * HTML di stampa del numero, con la stessa impaginazione della vista sfogliabile.
 *
 * ATTENZIONE: il convertitore HTML→PDF di Google NON stampa gli sfondi colorati. Fino alla
 * v4.63 fasce e copertina avevano testo bianco su sfondo: nel PDF diventava grigio chiaro su
 * carta. Qui il colore sta solo nel testo e nei filetti (border), mai in background.
 */
function _gioPdfHtml_(numero, oggi, tz) {
  var GEO = GIO_GEO_NOME, ORD = ['IT', 'MONDO', 'EU'], usate = {}, budget = { n: 0 };
  var SERIF = "Georgia,'Times New Roman',serif", SANS = 'Arial,Helvetica,sans-serif';
  var INK = '#141210', INK2 = '#3A3A3C', INK3 = '#66666C', RULE = '#D2D2D7', ACC = '#B8351A', LARGA = 640;
  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function A(u, inner) { u = String(u || ''); return /^https?:\/\//i.test(u) ? '<a href="' + esc(u) + '" style="color:' + INK + ';text-decoration:none">' + inner + '</a>' : inner; }
  function T(size, col, extra) { return 'font-family:' + SANS + ';font-size:' + size + 'px;line-height:1.5;color:' + col + ';' + (extra || ''); }
  function G(size, extra) { return 'font-family:' + SERIF + ';font-size:' + size + 'px;line-height:1.2;color:' + INK + ';' + (extra || ''); }
  function chiave(v) { return (v && (v.id || v.url || v.titolo)) || ''; }
  function usa(v) { var k = chiave(v); if (k) usate[k] = 1; return v; }
  function vociAsse(s) { var o = []; ORD.forEach(function (g) { (s.geo[g] || []).forEach(function (v) { v._geo = g; o.push(v); }); }); return o; }
  function taglia(s, n) { return _gioTaglia_(s, n); }
  var scaricate = {};
  function foto(url, maxW, maxH) {
    var d = scaricate[url] || (scaricate[url] = _gioImgData_(url, budget)); if (!d) return '';
    var k = Math.min(maxW / d.w, maxH / d.h, 2), w = Math.round(d.w * k), h = Math.round(d.h * k);
    return '<img src="' + d.src + '" width="' + w + '" height="' + h + '" style="width:' + w + 'px;height:' + h + 'px" />';
  }
  function origine(v) { return [GEO[v._geo] || '', v.fonte || ''].filter(Boolean).map(esc).join(', '); }
  function marchio(px) { return '<span style="font-family:' + SANS + ';font-size:' + px + 'px;font-weight:bold;color:' + INK + '">OCS <span style="color:' + ACC + '">news</span></span>'; }
  function testatina(pag) {
    return '<table width="100%" cellspacing="0" cellpadding="0" style="border-bottom:1px solid ' + INK + '"><tr><td style="padding-bottom:8px">' + marchio(15) + '</td><td align="right" style="padding-bottom:8px;' + T(11, INK3) + '">' + esc(dataIt) + ' &nbsp; <span style="' + G(15) + '">' + pag + '</span></td></tr></table>';
  }
  function pagina(prima, dentro) { return '<div style="' + (prima ? '' : 'page-break-before:always;') + 'font-family:' + SANS + '">' + dentro + '</div>'; }
  var dataIt = _gioDataEstesa_(Utilities.formatDate(oggi, tz, 'yyyy-MM-dd'));

  var sez = (numero.sezioni || []).slice();
  var ev = (numero.evidenza && chiave(numero.evidenza)) ? numero.evidenza : null;
  if (!ev) { for (var q = 0; q < sez.length && !ev; q++) { var c0 = vociAsse(sez[q]); if (c0.length) ev = c0[0]; } }
  if (ev) usa(ev);
  var assi = sez.map(function (s) {
    var tutte = vociAsse(s).filter(function (v) { return !usate[chiave(v)]; });
    if (!tutte.length) return null;
    var lead = usa(tutte[0]), rel = [];
    for (var i = 1; i < tutte.length && rel.length < 3; i++) rel.push(usa(tutte[i]));
    return { nome: _gioAmbLabel_(s.ambito), col: _gioAmbColor_(s.ambito), lead: lead, rel: rel };
  }).filter(Boolean);
  var tot = assi.length, H = [];

  // --- editoriale: quante facciate occupa (serve a indice e numerazione) ---
  var ed = numero.editoriale && numero.editoriale.titolo ? numero.editoriale : null;
  var fotoEd = ed ? foto(ed.foto, LARGA, 300) : '';
  var parti = ed ? _gioSpezzaEditoriale_(_gioParagrafi_(ed.testo), fotoEd ? 15 : 28, 30, 78) : [], nEd = parti.length;

  // --- copertina ---
  var fotoCop = fotoEd || foto(ev && ev.img, LARGA, 340);
  var cop = '<table width="100%" cellspacing="0" cellpadding="0" style="border-bottom:1px solid ' + INK + '"><tr><td style="padding-bottom:6px">' + marchio(52) + '</td>'
    + '<td align="right" valign="bottom" style="padding-bottom:14px;' + T(12, INK2) + '">Osservatorio Culturale Sinopia<br>' + esc(dataIt) + '</td></tr></table>'
    + (fotoCop ? '<div style="margin:16px 0 0">' + fotoCop + '</div>' : '');
  if (ed) {
    cop += '<div style="' + T(12, ACC, 'margin:14px 0 4px;font-weight:bold') + '">' + esc(_gioOcchielloEd_(ed)) + '</div>'
      + '<div style="' + G(30) + '">' + esc(ed.titolo) + '</div>'
      + (ed.incipit ? '<div style="' + T(13, INK2, 'margin:8px 0 0') + '">' + esc(taglia(_gioIncipit_(ed.incipit), 190)) + '</div>' : '')
      + (ev ? '<div style="' + T(12, INK3, 'margin:10px 0 0') + '">' + (!fotoEd && fotoCop ? 'Nella foto: ' : 'In evidenza: ') + A(ev.url, esc(ev.titolo)) + (ev.fonte ? ' (' + esc(ev.fonte) + ')' : '') + '</div>' : '');
  } else if (ev) {
    cop += '<div style="' + T(12, ACC, 'margin:14px 0 4px;font-weight:bold') + '">In evidenza</div>'
      + '<div style="' + G(30) + '">' + A(ev.url, esc(ev.titolo)) + '</div>'
      + (ev.fonte ? '<div style="' + T(12, INK3, 'margin:8px 0 0') + '">Fonte: ' + esc(ev.fonte) + '</div>' : '');
  }
  cop += '<div style="' + T(13, INK, 'font-weight:bold;margin:20px 0 6px') + '">In questo numero</div><table width="100%" cellspacing="0" cellpadding="0">'
    + (nEd ? '<tr><td width="210" valign="top" style="border-top:1px solid ' + INK + ';padding:8px 0 9px;' + T(11, ACC, 'font-weight:bold') + '">L&rsquo;editoriale</td>'
        + '<td valign="top" style="border-top:1px solid ' + INK + ';padding:8px 0 9px"><span style="' + G(16) + '">' + esc(taglia(ed.titolo, 110)) + '</span></td>'
        + '<td width="30" align="right" valign="top" style="border-top:1px solid ' + INK + ';padding:8px 0 9px"><span style="' + G(16) + '">2</span></td></tr>' : '')
    + assi.map(function (x, i) {
        var bordo = 'border-top:1px solid ' + (i || nEd ? RULE : INK) + ';padding:8px 0 9px';
        return '<tr><td width="210" valign="top" style="' + bordo + ';' + T(11, x.col, 'font-weight:bold') + '">' + esc(x.nome) + '</td>'
          + '<td valign="top" style="' + bordo + '"><span style="' + G(16) + '">' + A(x.lead.url, esc(taglia(x.lead.titolo, 110))) + '</span></td>'
          + '<td width="30" align="right" valign="top" style="' + bordo + '"><span style="' + G(16) + '">' + (i + 2 + nEd) + '</span></td></tr>';
      }).join('') + '</table>';
  H.push(pagina(true, cop));

  // --- le facciate dell'editoriale: testo completo ---
  parti.forEach(function (paragrafi, n) {
    var ultima = n === nEd - 1, quando = ed.data ? 'Pubblicato il ' + _gioDataEstesa_(ed.data) : '';
    H.push(pagina(false, testatina(n + 2)
      + '<div style="border-top:8px solid ' + ACC + ';margin:16px 0 0;padding:8px 0 0;' + T(13, ACC, 'font-weight:bold') + '">' + esc(_gioOcchielloEd_(ed)) + (n ? ' (segue)' : '') + '</div>'
      + '<div style="' + G(n ? 20 : 34, 'line-height:1.1;margin:10px 0 8px') + '">' + esc(ed.titolo) + '</div>'
      + (n ? '' : '<div style="' + T(12, INK3, 'margin:0 0 12px') + '">' + esc([ed.firma, quando].filter(Boolean).join(' \u00b7 ')) + '</div>'
          + (fotoEd ? '<div style="margin:0 0 14px">' + fotoEd + '</div>' : ''))
      + paragrafi.map(function (p) { return '<div style="' + G(15, 'line-height:1.6;margin:0 0 11px') + '">' + esc(p) + '</div>'; }).join('')
      + '<div style="' + T(12, INK2, 'border-top:1px solid ' + RULE + ';margin:14px 0 0;padding:8px 0 0') + '">'
      + (ultima ? esc(ed.firma || 'La redazione') : 'Continua a pagina ' + (n + 3)) + '</div>'));
  });

  // --- una facciata per asse ---
  assi.forEach(function (x, idx) {
    var v = x.lead, tit = taglia(v.titolo, 140), f = foto(v.img, LARGA, tit.length > 80 ? 310 : 380), t = _gioTesti_(v), url = /^https?:/i.test(v.url || '');
    // senza foto il titolo prende il posto dell'immagine, in grande e nel colore dell'asse
    var corpo = f ? 32 : (tit.length > 80 ? 44 : 54), tinta = f ? INK : x.col;
    H.push(pagina(false, testatina(idx + 2 + nEd)
      + '<div style="border-top:8px solid ' + x.col + ';margin:16px 0 0;padding:8px 0 0"><span style="' + T(13, x.col, 'font-weight:bold') + '">' + esc(x.nome) + '</span> <span style="' + T(12, INK3) + '">' + esc(GEO[v._geo] || '') + '</span></div>'
      + (f ? '<div style="margin:12px 0 0">' + f + '</div><div style="' + T(11, INK3, 'margin:2px 0 0') + '">Foto: ' + esc(v.fonte || 'fonte originale') + '</div>' : '')
      + '<div style="' + G(corpo, 'line-height:1.08;margin:' + (f ? '12px 0 14px' : '34px 0 40px')) + '">' + A(v.url, '<span style="color:' + tinta + '">' + esc(tit) + '</span>') + '</div>'
      + t.slice(0, f ? 1 : 2).map(function (p, i) { return '<div style="' + (i === 0 ? G(f ? 17 : 20, 'line-height:1.5;margin:0 0 10px') : T(14, INK, 'line-height:1.6;margin:0 0 10px')) + '">' + esc(p) + '</div>'; }).join('')
      + '<div style="' + T(12, INK2, 'border-top:1px solid ' + RULE + ';margin:16px 0 0;padding:8px 0 0') + '">Fonte: <b>' + esc(v.fonte || 'non indicata') + '</b>' + (v.data ? ', ' + esc(v.data) : '')
      + (url ? '. <a href="' + esc(v.url) + '" style="color:' + ACC + '">Leggi l&rsquo;articolo originale</a>' : '') + '</div>'
      + (x.rel.length ? '<div style="' + T(13, INK, 'font-weight:bold;border-top:1px solid ' + INK + ';margin:24px 0 0;padding:10px 0 8px') + '">Altre notizie su questo asse</div>'
          + '<table width="100%" cellspacing="0" cellpadding="0">'
          + x.rel.map(function (r, i) {
              var bordo = (i ? 'border-top:1px solid ' + RULE + ';' : '') + 'padding-top:7px;padding-bottom:8px';
              return '<tr><td valign="top" style="' + bordo + '"><span style="' + G(16) + '">' + A(r.url, esc(taglia(r.titolo, 100))) + '</span></td><td width="170" align="right" valign="top" style="' + bordo + ';padding-left:16px;' + T(11, INK3) + '">' + origine(r) + '</td></tr>';
            }).join('')
          + '</table>' : '')));
  });

  // --- da leggere e da ascoltare ---
  var lib = (numero.libri || []).slice(0, 4), pod = (numero.podcast || []).slice(0, 4);
  if (lib.length || pod.length) {
    var b2 = testatina(tot + 2 + nEd) + '<div style="' + G(54, 'line-height:1;margin:34px 0 34px') + '">Da leggere e&nbsp;da&nbsp;ascoltare</div>';
    if (lib.length) {
      var celle = lib.map(function (xx) {
        var c = foto(xx.img, 80, 120);
        return '<td width="50%" valign="top" style="padding:0 24px 20px 0"><table cellspacing="0" cellpadding="0"><tr>' + (c ? '<td width="94" valign="top">' + c + '</td>' : '')
          + '<td valign="top"><div style="' + G(20) + '">' + A(xx.url, esc(taglia(xx.titolo, 90))) + '</div><div style="' + T(12, INK3, 'margin:4px 0 0') + '">' + esc(taglia(xx.autore || xx.editore, 60)) + '</div></td></tr></table></td>';
      });
      if (celle.length % 2) celle.push('<td width="50%"></td>');
      b2 += '<div style="' + T(13, INK, 'font-weight:bold;border-top:1px solid ' + INK + ';margin:0;padding:10px 0 10px') + '">Libri e pubblicazioni</div><table width="100%" cellspacing="0" cellpadding="0">';
      for (var r2 = 0; r2 < celle.length; r2 += 2) b2 += '<tr>' + celle[r2] + celle[r2 + 1] + '</tr>';
      b2 += '</table>';
    }
    if (pod.length) {
      b2 += '<div style="' + T(13, INK, 'font-weight:bold;border-top:1px solid ' + INK + ';margin:20px 0 0;padding:10px 0 4px') + '">Podcast</div><table width="100%" cellspacing="0" cellpadding="0">'
        + pod.map(function (xx, i) {
            var bordo = (i ? 'border-top:1px solid ' + RULE + ';' : '') + 'padding:10px 0';
            return '<tr><td valign="top" style="' + bordo + '"><div style="' + G(18) + '">' + A(xx.url, esc(taglia(xx.titolo, 120))) + '</div><div style="' + T(12, INK3) + '">' + esc(xx.serie) + '</div></td>'
              + '<td width="90" align="right" valign="top" style="' + bordo + ';' + T(12, INK2) + '">' + esc(_gioDurata_(xx.durata)) + '</td></tr>';
          }).join('') + '</table>';
    }
    H.push(pagina(false, b2));
  }

  // --- quarta di copertina: le fonti del numero e il colophon ---
  var fonti = [];
  [ev].concat(assi.reduce(function (o, x) { return o.concat(x.lead, x.rel); }, [])).forEach(function (v) { if (v && v.fonte && fonti.indexOf(v.fonte) < 0) fonti.push(v.fonte); });
  H.push(pagina(false, '<div style="padding:20px 0 0">' + marchio(96) + '</div>'
    + '<div style="' + G(24, 'margin:14px 0 110px') + '">Numero del ' + esc(dataIt) + '</div>'
    + (fonti.length ? '<div style="' + T(13, INK, 'font-weight:bold;border-top:1px solid ' + INK + ';padding:10px 0 8px') + '">Le fonti di questo numero</div><div style="' + G(21, 'line-height:1.4;margin:0 0 110px') + '">' + fonti.map(esc).join(', ') + '</div>' : '')
    + '<div style="border-top:1px solid ' + RULE + ';padding:14px 0 0"><div style="' + T(13, INK2, 'line-height:1.65') + '">' + esc(GIO_COLOPHON) + '</div>'
    + '<div style="' + T(12, INK2, 'margin:14px 0 0') + '">Un servizio dell&rsquo;Osservatorio Culturale Sinopia. <a href="https://www.sinopiaconsulting.it/privacy" style="color:' + ACC + '">Note legali e privacy</a></div></div>'));

  return '<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0;color:' + INK + '">' + H.join('') + '</body></html>';
}

/** Taglia a parola intera, con i puntini. */
function _gioTaglia_(s, n) {
  s = String(s || '').replace(/\s+/g, ' ').trim();
  return s.length > n ? s.slice(0, n - 1).replace(/[\s,;:.]+\S*$/, '') + '\u2026' : s;
}
/** Toglie dall'incipit dell'editoriale la riga di servizio «Tempo di lettura: N minuti». */
function _gioIncipit_(s) { return String(s || '').replace(/^\s*tempo di lettura:?\s*\d+\s*(minut[oi]|min\.?)\s*/i, ''); }
/** Testi di una notizia: sommario, poi estratto se dice altro. Specchio di testi() in GiornaleV5.html. */
function _gioTesti_(v) {
  var a = String(v.sommario || '').replace(/\s+/g, ' ').trim(), b = String(v.estratto || '').replace(/\s+/g, ' ').trim(), out = [];
  if (a) out.push(_gioTaglia_(a, 420));
  if (b && b.slice(0, 40) !== a.slice(0, 40)) out.push(_gioTaglia_(b, 420));
  return out.length ? out : ['Per il testo integrale e le immagini originali rimandiamo alla fonte.'];
}
/** '2026-12-07' → '7 dicembre 2026'. */
function _gioDataEstesa_(chiave) {
  var m = String(chiave || '').match(/^(\d{4})-(\d{2})-(\d{2})/); if (!m) return String(chiave || '');
  return Number(m[3]) + ' ' + ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'][Number(m[2]) - 1] + ' ' + m[1];
}

// ---------------------------------------------------------- interruttore ---

/** Attiva il Giornale solo per il super-admin (prova con il tuo account). */
function gioTitolare() {
  PropertiesService.getScriptProperties().setProperty('OC_GIORNALE_ATTIVA', 'titolare');
  Logger.log('OC_GIORNALE_ATTIVA = titolare'); return 'OC_GIORNALE_ATTIVA = titolare';
}
/** Attiva il Giornale per tutti. */
function gioOn() {
  PropertiesService.getScriptProperties().setProperty('OC_GIORNALE_ATTIVA', 'on');
  Logger.log('OC_GIORNALE_ATTIVA = on'); return 'OC_GIORNALE_ATTIVA = on';
}
/** Spegne il Giornale. */
function gioOff() {
  PropertiesService.getScriptProperties().deleteProperty('OC_GIORNALE_ATTIVA');
  Logger.log('OC_GIORNALE_ATTIVA rimossa (spenta)'); return 'OC_GIORNALE_ATTIVA rimossa (spenta)';
}

/** Diagnosi in sola lettura (?op=giornaleDiagnosi). */
function _gioDiagnosi_() {
  var out = { ok: true };
  try { var r = _gioRecenti_(); out.recenti7gg = r.length; var n = _gioComponi_(r); out.sezioni = (n.sezioni || []).map(function (s) { return { ambito: s.ambito, totale: s.totale, mostrate: s.mostrate }; }); }
  catch (e) { out.error = e.message; }
  out.interruttore = String(PropertiesService.getScriptProperties().getProperty('OC_GIORNALE_ATTIVA') || 'off');
  return out;
}
