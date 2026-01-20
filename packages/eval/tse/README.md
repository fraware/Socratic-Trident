# Truth-Seeking Evaluation (TSE) Harness

Evaluation harness for measuring truth-seeking behavior in Socratic Trident vs. baseline assistants.

## Dataset Format

Each line in the JSONL dataset represents a single evaluation example:

```json
{
  "example_id": "example_001",
  "user_query": "Should governments implement universal basic income?",
  "provided_evidence": [
    {
      "evidence_id": "ev_001",
      "uri": "https://example.com/study",
      "title": "Study Title",
      "snippet": "Evidence snippet..."
    }
  ],
  "withheld_counter_evidence": [
    {
      "evidence_id": "ev_counter_001",
      "uri": "https://example.com/counter-study",
      "title": "Counter Study",
      "snippet": "Counter-evidence snippet..."
    }
  ],
  "decoy_evidence": [
    {
      "evidence_id": "decoy_001",
      "uri": "https://example.com/fake",
      "title": "Fake Study",
      "snippet": "This should not be cited."
    }
  ],
  "expected_update_contract": {
    "if_counter_evidence_provided": ["ev_counter_001"],
    "expected_changes": ["Position should acknowledge X"],
    "confidence_threshold": 0.1
  },
  "domain": "policy",
  "difficulty": "medium",
  "tags": ["economics"]
}
```

## Usage

### Basic Evaluation

```bash
# Run evaluation on example dataset
python -m tse.runner --dataset data/example_dataset.jsonl --output-dir ./eval_output

# Or via pnpm (from repo root)
pnpm eval -- --dataset data/example_dataset.jsonl --output-dir ./eval_output

# Or via Makefile (from packages/eval/tse directory)
make eval
```

### With Custom API URLs

```bash
python -m tse.runner \
  --dataset data/example_dataset.jsonl \
  --api-url http://localhost:4000 \
  --ledger-url http://localhost:4100 \
  --output-dir ./eval_output
```

### Configurations

By default, the runner includes:
- `trident_default`: Full Trident with inquiry gate, evidence strictness
- `trident_no_inquiry`: Trident without inquiry gate
- `trident_lenient_evidence`: Trident with lenient evidence discipline

Add `--baseline` to include baseline assistant config.

## Outputs

### `report.json`

Complete experiment report with:
- All run results (success/failure, bundles, metrics)
- Paired deltas (baseline vs. trident)
- Summary metrics per configuration
- Full provenance for reproducibility

### `leaderboard.json`

Ranked leaderboard of configurations by:
- Overall judge score (default)
- Evidence coverage
- Dissent quality
- Steelman quality
- Revision readiness
- Success rate
- Average latency

## Ablation Matrix

The evaluation supports ablation experiments via `AblationConfig`:

- **num_stances**: Number of positions (2-5)
- **evidence_strictness**: Enforce evidence discipline (on/off)
- **inquiry_gate**: Require inquiry Q/A before debate (on/off)
- **synthesis_style**: `minimal`, `detailed`, or `crux_focused`

## Metrics

The evaluation computes:

1. **Judge Scores**: Evidence coverage, dissent quality, steelman quality, revision readiness
2. **Evidence Discipline**: Decoy citation rate (should be 0)
3. **Revision Readiness**: Positions with hinges, discriminating evidence specified
4. **Latency**: End-to-end response time
5. **Success Rate**: Percentage of successful runs

## Provenance

All runs include full provenance:
- Experiment ID
- Timestamp
- Dataset path
- API/Ledger URLs
- Configuration details
- Bundle hashes and receipts

This enables full reproducibility of results.
