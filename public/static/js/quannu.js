// Quannu fu?: cinque foto storiche della Sicilia, per ognuna si indovina l'anno.
// Una partita al giorno uguale per tutti, più partite libere con foto a caso (?libera nell'indirizzo).
import {
  archivio, carica, condividi, contoAllaRovescia, escape, ESITO_CONDIVISIONE, ilGiorno, indirizzo, indirizzoPubblico, linkWhatsApp,
  mescola, numero, oggiRoma,
} from "./base.js";
import { collegaCartolina } from "./cartolina.js";
import { delGiorno } from "./delgiorno.js";
import { creaMappa } from "./mappa.js";

const radice = document.querySelector("[data-quannu]");
const PER_PARTITA = 5;
const ANNO_MIN = 1860;
const ANNO_MAX = 2000;
const ANNO_INIZIALE = 1930;
const SEME = 19081228;
const PREFISSO = "unnisi.quannu.";
const CHIAVE_LIBERA = "unnisi.quannu.libera";
const CHIAVE_STATISTICHE = "unnisi.quannu.statistiche";
const MESI = ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio", "agosto", "settembre", "ottobre", "novembre", "dicembre"];

let nome = "Quannu fu?";
let motto = "";
let foto; // tutte le foto disponibili
let perId;
let lancio;
let giorno;
let oggi; // { numero, prova, foto }
let modo = "giorno";
let partita; // { foto: [id], risposte: [anno], viste: quante rivelazioni sono state chiuse }
let chiave;
let fermaContatore = null;

// le risposte si annunciano da qui: il riquadro della risposta è nuovo a ogni foto, e un'area
// «aria-live» appena creata i lettori di schermo non la leggono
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

// ------------------------------------------------------------------ punteggi

const intervallo = (f) => [f.da ?? f.anno, f.a ?? f.anno];
const annoScritto = (f) => (f.da !== undefined && f.da !== f.a ? `tra il ${f.da} e il ${f.a}` : `nel ${f.anno}`);
/** L'anno in breve: 1908, oppure 1890–1899 per le foto datate solo a grandi linee. */
const annoBreve = (f) => (f.da !== undefined && f.da !== f.a ? `${f.da}–${f.a}` : String(f.anno));

/** Anni di distanza dalla risposta giusta (zero dentro l'intervallo, per le foto di data incerta). */
function scarto(f, anno) {
  const [da, a] = intervallo(f);
  return anno < da ? da - anno : anno > a ? anno - a : 0;
}

const punti = (s) => Math.round(1000 * Math.exp(-s / 15));
const quadratino = (s) => (s <= 2 ? "🟩" : s <= 6 ? "🟨" : s <= 12 ? "🟧" : "🟥");
const giudizio = (s) => (s === 0 ? "Perfetto!" : s <= 2 ? "Quasi perfetto!" : s <= 6 ? "Molto vicino." : s <= 12 ? "Non male." : s <= 25 ? "Un po' lontano." : "Fuori strada.");

// ------------------------------------------------------------------ scelta delle foto

/** Le foto di un giorno, uguali per tutti (vedi delgiorno.js). */
function fotoDelGiorno(data) {
  const { numero: numeroGiorno, ids } = delGiorno(foto, lancio, data, SEME, PER_PARTITA);
  return { numero: numeroGiorno, prova: numeroGiorno < 1, foto: ids };
}

/** Cinque foto a caso, lasciando fuori quelle del giorno se la partita del giorno non è finita. */
function fotoLibere() {
  const salvata = archivio.leggi(`${PREFISSO}${giorno}`, null);
  const finita = salvata && salvata.risposte?.length >= salvata.foto?.length;
  const escluse = new Set(finita ? [] : oggi.foto);
  let candidati = foto.filter((f) => !escluse.has(f.id));
  if (candidati.length < PER_PARTITA) candidati = foto;
  return mescola(candidati.map((f) => f.id)).slice(0, PER_PARTITA);
}

// ------------------------------------------------------------------ avvio

async function avvia() {
  const dati = await carica("dati/foto.json");
  nome = dati.nome || nome;
  motto = dati.motto || "";
  foto = dati.foto;
  lancio = dati.lancio;
  perId = new Map(foto.map((f) => [f.id, f]));
  giorno = oggiRoma();
  oggi = fotoDelGiorno(giorno);
  if (foto.length < PER_PARTITA) {
    radice.insertAdjacentHTML("beforeend", `<p class="avviso">Le foto non sono ancora pronte.</p>`);
    return;
  }
  if (new URLSearchParams(location.search).has("libera")) partitaLibera(false);
  else partitaDelGiorno();
}

