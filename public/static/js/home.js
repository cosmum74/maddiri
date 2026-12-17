// Pagina iniziale: la parola e la storia del giorno, i numeri delle partite di oggi, qualche numero
// del sito quando ce ne sono abbastanza, e l'invio delle risposte rimaste in sospeso.
import { caricaConteggi, carica, escape, giorniTra, indirizzo, inviaInSospeso, numero, oggiRoma, percentuale } from "./base.js";
import { delGiorno } from "./delgiorno.js";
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
    <p>${escape(s.testo)}</p>
    <p><a class="freccia" href="${indirizzo("sapivi/")}#${escape(s.id)}">Le fonti, e altre storie</a></p>`;
}

/** Tre numeri del sito, solo quando ci sono abbastanza quiz perché dicano qualcosa. */
async function numeri() {
  const posto = document.querySelector("[data-numeri-home]");
  if (!posto) return;
  const conteggi = await caricaConteggi();
  if (!conteggi.online || conteggi.totale < 30) return;
  const comuni = Object.entries(conteggi.comuni).filter(([id, c]) => c.n > 0 && !id.startsWith("fuori")).length;
  let ina = 0;
  let ino = 0;
  for (const c of Object.values(conteggi.comuni)) {
    ina += c.r?.arancina?.arancina || 0;
    ino += c.r?.arancina?.arancino || 0;
  }
  const disputa = ina + ino >= 10 ? `<div><b>${percentuale(ina / (ina + ino))}</b><span>dice «arancina»</span></div>` : "";
  posto.innerHTML = `
    <h2>Maddiri in numeri</h2>
    <div class="statistiche">
      <div><b>${numero(conteggi.totale)}</b><span>quiz completati</span></div>
      <div><b>${numero(comuni)}</b><span>comuni</span></div>
      ${disputa}
    </div>
    <p><a class="freccia" href="${indirizzo("numeri/")}">Tutti i numeri</a></p>`;
  posto.hidden = false;
}

inviaInSospeso();
for (const compito of [numeriDelleSfide, parola, sapivi, numeri]) compito().catch((errore) => console.error(errore));
