// Local destinations only. No database is opened until the user chooses browser storage.
import {fromJSON} from './model.js?v=2.2.10';

export function serializeCV(doc) {
  const data = JSON.stringify(doc, null, 2);
  if (new Blob([data]).size > 2000000) throw Error('size');
  try {
    const parsed = fromJSON(data);
    if (doc.basics.photo && !parsed.basics.photo) throw Error();
  } catch { throw Error('size'); }
  return data;
}

export async function readCV(file) {
  if (file.size > 2000000) throw Error('size');
  const data = await file.text();
  return {data, doc:fromJSON(data)};
}

// Only an explicit browser-mode choice may read an existing CV on startup.
export async function openBrowserCV(makeSample) {
  const store = browserStore();
  try {
    const [latest] = await store.list();
    if (latest) return {store, entry:latest, doc:fromJSON(latest.data)};
    const doc = makeSample();
    return {store, entry:await store.create(serializeCV(doc)), doc};
  } catch (error) {
    store.disconnect();
    throw error;
  }
}

// Every change checks the last revision in the same transaction as its write.
// A stale tab cannot overwrite another edit or re-create a deleted résumé.
export function browserStore() {
  let db;
  async function connect() {
    if (db) return db;
    const opened = await new Promise((resolve,reject)=>{
      const request = indexedDB.open('OpenWorkfolio.CVs', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('cvs',{keyPath:'id'});
      request.onerror = () => reject(request.error);
      request.onsuccess = () => resolve(request.result);
    });
    opened.onversionchange = () => { opened.close(); db = null; };
    opened.onclose = () => { db = null; };
    db = opened;
    return opened;
  }

  async function run(mode, operation) {
    const connection = db || await connect();
    return new Promise((resolve,reject)=>{
      const tx = connection.transaction('cvs',mode);
      let result;
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(tx.error || Error('conflict'));
      operation(tx.objectStore('cvs'), value => { result = value; }, () => tx.abort());
    });
  }
  function change(entry, data) {
    return run('readwrite',(store,done,conflict)=>{
      const get = store.get(entry.id);
      get.onsuccess = () => {
        if (!get.result || get.result.revision !== entry.revision) return conflict();
        if (data === undefined) store.delete(entry.id);
        else {
          const next = {...get.result,data,updated:Date.now(),revision:crypto.randomUUID()};
          store.put(next);
          done(next);
        }
      };
    });
  }
  return {
    list: () => run('readonly',(store,done)=>{
      const query = store.getAll();
      query.onsuccess = () => done(query.result.sort((a,b)=>b.updated-a.updated));
    }),
    create: data => run('readwrite',(store,done)=>{
      const entry = {id:crypto.randomUUID(), revision:crypto.randomUUID(), updated:Date.now(), data};
      store.add(entry);
      done(entry);
    }),
    save: (entry,data) => change(entry,data),
    remove: entry => change(entry),
    clear: () => run('readwrite',store=>store.clear()),
    disconnect() { db?.close(); db = null; }
  };
}

export async function writeCV(handle, data, previous) {
  // Only an explicit Save As may replace an arbitrary file selected by the user.
  const writer = await handle.createWritable({mode:'exclusive'});
  try {
    if (previous !== undefined) {
      const current = await handle.getFile();
      if (current.size > 2000000 || await current.text() !== previous) throw Error('conflict');
    }
    await writer.write(data);
    await writer.close();
  } catch (error) {
    await writer.abort().catch(()=>{});
    throw error;
  }
}
