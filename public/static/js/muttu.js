// Comu si dicìa 'na vota: cinque proverbi al giorno, per ognuno si sceglie il finale giusto tra tre.
// Una partita al giorno uguale per tutti, più partite libere (?libera nell'indirizzo).
import {
  archivio, carica, casuale, condividi, contoAllaRovescia, escape, indirizzo, indirizzoPubblico, linkWhatsApp, mescola,
  oggiRoma,
} from "./base.js";
import { dataScritta, delGiorno } from "./delgiorno.js";
import { collegaCartolina } from "./cartolina.js";

const radice = document.querySelector("[data-muttu]");
const NOME = radice?.querySelector("h1")?.textContent.trim() || "Comu si dicìa 'na vota";
const PER_PARTITA = 5;
const OPZIONI = 3;
const SEME = 19621967;
const PREFISSO = "unnisi.muttu.";
const CHIAVE_LIBERA = "unnisi.muttu.libera";
const CHIAVE_STATISTICHE = "unnisi.muttu.statistiche";

let proverbi;
let perId;
let lancio;
let giorno;
let oggi; // { numero, ids }
let modo = "giorno";
let partita; // { ids: [id], opzioni: { id: [finale, …] }, scelte: [finale], viste: risposte già lette }
let chiave;
let fermaContatore = null;

// le risposte si annunciano da qui (vedi quannu.js): il riquadro della risposta è nuovo ogni volta
const annuncio = document.createElement("p");
annuncio.className = "visivamente-nascosto";
annuncio.setAttribute("role", "status");
radice?.after(annuncio);
function annuncia(testo) {
  annuncio.textContent = "";
  setTimeout(() => {
    annuncio.textContent = testo;
  }, 50);
}

// ------------------------------------------------------------------ scelta dei proverbi

/** Tre finali: quello giusto e due di altri proverbi di lunghezza simile, in ordine sparso. */
function opzioniPer(p, rnd) {
  const altri = proverbi
    .filter((x) => x.id !== p.id)
    .map((x) => x.fine)
    .sort((a, b) => Math.abs(a.length - p.fine.length) - Math.abs(b.length - p.fine.length) || a.localeCompare(b, "it"));
  const sbagliati = mescola(altri.slice(0, 8), rnd).slice(0, OPZIONI - 1);
  return mescola([p.fine, ...sbagliati], rnd);
}

function nuovaPartita(ids, seme) {
  const opzioni = {};
  ids.forEach((id, i) => {
    opzioni[id] = opzioniPer(perId.get(id), seme === null ? Math.random : casuale(seme + i * 101));
  });
  return { ids, opzioni, scelte: [], viste: 0 };
}

function partitaValida(salvata) {
  return salvata && Array.isArray(salvata.ids) && salvata.ids.length === PER_PARTITA && salvata.ids.every((id) => perId.has(id))
    && salvata.opzioni && salvata.ids.every((id) => Array.isArray(salvata.opzioni[id]) && salvata.opzioni[id].includes(perId.get(id).fine))
    && Array.isArray(salvata.scelte);
}

/** Cinque proverbi a caso, lasciando fuori quelli del giorno se la partita del giorno non è finita. */
function idsLiberi() {
  const delGiornoSalvata = archivio.leggi(`${PREFISSO}${giorno}`, null);
  const finita = delGiornoSalvata && delGiornoSalvata.scelte?.length >= PER_PARTITA;
  const escluse = new Set(finita ? [] : oggi.ids);
  let candidati = proverbi.filter((p) => !escluse.has(p.id));
  if (candidati.length < PER_PARTITA) candidati = proverbi;
  return mescola(candidati.map((p) => p.id)).slice(0, PER_PARTITA);
}

// ------------------------------------------------------------------ avvio

async function avvia() {
  const dati = await carica("dati/proverbi.json");
  proverbi = dati.proverbi;
  lancio = dati.lancio;
  perId = new Map(proverbi.map((p) => [p.id, p]));
  giorno = oggiRoma();
  oggi = delGiorno(proverbi, lancio, giorno, SEME, PER_PARTITA);
  if (new URLSearchParams(location.search).has("libera")) partitaLibera(false);
  else partitaDelGiorno();
}

