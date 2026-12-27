# Maddiri

In siciliano «mi devi dire».

Giochi e mappe sul siciliano: **Comu parri?**, il quiz che indovina il tuo paese da come parli, **Unni si?**, il gioco del giorno con Street View, **Quannu fu?**, le foto della Sicilia di una volta, e **Comu si dicìa 'na vota**, il gioco dei proverbi.

- **Comu parri?** (pagina `comuparri/`): 20 domande su parole e pronunce che cambiano da zona a zona. Alla fine la mappa della Sicilia si colora dove si parla come te. Chi vuole indica dove è cresciuto e le sue risposte entrano nelle mappe.
- **Unni si?** (pagina `unnisi/`): ogni giorno cinque posti a caso della Sicilia, dentro Google Street View. In ogni posto si hanno 60 secondi per guardarsi intorno (e camminare), poi si mette un segno sulla mappa: più è vicino, più punti (fino a 1000 a posto). Classifiche del giorno, del mese e di sempre con un nome scelto dal giocatore, senza registrazione. Dopo la partita del giorno ci sono le partite libere, con posti sempre nuovi.
- **Quannu fu?**: cinque foto storiche al giorno; per ognuna si indovina l'anno. Anche qui, partite libere a volontà.
- **Comu si dicìa 'na vota** (pagina `muttu/`): cinque proverbi al giorno; il gioco mostra l'inizio e tra tre finali si sceglie quello giusto. I finali sbagliati sono finali di altri proverbi veri.
- **Le mappe**: una per domanda, comune per comune, costruita con le risposte dei giocatori, più la **mappa dei dialetti** (pagina `mappe/dialetti/`) con le aree delle parlate siciliane secondo gli studi.
- **A parola dû jornu** (`parola/`), **U sapivi?** (`sapivi/`, piccole storie sulla Sicilia, una al giorno nella pagina iniziale), **Maddiri in numeri** (`numeri/`) e **Cunta puru tu** (`cunta/`), dove i visitatori propongono parole e proverbi che compaiono sul sito solo dopo che li hai approvati.
- Alla fine di ogni gioco si può creare una **cartolina** del risultato, un'immagine da mandare su WhatsApp, disegnata nel browser.

Costo: 0 €. Il sito si tiene da solo dentro le quote gratuite di Google (circa 5.000 partite di Unni si? al mese, vedi sotto). Manutenzione: praticamente nessuna.

Nel codice il gioco con Street View si chiama ancora `paisi` (il suo primo nome): file, funzioni e tabelle del database. Per chi gioca conta solo il nome scritto in `contenuti/sito.toml`.

---

## Pubblicare il sito (una volta sola, circa 20 minuti)

Servono due account gratuiti: GitHub (dove stanno i file) e Cloudflare (che pubblica il sito e conserva le risposte).

### 1. Mettere i file su GitHub

Prima di tutto estrai `maddiri.zip` (su Windows: tasto destro → **Estrai tutto**; su Mac: doppio clic): ottieni la cartella `maddiri`. Non caricare i file direttamente dallo zip.

**Con GitHub Desktop (consigliato).** È un programma gratuito che carica tutto in una volta, senza limiti sul numero di file, e rende facili anche gli aggiornamenti.

