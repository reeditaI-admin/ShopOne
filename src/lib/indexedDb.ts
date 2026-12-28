/**
 * Lightweight IndexedDB persistence for ShopOne chat history and large attached files
 * (keeps base64 images/PDFs out of Firestore 1MB docs and localStorage 5MB quota).
 */

const DB_NAME = "shopone_local_db";
const DB_VERSION = 1;
const STORE_CHAT = "chat_state";
const STORE_FILES = "attachment_blobs";

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_CHAT)) {
          db.createObjectStore(STORE_CHAT);
        }
        if (!db.objectStoreNames.contains(STORE_FILES)) {
          db.createObjectStore(STORE_FILES);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveChatHistoryToIdb<T>(key: string, messages: T[]): Promise<void> {
  const db = await openDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_CHAT, "readwrite");
      tx.objectStore(STORE_CHAT).put(messages, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function loadChatHistoryFromIdb<T>(key: string): Promise<T[] | null> {
  const db = await openDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_CHAT, "readonly");
      const req = tx.objectStore(STORE_CHAT).get(key);
      req.onsuccess = () => resolve(Array.isArray(req.result) ? (req.result as T[]) : null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveAttachmentToIdb(
  id: string,
  payload: { name: string; mimeType: string; dataUrl: string }
): Promise<void> {
  const db = await openDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_FILES, "readwrite");
      tx.objectStore(STORE_FILES).put(payload, id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function clearChatHistoryIdb(key: string): Promise<void> {
  const db = await openDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_CHAT, "readwrite");
      tx.objectStore(STORE_CHAT).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}
