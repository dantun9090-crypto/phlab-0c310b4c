import { describe, expect, it, vi } from "vitest";
import { resolveWorkerCtx } from "../src/lib/worker-ctx";

describe("background work after a response", () => {
  it("is kept alive when the platform passes only the request", () => {
    const waitUntil = vi.fn();
    const request = Object.assign(new Request("https://phlabs.co.uk/"), { waitUntil });
    const work = Promise.resolve();
    resolveWorkerCtx(request).waitUntil?.(work);
    expect(waitUntil).toHaveBeenCalledWith(work);
  });
});
