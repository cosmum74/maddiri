// Unni si? (nel codice «paisi», il vecchio nome): il gioco del giorno con Street View. Cinque posti a
// caso in Sicilia, un minuto per guardarsi intorno, un segno sulla mappa. Il server sceglie i posti e calcola i punti (lib/paisi.js);
// nell'anteprima, senza server e senza Google, si gioca con le foto di Quannu fu? (paisi-prova.js).
import {
  ANTEPRIMA, archivio, carica, condividi, contoAllaRovescia, escape, ESITO_CONDIVISIONE, giorniTra, ilPercento, indirizzo, indirizzoPubblico, linkWhatsApp,
  numero, oggiRoma, preposizioneA,
} from "./base.js";
import { collegaCartolina } from "./cartolina.js";
import { dataScritta, nomeDelMese, spostaData } from "./delgiorno.js";

const radice = document.querySelector("[data-paisi]");
const PROVINCE = { TP: "Trapani", PA: "Palermo", ME: "Messina", AG: "Agrigento", CL: "Caltanissetta", EN: "Enna", CT: "Catania", RG: "Ragusa", SR: "Siracusa" };
const CHIAVE_GIOCATORE = "maddiri.paisi.giocatore"; // { nome, chiave } per la classifica
const CHIAVE_STATISTICHE = "maddiri.paisi.statistiche";
const CHIAVE_LIBERA = "maddiri.paisi.libera";
const CHIAVE_LIBERE = "maddiri.paisi.libere";
const chiaveGiorno = (g) => `maddiri.paisi.giorno.${g}`;
const IN_LETTERE = { 3: "tre", 4: "quattro", 5: "cinque", 6: "sei", 7: "sette", 8: "otto", 9: "nove", 10: "dieci" };

let config;
let comuni;
let api;
let motore = null;
let modo = "giorno";
let giorno;
let partita = null;
let segno = null;
let timer = null;
let inviando = false;
let fermaContatore = null;
let avvisoCodice = "";
let schedaClassifica = null; // quale classifica ha scelto di guardare: oggi, mese o sempre
const el = {};

// ------------------------------------------------------------------ server

class ErroreApi extends Error {
  constructor(messaggio, stato = 0, codice = undefined, dalServer = false) {
    super(messaggio);
    this.stato = stato;
    this.codice = codice;
    this.dalServer = dalServer; // vero se ha risposto il server del gioco, falso se è una pagina di errore qualunque
  }
}

async function chiama(percorso, corpo) {
  const opzioni = corpo === undefined ? {} : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corpo) };
  let risposta;
  try {
    risposta = await fetch(indirizzo(percorso), { ...opzioni, signal: AbortSignal.timeout ? AbortSignal.timeout(30000) : undefined });
  } catch {
    throw new ErroreApi("Non riesco a collegarmi al sito: controlla la connessione e riprova.", 0, "rete");
  }
  const dati = await risposta.json().catch(() => null);
  // se le funzioni di Cloudflare sono ferme (limite del giorno) arriva una pagina HTML, non una risposta del gioco
  if (typeof dati?.ok !== "boolean") throw new ErroreApi("Il server del gioco per ora non risponde: riprova tra poco.", risposta.status, "server");
  if (!risposta.ok || !dati.ok) throw new ErroreApi(dati.messaggio || "Il server del gioco ha un problema: riprova tra poco.", risposta.status, dati.codice, true);
  return dati;
}

const apiServer = {
  crea: (m, giocatore, pronto) => chiama("api/paisi/partita", { modo: m, ...(giocatore || {}), ...(pronto ? { pronto } : {}) }),
  stato: (id) => chiama(`api/paisi/partita?id=${encodeURIComponent(id)}`),
  turno: (id, ripresa) => chiama("api/paisi/turno", { id, ...(ripresa ? { ripresa } : {}) }),
  tentativo: (id, turno, punto) => chiama("api/paisi/tentativo", { id, turno, lat: punto ? punto.lat : null, lng: punto ? punto.lng : null }),
  iscrivi: (id, nome, chiave) => chiama("api/paisi/classifica", { id, nome, ...(chiave ? { chiave } : {}) }),
  classifica: (g) => chiama(`api/paisi/classifica?giorno=${g}`),
};

const attendi = (ms) => new Promise((ok) => {
  setTimeout(ok, ms);
});

/** Stessa normalizzazione del server: maiuscole, accenti, spazi e segni non contano. */
const chiaveDelNome = (nome) => nome.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");

/** Riprova le richieste che si possono ripetere senza danni (rete assente, server occupato). */
async function riprova(funzione, volte = 3) {
  for (let i = 0; ; i++) {
    try {
      return await funzione();
    } catch (errore) {
      const definitivo = errore.stato && errore.stato < 500 && errore.stato !== 429;
      if (definitivo || i >= volte - 1) throw errore;
      await attendi(900 * (i + 1));
    }
  }
}

// ------------------------------------------------------------------ testi

function numeroPartita(s = partita) {
  return s?.numero ?? giorniTra(config.lancio, giorno) + 1;
}

function titolo(s = partita) {
  if (modo === "libera" || s?.modo === "libera") return "Partita libera";
  const n = numeroPartita(s);
  return n < 1 ? `${config.nome} di prova` : `${config.nome} n. ${n}`;
}

const dataLeggibile = (g) => dataScritta(g, true);

function distanza(km) {
  if (km < 1) return `${Math.max(1, Math.round(km * 1000))} m`;
  if (km < 10) return `${km.toFixed(1).replace(".", ",")} km`;
  return `${numero(Math.round(km))} km`;
}

function nomeComune(id) {
  const c = comuni.get(id);
  return c
    ? { nome: c.nome, provincia: PROVINCE[c.prov] || c.prov, a: preposizioneA(c.nome), noto: true }
    : { nome: "un posto della Sicilia", provincia: "", a: "in", noto: false };
}

function quadratino(t) {
  if (t.km === null || t.km === undefined) return "⬛";
  if (t.punti >= 750) return "🟩";
  if (t.punti >= 400) return "🟨";
  if (t.punti >= 150) return "🟧";
  return "🟥";
}

function testoCondivisione(s) {
  return `${titolo(s)}: ${numero(s.punti)} punti su ${numero(s.turni * 1000)}\n${s.tentativi.map(quadratino).join("")}`;
}

// ------------------------------------------------------------------ struttura della pagina