function partitaDelGiorno() {
  modo = "giorno";
  chiave = `${PREFISSO}${giorno}`;
  const salvata = archivio.leggi(chiave, null);
  partita = partitaValida(salvata) ? salvata : nuovaPartita(oggi.ids, SEME + oggi.numero * 31);
  salva();
  disegna();
}

function partitaLibera(nuova) {
  modo = "libera";
  chiave = CHIAVE_LIBERA;
  const salvata = archivio.leggi(CHIAVE_LIBERA, null);
  partita = !nuova && partitaValida(salvata) ? salvata : nuovaPartita(idsLiberi(), null);
  salva();
  try {
    history.replaceState(null, "", `${location.pathname}?libera`);
  } catch {
    /* in qualche anteprima l'indirizzo non si può cambiare */
  }
  disegna();
  if (nuova) radice.scrollIntoView({ block: "start" });
}

function salva() {
  archivio.scrivi(chiave, partita);
}

// ------------------------------------------------------------------ schermate

const giusta = (i) => partita.scelte[i] === perId.get(partita.ids[i]).fine;

function disegna() {
  fermaContatore?.();
  fermaContatore = null;
  if (partita.viste < partita.scelte.length) return schermoRisposta(partita.viste);
  if (partita.scelte.length < PER_PARTITA) return schermoDomanda(partita.scelte.length);
  return schermoFine();
}

function testata(indice) {
  const libera = modo === "libera";
  const passi = partita.ids.map((_, i) => {
    const stato = i < partita.scelte.length ? (giusta(i) ? "verde" : "rosso") : i === indice ? "attuale" : "";
    const testo = i < partita.scelte.length ? (giusta(i) ? ": indovinato" : ": sbagliato") : "";
    return `<li class="${stato}"><span class="visivamente-nascosto">Proverbio ${i + 1}${testo}</span></li>`;
  }).join("");
  const data = dataScritta(giorno, true);
  const sottotitolo = libera ? "Partita libera, con proverbi a caso." : oggi.numero < 1 ? `Partita di prova del ${data}.` : `Partita n. ${oggi.numero} del ${data}.`;
  return `
    <div class="muttu-testa">
      <h1>${escape(NOME)}</h1>
      <p class="nota">${sottotitolo} ${libera ? `<a href="${escape(location.pathname)}">Torna alla partita del giorno</a>` : `<a href="?libera">Gioca una partita libera</a>`}</p>
    </div>
    <ol class="muttu-passi" aria-label="I cinque proverbi della partita">${passi}</ol>`;
}

function carta(p, indice, scelta) {
  const opzioni = partita.opzioni[p.id];
  const bottoni = opzioni.map((fine, n) => {
    let classe = "";
    if (scelta !== undefined) classe = fine === p.fine ? " giusta" : fine === scelta ? " sbagliata" : " spenta";
    return `<button type="button" class="muttu-opzione${classe}" data-fine="${n}" ${scelta !== undefined ? "disabled" : ""}>
        <span class="muttu-tasto" aria-hidden="true">${n + 1}</span><span lang="scn">${escape(fine)}</span></button>`;
  }).join("");
  return `
    <div class="muttu-carta" tabindex="-1">
      <p class="muttu-domanda">Come finisce il proverbio ${indice + 1}?</p>
      <p class="muttu-inizio" lang="scn">${escape(p.inizio)}<span class="muttu-puntini" aria-hidden="true"> …</span></p>
      <div class="muttu-opzioni" role="group" aria-label="I tre finali possibili">${bottoni}</div>
    </div>`;
}

