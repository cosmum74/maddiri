// «Cunta puru tu»: parole e proverbi proposti dai visitatori. Ogni proposta resta in attesa finché
// qualcuno con la parola segreta (SEGRETO_GESTIONE, impostata su Cloudflare) non la approva.
import { COMUNI as ELENCO_COMUNI } from "./paisi-dati.js";
import { REGOLE } from "./regole.js";

const NOMI_COMUNI = new Map(ELENCO_COMUNI.map(([id, nome]) => [id, nome]));

export const TIPI = ["parola", "muttu"];
export const STATI = ["attesa", "approvato", "scartato"];
const COMUNI = new Set(REGOLE.comuni);
export const MASSIMO_IN_ATTESA = 300;
const GIORNI_SCARTATI = 30;

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS contributi (
    id TEXT PRIMARY KEY,
    giorno TEXT NOT NULL,
    tipo TEXT NOT NULL,
    testo TEXT NOT NULL,
    significato TEXT NOT NULL,
    comune TEXT,
    stato TEXT NOT NULL DEFAULT 'attesa',
    deciso TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS contributi_stato ON contributi (stato, deciso)`,
];

let pronto = null;

export function preparaContributi(db) {
  if (!pronto) {
    pronto = db.batch(SCHEMA.map((sql) => db.prepare(sql))).catch((errore) => {
      pronto = null;
      throw errore;
    });
  }
  return pronto;
}

export class Errore extends Error {
  constructor(messaggio, stato = 400) {
    super(messaggio);
    this.stato = stato;
  }
}

export function json(dati, stato = 200, cache = "no-store") {
  return new Response(JSON.stringify(dati), {
    status: stato,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": cache, "x-content-type-options": "nosniff" },
  });
}

export function oggiRoma(data = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Rome", year: "numeric", month: "2-digit", day: "2-digit" }).format(data);
}

/** Limite di richieste per indirizzo, solo in memoria (l'indirizzo non viene mai salvato). */
export function limitatore(massimo, finestraMs) {
  const recenti = new Map(); // indirizzo → istanti delle ultime richieste
  return (indirizzo) => {
    const adesso = Date.now();
    const lista = (recenti.get(indirizzo) || []).filter((t) => adesso - t < finestraMs);
    const troppe = lista.length >= massimo;
    if (!troppe) lista.push(adesso); // oltre il limite l'elenco non cresce più
    recenti.set(indirizzo, lista);
    if (recenti.size > 5000) {
      for (const [k, v] of recenti) if (adesso - v[v.length - 1] > finestraMs) recenti.delete(k);
    }
    return troppe;
  };
}

export function controllaOrigine(request) {
  const origine = request.headers.get("origin");
  if (origine && origine !== new URL(request.url).origin) throw new Errore("Origine non ammessa.", 403);
}

export async function leggiCorpo(request, massimo = 4096) {
  if (Number(request.headers.get("content-length") || 0) > massimo) throw new Errore("Richiesta troppo grande.", 413);
  const testo = await request.text();
  if (testo.length > massimo) throw new Errore("Richiesta troppo grande.", 413);
  try {
    const corpo = JSON.parse(testo || "{}");
    if (!corpo || typeof corpo !== "object" || Array.isArray(corpo)) throw new Error();
    return corpo;
  } catch {
    throw new Errore("Richiesta non valida.");
  }
}

const pulisci = (testo) => String(testo ?? "").normalize("NFC").replace(/\s+/g, " ").trim();

/** Niente link, email o numeri lunghi (telefoni, documenti): le proposte non devono avere dati personali. */
function datiPersonali(testo) {
  if (/https?:|www\.|\.(com|it|net|org)\b|@/i.test(testo)) return true;
  // un telefono ha almeno nove cifre, anche separate da spazi, punti o trattini; gli anni («1860-1870») no
  return (testo.match(/\d[\d\s.\-/]*\d/g) || []).some((pezzo) => pezzo.replace(/\D/g, "").length >= 9);
}

/** Controlla una proposta. Restituisce i campi puliti, oppure null se è un invio automatico da ignorare. */
export function validaProposta(corpo) {
  if (pulisci(corpo.sito)) return null; // il campo nascosto lo riempiono solo i programmi automatici
  const tipo = String(corpo.tipo || "");
  if (!TIPI.includes(tipo)) throw new Errore("Scegli se è una parola o un proverbio.");
  const testo = pulisci(corpo.testo);
  const significato = pulisci(corpo.significato);
  if (testo.length < 2 || testo.length > 120) throw new Errore(tipo === "parola" ? "Scrivi la parola (al massimo 120 caratteri)." : "Scrivi il proverbio (al massimo 120 caratteri).");
  if (significato.length < 5 || significato.length > 500) throw new Errore("Spiega in poche parole cosa vuol dire (al massimo 500 caratteri).");
  if (datiPersonali(testo) || datiPersonali(significato)) throw new Errore("Togli link, email e numeri di telefono: qui non servono.");
  let comune = null;
  if (corpo.comune !== undefined && corpo.comune !== null && corpo.comune !== "") {
    comune = String(corpo.comune);
    if (!COMUNI.has(comune) || comune.startsWith("fuori")) throw new Errore("Comune sconosciuto: sceglilo dall'elenco che appare mentre scrivi.");
  }
  return { tipo, testo, significato, comune };
}

export async function salvaProposta(db, proposta, giorno) {
  await preparaContributi(db);
  const { n } = await db.prepare("SELECT COUNT(*) AS n FROM contributi WHERE stato = 'attesa'").first();
  if (n >= MASSIMO_IN_ATTESA) throw new Errore("Ci sono già tante proposte da leggere: riprova tra qualche giorno.", 503);
  const id = crypto.randomUUID();
  await db
    .prepare("INSERT INTO contributi (id, giorno, tipo, testo, significato, comune) VALUES (?1, ?2, ?3, ?4, ?5, ?6)")
    .bind(id, giorno, proposta.tipo, proposta.testo, proposta.significato, proposta.comune)
    .run();
  return id;
}

export async function leggiPubblicati(db, limite = 300) {
  await preparaContributi(db);
  const { results } = await db
    .prepare("SELECT tipo, testo, significato, comune, giorno FROM contributi WHERE stato = 'approvato' ORDER BY deciso DESC LIMIT ?1")
    .bind(limite)
    .all();
  // il nome del comune insieme al codice: la pagina iniziale così non deve scaricare l'elenco dei comuni
  return results.map((r) => ({ ...r, nome_comune: r.comune ? NOMI_COMUNI.get(r.comune) || null : null }));
}

export async function contaPubblicati(db) {
  await preparaContributi(db);
  const { n } = await db.prepare("SELECT COUNT(*) AS n FROM contributi WHERE stato = 'approvato'").first();
  return n;
}

/** Per la pagina di gestione: tutte le proposte di uno stato, le più recenti prima. */
export async function leggiPerStato(db, stato, limite = 200) {
  await preparaContributi(db);
  // le proposte scartate si cancellano davvero dopo un mese
  const limiteScartati = new Date(Date.now() - GIORNI_SCARTATI * 86400000).toISOString();
  await db.prepare("DELETE FROM contributi WHERE stato = 'scartato' AND deciso < ?1").bind(limiteScartati).run();
  const ordine = stato === "attesa" ? "giorno ASC, rowid ASC" : "deciso DESC";
  const { results } = await db
    .prepare(`SELECT id, giorno, tipo, testo, significato, comune, stato, deciso FROM contributi WHERE stato = ?1 ORDER BY ${ordine} LIMIT ?2`)
    .bind(stato, limite)
    .all();
  return results;
}

export async function decidi(db, id, stato) {
  await preparaContributi(db);
  const r = await db
    .prepare("UPDATE contributi SET stato = ?1, deciso = ?2 WHERE id = ?3")
    .bind(stato, stato === "attesa" ? null : new Date().toISOString(), id)
    .run();
  if (!r.meta || r.meta.changes !== 1) throw new Errore("Proposta non trovata.", 404);
}

/**
 * La parola segreta come la si confronta: gli apostrofi e le virgolette «curvi» che mettono i telefoni
 * valgono come quelli dritti, e gli spazi all'inizio e alla fine non contano.
 */
export function normalizzaSegreto(testo) {
  return String(testo ?? "").normalize("NFC").replace(/[‘’`´]/g, "'").replace(/[“”«»]/g, '"').trim();
}

/** Confronto che impiega lo stesso tempo comunque vada (per la parola segreta). */
export function uguali(a, b) {
  const x = new TextEncoder().encode(String(a));
  const y = new TextEncoder().encode(String(b));
  let diversi = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diversi |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diversi === 0;
}
