# Judge Subsystem

The Judge subsystem evaluates debate outputs for epistemic quality, evidence discipline, and truth-seeking behavior.

## Purpose

Describe the judge scoring subsystem, how to run it deterministically, and how its outputs are represented in bundles without affecting committed invariants.

## Audience

Engineers working on evaluation/scoring, regression stability, or bundle display semantics.

## Last reviewed

2026-03-29

## Related

- `docs/TESTING.md` (recommended test order; targeted checks)
- `docs/RUNBOOK.md` (release gates and CI references)
- `packages/spec/invariants.ts` (committed-leaf invariants and non-committed sections)

## Features

- **Evidence Coverage Scoring**: Evaluates how well claims cite evidence, with heavy penalties for decoy citations
- **Dissent Quality Scoring**: Measures genuine disagreement and counterargument strength
- **Steelman Quality Scoring**: Assesses whether positions are the strongest versions and acknowledge vulnerabilities
- **Revision Readiness Scoring**: Evaluates whether positions specify what would change their minds (hinges/cruxes)
- **Deterministic Metrics**: Provides baseline metrics without requiring LLM calls
- **LLM-Enhanced Scoring**: Optional LLM-based scoring for nuanced rationales
- **Calibration Harness**: Anchors and stability checks for judge consistency

## Usage

```typescript
import { judgeDebateOutput } from "@trident/judge";

const result = await judgeDebateOutput({
  debate_output: debateOutput,
  evidence_pack: {
    provided: [...],
    retrieved: [...],
    decoy: [...]
  },
  inquiry: {
    questions: [...],
    answers: [...]
  }
}, {
  useLLM: true, // Optional: use LLM for nuanced scoring
  modelProvider: "openai",
  model: "gpt-4o-mini"
});

console.log(result.scores.overall.score); // 0-100
console.log(result.scores.evidence_coverage.metrics.decoy_citation_rate); // Should be 0
```

## Score Storage

Scores are stored in the bundle under `/eval/` section. **This section is non-committed** (not part of the Merkle tree) because:

1. **Evaluation is post-hoc**: Scores are computed after bundle commitment, so they cannot be part of the commitment hash
2. **Reproducibility**: Different judge models/versions may produce different scores, but the underlying bundle remains the same
3. **Analysis vs. Commitment**: Evaluation scores are for analysis and improvement, not part of the verifiable commitment

The `/eval/` section includes:

- `judge_scores`: All score dimensions with rationales
- `judge_metadata`: Judge version, timestamp, model used

## Calibration

Use `runCalibrationCheck()` to verify judge consistency against known anchors:

```typescript
import { runCalibrationCheck, CALIBRATION_ANCHORS } from '@trident/judge';

const check = await runCalibrationCheck(CALIBRATION_ANCHORS[0]);
console.log(check.passed); // true if within tolerance
```

Use `runStabilityCheck()` to verify judge consistency across multiple runs:

```typescript
import { runStabilityCheck } from '@trident/judge';

const stability = await runStabilityCheck(input, { runs: 3 });
console.log(stability.stable); // true if variance is low
```