function partitaDelGiorno() {
  modo = "giorno";
  chiave = `${PREFISSO}${giorno}`;
  const salvata = archivio.leggi(chiave, null);
  const valida = salvata && Array.isArray(salvata.foto) && salvata.foto.every((id) => perId.has(id));
  partita = valida ? { risposte: [], viste: 0, ...salvata } : { foto: oggi.foto, risposte: [], viste: 0 };
  disegna();
}

function partitaLibera(nuova) {
  modo = "libera";
  chiave = CHIAVE_LIBERA;
  const salvata = archivio.leggi(CHIAVE_LIBERA, null);
  const valida = salvata && Array.isArray(salvata.foto) && salvata.foto.every((id) => perId.has(id));
  partita = !nuova && valida ? { risposte: [], viste: 0, ...salvata } : { foto: fotoLibere(), risposte: [], viste: 0 };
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

function disegna() {
  fermaContatore?.();
  fermaContatore = null;
  const n = partita.foto.length;
  // lo stile cambia con la schermata: sul computer foto e risposta stanno affiancate.
  // --r (larghezza diviso altezza della foto) serve al foglio di stile per mostrarla grande.
  const proporzioni = (indice) => {
    const f = perId.get(partita.foto[indice]);
    radice.style.setProperty("--r", (f.w / f.h).toFixed(4));
  };
  if (partita.viste < partita.risposte.length) {
    radice.dataset.schermo = "risposta";
    proporzioni(partita.viste);
    return schermoRisposta(partita.viste);
  }
  if (partita.risposte.length < n) {
    radice.dataset.schermo = "foto";
    proporzioni(partita.risposte.length);
    return schermoFoto(partita.risposte.length);
  }
  radice.dataset.schermo = "fine";
  return schermoFine();
}

/**
 * Alla foto successiva: sul telefono la pagina parte dalla foto, così cursore e pulsante restano
 * vicini; sul computer, dove foto e risposta stanno affiancate, torna in cima.
 */
function vaiAllaFoto() {
  const figuraFoto = radice.querySelector(".quannu-foto");
  if (figuraFoto && window.matchMedia("(max-width: 63.99rem)").matches) figuraFoto.scrollIntoView({ block: "start" });
  else if (figuraFoto) window.scrollTo({ top: 0 });
  else radice.scrollIntoView({ block: "start" });
  // chi usa la tastiera o un lettore di schermo riparte dal cursore degli anni
  radice.querySelector("#anno")?.focus({ preventScroll: true });
}

function testata(indice) {
  const [a, m, g] = giorno.split("-").map(Number);
  const libera = modo === "libera";
  const passi = partita.foto.map((_, i) => {
    const s = i < partita.risposte.length ? scarto(perId.get(partita.foto[i]), partita.risposte[i]) : null;
    const classe = s === null ? (i === indice ? "attuale" : "") : s <= 2 ? "verde" : s <= 6 ? "giallo" : s <= 12 ? "arancio" : "rosso";
    return `<li class="${classe}"><span class="visivamente-nascosto">Foto ${i + 1}${s === null ? "" : `: ${punti(s)} punti`}</span></li>`;
  }).join("");
  const data = `${g === 1 ? "1°" : g} ${MESI[m - 1]} ${a}`;
  const sottotitolo = libera ? "Partita libera, con foto a caso." : oggi.prova ? `Partita di prova ${ilGiorno(data, "del")}.` : `Partita n. ${oggi.numero} ${ilGiorno(data, "del")}.`;
  return `
    <div class="quannu-testa">
      <h1>${escape(nome)}</h1>
      <p class="nota">${sottotitolo} ${libera ? `<a href="${escape(location.pathname)}">Torna alla partita del giorno</a>` : `<a href="?libera">Gioca una partita libera</a>`}</p>
    </div>
    <ol class="quannu-passi" aria-label="Le cinque foto della partita">${passi}</ol>`;
}

function figura(f, indice) {
  return `
    <figure class="quannu-foto">
      <button type="button" class="quannu-ingrandisci" data-ingrandisci aria-label="Apri la foto a tutto schermo">
        <img src="${indirizzo(`foto/${f.id}.jpg`)}" alt="${escape(f.alt)}" width="${f.w}" height="${f.h}" decoding="async" ${indice === 0 ? 'fetchpriority="high"' : ""}>
        <span class="quannu-lente" aria-hidden="true"><svg viewBox="0 0 24 24" focusable="false"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg></span>
      </button>
      <figcaption class="quannu-luogo">${escape(f.luogo)}</figcaption>
    </figure>`;
}

function collegaIngrandimento(f) {
  radice.querySelector("[data-ingrandisci]")?.addEventListener("click", () => {
    const finestra = document.createElement("dialog");
    finestra.className = "quannu-grande";
    finestra.innerHTML = `<img src="${indirizzo(`foto/${f.id}.jpg`)}" alt="${escape(f.alt)}"><form method="dialog"><button class="bottone secondario">Chiudi</button></form>`;
    finestra.addEventListener("close", () => finestra.remove());
    finestra.addEventListener("click", (e) => {
      if (e.target === finestra || e.target.tagName === "IMG") finestra.close();
    });
    document.body.append(finestra);
    if (finestra.showModal) finestra.showModal();
    else finestra.setAttribute("open", "");
  });
}

/** Se la foto non arriva (rete debole) si dice, e si può riprovare senza perdere la partita. */
function vigilaFoto(f) {
  const immagine = radice.querySelector(".quannu-foto img");
  if (!immagine) return;
  immagine.addEventListener("error", () => {
    const figuraFoto = immagine.closest(".quannu-foto");
    if (figuraFoto.classList.contains("guasta")) return;
    figuraFoto.classList.add("guasta");
    figuraFoto.insertAdjacentHTML("beforeend", `<p class="messaggio errore quannu-guasto" role="alert">La foto non si carica. <button type="button" class="link-bottone">Riprova</button></p>`);
    figuraFoto.querySelector(".quannu-guasto button").addEventListener("click", () => {
      figuraFoto.classList.remove("guasta");
      figuraFoto.querySelector(".quannu-guasto").remove();
      immagine.src = `${indirizzo(`foto/${f.id}.jpg`)}?r=${Date.now()}`; // indirizzo nuovo: il browser riprova davvero
    });
  });
}

function preparaSuccessiva(indice) {
  const prossima = perId.get(partita.foto[indice + 1]);
  if (prossima) new Image().src = indirizzo(`foto/${prossima.id}.jpg`);
}

/** La foto da datare, con il cursore degli anni. */
function schermoFoto(indice) {
  const f = perId.get(partita.foto[indice]);
  const iniziale = partita.bozza?.[f.id] ?? ANNO_INIZIALE;
  radice.innerHTML = `
    ${testata(indice)}
    ${figura(f, indice)}
    <form class="quannu-scelta" data-scelta novalidate>
      <label class="quannu-domanda" for="anno">In che anno è stata scattata?</label>
      <output class="quannu-anno" for="anno" data-anno aria-hidden="true">${iniziale}</output>
      <div class="quannu-cursore">
        <button type="button" class="quannu-passo" data-passo="-1" aria-label="Un anno prima">−</button>
        <input id="anno" type="range" min="${ANNO_MIN}" max="${ANNO_MAX}" step="1" value="${iniziale}">
        <button type="button" class="quannu-passo" data-passo="1" aria-label="Un anno dopo">+</button>
      </div>
      <div class="quannu-scala" aria-hidden="true">${[ANNO_MIN, 1900, 1950, ANNO_MAX].map((anno) => `<span style="left:${posizione(anno)}%">${anno}</span>`).join("")}</div>
      <button class="bottone" type="submit">${indice + 1 < partita.foto.length ? "Conferma" : "Conferma l'ultima"}</button>
    </form>`;
  collegaIngrandimento(f);
  vigilaFoto(f);
  preparaSuccessiva(indice);

  const modulo = radice.querySelector("[data-scelta]");
  const cursore = modulo.querySelector("#anno");
  const uscita = modulo.querySelector("[data-anno]");
  const aggiorna = () => {
    uscita.textContent = cursore.value;
    partita.bozza = { ...(partita.bozza || {}), [f.id]: Number(cursore.value) };
  };
  cursore.addEventListener("input", aggiorna);
  cursore.addEventListener("change", salva);
  cursore.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      modulo.requestSubmit();
    }
  });
  modulo.querySelectorAll("[data-passo]").forEach((b) => b.addEventListener("click", () => {
    cursore.value = String(Math.min(ANNO_MAX, Math.max(ANNO_MIN, Number(cursore.value) + Number(b.dataset.passo))));
    aggiorna();
    salva();
  }));
  modulo.addEventListener("submit", (e) => {
    e.preventDefault();
    partita.risposte.push(Number(cursore.value));
    if (partita.bozza) delete partita.bozza[f.id];
    salva();
    if (partita.risposte.length === partita.foto.length) aggiornaStatistiche();
    disegna();
    radice.querySelector("[data-avanti]")?.focus({ preventScroll: true });
  });
}

