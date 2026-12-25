// ============================================================================
//  DigestV5.js — Digest dei profilati e digest MuseMu Matrix in veste v5
// ----------------------------------------------------------------------------
//  Osservatorio Culturale — Sinopia / Silvano Straccini · v4.44.0 (2026-10-31)
//
//  Stessa grammatica della newsletter del lunedì (NewsletterV5.js): testata con
//  logo, titoli serif, bandi con blocco data, notizie a riga, sezione unica per
//  podcast/video/libri, riquadri su fondo tenue, piede con preferenze e
//  disiscrizione LEGGIBILI (prima: grigio chiaro su grigio).
//
//  I DATI non cambiano: stessi item, stesse sezioni extra (DigestSezioni.js),
//  stesso bando lavoro a rotazione settimanale, stessi filtri per ambito.
//  Attivazione: buildDigestHTML (DigestService.js) e _buildDigestSegmentatoHtml_
//  (Matrix_digest.js) delegano qui; OC_NL_V5 = 'off' torna ai modelli precedenti.
// ============================================================================

/** Data di oggi in chiaro: "31 ottobre 2026". */
function _dv5Oggi_() {
  var d = new Date();
  return d.getDate() + ' ' + NL5_MESI_LUNGHI[d.getMonth()] + ' ' + d.getFullYear();
}

/** Sezioni extra (bandi, norme, podcast, video, libri, community) in veste v5. */
function _dv5SezioniExtra_(appUrl, mix) {
  mix = mix || {};
  function q(nome, def) { return (mix[nome] === undefined) ? def : Number(mix[nome]); }
  var P = [];

  // Bandi con scadenza certa, i più vicini per primi
  try {
    if (q('bandi', 5) && typeof getBandiListV42 === 'function') {
      var bandi = (getBandiListV42(200) || []).filter(function (b) { return b.giorni !== null && b.giorni !== undefined && b.giorni >= 0; })
        .sort(function (a, b) { return a.giorni - b.giorni; }).slice(0, q('bandi', 5));
      if (bandi.length) {
        P.push(_tsSezTitolo_('Bandi in scadenza', bandi.length));
        bandi.forEach(function (b, i) { P.push(_tsBando_(b, b.giorni <= 7, i === bandi.length - 1)); });
        P.push(_nl5VediTutti_(appUrl ? appUrl + '?goto=bandi' : '', 'Tutti i bandi'));
      }
    }
  } catch (e) { Logger.log('[dv5] bandi: ' + e.message); }

  // Norme
  try {
    if (q('norme', 2) && typeof getNormeList === 'function') {
      var norme = (getNormeList(10) || []).slice(0, q('norme', 2));
      if (norme.length) {
        P.push(_tsSezTitolo_('Norme e regolamenti', norme.length));
        norme.forEach(function (n, i) {
          var dn = _nl5Data_(n.dataAggiunta);   // yyyy-MM-dd → "20 ottobre 2026"
          P.push(_tsNotizia_({ titolo: n.titolo, url: n.link, fonte: n.fonte,
            data: dn ? dn.g + ' ' + NL5_MESI_LUNGHI[dn.d.getMonth()] + ' ' + dn.anno : '' }, i === norme.length - 1));
        });
      }
    }
  } catch (e) { Logger.log('[dv5] norme: ' + e.message); }

  // Da ascoltare, guardare, leggere
  var media = [];
  try {
    if (q('podcast', 3) && typeof getPodcastListV42 === 'function') {
      (getPodcastListV42(40) || []).slice(0, q('podcast', 3)).forEach(function (p) {
        media.push(['Podcast', '#236D84', p.titolo, p.link, [p.fonte || p.serie || p.autore, p.durata]]);
      });
    }
    if (q('video', 3) && typeof getVideoListV42 === 'function') {
      (getVideoListV42(40) || []).slice(0, q('video', 3)).forEach(function (v) {
        media.push(['Video', '#2653B8', v.titolo, v.link, [v.canale || v.fonte]]);
      });
    }
    if (q('libri', 3) && typeof getLibriListV42 === 'function') {
      (getLibriListV42(40) || []).slice(0, q('libri', 3)).forEach(function (l) {
        media.push(['Libro', '#5B3BC4', l.titolo, l.link, [l.autore, l.editore, l.anno ? String(l.anno) : '']]);
      });
    }
  } catch (e) { Logger.log('[dv5] media: ' + e.message); }
  if (media.length) {
    P.push(_tsSezTitolo_('Da ascoltare, guardare, leggere', media.length));
    media.forEach(function (m, i) { P.push(_tsMedia_(m[0], m[1], m[2] || '', m[3] || '', m[4], i === media.length - 1)); });
  }

  // Segnalazioni della comunità
  try {
    if (q('segnalazioni', 3) && typeof getSegnalazioniPubblicate === 'function') {
      var r = getSegnalazioniPubblicate(20);
      var segn = ((r && r.segnalazioni) ? r.segnalazioni : (Array.isArray(r) ? r : [])).slice(0, q('segnalazioni', 3));
      if (segn.length) {
        P.push(_tsSezTitolo_('Segnalato dalla comunità', segn.length));
        segn.forEach(function (s, i) {
          P.push(_tsNotizia_({ titolo: s.titolo || s.Titolo, url: s.link || s.Link || s.url,
            fonte: s.autore ? 'segnalata da ' + s.autore : (s.ente || s.Ente) }, i === segn.length - 1));
        });
        P.push(_nl5VediTutti_(appUrl ? appUrl + '?goto=segnala' : '', 'Segnala anche tu un progetto'));
      }
    }
  } catch (e) { Logger.log('[dv5] segnalazioni: ' + e.message); }

  return P.join('');
}

