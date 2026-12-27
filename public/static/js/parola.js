// A parola dû jornu: una parola siciliana al giorno, uguale per tutti.
// Questo file serve sia alla pagina della parola sia al riquadro nella pagina iniziale.
import { carica, condividi, escape, ESITO_CONDIVISIONE, ilGiorno, indirizzo, indirizzoPubblico, oggiRoma } from "./base.js";
import { dataScritta, delGiorno, spostaData } from "./delgiorno.js";

const SEME = 20261217;
const GIORNI_PASSATI = 14;

/** La parola del giorno `data` (oggi, se non si dice). */
export async function parolaDelGiorno(data = oggiRoma()) {
  const dati = await carica("dati/parole.json");
  const { ids } = delGiorno(dati.parole, dati.lancio, data, SEME);
  return dati.parole.find((p) => p.id === ids[0]);
}

/** «sostantivo maschile, dal catalano» */
function categoria(p) {
  return [p.categoria, p.provenienza].filter(Boolean).join(", ");
}

function esempio(p) {
  return `
      <figure class="parola-esempio">
        <blockquote lang="scn"><p>${escape(p.esempio)}</p></blockquote>
        <figcaption>${escape(p.traduzione)}</figcaption>
      </figure>`;
}

/** Riquadro breve per la pagina iniziale. */
export function riquadroParola(p) {
  return `
    <p class="parola-voce" lang="scn">${escape(p.parola)}</p>
    <p class="parola-categoria">${escape(categoria(p))}</p>
    <p class="parola-significato">${escape(p.significato)}</p>
    ${esempio(p)}
    <p><a class="freccia" href="${indirizzo("parola/")}">Tutta la scheda della parola</a></p>`;
}

function schedaCompleta(p, quando) {
  return `
    <article class="parola-carta">
      <p class="parola-quando">${escape(quando)}</p>
      <p class="parola-voce" lang="scn">${escape(p.parola)}</p>
      <p class="parola-categoria">${escape(categoria(p))}</p>
      <p class="parola-significato">${escape(p.significato)}</p>
      ${esempio(p)}
      <h2>Da dove viene</h2>
      <p>${escape(p.origine)}</p>
      ${p.varianti ? `<h2>In altre zone</h2><p>${escape(p.varianti)}</p>` : ""}
      <p class="parola-azioni"><button type="button" class="bottone secondario" data-condividi>Condividi la parola</button></p>
      <p class="messaggio ok" data-condiviso role="status"></p>
    </article>`;
}

async function avvia(radice) {
  const dati = await carica("dati/parole.json");
  const oggi = oggiRoma();
  const perId = new Map(dati.parole.map((p) => [p.id, p]));
  const scelta = (data) => perId.get(delGiorno(dati.parole, dati.lancio, data, SEME).ids[0]);

  // i giorni passati, dal più recente, solo da quando la parola del giorno esiste
  const passati = [];
  for (let i = 1; i <= GIORNI_PASSATI; i++) {
    const data = spostaData(oggi, -i);
    if (data < dati.lancio) break;
    passati.push({ data, p: scelta(data) });
  }

  const mostra = () => {
    let richiesta = "";
    try {
      richiesta = decodeURIComponent(location.hash.slice(1));
    } catch {
      /* indirizzo storpiato: si mostra la parola di oggi */
    }
    const vecchia = passati.find((x) => x.p.id === richiesta);
    const p = vecchia ? vecchia.p : scelta(oggi);
    const quando = vecchia ? `La parola ${ilGiorno(dataScritta(vecchia.data), "del")}` : `Oggi, ${dataScritta(oggi)}`;
    const scheda = radice.querySelector("[data-scheda]");
    scheda.innerHTML = schedaCompleta(p, quando) + (vecchia ? `<p><a href="#">Torna alla parola di oggi</a></p>` : "");
    scheda.querySelector("[data-condividi]").addEventListener("click", async () => {
      // con l'id nell'indirizzo, chi apre il link domani trova la stessa parola e non quella di domani
      const esito = await condividi(`A parola dû jornu: ${p.parola}. ${p.significato}`, `${indirizzoPubblico("parola/")}#${p.id}`);
      scheda.querySelector("[data-condiviso]").textContent = ESITO_CONDIVISIONE[esito];
    });
    document.title = `${p.parola}: a parola dû jornu · Maddiri`;
  };

  if (passati.length) {
    radice.querySelector("[data-elenco]").innerHTML = passati
      .map((x) => `<li><a href="#${escape(x.p.id)}"><span class="parola-elenco-voce" lang="scn">${escape(x.p.parola)}</span> <span class="nota">${escape(dataScritta(x.data))}</span></a></li>`)
      .join("");
    radice.querySelector("[data-passate]").hidden = false;
  }
  window.addEventListener("hashchange", () => {
    mostra();
    radice.scrollIntoView({ block: "start" });
  });
  mostra();
}

const radice = document.querySelector("[data-parola]");
if (radice) {
  avvia(radice).catch((errore) => {
    console.error(errore);
    radice.querySelector("[data-scheda]").innerHTML = `<p class="avviso">Non riesco a caricare la parola di oggi. Ricarica la pagina tra poco.</p>`;
  });
}
