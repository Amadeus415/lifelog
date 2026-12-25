/**
 * Photos taken while Lifelog couldn't be reached. They're kept on this device, through restarts,
 * until they can be sent.
 */
export interface Waiting {
  id: number;
  photos: File[];
  sectionIds: string[];
}

interface StoredPhoto {
  name: string;
  type: string;
  bytes: ArrayBuffer;
}

interface StoredRecord {
  id: number;
  photos: Array<StoredPhoto | File>;
  sectionIds: string[];
}

const STORE = 'photos';
let database: Promise<IDBDatabase> | undefined;

const done = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

async function store(mode: IDBTransactionMode) {
  database ??= (() => {
    const request = indexedDB.open('lifelog-outbox', 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'id', autoIncrement: true });
    return done(request);
  })();
  return (await database).transaction(STORE, mode).objectStore(STORE);
}

const revive = (photo: StoredPhoto | File): File =>
  photo instanceof File ? photo : new File([photo.bytes], photo.name, { type: photo.type });

export const outbox = {
  /** Reads bytes before opening the transaction so iOS camera temp files survive app restarts. */
  async add(photos: File[], sectionIds: string[]) {
    const packed: StoredPhoto[] = await Promise.all(
      photos.map(async (file) => ({ name: file.name, type: file.type, bytes: await file.arrayBuffer() })),
    );
    await done((await store('readwrite')).add({ photos: packed, sectionIds }));
  },
  async list(): Promise<Waiting[]> {
    const rows = await done((await store('readonly')).getAll() as IDBRequest<StoredRecord[]>);
    return rows.map((row) => ({ id: row.id, photos: row.photos.map(revive), sectionIds: row.sectionIds }));
  },
  count: async () => done((await store('readonly')).count()),
  remove: async (id: number) => done((await store('readwrite')).delete(id)),
};
