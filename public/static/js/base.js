// Funzioni condivise da tutte le pagine.

/**
 * Radice del sito, ricavata dalla posizione di questo file: static/js/ oppure static/v/<versione>/, dove il
 * generatore copia i file così a ogni aggiornamento cambiano indirizzo (vedi strumenti/genera_sito.py).
 */
export const RADICE = new URL(import.meta.url.slice(0, import.meta.url.lastIndexOf("/static/") + 1));

export function indirizzo(percorso) {
  // nell'anteprima le cartelle non aprono da sole index.html: lo si aggiunge
  const pagina = ANTEPRIMA && percorso.endsWith("/") ? `${percorso}index.html` : percorso;
  return new URL(pagina, RADICE).href;
}

const memoria = new Map();

const TENTATIVI = 3;

/** Scarica un file JSON; se la rete fa cilecca (in treno, in galleria) riprova da solo un paio di volte. */
async function scarica(percorso) {
  for (let prova = 1; ; prova++) {
    try {
      const r = await fetch(indirizzo(percorso));
      if (!r.ok) throw new Error(`Impossibile caricare ${percorso} (${r.status})`);
      return await r.json();
    } catch (errore) {
      if (prova >= TENTATIVI) throw errore;
      await new Promise((ok) => {
        setTimeout(ok, 700 * prova);
      });
    }
  }
}

/** Carica un file JSON del sito una volta sola per pagina (se fallisce, la volta dopo riprova). */
export function carica(percorso) {
  if (!memoria.has(percorso)) {
    const richiesta = scarica(percorso);
    richiesta.catch(() => memoria.delete(percorso));
    memoria.set(percorso, richiesta);
  }
  return memoria.get(percorso);
}

/**
 * Esegue `compito` quando `elemento` sta per comparire sullo schermo (subito, se il browser non sa dirlo):
 * le cose in fondo alla pagina non si chiedono al server per chi non ci arriva.
 */
export function quandoSiVede(elemento, compito) {
  if (!elemento) return;
  if (!("IntersectionObserver" in window)) {
    compito();
    return;
  }
  const osservatore = new IntersectionObserver((voci) => {
    if (!voci.some((v) => v.isIntersecting)) return;
    osservatore.disconnect();
    compito();
  }, { rootMargin: "600px 0px" });
  osservatore.observe(elemento);
}

/** Segnale che interrompe una richiesta dopo `ms` millisecondi. */
function scadenza(ms) {
  if (AbortSignal.timeout) return AbortSignal.timeout(ms);
  const controllo = new AbortController();
  setTimeout(() => controllo.abort(), ms);
  return controllo.signal;
}

/** Anteprima statica (senza database): le pagine generate con --anteprima lo dichiarano. */
export const ANTEPRIMA = typeof document !== "undefined" && document.documentElement.hasAttribute("data-anteprima");

/** Conteggi delle risposte dal server; se il server non risponde entro 8 secondi, conteggi vuoti. */
export async function caricaConteggi() {
  if (ANTEPRIMA) return { totale: 0, comuni: {}, online: true };
  try {
    const r = await fetch(indirizzo("api/conteggi"), { headers: { accept: "application/json" }, signal: scadenza(8000) });
    if (!r.ok) throw new Error(String(r.status));
    const dati = await r.json();
    return { totale: dati.totale || 0, comuni: dati.comuni || {}, online: true };
  } catch {
    return { totale: 0, comuni: {}, online: false };
  }
}

