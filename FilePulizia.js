// ============================================================================
// FilePulizia.js — v4.28.73 (15/10/2026)
// ----------------------------------------------------------------------------
// Pulizia del file Google Sheets dell'app (decisione Silvano 15/10: A+B+C+D+E
// + controllo profondo di tutti i fogli). Ogni passo ha ANTEPRIMA (default) e
// APPLICA; i passi che modificano richiedono la copia di sicurezza del giorno.
//
//   backup    copia completa del file su Drive
//   legacy    elimina i fogli già archiviati da agosto, archivia i legacy rimasti
//   items     sposta nel file ARCHIVIO le news archiviate / scartate da >60gg /
//             più vecchie di 180gg (mai le salvate dagli utenti né la community)
//   log       nei fogli di registro tiene gli ultimi 90 giorni, il resto in ARCHIVIO
//   ripara    Bandi_v5: ripara le righe con colonne slittate (scrittori legacy da
//             26 valori) e archivia i doppioni che lo slittamento aveva generato
//   controllo controllo profondo di TUTTI i fogli (sola lettura): intestazioni,
//             righe vuote, ID duplicati, date e link non validi, slittamenti
//   ordina    ordine dei fogli per funzione + colori delle schede
//
// Endpoint: ?op=filePulizia&passo=<passo>[&applica=1]
// ============================================================================

var FP_ELIMINA = ['* FontiFeed (non utilizzare)', '* SocialFonti (non utilizzare)', '* FontiVideo (non utilizzare)',
                  '* FontiNews (non utilizzare)', '* FontiPodcast (non utilizzare)', 'BackupInfo_v5'];
var FP_ARCHIVIA = ['FontiNews', 'FontiLibri', 'FontiNorme', 'FontiPodcast_pre_FU17'];
// v4.28.74 — esclusi AgentScanResults (bacino contenuti degli agenti, non un registro)
// e ROC_TriageLog (la sua prima colonna data è la SCADENZA dei bandi, non la data di registro)
var FP_LOG = ['ScanLog', 'SupervisoreLog', 'QualityCheckLog_v5', 'FontiBandiLog_v5', 'DigestSentLog'];
var FP_TOKEN_SLITTATI = { AGR: 1, GAL: 1, ScannerBandi: 1, 'TED-Esiti': 1, 'TED-API': 1 };

var FP_ORDINE = [
  ['Contenuti', '#8B3A1F', ['Items', 'Bandi_v5', 'Podcast', 'Pubblicazioni', 'Editoria', 'Norme']],
  ['Revisione e cancello', '#B8902A', ['RevisioneContenuti', 'CancelloCoerenza', 'EsempiPertinenza', 'PertinenzaSocial']],
  ['Fonti', '#3C6A95', ['RegistroFonti', 'FontiBandi_v5', 'SocialFonti', 'FontiAgenti', 'FontiCandidate', 'GalAnagrafica', 'MuseiDB_v1', 'MuseiSensibili_Assets']],
  ['Utenti e contatti', '#3F7A5E', ['Utenti', 'Sessioni_v1', 'MailingList', 'ConsensiLog', 'UnsubscribeLog', 'ProfiliPro', 'ContactsMatrix',
                                    'ResponsesMatrix', 'ResponsesMatrixMiC', 'RichiestePrenotazione', 'CRM_Leads', 'Segnalazioni', 'SondaggiMirati']],
  ['Newsletter', '#9C6A36', ['Editoriali', 'NewsletterLog', 'DigestInviati', 'DigestQueue', 'DigestLog', 'DigestSentLog']],
  ['Agenti e conoscenza', '#6B5C9A', ['Trend', 'TrendProposte', 'Entita', 'Occorrenze', 'OpinionLeader', 'AgentScanResults', 'AgentExplorationState',
                                      'ProfiloAgenti', 'AgentDeliveryLog', 'BandiCandidatiL2', 'CalendarioLS3', 'LS3_Outreach']],
  ['Registri', '#74747A', ['ScanLog', 'SupervisoreLog', 'QualityCheckLog_v5', 'FontiBandiLog_v5', 'AgentRegionaleLog', 'ROC_TriageLog']]
];

