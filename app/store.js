// Browser storage: the opened projects, what is known about each take, the sound of each take, and settings.
// The sound is kept apart, so that a phone does not hold every take in memory.
let open;
const db = () => open ??= new Promise((ok, no) => {
  const q = indexedDB.open('voicebooth', 2);
  q.onupgradeneeded = e => {
    const d = q.result, tx = q.transaction;
    if (e.oldVersion < 1) {
      d.createObjectStore('projects', { keyPath: 'id' });
      d.createObjectStore('state', { keyPath: 'id' });
      d.createObjectStore('takes', { keyPath: 'id' }).createIndex('project', 'project');
    }
    d.createObjectStore('sounds');
    if (e.oldVersion === 1) tx.objectStore('takes').openCursor().onsuccess = c => {   // takes of the first version hold their sound
      const at = c.target.result;
      if (!at) return;
      const { wav, ...take } = at.value;
      if (wav) { tx.objectStore('sounds').put(wav, take.id); at.update(take); }
      at.continue();
    };
  };
  q.onsuccess = () => { q.result.onversionchange = () => { q.result.close(); open = null; }; ok(q.result); };
  q.onerror = () => no(q.error);
  q.onblocked = () => no(new Error('Close the other voicebooth tabs, then open this page again.'));
}).catch(e => { open = null; throw e; });

async function run(stores, mode, work) {
  const tx = (await db()).transaction(stores, mode), req = work(tx);
  return new Promise((ok, no) => {
    tx.oncomplete = () => ok(req?.result);
    tx.onerror = tx.onabort = () => no(tx.error || new Error('storage failed'));
  });
}
export const put = (store, value) => run(store, 'readwrite', t => t.objectStore(store).put(value));
export const get = (store, id) => run(store, 'readonly', t => t.objectStore(store).get(id));
export const all = store => run(store, 'readonly', t => t.objectStore(store).getAll());
export const takesOf = project => run('takes', 'readonly', t => t.objectStore('takes').index('project').getAll(project));
/** Private windows of Safari store no files, only plain bytes. */
export async function putProject(p) {
  try { await put('projects', p); } catch { await put('projects', { ...p, file: await p.file.arrayBuffer() }); }
}
export const fileOf = p => p.file instanceof Blob ? p.file : new Blob([p.file]);
/** A take and its sound are stored together or not at all. */
export const putTake = (take, wav) => run(['takes', 'sounds'], 'readwrite', t => {
  t.objectStore('takes').put(take);
  if (wav) t.objectStore('sounds').put(wav, take.id);
});
export const removeTake = id => run(['takes', 'sounds'], 'readwrite', t => { t.objectStore('takes').delete(id); t.objectStore('sounds').delete(id); });
export const eraseTakes = project => run(['takes', 'sounds'], 'readwrite', t => {
  t.objectStore('takes').index('project').openKeyCursor(IDBKeyRange.only(project)).onsuccess = e => {
    const c = e.target.result;
    if (c) { t.objectStore('takes').delete(c.primaryKey); t.objectStore('sounds').delete(c.primaryKey); c.continue(); }
  };
});

/** Asks the browser to keep the data. Returns what to tell the user, or ''. */
export async function safety() {
  try {
    const kept = await navigator.storage.persisted?.() || await navigator.storage.persist?.();
    const { quota = Infinity, usage = 0 } = await navigator.storage.estimate?.() ?? {};
    if (quota - usage < 60e6) return 'This device has little free space. Free some, or send the zip soon.';
    return kept ? '' : 'Send the zip when you finish. This browser may clear old takes.';
  } catch { return 'Send the zip when you finish. This browser may clear old takes.'; }
}
