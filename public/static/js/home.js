// Pagina iniziale: la parola e la storia del giorno, i numeri delle partite di oggi, qualche numero
// del sito quando ce ne sono abbastanza, e l'invio delle risposte rimaste in sospeso.
import { caricaConteggi, carica, escape, giorniTra, indirizzo, inviaInSospeso, numero, oggiRoma, percentuale } from "./base.js";
import { delGiorno } from "./delgiorno.js";
import { parolaDelGiorno, riquadroParola } from "./parola.js";

const SEME_SAPIVI = 13121646;

async function numeriDelleSfide() {
  const oggi = oggiRoma();
  const imposta = (selettore, lancio) => {
    const link = document.querySelector(selettore);
    const n = giorniTra(lancio, oggi) + 1;
    if (link && n >= 1) link.textContent = `Gioca la partita n. ${n}`;
  };
  const [paisi, foto, proverbi] = await Promise.all([
    carica("dati/paisi.json").catch(() => null),
    carica("dati/foto.json").catch(() => null),
    carica("dati/proverbi.json").catch(() => null),
  ]);
  if (paisi) imposta("[data-paisi-link]", paisi.lancio);
  if (foto) imposta("[data-quannu-link]", foto.lancio);
  if (proverbi) imposta("[data-muttu-link]", proverbi.lancio);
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
  const comuni = Object.values(conteggi.comuni).filter((c) => c.n > 0).length;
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
