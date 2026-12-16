// /api/gestione — solo per chi conosce la parola segreta (variabile SEGRETO_GESTIONE su Cloudflare).
//   GET  ?stato=attesa|approvato|scartato   elenco delle proposte
//   POST { id, stato }                       sposta una proposta: approvata, scartata o di nuovo in attesa
import {
  Errore, STATI, controllaOrigine, decidi, json, leggiCorpo, leggiPerStato, limitatore, uguali,
} from "../../lib/contributi.js";

const sbagliati = limitatore(10, 15 * 60 * 1000); // dieci tentativi sbagliati ogni quarto d'ora, poi si aspetta
const bloccati = new Map();

function autorizza(request, env) {
  if (!env.SEGRETO_GESTIONE) {
    throw new Errore("Manca la parola segreta: aggiungi SEGRETO_GESTIONE tra le variabili del progetto su Cloudflare.", 503);
  }
  const indirizzo = request.headers.get("cf-connecting-ip") || "sconosciuto";
  if ((bloccati.get(indirizzo) || 0) > Date.now()) throw new Errore("Troppi tentativi: riprova tra un quarto d'ora.", 429);
  const intestazione = request.headers.get("authorization") || "";
  const segreto = intestazione.startsWith("Bearer ") ? intestazione.slice(7) : "";
  if (!segreto || !uguali(segreto, env.SEGRETO_GESTIONE)) {
    if (sbagliati(indirizzo)) bloccati.set(indirizzo, Date.now() + 15 * 60 * 1000);
    throw new Errore("Parola segreta sbagliata.", 401);
  }
}

async function gestisci(contesto, azione) {
  const { request, env } = contesto;
  try {
    if (!env.DB) throw new Errore("Il database non è ancora collegato.", 503);
    controllaOrigine(request);
    autorizza(request, env);
    return json(await azione());
  } catch (errore) {
    if (errore instanceof Errore) return json({ ok: false, messaggio: errore.message }, errore.stato);
    console.error("gestione non riuscita", errore);
    return json({ ok: false, messaggio: "Qualcosa non ha funzionato: riprova tra poco." }, 500);
  }
}

export const onRequestGet = (contesto) =>
  gestisci(contesto, async () => {
    const stato = new URL(contesto.request.url).searchParams.get("stato") || "attesa";
    if (!STATI.includes(stato)) throw new Errore("Stato sconosciuto.");
    return { ok: true, stato, contributi: await leggiPerStato(contesto.env.DB, stato) };
  });

export const onRequestPost = (contesto) =>
  gestisci(contesto, async () => {
    const corpo = await leggiCorpo(contesto.request, 1024);
    if (!STATI.includes(corpo.stato) || typeof corpo.id !== "string" || corpo.id.length > 64) throw new Errore("Richiesta non valida.");
    await decidi(contesto.env.DB, corpo.id, corpo.stato);
    // l'elenco pubblico resta in cache un minuto: lo si toglie subito, così la decisione si vede
    if (typeof caches !== "undefined") {
      await caches.default.delete(new Request(new URL("/api/contributi", contesto.request.url).href)).catch(() => {});
    }
    return { ok: true };
  });