/** Riquadro "Lavoro nella cultura" (stesso concorso a rotazione settimanale). */
function _dv5Lavoro_(appUrl) {
  try {
    if (typeof _digestBandoLavoroBlock_ !== 'function') return '';
    var b = _digestBandoLavoroBlock_(appUrl, { dati: true });
    if (!b || !b.titolo) return '';
    return _nl5Riquadro_('Lavoro nella cultura', _nl5t_(b.titolo, 200), b.link, _nl5h_(b.ente), 'Scade il ' + _nl5h_(b.scadFmt), 'Vai al concorso', '#E8ECF8') +
      _nl5VediTutti_(appUrl ? appUrl + '?goto=lavoro' : '', 'Tutti i concorsi in Lavoro cultura');
  } catch (e) { Logger.log('[dv5] lavoro: ' + e.message); return ''; }
}

/** Riquadro "Candidature Capitale della Cultura". */
function _dv5Capitale_(appUrl) {
  return _nl5Riquadro_('Capitali della cultura', 'Il tuo territorio può candidarsi', (appUrl || '') + '?goto=capitali',
    'Scadenze, percorsi e requisiti delle candidature italiane ed europee, raccolti nell’Osservatorio.', '', 'Scopri le candidature aperte', '#F3EFE8');
}

// --------------------------------------------------------------------------

// ============================================================================
// VESTE "TRAIETTORIE SOTTOTRACCIA" (2026-11) — SOLO digest lettori/profilati.
// Il Matrix (buildDigestMatrixHtmlV5_) e gli helper _nl5* restano invariati.
// ============================================================================

/** Testata: solo data + nome digest (font delle digest precedenti) + sottotitolo mix. */
function _tsTestata_(dataStr) {
  return '<tr><td class="nl5-pad" style="padding:28px 36px 0 36px;">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>' +
    '<td style="font-family:' + NL5.sans + ';font-size:10px;font-weight:700;letter-spacing:.2em;text-transform:uppercase;color:' + NL5.ink3 + ';">Osservatorio Culturale Sinopia</td>' +
    '<td align="right" style="font-family:' + NL5.sans + ';font-size:10px;font-weight:700;letter-spacing:.18em;text-transform:uppercase;color:' + NL5.accent + ';">' + _nl5h_(dataStr) + '</td></tr></table>' +
    '<div style="border-top:1px solid ' + NL5.rule + ';margin-top:11px;"></div>' +
    '<div style="font-family:' + NL5.serif + ';font-size:48px;line-height:1.0;font-weight:700;letter-spacing:-.02em;color:' + NL5.ink + ';margin-top:18px;">traiettorie<br><span style="font-style:italic;font-weight:500;color:' + NL5.accent + ';">sottotraccia</span></div>' +
    '<div style="font-family:' + NL5.sans + ';font-size:11px;line-height:1.5;letter-spacing:.14em;text-transform:uppercase;font-weight:700;color:' + NL5.ink3 + ';margin-top:14px;">Notizie &middot; Bandi &middot; Podcast della settimana</div>' +
    '<div style="border-top:3px solid ' + NL5.ink + ';margin-top:14px;"></div></td></tr>';
}

/** Invito alla rivista OCS news: marchio a parole, una frase, un link. */
function _tsOcsBox_(appUrl) {
  var url = (appUrl || 'https://sinopia.netlify.app/') + '?goto=giornale';
  return '<tr><td class="nl5-pad" style="padding:32px 36px 0 36px;">' +
    '<div style="border-top:1px solid ' + NL5.ink + ';padding-top:18px;font-family:' + NL5.sans + ';font-size:28px;line-height:1.1;font-weight:800;letter-spacing:-.03em;color:' + NL5.ink + ';">OCS <span style="color:' + NL5.accent + ';">news</span></div>' +
    '<div style="font-family:' + NL5.serif + ';font-size:22px;line-height:1.25;color:' + NL5.ink + ';margin-top:8px;">È uscito il numero di questa settimana</div>' +
    '<div style="font-family:' + NL5.sans + ';font-size:14px;line-height:1.6;color:' + NL5.ink2 + ';margin-top:6px;">Le notizie di cultura della settimana, ordinate per asse tematico: da sfogliare o scaricare in PDF.</div>' +
    '<div style="margin-top:14px;"><a href="' + _nl5h_(url) + '" style="display:inline-block;font-family:' + NL5.sans + ';font-size:14px;line-height:1.4;font-weight:600;color:' + NL5.accent + ';text-decoration:underline;">Sfoglia OCS news</a></div>' +
    '<div style="border-bottom:1px solid ' + NL5.rule + ';margin-top:22px;"></div></td></tr>';
}

/** Titolo di sezione (occhiello + filetto). Il conteggio, se passato (>0), è
 *  mostrato in coda in tono discreto — v4.57.3: prima era ignorato dai chiamanti. */
