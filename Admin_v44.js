/**
 * ================================================================
 * OSSERVATORIO CULTURALE — Admin_v44.gs  (v4.4)
 * ----------------------------------------------------------------
 * Pannello amministratore: gestione digest + newsletter + richiesta
 * autorizzazione invio via Telegram.
 *
 * Dipende da:
 *   - CurrentUser_v44.gs  -> _isCurrentUserAdmin_()
 *   - Newsletter_v44.gs   -> buildNewsletterHtml_(payload), sendNewsletterEmail_()
 *   - Telegram_v44.gs     -> telegramNotifyAuthRequest_(obj), telegramCheckApproval_(token)
 *   - UltimiBandi_patch   -> getUltimiBandiMonitorati(), getBandiListV42(...)
 *   - Addon_v42 / Server  -> getHomepageDataV42()
 *
 * Sheet utilizzate:
 *   - MailingList   (Email, Nome, Ruolo, Ambiti, Token, Attivo)
 *   - NewsletterLog (ID, Data, Soggetto, Destinatari, Stato, Autore, Token)
 *
 * Funzioni pubbliche (google.script.run):
 *   adminGetDigestList()
 *   adminGenerateDigestDraft(opts)
 *   adminDeleteDigestDraft(draftId)   v5.0.2 — elimina bozza non inviata
 *   adminPreviewNewsletterHtml(draftId)
 *   adminRequestSendAuthorization(draftId)
 *   adminConfirmSendWithToken(draftId, authToken)
 *   (mailing list gestita via Codice.js: getMailingList/saveMailing/deleteMailing/toggleMailingField)
 * ================================================================
 */

var OC_NL_SHEET_       = 'NewsletterLog';
var OC_ML_SHEET_       = 'MailingList';
var OC_DRAFT_PROP_PFX_ = 'OC_NL_DRAFT_';  // ScriptProperty key prefix per draft

// ================== ENDPOINTS ==================

/**
 * Elenco degli ultimi N digest preparati/inviati.
 * Ritorna { ok, items:[{id,data,soggetto,stato,destinatari,autore}], count }
 */
function adminGetDigestList(opts) {
  var tk = (opts && opts.token) || null;
  if (!_isCurrentUserAdmin_(tk)) return { ok:false, error:'forbidden' };
  var sh = _getOrCreateSheet_(OC_NL_SHEET_, ['ID','Data','Soggetto','Destinatari','Stato','Autore','Token']);
  var vals = sh.getDataRange().getValues();
  if (vals.length < 2) return { ok:true, items:[], count:0 };
  var header = vals[0];
  var out = [];
  for (var i = vals.length-1; i >= 1 && out.length < 50; i--) {
    var r = vals[i];
    out.push({
      id:          r[0],
      data:        r[1] ? Utilities.formatDate(new Date(r[1]), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm') : '',
      soggetto:    r[2] || '',
      destinatari: r[3] || 0,
      stato:       r[4] || '',
      autore:      r[5] || '',
      token:       r[6] || ''
    });
  }
  return { ok:true, items: out, count: out.length };
}

/**
 * Elimina definitivamente una bozza digest (riga NewsletterLog + draft in ScriptProperties).
 * Solo bozze in stato 'bozza' o 'in_attesa_approvazione' possono essere eliminate.
 * Bozze già inviate sono protette per audit trail.
 *
 * @param {string} draftId ID della bozza (es: 'DR20260524150300')
 * @return {{ok:boolean, id?:string, stato?:string, error?:string}}
 */
function adminDeleteDigestDraft(draftId, token) {
  // v4.21 — Accetta token per deploy "Chiunque" (sessione Google vuota)
  var tk = token || (typeof OC_SESSION !== 'undefined' && OC_SESSION ? OC_SESSION.token : null);
  if (!_isCurrentUserAdmin_(tk)) return { ok:false, error:'forbidden' };
  if (!draftId) return { ok:false, error:'missing_id' };

  var sh = _getOrCreateSheet_(OC_NL_SHEET_, ['ID','Data','Soggetto','Destinatari','Stato','Autore','Token']);
  var vals = sh.getDataRange().getValues();
  if (vals.length < 2) return { ok:false, error:'empty_log' };

  var header = vals[0];
  var col = {};
  header.forEach(function(h, idx){ col[h] = idx; });

  // Cerca la riga (parto dal fondo perche' i piu' recenti sono in coda)
  var rowIndex = -1;
  var rowData = null;
  for (var i = vals.length - 1; i >= 1; i--) {
    if (String(vals[i][0]) === String(draftId)) {
      rowIndex = i;
      rowData = vals[i];
      break;
    }
  }
  if (rowIndex < 0) return { ok:false, error:'draft_not_found' };

  var stato = String(rowData[col['Stato']] || '').toLowerCase();
  if (stato === 'inviato' || stato === 'inviata') {
    return { ok:false, error:'cannot_delete_sent', stato: stato };
  }

  // 1) Cancella riga dal foglio (rowIndex + 1 perche' i fogli sono 1-based)
  sh.deleteRow(rowIndex + 1);

  // 2) Cancella la ScriptProperty con il JSON della bozza
  try {
    PropertiesService.getScriptProperties().deleteProperty(OC_DRAFT_PROP_PFX_ + draftId);
  } catch(e) {
    // Non bloccante: la riga e' gia' stata cancellata, la property potrebbe non esistere
    Logger.log('adminDeleteDigestDraft: deleteProperty non riuscita per ' + draftId + ': ' + e.message);
  }

  // 3) Audit log
  Logger.log('Bozza digest eliminata: id=' + draftId + ' stato=' + stato + ' admin=' + _safeEmail_());

  return { ok:true, id: draftId, stato: stato };
}

/**
 * Prepara automaticamente una bozza digest/newsletter con i contenuti
 * più rilevanti (bandi in scadenza, ultime news, ultimi podcast).
 * Salva la bozza in ScriptProperties e la registra in NewsletterLog.
 *
 * opts: { maxBandi:int, maxNews:int, maxPodcast:int, soggetto:string, filtroAmbito:string }
 */
function adminGenerateDigestDraft(opts) {
  opts = opts || {};
  var tk = opts.token || null;
  if (!_isCurrentUserAdmin_(tk)) return { ok:false, error:'forbidden' };
  return _generateDigestDraftCore_(opts);
}

// v4.27.44 — Giorni alla scadenza di un bando del digest, robusto sui formati:
// usa b.giorni se numerico (homepage urgenti), altrimenti parsa b.scadenza
// ('dd/MM/yyyy', ISO, Date). Ritorna null se non determinabile (sportello).
function _digestGiorniScadenza_(b) {
  if (!b) return null;
  var g = Number(b.giorni);
  if (isFinite(g) && String(b.giorni) !== '' && b.giorni !== null && b.giorni !== undefined) return g;
  var raw = b.scadenza || b.Scadenza || '';
  var d = null;
  if (raw instanceof Date) { d = raw; }
  else if (raw) {
    var s = String(raw).trim();
    var m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    if (m) d = new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]));
    else { var t = new Date(s); if (!isNaN(t.getTime())) d = t; }
  }
  if (!d || isNaN(d.getTime())) return null;
  var oggi = new Date(); oggi.setHours(0, 0, 0, 0);
  return Math.round((d.getTime() - oggi.getTime()) / 86400000);
}

