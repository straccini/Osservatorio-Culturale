// ============================================================================
// ScoutImportOnce.js — Funzione una-tantum per importare le candidate
// trovate dallo scout fonti del 2 novembre 2026.
//
// USO: aprire l'editor GAS → eseguire scImportScout20261102()
// Dopo l'esecuzione verificare il foglio FontiCandidate, poi CANCELLARE
// questo file dal progetto (non serve piu').
// ============================================================================

function scImportScout20261102() {
  var candidate = [
    { nome: 'Fondazione CRT', dominio: 'fondazionecrt.it', url: 'https://www.fondazionecrt.it/', feed: 'https://www.fondazionecrt.it/feed/', metodo: 'RSS', categoria: 'Bandi-Fondazioni' },
    { nome: 'Fondazione CRC Cuneo', dominio: 'fondazionecrc.it', url: 'https://fondazionecrc.it/', feed: 'https://fondazionecrc.it/feed/', metodo: 'RSS', categoria: 'Bandi-Fondazioni' },
    { nome: 'Fondazione Puglia', dominio: 'fondazionepuglia.it', url: 'https://www.fondazionepuglia.it/', feed: 'https://www.fondazionepuglia.it/feed/', metodo: 'RSS', categoria: 'Bandi-Fondazioni' },
    { nome: 'Fondazione Caritro', dominio: 'fondazionecaritro.it', url: 'https://www.fondazionecaritro.it/', feed: 'https://www.fondazionecaritro.it/feed/', metodo: 'RSS', categoria: 'Bandi-Fondazioni' },
    { nome: 'Fondazione Tercas', dominio: 'fondazionetercas.it', url: 'https://www.fondazionetercas.it/', feed: 'https://www.fondazionetercas.it/feed/', metodo: 'RSS', categoria: 'Bandi-Fondazioni' },
    { nome: 'Fondazione Pescarabruzzo', dominio: 'fondazionepescarabruzzo.it', url: 'https://fondazionepescarabruzzo.it/', feed: 'https://fondazionepescarabruzzo.it/feed/', metodo: 'RSS', categoria: 'Bandi-Fondazioni' },
    { nome: 'Regione Lazio Bandi Cultura', dominio: 'progetti.regione.lazio.it', url: 'https://progetti.regione.lazio.it/bandi-cultura/', feed: 'https://progetti.regione.lazio.it/bandi-cultura/feed/', metodo: 'RSS', categoria: 'Bandi-Regioni' },
    { nome: 'LazioEuropa', dominio: 'lazioeuropa.it', url: 'https://www.lazioeuropa.it/', feed: 'https://www.lazioeuropa.it/feed/', metodo: 'RSS', categoria: 'Bandi-EU' },
    { nome: 'EACEA News', dominio: 'eacea.ec.europa.eu', url: 'https://www.eacea.ec.europa.eu/', feed: 'https://www.eacea.ec.europa.eu/node/49/rss_en', metodo: 'RSS', categoria: 'Bandi-EU' },
    { nome: 'EC Culture and Creativity', dominio: 'culture.ec.europa.eu', url: 'https://culture.ec.europa.eu/', feed: 'https://culture.ec.europa.eu/rss.xml', metodo: 'RSS', categoria: 'Bandi-EU' },
    { nome: 'BandIntelligence', dominio: 'bandintelligence.it', url: 'https://bandintelligence.it/', feed: 'https://bandintelligence.it/feed.xml', metodo: 'RSS', categoria: 'Bandi-Aggregatori' },
    { nome: 'Archeomatica', dominio: 'archeomatica.it', url: 'https://www.archeomatica.it/', feed: 'http://feeds.feedburner.com/Archeomatica', metodo: 'RSS', categoria: 'Testate-Tecnologia' },
    { nome: 'Osservatorio BbCc', dominio: 'osservatorio.bbcc.it', url: 'https://osservatorio.bbcc.it/', feed: 'https://osservatorio.bbcc.it/feed', metodo: 'RSS', categoria: 'Testate-Patrimonio' },
    { nome: 'Frammenti Rivista', dominio: 'frammentirivista.it', url: 'https://www.frammentirivista.it/', feed: 'https://www.frammentirivista.it/feed', metodo: 'RSS', categoria: 'Testate-Cultura' },
    { nome: 'thedotcultura', dominio: 'thedotcultura.it', url: 'https://www.thedotcultura.it/', feed: 'https://www.thedotcultura.it/feed', metodo: 'RSS', categoria: 'Testate-Cultura' },
    { nome: 'Doppiozero', dominio: 'doppiozero.com', url: 'https://www.doppiozero.com/', feed: 'https://www.doppiozero.com/feed', metodo: 'RSS', categoria: 'Testate-Cultura' },
    { nome: 'Digicult', dominio: 'digicult.it', url: 'https://digicult.it/', feed: 'https://digicult.it/feed/', metodo: 'RSS', categoria: 'Testate-ArteDigitale' },
    { nome: 'Dicolab', dominio: 'dicolab.it', url: 'https://dicolab.it/', feed: 'https://dicolab.it/feed', metodo: 'RSS', categoria: 'Testate-Digitale' },
    { nome: 'Fond. Scuola Patrimonio', dominio: 'fondazionescuolapatrimonio.it', url: 'https://www.fondazionescuolapatrimonio.it/', feed: 'https://www.fondazionescuolapatrimonio.it/feed', metodo: 'RSS', categoria: 'Istituzioni-Formazione' },
    { nome: 'MuseumNext', dominio: 'museumnext.com', url: 'https://www.museumnext.com/', feed: 'https://www.museumnext.com/feed/', metodo: 'RSS', categoria: 'Testate-InnovazioneMuseale' },
    { nome: 'The Art Newspaper', dominio: 'theartnewspaper.com', url: 'https://www.theartnewspaper.com/', feed: 'https://www.theartnewspaper.com/rss.xml', metodo: 'RSS', categoria: 'Testate-Arte' },
    { nome: 'ICOM International', dominio: 'icom.museum', url: 'https://icom.museum/en/', feed: 'https://icom.museum/en/feed/', metodo: 'RSS', categoria: 'Istituzioni-Musei' },
    { nome: 'European Museum Academy', dominio: 'europeanmuseumacademy.eu', url: 'https://europeanmuseumacademy.eu/', feed: 'https://europeanmuseumacademy.eu/feed/', metodo: 'RSS', categoria: 'Istituzioni-Musei' },
    { nome: 'ICOM France', dominio: 'icom-musees.fr', url: 'https://www.icom-musees.fr/', feed: 'https://www.icom-musees.fr/rss.xml', metodo: 'RSS', categoria: 'Istituzioni-Musei' },
    { nome: 'ICOM UK', dominio: 'uk.icom.museum', url: 'https://uk.icom.museum/', feed: 'https://uk.icom.museum/feed/', metodo: 'RSS', categoria: 'Istituzioni-Musei' },
    { nome: 'ICOM Deutschland', dominio: 'icom-deutschland.de', url: 'https://icom-deutschland.de/', feed: 'https://icom-deutschland.de/feed/', metodo: 'RSS', categoria: 'Istituzioni-Musei' },
    { nome: 'Europa Nostra', dominio: 'europanostra.org', url: 'https://www.europanostra.org/', feed: 'https://www.europanostra.org/feed/', metodo: 'RSS', categoria: 'Istituzioni-Heritage' },
    { nome: 'Compendium Cultural Policies', dominio: 'culturalpolicies.net', url: 'https://www.culturalpolicies.net/', feed: 'https://www.culturalpolicies.net/feed/', metodo: 'RSS', categoria: 'Istituzioni-Policy' },
    { nome: 'Europeana Blog', dominio: 'europeana.eu', url: 'https://blog.europeana.eu/', feed: 'https://blog.europeana.eu/feed', metodo: 'RSS', categoria: 'Istituzioni-Digitale' },
    { nome: 'UniPD Beni Culturali', dominio: 'beniculturali.unipd.it', url: 'https://www.beniculturali.unipd.it/', feed: 'https://www.beniculturali.unipd.it/www/categoria/dbc-news/feed/', metodo: 'RSS', categoria: 'Universita-Ricerca' },
    { nome: 'Heritage MDPI', dominio: 'mdpi.com', url: 'https://www.mdpi.com/journal/heritage', feed: 'https://www.mdpi.com/rss/journal/heritage', metodo: 'RSS', categoria: 'Riviste-Accademiche' },
    { nome: 'UCL Culture Blog', dominio: 'blogs.ucl.ac.uk', url: 'https://blogs.ucl.ac.uk/museums/', feed: 'https://blogs.ucl.ac.uk/museums/feed/', metodo: 'RSS', categoria: 'Universita-Ricerca' },
    { nome: 'Leicester Museum Studies', dominio: 'staffblogs.le.ac.uk', url: 'https://staffblogs.le.ac.uk/museumstudies/', feed: 'https://staffblogs.le.ac.uk/museumstudies/feed/', metodo: 'RSS', categoria: 'Universita-Ricerca' }
  ];

  var sh = _scSheet_(true);
  var data = sh.getDataRange().getValues();
  var dominiEsistenti = {};
  for (var r = 1; r < data.length; r++) {
    var d = String(data[r][2] || '').toLowerCase().trim();
    if (d) dominiEsistenti[d] = true;
  }

  var inserite = 0;
  var duplicate = 0;
  var oggi = new Date().toISOString().slice(0, 10);

  for (var i = 0; i < candidate.length; i++) {
    var c = candidate[i];
    if (dominiEsistenti[c.dominio.toLowerCase()]) {
      duplicate++;
      Logger.log('SKIP (gia presente): ' + c.dominio);
      continue;
    }

    var riga = new Array(SC_HEADERS.length);
    for (var j = 0; j < SC_HEADERS.length; j++) riga[j] = '';

    function set(col, val) { var idx = SC_HEADERS.indexOf(col); if (idx >= 0) riga[idx] = val; }
    set('ID', 'SC' + Date.now() + '_' + Math.random().toString(36).substr(2, 4));
    set('Nome', c.nome);
    set('Dominio', c.dominio);
    set('URLPagina', c.url);
    set('FeedRilevato', c.feed);
    set('Metodo', c.metodo);
    set('CategoriaProposta', c.categoria);
    set('TrovataDa', 'skill');
    set('Provenienza', 'scout-settimanale-2026-11-02');
    set('Occorrenze', 1);
    set('DataTrovata', oggi);
    set('Stato', 'in_valutazione');
    set('Note', '');

    sh.getRange(sh.getLastRow() + 1, 1, 1, riga.length).setValues([riga]);
    dominiEsistenti[c.dominio.toLowerCase()] = true;
    inserite++;
  }

  var msg = 'Scout 2026-11-02: ' + inserite + ' candidate inserite, ' + duplicate + ' duplicate saltate.';
  Logger.log(msg);
  try { SpreadsheetApp.getActiveSpreadsheet().toast(msg, 'Import Scout', 10); } catch(_) {}
  return { ok: true, inserite: inserite, duplicate: duplicate, totale: candidate.length, msg: msg };
}