function filePulizia(passo, applica, token, foglio) {
  if (!_ocSoloInterno_(token)) return _ocVietato_('filePulizia');
  var a = applica === true;
  if (passo === 'campione') { try { return _fpCampione_(foglio); } catch (e) { return { ok: false, errore: e.message }; } }
  var fn = { backup: _fpBackup_, legacy: _fpLegacy_, items: _fpItems_, log: _fpLog_, ripara: _fpRipara_, controllo: _fpControllo_,
             ordina: _fpOrdina_, coerenza: _fpCoerenza_ }[String(passo || '')];
  if (!fn) return { ok: false, errore: 'passo non valido: usa backup | legacy | items | log | ripara | coerenza | controllo | ordina | campione' };
  if (a && ['legacy', 'items', 'log', 'ripara', 'coerenza'].indexOf(passo) >= 0 && !_fpBackupDiOggi_()) {
    return { ok: false, errore: 'prima la copia di sicurezza di oggi: ?op=filePulizia&passo=backup&applica=1' };
  }
  try { return fn(a); } catch (e) { return { ok: false, passo: passo, errore: e.message }; }
}

// ---------------------------------------------------------------------------
// v4.28.74 — Coerenza: doppioni nella coda di revisione, righe vuote
// ---------------------------------------------------------------------------
var FP_RIGHE_VUOTE = ['MuseiSensibili_Assets'];   // fogli senza ID-per-riga: righe vuote eliminabili

function _fpCoerenza_(applica) {
  var ss = getMainSS(), rep = { ok: true, anteprima: !applica };
  // 1) RevisioneContenuti: stesso contenuto (Foglio+ID) in coda più volte → resta la prima
  var shC = ss.getSheetByName('RevisioneContenuti');
  if (shC && shC.getLastRow() > 1) {
    var q = shC.getRange(2, 1, shC.getLastRow() - 1, 12).getValues(), visti = {}, dup = [];
    q.forEach(function (r, i) {
      var k = r[2] + '|' + r[3];
      if (!r[3]) return;
      if (visti[k] !== undefined) { if (!r[9] && !r[11]) dup.push(i); } else visti[k] = i;
    });
    rep.codaDoppioni = dup.length;
    if (applica) dup.forEach(function (i) { shC.getRange(i + 2, 12).setValue('doppione: già in coda'); });
  }
  // 2) righe completamente vuote in mezzo ai dati (solo fogli senza ID-per-riga)
  rep.righeVuote = {};
  FP_RIGHE_VUOTE.forEach(function (n) {
    var sh = ss.getSheetByName(n);
    if (!sh || sh.getLastRow() < 2) return;
    var v = sh.getRange(1, 1, sh.getLastRow(), sh.getLastColumn()).getValues(), vuote = [];
    for (var r = 1; r < v.length; r++) if (v[r].every(function (x) { return x === '' || x === null; })) vuote.push(r + 1);
    rep.righeVuote[n] = vuote.length;
    if (applica) for (var j = vuote.length - 1; j >= 0; j--) sh.deleteRow(vuote[j]);   // dal basso: gli indici restano validi
  });
  return rep;
}

/**
 * v4.28.74 — Campione di un foglio per esaminare problemi strutturali (sola
 * lettura). Per i fogli con dati personali restituisce SOLO intestazioni e
 * riempimento delle colonne, mai i valori.
 */
var FP_FOGLI_PERSONALI = ['Utenti', 'Sessioni_v1', 'MailingList', 'ConsensiLog', 'UnsubscribeLog', 'ProfiliPro', 'ContactsMatrix',
                          'ResponsesMatrix', 'ResponsesMatrixMiC', 'RichiestePrenotazione', 'CRM_Leads', 'Segnalazioni', 'OpinionLeader'];
