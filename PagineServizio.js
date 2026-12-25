// ============================================================================
//  PagineServizio.js — guscio comune delle pagine servite da doGet fuori dal menu
//  (esito Trend, disiscrizione, conferma e approvazione newsletter, preferenze
//  privacy, errori). Stessa identità di OCS news: carta, inchiostro, filetti.
//  Solo veste: logica e link restano nei moduli che compongono il contenuto.
//  Classi a disposizione: ocs-btn (e .alt), box, ok, err, warn, meta, small, opt.
// ============================================================================

/** Documento HTML completo attorno al contenuto (già in HTML, già con gli escape). */
function _ocGuscio_(corpo) {
  var serif = "Newsreader,Georgia,'Times New Roman',serif", sans = 'Inter,Arial,Helvetica,sans-serif';
  return '<!DOCTYPE html><html lang="it"><head><meta charset="utf-8">'
    + '<meta name="viewport" content="width=device-width,initial-scale=1">'
    + '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;800&family=Newsreader:ital,opsz,wght@0,6..72,400;0,6..72,500;1,6..72,400&display=swap">'
    + '<style>'
    + '*{box-sizing:border-box}body{margin:0;padding:32px 16px;background:#FAF7F0;color:#141210;font:15px/1.6 ' + sans + '}'
    + '.ocs{max-width:600px;margin:0 auto}'
    + '.ocs-testa{display:flex;justify-content:space-between;align-items:flex-end;gap:12px;flex-wrap:wrap;padding-bottom:10px;border-bottom:1px solid #141210}'
    + '.ocs-marchio{font:800 40px/.9 ' + sans + ';letter-spacing:-.04em}.ocs-marchio em{font-style:normal;color:#B8351A}'
    + '.ocs-nome{font:12px/1.4 ' + sans + ';color:#3A3A3C;text-align:right}'
    + '.ocs-corpo{border-top:6px solid #B8351A;margin-top:18px;padding-top:22px;overflow-wrap:anywhere}'
    + 'h1,h2{font-family:' + serif + ';font-weight:500;line-height:1.15;margin:0 0 14px}h1{font-size:32px}h2{font-size:24px}'
    + 'p{margin:0 0 14px}a{color:#B8351A;text-underline-offset:3px}'
    + '.ocs-btn{display:inline-block;margin:8px 8px 0 0;padding:12px 22px;border:1px solid #B8351A;border-radius:0;background:#B8351A;color:#FAF7F0;font:600 14px/1.3 ' + sans + ';text-decoration:none;cursor:pointer}'
    + '.ocs-btn:hover{background:#141210;border-color:#141210;color:#FAF7F0}'
    + '.ocs-btn.alt{background:none;color:#141210;border-color:#141210}.ocs-btn.alt:hover{background:#141210;color:#FAF7F0}'
    + '.ocs-btn[disabled]{opacity:.55;cursor:default}'
    + '.box,.ok,.err,.warn{margin:14px 0;padding:12px 0 12px 16px;border-left:3px solid #141210;font-size:14px}'
    + '.ok{border-color:#1F7A5E}.err{border-color:#B8351A;color:#8B1E1E}.warn{border-color:#8F5212}'
    + '.meta,.small{font-size:12.5px;color:#66666C;margin-top:18px}'
    + '.opt{display:flex;gap:12px;align-items:flex-start;padding:14px 0;border-top:1px solid #D2D2D7}'
    + '.opt input{width:20px;height:20px;margin-top:3px;flex:none;accent-color:#B8351A}'
    + 'code,pre{font-size:12.5px;white-space:pre-wrap}'
    + '.ocs-piede{margin-top:36px;padding-top:10px;border-top:1px solid #D2D2D7;font:italic 13px/1.5 ' + serif + ';color:#66666C}'
    + '@media(max-width:600px){body{padding:20px 16px}h1{font-size:27px}}'
    + '</style></head><body><div class="ocs">'
    + '<header class="ocs-testa"><div class="ocs-marchio">OCS<em>.</em></div><div class="ocs-nome">Osservatorio Culturale<br>Sinopia</div></header>'
    + '<main class="ocs-corpo">' + corpo + '</main>'
    + '<footer class="ocs-piede">Sinopia &middot; Osservatorio Culturale</footer>'
    + '</div></body></html>';
}

/** Come _ocGuscio_, già pronto per essere restituito da doGet. `corpo` può essere anche un documento completo. */
function _ocPagina_(corpo, titolo) {
  var html = /^\s*<!doctype/i.test(corpo) ? corpo : _ocGuscio_(corpo);
  return HtmlService.createHtmlOutput(html)
    .setTitle(titolo || 'Osservatorio Culturale Sinopia')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}
