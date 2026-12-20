// La mappa dei dialetti: una scheda per area, scelta dalla mappa, dalla legenda o cercando un paese.
// Senza JavaScript la pagina mostra tutte le schede una sotto l'altra.
import { carica } from "./base.js";
import { collegaRicerca } from "./cerca-comune.js";

const NS = "http://www.w3.org/2000/svg";
const pagina = document.querySelector(".dl-pagina");
const svg = pagina.querySelector(".dl-svg");
const schede = [...pagina.querySelectorAll(".dl-scheda")];
const voci = [...pagina.querySelectorAll(".dl-voce")];
const pannello = pagina.querySelector(".dl-pannello");
const esito = pagina.querySelector("[data-esito]");
const fumetto = pagina.querySelector("[data-fumetto]");
const cornice = pagina.querySelector(".dl-mappa");
const puntatoreFine = window.matchMedia("(hover: hover) and (pointer: fine)");
const nomeDi = Object.fromEntries(schede.map((s) => [s.dataset.area, s.querySelector("h2")?.textContent || ""]));

pagina.classList.add("con-js");

/** Mostra la scheda dell'area (o la scheda iniziale, con id vuoto). */
function mostra(id, { scorri = false, fuoco = false, aggiornaIndirizzo = true } = {}) {
  const scheda = schede.find((s) => s.dataset.area === id) || schede[0];
  const scelta = scheda.dataset.area;
  for (const s of schede) s.hidden = s !== scheda;
  for (const v of voci) {
    if (v.dataset.area === scelta) v.setAttribute("aria-current", "true");
    else v.removeAttribute("aria-current");
  }
  svg.dataset.scelta = scelta;
  for (const el of svg.querySelectorAll("[data-area], [data-minoranza]")) {
    el.classList.toggle("scelta", Boolean(scelta) && (el.dataset.area === scelta || el.dataset.minoranza === scelta));
  }
  if (aggiornaIndirizzo) {
    history.replaceState(null, "", scelta ? `#${scelta}` : location.pathname + location.search);
  }
  if (fuoco) {
    // la scheda diventa raggiungibile dal fuoco solo quando la si sceglie dalla legenda: aprendo un
    // link con #area il browser non le mette il bordo del fuoco
    scheda.tabIndex = -1;
    scheda.focus({ preventScroll: true });
  }
  if (scorri) {
    // sul telefono la scheda sta sotto la mappa: la si porta in vista se non si vede
    const r = scheda.getBoundingClientRect();
    if (r.top < 0 || r.top > window.innerHeight * 0.75) {
      const ridotto = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      scheda.scrollIntoView({ behavior: ridotto ? "auto" : "smooth", block: "start" });
    }
  }
}

function daIndirizzo() {
  let id = "";
  try {
    id = decodeURIComponent(location.hash.slice(1));
  } catch {
    id = "";
  }
  // la scheda iniziale ha l'area vuota: senza # non è un link a un'area
  const valido = id !== "" && schede.some((s) => s.dataset.area === id);
  mostra(valido ? id : "", { aggiornaIndirizzo: false });
  return valido;
}

for (const v of voci) {
  v.addEventListener("click", (e) => {
    e.preventDefault();
    esito.textContent = "";
    togliEvidenza();
    mostra(v.dataset.area, { scorri: true, fuoco: true });
  });
}

// prima che arrivino i confini dei comuni, un tocco sull'area apre la sua scheda
svg.querySelector(".dl-aree").addEventListener("click", (e) => {
  const area = e.target.closest?.("[data-area]");
  if (area) mostra(area.dataset.area, { scorri: true });
});

window.addEventListener("hashchange", daIndirizzo);
if (daIndirizzo()) {
  // aperta con un link a un'area: senza JavaScript il browser scenderebbe alla scheda, ma ora le schede
  // nascoste hanno spostato tutto; meglio partire dalla mappa, con l'area accesa e la scheda subito sotto
  const allaMappa = () => cornice.scrollIntoView({ block: "start" });
  if (document.readyState === "complete") allaMappa();
  else window.addEventListener("load", allaMappa, { once: true });
}

