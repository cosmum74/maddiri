// Pagina iniziale: numero della partita di oggi del gioco con Street View e invio delle risposte rimaste in sospeso.
import { carica, giorniTra, inviaInSospeso, oggiRoma } from "./base.js";

async function avvia() {
  inviaInSospeso();
  const link = document.querySelector("[data-paisi-link]");
  if (!link) return;
  const config = await carica("dati/paisi.json");
  const numero = giorniTra(config.lancio, oggiRoma()) + 1;
  if (numero >= 1) link.textContent = `Gioca la partita n. ${numero}`;
}

avvia().catch((errore) => console.error(errore));
