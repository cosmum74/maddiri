// POST /api/risposta — riceve le risposte anonime del quiz.
import { preparaDatabase, salvaInvio } from "../../lib/database.js";
import { REGOLE } from "../../lib/regole.js";
import { valida } from "../../lib/valida.js";

const DIMENSIONE_MASSIMA = 8 * 1024;
const FINESTRA_MS = 10 * 60 * 1000;
const MASSIMO_PER_FINESTRA = 15;
const recenti = new Map(); // indirizzo -> istanti degli ultimi invii (solo in memoria, mai salvati)

function json(dati, stato = 200) {
  return new Response(JSON.stringify(dati), {
    status: stato,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" },
  });
}

function troppiInvii(indirizzo) {
  const adesso = Date.now();
  const lista = (recenti.get(indirizzo) || []).filter((t) => adesso - t < FINESTRA_MS);
  lista.push(adesso);
  recenti.set(indirizzo, lista);
  if (recenti.size > 5000) {
    for (const [k, v] of recenti) if (adesso - v[v.length - 1] > FINESTRA_MS) recenti.delete(k);
  }
  return lista.length > MASSIMO_PER_FINESTRA;
}

function oggiRoma() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Rome", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

export async function onRequestPost({ request, env }) {
  if (!env.DB) return json({ ok: false, messaggio: "Il database non è ancora collegato." }, 503);

  // solo dalle pagine del sito (i browser mandano sempre Origin con le richieste POST)
  const origine = request.headers.get("origin");
  if (origine && origine !== new URL(request.url).origin) return json({ ok: false, messaggio: "Origine non ammessa." }, 403);
  // niente letture inutili di corpi enormi: si guarda prima la dimensione dichiarata
  if (Number(request.headers.get("content-length") || 0) > DIMENSIONE_MASSIMA) {
    return json({ ok: false, messaggio: "Richiesta troppo grande." }, 413);
  }
  const testo = await request.text();
  if (testo.length > DIMENSIONE_MASSIMA) return json({ ok: false, messaggio: "Richiesta troppo grande." }, 413);
  let corpo;
  try {
    corpo = JSON.parse(testo);
  } catch {
    return json({ ok: false, messaggio: "Richiesta non valida." }, 400);
  }

  const controllo = valida(corpo);
  if (!controllo.ok) return json({ ok: false, messaggio: controllo.messaggio }, 400);

  const indirizzo = request.headers.get("cf-connecting-ip") || "sconosciuto";
  if (troppiInvii(indirizzo)) return json({ ok: false, messaggio: "Troppi invii in poco tempo: riprova più tardi." }, 429);

  try {
    await preparaDatabase(env.DB);
    const nuovo = await salvaInvio(env.DB, controllo.dati, REGOLE.versione, oggiRoma());
    return json({ ok: true, duplicato: !nuovo });
  } catch (errore) {
    console.error("salvataggio non riuscito", errore);
    return json({ ok: false, messaggio: "Il database non risponde: riprova più tardi." }, 503);
  }
}

export function onRequestGet() {
  return json({ ok: false, messaggio: "Usa POST." }, 405);
}
