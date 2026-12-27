// Il quiz «Comu parri?»: domande, stima del paese, invio anonimo delle risposte.
import {
  ANTEPRIMA, accoda, archivio, carica, caricaConteggi, condividi, escape, ESITO_CONDIVISIONE, eUltimo, ilPercento, inCoda, indirizzo, indirizzoPubblico,
  inviaInSospeso, linkWhatsApp, mescola, nuovoId, percentuale, preposizioneA,
} from "./base.js";
import { CALORE, collegaCartolina } from "./cartolina.js";
import { collegaRicerca } from "./cerca-comune.js";
import { creaMappa } from "./mappa.js";
import { creaModello } from "./modello.js";
import { coloreRisposta, emojiRisposta, riggiola } from "./riggiole.js";

const radice = document.querySelector("[data-quiz]");
const CHIAVE = "unnisi.quiz.v1";
const INVIATI = "unnisi.inviati";
const PROVINCE = { TP: "Trapani", PA: "Palermo", ME: "Messina", AG: "Agrigento", CL: "Caltanissetta", EN: "Enna", CT: "Catania", RG: "Ragusa", SR: "Siracusa" };
const LIVELLI = [
  [0.75, 6, "parla quasi come te"],
  [0.5, 5, "molto simile"],
  [0.3, 4, "simile"],
  [0.15, 3, "abbastanza simile"],
  [0.06, 2, "un po' simile"],
  [0.02, 1, "poco simile"],
];

let config;
let base;
let extra;
let stato;
let pulisci = null; // toglie gli ascoltatori dello schermo corrente (tasti, timer)

/** Il nome del quiz, da contenuti/sito.toml (quiz_nome). */
const nomeQuiz = () => config?.nome || "Comu parri?";

function nuovoStato() {
  return {
    versione: config.versione,
    id: nuovoId(),
    idExtra: nuovoId(),
    fase: "intro",
    ordine: {},
    risposte: {},
    altro: {},
    indice: 0,
    inizio: null,
    fine: null,
    inviato: false,
    dona: null,
    risposteExtra: {},
    altroExtra: {},
    indiceExtra: 0,
    inizioExtra: null,
    inviatoExtra: false,
  };
}

const salva = () => archivio.scrivi(CHIAVE, stato);

async function avvia() {
  config = await carica("dati/domande.json");
  base = config.domande.filter((d) => d.gruppo === "base");
  extra = config.domande.filter((d) => d.gruppo === "extra");
  stato = archivio.leggi(CHIAVE);
  if (!stato || stato.versione !== config.versione) stato = nuovoStato();

  // risposta già data nella pagina iniziale: ?prima=domanda:risposta
  const parametri = new URLSearchParams(location.search);
  const prima = parametri.get("prima");
  if (prima) {
    const [q, o] = prima.split(":");
    const d = base.find((x) => x.id === q);
    // chi aveva già finito e riparte dalla pagina iniziale vuole rifare il quiz da capo
    if (d && stato.fase !== "intro" && stato.fase !== "domande") stato = nuovoStato();
    if (d && d.opzioni.some((x) => x.id === o) && (stato.fase === "intro" || stato.fase === "domande")) {
      stato.risposte[q] = o;
      stato.fase = "domande";
      stato.inizio ??= Date.now();
      stato.indice = Math.max(stato.indice, base.indexOf(d) + 1);
    }
    history.replaceState(null, "", location.pathname);
  }
  salva();
  inviaInSospeso();
  mostra();
}

function mostra() {
  if (stato.fase === "domande" && !stato.inizio) stato.inizio = Date.now();
  if (stato.fase === "intro") return schermoIntro();
  if (stato.fase === "domande") return stato.indice < base.length ? schermoDomanda(false) : chiudiDomande();
  if (stato.fase === "extra") return stato.indiceExtra < extra.length ? schermoDomanda(true) : chiudiExtra();
  return schermoEsito();
}

function disegna(html, fuoco = "h1") {
  pulisci?.();
  pulisci = null;
  radice.innerHTML = html;
  const el = radice.querySelector(fuoco);
  if (el) {
    el.setAttribute("tabindex", "-1");
    el.focus({ preventScroll: true });
  }
  window.scrollTo({ top: 0 });
}

