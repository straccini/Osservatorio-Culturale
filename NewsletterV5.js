// ============================================================================
//  NewsletterV5.js — Newsletter del lunedì, veste grafica v5 «Graticcio»
// ----------------------------------------------------------------------------
//  Osservatorio Culturale — Sinopia / Silvano Straccini · v4.44.0 (2026-10-31)
//
//  PERCHÉ (richiesta 31/10: "la grafica non è più adeguata"): la newsletter era
//  ferma alla grafica di luglio mentre l'app è passata alla v5 (tokens-v5.css).
//  Diagnosi del modello precedente (Newsletter_v44.js):
//   · titoli in sans bold, tranne la segnalazione in Georgia: due voci miste
//   · tutte le sezioni con la stessa card → effetto "aggregatore RSS"
//   · colori ambito della palette 2025, etichette lunghe e diverse dall'app
//   · emoji come icone (🎬 📚 📄), freccia "→" incollata ai titoli
//   · scadenza dei bandi sepolta in una riga di testo grigio
//   · ~250px di testata e pulsanti prima del primo contenuto, social due volte
//   · nessun adattamento al telefono (larghezze fisse)
//
//  REGOLE v5 applicate: carta bianca, inchiostro caldo, vermiglio #B8351A solo
//  per azione e urgenza, cobalto #1E3A8A per i dati, titoli serif (Georgia come
//  fallback email di EB Garamond), filetti al posto delle ombre, angoli vivi,
//  nessun gradiente. Email-safe: tabelle, stili in linea, media query solo per
//  il telefono (i client che non le leggono vedono comunque la versione larga).
//
//  Attivazione: buildNewsletterHtml_ (Newsletter_v44.js) delega qui, a meno che
//  la ScriptProperty OC_NL_V5 = 'off' (ritorno immediato al modello precedente).
//  Stessi dati della bozza: nessun cambiamento a selezione, filtri, invio.
// ============================================================================

var NL5 = {
  ink: '#141210', ink2: '#3A3A3C', ink3: '#66666C', rule: '#E5E5E7', rule2: '#D2D2D7',
  paper: '#FFFFFF', fondo: '#F2EFEA', accent: '#B8351A', accentSoft: '#FBECE8', cobalt: '#1E3A8A',
  serif: "Georgia,'EB Garamond','Times New Roman',serif",
  sans: "'Inter',Helvetica,Arial,sans-serif"
};

// Ambiti con colori e nomi della v5 (tokens-v5.css), uguali all'app
var NL5_AMBITI = {
  '1': { c: '#5B3BC4', l: 'Identità museale' },
  '2': { c: '#1F7A5E', l: 'Inclusione e accessibilità' },
  '3': { c: '#2653B8', l: 'Mostre e collezioni' },
  '4': { c: '#8F5212', l: 'Comunità e welfare' },
  '5': { c: '#236D84', l: 'Digital, AI e governance' }
};
var NL5_MESI = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];
var NL5_MESI_LUNGHI = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];

function _nl5h_(s) { return (typeof _h_ === 'function') ? _h_(s) : String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
function _nl5t_(s, n) { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length <= n ? s : s.substring(0, s.lastIndexOf(' ', n - 1) > n * 0.6 ? s.lastIndexOf(' ', n - 1) : n - 1) + '…'; }

/** Ambito → {c,l}; accetta numero o etichetta. */
function _nl5Amb_(v) {
  var k = String(v || '').trim();
  if (NL5_AMBITI[k]) return NL5_AMBITI[k];
  var n = (typeof _ocAmbitoNum_ === 'function') ? _ocAmbitoNum_(v) : 0;
  return NL5_AMBITI[String(n)] || null;
}

/** "dd/MM/yyyy" (o Date/ISO) → {g, m, anno} per il blocco data dei bandi. */
function _nl5Data_(v) {
  if (!v) return null;
  var d = null;
  if (v instanceof Date) d = v;
  else {
    var m = String(v).match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2,4})/);
    if (m) d = new Date(Number(m[3].length === 2 ? '20' + m[3] : m[3]), Number(m[2]) - 1, Number(m[1]));
    else { var t = new Date(v); if (!isNaN(t.getTime())) d = t; }
  }
  if (!d || isNaN(d.getTime())) return null;
  return { g: d.getDate(), m: NL5_MESI[d.getMonth()], anno: d.getFullYear(), d: d };
}

// ---------------------------------------------------------------- blocchi ---

function _nl5Riga_(html, padTop, padBottom) {
  return '<tr><td class="nl5-pad" style="padding:' + (padTop || 0) + 'px 36px ' + (padBottom || 0) + 'px 36px;">' + html + '</td></tr>';
}