export function normalizza(testo) {
  return testo
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/['’`]/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const R_TERRA = 6371;
const rad = (g) => (g * Math.PI) / 180;

export function distanzaKm(a, b) {
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R_TERRA * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Direzione da a verso b in gradi (0 = nord, 90 = est). */
export function direzione(a, b) {
  const y = Math.sin(rad(b.lon - a.lon)) * Math.cos(rad(b.lat));
  const x = Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) - Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(rad(b.lon - a.lon));
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

const PUNTI_CARDINALI = ["nord", "nord-est", "est", "sud-est", "sud", "sud-ovest", "ovest", "nord-ovest"];
export function puntoCardinale(gradi) {
  return PUNTI_CARDINALI[Math.round(gradi / 45) % 8];
}

/** Memoria locale del browser, che può mancare (navigazione privata, permessi). */
export const archivio = {
  leggi(chiave, predefinito = null) {
    try {
      const v = localStorage.getItem(chiave);
      return v === null ? predefinito : JSON.parse(v);
    } catch {
      return predefinito;
    }
  },
  scrivi(chiave, valore) {
    try {
      localStorage.setItem(chiave, JSON.stringify(valore));
      return true;
    } catch {
      return false;
    }
  },
  togli(chiave) {
    try {
      localStorage.removeItem(chiave);
    } catch {
      /* niente da fare */
    }
  },
};

export function escape(testo) {
  return String(testo ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

const numeri = new Intl.NumberFormat("it-IT");
export function numero(n) {
  return numeri.format(n);
}

export function percentuale(x) {
  return `${Math.round(x * 100)}%`;
}

/** Data di oggi nel fuso orario di Roma, come 'AAAA-MM-GG'. */
export function oggiRoma(data = new Date()) {
  const parti = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Rome", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(data);
  const v = Object.fromEntries(parti.map((p) => [p.type, p.value]));
  return `${v.year}-${v.month}-${v.day}`;
}

export function giorniTra(da, a) {
  const [y1, m1, d1] = da.split("-").map(Number);
  const [y2, m2, d2] = a.split("-").map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000);
}

/**
 * Millisecondi alla prossima mezzanotte di Roma. Vale anche nei giorni del cambio d'ora (23 o 25 ore):
 * a mezzanotte Roma è a UTC+1 d'inverno e a UTC+2 d'estate, perché l'ora cambia alle 2 o alle 3.
 */
export function msAMezzanotteRoma(adesso = new Date()) {
  const [a, m, g] = oggiRoma(adesso).split("-").map(Number);
  const domaniUtc = Date.UTC(a, m - 1, g + 1);
  const estate = domaniUtc - 2 * 3600000;
  const mezzanotte = oggiRoma(new Date(estate)) === oggiRoma(new Date(domaniUtc)) ? estate : domaniUtc - 3600000;
  return mezzanotte - adesso.getTime();
}

/**
 * Conto alla rovescia fino alla mezzanotte di Roma, scritto in `posto` come 05:42:17. Quando il giorno
 * cambia ricarica la pagina, una volta sola, così compaiono le partite nuove. Restituisce la funzione
 * che lo ferma.
 */
export function contoAllaRovescia(posto, giorno) {
  let fermo = false;
  const scorri = () => {
    if (fermo || !posto.isConnected) return ferma();
    if (oggiRoma() !== giorno) {
      ferma();
      location.reload();
      return;
    }
    const sec = Math.max(0, Math.floor(msAMezzanotteRoma() / 1000));
    posto.textContent = [Math.floor(sec / 3600), Math.floor((sec % 3600) / 60), sec % 60].map((v) => String(v).padStart(2, "0")).join(":");
  };
  const timer = setInterval(scorri, 1000);
  function ferma() {
    fermo = true;
    clearInterval(timer);
  }
  scorri();
  return ferma;
}

/** «a Palermo», ma «ad Agrigento»: la d eufonica davanti alla stessa vocale. */
export function preposizioneA(nome) {
  return /^[aàAÀ]/.test(String(nome)) ? "ad" : "a";
}

/** L'ultimo di un elenco: «… e Palermo», ma «… ed Enna». */
export const eUltimo = (nome) => `${/^[eè]/i.test(nome) ? "ed" : "e"} ${nome}`;

// davanti a otto, undici e ottanta l'articolo prende l'apostrofo
const ARTICOLI = { il: ["il ", "l'", "lo "], del: ["del ", "dell'", "dello "] };
const conApostrofo = (n) => n === 8 || n === 11 || (n >= 80 && n <= 89);

/** Una data con l'articolo davanti: «il 7 dicembre», «l'8 dicembre»; con «del»: «dell'8 dicembre». */
export const ilGiorno = (data, articolo = "il") => ARTICOLI[articolo][conApostrofo(parseInt(data, 10)) ? 1 : 0] + data;

/** Una percentuale con l'articolo davanti: «il 67%», «l'8%», «l'85%», «lo 0%»; con «del»: «dell'85%». */
export function ilPercento(quota, articolo = "il") {
  const n = Math.round(quota * 100);
  return `${ARTICOLI[articolo][n === 0 ? 2 : n === 1 || conApostrofo(n) ? 1 : 0]}${n}%`;
}

/** Generatore pseudo-casuale con seme (stesso seme, stessa sequenza su ogni dispositivo). */
export function casuale(seme) {
  let a = seme >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function mescola(lista, rnd = Math.random) {
  const copia = lista.slice();
  for (let i = copia.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [copia[i], copia[j]] = [copia[j], copia[i]];
  }
  return copia;
}

export function nuovoId() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/**
 * Condivide un testo: menu di condivisione del telefono se c'è, altrimenti copia negli appunti.
 * Restituisce 'condiviso', 'copiato' o 'annullato'.
 */
export async function condividi(testo, url) {
  const completo = url ? `${testo}\n${url}` : testo;
  if (navigator.share && matchMedia("(pointer: coarse)").matches) {
    try {
      await navigator.share({ text: completo });
      return "condiviso";
    } catch (e) {
      if (e && e.name === "AbortError") return "annullato";
    }
  }
  try {
    await navigator.clipboard.writeText(completo);
    return "copiato";
  } catch {
    const area = document.createElement("textarea");
    area.value = completo;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.append(area);
    area.select();
    area.setSelectionRange(0, completo.length);
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch {
      /* nemmeno così */
    }
    area.remove();
    return ok ? "copiato" : "fallito";
  }
}

/** Cosa dire dopo condividi(). «fallito» capita nei browser dentro Facebook, Instagram e simili. */
export const ESITO_CONDIVISIONE = {
  copiato: "Copiato: incollalo dove vuoi.",
  condiviso: "Condiviso.",
  annullato: "",
  fallito: "Da qui non riesco a copiare: apri la pagina in Chrome o Safari e riprova.",
};

export function linkWhatsApp(testo, url) {
  return `https://wa.me/?text=${encodeURIComponent(url ? `${testo}\n${url}` : testo)}`;
}

/** Indirizzo pubblico di una pagina (per i messaggi da condividere). */
export function indirizzoPubblico(percorso) {
  const u = new URL(percorso, RADICE);
  return u.protocol.startsWith("http") ? u.href.replace(/index\.html$/, "") : percorso;
}

const CODA = "unnisi.coda";
const MASSIMO_IN_CODA = 20;

function leggiCoda() {
  const coda = archivio.leggi(CODA, []);
  return Array.isArray(coda) ? coda.filter((x) => x && typeof x.id === "string") : [];
}

/** Mette da parte un invio non riuscito, per riprovare alla prossima visita. */
export function accoda(invio) {
  const coda = leggiCoda();
  if (!coda.some((x) => x.id === invio.id)) coda.push(invio);
  archivio.scrivi(CODA, coda.slice(-MASSIMO_IN_CODA));
}

export function inCoda(id) {
  return leggiCoda().some((x) => x.id === id);
}

/** Riprova a inviare le risposte rimaste in sospeso (per esempio per mancanza di rete). */
export async function inviaInSospeso() {
  if (ANTEPRIMA) return;
  const coda = leggiCoda();
  if (!coda.length) return;
  const chiusi = new Set(); // arrivati, o rifiutati per sempre (risposte non valide)
  for (const invio of coda) {
    try {
      const r = await fetch(indirizzo("api/risposta"), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(invio),
        signal: scadenza(10000),
      });
      // solo se ha risposto il nostro server: quando le funzioni di Cloudflare sono ferme (limite del giorno)
      // arriva una pagina di errore qualunque, e la risposta deve restare in coda
      const dati = await r.json().catch(() => null);
      if (typeof dati?.ok === "boolean" && r.status < 500 && r.status !== 429) chiusi.add(invio.id);
    } catch {
      /* ancora niente rete: resta in coda */
    }
  }
  // si rilegge la coda: nel frattempo la pagina potrebbe avere aggiunto un invio
  archivio.scrivi(CODA, leggiCoda().filter((x) => !chiusi.has(x.id)));
}
