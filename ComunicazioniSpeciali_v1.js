/**
 * v4.56.0 — COMUNICAZIONE SPECIALE in fondo a newsletter e digest.
 *
 * Uno spazio riutilizzabile per avvisi ai lettori (privacy, cambi di servizio,
 * comunicazioni straordinarie). Compare in fondo all'email, sopra il piede,
 * personalizzato per ogni destinatario (il pulsante «preferenze» porta alla
 * sua pagina firmata).
 *
 * Si gestisce dal foglio «ComunicazioniSpeciali», una riga per comunicazione:
 *   ID        identificativo libero (es. PRIV-2026-11)
 *   Attiva    TRUE / FALSE
 *   Titolo    titolo del riquadro
 *   Testo     testo semplice: riga vuota = nuovo paragrafo; righe che iniziano
 *             con "- " = elenco puntato; **parola** = grassetto
 *   Pulsante  etichetta del pulsante (vuoto = nessun pulsante)
 *   Link      'preferenze' (pagina personale firmata), 'privacy' (informativa)
 *             oppure un indirizzo https://…
 *   Canali    newsletter, digest, agenti (separati da virgola) oppure tutti
 *   Pubblico  tutti | senza_scelta_privacy (salta chi ha già scelto le preferenze)
 *   Dal / Al  date di validità, comprese (Al vuoto = senza scadenza)
 *   Note      appunti interni, non pubblicati
 *
 * Se più righe sono valide, esce solo la prima (una comunicazione per email).
 * Il foglio viene creato al primo uso con la comunicazione privacy di novembre.
 */

var OC_COMSP_SHEET = 'ComunicazioniSpeciali';
var OC_COMSP_HEADERS = ['ID', 'Attiva', 'Titolo', 'Testo', 'Pulsante', 'Link', 'Canali', 'Pubblico', 'Dal', 'Al', 'Note'];
var __ocComSpCache = null;

/** Testo della prima comunicazione (privacy v1.2), modificabile nel foglio. */
var OC_COMSP_SEME_PRIVACY = [
  'PRIV-2026-11', true,
  'Comunicazione ai lettori · Le tue scelte sulla privacy',
  'Abbiamo aggiornato la nostra **informativa privacy** per renderla più chiara e completa. Da oggi puoi scegliere **separatamente** che cosa ricevere:\n' +
  '- la newsletter e il digest settimanale;\n' +
  '- i contenuti personalizzati in base al tuo profilo o al questionario Matrix;\n' +
  '- le proposte di servizi e iniziative di Sinopia.\n\n' +
  '**La tua registrazione resta valida** e non devi registrarti di nuovo: basta un clic per indicare le tue scelte. ' +
  'Finché non le indichi continuerai a ricevere le comunicazioni attuali, e puoi cambiare idea in qualsiasi momento dal link in fondo a ogni nostra email.',
  'Scegli le tue preferenze', 'preferenze', 'newsletter, digest', 'senza_scelta_privacy',
  '2026-11-12', '2026-11-17',
  'Uscita straordinaria con la newsletter del 16/11 e i digest della settimana; poi si torna alla normalità.'
];

function _ocComSpSheet_(crea) {
  var ss = (typeof getMainSS === 'function') ? getMainSS() : SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(OC_COMSP_SHEET);
  if (!sh && crea) {
    sh = ss.insertSheet(OC_COMSP_SHEET);
    sh.getRange(1, 1, 1, OC_COMSP_HEADERS.length).setValues([OC_COMSP_HEADERS]).setFontWeight('bold');
    sh.setFrozenRows(1);
    sh.getRange(2, 1, 1, OC_COMSP_SEME_PRIVACY.length).setValues([OC_COMSP_SEME_PRIVACY]);
    try { sh.setColumnWidth(4, 520); sh.getRange(2, 4).setWrap(true); } catch (e) {}
  }
  return sh;
}

function _ocComSpData_(v) {
  if (v instanceof Date) return isNaN(v.getTime()) ? null : v;
  var s = String(v || '').trim();
  if (!s) return null;
  var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s) || null;
  if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(s);
  if (m) return new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]));
  return null;
}

function _ocComSpVero_(v) {
  return v === true || v === 1 || /^(true|vero|si|sì|1|x)$/i.test(String(v || '').trim());
}