/** Etichetta di sezione: maiuscoletto + filetto inchiostro, numero a destra. */
function _nl5Sezione_(titolo, n, anchor) {
  return '<tr><td class="nl5-pad" style="padding:36px 36px 0 36px;">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>' +
    '<td style="border-bottom:2px solid ' + NL5.ink + ';padding:0 0 7px 0;font-family:' + NL5.sans + ';font-size:11px;font-weight:700;letter-spacing:.16em;text-transform:uppercase;color:' + NL5.ink + ';">' +
    (anchor ? '<a name="' + anchor + '" style="color:' + NL5.ink + ';text-decoration:none;">' : '') + _nl5h_(titolo) + (anchor ? '</a>' : '') + '</td>' +
    (n ? '<td align="right" style="border-bottom:2px solid ' + NL5.ink + ';padding:0 0 7px 0;font-family:' + NL5.sans + ';font-size:11px;font-weight:700;color:' + NL5.cobalt + ';">' + n + '</td>' : '') +
    '</tr></table></td></tr>';
}

/** Occhiello: ambito (quadratino + nome) o tipo, in maiuscoletto. */
function _nl5Occhiello_(amb, testoAlt, colore) {
  var c = amb ? amb.c : (colore || NL5.ink3);
  var t = amb ? amb.l : (testoAlt || '');
  if (!t) return '';
  return '<div style="font-family:' + NL5.sans + ';font-size:10.5px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:' + c + ';margin:0 0 5px 0;">' +
    '<span style="display:inline-block;width:7px;height:7px;background:' + c + ';margin-right:6px;vertical-align:1px;"></span>' + _nl5h_(t) + '</div>';
}

function _nl5Titolo_(testo, url, px) {
  var st = 'font-family:' + NL5.serif + ';font-size:' + px + 'px;line-height:1.28;font-weight:700;color:' + NL5.ink + ';text-decoration:none;';
  return url ? '<a href="' + _nl5h_(url) + '" style="' + st + '">' + _nl5h_(testo) + '</a>' : '<span style="' + st + '">' + _nl5h_(testo) + '</span>';
}

function _nl5Meta_(parti) {
  parti = (parti || []).filter(function (x) { return x && String(x).trim(); });
  if (!parti.length) return '';
  return '<div style="font-family:' + NL5.sans + ';font-size:12px;line-height:1.5;color:' + NL5.ink3 + ';margin-top:6px;">' + parti.map(_nl5h_).join(' &middot; ') + '</div>';
}

/** Riga bando: blocco data a sinistra (giorno serif grande), testo a destra. */
function _nl5Bando_(b, urgente, ultimo) {
  var titolo = b.titolo || b.Titolo || '(senza titolo)';
  var url = b.url || b.URL || b.link || '';
  var dt = _nl5Data_(b.scadenza || b.Scadenza);
  var giorni = (b.giorni != null ? b.giorni : b.giorniAllaScadenza);
  var avviso = (urgente && giorni != null) ? (Number(giorni) <= 0 ? 'oggi' : 'tra ' + giorni + ' gg') : '';
  var colData = urgente ? NL5.accent : NL5.cobalt;
  var blocco = dt
    ? '<div style="font-family:' + NL5.serif + ';font-size:30px;line-height:1;font-weight:700;color:' + colData + ';">' + dt.g + '</div>' +
      '<div style="font-family:' + NL5.sans + ';font-size:10.5px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:' + colData + ';margin-top:3px;">' + dt.m + '</div>' +
      (avviso ? '<div style="font-family:' + NL5.sans + ';font-size:10.5px;font-weight:700;color:' + NL5.paper + ';background:' + NL5.accent + ';padding:2px 5px;margin-top:6px;display:inline-block;white-space:nowrap;">' + avviso + '</div>' : '')
    : '<div style="font-family:' + NL5.sans + ';font-size:10.5px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:' + NL5.ink3 + ';">aperto</div>';
  var ente = b.ente || b.Ente || '', sett = b.settore || b.Settore || '';
  return '<tr><td class="nl5-pad" style="padding:0 36px;">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="' + (ultimo ? '' : 'border-bottom:1px solid ' + NL5.rule + ';') + '"><tr>' +
    '<td width="64" valign="top" style="width:64px;padding:18px 14px 18px 0;">' + blocco + '</td>' +
    '<td valign="top" style="padding:18px 0;border-left:1px solid ' + NL5.rule + ';padding-left:16px;">' +
      _nl5Occhiello_(_nl5Amb_(b.ambito || b.ambitoId)) +
      _nl5Titolo_(titolo, url, 17) +
      _nl5Meta_([ente, sett, dt ? 'scade il ' + dt.g + ' ' + NL5_MESI_LUNGHI[dt.d.getMonth()] : '']) +
    '</td></tr></table></td></tr>';
}

