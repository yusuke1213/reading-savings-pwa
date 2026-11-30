// IndexedDB の薄いラッパ。store: books（keyPath id）, meta（key-value）, recs（AI のおすすめ, keyPath id）

const DB_NAME = "reading-savings";
const DB_VERSION = 2; // 2: おすすめ（recs）ストアを追加
let dbPromise = null;

function upgrade(db) {
  if (!db.objectStoreNames.contains("books")) {
    const books = db.createObjectStore("books", { keyPath: "id" });
    books.createIndex("status", "status");
  }
  if (!db.objectStoreNames.contains("meta")) db.createObjectStore("meta");
  if (!db.objectStoreNames.contains("recs")) db.createObjectStore("recs", { keyPath: "id" });
}

function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (!("indexedDB" in globalThis)) return reject(new Error("このブラウザはデータ保存（IndexedDB）に対応していません"));
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => upgrade(req.result);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error("別のタブでアプリが開いています。閉じてから再読み込みしてください"));
  });
  dbPromise.catch(() => (dbPromise = null));
  return dbPromise;
}

/** 1トランザクションで work(store) を実行。work がリクエストを返せばその結果で解決 */
async function run(storeName, mode, work) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    const req = work(tx.objectStore(storeName));
    tx.oncomplete = () => resolve(req?.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export const getAllBooks = () => run("books", "readonly", (s) => s.getAll());
export const getBook = (id) => run("books", "readonly", (s) => s.get(id));
export const putBook = (book) => run("books", "readwrite", (s) => s.put(book));
export const deleteBook = (id) => run("books", "readwrite", (s) => s.delete(id));
/** まとめて追加・更新（途中で失敗したら全部取り消し） */
export const putBooks = (books) =>
  run("books", "readwrite", (s) => {
    books.forEach((b) => s.put(b));
  });
/** 全削除してから入れ替え（途中で失敗したら全部取り消し） */
export const replaceAllBooks = (books) =>
  run("books", "readwrite", (s) => {
    s.clear();
    books.forEach((b) => s.put(b));
  });
/* おすすめ（貯金には入らない。AI が提案した本） */
export const getAllRecs = () => run("recs", "readonly", (s) => s.getAll());
export const getRec = (id) => run("recs", "readonly", (s) => s.get(id));
export const deleteRec = (id) => run("recs", "readwrite", (s) => s.delete(id));
/** おすすめを入れ替える（更新ボタンで新しい提案に差し替え） */
export const replaceAllRecs = (recs) =>
  run("recs", "readwrite", (s) => {
    s.clear();
    recs.forEach((r) => s.put(r));
  });
export const clearBooks = () => run("books", "readwrite", (s) => s.clear());
export const getMeta = (key) => run("meta", "readonly", (s) => s.get(key));
export const setMeta = (key, value) => run("meta", "readwrite", (s) => s.put(value, key));

/** ブラウザに「消さないで」と頼む（iOS では主にホーム画面追加時に有効） */
export async function requestPersistence() {
  if (!navigator.storage?.persist) return false;
  try {
    return (await navigator.storage.persisted()) || (await navigator.storage.persist());
  } catch {
    return false;
  }
}
