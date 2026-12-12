// Le riggiole: mattonelle di maiolica che si colorano a ogni risposta.

const DISEGNI = [
  // quarti di cerchio agli angoli e rombo al centro
  (a, b) =>
    `<rect width="40" height="40" style="fill:${a}"/><path style="fill:${b}" d="M0 0h12A12 12 0 0 1 0 12zM40 0v12A12 12 0 0 1 28 0zM40 40H28a12 12 0 0 1 12-12zM0 40V28a12 12 0 0 1 12 12zM20 9l11 11-11 11L9 20z"/>`,
  // cerchio al centro e triangoli agli angoli
  (a, b) =>
    `<rect width="40" height="40" style="fill:${a}"/><circle cx="20" cy="20" r="10" style="fill:${b}"/><path style="fill:${b}" d="M0 0h10L0 10zM40 0v10L30 0zM40 40H30l10-10zM0 40V30l10 10z"/>`,
  // croce
  (a, b) =>
    `<rect width="40" height="40" style="fill:${a}"/><path style="fill:${b}" d="M16 0h8v16h16v8H24v16h-8V24H0v-8h16z"/><rect x="17" y="17" width="6" height="6" style="fill:${a}"/>`,
  // rombi concentrici
  (a, b) =>
    `<rect width="40" height="40" style="fill:${a}"/><path style="fill:${b}" d="M20 3l17 17-17 17L3 20z"/><path style="fill:${a}" d="M20 12l8 8-8 8-8-8z"/>`,
];

export const EMOJI = ["🟦", "🟨", "🟩", "🟫", "🟪", "🟥"];
export const EMOJI_VUOTA = "⬜";

/**
 * posizione: indice della domanda (sceglie il disegno)
 * colore: indice della risposta 0–5, "speciale" per «nessuna»/«non lo so», null se non ancora data
 */
export function riggiola(posizione, colore, { attuale = false, appena = false } = {}) {
  let a = "var(--rg-vuota)";
  let b = "var(--rg-vuota)";
  if (colore === "speciale") {
    a = "var(--smalto-2)";
    b = "var(--linea)";
  } else if (colore !== null && colore !== undefined) {
    a = `var(--rg-${colore + 1})`;
    b = "var(--carta)";
  }
  const classi = ["riggiola", attuale ? "attuale" : "", appena ? "appena" : ""].filter(Boolean).join(" ");
  return `<svg class="${classi}" viewBox="0 0 40 40" aria-hidden="true" focusable="false">${DISEGNI[posizione % DISEGNI.length](a, b)}</svg>`;
}

/** Indice di colore della risposta data a una domanda (o "speciale" / null). */
export function coloreRisposta(domanda, risposta) {
  if (!risposta) return null;
  const k = domanda.opzioni.findIndex((o) => o.id === risposta);
  return k < 0 ? "speciale" : k;
}

export function emojiRisposta(domanda, risposta) {
  const c = coloreRisposta(domanda, risposta);
  return typeof c === "number" ? EMOJI[c] : EMOJI_VUOTA;
}