// ------------------------------------------------------------------ introduzione

function schermoIntro() {
  const pavimento = base.map((_, i) => riggiola(i, i % 6)).join("");
  disegna(`
    <div class="quiz-intro">
      <h1>${escape(nomeQuiz())} Il quiz del siciliano</h1>
      <p>${base.length} domande su parole e pronunce che cambiano da una zona all'altra della Sicilia. Rispondi come parli a casa, non come si dovrebbe dire. Alla fine ti mostriamo il paese che parla più come te.</p>
      <div class="pavimento" aria-hidden="true">${pavimento}</div>
      <p class="nota">Ogni risposta colora una riggiola. Alla fine avrai il tuo pavimento da condividere.</p>
      <p><button class="bottone" type="button" data-comincia>Comincia</button></p>
    </div>`);
  radice.querySelector("[data-comincia]").addEventListener("click", () => {
    stato.fase = "domande";
    stato.inizio = Date.now();
    salva();
    mostra();
  });
}

// ------------------------------------------------------------------ domande

/** I dati della mappa si scaricano mentre si risponde: il risultato compare subito, anche con poca rete. */
function preparaEsito() {
  for (const f of ["dati/comuni.json", "dati/mappa.json"]) carica(f).catch(() => {});
}

function schermoDomanda(eExtra) {
  const lista = eExtra ? extra : base;
  const i = eExtra ? stato.indiceExtra : stato.indice;
  if (!eExtra && i >= 2) preparaEsito();
  const risposte = eExtra ? stato.risposteExtra : stato.risposte;
  const altro = eExtra ? stato.altroExtra : stato.altro;
  const d = lista[i];
  // ordine delle tessere mescolato una volta sola; si rifà se nel frattempo le risposte sono cambiate
  const salvato = stato.ordine[d.id];
  if (!salvato || salvato.length !== d.opzioni.length || !d.opzioni.every((o) => salvato.includes(o.id))) {
    stato.ordine[d.id] = mescola(d.opzioni.map((o) => o.id));
    salva();
  }
  const ordine = stato.ordine[d.id];
  const scelta = risposte[d.id];
  const pavimento = lista
    .map((q, j) => riggiola(j, coloreRisposta(q, risposte[q.id]), { attuale: j === i }))
    .join("");
  const tessere = ordine
    .map((id) => {
      const o = d.opzioni.find((x) => x.id === id);
      return `<button type="button" class="opzione" data-opzione="${escape(id)}" aria-pressed="${scelta === id}">
        <span class="opzione-parola" lang="scn">${escape(o.testo)}</span>${o.nota ? `<span class="opzione-nota">${escape(o.nota)}</span>` : ""}
      </button>`;
    })
    .join("");

  disegna(`
    <div class="pavimento" aria-hidden="true" data-pavimento>${pavimento}</div>
    <p class="quiz-conta">${eExtra ? "Domanda extra" : "Domanda"} ${i + 1} di ${lista.length}</p>
    <h1 class="quiz-domanda">${escape(d.testo)}</h1>
    <div class="opzioni" role="group" aria-label="Risposte possibili">${tessere}</div>
    <div class="opzioni-speciali">
      <button type="button" class="speciale" data-opzione="nessuna" aria-pressed="${scelta === "nessuna"}">Nessuna di queste</button>
      <button type="button" class="speciale" data-opzione="nonso" aria-pressed="${scelta === "nonso"}">Non lo so, non la uso</button>
    </div>
    <form class="quiz-altro" data-altro ${scelta === "nessuna" ? "" : "hidden"}>
      <label class="campo"><span>Come lo dici tu? (facoltativo)</span>
        <input type="text" maxlength="40" autocomplete="off" spellcheck="false" lang="scn" value="${escape(altro[d.id] || "")}">
      </label>
      <div><button class="bottone" type="submit">Avanti</button></div>
    </form>
    <div class="quiz-comandi">
      ${i > 0 ? `<button type="button" class="link-bottone" data-indietro>Indietro</button>` : "<span></span>"}
      <span class="nota" data-tasti>Puoi rispondere anche con i tasti da 1 a ${ordine.length}</span>
    </div>`);

  if (matchMedia("(pointer: coarse)").matches) radice.querySelector("[data-tasti]").hidden = true;

  let bloccato = false;
  let attesa = null;
  const scegli = (id) => {
    if (bloccato) return;
    risposte[d.id] = id;
    for (const b of radice.querySelectorAll("[data-opzione]")) b.setAttribute("aria-pressed", String(b.dataset.opzione === id));
    const caselle = radice.querySelectorAll("[data-pavimento] .riggiola");
    caselle[i].outerHTML = riggiola(i, coloreRisposta(d, id), { attuale: true, appena: true });
    salva();
    if (id === "nessuna") {
      const modulo = radice.querySelector("[data-altro]");
      modulo.hidden = false;
      modulo.querySelector("input").focus();
      return;
    }
    if (altro[d.id]) delete altro[d.id];
    bloccato = true;
    attesa = setTimeout(() => avanti(eExtra), 260);
  };

  radice.querySelectorAll("[data-opzione]").forEach((b) => b.addEventListener("click", () => scegli(b.dataset.opzione)));
  radice.querySelector("[data-altro]").addEventListener("submit", (e) => {
    e.preventDefault();
    const testo = e.target.querySelector("input").value.trim().slice(0, 40);
    if (testo) altro[d.id] = testo;
    else delete altro[d.id];
    salva();
    avanti(eExtra);
  });
  radice.querySelector("[data-indietro]")?.addEventListener("click", () => {
    if (eExtra) stato.indiceExtra -= 1;
    else stato.indice -= 1;
    salva();
    mostra();
  });

  const tasti = (e) => {
    if (e.target.closest("input, textarea") || e.altKey || e.ctrlKey || e.metaKey) return;
    const n = Number(e.key);
    if (n >= 1 && n <= ordine.length) {
      e.preventDefault();
      scegli(ordine[n - 1]);
    }
  };
  document.addEventListener("keydown", tasti);
  pulisci = () => {
    bloccato = true;
    clearTimeout(attesa);
    document.removeEventListener("keydown", tasti);
  };
}

