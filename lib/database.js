// Accesso al database D1 (collegato al progetto Cloudflare con il nome DB).

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS invii (
    id TEXT PRIMARY KEY,
    giorno TEXT NOT NULL,
    tipo TEXT NOT NULL,
    versione INTEGER NOT NULL,
    comune TEXT NOT NULL,
    eta TEXT,
    parla TEXT,
    ripetuto INTEGER NOT NULL DEFAULT 0,
    sospetto INTEGER NOT NULL DEFAULT 0,
    risposte TEXT NOT NULL,
    altro TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS conteggi (
    comune TEXT PRIMARY KEY,
    n INTEGER NOT NULL DEFAULT 0,
    dati TEXT NOT NULL DEFAULT '{}'
  )`,
];

let pronto = null;

/** Crea le tabelle se non esistono (una volta per istanza). */
export function preparaDatabase(db) {
  if (!pronto) {
    pronto = db.batch(SCHEMA.map((sql) => db.prepare(sql))).catch((errore) => {
      pronto = null;
      throw errore;
    });
  }
  return pronto;
}

/** Percorso JSON sicuro: gli id sono già controllati (solo minuscole e numeri). */
function percorso(domanda, opzione) {
  return `$."${domanda}"."${opzione}"`;
}

/**
 * Salva un invio. Restituisce false se lo stesso invio era già arrivato (doppio clic, rete lenta).
 * Gli invii ripetuti dallo stesso browser, o fatti in pochi secondi, vengono conservati ma non
 * contano nelle mappe.
 */
export async function salvaInvio(db, dati, versione, oggi) {
  const nuovo = await db
    .prepare(
      `INSERT INTO invii (id, giorno, tipo, versione, comune, eta, parla, ripetuto, sospetto, risposte, altro)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
       ON CONFLICT(id) DO NOTHING RETURNING id`,
    )
    .bind(
      dati.id,
      oggi,
      dati.tipo,
      versione,
      dati.comune,
      dati.eta || null,
      dati.parla || null,
      dati.ripetuto ? 1 : 0,
      dati.sospetto ? 1 : 0,
      JSON.stringify(dati.risposte),
      Object.keys(dati.altro).length ? JSON.stringify(dati.altro) : null,
    )
    .first();
  if (!nuovo) return false;
  if (dati.ripetuto || dati.sospetto) return true;

  const coppie = Object.entries(dati.risposte).map(([q, o]) => percorso(q, o));
  const nuovi = coppie.map((_, i) => `?${i + 2}, 1`).join(", ");
  const aggiorna = coppie.map((_, i) => `?${i + 2}, COALESCE(json_extract(dati, ?${i + 2}), 0) + 1`).join(", ");
  const piu = dati.tipo === "base" ? 1 : 0;
  await db
    .prepare(
      `INSERT INTO conteggi (comune, n, dati) VALUES (?1, ${piu}, json_set('{}', ${nuovi}))
       ON CONFLICT(comune) DO UPDATE SET n = n + ${piu}, dati = json_set(dati, ${aggiorna})`,
    )
    .bind(dati.comune, ...coppie)
    .run();
  return true;
}

export async function leggiConteggi(db) {
  const { results } = await db.prepare("SELECT comune, n, dati FROM conteggi").all();
  const comuni = {};
  let totale = 0;
  for (const riga of results) {
    comuni[riga.comune] = { n: riga.n, r: JSON.parse(riga.dati) };
    totale += riga.n;
  }
  return { totale, comuni };
}
