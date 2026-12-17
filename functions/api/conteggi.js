// GET /api/conteggi — conteggi anonimi delle risposte, comune per comune.
import { leggiConteggi, preparaDatabase } from "../../lib/database.js";

const DURATA_MEMORIA_MS = 60 * 1000;
const DURATA_CACHE_S = 300;
let memoria = null;

function risposta(corpo, secondi = DURATA_CACHE_S) {
  return new Response(corpo, {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": `public, max-age=${secondi}`,
      "x-content-type-options": "nosniff",
    },
  });
}

export async function onRequestGet({ request, env, waitUntil }) {
  if (!env.DB) return risposta(JSON.stringify({ totale: 0, comuni: {}, avviso: "database non collegato" }), 60);
  if (memoria && Date.now() - memoria.quando < DURATA_MEMORIA_MS) return risposta(memoria.corpo);

  const cache = typeof caches !== "undefined" ? caches.default : null;
  const chiave = new Request(new URL("/api/conteggi", request.url).href);
  if (cache) {
    const salvata = await cache.match(chiave).catch(() => null);
    if (salvata) return salvata;
  }

  try {
    await preparaDatabase(env.DB);
    const dati = await leggiConteggi(env.DB);
    const corpo = JSON.stringify({ ...dati, aggiornato: new Date().toISOString() });
    memoria = { quando: Date.now(), corpo };
    const r = risposta(corpo);
    if (cache) waitUntil(cache.put(chiave, r.clone()).catch(() => {}));
    return r;
  } catch (errore) {
    console.error("lettura conteggi non riuscita", errore);
    if (memoria) return risposta(memoria.corpo, 60);
    return new Response(JSON.stringify({ totale: 0, comuni: {}, avviso: "database non disponibile" }), {
      status: 503,
      headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" },
    });
  }
}
