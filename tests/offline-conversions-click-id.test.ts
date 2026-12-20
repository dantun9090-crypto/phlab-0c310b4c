import { describe, it, expect } from "vitest";
import { csvCell, pickAdClickId } from "../src/routes/api/public/hooks/offline-conversions";

const W = "wbraid_ABCdef1234567";
const G = "gbraid_ABCdef1234567";
const C = "gclid_ABCdef12345678";

describe("pickAdClickId", () => {
  it("exports an order with only wbraid", () => {
    expect(pickAdClickId({ wbraid: W })).toBe(W);
  });
  it("exports an order with only gbraid", () => {
    expect(pickAdClickId({ gbraid: G })).toBe(G);
  });
  it("prefers gclid over wbraid", () => {
    expect(pickAdClickId({ gclid: C, wbraid: W })).toBe(C);
  });
  it("skips an order with no click id", () => {
    expect(pickAdClickId({})).toBe("");
    expect(pickAdClickId(undefined)).toBe("");
    expect(pickAdClickId({ gclid: "bad id!" })).toBe("");
  });
});

describe("conversion export cells", () => {
  it("rejects a click id a spreadsheet would read as a formula", () => {
    expect(pickAdClickId({ gclid: "-A1-A1-A1-A1" })).toBe("");
  });
  it("neutralises formula-leading cells", () => {
    expect(csvCell("-A1-A1")).toBe("'-A1-A1");
    expect(csvCell("=1+1")).toBe("'=1+1");
    expect(csvCell("Cj0KCQabc")).toBe("Cj0KCQabc");
  });
});