/** Notizia: la prima "in apertura" (titolo grande + sommario), le altre compatte. */
function _nl5Notizia_(n, apertura, ultimo) {
  var titolo = n.titolo || n.Titolo || '(senza titolo)';
  var url = n.url || n.URL || n.link || '';
  var somm = n.sommario || n.SommarioAI || n.descrizione || '';
  return '<tr><td class="nl5-pad" style="padding:0 36px;">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="' + (ultimo ? '' : 'border-bottom:1px solid ' + NL5.rule + ';') + '"><tr>' +
    '<td style="padding:' + (apertura ? '20px' : '16px') + ' 0;">' +
      _nl5Occhiello_(_nl5Amb_(n.ambito || n.ambitoId)) +
      _nl5Titolo_(titolo, url, apertura ? 22 : 17) +
      (somm ? '<div style="font-family:' + NL5.sans + ';font-size:' + (apertura ? 15 : 14) + 'px;line-height:1.6;color:' + NL5.ink2 + ';margin-top:7px;">' + _nl5h_(_nl5t_(somm, apertura ? 260 : 150)) + '</div>' : '') +
      _nl5Meta_([n.fonte || n.Fonte, n.data || n.Data]) +
      (n.scadenza ? '<div style="font-family:' + NL5.sans + ';font-size:12px;font-weight:700;color:' + NL5.accent + ';margin-top:5px;">Scadenza ' + _nl5h_(n.scadenza) + '</div>' : '') +
    '</td></tr></table></td></tr>';
}

/** Link "Vedi tutti" sotto una sezione, allineato a destra. */
function _nl5VediTutti_(url, testo) {
  if (!url) return '';
  return '<tr><td class="nl5-pad" align="right" style="padding:10px 36px 0 36px;"><a href="' + _nl5h_(url) + '" style="font-family:' + NL5.sans + ';font-size:12px;font-weight:700;letter-spacing:.04em;color:' + NL5.accent + ';text-decoration:none;">' + _nl5h_(testo || 'Vedi tutti') + ' &rarr;</a></td></tr>';
}

/** Riga "da ascoltare / guardare / leggere": tipo in maiuscoletto, titolo serif. */
function _nl5Media_(tipo, colore, titolo, url, meta, ultimo) {
  return '<tr><td class="nl5-pad" style="padding:0 36px;">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="' + (ultimo ? '' : 'border-bottom:1px solid ' + NL5.rule + ';') + '"><tr>' +
    '<td width="86" valign="top" style="width:86px;padding:16px 10px 16px 0;font-family:' + NL5.sans + ';font-size:10.5px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:' + colore + ';">' + _nl5h_(tipo) + '</td>' +
    '<td valign="top" style="padding:14px 0;">' + _nl5Titolo_(titolo, url, 16) + _nl5Meta_(meta) + '</td>' +
    '</tr></table></td></tr>';
}

function _nl5Bottone_(href, testo, primario) {
  return primario
    ? '<a href="' + _nl5h_(href) + '" style="display:inline-block;background:' + NL5.accent + ';color:' + NL5.paper + ';text-decoration:none;padding:13px 26px;font-family:' + NL5.sans + ';font-size:12px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;">' + testo + '</a>'
    : '<a href="' + _nl5h_(href) + '" style="display:inline-block;background:' + NL5.paper + ';color:' + NL5.ink + ';text-decoration:none;padding:12px 25px;border:1px solid ' + NL5.ink + ';font-family:' + NL5.sans + ';font-size:12px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;">' + testo + '</a>';
}

// ------------------------------------------------- guscio condiviso v5 ----
// Usato dalla newsletter del lunedì, dal digest dei profilati (DigestV5.js)
// e dal digest MuseMu Matrix: stessa testata, stesse regole, stessa chiusura.

