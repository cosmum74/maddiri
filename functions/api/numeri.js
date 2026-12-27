// GET /api/numeri — i numeri di Unni si? e dei contributi per la pagina «Maddiri in numeri».
// Quelli del quiz li calcola la pagina stessa da /api/conteggi, che è già pubblico.
import { contaPubblicati } from "../../lib/contributi.js";
import { partiteUltimoMese } from "../../lib/paisi.js";

const DURATA_CACHE_S = 300;

function risposta(dati, secondi = DURATA_CACHE_S) {
  return new Response(JSON.stringify(dati), {
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": `public, max-age=${secondi}`, "x-content-type-options": "nosniff" },
  });
}

/** Un numero che non deve far fallire gli altri: se il database non risponde vale null («–» nella pagina). */
async function prova(conta) {
  try {
    return await conta();
  } catch (errore) {
    console.error("numeri:", errore);
    return null;
  }
}

export async function onRequestGet({ request, env, waitUntil }) {
  if (!env.DB) return risposta({ partite: null, contributi: null, avviso: "database non collegato" }, 60);
  const cache = typeof caches !== "undefined" ? caches.default : null;
  const chiave = new Request(new URL("/api/numeri", request.url).href);
  if (cache) {
    const salvata = await cache.match(chiave).catch(() => null);
    if (salvata) return salvata;
  }
  const [partite, contributi] = await Promise.all([
    prova(() => partiteUltimoMese(env.DB)),
    prova(() => contaPubblicati(env.DB)),
  ]);
  const completi = partite !== null && contributi !== null;
  const r = risposta({ partite, contributi, aggiornato: new Date().toISOString() }, completi ? DURATA_CACHE_S : 30);
  if (cache && completi) waitUntil(cache.put(chiave, r.clone()).catch(() => {}));
  return r;
}
