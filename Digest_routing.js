/**
 * ============================================================================
 *  Digest_routing.gs — Digest a 2 coorti (v4.18.49 · 2026-05-15)
 * ----------------------------------------------------------------------------
 *  Sistema di invio digest segmentato:
 *
 *    COORTE A — "Generalisti"
 *      Destinatari: MailingList (foglio MailingList, Attivo=true)
 *                   AND NOT presenti nella coorte B
 *      Layout:      buildDigestHTML standard (5 ambiti, top news+bandi+podcast)
 *      Subject:     "Osservatorio Culturale · Digest del [data]"
 *
 *    COORTE B — "Lead caldi" (sessione attiva + identificazione esplicita)
 *      Destinatari: Sessioni_v1 (lead con email · NOT revoked)
 *                   UNION RichiestePrenotazione (email · stato_followup IN [nuovo,caldo,contattato])
 *                   dedup per email lowercase
 *      Layout 1:    Se ha Matrix completato → generateDigestForUser (Matrix_digest.js)
 *                   → digest personalizzato sulle 3 dimensioni-gap del museo
 *      Layout 2:    Se ha solo prenotazione con tematica → buildTematicDigest
 *                   → digest focalizzato sulla tematica di interesse
 *      Layout 3:    Fallback → buildDigestHTML standard
 *      Subject:     "Sinopia · [bandi tema X] per il tuo museo"
 *
 *  Hook CRM:
 *    Per ogni lead caldo riceve digest → crm_recordEvent_(email, 'digest_sent', +1pt)
 *    Se lead supera 30pt → notifica Telegram via _tgSend_
 *
 *  Endpoint pubblici:
 *    sendDigestAuto2coorti()       → cron lunedì 07:00 (sostituisce sendDigestAuto)
 *    _getDigestRecipientsByCohort_() → admin preview: chi riceverà cosa
 *    previewDigestPerEmail(email)  → admin: anteprima digest HTML per email specifica
 *
 *  Note backward-compat:
 *    sendDigestAuto() (Codice.js) resta ATTIVO. La nuova logica può essere
 *    abilitata cambiando il trigger oppure chiamando sendDigestAuto2coorti
 *    manualmente. Setup trigger dedicato: setupDigestRoutingTrigger().
 * ============================================================================
 */

var DIGEST_LOG_COORTE = 'DigestLog'; // foglio esistente, riusa

/**
 * v4.18.67 — Determina il segmento digest basandosi sulla source della sessione.
 * Segmento 'matrix': riceve digest personalizzato su gap D1-D10 / tematica sondaggio.
 * Segmento 'ordinario': riceve digest generico settimanale.
 * @param {string} source - valore della colonna source in Sessioni_v1
 * @return {string} 'matrix' | 'ordinario'
 */
function _getDigestSegmento_(source) {
  if (!source) return 'ordinario';
  var s = String(source).toLowerCase();
  if (s === 'matrix' || s.indexOf('sondaggio_') === 0) return 'matrix';
  return 'ordinario';
}

/**
 * Costruisce le 2 coorti dei destinatari.
 *
 * @return {Object} { ok, generalisti: [{email,nome,token?}], leadCaldi: [{email,nome,source,responseId?,tematica?,leadScore?}] }
 */