// v4.24.13 — Core SENZA gate: riusato dal trigger del lunedì (i trigger non hanno
// contesto utente né token). Le funzioni pubbliche sopra/sotto mantengono il gate.
function _generateDigestDraftCore_(opts) {
  opts = opts || {};
  var maxBandi   = opts.maxBandi   || 8;
  var maxNews    = opts.maxNews    || 6;
  // QA 21/08/2026 (richiesta Silvano 20/08) — un podcast in meno, un video in piu':
  // la newsletter esce piu' varia a parita' di lunghezza. L'anti-ripetizione sul
  // registro DigestInviati vale gia' per entrambe le tipologie.
  var maxPodcast = opts.maxPodcast || 2;
  var maxVideo   = (opts.maxVideo  === undefined) ? 3 : Number(opts.maxVideo) || 0;
  var maxLibri   = (opts.maxLibri  === undefined) ? 2 : Number(opts.maxLibri) || 0;
  var ambito     = String(opts.filtroAmbito || '').trim();

  // 1) Recupero dati dai data-provider esistenti
  var bandiUrg = _safeCall_(function(){ return getHomepageDataV42(); }, { bandiUrgenti:[], news:[], podcast:[] });
  // QA 20/08/2026 — il bacino era largo esattamente quanto la sezione (maxBandi) e
  // getUltimiBandiV5 ordina per data di RILEVAMENTO: le fonti europee (TED, SEDIA)
  // ingeriscono decine di record al giorno, quelle italiane pochi, quindi i primi 8
  // erano quasi sempre tutti esteri. Si parte da un bacino ampio e si sceglie il mix
  // alla fine, dopo i filtri (stesso rimedio applicato alle news in v4.28.34).
  var bandiNew = _safeCall_(function(){ return getUltimiBandiMonitorati(maxBandi * 10); }, []);
  // v4.28.67 — bacino ampio (prima grande quanto la sezione: l'anti-ripetizione la svuotava)
  var video = maxVideo > 0 ? _safeCall_(function(){ return getVideoListV42(Math.max(30, maxVideo * 8)); }, []) : [];
  var libri = maxLibri > 0 ? _safeCall_(function(){ return getLibriListV42(Math.max(20, maxLibri * 8)); }, []) : [];

  // v4.27.45 — le segnalazioni promosse in Items (fonte 'Community', ID COMM-*)
  // NON entrano nella sezione News del digest: la community compare SOLO nel
  // blocco dedicato (ultima segnalazione non ancora pubblicata, vedi sotto).
  var _noCommunity = function(n){
    return String(n.fonte || n.Fonte || '') !== 'Community'
      && !/^COMM-/i.test(String(n.id || n.ID || ''));
  };
  // v4.28.34 — FIX pool troppo piccolo: bandiUrg.news/podcast sono il top-5/top-3
  // della HOME (getHomepageDataV42, pensato per la vetrina), non un bacino per il
  // digest. I filtri a valle (community, ambito, anti-ripetizione 45gg, max-2-per-
  // fonte) applicati su soli 5 elementi svuotavano spesso la sezione, mentre i
  // bandi restavano popolati perché già usano una lista vera (getUltimiBandiV5).
  // Ora si parte da un bacino reale (foglio Items/Podcast) e si tronca a
  // maxNews/maxPodcast SOLO alla fine, dopo tutti i filtri (vedi sotto).
  var newsPool = _safeCall_(function(){ return getNewsListV42(150); }, []);
  var podPool  = _safeCall_(function(){ return getPodcastListV42(80); }, []);
  var news = newsPool.filter(_noCommunity);
  var pod  = podPool;
  var urg  = (bandiUrg && bandiUrg.bandiUrgenti) ? bandiUrg.bandiUrgenti.slice(0, maxBandi) : [];

  // v4.25.15 — EPURAZIONE Lavoro Cultura: i concorsi (tipoBando='lavoro') hanno
  // la loro sezione dedicata e il blocco rotante nel digest — fuori dalle liste bandi
  var _noLavoro = function(b){ return String(b.tipoBando||'') !== 'lavoro'; };
  urg = urg.filter(_noLavoro);
  bandiNew = (bandiNew || []).filter(_noLavoro);

  // v4.27.44 — NIENTE SCADENZE RAVVICINATE nel digest: chi legge lunedì deve
  // avere il tempo di candidarsi. Fuori i bandi che scadono entro 7 giorni
  // (in quello di oggi c'erano bandi in scadenza il giorno stesso/successivo).
  // I bandi senza scadenza parsabile (sportello aperto) restano.
  var _scadOk7 = function(b){ var g = _digestGiorniScadenza_(b); return g === null || g >= 7; };
  urg = urg.filter(_scadOk7);
  bandiNew = bandiNew.filter(_scadOk7);
  // La sezione principale diventa "ultimi monitorati": se il filtro svuota gli
  // urgenti, il digest resta comunque pieno con i bandiRecenti.

  // v4.27.44 — SEGNALAZIONE DELLA COMMUNITY: solo l'ULTIMA pubblicata in ordine
  // di tempo, e solo se non è già uscita in un digest precedente (memoria
  // OC_DIGEST_SEGN_SENT, marcata a invio riuscito in adminConfirmSendWithToken).
  var segnalazione = null;
  // QA 21/08/2026 (richiesta Silvano 20/08) — SEGNALAZIONI FUORI DALLA NEWSLETTER
  // finche' la sezione non e' strutturata bene. Il blocco resta pronto: per
  // riattivarlo impostare la ScriptProperty OC_DIGEST_SEGNALAZIONI = 'on'.
  // Le segnalazioni hanno ora la loro pagina dedicata nel menu (page-segnalazioni).
  var _segnalazioniOn = false;
  try { _segnalazioniOn = PropertiesService.getScriptProperties().getProperty('OC_DIGEST_SEGNALAZIONI') === 'on'; } catch(_fs) {}
  try {
    if (_segnalazioniOn && typeof getSegnalazioniPubblicate === 'function') {
      var _segRes = getSegnalazioniPubblicate(1);
      var _ultima = (_segRes && _segRes.segnalazioni && _segRes.segnalazioni[0]) || null;
      if (_ultima) {
        var _giaSent = [];
        try { _giaSent = JSON.parse(PropertiesService.getScriptProperties().getProperty('OC_DIGEST_SEGN_SENT') || '[]'); } catch(_) {}
        if (_giaSent.indexOf(String(_ultima.segnalazioneId || '')) < 0) {
          segnalazione = {
            segnalazioneId: String(_ultima.segnalazioneId || ''),
            titolo:      String(_ultima.titolo || ''),
            descrizione: String(_ultima.descrizione || '').substring(0, 500),
            url:         String(_ultima.url || ''),
            tipo:        String(_ultima.tipo || ''),
            autore:      String(_ultima.nome_autore || ''),
            og_image:    String(_ultima.og_image || '')
          };
        }
      }
    }
  } catch(eSeg) { Logger.log('[digest segnalazione] ' + eSeg.message); }

  // Filtro ambito (se richiesto)
  if (ambito) {
    urg      = urg.filter(function(b){ return String(b.ambito||b.ambitoId||'') === ambito; });
    news     = news.filter(function(n){ return String(n.ambito||n.ambitoId||'') === ambito; });
    bandiNew = bandiNew.filter(function(b){ return String(b.ambito||b.ambitoId||'') === ambito; });
  }

  // v4.27.48 — COERENZA TIPOLOGICA: fuori dalle liste bandi ciò che non ha
  // natura di bando (report/pubblicazioni/eventi scambiati per bandi).
  if (typeof ddTipoCoerente === 'function') {
    urg      = urg.filter(function(b){ return ddTipoCoerente('bando', b); });
    bandiNew = bandiNew.filter(function(b){ return ddTipoCoerente('bando', b); });
  }
  // v4.27.48 — ANTI-RIPETIZIONE coorte 'generalista': una risorsa già uscita
  // nella newsletter generalista non deve più uscirci (registro DigestInviati,
  // marcato a invio riuscito in adminConfirmSendWithToken).
  if (typeof ddFilterNotSent === 'function') {
    urg      = ddFilterNotSent('generalista', 'bando',   urg);
    bandiNew = ddFilterNotSent('generalista', 'bando',   bandiNew);
    news     = ddFilterNotSent('generalista', 'news',    news);
    pod      = ddFilterNotSent('generalista', 'podcast', pod);
    video    = ddFilterNotSent('generalista', 'video',   video);
    libri    = ddFilterNotSent('generalista', 'libro',   libri);
  }
  // v4.28.66 — FILTRO DI PERTINENZA (AgentePertinenza.js): prima le news erano
  // scelte SOLO per data e il punteggio di rilevanza non era mai usato → molte
  // notizie generiche. Ora restano solo i contenuti >= soglia, ordinati per
  // pertinenza; gli esclusi sono elencati nell'email di autorizzazione.
  var _esclusiPert = [];
  if (typeof _pertFiltraPerNewsletter_ === 'function') {
    try {
      var _pfN = _pertFiltraPerNewsletter_(news.slice(0, 60), 'news', 30);
      var _pfB = _pertFiltraPerNewsletter_(bandiNew, 'bando', 25);
      var _pfU = _pertFiltraPerNewsletter_(urg, 'bando', 10);
      news = _pfN.tenuti; bandiNew = _pfB.tenuti; urg = _pfU.tenuti;
      // v4.28.67 — stesso filtro (pertinenza + cancello) anche per podcast, video e libri
      var _pfP = _pertFiltraPerNewsletter_(pod.slice(0, 30), 'podcast', 10);
      var _pfV = _pertFiltraPerNewsletter_(video.slice(0, 30), 'podcast', 10);
      var _pfL = _pertFiltraPerNewsletter_(libri.slice(0, 20), 'libro', 8);
      pod = _pfP.tenuti; video = _pfV.tenuti; libri = _pfL.tenuti;
      _pfN.esclusi.forEach(function (x) { x._pertTipo = 'news'; });
      _pfB.esclusi.concat(_pfU.esclusi).forEach(function (x) { x._pertTipo = 'bando'; });
      _esclusiPert = _pfN.esclusi.concat(_pfB.esclusi, _pfU.esclusi)
        .sort(function (a, b) { return b.pertinenza - a.pertinenza; });
      Logger.log('[digest] pertinenza: news tenute ' + news.length + ', bandi tenuti ' + (bandiNew.length + urg.length) +
                 ', esclusi ' + _esclusiPert.length);
    } catch (ePert) { Logger.log('[digest] filtro pertinenza non applicato: ' + ePert.message); }
  }

  // v4.27.59 — MAX 2 PER FONTE: mai più di 2 contenuti dalla stessa testata
  // in una sezione del digest (eleganza editoriale, richiesta 29/07).
  if (typeof ddCapPerFonte === 'function') {
    news = ddCapPerFonte(news, 2);
    pod  = ddCapPerFonte(pod, 2);
    video = ddCapPerFonte(video, 2);
  }
  // QA 20/08/2026 — MIX ITALIA/ESTERO nei bandi.
  // Senza questo la sezione risultava composta solo da gare europee. Si riconosce
  // la provenienza dal dominio del link e dall'ente, si tiene l'ordine cronologico
  // dentro ciascun gruppo e si alterna partendo dagli italiani, con un tetto di 2
  // bandi per ente (come gia' si fa per le testate nelle news).
  var _isEstero_ = function(b) {
    var l = String(b.link || '').toLowerCase();
    var e = String(b.ente || '').toLowerCase();
    if (/(^|\.)europa\.eu|ted\.europa|europarl|\.eu\//.test(l)) return true;
    if (/commissione europea|european|eu commission|erasmus|creative europe|horizon/.test(e)) return true;
    if (/\.it(\/|$)|\.gov\.it|regione\.|comune\./.test(l)) return false;
    return false;   // nel dubbio conta come italiano: meglio mostrarlo che nasconderlo
  };
  var _mixBandi_ = function(lista, quanti) {
    var ita = [], est = [];
    (lista || []).forEach(function(b){ (_isEstero_(b) ? est : ita).push(b); });
    var perEnte = {}, out = [];
    var prendi = function(arr) {
      while (arr.length) {
        var b = arr.shift();
        var k = String(b.ente || '?').toLowerCase().trim();
        if ((perEnte[k] || 0) >= 2) continue;   // max 2 per ente
        perEnte[k] = (perEnte[k] || 0) + 1;
        return b;
      }
      return null;
    };
    // alterna 2 italiani : 1 estero, cosi' il taglio nazionale resta prevalente
    while (out.length < quanti && (ita.length || est.length)) {
      var passo = [ita, ita, est];
      for (var i = 0; i < passo.length && out.length < quanti; i++) {
        var b = prendi(passo[i]);
        if (b) out.push(b);
      }
      if (!ita.length && !est.length) break;
    }
    return out;
  };
  var _nItaPrima = bandiNew.filter(function(b){ return !_isEstero_(b); }).length;
  bandiNew = _mixBandi_(bandiNew, maxBandi);
  Logger.log('[digest] bandi: bacino con ' + _nItaPrima + ' italiani · selezionati ' +
             bandiNew.length + ' di cui esteri ' + bandiNew.filter(_isEstero_).length);

  // v4.28.34 — troncamento a maxNews/maxPodcast SOLO ORA, dopo tutti i filtri:
  // prima avveniva sulla fonte (già minuscola) prima dei filtri, svuotando la sezione.
  news = news.slice(0, maxNews);
  pod  = pod.slice(0, maxPodcast);
  video = video.slice(0, maxVideo);   // v4.28.67
  libri = libri.slice(0, maxLibri);   // v4.28.67

  // 2) Oggetto draft
  var now    = new Date();
  var id     = 'DR' + Utilities.formatDate(now, Session.getScriptTimeZone(), 'yyyyMMddHHmmss');
  var author = _safeEmail_();
  var subj   = opts.soggetto ||
               ('Osservatorio Culturale — Digest ' + Utilities.formatDate(now, Session.getScriptTimeZone(), 'dd/MM/yyyy'));

  var draft = {
    id:        id,
    createdAt: now.toISOString(),
    autore:    author,
    soggetto:  subj,
    filtroAmbito: ambito || 'tutti',
    bandiUrgenti:   urg,
    bandiRecenti:   bandiNew,
    news:           news,
    podcast:        pod,
    video:          video,   // v4.25.15 — mix esteso
    libri:          libri,   // v4.25.15 — mix esteso
    segnalazione:   segnalazione, // v4.27.44 — ultima segnalazione community non ancora pubblicata
    esclusiPertinenza: (typeof _pertRiassuntoEsclusi_ === 'function') ? _pertRiassuntoEsclusi_(_esclusiPert, 8) : [], // v4.28.66
    stato:     'bozza'
  };

  // 3) Persist draft in ScriptProperties (compressed JSON)
  PropertiesService.getScriptProperties()
    .setProperty(OC_DRAFT_PROP_PFX_ + id, JSON.stringify(draft));

  // 4) Log riga in NewsletterLog
  var sh = _getOrCreateSheet_(OC_NL_SHEET_, ['ID','Data','Soggetto','Destinatari','Stato','Autore','Token']);
  sh.appendRow([id, now, subj, '', 'bozza', author, '']);

  return {
    ok:       true,
    id:       id,
    soggetto: subj,
    counts: {
      bandiUrgenti: urg.length,
      bandiRecenti: bandiNew.length,
      news:         news.length,
      podcast:      pod.length,
      video:        video.length,
      libri:        libri.length
    }
  };
}

/**
 * Restituisce HTML completo della newsletter a partire dalla bozza.
 */
function adminPreviewNewsletterHtml(draftId, token) {
  if (!_isCurrentUserAdmin_(token)) return { ok:false, error:'forbidden' };
  var draft = _loadDraft_(draftId);
  if (!draft) return { ok:false, error:'draft_not_found' };
  var html = '';
  try {
    html = buildNewsletterHtml_(draft);
  } catch(e) {
    return { ok:false, error:'newsletter_build_failed: ' + e.message };
  }
  return { ok:true, html: html, soggetto: draft.soggetto, id: draft.id };
}

/**
 * Richiede autorizzazione di invio: genera authToken, lo scrive nella riga
 * NewsletterLog, e invia notifica Telegram all'admin con link di approvazione.
 *
 * Il link apre il webapp in modalità "approva" (?approveNl=ID&t=TOKEN)
 * gestito in doGet di Codice.js (vedi handler in Newsletter_approve.js, rename v4.18.39).
 */
function adminRequestSendAuthorization(draftId, token) {
  if (!_isCurrentUserAdmin_(token)) return { ok:false, error:'forbidden' };
  return _requestSendAuthorizationCore_(draftId);
}

// v4.24.13 — Core SENZA gate: riusato dal trigger del lunedì.
function _requestSendAuthorizationCore_(draftId) {
  var draft = _loadDraft_(draftId);
  if (!draft) return { ok:false, error:'draft_not_found' };
  // v4.28.65 — una bozza inviata (o in invio) non torna "in attesa": sarebbe
  // un secondo invio a tutti gli iscritti con un nuovo pulsante INVIA.
  if (draft.stato === 'inviato' || draft.stato === 'invio_in_corso' || draft.stato === 'invio_parziale') {
    return { ok:false, error:'bozza_gia_inviata', stato: draft.stato };
  }

  var authToken = _makeToken_();
  draft.authToken = authToken;
  draft.stato     = 'in_attesa_approvazione';
  draft.authRequestedAt = new Date().toISOString();
  PropertiesService.getScriptProperties()
    .setProperty(OC_DRAFT_PROP_PFX_ + draftId, JSON.stringify(draft));

  // Update log row
  _updateLogRow_(draftId, { Stato:'in_attesa_approvazione', Token:authToken });

  // Build approval URL (per uso manuale / copia nel chat)
  var webUrl = '';
  try {
    // QA 19/08 — getService().getUrl() da trigger restituisce /dev, non /exec.
    // ADMTK_PROD_URL e' l'/exec fisso, gia' dichiarato in AdminToken_v1.js.
    webUrl = (typeof ADMTK_PROD_URL === 'string' && ADMTK_PROD_URL)
           ? ADMTK_PROD_URL
           : (ScriptApp.getService().getUrl() || '');
  } catch(e) { webUrl = ''; }
  var approveUrl = webUrl + '?approveNl=' + encodeURIComponent(draftId) + '&t=' + encodeURIComponent(authToken);

  // Invia notifica Telegram (non bloccante: se fallisce, ritorna warning)
  var tg = null;
  try {
    tg = telegramNotifyAuthRequest_({
      draftId:     draftId,
      soggetto:    draft.soggetto,
      autore:      draft.autore,
      approveUrl:  approveUrl,
      counts: {
        bandi:   (draft.bandiUrgenti||[]).length + (draft.bandiRecenti||[]).length,
        news:    (draft.news||[]).length,
        podcast: (draft.podcast||[]).length
      }
    });
  } catch(e) {
    tg = { ok:false, error: e.message };
  }

  // v4.54.0 — SICUREZZA EDITORIALE: se l'editoriale della settimana non è
  // approvato, avvisa l'admin (non bloccante). Negli invii l'editoriale non
  // approvato NON viene incluso: l'allert dà il tempo di approvarlo.
  var _edNonAppr = false;
  try {
    if (typeof _ed_statoCorrente_ === 'function' && _ed_statoCorrente_().bozza) {
      _edNonAppr = true;
      if (typeof _ed_alertNonApprovato_ === 'function') _ed_alertNonApprovato_('newsletter');
    }
  } catch (_) {}

  return {
    ok:       true,
    draftId:  draftId,
    approveUrl: approveUrl,
    telegram: tg,
    editorialeNonApprovato: _edNonAppr
  };
}

/**
 * Conferma invio newsletter con token (chiamato da link Telegram oppure
 * manualmente). Se il token coincide con quello della bozza, esegue l'invio.
 */
function adminConfirmSendWithToken(draftId, authToken) {
  // v4.24.8 — Rimosso _isCurrentUserAdmin_() senza token: su deploy ANONIMO falliva SEMPRE
  // (Session vuota) e uccideva l'approvazione via link Telegram. L'autorizzazione e' il
  // match dell'authToken segreto per-bozza (verificato sotto), generato da
  // adminRequestSendAuthorization e recapitato solo alla chat Telegram dell'admin.
  var draft = _loadDraft_(draftId);
  if (!draft) return { ok:false, error:'draft_not_found' };
  if (!draft.authToken || draft.authToken !== authToken) {
    return { ok:false, error:'invalid_token' };
  }
  // v4.24.14 — Idempotente: il link puo essere caricato piu volte (prefetch/reload).
  // Se gia inviata: NESSUN nuovo invio, ma ripara lo Storico se rimasto indietro.
  if (draft.stato === 'inviato') {
    try { _updateLogRow_(draftId, { Stato:'inviato', Destinatari: draft.sentTo || 0 }); } catch(_){}
    return { ok:true, alreadySent:true, sent: draft.sentTo || 0, sentAt: draft.sentAt || '' };
  }
  // v4.28.65 — Lock VERO (LockService): prima era un leggi-poi-scrivi sulle
  // proprietà e due GET quasi simultanee (doppio clic, prefetch) passavano
  // entrambe il controllo → doppio invio. Il controllo di stato si rifà
  // DENTRO il lock, sulla bozza riletta.
  var _lock = LockService.getScriptLock();
  if (!_lock.tryLock(10000)) return { ok:false, error:'invio_in_corso' };
  var statoPrecedente;
  try {
    draft = _loadDraft_(draftId) || draft;
    if (draft.stato === 'inviato') {
      return { ok:true, alreadySent:true, sent: draft.sentTo || 0, sentAt: draft.sentAt || '' };
    }
    // v4.24.14 — Lock anti doppio-click/doppia-GET concorrente
    if (draft.stato === 'invio_in_corso') {
      return { ok:false, error:'invio_in_corso', dal: draft.invioInCorsoDal || '' };
    }
    // QA 20/08/2026 — 'invio_parziale' non e' un errore: e' un giro rimasto a meta'
    // per esaurimento quota. Si prosegue da dove si era arrivati.
    statoPrecedente = draft.stato;
    draft.stato = 'invio_in_corso';
    // v4.65.4 — gli invii ripresi nei giorni seguenti tengono l'editoriale del primo invio
    if (!draft.primoInvioAt || !(draft.inviatiA && draft.inviatiA.length)) draft.primoInvioAt = new Date().toISOString();
    draft.invioInCorsoDal = new Date().toISOString();
    PropertiesService.getScriptProperties().setProperty(OC_DRAFT_PROP_PFX_ + draftId, JSON.stringify(draft));
  } finally {
    _lock.releaseLock();
  }
  // v4.28.65 — stato a cui tornare se in questo giro non parte nessuna mail:
  // un invio a tronconi resta 'invio_parziale' (così newsletterRiprendiInvii lo
  // riprende), altrimenti la bozza torna approvabile.
  var statoRitorno = (draft.inviatiA && draft.inviatiA.length) ? 'invio_parziale'
                   : (statoPrecedente === 'invio_parziale' ? 'invio_parziale' : 'in_attesa_approvazione');

  var html, res;
  // v4.28.68 — SUPERVISIONE: ricontrollo dei singoli contenuti al momento dell'invio
  var _toltiSup = 0;
  try { if (typeof _pertRicontrollaBozza_ === 'function') _toltiSup = _pertRicontrollaBozza_(draft); } catch (eSup) { Logger.log('[newsletter] supervisione: ' + eSup.message); }
  if (_toltiSup) Logger.log('[newsletter] supervisione: ' + _toltiSup + ' contenuti tolti all\'invio (rifiutati/scartati dopo la bozza)');
  try {
    html = buildNewsletterHtml_(draft);
    res  = sendNewsletterEmail_(draft.soggetto, html, { giaInviati: draft.inviatiA || [] });
  } catch(eS) {
    // Invio fallito: sblocca e riporta in attesa (il link resta riutilizzabile)
    draft.stato = statoRitorno;
    try { PropertiesService.getScriptProperties().setProperty(OC_DRAFT_PROP_PFX_ + draftId, JSON.stringify(draft)); } catch(_){}
    return { ok:false, error:'invio_fallito: ' + eS.message };
  }

  // v4.24.14 — Un problema di PERSISTENZA dello stato non deve mai mascherare
  // un invio riuscito: si segnala come warning, non come errore.
    // QA 19/08 — se non parte NESSUNA mail non si segna "inviato": la bozza resta
  // approvabile e l'errore diventa visibile invece di sparire in silenzio.
  if (!res || !res.count) {
    draft.stato = statoRitorno; // v4.28.65 — prima un parziale con quota a zero tornava "in attesa" e la ripresa automatica lo ignorava
    try { PropertiesService.getScriptProperties().setProperty(OC_DRAFT_PROP_PFX_ + draftId, JSON.stringify(draft)); } catch(_){}
    return { ok:false, error:'nessuna mail inviata',
             dettagli: (res && res.errors) || [],
             destinatari: (res && res.totale_destinatari) || 0 };
  }
  // QA 20/08/2026 — INVIO A TRONCONI: se la quota giornaliera non e' bastata per
  // tutti, la bozza NON si chiude. Si memorizza chi e' gia' stato servito e lo
  // stato resta 'invio_parziale': newsletterRiprendiInvii() riprende domani dal
  // punto esatto, senza mandare doppioni a chi l'ha gia' ricevuta.
  if (res && res.completato === false) {
    draft.inviatiA = (draft.inviatiA || []).concat(res.inviatiOra || []);
    draft.stato    = 'invio_parziale';
    draft.sentTo   = draft.inviatiA.length;
    draft.parzialeAggiornatoAl = new Date().toISOString();
    try { PropertiesService.getScriptProperties().setProperty(OC_DRAFT_PROP_PFX_ + draftId, JSON.stringify(draft)); } catch(_){}
    try { _updateLogRow_(draftId, { Stato:'invio_parziale', Destinatari: draft.inviatiA.length }); } catch(_){}
    return { ok: true, parziale: true,
             sent: res.count || 0,
             inviatiFinora: draft.inviatiA.length,
             restanti: (res.restanti || []).length,
             errors: res.errors || [] };
  }

  var warn = [];
  draft.stato  = 'inviato';
  draft.sentAt = new Date().toISOString();
  draft.sentTo = res.count || 0;
    // QA 19/08 — persistere SUBITO: se un passo successivo (social, registri)
  // va in timeout, la newsletter risulta comunque inviata e la bozza non
  // resta congelata su invio_in_corso.
  try { PropertiesService.getScriptProperties().setProperty(OC_DRAFT_PROP_PFX_ + draftId, JSON.stringify(draft)); } catch(_){}
  // v4.27.44 — la segnalazione inclusa è ora "pubblicata nel digest": memorizzala
  // perché non venga riproposta nei digest successivi (ultimi 50 id).
  if (draft.segnalazione && draft.segnalazione.segnalazioneId) {
    try {
      var _p = PropertiesService.getScriptProperties();
      var _sent = [];
      try { _sent = JSON.parse(_p.getProperty('OC_DIGEST_SEGN_SENT') || '[]'); } catch(_) {}
      if (_sent.indexOf(draft.segnalazione.segnalazioneId) < 0) _sent.push(draft.segnalazione.segnalazioneId);
      _p.setProperty('OC_DIGEST_SEGN_SENT', JSON.stringify(_sent.slice(-50)));
    } catch(eSg) { warn.push('memoria segnalazione non salvata: ' + eSg.message); }
  }
  // v4.27.48 — registra nel registro DigestInviati le risorse uscite verso la
  // coorte 'generalista' (dal prossimo draft non verranno più riproposte).
  try {
    if (typeof ddMarkSent === 'function') {
      ddMarkSent('generalista', {
        bando:   (draft.bandiUrgenti || []).concat(draft.bandiRecenti || []),
        news:    draft.news    || [],
        podcast: draft.podcast || [],
        video:   draft.video   || [],
        libro:   draft.libri   || []
      });
    }
  } catch(eDD) { warn.push('registro digest non aggiornato: ' + eDD.message); }
  // v4.27.51 — EDITORIALE → SOCIAL: alla partenza della newsletter l'editoriale
  // è definitivo → genera la bozza IG+LinkedIn in SocialQueue (idempotente per
  // settimana; approvazione admin nella Coda social prima di ogni pubblicazione).
  try {
    if (typeof generateSocialDraftFromEditoriale === 'function') generateSocialDraftFromEditoriale({ auto: true });
  } catch(eSoc) { warn.push('bozza social editoriale non creata: ' + eSoc.message); }
  try {
    PropertiesService.getScriptProperties().setProperty(OC_DRAFT_PROP_PFX_ + draftId, JSON.stringify(draft));
  } catch(eP) { warn.push('stato bozza non salvato: ' + eP.message); }
  try {
    if (!_updateLogRow_(draftId, { Stato:'inviato', Destinatari: res.count || 0 })) {
      warn.push('riga Storico non trovata (lo Storico potrebbe mostrare lo stato vecchio)');
    }
  } catch(eR) { warn.push('Storico non aggiornato: ' + eR.message); }

  return { ok:true, sent: res.count || 0, errors: res.errors || [], warn: warn };
}

/**
 * QA 20/08/2026 — riprende gli invii rimasti a meta' per esaurimento quota.
 *
 * Registrata nel CronDispatcher (ogni giorno alle 7). Cerca le bozze in stato
 * 'invio_parziale' e le fa proseguire da dove erano arrivate: chi ha gia'
 * ricevuto la newsletter e' elencato in draft.inviatiA e viene saltato, quindi
 * nessuno riceve doppioni.
 *
 * Una bozza per volta: se la quota si esaurisce di nuovo lo stato resta
 * parziale e domani si riprende ancora. Nessun invio parte senza che
 * l'autorizzazione sia gia' stata data — qui si completa un invio approvato,
 * non se ne inizia uno nuovo.
 */
function newsletterRiprendiInvii() {
  var P = PropertiesService.getScriptProperties();
  var tutte = P.getProperties();
  var pendenti = [];

  Object.keys(tutte).forEach(function(k) {
    if (k.indexOf(OC_DRAFT_PROP_PFX_) !== 0) return;
    var d; try { d = JSON.parse(tutte[k]); } catch(e) { return; }
    if (d && d.stato === 'invio_parziale' && d.authToken) pendenti.push(d);
  });

  if (!pendenti.length) {
    Logger.log('[newsletter] nessun invio da riprendere.');
    return { ok: true, pendenti: 0 };
  }

  // la piu' vecchia per prima: chi aspetta da piu' tempo viene servito prima
  pendenti.sort(function(a, b) { return String(a.createdAt || '').localeCompare(String(b.createdAt || '')); });
  var d = pendenti[0];

  Logger.log('[newsletter] riprendo ' + d.id + ' — gia' + "'" + ' serviti ' +
             ((d.inviatiA || []).length) + ', in coda ' + (pendenti.length - 1) + ' altre bozze');

  var res = adminConfirmSendWithToken(d.id, d.authToken);
  Logger.log('[newsletter] esito ripresa: ' + JSON.stringify(res));

  if (res && res.ok && !res.parziale) {
    try {
      if (typeof sendTelegram === 'function') {
        sendTelegram('✅ Newsletter "' + (d.soggetto || d.id) + '" completata: tutti i destinatari serviti.');
      }
    } catch(_t) {}
  }
  return { ok: true, pendenti: pendenti.length, ripresa: d.id, esito: res };
}

// ============================================================================
// v4.24.13 — AUTOMAZIONE NEWSLETTER LUNEDI 09:00 (con autorizzazione Telegram)
// Ogni lunedì ~09:00: prepara la bozza e invia la RICHIESTA DI AUTORIZZAZIONE
// su Telegram. NESSUN invio automatico ai lettori: l'invio parte solo quando
// l'admin apre il link dal bot e preme "Invia adesso".
// Flag: ScriptProperty OC_NL_LUNEDI_AUTH ('true'/'false') + trigger installato.
// ============================================================================

var OC_NL_AUTO_FLAG_ = 'OC_NL_LUNEDI_AUTH';

/** Handler del trigger (niente gate: i trigger non hanno contesto utente). */
function weeklyNewsletterAuthRequest() {
  // v4.25.14 — SUPERATA dal flusso Redazionale_v1 (creazione ven 18 → revisione →
  // richiesta al superadmin lun 10, con stamp anti-doppio). Se un vecchio trigger
  // la chiama ancora, delega al nuovo flusso invece di rigenerare una bozza fresca
  // (che ignorava le revisioni degli admin). Rimuovere il trigger: redazionaleSetup().
  if (typeof redazionaleLunedi === 'function') return redazionaleLunedi();
  try {
    var gen = _generateDigestDraftCore_({ maxBandi: 8, maxNews: 6, maxPodcast: 3 });
    if (!gen || !gen.ok) {
      Logger.log('[weeklyNewsletterAuthRequest] generazione fallita: ' + ((gen && gen.error) || '?'));
      try { if (typeof sendTelegram === 'function') sendTelegram('⚠️ Newsletter del lunedì: generazione bozza FALLITA (' + ((gen && gen.error) || 'errore') + '). Genera manualmente dalla pagina Digest.'); } catch(_){}
      return { ok:false, error: (gen && gen.error) || 'draft_failed' };
    }
    var req = _requestSendAuthorizationCore_(gen.id);
    Logger.log('[weeklyNewsletterAuthRequest] bozza ' + gen.id + ' -> telegram: ' + JSON.stringify(req && req.telegram));
    return { ok:true, draftId: gen.id, telegram: (req && req.telegram), approveUrl: (req && req.approveUrl) };
  } catch(e) {
    Logger.log('[weeklyNewsletterAuthRequest] ERRORE: ' + e.message);
    return { ok:false, error: e.message };
  }
}

/** Attiva il flag: installa il trigger lunedì 09:00 e RIMUOVE i vecchi invii automatici senza autorizzazione. */
function setupWeeklyNewsletterAuthTrigger(token) {
  if (!_isCurrentUserAdmin_(token)) return { ok:false, error:'forbidden' };
  var removed = [];
  // Rimuove duplicati propri + gli invii automatici del lunedì SENZA autorizzazione (evita doppioni)
  var DA_RIMUOVERE = { weeklyNewsletterAuthRequest:1, lunediMattina:1, sendDigestAuto:1, sendDigestAuto2coorti:1 };
  ScriptApp.getProjectTriggers().forEach(function(t){
    var fn = t.getHandlerFunction();
    if (DA_RIMUOVERE[fn]) { removed.push(fn); ScriptApp.deleteTrigger(t); }
  });
  ScriptApp.newTrigger('weeklyNewsletterAuthRequest')
    .timeBased().onWeekDay(ScriptApp.WeekDay.MONDAY).atHour(9).create();
  PropertiesService.getScriptProperties().setProperty(OC_NL_AUTO_FLAG_, 'true');
  return { ok:true, attivo:true, rimossi: removed,
           nota: 'Ogni lunedì ~09:00 (finestra GAS 9-10): bozza + richiesta autorizzazione su Telegram. Nessun invio senza la tua conferma.' };
}

/** Disattiva il flag: rimuove il trigger. */
function removeWeeklyNewsletterAuthTrigger(token) {
  if (!_isCurrentUserAdmin_(token)) return { ok:false, error:'forbidden' };
  var removed = 0;
  ScriptApp.getProjectTriggers().forEach(function(t){
    if (t.getHandlerFunction() === 'weeklyNewsletterAuthRequest') { removed++; ScriptApp.deleteTrigger(t); }
  });
  PropertiesService.getScriptProperties().setProperty(OC_NL_AUTO_FLAG_, 'false');
  return { ok:true, attivo:false, rimossi: removed };
}

/** Stato del flag + trigger (per la UI). */
function getWeeklyNewsletterAuthStatus(token) {
  if (!_isCurrentUserAdmin_(token)) return { ok:false, error:'forbidden' };
  var found = false;
  try {
    ScriptApp.getProjectTriggers().forEach(function(t){
      if (t.getHandlerFunction() === 'weeklyNewsletterAuthRequest') found = true;
    });
  } catch(e) { return { ok:false, error: e.message }; }
  return { ok:true, attivo: found,
           flag: PropertiesService.getScriptProperties().getProperty(OC_NL_AUTO_FLAG_) === 'true' };
}

// v4.18.39 (audit 2026-05-14) — Rimosse 2 funzioni morte:
//   • adminGetMailingList()       — duplicato di getMailingList() in Codice.js (sistema attivo)
//   • adminSetMailingListRow(row) — duplicato di saveMailing() in Codice.js
// Il pannello mailing list usa getMailingList/saveMailing/deleteMailing/toggleMailingField
// definiti in Codice.js (riga 2182+).

// ================== PRIVATE HELPERS ==================

function _loadDraft_(id) {
  if (!id) return null;
  var json = PropertiesService.getScriptProperties().getProperty(OC_DRAFT_PROP_PFX_ + id);
  if (!json) return null;
  try { return JSON.parse(json); } catch(e) { return null; }
}

function _updateLogRow_(id, patch) {
  var sh = _getOrCreateSheet_(OC_NL_SHEET_, ['ID','Data','Soggetto','Destinatari','Stato','Autore','Token']);
  var vals = sh.getDataRange().getValues();
  // v4.24.14 FIX — il vecchio match esatto sull'header saltava la scrittura IN SILENZIO
  // se l'intestazione differiva (spazi/maiuscole): l'email partiva ma lo Storico restava
  // su bozza/in_attesa. Ora: match case-insensitive + auto-riparazione (colonna mancante
  // viene aggiunta in coda) + log.
  var header = vals[0].map(function(h){ return String(h || '').trim(); });
  var col = {};
  header.forEach(function(h, idx){ col[h.toLowerCase()] = idx; });
  Object.keys(patch).forEach(function(k){
    if (col[k.toLowerCase()] == null) {
      header.push(k);
      var newIdx = header.length - 1;
      sh.getRange(1, newIdx + 1).setValue(k);
      col[k.toLowerCase()] = newIdx;
      Logger.log('[_updateLogRow_] colonna mancante "' + k + '" aggiunta a ' + OC_NL_SHEET_);
    }
  });
  for (var i = vals.length-1; i >= 1; i--) {
    if (String(vals[i][0]).trim() === String(id).trim()) {
      Object.keys(patch).forEach(function(k){
        sh.getRange(i+1, col[k.toLowerCase()]+1).setValue(patch[k]);
      });
      return true;
    }
  }
  Logger.log('[_updateLogRow_] riga NON trovata per id=' + id);
  return false;
}

function _getOrCreateSheet_(name, headers) {
  // Sprint 1.3 (2026-05-01) FIX: getActive() ritorna null in standalone scripts
  var ss = (typeof getMainSS === 'function') ? getMainSS() : SpreadsheetApp.getActive();
  if (!ss) throw new Error('Spreadsheet non disponibile (manca SHEET_ID nelle Script Properties)');
  var sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
    sh.setFrozenRows(1);
  } else {
    // Assicura che gli header esistano
    var firstRow = sh.getRange(1, 1, 1, Math.max(headers.length, sh.getLastColumn() || headers.length)).getValues()[0];
    var empty = firstRow.every(function(c){ return String(c||'').trim() === ''; });
    if (empty) {
      sh.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
      sh.setFrozenRows(1);
    }
  }
  return sh;
}

