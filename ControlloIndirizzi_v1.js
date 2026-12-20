/**
 * v4.56.0 — CONTROLLO E MANUTENZIONE DEI FOGLI INDIRIZZI.
 *
 * Controlla MailingList, Utenti, ContactsMatrix, CRM_Leads e RichiestePrenotazione
 * e classifica i problemi per gravità:
 *
 *  CRITICO
 *   - formato          email non valida (gli invii falliscono o finiscono altrove)
 *   - disiscritto_attivo   attivo in MailingList ma disiscritto (art. 21 GDPR)
 *   - ruolo_non_autorizzato  admin/editor in Utenti non presente tra gli admin previsti
 *                      né tra i ruoli approvati (approvaRuoliAttuali): segnala ogni
 *                      nuovo admin/editor o cambio di ruolo dopo l'ultima approvazione
 *   - formula          cella che inizia con = + - @ (formula nel foglio: rischio di
 *                      esecuzione all'apertura o all'esportazione CSV)
 *   - attivo_senza_conferma  iscritto newsletter dopo l'entrata in vigore del doppio
 *                      opt-in, attivo ma non confermato
 *  AVVISO
 *   - refuso           dominio con un errore di battitura noto (es. libero.i)
 *   - duplicato        stessa email su più righe dello stesso foglio
 *   - prova            indirizzi di test o usa-e-getta
 *   - sospetto         nome con link o codice (tipico dei bot)
 *   - matrix_senza_consenso  contatto Matrix senza data del consenso
 *  CORREGGIBILE IN AUTOMATICO
 *   - normalizzabile   spazi o maiuscole nell'email
 *
 * Correzioni:
 *   - sicure (applicaCorrezioniSicureIndirizzi / ?op=indirizziApply):
 *       normalizzazione spazi/maiuscole; Attivo=FALSE per i disiscritti ancora attivi.
 *   - refusi (correggiRefusiIndirizzi / ?op=indirizziApply&refusi=1):
 *       sostituisce il dominio sbagliato con quello corretto in tutti i fogli
 *       con dati personali. Solo per i refusi dell'elenco, mai per ipotesi.
 *   - tutto il resto si segnala e si decide a mano.
 */

var OC_IND_FOGLI = ['MailingList', 'Utenti', 'ContactsMatrix', 'CRM_Leads', 'RichiestePrenotazione'];

/** Refusi di dominio noti → dominio corretto. Solo corrispondenze esatte. */
var OC_IND_REFUSI = {
  'libero.i': 'libero.it', 'libero.ti': 'libero.it', 'libero.itt': 'libero.it', 'liberp.it': 'libero.it', 'libreo.it': 'libero.it', 'lbero.it': 'libero.it',
  'gmail.co': 'gmail.com', 'gmail.con': 'gmail.com', 'gmail.cm': 'gmail.com', 'gmail.om': 'gmail.com', 'gmail.cmo': 'gmail.com', 'gmail.comm': 'gmail.com',
  'gmail.it': 'gmail.com', 'gmial.com': 'gmail.com', 'gmai.com': 'gmail.com', 'gamil.com': 'gmail.com', 'gnail.com': 'gmail.com', 'gmaill.com': 'gmail.com', 'gmail.c': 'gmail.com',
  'hotmail.i': 'hotmail.it', 'hotmial.it': 'hotmail.it', 'hotmail.con': 'hotmail.com', 'hotmal.it': 'hotmail.it',
  'yahoo.i': 'yahoo.it', 'yaho.it': 'yahoo.it', 'yahoo.con': 'yahoo.com',
  'virgilio.i': 'virgilio.it', 'virgillio.it': 'virgilio.it', 'tiscali.i': 'tiscali.it', 'alice.i': 'alice.it',
  'outlook.i': 'outlook.it', 'outlok.it': 'outlook.it', 'outlook.con': 'outlook.com', 'outlok.com': 'outlook.com',
  'icloud.co': 'icloud.com', 'icloud.con': 'icloud.com', 'pec.i': 'pec.it', 'legalmail.i': 'legalmail.it'
};