1. Scarica GitHub Desktop da [desktop.github.com](https://desktop.github.com) e accedi con il tuo account GitHub.
2. **File → Add local repository**, scegli la cartella `maddiri`. Il programma dice che non è ancora un repository: clicca **create a repository**, poi **Create repository**.
3. In alto clicca **Publish repository**, lascia il nome `maddiri` e conferma. «Keep this code private» va bene sia attivo sia no.

Per aggiornare: copia i file nuovi dentro la cartella `maddiri` (sostituendo quelli vecchi), apri GitHub Desktop, scrivi due parole nel riquadro **Summary**, clicca **Commit to main** e poi **Push origin**.

**Dal browser.** GitHub accetta al massimo 100 file per volta e il progetto ne ha circa 180, quindi per il primo caricamento è molto più comodo GitHub Desktop. Dal browser vanno benissimo gli aggiornamenti, che hanno pochi file: dalla pagina principale del repository **Add file → Upload files**, trascina insieme le cartelle dell'aggiornamento (`public`, `lib`, `contenuti`…) e premi **Commit changes**. Trascina sempre **cartelle intere**: un file da solo finisce nella cartella che stai guardando, non in quella giusta.

Se compare «Yowza, that's a lot of files», ricarica la pagina prima di riprovare.

### 2. Pubblicare con Cloudflare Pages

1. Crea un account gratuito su [dash.cloudflare.com](https://dash.cloudflare.com).
2. Vai su **Workers & Pages**, poi **Create**, scheda **Pages**, poi **Connect to Git** (o «Import an existing Git repository»).
3. Collega il tuo account GitHub e scegli il repository `maddiri`.
4. Nelle impostazioni di build:
   - **Project name**: `maddiri` (diventerà l'indirizzo `maddiri.pages.dev`)
   - **Framework preset**: None
   - **Build command**: `python3 strumenti/genera_sito.py` (così Cloudflare rigenera le pagine a ogni modifica: vedi «Aggiornare il sito»)
   - **Build output directory**: `public`
5. Clicca **Save and Deploy**. Dopo un minuto il sito è online.

### 3. Collegare il database delle risposte

1. Sempre su Cloudflare, vai su **Storage & Databases** → **D1 SQL Database** → **Create** e chiamalo `maddiri`.
2. Apri il progetto Pages `maddiri` → **Settings** → **Bindings** → **Add** → **D1 database**.
3. **Variable name**: `DB` (proprio così, in maiuscolo). **D1 database**: `maddiri`. Salva.
4. Vai su **Deployments** e, sull'ultimo deploy, clicca **Retry deployment**: serve perché il collegamento abbia effetto.

Le tabelle del database si creano da sole alla prima risposta.

### 4. Controllare che funzioni

- Apri `https://maddiri.pages.dev/comuparri/`, fai il quiz e invia le risposte.
- Apri `https://maddiri.pages.dev/api/conteggi`: entro qualche minuto vedrai il tuo comune con `"n":1`.

Se Cloudflare ti ha dato un indirizzo diverso (per esempio `maddiri-abc.pages.dev`), scrivilo in `contenuti/sito.toml` alla voce `url` (vedi «Aggiornare il sito»): serve per le anteprime dei link su WhatsApp.

### 5. Attivare Unni si? (Google Street View, circa 15 minuti)

Unni si? usa Street View e le mappe di Google, che chiedono un account Google Cloud con una carta di pagamento anche per l'uso gratuito. Ogni mese Google regala 5.000 caricamenti di Street View e 10.000 di mappe: ogni partita ne usa uno di ciascuno, quindi fino a circa 5.000 partite al mese non si paga niente. Chi dopo la partita del giorno ne gioca altre senza cambiare pagina non ne usa di nuovi. La ricerca dei posti (i «metadati» di Street View) è sempre gratuita. Al punto 5 ci sono i limiti che evitano di pagare anche se il gioco diventasse popolare.

1. Entra su [console.cloud.google.com](https://console.cloud.google.com) con un account Google e crea un progetto chiamato `maddiri`.
2. **Fatturazione**: collega un account di fatturazione al progetto (serve la carta). Consiglio: in **Fatturazione → Budget e avvisi** crea un budget di 1 € con avviso via email, così sai subito se succede qualcosa di strano. Se l'account Google Cloud è nuovo, all'inizio è in **prova gratuita per 90 giorni**: quando finisce, se non lo hai passato all'account completo (il pulsante **Attiva** o **Esegui l'upgrade** in alto nella console), Google chiude la fatturazione e Unni si? si ferma. Passare all'account completo non costa niente: le quote gratuite restano.
3. **API e servizi → Libreria**: attiva **Maps JavaScript API** e **Street View Static API**.
4. **API e servizi → Credenziali → Crea credenziali → Chiave API**, due volte:
   - **Chiave del browser**. In «Restrizioni dell'applicazione» scegli **Siti web** e aggiungi `https://maddiri.pages.dev/*` (e l'eventuale dominio tuo). In «Restrizioni API» scegli solo **Maps JavaScript API**. Copia la chiave in `contenuti/sito.toml` alla voce `google_chiave` (su GitHub basta modificare il file, vedi «Aggiornare il sito»). Questa chiave si vede nelle pagine: è normale, la protegge la restrizione sul sito.
   - **Chiave del server**. «Restrizioni dell'applicazione»: nessuna. «Restrizioni API»: solo **Street View Static API**. Questa invece è segreta: non va nei file. Su Cloudflare apri il progetto Pages `maddiri` → **Settings → Variables and Secrets → Add**, tipo **Secret**, nome `GOOGLE_CHIAVE_SERVER`, valore la chiave.
5. **Limite giornaliero** (consigliato): in Google Cloud vai su **Google Maps Platform → Quote**, scegli **Maps JavaScript API** e abbassa il limite di caricamenti al giorno a 320. È solo una rete di sicurezza, il doppio delle partite: ogni partita apre una mappa e uno Street View, e Google non dice se nella quota contano una volta o due. I conti veri li fa il sito, che si ferma da solo prima:
   - **150 partite al giorno**. Chi arriva dopo legge «per ora le partite sono finite: si ricomincia verso le 9 del mattino», con i link agli altri giochi, invece di un errore di Google. Le partite libere si fermano già al 70%, così resta posto per quella del giorno. Il «giorno» è quello di Google, che ricomincia verso le 9 del mattino, ora italiana.
   - **4.700 partite al mese**, in ogni caso: man mano che le partite del mese si consumano, il limite del giorno si abbassa da solo (ne restano sempre almeno 100 per ogni giorno che manca).

   **Per i giorni in cui pubblicizzi il sito** conviene alzare il limite del giorno, perché 150 partite possono finire in un'ora: su Google porta la quota a 2.000 al giorno e in `contenuti/sito.toml` aggiungi la riga `paisi_partite_al_giorno = 950`. Il limite del mese resta, quindi non si paga lo stesso. Se invece vuoi più partite e sei disposto a pagarle, alza anche `paisi_partite_al_mese` (0 = nessun limite).
6. Sempre in **Variables and Secrets** aggiungi un altro Secret, `SEGRETO_PAISI`, con una frase qualunque lunga e inventata: serve a rendere imprevedibili i posti dei giorni futuri. Poi **Deployments → Retry deployment**.

Prova: apri `https://maddiri.pages.dev/unnisi/` e premi «Gioca». La prima partita del giorno impiega qualche secondo in più, perché il server cerca i cinque posti del giorno.

Le regole di Google che il sito rispetta: accanto a Street View c'è solo la mappa di Google (non la nostra), il logo e i crediti di Google restano visibili, la pagina `info/` rimanda ai termini e alla privacy di Google, e i posti e le partite si cancellano dal database dopo 30 giorni.

### 6. Un indirizzo tutto tuo (facoltativo)

L'indirizzo gratuito `maddiri.pages.dev` funziona per sempre. Un dominio (`maddiri.it`, `maddiri.com`…) costa una decina di euro l'anno e si può aggiungere in qualunque momento, ma conviene deciderlo **prima di far girare il link**: nomi in classifica, statistiche e quiz a metà restano nel browser legati all'indirizzo, e chi cambia indirizzo li perde. Anche i link già condivisi porterebbero al vecchio indirizzo.

- **Un .com (il più semplice)**: su Cloudflare vai su **Domain Registration → Register Domains**, cerca il nome e compralo (Cloudflare lo vende a prezzo di costo, uguale anche ai rinnovi). Poi apri il progetto Pages `maddiri` → **Custom domains → Set up a custom domain** e scrivi il dominio: Cloudflare fa tutto da solo. Aggiungi anche la versione con `www`.
- **Un .it**: Cloudflare non lo vende, quindi lo compri da un registrar italiano (per registrarlo serve cittadinanza o residenza nell'Unione europea). Poi su Cloudflare clicca **Add a domain** (piano Free): Cloudflare ti dà due «nameserver», che devi scrivere nel pannello del registrar al posto dei suoi. Quando Cloudflare conferma che il dominio è attivo (da pochi minuti a qualche ora), fai **Custom domains** come sopra. Senza questo passaggio dei nameserver Cloudflare non può usare l'indirizzo senza `www`.

Quando il dominio funziona: scrivilo in `contenuti/sito.toml` alla voce `url` (per esempio `https://maddiri.it`) e aggiungi `https://maddiri.it/*` e `https://www.maddiri.it/*` ai siti ammessi della chiave del browser di Google (punto 5). L'indirizzo `maddiri.pages.dev` continua a funzionare.

### 7. Leggere le proposte di «Cunta puru tu» (5 minuti)

Le parole e i proverbi proposti dai visitatori restano nascosti finché non li approvi. Per leggerli serve una parola segreta, scelta da te:

1. Su Cloudflare apri il progetto Pages `maddiri` → **Settings → Variables and Secrets** → **Add**.
2. Tipo **Secret**, nome `SEGRETO_GESTIONE`, valore: una frase lunga che conosci solo tu (almeno 16 caratteri, per esempio quattro parole a caso). Salva.
3. **Deployments** → sull'ultimo deploy, menu con i tre puntini → **Retry deployment**: le variabili nuove valgono solo dai deploy successivi.

Poi apri `https://maddiri.com/gestione/` (la pagina non compare nei motori di ricerca e non è linkata da nessuna parte), scrivi la parola segreta e scegli **Pubblica** o **Scarta** per ogni proposta. Nella scheda **Classifica** ci sono i nomi scelti dai giocatori di Unni si?: se uno è offensivo, **Togli dalla classifica** lo cancella e lo blocca. Il browser ricorda la parola segreta finché non chiudi la scheda. Dopo 10 tentativi sbagliati la pagina si blocca per un quarto d'ora. Le proposte scartate si cancellano da sole dopo 30 giorni; quelle pubblicate si possono togliere dal sito in ogni momento.

Una proposta che ti piace può diventare una parola del giorno o un proverbio del gioco: basta aggiungerla in fondo a `contenuti/parole.toml` o `contenuti/proverbi.toml` (vedi «Cambiare qualcosa»).

---

### 8. Vedere quante persone visitano il sito

Su Cloudflare apri **Analytics & Logs → Web Analytics**: conta le visite vere, fatte con un browser, senza cookie e senza sapere chi sono. I numeri della pagina **HTTP Traffic** sono sempre molto più alti, perché comprendono i programmi automatici che girano su tutti i siti. Quante partite si giocano si vede nella pagina `numeri/` del sito.

---

## Aggiornare il sito

Ogni volta che su GitHub cambia qualcosa, Cloudflare ripubblica il sito da solo in un paio di minuti, sia su `maddiri.pages.dev` sia sull'eventuale dominio. Le risposte del quiz e le classifiche restano nel database: gli aggiornamenti non le toccano.

- **Piccole modifiche ai testi**: su GitHub apri il file (per esempio `contenuti/domande.toml` o `contenuti/sito.toml`), clicca la matita, modifica e premi **Commit changes**. Cloudflare rigenera le pagine con `python3 strumenti/genera_sito.py`. Se nel file c'è un errore, il deploy si ferma con il messaggio dell'errore (lo vedi in **Deployments**) e online resta la versione di prima.
- **File nuovi o cambiati** (per esempio quelli che ti preparo io): su GitHub, **Add file → Upload files**, trascina i file nelle cartelle giuste e premi **Commit changes**. I file con lo stesso nome vengono sostituiti.
- **Qualcosa è andato storto**: su Cloudflare apri **Deployments**, scegli una versione precedente e, dal menu con i tre puntini, **Rollback to this deployment**. Il sito torna com'era in pochi secondi.

---

## Cambiare qualcosa

Tutti i testi modificabili stanno in `contenuti/`:

- `contenuti/domande.toml`: domande e risposte del quiz. Si può correggere un testo quando si vuole, ma **gli `id` non vanno mai cambiati dopo il lancio** (le risposte raccolte sono legate agli id).
- `contenuti/sito.toml`: nome del sito e dei giochi, indirizzo, date di partenza dei giochi del giorno, numero di posti e secondi di Unni si?, chiave di Google per il browser. Si possono aggiungere anche `paisi_partite_al_giorno` e `paisi_partite_al_mese` (vedi «Attivare Unni si?») e `contatto = "indirizzo@esempio.it"`, un indirizzo email che compare nella pagina `info/` per chi vuole scriverti: senza, non compare niente. Gli indirizzi delle pagine (`comuparri/`, `unnisi/`, `quannu/`) invece non cambiano con i nomi: dopo la pubblicazione è meglio lasciarli così.
- `contenuti/parole.toml`: le parole del giorno (significato, esempio, origine). Le nuove si aggiungono in fondo; gli `id` non si cambiano.
- `contenuti/proverbi.toml`: i proverbi di Comu si dicìa 'na vota, divisi in inizio e fine. Due proverbi non possono avere lo stesso finale (il generatore lo controlla), perché i finali sbagliati del gioco sono i finali degli altri proverbi. Per i proverbi nuovi vedi anche `dal`, qui sotto.
- `contenuti/sapivi.toml`: le storie di U sapivi?, ognuna con almeno una fonte (un link `https`).
- `contenuti/dialetti.toml`: le aree della mappa dei dialetti, con i loro testi e colori. Ogni comune sta nell'area della sua provincia, salvo quelli elencati in un'area: per spostare un paese basta scriverlo nell'elenco giusto. Il generatore unisce da solo i confini dei comuni (con `strumenti/mappa_dialetti.py`) e si ferma se un nome non corrisponde a un comune.
- `contenuti/foto.toml`: le foto di Quannu fu?. Per aggiungerne una basta il nome del file su Wikimedia Commons, l'anno e i testi; poi `python3 strumenti/prepara_foto.py` la scarica e la ridimensiona (serve Pillow: `pip install pillow`). Vanno bene solo foto in pubblico dominio o con licenza libera, e senza persone famose.
- `dal = "2027-01-15"`, in una foto, in un proverbio, in una parola o in una storia: il giorno in cui la novità entra nella scelta del giorno (metti il giorno dopo la pubblicazione). Fino al giorno prima le partite restano quelle di sempre, così nessuno se le vede cambiare a metà giornata; da quel giorno le novità passano per prime. Nelle partite libere compaiono subito.

Su GitHub basta salvare il file: Cloudflare rigenera le pagine (vedi «Aggiornare il sito»). Sul computer invece, dopo una modifica, si rigenerano con Python 3.11 o più recente:

```
python3 strumenti/genera_sito.py
```

---

## Come funziona la stima

Per ogni comune e ogni domanda il sito stima quanto è frequente ogni risposta, usando le risposte di chi è cresciuto lì e, con peso minore, nei comuni vicini. Le venti risposte di chi gioca vengono confrontate con tutti i comuni: vince quello dove sono, tutte insieme, più probabili.

Finché le partite sono poche (meno di 300, regolabile in `sito.toml`), la stima parte dalla classificazione dei dialetti siciliani negli studi di dialettologia, e il risultato indica solo la **provincia** e i paesi più simili. Quando i dati bastano, il sito indica il **comune**.

## Come funziona Unni si?

- Il server sceglie i posti: un comune a caso, un punto dove ci sono case e il panorama di Google più vicino (solo foto di Google, niente foto di privati), almeno 20 km tra un posto e l'altro. I punti con le case vengono dalle sezioni di censimento dell'Istat (`lib/paisi-abitati.js`, preparato da `strumenti/prepara_abitati.py`): circa 9 posti su 10 cadono in un paese o in una città, 1 su 10 in una frazione o in una borgata, mai in piena campagna. La quota delle frazioni si cambia in `lib/paisi.js` (`QUOTA_FRAZIONI`; con `0` solo paesi e città).
- Niente posti a meno di 150 metri da un altro comune (`LONTANO_DAL_CONFINE_M`): i confini usati dal gioco sono arrotondati a circa 100 metri, e così il comune mostrato alla fine del turno è sempre quello giusto.
- Se il posto non è nel paese principale del comune, alla fine del turno il gioco dice anche la frazione o la borgata, con il nome dell'Istat: «Eri dalle parti di Castanea delle Furie, nel comune di Messina». Succede in circa un posto su sei; a Messina, che ha decine di villaggi, in quattro su dieci.
- I posti del giorno sono uguali per tutti e si preparano alla prima partita; quelli di domani si preparano in anticipo. Se cambia il modo di scegliere i posti (`VERSIONE_POSTI` in `lib/paisi.js`), i giorni già preparati ma non ancora giocati da nessuno si rifanno da soli.
- Il server tiene anche il tempo (i secondi di `paisi_secondi` in `contenuti/sito.toml`, oggi 60, più 10 di margine per il caricamento) e calcola i punti: 1000 entro 100 metri, poi `1000 × e^(−km/35)`, cioè circa 870 a 5 km, 750 a 10 km, 420 a 30 km, 240 a 50 km.
- Classifica: chi vuole sceglie un nome (da 3 a 18 caratteri, i nomi offensivi sono rifiutati). Il server dà al browser un codice segreto e conserva solo la sua impronta: nessun altro può usare quel nome. Con lo stesso nome si gioca una sola partita del giorno. Il link «Copia il link del tuo nome» porta nome e codice su un altro dispositivo.
- Le classifiche sono tre. **Oggi**: i punti della partita del giorno (a pari punti, chi ci ha messo meno tempo). **Il mese**: la somma dei punti di ogni giorno; il primo del mese riparte da zero e sotto si legge chi ha vinto il mese prima. **Di sempre**: la partita migliore di ognuno, così anche chi arriva dopo può entrarci. Nel database `paisi_classifica` ha un risultato per giocatore e per giorno; `paisi_mesi` e `paisi_record` si aggiornano da lì a ogni partita finita.
- Alla fine della partita chi non ha un nome legge a che posto sarebbe oggi; chi ce l'ha vede il suo posto in tutte e tre, anche tornando più tardi.
- Per togliere un nome dalla classifica: pagina `gestione/`, scheda **Classifica**. Il nome sparisce da tutte e tre e nessuno può più usarlo; da lì si può anche rendere di nuovo disponibile. Le liste delle parole rifiutate in partenza sono in `lib/paisi.js` (`VIETATI`, `VIETATE_DA_SOLE`, `INNOCUI`).
- Imbrogliare è possibile (come su ogni gioco di questo tipo, chi sa usare gli strumenti del browser può scoprire il posto): è una classifica tra amici.

## Dati raccolti

Nessun dato personale: niente email, cookie o indirizzo IP salvato. Per ogni partita del quiz inviata si salvano le risposte, il comune in cui la persona è cresciuta, la fascia d'età e quanto parla siciliano (questi due facoltativi) e il giorno. Gli invii ripetuti dallo stesso browser, o fatti in pochi secondi, vengono conservati ma non contano nelle mappe. Per Unni si? si salvano, senza sapere chi gioca, i segni sulla mappa, i punti e i tempi di ogni partita (cancellati dopo 30 giorni) e, per chi entra in classifica, il nome scelto e i punteggi. Per «Cunta puru tu» si salvano il testo della proposta, la spiegazione, il comune (facoltativo) e il giorno; le proposte scartate si cancellano dopo 30 giorni. Comu si dicìa 'na vota, la parola del giorno e Quannu fu? non mandano niente al server. I dettagli sono nella pagina `info/` del sito.

Per scaricare tutte le risposte: Cloudflare → D1 → `maddiri` → **Console**, oppure il pulsante di esportazione.

## Limiti del piano gratuito

- Pagine, mappe e Quannu fu?: illimitati.
- Funzioni (i due giochi con il server, i numeri, le proposte): 100.000 richieste al giorno. Una partita del quiz ne usa 2, una di Unni si? una quindicina.
- Database: 100.000 righe scritte e 5 milioni lette al giorno. Una partita del quiz ne scrive circa 3, una di Unni si? una quarantina (una sessantina la prima volta che si mette il nome). Con 1.000 partite di Unni si? al giorno, di cui 300 in classifica, se ne leggono circa un milione.
- Google: 5.000 partite di Unni si? al mese gratis (vedi «Attivare Unni si?»): il sito si ferma prima. Se togli il limite del mese, Google fa pagare circa 14 dollari ogni 1.000 partite in più.

Se il sito diventasse così popolare da superarli, il piano Workers Paid costa 5 dollari al mese. Fino ad allora, se un limite viene superato, le risposte restano salvate sul telefono di chi gioca e vengono inviate alla sua visita successiva.

---

## Per chi programma

```
public/          il sito statico (pagine generate, CSS, JavaScript, dati)
functions/api/   le funzioni Cloudflare: POST /api/risposta, GET /api/conteggi, /api/paisi/*,
                 /api/contributi (proposte), /api/gestione (approvazione) e GET /api/numeri
lib/             validazione, database e server di Unni si? (lib/regole.js e lib/paisi-dati.js sono generati)
contenuti/       domande e impostazioni
strumenti/       generatore delle pagine, preparazione dei dati geografici e delle foto
```

Prova in locale con il database (serve Node.js):

```
cd strumenti && npm install && cd ..
strumenti/node_modules/.bin/wrangler pages dev public --d1 DB=maddiri-locale
```

Per provare Unni si? in locale senza Google, crea un file `.dev.vars` (non va su GitHub) con `GOOGLE_CHIAVE_SERVER`, `SEGRETO_PAISI` e `GOOGLE_METADATI_URL` che punta a un finto servizio dei metadati; aggiungi `SEGRETO_GESTIONE` per provare la pagina `gestione/`. Le pagine generate con `--anteprima` invece funzionano senza server: Unni si? usa le foto di Quannu fu? al posto di Street View e la mappa del sito al posto di quella di Google.

Rigenerare mappe e dati dei comuni (scarica circa 160 MB di dati ISTAT):

```
sh strumenti/scarica_dati.sh
python3 strumenti/prepara_dati.py
python3 strumenti/prepara_abitati.py   # dove ci sono case, per Unni si?
python3 strumenti/genera_sito.py
python3 strumenti/immagine_condivisione.py   # anteprime dei link e icone (serve Chrome)
```

## Fonti e licenze

- Confini dei comuni (mappe e scelta dei posti di Unni si?): ISTAT, confini amministrativi al 1° gennaio 2025, CC BY 4.0.
- Centri abitati, frazioni, numero di edifici e nomi delle località (posti di Unni si? dove ci sono case, e la frazione mostrata alla fine del turno): ISTAT, basi territoriali 2021 (sezioni di censimento e tabella delle località della Sicilia), CC BY 4.0.
- Immagini e mappe di Unni si?: Google Street View e Google Maps, tramite le API ufficiali e secondo i loro termini.
- Dati dei comuni (popolazione, altitudine, abitanti, patroni, nomi in siciliano): Wikidata, CC0.
- Zone dialettali della stima iniziale: classificazione di Giorgio Piccitto e studi successivi; varianti da lavori di dialettologia e dai cataloghi dei beni etnografici della Regione Siciliana.
- Mappa dei dialetti: aree secondo G. Piccitto (1950), nella sintesi di G. Ruffino, *Introduzione allo studio della Sicilia linguistica* (Centro di studi filologici e linguistici siciliani, 2018); paesi galloitalici dal progetto Galloitalici di Sicilia dell'Università di Catania; le altre fonti degli esempi sono in fondo alla pagina `mappe/dialetti/`.
- Origini delle parole del giorno: G. Ruffino e R. Sottile, *Parole migranti tra Oriente e Occidente* (Centro di studi filologici e linguistici siciliani, 2015) e le sezioni sul lessico della voce «Sicilian language» di Wikipedia.
- Proverbi: R. Sidoti, «The popular Sicilian proverbs in use today» (*Paremia* 29, 2019); le raccolte di Pitrè, Traina e Scarcella riportate da [Wikiquote](https://it.wikiquote.org/wiki/Proverbi_siciliani); per le stagioni e le feste, [ParemioRom](https://stel2.ub.edu/paremio-rom/) (Università di Barcellona) e F. Genchi su Balarm.
- Storie di U sapivi?: le fonti di ciascuna sono nel file `contenuti/sapivi.toml` e sotto ogni storia nella pagina `sapivi/`.
- Foto di Quannu fu?: Wikimedia Commons, in pubblico dominio o CC BY-SA 4.0 (Archivio Storico del Touring Club Italiano, Fondo Paolo Monti della BEIC e altri); l'elenco completo con autori e licenze è nella pagina `info/` del sito.
- Caratteri: Young Serif e Hanken Grotesk, SIL Open Font License (testi in `public/static/font/`).