function _makeToken_() {
  return Utilities.getUuid().replace(/-/g, '').substring(0, 24);
}

function _safeEmail_() {
  try { return Session.getActiveUser().getEmail() || ''; } catch(e) { return ''; }
}

function _safeCall_(fn, fallback) {
  try { return fn(); } catch(e) { return fallback; }
}

// ============================================================================
// EDITOR CONTENUTI DIGEST — carica/salva bozza per modifica manuale
// ============================================================================

/**
 * Carica la bozza digest corrente per l'editor di contenuti.
 * Ritorna le sezioni con i singoli item (titolo, tipo, incluso).
 * @param {string} token sessione admin
 * @return {Object} {ok, draftId, sezioni:[{nome, items:[{idx, titolo, ente?, tipo, incluso}]}]}
 */
function getDigestDraftForEdit(token) {
  if (typeof _isCurrentUserAdmin_ !== 'function' || !_isCurrentUserAdmin_(token)) return { ok: false, error: 'forbidden' };

  // Cerca la bozza redazionale corrente, fallback all'ultima bozza newsletter
  var props = PropertiesService.getScriptProperties();
  var draftId = props.getProperty('OC_RED_WEEK_DRAFT') || '';
  var draft = draftId ? _loadDraft_(draftId) : null;

  // Fallback: cerca l'ultima bozza dal log
  if (!draft) {
    try {
      var sh = _getOrCreateSheet_(OC_NL_SHEET_, ['ID','Data','Soggetto','Destinatari','Stato','Autore','Token']);
      var vals = sh.getDataRange().getValues();
      for (var r = vals.length - 1; r >= 1; r--) {
        var stato = String(vals[r][4] || '').toLowerCase();
        if (stato === 'bozza' || stato === 'in_attesa_approvazione') {
          draftId = String(vals[r][0] || '');
          draft = _loadDraft_(draftId);
          if (draft) break;
        }
      }
    } catch (_) {}
  }

  if (!draft) return { ok: false, error: 'Nessuna bozza digest trovata. Genera prima una bozza (Prepara newsletter o Rigenera mix).' };

  function _mapItems(arr, tipo) {
    return (arr || []).map(function(it, i) {
      return {
        idx: i,
        titolo: String(it.titolo || it.Titolo || '(senza titolo)'),
        ente: String(it.ente || it.Ente || it.fonte || it.Fonte || ''),
        tipo: tipo,
        incluso: true
      };
    });
  }

  var sezioni = [];
  sezioni.push({ nome: 'News', key: 'news', items: _mapItems(draft.news, 'news') });   // v4.45.0 — news prima dei bandi
  sezioni.push({ nome: 'Bandi in scadenza', key: 'bandiUrgenti', items: _mapItems(draft.bandiUrgenti, 'bando') });
  sezioni.push({ nome: 'Bandi recenti', key: 'bandiRecenti', items: _mapItems(draft.bandiRecenti, 'bando') });
  sezioni.push({ nome: 'Podcast', key: 'podcast', items: _mapItems(draft.podcast, 'podcast') });
  sezioni.push({ nome: 'Video', key: 'video', items: _mapItems(draft.video, 'video') });
  sezioni.push({ nome: 'Libri', key: 'libri', items: _mapItems(draft.libri, 'libro') });

  return { ok: true, draftId: draftId, sezioni: sezioni };
}