// ------------------------------------------------------------ comuni: nome al passaggio e ricerca

let evidenziato = null;
function togliEvidenza() {
  evidenziato?.classList.remove("evidenziato");
  evidenziato = null;
}

function frase(comune, dati) {
  const area = dati.aree[comune.id];
  const minoranza = dati.minoranze[comune.id];
  if (!area) return `${comune.nome} non è sulla mappa: questa classificazione non considera le Pelagie.`;
  const parlata = dati.parlate?.[comune.id];
  const base = `${comune.nome}: ${(nomeDi[area] || dati.nomi[area] || "").toLowerCase()}${parlata ? ` (${parlata})` : ""}`;
  if (minoranza === "galloitalico") return `${base}, e qui si parla anche il galloitalico.`;
  if (minoranza === "arberesh") return `${base}, e qui si parla anche l'arbëresh.`;
  return `${base}.`;
}

function scegliComune(comune, dati, percorsi) {
  togliEvidenza();
  const p = percorsi.get(comune.id);
  if (p) {
    p.classList.add("evidenziato");
    p.parentNode.append(p); // in cima, così il contorno non resta sotto i vicini
    evidenziato = p;
  }
  esito.textContent = frase(comune, dati);
  const id = dati.minoranze[comune.id] || dati.aree[comune.id] || "";
  mostra(id, { scorri: true });
}

async function comuni() {
  const [geo, elenco, dati] = await Promise.all([carica("dati/mappa.json"), carica("dati/comuni.json"), carica("dati/dialetti.json")]);
  const perId = new Map(elenco.comuni.map((c) => [c.id, c]));
  const gruppo = document.createElementNS(NS, "g");
  gruppo.setAttribute("class", "dl-comuni");
  const percorsi = new Map();
  for (const [id, d] of Object.entries(geo.comuni)) {
    if (!dati.aree[id]) continue;
    const p = document.createElementNS(NS, "path");
    p.setAttribute("d", d);
    p.setAttribute("class", "dl-comune");
    p.dataset.id = id;
    gruppo.append(p);
    percorsi.set(id, p);
  }
  svg.querySelector(".dl-citta").before(gruppo);

  gruppo.addEventListener("click", (e) => {
    const p = e.target.closest?.(".dl-comune");
    const c = p && perId.get(p.dataset.id);
    if (c) scegliComune(c, dati, percorsi);
  });

  // il nome del comune accanto al puntatore (solo con il mouse)
  gruppo.addEventListener("pointermove", (e) => {
    if (!puntatoreFine.matches) return;
    const p = e.target.closest?.(".dl-comune");
    const c = p && perId.get(p.dataset.id);
    if (!c) return;
    const r = cornice.getBoundingClientRect();
    fumetto.textContent = frase(c, dati).replace(/\.$/, "");
    fumetto.hidden = false;
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    const largo = fumetto.offsetWidth;
    fumetto.style.left = `${Math.min(Math.max(x - largo / 2, 0), r.width - largo)}px`;
    fumetto.style.top = `${Math.max(y - fumetto.offsetHeight - 14, 0)}px`;
  });
  gruppo.addEventListener("pointerleave", () => {
    fumetto.hidden = true;
  });

  const cerca = pannello.querySelector("[data-cerca]");
  collegaRicerca({
    campo: cerca.querySelector("input"),
    lista: cerca.querySelector("[role=listbox]"),
    comuni: elenco.comuni,
    alla_scelta: (c) => scegliComune(c, dati, percorsi),
  });
  cerca.hidden = false;
}

comuni().catch(() => {
  // senza i confini dei comuni la mappa funziona lo stesso: si sceglie per area
});
