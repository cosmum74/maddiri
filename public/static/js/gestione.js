// Pagina riservata: le proposte di «Cunta puru tu» da approvare o scartare, e i nomi della classifica di Unni si?.
// La parola segreta resta solo in questa scheda del browser (sessionStorage) e si perde chiudendola.
import { carica, escape, ilGiorno, indirizzo, numero } from "./base.js";
import { dataScritta } from "./delgiorno.js";

const radice = document.querySelector("[data-gestione]");
const CHIAVE = "maddiri.gestione";
const STATI = [
  ["attesa", "Da leggere"],
  ["approvato", "Pubblicate"],
  ["scartato", "Scartate"],
  ["classifica", "Classifica"],
];
let segreto = "";
let stato = "attesa";
let nomi = new Map();

function leggiSegreto() {
  try {
    return sessionStorage.getItem(CHIAVE) || "";
  } catch {
    return "";
  }
}

function salvaSegreto(valore) {
  try {
    if (valore) sessionStorage.setItem(CHIAVE, valore);
    else sessionStorage.removeItem(CHIAVE);
  } catch {
    /* niente memoria di sessione: si chiederà di nuovo */
  }
}

async function chiama(percorso, opzioni = {}) {
  let r;
  try {
    r = await fetch(indirizzo(percorso), {
      ...opzioni,
      // codificata: nelle intestazioni HTTP accenti, apostrofi «curvi» e simili non sono ammessi
      headers: { accept: "application/json", authorization: `Bearer ${encodeURIComponent(segreto)}`, ...(opzioni.body ? { "content-type": "application/json" } : {}) },
    });
  } catch {
    throw new Error("Non riesco a collegarmi al sito: controlla la connessione e riprova."); // il messaggio del browser è in inglese
  }
  const corpo = await r.json().catch(() => ({}));
  if (!r.ok) {
    const errore = new Error(corpo.messaggio || `Errore ${r.status}`);
    errore.stato = r.status;
    throw errore;
  }
  return corpo;
}

const azioni = {
  attesa: [["approvato", "Pubblica", ""], ["scartato", "Scarta", " secondario"]],
  approvato: [["attesa", "Togli dal sito", " secondario"]],
  scartato: [["attesa", "Rimetti da leggere", " secondario"]],
};

async function mostra() {
  const posto = radice.querySelector("[data-elenco]");
  posto.hidden = false;
  posto.innerHTML = `<p class="nota">Sto caricando…</p>`;
  const schede = STATI.map(([id, nome]) => `<button type="button" class="gestione-scheda" data-stato="${id}" aria-pressed="${id === stato}">${nome}</button>`).join("");
  let dati;
  try {
    dati = await chiama(`api/gestione?stato=${stato}`);
  } catch (errore) {
    // parola sbagliata, troppi tentativi o parola non ancora impostata: si torna al modulo, con il motivo
    if ([401, 429, 503].includes(errore.stato)) return esci(errore.message);
    posto.innerHTML = `<p class="avviso">${escape(errore.message || "Non riesco a collegarmi: riprova tra poco.")}</p>
      <p><button type="button" class="link-bottone" data-esci>Esci</button></p>`;
    posto.querySelector("[data-esci]").addEventListener("click", () => esci(""));
    return;
  }
  const elenco = dati.contributi || [];
  const voce = (c) => `
    <li class="gestione-voce" data-id="${escape(c.id)}">
      <p class="gestione-tipo">${c.tipo === "parola" ? "Parola" : "Proverbio o modo di dire"}, ${escape(dataScritta(c.giorno, true))}${c.comune ? `, ${escape(nomi.get(c.comune) || c.comune)}` : ""}</p>
      <p class="cunta-testo" lang="scn">${escape(c.testo)}</p>
      <p>${escape(c.significato)}</p>
      <p class="bottoni">${azioni[stato].map(([verso, testo, classe]) => `<button type="button" class="bottone${classe}" data-verso="${verso}">${testo}</button>`).join("")}</p>
    </li>`;
  posto.innerHTML = `
    <div class="gestione-schede" role="group" aria-label="Cosa vuoi vedere">${schede}</div>
    ${stato === "classifica" ? elencoNomi(dati) : elenco.length ? `<ul class="gestione-elenco">${elenco.map(voce).join("")}</ul>` : `<p class="nota">Nessuna proposta qui.</p>`}
    ${stato === "scartato" ? `<p class="nota">Le proposte scartate si cancellano da sole dopo un mese.</p>` : ""}
    <p><button type="button" class="link-bottone" data-esci>Esci</button></p>`;
  posto.querySelectorAll("[data-stato]").forEach((b) => b.addEventListener("click", () => {
    stato = b.dataset.stato;
    mostra();
  }));
  posto.querySelector("[data-esci]").addEventListener("click", () => esci(""));
  collegaNomi(posto);
  posto.querySelectorAll("[data-verso]").forEach((b) => b.addEventListener("click", async () => {
    const riga = b.closest("[data-id]");
    riga.querySelectorAll("button").forEach((x) => (x.disabled = true));
    try {
      await chiama("api/gestione", { method: "POST", body: JSON.stringify({ id: riga.dataset.id, stato: b.dataset.verso }) });
      riga.remove();
      if (!posto.querySelector("[data-id]")) mostra();
    } catch (errore) {
      riga.querySelectorAll("button").forEach((x) => (x.disabled = false));
      riga.querySelector(".messaggio")?.remove();
      riga.insertAdjacentHTML("beforeend", `<p class="messaggio errore" role="alert">${escape(errore.message)}</p>`);
    }
  }));
}