function _tsSezTitolo_(label, count) {
  var cnt = (count != null && Number(count) > 0)
    ? '<span style="font-weight:400;letter-spacing:0;color:' + NL5.ink3 + ';"> &middot; ' + Number(count) + '</span>'
    : '';
  return '<tr><td class="nl5-pad" style="padding:30px 36px 0 36px;">' +
    '<div style="font-family:' + NL5.sans + ';font-size:12px;font-weight:700;letter-spacing:.2em;text-transform:uppercase;color:' + NL5.ink + ';">' + _nl5h_(label) + cnt + '</div>' +
    '<div style="border-top:3px solid ' + NL5.ink + ';margin:8px 0 0;"></div></td></tr>';
}

/**
 * Rende email-safe un URL immagine di Google Drive: gli URL
 * drive.google.com/thumbnail|uc|file/d/ sono spesso bloccati da Gmail; la forma
 * lh3.googleusercontent.com/d/<id> si carica in modo affidabile. Gli URL esterni
 * (og:image delle fonti) restano invariati.
 */
function _tsDriveImg_(url) {
  url = String(url || '');
  var m = url.match(/drive\.google\.com\/(?:thumbnail\?id=|uc\?(?:export=view&)?id=|file\/d\/)([A-Za-z0-9_-]+)/);
  return m ? ('https://lh3.googleusercontent.com/d/' + m[1] + '=w600') : url;
}

/** La notizia della settimana (trend): foto (se disponibile) + trattamento tipografico. */
function _tsEvidenza_(n) {
  if (!n || !n.titolo) return '';
  var dt = (typeof _nl5Data_ === 'function') ? _nl5Data_(n.data) : null;
  var dataStr = dt ? (dt.g + ' ' + dt.m + ' ' + dt.anno) : String(n.data || '');
  var meta = (n.fonte ? _nl5h_(n.fonte) : '') + (dataStr ? ((n.fonte ? ' &middot; ' : '') + _nl5h_(dataStr)) : '');
  var img = (n.img && /^(https?:|data:)/i.test(String(n.img)))
    ? '<img src="' + _nl5h_(_tsDriveImg_(n.img)) + '" alt="" width="528" style="display:block;width:100%;max-width:528px;height:auto;border:0;margin:0 0 16px;">'
    : '';
  var leggi = /^https?:/i.test(n.url || '') ? '<div style="margin-top:12px;"><a href="' + _nl5h_(n.url) + '" style="font-family:' + NL5.sans + ';font-size:12px;font-weight:700;color:' + NL5.accent + ';text-decoration:none;">Leggi l\'articolo &rarr;</a></div>' : '';
  return '<tr><td class="nl5-pad" style="padding:30px 36px 0 36px;">' +
    '<div style="font-family:' + NL5.sans + ';font-size:10px;font-weight:700;letter-spacing:.2em;text-transform:uppercase;color:' + NL5.accent + ';">La notizia della settimana</div>' +
    '<div style="border-top:2px solid ' + NL5.accent + ';width:46px;margin:7px 0 15px;"></div>' +
    img +
    (meta ? '<div style="font-family:' + NL5.sans + ';font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:' + NL5.ink3 + ';margin-bottom:7px;">' + meta + '</div>' : '') +
    '<div style="font-family:' + NL5.serif + ';font-size:28px;line-height:1.12;font-weight:700;letter-spacing:-.01em;color:' + NL5.ink + ';"><a href="' + _nl5h_(n.url || '#') + '" style="color:' + NL5.ink + ';text-decoration:none;">' + _nl5h_(n.titolo) + '</a></div>' +
    (n.sommario ? '<p style="margin:10px 0 0;font-family:' + NL5.serif + ';font-size:14.5px;line-height:1.72;color:' + NL5.ink2 + ';">' + _nl5h_(String(n.sommario).slice(0, 240)) + '</p>' : '') +
    leggi +
    '<div style="border-bottom:1px solid ' + NL5.rule + ';margin-top:18px;"></div></td></tr>';
}

/**
 * Editoriale: APERTURA del numero (primo elemento), con foto a tutta colonna.
 * Occhiello, titolo in grazie grande, incipit, firma, richiamo all'Osservatorio.
 */
function _tsEditoriale_(edit, appUrl) {
  if (!edit || !edit.titolo) return '';
  var t = String(edit.testo || '').replace(/\s+/g, ' ').trim();
  var incipit = t.length > 340 ? t.slice(0, 339).replace(/\s+\S*$/, '') + '\u2026' : t;
  var url = (appUrl || 'https://sinopia.netlify.app/') + '?apri=editoriale';
  var hasFoto = edit.foto && /^(https?:|data:)/i.test(String(edit.foto));
  var foto = hasFoto
    ? '<tr><td class="nl5-pad" style="padding:22px 36px 0 36px;">' +
      '<img src="' + _nl5h_(_tsDriveImg_(edit.foto)) + '" alt="" width="528" style="display:block;width:100%;max-width:528px;height:auto;border:0;">' +
      '</td></tr>'
    : '';
  return foto +
    '<tr><td class="nl5-pad" style="padding:' + (hasFoto ? '18' : '28') + 'px 36px 0 36px;">' +
    '<div style="font-family:' + NL5.sans + ';font-size:10.5px;font-weight:700;letter-spacing:.2em;text-transform:uppercase;color:' + NL5.accent + ';">L\'approfondimento della settimana</div>' +
    '<div style="border-top:2px solid ' + NL5.accent + ';width:48px;margin:8px 0 15px;"></div>' +
    '<div style="font-family:' + NL5.serif + ';font-size:33px;line-height:1.08;font-weight:700;letter-spacing:-.02em;color:' + NL5.ink + ';">' +
      '<a href="' + _nl5h_(url) + '" style="color:' + NL5.ink + ';text-decoration:none;">' + _nl5h_(edit.titolo) + '</a></div>' +
    (incipit ? '<p style="margin:13px 0 0;font-family:' + NL5.serif + ';font-size:15px;line-height:1.74;color:' + NL5.ink2 + ';">' + _nl5h_(incipit) + '</p>' : '') +
    (edit.firma ? '<div style="font-family:' + NL5.sans + ';font-size:11px;font-weight:700;letter-spacing:.04em;color:' + NL5.ink3 + ';margin-top:12px;">' + _nl5h_(edit.firma) + '</div>' : '') +
    '<div style="margin-top:15px;"><a href="' + _nl5h_(url) + '" style="font-family:' + NL5.sans + ';font-size:12px;font-weight:700;color:' + NL5.accent + ';text-decoration:none;">Continua nell\'Osservatorio &rarr;</a></div>' +
    '<div style="border-bottom:2px solid ' + NL5.ink + ';margin-top:24px;"></div></td></tr>';
}

