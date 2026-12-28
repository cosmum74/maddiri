// Scelte «del giorno» uguali per tutti: la parola, la storia di «U sapivi?», i proverbi e le foto dei giochi.
import { casuale, giorniTra, mescola } from "./base.js";

const MESI = ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio", "agosto", "settembre", "ottobre", "novembre", "dicembre"];

/**
 * L'ordine di uscita nei giri che seguono un'aggiunta. Al primo giro passano per primi i nuovi arrivati e per
 * ultimi quelli usciti da poco (`recenti`, dal più vecchio); negli altri chi è uscito alla fine del giro prima
 * aspetta, così tra due uscite passa sempre almeno mezzo giro.
 */
function ordiniDopoUnAggiunta(ids, nuovi, recenti, seme) {
  const giri = [];
  return (giro) => {
    while (giri.length <= giro) {
      const ordine = mescola(ids, casuale(seme + giri.length * 7919));
      if (!giri.length) {
        const altri = ordine.filter((id) => !nuovi.has(id) && !recenti.includes(id));
        giri.push([...ordine.filter((id) => nuovi.has(id)), ...altri, ...recenti]);
      } else {
        const posto = new Map(giri[giri.length - 1].map((id, i) => [id, i]));
        const libero = (i) => ordine.findIndex((id) => posto.get(id) <= i + ids.length / 2);
        giri.push(ids.map((_, i) => ordine.splice(libero(i), 1)[0]));
      }
    }
    return giri[giro];
  };
}

const giaCalcolati = new Map();

/** Gli elementi usciti nell'ultimo mezzo giro prima del giorno `inizio`, dal più vecchio al più recente. */
function uscitiPrima(elenco, lancio, inizio, seme, quanti) {
  const prima = elenco.filter((x) => !x.dal || x.dal < inizio);
  const chiave = [seme, inizio, quanti, ...prima.map((x) => x.id)].join();
  if (!giaCalcolati.has(chiave)) {
    const usciti = new Set(); // dal più recente
    const giorni = Math.min(giorniTra(lancio, inizio), Math.ceil(prima.length / 2 / quanti));
    for (let g = 1; g <= giorni; g++) delGiorno(prima, lancio, spostaData(inizio, -g), seme, quanti).ids.forEach((id) => usciti.add(id));
    giaCalcolati.set(chiave, [...usciti].reverse());
  }
  return giaCalcolati.get(chiave);
}

/**
 * Gli elementi di un giorno: `quanti` di fila in un ordine mescolato col seme, che cambia a ogni giro
 * completo dell'elenco. `numero` è il numero del giorno contando da `lancio` (1 = il giorno del lancio).
 *
 * Un elemento aggiunto in seguito porta la data da cui entra nel gioco del giorno (`dal`). Fino al giorno
 * prima la scelta resta quella di sempre, così la partita non cambia sotto gli occhi di chi l'ha già
 * giocata; da quella data si ricomincia il giro con l'elenco più lungo.
 */
export function delGiorno(elenco, lancio, data, seme, quanti = 1) {
  const presenti = elenco.filter((x) => !x.dal || x.dal <= data);
  const inizio = presenti.reduce((ultima, x) => (x.dal > ultima ? x.dal : ultima), lancio);
  const ids = presenti.map((x) => x.id).sort();
  const n = ids.length;
  const ordineDelGiro = inizio === lancio
    ? (giro) => mescola(ids, casuale(seme + giro * 7919))
    : ordiniDopoUnAggiunta(ids, new Set(presenti.filter((x) => x.dal === inizio).map((x) => x.id)),
      uscitiPrima(presenti, lancio, inizio, seme, quanti), seme + giorniTra(lancio, inizio) * 104729);
  const scelti = [];
  for (let pos = giorniTra(inizio, data) * quanti; scelti.length < Math.min(quanti, n); pos++) {
    const id = ordineDelGiro(Math.floor(pos / n))[((pos % n) + n) % n];
    if (!scelti.includes(id)) scelti.push(id);
  }
  return { numero: giorniTra(lancio, data) + 1, ids: scelti };
}

/** La data `giorni` giorni dopo (o prima, se negativo) di 'AAAA-MM-GG'. */
export function spostaData(data, giorni) {
  const [a, m, g] = data.split("-").map(Number);
  return new Date(Date.UTC(a, m - 1, g + giorni)).toISOString().slice(0, 10);
}

/** «16 dicembre», oppure «1° marzo». Con `anno`, «16 dicembre 2026». */
export function dataScritta(data, anno = false) {
  const [a, m, g] = data.split("-").map(Number);
  return `${g === 1 ? "1°" : g} ${MESI[m - 1]}${anno ? ` ${a}` : ""}`;
}

/** Il nome del mese di una data ('AAAA-MM-GG' o 'AAAA-MM'): «dicembre». */
export const nomeDelMese = (data) => MESI[Number(data.slice(5, 7)) - 1];