/** Dopo la risposta: l'anno giusto, i punti, la linea del tempo e la storia della foto. */
function schermoRisposta(indice) {
  const f = perId.get(partita.foto[indice]);
  const risposta = partita.risposte[indice];
  const s = scarto(f, risposta);
  const ultima = indice + 1 === partita.foto.length;
  radice.innerHTML = `
    ${testata(indice)}
    ${figura(f, indice)}
    <section class="quannu-esito">
      <p class="quannu-giusto"><span class="quannu-anno-giusto">${annoBreve(f)}</span> <span class="quannu-giudizio">${giudizio(s)}</span></p>
      <p>Hai detto <strong>${risposta}</strong>: ${s === 0 ? "proprio così" : `${s} ${s === 1 ? "anno" : "anni"} di differenza`}. <strong>${numero(punti(s))} punti.</strong></p>
      ${lineaDelTempo(f, risposta)}
      <h2>${escape(f.titolo)}</h2>
      <p>${escape(f.descrizione)}</p>
      <p class="quannu-crediti">Foto: ${escape(f.autore)}, ${escape(f.licenza)}. <a href="${escape(f.fonte)}" target="_blank" rel="noopener">Scheda su Wikimedia Commons</a>.</p>
      <p><button type="button" class="bottone" data-avanti>${ultima ? "Vedi il risultato" : "Prossima foto"}</button></p>
    </section>`;
  collegaIngrandimento(f);
  preparaSuccessiva(indice);
  annuncia(`${annoScritto(f).replace(/^nel /, "")}. ${giudizio(s)} ${numero(punti(s))} punti.`);
  radice.querySelector("[data-avanti]").addEventListener("click", () => {
    partita.viste = indice + 1;
    salva();
    disegna();
    vaiAllaFoto();
  });
}