function avanti(eExtra) {
  if (eExtra) stato.indiceExtra += 1;
  else stato.indice += 1;
  salva();
  mostra();
}

function chiudiDomande() {
  stato.fine = Date.now();
  stato.fase = "esito";
  salva();
  mostra();
}

async function chiudiExtra() {
  const corpo = {
    id: stato.idExtra,
    tipo: "extra",
    versione: config.versione,
    comune: stato.dona?.comune,
    eta: stato.dona?.eta || "",
    parla: stato.dona?.parla || "",
    risposte: stato.risposteExtra,
    altro: stato.altroExtra,
    durata: Math.round((Date.now() - (stato.inizioExtra || Date.now())) / 1000),
    ripetuto: archivio.leggi(INVIATI, 0) > 1,
    sito: "",
  };
  disegna(`<p class="nota">Invio le risposte extra…</p>`, "p");
  await invia(corpo);
  stato.inviatoExtra = true;
  stato.fase = "fine";
  salva();
  mostra();
}

// ------------------------------------------------------------------ invio

async function invia(corpo) {
  if (ANTEPRIMA) return { ok: true };
  try {
    const r = await fetch(indirizzo("api/risposta"), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(corpo),
    });
    // se le funzioni di Cloudflare sono ferme (limite del giorno) risponde una pagina qualunque, non il nostro server
    const dati = await r.json().catch(() => null);
    if (r.ok && dati?.ok) return { ok: true };
    if (r.status === 400 && dati?.messaggio) return { ok: false, messaggio: dati.messaggio };
  } catch {
    /* rete assente o server irraggiungibile: riproviamo più tardi */
  }
  accoda(corpo);
  return { ok: true, rinviato: true };
}

// ------------------------------------------------------------------ esito

function livello(r) {
  for (const [soglia, passo, parole] of LIVELLI) if (r >= soglia) return { passo, parole };
  return { passo: 0, parole: "diverso" };
}

function testoCondivisione(nome, sigla) {
  const righe = [];
  for (let i = 0; i < base.length; i += 5) {
    righe.push(base.slice(i, i + 5).map((d) => emojiRisposta(d, stato.risposte[d.id])).join(""));
  }
  const intestazione = nome
    ? `${nomeQuiz()} Parlo come ${preposizioneA(nome)} ${nome} (${sigla})`
    : sigla && sigla.length > 2
      ? `${nomeQuiz()} Parlo come in provincia di ${sigla}`
      : `${nomeQuiz()} Il mio pavimento di riggiole`;
  return `${intestazione}\n${righe.join("\n")}\nE tu, di unni si?`;
}