function _fpCampione_(nome) {
  var sh = getMainSS().getSheetByName(String(nome || ''));
  if (!sh) return { ok: false, errore: 'foglio non trovato: ' + nome };
  var last = sh.getLastRow(), w = sh.getLastColumn();
  var v = sh.getRange(1, 1, Math.max(1, last), Math.max(1, w)).getValues();
  var h = v[0], personale = FP_FOGLI_PERSONALI.indexOf(sh.getName()) >= 0;
  var colonne = [];
  for (var c = 0; c < w; c++) {
    var piene = 0, esempi = [], distinti = {};
    for (var r = 1; r < v.length; r++) {
      var x = v[r][c]; if (x === '' || x === null) continue;
      piene++; distinti[String(x).substring(0, 40)] = 1;
      if (!personale && esempi.length < 3) esempi.push(String(x instanceof Date ? 'data ' + x.toISOString().slice(0, 10) : x).substring(0, 60));
    }
    colonne.push({ n: c + 1, intestazione: String(h[c] || '(vuota)'), piene: piene, valoriDistinti: Object.keys(distinti).length, esempi: personale ? ['(dati personali: non mostrati)'] : esempi });
  }
  return { ok: true, foglio: sh.getName(), righe: last - 1, colonne: colonne };
}

// ---------------------------------------------------------------------------
/** Riconosce una data anche se creata in un altro contesto (instanceof non basta). */
function _fpIsDate_(x) { return Object.prototype.toString.call(x) === '[object Date]' && !isNaN(x.getTime()); }

function _fpOggi_() { return Utilities.formatDate(new Date(), 'Europe/Rome', 'yyyy-MM-dd'); }
function _fpBackupDiOggi_() {
  try { return PropertiesService.getScriptProperties().getProperty('OC_FP_BACKUP_DATA') === _fpOggi_(); } catch (e) { return false; }
}

function _fpBackup_(applica) {
  var ss = getMainSS();
  var nome = 'BACKUP ' + ss.getName() + ' ' + Utilities.formatDate(new Date(), 'Europe/Rome', 'yyyy-MM-dd HH-mm');
  if (!applica) return { ok: true, anteprima: true, sarebbeCreato: nome, fogli: ss.getSheets().length };
  var copia = DriveApp.getFileById(ss.getId()).makeCopy(nome);
  var p = PropertiesService.getScriptProperties();
  p.setProperty('OC_FP_BACKUP_DATA', _fpOggi_());
  p.setProperty('OC_FP_BACKUP_ID', copia.getId());
  return { ok: true, backup: nome, url: copia.getUrl() };
}

/** File ARCHIVIO (creato al primo uso) dove finiscono le righe spostate. */
function _fpArchivio_() {
  var p = PropertiesService.getScriptProperties();
  var id = p.getProperty('OC_FP_ARCHIVIO_ID');
  if (id) { try { return SpreadsheetApp.openById(id); } catch (e) {} }
  var arch = SpreadsheetApp.create(getMainSS().getName() + ' — ARCHIVIO');
  p.setProperty('OC_FP_ARCHIVIO_ID', arch.getId());
  return arch;
}

/** Accoda righe al foglio omonimo nel file ARCHIVIO (con intestazione). */
function _fpAccodaInArchivio_(nomeFoglio, header, righe) {
  if (!righe.length) return 0;
  var arch = _fpArchivio_();
  var sh = arch.getSheetByName(nomeFoglio);
  if (!sh) {
    sh = arch.insertSheet(nomeFoglio);
    sh.getRange(1, 1, 1, header.length).setValues([header]).setFontWeight('bold');
    sh.setFrozenRows(1);
    var s1 = arch.getSheetByName('Foglio1') || arch.getSheetByName('Sheet1');
    if (s1 && arch.getSheets().length > 1) { try { arch.deleteSheet(s1); } catch (e) {} }
  }
  var w = Math.max(header.length, righe[0].length);
  var norm = righe.map(function (r) { var x = r.slice(0, w); while (x.length < w) x.push(''); return x; });
  for (var i = 0; i < norm.length; i += 2000) {
    var blocco = norm.slice(i, i + 2000);
    sh.getRange(sh.getLastRow() + 1, 1, blocco.length, w).setValues(blocco);
  }
  return norm.length;
}