function costruisci() {
  radice.insertAdjacentHTML("beforeend", `
    <div class="paisi-sopra" data-sopra></div>
    <div class="scena" data-scena hidden role="region" aria-label="Partita in corso">
      <div class="scena-vista" data-vista></div>
      <div class="scena-barra">
        <button class="scena-esci" type="button" data-esci aria-label="Esci dalla partita" title="Esci">×</button>
        <span class="scena-turno" data-turno></span>
        <div class="scena-tempo" data-tempo role="timer" aria-label="Secondi rimasti">
          <span class="scena-tempo-barra"><span data-tempo-barra></span></span>
          <b data-secondi></b>
        </div>
        <span class="scena-punti"><b data-punti>0</b> punti</span>
      </div>
      <button class="scena-partenza" type="button" data-partenza>Torna al punto di partenza</button>
      <div class="scena-mappa" data-scatola>
        <div class="scena-mappa-tela" data-mappa></div>
        <div class="scena-mappa-comandi">
          <button class="bottone" type="button" data-indovina disabled>Tocca la mappa dove pensi di essere</button>
          <button class="bottone secondario scena-chiudi" type="button" data-chiudi-mappa>Guardati ancora intorno</button>
        </div>
      </div>
      <button class="bottone scena-apri" type="button" data-apri-mappa>Apri la mappa</button>
      <div class="scena-risposta" data-risposta hidden></div>
      <div class="scena-attesa" data-attesa hidden><p data-attesa-testo>Un momento…</p></div>
      <div class="scena-guasto" data-guasto hidden></div>
      <p class="visivamente-nascosto" aria-live="polite" data-annuncio></p>
    </div>
    <div class="paisi-sotto" data-sotto></div>`);
  for (const nome of ["sopra", "scena", "vista", "turno", "tempo", "secondi", "punti", "scatola", "mappa", "risposta", "attesa", "guasto", "annuncio", "sotto"]) {
    el[nome] = radice.querySelector(`[data-${nome}]`);
  }
  el.barra = radice.querySelector("[data-tempo-barra]");
  el.attesaTesto = radice.querySelector("[data-attesa-testo]");
  el.intro = radice.querySelector("[data-intro]");
  el.indovina = radice.querySelector("[data-indovina]");
  el.indovina.addEventListener("click", () => indovina(false));
  radice.querySelector("[data-apri-mappa]").addEventListener("click", () => el.scena.classList.add("mappa-aperta"));
  radice.querySelector("[data-chiudi-mappa]").addEventListener("click", () => el.scena.classList.remove("mappa-aperta"));
  radice.querySelector("[data-partenza]").addEventListener("click", () => motore?.tornaAllaPartenza());
  radice.querySelector("[data-esci]").addEventListener("click", esci);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && el.scena.classList.contains("gioco") && segno && !e.target.closest?.("input, textarea, button, a")) {
      e.preventDefault();
      indovina(false);
    }
  });
}

function scena(stato) {
  const s = el.scena;
  s.hidden = stato === null;
  s.classList.remove("gioco", "risposta", "fine", "mappa-aperta");
  if (stato) s.classList.add(stato);
  document.documentElement.classList.toggle("in-scena", stato === "gioco" || stato === "risposta");
  el.risposta.hidden = stato !== "risposta";
  el.guasto.hidden = true;
}

function attesa(attiva, testo = "Un momento…") {
  el.attesa.hidden = !attiva;
  el.attesaTesto.textContent = testo;
}

function annuncia(testo) {
  el.annuncio.textContent = "";
  setTimeout(() => {
    el.annuncio.textContent = testo;
  }, 50);
}

function aggiornaBottone() {
  el.indovina.disabled = !segno;
  el.indovina.textContent = segno ? "Sugnu ccà" : "Tocca la mappa dove pensi di essere";
  el.scena.classList.toggle("con-segno", Boolean(segno));
}

// ------------------------------------------------------------------ avvio

function pulisciVecchi() {
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (!k) continue;
      // il vecchio Paisi delle sagome e le partite di più di 40 giorni fa
      if (k.startsWith("unnisi.paisi.")) localStorage.removeItem(k);
      const m = k.match(/^maddiri\.paisi\.giorno\.(\d{4}-\d{2}-\d{2})$/);
      if (m && giorniTra(m[1], giorno) > 40) localStorage.removeItem(k);
      if (k.startsWith("maddiri.paisi.prova.") && !ANTEPRIMA) localStorage.removeItem(k);
    }
  } catch {
    /* memoria del browser non disponibile */
  }
}

/** Link per giocare con lo stesso nome su un altro dispositivo: ?nome=…&codice=… */
function importaCodice() {
  const parametri = new URLSearchParams(location.search);
  const nome = parametri.get("nome");
  const codice = parametri.get("codice");
  if (!nome || !codice) return;
  archivio.scrivi(CHIAVE_GIOCATORE, { nome: nome.slice(0, 18), chiave: codice.slice(0, 64) });
  avvisoCodice = `Da questo dispositivo giochi come ${nome.slice(0, 18)}.`;
  parametri.delete("nome");
  parametri.delete("codice");
  try {
    history.replaceState(null, "", `${location.pathname}${parametri.size ? `?${parametri}` : ""}`);
  } catch {
    /* indirizzo non modificabile: pazienza */
  }
}

async function avvia() {
  giorno = oggiRoma();
  const [conf, dati] = await Promise.all([carica("dati/paisi.json"), carica("dati/comuni.json")]);
  config = conf;
  comuni = new Map(dati.comuni.map((c) => [c.id, c]));
  pulisciVecchi();
  importaCodice();
  modo = new URLSearchParams(location.search).has("libera") ? "libera" : "giorno";
  costruisci();
  if (ANTEPRIMA) {
    api = (await import("./paisi-prova.js")).api;
  } else if (!config.chiave) {
    el.sopra.innerHTML = `<p class="avviso">${escape(config.nome)} sta per arrivare: torna tra poco. Intanto puoi giocare a <a href="${indirizzo("quannu/")}">Quannu fu?</a> o fare il <a href="${indirizzo("comuparri/")}">quiz</a>.</p>`;
    console.warn("Manca google_chiave in contenuti/sito.toml (vedi il README).");
    return;
  } else {
    api = apiServer;
  }
  // «Indietro» dopo essere passati alle partite libere senza cambiare pagina
  window.addEventListener("popstate", () => {
    if (new URLSearchParams(location.search).has("libera") !== (modo === "libera")) location.reload();
  });
  await mostraInizio();
}