const MINIMO_PERCENTUALI = 15; // risposte vere sotto cui una percentuale non direbbe niente

/** Perché quella risposta fa capire da dove vieni: con i numeri se le risposte vere bastano, se no con gli
 * studi. Se non c'è né l'uno né l'altro, niente. */
function percheTradisce({ qui, altrove, daStudi }, nome) {
  const quota = ({ uguali, tutte }) => uguali / tutte;
  if (Math.min(qui.tutte, altrove.tutte) >= MINIMO_PERCENTUALI && quota(qui) > quota(altrove)) {
    return `Dalle parti di ${escape(nome)} l'ha data ${ilPercento(quota(qui))} di chi ha fatto il quiz, nel resto della Sicilia ${ilPercento(quota(altrove))}.`;
  }
  if (daStudi) return `Secondo gli studi di dialettologia si usa dalle parti di ${escape(nome)}, mentre in altre zone della Sicilia si dice in un altro modo.`;
  return qui.uguali >= 3 ? `Finora l'hanno data soprattutto dalle parti di ${escape(nome)}.` : "";
}

async function schermoEsito() {
  try {
    await disegnaEsito();
  } catch (errore) {
    console.error(errore);
    disegna(`
      <h1>Le tue risposte sono salve</h1>
      <p>Non riesco a scaricare la mappa della Sicilia: forse la connessione è debole. Le risposte restano su questo dispositivo, puoi riprovare quando vuoi.</p>
      <p><button type="button" class="bottone" data-riprova>Riprova</button></p>`);
    radice.querySelector("[data-riprova]").addEventListener("click", schermoEsito);
  }
}