function _getDigestRecipientsByCohort_() {
  try {
    var ss = (typeof getMainSS === 'function') ? getMainSS() : SpreadsheetApp.getActiveSpreadsheet();
    var allEmails = {}; // email lowercase → cohort + meta
    var coorteB = {};   // email → {email, nome, source, responseId, tematica, leadScore}

    // === A) Lead da Sessioni_v1 (chi ha completato Matrix o prenotato consulenza) ===
    var shS = ss.getSheetByName('Sessioni_v1');
    if (shS && shS.getLastRow() > 1) {
      var sVals = shS.getDataRange().getValues();
      var sHead = sVals[0];
      var iEmail = sHead.indexOf('email'), iSrc = sHead.indexOf('source'),
          iMxC = sHead.indexOf('matrix_completato'), iRev = sHead.indexOf('revoked');
      for (var r = 1; r < sVals.length; r++) {
        var em = String(sVals[r][iEmail] || '').trim().toLowerCase();
        if (!em) continue;
        if (sVals[r][iRev] === true || String(sVals[r][iRev]).toLowerCase() === 'true') continue;
        if (coorteB[em]) continue; // già aggiunto da fonte precedente
        var _src = String(sVals[r][iSrc] || '');
        coorteB[em] = {
          email: em,
          nome: '',
          source: _src,
          segmento: _getDigestSegmento_(_src),
          matrixCompletato: sVals[r][iMxC] === true || String(sVals[r][iMxC]).toLowerCase() === 'true',
          responseId: null,
          tematica: null,
          leadScore: 0
        };
        allEmails[em] = 'B';
      }
    }

    // === B) Lead da RichiestePrenotazione (aggiunge tematica + arricchimento) ===
    var shP = ss.getSheetByName('RichiestePrenotazione');
    if (shP && shP.getLastRow() > 1) {
      var pVals = shP.getDataRange().getValues();
      var pHead = pVals[0];
      var iEmailP = pHead.indexOf('email'), iTemP = pHead.indexOf('tematica_codice'),
          iMusP = pHead.indexOf('museo_nome'), iStaP = pHead.indexOf('stato_followup');
      for (var rp = 1; rp < pVals.length; rp++) {
        var emP = String(pVals[rp][iEmailP] || '').trim().toLowerCase();
        if (!emP) continue;
        // Filtra solo stati attivi
        var stato = String(pVals[rp][iStaP] || 'nuovo').toLowerCase();
        if (stato === 'archiviato' || stato === 'rifiutato') continue;

        if (coorteB[emP]) {
          // Arricchisci: aggiungi tematica e museo se mancano
          if (!coorteB[emP].tematica) coorteB[emP].tematica = String(pVals[rp][iTemP] || '');
          if (!coorteB[emP].nome && pVals[rp][iMusP]) coorteB[emP].nome = String(pVals[rp][iMusP]);
        } else {
          coorteB[emP] = {
            email: emP,
            nome: String(pVals[rp][iMusP] || ''),
            source: 'prenotazione',
            segmento: _getDigestSegmento_('prenotazione'),
            matrixCompletato: false,
            responseId: null,
            tematica: String(pVals[rp][iTemP] || ''),
            leadScore: 0
          };
          allEmails[emP] = 'B';
        }
      }
    }

    // === C) Per ogni lead in coorte B, recupera responseId da ContactsMatrix ===
    var shC = ss.getSheetByName('ContactsMatrix');
    if (shC && shC.getLastRow() > 1) {
      var cVals = shC.getDataRange().getValues();
      var cHead = cVals[0];
      var iEmailC = cHead.indexOf('email'), iRespId = cHead.indexOf('response_id');
      for (var rc = cVals.length - 1; rc >= 1; rc--) {
        var emC = String(cVals[rc][iEmailC] || '').trim().toLowerCase();
        if (!emC || !coorteB[emC]) continue;
        if (coorteB[emC].responseId) continue; // già impostato (prendiamo il più recente)
        coorteB[emC].responseId = String(cVals[rc][iRespId] || '');
        coorteB[emC].matrixCompletato = true;
      }
    }

    // === C-bis) v4.34 (opzione B) — AGGIUNGI i compilatori Matrix senza sessione ===
    // Prima l'invio del martedì partiva SOLO da Sessioni_v1/RichiestePrenotazione:
    // chi aveva compilato il questionario ma la cui sessione era scaduta/assente
    // non riceveva mai il digest personalizzato. Ora entra in coorte B anche il
    // compilatore Matrix opt-in (rispetta OptInMatrix del foglio Utenti se c'è).
    if (shC && shC.getLastRow() > 1) {
      var optMatrix = {};
      try {
        if (typeof _getUtentiPerOptIn_ === 'function') {
          _getUtentiPerOptIn_('matrix').forEach(function(u){ optMatrix[u.email] = true; });
        }
      } catch(_){}
      var hasUtentiOpt = Object.keys(optMatrix).length > 0;
      var cVals2 = shC.getDataRange().getValues();
      var cHead2 = cVals2[0];
      var iEmC2 = cHead2.indexOf('email'), iRid2 = cHead2.indexOf('response_id');
      var aggiuntiMatrix = 0;
      for (var rc2 = cVals2.length - 1; rc2 >= 1; rc2--) {
        var emC2 = String(cVals2[rc2][iEmC2] || '').trim().toLowerCase();
        var rid2 = String(cVals2[rc2][iRid2] || '').trim();
        if (!emC2 || !rid2) continue;
        if (coorteB[emC2]) continue;                    // già presente
        if (hasUtentiOpt && !optMatrix[emC2]) continue; // rispetta opt-in quando c'è la tabella
        coorteB[emC2] = {
          email: emC2, nome: '', source: 'matrix_contact',
          segmento: 'matrix', matrixCompletato: true,
          responseId: rid2, tematica: null, leadScore: 0
        };
        allEmails[emC2] = 'B';
        aggiuntiMatrix++;
      }
      if (aggiuntiMatrix) Logger.log('[coorti] +' + aggiuntiMatrix + ' compilatori Matrix senza sessione (opzione B)');
    }

    // === D) Lead score CRM (se modulo presente) ===
    if (typeof crm_getLeadScore_ === 'function') {
      Object.keys(coorteB).forEach(function(em){
        try { var ls = crm_getLeadScore_(em); coorteB[em].leadScore = (ls && ls.score) ? Number(ls.score) : 0; } catch(_){}
      });
    }

    // === D-bis) v4.55.0 PRIVACY — contenuti profilati solo con consenso ===
    // Storici (ingresso prima di OC_PRIVACY_CUTOFF): invariati finché non scelgono dalla
    // pagina preferenze (o fino a OC_REGOLARIZZA_SCADENZA, se fissata). Nuovi ingressi:
    // serve il consenso esplicito alla profilazione. Chi esce da B, se iscritto alla
    // newsletter, riceve il digest generalista (coorte A).
    var esclusiConsenso = 0;
    if (typeof _ocAmmessoProfilato_ === 'function') {
      var _dataIngresso = {};
      [['Sessioni_v1', 'email', 'created_at'], ['RichiestePrenotazione', 'email', 'timestamp'], ['ContactsMatrix', 'email', 'consent_timestamp']].forEach(function(cfg){
        try {
          var shX = ss.getSheetByName(cfg[0]);
          if (!shX || shX.getLastRow() < 2) return;
          var vX = shX.getDataRange().getValues(), hX = vX[0];
          var iEx = hX.indexOf(cfg[1]), iDx = hX.indexOf(cfg[2]);
          if (iEx < 0 || iDx < 0) return;
          for (var rx = 1; rx < vX.length; rx++) {
            var ex = String(vX[rx][iEx] || '').trim().toLowerCase();
            if (!ex || !coorteB[ex]) continue;
            var dx = vX[rx][iDx] ? new Date(vX[rx][iDx]) : null;
            if (!dx || isNaN(dx.getTime())) continue;
            if (!_dataIngresso[ex] || dx < _dataIngresso[ex]) _dataIngresso[ex] = dx;   // primo ingresso
          }
        } catch(_eDx) {}
      });
      Object.keys(coorteB).forEach(function(k){
        if (!_ocAmmessoProfilato_(k, _dataIngresso[k] || null)) { delete coorteB[k]; delete allEmails[k]; esclusiConsenso++; }
      });
    }

    // === E) Coorte A — MailingList ESCLUSI quelli già in B ===
    var generalisti = [];
    var shM = ss.getSheetByName(SH.MAILING || 'MailingList');
    if (shM && shM.getLastRow() > 1) {
      var mVals = shM.getDataRange().getValues();
      var mHead = mVals[0];
      var iEmM = mHead.indexOf('Email'), iNomeM = mHead.indexOf('Nome'),
          iAttM = mHead.indexOf('Attivo');
      for (var rm = 1; rm < mVals.length; rm++) {
        var emM = String(mVals[rm][iEmM] || '').trim().toLowerCase();
        if (!emM) continue;
        var attivo = mVals[rm][iAttM] === true || String(mVals[rm][iAttM]).toLowerCase() === 'true';
        if (!attivo) continue;
        if (allEmails[emM] === 'B') continue; // già in coorte B, skip per evitare doppio invio
        generalisti.push({
          email: emM,
          nome: String(mVals[rm][iNomeM] || '')
        });
        allEmails[emM] = 'A';
      }
    }

    // v4.24 — Arricchisci i generalisti con gli ambiti di interesse.
    // Fonte PRIMARIA: foglio ProfiliPro (interessi_dimensioni, scritto da setAmbitoInteresse/saveProfilo,
    // = ciò che il lettore sceglie nei chip dell'area). FALLBACK: ContactsMatrix.preferences_json.dimensioni.
    try {
      var dimsByEmail = {};
      // 1) ProfiliPro (sorgente dei chip dell'area)
      try {
        var ppName = (typeof PROFILO_PRO_SHEET !== 'undefined') ? PROFILO_PRO_SHEET : 'ProfiliPro';
        var shPP = ss.getSheetByName(ppName);
        if (shPP && shPP.getLastRow() > 1) {
          var ppVals = shPP.getDataRange().getValues();
          var ppH = ppVals[0];
          var iPpEm = ppH.indexOf('email'), iPpInt = ppH.indexOf('interessi_dimensioni');
          if (iPpEm >= 0 && iPpInt >= 0) {
            for (var rpp = 1; rpp < ppVals.length; rpp++) {
              var emPp = String(ppVals[rpp][iPpEm] || '').trim().toLowerCase();
              if (emPp && ppVals[rpp][iPpInt]) dimsByEmail[emPp] = ppVals[rpp][iPpInt];
            }
          }
        }
      } catch(ePP) { Logger.log('enrich ProfiliPro: ' + ePP.message); }
      // 2) ContactsMatrix (fallback, non sovrascrive ProfiliPro)
      try {
        var shCpref = ss.getSheetByName('ContactsMatrix');
        if (shCpref && shCpref.getLastRow() > 1) {
          var cpVals = shCpref.getDataRange().getValues();
          var cpH = cpVals[0];
          var iCpEm = cpH.indexOf('email'), iCpPref = cpH.indexOf('preferences_json');
          if (iCpEm >= 0 && iCpPref >= 0) {
            for (var rcp = 1; rcp < cpVals.length; rcp++) {
              var emCp = String(cpVals[rcp][iCpEm] || '').trim().toLowerCase();
              if (!emCp || dimsByEmail[emCp]) continue;
              var prefObj = {};
              try { prefObj = cpVals[rcp][iCpPref] ? JSON.parse(cpVals[rcp][iCpPref]) : {}; } catch(_){}
              if (prefObj && prefObj.dimensioni) dimsByEmail[emCp] = (Array.isArray(prefObj.dimensioni) ? prefObj.dimensioni.join(',') : prefObj.dimensioni);
            }
          }
        }
      } catch(eCM) { Logger.log('enrich ContactsMatrix: ' + eCM.message); }
      // 3) Applica agli ambiti del generalista
      generalisti.forEach(function(g){
        var dimsG = dimsByEmail[String(g.email).toLowerCase()];
        g.ambiti = (dimsG && typeof ambitiFromDims === 'function') ? ambitiFromDims(dimsG) : [];
      });
    } catch(ePref) { Logger.log('coorte A ambiti enrich: ' + ePref.message); }

    // v4.28.65 GDPR — chi ha chiesto la disiscrizione esce da ENTRAMBE le coorti,
    // qualunque sia la sorgente (Sessioni, RichiestePrenotazione, ContactsMatrix,
    // MailingList): prima prenotazioni e compilatori Matrix rientravano ogni martedì.
    var esclusiDisiscritti = 0;
    if (typeof _ocEDisiscritto_ === 'function') {
      Object.keys(coorteB).forEach(function(k){ if (_ocEDisiscritto_(k)) { delete coorteB[k]; esclusiDisiscritti++; } });
      generalisti = generalisti.filter(function(g){ var d = _ocEDisiscritto_(g.email) || (typeof _ocNegaNewsletter_ === 'function' && _ocNegaNewsletter_(g.email)); if (d) esclusiDisiscritti++; return !d; });
    }

    var leadCaldi = Object.keys(coorteB).map(function(k){ return coorteB[k]; });

    return {
      ok: true,
      generalisti: generalisti,
      leadCaldi: leadCaldi,
      counts: {
        generalisti: generalisti.length,
        leadCaldi: leadCaldi.length,
        leadConMatrix: leadCaldi.filter(function(l){ return l.matrixCompletato && l.responseId; }).length,
        leadConTematica: leadCaldi.filter(function(l){ return l.tematica && !l.matrixCompletato; }).length,
        hotLeads: leadCaldi.filter(function(l){ return (l.leadScore || 0) >= 30; }).length,
        esclusiDisiscritti: esclusiDisiscritti
      }
    };
  } catch(e) {
    Logger.log('getDigestRecipientsByCohort errore: ' + e.message);
    return { ok:false, error: e.message };
  }
}

/**
 * v4.18.49 — Send digest auto a 2 coorti. Sostituisce semanticamente sendDigestAuto
 * per il flusso settimanale. Cron: lunedì 07:00.
 *
 * @param {Object} [opts] {dryRun: bool, onlyGeneralisti: bool, onlyLead: bool}
 * @return {Object} riepilogo esecuzione
 */
function sendDigestAuto2coorti(opts) {
  opts = opts || {};
  // v4.55.0 PRIVACY — prima un anonimo SENZA token poteva far partire l'invio di massa.
  // Ora passano solo: admin (token), editor GAS/proprietario, chiamata fidata, trigger reale.
  if (!_ocSoloInterno_(opts.token) && !_ocDaTrigger_(opts)) return _ocVietato_('sendDigestAuto2coorti');
  return _sendDigestAuto2coorti_(opts);
}