/** I nomi della classifica di Unni si?, da togliere se sono offensivi. */
function elencoNomi({ presenti = [], tolti = [] }) {
  const riga = (n) => `
    <li class="gestione-voce" data-nome="${escape(n.chiave)}">
      <p class="cunta-testo">${escape(n.nome)}</p>
      <p class="nota">${n.giorni === 1 ? "Un giorno" : `${numero(n.giorni)} giorni`} in classifica negli ultimi sette, l'ultimo ${escape(ilGiorno(dataScritta(n.ultimo)))}. Record: ${numero(n.record)} punti.</p>
      <p class="bottoni"><button type="button" class="bottone secondario" data-azione="togli">Togli dalla classifica</button></p>
    </li>`;
  const rigaTolto = (n) => `
    <li class="gestione-voce" data-nome="${escape(n.chiave)}">
      <p class="cunta-testo">${escape(n.nome)}</p>
      <p class="bottoni"><button type="button" class="bottone secondario" data-azione="libera">Rendi il nome disponibile</button></p>
    </li>`;
  return `
    <p>I nomi in classifica a Unni si? negli ultimi sette giorni. Se ne togli uno sparisce da tutte le classifiche (per qualche visitatore ci vuole fino a un quarto d'ora), e chi lo usava deve sceglierne un altro.</p>
    ${presenti.length ? `<ul class="gestione-elenco">${presenti.map(riga).join("")}</ul>` : `<p class="nota">Nessun nome in classifica.</p>`}
    ${tolti.length ? `<h2>Nomi tolti</h2><ul class="gestione-elenco">${tolti.map(rigaTolto).join("")}</ul>` : ""}`;
}

function collegaNomi(posto) {
  posto.querySelectorAll("[data-azione]").forEach((b) => b.addEventListener("click", async () => {
    // togliere un nome cancella i suoi punti e non si può annullare: si chiede conferma con un secondo tocco
    if (b.dataset.azione === "togli" && b.dataset.sicuro !== "1") {
      b.dataset.sicuro = "1";
      b.textContent = "Sicuro? Tocca di nuovo per toglierlo";
      return;
    }
    const riga = b.closest("[data-nome]");
    b.disabled = true;
    try {
      await chiama("api/gestione", { method: "POST", body: JSON.stringify({ nome: riga.dataset.nome, azione: b.dataset.azione }) });
      mostra();
    } catch (errore) {
      b.disabled = false;
      riga.querySelector(".messaggio")?.remove();
      riga.insertAdjacentHTML("beforeend", `<p class="messaggio errore" role="alert">${escape(errore.message)}</p>`);
    }
  }));
}

function esci(messaggio) {
  segreto = "";
  salvaSegreto("");
  radice.querySelector("[data-elenco]").hidden = true;
  const accesso = radice.querySelector("[data-accesso]");
  accesso.hidden = false;
  accesso.querySelector("[data-esito]").textContent = messaggio;
  accesso.querySelector("[data-esito]").className = messaggio ? "messaggio errore" : "messaggio";
}

async function avvia() {
  const accesso = radice.querySelector("[data-accesso]");
  accesso.addEventListener("submit", (e) => {
    e.preventDefault();
    segreto = accesso.segreto.value;
    if (!segreto) return;
    salvaSegreto(segreto);
    accesso.reset();
    accesso.hidden = true;
    mostra();
  });
  // i nomi dei comuni servono solo a scriverli per intero: se non arrivano si vede il codice
  await carica("dati/comuni.json").then((d) => {
    nomi = new Map(d.comuni.map((c) => [c.id, c.nome]));
  }).catch(() => {});
  if (segreto) return; // nel frattempo è già entrato
  segreto = leggiSegreto();
  if (segreto) {
    accesso.hidden = true;
    mostra();
  }
}

if (radice) avvia().catch((errore) => console.error(errore));