async function preparaMotore() {
  if (motore) return motore;
  const modulo = ANTEPRIMA ? await import("./paisi-prova.js") : await import("./paisi-google.js");
  motore = await modulo.creaMotore({
    config,
    vista: el.vista,
    mappa: el.mappa,
    alSegno: (punto) => {
      segno = punto;
      aggiornaBottone();
    },
    alProblema: () => {
      console.warn("Google Maps ha rifiutato la richiesta: chiave non valida per questo indirizzo o limite del giorno raggiunto (vedi Google Cloud).");
      guasto(new ErroreApi("Google Maps per ora non risponde a questo sito. Riprova più tardi; se ancora non va, domani.", 0, "google"));
    },
  });
  el.scena.classList.toggle("anteprima", motore.nome === "prova");
  return motore;
}

async function mostraInizio() {
  scena(null);
  el.intro.hidden = false;
  fermaContatore?.();
  fermaContatore = null;
  const salvata = archivio.leggi(modo === "giorno" ? chiaveGiorno(giorno) : CHIAVE_LIBERA, null);
  if (salvata?.id) {
    try {
      const s = await api.stato(salvata.id);
      partita = s;
      if (s.finita && modo === "giorno") return mostraFine(s, { appena: false });
      if (!s.finita) return mostraRipresa(s);
    } catch (errore) {
      // la partita si dimentica solo se è il server del gioco a dire che non c'è più
      if (errore.stato === 404 && errore.dalServer !== false) archivio.togli(modo === "giorno" ? chiaveGiorno(giorno) : CHIAVE_LIBERA);
      else if (modo === "giorno" && salvata.finita) return mostraFine(salvata, { appena: false, senzaRete: true });
    }
  }
  partita = null;
  const giocatore = archivio.leggi(CHIAVE_GIOCATORE, null);
  el.sopra.innerHTML = `
    <div class="paisi-avvio">
      <p class="paisi-avvio-titolo"><b>${escape(titolo(null))}</b> <span class="nota">${modo === "libera" ? "posti a caso, fuori classifica" : escape(dataLeggibile(giorno))}</span></p>
      ${avvisoCodice ? `<p class="messaggio ok">${escape(avvisoCodice)}</p>` : ""}
      <button class="bottone grande" type="button" data-gioca>${modo === "libera" ? "Gioca una partita libera" : "Gioca"}</button>
      <p class="messaggio errore" data-errore role="alert"></p>
      <p class="nota">${ANTEPRIMA ? "Anteprima: si gioca con le foto di Quannu fu?, senza Street View." : `Premendo «Gioca» si caricano Google Maps e Street View (<a href="${indirizzo("info/")}#privacy">privacy</a>).`}
      ${giocatore && modo === "giorno" ? ` Giochi come <b>${escape(giocatore.nome)}</b>: il risultato entra da solo in classifica.` : ""}</p>
      <p class="paisi-cambio">${modo === "libera" ? `<a href="${escape(location.pathname)}" data-cambia="giorno">Torna alla partita del giorno</a>` : `<a href="?libera" data-cambia="libera">Partita libera</a>: posti a caso, quante volte vuoi`}</p>
    </div>`;
  el.sopra.querySelector("[data-gioca]").addEventListener("click", nuovaPartita);
  collegaCambio(el.sopra);
  el.sotto.innerHTML = "";
  if (modo === "giorno") classificaIniziale(el.sotto);
}

function mostraRipresa(s) {
  el.sopra.innerHTML = `
    <div class="paisi-avvio">
      <p class="paisi-avvio-titolo"><b>${escape(titolo(s))}</b> <span class="nota">partita in corso: posto ${Math.min(s.turno, s.turni)} di ${s.turni}, ${numero(s.punti)} punti</span></p>
      <button class="bottone grande" type="button" data-riprendi>Riprendi la partita</button>
      <p class="messaggio errore" data-errore role="alert"></p>
      <p class="nota">Il tempo del posto che stavi guardando è andato avanti anche mentre eri via.</p>
    </div>`;
  el.sopra.querySelector("[data-riprendi]").addEventListener("click", async (e) => {
    const bottone = e.currentTarget;
    bottone.disabled = true;
    try {
      await preparaMotore();
      await giocaTurno();
    } catch (errore) {
      mostraErroreAvvio(errore);
    }
  });
  el.sotto.innerHTML = "";
}

/** Quando qui non si può giocare, si propone subito qualcos'altro. */
function altriGiochiHtml(codice) {
  const altri = (config.altri || []).map(([percorso, nome]) => `<a class="bottone secondario" href="${indirizzo(percorso)}">${escape(nome)}</a>`);
  if (codice === "pieno-libere") altri.unshift(`<a class="bottone" href="${escape(location.pathname)}">Partita del giorno</a>`);
  return altri.length ? `<div class="bottoni paisi-altri" data-altri>${altri.join("")}</div>` : "";
}

function mostraErroreAvvio(errore) {
  console.error(errore);
  scena(null);
  attesa(false);
  if (el.sopra.querySelector(".paisi-avvio")) el.intro.hidden = false;
  const testo = errore instanceof ErroreApi ? errore.message : "Google Maps non si carica. Ricarica la pagina; se ancora non va, riprova più tardi.";
  const posto = el.sopra.querySelector("[data-errore]");
  if (posto) posto.textContent = testo;
  else el.sopra.insertAdjacentHTML("beforeend", `<p class="messaggio errore" role="alert">${escape(testo)}</p>`);
  el.sopra.querySelector("[data-altri]")?.remove();
  if (!(errore instanceof ErroreApi) || ["pieno", "pieno-libere", "google", "server"].includes(errore.codice)) {
    (posto || el.sopra.querySelector(".messaggio.errore")).insertAdjacentHTML("afterend", altriGiochiHtml(errore.codice));
  }
  el.sopra.querySelectorAll("button").forEach((b) => {
    b.disabled = false;
  });
}

let inSospeso = null; // partita creata che non è ancora cominciata (Google o la rete si sono fermati)
const createQui = new Set(); // le partite nate in questa pagina: il loro caricamento di Street View è già contato

