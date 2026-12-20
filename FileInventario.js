// ============================================================================
// FileInventario.js — v4.28.70 (13/10/2026)
// ----------------------------------------------------------------------------
// Inventario IN SOLA LETTURA del file Google Sheets dell'app, per la pulizia
// richiesta da Silvano (fogli disordinati e non più attivi). Per ogni foglio:
// righe, colonne, celle, intestazione, moduli del codice che lo usano e una
// CLASSE proposta. Nessuna modifica: la pulizia vera (archiviazione con
// asterisco, poi eventuale eliminazione) si fa dopo, su decisione.
//
// OC_FOGLI_CODICE è generato dall'analisi statica del codice (getSheetByName /
// insertSheet / costanti SH): nome foglio → moduli che lo leggono o scrivono.
// ============================================================================

var OC_FOGLI_CODICE = {
  "* ": "RegistroFonti",
  "AI_Tuning": "Sprint0_Module",
  "AgentDeliveryLog": "AgentDigest",
  "AgentExplorationState": "SistemaAgentiEsploratori",
  "AgentRegionaleLog": "AgentRegionale",
  "AgentScanResults": "AgentAdmin,AgentRouting,AgentScanner,AgentSetup",
  "BackupInfo_v5": "Bandi_v5",
  "Bandi": "BandiCRUD,Codice",
  "BandiCandidatiL2": "Crossref_v1",
  "Bandi_v5": "AdminTools,AgentRegionale,AgentSupervisore,AgentePertinenza",
  "CRM_Leads": "CRM_v1,OutreachEngine,Privacy_v1",
  "CalendarioLS3": "CalendarioLS3",
  "ConsensiLog": "Privacy_v1",
  "ContactsMatrix": "AgentRouting,AgentSetup,Auth,DiagnosticaMigrazione",
  "DigestInviati": "DigestDedup",
  "DigestLog": "Codice,DigestService,Digest_routing,MailingManager",
  "DigestQueue": "Matrix_digest",
  "DigestSentLog": "Digest_routing",
  "Editoria": "AgentePertinenza,ApiConnettori",
  "Editoriali": "Editoriale_v1",
  "Entita": "KnowledgeLayer_v1,OpinionLeader_v1,TrendLayer_v1",
  "EsempiPertinenza": "AgentePertinenza",
  "Fonti": "AgenteQualita,Codice,DiagnosticaMigrazione,FontiFeed",
  "FontiAgenti": "AgentAdmin,AgentScanner,AgentSetup",
  "FontiBandi": "BandiCRUD,DiagnosticaMigrazione,FontiMigration_v1,Setup_v418",
  "FontiBandiLog_v5": "Bandi_v5",
  "FontiBandi_v5": "AdminTools,AgentScanner,BandiCRUD,BandiConsolida",
  "FontiCandidate": "ScoutFonti",
  "FontiFeed": "AgenteQualita,Codice,Discovery_v1,FontiFeed",
  "FontiNews": "SeedFontiSpecializzateV2",
  "FontiPodcast": "Codice,FontiFeed,FontiMigration_v1,FontiSezioni",
  "ForgetAudit": "Privacy_v1",
  "GalAnagrafica": "GalMonitor",
  "ImportFonti": "ImportFonti",
  "Items": "AgentSocial,AgentSupervisore,AgentePertinenza,Backend_v415",
  "LS3_Outreach": "CalendarioLS3",
  "MailingList": "Auth,Codice,DigestService,Digest_routing",
  "MuseiDB_v1": "CalendarioLS3,ROC_v1",
  "Norme": "AdminTools,Backend_v415,DigestSezioni,NormeCultura",
  "OC_Utenti": "Setup_v418",
  "Occorrenze": "KnowledgeLayer_v1,OpinionLeader_v1,TrendLayer_v1",
  "OpinionLeader": "OpinionLeader_v1",
  "OutreachSequence": "OutreachEngine",
  "PertinenzaSocial": "AgentePertinenza",
  "Podcast": "AdminTools,DigestLegacy,DigestService,Matrix_tagger",
  "Podcast_Episodes": "Sheet_Cleanup",
  "ProfiliPro": "Auth,DiagnosticaMigrazione,ProfiloPro_v1",
  "ProfiloAgenti": "AgentAdmin,AgentDigest,AgentSetup,Sessioni_v1",
  "ProfiloPro": "OutreachEngine",
  "Pubblicazioni": "AdminTools,Backend_v415,Bandi_v5,LibriManager",
  "QualityCheckLog_v5": "Bandi_v5",
  "RADAR BANDI": "BandiUnify,GalMonitor,Privacy_v1,ROC_v1",
  "ROC_BatchLog": "ROC_v1",
  "ROC_ExcludePermanent": "ROC_v1",
  "ROC_Outreach": "ROC_v1",
  "ROC_TriageLog": "ROC_v1",
  "RegistroFonti": "ImportFonti,NewsScanner,RegistroFonti,ScoutFonti",
  "ResponsesMatrix": "AgentRouting,DiagnosticaMigrazione,Identity_v1,Matrix_MiC_v1",
  "ResponsesMatrixMiC": "Matrix_MiC_v1,Matrix_v1",
  "RevisioneContenuti": "AgentePertinenza",
  "RichiestePrenotazione": "Digest_routing,OutreachEngine,Prenotazioni_v1,Sessioni_v1",
  "ScanLog": "Sprint0_Module",
  "Segnalazioni": "Segnalazioni_v1",
  "Sessioni_v1": "AgentDigest,AgentSupervisore,DiagnosticaMigrazione,Digest_routing",
  "SocialFonti": "FontiMigration_v1,RegistroFonti,Scannerbandi,Setup_v418",
  "SocialQueue": "AgentSocial",
  "SocialWallPost": "SocialWall_v1",
  "SondaggiMirati": "Sessioni_v1,Sondaggi_v1",
  "SupervisoreLog": "AgentSupervisore",
  "Trend": "OpinionLeader_v1,TrendLayer_v1",
  "TrendProposte": "TrendNews_v1",
  "UnsubscribeLog": "Unsubscribe_v1",
  "Utenti": "Auth,DiagnosticaMigrazione,Identity_v1,MailingManager",
  "UtmLog": "Privacy_v1",
  "_OLD_Fonti": "FontiFeed",
  "_RADAR_BANDI_LEGACY_": "BandiUnify"
};

