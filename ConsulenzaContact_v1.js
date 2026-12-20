/**
 * ============================================================================
 *  ConsulenzaContact_v1.js — Maschere Consulenza: Analisi bando + Contatti
 * ----------------------------------------------------------------------------
 *  v2 (2026-10-24) — su richiesta di Silvano.
 *  Ogni invio genera: (1) una notifica interna a sinopiaconsulting@gmail.com,
 *  (2) una email di conferma/ringraziamento al richiedente con i link in calce.
 *  Chiamate dal frontend via google.script.run.
 * ============================================================================
 */

var OC_PREBANDO_DEST = 'sinopiaconsulting@gmail.com';
var OC_LINK_WEBAPP   = 'https://sinopia.netlify.app';
var OC_LINK_SITO     = 'https://www.sinopiaconsulting.it';
var OC_LINK_LINKEDIN = 'https://www.linkedin.com/company/sinopiaconsulting/';

function _ocEmailValida_(e) { return !!e && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e); }

/** Firma con i link della web app e dei social (in calce alle conferme). */
function _ocFirmaConferma_() {
  return '\n\n--\nOsservatorio Culturale Sinopia\n'
    + 'Web app: ' + OC_LINK_WEBAPP + '\n'
    + 'Sito: ' + OC_LINK_SITO + '\n'
    + 'LinkedIn: ' + OC_LINK_LINKEDIN + '\n';
}

/** Email di conferma/presa in carico al richiedente. */
function _ocInviaConferma_(email, nome, oggettoRif) {
  try {
    if (!_ocEmailValida_(email)) return;
    var subj = 'Grazie: abbiamo preso in carico la tua richiesta';
    var body = 'Gentile ' + (nome || 'utente') + ',\n\n'
      + 'grazie per averci scritto' + (oggettoRif ? (' a proposito di: ' + oggettoRif) : '') + '.\n\n'
      + 'La tua richiesta e stata presa in carico e verra evasa nel piu breve tempo possibile. '
      + 'Ti risponderemo a questo indirizzo email.\n\n'
      // v4.55.0 PRIVACY — informativa breve (art. 13) nella conferma
      + 'I dati che ci hai inviato sono trattati da Sinopia Srl unipersonale (titolare) solo per rispondere '
      + 'alla tua richiesta e conservati per non oltre 12 mesi, salvo successivo rapporto professionale. '
      + 'Non sono usati per newsletter o proposte commerciali senza un tuo consenso distinto. '
      + 'Informativa completa: ' + OC_LINK_WEBAPP + ' (sezione Privacy).\n'
      + _ocFirmaConferma_();
    GmailApp.sendEmail(email, subj, body, { name: 'Osservatorio Culturale Sinopia' });
  } catch (e) { try { Logger.log('[conferma] err: ' + e.message); } catch (ee) {} }
}