/** Comunicazioni lette dal foglio (una lettura per esecuzione). */
function _ocComSpElenco_() {
  if (__ocComSpCache) return __ocComSpCache;
  var out = [];
  try {
    var sh = _ocComSpSheet_(true);
    if (sh && sh.getLastRow() >= 2) {
      var v = sh.getDataRange().getValues();
      var h = v[0].map(function (x) { return String(x || '').trim().toLowerCase(); });
      var col = function (n) { return h.indexOf(n.toLowerCase()); };
      for (var r = 1; r < v.length; r++) {
        var get = function (n) { var i = col(n); return i >= 0 ? v[r][i] : ''; };
        out.push({
          id: String(get('ID') || ''), attiva: _ocComSpVero_(get('Attiva')),
          titolo: String(get('Titolo') || ''), testo: String(get('Testo') || ''),
          pulsante: String(get('Pulsante') || ''), link: String(get('Link') || '').trim(),
          canali: String(get('Canali') || 'tutti').toLowerCase(),
          pubblico: String(get('Pubblico') || 'tutti').toLowerCase().trim(),
          dal: _ocComSpData_(get('Dal')), al: _ocComSpData_(get('Al'))
        });
      }
    }
  } catch (e) { Logger.log('[comSpeciale] lettura foglio: ' + e.message); }
  __ocComSpCache = out;
  return out;
}

/** La comunicazione valida oggi per quel canale e quel destinatario, o null. */
function _ocComSpScegli_(email, canale, oggi) {
  oggi = oggi || new Date();
  var giorno = new Date(oggi.getFullYear(), oggi.getMonth(), oggi.getDate()).getTime();
  canale = String(canale || 'digest').toLowerCase();
  var lista = _ocComSpElenco_();
  for (var i = 0; i < lista.length; i++) {
    var c = lista[i];
    if (!c.attiva || !c.titolo) continue;
    if (c.dal && giorno < c.dal.getTime()) continue;
    if (c.al && giorno > c.al.getTime()) continue;
    var canali = c.canali.split(/[,;\s]+/).filter(Boolean);
    if (canali.indexOf('tutti') < 0 && canali.indexOf(canale) < 0) continue;
    if (c.pubblico === 'senza_scelta_privacy' && email && typeof _ocPrefLeggi_ === 'function' && _ocPrefLeggi_(email)) continue;
    return c;
  }
  return null;
}

