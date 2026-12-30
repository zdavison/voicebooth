// Browser storage: the opened projects, their takes, and small settings for each project.
let open;
const db = () => open ??= new Promise((ok, no) => {
  const q = indexedDB.open('voicebooth', 1);
  q.onupgradeneeded = () => {
    q.result.createObjectStore('projects', { keyPath: 'id' });
    q.result.createObjectStore('state', { keyPath: 'id' });
    q.result.createObjectStore('takes', { keyPath: 'id' }).createIndex('project', 'project');
  };
  q.onsuccess = () => ok(q.result);
  q.onerror = () => no(q.error);
  q.onblocked = () => no(new Error('storage is blocked'));
}).catch(e => { open = null; throw e; });

async function run(store, mode, work) {
  const tx = (await db()).transaction(store, mode), req = work(tx.objectStore(store));
  return new Promise((ok, no) => {
    tx.oncomplete = () => ok(req?.result);
    tx.onerror = tx.onabort = () => no(tx.error || new Error('storage failed'));
  });
}
export const put = (store, value) => run(store, 'readwrite', s => s.put(value));
export const get = (store, id) => run(store, 'readonly', s => s.get(id));
export const all = store => run(store, 'readonly', s => s.getAll());
export const remove = (store, id) => run(store, 'readwrite', s => s.delete(id));
export const takesOf = project => run('takes', 'readonly', s => s.index('project').getAll(project));
export const eraseTakes = project => run('takes', 'readwrite', s => {
  s.index('project').openKeyCursor(IDBKeyRange.only(project)).onsuccess = e => {
    const c = e.target.result;
    if (c) { s.delete(c.primaryKey); c.continue(); }
  };
});
