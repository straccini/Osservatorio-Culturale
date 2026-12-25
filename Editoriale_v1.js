/**
 * ============================================================================
 *  Editoriale_v1.js — E1 "Capo Redattore" — Editoriale settimanale
 * ============================================================================
 *  v4.22 (2026-06-07)
 *  Autore: Silvano Straccini / Sinopia + Claude
 *
 *  SCOPO
 *  -----
 *  Ogni settimana assembla un brief dal Knowledge Layer (entità/temi caldi)
 *  + contenuti freschi (norme, studi, podcast/video, news autorevoli), poi
 *  Claude scrive un editoriale di 250-400 parole con voce da capo redattore.
 *  L'editoriale viene approvato dall'admin e anteposto alla newsletter.
 *
 *  FUNZIONI PUBBLICHE (menu Esegui GAS)
 *  -------------------------------------
 *  editorialeGenera()           — genera bozza editoriale per la settimana corrente
 *  editorialeApprova()          — approva la bozza più recente
 *  editorialeTest()             — dry-run: costruisce brief e lo logga (no Claude)
 *  editorialeSetupTrigger()     — installa trigger settimanale (domenica 18:00)
 *  getEditorialeCorrente()      — ultimo approvato, per la lettura nell'app (gli invii: getEditorialeSettimana_)
 *
 *  DIPENDENZE
 *  ----------
 *  - KnowledgeLayer_v1.js (fogli Entita + Occorrenze)
 *  - Constants.js (OC_EDITORIALI_SHEET, OC_FONTI_AUTOREVOLI, OC_EDITORIALE_CONFIG)
 *  - Codice.js (_getConfig_() per CLAUDE_API_KEY)
 *
 * ============================================================================
 */

// ============================================================================
// SETUP FOGLIO
// ============================================================================

function _ed_ss_() {
  return (typeof getMainSS === 'function') ? getMainSS() : SpreadsheetApp.getActiveSpreadsheet();
}

function _ed_ensureSheet_() {
  var ss = _ed_ss_();
  var sh = ss.getSheetByName(OC_EDITORIALI_SHEET);
  if (!sh) {
    sh = ss.insertSheet(OC_EDITORIALI_SHEET);
    sh.appendRow(OC_EDITORIALI_HEADERS);
    sh.getRange(1, 1, 1, OC_EDITORIALI_HEADERS.length)
      .setFontWeight('bold').setBackground('#8B3A1F').setFontColor('#fff');
    sh.setFrozenRows(1);
    Logger.log('[Editoriale] Foglio ' + OC_EDITORIALI_SHEET + ' creato');
  }
  return sh;
}

// ============================================================================
// SETTIMANA ISO (es. "2026-W23")
// ============================================================================

function _ed_isoWeek_(d) {
  d = d || new Date();
  var jan1 = new Date(d.getFullYear(), 0, 1);
  var days = Math.floor((d.getTime() - jan1.getTime()) / 86400000);
  var week = Math.ceil((days + jan1.getDay() + 1) / 7);
  return d.getFullYear() + '-W' + (week < 10 ? '0' : '') + week;
}

// ============================================================================
// BRIEF SETTIMANALE — assembla i dati per il prompt
// ============================================================================