function _sendDigestAuto2coorti_(opts) {
  opts = opts || {};
  var t0 = new Date().getTime();
  try {
    // v4.24 — Lock anti-concurrent: impedisce invio simultaneo con sendAgentEmails
    var lock = LockService.getScriptLock();
    if (!lock.tryLock(5000)) {
      Logger.log('[sendDigestAuto2coorti] Altro invio in corso (lock attivo), riprova tra qualche minuto');
      return { ok: false, error: 'Altro invio email in corso. Riprova tra qualche minuto.' };
    }

    // 0. Quota check — evita errori a catena se quota quasi esaurita
    var remainingQuota = MailApp.getRemainingDailyQuota();
    if (remainingQuota < 10) {
      Logger.log('[QUOTA] Solo ' + remainingQuota + ' email rimaste, skip invio digest');
      return { ok: false, error: 'Quota email insufficiente (' + remainingQuota + ' rimaste)' };
    }

    // v4.54.0 — SICUREZZA EDITORIALE: invio automatico. Se l'editoriale della
    // settimana non è approvato NON viene incluso (il builder usa solo l'approvato);
    // qui avvisiamo l'admin (non bloccante, deduplicato per settimana).
    try {
      if (typeof _ed_statoCorrente_ === 'function' && _ed_statoCorrente_().bozza
          && typeof _ed_alertNonApprovato_ === 'function') {
        _ed_alertNonApprovato_('digest');
      }
    } catch (_) {}

    // 1. Carica items inclusi nel digest dal foglio Items
    var ss = (typeof getMainSS === 'function') ? getMainSS() : SpreadsheetApp.getActiveSpreadsheet();
    var sh = ss.getSheetByName(SH.ITEMS || 'Items');
    var rows = sh.getDataRange().getValues();
    var h = rows[0];
    var idCol = h.indexOf('ID'), digCol = h.indexOf('InclusiNelDigest'), archCol = h.indexOf('Archiviato');
    var itemIds = [];
    for (var i = 1; i < rows.length; i++) {
      if (rows[i][idCol] && rows[i][digCol] && !rows[i][archCol]) itemIds.push(rows[i][idCol]);
    }
    // v4.20.x — Niente news incluse: NON saltare tutto. Coorte A e lead tematici/fallback
    // richiedono news (vengono saltati), ma i lead MATRIX hanno contenuti propri
    // (bandi/news/podcast per dimensione) e devono partire comunque.
    var hasItems = itemIds.length > 0;
    var items = hasItems ? getItemsByIds(itemIds) : [];
    // v4.27.48 — ANTI-RIPETIZIONE coorte 'generalista': via le news già uscite
    // (registro DigestInviati, condiviso con la newsletter draft admin).
    if (typeof ddFilterNotSent === 'function' && items.length) {
      var _preDD = items.length;
      items = ddFilterNotSent('generalista', 'news', items);
      if (items.length < _preDD) Logger.log('[DIGEST] dedup registro: ' + (_preDD - items.length) + ' item già usciti esclusi');
      hasItems = items.length > 0;
    }
    // v4.28.68 — SUPERVISIONE: le news di registrati (coorte A) e profilati (tematici
    // e fallback) passano dallo stesso controllo dei singoli contenuti
    if (typeof _pertControllaDigest_ === 'function' && items.length) {
      var _preSup = items.length;
      items = _pertControllaDigest_(items, opts.onlyLead ? 'profilati' : 'registrati', 'news');
      if (items.length < _preSup) Logger.log('[DIGEST] supervisione: ' + (_preSup - items.length) + ' news escluse (pertinenza/revisione)');
      hasItems = items.length > 0;
    }
    // v4.27.59 — max 2 contenuti per fonte (eleganza editoriale)
    if (typeof ddCapPerFonte === 'function' && items.length) {
      var _preCap = items.length;
      items = ddCapPerFonte(items, 2);
      if (items.length < _preCap) Logger.log('[DIGEST] cap per fonte: ' + (_preCap - items.length) + ' item oltre i 2 per testata esclusi');
      hasItems = items.length > 0;
    }
    // v4.28.33 — IL DIGEST NON È FATTO SOLO DI NEWS. Finora l'invio ai lettori
    // era subordinato a hasItems, cioè alla presenza di NEWS: con zero news il
    // digest non partiva, anche quando bandi, norme, podcast, video, libri e
    // segnalazioni avevano contenuto da mostrare. Da qui il "non crea il mix".
    // Ora si guarda a TUTTO il contenuto disponibile: il digest parte se c'è
    // qualcosa da dire, indipendentemente dalla sezione che lo fornisce.
    var _sezioniExtraVuote = true;
    try {
      if (typeof digestSezioniStato === 'function') {
        var _st = digestSezioniStato();
        ['bandi', 'norme', 'podcast', 'video', 'libri', 'segnalazioni'].forEach(function (k) {
          if (_st[k] && _st[k].righe > 0) _sezioniExtraVuote = false;
        });
      }
    } catch (_eSez) { Logger.log('[DIGEST] stato sezioni: ' + _eSez.message); }
    var hasContenuto = hasItems || !_sezioniExtraVuote;
    if (!hasItems && hasContenuto) {
      Logger.log('sendDigestAuto2coorti: nessuna NEWS, ma le altre sezioni hanno contenuto — il digest parte comunque.');
    }
    if (!hasContenuto) Logger.log('sendDigestAuto2coorti: nessun contenuto in nessuna sezione — invio solo digest Matrix personalizzati.');

    // 2. Recipients per coorte
    var rec = _getDigestRecipientsByCohort_();
    if (!rec.ok) return { ok:false, error: rec.error };

    var _coorteBEmailsSent = {}; // v4.25: traccia email inviate per escludere da agenti

    var report = {
      ok: true,
      dryRun: !!opts.dryRun,
      timestamp: new Date().toISOString(),
      items: items.length,
      generalisti_inviati: 0,
      generalisti_errori: 0,
      leadCaldi_inviati: 0,
      leadCaldi_errori: 0,
      leadCaldi_personalizzati_matrix: 0,
      leadCaldi_tematici: 0,
      leadCaldi_fallback: 0,
      hot_alerts: 0,
      saltatiPerQuota: 0,
      // v4.65.3 — ripresa dell'invio: quanti restano, quanti l'avevano già ricevuto
      leadCaldi_destinatari: rec.leadCaldi.length,
      leadCaldi_giaServiti: 0,
      leadCaldi_restano: 0,
      registroGuasto: false
    };
    var _tempo = function () { return (typeof ocTempoRimanenteMs === 'function') ? ocTempoRimanenteMs() : 330000 - (new Date().getTime() - t0); };
    // v4.28.65 — quota email controllata a OGNI invio (prima solo all'inizio):
    // a quota finita gli invii successivi fallivano uno a uno come "errori".
    // Ora ci si ferma in modo pulito e il conteggio dei saltati è nel report;
    // rilanciando l'invio il giorno dopo, il dedup evita doppioni a chi l'ha già ricevuta.
    var _quotaFinita = false;
    function _quotaEsaurita_() {
      if (_quotaFinita) return true;
      try { if (MailApp.getRemainingDailyQuota() < 2) _quotaFinita = true; } catch(_q) {}
      return _quotaFinita;
    }

    var baseUrl = ScriptApp.getService().getUrl();
    var subjGen = 'Osservatorio Culturale · Digest del ' + Utilities.formatDate(new Date(), 'Europe/Rome', 'd MMM yyyy');

    // v4.34 (P5) — MITTENTE UFFICIALE: prima i digest a 2 coorti partivano
    // dall'indirizzo dell'esecutore (s.straccini). Ora, se l'alias verificato è
    // disponibile, partono da sinopiaconsulting come la newsletter generalista.
    var _fromAlias = '';
    try {
      var _mitt = (typeof OC_MITTENTE_UFFICIALE !== 'undefined') ? OC_MITTENTE_UFFICIALE : 'sinopiaconsulting@gmail.com';
      var _aliases = GmailApp.getAliases() || [];
      if (_aliases.indexOf(_mitt) >= 0) _fromAlias = _mitt;
      else Logger.log('[coorti] alias ' + _mitt + ' non verificato: invio dal mittente predefinito');
    } catch(_e) { Logger.log('[coorti] getAliases: ' + (_e && _e.message)); }

    // 3. INVIO COORTE A (generalisti) — solo se ci sono news da mandare
    if (!opts.onlyLead && hasContenuto) {
      rec.generalisti.forEach(function(dest){
        if (opts.dryRun) { report.generalisti_inviati++; return; }
        try {
          if (_digestWasRecentlySent_(dest.email)) { Logger.log('[DIGEST] Skip (dedup): ' + dest.email); return; }
          if (_quotaEsaurita_()) { report.saltatiPerQuota++; return; }
          var token = null;
          try { token = _getOrCreateToken_(dest.email); } catch(_) {}
          var readerUrl = token ? (baseUrl + '?reader=1&t=' + token) : null;
          if (token) try { _saveDigestForToken(token, itemIds, [], []); } catch(_){}
          var html = buildDigestHTML(items, { Nome: dest.nome, Email: dest.email }, readerUrl, dest.ambiti || []);
          var _optA = { htmlBody: html, name: 'Sinopia · Osservatorio Culturale', replyTo: 'sinopiaconsulting@gmail.com' };
          if (_fromAlias) _optA.from = _fromAlias;
          GmailApp.sendEmail(dest.email, subjGen, 'Visualizza in HTML.', _optA);
          _digestMarkSent_(dest.email, 'coorti');
          report.generalisti_inviati++;
          Utilities.sleep(300);
        } catch(e) {
          Logger.log('Errore invio generalista ' + dest.email + ': ' + e.message);
          report.generalisti_errori++;
        }
      });
    }

    // 4. INVIO COORTE B (lead caldi)
    // v4.24 — Coorte B si invia il MARTEDÌ via sendDigestProfilatiMartedi().
    // Lunedì: solo Coorte A. Per forzare entrambi nello stesso giorno: opts.forceCoorteB = true.
    if (!opts.onlyGeneralisti && (opts.onlyLead || opts.forceCoorteB)) {
      // v4.46.7 — regola nuova (DigestComposer_v1.js) dietro l'interruttore OC_DC_INVIO:
      // chi non ha un digest composto (tempo finito, meno di 10 contenuti) riceve quello di prima
      // v4.65.3 — chi ha già ricevuto si toglie PRIMA di comporre, con una sola lettura
      // del registro (prima il foglio veniva riletto per ogni destinatario).
      var _daServire = rec.leadCaldi;
      if (!opts.dryRun) {
        var _recenti = _digestInviatiRecenti_();
        _daServire = rec.leadCaldi.filter(function(l){ return !_recenti[String(l.email || '').toLowerCase().trim()]; });
        report.leadCaldi_giaServiti = rec.leadCaldi.length - _daServire.length;
        _DV5_COMUNI_ = {};   // sezioni uguali per tutti: calcolate una volta sola
      }
      var _dcPronti = null, _dcValutati = {};
      if (!opts.dryRun && _daServire.length && typeof _dcInvioAttivo_ === 'function' && _dcInvioAttivo_()) {
        try { _dcPronti = _dcPreparaInvio_(_daServire, Math.max(20000, Math.min(150000, _tempo() - 120000)), _dcValutati); report.leadCaldi_regolaNuova_composti = Object.keys(_dcPronti).length; }
        catch (_dcErr) { Logger.log('[DIGEST] compositore: ' + _dcErr.message + ' → digest di prima per tutti'); _dcPronti = null; }
        // nessuno esaminato in tempo: digest di prima, così il giro avanza comunque
        if (_dcPronti && !Object.keys(_dcValutati).length) _dcPronti = null;
      }
      var _ferma = false, _piuLenta = 0, _tPrec = 0;   // ms dell'email più lenta di questa tappa
      _daServire.forEach(function(lead){
        if (opts.dryRun) {
          if (lead.matrixCompletato && lead.responseId) report.leadCaldi_personalizzati_matrix++;
          else if (lead.tematica) report.leadCaldi_tematici++;
          else report.leadCaldi_fallback++;
          report.leadCaldi_inviati++;
          return;
        }
        try {
          // v4.65.3 — ci si ferma PRIMA del limite di 6 minuti: chi resta lo riceve
          // al giro dell'ora dopo (_digestProfilatiRiprendi_).
          if (_tPrec) _piuLenta = Math.max(_piuLenta, Date.now() - _tPrec);
          _tPrec = Date.now();
          if (!_ferma && _tempo() < Math.max(OC_DIGEST_MARGINE_MS, _piuLenta + 10000)) _ferma = true;
          if (_ferma) { report.leadCaldi_restano++; return; }
          if (_quotaEsaurita_()) { report.saltatiPerQuota++; report.leadCaldi_restano++; return; }
          var html, subject;
          var _emL = String(lead.email || '').trim().toLowerCase();
          if (_dcPronti && !_dcValutati[_emL]) { report.leadCaldi_restano++; return; }
          var _dc = _dcPronti && _dcPronti[_emL];
          if (_dc) {
            html = _dc.html;
            subject = _dc.oggetto || subjGen;
            report.leadCaldi_regolaNuova = (report.leadCaldi_regolaNuova || 0) + 1;
          }
          if (!html && lead.matrixCompletato && lead.responseId && typeof generateDigestForUser === 'function') {
            // Layout 1: digest personalizzato Matrix + contenuti agenti (v4.25: unificato)
            // v4.27.48 — markSent: l'invio è immediato qui sotto → registra i contenuti (coorte matrix)
            var res = generateDigestForUser(lead.email, lead.responseId, { save:false, markSent: !opts.dryRun, includeAgentContent: !!opts.includeAgentContent });
            if (res && res.ok && res.html) {
              html = res.html;
              subject = 'Sinopia · Il tuo digest personalizzato sui contenuti del tuo museo';
              report.leadCaldi_personalizzati_matrix++;
            }
          }
          // Senza Matrix e senza news non c'è nulla da inviare a questo lead
          if (!html && !hasContenuto) { Logger.log('[DIGEST] Skip lead senza contenuto ne Matrix: ' + lead.email); return; }
          if (!html && lead.tematica) {
            // Layout 2: digest tematico — v4.34 (P4): buildTematicDigest ora
            // ritorna '' se NON trova contenuti davvero pertinenti alla tematica.
            // In quel caso NON si spaccia un'email generica per tematica: si cade
            // sul layout standard qui sotto (contenuto onesto, oggetto generico).
            var _htmlTem = buildTematicDigest(items, lead.tematica, lead);
            if (_htmlTem) {
              html = _htmlTem;
              subject = 'Sinopia · ' + items.length + ' contenuti su ' + (lead.tematica || 'tematica') + ' per ' + (lead.nome || 'il tuo museo');
              report.leadCaldi_tematici++;
            }
          }
          if (!html) {
            // Layout 3: fallback standard
            html = buildDigestHTML(items, { Nome: lead.nome, Email: lead.email }, null);
            subject = subjGen;
            report.leadCaldi_fallback++;
          }
          var _optB = { htmlBody: html, name: 'Sinopia · Osservatorio Culturale', replyTo: 'sinopiaconsulting@gmail.com' };
          if (_fromAlias) _optB.from = _fromAlias;
          // comporre può essere lento: si ricontrolla il tempo subito prima di spedire
          if (_tempo() < 10000) { _ferma = true; report.leadCaldi_restano++; return; }
          GmailApp.sendEmail(lead.email, subject, 'Visualizza in HTML.', _optB);
          // Se l'invio non si può registrare ci si ferma: riprendendo, partirebbe un doppione.
          if (!_digestMarkSent_(lead.email, 'coorti', true)) { _ferma = true; report.registroGuasto = true; }
          // v4.46.7 — i contenuti della regola nuova non si riusano negli invii successivi
          if (_dc && typeof ddMarkSent === 'function') ddMarkSent(_dc.coorte, _dc.gruppi);
          _coorteBEmailsSent[lead.email] = true; // v4.25
          report.leadCaldi_inviati++;

          // CRM scoring +1pt digest_sent
          if (typeof crm_recordEvent_ === 'function') {
            try { crm_recordEvent_(lead.email, 'digest_sent', 1, { cohort: 'B' }); } catch(_){}
          }

          // Telegram alert hot lead (score≥30 dopo questo evento)
          if ((lead.leadScore || 0) + 1 >= 30 && typeof _tgSend_ === 'function') {
            try {
              _tgSend_('🔥 *Lead caldo Sinopia* (score ' + ((lead.leadScore || 0) + 1) + ')\n'
                + '• Email: `' + String(lead.email).replace(/^(.).*(@.*)$/, '$1***$2') + '`\n' // v4.28.65 PRIVACY — niente email in chiaro su Telegram (regola v4.23)
                + (lead.nome ? '• Museo: ' + lead.nome + '\n' : '')
                + (lead.tematica ? '• Tematica: ' + lead.tematica + '\n' : '')
                + 'Ha appena ricevuto digest. Pronto a essere ricontattato.');
              report.hot_alerts++;
            } catch(_){}
          }
          Utilities.sleep(300);
        } catch(e) {
          Logger.log('Errore invio lead ' + lead.email + ': ' + e.message);
          report.leadCaldi_errori++;
        }
      });
      _DV5_COMUNI_ = null;
    }
    // v4.65.3 — a giro incompleto le news restano selezionate: servono a chi manca
    var _incompleto = report.leadCaldi_restano > 0;
    report.incompleto = _incompleto;

    // 5. Reset flag InclusiNelDigest sui items inviati
    if (!opts.dryRun && !_incompleto) {
      for (var ri = 1; ri < rows.length; ri++) {
        if (itemIds.indexOf(rows[ri][idCol]) >= 0) sh.getRange(ri+1, digCol+1).setValue(false);
      }
    }
    // v4.27.48 — registra nel registro DigestInviati le news uscite:
    // coorte 'generalista' se le ha ricevute la coorte A; coorte 'profilati'
    // se sono finite nei layout tematico/fallback dei lead.
    if (!opts.dryRun && !_incompleto && typeof ddMarkSent === 'function' && items.length) {
      try {
        if (report.generalisti_inviati > 0) ddMarkSent('generalista', { news: items });
        if (opts.newsGiaUscite || (report.leadCaldi_tematici + report.leadCaldi_fallback) > 0) ddMarkSent('profilati', { news: items });
      } catch(eDD) { Logger.log('[DIGEST] registro non aggiornato: ' + eDD.message); }
    }

    // 6. Log esecuzione su DigestLog
    try {
      var shLog = ss.getSheetByName(SH.LOG || 'DigestLog');
      if (shLog) {
        var totale = report.generalisti_inviati + report.leadCaldi_inviati;
        var coorteDesc = 'A:' + report.generalisti_inviati + ' B:' + report.leadCaldi_inviati
          + ' (mx:' + report.leadCaldi_personalizzati_matrix + ' tm:' + report.leadCaldi_tematici + ' fb:' + report.leadCaldi_fallback + ')';
        shLog.appendRow([
          'D' + Date.now(),
          new Date(),
          items.length,
          coorteDesc,
          opts.dryRun ? 'dry-run' : (_incompleto ? 'parziale: restano ' + report.leadCaldi_restano : 'inviato')
        ]);
      }
    } catch(eLog) { Logger.log('Log digest fallito: ' + eLog.message); }

    report.duration_ms = new Date().getTime() - t0;
    report._coorteBEmails = Object.keys(_coorteBEmailsSent); // v4.25: per esclusione agenti
    Logger.log('sendDigestAuto2coorti completato in ' + report.duration_ms + 'ms: ' + JSON.stringify(report));
    try { lock.releaseLock(); } catch(_){}
    return report;
  } catch(e) {
    Logger.log('sendDigestAuto2coorti FATAL: ' + e.message);
    try { lock.releaseLock(); } catch(_){}
    return { ok:false, error: e.message };
  }
}

