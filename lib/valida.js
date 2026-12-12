// Controllo delle risposte inviate dal quiz. Usato dalla funzione /api/risposta.
import { REGOLE } from "./regole.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const COMUNI = new Set(REGOLE.comuni);
const DURATA_MINIMA = { base: 15, extra: 4 }; // sotto: salvato ma non conteggiato

function rifiuta(messaggio) {
  return { ok: false, messaggio };
}

/** Restituisce { ok: true, dati } con i soli campi ammessi, oppure { ok: false, messaggio }. */
export function valida(corpo) {
  if (!corpo || typeof corpo !== "object" || Array.isArray(corpo)) return rifiuta("Richiesta non valida.");
  if (corpo.sito) return rifiuta("Richiesta non valida.");
  if (typeof corpo.id !== "string" || !UUID.test(corpo.id)) return rifiuta("Identificativo non valido.");
  if (corpo.tipo !== "base" && corpo.tipo !== "extra") return rifiuta("Tipo non valido.");
  if (corpo.versione !== REGOLE.versione) return rifiuta("Il quiz è stato aggiornato: ricarica la pagina.");
  if (!COMUNI.has(corpo.comune)) return rifiuta("Comune non riconosciuto.");
  const eta = corpo.eta || "";
  const parla = corpo.parla || "";
  if (eta && !REGOLE.eta.includes(eta)) return rifiuta("Fascia d'età non valida.");
  if (parla && !REGOLE.parla.includes(parla)) return rifiuta("Risposta non valida.");
  const durata = Number(corpo.durata);
  const sospetto = !Number.isFinite(durata) || durata < DURATA_MINIMA[corpo.tipo];

  const risposte = corpo.risposte;
  if (!risposte || typeof risposte !== "object" || Array.isArray(risposte)) return rifiuta("Risposte mancanti.");
  const pulite = {};
  for (const [q, o] of Object.entries(risposte)) {
    const regola = REGOLE.domande[q];
    if (!regola || regola.gruppo !== corpo.tipo) return rifiuta("Domanda sconosciuta.");
    if (typeof o !== "string" || !regola.opzioni.includes(o)) return rifiuta("Risposta sconosciuta.");
    pulite[q] = o;
  }
  const attese = Object.entries(REGOLE.domande).filter(([, r]) => r.gruppo === corpo.tipo).map(([q]) => q);
  if (corpo.tipo === "base" && attese.some((q) => !(q in pulite))) return rifiuta("Mancano alcune risposte.");
  if (corpo.tipo === "extra" && Object.keys(pulite).length === 0) return rifiuta("Risposte mancanti.");

  const altro = {};
  if (corpo.altro && typeof corpo.altro === "object" && !Array.isArray(corpo.altro)) {
    for (const [q, testo] of Object.entries(corpo.altro).slice(0, 40)) {
      if (pulite[q] !== "nessuna" || typeof testo !== "string") continue;
      const t = testo.normalize("NFC").replace(/[\u0000-\u001f\u007f<>]/g, "").trim().slice(0, 40);
      if (t) altro[q] = t;
    }
  }

  return {
    ok: true,
    dati: {
      id: corpo.id,
      tipo: corpo.tipo,
      comune: corpo.comune,
      eta,
      parla,
      ripetuto: corpo.ripetuto === true,
      sospetto,
      risposte: pulite,
      altro,
    },
  };
}
