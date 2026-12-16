// Scelte «del giorno» uguali per tutti: la parola, la storia di «U sapivi?», i proverbi del gioco.
import { casuale, giorniTra, mescola } from "./base.js";

const MESI = ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio", "agosto", "settembre", "ottobre", "novembre", "dicembre"];

/**
 * Gli elementi di un giorno: `quanti` di fila in un ordine mescolato col seme, che cambia a ogni giro
 * completo dell'elenco. `numero` è il numero del giorno contando da `lancio` (1 = il giorno del lancio).
 */
export function delGiorno(elenco, lancio, data, seme, quanti = 1) {
  const numero = giorniTra(lancio, data) + 1;
  const ids = elenco.map((x) => x.id).sort();
  const n = ids.length;
  const scelti = [];
  for (let pos = (numero - 1) * quanti; scelti.length < Math.min(quanti, n); pos++) {
    const giro = Math.floor(pos / n);
    const ordine = mescola(ids, casuale(seme + giro * 7919));
    const id = ordine[((pos % n) + n) % n];
    if (!scelti.includes(id)) scelti.push(id);
  }
  return { numero, ids: scelti };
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