/** ANALISI BANDO (pagina #page-analisi-bando). */
function inviaAnalisiBando(payload) {
  try {
    var p = payload || {};
    var ente      = String(p.ente || '').trim().substring(0, 200);
    var soggetto  = String(p.soggetto || '').trim().substring(0, 120);
    var email     = String(p.email || '').trim().substring(0, 160);
    var tel       = String(p.tel || '').trim().substring(0, 40);
    var bando     = String(p.bando || '').trim().substring(0, 200);
    var link      = String(p.link || '').trim().substring(0, 500);
    var tipologia = String(p.tipologia || '').trim().substring(0, 120);
    var note      = String(p.note || '').trim().substring(0, 1500);

    if (!ente)  return { ok: false, error: 'ente_mancante' };
    if (!bando) return { ok: false, error: 'bando_mancante' };
    if (!_ocEmailValida_(email)) return { ok: false, error: 'email_non_valida' };
    // v4.55.0 PRIVACY — limite anti-abuso: il modulo invia una email all'indirizzo inserito
    if (_rateLimited_('prebando_' + email.toLowerCase(), 3, 3600) || _rateLimited_('prebando_tot', 40, 3600)) return { ok: false, error: 'troppe_richieste' };
    if (!link || !/^https?:\/\//i.test(link)) return { ok: false, error: 'link_non_valido' };

    var subj = 'OCS - Analisi bando: ' + bando;
    var body = ''
      + 'Nuova richiesta di ANALISI BANDO (Osservatorio Culturale Sinopia).\n'
      + '----------------------------------------------------------------\n\n'
      + 'Soggetto / ente:   ' + ente + '\n'
      + 'Tipo soggetto:     ' + (soggetto || '(non indicato)') + '\n'
      + 'Email:             ' + email + '\n'
      + 'Telefono:          ' + (tel || '(non indicato)') + '\n'
      + 'Bando / avviso:    ' + bando + '\n'
      + 'Link del bando:    ' + link + '\n'
      + 'Tipologia:         ' + (tipologia || '(non indicata)') + '\n\n'
      + 'Note / richieste specifiche:\n' + (note || '(nessuna)') + '\n\n'
      + '----------------------------------------------------------------\n'
      + 'Rispondere a questa email raggiunge direttamente il richiedente.\n';
    GmailApp.sendEmail(OC_PREBANDO_DEST, subj, body, { name: 'Osservatorio Culturale Sinopia', replyTo: email });

    _ocInviaConferma_(email, ente, 'analisi del bando "' + bando + '"');
    try { Logger.log('[analisiBando] ' + ente + ' - ' + bando); } catch (e) {}
    return { ok: true };
  } catch (e) {
    try { Logger.log('[analisiBando] err: ' + e.message); } catch (ee) {}
    return { ok: false, error: e.message };
  }
}

/** CONTATTI (maschera dalla voce sidebar). */
function inviaContatto(payload) {
  try {
    var p = payload || {};
    var nome    = String(p.nome || '').trim().substring(0, 160);
    var email   = String(p.email || '').trim().substring(0, 160);
    var msg     = String(p.messaggio || '').trim().substring(0, 2000);
    var ente    = String(p.ente || '').trim().substring(0, 200);
    var tel     = String(p.tel || '').trim().substring(0, 40);
    var tipo    = String(p.tipo || '').trim().substring(0, 120);
    var oggetto = String(p.oggetto || '').trim().substring(0, 120);
    if (!_ocEmailValida_(email)) return { ok: false, error: 'email_non_valida' };
    if (!msg) return { ok: false, error: 'messaggio_vuoto' };
    // v4.55.0 PRIVACY — limite anti-abuso: il modulo invia una email all'indirizzo inserito
    if (_rateLimited_('contatto_' + email.toLowerCase(), 3, 3600) || _rateLimited_('contatto_tot', 40, 3600)) return { ok: false, error: 'troppe_richieste' };

    var subj = 'OCS - Contatto dal sito' + (nome ? (' - ' + nome) : '');
    var body = ''
      + 'Nuovo messaggio dalla maschera Contatti (Osservatorio Culturale Sinopia).\n'
      + '----------------------------------------------------------------\n\n'
      + 'Nome:        ' + (nome || '(non indicato)') + '\n'
      + 'Ente:        ' + (ente || '(non indicato)') + '\n'
      + 'Tipo:        ' + (tipo || '(non indicato)') + '\n'
      + 'Telefono:    ' + (tel || '(non indicato)') + '\n'
      + 'Oggetto:     ' + (oggetto || '(non indicato)') + '\n'
      + 'Email:       ' + email + '\n\n'
      + 'Messaggio:\n' + msg + '\n\n'
      + '----------------------------------------------------------------\n'
      + 'Rispondere a questa email raggiunge direttamente il mittente.\n';
    GmailApp.sendEmail(OC_PREBANDO_DEST, subj, body, { name: 'Osservatorio Culturale Sinopia', replyTo: email });

    _ocInviaConferma_(email, nome, null);
    try { Logger.log('[contatto] ' + _ocMaschera_(email)); } catch (e) {}
    return { ok: true };
  } catch (e) {
    try { Logger.log('[contatto] err: ' + e.message); } catch (ee) {}
    return { ok: false, error: e.message };
  }
}

/** Legacy: wizard "pre-bando" overlay (mantenuto per compatibilita). */
function inviaRichiestaPreBando(payload) {
  try {
    var p = payload || {};
    var bando = String(p.bando || '').trim().substring(0, 300);
    var email = String(p.email || '').trim().substring(0, 160);
    if (!bando) return { ok: false, error: 'bando_mancante' };
    if (!_ocEmailValida_(email)) return { ok: false, error: 'email_non_valida' };
    return inviaAnalisiBando({
      ente: String(p.ente || p.soggetto || 'n/d'), soggetto: p.soggetto, email: email,
      bando: bando, link: 'https://n-d.invalid/', tipologia: p.tipologia, note: p.note
    });
  } catch (e) { return { ok: false, error: e.message }; }
}
