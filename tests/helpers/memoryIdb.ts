export interface MemoryIdbFailureConfig {
  openError?: { name: string; message: string };
  blockedOnOpen?: boolean;
  failOnPutNth?: number;
  putError?: { name: string; message: string; code?: number };
}

interface StoreData {
  keyPath: string;
  records: Map<string, unknown>;
  indexes: Map<string, { keyPath: string; unique: boolean }>;
}

interface DbState {
  name: string;
  version: number;
  stores: Map<string, StoreData>;
}

function cloneRecord<T>(val: T): T {
  return val === undefined ? val : structuredClone(val);
}

function createDomException(name: string, message: string, code = 0): Error {
  const err = new Error(message) as Error & { name: string; code: number };
  err.name = name;
  err.code = code;
  return err;
}

class MemoryDOMStringList {
  private items: string[];
  constructor(items: Iterable<string>) {
    this.items = Array.from(items);
  }
  get length(): number {
    return this.items.length;
  }
  contains(value: string): boolean {
    return this.items.includes(value);
  }
  item(index: number): string | null {
    return this.items[index] ?? null;
  }
  [Symbol.iterator](): IterableIterator<string> {
    return this.items[Symbol.iterator]();
  }
}

class MemoryIDBRequest<T = unknown> {
  result!: T;
  error: Error | null = null;
  onsuccess: ((ev: unknown) => void) | null = null;
  onerror: ((ev: unknown) => void) | null = null;
}

class MemoryIDBOpenDBRequest extends MemoryIDBRequest<IDBDatabase> {
  onupgradeneeded: ((ev: unknown) => void) | null = null;
  onblocked: ((ev: unknown) => void) | null = null;
}

class MemoryIDBObjectStore {
  private storeName: string;
  private tx: MemoryIDBTransaction;

  constructor(storeName: string, tx: MemoryIDBTransaction) {
    this.storeName = storeName;
    this.tx = tx;
  }

  get name(): string {
    return this.storeName;
  }

  createIndex(indexName: string, keyPath: string, options?: IDBIndexParameters): void {
    const store = this.tx.getWorkingStore(this.storeName);
    store.indexes.set(indexName, {
      keyPath,
      unique: Boolean(options?.unique),
    });
  }

  get(key: IDBValidKey): IDBRequest<unknown> {
    const req = new MemoryIDBRequest<unknown>();
    this.tx.enqueueOp(() => {
      const store = this.tx.getWorkingStore(this.storeName);
      const val = store.records.get(String(key));
      req.result = val !== undefined ? cloneRecord(val) : undefined;
      req.onsuccess?.({ target: req });
    });
    return req as unknown as IDBRequest<unknown>;
  }

  getAll(): IDBRequest<unknown[]> {
    const req = new MemoryIDBRequest<unknown[]>();
    this.tx.enqueueOp(() => {
      const store = this.tx.getWorkingStore(this.storeName);
      req.result = Array.from(store.records.values()).map((v) => cloneRecord(v));
      req.onsuccess?.({ target: req });
    });
    return req as unknown as IDBRequest<unknown[]>;
  }

  clear(): IDBRequest<undefined> {
    const req = new MemoryIDBRequest<undefined>();
    this.tx.ensureWritable();
    this.tx.enqueueOp(() => {
      const store = this.tx.getWorkingStore(this.storeName);
      store.records.clear();
      req.result = undefined;
      req.onsuccess?.({ target: req });
    });
    return req as unknown as IDBRequest<undefined>;
  }

  put(value: Record<string, unknown>): IDBRequest<IDBValidKey> {
    const req = new MemoryIDBRequest<IDBValidKey>();
    this.tx.ensureWritable();
    this.tx.enqueueOp(() => {
      this.tx.checkPutFailure();
      const store = this.tx.getWorkingStore(this.storeName);
      const key = String(value[store.keyPath]);
      store.records.set(key, cloneRecord(value));
      req.result = key;
      req.onsuccess?.({ target: req });
    });
    return req as unknown as IDBRequest<IDBValidKey>;
  }
}

class MemoryIDBTransaction {
  readonly mode: IDBTransactionMode;
  error: Error | null = null;
  oncomplete: ((ev: unknown) => void) | null = null;
  onerror: ((ev: unknown) => void) | null = null;
  onabort: ((ev: unknown) => void) | null = null;

