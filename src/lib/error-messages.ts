/**
 * Central mapper from raw backend/auth errors to customer-safe UK-English copy.
 * Customers must never see raw codes (DB_TIMEOUT, auth/…, PERMISSION_DENIED).
 * Raw details are logged to console + securityEvents (type `client_error`).
 */
import { logSecurityEvent } from '@/lib/security-events';

export const MSG_CONNECTION = 'Connection problem on our side — please try again in a moment.';
export const MSG_BAD_CREDENTIALS = 'Incorrect email or password.';
export const MSG_BAD_EMAIL = "That email address doesn't look right.";
export const MSG_TOO_MANY = 'Too many attempts — please wait a few minutes and try again.';
export const MSG_STORAGE = 'Your browser blocked sign-in storage — please allow cookies or try another browser.';
export const MSG_FALLBACK = 'Something went wrong — please try again.';

interface RawError { code: string; message: string }

function readRaw(err: unknown): RawError {
  if (err == null) return { code: 'unknown', message: '' };
  if (typeof err === 'string') return { code: 'unknown', message: err };
  const e = err as { code?: unknown; name?: unknown; message?: unknown };
  const code = e.code != null && String(e.code) ? String(e.code) : e.name ? String(e.name) : 'unknown';
  return { code, message: e.message != null ? String(e.message) : '' };
}

const CODE_MAP: Record<string, string> = {
  DB_TIMEOUT: MSG_CONNECTION,
  ETIMEDOUT: MSG_CONNECTION,
  ECONNRESET: MSG_CONNECTION,
  'deadline-exceeded': MSG_CONNECTION,
  unavailable: MSG_CONNECTION,
  'firestore/deadline-exceeded': MSG_CONNECTION,
  'firestore/unavailable': MSG_CONNECTION,
  'auth/network-request-failed': MSG_CONNECTION,
  'auth/internal-error': MSG_CONNECTION,
  PERMISSION_DENIED: MSG_CONNECTION,
  'permission-denied': MSG_CONNECTION,
  'firestore/permission-denied': MSG_CONNECTION,
  'auth/invalid-credential': MSG_BAD_CREDENTIALS,
  'auth/invalid-login-credentials': MSG_BAD_CREDENTIALS,
  'auth/wrong-password': MSG_BAD_CREDENTIALS,
  'auth/user-not-found': MSG_BAD_CREDENTIALS,
  'auth/invalid-email': MSG_BAD_EMAIL,
  'auth/too-many-requests': MSG_TOO_MANY,
  'auth/web-storage-unsupported': MSG_STORAGE,
  'auth/operation-not-supported-in-this-environment': MSG_STORAGE,
  QuotaExceededError: MSG_STORAGE,
  SecurityError: MSG_STORAGE,
};

const MESSAGE_RULES: [RegExp, string][] = [
  [/DB_TIMEOUT|ETIMEDOUT|deadline.?exceeded|\bunavailable\b|timed? ?out|failed to fetch|fetch failed|networkerror|load failed|network request failed/i, MSG_CONNECTION],
  [/PERMISSION_DENIED|permission-denied|missing or insufficient permissions/i, MSG_CONNECTION],
  [/too.?many.?requests/i, MSG_TOO_MANY],
  [/web.?storage|localstorage|indexeddb|cookies? (are )?(disabled|blocked)/i, MSG_STORAGE],
];

/** Map any thrown error to a friendly message. Never returns the raw code. */
export function getUserErrorMessage(err: unknown): string {
  const { code, message } = readRaw(err);
  if (CODE_MAP[code]) return CODE_MAP[code];
  for (const [re, msg] of MESSAGE_RULES) if (re.test(code) || re.test(message)) return msg;
  return MSG_FALLBACK;
}

/** True when a message looks technical (raw code, stack, JSON, HTTP dump) rather than customer copy. */
export function looksTechnical(message: string): boolean {
  const m = message.trim();
  if (!m) return true;
  return (
    /^[A-Z0-9_]{3,}$/.test(m) ||
    /\b[a-z-]+\/[a-z-]+\b/.test(m) && /auth\/|firestore\/|storage\/|functions\//.test(m) ||
    /firebase|firestore|PERMISSION_DENIED|DB_TIMEOUT|ETIMEDOUT|ECONN|deadline|undefined|null is not|TypeError|ReferenceError|SyntaxError|failed to fetch|fetch failed|NetworkError|Load failed|status code|HTTP \d{3}|\b5\d\d\b|stack|at \w+ \(|[{}\[\]]|unexpected token/i.test(m)
  );
}

/**
 * Checkout helper: keep a gateway's customer-safe message, map technical ones.
 * `fallback` is used for empty messages.
 */
export function getSafeGatewayMessage(err: unknown, fallback: string): string {
  const { message } = readRaw(err);
  if (!message) return fallback;
  return looksTechnical(message) ? getUserErrorMessage(err) : message;
}

/** Log raw error for the owner (console + securityEvents `client_error`). Fire-and-forget. */
export function reportClientError(err: unknown, context?: string): void {
  try {
    const { code, message } = readRaw(err);
    console.error('[client_error]', context ?? '', code, message, err);
    logSecurityEvent({
      type: 'client_error',
      errorType: code,
      message: message.slice(0, 300),
      meta: context ? { context } : undefined,
    });
  } catch { /* never break UI */ }
}

/** Map + log in one call. */
export function handleUserError(err: unknown, context?: string): string {
  reportClientError(err, context);
  return getUserErrorMessage(err);
}
