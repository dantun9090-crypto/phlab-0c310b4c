export type WorkerCtx = {
  waitUntil?: (promise: Promise<unknown>) => void;
};

/**
 * Where to register work that must outlive the response.
 *
 * The deployed runtime calls the server entry with the request alone, so there
 * is no second `ctx` argument: the keep-alive hook is `request.waitUntil`.
 * Without it the runtime cancels background work (the post-publish refresh,
 * edge cache writes) as soon as the response has been sent.
 */
export function resolveWorkerCtx(request: Request, ctx?: WorkerCtx): WorkerCtx {
  if (ctx?.waitUntil) return ctx;
  const { waitUntil } = request as Request & WorkerCtx;
  return typeof waitUntil === "function" ? { waitUntil } : {};
}