/**
 * Salva le modifiche manuali alla bozza digest (rimozione/riordino items).
 * @param {string} draftId
 * @param {Object} modifiche {key: [indici_da_mantenere_in_ordine]}
 *   Es: { news: [0,2,1], bandiUrgenti: [0,1], podcast: [] }
 *   Gli indici si riferiscono alle posizioni ORIGINALI; l'ordine nell'array
 *   è il NUOVO ordine desiderato.
 * @param {string} token sessione admin
 * @return {Object} {ok, counts}
 */
function saveDigestDraftEdit(draftId, modifiche, token) {
  if (typeof _isCurrentUserAdmin_ !== 'function' || !_isCurrentUserAdmin_(token)) return { ok: false, error: 'forbidden' };
  if (!draftId) return { ok: false, error: 'draftId mancante' };
  var draft = _loadDraft_(draftId);
  if (!draft) return { ok: false, error: 'Bozza ' + draftId + ' non trovata' };

  modifiche = modifiche || {};
  var keys = ['bandiUrgenti', 'bandiRecenti', 'news', 'podcast', 'video', 'libri'];
  keys.forEach(function(k) {
    if (!modifiche.hasOwnProperty(k)) return; // sezione non modificata
    var orig = draft[k] || [];
    var indici = modifiche[k] || [];
    var nuovi = [];
    indici.forEach(function(i) {
      if (i >= 0 && i < orig.length) nuovi.push(orig[i]);
    });
    draft[k] = nuovi;
  });

  PropertiesService.getScriptProperties().setProperty(OC_DRAFT_PROP_PFX_ + draftId, JSON.stringify(draft));

  return {
    ok: true, draftId: draftId,
    counts: {
      bandiUrgenti: (draft.bandiUrgenti || []).length,
      bandiRecenti: (draft.bandiRecenti || []).length,
      news: (draft.news || []).length,
      podcast: (draft.podcast || []).length,
      video: (draft.video || []).length,
      libri: (draft.libri || []).length
    }
  };
}