// Referenziati dal codice ma SOSTITUITI da strutture nuove (restano solo come
// ripiego o in moduli dismessi): candidati alla verifica prima della pulizia.
var OC_FOGLI_LEGACY = {
  'RADAR BANDI': 'sostituito da Bandi_v5',
  'Bandi': 'sostituito da Bandi_v5',
  '_RADAR_BANDI_LEGACY_': 'copia legacy del RADAR',
  'FontiBandi': 'sostituito da FontiBandi_v5',
  'Fonti': 'sostituito da RegistroFonti',
  'FontiFeed': 'sostituito da RegistroFonti',
  'FontiNews': 'sostituito da RegistroFonti',
  'FontiPodcast': 'sostituito da RegistroFonti',
  '_OLD_Fonti': 'copia legacy',
  'Podcast_Episodes': 'sostituito da Podcast',
  'OC_Utenti': 'sostituito da Utenti',
  'ProfiloPro': 'sostituito da ProfiliPro'
};

/** Inventario del file principale (sola lettura). */
function fileInventario(token) {
  if (!_ocSoloInterno_(token)) return _ocVietato_('fileInventario');
  var ss = getMainSS();
  var fogli = ss.getSheets();
  var out = [], celleTot = 0, perClasse = {};
  fogli.forEach(function (sh) {
    var nome = sh.getName();
    var r = sh.getLastRow(), c = sh.getLastColumn();
    var celle = sh.getMaxRows() * sh.getMaxColumns();
    celleTot += celle;
    var head = [];
    try { if (r >= 1 && c >= 1) head = sh.getRange(1, 1, 1, Math.min(c, 10)).getValues()[0].map(function (x) { return String(x || '').substring(0, 24); }); } catch (e) {}
    var usato = OC_FOGLI_CODICE[nome] || '';
    var classe;
    if (/^[*]|LEGACY|_OLD_|^Backup|backup|copia|Copy of|Copia di/i.test(nome)) classe = 'ARCHIVIATO_O_COPIA';
    else if (OC_FOGLI_LEGACY[nome]) classe = 'LEGACY_DA_VERIFICARE';
    else if (usato && r > 1) classe = 'ATTIVO';
    else if (usato) classe = 'ATTIVO_VUOTO';
    else classe = 'NON_USATO_DAL_CODICE';
    perClasse[classe] = (perClasse[classe] || 0) + 1;
    out.push({ foglio: nome, classe: classe, righeDati: Math.max(0, r - 1), colonne: c,
               celleAllocate: celle, nascosto: sh.isSheetHidden(), usatoDa: usato,
               nota: OC_FOGLI_LEGACY[nome] || '', intestazione: head.filter(String).join(' | ') });
  });
  var ordine = { NON_USATO_DAL_CODICE: 0, ARCHIVIATO_O_COPIA: 1, LEGACY_DA_VERIFICARE: 2, ATTIVO_VUOTO: 3, ATTIVO: 4 };
  out.sort(function (a, b) { return (ordine[a.classe] - ordine[b.classe]) || (b.celleAllocate - a.celleAllocate); });
  var mancanti = Object.keys(OC_FOGLI_CODICE).filter(function (n) { return !ss.getSheetByName(n); });
  return { ok: true, file: ss.getName(), fogliTotali: fogli.length, perClasse: perClasse,
           celleAllocateTotali: celleTot, limiteGoogle: 10000000,
           percentualeLimite: Math.round(celleTot / 100000) + '%',
           fogliCodiceAssentiNelFile: mancanti, fogli: out };
}
