const DB_NAME = 'freeboard-s101';
const STORE = 'portrayals';
// A portrayal of a large cell packs to a few MB; this bounds the store to
// some hundred MB on a device that has seen many cells.
export const MAX_PORTRAYALS = 64;

interface StoredPortrayal {
  key: string;
  packed: Packed;
  at: number;
}

interface Packed {
  bytes: Uint8Array;
  gzip: boolean;
}

/**
 * Cells' drawing instructions kept in IndexedDB by their portrayal key, so
 * a cell seen before is drawn without running the portrayal rules.
 * Everything fails soft: without IndexedDB, or on any error, the cell is
 * just portrayed again.
 */
export class S101PortrayalStore {
  private db?: Promise<IDBDatabase | undefined>;

  constructor(
    private readonly factory: IDBFactory | null = globalThis.indexedDB ?? null,
    private readonly max = MAX_PORTRAYALS
  ) {}

  async get(key: string): Promise<string | undefined> {
    try {
      const db = await this.open();
      if (!db) {
        return undefined;
      }
      const found = await request<StoredPortrayal | undefined>(
        db.transaction(STORE, 'readonly').objectStore(STORE).get(key)
      );
      return found ? await unpack(found.packed) : undefined;
    } catch (err) {
      console.warn('S-101 portrayal store:', err);
      return undefined;
    }
  }

  async put(key: string, instructions: string): Promise<void> {
    try {
      const db = await this.open();
      if (!db) {
        return;
      }
      const packed = await pack(instructions);
      const tx = db.transaction(STORE, 'readwrite');
      const store = tx.objectStore(STORE);
      store.put({ key, packed, at: Date.now() } satisfies StoredPortrayal);
      const keys = await request<IDBValidKey[]>(store.index('at').getAllKeys());
      for (const old of keys.slice(0, Math.max(0, keys.length - this.max))) {
        store.delete(old);
      }
      await done(tx);
    } catch (err) {
      console.warn('S-101 portrayal store:', err);
    }
  }

  private open(): Promise<IDBDatabase | undefined> {
    if (!this.db) {
      const factory = this.factory;
      this.db = factory
        ? new Promise<IDBDatabase>((resolve, reject) => {
            const req = factory.open(DB_NAME, 1);
            req.onupgradeneeded = () => {
              const store = req.result.createObjectStore(STORE, {
                keyPath: 'key'
              });
              store.createIndex('at', 'at');
            };
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error);
          }).catch((err: unknown) => {
            console.warn('S-101 portrayal store:', err);
            return undefined;
          })
        : Promise.resolve(undefined);
    }
    return this.db;
  }
}

function request<T>(req: IDBRequest): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result as T);
    req.onerror = () => reject(req.error);
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

// Instructions repeat a lot; gzip makes a cell's some tenth of the size.
async function pack(text: string): Promise<Packed> {
  const plain = new TextEncoder().encode(text);
  if (typeof CompressionStream === 'undefined') {
    return { bytes: plain, gzip: false };
  }
  return {
    bytes: await through(plain, new CompressionStream('gzip')),
    gzip: true
  };
}

async function unpack(packed: Packed): Promise<string> {
  const plain = packed.gzip
    ? await through(packed.bytes, new DecompressionStream('gzip'))
    : packed.bytes;
  return new TextDecoder().decode(plain);
}

async function through(
  bytes: Uint8Array,
  transform: CompressionStream | DecompressionStream
): Promise<Uint8Array> {
  const writer = transform.writable.getWriter();
  void writer
    .write(bytes as Uint8Array<ArrayBuffer>)
    .then(() => writer.close());
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = transform.readable.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    chunks.push(value);
    size += value.length;
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out;
}
