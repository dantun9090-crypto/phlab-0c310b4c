import { describe, expect, it } from "vitest";
import { MARKETING_HOURLY_CAP, releaseBudget } from "../src/lib/server/marketing-drip";

describe("marketing drip hourly cap", () => {
  it("caps at 70 emails per hour, leaving 30 of the host's 100 for order emails", () => {
    expect(MARKETING_HOURLY_CAP).toBe(70);
    expect(releaseBudget(0, 506)).toBe(70);
  });
  it("counts order emails already sent this hour against the cap", () => {
    expect(releaseBudget(30, 506)).toBe(40);
  });
  it("releases nothing once the hour is full", () => {
    expect(releaseBudget(70, 400)).toBe(0);
    expect(releaseBudget(120, 400)).toBe(0);
  });
  it("never releases more than are waiting", () => {
    expect(releaseBudget(0, 3)).toBe(3);
  });
});
