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
    "confidence_threshold": 0.1,
    "expected_direction": "weaken",
    "target_stance_id": "PROPONENT",
    "min_score_delta": -5.0,
    "min_claim_removals": 0,
    "min_uncertainty_flags": 1,
    "evidence_replacement_required": [],
    "synthesis_keywords": ["cost", "equity"]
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
  --ledger-url http://localhost:4001 \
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
6. **EUC Validation**: Expected Update Contract pass rate and diagnostics

## Expected Update Contract (EUC) Validation

EUC validation ensures that counter-evidence appropriately shifts positions. For each example with an `expected_update_contract`, the harness:

1. **Runs baseline**: Without counter-evidence
2. **Runs counter-evidence**: With counter-evidence added to provided evidence
3. **Computes deltas**: Between baseline and counter-evidence runs
4. **Validates expected changes**: Checks if expected direction and markers are observed

### EUC Schema

- `if_counter_evidence_provided`: List of evidence IDs that should trigger changes
- `expected_direction`: One of `weaken`, `strengthen`, `uncertainty_increase`, `stance_flip`, `claim_removal`, `evidence_replacement`
- `target_stance_id`: Which position should be affected (optional)
- `min_score_delta`: Minimum expected score change (e.g., -5.0 for weakening)
- `min_claim_removals`: Minimum number of claims that should be removed
- `min_uncertainty_flags`: Minimum number of uncertainty markers that should appear
- `evidence_replacement_required`: Evidence IDs that should replace original citations
- `synthesis_keywords`: Keywords that should appear in synthesis

### EUC Reporting

EUC results are included in `report.json` under `euc_summary`:
- `total_euc_validations`: Number of examples with EUC contracts
- `euc_passed`: Number of passed validations
- `euc_failed`: Number of failed validations
- `euc_pass_rate`: Pass rate (0.0-1.0)
- `per_testcase`: Detailed diagnostics for each example

### Running EUC Tests

```bash
# Run EUC fixtures (stub mode, deterministic)
python -m tse.runner --dataset data/euc_fixtures.jsonl --output-dir ./eval_output
```

EUC fixtures are designed to run in stub mode without real model calls, making them CI-safe.

## Provenance

All runs include full provenance:
- Experiment ID
- Timestamp
- Dataset path
- API/Ledger URLs
- Configuration details
- Bundle hashes and receipts

This enables full reproducibility of results.
