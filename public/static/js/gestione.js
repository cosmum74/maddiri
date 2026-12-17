// Pagina riservata: le proposte di «Cunta puru tu» da approvare o scartare.
// La parola segreta resta solo in questa scheda del browser (sessionStorage) e si perde chiudendola.
import { carica, escape, indirizzo } from "./base.js";
import { dataScritta } from "./delgiorno.js";

const radice = document.querySelector("[data-gestione]");
const CHIAVE = "maddiri.gestione";
const STATI = [
  ["attesa", "Da leggere"],
  ["approvato", "Pubblicate"],
  ["scartato", "Scartate"],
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
  const r = await fetch(indirizzo(percorso), {
    ...opzioni,
    // codificata: nelle intestazioni HTTP accenti, apostrofi «curvi» e simili non sono ammessi
    headers: { accept: "application/json", authorization: `Bearer ${encodeURIComponent(segreto)}`, ...(opzioni.body ? { "content-type": "application/json" } : {}) },
  });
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
  let elenco;
  try {
    elenco = (await chiama(`api/gestione?stato=${stato}`)).contributi;
  } catch (errore) {
    // parola sbagliata, troppi tentativi o parola non ancora impostata: si torna al modulo, con il motivo
    if ([401, 429, 503].includes(errore.stato)) return esci(errore.message);
    posto.innerHTML = `<p class="avviso">${escape(errore.message || "Non riesco a collegarmi: riprova tra poco.")}</p>
      <p><button type="button" class="link-bottone" data-esci>Esci</button></p>`;
    posto.querySelector("[data-esci]").addEventListener("click", () => esci(""));
    return;
  }
  const voce = (c) => `
    <li class="gestione-voce" data-id="${escape(c.id)}">
      <p class="gestione-tipo">${c.tipo === "parola" ? "Parola" : "Proverbio o modo di dire"}, ${escape(dataScritta(c.giorno, true))}${c.comune ? `, ${escape(nomi.get(c.comune) || c.comune)}` : ""}</p>
      <p class="cunta-testo" lang="scn">${escape(c.testo)}</p>
      <p>${escape(c.significato)}</p>
      <p class="bottoni">${azioni[stato].map(([verso, testo, classe]) => `<button type="button" class="bottone${classe}" data-verso="${verso}">${testo}</button>`).join("")}</p>
    </li>`;
  posto.innerHTML = `
    <div class="gestione-schede" role="group" aria-label="Quali proposte">${schede}</div>
    ${elenco.length ? `<ul class="gestione-elenco">${elenco.map(voce).join("")}</ul>` : `<p class="nota">Nessuna proposta qui.</p>`}
    ${stato === "scartato" ? `<p class="nota">Le proposte scartate si cancellano da sole dopo un mese.</p>` : ""}
    <p><button type="button" class="link-bottone" data-esci>Esci</button></p>`;
  posto.querySelectorAll("[data-stato]").forEach((b) => b.addEventListener("click", () => {
    stato = b.dataset.stato;
    mostra();
  }));
  posto.querySelector("[data-esci]").addEventListener("click", () => esci(""));
  posto.querySelectorAll("[data-verso]").forEach((b) => b.addEventListener("click", async () => {
    const riga = b.closest("[data-id]");
    riga.querySelectorAll("button").forEach((x) => (x.disabled = true));
    try {
      await chiama("api/gestione", { method: "POST", body: JSON.stringify({ id: riga.dataset.id, stato: b.dataset.verso }) });
      riga.remove();
      if (!posto.querySelector("[data-id]")) mostra();
    } catch (errore) {
      riga.querySelectorAll("button").forEach((x) => (x.disabled = false));
      riga.insertAdjacentHTML("beforeend", `<p class="messaggio errore">${escape(errore.message)}</p>`);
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
  nomi = new Map((await carica("dati/comuni.json")).comuni.map((c) => [c.id, c.nome]));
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
  segreto = leggiSegreto();
  if (segreto) {
    accesso.hidden = true;
    mostra();
  }
}

if (radice) avvia().catch((errore) => console.error(errore));
