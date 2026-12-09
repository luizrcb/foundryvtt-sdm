/**
 * The compendium browser's persistent cache (IndexedDB), one record per pack: the entries the browser
 * built for it, descriptions included — so Babele's translation is kept. Reading and translating every
 * pack is the expensive part of the browser, and a second session takes them from here at once.
 *
 * Every record carries a stamp (system version, language, Babele version, the entry shape); a record from
 * another stamp is ignored. A compendium edited by hand keeps its old record until the browser's rebuild
 * clears them.
 */
const DB_NAME = 'sdm-compendium-browser';
const DB_VERSION = 1;
const STORE = 'packs';

let dbPromise = null;

/** The cache database, opened once (null when the browser refuses IndexedDB: no persistent cache, no error). */
function database() {
  dbPromise ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }).catch(error => {
    console.warn('SDM | Compendium browser: no persistent cache', error);
    dbPromise = null;
    return null;
  });
  return dbPromise;
}

/** Run work on the store; a failure only logs (the browser keeps working without the cache). */
async function run(mode, work) {
  const db = await database();
  if (!db) return null;
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const request = work(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(request?.result ?? null);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } catch (error) {
    console.warn('SDM | Compendium browser: cache operation failed', error);
    return null;
  }
}

/** Every record of this stamp, as a Map of pack id → entries. */
export async function readPackCache(stamp) {
  const db = await database();
  const found = new Map();
  if (!db) return found;
  return new Promise(resolve => {
    const tx = db.transaction(STORE, 'readonly');
    const request = tx.objectStore(STORE).openCursor();
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return;
      const record = cursor.value;
      if (record?.stamp === stamp && Array.isArray(record.entries)) found.set(cursor.key, record.entries);
      cursor.continue();
    };
    tx.oncomplete = () => resolve(found);
    tx.onerror = () => resolve(found);
    tx.onabort = () => resolve(found);
  });
}

/** Keep this pack's entries for the next session. */
export function writePackCache(stamp, packId, entries) {
  return run('readwrite', store => store.put({ stamp, entries }, packId));
}

/** Throw every record away (a pack was edited by hand: nothing says the stored entries are still true). */
export function clearPackCache() {
  return run('readwrite', store => store.clear());
}
