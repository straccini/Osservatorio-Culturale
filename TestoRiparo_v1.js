/**
 * ============================================================
 *  OSSERVATORIO CULTURALE — Riparazione delle lettere rovinate (v4.61.2b)
 * ============================================================
 *  Problema: alcune testate pubblicano testo UTF-8 che lungo la strada viene riletto
 *  come Latin-1 / Windows-1252 («doppia codifica»). Risultato nel foglio Items:
 *    «ultrà»     → «ultrÃ» + spazio invisibile  (byte C3 A0 letti come due caratteri)
 *    «l’ultima»  → «lâ» + due caratteri di controllo (byte E2 80 99), a schermo quadratini
 *    «l’ultima»  → «lâ€™ultima»                     (stessi byte letti come Windows-1252)
 *  Le lettere non sono perse: si ricostruiscono rimettendo in fila i byte e rileggendoli
 *  come UTF-8. Si ripara solo una sequenza UTF-8 VALIDA che dà un carattere plausibile
 *  (lettere accentate, punteggiatura tipografica, €, emoji): così «È”» o «perché”» restano
 *  come sono.
 *
 *  Dove si usa:
 *    - fetchRSS / saveItem (NewsScanner.js): le news nuove nascono pulite;
 *    - _newsMapUB_ (UltimiBandi.js): News 7 e Archivio mostrano già corrette quelle vecchie;
 *    - riparaTestiNewsAnteprima / riparaTestiNewsApplica (editor): pulizia del foglio Items.
 *      L'anteprima non scrive nulla; l'applicazione la lancia Silvano.
 * ============================================================
 */

// Caratteri Windows-1252 nella fascia 0x80-0x9F → byte originale
var _TR_CP1252_ = { '€':0x80, '‚':0x82, 'ƒ':0x83, '„':0x84, '…':0x85, '†':0x86, '‡':0x87,
  'ˆ':0x88, '‰':0x89, 'Š':0x8A, '‹':0x8B, 'Œ':0x8C, 'Ž':0x8E, '‘':0x91, '’':0x92,
  '“':0x93, '”':0x94, '•':0x95, '–':0x96, '—':0x97, '˜':0x98, '™':0x99, 'š':0x9A,
  '›':0x9B, 'œ':0x9C, 'ž':0x9E, 'Ÿ':0x9F };
// Primo byte di una sequenza UTF-8 (C2-F4) seguito da byte di continuazione (80-BF, anche in forma Windows-1252)
var _TR_SEQ_RE_ = /[Â-ô][\u0080-¿€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ]{1,3}/g;

function _trByte_(ch) {
  var c = ch.charCodeAt(0);
  if (c <= 0xFF) return c;
  return _TR_CP1252_.hasOwnProperty(ch) ? _TR_CP1252_[ch] : -1;
}

/** Carattere che ha senso trovare in una news: lettere latine accentate, punteggiatura, €, simboli, emoji. */
function _trPlausibile_(cp) {
  return (cp >= 0xA0 && cp <= 0x17F) || (cp >= 0x2010 && cp <= 0x206F) || cp === 0x20AC || cp === 0x2122
      || (cp >= 0x2190 && cp <= 0x2BFF) || cp >= 0x1F000;
}

/** Decodifica UTF-8 dei byte b a partire da i. → { cp, n } oppure null se non valida. */
function _trUtf8_(b, i) {
  var x = b[i], need, cp, min;
  if (x >= 0xC2 && x <= 0xDF) { need = 1; cp = x & 0x1F; min = 0x80; }
  else if (x >= 0xE0 && x <= 0xEF) { need = 2; cp = x & 0x0F; min = 0x800; }
  else if (x >= 0xF0 && x <= 0xF4) { need = 3; cp = x & 0x07; min = 0x10000; }
  else return null;
  for (var k = 1; k <= need; k++) {
    var y = b[i + k];
    if (y === undefined || y < 0x80 || y > 0xBF) return null;
    cp = (cp << 6) | (y & 0x3F);
  }
  if (cp < min || cp > 0x10FFFF || (cp >= 0xD800 && cp <= 0xDFFF)) return null;
  return { cp: cp, n: need + 1 };
}