function _ocComSpH_(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** Testo semplice → HTML sicuro (paragrafi, elenchi, grassetto). */
function _ocComSpTestoHtml_(testo) {
  var blocchi = String(testo || '').replace(/\r/g, '').split(/\n\s*\n/);
  var p = 'margin:0 0 10px;font-size:14px;line-height:1.6;color:#3a3330;';
  return blocchi.map(function (b) {
    var righe = b.split('\n');
    var html = '', lista = [];
    var chiudiLista = function () {
      if (lista.length) html += '<ul style="margin:0 0 10px;padding-left:20px;font-size:14px;line-height:1.6;color:#3a3330;">' + lista.join('') + '</ul>';
      lista = [];
    };
    var testoCorrente = [];
    var chiudiTesto = function () {
      if (testoCorrente.length) html += '<p style="' + p + '">' + testoCorrente.join(' ') + '</p>';
      testoCorrente = [];
    };
    righe.forEach(function (riga) {
      var t = _ocComSpH_(riga.trim()).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
      if (!t) return;
      if (/^-\s+/.test(riga.trim())) { chiudiTesto(); lista.push('<li>' + t.replace(/^-\s+/, '') + '</li>'); }
      else { chiudiLista(); testoCorrente.push(t); }
    });
    chiudiTesto(); chiudiLista();
    return html;
  }).join('');
}

function _ocComSpUrl_(link, email) {
  var l = String(link || '').trim();
  if (!l) return '';
  if (l.toLowerCase() === 'preferenze') return (email && typeof _ocPrefUrl_ === 'function') ? _ocPrefUrl_(email) : '';
  if (l.toLowerCase() === 'privacy') return (typeof _ocInformativaUrl_ === 'function') ? _ocInformativaUrl_() : '';
  return /^https:\/\/[^\s"'<>]+$/i.test(l) ? l : '';   // solo https, niente javascript: o altro
}

/** Riquadro HTML (div) per il destinatario, o '' se non c'è nulla da mostrare. */
function _ocComSpecialeBox_(email, canale, oggi) {
  var c;
  try { c = _ocComSpScegli_(email, canale, oggi); } catch (e) { return ''; }
  if (!c) return '';
  var url = _ocComSpUrl_(c.link, email);
  var bottone = (c.pulsante && url)
    ? '<p style="margin:16px 0 4px;text-align:center;"><a href="' + _ocComSpH_(url) + '" style="display:inline-block;background:#935851;color:#ffffff;padding:12px 24px;border-radius:8px;text-decoration:none;font-weight:bold;font-size:14px;font-family:Arial,Helvetica,sans-serif;">' + _ocComSpH_(c.pulsante) + '</a></p>'
    : '';
  return '<!--OC_SPECIALE:' + _ocComSpH_(c.id) + '-->'
    + '<div data-oc-speciale="1" style="max-width:600px;margin:24px auto 8px;border:1px solid #e3d6c8;border-left:4px solid #935851;background:#fbf7f2;border-radius:8px;padding:20px 22px;font-family:Arial,Helvetica,sans-serif;text-align:left;">'
    + '<div style="font-size:10.5px;letter-spacing:.14em;text-transform:uppercase;color:#935851;font-weight:bold;margin-bottom:6px;">Comunicazione ai lettori</div>'
    + '<div style="font-family:Georgia,serif;font-size:18px;line-height:1.35;color:#2a2522;margin-bottom:10px;">' + _ocComSpH_(c.titolo.replace(/^Comunicazione ai lettori\s*[·\-–:]\s*/i, '')) + '</div>'
    + _ocComSpTestoHtml_(c.testo)
    + bottone
    + '</div>';
}

/** Stessa cosa come riga di tabella, per i modelli v5 costruiti a righe <tr>. */
function _ocComSpecialeRiga_(email, canale, oggi) {
  var box = _ocComSpecialeBox_(email, canale, oggi);
  return box ? '<tr><td class="nl5-pad" style="padding:8px 36px 0 36px;">' + box + '</td></tr>' : '';
}

/**
 * Inserisce il riquadro in un'email già composta: al posto del segnaposto
 * <!--OC_SPECIALE_QUI--> se c'è, altrimenti prima di </body>, altrimenti in coda.
 * Non lo inserisce due volte.
 */
function _ocInserisciComSpeciale_(html, email, canale, oggi) {
  html = String(html || '');
  if (html.indexOf('data-oc-speciale') >= 0) return html.replace('<!--OC_SPECIALE_QUI-->', '');
  if (html.indexOf('<!--OC_SPECIALE_QUI-->') >= 0) return html.replace('<!--OC_SPECIALE_QUI-->', _ocComSpecialeRiga_(email, canale, oggi));
  var box = _ocComSpecialeBox_(email, canale, oggi);
  if (!box) return html;
  var i = html.lastIndexOf('</body>');
  return i >= 0 ? html.slice(0, i) + box + html.slice(i) : html + box;
}

// --------------------------------------------------------------- admin ---

/** Anteprima (admin): quale comunicazione è attiva e come appare. */
function comSpecialeAnteprima(opts) {
  opts = opts || {};
  if (!_ocSoloInterno_(opts.token)) return _ocVietato_('comSpecialeAnteprima');
  __ocComSpCache = null;
  var esempio = 'esempio@dominio.it';
  var canali = ['newsletter', 'digest', 'agenti'];
  var stato = {};
  canali.forEach(function (c) {
    var s = null;
    try { s = _ocComSpScegli_(esempio, c); } catch (e) {}
    stato[c] = s ? s.id : '(nessuna)';
  });
  var html = _ocComSpecialeBox_(esempio, opts.canale || 'newsletter') || '<p style="font-family:Arial;color:#777">Nessuna comunicazione speciale attiva oggi per questo canale.</p>';
  return {
    ok: true,
    foglio: OC_COMSP_SHEET,
    attiveOggi: stato,
    comunicazioni: _ocComSpElenco_().map(function (c) {
      return { id: c.id, attiva: c.attiva, canali: c.canali, pubblico: c.pubblico,
               dal: c.dal ? Utilities.formatDate(c.dal, 'Europe/Rome', 'yyyy-MM-dd') : '',
               al: c.al ? Utilities.formatDate(c.al, 'Europe/Rome', 'yyyy-MM-dd') : '' };
    }),
    html: '<!DOCTYPE html><html><body style="margin:0;padding:24px 12px;background:#ffffff">' + html + '</body></html>'
  };
}

/** Da eseguire nell'editor: crea il foglio (se manca) e mostra lo stato nel registro. */
function preparaComunicazioniSpeciali() {
  if (!_ocSoloInterno_()) return _ocVietato_('preparaComunicazioniSpeciali');
  _ocComSpSheet_(true);
  var r = comSpecialeAnteprima({});
  delete r.html;
  Logger.log(JSON.stringify(r, null, 2));
  return r;
}
