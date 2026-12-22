# Storico, non usare

Procedure di deploy e checklist spostate da `CLAUDE.md`. La sola procedura valida è «ARCHIVIO UNICO» in `CLAUDE.md`.

## Regole di deploy

### Deploy via GAS web editor (procedura sicura collaudata v4.6.0)

1. Apri progetto Apps Script → **Distribuisci → Gestisci distribuzioni**
2. Sulla distribuzione attiva → click **icona MATITA ✏️** (Modifica)
3. Versione → seleziona **"Nuova versione"** (NON una versione esistente)
4. Descrizione: `vX.Y.Z — sintesi modifiche`
5. NON toccare "Eseguito come" e "Chi può accedere"
6. Click **Distribuisci**
7. Verifica che l'URL resti **identico** (stesso `AKfycbz...`)
8. Test in **finestra incognito** del browser

⚠️ **MAI cliccare "+ Nuova distribuzione"**: cambia URL e perdiamo gli utenti.
⚠️ **MAI cliccare cestino** sulla distribuzione attiva.

### Deploy via clasp (locale → GAS)

> Dal 20/12/2026 il deploy si fa **solo** con `tools\oc-deploy.ps1` e solo su richiesta di Silvano (vedi «ARCHIVIO UNICO»). Il blocco sotto è la procedura storica, da non usare a mano.


```bash
cd "C:\Users\sstra\Desktop\01_DUEMILAMUSEI_PROGETTI\Osservatorio Culturale - codice"
clasp push                # carica modifiche locali su GAS
clasp open                # apre l'editor GAS web per fare deploy
```

Dopo `clasp push` la distribuzione attiva NON cambia automaticamente: per portare in produzione serve sempre il deploy manuale via web editor (procedura sopra).

---

## Checklist prima di ogni `clasp push`

- [ ] Verifica che il file di lock di Word (`~$_*.docx`) non sia nella cartella
- [ ] Confronta `clasp pull` con la versione locale per non sovrascrivere modifiche fatte dal web editor nel frattempo
- [ ] Esegui `clasp status` per vedere quali file verranno pushati
- [ ] Se push grande, fai backup locale: `xcopy . ../oc-codebase-backup-$(date) /E /I`