/** Riscrive un foglio tenendo solo `tenute` (stesse colonne) e accorcia le righe in eccesso. */
function _fpRiscrivi_(sh, header, tenute, lastRowLetta) {
  if (sh.getLastRow() !== lastRowLetta) throw new Error('il foglio ' + sh.getName() + ' è cambiato durante l\'operazione: nessuna scrittura, riprovare');
  var w = header.length;
  if (lastRowLetta > 1) sh.getRange(2, 1, lastRowLetta - 1, w).clearContent();
  for (var i = 0; i < tenute.length; i += 4000) {   // a blocchi: fogli grandi come Items
    var blocco = tenute.slice(i, i + 4000);
    sh.getRange(2 + i, 1, blocco.length, w).setValues(blocco);
  }
  var eccesso = sh.getMaxRows() - (tenute.length + 1) - 50;   // lascia 50 righe libere
  if (eccesso > 0) sh.deleteRows(tenute.length + 52, eccesso);
}

// ---------------------------------------------------------------------------
// A+B — fogli legacy
// ---------------------------------------------------------------------------
function _fpLegacy_(applica) {
  var ss = getMainSS(), oggi = _fpOggi_();
  var rep = { ok: true, anteprima: !applica, eliminati: [], archiviati: [], nonTrovati: [] };
  FP_ELIMINA.forEach(function (n) {
    var sh = ss.getSheetByName(n);
    if (!sh) { rep.nonTrovati.push(n); return; }
    rep.eliminati.push(n + ' (' + Math.max(0, sh.getLastRow() - 1) + ' righe)');
    if (applica) ss.deleteSheet(sh);
  });
  FP_ARCHIVIA.forEach(function (n) {
    var sh = ss.getSheetByName(n);
    if (!sh) { rep.nonTrovati.push(n); return; }
    var nuovo = '* ' + n + ' (archiviato ' + oggi + ')';
    rep.archiviati.push(n + ' → ' + nuovo);
    if (applica) { sh.setName(nuovo); sh.hideSheet(); }
  });
  rep.nota = 'Le righe dei fogli eliminati restano nella copia di sicurezza. I fogli archiviati (asterisco, nascosti) si possono eliminare dopo 2 settimane.';
  return rep;
}

// ---------------------------------------------------------------------------
// C — snellimento Items
// ---------------------------------------------------------------------------
function _fpItems_(applica) {
  var sh = getMainSS().getSheetByName((typeof SH !== 'undefined' && SH && SH.ITEMS) ? SH.ITEMS : 'Items');
  if (!sh || sh.getLastRow() < 2) return { ok: false, errore: 'Items assente o vuoto' };
  var last = sh.getLastRow();
  var v = sh.getRange(1, 1, last, sh.getLastColumn()).getValues();
  var h = v[0].map(function (x) { return String(x || '').trim(); });
  var iId = h.indexOf('ID'), iArch = h.indexOf('Archiviato'), iSalv = h.indexOf('Salvato'), iRev = h.indexOf('Revisione'), iUrl = h.indexOf('FonteURL'), iTit = h.indexOf('Titolo');
  var iAcq = h.indexOf('DataAcquisizione'), iPub = h.indexOf('DataPubblicazione');
  var ora = Date.now(), G = 86400000;
  var dataMs = function (x) {
    if (_fpIsDate_(x)) return x.getTime();
    var t = (typeof _ocDataMs_ === 'function') ? _ocDataMs_(x) : 0;
    return t || (new Date(x).getTime() || 0);
  };
  var tenute = [], sposta = [], motivi = { archiviate: 0, scartateVecchie: 0, oltre180gg: 0 };
  for (var r = 1; r < v.length; r++) {
    var row = v[r];
    var protetta = (iSalv >= 0 && (row[iSalv] === true || String(row[iSalv]).toLowerCase() === 'true')) || /^COMM-/i.test(String(row[iId] || ''))
      || ((typeof _racProtetto_ === 'function') && _racProtetto_(row[iId], iUrl >= 0 ? row[iUrl] : '', iTit >= 0 ? row[iTit] : ''));   // v4.47.0 raccolta personale
    var eta = (ora - (dataMs(iAcq >= 0 ? row[iAcq] : '') || dataMs(iPub >= 0 ? row[iPub] : '') || ora)) / G;
    var stato = iRev >= 0 ? String(row[iRev] || '') : '';
    var motivo = '';
    if (!protetta) {
      if (iArch >= 0 && (row[iArch] === true || String(row[iArch]).toLowerCase() === 'true')) motivo = 'archiviate';
      else if ((stato === 'scartato_auto' || stato === 'scartato_revisore' || stato === 'rifiutato') && eta > 60) motivo = 'scartateVecchie';
      else if (eta > 180) motivo = 'oltre180gg';
    }
    if (motivo) { motivi[motivo]++; sposta.push(row); } else tenute.push(row);
  }
  var rep = { ok: true, anteprima: !applica, righeTotali: v.length - 1, daSpostare: sposta.length, restano: tenute.length, perMotivo: motivi };
  if (!applica || !sposta.length) return rep;
  rep.spostateInArchivio = _fpAccodaInArchivio_('Items', h, sposta);
  _fpRiscrivi_(sh, h, tenute, last);
  rep.archivio = _fpArchivio_().getUrl();
  return rep;
}