/** Apertura documento fino al contenitore 640 + filo vermiglio. */
function _nl5Apri_(titolo, anteprima) {
  return '<!DOCTYPE html><html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<meta name="color-scheme" content="light only"><title>' + _nl5h_(titolo) + '</title>' +
    '<link href="https://fonts.googleapis.com/css2?family=EB+Garamond:wght@500;700&family=Inter:wght@400;600;700&display=swap" rel="stylesheet">' +
    '<style>body{margin:0;padding:0;-webkit-text-size-adjust:100%}a{color:' + NL5.accent + '}' +
    '@media only screen and (max-width:620px){.nl5-wrap{width:100%!important}.nl5-pad{padding-left:20px!important;padding-right:20px!important}' +
    '.nl5-stack{display:block!important;width:100%!important;text-align:left!important;padding-left:0!important}' +
    '.nl5-img{width:100%!important;height:auto!important}.nl5-h1{font-size:30px!important}}</style></head>' +
    '<body style="margin:0;padding:0;background:' + NL5.fondo + ';">' +
    '<div style="display:none;max-height:0;overflow:hidden;opacity:0;">' + _nl5h_(anteprima || '') + '&#8199;&#65279;&#847;</div>' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:' + NL5.fondo + ';"><tr><td align="center" style="padding:24px 8px;">' +
    '<table role="presentation" class="nl5-wrap" width="640" cellpadding="0" cellspacing="0" border="0" style="width:640px;max-width:640px;background:' + NL5.paper + ';">' +
    '<tr><td style="background:' + NL5.accent + ';height:5px;line-height:5px;font-size:0;">&nbsp;</td></tr>';
}

function _nl5Chiudi_() { return '</table></td></tr></table></body></html>'; }

/** URL del logo (immagine su Drive), preparato al volo se manca. */
function _nl5LogoUrl_() {
  var a = (typeof _digestAssetUrls_ === 'function') ? _digestAssetUrls_() : {};
  if (!a.logo && typeof digestAssetsSetup === 'function') {
    try { digestAssetsSetup(); a = _digestAssetUrls_(); } catch (e) { Logger.log('[nl5] logo: ' + e.message); }
  }
  return a.logo || '';
}

/** Testata: logo + riga dato a destra, titolo serif, sottotitolo. */
function _nl5Testata_(datoDestra, titoloHtml, sottotitolo) {
  var sito = 'https://sinopia.netlify.app/', logoUrl = _nl5LogoUrl_();
  var logo = logoUrl
    ? '<a href="' + sito + '" style="text-decoration:none;"><img src="' + logoUrl + '" alt="OCS — Osservatorio Culturale Sinopia" width="130" height="91" style="display:block;border:0;width:130px;height:91px;margin-left:-10px;"></a>'
    : '<a href="' + sito + '" style="font-family:' + NL5.serif + ';font-size:26px;font-weight:700;color:' + NL5.ink + ';text-decoration:none;">OCS</a>';
  return '<tr><td class="nl5-pad" style="padding:24px 36px 0 36px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>' +
    '<td valign="middle">' + logo + '</td>' +
    '<td valign="middle" align="right" style="font-family:' + NL5.sans + ';font-size:11px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:' + NL5.cobalt + ';">' + _nl5h_(datoDestra) + '</td>' +
    '</tr></table></td></tr>' +
    '<tr><td class="nl5-pad" style="padding:20px 36px 0 36px;">' +
    '<div class="nl5-h1" style="font-family:' + NL5.serif + ';font-size:38px;line-height:1.05;font-weight:700;color:' + NL5.ink + ';letter-spacing:-.01em;">' + titoloHtml + '</div>' +
    (sottotitolo ? '<div style="font-family:' + NL5.sans + ';font-size:13px;line-height:1.5;color:' + NL5.ink3 + ';margin-top:8px;">' + sottotitolo + '</div>' : '') +
    '</td></tr>';
}

/** Riga "In questo numero" / riepilogo: etichetta + testo, tra due filetti. */
function _nl5Riepilogo_(etichetta, testo) {
  return '<tr><td class="nl5-pad" style="padding:22px 36px 0 36px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>' +
    '<td style="border-top:2px solid ' + NL5.ink + ';border-bottom:1px solid ' + NL5.rule2 + ';padding:10px 0;font-family:' + NL5.sans + ';font-size:12px;line-height:1.6;color:' + NL5.ink2 + ';">' +
    '<span style="font-weight:700;letter-spacing:.14em;text-transform:uppercase;font-size:10.5px;color:' + NL5.ink + ';">' + _nl5h_(etichetta) + '</span>&nbsp;&nbsp;' + testo +
    '</td></tr></table></td></tr>';
}

