// Pagina iniziale: la parola e la storia del giorno, i numeri delle partite di oggi, qualche numero
// del sito quando ce ne sono abbastanza, e l'invio delle risposte rimaste in sospeso.
import {
  ANTEPRIMA, caricaConteggi, carica, escape, giorniTra, ilPercento, indirizzo, inviaInSospeso, numero, oggiRoma, quandoSiVede,
} from "./base.js";
import { delGiorno } from "./delgiorno.js";
import { proverbiDelGiorno } from "./muttu.js";
import { parolaDelGiorno, riquadroParola } from "./parola.js";

const SEME_SAPIVI = 13121646;

/** «Gioca la partita n. 16»: il giorno del lancio di ogni gioco è scritto nella pagina (data-lancio). */
async function numeriDelleSfide() {
  const oggi = oggiRoma();
  for (const link of document.querySelectorAll("[data-lancio]")) {
    const n = giorniTra(link.dataset.lancio, oggi) + 1;
    if (n >= 1) link.textContent = `Gioca la partita n. ${n}`;
  }
}

async function parola() {
  const posto = document.querySelector("[data-parola-home] [data-contenuto]");
  if (!posto) return;
  const p = await parolaDelGiorno();
  if (p) posto.innerHTML = riquadroParola(p);
}

async function sapivi() {
  const posto = document.querySelector("[data-sapivi-home] [data-contenuto]");
  if (!posto) return;
  const dati = await carica("dati/sapivi.json");
  const { ids } = delGiorno(dati.storie, dati.lancio, oggiRoma(), SEME_SAPIVI);
  const s = dati.storie.find((x) => x.id === ids[0]);
  if (!s) return;
  posto.innerHTML = `
    <p class="home-sapivi-titolo">${escape(s.titolo)}</p>
    <p>${escape(inizioDellaStoria(s.testo))}</p>
    <p><a class="freccia" href="${indirizzo("sapivi/")}#${escape(s.id)}">Leggi la storia</a></p>`;
}

/** Le prime frasi della storia, quanto basta per incuriosire: il resto è nella pagina delle storie. */
function inizioDellaStoria(testo, minimo = 90) {
  // niente «lookbehind» nell'espressione: gli iPhone con iOS 16.3 o più vecchio non caricherebbero il file
  const fine = /[.!?…]\s+(?=[A-ZÀ-Ý«"])/g;
  for (let m = fine.exec(testo); m; m = fine.exec(testo)) {
    if (m.index + 1 >= minimo) return testo.slice(0, m.index + 1);
  }
  return testo;
}

const SEME_VETRINA = 30111982;

/** Le virgolette le mette la pagina: quelle scritte da chi racconta si tolgono (gli apostrofi restano). */
function senzaVirgolette(testo) {
  return String(testo).trim().replace(/^[«"“]+\s*|\s*[»"”]+$/g, "");
}

/**
 * Accanto a «Cunta puru tu», un proverbio in vetrina: l'ultimo racconto pubblicato, oppure un proverbio
 * del gioco (mai uno di quelli di oggi, per non svelare le risposte).
 */
async function vetrina() {
  const posto = document.querySelector("[data-vetrina]");
  if (!posto) return;
  let racconto = null;
  if (!ANTEPRIMA) {
    try {
      const r = await fetch(indirizzo("api/contributi"), { headers: { accept: "application/json" } });
      if (r.ok) racconto = (await r.json()).contributi?.[0] || null;
    } catch {
      /* senza rete si mostra un proverbio del gioco */
    }
  }
  if (racconto) {
    const parola = racconto.tipo === "parola";
    const da = racconto.nome_comune ? ` di ${escape(racconto.nome_comune)}` : "";
    posto.innerHTML = `
      <figcaption class="home-vetrina-etichetta">${parola ? "L'ultima parola raccontata" : "L'ultimo modo di dire raccontato"}</figcaption>
      <blockquote lang="scn"><p>${escape(senzaVirgolette(racconto.testo))}</p></blockquote>
      <p class="home-vetrina-senso">${escape(racconto.significato)}</p>
      <p class="nota">${parola ? `Una parola${da}, raccontata` : `Un modo di dire${da}, raccontato`} da chi gioca su Maddiri.</p>`;
  } else {
    const dati = await carica("dati/proverbi.json");
    const oggi = oggiRoma();
    const giaInGioco = new Set(proverbiDelGiorno(dati, oggi));
    const liberi = dati.proverbi.filter((p) => !giaInGioco.has(p.id));
    const { ids } = delGiorno(liberi, dati.lancio, oggi, SEME_VETRINA);
    const p = liberi.find((x) => x.id === ids[0]);
    if (!p) return;
    posto.innerHTML = `
      <figcaption class="home-vetrina-etichetta">Un proverbio da conservare</figcaption>
      <blockquote lang="scn"><p>${escape(p.inizio)} ${escape(p.fine)}</p></blockquote>
      <p class="home-vetrina-senso">${escape(p.significato)}</p>`;
  }
  posto.hidden = false;
}

/** Sotto le mappe, quante risposte le hanno disegnate: solo quando ci sono abbastanza quiz perché dicano qualcosa. */
async function numeri() {
  const posto = document.querySelector("[data-numeri-home]");
  if (!posto) return;
  const conteggi = await caricaConteggi();
  if (!conteggi.online || conteggi.totale < 30) return;
  // «cresciuto fuori dalla Sicilia» e «all'estero» non sono comuni
  const comuni = Object.entries(conteggi.comuni).filter(([id, c]) => c.n > 0 && !id.startsWith("fuori")).length;
  let ina = 0;
  let ino = 0;
  for (const c of Object.values(conteggi.comuni)) {
    ina += c.r?.arancina?.arancina || 0;
    ino += c.r?.arancina?.arancino || 0;
  }
  let disputa = "";
  if (ina + ino >= 10 && ina !== ino) {
    const [vince, quota] = ina > ino ? ["arancina", ina] : ["arancino", ino];
    disputa = ` Per ora vince <span lang="scn">${vince}</span>, con ${ilPercento(quota / (ina + ino))}.`;
  }
  posto.innerHTML = `Finora <b>${numero(conteggi.totale)}</b> quiz completati, da <b>${numero(comuni)}</b> comuni.${disputa}
    <a href="${indirizzo("numeri/")}">Tutti i numeri</a>`;
  posto.hidden = false;
}

inviaInSospeso();
const senzaErrori = (compito) => () => compito().catch((errore) => console.error(errore));
for (const compito of [numeriDelleSfide, parola, sapivi]) senzaErrori(compito)();
quandoSiVede(document.querySelector(".home-mappe"), senzaErrori(numeri));
quandoSiVede(document.querySelector(".home-cunta"), senzaErrori(vetrina));