var OC_IND_PROVA = /(^|\.)(example\.(com|org|net|it)|test\.(com|it)|mailinator\.com|yopmail\.(com|fr)|guerrillamail\.\w+|tempmail\.\w+|10minutemail\.\w+|trashmail\.\w+|sharklasers\.com|dispostable\.com|maildrop\.cc)$/i;
var OC_IND_EMAIL_RE = /^[a-z0-9._%+'\-]+@[a-z0-9.\-]+\.[a-z]{2,}$/i;

function _ocIndSS_() {
  return (typeof getMainSS === 'function') ? getMainSS() : SpreadsheetApp.getActiveSpreadsheet();
}

function _ocIndColEmail_(h) {
  var i;
  for (i = 0; i < h.length; i++) if (/^e-?mail$/i.test(h[i])) return i;
  for (i = 0; i < h.length; i++) if (/e-?mail/i.test(h[i]) && !/(sent|inviat|stato|consens|hash)/i.test(h[i])) return i;
  return -1;
}

function _ocIndCol_(h, re) {
  for (var i = 0; i < h.length; i++) if (re.test(h[i])) return i;
  return -1;
}

function _ocIndVero_(v) {
  return v === true || v === 1 || /^(true|vero|si|sì|1)$/i.test(String(v == null ? '' : v).trim());
}

/** Impronta di un'email (le email non si salvano in chiaro nelle Proprietà). */
function _ocIndImpronta_(email) {
  var b = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, 'ruolo:' + String(email || '').trim().toLowerCase());
  return b.map(function (x) { return ('0' + ((x + 256) % 256).toString(16)).slice(-2); }).join('').slice(0, 24);
}

/** Ruoli approvati: { impronta: ruolo } da OC_RUOLI_APPROVATI. */
function _ocIndRuoliApprovati_() {
  try { return JSON.parse(PropertiesService.getScriptProperties().getProperty('OC_RUOLI_APPROVATI') || '{}') || {}; } catch (e) { return {}; }
}

function _ocIndAdmin_() {
  var set = {};
  try { (typeof OC_ADMIN_EMAILS !== 'undefined' ? OC_ADMIN_EMAILS : []).forEach(function (e) { set[String(e).toLowerCase().trim()] = true; }); } catch (e) {}
  try {
    String(PropertiesService.getScriptProperties().getProperty('OC_ADMIN_EMAILS') || '').split(',')
      .forEach(function (e) { e = e.toLowerCase().trim(); if (e) set[e] = true; });
  } catch (e) {}
  return set;
}

/** Analizza un indirizzo: ritorna l'elenco dei problemi (senza contesto di foglio). */
function _ocIndAnalizzaEmail_(grezza) {
  var out = [];
  var s = String(grezza == null ? '' : grezza);
  if (/^[=+\-@]/.test(s.trim())) out.push({ tipo: 'formula', gravita: 'critico' });
  var norm = s.trim().toLowerCase();
  if (s !== norm && OC_IND_EMAIL_RE.test(norm)) out.push({ tipo: 'normalizzabile', gravita: 'auto', corretta: norm });
  if (!OC_IND_EMAIL_RE.test(norm)) {
    out.push({ tipo: 'formato', gravita: 'critico' });
    // un dominio troncato (es. libero.i) non passa il formato ma può essere un refuso noto
  }
  var dom = norm.split('@')[1] || '';
  if (OC_IND_REFUSI[dom]) out.push({ tipo: 'refuso', gravita: 'avviso', corretta: norm.split('@')[0] + '@' + OC_IND_REFUSI[dom] });
  if (dom && OC_IND_PROVA.test(dom)) out.push({ tipo: 'prova', gravita: 'avviso' });
  // un refuso noto non è anche un "formato" da decidere a mano
  if (out.some(function (p) { return p.tipo === 'refuso'; })) out = out.filter(function (p) { return p.tipo !== 'formato'; });
  return out;
}