// ---------------------------------------------------------------------------
// D — registri: ultimi 90 giorni
// ---------------------------------------------------------------------------
function _fpLog_(applica) {
  var ss = getMainSS(), ora = Date.now(), G = 86400000;
  var rep = { ok: true, anteprima: !applica, perFoglio: {} };
  FP_LOG.forEach(function (n) {
    var sh = ss.getSheetByName(n);
    if (!sh || sh.getLastRow() < 2) { rep.perFoglio[n] = 'assente o vuoto'; return; }
    var last = sh.getLastRow();
    var v = sh.getRange(1, 1, last, sh.getLastColumn()).getValues();
    var h = v[0].map(function (x) { return String(x || '').trim(); });
    // colonna data: la prima con valori Date nelle prime righe
    var iD = -1;
    for (var c = 0; c < h.length && iD < 0; c++) {
      for (var r = 1; r < Math.min(v.length, 6); r++) if (_fpIsDate_(v[r][c])) { iD = c; break; }
    }
    if (iD < 0) { rep.perFoglio[n] = 'nessuna colonna data riconosciuta: non toccato'; return; }
    var tenute = [], sposta = [];
    for (var r2 = 1; r2 < v.length; r2++) {
      var d = v[r2][iD];
      (_fpIsDate_(d) && (ora - d.getTime()) / G > 90 ? sposta : tenute).push(v[r2]);
    }
    rep.perFoglio[n] = { righe: v.length - 1, daSpostare: sposta.length, colonnaData: h[iD] };
    if (applica && sposta.length) {
      _fpAccodaInArchivio_(n, h, sposta);
      _fpRiscrivi_(sh, h, tenute, last);
      rep.perFoglio[n].spostate = sposta.length;
    }
  });
  return rep;
}

