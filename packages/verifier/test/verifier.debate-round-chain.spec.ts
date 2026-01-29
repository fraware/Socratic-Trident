import { describe, it, expect } from "vitest";
import { verifyDebateRoundChain } from "../src/revision.js";

describe("verifyDebateRoundChain", () => {
  it("verifies RFC6902 patches transform round-to-round position documents", () => {
    const rounds = [
      {
        round_number: 1,
        round_type: "position_generation",
        outputs: [
          {
            stance_id: "A",
            output_type: "position",
            output: { stance_id: "A", thesis: "x" }
          }
        ]
      },
      {
        round_number: 2,
        round_type: "revision",
        outputs: [
          {
            stance_id: "A",
            output_type: "revision",
            output: { stance_id: "A", thesis: "y" }
          }
        ],
        patches: [{ op: "replace", path: "/positions/A/thesis", value: "y" }]
      }
    ] as const;

    const result = verifyDebateRoundChain(rounds as any);
    expect(result.ok).toBe(true);
    expect(result.errors).toEqual([]);
  });

  it("fails fast when a revision round is missing patches", () => {
    const rounds = [
      {
        round_number: 1,
        round_type: "position_generation",
        outputs: [
          {
            stance_id: "A",
            output_type: "position",
            output: { stance_id: "A", thesis: "x" }
          }
        ]
      },
      {
        round_number: 2,
        round_type: "revision",
        outputs: [
          {
            stance_id: "A",
            output_type: "revision",
            output: { stance_id: "A", thesis: "y" }
          }
        ]
        // patches intentionally omitted
      }
    ] as const;

    const result = verifyDebateRoundChain(rounds as any);
    expect(result.ok).toBe(false);
    expect(result.errors.join("\n")).toMatch(/missing patches/);
  });
});

