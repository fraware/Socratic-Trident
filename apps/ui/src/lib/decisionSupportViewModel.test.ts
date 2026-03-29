import { describe, it, expect } from "vitest";
import { buildDecisionSupportViewModel } from "./decisionSupportViewModel";
import { createMockDecisionSupport } from "@/mocks/data";

describe("buildDecisionSupportViewModel", () => {
  it("selects top options and keeps recommended option first", () => {
    const vm = buildDecisionSupportViewModel(createMockDecisionSupport());
    expect(vm.totalOptions).toBeGreaterThan(0);
    expect(vm.topOptions.length).toBeGreaterThan(0);
    expect(vm.topOptions[0]?.recommended).toBe(true);
    expect(vm.topOptions[0]?.confidenceIntervalText).toMatch(/%/);
  });

  it("returns empty model when payload is missing", () => {
    const vm = buildDecisionSupportViewModel(undefined);
    expect(vm.totalOptions).toBe(0);
    expect(vm.topOptions).toEqual([]);
  });
});
