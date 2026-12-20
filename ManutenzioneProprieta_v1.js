/**
 * v4.55.1 — Manutenzione delle Proprietà script.
 *
 * Problema: l'editor Apps Script mostra solo 50 proprietà e, oltre quel numero,
 * non permette di aggiungerne a mano. Quasi tutte sono bozze newsletter
 * (OC_NL_DRAFT_*) ormai inviate o abbandonate. Le bozze inviate contengono
 * anche l'elenco delle email dei destinatari (inviatiA): tenerle oltre il
 * necessario è contrario alla minimizzazione (art. 5.1.c-e GDPR).
 * Lo storico degli invii resta nel foglio NewsletterLog.
 *
 * Regole di pulizia (nessuna eccezione silenziosa):
 *   - 'inviato' / 'inviata'          → si elimina se più vecchia di 7 giorni
 *   - 'bozza' / 'in_attesa_approvazione' → si elimina se più vecchia di 30 giorni
 *   - 'invio_parziale' / 'invio_in_corso' → MAI (servono a riprendere l'invio)
 *   - JSON illeggibile o data sconosciuta → si tiene e si segnala
 *   - la bozza più recente si tiene sempre (serve a ?op=nlProva)
 *
 * Uso:
 *   - dall'editor: eseguire anteprimaPuliziaBozze, poi pulisciBozzeNewsletter
 *   - da URL:      ?op=bozzePulisciDry&k=…  /  ?op=bozzePulisciApply&k=…
 *   - chiave:      eseguire impostaChiaveEndpoint dall'editor (vedi sotto)
 */

var OC_BOZZE_GIORNI_INVIATE_ = 7;
var OC_BOZZE_GIORNI_FERME_ = 30;

/** Data della bozza: createdAt, altrimenti dall'id DRyyyymmddhhmmss. */
function _ocBozzaData_(chiave, d) {
  var s = d && (d.sentAt || d.createdAt);
  if (s) {
    var t = new Date(s);
    if (!isNaN(t.getTime())) return t;
  }
  var m = /DR(\d{4})(\d{2})(\d{2})/.exec(String(chiave));
  if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return null;
}

/** Calcola cosa eliminare. Non scrive nulla. */
function _ocBozzeDaPulire_(adesso) {
  var props = PropertiesService.getScriptProperties();
  var tutte = props.getProperties();
  var pfx = (typeof OC_DRAFT_PROP_PFX_ !== 'undefined') ? OC_DRAFT_PROP_PFX_ : 'OC_NL_DRAFT_';
  var ora = (adesso || new Date()).getTime();
  var giorno = 24 * 3600 * 1000;

  var chiavi = Object.keys(tutte).filter(function (k) { return k.indexOf(pfx) === 0; }).sort();
  var ultima = chiavi.length ? chiavi[chiavi.length - 1] : '';
  var elimina = [], tieni = [];

  chiavi.forEach(function (k) {
    var d = null;
    try { d = JSON.parse(tutte[k]); } catch (e) {}
    var stato = d ? String(d.stato || '').toLowerCase() : '';
    var data = _ocBozzaData_(k, d);
    var eta = data ? Math.floor((ora - data.getTime()) / giorno) : null;
    var voce = { chiave: k, stato: stato || (d ? '(vuoto)' : '(illeggibile)'), giorni: eta };

    var motivo = '';
    if (k === ultima) motivo = 'più recente';
    else if (!d) motivo = 'illeggibile';
    else if (eta === null) motivo = 'data sconosciuta';
    else if (stato === 'invio_parziale' || stato === 'invio_in_corso') motivo = 'invio da completare';
    else if ((stato === 'inviato' || stato === 'inviata') && eta > OC_BOZZE_GIORNI_INVIATE_) motivo = '';
    else if ((stato === 'bozza' || stato === 'in_attesa_approvazione' || stato === '(vuoto)' || stato === '') && eta > OC_BOZZE_GIORNI_FERME_) motivo = '';
    else motivo = 'recente';

    if (motivo) { voce.motivo = motivo; tieni.push(voce); }
    else elimina.push(voce);
  });

  return {
    proprietaTotali: Object.keys(tutte).length,
    bozzeTotali: chiavi.length,
    daEliminare: elimina,
    daTenere: tieni,
    proprietaDopo: Object.keys(tutte).length - elimina.length
  };
}

