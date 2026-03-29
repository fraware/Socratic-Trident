import { describe, expect, it } from "vitest";
import { getCruxDisplayText, getCruxStableKey } from "./synthesisCrux";

describe("getCruxDisplayText", () => {
  it("prefers text over description when both exist", () => {
    expect(
      getCruxDisplayText({ text: "A", description: "B", hinge_id: "h1" })
    ).toBe("A");
  });

  it("uses description for debate-engine Hinge shape", () => {
    expect(
      getCruxDisplayText({
        hinge_id: "hinge_1",
        description: "What counts as success?",
        which_evidence_would_move: [],
        which_assumptions_drive: [],
      })
    ).toBe("What counts as success?");
  });

  it("handles string cruxes", () => {
    expect(getCruxDisplayText("Plain crux")).toBe("Plain crux");
  });
});

describe("getCruxStableKey", () => {
  it("uses hinge_id or crux_id", () => {
    expect(getCruxStableKey({ hinge_id: "h1" }, 0)).toBe("h1");
    expect(getCruxStableKey({ crux_id: "c1" }, 0)).toBe("c1");
  });

  it("falls back to index", () => {
    expect(getCruxStableKey({}, 3)).toBe("crux-3");
  });
});
