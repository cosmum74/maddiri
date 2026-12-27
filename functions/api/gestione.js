// /api/gestione — solo per chi conosce la parola segreta (variabile SEGRETO_GESTIONE su Cloudflare).
//   GET  ?stato=attesa|approvato|scartato   elenco delle proposte
//   GET  ?stato=classifica                   i nomi in classifica negli ultimi sette giorni
//   POST { id, stato }                       sposta una proposta: approvata, scartata o di nuovo in attesa
//   POST { nome, azione: togli|libera }      toglie un nome dalla classifica, o lo rende di nuovo disponibile
import {
  Errore, STATI, controllaOrigine, decidi, json, leggiCorpo, leggiPerStato, limitatore, normalizzaSegreto, oggiRoma, uguali,
} from "../../lib/contributi.js";
import { liberaNome, nomiInClassifica, svuotaClassifica, togliNome } from "../../lib/paisi.js";

const sbagliati = limitatore(10, 15 * 60 * 1000); // dieci tentativi sbagliati ogni quarto d'ora, poi si aspetta
const bloccati = new Map();

function autorizza(request, env) {
  if (!env.SEGRETO_GESTIONE) {
    throw new Errore("Manca la parola segreta: aggiungi SEGRETO_GESTIONE tra le variabili del progetto su Cloudflare.", 503);
  }
  const indirizzo = request.headers.get("cf-connecting-ip") || "sconosciuto";
  const adesso = Date.now();
  if ((bloccati.get(indirizzo) || 0) > adesso) throw new Errore("Troppi tentativi: riprova tra un quarto d'ora.", 429);
  if (bloccati.size > 1000) for (const [k, fino] of bloccati) if (fino <= adesso) bloccati.delete(k);
  // il browser la manda codificata (encodeURIComponent): nelle intestazioni non ci stanno accenti e simboli
  const intestazione = request.headers.get("authorization") || "";
  let segreto = intestazione.startsWith("Bearer ") ? intestazione.slice(7) : "";
  try {
    segreto = decodeURIComponent(segreto);
  } catch {
    /* non era codificata: si usa com'è */
  }
  segreto = normalizzaSegreto(segreto);
  if (!segreto || !uguali(segreto, normalizzaSegreto(env.SEGRETO_GESTIONE))) {
    if (sbagliati(indirizzo)) bloccati.set(indirizzo, adesso + 15 * 60 * 1000);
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
    if (stato === "classifica") return { ok: true, stato, ...(await nomiInClassifica(contesto.env.DB)) };
    if (!STATI.includes(stato)) throw new Errore("Stato sconosciuto.");
    return { ok: true, stato, contributi: await leggiPerStato(contesto.env.DB, stato) };
  });

export const onRequestPost = (contesto) =>
  gestisci(contesto, async () => {
    const corpo = await leggiCorpo(contesto.request, 1024);
    if (corpo.azione !== undefined) {
      if (!["togli", "libera"].includes(corpo.azione) || typeof corpo.nome !== "string" || !/^[a-z0-9]{3,40}$/.test(corpo.nome)) {
        throw new Errore("Richiesta non valida.");
      }
      const fatto = corpo.azione === "togli" ? await togliNome(contesto.env.DB, corpo.nome) : await liberaNome(contesto.env.DB, corpo.nome);
      if (!fatto) throw new Errore("Nome non trovato.", 404);
      await svuotaClassifica(oggiRoma(), new URL(contesto.request.url));
      return { ok: true };
    }
    if (!STATI.includes(corpo.stato) || typeof corpo.id !== "string" || corpo.id.length > 64) throw new Errore("Richiesta non valida.");
    await decidi(contesto.env.DB, corpo.id, corpo.stato);
    // l'elenco pubblico resta in cache un minuto: lo si toglie subito, così la decisione si vede
    if (typeof caches !== "undefined") {
      await caches.default.delete(new Request(new URL("/api/contributi", contesto.request.url).href)).catch(() => {});
    }
    return { ok: true };
  });