const posizione = (anno) => (100 * (anno - ANNO_MIN)) / (ANNO_MAX - ANNO_MIN);

/** Linea dal 1860 al 2000 con la risposta data (cerchio) e l'anno giusto (ocra). */
function lineaDelTempo(f, risposta) {
  const [da, a] = intervallo(f);
  const tacche = [];
  for (let anno = ANNO_MIN; anno <= ANNO_MAX; anno += 20) tacche.push(`<span class="tacca" style="left:${posizione(anno)}%">${anno}</span>`);
  const vicino = risposta < da ? da : risposta > a ? a : risposta;
  const [p1, p2] = [posizione(Math.min(risposta, vicino)), posizione(Math.max(risposta, vicino))];
  return `
    <div class="quannu-linea" role="img" aria-label="Linea del tempo: hai risposto ${risposta}, la foto è ${annoScritto(f).replace("nel ", "del ")}">
      <span class="asse"></span>
      ${p2 > p1 ? `<span class="distanza" style="left:${p1}%;width:${p2 - p1}%"></span>` : ""}
      <span class="giusto" style="left:calc(${posizione(da)}% - 9px);width:calc(${posizione(a) - posizione(da)}% + 18px)"></span>
      <span class="tua" style="left:${posizione(risposta)}%"><span>${risposta}</span></span>
      ${tacche.join("")}
    </div>`;
}