/** Blocco "notizie in breve" per un ambito: occhiello colore + righe compatte. */
function _tsNewsAmbito_(label, col, items, exUrl) {
  // v4.57.3 — escludi la notizia in evidenza SOLO se ha un URL con cui
  // identificarla: con exUrl vuoto il vecchio confronto scartava ogni voce
  // senza URL (tutte '' === '' → rimosse), svuotando il blocco.
  var vis = (items || []).filter(function (it) {
    if (!exUrl) return true;
    return (it.FonteURL || it.URL || it.link || '') !== exUrl;
  });
  if (!vis.length) return '';
  var rows = vis.map(function (it, i) {
    var url = it.FonteURL || it.URL || it.link || '#';
    var fonte = it.Fonte || it.fonte || '';
    return '<tr><td style="padding:13px 0;' + (i < vis.length - 1 ? 'border-bottom:1px solid ' + NL5.rule + ';' : '') + '">' +
      '<div style="font-family:' + NL5.serif + ';font-size:18px;line-height:1.26;margin:0 0 4px;"><a href="' + _nl5h_(url) + '" style="color:' + NL5.ink + ';text-decoration:none;">' + _nl5h_(it.Titolo || it.titolo || '') + '</a></div>' +
      (fonte ? '<div style="font-family:' + NL5.sans + ';font-size:11.5px;letter-spacing:.02em;color:' + NL5.ink3 + ';">' + _nl5h_(fonte) + '</div>' : '') +
      '</td></tr>';
  }).join('');
  return '<tr><td class="nl5-pad" style="padding:22px 36px 0 36px;">' +
    '<div style="margin-bottom:6px;"><span style="display:inline-block;background:' + col + ';color:#ffffff;font-family:' + NL5.sans + ';font-size:10px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;padding:5px 11px;">' + _nl5h_(label) + '</span></div>' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">' + rows + '</table></td></tr>';
}

/** Riga compatta del "mix" (bandi, media, norme): stessa veste delle notizie in breve. */
function _tsRigaMix_(opts, ultimo) {
  var url = opts.url || '#';
  var kicker = opts.kicker
    ? '<div style="font-family:' + NL5.sans + ';font-size:9px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:' + (opts.kickerCol || NL5.ink3) + ';margin:0 0 5px;">' +
      (opts.dot ? '<span style="display:inline-block;width:7px;height:7px;background:' + (opts.kickerCol || NL5.ink3) + ';vertical-align:middle;margin-right:7px;"></span>' : '') +
      _nl5h_(opts.kicker) + '</div>'
    : '';
  var meta = opts.meta
    ? '<div style="font-family:' + NL5.sans + ';font-size:11.5px;line-height:1.5;color:' + NL5.ink3 + ';margin-top:5px;">' + opts.meta + '</div>'
    : '';
  return '<tr><td class="nl5-pad" style="padding:0 36px;">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="' + (ultimo ? '' : 'border-bottom:1px solid ' + NL5.rule + ';') + '"><tr>' +
    '<td style="padding:14px 0;">' + kicker +
    '<div style="font-family:' + NL5.serif + ';font-size:18px;line-height:1.26;"><a href="' + _nl5h_(url) + '" style="color:' + NL5.ink + ';text-decoration:none;">' + _nl5h_(opts.titolo || '') + '</a></div>' +
    meta + '</td></tr></table></td></tr>';
}

/** Riga bando compatta (veste ts): niente blocco-data, scadenza inline nella meta. */
function _tsBando_(b, urgente, ultimo) {
  var titolo = b.titolo || b.Titolo || '(senza titolo)';
  var url = b.url || b.URL || b.link || '';
  var ente = b.ente || b.Ente || '';
  var dt = _nl5Data_(b.scadenza || b.Scadenza);
  var giorni = (b.giorni != null ? b.giorni : b.giorniAllaScadenza);
  var scad;
  if (dt) {
    var col = urgente ? NL5.accent : NL5.ink2;
    var quando = (urgente && giorni != null) ? (Number(giorni) <= 0 ? ' &middot; oggi' : ' &middot; tra ' + giorni + ' gg') : '';
    scad = '<b style="color:' + col + ';">Scade ' + dt.g + ' ' + dt.m + quando + '</b>';
  } else { scad = '<b style="color:' + NL5.ink2 + ';">Aperto</b>'; }
  var meta = (ente ? _nl5h_(ente) + ' &middot; ' : '') + scad;
  return _tsRigaMix_({ titolo: titolo, url: url, meta: meta }, ultimo);
}

