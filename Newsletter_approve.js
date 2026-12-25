/**
 * ================================================================
 * SINOPIA · Newsletter Approve — handler approvazione newsletter via link Telegram
 * ----------------------------------------------------------------
 * v4.18.39 (audit 2026-05-14): rinominato da Server_v44_doGet_patch.gs.
 * La "patch di innesto" descritta storicamente è GIÀ stata applicata
 * nel doGet di Codice.js (ramo `params.approveNl && params.t`).
 *
 * Funzioni esportate (chiamate da Codice.js doGet):
 *   _renderApproveNewsletterPage_(draftId, token)  → HTML pagina conferma
 *   _executeApproveNewsletter_(draftId, token)     → esegue invio dopo conferma admin
 *
 * Helper privati:
 *   _approvePage_(inner)                            → guscio comune (PagineServizio.js)
 *   _hEsc_(s)                                       → escape HTML
 * ================================================================
 */

/**
 * Genera la pagina di conferma approvazione quando si apre il link
 * arrivato via Telegram. L'utente deve essere admin e il token deve
 * corrispondere a quello della bozza.
 */
function _renderApproveNewsletterPage_(draftId, token) {
  var email = '';
  try { email = Session.getActiveUser().getEmail() || ''; } catch(e) { email = ''; }

  // v4.24.8 — NIENTE gate su Session.getActiveUser(): su deploy ANONIMO e' SEMPRE vuoto
  // e bloccava chiunque ("Accesso richiesto"), admin compreso. L'autorizzazione e' il
  // possesso dell'authToken segreto per-bozza (inviato solo in chat Telegram admin),
  // verificato sotto — stesso pattern magic-link del resto dell'app.
  // email resta solo a scopo display ("Approvato da"), se per caso disponibile.

  // Carica draft
  var draft = null;
  try {
    var json = PropertiesService.getScriptProperties().getProperty('OC_NL_DRAFT_' + draftId);
    if (json) draft = JSON.parse(json);
  } catch(e) {}
  if (!draft) {
    return _approvePage_(
      '<h1>Bozza non trovata</h1>' +
      '<div class="err">La bozza <code>' + _hEsc_(draftId) + '</code> non esiste o è scaduta.</div>');
  }
  if (!draft.authToken || draft.authToken !== token) {
    return _approvePage_(
      '<h1>Token non valido</h1>' +
      '<div class="err">Il link di approvazione non è valido o è già stato usato.</div>');
  }
  if (draft.stato === 'inviato') {
    return _approvePage_(
      '<h1>Già inviata</h1>' +
      '<div class="ok">Questa newsletter è già stata inviata a ' + (draft.sentTo||0) + ' destinatari.</div>');
  }

  // v4.24.13 FIX — Il vecchio <form action=""> faceva submit all'URL transitorio
  // dell'iframe googleusercontent: confirm=1 NON tornava mai a doGet, l'invio non
  // partiva e lo stato restava "in_attesa_approvazione" (= "si blocca").
  // Un LINK ASSOLUTO con target="_top" naviga il top frame su /exec (consentito
  // dalla sandbox con user-activation — stesso pattern del magic-link).
  var _webUrl = '';
  try {
    // QA 19/08 — stesso difetto: il pulsante ricostruiva /dev.
    _webUrl = (typeof ADMTK_PROD_URL === 'string' && ADMTK_PROD_URL)
            ? ADMTK_PROD_URL
            : (ScriptApp.getService().getUrl() || '');
  } catch(eU) { _webUrl = ''; }
  var _confirmUrl = _webUrl + '?approveNl=' + encodeURIComponent(draftId) +
                    '&t=' + encodeURIComponent(token) + '&confirm=1';
  var _confirmLink = '<a class="ocs-btn" target="_top" rel="noopener" href="' + _hEsc_(_confirmUrl) + '">✉️ Invia adesso</a>';

  // v4.54.0 — SICUREZZA EDITORIALE: avviso se l'editoriale non è approvato.
  // Negli invii viene incluso solo l'editoriale approvato: qui l'admin conferma
  // sapendo che, se non lo approva prima, la newsletter parte SENZA editoriale.
  var _edWarn = '';
  try {
    if (typeof _ed_statoCorrente_ === 'function') {
      var _edSt = _ed_statoCorrente_();
      if (_edSt.bozza) {
        _edWarn = '<div class="warn">⚠ <b>Editoriale della settimana NON approvato</b>' +
          (_edSt.esiste && _edSt.titolo ? ' (bozza: «' + _hEsc_(_edSt.titolo) + '»)' : '') + '.<br>' +
          'Se confermi l\'invio così, la newsletter parte <b>senza editoriale</b>. ' +
          'Per includerlo, approvalo prima dal pannello admin (Impostazioni → Digest → Approfondimento → Approva), poi torna qui.</div>';
      }
    }
  } catch (_) {}

  // Pagina di conferma: richiede click per confermare (evita invio per preview)
  var cnf = (draft.bandiUrgenti||[]).length + (draft.bandiRecenti||[]).length;
  var body =
    '<h1>Autorizza invio newsletter</h1>' +
    '<div class="box">' +
      '<b>Soggetto:</b> ' + _hEsc_(draft.soggetto||'') + '<br>' +
      '<b>ID bozza:</b> <code>' + _hEsc_(draft.id||'') + '</code><br>' +
      '<b>Contenuti:</b> ' + cnf + ' bandi · ' +
        ((draft.news||[]).length) + ' news · ' +
        ((draft.podcast||[]).length) + ' podcast' +
    '</div>' +
    _edWarn +
    '<p>Stai per autorizzare l\'invio della newsletter a tutti gli iscritti attivi della MailingList.</p>' +
    '<p class="meta">Richiesto da: ' + _hEsc_(draft.autore||'—') + ' · Approvato da: ' + _hEsc_(email || 'link Telegram autorizzato') + '</p>' +
    _confirmLink;

  return _approvePage_(body);
}

