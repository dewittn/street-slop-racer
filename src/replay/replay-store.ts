import type { Film } from "./film";
import { packFilm, unpackFilm } from "./film-file";
import type { ReplayDetails, SavedReplay } from "./saved-replay";

type StoredFilm = { id: string; film: Uint8Array<ArrayBuffer> };

const DATABASE = "streetview-racer";
const VERSION = 1;
const REPLAYS = "replays";
const FILMS = "films";

export class ReplayStore {
  readonly #databases: IDBFactory;
  readonly #now: () => Date;
  #opened?: Promise<IDBDatabase>;

  constructor(databases: IDBFactory, now: () => Date = () => new Date()) {
    this.#databases = databases;
    this.#now = now;
  }

  async list(): Promise<SavedReplay[]> {
    const replays = await this.#run<SavedReplay[]>("readonly", (shelf) => shelf(REPLAYS).getAll());
    return replays.sort((a, b) => b.savedAt.localeCompare(a.savedAt));
  }

  async add(details: ReplayDetails, film: Film): Promise<SavedReplay> {
    const replay = { ...details, id: crypto.randomUUID(), savedAt: this.#now().toISOString() };
    const stored: StoredFilm = { id: replay.id, film: await packFilm(film) };
    await this.#run("readwrite", (shelf) => {
      shelf(FILMS).put(stored);
      return shelf(REPLAYS).put(replay);
    });
    return replay;
  }

  async filmOf(id: string): Promise<Film> {
    const stored = await this.#run<StoredFilm | undefined>("readonly", (shelf) => shelf(FILMS).get(id));
    if (!stored) throw new Error("its film is missing");
    return unpackFilm(stored.film);
  }

  async rename(replay: SavedReplay, name: string): Promise<void> {
    await this.#run("readwrite", (shelf) => shelf(REPLAYS).put({ ...replay, name }));
  }

  async remove(id: string): Promise<void> {
    await this.#run("readwrite", (shelf) => {
      shelf(FILMS).delete(id);
      return shelf(REPLAYS).delete(id);
    });
  }

  async #run<Result>(mode: IDBTransactionMode, work: (shelf: (name: string) => IDBObjectStore) => IDBRequest): Promise<Result> {
    const database = await this.#open();
    return new Promise((resolve, reject) => {
      const transaction = database.transaction([REPLAYS, FILMS], mode);
      const request = work((name) => transaction.objectStore(name));
      transaction.oncomplete = () => resolve(request.result as Result);
      transaction.onabort = () => reject(transaction.error ?? new Error("the browser stopped saving"));
    });
  }

  #open(): Promise<IDBDatabase> {
    this.#opened ??= new Promise<IDBDatabase>((resolve, reject) => {
      const request = this.#databases.open(DATABASE, VERSION);
      request.onupgradeneeded = () => {
        for (const name of [REPLAYS, FILMS]) request.result.createObjectStore(name, { keyPath: "id" });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error("the browser's storage didn't open"));
    }).catch((error: unknown) => {
      this.#opened = undefined;
      throw error;
    });
    return this.#opened;
  }
}