/** Approfondimento (editoriale) con taglio a ~850 caratteri e "continua a leggere". */
function _nl5Editoriale_(edit, appUrl) {
  if (!edit || !edit.testo) return '';
  var testo = String(edit.testo || ''), taglio = 0;
  if (testo.length > 1100) {
    taglio = testo.lastIndexOf('. ', 850);
    if (taglio < 400) taglio = testo.indexOf('. ', 850);
    if (taglio < 0) taglio = 850;
    taglio += 1;
  }
  var mostra = taglio > 0 ? testo.substring(0, taglio) : testo;
  var paragrafi = mostra.split(/\n\s*\n|\n/).filter(function (x) { return x.trim(); });
  return '<tr><td class="nl5-pad" style="padding:34px 36px 0 36px;">' +
    '<div style="font-family:' + NL5.sans + ';font-size:10.5px;font-weight:700;letter-spacing:.16em;text-transform:uppercase;color:' + NL5.accent + ';margin-bottom:8px;">L’approfondimento</div>' +
    _nl5Titolo_(edit.titolo || '', '', 26) +
    (edit.foto ? '<img class="nl5-img" src="' + _nl5h_(_tsDriveImg_(edit.foto)) + '" alt="" width="568" style="display:block;width:568px;max-width:100%;height:auto;border:0;margin:16px 0 4px 0;">' : '') +
    paragrafi.map(function (p, i) {
      return '<p style="margin:' + (i ? '12px' : '14px') + ' 0 0 0;font-family:' + NL5.sans + ';font-size:15px;line-height:1.7;color:' + NL5.ink2 + ';">' + _nl5h_(p) + '</p>';
    }).join('') +
    (taglio > 0 ? '<p style="margin:16px 0 0 0;"><a href="' + _nl5h_(appUrl + '?apri=editoriale&seg=' + taglio) + '" style="font-family:' + NL5.sans + ';font-size:13px;font-weight:700;color:' + NL5.accent + ';text-decoration:none;">Continua a leggere nell’Osservatorio &rarr;</a></p>' : '') +
    (edit.firma ? '<div style="font-family:' + NL5.serif + ';font-style:italic;font-size:15px;color:' + NL5.ink3 + ';margin-top:14px;">' + _nl5h_(edit.firma) + '</div>' : '') +
    '</td></tr>';
}

/** Riquadro su fondo tenue (community, lavoro, candidature): occhiello + titolo + testo + link. */
function _nl5Riquadro_(occhiello, titolo, url, testo, nota, linkTesto, fondo) {
  return '<tr><td class="nl5-pad" style="padding:18px 36px 0 36px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:' + (fondo || NL5.accentSoft) + ';"><tr>' +
    '<td style="padding:18px;">' +
    '<div style="font-family:' + NL5.sans + ';font-size:10.5px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:' + NL5.accent + ';margin-bottom:6px;">' + _nl5h_(occhiello) + '</div>' +
    _nl5Titolo_(titolo, url, 18) +
    (testo ? '<div style="font-family:' + NL5.sans + ';font-size:14px;line-height:1.6;color:' + NL5.ink2 + ';margin-top:7px;">' + testo + '</div>' : '') +
    (nota ? '<div style="font-family:' + NL5.sans + ';font-size:12px;font-weight:700;color:' + NL5.accent + ';margin-top:8px;">' + nota + '</div>' : '') +
    (url && linkTesto ? '<div style="margin-top:10px;"><a href="' + _nl5h_(url) + '" style="font-family:' + NL5.sans + ';font-size:13px;font-weight:700;color:' + NL5.accent + ';text-decoration:none;">' + linkTesto + ' &rarr;</a></div>' : '') +
    '</td></tr></table></td></tr>';
}

/** Chiusura: frase serif + due pulsanti. */
function _nl5Invito_(frase, b1Url, b1Testo, b2Url, b2Testo) {
  return '<tr><td class="nl5-pad" align="center" style="padding:40px 36px 8px 36px;">' +
    '<div style="font-family:' + NL5.serif + ';font-size:20px;line-height:1.35;color:' + NL5.ink + ';margin-bottom:18px;">' + frase + '</div>' +
    '<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 auto;"><tr>' +
    '<td class="nl5-stack" style="padding:0 5px 8px 5px;" align="center">' + _nl5Bottone_(b1Url, b1Testo, true) + '</td>' +
    (b2Url ? '<td class="nl5-stack" style="padding:0 5px 8px 5px;" align="center">' + _nl5Bottone_(b2Url, b2Testo, false) + '</td>' : '') +
    '</tr></table></td></tr>';
}