/** Riga media compatta (veste ts): tipo come occhiello colorato, titolo serif. */
function _tsMedia_(tipo, colore, titolo, url, meta, ultimo) {
  var m = (meta || []).filter(function (x) { return x; }).map(_nl5h_).join(' &middot; ');
  return _tsRigaMix_({ titolo: titolo, url: url, kicker: tipo, kickerCol: colore, dot: true, meta: m }, ultimo);
}

/** Riga notizia/norma/segnalazione compatta (veste ts). */
function _tsNotizia_(n, ultimo) {
  var titolo = n.titolo || n.Titolo || '(senza titolo)';
  var url = n.url || n.URL || n.link || '';
  var parts = [];
  if (n.fonte || n.Fonte) parts.push(_nl5h_(n.fonte || n.Fonte));
  if (n.data || n.Data) parts.push(_nl5h_(n.data || n.Data));
  var meta = parts.join(' &middot; ');
  if (n.scadenza) meta += (meta ? ' &middot; ' : '') + '<b style="color:' + NL5.accent + ';">Scadenza ' + _nl5h_(n.scadenza) + '</b>';
  return _tsRigaMix_({ titolo: titolo, url: url, meta: meta }, ultimo);
}

/** Piede: logo OCS reale, invito al sito (senza freccia), disiscrizione GDPR. */
function _tsPiede_(appUrl, emailDest) {
  var sito = 'https://sinopia.netlify.app/', base = appUrl || sito;
  // Piede senza immagine (richiesta: foto solo su editoriale e notizia della
  // settimana): marchio testuale al posto del logo Drive, non affidabile in email.
  var logo = '<a href="' + sito + '" style="font-family:' + NL5.serif + ';font-size:23px;font-weight:700;letter-spacing:-.01em;color:' + NL5.ink + ';text-decoration:none;">Osservatorio Culturale <span style="font-style:italic;font-weight:500;color:' + NL5.accent + ';">Sinopia</span></a>';
  var unsub = '';
  if (emailDest && typeof _buildUnsubscribeUrl_ === 'function') { try { unsub = _buildUnsubscribeUrl_(emailDest); } catch (_) {} }
  var prefs = base + '#profilo-agenti';
  var links = '<a href="' + _nl5h_(prefs) + '" style="color:' + NL5.ink3 + ';text-decoration:none;">Modifica preferenze</a>' +
    (unsub ? '&nbsp;&nbsp;&middot;&nbsp;&nbsp;<a href="' + _nl5h_(unsub) + '" style="color:' + NL5.ink3 + ';text-decoration:none;">Disiscriviti</a>' : '') +
    '&nbsp;&nbsp;&middot;&nbsp;&nbsp;<a href="' + _nl5h_(base + '?goto=privacy') + '" style="color:' + NL5.ink3 + ';text-decoration:none;">Note legali e privacy</a>';
  return '<tr><td class="nl5-pad" style="padding:36px 36px 40px 36px;"><div style="border-top:2px solid ' + NL5.ink + ';padding-top:26px;text-align:center;">' +
    logo +
    '<div style="margin:18px auto 0;"><a href="' + _nl5h_(base) + '" style="font-family:' + NL5.sans + ';font-size:11px;font-weight:700;letter-spacing:.16em;text-transform:uppercase;color:' + NL5.ink + ';text-decoration:none;border-bottom:2px solid ' + NL5.accent + ';padding-bottom:4px;">Vai all\'Osservatorio Culturale</a></div>' +
    '<div style="max-width:320px;margin:24px auto 0;border-top:1px solid ' + NL5.rule + ';"></div>' +
    '<p style="margin:18px auto 0;max-width:400px;font-family:' + NL5.sans + ';font-size:11px;line-height:1.7;color:' + NL5.ink3 + ';"><b style="color:' + NL5.ink2 + ';">Traiettorie sottotraccia</b> è la newsletter dell\'Osservatorio Culturale Sinopia. Le notizie non sono riscritte: per ciascuna fa fede la fonte citata.</p>' +
    '<p style="margin:16px 0 0;font-family:' + NL5.sans + ';font-size:11px;line-height:1.7;color:#a8a299;">' + links + '</p>' +
    '<div style="margin-top:12px;font-family:' + NL5.sans + ';font-size:10.5px;color:#b7b0a6;">© Sinopia Srl unipersonale · Deruta (PG)</div>' +
    '</div></td></tr>';
}

// v4.57.3 — Memo PER-ESECUZIONE della foto "notizia della settimana".
// buildDigestHTMLV5_ gira una volta per destinatario (loop Coorte A in
// Digest_routing): senza cache, getTrendInEvidenza() e soprattutto
// _extractOgImage_() (fetch HTTP fino a ~12s) venivano richiamati per OGNI
// destinatario, con rischio di superare il limite di 6 minuti di GAS su coorti
// grandi. Questi oggetti vivono per tutta l'esecuzione (scope globale GAS) e si
// condividono fra le iterazioni del loop: al più un fetch per URL distinto.
var _TS_TREND_CACHE_;        // trend in evidenza (una volta per esecuzione)
var _TS_OG_CACHE_ = {};      // URL fonte -> imageUrl (anche i "miss", come stringa vuota)