/**
 * Ripara il testo rovinato da doppia codifica. Testo sano → restituito identico.
 * Ripara anche i residui senza speranza più comuni: «â» + due � (apostrofo tipografico perso).
 */
function _ocRiparaTesto_(s) {
  if (s === null || s === undefined) return s;
  if (typeof s !== 'string') return s;
  if (!/[Â-ô]/.test(s)) return s;   // via rapida: niente primo byte, niente da fare
  var out = s.replace(_TR_SEQ_RE_, function (m) {
    var b = [];
    for (var i = 0; i < m.length; i++) { var v = _trByte_(m.charAt(i)); if (v < 0) return m; b.push(v); }
    var d = _trUtf8_(b, 0);
    if (!d || !_trPlausibile_(d.cp)) return m;
    return String.fromCodePoint(d.cp) + m.slice(d.n);   // i caratteri in più restano come erano
  });
  return out.replace(/â��/g, '’');
}

/** true se il testo contiene ancora sequenze riparabili. */
function _ocTestoRovinato_(s) {
  return typeof s === 'string' && _ocRiparaTesto_(s) !== s;
}

/**
 * Pulizia del foglio Items: colonne Titolo, Estratto, SommarioAI/Sommario, Fonte.
 * opts.applica = true per scrivere (una scrittura per colonna); altrimenti solo conteggio.
 */
function riparaTestiNews_(opts) {
  opts = opts || {};
  var ss = (typeof getMainSS === 'function') ? getMainSS() : SpreadsheetApp.getActive();
  var sh = ss.getSheetByName((typeof SH !== 'undefined' && SH && SH.ITEMS) ? SH.ITEMS : 'Items');
  if (!sh) return { ok: false, errore: 'foglio Items assente' };
  var last = sh.getLastRow();
  if (last < 2) return { ok: true, righe: 0, celle: 0, esempi: [] };
  var head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(function (h) { return String(h || '').trim(); });
  var nomi = ['Titolo', 'Estratto', 'SommarioAI', 'Sommario', 'Fonte'];
  var res = { ok: true, applicato: !!opts.applica, righe: last - 1, celle: 0, perColonna: {}, esempi: [] };
  nomi.forEach(function (nome) {
    var c = head.indexOf(nome);
    if (c < 0) return;
    var rng = sh.getRange(2, c + 1, last - 1, 1), vals = rng.getValues(), cambiate = 0;
    for (var r = 0; r < vals.length; r++) {
      var v = vals[r][0];
      if (typeof v !== 'string') continue;
      var nv = _ocRiparaTesto_(v);
      if (nv !== v) {
        vals[r][0] = nv; cambiate++;
        if (res.esempi.length < 8) res.esempi.push({ riga: r + 2, colonna: nome, prima: v.slice(0, 90), dopo: nv.slice(0, 90) });
      }
    }
    res.perColonna[nome] = cambiate; res.celle += cambiate;
    if (opts.applica && cambiate) rng.setValues(vals);
  });
  return res;
}

// Funzioni pubbliche (eseguibili dall'editor): la guardia rifiuta le chiamate dal browser.
/** Editor: conta e mostra esempi, NON scrive. */
function riparaTestiNewsAnteprima() { if (!_ocSoloInterno_()) return _ocVietato_('riparaTestiNewsAnteprima'); var r = riparaTestiNews_({ applica: false }); Logger.log(JSON.stringify(r, null, 2)); return r; }
/** Editor: ripara davvero il foglio Items (lanciare dopo l'anteprima). */
function riparaTestiNewsApplica() { if (!_ocSoloInterno_()) return _ocVietato_('riparaTestiNewsApplica'); var r = riparaTestiNews_({ applica: true }); Logger.log(JSON.stringify(r, null, 2)); return r; }