/** Piede: link, nota sul perché si riceve l'email, disiscrizione (se c'è l'email). */
function _nl5Piede_(appUrl, nota, emailDest, linkPreferenze) {
  var sito = 'https://sinopia.netlify.app/', base = appUrl || sito;
  var lk = 'color:' + NL5.ink + ';font-weight:700;text-decoration:none;';
  var unsub = '';
  if (emailDest && typeof _buildUnsubscribeUrl_ === 'function') {
    try { unsub = _buildUnsubscribeUrl_(emailDest); } catch (_) {}
  }
  return '<tr><td class="nl5-pad" style="padding:30px 36px 32px 36px;">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td style="border-top:1px solid ' + NL5.rule2 + ';padding-top:20px;font-family:' + NL5.sans + ';font-size:12px;line-height:1.7;color:' + NL5.ink3 + ';">' +
      '<a href="https://www.linkedin.com/company/sinopiaconsulting/" style="' + lk + '">LinkedIn</a>&nbsp;&nbsp;·&nbsp;&nbsp;' +
      '<a href="https://www.instagram.com/sinopia_osservatorio" style="' + lk + '">Instagram</a>&nbsp;&nbsp;·&nbsp;&nbsp;' +
      '<a href="' + _nl5h_(base + '?goto=consulenza') + '" style="' + lk + '">Contattaci</a>&nbsp;&nbsp;·&nbsp;&nbsp;' +
      '<a href="' + sito + '" style="' + lk + '">sinopia.netlify.app</a>' +
      '<div style="margin-top:12px;">' + nota + '</div>' +
      (linkPreferenze ? '<div style="margin-top:6px;">Vuoi ricevere contenuti diversi? <a href="' + _nl5h_(linkPreferenze) + '" style="color:' + NL5.ink2 + ';text-decoration:underline;">Modifica le tue preferenze</a>.</div>' : '') +
      (unsub ? '<div style="margin-top:6px;">Non vuoi più ricevere questa email? <a href="' + _nl5h_(unsub) + '" style="color:' + NL5.ink2 + ';text-decoration:underline;">Disiscriviti</a>.</div>' : '') +
      '<div style="margin-top:12px;">© Sinopia Srl unipersonale · Deruta (PG) · Osservatorio Culturale Sinopia</div>' +
    '</td></tr></table></td></tr>';
}

/**
 * Prova grafica (?op=nlProva): impagina l'ULTIMA bozza salvata e la invia solo
 * al titolare. Non crea bozze, non marca invii, non tocca i destinatari.
 */
function nlProvaV5() {
  var dest = 's.straccini@gmail.com';
  var props = PropertiesService.getScriptProperties();
  var pfx = (typeof OC_DRAFT_PROP_PFX_ !== 'undefined') ? OC_DRAFT_PROP_PFX_ : 'OC_NL_DRAFT_';
  var chiavi = props.getKeys().filter(function (k) { return k.indexOf(pfx) === 0; }).sort();
  if (!chiavi.length) return { ok: false, error: 'nessuna bozza salvata da impaginare' };
  var draft = JSON.parse(props.getProperty(chiavi[chiavi.length - 1]) || '{}');
  var html = buildNewsletterHtmlV5_(draft);
  // v4.56.0 — la prova mostra anche la comunicazione speciale attiva (link d'esempio)
  if (typeof _ocInserisciComSpeciale_ === 'function') html = _ocInserisciComSpeciale_(html, 'esempio@dominio.it', 'newsletter');
  MailApp.sendEmail({ to: dest, subject: '[PROVA grafica v5] ' + (draft.soggetto || 'Newsletter'), htmlBody: html, name: 'Osservatorio Culturale (PROVA)' });
  return { ok: true, inviataA: dest, bozza: chiavi[chiavi.length - 1], creata: draft.createdAt || '', caratteri: html.length,
           voci: { bandiUrgenti: (draft.bandiUrgenti || []).length, bandiRecenti: (draft.bandiRecenti || []).length, news: (draft.news || []).length } };
}

// ------------------------------------------------------------- composer ----

/**
 * Newsletter v5. Stesso oggetto bozza di buildNewsletterHtml_:
 * { soggetto, createdAt, segnalazione, bandiUrgenti, bandiRecenti, news, podcast, video, libri, editoria }
 */