/**
 * v4.18.49 — Costruisce un digest HTML focalizzato su una tematica specifica.
 * Filtra gli items che matchano keyword della tematica e li presenta con CTA personalizzata.
 *
 * @param {Array} items - tutti gli items disponibili (filtrabili)
 * @param {string} tematica - codice tematica (T1-T9 o ALTRO o PRE_BANDO)
 * @param {Object} lead - {email, nome (= museo), responseId?, tematica}
 * @return {string} HTML
 */
function buildTematicDigest(items, tematica, lead) {
  var lead2 = lead || {};
  var nomeMuseo = lead2.nome || 'il tuo museo';
  var tematicaUpper = String(tematica || '').toUpperCase();

  // Mappa tematica → keyword di matching
  var KW = {
    'T1': ['identità','identitaria','narrazione','heritage','branding','storia'],
    'T2': ['inclusione','accessibil','disabilit','etr','lis','caa','autismo'],
    'T3': ['mostra','collezione','allestimento','catalogo'],
    'T4': ['comunità','welfare','partecipa','giovani','quartiere'],
    'T5': ['digital','ai ','tecnolog','virtual','app','smart'],
    'T6': ['educazione','didattica','scuole','workshop'],
    'T7': ['turismo','dmc','borgo','heritage'],
    'T8': ['sostenibilità','dnsh','finanza','rendicontazione'],
    'T9': ['ricerca','accademia','università'],
    'PRE_BANDO': ['bando','avviso','pnrr','fesr','contributo','finanziamento']
  };
  var kws = KW[tematicaUpper] || [];
  function _norm(s){ return String(s||'').toLowerCase(); }
  var matched = items.filter(function(it){
    var hay = _norm(it.Titolo) + ' ' + _norm(it.SommarioAI) + ' ' + _norm(it.SommarioEditato);
    return kws.some(function(k){ return hay.indexOf(_norm(k)) >= 0; });
  });
  // v4.34 (P4) — niente più "primi 8 qualsiasi": se non ci sono news pertinenti
  // si prosegue solo se ci sono BANDI pertinenti (calcolati sotto); altrimenti la
  // funzione ritorna '' e il chiamante manda il digest standard, senza promettere
  // una pertinenza tematica inesistente.
  var _newsPertinenti = matched.length;
  // v4.24 — Dedup fuzzy: rimuove contenuti con titoli troppo simili
  if (typeof _dedupFuzzyByTitle_ === 'function') {
    var _mapped = matched.map(function(it) { return { titolo: it.Titolo || it.titolo || '', _orig: it }; });
    _mapped = _dedupFuzzyByTitle_(_mapped);
    matched = _mapped.map(function(m) { return m._orig; });
  }

  var appUrl = '';
  try { appUrl = PropertiesService.getScriptProperties().getProperty('OC_APP_PUBLIC_URL') || ScriptApp.getService().getUrl() || ''; } catch(_){}

  var html = ''
    + '<!doctype html><html><head><meta charset="utf-8"></head>'
    + '<body style="margin:0;padding:0;background:#F1E6D6;font-family:Georgia,serif;color:#3A2818">'
    + '<table width="100%" cellpadding="0" cellspacing="0" style="background:#F1E6D6;padding:32px 0">'
    + '<tr><td align="center">'
    + '<table width="600" cellpadding="0" cellspacing="0" style="background:#fff;border:1px solid #D4BFA0;border-radius:12px;overflow:hidden">'
    // Header
    + '<tr><td style="background:#F1E6D6;border-bottom:1px solid #D4BFA0;padding:24px 28px">'
    + '<div style="font-family:Georgia,serif;font-style:italic;font-size:28px;font-weight:500;color:#8B3A1F">Sinopia</div>'
    + '<div style="font-family:Arial,sans-serif;font-size:10.5px;letter-spacing:.18em;text-transform:uppercase;color:#5C4332;margin-top:4px">Osservatorio Culturale</div>'
    + '</td></tr>'
    // Subject body
    + '<tr><td style="padding:28px">'
    + '<h1 style="font-family:Georgia,serif;font-weight:500;font-size:20px;line-height:1.3;color:#3A2818;margin:0 0 14px">'
    + matched.length + ' contenuti su <em style="color:#8B3A1F">' + _escapeHtml_(tematica || 'la tua tematica') + '</em> per ' + _escapeHtml_(nomeMuseo)
    + '</h1>'
    + '<p style="font-size:14px;line-height:1.6;color:#5C4332;margin:0 0 22px">Hai espresso interesse per <b>' + _escapeHtml_(tematica) + '</b>. Ecco i contenuti più recenti dell\'Osservatorio Sinopia su questa tematica.</p>';

  // v4.20 — Sezione bandi filtrati per interesse
  var kwRegex = kws.length > 0 ? new RegExp(kws.map(function(k){ return k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }).join('|'), 'i') : null;
  var bandiHtml = '';
  try {
    var shBandi = (typeof getSheetRadar === 'function') ? getSheetRadar() : null;
    if (shBandi && shBandi.getLastRow() > 1 && kwRegex) {
      var bVals = shBandi.getDataRange().getValues();
      var bHead = bVals[0].map(function(h){ return String(h||'').trim(); });
      var bTit = _findCol_(bHead, ['Titolo','TITOLO']);
      var bEnte = _findCol_(bHead, ['Ente','ENTE']);
      var bScad = _findCol_(bHead, ['Scadenza','SCADENZA']);
      var bLink = _findCol_(bHead, ['UrlBando','URL_BANDO','Link','URL']);
      var bStato = _findCol_(bHead, ['StatoRecord','Stato']);
      var bSett = _findCol_(bHead, ['Settore','SETTORE','Ambito']);
      var oggi = new Date(); oggi.setHours(0,0,0,0);
      var bandiMatch = [];
      for (var bi = 1; bi < bVals.length && bandiMatch.length < 5; bi++) {
        if (bStato >= 0 && String(bVals[bi][bStato]||'').toLowerCase() === 'archiviato') continue;
        var scadB = bScad >= 0 ? bVals[bi][bScad] : null;
        var scadDate = (scadB instanceof Date) ? scadB : (scadB ? new Date(scadB) : null);
        if (scadDate && !isNaN(scadDate.getTime()) && scadDate < oggi) continue;
        var bText = String(bVals[bi][bTit]||'') + ' ' + String(bVals[bi][bSett>=0?bSett:0]||'');
        if (kwRegex.test(bText.toLowerCase())) {
          bandiMatch.push({
            titolo: bTit >= 0 ? String(bVals[bi][bTit]||'') : '',
            ente: bEnte >= 0 ? String(bVals[bi][bEnte]||'') : '',
            scadenza: scadDate ? Utilities.formatDate(scadDate, 'Europe/Rome', 'dd/MM/yyyy') : '',
            link: bLink >= 0 ? String(bVals[bi][bLink]||'') : ''
          });
        }
      }
      // v4.24 — Dedup fuzzy sui bandi tematici
      if (typeof _dedupFuzzyByTitle_ === 'function') {
        bandiMatch = _dedupFuzzyByTitle_(bandiMatch);
      }
      if (bandiMatch.length > 0) {
        bandiHtml = '<div style="margin-bottom:20px"><div style="font-size:16px;font-weight:700;color:#935851;margin-bottom:10px">Bandi per te</div>';
        bandiMatch.forEach(function(b) {
          bandiHtml += '<div style="padding:10px 0;border-bottom:1px solid #E5E5E7">'
            + '<div style="font-size:14px;font-weight:600"><a href="' + (b.link||'#') + '" style="color:#1A1815;text-decoration:none">' + b.titolo + '</a></div>'
            + '<div style="font-size:12px;color:#888;margin-top:3px">' + b.ente + (b.scadenza ? ' · Scad. ' + b.scadenza : '') + '</div>'
            + '</div>';
        });
        bandiHtml += '</div>';
      }
    }
  } catch(eBandi) { Logger.log('buildTematicDigest bandi: ' + (eBandi && eBandi.message)); }

  // v4.34 (P4) — GUARDIA DI ONESTÀ: né news né bandi pertinenti alla tematica →
  // non inviare un'email tematica finta. Il chiamante userà il digest standard.
  if (_newsPertinenti === 0 && !bandiHtml) {
    Logger.log('[buildTematicDigest] nessun contenuto pertinente a "' + tematica + '": salto il layout tematico');
    return '';
  }

  // Bandi section (before news)
  html += bandiHtml;

  // Lista items
  html += '<div>';
  matched.slice(0, 10).forEach(function(it){
    html += '<div style="border-top:1px solid #E5E1D8;padding:14px 0">'
      + '<div style="font-family:Georgia,serif;font-size:15.5px;font-weight:600;color:#3A2818;margin-bottom:4px">' + _escapeHtml_(it.Titolo || '') + '</div>'
      + (it.SommarioAI ? '<div style="font-size:13px;color:#5C4332;line-height:1.5;margin-bottom:6px">' + _escapeHtml_(String(it.SommarioAI).substring(0,220)) + '…</div>' : '')
      + (it.FonteURL ? '<a href="' + _escapeHtml_(it.FonteURL) + '" style="font-family:Arial,sans-serif;font-size:11.5px;color:#8B3A1F;text-decoration:none;font-weight:600">Leggi su ' + _escapeHtml_(it.Fonte || 'fonte') + ' →</a>' : '')
      + '</div>';
  });
  html += '</div>';

  // CTA finale
  html += '<table cellpadding="0" cellspacing="0" style="margin:24px auto 0"><tr><td style="background:#8B3A1F;border-radius:8px">'
    + '<a href="' + appUrl + '" style="display:inline-block;padding:12px 28px;color:#fff;text-decoration:none;font-family:Arial,sans-serif;font-size:14px;font-weight:600">Apri la tua area Sinopia →</a>'
    + '</td></tr></table>';

  // v4.24 — Footer: tipo digest esplicito + unsubscribe + modifica preferenze
  html += '<p style="font-size:11px;color:#8B5E2B;line-height:1.5;margin:24px 0 0;padding-top:14px;border-top:1px solid #E5E1D8;text-align:center;font-style:italic">'
    + 'Questa è una <strong>digest tematica</strong> su <em>' + _escapeHtml_(tematica) + '</em>.<br>'
    + 'Ricevi questo digest perché hai richiesto una consulenza su ' + _escapeHtml_(tematica) + '.</p>';

  // v4.20 — CTA Candidature Capitale della Cultura
  html += (typeof _digestCapitaleCta_ === 'function') ? _digestCapitaleCta_(appUrl || '') : '';

  // v4.18.54 — Footer unsubscribe link
  if (lead2.email && typeof _digestUnsubFooter_ === 'function') {
    html += _digestUnsubFooter_(lead2.email, { style: 'tematic' });
  }
  // v4.24 — Link modifica preferenze
  if (appUrl) {
    html += '<p style="font-size:10.5px;color:#8B5E2B;line-height:1.5;margin:8px 0 0;text-align:center">'
      + 'Vuoi ricevere contenuti diversi? <a href="' + appUrl + '#profilo-agenti" style="color:#8B3A1F;text-decoration:underline;">Modifica le tue preferenze</a>.'
      + '</p>';
  }

  html += '</td></tr>'
    + '<tr><td style="background:#F1E6D6;padding:14px 28px;border-top:1px solid #D4BFA0;text-align:center">'
    + '<div style="font-family:Arial,sans-serif;font-size:11px;color:#8B5E2B">Sinopia · Osservatorio Culturale<br>Il disegno preparatorio della cultura italiana</div>'
    + '</td></tr>'
    + '</table></td></tr></table></body></html>';

  return html;
}