/** Esegue la pulizia (opts.applica=true) o ne mostra l'anteprima. */
function _ocPulisciBozze_(opts) {
  opts = opts || {};
  var piano = _ocBozzeDaPulire_();
  var res = {
    ok: true,
    applicato: !!opts.applica,
    proprietaTotali: piano.proprietaTotali,
    bozzeTotali: piano.bozzeTotali,
    eliminate: piano.daEliminare.length,
    tenute: piano.daTenere,
    proprietaDopo: piano.proprietaDopo,
    elenco: piano.daEliminare.map(function (v) { return v.chiave + ' (' + v.stato + ', ' + v.giorni + ' gg)'; })
  };
  if (!opts.applica) return res;

  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return { ok: false, errore: 'occupato, riprova tra poco' };
  try {
    var props = PropertiesService.getScriptProperties();
    var errori = [];
    piano.daEliminare.forEach(function (v) {
      try { props.deleteProperty(v.chiave); } catch (e) { errori.push(v.chiave + ': ' + e.message); }
    });
    res.errori = errori;
    res.eliminate = piano.daEliminare.length - errori.length;
    res.proprietaDopo = props.getKeys().length;
  } finally {
    lock.releaseLock();
  }
  Logger.log('[proprieta] bozze eliminate: ' + res.eliminate + ' — proprietà rimaste: ' + res.proprietaDopo);
  return res;
}

/** Da eseguire nell'editor: mostra nel registro cosa verrebbe eliminato. */
function anteprimaPuliziaBozze() {
  if (!_ocSoloInterno_()) return _ocVietato_('anteprimaPuliziaBozze');
  var r = _ocPulisciBozze_({ applica: false });
  Logger.log(JSON.stringify(r, null, 2));
  return r;
}

/** Da eseguire nell'editor: elimina le bozze vecchie secondo le regole sopra. */
function pulisciBozzeNewsletter() {
  if (!_ocSoloInterno_()) return _ocVietato_('pulisciBozzeNewsletter');
  var r = _ocPulisciBozze_({ applica: true });
  Logger.log(JSON.stringify(r, null, 2));
  return r;
}

/**
 * Da eseguire nell'editor: crea una chiave nuova e casuale per gli endpoint
 * admin (OC_ENDPOINT_KEY). Da quel momento 'sinopia2026' non vale più.
 * La chiave compare UNA volta nel registro di esecuzione: copiarla subito nel
 * gestore di password. Rieseguire la funzione genera una chiave diversa.
 */
function impostaChiaveEndpoint() {
  if (!_ocSoloInterno_()) return _ocVietato_('impostaChiaveEndpoint');
  var chiave = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '').slice(0, 32);
  PropertiesService.getScriptProperties().setProperty('OC_ENDPOINT_KEY', chiave);
  Logger.log('Nuova chiave OC_ENDPOINT_KEY (copiala nel gestore di password): ' + chiave);
  return 'Chiave impostata: la trovi nel registro di esecuzione.';
}

/** Stringa casuale di n caratteri (lettere e cifre, senza caratteri ambigui). */
function _ocCasuale_(n) {
  var alfabeto = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  var byte = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, Utilities.getUuid() + Utilities.getUuid() + Date.now());
  var byte2 = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, Utilities.getUuid() + Utilities.getUuid());
  var tutti = byte.concat(byte2), out = '';
  for (var i = 0; i < n; i++) out += alfabeto.charAt(((tutti[i % tutti.length] + 256) % 256) % alfabeto.length);
  return out;
}

/**
 * Da eseguire nell'editor: sostituisce ADMIN_PASSWORD ed EDITOR_PASSWORD con
 * due password nuove di 24 caratteri. Servono solo all'accesso via API (doPost):
 * il sito e il magic-link non le usano. Le nuove password compaiono UNA volta
 * nel registro di esecuzione.
 */
function rinnovaPasswordAdminEditor() {
  if (!_ocSoloInterno_()) return _ocVietato_('rinnovaPasswordAdminEditor');
  var adm = _ocCasuale_(24), edt = _ocCasuale_(24);
  var P = PropertiesService.getScriptProperties();
  P.setProperty('ADMIN_PASSWORD', adm);
  P.setProperty('EDITOR_PASSWORD', edt);
  Logger.log('Nuova ADMIN_PASSWORD (copiala nel gestore di password): ' + adm);
  Logger.log('Nuova EDITOR_PASSWORD (copiala nel gestore di password): ' + edt);
  return 'Password rinnovate: le trovi nel registro di esecuzione.';
}

/** Da eseguire nell'editor: abilita l'invio della mail di regolarizzazione. */
function attivaInvioRegolarizzazione() {
  if (!_ocSoloInterno_()) return _ocVietato_('attivaInvioRegolarizzazione');
  PropertiesService.getScriptProperties().setProperty('OC_REGOLARIZZA_INVIO', 'on');
  Logger.log('OC_REGOLARIZZA_INVIO = on (l\'invio parte solo con ?op=privacyRegolarizzaInvia&conferma=1)');
  return 'Invio regolarizzazione abilitato.';
}

