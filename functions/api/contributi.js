// /api/contributi — POST: una nuova proposta (parola o proverbio), che resta in attesa di approvazione.
//                    GET: le proposte già approvate, per la pagina «Cunta puru tu».
import {
  Errore, controllaOrigine, json, leggiCorpo, leggiPubblicati, limitatore, oggiRoma, salvaProposta, validaProposta,
} from "../../lib/contributi.js";

// venti proposte all'ora dallo stesso indirizzo: con la rete del telefono molte persone hanno lo stesso
const troppi = limitatore(20, 60 * 60 * 1000);
const DURATA_CACHE_S = 60;

export async function onRequestPost({ request, env }) {
  try {
    if (!env.DB) throw new Errore("Il database non è ancora collegato.", 503);
    controllaOrigine(request);
    const proposta = validaProposta(await leggiCorpo(request));
    if (troppi(request.headers.get("cf-connecting-ip") || "sconosciuto")) {
      throw new Errore("Sono arrivate troppe proposte in poco tempo: riprova tra un'ora.", 429);
    }
    if (proposta) await salvaProposta(env.DB, proposta, oggiRoma());
    return json({ ok: true });
  } catch (errore) {
    if (errore instanceof Errore) return json({ ok: false, messaggio: errore.message }, errore.stato);
    console.error("proposta non salvata", errore);
    return json({ ok: false, messaggio: "Non sono riuscito a salvare la proposta: riprova tra poco." }, 500);
  }
}

export async function onRequestGet({ request, env, waitUntil }) {
  if (!env.DB) return json({ contributi: [], avviso: "database non collegato" }, 200, "public, max-age=60");
  const cache = typeof caches !== "undefined" ? caches.default : null;
  const chiave = new Request(new URL("/api/contributi", request.url).href);
  if (cache) {
    const salvata = await cache.match(chiave).catch(() => null);
    if (salvata) return salvata;
  }
  try {
    const risposta = json({ contributi: await leggiPubblicati(env.DB) }, 200, `public, max-age=${DURATA_CACHE_S}`);
    if (cache) waitUntil(cache.put(chiave, risposta.clone()).catch(() => {}));
    return risposta;
  } catch (errore) {
    console.error("lettura contributi non riuscita", errore);
    return json({ contributi: [], avviso: "database non disponibile" }, 503);
  }
}