async function disegnaEsito() {
  disegna(`<p class="nota" role="status">Confronto le tue risposte con la mappa della Sicilia…</p>`, "p");
  const [dati, conteggi] = await Promise.all([carica("dati/comuni.json"), caricaConteggi()]);
  const comuni = dati.comuni;
  const modello = creaModello({ comuni, domande: config.domande, conteggi });
  const stimaFatta = modello.stima(stato.risposte);
  const pochi = stimaFatta.informative < 5;
  const primo = comuni[stimaFatta.ordine[0]];
  const dalleRisposte = modello.totaleRisposte >= config.soglia;
  // con pochi dati (o una stima sparpagliata) dichiariamo solo la provincia: è più onesto
  const modoComune = dalleRisposte && stimaFatta.vicino >= 0.35;
  // i paesi e la provincia che nominiamo vanno sempre d'accordo: insieme al paese la sua provincia,
  // insieme alla provincia i suoi paesi più simili
  const provTop = modoComune ? primo.prov : stimaFatta.province[0][0];
  const provQuota = stimaFatta.province.find(([p]) => p === provTop)[1];
  const simili = stimaFatta.ordine.filter((i) => modoComune || comuni[i].prov === provTop).slice(0, 3);
  const [top, secondo, terzo] = simili.map((i) => comuni[i]);
  const urlQuiz = indirizzoPubblico("comuparri/");
  const testo = pochi
    ? testoCondivisione(null, null)
    : testoCondivisione(modoComune ? top.nome : null, modoComune ? top.prov : PROVINCE[provTop]);
  const pavimento = base.map((d, i) => riggiola(i, coloreRisposta(d, stato.risposte[d.id]))).join("");

  let rivelatrice = "";
  const r = pochi ? null : modello.rivelatrice(stato.risposte, simili[0]);
  const perche = r ? percheTradisce(r, top.nome) : "";
  if (perche) {
    const d = config.domande.find((x) => x.id === r.qid);
    const o = d.opzioni.find((x) => x.id === r.oid);
    rivelatrice = `
      <div class="rivelatrice">
        <p>La risposta che ti ha tradito: <strong lang="scn">${escape(o.testo)}</strong></p>
        <p class="nota">${perche} <a href="${indirizzo(`mappe/${d.id}/`)}">Vedi la mappa</a></p>
      </div>`;
  }

  const avvisoDati = !conteggi.online
    ? `<p class="avviso">Non riusciamo a raggiungere il server: questa stima usa solo gli studi di dialettologia.</p>`
    : modello.totaleRisposte === 0
      ? `<p class="avviso">Siamo all'inizio: per ora la stima si basa solo sugli studi di dialettologia. Ogni partita la rende più precisa.</p>`
      : !dalleRisposte
        ? `<p class="avviso">Siamo all'inizio: la stima si basa soprattutto sugli studi di dialettologia e su ${modello.totaleRisposte} ${modello.totaleRisposte === 1 ? "partita" : "partite"}. Ogni partita la rende più precisa.</p>`
        : "";

  const intestazione = pochi
    ? `<h1>Troppi «non lo so» per piazzarti sulla mappa</h1>
       <p>Hai dato meno di cinque risposte in siciliano. Forse sei cresciuto fuori dalla Sicilia? Puoi comunque dircelo qui sotto.</p>`
    : modoComune
      ? `<p class="esito-etichetta">Parli come ${preposizioneA(top.nome)}</p>
       <h1 class="targa"><span class="targa-nome">${escape(top.nome)}</span>
         <span class="targa-sotto">provincia di ${PROVINCE[top.prov]}${top.scn ? `, in siciliano ${escape(top.scn)}` : ""}</span></h1>
       <p class="esito-altri">Subito dopo vengono ${escape(secondo.nome)} ${escape(eUltimo(terzo.nome))}. Con una probabilità ${ilPercento(provQuota, "del")} sei della provincia di ${PROVINCE[provTop]}.</p>`
      : `<p class="esito-etichetta">Prima stima: parli come in provincia di</p>
       <h1 class="targa"><span class="targa-nome">${PROVINCE[provTop]}</span>
         <span class="targa-sotto">i paesi più simili, per ora: ${escape(top.nome)}, ${escape(secondo.nome)} ${escape(eUltimo(terzo.nome))}</span></h1>
       <p class="esito-altri">Probabilità: ${percentuale(provQuota)}. Per indovinare il paese preciso servono più risposte, e ogni partita rende la mappa più precisa.</p>`;

  disegna(`
    <div class="esito">
      ${intestazione}
      ${avvisoDati}
      <div data-mappa></div>
      ${pochi ? "" : `<div class="scala-calore" aria-hidden="true"><span>meno simile</span><span class="passi">${[1, 2, 3, 4, 5, 6].map((k) => `<i style="background:var(--calore-${k})"></i>`).join("")}</span><span>più simile</span></div>`}
      ${rivelatrice}
      <h2>Il tuo pavimento di riggiole</h2>
      <p class="nota">Ogni mattonella è una risposta: il colore dice quale hai scelto. Confrontalo con quello dei tuoi amici.</p>
      <div class="pavimento grande" aria-hidden="true">${pavimento}</div>
      <div class="bottoni">
        <a class="bottone" href="${linkWhatsApp(testo, urlQuiz)}" target="_blank" rel="noopener">Condividi su WhatsApp</a>
        <button type="button" class="bottone secondario" data-copia>Copia il risultato</button>
        ${pochi ? "" : `<button type="button" class="bottone secondario" data-cartolina>Crea la cartolina</button>`}
      </div>
      <p class="messaggio ok" data-messaggio role="status"></p>
      <div data-cartolina-posto></div>
      <section class="dona" data-dona></section>
      <section data-confronto></section>
      <p><button type="button" class="link-bottone" data-rifai>Rifai il quiz da capo</button></p>
    </div>`);
  radice.closest("main > *")?.classList.add("largo");

  radice.querySelector("[data-copia]").addEventListener("click", async () => {
    const esito = await condividi(testo, urlQuiz);
    radice.querySelector("[data-messaggio]").textContent = ESITO_CONDIVISIONE[esito];
  });
  radice.querySelector("[data-rifai]").addEventListener("click", (e) => {
    const pulsante = e.currentTarget;
    if (!stato.inviato && pulsante.dataset.sicuro !== "1") {
      pulsante.dataset.sicuro = "1";
      pulsante.textContent = "Le risposte non inviate andranno perse: tocca di nuovo per ricominciare";
      return;
    }
    stato = nuovoStato();
    salva();
    radice.closest("main > *")?.classList.remove("largo");
    mostra();
  });

  // mappa del calore
  const massimo = stimaFatta.post[stimaFatta.ordine[0]];
  const indice = modello.indice;
  collegaCartolina(radice.querySelector("[data-cartolina]"), radice.querySelector("[data-cartolina-posto]"), () => ({
    gioco: nomeQuiz(),
    sottotitolo: modoComune ? `Parlo come ${preposizioneA(top.nome)}` : "Parlo come in provincia di",
    risultato: modoComune ? top.nome : PROVINCE[provTop],
    isola: {
      comuni: comuni
        .map((c) => ({ id: c.id, passo: livello(stimaFatta.post[indice.get(c.id)] / massimo).passo }))
        .filter((c) => c.passo > 0)
        .map((c) => ({ id: c.id, colore: CALORE[c.passo - 1] })),
      segno: modoComune ? { x: top.x, y: top.y } : null,
    },
    riga: "E tu, di unni si?",
    indirizzo: urlQuiz,
    nomeFile: "comu-parri.png",
  }));
  // il modulo «di dove sei» non aspetta la mappa: è la parte che serve di più
  disegnaDona(radice.querySelector("[data-dona]"), {
    top: !pochi && modoComune ? top : null,
    suggeriti: !pochi && !modoComune ? [top, secondo, terzo] : [],
  }, comuni);
  disegnaConfronto(radice.querySelector("[data-confronto]"), modello);

  const contenitoreMappa = radice.querySelector("[data-mappa]");
  const mappa = await creaMappa(contenitoreMappa, {
    etichetta: pochi ? "Mappa della Sicilia" : `Mappa della Sicilia: i comuni dove si parla come te sono colorati più scuri; ${modoComune ? `il più simile è ${top.nome}` : `in provincia di ${PROVINCE[provTop]} i più simili sono ${top.nome}, ${secondo.nome} ${eUltimo(terzo.nome)}`}`,
    descrivi: pochi
      ? (c) => `<strong>${escape(c.nome)}</strong>`
      : (c) => `<strong>${escape(c.nome)}</strong>${livello(stimaFatta.post[indice.get(c.id)] / massimo).parole}`,
  }).catch((errore) => {
    console.error(errore);
    contenitoreMappa.innerHTML = `<p class="avviso">La mappa non si carica: ricarica la pagina quando la connessione va meglio. Il risultato resta.</p>`;
    return null;
  });
  if (!mappa || !contenitoreMappa.isConnected) return; // niente mappa, o nel frattempo si è rifatto il quiz
  if (!pochi) {
    mappa.colora((id) => {
      const { passo } = livello(stimaFatta.post[indice.get(id)] / massimo);
      return passo ? `var(--calore-${passo})` : null;
    });
    mappa.accendi((id) => 0.05 + livello(stimaFatta.post[indice.get(id)] / massimo).passo * 0.12);
    mappa.segna([
      { id: top.id, grande: true },
      { id: secondo.id },
      { id: terzo.id },
    ]);
  }
}