/** Da eseguire nell'editor: blocca di nuovo l'invio della mail di regolarizzazione. */
function disattivaInvioRegolarizzazione() {
  if (!_ocSoloInterno_()) return _ocVietato_('disattivaInvioRegolarizzazione');
  PropertiesService.getScriptProperties().deleteProperty('OC_REGOLARIZZA_INVIO');
  Logger.log('OC_REGOLARIZZA_INVIO rimossa: invio bloccato');
  return 'Invio regolarizzazione bloccato.';
}

/** Da eseguire nell'editor: stato privacy (solo conteggi) nel registro di esecuzione. */
function anteprimaStatoPrivacy() {
  if (!_ocSoloInterno_()) return _ocVietato_('anteprimaStatoPrivacy');
  var r = privacyStato();
  Logger.log(JSON.stringify(r, null, 2));
  return r;
}

/**
 * Da eseguire nell'editor: invii dal giorno indicato (default 12/11/2026), solo conteggi.
 * NewsletterLog (ultime righe: data, soggetto, destinatari, stato) e righe dei
 * registri di invio digest/agenti con una data successiva.
 */
function anteprimaInviiRecenti() {
  if (!_ocSoloInterno_()) return _ocVietato_('anteprimaInviiRecenti');
  var dal = new Date(2026, 10, 12).getTime();
  var ss = (typeof getMainSS === 'function') ? getMainSS() : SpreadsheetApp.getActiveSpreadsheet();
  var out = { dal: '2026-11-12', newsletter: [], registri: {} };
  var nl = ss.getSheetByName('NewsletterLog');
  if (nl && nl.getLastRow() > 1) {
    var v = nl.getDataRange().getValues(), h = v[0].map(String);
    var iD = h.indexOf('Data'), iS = h.indexOf('Soggetto'), iN = h.indexOf('Destinatari'), iSt = h.indexOf('Stato');
    for (var r = 1; r < v.length; r++) {
      var d = v[r][iD] instanceof Date ? v[r][iD] : new Date(v[r][iD]);
      if (isNaN(d.getTime()) || d.getTime() < dal) continue;
      out.newsletter.push({ data: Utilities.formatDate(d, 'Europe/Rome', 'yyyy-MM-dd HH:mm'), soggetto: String(v[r][iS] || ''), destinatari: v[r][iN], stato: String(v[r][iSt] || '') });
    }
  }
  ['DigestSentLog', 'AgentDeliveryLog', 'DigestLog'].forEach(function (nome) {
    var sh = ss.getSheetByName(nome);
    if (!sh || sh.getLastRow() < 2) { out.registri[nome] = 0; return; }
    var v = sh.getDataRange().getValues(), n = 0, perGiorno = {};
    for (var r = 1; r < v.length; r++) {
      for (var c = 0; c < v[r].length; c++) {
        if (v[r][c] instanceof Date && v[r][c].getTime() >= dal) {
          n++; var g = Utilities.formatDate(v[r][c], 'Europe/Rome', 'MM-dd'); perGiorno[g] = (perGiorno[g] || 0) + 1; break;
        }
      }
    }
    out.registri[nome] = { righe: n, perGiorno: perGiorno };
  });
  Logger.log(JSON.stringify(out, null, 2));
  return out;
}

/** Da eseguire nell'editor: link firmato alla pagina preferenze del titolare (per collaudo). */
function linkPreferenzeTitolare() {
  if (!_ocSoloInterno_()) return _ocVietato_('linkPreferenzeTitolare');
  var url = _ocPrefUrl_(OC_SUPER_ADMIN_EMAIL);
  Logger.log('Link preferenze del titolare: ' + url);
  return url;
}

/* v4.58.0 — Solleciti privacy (AccessiControllo_v1.js). Da eseguire nell'editor. */
function sollecitiPrivacyAnteprima() {
  if (!_ocSoloInterno_()) return _ocVietato_('sollecitiPrivacyAnteprima');
  PropertiesService.getScriptProperties().setProperty('OC_SOLLECITI_PRIVACY', 'anteprima');
  Logger.log('Solleciti privacy in ANTEPRIMA: nessun invio, conteggi nel controllo del mattino e in anteprimaSollecitiPrivacy.');
  return anteprimaSollecitiPrivacy();
}
function sollecitiPrivacyAttiva() {
  if (!_ocSoloInterno_()) return _ocVietato_('sollecitiPrivacyAttiva');
  PropertiesService.getScriptProperties().setProperty('OC_SOLLECITI_PRIVACY', 'on');
  Logger.log('Solleciti privacy ATTIVI: ogni giorno alle 11 (2 solleciti a 7 giorni, poi scollegamento).');
  return 'Solleciti attivi.';
}
function sollecitiPrivacySpegni() {
  if (!_ocSoloInterno_()) return _ocVietato_('sollecitiPrivacySpegni');
  PropertiesService.getScriptProperties().deleteProperty('OC_SOLLECITI_PRIVACY');
  Logger.log('Solleciti privacy SPENTI.');
  return 'Solleciti spenti.';
}