  private dbState: DbState;
  private workingStores: Map<string, StoreData>;
  private pendingOps: Array<() => void> = [];
  private aborted = false;
  private finished = false;
  private failureConfig: MemoryIdbFailureConfig;
  private putCounter: { count: number };

  constructor(
    dbState: DbState,
    storeNames: string[],
    mode: IDBTransactionMode,
    failureConfig: MemoryIdbFailureConfig,
    putCounter: { count: number }
  ) {
    this.dbState = dbState;
    this.mode = mode;
    this.failureConfig = failureConfig;
    this.putCounter = putCounter;
    this.workingStores = new Map();

    for (const name of storeNames) {
      const src = dbState.stores.get(name);
      if (!src) {
        throw createDomException('NotFoundError', `Object store "${name}" does not exist.`);
      }
      if (mode === 'readwrite') {
        const copiedRecords = new Map<string, unknown>();
        for (const [k, v] of src.records.entries()) {
          copiedRecords.set(k, cloneRecord(v));
        }
        this.workingStores.set(name, {
          keyPath: src.keyPath,
          records: copiedRecords,
          indexes: new Map(src.indexes),
        });
      } else {
        this.workingStores.set(name, src);
      }
    }

    queueMicrotask(() => this.flush());
  }

  ensureWritable(): void {
    if (this.mode !== 'readwrite') {
      throw createDomException('ReadOnlyError', 'Cannot mutate store in readonly transaction.');
    }
  }

  getWorkingStore(name: string): StoreData {
    const store = this.workingStores.get(name);
    if (!store) {
      throw createDomException('NotFoundError', `Store "${name}" not included in transaction.`);
    }
    return store;
  }

  checkPutFailure(): void {
    this.putCounter.count += 1;
    if (
      this.failureConfig.failOnPutNth !== undefined &&
      this.putCounter.count >= this.failureConfig.failOnPutNth
    ) {
      const errSpec = this.failureConfig.putError ?? {
        name: 'QuotaExceededError',
        message: 'Simulated IndexedDB storage quota exceeded.',
        code: 22,
      };
      throw createDomException(errSpec.name, errSpec.message, errSpec.code ?? 0);
    }
  }

  enqueueOp(op: () => void): void {
    if (this.aborted || this.finished) return;
    this.pendingOps.push(op);
  }

  objectStore(name: string): IDBObjectStore {
    if (!this.workingStores.has(name)) {
      throw createDomException('NotFoundError', `Store "${name}" not in transaction scope.`);
    }
    return new MemoryIDBObjectStore(name, this) as unknown as IDBObjectStore;
  }

  abort(): void {
    if (this.finished) return;
    this.aborted = true;
    this.finished = true;
    this.pendingOps = [];
    this.error = this.error ?? createDomException('AbortError', 'Transaction aborted.');
    this.onabort?.({ target: this });
  }

  private flush(): void {
    if (this.aborted || this.finished) return;
    try {
      while (this.pendingOps.length > 0) {
        if (this.aborted) return;
        const op = this.pendingOps.shift()!;
        op();
      }
      if (this.mode === 'readwrite') {
        for (const [name, store] of this.workingStores.entries()) {
          this.dbState.stores.set(name, store);
        }
      }
      this.finished = true;
      this.oncomplete?.({ target: this });
    } catch (err) {
      this.aborted = true;
      this.finished = true;
      this.pendingOps = [];
      this.error = err instanceof Error ? err : createDomException('AbortError', String(err));
      this.onerror?.({ target: this });
      this.onabort?.({ target: this });
    }
  }
}

class MemoryIDBDatabase {
  private dbState: DbState;
  private closed = false;
  private failureConfig: MemoryIdbFailureConfig;
  private putCounter = { count: 0 };
  onversionchange: ((ev: unknown) => void) | null = null;

  constructor(dbState: DbState, failureConfig: MemoryIdbFailureConfig) {
    this.dbState = dbState;
    this.failureConfig = failureConfig;
  }

  get name(): string {
    return this.dbState.name;
  }

  get version(): number {
    return this.dbState.version;
  }

  get objectStoreNames(): DOMStringList {
    return new MemoryDOMStringList(this.dbState.stores.keys()) as unknown as DOMStringList;
  }