function _escapeHtml_(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/**
 * v4.18.49 — Anteprima digest per una specifica email (utile per debug admin).
 * Ritorna l'HTML che verrebbe inviato senza inviarlo realmente.
 *
 * @param {string} email
 * @return {Object} { ok, coorte, layout, html, subject }
 */
function previewDigestPerEmail(email, token) {
  // v4.23 FIX — il gate richiedeva l'admin ma NON riceveva il token dal frontend:
  // su deploy "Chiunque" senza token nessuno e admin -> tornava sempre 'forbidden'.
  if (typeof _isCurrentUserAdmin_ === 'function' && !_isCurrentUserAdmin_(token || null)) {
    return { ok:false, error:'forbidden' };
  }
  try {
    email = String(email || '').trim().toLowerCase();
    if (!email) return { ok:false, error:'email_mancante' };

    var rec = _getDigestRecipientsByCohort_();
    if (!rec.ok) return rec;

    // Cerca email nelle coorti
    var inB = rec.leadCaldi.filter(function(l){ return l.email === email; })[0];
    var inA = rec.generalisti.filter(function(g){ return g.email === email; })[0];

    if (!inA && !inB) return { ok:false, error:'email_non_iscritta', detail:'L\'email non è in MailingList né in Sessioni_v1/RichiestePrenotazione' };

    // Carica items correnti
    var ss = (typeof getMainSS === 'function') ? getMainSS() : SpreadsheetApp.getActiveSpreadsheet();
    var sh = ss.getSheetByName(SH.ITEMS || 'Items');
    var rows = sh.getDataRange().getValues();
    var hh = rows[0];
    var idCol = hh.indexOf('ID'), digCol = hh.indexOf('InclusiNelDigest'), archCol = hh.indexOf('Archiviato');
    var itemIds = [];
    for (var i = 1; i < rows.length; i++) {
      if (rows[i][idCol] && rows[i][digCol] && !rows[i][archCol]) itemIds.push(rows[i][idCol]);
    }
    var items = getItemsByIds(itemIds);

    if (inB) {
      var html, layout;
      if (inB.matrixCompletato && inB.responseId && typeof generateDigestForUser === 'function') {
        var r = generateDigestForUser(email, inB.responseId, { save:false, includeAgentContent:true });
        html = r && r.html || ''; layout = 'matrix-personalizzato';
      } else if (inB.tematica) {
        html = buildTematicDigest(items, inB.tematica, inB); layout = 'tematico';
      } else {
        html = buildDigestHTML(items, { Nome: inB.nome, Email: email }, null); layout = 'fallback-standard';
      }
      return { ok:true, coorte:'B', layout:layout, leadInfo: inB, html: html };
    }

    // Generalista
    var htmlG = buildDigestHTML(items, { Nome: inA.nome, Email: email }, null);
    return { ok:true, coorte:'A', layout:'generalista-standard', html: htmlG };
  } catch(e) {
    Logger.log('previewDigestPerEmail errore: ' + e.message);
    return { ok:false, error: e.message };
  }
}

/**
 * v4.24 — Invio martedì: digest personalizzati per utenti profilati.
 *
 * Unifica in un unico invio:
 *   1. Coorte B di sendDigestAuto2coorti (Matrix personalizzati + tematici)
 *   2. sendAgentEmails (AG1 Bandi ora è martedì)
 *
 * Ogni utente profilato riceve UNA SOLA email il martedì:
 *   - Se ha Matrix completato → digest personalizzato sulle 3 dimensioni-gap
 *   - Se ha tematica → digest tematico
 *   - Se ha opt-in agente → email agente tematico
 *   - Se ha sia Matrix che opt-in agente → solo Matrix (più ricco)
 *
 * Trigger: giovedì 08:00 dalla v4.46.2, prima martedì 07:30 (sostituisce sendAgentEmails)
 * Chiamata manuale: dal pannello admin "Invia profilati martedì"
 *
 * @param {Object} [opts] {dryRun, token}
 * @return {Object} report
 */
/**
 * v4.24 — Trigger DAILY che gestisce invii personalizzati + agenti.
 *
 * Comportamento per giorno:
 *   MARTEDÌ  → Coorte B (Matrix personalizzati + tematici) + email agenti del giorno
 *   ALTRI GG → Solo email agenti se è il loro giorno (AG3 mer, AG5 gio, ecc.)
 *
 * Sostituisce il vecchio trigger daily sendAgentEmails (liberando 1 slot trigger).
 *
 * @param {Object} [opts] {dryRun, token, forceCoorteB}
 */
// v4.46.2 — giorno dell'invio Coorte B (profilati + Matrix): giovedì (getDay: 0=dom … 4=gio).
// Il nome della funzione resta storico per non rompere cron e operazioni admin.
var OC_DIGEST_PROFILATI_GIORNO = 4;

function sendDigestProfilatiMartedi(opts) {
  opts = opts || {};
  // v4.55.0 PRIVACY — prima senza token passava chiunque. Il trigger installato
  // per nome riceve l'evento (con triggerUid) come opts: _ocDaTrigger_ lo riconosce.
  if (!_ocSoloInterno_(opts.token) && !_ocDaTrigger_(opts)) return _ocVietato_('sendDigestProfilatiMartedi');
  var t0 = Date.now();
  var oggi = new Date();
  var isMartedi = oggi.getDay() === OC_DIGEST_PROFILATI_GIORNO; // v4.46.2: giovedì
  var report = {
    ok: true,
    dryRun: !!opts.dryRun,
    giorno: ['dom','lun','mar','mer','gio','ven','sab'][oggi.getDay()],
    timestamp: oggi.toISOString(),
    coorteB_inviati: 0,
    coorteB_errori: 0,
    coorteB_matrix: 0,
    coorteB_tematici: 0,
    coorteB_fallback: 0,
    agenti_inviati: 0,
    agenti_errori: 0,
    hot_alerts: 0
  };

  try {
    // v4.65.3 — il giro si apre PRIMA dei controlli: se l'invio non parte (quota,
    // altro invio in corso) o Google lo interrompe, riprende l'ora dopo.
    if (isMartedi && !opts.dryRun) _digestGiroApri_();

    // Lock anti-concurrent
    var lock = LockService.getScriptLock();
    if (!lock.tryLock(5000)) {
      return { ok:false, error:'Altro invio in corso. Riprova tra qualche minuto.' };
    }

    // Quota check
    var quota = 0;
    try { quota = MailApp.getRemainingDailyQuota(); } catch(_){}
    if (quota < 5) {
      try { lock.releaseLock(); } catch(_){}
      return { ok:false, error:'Quota email insufficiente (' + quota + ')' };
    }

    // ── 1. COORTE B (personalizzati + contenuti agenti unificati) — SOLO GIOVEDÌ (o forzato) ──
    var coorteBEmails = [];
    if (isMartedi || opts.forceCoorteB) {
      Logger.log('[DigestProfilati] Giorno di invio: Coorte B con contenuti agenti unificati...');
      var coorteBResult = _sendDigestAuto2coorti_({
        dryRun: opts.dryRun,
        onlyLead: true,
        includeAgentContent: true,  // v4.25: agenti nel digest Matrix
        token: opts.token
      });
      if (isMartedi && !opts.dryRun) _digestGiroRegistra_(coorteBResult);
      if (coorteBResult) {
        report.coorteB_restano = coorteBResult.leadCaldi_restano || 0;
        report.coorteB_inviati = coorteBResult.leadCaldi_inviati || 0;
        report.coorteB_errori = coorteBResult.leadCaldi_errori || 0;
        report.coorteB_matrix = coorteBResult.leadCaldi_personalizzati_matrix || 0;
        report.coorteB_tematici = coorteBResult.leadCaldi_tematici || 0;
        report.coorteB_fallback = coorteBResult.leadCaldi_fallback || 0;
        report.coorteB_regolaNuova = coorteBResult.leadCaldi_regolaNuova || 0;   // v4.46.7
        report.hot_alerts = coorteBResult.hot_alerts || 0;
        coorteBEmails = coorteBResult._coorteBEmails || [];
      }
    } else {
      Logger.log('[DigestProfilati] Oggi non e giovedi (' + report.giorno + '), skip Coorte B');
    }

    // ── 2. AGENTI — solo per utenti NON già serviti da Coorte B ──
    // Il martedì: i profilati hanno già ricevuto i contenuti agenti nel digest unificato.
    // Invio agenti solo a chi ha opt-in agente ma NON è in Coorte B.
    // Altri giorni: invio agenti normalmente (AG3 mer, AG5 gio, ecc.).
    Logger.log('[DigestProfilati] Check email agenti per ' + report.giorno + ' (esclusi ' + coorteBEmails.length + ' gia serviti)...');
    // v4.28.2 — email agenti SOSPESE per riconversione Fase 3 (con gli scan
    // AG1-AG5 fermi si svuoterebbero comunque). Il digest Coorte B del martedì
    // (punto 1) e il social draft (punto 3) NON sono toccati.
    var _agAttivi = String(PropertiesService.getScriptProperties().getProperty('OC_AGENTI_ATTIVI')) === 'true';
    if (!_agAttivi) Logger.log('[DigestProfilati] email agenti sospese (OC_AGENTI_ATTIVI non attivo)');
    // v4.65.3 — mai a giro incompleto: l'email agente escluderebbe per 5 giorni chi aspetta il digest
    if (!opts.dryRun && _agAttivi && !report.coorteB_restano && typeof _sendAgentEmails_ === 'function') {
      var agResults = _sendAgentEmails_();
      if (Array.isArray(agResults)) {
        agResults.forEach(function(r) {
          report.agenti_inviati += (r.inviati || 0);
          report.agenti_errori += (r.errori || 0);
        });
      }
    }

    // ── 3. SOCIAL DRAFT — generazione bozza social quotidiana (cooldown 44h interno) ──
    // v4.65.3 — solo se resta tempo (altrimenti la bozza si fa il giorno dopo)
    if (!opts.dryRun && (typeof ocTempoRimanenteMs !== 'function' || ocTempoRimanenteMs() > 60000)) {
      try {
        if (typeof generateNextSocialDraft === 'function') {
          generateNextSocialDraft();
          Logger.log('[DigestProfilati] Social draft: check completato');
        }
      } catch(eSoc) { Logger.log('[DigestProfilati] Social draft err: ' + (eSoc && eSoc.message)); }
    }

    report.duration_ms = Date.now() - t0;
    Logger.log('[DigestProfilati] Completato in ' + report.duration_ms + 'ms: ' + JSON.stringify(report));
    try { lock.releaseLock(); } catch(_){}
    return report;
  } catch(e) {
    Logger.log('[DigestProfilati] FATAL: ' + e.message);
    try { lock.releaseLock(); } catch(_){}
    return { ok:false, error: e.message };
  }
}

// ============================================================================
// v4.65.3 — GIRO DEL GIOVEDÌ A TAPPE
// Dal 12/11 l'invio profilato veniva interrotto dal limite di 6 minuti di Google e
// nessuno lo riprendeva: riceveva il digest solo chi era in cima all'elenco.
// Ora ogni tappa si ferma in tempo e _digestProfilatiRiprendi_ (dispatcher, giovedì
// dalle 9 alle 18) prosegue da chi manca. Chi ha già ricevuto è nel foglio
// DigestSentLog: non c'è doppio invio. Stato in OC_DIGEST_GIRO, senza indirizzi.
// ============================================================================
var OC_DIGEST_GIRO_KEY = 'OC_DIGEST_GIRO';
var OC_DIGEST_MARGINE_MS = 45000;     // oltre ai 30 s già tolti da ocTempoRimanenteMs
var OC_DIGEST_ULTIMA_ORA = 18;

function _digestGiroOggi_() { return Utilities.formatDate(new Date(), 'Europe/Rome', 'yyyy-MM-dd'); }

/** Stato del giro di OGGI, o null. */
function _digestGiroLeggi_() {
  try {
    var s = JSON.parse(PropertiesService.getScriptProperties().getProperty(OC_DIGEST_GIRO_KEY) || 'null');
    return (s && s.giorno === _digestGiroOggi_()) ? s : null;
  } catch (e) { return null; }
}

function _digestGiroScrivi_(s) {
  PropertiesService.getScriptProperties().setProperty(OC_DIGEST_GIRO_KEY, JSON.stringify(s));
}

/** Apre (o prosegue) il giro di oggi. `sospesa` resta true se Google interrompe la tappa. */
function _digestGiroApri_() {
  var s = _digestGiroLeggi_() || { giorno: _digestGiroOggi_(), tappe: 0, finito: false, newsUscite: false };
  if (s.sospesa) s.newsUscite = true;   // tappa interrotta: nel dubbio le news risultano uscite
  s.tappe++; s.sospesa = true; s.finito = false;
  _digestGiroScrivi_(s);
  return s;
}

/** Chiude la tappa e, a giro finito o a fine giornata, avvisa con i soli numeri. */
function _digestGiroRegistra_(r) {
  var s = _digestGiroLeggi_();
  if (!s) return null;
  s.sospesa = false;
  if (r && r.ok) {
    s.destinatari = r.leadCaldi_destinatari || 0;
    s.serviti = (r.leadCaldi_giaServiti || 0) + (r.leadCaldi_inviati || 0);
    s.restano = r.leadCaldi_restano || 0;
    s.errori = r.leadCaldi_errori || 0;
    if ((r.leadCaldi_tematici || 0) + (r.leadCaldi_fallback || 0) > 0) s.newsUscite = true;
    s.bloccato = !!r.registroGuasto;
    s.finito = !s.restano;
  }
  _digestGiroScrivi_(s);
  var ora = Number(Utilities.formatDate(new Date(), 'Europe/Rome', 'H')), msg = '';
  var numeri = (s.serviti || 0) + ' su ' + (s.destinatari || 0) + ' destinatari, errori ' + (s.errori || 0) + ', tappe ' + s.tappe;
  if (s.bloccato) msg = 'Digest del giovedi FERMATO: invio non registrabile, non riprende da solo per evitare doppioni. ' + numeri;
  else if (s.finito) msg = 'Digest del giovedi completato: ' + numeri;
  else if (ora >= OC_DIGEST_ULTIMA_ORA) msg = 'Digest del giovedi NON completato: ' + numeri + ', restano ' + (s.restano == null ? '?' : s.restano);
  if (msg) { Logger.log('[DigestProfilati] ' + msg); try { if (typeof _tgSend_ === 'function') _tgSend_(msg); } catch (_) {} }
  return s;
}

/** Tappa successiva del giovedì (dispatcher). Esce subito se il giro è finito o non è mai partito. */
function _digestProfilatiRiprendi_() {
  var s = _digestGiroLeggi_();
  if (!s || s.finito || s.bloccato) return { ok: true, nullaDaFare: true };
  s = _digestGiroApri_();
  var r = _sendDigestAuto2coorti_({ onlyLead: true, includeAgentContent: true, newsGiaUscite: s.newsUscite });
  _digestGiroRegistra_(r);
  return r;
}

/**
 * v4.18.49 — Installa trigger digest a 2 coorti (lunedì 07:00).
 * Rimuove il trigger vecchio sendDigestAuto se presente.
 *
 * Da chiamare 1 volta dall'editor GAS o dal pannello admin.
 */
function setupDigestRoutingTrigger() {
  // v4.20 DEPRECATO — usare setupMasterTriggers() come unico setup trigger
  Logger.log('[DEPRECATO] setupDigestRoutingTrigger — usare setupMasterTriggers()');
  return { ok: false, deprecato: true, message: 'Usare setupMasterTriggers()' };
}

/**
 * v4.18.53 — Test one-shot: genera anteprima digest per admin e LO INVIA realmente.
 * Da lanciare dall'editor GAS quando vuoi vedere come arriva il digest in casella.
 *
 * Email destinatario letta da:
 *   1. ScriptProperties OC_ADMIN_EMAILS (primo valore della CSV)
 *   2. fallback Session.getActiveUser().getEmail()
 *
 * @return {Object} { ok, destinatario, coorte, layout, subject, sent }
 */
function testDigestInviaAdmin(token) {
  if (typeof _isCurrentUserAdmin_ === 'function' && !_isCurrentUserAdmin_(token)) {
    return { ok:false, error:'forbidden' };
  }
  try {
    // Ricava email destinatario
    var emailTarget = '';
    try {
      var adminCsv = PropertiesService.getScriptProperties().getProperty('OC_ADMIN_EMAILS') || '';
      emailTarget = String(adminCsv.split(',')[0] || '').trim().toLowerCase();
    } catch(_){}
    if (!emailTarget) {
      try { emailTarget = String(Session.getActiveUser().getEmail() || '').trim().toLowerCase(); } catch(_){}
    }
    if (!emailTarget) return { ok:false, error:'email_admin_non_trovata' };

    // Genera anteprima HTML
    var preview = previewDigestPerEmail(emailTarget);
    if (!preview || !preview.ok) {
      return {
        ok:false,
        destinatario: emailTarget,
        error: (preview && preview.error) || 'preview_failed',
        detail: (preview && preview.detail) || ''
      };
    }

    var html = preview.html || '';
    if (!html || html.length < 50) {
      return { ok:false, destinatario: emailTarget, error:'html_vuoto', coorte: preview.coorte, layout: preview.layout };
    }

    // Subject in base al layout
    var subject;
    switch (preview.layout) {
      case 'matrix-personalizzato':
        subject = '[TEST] Sinopia · Digest personalizzato Matrix';
        break;
      case 'tematico':
        subject = '[TEST] Sinopia · Digest tematico per te';
        break;
      case 'generalista-standard':
        subject = '[TEST] Sinopia · Digest settimanale';
        break;
      default:
        subject = '[TEST] Sinopia · Digest (' + preview.layout + ')';
    }

    // Invio reale
    MailApp.sendEmail({
      to: emailTarget,
      subject: subject,
      htmlBody: html,
      name: 'Sinopia · Osservatorio Culturale'
    });

    Logger.log('testDigestInviaAdmin: digest inviato a ' + emailTarget + ' (coorte ' + preview.coorte + ', layout ' + preview.layout + ')');

    return {
      ok: true,
      destinatario: emailTarget,
      coorte: preview.coorte,
      layout: preview.layout,
      subject: subject,
      htmlSize: html.length,
      leadInfo: preview.leadInfo || null,
      sent: true
    };
  } catch(e) {
    Logger.log('testDigestInviaAdmin ERRORE: ' + (e && e.message));
    return { ok:false, error: (e && e.message) || String(e) };
  }
}

// ============================================================================
// v4.20 — KPI per dashboard Digest
// ============================================================================

/**
 * v4.28.36 — Aggregazione: 1 chiamata frontend anziché 3 (KPI + queue + quota).
 * Risparmia 2 round-trip google.script.run (~4s totali di cold-start overhead).
 */
function getDigestDashboardAll(token) {
  if (!_ocSoloInterno_(token)) return _ocVietato_('getDigestDashboardAll'); // v4.55.0 PRIVACY — la coda contiene email
  return {
    kpi: getDigestDashboardKpi(),
    queue: _adminGetDigestQueue_({ statusFilter: 'draft' }),
    quota: getEmailQuotaRemaining()
  };
}

/**
 * Ritorna conteggi rapidi per la KPI bar della pagina Digest.
 * Chiamata dal frontend in loadDigestPage().
 */
function getDigestDashboardKpi() {
  try {
    var cohorts = _getDigestRecipientsByCohort_();
    if (!cohorts || !cohorts.ok) return { generalisti: 0, leadCaldi: 0, leadConMatrix: 0 };
    return {
      generalisti: (cohorts.generalisti || []).length,
      leadCaldi: (cohorts.leadCaldi || []).length,
      leadConMatrix: cohorts.counts ? (cohorts.counts.leadConMatrix || 0) : 0
    };
  } catch(e) {
    Logger.log('getDigestDashboardKpi: ' + (e && e.message));
    return { generalisti: 0, leadCaldi: 0, leadConMatrix: 0 };
  }
}

/**
 * Ritorna la quota email giornaliera rimanente.
 */
function getEmailQuotaRemaining() {
  try { return MailApp.getRemainingDailyQuota(); }
  catch(e) { return -1; }
}

// ============================================================================
// v4.20 — Anti-duplicato cross-sistema digest
// Registro condiviso: foglio DigestSentLog (Email, Sistema, DataInvio)
// Ogni sistema scrive qui; ogni invio controlla se l'email è stata contattata
// negli ultimi OC_DIGEST_DEDUP_DAYS (default 5).
// ============================================================================

function _getDigestSentLogSheet_() {
  var ss = (typeof getMainSS === 'function') ? getMainSS() : SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName('DigestSentLog');
  if (!sh) {
    sh = ss.insertSheet('DigestSentLog');
    sh.appendRow(['Email','Sistema','DataInvio']);
    sh.setFrozenRows(1);
  }
  return sh;
}

function _digestWasRecentlySent_(email, dedupDays) {
  if (!email) return false;
  dedupDays = dedupDays || 5;
  try {
    var prop = PropertiesService.getScriptProperties().getProperty('OC_DIGEST_DEDUP_DAYS');
    if (prop) dedupDays = parseInt(prop) || 5;
  } catch(_){}
  var sh = _getDigestSentLogSheet_();
  if (sh.getLastRow() < 2) return false;
  var data = sh.getDataRange().getValues();
  var cutoff = new Date(Date.now() - dedupDays * 86400000);
  var emailLower = String(email).toLowerCase().trim();
  for (var r = data.length - 1; r >= 1; r--) {
    if (String(data[r][0] || '').toLowerCase().trim() === emailLower) {
      var d = data[r][2];
      if (d instanceof Date && d > cutoff) return true;
      if (typeof d === 'string') { var dt = new Date(d); if (!isNaN(dt) && dt > cutoff) return true; }
    }
  }
  return false;
}

/**
 * v4.65.3 — { email: true } di chi ha ricevuto un'email digest negli ultimi N giorni:
 * stessa regola di _digestWasRecentlySent_, con una sola lettura del foglio.
 */
function _digestInviatiRecenti_() {
  var giorni = 5;
  try { giorni = parseInt(PropertiesService.getScriptProperties().getProperty('OC_DIGEST_DEDUP_DAYS')) || 5; } catch(_){}
  var sh = _getDigestSentLogSheet_(), out = {};
  if (sh.getLastRow() < 2) return out;
  var limite = Date.now() - giorni * 86400000;
  sh.getDataRange().getValues().slice(1).forEach(function (r) {
    var d = (r[2] instanceof Date) ? r[2] : new Date(r[2]);
    if (r[0] && !isNaN(d.getTime()) && d.getTime() > limite) out[String(r[0]).toLowerCase().trim()] = true;
  });
  return out;
}

/** @return {boolean} true se la riga è stata scritta (v4.65.3; `subito` la salva senza attese). */
function _digestMarkSent_(email, sistema, subito) {
  if (!email) return false;
  try {
    var sh = _getDigestSentLogSheet_();
    sh.appendRow([String(email).toLowerCase().trim(), sistema || 'unknown', new Date()]);
    if (subito) SpreadsheetApp.flush();
    return true;
  } catch(e) { Logger.log('_digestMarkSent_ error: ' + (e && e.message)); return false; }
}

// ============================================================================
// FINE Digest_routing.gs
// ============================================================================