// ------------------------------------------------------------------ «dicci dove sei cresciuto»

function disegnaDona(contenitore, stima, comuni) {
  const { top, suggeriti } = stima;
  if (stato.inviato) {
    const dove = ANTEPRIMA
      ? "Questa è un'anteprima senza database: sul sito pubblicato le tue risposte entrerebbero nella mappa."
      : inCoda(stato.id)
        ? "Il server per ora non risponde: le tue risposte sono salvate su questo dispositivo e arriveranno sulla mappa da sole alla prossima visita."
        : "Le tue risposte sono nella mappa (si aggiorna ogni pochi minuti).";
    contenitore.innerHTML = stato.inviatoExtra
      ? `<h2>Grazie!</h2><p>${dove}</p>
         <p><a class="bottone secondario" href="${indirizzo("mappe/")}">Guarda le mappe</a></p>`
      : `<h2>Grazie!</h2><p>${dove} Hai ancora un minuto? Ci sono ${extra.length} domande extra.</p>
         <div class="bottoni"><button type="button" class="bottone" data-extra>Rispondi alle domande extra</button>
         <a class="bottone secondario" href="${indirizzo("mappe/")}">Guarda le mappe</a></div>`;
    contenitore.querySelector("[data-extra]")?.addEventListener("click", () => {
      stato.fase = "extra";
      stato.inizioExtra = Date.now();
      salva();
      radice.closest("main > *")?.classList.remove("largo");
      mostra();
    });
    return;
  }

  const sceltaRadio = (nome, voci) =>
    voci.map((v) => `<label><input type="radio" name="${nome}" value="${escape(v.id)}"><span>${escape(v.testo)}</span></label>`).join("");

  contenitore.innerHTML = `
    <h2>${top ? "Ci abbiamo preso?" : "Di dove sei, esattamente?"}</h2>
    <p>Dicci dove sei cresciuto: le tue risposte entrano nella mappa e la rendono più precisa per tutti.</p>
    ${top ? `<div class="bottoni" data-domanda-conferma>
      <button type="button" class="bottone" data-conferma>Sì, sono cresciuto ${preposizioneA(top.nome)} ${escape(top.nome)}</button>
      <button type="button" class="bottone secondario" data-altrove>No, sono di un altro posto</button>
    </div>` : ""}
    <form data-modulo ${top ? "hidden" : ""} novalidate>
      <div class="campo cerca">
        <label for="comune-cresciuto">Il comune dove sei cresciuto (o dove hai vissuto più a lungo da bambino)</label>
        <input id="comune-cresciuto" type="text" autocomplete="off" spellcheck="false" role="combobox"
          aria-autocomplete="list" aria-expanded="false" aria-controls="lista-comuni" placeholder="Scrivi il nome del comune">
        <ul id="lista-comuni" class="suggerimenti" role="listbox" hidden></ul>
      </div>
      ${suggeriti.length ? `<div class="scelte" style="margin:-0.6rem 0 0.6rem" data-suggeriti>${suggeriti.map((c) => `<label><input type="radio" name="suggerito" value="${c.id}"><span>${escape(c.nome)}</span></label>`).join("")}</div>` : ""}
      <div class="scelte" style="margin:${suggeriti.length ? "0" : "-0.6rem"} 0 1.25rem">
        <label><input type="radio" name="fuori" value="fuori-italia"><span>Sono cresciuto fuori dalla Sicilia</span></label>
        <label><input type="radio" name="fuori" value="fuori-estero"><span>Sono cresciuto all'estero</span></label>
      </div>
      <fieldset class="campo"><legend>Quanti anni hai? (facoltativo)</legend><div class="scelte">${sceltaRadio("eta", config.eta)}</div></fieldset>
      <fieldset class="campo"><legend>Parli siciliano? (facoltativo)</legend><div class="scelte">${sceltaRadio("parla", config.parla)}</div></fieldset>
      <button class="bottone" type="submit">Aggiungi le mie risposte alla mappa</button>
      <p class="messaggio" data-esito-invio role="status"></p>
      <p class="nota">È anonimo: niente nome, niente email. Salviamo solo le risposte, il comune, l'età e quanto parli siciliano.</p>
    </form>`;

  const modulo = contenitore.querySelector("[data-modulo]");
  const campo = modulo.querySelector("#comune-cresciuto");
  let comuneScelto = null;

  const scegliComune = (c) => {
    comuneScelto = c.id;
    campo.value = `${c.nome} (${c.prov})`;
    modulo.querySelectorAll('input[name="fuori"]').forEach((r) => (r.checked = false));
    modulo.querySelectorAll('input[name="suggerito"]').forEach((r) => (r.checked = r.value === c.id));
    ricerca.chiudi();
  };
  const ricerca = collegaRicerca({ campo, lista: modulo.querySelector("#lista-comuni"), comuni, alla_scelta: scegliComune });
  campo.addEventListener("input", () => {
    comuneScelto = null;
  });
  modulo.querySelectorAll('input[name="fuori"]').forEach((r) =>
    r.addEventListener("change", () => {
      comuneScelto = null;
      campo.value = "";
      modulo.querySelectorAll('input[name="suggerito"]').forEach((x) => (x.checked = false));
    }),
  );
  modulo.querySelectorAll('input[name="suggerito"]').forEach((r) =>
    r.addEventListener("change", () => scegliComune(comuni.find((c) => c.id === r.value))),
  );

  contenitore.querySelector("[data-conferma]")?.addEventListener("click", () => {
    contenitore.querySelector("[data-domanda-conferma]").hidden = true;
    modulo.hidden = false;
    scegliComune(top);
    modulo.querySelector('input[name="eta"]').focus();
  });
  contenitore.querySelector("[data-altrove]")?.addEventListener("click", () => {
    contenitore.querySelector("[data-domanda-conferma]").hidden = true;
    modulo.hidden = false;
    campo.focus();
  });

  modulo.addEventListener("submit", async (e) => {
    e.preventDefault();
    const messaggio = modulo.querySelector("[data-esito-invio]");
    const fuori = modulo.querySelector('input[name="fuori"]:checked')?.value;
    const comune = fuori || comuneScelto || ricerca.esatto()?.id; // anche il nome scritto per intero va bene
    if (!comune) {
      messaggio.className = "messaggio errore";
      messaggio.textContent = "Scegli il comune dall'elenco che appare mentre scrivi, oppure una delle due opzioni «fuori».";
      campo.focus();
      return;
    }
    const pulsante = modulo.querySelector('button[type="submit"]');
    pulsante.disabled = true;
    messaggio.className = "messaggio";
    messaggio.textContent = "Invio…";
    const inviati = archivio.leggi(INVIATI, 0);
    stato.dona = {
      comune,
      eta: modulo.querySelector('input[name="eta"]:checked')?.value || "",
      parla: modulo.querySelector('input[name="parla"]:checked')?.value || "",
    };
    const corpo = {
      id: stato.id,
      tipo: "base",
      versione: config.versione,
      ...stato.dona,
      risposte: stato.risposte,
      altro: stato.altro,
      durata: Math.round(((stato.fine || Date.now()) - (stato.inizio || Date.now())) / 1000),
      ripetuto: inviati > 0,
      sito: "",
    };
    const esito = await invia(corpo);
    if (!esito.ok) {
      pulsante.disabled = false;
      messaggio.className = "messaggio errore";
      messaggio.textContent = esito.messaggio;
      return;
    }
    archivio.scrivi(INVIATI, inviati + 1);
    stato.inviato = true;
    salva();
    disegnaDona(contenitore, stima, comuni);
    contenitore.querySelector("h2")?.setAttribute("tabindex", "-1");
    contenitore.querySelector("h2")?.focus();
  });
}