function _ed_costruisciBrief_() {
  var cfg = OC_EDITORIALE_CONFIG;
  var ss = _ed_ss_();
  var now = new Date();
  var soglia = new Date(now.getTime() - cfg.FINESTRA_SETTIMANA_GG * 86400000);
  var sogliaMedia = new Date(now.getTime() - cfg.FINESTRA_MEDIA_SETTIMANE * 7 * 86400000);

  var brief = {
    settimana: _ed_isoWeek_(now),
    dataGenerazione: now.toISOString(),
    cosasiMuove: [],    // top entità con delta occorrenze (da L2)
    opinionLeader: [],  // top persone influenti (da L3)
    norme: [],          // contenuti tipo norma
    studi: [],          // pubblicazioni/studi recenti
    dinamico: [],       // podcast/video recenti
    newsAutorevoli: []  // news da fonti autorevoli
  };

  // --- 1. COSA SI MUOVE (dal Trend Layer L2, con fallback) ---
  try {
    if (typeof trendTop === 'function') {
      var trends = trendTop({ limite: cfg.MAX_ENTITA_BRIEF });
      if (trends && trends.ok) {
        // Unisci crescita + esplosivi + emergenti (priorità: esplosivi, poi emergenti, poi crescita)
        var allTrend = [].concat(trends.esplosivi || [], trends.emergenti || [], trends.crescita || []);
        brief.cosasiMuove = allTrend.slice(0, cfg.MAX_ENTITA_BRIEF).map(function(t) {
          return {
            nome: String(t.nome_entita || ''), tipo: String(t.tipo_entita || ''),
            score: Number(t.score_autorevolezza || 0),
            occorrenzeSettimana: Number(t.occ_settimana || 0),
            delta: Number(t.momentum || 0),
            segnale: String(t.segnale || '')
          };
        });
      }
    }
  } catch (e) { Logger.log('[Brief] cosasiMuove (L2) err: ' + e.message); }

  // --- 1b. OPINION LEADER (dal Leader Layer L3) ---
  try {
    if (typeof _leader_top_ === 'function') {
      var leaders = _leader_top_({ limite: 5 }); // v4.55.0 — interna (leaderTop pubblica ora è sotto guardia)
      if (leaders && leaders.ok && leaders.leader) {
        brief.opinionLeader = leaders.leader.map(function(l) {
          return {
            nome: String(l.nome || ''),
            strutture: String(l.strutture_associate || ''),
            score: Number(l.score_leader || 0),
            occorrenze: Number(l.n_occorrenze || 0)
          };
        });
      }
    }
  } catch (e) { Logger.log('[Brief] opinionLeader (L3) err: ' + e.message); }

  // --- 2-5. CONTENUTI RECENTI (news, norme, podcast, video, pubblicazioni) ---
  var fontiAutorevoli = (typeof OC_FONTI_AUTOREVOLI !== 'undefined') ? OC_FONTI_AUTOREVOLI : [];

  // Helper: legge un foglio e filtra per data recente
  function readSheet(sheetName, dateCol, limit) {
    try {
      var sh = ss.getSheetByName(sheetName);
      if (!sh || sh.getLastRow() < 2) return [];
      var vals = sh.getDataRange().getValues();
      var H = vals[0];
      var iDate = H.indexOf(dateCol);
      // v4.22 fix: se la colonna data non esiste, prova varianti comuni
      if (iDate < 0) iDate = H.indexOf('DataPubblicazione');
      if (iDate < 0) iDate = H.indexOf('Data');
      if (iDate < 0) iDate = H.indexOf('data');
      if (iDate < 0) return []; // nessuna colonna data trovata → skip intero foglio
      var items = [];
      for (var ri = 1; ri < vals.length; ri++) {
        var dt = vals[ri][iDate] ? new Date(vals[ri][iDate]) : null;
        if (!dt || isNaN(dt.getTime()) || dt < soglia) continue;
        var obj = {};
        for (var ci = 0; ci < H.length; ci++) obj[String(H[ci])] = vals[ri][ci];
        obj._date = dt;
        items.push(obj);
      }
      items.sort(function(a, b) { return b._date - a._date; });
      return items.slice(0, limit);
    } catch (e) { return []; }
  }

  function isFonteAutorevole(fonteName) {
    if (!fonteName) return false;
    var lower = String(fonteName).toLowerCase();
    return fontiAutorevoli.some(function(fa) { return lower.indexOf(fa) >= 0; });
  }

  // 2. NORME
  try {
    var allItems = readSheet('Items', 'DataPubblicazione', 200);
    // Filtra per tipologia "norma" o parole chiave normative
    var normeKw = ['decreto', 'circolare', 'legge', 'dpcm', 'regolamento', 'direttiva', 'normativa', 'dm ', 'gazzetta'];
    brief.norme = allItems.filter(function(it) {
      var txt = (String(it.Titolo || '') + ' ' + String(it.SommarioAI || '')).toLowerCase();
      return normeKw.some(function(kw) { return txt.indexOf(kw) >= 0; });
    }).slice(0, cfg.MAX_NORME_BRIEF).map(function(it) {
      return { titolo: String(it.Titolo || ''), sommario: String(it.SommarioAI || '').substring(0, 200), fonte: String(it.Fonte || it.AmbitoLabel || '') };
    });
  } catch (e) { Logger.log('[Brief] norme err: ' + e.message); }

  // 3. STUDI/PUBBLICAZIONI
  try {
    var pubItems = readSheet('Pubblicazioni', 'DataAggiunta', cfg.MAX_STUDI_BRIEF * 2);
    brief.studi = pubItems.slice(0, cfg.MAX_STUDI_BRIEF).map(function(it) {
      return { titolo: String(it.Titolo || ''), autore: String(it.Autore || ''), editore: String(it.Editore || '') };
    });
  } catch (e) { Logger.log('[Brief] studi err: ' + e.message); }

  // 4. DINAMICO (podcast + video recenti)
  try {
    var podItems = readSheet('Podcast', 'DataPubblicazione', cfg.MAX_DINAMICO_BRIEF * 3);
    brief.dinamico = podItems.slice(0, cfg.MAX_DINAMICO_BRIEF).map(function(it) {
      var isPod = !String(it.ID || '').toUpperCase().startsWith('VID');
      return { titolo: String(it.Titolo || ''), tipo: isPod ? 'podcast' : 'video', serie: String(it.Serie || '') };
    });
  } catch (e) { Logger.log('[Brief] dinamico err: ' + e.message); }

  // 5. NEWS AUTOREVOLI
  try {
    var newsItems = readSheet('Items', 'DataPubblicazione', 100);
    brief.newsAutorevoli = newsItems.filter(function(it) {
      return isFonteAutorevole(it.Fonte || it.AmbitoLabel || '');
    }).slice(0, cfg.MAX_NEWS_AUTOREVOLI_BRIEF).map(function(it) {
      return { titolo: String(it.Titolo || ''), sommario: String(it.SommarioAI || '').substring(0, 200), fonte: String(it.Fonte || '') };
    });
  } catch (e) { Logger.log('[Brief] newsAutorevoli err: ' + e.message); }

  return brief;
}

// ============================================================================
// GENERAZIONE EDITORIALE VIA CLAUDE
// ============================================================================