/**
 * Esegue l'invio quando l'admin ha cliccato "Invia adesso" (confirm=1).
 * Richiamata da doGet() quando params.approveNl && params.t && params.confirm.
 */
function _executeApproveNewsletter_(draftId, token) {
  var res = adminConfirmSendWithToken(draftId, token);
  // v4.24.14 — Gia inviata (doppio caricamento del link): pagina amichevole, nessun nuovo invio
  if (res && res.ok && res.alreadySent) {
    return _approvePage_(
      '<h1>Già inviata ✓</h1>' +
      '<div class="ok">Questa newsletter risulta già inviata a <b>' + (res.sent || 0) + '</b> destinatari' +
      (res.sentAt ? ' il ' + _hEsc_(String(res.sentAt).substring(0, 16).replace('T', ' ')) : '') +
      '. Nessun nuovo invio è stato eseguito.</div>');
  }
  if (res && res.error === 'invio_in_corso') {
    return _approvePage_(
      '<h1>Invio in corso…</h1>' +
      '<div class="box">La conferma è già stata ricevuta e l\'invio sta procedendo. Controlla lo Storico invii tra qualche istante.</div>');
  }
  if (!res || !res.ok) {
    return _approvePage_(
      '<h1>Errore invio</h1>' +
      '<div class="err">' + _hEsc_(res && res.error || 'errore_sconosciuto') + '</div>');
  }
  var msg = 'Newsletter inviata con successo a <b>' + (res.sent||0) + '</b> destinatari.';
  if (res.errors && res.errors.length) {
    msg += ' (' + res.errors.length + ' errori — vedi log)';
  }
  // v4.24.14 — Warning di persistenza visibili (invio riuscito, stato da sistemare)
  var warnHtml = (res.warn && res.warn.length)
    ? '<div class="err" style="margin-top:10px">⚠️ Nota: ' + _hEsc_(res.warn.join(' · ')) + '</div>'
    : '';
  return _approvePage_('<h1>Invio completato</h1><div class="ok">' + msg + '</div>' + warnHtml);
}

function _approvePage_(inner) {
  return _ocGuscio_(inner);
}

function _hEsc_(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}