function _tsTrendEvidenza_() {
  if (typeof _TS_TREND_CACHE_ !== 'undefined') return _TS_TREND_CACHE_;
  try { _TS_TREND_CACHE_ = (typeof getTrendInEvidenza === 'function') ? getTrendInEvidenza() : null; }
  catch (_) { _TS_TREND_CACHE_ = null; }
  return _TS_TREND_CACHE_;
}

function _tsOgImage_(url) {
  if (!url || typeof _extractOgImage_ !== 'function') return '';
  if (Object.prototype.hasOwnProperty.call(_TS_OG_CACHE_, url)) return _TS_OG_CACHE_[url];
  var out = '';
  try { var _oi = _extractOgImage_(url); if (_oi && _oi.imageUrl) out = _oi.imageUrl; } catch (_e) {}
  _TS_OG_CACHE_[url] = out;   // memoizza anche l'esito vuoto: niente re-fetch per destinatario
  return out;
}

// v4.65.3 — PARTI COMUNI DEL DIGEST. Bandi, podcast, video, libri, lavoro, capitale e
// inserto OCS news sono identici per tutti, ma venivano riletti dai fogli a ogni
// destinatario (10-20 secondi a email). L'invio a più destinatari accende questa
// memoria (_DV5_COMUNI_ = {}): si calcolano una volta sola per esecuzione. Spenta
// (null) altrove. Mai usarla per parti che dipendono dal destinatario.
var _DV5_COMUNI_ = null;
function _dv5Comune_(nome, appUrl, calcola) {
  if (!_DV5_COMUNI_) return calcola();
  var k = nome + '|' + appUrl;
  if (Object.prototype.hasOwnProperty.call(_DV5_COMUNI_, k)) return _DV5_COMUNI_[k];
  var v = calcola();            // se fallisce o è vuota non si memorizza: il prossimo riprova
  if (v) _DV5_COMUNI_[k] = v;
  return v;
}