// ------------------------------------------------------------------ confronto con gli altri

function disegnaConfronto(contenitore, modello) {
  if (modello.totaleRisposte < 20) {
    contenitore.innerHTML = `<h2>Come rispondono gli altri</h2>
      <p class="nota">Quando ci saranno almeno venti partite, qui vedrai quanti siciliani hanno risposto come te a ogni domanda.</p>
      <p><a href="${indirizzo("mappe/")}">Intanto guarda le mappe</a></p>`;
    return;
  }
  const righe = base
    .map((d) => {
      const scelta = stato.risposte[d.id];
      const o = d.opzioni.find((x) => x.id === scelta);
      if (!o) return "";
      const m = modello.modelli.get(d.id);
      const k = m.opz.indexOf(scelta);
      let mia = 0;
      let tutte = 0;
      for (let i = 0; i < m.totali.length; i++) {
        mia += m.conti[i * m.K + k];
        tutte += m.totali[i];
      }
      if (!tutte) return "";
      const quota = mia / tutte;
      return `<li><a class="tua" lang="scn" href="${indirizzo(`mappe/${d.id}/`)}">${escape(o.testo)}</a>
        <span>${percentuale(quota)}</span><span class="barra"><span style="width:${(quota * 100).toFixed(1)}%"></span></span></li>`;
    })
    .join("");
  contenitore.innerHTML = `<h2>Come rispondono gli altri</h2>
    <p class="nota">Per ogni tua risposta, la quota di siciliani che ha risposto come te. Tocca una parola per vedere la sua mappa.</p>
    <ul class="esito-confronto">${righe}</ul>`;
}

avvia().catch((errore) => {
  console.error(errore);
  radice.insertAdjacentHTML("beforeend", `<p class="avviso">Non riesco a caricare il quiz. Ricarica la pagina tra poco.</p>`);
});