/** Crea una partita e la fa cominciare. Se l'ultima creata non era partita, riprova con quella. */
async function comincia() {
  // prima la partita, poi Google: se per oggi le partite sono finite, Google non si carica nemmeno
  const giocatore = modo === "giorno" ? archivio.leggi(CHIAVE_GIOCATORE, null) : null;
  // Street View già pronto nella pagina: per Google un'altra partita non è un altro caricamento
  const s = inSospeso?.modo === modo ? inSospeso : await api.crea(modo, giocatore, Boolean(motore?.caricato?.()));
  inSospeso = s;
  if (!s.ripresa) createQui.add(s.id);
  partita = s;
  salva(s);
  if (!s.finita) {
    await preparaMotore();
    await giocaTurno();
  }
  inSospeso = null;
  if (s.finita) await mostraFine(s, { appena: false });
}

async function nuovaPartita(evento) {
  const bottone = evento.currentTarget;
  bottone.disabled = true;
  bottone.textContent = "Un momento…";
  try {
    await comincia();
  } catch (errore) {
    bottone.textContent = modo === "libera" ? "Gioca una partita libera" : "Gioca";
    mostraErroreAvvio(errore);
  }
}

/**
 * Dalla partita del giorno a quelle libere, e viceversa, senza cambiare pagina quando Street View è già
 * caricato: si comincia subito, e a Google risulta un caricamento solo.
 */
