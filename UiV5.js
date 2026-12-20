/**
 * UiV5.js — v5 Fase 2 (19/10/2026): gestione del flag OC_UI_V5_USERS.
 * Da lanciare dall'editor Apps Script (Esegui ▸ funzione):
 *   v5_abilita()     → aggiunge l'utente corrente (owner) al flag
 *   v5_disabilita()  → rimuove l'utente corrente dal flag
 *   v5_stato()       → logga chi è nel flag
 * Per altri utenti: v5_abilitaEmail('nome@dominio') dalla console o da un wrapper.
 */
function _v5_lista_() {
  return String(PropertiesService.getScriptProperties().getProperty('OC_UI_V5_USERS') || '')
    .toLowerCase().split(',').map(function(x){ return x.trim(); }).filter(function(x){ return !!x; });
}
function _v5_salva_(lista) {
  PropertiesService.getScriptProperties().setProperty('OC_UI_V5_USERS', lista.join(','));
  Logger.log('OC_UI_V5_USERS = ' + (lista.join(',') || '(vuoto)'));
  return lista;
}
function v5_abilitaEmail(email) {
  var l = _v5_lista_(); var e = String(email || '').trim().toLowerCase();
  if (e && l.indexOf(e) < 0) l.push(e);
  return _v5_salva_(l);
}
function v5_disabilitaEmail(email) {
  var e = String(email || '').trim().toLowerCase();
  return _v5_salva_(_v5_lista_().filter(function(x){ return x !== e; }));
}
function v5_abilita()    { return v5_abilitaEmail(Session.getEffectiveUser().getEmail()); }
function v5_disabilita() { return v5_disabilitaEmail(Session.getEffectiveUser().getEmail()); }
function v5_stato()      { var l = _v5_lista_(); Logger.log('Utenti v5: ' + (l.join(', ') || '(nessuno)')); return l; }