// ---------------------------------------------------------------------------
// E1 — riparazione Bandi_v5 (righe slittate + doppioni generati)
// ---------------------------------------------------------------------------
function _fpRipara_(applica) {
  var sh = getMainSS().getSheetByName('Bandi_v5');
  if (!sh || sh.getLastRow() < 2) return { ok: false, errore: 'Bandi_v5 assente' };
  var last = sh.getLastRow(), w = sh.getLastColumn();
  var v = sh.getRange(1, 1, last, w).getValues();
  var h = v[0].map(function (x) { return String(x || '').trim(); });
  var iSC = h.indexOf('SettoreCultura'), iRev = h.indexOf('Revisione'), iP = h.indexOf('Pertinenza'), iM = h.indexOf('PertinenzaMotivo');
  var nB = COL_B_HEADERS.length;   // 27
  var riparate = [], esempi = [], perToken = {};
  for (var r = 1; r < v.length; r++) {
    var row = v[r];
    var tok = String(row[COL_B.SCADENZA - 1] || '');
    if (!FP_TOKEN_SLITTATI[tok]) continue;
    // la riga fu scritta con 26 valori senza TipoBando: dalla col 9 tutto è a sinistra di una colonna
    var nuova = row.slice();
    var spostati = row.slice(COL_B.TIPO_BANDO - 1, nB - 1);         // vecchi indici 8..25
    nuova[COL_B.TIPO_BANDO - 1] = '';
    for (var k = 0; k < spostati.length; k++) nuova[COL_B.TIPO_BANDO + k] = spostati[k];   // → indici 9..26
    if (tok === 'TED-API' && iSC >= 0 && !row[iSC]) {   // il 27° valore (SettoreCultura) era finito in Note
      nuova[iSC] = row[nB - 1];                         // (Note, dopo lo spostamento, ha già il valore giusto)
    }
    if (typeof nuova[COL_B.STATO_RECORD - 1] !== 'string' || !nuova[COL_B.STATO_RECORD - 1]) nuova[COL_B.STATO_RECORD - 1] = 'attivo';
    if (iRev >= 0) nuova[iRev] = '';              // da rivalutare con i dati corretti
    if (iP >= 0) nuova[iP] = '';
    if (iM >= 0) nuova[iM] = '';
    v[r] = nuova;
    riparate.push(r);
    perToken[tok] = (perToken[tok] || 0) + 1;
    if (esempi.length < 5) esempi.push(String(nuova[COL_B.TITOLO - 1]).substring(0, 60) + ' · fonte ' + nuova[COL_B.FONTE_ID - 1] + ' · scadenza ' + (nuova[COL_B.SCADENZA - 1] || '—'));
  }
  // doppioni tra le righe riparate (stesso UrlBando): si tiene la più vecchia
  var visti = {}, doppioni = 0;
  riparate.forEach(function (r) {
    var u = String(v[r][COL_B.URL_BANDO - 1] || '').trim().toLowerCase();
    if (!u) return;
    if (visti[u]) { v[r][COL_B.STATO_RECORD - 1] = 'archiviato'; doppioni++; } else visti[u] = true;
  });
  var rep = { ok: true, anteprima: !applica, righeSlittate: riparate.length, perFonte: perToken, doppioniDaArchiviare: doppioni, esempiDopoRiparazione: esempi };
  if (!applica || !riparate.length) return rep;
  if (sh.getLastRow() !== last) return { ok: false, errore: 'Bandi_v5 cambiato durante la riparazione: riprovare' };
  riparate.forEach(function (r) { sh.getRange(r + 1, 1, 1, w).setValues([v[r]]); });
  rep.riparate = riparate.length;
  return rep;
}