function schermoDomanda(indice) {
  const p = perId.get(partita.ids[indice]);
  radice.dataset.schermo = "domanda";
  radice.innerHTML = `${testata(indice)}${carta(p, indice)}
    <p class="nota muttu-aiuto">Puoi rispondere anche con i tasti 1, 2 e 3.</p>`;
  const rispondi = (n) => {
    if (partita.scelte.length !== indice) return;
    partita.scelte.push(partita.opzioni[p.id][n]);
    salva();
    if (partita.scelte.length === PER_PARTITA) aggiornaStatistiche();
    disegna();
    radice.querySelector("[data-avanti]")?.focus({ preventScroll: true });
  };
  radice.querySelectorAll("[data-fine]").forEach((b) => b.addEventListener("click", () => rispondi(Number(b.dataset.fine))));
  tastiera = (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey || /^(INPUT|TEXTAREA)$/.test(e.target.tagName)) return;
    const n = Number(e.key) - 1;
    if (n >= 0 && n < OPZIONI && radice.dataset.schermo === "domanda") rispondi(n);
  };
}

let tastiera = null;
document.addEventListener("keydown", (e) => tastiera?.(e));

function schermoRisposta(indice) {
  const p = perId.get(partita.ids[indice]);
  const ok = giusta(indice);
  const ultima = indice + 1 === PER_PARTITA;
  radice.dataset.schermo = "risposta";
  radice.innerHTML = `${testata(indice)}${carta(p, indice, partita.scelte[indice])}
    <section class="muttu-esito ${ok ? "giusta" : "sbagliata"}">
      <p class="muttu-giudizio">${ok ? "Esatto!" : "Non era questo."}</p>
      <p class="muttu-intero" lang="scn">${escape(p.inizio)} ${escape(p.fine)}</p>
      <p>${escape(p.significato)}</p>
      <p><button type="button" class="bottone" data-avanti>${ultima ? "Vedi il risultato" : "Prossimo muttu"}</button></p>
    </section>`;
  annuncia(`${ok ? "Esatto!" : "Non era questo."} ${p.inizio} ${p.fine}`);
  radice.querySelector("[data-avanti]").addEventListener("click", () => {
    partita.viste = indice + 1;
    salva();
    disegna();
    radice.scrollIntoView({ block: "start" });
    // si riparte dal proverbio nuovo, anche con la tastiera o con un lettore di schermo
    radice.querySelector(".muttu-carta")?.focus({ preventScroll: true });
  });
}

async function schermoFine() {
  tastiera = null;
  radice.dataset.schermo = "fine";
  const giuste = partita.ids.filter((_, i) => giusta(i)).length;
  const libera = modo === "libera";
  const testo = condivisione(giuste);
  const url = indirizzoPubblico("muttu/");
  const ancora = `<button type="button" class="bottone${libera ? "" : " secondario"}" data-altra>Gioca un'altra partita</button>`;
  radice.innerHTML = `
    ${testata(-1)}
    <section class="muttu-fine">
      <p class="muttu-totale"><span class="muttu-totale-numero">${giuste}</span> su ${PER_PARTITA}</p>
      <p class="muttu-commento">${commento(giuste)}</p>
      <ol class="muttu-riepilogo">
        ${partita.ids.map((id, i) => {
          const p = perId.get(id);
          return `<li class="${giusta(i) ? "giusta" : "sbagliata"}">
            <span class="visivamente-nascosto">${giusta(i) ? "Indovinato:" : "Sbagliato:"}</span>
            <p class="muttu-intero" lang="scn">${escape(p.inizio)} ${escape(p.fine)}</p>
            <p class="nota">${escape(p.significato)}</p></li>`;
        }).join("")}
      </ol>
      ${libera
        ? `<div class="bottoni">${ancora}<a class="bottone secondario" href="${escape(location.pathname)}">Partita del giorno</a></div>`
        : `<div class="bottoni">
            <a class="bottone" href="${escape(linkWhatsApp(testo, url))}" target="_blank" rel="noopener">Condividi su WhatsApp</a>
            <button type="button" class="bottone secondario" data-copia>Copia il risultato</button>
            <button type="button" class="bottone secondario" data-cartolina>Crea la cartolina</button>
          </div>
          <p class="messaggio ok" data-copiato role="status"></p>
          <div data-cartolina-posto></div>
          <div class="paisi-ancora">
            <p>Vuoi giocare ancora? Le partite libere usano altri proverbi e non contano nelle statistiche.</p>
            ${ancora}
          </div>
          <h2>Le tue partite</h2>
          ${statisticheHtml()}
          <p>I prossimi proverbi tra <span class="contatore" data-contatore></span>.</p>`}
      <p>Prova anche <a href="${indirizzo("parola/")}">a parola dû jornu</a> e <a href="${indirizzo("quannu/")}">«Quannu fu?»</a>, le foto della Sicilia di una volta.</p>
    </section>`;
  radice.querySelector("[data-altra]").addEventListener("click", () => partitaLibera(true));
  radice.querySelector("[data-copia]")?.addEventListener("click", async () => {
    const esito = await condividi(testo, url);
    radice.querySelector("[data-copiato]").textContent = esito === "copiato" ? "Copiato: incollalo dove vuoi." : esito === "condiviso" ? "Condiviso." : "";
  });
  collegaCartolina(radice.querySelector("[data-cartolina]"), radice.querySelector("[data-cartolina-posto]"), () => ({
    gioco: NOME,
    sottotitolo: oggi.numero >= 1 ? `Partita n. ${oggi.numero}` : "Partita di prova",
    risultato: `${giuste} su ${PER_PARTITA}`,
    riga: commento(giuste),
    quadratini: partita.ids.map((_, i) => (giusta(i) ? "verde" : "rosso")),
    indirizzo: url,
    nomeFile: `muttu-${giorno}.png`,
  }));
  const contatore = radice.querySelector("[data-contatore]");
  if (contatore) fermaContatore = contoAllaRovescia(contatore, giorno);
}