// Digest dei profilati (sostituisce la resa di buildDigestHTML)
// --------------------------------------------------------------------------
function buildDigestHTMLV5_(items, dest, readerUrl, filterAmbiti) {
  var nome = dest ? String(dest.Nome || dest.nome || '').trim() : '';
  var emailDest = dest ? (dest.Email || dest.email || '') : '';
  var appUrl = readerUrl ? String(readerUrl).split('?')[0] : '';
  if (!appUrl) { try { appUrl = ScriptApp.getService().getUrl() || ''; } catch (_) {} }

  // dedup esatto + fuzzy (come il modello precedente)
  var visti = {};
  var lista = (items || []).filter(function (i) {
    var k = String(i.Titolo || i.titolo || '').trim().toLowerCase().replace(/\s+/g, ' ');
    if (!k || visti[k]) return false; visti[k] = true; return true;
  });
  if (typeof _dedupFuzzyByTitle_ === 'function') {
    lista = _dedupFuzzyByTitle_(lista.map(function (it) { return { titolo: it.Titolo || it.titolo || '', _o: it }; })).map(function (m) { return m._o; });
  }
  var scelti = (Array.isArray(filterAmbiti) && filterAmbiti.length)
    ? filterAmbiti.reduce(function (m, n) { m[Number(n)] = true; return m; }, {}) : null;
  var gruppi = { 1: [], 2: [], 3: [], 4: [], 5: [] };
  lista.forEach(function (i) { var a = Number(i.Ambito || i.ambito); if (gruppi[a] && (!scelti || scelti[a])) gruppi[a].push(i); });

  var edit = null;
  try { if (typeof getEditorialeSettimana_ === 'function') edit = _dv5Comune_('editoriale', '', getEditorialeSettimana_); } catch (_) {}
  if (edit && !edit.testo) edit = null;

  var totNews = 0, voci = [];
  for (var a = 1; a <= 5; a++) if (gruppi[a].length) { totNews += gruppi[a].length; voci.push(NL5_AMBITI[a].l + ' ' + gruppi[a].length); }

  var P = [];
  P.push(_nl5Apri_('traiettorie sottotraccia — Osservatorio Culturale Sinopia',
    (totNews ? totNews + ' notizie, più bandi e podcast della settimana' : 'La settimana della cultura in breve')));
  P.push(_tsTestata_(_dv5Oggi_()));

  // Editoriale con foto: PRIMO elemento del numero (v4.55.0)
  if (edit) P.push(_tsEditoriale_(edit, appUrl));

  // Lettori: invito al PDF personalizzato
  if (readerUrl) {
    P.push(_nl5Riga_('<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-top:1px solid ' + NL5.rule + ';border-bottom:1px solid ' + NL5.rule + ';"><tr>' +
      '<td style="padding:13px 0;font-family:' + NL5.sans + ';font-size:12.5px;line-height:1.5;color:' + NL5.ink2 + ';">Scegli gli articoli che ti interessano e scarica il tuo <b>PDF personalizzato</b>.</td>' +
      '<td align="right" style="padding:13px 0;white-space:nowrap;"><a href="' + _nl5h_(readerUrl) + '" style="font-family:' + NL5.sans + ';font-size:12.5px;font-weight:700;color:' + NL5.accent + ';text-decoration:none;">Apri il tuo digest &rarr;</a></td>' +
      '</tr></table>', 22, 0));
  }

  // La notizia della settimana (prima notizia del digest)
  var _tsFeat = null;
  for (var _fa = 1; _fa <= 5 && !_tsFeat; _fa++) if (gruppi[_fa].length) _tsFeat = gruppi[_fa][0];
  var _tsFeatUrl = '';
  if (_tsFeat) {
    _tsFeatUrl = _tsFeat.FonteURL || _tsFeat.URL || _tsFeat.link || '';
    // Foto della notizia della settimana: campo immagine dell'item, poi trend in
    // evidenza (og:image in cache), poi estrazione og:image dalla fonte. Mai Drive.
    var _tsFeatImg = _tsFeat.img || _tsFeat.Immagine || _tsFeat.immagine || _tsFeat.Img || _tsFeat.ogImage || '';
    if (!_tsFeatImg) {
      var _ev = _tsTrendEvidenza_();   // una sola lettura per esecuzione
      if (_ev && _ev.ogImage && (!_tsFeatUrl || _ev.url === _tsFeatUrl)) _tsFeatImg = _ev.ogImage;
    }
    if (!_tsFeatImg && _tsFeatUrl) _tsFeatImg = _tsOgImage_(_tsFeatUrl);  // un solo fetch per URL distinto
    P.push(_tsEvidenza_({ titolo: _tsFeat.Titolo || _tsFeat.titolo, url: _tsFeatUrl,
      sommario: _tsFeat.SommarioAI || _tsFeat.sommario, fonte: _tsFeat.Fonte || _tsFeat.fonte,
      data: _tsFeat.DataPubblicazione || _tsFeat.data, img: _tsFeatImg }));
  }

  // Le notizie in breve, per ambito (lista compatta; la notizia in evidenza è esclusa)
  if (totNews) {
    P.push(_tsSezTitolo_('Le notizie in breve', totNews));
    for (var _k = 1; _k <= 5; _k++) {
      if (!gruppi[_k].length) continue;
      P.push(_tsNewsAmbito_(NL5_AMBITI[_k].l, NL5_AMBITI[_k].c, gruppi[_k], _tsFeatUrl));
    }
    P.push(_nl5Riga_('<a href="' + _nl5h_((appUrl || 'https://sinopia.netlify.app/') + '?goto=news') + '" style="font-family:' + NL5.sans + ';font-size:12px;font-weight:700;color:' + NL5.accent + ';text-decoration:none;">Tutte le notizie sul sito &rarr;</a>', 14, 0));
  }

  // Il mix: bandi, norme, podcast/video/libri, community
  var extra = '';
  try { extra = _dv5Comune_('extra', appUrl, function () { return _dv5SezioniExtra_(appUrl, (typeof _digestMixCorrente_ === 'function') ? _digestMixCorrente_() : null); }); } catch (e) { Logger.log('[dv5] extra: ' + e.message); }
  P.push(extra);
  P.push(_dv5Comune_('lavoro', appUrl, function () { return _dv5Lavoro_(appUrl); }));
  P.push(_dv5Comune_('capitale', appUrl, function () { return _dv5Capitale_(appUrl); }));

  // L'inserto OCS news chiude il numero, appena prima del piede
  P.push(_dv5Comune_('ocs', appUrl, function () { return _tsOcsBox_(appUrl); }));

  // v4.56.0 — comunicazione speciale in fondo (se attiva per i digest)
  if (typeof _ocComSpecialeRiga_ === 'function') { try { P.push(_ocComSpecialeRiga_(emailDest, 'digest')); } catch (_cs) {} }
  P.push(_tsPiede_(appUrl, emailDest));
  P.push(_nl5Chiudi_());
  return P.join('');
}

/**
 * Prova grafica (?op=dgProva): digest dei profilati con le notizie reali di
 * oggi, inviato SOLO al titolare. Nessuna scrittura, nessun registro di invio.
 */
function dgProvaV5() {
  var dest = 's.straccini@gmail.com';
  var news = (typeof getNewsListV42 === 'function') ? (getNewsListV42(40) || []) : [];
  var items = news.slice(0, 12).map(function (n) {
    var amb = (typeof _ocAmbitoNum_ === 'function') ? _ocAmbitoNum_(n.ambito) : Number(n.ambito);
    return { Titolo: n.titolo, SommarioAI: n.sommario, Fonte: n.fonte, DataPubblicazione: n.data, FonteURL: n.link, Ambito: amb || 3 };
  });
  var appUrl = '';
  try { appUrl = ScriptApp.getService().getUrl() || ''; } catch (_) {}
  var html = buildDigestHTMLV5_(items, { Nome: 'Silvano', Email: dest }, '', []);
  MailApp.sendEmail({ to: dest, subject: '[PROVA grafica v5] Digest profilati', htmlBody: html, name: 'Osservatorio Culturale (PROVA)' });
  return { ok: true, inviataA: dest, notizie: items.length, caratteri: html.length };
}