// ---------------------------------------------------------------------------
// Controllo profondo (sola lettura) di TUTTI i fogli
// ---------------------------------------------------------------------------
function _fpControllo_() {
  var ss = getMainSS();
  var out = [], tot = { fogli: 0, conProblemi: 0 };
  ss.getSheets().forEach(function (sh) {
    var nome = sh.getName(); tot.fogli++;
    var last = sh.getLastRow(), w = sh.getLastColumn();
    var p = [];
    if (last < 1 || w < 1) { out.push({ foglio: nome, problemi: ['vuoto'] }); tot.conProblemi++; return; }
    var v = sh.getRange(1, 1, last, w).getValues();
    var h = v[0].map(function (x) { return String(x || '').trim(); });
    // intestazioni
    var vuote = h.filter(function (x) { return !x; }).length;
    if (vuote) {
      var conDati = 0;
      h.forEach(function (x, c) { if (!x) for (var r = 1; r < v.length; r++) if (v[r][c] !== '' && v[r][c] !== null) { conDati++; break; } });
      p.push(vuote + ' colonne senza intestazione' + (conDati ? ' (' + conDati + ' contengono dati)' : ''));
    }
    var dupH = {}; h.forEach(function (x) { if (x) dupH[x] = (dupH[x] || 0) + 1; });
    var dup = Object.keys(dupH).filter(function (k) { return dupH[k] > 1; });
    if (dup.length) p.push('intestazioni duplicate: ' + dup.join(', '));
    // righe vuote in mezzo ai dati
    var vuoteR = 0;
    for (var r = 1; r < v.length; r++) if (v[r].every(function (x) { return x === '' || x === null; })) vuoteR++;
    if (vuoteR) p.push(vuoteR + ' righe completamente vuote tra i dati');
    // ID duplicati / mancanti
    var iId = h.indexOf('ID') >= 0 ? h.indexOf('ID') : h.indexOf('id');
    if (iId >= 0) {
      var ids = {}, dupId = 0, senza = 0;
      for (var r2 = 1; r2 < v.length; r2++) {
        var id = String(v[r2][iId] || '').trim();
        if (!id) { if (!v[r2].every(function (x) { return x === '' || x === null; })) senza++; continue; }
        if (ids[id]) dupId++; else ids[id] = 1;
      }
      if (dupId) p.push(dupId + ' ID duplicati');
      if (senza) p.push(senza + ' righe con dati ma senza ID');
    }
    // colonne data con valori non data
    h.forEach(function (x, c) {
      if (!/^(Data|Scadenza|Timestamp|created_at|last_seen|DataIscrizione)/i.test(x)) return;
      var nonData = 0, piene = 0;
      for (var r3 = 1; r3 < v.length; r3++) {
        var val = v[r3][c]; if (val === '' || val === null) continue; piene++;
        if (!_fpIsDate_(val) && isNaN(new Date(val).getTime()) && !((typeof _ocDataMs_ === 'function') && _ocDataMs_(val))) nonData++;
      }
      if (nonData) p.push('colonna "' + x + '": ' + nonData + ' valori non sono date (su ' + piene + ')');
    });
    // colonne link con valori non http
    h.forEach(function (x, c) {
      if (!/^(Link|URL|Url|FonteURL|UrlBando|UrlEnte|URL_Feed|URL_Sito|link|url)$/.test(x)) return;
      var bad = 0;
      for (var r4 = 1; r4 < v.length; r4++) { var u = String(v[r4][c] || '').trim(); if (u && !/^https?:\/\//i.test(u)) bad++; }
      if (bad) p.push('colonna "' + x + '": ' + bad + ' link non validi');
    });
    // specifici
    if (nome === 'Bandi_v5') {
      var sl = 0; for (var r5 = 1; r5 < v.length; r5++) if (FP_TOKEN_SLITTATI[String(v[r5][COL_B.SCADENZA - 1] || '')]) sl++;
      if (sl) p.push(sl + ' righe con colonne slittate (riparabili: passo ripara)');
    }
    if (nome === 'RegistroFonti') {
      var iO = h.indexOf('Origine'), iDA = h.indexOf('DataAggiunta'), mis = 0;
      for (var r6 = 1; r6 < v.length; r6++) {
        if ((iO >= 0 && /^[1-5]$/.test(String(v[r6][iO]))) || (iDA >= 0 && /^(attiva|sospesa|disattivata|archiviata)$/i.test(String(v[r6][iDA])))) mis++;
      }
      if (mis) p.push(mis + ' righe con blocco di colonne disallineato (migrazione: Origine/DataAggiunta/ApprovataDa) — da riallineare con verifica');
    }
    if (p.length) tot.conProblemi++;
    out.push({ foglio: nome, righe: last - 1, colonne: w, problemi: p });
  });
  out.sort(function (a, b) { return (b.problemi || []).length - (a.problemi || []).length; });
  return { ok: true, sintesi: tot, fogli: out };
}

// ---------------------------------------------------------------------------
// E2 — ordine dei fogli e colori
// ---------------------------------------------------------------------------
function _fpOrdina_(applica) {
  var ss = getMainSS();
  var posizione = 1, piano = [];
  FP_ORDINE.forEach(function (g) {
    g[2].forEach(function (n) {
      var sh = ss.getSheetByName(n);
      if (!sh) return;
      piano.push(posizione + '. ' + n + ' [' + g[0] + ']');
      if (applica) { ss.setActiveSheet(sh); ss.moveActiveSheet(posizione); sh.setTabColor(g[1]); }
      posizione++;
    });
  });
  var elencati = {}; FP_ORDINE.forEach(function (g) { g[2].forEach(function (n) { elencati[n] = 1; }); });
  var altri = ss.getSheets().map(function (s) { return s.getName(); }).filter(function (n) { return !elencati[n]; });
  altri.sort(function (a, b) { return (a.charAt(0) === '*') - (b.charAt(0) === '*') || a.localeCompare(b); });
  altri.forEach(function (n) {
    piano.push(posizione + '. ' + n + (n.charAt(0) === '*' ? ' [archiviato]' : ' [altro]'));
    if (applica) { var sh = ss.getSheetByName(n); ss.setActiveSheet(sh); ss.moveActiveSheet(posizione); if (n.charAt(0) === '*') sh.setTabColor('#CCCCCC'); }
    posizione++;
  });
  if (applica) ss.setActiveSheet(ss.getSheetByName('Items') || ss.getSheets()[0]);
  return { ok: true, anteprima: !applica, ordine: piano };
}