function _ed_generaConClaude_(brief) {
  var apiKey = '';
  try {
    if (typeof _getConfig_ === 'function') apiKey = _getConfig_().CLAUDE_API_KEY;
    if (!apiKey && typeof _claudeKey_ === 'function') apiKey = _claudeKey_();
  } catch (_) {}
  if (!apiKey) return { ok: false, error: 'CLAUDE_API_KEY mancante' };

  // Costruisci il prompt
  var briefText = '## BRIEF SETTIMANALE — ' + brief.settimana + '\n\n';

  briefText += '### COSA SI MUOVE (entita/temi in crescita)\n';
  if (brief.cosasiMuove.length) {
    brief.cosasiMuove.forEach(function(e) {
      briefText += '- ' + e.nome + ' (' + e.tipo + ', score ' + e.score + ', +' + e.delta + ' vs media)\n';
    });
  } else { briefText += '- Nessun trend significativo questa settimana.\n'; }

  briefText += '\n### VOCI AUTOREVOLI (opinion leader del settore)\n';
  if (brief.opinionLeader && brief.opinionLeader.length) {
    brief.opinionLeader.forEach(function(l) {
      briefText += '- ' + l.nome + (l.strutture ? ' (' + l.strutture + ')' : '') + ' — score ' + l.score + ', ' + l.occorrenze + ' citazioni\n';
    });
  } else { briefText += '- Nessun opinion leader rilevante questa settimana.\n'; }

  briefText += '\n### NORME E REGOLAMENTI\n';
  if (brief.norme.length) {
    brief.norme.forEach(function(n) { briefText += '- ' + n.titolo + ' [' + n.fonte + ']: ' + n.sommario + '\n'; });
  } else { briefText += '- Nessun aggiornamento normativo rilevante.\n'; }

  briefText += '\n### STUDI E PUBBLICAZIONI\n';
  if (brief.studi.length) {
    brief.studi.forEach(function(s) { briefText += '- ' + s.titolo + ' di ' + s.autore + (s.editore ? ' (' + s.editore + ')' : '') + '\n'; });
  } else { briefText += '- Nessuna pubblicazione recente.\n'; }

  briefText += '\n### PODCAST E VIDEO\n';
  if (brief.dinamico.length) {
    brief.dinamico.forEach(function(d) { briefText += '- [' + d.tipo + '] ' + d.titolo + (d.serie ? ' — ' + d.serie : '') + '\n'; });
  } else { briefText += '- Nessun contenuto multimediale recente.\n'; }

  briefText += '\n### NEWS DA FONTI AUTOREVOLI\n';
  if (brief.newsAutorevoli.length) {
    brief.newsAutorevoli.forEach(function(n) { briefText += '- ' + n.titolo + ' [' + n.fonte + ']: ' + n.sommario + '\n'; });
  } else { briefText += '- Nessuna news da fonti autorevoli.\n'; }

  var systemPrompt = 'Sei il capo redattore di Sinopia, l\'Osservatorio Culturale italiano per professionisti di musei e luoghi della cultura. '
    + 'Scrivi un approfondimento settimanale di ' + OC_EDITORIALE_CONFIG.MIN_PAROLE + '-' + OC_EDITORIALE_CONFIG.MAX_PAROLE + ' parole. '
    + 'Il titolo della rubrica e "Approfondimento della settimana" — il titolo che generi deve essere specifico sul contenuto, mai generico. '
    + 'Stile: autorevole ma accessibile, professionale, mai promozionale ne sensazionalistico. '
    + 'Regole: '
    + '- Apri direttamente sul tema: la prima frase nomina il fatto, il luogo o la questione di cui scrivi. '
    + '- Il titolo deve essere specifico e incisivo (max 10 parole), mai generico. '
    + '- Cita le fonti nel testo: quando menzioni un dato, uno studio o una notizia, indica tra parentesi la fonte (es. "secondo Symbola", "come riporta Artribune", "dati Federculture"). '
    + '- Struttura: apri con il tema dominante, poi tocca i pilastri (norme, studi, voci dal settore). '
    + '- Chiudi con una riflessione o domanda aperta per il lettore. '
    + 'Lingua: italiano. NO emoji, NO bullet point, NO titoli di sezione interni — testo discorsivo fluido.';

  var userPrompt = 'Ecco il brief settimanale con i dati dell\'Osservatorio. Scrivi l\'approfondimento basandoti su questi dati. Cita sempre le fonti nel testo.\n\n' + briefText
    + '\n\nRispondi SOLO con un JSON valido con due campi: {"titolo":"...","testo":"..."}. Nessun testo fuori dal JSON.';

  try {
    var resp = UrlFetchApp.fetch('https://api.anthropic.com/v1/messages', {
      method: 'post',
      contentType: 'application/json',
      headers: {
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01'
      },
      payload: JSON.stringify({
        model: (typeof OC_CLAUDE_MODEL !== 'undefined') ? OC_CLAUDE_MODEL : 'claude-haiku-4-5-20251001',
        max_tokens: 1200,
        system: systemPrompt,
        messages: [{ role: 'user', content: userPrompt }]
      }),
      muteHttpExceptions: true,
      deadline: 30
    });

    var code = resp.getResponseCode();
    if (code !== 200) {
      return { ok: false, error: 'Claude HTTP ' + code + ': ' + resp.getContentText().substring(0, 300) };
    }

    var body = JSON.parse(resp.getContentText());
    var text = _claudeTesto_(body);

    // Estrai JSON dalla risposta
    var jsonMatch = text.match(/\{[\s\S]*"titolo"[\s\S]*"testo"[\s\S]*\}/);
    if (!jsonMatch) return { ok: false, error: 'Risposta Claude non contiene JSON valido', raw: text.substring(0, 500) };

    var result = JSON.parse(jsonMatch[0]);
    return { ok: true, titolo: result.titolo || '', testo: result.testo || '' };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

// ============================================================================
// PERSISTENZA — salva/legge bozze nel foglio Editoriali
// ============================================================================

function _ed_salvaBozza_(titolo, testo, brief) {
  var sh = _ed_ensureSheet_();
  var id = 'ED' + Date.now();
  var settimana = _ed_isoWeek_();
  var pilastri = {
    entitaCitate: (brief.cosasiMuove || []).map(function(e) { return e.nome; }),
    norme: (brief.norme || []).length,
    studi: (brief.studi || []).length,
    dinamico: (brief.dinamico || []).length,
    newsAutorevoli: (brief.newsAutorevoli || []).length
  };

  var ered = _ed_firmaFotoPrecedenti_(sh);   // firma e foto restano da un numero all'altro

  sh.appendRow([
    id,
    settimana,
    new Date().toISOString(),
    titolo,
    testo,
    JSON.stringify(pilastri),
    'bozza',        // stato
    '',             // approvato_da
    '',             // data_approvazione
    'Generato automaticamente',
    ered.firma,
    ered.foto
  ]);

  return { ok: true, id: id, settimana: settimana, titolo: titolo, parole: testo.split(/\s+/).length };
}

function _ed_approva_(token) {
  var sh = _ed_ensureSheet_();
  if (sh.getLastRow() < 2) return { ok: false, error: 'Nessuna bozza da approvare' };

  var vals = sh.getDataRange().getValues();
  var H = vals[0];
  var iStato = H.indexOf('stato');
  var iAppr = H.indexOf('approvato_da');
  var iDataAppr = H.indexOf('data_approvazione');

  // Trova l'ultima bozza (dal fondo)
  for (var r = vals.length - 1; r >= 1; r--) {
    if (String(vals[r][iStato]) === 'bozza') {
      sh.getRange(r + 1, iStato + 1).setValue('approvato');
      var adminEmail = '';
      try {
        if (typeof getCurrentUserAuth === 'function') {
          var auth = getCurrentUserAuth(token);
          adminEmail = (auth && auth.email) || '';
        }
      } catch (_) {}
      sh.getRange(r + 1, iAppr + 1).setValue(adminEmail || 'admin');
      sh.getRange(r + 1, iDataAppr + 1).setValue(new Date().toISOString());
      return { ok: true, id: vals[r][0], titolo: vals[r][H.indexOf('titolo')], stato: 'approvato' };
    }
  }
  return { ok: false, error: 'Nessuna bozza in stato "bozza" trovata' };
}

/**
 * v4.65.4 — CICLO EDITORIALE: da venerdì (creazione) a giovedì (digest), data
 * italiana. Ritorna il venerdì di apertura del ciclo della data indicata.
 */
function _ed_ciclo_(d) {
  d = d ? new Date(d) : new Date();
  if (isNaN(d.getTime())) return '';
  var tz = 'Europe/Rome';
  var dow = Number(Utilities.formatDate(d, tz, 'u')); // 1 = lunedì … 7 = domenica
  var ymd = Utilities.formatDate(d, tz, 'yyyy-MM-dd').split('-');
  var ven = new Date(Date.UTC(+ymd[0], +ymd[1] - 1, +ymd[2] - ((dow + 2) % 7)));
  return ven.toISOString().substring(0, 10);
}

/** Vero se la riga è stata generata o approvata nel ciclo della data di riferimento. */
function _ed_rigaDelCiclo_(H, riga, rif) {
  var ciclo = _ed_ciclo_(rif);
  return ['data_generazione', 'data_approvazione'].some(function (col) {
    var i = H.indexOf(col);
    return i >= 0 && !!riga[i] && _ed_ciclo_(riga[i]) === ciclo;
  });
}

/** Firma e foto più recenti: prima l'ultima riga, poi l'ultimo approvato che le ha. */
function _ed_firmaFotoPrecedenti_(sh) {
  var out = { firma: '', foto: '' };
  try {
    var vals = sh.getDataRange().getValues();
    var H = vals[0], iStato = H.indexOf('stato'), col = { firma: H.indexOf('firma'), foto: H.indexOf('foto_url') };
    Object.keys(col).forEach(function (k) {
      if (col[k] < 0) return;
      for (var r = vals.length - 1; r >= 1; r--) {
        if (r !== vals.length - 1 && String(vals[r][iStato]) !== 'approvato') continue;
        var v = String(vals[r][col[k]] || '').trim();
        if (v) { out[k] = v; return; }
      }
    });
  } catch (e) { Logger.log('[_ed_firmaFotoPrecedenti_] ' + e.message); }
  return out;
}

/** Foto dell'ultimo editoriale approvato che ne ha una, o ''. */
function _ed_ultimaFotoApprovata_() {
  try {
    var sh = _ed_ss_().getSheetByName(OC_EDITORIALI_SHEET);
    if (!sh || sh.getLastRow() < 2) return '';
    var vals = sh.getDataRange().getValues(), H = vals[0];
    var iStato = H.indexOf('stato'), iFoto = H.indexOf('foto_url');
    if (iFoto < 0) return '';
    for (var r = vals.length - 1; r >= 1; r--) {
      var v = String(vals[r][iFoto] || '').trim();
      if (v && String(vals[r][iStato]) === 'approvato') return v;
    }
  } catch (e) { Logger.log('[_ed_ultimaFotoApprovata_] ' + e.message); }
  return '';
}

/**
 * UNICO risolutore della foto dell'editoriale, in quest'ordine: foto caricata →
 * ScriptProperty OC_EDITORIALE_FOTO_DEFAULT → ultima foto di un editoriale
 * approvato → immagine della notizia in evidenza. Solo indirizzi già presenti nei
 * dati: se non ce n'è nessuno ritorna '' (mai immagini inventate).
 * @param {string} foto foto dell'editoriale (può essere vuota)
 * @param {string=} imgEvidenza immagine dell'evidenza già nota al chiamante
 */
function _ed_risolviFoto_(foto, imgEvidenza) {
  function ok(u) { u = String(u == null ? '' : u).trim(); return /^(https?:\/\/|data:image\/)/i.test(u) ? u : ''; }
  var u = ok(foto);
  if (u) return u;
  try { u = ok(PropertiesService.getScriptProperties().getProperty('OC_EDITORIALE_FOTO_DEFAULT')); } catch (e) {}
  if (u) return u;
  u = ok(_ed_ultimaFotoApprovata_());
  if (u) return u;
  u = ok(imgEvidenza);
  if (u) return u;
  try {
    var ev = (typeof getTrendInEvidenza === 'function') ? getTrendInEvidenza() : null;
    u = ok(ev && ev.ogImage);
  } catch (e2) {}
  return u;
}

/** Ultimo editoriale approvato che soddisfa il filtro (facoltativo), o null. */
function _ed_ultimoApprovato_(filtro) {
  try {
    var sh = _ed_ss_().getSheetByName(OC_EDITORIALI_SHEET);
    if (!sh || sh.getLastRow() < 2) return null;

    var vals = sh.getDataRange().getValues();
    var H = vals[0];
    var iStato = H.indexOf('stato');
    var iTitolo = H.indexOf('titolo');
    var iTesto = H.indexOf('testo');
    var iSett = H.indexOf('settimana');
    var iFirma = H.indexOf('firma');
    var iFoto = H.indexOf('foto_url');

    // Cerca l'ultimo approvato (dal fondo)
    for (var r = vals.length - 1; r >= 1; r--) {
      if (String(vals[r][iStato]) !== 'approvato') continue;
      if (filtro && !filtro(H, vals[r])) continue;
      var foto = _ed_risolviFoto_(iFoto >= 0 ? vals[r][iFoto] : '');
      var iAppr = H.indexOf('data_approvazione'), iGen = H.indexOf('data_generazione');
      var quando = (iAppr >= 0 && vals[r][iAppr]) || (iGen >= 0 && vals[r][iGen]) || '';
      return {
        titolo: String(vals[r][iTitolo] || ''),
        testo: String(vals[r][iTesto] || ''),
        settimana: String(vals[r][iSett] || ''),
        firma: iFirma >= 0 ? String(vals[r][iFirma] || '') : '',
        foto: foto,
        fotoUrl: foto,
        data: (quando && typeof quando.toISOString === 'function') ? quando.toISOString() : String(quando),
        delCiclo: _ed_rigaDelCiclo_(H, vals[r], new Date())
      };
    }
    return null;
  } catch (e) {
    Logger.log('[_ed_ultimoApprovato_] err: ' + e.message);
    return null;
  }
}

/**
 * Ultimo editoriale approvato, di qualunque settimana. Per la sola LETTURA
 * nell'app (home, link "Continua a leggere" delle email già spedite).
 * Gli invii usano getEditorialeSettimana_.
 * @return {Object|null} {titolo, testo, settimana, firma, foto, fotoUrl, data, delCiclo} o null
 *   (delCiclo: falso se è di un ciclo precedente; foto e fotoUrl passano dal risolutore _ed_risolviFoto_)
 */
function getEditorialeCorrente() {
  return _ed_ultimoApprovato_();
}

/**
 * v4.65.4 — Editoriale da mettere in un invio: approvato E del ciclo della data
 * di riferimento (default: adesso). Senza, l'invio parte senza editoriale.
 */
function getEditorialeSettimana_(rif) {
  var quando = rif || new Date();
  return _ed_ultimoApprovato_(function (H, riga) { return _ed_rigaDelCiclo_(H, riga, quando); });
}

// ============================================================================
// REVISIONE MANUALE — modifica testo/titolo + firma + foto di apertura
// Chiamata dal pannello admin (Impostazioni → Digest → Approfondimento → Revisiona).
// Aggiorna l'ULTIMA riga del foglio (la bozza/approvato corrente).
// ============================================================================

/**
 * Salva la revisione manuale dell'ultimo editoriale.
 * @param {Object} payload {titolo?, testo?, firma?, fotoDataUrl?, fotoRemove?}
 * @param {string} token sessione (per tracciare il revisore)
 * @return {Object} {ok, fotoUrl?, error?}
 */
function editorialeSalvaRevisione(payload, token) {
  // v4.28.64 SEC — revisione riservata agli admin (prima il token era ricevuto
  // ma non controllato: chiunque poteva riscrivere l'editoriale della newsletter)
  if (!_ocSoloInterno_(token)) return _ocVietato_('editorialeSalvaRevisione');
  try {
    payload = payload || {};
    var sh = _ed_ensureSheet_();
    if (sh.getLastRow() < 2) return { ok: false, error: 'Nessun editoriale da revisionare. Genera prima una bozza.' };

    var vals = sh.getDataRange().getValues();
    var H = vals[0];
    var r = vals.length - 1; // ultima riga = editoriale corrente
    // v4.65.4 — se l'ultima riga è di un ciclo precedente, il testo scritto a mano
    // diventa una NUOVA bozza: lo storico resta intatto.
    var nuova = !_ed_rigaDelCiclo_(H, vals[r], new Date());

    var iTit = H.indexOf('titolo');
    var iTesto = H.indexOf('testo');
    var iNote = H.indexOf('note');
    var iFirma = H.indexOf('firma');
    var iFoto = H.indexOf('foto_url');

    // Fogli vecchi senza le colonne firma/foto_url → aggiungile in coda
    if (iFirma === -1) { iFirma = H.length; sh.getRange(1, iFirma + 1).setValue('firma'); H.push('firma'); }
    if (iFoto === -1)  { iFoto = H.length;  sh.getRange(1, iFoto + 1).setValue('foto_url'); H.push('foto_url'); }

    if (nuova) {
      var riga = H.map(function () { return ''; });
      var valori = { id: 'ED' + Date.now(), settimana: _ed_isoWeek_(), data_generazione: new Date().toISOString(),
                     stato: 'bozza', note: 'Scritto a mano',
                     titolo: String(vals[r][iTit] || ''), testo: String(vals[r][iTesto] || ''),
                     firma: String(vals[r][iFirma] || ''), foto_url: String(vals[r][iFoto] || '') };
      var ered = _ed_firmaFotoPrecedenti_(sh);
      if (!valori.firma) valori.firma = ered.firma;
      if (!valori.foto_url) valori.foto_url = ered.foto;
      Object.keys(valori).forEach(function (k) { var i = H.indexOf(k); if (i >= 0) riga[i] = valori[k]; });
      sh.appendRow(riga);
      r = vals.length;
      vals.push(riga);
    }

    if (typeof payload.titolo === 'string' && iTit >= 0) sh.getRange(r + 1, iTit + 1).setValue(payload.titolo);
    if (typeof payload.testo === 'string' && iTesto >= 0) sh.getRange(r + 1, iTesto + 1).setValue(payload.testo);
    if (typeof payload.firma === 'string') sh.getRange(r + 1, iFirma + 1).setValue(payload.firma);

    var fotoUrl = null;
    if (payload.fotoRemove) {
      sh.getRange(r + 1, iFoto + 1).setValue('');
      fotoUrl = '';
    } else if (payload.fotoDataUrl) {
      fotoUrl = _ed_uploadFoto_(payload.fotoDataUrl);
      if (fotoUrl) sh.getRange(r + 1, iFoto + 1).setValue(fotoUrl);
      else return { ok: false, error: 'Caricamento foto fallito (formato non valido?).' };
    }

    // Traccia il revisore nella colonna note
    var who = '';
    try { if (typeof getCurrentUserAuth === 'function') { var a = getCurrentUserAuth(token); who = (a && a.email) || ''; } } catch (_) {}
    if (iNote >= 0 && who) {
      sh.getRange(r + 1, iNote + 1).setValue('Revisionato da ' + who + ' il ' + new Date().toISOString().substring(0, 16).replace('T', ' '));
    }

    return { ok: true, fotoUrl: (fotoUrl !== null ? fotoUrl : (iFoto >= 0 ? String(vals[r][iFoto] || '') : '')) };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

/** Carica una foto (data URL) su Drive e ritorna un URL immagine pubblico per le email. */
function _ed_uploadFoto_(dataUrl) {
  try {
    var m = String(dataUrl).match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,([\s\S]+)$/);
    if (!m) return '';
    var mime = m[1];
    var bytes = Utilities.base64Decode(m[2]);
    var ext = mime.indexOf('png') >= 0 ? 'png' : (mime.indexOf('webp') >= 0 ? 'webp' : 'jpg');
    var blob = Utilities.newBlob(bytes, mime, 'editoriale_' + Date.now() + '.' + ext);
    var folder = _ed_fotoFolder_();
    var file = folder.createFile(blob);
    try { file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); } catch (_) {}
    // URL thumbnail Drive: formato affidabile per <img> in email (ridimensionato a 600px)
    return 'https://drive.google.com/thumbnail?id=' + file.getId() + '&sz=w600';
  } catch (e) {
    Logger.log('[_ed_uploadFoto_] err: ' + e.message);
    return '';
  }
}

/** Cartella Drive dedicata alle foto degli editoriali (creata al bisogno). */
function _ed_fotoFolder_() {
  var name = 'OC_Editoriale_Foto';
  var it = DriveApp.getFoldersByName(name);
  return it.hasNext() ? it.next() : DriveApp.createFolder(name);
}

/**
 * v4.25.14 — Test dall'editor GAS: verifica l'intero percorso upload foto
 * (decodifica → Drive → sharing → URL) con un PNG 1×1, senza browser di mezzo.
 * Se ritorna un URL, il server è a posto e il problema è il trasporto client.
 */
function _testUploadFoto() {
  var png1px = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  var url = _ed_uploadFoto_(png1px);
  Logger.log(url ? ('UPLOAD OK → ' + url) : 'UPLOAD FALLITO (vedi log [_ed_uploadFoto_])');
  return { ok: !!url, url: url };
}

/**
 * Ritorna l'ultima bozza (per preview admin).
 */
function getEditoriale(opts) {
  opts = opts || {};
  try {
    var sh = _ed_ss_().getSheetByName(OC_EDITORIALI_SHEET);
    if (!sh || sh.getLastRow() < 2) return { ok: false, error: 'Nessun editoriale' };
    var vals = sh.getDataRange().getValues();
    var H = vals[0];
    var r = vals.length - 1; // ultima riga
    var obj = {};
    for (var c = 0; c < H.length; c++) obj[H[c]] = vals[r][c];
    return { ok: true, editoriale: obj, delCiclo: _ed_rigaDelCiclo_(H, vals[r], new Date()) };
  } catch (e) { return { ok: false, error: e.message }; }
}

// ============================================================================
// NOTIFICA ADMIN
// ============================================================================

function _ed_notificaAdmin_(titolo, parole) {
  try {
    if (typeof sendTelegram === 'function') {
      sendTelegram('*Editoriale settimanale pronto*\n\n'
        + 'Titolo: _' + titolo + '_\n'
        + 'Parole: ' + parole + '\n\n'
        + 'Apri il pannello admin > Newsletter per revisionare e approvare.');
    }
  } catch (_) {}
  try {
    var adminEmails = (typeof OC_ADMIN_EMAILS !== 'undefined') ? OC_ADMIN_EMAILS : [];
    adminEmails.forEach(function(email) {
      MailApp.sendEmail({
        to: email,
        subject: '[Sinopia] Editoriale settimanale pronto per approvazione',
        htmlBody: '<div style="font-family:sans-serif;max-width:600px;color:#333">'
          + '<h2 style="color:#8B3A1F">Editoriale pronto</h2>'
          + '<p><b>Titolo:</b> ' + titolo + '</p>'
          + '<p><b>Parole:</b> ' + parole + '</p>'
          + '<p>Apri il pannello admin per revisionare e approvare l\'editoriale prima dell\'invio della newsletter.</p>'
          + '<p style="color:#888;font-size:12px">Sinopia — Osservatorio Culturale</p></div>',
        name: 'Sinopia — Osservatorio Culturale'
      });
    });
  } catch (_) {}
}

// ============================================================================
// SICUREZZA EDITORIALE — stato corrente + allert "non approvato" (v4.54.0)
// ============================================================================

/**
 * Stato dell'editoriale DEL CICLO IN CORSO, in sola lettura (v4.65.4: prima
 * guardava l'ultima riga, e un approvato vecchio spegneva l'allert).
 * @return {Object} {esiste, stato, approvato, bozza, titolo, settimana, id}
 *   "bozza" = nel ciclo in corso non c'è un editoriale approvato.
 */
function _ed_statoCorrente_() {
  var ciclo = _ed_ciclo_();
  var assente = { esiste: false, stato: '', approvato: false, bozza: true, titolo: '', settimana: ciclo, id: '' };
  try {
    var sh = _ed_ss_().getSheetByName(OC_EDITORIALI_SHEET);
    if (!sh || sh.getLastRow() < 2) return assente;
    var vals = sh.getDataRange().getValues();
    var H = vals[0];
    var iStato = H.indexOf('stato');
    var scelta = null;
    for (var r = vals.length - 1; r >= 1; r--) {
      if (!_ed_rigaDelCiclo_(H, vals[r], new Date())) continue;
      if (!scelta) scelta = vals[r];
      if (String(vals[r][iStato]).toLowerCase() === 'approvato') { scelta = vals[r]; break; }
    }
    if (!scelta) return assente;
    var stato = String(scelta[iStato] || '').toLowerCase();
    return {
      esiste: true,
      stato: stato,
      approvato: stato === 'approvato',
      bozza: stato !== 'approvato',
      titolo: String(scelta[H.indexOf('titolo')] || ''),
      settimana: ciclo,
      id: String(scelta[H.indexOf('id')] || '')
    };
  } catch (e) {
    Logger.log('[_ed_statoCorrente_] err: ' + e.message);
    assente.bozza = false;
    return assente;
  }
}

/**
 * Allert all'admin quando l'editoriale della settimana NON è approvato e sta per
 * partire un invio. L'editoriale non approvato NON viene incluso (gli invii usano
 * solo l'editoriale approvato): l'allert serve a dare il tempo di approvarlo.
 * Deduplicato per settimana+canale (una sola notifica per ciclo d'invio).
 * Non blocca mai l'invio.
 * @param {string} canale es. 'newsletter' | 'digest'
 * @return {Object} {inviato, motivo?}
 */
function _ed_alertNonApprovato_(canale) {
  try {
    canale = String(canale || 'invio');
    var st = _ed_statoCorrente_();
    if (st.approvato) return { inviato: false, motivo: 'approvato' };

    // Dedup: una notifica per settimana+canale (evita allert ripetuti a ogni retry/trigger)
    var props = PropertiesService.getScriptProperties();
    var chiave = 'OC_ED_ALERT_' + (st.settimana || _ed_isoWeek_()) + '_' + canale;
    if (props.getProperty(chiave)) return { inviato: false, motivo: 'gia_avvisato' };

    var titolo = st.esiste ? (st.titolo || '(senza titolo)') : '(nessun editoriale per questa settimana)';
    var msgTxt = 'Editoriale della settimana NON approvato.\n'
      + 'Canale in partenza: ' + canale + '.\n'
      + 'Titolo bozza: ' + titolo + '\n'
      + 'In questo invio l\'editoriale NON sarà incluso finché non lo approvi dal pannello '
      + '(Impostazioni → Digest → Approfondimento → Approva).';

    try { if (typeof sendTelegram === 'function') sendTelegram('*⚠ Editoriale non approvato*\n\n' + msgTxt.replace(/\n/g, '\n')); } catch (_) {}
    try {
      var adminEmails = (typeof OC_ADMIN_EMAILS !== 'undefined') ? OC_ADMIN_EMAILS : [];
      adminEmails.forEach(function (email) {
        MailApp.sendEmail({
          to: email,
          subject: '[Sinopia] ⚠ Editoriale NON approvato — invio ' + canale + ' in partenza',
          htmlBody: '<div style="font-family:sans-serif;max-width:600px;color:#333">'
            + '<h2 style="color:#B8351A">Editoriale non approvato</h2>'
            + '<p>Sta per partire un invio <b>' + _h_(canale) + '</b> ma l\'editoriale della settimana non è approvato.</p>'
            + '<p><b>Titolo bozza:</b> ' + _h_(titolo) + '</p>'
            + '<p>Finché resta bozza, l\'editoriale <b>non viene incluso</b> negli invii. '
            + 'Per includerlo, approvalo dal pannello admin (Impostazioni → Digest → Approfondimento → Approva) prima dell\'invio.</p>'
            + '<p style="color:#888;font-size:12px">Sinopia — Osservatorio Culturale</p></div>',
          name: 'Sinopia — Osservatorio Culturale'
        });
      });
    } catch (_) {}

    try { props.setProperty(chiave, new Date().toISOString()); } catch (_) {}
    return { inviato: true };
  } catch (e) {
    Logger.log('[_ed_alertNonApprovato_] err: ' + e.message);
    return { inviato: false, motivo: e.message };
  }
}

// ============================================================================
// TRIGGER SETUP
// ============================================================================

function _ed_setupTrigger_() {
  // Rimuovi trigger esistenti per evitare duplicati
  ScriptApp.getProjectTriggers().forEach(function(t) {
    if (t.getHandlerFunction() === 'editorialeGenera') ScriptApp.deleteTrigger(t);
  });
  // Domenica 18:00 (prima del digest del lunedì)
  ScriptApp.newTrigger('editorialeGenera')
    .timeBased()
    .onWeekDay(ScriptApp.WeekDay.SUNDAY)
    .atHour(18)
    .create();
  Logger.log('[Editoriale] Trigger settimanale installato: domenica 18:00');
  return { ok: true, giorno: 'domenica', ora: 18 };
}

// ============================================================================
// ENTRY POINT PUBBLICI (menu Esegui GAS)
// ============================================================================

/** Genera bozza editoriale per la settimana corrente */
function editorialeGenera() {
  if (typeof _initLegacyConsts_ === 'function') _initLegacyConsts_();
  Logger.log('=== EDITORIALE SETTIMANALE — GENERAZIONE ===');

  // 1. Costruisci brief
  var brief = _ed_costruisciBrief_();
  Logger.log('[Editoriale] Brief: ' + JSON.stringify({
    entita: brief.cosasiMuove.length,
    norme: brief.norme.length,
    studi: brief.studi.length,
    dinamico: brief.dinamico.length,
    newsAutorevoli: brief.newsAutorevoli.length
  }));

  // 2. Genera con Claude
  var gen = _ed_generaConClaude_(brief);
  if (!gen.ok) {
    Logger.log('[Editoriale] Generazione FALLITA: ' + gen.error);
    return gen;
  }
  Logger.log('[Editoriale] Generato: "' + gen.titolo + '" (' + gen.testo.split(/\s+/).length + ' parole)');

  // 3. Salva bozza
  var saved = _ed_salvaBozza_(gen.titolo, gen.testo, brief);
  Logger.log('[Editoriale] Bozza salvata: ' + saved.id);

  // 4. Notifica admin
  _ed_notificaAdmin_(gen.titolo, gen.testo.split(/\s+/).length);

  return saved;
}

/** Approva la bozza più recente */
function editorialeApprova(token) {
  var tk = token || null;
  if (typeof _isCurrentUserAdmin_ === 'function' && !_isCurrentUserAdmin_(tk)) {
    return { ok: false, error: 'forbidden' };
  }
  return _ed_approva_(tk);
}

/** Dry-run: costruisce il brief e lo logga (senza chiamare Claude) */
function editorialeTest() {
  if (typeof _initLegacyConsts_ === 'function') _initLegacyConsts_();
  Logger.log('=== EDITORIALE TEST (dry-run) ===');
  var brief = _ed_costruisciBrief_();
  Logger.log('Brief completo:\n' + JSON.stringify(brief, null, 2));
  return { ok: true, brief: brief };
}

/** Installa trigger settimanale */
function editorialeSetupTrigger() {
  return _ed_setupTrigger_();
}

// ============================================================================
// STORICO EDITORIALI — lista e ripristino
// ============================================================================

/**
 * Ritorna la lista degli ultimi N editoriali (dal più recente).
 * Usato dal pannello admin per recuperare editoriali precedenti.
 * @param {Object} opts {limit?, token?}
 * @return {Object} {ok, lista:[{id, settimana, titolo, stato, firma, dataGenerazione}]}
 */
function getEditorialiLista(opts) {
  opts = opts || {};
  var tk = opts.token || null;
  if (typeof _isCurrentUserAdmin_ === 'function' && !_isCurrentUserAdmin_(tk)) return { ok: false, error: 'forbidden' };
  try {
    var sh = _ed_ss_().getSheetByName(OC_EDITORIALI_SHEET);
    if (!sh || sh.getLastRow() < 2) return { ok: true, lista: [] };
    var vals = sh.getDataRange().getValues();
    var H = vals[0];
    var iId = H.indexOf('id'), iTit = H.indexOf('titolo'), iSett = H.indexOf('settimana');
    var iStato = H.indexOf('stato'), iFirma = H.indexOf('firma'), iData = H.indexOf('data_generazione');
    var limit = Math.min(Number(opts.limit) || 20, 50);
    var lista = [];
    for (var r = vals.length - 1; r >= 1 && lista.length < limit; r--) {
      lista.push({
        id: String(vals[r][iId] || ''),
        settimana: String(vals[r][iSett] || ''),
        titolo: String(vals[r][iTit] || '').substring(0, 80),
        stato: String(vals[r][iStato] || ''),
        firma: iFirma >= 0 ? String(vals[r][iFirma] || '') : '',
        dataGenerazione: iData >= 0 && vals[r][iData] ? String(typeof vals[r][iData].toISOString === 'function' ? vals[r][iData].toISOString() : vals[r][iData]).substring(0, 16) : '',
        riga: r + 1
      });
    }
    return { ok: true, lista: lista };
  } catch (e) { return { ok: false, error: e.message }; }
}

/**
 * Ripristina un editoriale precedente come "bozza" corrente.
 * Copia il contenuto in una nuova riga come bozza (non modifica lo storico).
 * @param {string} editorialeId ID dell'editoriale da ripristinare (es. "ED1655124800")
 * @param {string} token sessione admin
 * @return {Object} {ok, id?, titolo?, error?}
 */
function ripristinaEditoriale(editorialeId, token) {
  var tk = token || null;
  if (typeof _isCurrentUserAdmin_ === 'function' && !_isCurrentUserAdmin_(tk)) return { ok: false, error: 'forbidden' };
  if (!editorialeId) return { ok: false, error: 'ID mancante' };
  try {
    var sh = _ed_ensureSheet_();
    if (sh.getLastRow() < 2) return { ok: false, error: 'Foglio editoriali vuoto' };
    var vals = sh.getDataRange().getValues();
    var H = vals[0];
    var iId = H.indexOf('id');
    var source = null;
    for (var r = 1; r < vals.length; r++) {
      if (String(vals[r][iId]) === editorialeId) { source = vals[r]; break; }
    }
    if (!source) return { ok: false, error: 'Editoriale ' + editorialeId + ' non trovato' };

    var iTit = H.indexOf('titolo'), iTesto = H.indexOf('testo'), iFirma = H.indexOf('firma');
    var iFoto = H.indexOf('foto_url'), iPilastri = H.indexOf('pilastri_json');

    // Crea nuova riga come bozza con i contenuti ripristinati
    var newId = 'ED' + Date.now();
    sh.appendRow([
      newId,
      (typeof _ed_isoWeek_ === 'function') ? _ed_isoWeek_() : '',
      new Date().toISOString(),
      String(source[iTit] || ''),
      String(source[iTesto] || ''),
      String(source[iPilastri] || '{}'),
      'bozza',
      '',
      '',
      'Ripristinato da ' + editorialeId,
      iFirma >= 0 ? String(source[iFirma] || '') : '',
      iFoto >= 0 ? String(source[iFoto] || '') : ''
    ]);

    return { ok: true, id: newId, originale: editorialeId, titolo: String(source[iTit] || '') };
  } catch (e) { return { ok: false, error: e.message }; }
}