  createObjectStore(name: string, options?: IDBObjectStoreParameters): IDBObjectStore {
    const keyPath = typeof options?.keyPath === 'string' ? options.keyPath : 'id';
    const store: StoreData = {
      keyPath,
      records: new Map(),
      indexes: new Map(),
    };
    this.dbState.stores.set(name, store);
    const dummyTx = new MemoryIDBTransaction(
      this.dbState,
      [name],
      'readwrite',
      this.failureConfig,
      this.putCounter
    );
    return new MemoryIDBObjectStore(name, dummyTx) as unknown as IDBObjectStore;
  }

  transaction(
    storeNames: string | Iterable<string>,
    mode: IDBTransactionMode = 'readonly'
  ): IDBTransaction {
    if (this.closed) {
      throw createDomException('InvalidStateError', 'Database connection is closing.');
    }
    const names = typeof storeNames === 'string' ? [storeNames] : Array.from(storeNames);
    return new MemoryIDBTransaction(
      this.dbState,
      names,
      mode,
      this.failureConfig,
      this.putCounter
    ) as unknown as IDBTransaction;
  }

  close(): void {
    this.closed = true;
  }
}

/**
 * Creates an in-memory IDBFactory that behaves like browser IndexedDB across reloads
 * and supports deterministic failure injection (unavailable, blocked, quota exceeded, rollback).
 */
export function createMemoryIdbEnvironment(initialFailure: MemoryIdbFailureConfig = {}) {
  const databases = new Map<string, DbState>();
  const failureConfig: MemoryIdbFailureConfig = { ...initialFailure };

  const factory: IDBFactory = {
    open(name: string, version = 1): IDBOpenDBRequest {
      const req = new MemoryIDBOpenDBRequest();
      queueMicrotask(() => {
        if (failureConfig.openError) {
          req.error = createDomException(
            failureConfig.openError.name,
            failureConfig.openError.message
          );
          req.onerror?.({ target: req });
          return;
        }
        if (failureConfig.blockedOnOpen) {
          req.onblocked?.({ target: req });
          return;
        }

        let state = databases.get(name);
        const isUpgrade = !state || state.version < version;
        if (!state) {
          state = { name, version, stores: new Map() };
          databases.set(name, state);
        } else if (state.version < version) {
          state.version = version;
        }

        const db = new MemoryIDBDatabase(state, failureConfig) as unknown as IDBDatabase;
        req.result = db;
        if (isUpgrade) {
          req.onupgradeneeded?.({ target: req });
        }
        req.onsuccess?.({ target: req });
      });
      return req as unknown as IDBOpenDBRequest;
    },
    deleteDatabase(name: string): IDBOpenDBRequest {
      const req = new MemoryIDBOpenDBRequest();
      queueMicrotask(() => {
        databases.delete(name);
        req.onsuccess?.({ target: req });
      });
      return req as unknown as IDBOpenDBRequest;
    },
    cmp(a: unknown, b: unknown): number {
      return String(a).localeCompare(String(b));
    },
    databases(): Promise<IDBDatabaseInfo[]> {
      return Promise.resolve(
        Array.from(databases.values()).map((d) => ({ name: d.name, version: d.version }))
      );
    },
  } as unknown as IDBFactory;

  return {
    factory,
    setFailureConfig(next: MemoryIdbFailureConfig) {
      Object.assign(failureConfig, next);
    },
    clearFailureConfig() {
      delete failureConfig.openError;
      delete failureConfig.blockedOnOpen;
      delete failureConfig.failOnPutNth;
      delete failureConfig.putError;
    },
    inspectRawStore(dbName: string, storeName: string): Map<string, unknown> | null {
      const db = databases.get(dbName);
      const store = db?.stores.get(storeName);
      if (!store) return null;
      return new Map(store.records);
    },
    seedRawStore(dbName: string, version: number, stores: Record<string, { keyPath: string; rows: Array<Record<string, unknown>> }>) {
      const map = new Map<string, StoreData>();
      for (const [storeName, spec] of Object.entries(stores)) {
        const records = new Map<string, unknown>();
        for (const row of spec.rows) {
          records.set(String(row[spec.keyPath]), cloneRecord(row));
        }
        map.set(storeName, {
          keyPath: spec.keyPath,
          records,
          indexes: new Map(),
        });
      }
      databases.set(dbName, { name: dbName, version, stores: map });
    },
  };
}
