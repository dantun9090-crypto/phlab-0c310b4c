/**
 * Detects sign-in failures caused by the device's own storage rather than by
 * the credentials: a full disk, private mode, a corrupted IndexedDB, or an
 * IndexedDB that stops answering. Firebase Auth reports the last case as a
 * plain `Error("DB_TIMEOUT")` with no `auth/…` code — the password was
 * already accepted, only saving the session on the device failed — so the
 * sign-in must be retried on another storage backend instead of being shown
 * to the user as a failed login.
 */
export function isAuthStorageError(err: unknown): boolean {
  if (err == null) return false;
  const e = err as { code?: unknown; name?: unknown; message?: unknown };
  const code = typeof e.code === 'string' ? e.code : '';
  const name = typeof e.name === 'string' ? e.name : '';
  const message = typeof err === 'string' ? err : typeof e.message === 'string' ? e.message : '';
  return (
    code === 'auth/web-storage-unsupported' ||
    code === 'auth/internal-error' ||
    name === 'QuotaExceededError' ||
    /DB_TIMEOUT|indexedDB|full disk|QuotaExceeded|backing store/i.test(message)
  );
}

const IDB_BROKEN_KEY = 'php_auth_idb_broken';
const IDB_BROKEN_TTL_MS = 12 * 3600_000;
const FIREBASE_AUTH_DB = 'firebaseLocalStorageDb';
const FIREBASE_AUTH_STORE = 'firebaseLocalStorage';

/** Whether a stored "IndexedDB failed on this device" mark is still in force. */
export function isBrokenMarkLive(raw: string | null | undefined, nowMs: number): boolean {
  const at = Number(raw);
  return Number.isFinite(at) && at > 0 && nowMs - at < IDB_BROKEN_TTL_MS;
}

/** Remember that IndexedDB let a sign-in down, so the next attempts skip it. */
export function markIndexedDbBroken(): void {
  try {
    window.localStorage.setItem(IDB_BROKEN_KEY, String(Date.now()));
  } catch { /* storage blocked */ }
}

/**
 * Whether IndexedDB answers on this device right now. Firebase Auth keeps the
 * session there by default, and once it is selected a database that has
 * stopped answering cannot be swapped out again — every sign-in then fails
 * with DB_TIMEOUT although the password is right. Callers must check this
 * BEFORE choosing `indexedDBLocalPersistence` and use web storage otherwise.
 * Never rejects.
 */
export function indexedDbUsable(timeoutMs = 1500): Promise<boolean> {
  if (typeof window === 'undefined' || typeof indexedDB === 'undefined' || !indexedDB) {
    return Promise.resolve(false);
  }
  try {
    if (isBrokenMarkLive(window.localStorage.getItem(IDB_BROKEN_KEY), Date.now())) return Promise.resolve(false);
  } catch { /* storage blocked → probe anyway */ }

  return new Promise<boolean>((resolve) => {
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(ok);
    };
    const timer = setTimeout(() => finish(false), timeoutMs);

    // Read from Firebase's own store when it already exists (opening without
    // a version never creates or upgrades it); otherwise a scratch database.
    const probe = (name: string) => {
      try {
        const request = indexedDB.open(name);
        request.onerror = () => finish(false);
        request.onblocked = () => finish(false);
        request.onsuccess = () => {
          const database = request.result;
          try {
            if (!database.objectStoreNames.contains(FIREBASE_AUTH_STORE)) {
              database.close();
              finish(true);
              return;
            }
            const read = database.transaction(FIREBASE_AUTH_STORE, 'readonly').objectStore(FIREBASE_AUTH_STORE).get('probe');
            read.onsuccess = () => { database.close(); finish(true); };
            read.onerror = () => { database.close(); finish(false); };
          } catch {
            try { database.close(); } catch { /* ignore */ }
            finish(false);
          }
        };
      } catch {
        finish(false);
      }
    };

    const list = typeof indexedDB.databases === 'function' ? indexedDB.databases() : Promise.resolve([]);
    list
      .then((dbs) => probe(dbs.some((d) => d.name === FIREBASE_AUTH_DB) ? FIREBASE_AUTH_DB : 'phl_auth_probe'))
      .catch(() => probe('phl_auth_probe'));
  });
}

/**
 * True when Firebase refused a typed password. Current Firebase reports
 * `auth/invalid-credential`; older projects reported `auth/wrong-password`.
 */
export function isWrongPasswordError(err: unknown): boolean {
  const code = (err as { code?: unknown } | null)?.code;
  return (
    code === 'auth/wrong-password' ||
    code === 'auth/invalid-credential' ||
    code === 'auth/invalid-login-credentials'
  );
}