function collegaCambio(contenitore) {
  contenitore.querySelector("[data-cambia]")?.addEventListener("click", async (e) => {
    if (!motore || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return; // un link come gli altri
    e.preventDefault();
    modo = e.currentTarget.dataset.cambia;
    const gioca = e.currentTarget.hasAttribute("data-subito");
    try {
      history.pushState(null, "", modo === "libera" ? "?libera" : location.pathname);
    } catch {
      /* in qualche anteprima l'indirizzo non si può cambiare */
    }
    try {
      await mostraInizio();
      radice.scrollIntoView({ block: "start" });
      if (gioca) el.sopra.querySelector("[data-gioca], [data-riprendi]")?.click();
    } catch (errore) {
      mostraErroreAvvio(errore);
    }
  });
}

function salva(s) {
  const riassunto = {
    id: s.id, giorno: s.giorno, modo: s.modo, numero: s.numero, turni: s.turni, punti: s.punti, finita: s.finita,
    tentativi: s.tentativi.map((t) => ({
      turno: t.turno, km: t.km, punti: t.punti, vero: t.vero && { comune: t.vero.comune, localita: t.vero.localita ?? null },
    })),
  };
  const precedente = archivio.leggi(s.modo === "giorno" ? chiaveGiorno(s.giorno) : CHIAVE_LIBERA, null);
  if (precedente?.id === s.id && precedente.classifica) riassunto.classifica = precedente.classifica;
  archivio.scrivi(s.modo === "giorno" ? chiaveGiorno(s.giorno) : CHIAVE_LIBERA, riassunto);
}

function aggiorna(s) {
  partita = s;
  el.punti.textContent = numero(s.punti);
  salva(s);
}

// ------------------------------------------------------------------ un turno

function fermaTimer() {
  clearInterval(timer);
  timer = null;
}

function avviaTimer(ms, alloScadere) {
  fermaTimer();
  const totale = config.secondi * 1000;
  const fine = Date.now() + ms;
  let avvisato = ms <= 10000;
  const passo = () => {
    const resto = Math.max(0, fine - Date.now());
    el.secondi.textContent = String(Math.ceil(resto / 1000));
    el.barra.style.transform = `scaleX(${resto / totale})`;
    el.tempo.classList.toggle("poco", resto <= 10000);
    if (!avvisato && resto <= 10000) {
      avvisato = true;
      annuncia("Mancano dieci secondi.");
    }
    if (resto <= 0) {
      fermaTimer();
      alloScadere();
    }
  };
  passo();
  timer = setInterval(passo, 100);
}

async function giocaTurno() {
  el.intro.hidden = true;
  scena("gioco");
  attesa(true, partita?.tentativi?.length ? "Ti porto nel prossimo posto…" : "Ti porto nel primo posto…");
  // partita cominciata in un'altra pagina (o prima di ricaricare): qui Street View si carica un'altra volta
  const ripresa = !createQui.has(partita.id) && !motore.caricato?.();
  createQui.add(partita.id);
  let s = await riprova(() => api.turno(partita.id, ripresa));
  if (s.corrente?.scaduto) s = await riprova(() => api.turno(partita.id)); // registra lo zero e prosegue
  const ricevuto = Date.now();
  aggiorna(s);
  if (s.scaduto) {
    attesa(false);
    return mostraRisposta(s.tentativi.find((t) => t.turno === s.scaduto), { via: true });
  }
  if (s.finita || !s.corrente) return mostraFine(s, { appena: true });
  const c = s.corrente;
  segno = null;
  aggiornaBottone();
  motore.preparaMappa();
  el.turno.innerHTML = `Posto <b>${c.turno}</b> di ${s.turni}`;
  el.secondi.textContent = String(Math.ceil(c.restanoMs / 1000));
  el.barra.style.transform = `scaleX(${c.restanoMs / (config.secondi * 1000)})`;
  try {
    await motore.mostraLuogo(c);
  } catch (errore) {
    console.warn(errore);
    annuncia("Questo posto non si carica bene: metti comunque un segno sulla mappa.");
  }
  attesa(false);
  // il tempo parte quando l'immagine c'è; il server concede 10 secondi di margine per il caricamento,
  // così se l'immagine ci mette troppo si accorcia il tempo e la risposta arriva comunque in tempo
  const caricamento = Date.now() - ricevuto;
  avviaTimer(Math.max(1000, Math.min(config.secondi * 1000, c.restanoMs + 8000 - caricamento)), () => indovina(true));
}

async function indovina(scaduto) {
  if (inviando || !partita?.corrente) return;
  if (!scaduto && !segno) return;
  inviando = true;
  fermaTimer();
  motore.blocca();
  const turno = partita.corrente.turno;
  const punto = segno;
  el.indovina.disabled = true;
  try {
    const s = await riprova(() => api.tentativo(partita.id, turno, punto));
    aggiorna(s);
    mostraRisposta(s.tentativi.find((t) => t.turno === turno), { scaduto: scaduto && !punto });
  } catch (errore) {
    guasto(errore, () => indovina(scaduto));
  } finally {
    inviando = false;
  }
}

function mostraRisposta(t, { scaduto = false, via = false } = {}) {
  scena("risposta");
  const segnoTuo = t.lat !== null && t.lat !== undefined ? { lat: t.lat, lng: t.lng } : null;
  motore.mostraRisposta({ segno: segnoTuo, vero: t.vero });
  const { nome, provincia, a, noto } = nomeComune(t.vero.comune);
  // la frazione o la borgata, se il posto non è nel paese principale del comune
  const localita = noto ? t.vero.localita : null;
  const ultimo = t.turno >= partita.turni || partita.finita;
  const commento = segnoTuo
    ? `Il tuo segno era a <b>${distanza(t.km)}</b>.`
    : via ? "Il tempo è scaduto mentre eri via." : scaduto ? "Il tempo è scaduto prima del segno." : "Nessun segno sulla mappa.";
  el.risposta.innerHTML = `
    <div class="risposta-testo">
      <p class="risposta-turno">Posto ${t.turno} di ${partita.turni}, totale ${numero(partita.punti)} punti</p>
      <p class="risposta-luogo">${localita
        ? `Eri dalle parti di <b>${escape(localita)}</b>, nel comune di <b>${escape(nome)}</b>`
        : `Eri ${a} <b>${escape(nome)}</b>`}${provincia ? ` <span class="nota">(${escape(provincia)})</span>` : ""}</p>
      <p class="risposta-distanza">${commento}</p>
      <p class="risposta-punti"><b>${numero(t.punti)}</b> punti</p>
      <div class="risposta-barra" aria-hidden="true"><span style="width:${(100 * t.punti) / 1000}%"></span></div>
      <p class="risposta-legenda"><span class="pallino segno"></span>il tuo segno <span class="pallino vero"></span>il posto vero</p>
    </div>
    <button class="bottone" type="button" data-prossimo>${ultimo ? "Vedi com'è andata" : "Prossimo posto"}</button>`;
  const bottone = el.risposta.querySelector("[data-prossimo]");
  bottone.addEventListener("click", async () => {
    bottone.disabled = true;
    try {
      if (ultimo) await mostraFine(partita, { appena: true });
      else await giocaTurno();
    } catch (errore) {
      guasto(errore, ultimo ? () => mostraFine(partita, { appena: true }) : giocaTurno);
    }
  });
  bottone.focus({ preventScroll: true });
  annuncia(`${localita ? `Eri dalle parti di ${localita}, nel comune di ${nome}` : `Eri ${a} ${nome}`}. ${t.punti} punti.`);
}

/** Problema durante la partita: messaggio sopra la scena, con «Riprova» se ha senso. */
function guasto(errore, rifai) {
  console.error(errore);
  fermaTimer();
  attesa(false);
  el.guasto.hidden = false;
  el.guasto.innerHTML = `
    <div class="scena-guasto-scheda" role="alert">
      <p>${escape(errore instanceof ErroreApi ? errore.message : "Qualcosa non ha funzionato.")}</p>
      <div class="bottoni">
        ${rifai ? `<button class="bottone" type="button" data-rifai>Riprova</button>` : ""}
        <button class="bottone secondario" type="button" data-esci-guasto>Esci</button>
      </div>
    </div>`;
  el.guasto.querySelector("[data-rifai]")?.addEventListener("click", async () => {
    el.guasto.hidden = true;
    try {
      await rifai();
    } catch (ancora) {
      guasto(ancora, rifai); // non va nemmeno stavolta: il messaggio torna, invece di restare in attesa per sempre
    }
  });
  el.guasto.querySelector("[data-esci-guasto]").addEventListener("click", esci);
}

function esci() {
  fermaTimer();
  attesa(false);
  scena(null);
  mostraInizio().catch(mostraErroreAvvio);
}

// ------------------------------------------------------------------ fine partita

function aggiornaStatistiche(s) {
  if (s.modo === "libera") {
    const l = archivio.leggi(CHIAVE_LIBERE, { giocate: 0, totale: 0, migliore: 0, ultima: null });
    if (l.ultima === s.id) return;
    l.giocate += 1;
    l.totale += s.punti;
    l.migliore = Math.max(l.migliore, s.punti);
    l.ultima = s.id;
    archivio.scrivi(CHIAVE_LIBERE, l);
    return;
  }
  const st = archivio.leggi(CHIAVE_STATISTICHE, { giocate: 0, totale: 0, migliore: 0, serie: 0, serieMax: 0, ultimo: null });
  if (st.ultimo === s.giorno) return;
  const ieri = new Date(Date.parse(`${s.giorno}T12:00:00Z`) - 86400000).toISOString().slice(0, 10);
  st.giocate += 1;
  st.totale += s.punti;
  st.migliore = Math.max(st.migliore, s.punti);
  st.serie = st.ultimo === ieri ? st.serie + 1 : 1;
  st.serieMax = Math.max(st.serieMax, st.serie);
  st.ultimo = s.giorno;
  archivio.scrivi(CHIAVE_STATISTICHE, st);
}

function statisticheHtml(s) {
  if (s.modo === "libera") {
    const l = archivio.leggi(CHIAVE_LIBERE, { giocate: 0, totale: 0, migliore: 0 });
    return `<div class="statistiche">
      <div><b>${l.giocate}</b><span>partite libere</span></div>
      <div><b>${l.giocate ? numero(Math.round(l.totale / l.giocate)) : "–"}</b><span>punti in media</span></div>
      <div><b>${numero(l.migliore)}</b><span>record</span></div></div>`;
  }
  const st = archivio.leggi(CHIAVE_STATISTICHE, { giocate: 0, totale: 0, migliore: 0, serie: 0, serieMax: 0 });
  return `<div class="statistiche">
    <div><b>${st.giocate}</b><span>giocate</span></div>
    <div><b>${st.giocate ? numero(Math.round(st.totale / st.giocate)) : "–"}</b><span>punti in media</span></div>
    <div><b>${numero(st.migliore)}</b><span>record</span></div>
    <div><b>${st.serie}</b><span>giorni di fila</span></div></div>`;
}

async function mostraFine(s, { appena = false, senzaRete = false } = {}) {
  fermaTimer();
  attesa(false);
  partita = s;
  el.intro.hidden = true;
  if (s.finita && !senzaRete) aggiornaStatistiche(s);
  const libera = s.modo === "libera";
  const url = indirizzoPubblico("unnisi/");
  const testo = libera ? "" : testoCondivisione(s);
  const n = s.confronto?.partite || 0;
  const meglio = s.confronto?.peggiori || 0;
  const confronto = n < 1 ? ""
    : n < 2 ? "<p>Finora oggi hai giocato solo tu.</p>"
    : n < 20 ? `<p>Oggi hanno giocato in ${n}: hai fatto meglio di ${meglio === 0 ? "nessuno, per ora" : meglio === 1 ? "uno" : numero(meglio)}.</p>`
    : `<p>Hai fatto meglio ${ilPercento(meglio / n, "del")} di chi ha giocato oggi (${numero(n)} partite).</p>`;
  el.sopra.innerHTML = `
    <div class="paisi-fine">
      <h1 class="paisi-avvio-titolo"><b>${escape(titolo(s))}</b> <span class="nota">${libera ? "posti a caso, fuori classifica" : escape(dataLeggibile(s.giorno))}</span></h1>
      <p class="paisi-totale" tabindex="-1"><span class="paisi-totale-numero">${numero(s.punti)}</span> punti su ${numero(s.turni * 1000)}</p>
      ${confronto}
      ${libera ? "" : `<div data-mio-posto></div>
      <div class="bottoni">
        <a class="bottone" href="${escape(linkWhatsApp(testo, url))}" target="_blank" rel="noopener">Condividi su WhatsApp</a>
        <button type="button" class="bottone secondario" data-copia>Copia il risultato</button>
        <button type="button" class="bottone secondario" data-cartolina>Crea la cartolina</button>
      </div>
      <p class="messaggio ok" data-copiato role="status"></p>
      <div data-cartolina-posto></div>
      <section class="classifica" data-classifica hidden></section>`}
    </div>`;
  el.sopra.querySelector("[data-copia]")?.addEventListener("click", async () => {
    const esito = await condividi(testo, url);
    el.sopra.querySelector("[data-copiato]").textContent = ESITO_CONDIVISIONE[esito];
  });
  // niente isola sulla cartolina: i posti di oggi resterebbero svelati a chi non ha ancora giocato
  collegaCartolina(el.sopra.querySelector("[data-cartolina]"), el.sopra.querySelector("[data-cartolina-posto]"), () => ({
    gioco: config.nome,
    sottotitolo: numeroPartita(s) < 1 ? "Partita di prova" : `Partita n. ${numeroPartita(s)}`,
    risultato: `${numero(s.punti)} punti`,
    quadratini: s.tentativi.map((t) => (t.km === null || t.km === undefined ? "vuoto"
      : t.punti >= 750 ? "verde" : t.punti >= 400 ? "giallo" : t.punti >= 150 ? "arancio" : "rosso")),
    riga: config.motto ? `${config.motto}.` : "",
    indirizzo: url,
    nomeFile: `unnisi-${s.giorno}.png`,
  }));

  // la mappa con tutti i segni: subito se Google è già caricato, altrimenti a richiesta
  if (motore) {
    scena("fine");
    motore.mostraRiepilogo(s.tentativi);
  } else {
    scena(null);
  }
  const righe = s.tentativi.map((t) => {
    const { nome, provincia, noto } = t.vero ? nomeComune(t.vero.comune) : { nome: "?", provincia: "", noto: false };
    const localita = noto ? t.vero.localita : null;
    return `<li><span class="riepilogo-luogo"><span class="riepilogo-comune">${escape(nome)}${provincia ? ` <span class="nota">${escape(provincia)}</span>` : ""}</span>${
      localita ? `<span class="riepilogo-localita">${escape(localita)}</span>` : ""}</span>
      <span class="riepilogo-km">${t.km === null || t.km === undefined ? "senza segno" : distanza(t.km)}</span>
      <span class="riepilogo-punti">${numero(t.punti)}</span></li>`;
  }).join("");
  el.sotto.innerHTML = `
    ${motore || senzaRete ? "" : `<p><button class="bottone secondario" type="button" data-vedi-mappa>Guarda i tuoi segni sulla mappa</button></p>`}
    <ol class="paisi-riepilogo">${righe}</ol>
    <div class="paisi-ancora">
      ${libera
        ? `<p>Un'altra? Ogni partita libera ha posti nuovi.</p><div class="bottoni"><button class="bottone" type="button" data-altra>Gioca un'altra partita libera</button><a class="bottone secondario" href="${escape(location.pathname)}" data-cambia="giorno">Partita del giorno</a></div>`
        : `<p>Non ti bastano ${IN_LETTERE[s.turni] || s.turni} posti al giorno? Allenati con le partite libere: posti a caso, fuori classifica.</p><a class="bottone" href="?libera" data-cambia="libera" data-subito>Gioca una partita libera</a>`}
    </div>
    <h2>${libera ? "Le partite libere" : "Le tue partite"}</h2>
    ${statisticheHtml(s)}
    ${libera ? "" : `<p>Posti nuovi tra <span class="contatore" data-contatore></span>.</p>`}
    <p><a href="${indirizzo("comuparri/")}">Hai già fatto il quiz «Comu parri?»?</a></p>`;
  el.sotto.querySelector("[data-vedi-mappa]")?.addEventListener("click", async (e) => {
    const bottone = e.currentTarget; // dopo un await currentTarget non c'è più
    bottone.disabled = true;
    try {
      await preparaMotore();
      bottone.closest("p").remove();
      scena("fine");
      motore.mostraRiepilogo(s.tentativi);
    } catch (errore) {
      bottone.disabled = false;
      mostraErroreAvvio(errore);
    }
  });
  collegaCambio(el.sotto);
  el.sotto.querySelector("[data-altra]")?.addEventListener("click", async (e) => {
    const bottone = e.currentTarget;
    bottone.disabled = true;
    try {
      await comincia();
    } catch (errore) {
      bottone.disabled = false;
      mostraErroreAvvio(errore);
      if (motore) scena("fine"); // la mappa con i segni della partita appena finita
      el.sopra.scrollIntoView({ block: "start" }); // il messaggio è in cima, il pulsante in fondo
    }
  });
  if (appena) {
    // chi gioca con la tastiera o con un lettore di schermo riparte dal punteggio finale
    el.sopra.querySelector(".paisi-totale")?.focus({ preventScroll: true });
    radice.scrollIntoView({ block: "start", behavior: "auto" });
  }
  fermaContatore?.();
  const posto = el.sotto.querySelector("[data-contatore]");
  fermaContatore = posto ? contoAllaRovescia(posto, giorno) : null;
  if (!libera) await classificaFinale(s, { appena, senzaRete });
}

// ------------------------------------------------------------------ classifica

const stessoNome = (a, b) => Boolean(a && b) && chiaveDelNome(a) === chiaveDelNome(b);

/** Le tre classifiche: nome della scheda, righe, il dettaglio accanto al nome e la nota in fondo. */
function schede(c) {
  const mese = nomeDelMese(c.giorno);
  const prossimo = `${spostaData(`${c.giorno.slice(0, 7)}-28`, 4).slice(0, 7)}-01`;
  const scorso = c.meseScorso;
  const giorniGiocati = (n) => (n === 1 ? "1 giorno" : `${numero(n)} giorni`);
  return {
    oggi: {
      nome: "Oggi",
      righe: c.oggi,
      dettaglio: () => "",
      nota: c.partite
        ? `${numero(c.partite)} ${c.partite === 1 ? "partita giocata" : "partite giocate"} oggi${c.media !== null && c.media !== undefined ? `, in media ${numero(c.media)} punti` : ""}.`
        : "",
    },
    mese: {
      nome: mese[0].toUpperCase() + mese.slice(1),
      righe: c.mese,
      dettaglio: (r) => giorniGiocati(r.giorni),
      nota: `Si sommano i punti di ogni giorno. Il ${dataScritta(prossimo)} si ricomincia da zero.${
        scorso ? ` ${preposizioneA(nomeDelMese(scorso.mese)) === "ad" ? "Ad" : "A"} ${nomeDelMese(scorso.mese)} ha vinto <b>${escape(scorso.nome)}</b> con ${numero(scorso.punti)} punti in ${giorniGiocati(scorso.giorni)}.` : ""}`,
    },
    sempre: {
      nome: "Di sempre",
      righe: c.sempre,
      dettaglio: (r) => dataScritta(r.giorno, r.giorno.slice(0, 4) !== c.giorno.slice(0, 4)),
      nota: "Conta la partita migliore di ognuno.",
    },
  };
}

function righeClassifica({ righe, dettaglio }, mio, quante) {
  if (!righe?.length) return `<p class="nota">Ancora nessuno: il primo posto è libero.</p>`;
  const riga = (r, classe) => {
    const accanto = dettaglio(r);
    return `<li${classe ? ` class="${classe}"` : ""}><span class="posto">${r.posto ? numero(r.posto) : ""}</span><span class="nome"><span>${escape(r.nome)}</span>${accanto ? ` <small>${accanto}</small>` : ""}</span><span class="punti">${numero(r.punti)}</span></li>`;
  };
  const mostrate = righe.slice(0, quante);
  // chi è più in basso vede comunque la sua riga, staccata dalle altre
  const fuori = mio?.posto && !mostrate.some((r) => stessoNome(r.nome, mio.nome));
  return `<ol class="classifica-elenco">${mostrate.map((r) => riga(r, stessoNome(r.nome, mio?.nome) ? "mio" : "")).join("")}${fuori ? riga(mio, "mio staccata") : ""}</ol>`;
}

/**
 * Disegna in `posto` la classifica con le tre schede. `mia` è la posizione data dal server (o solo il nome):
 * il proprio posto compare nelle schede e la propria riga è colorata.
 */
function disegnaClassifica(posto, c, { mia = null, quante = 10, iniziale = "oggi" } = {}) {
  const tutte = schede(c);
  let aperte = quante;
  const mio = (id) => {
    if (!mia) return null;
    const dato = id === "oggi" ? mia : mia[id];
    if (dato?.posto) return { ...dato, nome: mia.nome };
    return tutte[id].righe?.find((r) => stessoNome(r.nome, mia.nome)) || { nome: mia.nome };
  };
  posto.innerHTML = `
    <h2>Classifica</h2>
    ${c.esempio ? `<p class="nota">Anteprima: classifica di esempio, con nomi inventati.</p>` : ""}
    <div class="classifica-schede" role="group" aria-label="Quale classifica">${Object.entries(tutte).map(([id, s]) => {
      const n = mio(id)?.posto;
      return `<button type="button" data-scheda="${id}">${n ? `<b>${numero(n)}°</b> ` : ""}${s.nome}</button>`;
    }).join("")}</div>
    <div data-righe></div>`;
  posto.hidden = false;
  const mostra = () => {
    const id = schedaClassifica || iniziale;
    const s = tutte[id];
    posto.querySelectorAll("[data-scheda]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.scheda === id)));
    posto.querySelector("[data-righe]").innerHTML = `${righeClassifica(s, mio(id), aperte)}
      ${(s.righe?.length || 0) > aperte ? `<p><button type="button" class="link-bottone" data-tutte>Mostra i primi ${numero(s.righe.length)}</button></p>` : ""}
      ${s.nota ? `<p class="nota">${s.nota}</p>` : ""}`;
    posto.querySelector("[data-tutte]")?.addEventListener("click", () => {
      aperte = Infinity;
      mostra();
      const prima = posto.querySelectorAll(".classifica-elenco li")[quante]; // il pulsante non c'è più: si riparte dalla prima riga nuova
      prima?.setAttribute("tabindex", "-1");
      prima?.focus({ preventScroll: true });
    });
  };
  posto.querySelectorAll("[data-scheda]").forEach((b) => b.addEventListener("click", () => {
    schedaClassifica = b.dataset.scheda;
    mostra();
  }));
  mostra();
}

/** La classifica sotto il pulsante «Gioca», prima di giocare. */
async function classificaIniziale(contenitore) {
  const sezione = document.createElement("section");
  sezione.className = "classifica";
  sezione.hidden = true;
  contenitore.append(sezione);
  try {
    const c = await api.classifica(giorno);
    if (!sezione.isConnected) return; // nel frattempo la pagina è cambiata
    const giocatore = archivio.leggi(CHIAVE_GIOCATORE, null);
    disegnaClassifica(sezione, c, {
      mia: giocatore && { nome: giocatore.nome },
      quante: 5,
      iniziale: !c.oggi.length && c.mese?.length ? "mese" : "oggi", // la mattina presto oggi non c'è ancora nessuno
    });
  } catch (errore) {
    console.warn("classifica non disponibile", errore);
  }
}

function linkAltroDispositivo(g) {
  const u = new URL(indirizzoPubblico("unnisi/"), location.href);
  u.searchParams.set("nome", g.nome);
  u.searchParams.set("codice", g.chiave);
  return u.href;
}

/** «Sei al 2° posto oggi, al 5° a dicembre e al 9° di sempre, come Turi.» */
function frasePosizione(p, g) {
  const mese = nomeDelMese(g);
  const dove = [[p, "oggi"], [p.mese, `${preposizioneA(mese)} ${mese}`], [p.sempre, "di sempre"]]
    .filter(([x]) => x?.posto)
    .map(([x, quando], i) => (i ? `al ${numero(x.posto)}° ${quando}` : `al <b>${numero(x.posto)}°\u00a0posto</b> ${quando}`));
  if (!dove.length) return `Sei in classifica come <b>${escape(p.nome)}</b>.`;
  const elenco = dove.length > 1 ? `${dove.slice(0, -1).join(", ")} e ${dove.at(-1)}` : dove[0];
  return `Sei ${elenco}, come <b>${escape(p.nome)}</b>.`;
}

async function classificaFinale(s, { appena, senzaRete }) {
  const sopra = el.sopra.querySelector("[data-mio-posto]");
  const posto = el.sopra.querySelector("[data-classifica]");
  if (!sopra || !posto) return;
  schedaClassifica = null; // si parte da quella di oggi, anche se prima di giocare ne guardava un'altra
  const salvata = archivio.leggi(chiaveGiorno(s.giorno), {});
  const giocatore = archivio.leggi(CHIAVE_GIOCATORE, null);
  const classifica = senzaRete ? null : s.classifica; // nella partita salvata nel browser «classifica» è solo il nome

  const iscritto = (p, gia, elenco) => {
    const g = archivio.leggi(CHIAVE_GIOCATORE, null);
    archivio.scrivi(chiaveGiorno(s.giorno), { ...archivio.leggi(chiaveGiorno(s.giorno), {}), classifica: { nome: p.nome, gia } });
    sopra.innerHTML = `<p class="classifica-mia" tabindex="-1">${gia && p.punti !== undefined ? `Con il nome <b>${escape(p.nome)}</b> oggi avevi già giocato: in classifica conta la prima partita, da ${numero(p.punti)} punti. ` : ""}${frasePosizione(p, s.giorno)}</p>`;
    if (elenco) disegnaClassifica(posto, elenco, { mia: p });
    if (!g || ANTEPRIMA) return;
    posto.hidden = false;
    posto.insertAdjacentHTML("beforeend", `<p class="nota">Vuoi giocare come ${escape(g.nome)} anche su un altro telefono o computer? <button type="button" class="link-bottone" data-link-nome>Copia il link del tuo nome</button> e aprilo lì. Non darlo ad altri: chi ce l'ha può giocare col tuo nome.</p><p class="messaggio ok" data-link-copiato role="status"></p>`);
    posto.querySelector("[data-link-nome]").addEventListener("click", async () => {
      const esito = await condividi(`Il mio nome su ${config.nome}`, linkAltroDispositivo(g));
      posto.querySelector("[data-link-copiato]").textContent = esito === "copiato" ? "Link copiato." : ESITO_CONDIVISIONE[esito];
    });
  };

  // già in classifica (partita col nome, o iscritta prima di ricaricare la pagina)
  if (s.posizione) return iscritto(s.posizione, salvata.classifica?.gia, classifica);
  // senza rete si sa solo il nome: il posto intanto può essere cambiato
  if (salvata.classifica && !classifica) return iscritto({ nome: salvata.classifica.nome }, salvata.classifica.gia);
  // c'è un nome salvato ma la partita è cominciata senza (per esempio il nome è arrivato col link)
  if (giocatore && appena) {
    try {
      const r = await api.iscrivi(s.id, giocatore.nome, giocatore.chiave);
      return iscritto(r.posizione || { nome: r.nome }, r.gia, r.classifica);
    } catch (errore) {
      console.warn(errore); // il nome non vale più su questo browser: si chiede di nuovo
    }
  }
  sopra.innerHTML = `
    <form class="iscrizione" data-iscrizione novalidate>
      ${s.possibile ? `<p class="iscrizione-posto">Nella classifica di oggi saresti al <b>${numero(s.possibile)}°\u00a0posto</b>.</p>` : ""}
      <label for="nome-classifica">Scegli un nome ed entra in classifica</label>
      <div class="iscrizione-riga">
        <input id="nome-classifica" name="nome" type="text" maxlength="18" autocomplete="nickname" spellcheck="false" placeholder="per esempio Turi_PA" value="${escape(giocatore?.nome || "")}">
        <button class="bottone" type="submit">Entra</button>
      </div>
      <p class="messaggio errore" data-messaggio-nome role="status"></p>
      <p class="nota">Niente registrazione: il nome resta legato a questo browser. Scegli un soprannome, non il tuo nome e cognome veri.</p>
    </form>`;
  const form = sopra.querySelector("[data-iscrizione]");
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const nome = form.nome.value.trim();
    const messaggio = form.querySelector("[data-messaggio-nome]");
    const bottone = form.querySelector("button");
    if (nome.length < 3) {
      messaggio.textContent = "Il nome deve avere almeno tre caratteri.";
      form.nome.focus();
      return;
    }
    bottone.disabled = true;
    messaggio.textContent = "";
    try {
      const g = archivio.leggi(CHIAVE_GIOCATORE, null);
      const chiave = stessoNome(g?.nome, nome) ? g.chiave : null;
      const r = await api.iscrivi(s.id, nome, chiave);
      archivio.scrivi(CHIAVE_GIOCATORE, { nome: r.nome, chiave: r.chiave || chiave });
      iscritto(r.posizione || { nome: r.nome }, r.gia, r.classifica);
      sopra.querySelector(".classifica-mia").focus({ preventScroll: true }); // il modulo non c'è più
    } catch (errore) {
      messaggio.textContent = errore.message || "Non riesco a salvare il nome: riprova.";
      bottone.disabled = false;
    }
  });
  if (classifica) disegnaClassifica(posto, classifica);
}

avvia().catch((errore) => {
  console.error(errore);
  radice.insertAdjacentHTML("beforeend", `<p class="avviso">Non riesco a caricare il gioco. Ricarica la pagina tra poco.</p>`);
});