// --------------------------------------------------------------------------
// Digest MuseMu Matrix (sostituisce la resa di _buildDigestSegmentatoHtml_)
// --------------------------------------------------------------------------
function buildDigestMatrixHtmlV5_(report, top3, bandiByDim, newsByDim, podcastByDim, email, agentItems) {
  report = report || {}; top3 = top3 || [];
  var museo = report.museumName || 'la tua struttura';
  var webUrl = '';
  try { webUrl = ScriptApp.getService().getUrl() || ''; } catch (_) {}

  var P = [];
  P.push(_nl5Apri_('Digest MuseMu Matrix — ' + museo, 'Le novità della settimana sulle 3 priorità di ' + museo));
  P.push(_nl5Testata_('MuseMu Matrix · ' + _dv5Oggi_(), _nl5h_(museo),
    'Il tuo digest personalizzato: notizie, bandi e risorse sulle tre dimensioni in cui la struttura ha più margine di crescita.' +
    (report.profileAssigned ? '<br>Profilo <b style="color:' + NL5.ink + ';">' + _nl5h_(report.profileAssigned) + '</b>' : '') +
    (report.syntheticScore ? ' · Punteggio sintetico <b style="color:' + NL5.cobalt + ';">' + _nl5h_(report.syntheticScore) + '/100</b>' : '')));

  // Le 3 priorità: tre colonne (impilate sul telefono)
  if (top3.length) {
    var celle = top3.map(function (o, i) {
      return '<td class="nl5-stack" width="33%" valign="top" style="width:33%;padding:14px ' + (i < top3.length - 1 ? '14px' : '0') + ' 14px 0;">' +
        '<div style="font-family:' + NL5.serif + ';font-size:30px;line-height:1;font-weight:700;color:' + NL5.cobalt + ';">' + (i + 1) + '</div>' +
        '<div style="font-family:' + NL5.sans + ';font-size:10.5px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:' + NL5.ink3 + ';margin-top:6px;">' + _nl5h_(o.dimensionCode) + ' · ' + _nl5h_(o.score) + '/100</div>' +
        '<div style="font-family:' + NL5.serif + ';font-size:16px;line-height:1.3;font-weight:700;color:' + NL5.ink + ';margin-top:4px;">' + _nl5h_(o.dimensionName) + '</div>' +
        '</td>';
    }).join('');
    P.push('<tr><td class="nl5-pad" style="padding:22px 36px 0 36px;">' +
      '<div style="border-top:2px solid ' + NL5.ink + ';padding-top:10px;font-family:' + NL5.sans + ';font-size:10.5px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;color:' + NL5.ink + ';">Le tue 3 priorità</div>' +
      '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-bottom:1px solid ' + NL5.rule2 + ';"><tr>' + celle + '</tr></table></td></tr>');
  }

  // Per dimensione: notizie, bandi, podcast/video
  top3.forEach(function (o) {
    var dim = o.dimensionCode;
    var bandi = (bandiByDim && bandiByDim[dim]) || [], news = (newsByDim && newsByDim[dim]) || [], pod = (podcastByDim && podcastByDim[dim]) || [];
    var tot = bandi.length + news.length + pod.length;
    if (!tot) return;
    P.push(_nl5Sezione_(dim + ' · ' + (o.dimensionName || ''), tot));
    // v4.45.0 — focus editoriale: prima le notizie, poi i bandi
    news.forEach(function (n, i) {
      P.push(_nl5Notizia_({ titolo: n.titolo, url: n.link, sommario: n.sommario, fonte: n.ente || n.fonte, data: n.data || n.scadenza, ambito: n.ambito },
        false, i === news.length - 1 && !bandi.length && !pod.length));
    });
    bandi.forEach(function (b, i) {
      P.push(_nl5Bando_({ titolo: b.titolo, link: b.link, ente: b.ente, scadenza: b.scadenza, giorni: b.giorni, ambito: b.ambito },
        b.giorni !== undefined && b.giorni !== null && b.giorni <= 7, i === bandi.length - 1 && !pod.length));
    });
    pod.forEach(function (p, i) {
      P.push(_nl5Media_('Ascolta', '#236D84', p.titolo || '', p.link || '', [p.ente || p.fonte, p.durata], i === pod.length - 1));
    });
  });

  // Altre segnalazioni degli agenti tematici, raggruppate per agente
  if (agentItems && agentItems.length) {
    P.push(_nl5Sezione_('Altre segnalazioni della settimana', agentItems.length));
    var gruppi = {}, ordine = [];
    agentItems.forEach(function (it) {
      var c = it.agentCodice || 'altro';
      if (!gruppi[c]) { gruppi[c] = { nome: it.agentNomeBreve || c, items: [] }; ordine.push(c); }
      gruppi[c].items.push(it);
    });
    ordine.forEach(function (c, gi) {
      var g = gruppi[c];
      g.items.forEach(function (it, i) {
        P.push(_nl5Media_(i === 0 ? g.nome : '', '#236D84', it.titolo || '', it.url || '', [it.fonte, it.data],
          gi === ordine.length - 1 && i === g.items.length - 1));
      });
    });
  }

  P.push(_dv5Capitale_(webUrl));
  P.push(_nl5Invito_('Misura i progressi della tua struttura:<br>rivedi il report o ricompila il questionario.',
    (webUrl || 'https://sinopia.netlify.app/') + '#matrix-landing', 'Apri il tuo MuseMu Matrix', webUrl || 'https://sinopia.netlify.app/', 'Apri l’Osservatorio'));
  P.push(_nl5Piede_(webUrl, 'Questa è la <b>digest personalizzata MuseMu Matrix</b> per ' + _nl5h_(museo) + ': la ricevi perché hai completato il questionario.',
    email || '', webUrl ? webUrl + '#profilo-agenti' : ''));
  P.push(_nl5Chiudi_());
  return P.join('');
}