function buildNewsletterHtmlV5_(draft) {
  draft = draft || {};
  var webUrl = '';
  try { webUrl = ScriptApp.getService().getUrl() || ''; } catch (e) {}
  var appUrl = (typeof ADMTK_PROD_URL === 'string' && ADMTK_PROD_URL) ? ADMTK_PROD_URL : webUrl;
  var sito = 'https://sinopia.netlify.app/';

  // data del lunedì di uscita, in chiaro
  var lun = (typeof _prossimoLunedi_ === 'function') ? _prossimoLunedi_(draft.createdAt) : '';
  var dl = _nl5Data_(lun);
  var dataLunga = dl ? 'Lunedì ' + dl.g + ' ' + NL5_MESI_LUNGHI[dl.d.getMonth()] + ' ' + dl.anno : lun;

  // dedup fra sezioni (stessa logica del modello precedente)
  var visti = {};
  function dedup(arr) {
    var out = (arr || []).filter(function (it) {
      var k = String(it.titolo || it.Titolo || '').trim().toLowerCase().replace(/\s+/g, ' ');
      if (!k || visti[k]) return false; visti[k] = true; return true;
    });
    if (typeof _dedupFuzzyByTitle_ === 'function') {
      out = _dedupFuzzyByTitle_(out.map(function (x) { return { titolo: x.titolo || x.Titolo || '', _o: x }; })).map(function (m) { return m._o; });
    }
    return out;
  }
  // notizia della settimana (trend pubblicato da non più di 10 giorni): prima
  // del dedup, così la stessa notizia non ricompare tra "Le notizie"
  var trend = null;
  try {
    if (typeof getTrendInEvidenza === 'function') {
      var ev = getTrendInEvidenza();
      if (ev && ev.titolo && ev.dataPubblicazione && (Date.now() - new Date(ev.dataPubblicazione).getTime()) < 10 * 86400000) trend = ev;
    }
  } catch (_) {}
  if (trend) dedup([{ titolo: trend.titolo }]);

  var urg = dedup(draft.bandiUrgenti), rec = dedup(draft.bandiRecenti), news = dedup(draft.news),
      pod = dedup(draft.podcast), vid = dedup(draft.video), lib = dedup(draft.libri),
      edi = (draft.editoria || []).slice(0, 4);
  var edit = null;
  try { if (typeof getEditorialeSettimana_ === 'function') edit = getEditorialeSettimana_((draft.inviatiA && draft.inviatiA.length && draft.primoInvioAt) || null); } catch (_) {}
  if (edit && !edit.testo) edit = null;

  var P = [];
  var anteprima = [news.length ? news.length + ' notizie' : '', urg.length ? urg.length + ' bandi in scadenza' : '', edit ? edit.titolo : ''].filter(String).join(' · ');
  P.push(_nl5Apri_(draft.soggetto, anteprima));
  P.push(_nl5Testata_(dataLunga,
    'traiettorie <span style="font-style:italic;font-weight:500;color:' + NL5.accent + ';">sottotraccia</span>',
    'La settimana della cultura italiana letta dall’Osservatorio Culturale Sinopia: notizie, bandi e risorse per chi progetta.'));

  var voci = [];
  if (news.length) voci.push(news.length + ' notizie');
  if (urg.length) voci.push(urg.length + ' bandi in scadenza');
  if (rec.length) voci.push(rec.length + ' nuovi bandi');
  var nMedia = pod.length + vid.length + lib.length + edi.length;
  if (nMedia) voci.push(nMedia + ' da ascoltare e leggere');
  P.push(_nl5Riepilogo_('In questo numero', _nl5h_(voci.join('  ·  '))));

  if (edit) P.push(_nl5Editoriale_(edit, appUrl));
  else P.push(_nl5Riga_('<p style="margin:0;font-family:' + NL5.sans + ';font-size:15px;line-height:1.65;color:' + NL5.ink2 + ';">Le notizie che contano, i bandi in scadenza e le risorse della settimana per chi progetta cultura, musei e territori.</p>', 28, 0));

  // ---- notizia della settimana: compatta, immagine accanto al testo -------
  if (trend) {
    var tUrl = trend.url || appUrl;
    P.push('<tr><td class="nl5-pad" style="padding:30px 36px 0 36px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-top:1px solid ' + NL5.rule2 + ';border-bottom:1px solid ' + NL5.rule2 + ';"><tr>' +
      (trend.ogImage ? '<td class="nl5-stack" width="210" valign="top" style="width:210px;padding:18px 0;"><a href="' + _nl5h_(tUrl) + '"><img class="nl5-img" src="' + _nl5h_(trend.ogImage) + '" alt="" width="210" style="display:block;width:210px;height:auto;border:0;"></a></td>' : '') +
      '<td class="nl5-stack" valign="top" style="padding:18px 0 18px ' + (trend.ogImage ? '20px' : '0') + ';">' +
        '<div style="font-family:' + NL5.sans + ';font-size:10.5px;font-weight:700;letter-spacing:.16em;text-transform:uppercase;color:' + NL5.accent + ';margin-bottom:8px;">La notizia della settimana</div>' +
        _nl5Titolo_(trend.titolo, tUrl, 20) + _nl5Meta_([trend.fonte]) +
      '</td></tr></table></td></tr>');
  }

  // v4.45.0 — focus editoriale: prima le notizie, poi i bandi
  if (news.length) {
    P.push(_nl5Sezione_('Le notizie', news.length));
    news.forEach(function (n, i) { P.push(_nl5Notizia_(n, i === 0, i === news.length - 1)); });
  }
  if (urg.length) {
    P.push(_nl5Sezione_('Bandi in scadenza', urg.length));
    urg.forEach(function (b, i) { P.push(_nl5Bando_(b, true, i === urg.length - 1)); });
  }
  if (rec.length) {
    P.push(_nl5Sezione_('Nuovi bandi monitorati', rec.length));
    rec.forEach(function (b, i) { P.push(_nl5Bando_(b, false, i === rec.length - 1)); });
  }

  // ---- segnalazione della community ---------------------------------------
  if (draft.segnalazione && draft.segnalazione.titolo) {
    var sg = draft.segnalazione;
    P.push(_nl5Sezione_('Dalla community'));
    P.push('<tr><td class="nl5-pad" style="padding:18px 36px 0 36px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:' + NL5.accentSoft + ';"><tr>' +
      (sg.og_image ? '<td class="nl5-stack" width="170" valign="top" style="width:170px;padding:18px 0 18px 18px;"><img class="nl5-img" src="' + _nl5h_(sg.og_image) + '" alt="" width="152" style="display:block;width:152px;height:auto;border:0;"></td>' : '') +
      '<td class="nl5-stack" valign="top" style="padding:18px 18px 18px ' + (sg.og_image ? '16px' : '18px') + ';">' +
        '<div style="font-family:' + NL5.sans + ';font-size:10.5px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:' + NL5.accent + ';margin-bottom:6px;">Segnalazione della settimana</div>' +
        _nl5Titolo_(sg.titolo, sg.url, 18) +
        (sg.descrizione ? '<div style="font-family:' + NL5.sans + ';font-size:14px;line-height:1.6;color:' + NL5.ink2 + ';margin-top:7px;">' + _nl5h_(_nl5t_(sg.descrizione, 220)) + '</div>' : '') +
        (sg.autore ? '<div style="font-family:' + NL5.serif + ';font-style:italic;font-size:14px;color:' + NL5.ink3 + ';margin-top:8px;">segnalata da ' + _nl5h_(sg.autore) + '</div>' : '') +
      '</td></tr></table></td></tr>');
  }

  var media = [];
  pod.forEach(function (p) { media.push(['Podcast', '#236D84', p.titolo || p.Titolo, p.url || p.URL || p.link, [p.show || p.Show || p.showName, _gioDurata_(p.durata || p.Durata)]]); });
  vid.forEach(function (v) { media.push(['Video', '#2653B8', v.titolo || v.Titolo, v.link || v.url, [v.canale || v.fonte]]); });
  lib.forEach(function (l) { media.push(['Libro', '#5B3BC4', l.titolo || l.Titolo, l.link || l.url, [l.autore, l.editore, l.anno ? String(l.anno) : '']]); });
  edi.forEach(function (e) { media.push([e.tipo === 'podcast' ? 'Podcast' : (e.tipo === 'video' ? 'Video' : 'Ricerca'), '#1F7A5E', e.titolo, e.url, [e.autore, e.fonte]]); });
  if (media.length) {
    P.push(_nl5Sezione_('Da ascoltare, guardare, leggere', media.length));
    media.forEach(function (m, i) { P.push(_nl5Media_(m[0], m[1], m[2] || '', m[3] || '', m[4], i === media.length - 1)); });
  }

  P.push(_nl5Invito_('Tutte le notizie, i bandi e le analisi<br>ti aspettano nell’Osservatorio.',
    appUrl || sito, 'Apri l’Osservatorio', (appUrl || sito) + '?goto=segnala', 'Segnala un progetto'));
  // v4.56.0 — spazio per la comunicazione speciale (riempito per destinatario all'invio)
  P.push('<!--OC_SPECIALE_QUI-->');
  // il link di disiscrizione personale lo inserisce sendNewsletterEmail_ al posto del segnaposto
  P.push(_nl5Piede_(appUrl, 'Ricevi questa newsletter perché sei iscritto all’Osservatorio Culturale Sinopia.<!--NL5_UNSUB-->', '', ''));
  P.push(_nl5Chiudi_());
  return P.join('');
}
