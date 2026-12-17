// GET /api/numeri — i numeri di Unni si? e dei contributi per la pagina «Maddiri in numeri».
// Quelli del quiz li calcola la pagina stessa da /api/conteggi, che è già pubblico.
import { contaPubblicati } from "../../lib/contributi.js";

const DURATA_CACHE_S = 300;

function risposta(dati, secondi = DURATA_CACHE_S, stato = 200) {
  return new Response(JSON.stringify(dati), {
    status: stato,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": `public, max-age=${secondi}`, "x-content-type-options": "nosniff" },
  });
}

/** Una conta che non deve far fallire tutto il resto (per esempio se una tabella non esiste ancora). */
async function conta(db, sql) {
  try {
    const riga = await db.prepare(sql).first();
    return riga ? riga.n : 0;
  } catch {
    return 0;
  }
}

export async function onRequestGet({ request, env, waitUntil }) {
  if (!env.DB) return risposta({ partite: 0, giocatori: 0, contributi: 0, avviso: "database non collegato" }, 60);
  const cache = typeof caches !== "undefined" ? caches.default : null;
  const chiave = new Request(new URL("/api/numeri", request.url).href);
  if (cache) {
    const salvata = await cache.match(chiave).catch(() => null);
    if (salvata) return salvata;
  }
  // le partite di Unni si? restano nel database 30 giorni: il conto è quello dell'ultimo mese
  const [partite, giocatori, contributi] = await Promise.all([
    conta(env.DB, "SELECT COUNT(*) AS n FROM paisi_partite WHERE finita = 1"),
    conta(env.DB, "SELECT COUNT(*) AS n FROM paisi_giocatori"),
    contaPubblicati(env.DB).catch(() => 0),
  ]);
  const r = risposta({ partite, giocatori, contributi, aggiornato: new Date().toISOString() });
  if (cache) waitUntil(cache.put(chiave, r.clone()).catch(() => {}));
  return r;
}