/** Esegue il controllo su tutti i fogli. Non scrive nulla. */
function _ocIndControlla_() {
  var ss = _ocIndSS_();
  var dis = {};
  try { dis = (typeof _ocDisiscritti_ === 'function') ? _ocDisiscritti_() : {}; } catch (e) {}
  var admin = _ocIndAdmin_();
  var approvati = _ocIndRuoliApprovati_();
  var cutoff = null;
  try { cutoff = (typeof _ocPrivacyCutoff_ === 'function') ? _ocPrivacyCutoff_() : null; } catch (e) {}

  var problemi = [], fogli = {};
  OC_IND_FOGLI.forEach(function (nome) {
    var sh = ss.getSheetByName(nome);
    if (!sh) { fogli[nome] = 'assente'; return; }
    if (sh.getLastRow() < 2) { fogli[nome] = 0; return; }
    var v = sh.getDataRange().getValues();
    var h = v[0].map(function (x) { return String(x || '').trim(); });
    var iE = _ocIndColEmail_(h);
    if (iE < 0) { fogli[nome] = 'colonna email non trovata'; return; }
    var iAtt = _ocIndCol_(h, /^attivo$/i), iStato = _ocIndCol_(h, /^stato$/i), iRuolo = _ocIndCol_(h, /^ruolo$/i);
    var iNome = _ocIndCol_(h, /^(nome|name|referente)$/i);
    var iData = _ocIndCol_(h, /^(dataiscrizione|data_iscrizione|timestampconsenso|timestamp|data)$/i);
    var iCons = _ocIndCol_(h, /^consent_timestamp$/i);
    var visti = {}, righe = 0;

    for (var r = 1; r < v.length; r++) {
      var grezza = v[r][iE];
      if (String(grezza == null ? '' : grezza).trim() === '') continue;
      righe++;
      var riga = r + 1;
      var em = String(grezza).trim().toLowerCase();
      var base = { foglio: nome, riga: riga, email: (typeof _ocMaschera_ === 'function') ? _ocMaschera_(em) : em, _email: em };
      var add = function (p) { var o = {}; for (var k in base) o[k] = base[k]; for (var k2 in p) o[k2] = p[k2]; problemi.push(o); };

      _ocIndAnalizzaEmail_(grezza).forEach(add);

      if (visti[em]) add({ tipo: 'duplicato', gravita: 'avviso', primaRiga: visti[em] });
      else visti[em] = riga;

      // celle con formule in qualunque colonna testuale della riga
      for (var c = 0; c < v[r].length; c++) {
        if (c === iE) continue;
        var cel = v[r][c];
        if (typeof cel === 'string' && /^[=+@]/.test(cel) && cel.length > 1 && !/^\+\d[\d\s]{5,}$/.test(cel)) {
          add({ tipo: 'formula', gravita: 'critico', colonna: h[c] || ('col' + (c + 1)) });
          break;
        }
      }
      if (iNome >= 0) {
        var nm = String(v[r][iNome] || '');
        if (/https?:\/\/|www\.|<\s*\w|\{\{|javascript:/i.test(nm)) add({ tipo: 'sospetto', gravita: 'avviso', colonna: h[iNome] });
      }

      if (nome === 'MailingList' && iAtt >= 0 && _ocIndVero_(v[r][iAtt])) {
        if (dis[em]) add({ tipo: 'disiscritto_attivo', gravita: 'critico', correggibile: true });
        var st = iStato >= 0 ? String(v[r][iStato] || '').toLowerCase().trim() : '';
        var d = iData >= 0 ? v[r][iData] : null;
        d = (d instanceof Date) ? d : (d ? new Date(d) : null);
        if (cutoff && d && !isNaN(d.getTime()) && d.getTime() >= cutoff.getTime() && st !== 'confermato') {
          add({ tipo: 'attivo_senza_conferma', gravita: 'critico', stato: st || '(vuoto)' });
        }
      }
      if (nome === 'Utenti' && iRuolo >= 0) {
        var ruolo = String(v[r][iRuolo] || '').toLowerCase().trim();
        if ((ruolo === 'admin' || ruolo === 'editor') && !admin[em] && approvati[_ocIndImpronta_(em)] !== ruolo) {
          add({ tipo: 'ruolo_non_autorizzato', gravita: 'critico', ruolo: ruolo });
        }
      }
      if (nome === 'ContactsMatrix' && iCons >= 0 && !v[r][iCons]) {
        add({ tipo: 'matrix_senza_consenso', gravita: 'avviso' });
      }
    }
    fogli[nome] = righe;
  });

  var conta = { critico: 0, avviso: 0, auto: 0 }, perTipo = {};
  problemi.forEach(function (p) { conta[p.gravita] = (conta[p.gravita] || 0) + 1; perTipo[p.tipo] = (perTipo[p.tipo] || 0) + 1; });
  return { fogli: fogli, conta: conta, perTipo: perTipo, problemi: problemi };
}

/** Versione pubblicabile del rapporto: email mascherate, nessun indirizzo in chiaro. */
function _ocIndRapporto_(res) {
  return {
    ok: true,
    generato: new Date().toISOString(),
    righePerFoglio: res.fogli,
    totali: res.conta,
    perTipo: res.perTipo,
    critici: res.problemi.filter(function (p) { return p.gravita === 'critico'; }).map(_ocIndPulisci_),
    avvisi: res.problemi.filter(function (p) { return p.gravita === 'avviso'; }).map(_ocIndPulisci_),
    correggibiliInAutomatico: res.problemi.filter(function (p) { return p.gravita === 'auto' || p.correggibile; }).length
  };
}

function _ocIndPulisci_(p) {
  var o = {};
  for (var k in p) if (k !== '_email' && k !== 'corretta') o[k] = p[k];
  if (p.corretta) o.proposta = (typeof _ocMaschera_ === 'function') ? _ocMaschera_(p.corretta) : p.corretta;
  return o;
}

/** Sostituisce un'email con un'altra in tutte le celle dei fogli con dati personali. */
function _ocIndSostituisciEmail_(vecchia, nuova) {
  vecchia = String(vecchia || '').trim().toLowerCase();
  nuova = String(nuova || '').trim().toLowerCase();
  if (!vecchia || !OC_IND_EMAIL_RE.test(nuova) || vecchia === nuova) return 0;
  var ss = _ocIndSS_(), n = 0;
  var fogli = (typeof OC_PRIV_FOGLI_PERSONALI !== 'undefined') ? OC_PRIV_FOGLI_PERSONALI : OC_IND_FOGLI;
  fogli.forEach(function (nome) {
    var sh = ss.getSheetByName(nome);
    if (!sh || sh.getLastRow() < 2) return;
    var rg = sh.getDataRange(), v = rg.getValues(), cambi = false;
    for (var r = 1; r < v.length; r++) {
      for (var c = 0; c < v[r].length; c++) {
        if (typeof v[r][c] === 'string' && v[r][c].trim().toLowerCase() === vecchia) {
          sh.getRange(r + 1, c + 1).setValue(nuova); n++; cambi = true;
        }
      }
    }
  });
  return n;
}

/**
 * Applica le correzioni. opts.refusi=true corregge anche i domini sbagliati noti.
 * Non tocca mai ruoli, duplicati, formule o indirizzi non validi: quelli si decidono a mano.
 */
function _ocIndApplica_(opts) {
  opts = opts || {};
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return { ok: false, errore: 'occupato, riprova tra poco' };
  var fatti = { normalizzate: 0, disattivati: 0, refusiCorretti: 0, celleAggiornate: 0 };
  try {
    var ss = _ocIndSS_();
    var res = _ocIndControlla_();
    res.problemi.forEach(function (p) {
      var sh = ss.getSheetByName(p.foglio);
      if (!sh) return;
      var h = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(function (x) { return String(x || '').trim(); });
      if (p.tipo === 'normalizzabile') {
        var iE = _ocIndColEmail_(h);
        if (iE >= 0) { sh.getRange(p.riga, iE + 1).setValue(p.corretta); fatti.normalizzate++; }
      } else if (p.tipo === 'disiscritto_attivo') {
        var iA = _ocIndCol_(h, /^attivo$/i);
        if (iA >= 0) { sh.getRange(p.riga, iA + 1).setValue(false); fatti.disattivati++; }
      }
    });
    if (opts.refusi) {
      var fatti_ = {};
      res.problemi.forEach(function (p) {
        if (p.tipo !== 'refuso' || fatti_[p._email]) return;
        fatti_[p._email] = true;
        var n = _ocIndSostituisciEmail_(p._email, p.corretta);
        if (n) { fatti.refusiCorretti++; fatti.celleAggiornate += n; }
      });
    }
    try { if (typeof __ocPrefCache !== 'undefined') __ocPrefCache = null; } catch (e) {}
  } finally {
    lock.releaseLock();
  }
  Logger.log('[indirizzi] correzioni: ' + JSON.stringify(fatti));
  var dopo = _ocIndRapporto_(_ocIndControlla_());
  return { ok: true, applicate: fatti, dopo: { totali: dopo.totali, perTipo: dopo.perTipo } };
}

// ------------------------------------------------------- funzioni pubbliche ---

/** Rapporto (admin). */
function controlloIndirizzi(token) {
  if (!_ocSoloInterno_(token)) return _ocVietato_('controlloIndirizzi');
  return _ocIndRapporto_(_ocIndControlla_());
}

/** Da eseguire nell'editor: rapporto nel registro di esecuzione. */
function anteprimaControlloIndirizzi() {
  if (!_ocSoloInterno_()) return _ocVietato_('anteprimaControlloIndirizzi');
  var r = _ocIndRapporto_(_ocIndControlla_());
  Logger.log(JSON.stringify(r, null, 2));
  return r;
}

/** Da eseguire nell'editor: solo correzioni sicure (spazi/maiuscole, disiscritti ancora attivi). */
function applicaCorrezioniSicureIndirizzi() {
  if (!_ocSoloInterno_()) return _ocVietato_('applicaCorrezioniSicureIndirizzi');
  var r = _ocIndApplica_({ refusi: false });
  Logger.log(JSON.stringify(r, null, 2));
  return r;
}

/** Da eseguire nell'editor: correzioni sicure + domini sbagliati noti (es. libero.i → libero.it). */
function correggiRefusiIndirizzi() {
  if (!_ocSoloInterno_()) return _ocVietato_('correggiRefusiIndirizzi');
  var r = _ocIndApplica_({ refusi: true });
  Logger.log(JSON.stringify(r, null, 2));
  return r;
}

/**
 * Da eseguire nell'editor dopo aver verificato gli admin/editor: registra i ruoli
 * attuali come approvati (solo impronte, nessuna email in chiaro). I controlli
 * successivi segnaleranno solo admin/editor nuovi o con ruolo cambiato.
 */
function approvaRuoliAttuali() {
  if (!_ocSoloInterno_()) return _ocVietato_('approvaRuoliAttuali');
  var sh = _ocIndSS_().getSheetByName('Utenti');
  if (!sh || sh.getLastRow() < 2) return { ok: false, errore: 'foglio Utenti vuoto' };
  var v = sh.getDataRange().getValues();
  var h = v[0].map(function (x) { return String(x || '').trim(); });
  var iE = _ocIndColEmail_(h), iR = _ocIndCol_(h, /^ruolo$/i);
  if (iE < 0 || iR < 0) return { ok: false, errore: 'colonne Email/Ruolo non trovate' };
  var mappa = {}, conta = { admin: 0, editor: 0 };
  for (var r = 1; r < v.length; r++) {
    var em = String(v[r][iE] || '').trim().toLowerCase();
    var ruolo = String(v[r][iR] || '').toLowerCase().trim();
    if (!em || (ruolo !== 'admin' && ruolo !== 'editor')) continue;
    mappa[_ocIndImpronta_(em)] = ruolo; conta[ruolo]++;
  }
  PropertiesService.getScriptProperties().setProperty('OC_RUOLI_APPROVATI', JSON.stringify(mappa));
  var r2 = { ok: true, approvati: conta, data: new Date().toISOString() };
  Logger.log('[indirizzi] ruoli approvati: ' + JSON.stringify(r2));
  return r2;
}