/** Fine partita: punteggio, condivisione, statistiche, mappa dei luoghi. */
async function schermoFine() {
  const righe = partita.foto.map((id, i) => {
    const f = perId.get(id);
    const s = scarto(f, partita.risposte[i]);
    return { f, s, p: punti(s), risposta: partita.risposte[i] };
  });
  const totale = righe.reduce((t, r) => t + r.p, 0);
  const libera = modo === "libera";
  const testo = condivisione(righe, totale);
  const url = indirizzoPubblico("quannu/");
  const ancora = `<button type="button" class="bottone${libera ? "" : " secondario"}" data-altra>Gioca un'altra partita</button>`;
  radice.innerHTML = `
    ${testata(-1)}
    <section class="quannu-fine">
      <p class="quannu-totale"><span class="quannu-totale-numero">${numero(totale)}</span> punti su ${numero(PER_PARTITA * 1000)}</p>
      <ol class="quannu-riepilogo">
        ${righe.map((r) => `
          <li>
            <img src="${indirizzo(`foto/${r.f.id}.jpg`)}" alt="" width="${r.f.w}" height="${r.f.h}" loading="lazy">
            <span class="quannu-riepilogo-testo"><strong>${escape(r.f.titolo)}</strong><br><span class="nota">${escape(r.f.luogo)}, ${annoBreve(r.f)}. Hai detto ${r.risposta}.</span></span>
            <span class="quannu-riepilogo-punti">${numero(r.p)}</span>
          </li>`).join("")}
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
            <p>Vuoi giocare ancora? Le partite libere usano altre foto e non contano nelle statistiche.</p>
            ${ancora}
          </div>
          <h2>Le tue partite</h2>
          ${statisticheHtml()}
          <p>Le prossime foto tra <span class="contatore" data-contatore></span>.</p>`}
      <h2>Dove sono state scattate</h2>
      <div data-mappa-luoghi></div>
      <p><a href="${indirizzo("unnisi/")}">Prova anche «Unni si?»: indovina dove sei in Sicilia con Street View</a></p>
    </section>`;
  radice.querySelector("[data-altra]").addEventListener("click", () => partitaLibera(true));
  radice.querySelector("[data-copia]")?.addEventListener("click", async () => {
    const esito = await condividi(testo, url);
    radice.querySelector("[data-copiato]").textContent = ESITO_CONDIVISIONE[esito];
  });
  collegaCartolina(radice.querySelector("[data-cartolina]"), radice.querySelector("[data-cartolina-posto]"), () => ({
    gioco: nome,
    sottotitolo: oggi.prova ? "Partita di prova" : `Partita n. ${oggi.numero}`,
    risultato: `${numero(totale)} punti`,
    quadratini: righe.map((r) => (r.s <= 2 ? "verde" : r.s <= 6 ? "giallo" : r.s <= 12 ? "arancio" : "rosso")),
    riga: motto ? `${motto}.` : "",
    indirizzo: url,
    nomeFile: `quannu-${giorno}.png`,
  }));
  const contatore = radice.querySelector("[data-contatore]");
  if (contatore) fermaContatore = contoAllaRovescia(contatore, giorno);
  const conLuogo = righe.map((r, i) => ({ ...r, i })).filter((r) => r.f.comune);
  if (conLuogo.length) {
    const contenitore = radice.querySelector("[data-mappa-luoghi]");
    const mappa = await creaMappa(contenitore, {
      etichetta: "Mappa della Sicilia con i luoghi delle foto della partita",
      descrivi: (c) => {
        const qui = conLuogo.filter((r) => r.f.comune === c.id);
        return `<strong>${escape(c.nome)}</strong>${qui.length ? qui.map((r) => `${escape(r.f.titolo)} (${annoBreve(r.f)})`).join("<br>") : ""}`;
      },
    });
    if (!contenitore.isConnected) return;
    const perComune = new Map();
    for (const r of conLuogo) perComune.set(r.f.comune, [...(perComune.get(r.f.comune) || []), r.i + 1]);
    mappa.segna([...perComune].map(([id, numeri]) => ({ id, testo: numeri.join(", "), grande: true })));
  }
}

function condivisione(righe, totale) {
  const titolo = modo === "libera" ? `${nome} libero` : oggi.prova ? `${nome} di prova` : `${nome} n. ${oggi.numero}`;
  return `${titolo}: ${numero(totale)}/${numero(PER_PARTITA * 1000)}\n${righe.map((r) => quadratino(r.s)).join("")}`;
}

function aggiornaStatistiche() {
  if (modo !== "giorno") return;
  const s = archivio.leggi(CHIAVE_STATISTICHE, { giocate: 0, somma: 0, record: 0, ultimo: null });
  if (s.ultimo === giorno) return;
  const totale = partita.foto.reduce((t, id, i) => t + punti(scarto(perId.get(id), partita.risposte[i])), 0);
  s.giocate += 1;
  s.somma += totale;
  s.record = Math.max(s.record, totale);
  s.ultimo = giorno;
  archivio.scrivi(CHIAVE_STATISTICHE, s);
}

function statisticheHtml() {
  const s = archivio.leggi(CHIAVE_STATISTICHE, { giocate: 0, somma: 0, record: 0 });
  return `
    <div class="statistiche">
      <div><b>${s.giocate}</b><span>giocate</span></div>
      <div><b>${s.giocate ? numero(Math.round(s.somma / s.giocate)) : "–"}</b><span>media</span></div>
      <div><b>${numero(s.record)}</b><span>record</span></div>
    </div>`;
}

avvia().catch((errore) => {
  console.error(errore);
  radice.insertAdjacentHTML("beforeend", `<p class="avviso">Non riesco a caricare il gioco. Ricarica la pagina tra poco.</p>`);
});