function commento(giuste) {
  return ["Nuddu: dumani va megghiu.", "Unu sulu: c'è di ripassari.", "Dui: si pò fari di cchiù.", "Tri: nun c'è mali.", "Quattru: bravu!", "Cincu su cincu: si' un mastru di mutti!"][giuste];
}

function condivisione(giuste) {
  const titolo = modo === "libera" ? `${NOME} libero` : oggi.numero < 1 ? `${NOME} di prova` : `${NOME} n. ${oggi.numero}`;
  return `${titolo}: ${giuste}/${PER_PARTITA}\n${partita.ids.map((_, i) => (giusta(i) ? "🟩" : "🟥")).join("")}`;
}

function aggiornaStatistiche() {
  if (modo !== "giorno") return;
  const s = archivio.leggi(CHIAVE_STATISTICHE, { giocate: 0, giuste: 0, perfette: 0, ultimo: null });
  if (s.ultimo === giorno) return;
  const giuste = partita.ids.filter((_, i) => giusta(i)).length;
  s.giocate += 1;
  s.giuste += giuste;
  if (giuste === PER_PARTITA) s.perfette += 1;
  s.ultimo = giorno;
  archivio.scrivi(CHIAVE_STATISTICHE, s);
}

function statisticheHtml() {
  const s = archivio.leggi(CHIAVE_STATISTICHE, { giocate: 0, giuste: 0, perfette: 0 });
  const media = s.giocate ? (s.giuste / s.giocate).toLocaleString("it-IT", { maximumFractionDigits: 1 }) : "–";
  return `
    <div class="statistiche">
      <div><b>${s.giocate}</b><span>giocate</span></div>
      <div><b>${media}</b><span>media</span></div>
      <div><b>${s.perfette}</b><span>cinque su cinque</span></div>
    </div>`;
}

/** Gli id dei proverbi del gioco di oggi: la pagina iniziale non li mostra, per non svelarli. */
export function proverbiDelGiorno(dati, data) {
  return delGiorno(dati.proverbi, dati.lancio, data, SEME, PER_PARTITA).ids;
}

if (radice) {
  avvia().catch((errore) => {
    console.error(errore);
    radice.insertAdjacentHTML("beforeend", `<p class="avviso">Non riesco a caricare il gioco. Ricarica la pagina tra poco.</p>`);
  });
}
