# Decision Intelligence Implementation Spec

**Purpose**: Implementation-focused spec for high-value UI decision-intelligence capabilities, aligned with contract-first and fail-closed behavior.
**Audience**: Product engineers and platform engineers implementing UI modules and contract changes.
**Last reviewed**: 2026-03-29.
**Related**: `docs/README.md`, `docs/SCHEMA_MANAGEMENT.md`, `docs/CONTRACT_VERSIONING.md`, `packages/spec/ui-contract/`.

## Purpose

Define a state-of-the-art implementation plan for five high-value UI capabilities:

1. Decision support layer (`What should I do now?`)
2. Evidence quality scoring (claim-level diagnostics)
3. Scenario simulator (assumption/crux sensitivity)
4. Longitudinal workspace (run-over-run comparison)
5. Actionable uncertainty handling (VoI-ranked backlog)

This document is implementation-focused, contract-first, and aligned with strict runtime validation and fail-closed behavior already adopted in this repository.

---

## Product Outcomes

These features should improve:

- Decision clarity: users can choose a next action quickly.
- Trust: users can inspect why outputs should be believed.
- Robustness: users can test recommendation sensitivity.
- Learning over time: users can compare drift and stability.
- Efficiency: users can resolve high-impact uncertainty first.

Primary north-star metric:

- **Decision Quality Throughput (DQT)** = % sessions that end with a selected action and explicit confidence rationale.

Supporting metrics:

- Time-to-decision
- Confidence calibration error
- Reversal rate after action
- Uncertainty resolution rate
- Repeat usage on the same question

---

## Design Principles

1. **Contract-first and fail-closed**  
   Any missing critical field must block rendering for that module with explicit contract mismatch details.

2. **Deterministic core, LLM optional**  
   Scoring and ranking pipelines should be deterministic and reproducible; LLM text should be explanatory only.

3. **Traceability by default**  
   Every recommendation and score should link to claim IDs, evidence IDs, and crux IDs.

4. **Counterfactual explainability**  
   Simulator outputs must explain what changed and why.

5. **Operational safety**  
   If confidence is low or evidence quality is weak, UI should default to "collect evidence first" pathways.

---

## Target Architecture

### Backend layers

- `packages/debate-engine`: produces structured debate artifacts
- `packages/judge`: computes deterministic scoring and diagnostics
- `apps/api`: assembles bundle, normalizes fields, enforces response contracts
- `packages/spec`: canonical OpenAPI + UI contracts

### Frontend layers

- `apps/ui/src/lib/types.ts`: strict types
- `apps/ui/src/lib/validation.ts`: runtime validators
- `apps/ui/src/pages/DebatePage.tsx`: fail-closed module gating
- New domain modules under `apps/ui/src/components/debate/` and `apps/ui/src/lib/`

### State strategy

- Server state: API responses via existing API client + query patterns
- Derived state: deterministic transforms in pure view-model helpers
- URL state: compare/simulator selection parameters for shareable links
- Local preferences: only non-semantic UI preferences (density, sort, panel open)

---

## Capability 1: Decision Support Layer

### Goal

Convert outputs into actionable options with explicit upside/downside and safe next step.

### Required contract shape

Add `debate_output.decision_support`:

- `options[]`:
  - `id`
  - `title`
  - `recommended` (boolean)
  - `expected_upside` (`text`, `score_0_100`)
  - `expected_downside` (`text`, `score_0_100`)
  - `time_to_impact` (`short|medium|long`)
  - `reversibility` (`high|medium|low`)
  - `cost_level` (`low|medium|high`)
  - `confidence_band` (`low`, `mid`, `high`)
  - `confidence_interval` (`low`, `high`)
  - `preconditions[]`
  - `kill_criteria[]`
  - `links` (`claim_ids[]`, `crux_ids[]`, `evidence_ids[]`)

### UI

Add `DecisionSupportPanel` on `DebatePage` between synthesis and tournament.

- Render top 3 options sorted by expected utility and risk-adjusted confidence.
- Show one-click "safe reversible next step".
- Show "earliest disconfirming signal" block.
- Expose rationale drawer with linked claims/evidence.

### Computation method (state of the art practical)

- Use a deterministic multi-criteria decision analysis (MCDA) baseline:
  - Utility = weighted combination of upside, downside, reversibility, confidence
- Use constrained LLM only to rewrite rationales for readability.
- Keep the numeric decision score deterministic and reproducible.

---

## Capability 2: Evidence Quality Scoring

### Goal

Provide fast trust inspection at claim granularity.

### Required contract shape

Add `debate_output.claim_evidence_diagnostics[]`:

- `claim_id`
- `evidence_strength_score` (0-100)
- `grade` (`A|B|C|D|F`)
- `dimensions`:
  - `source_quality`
  - `recency_score`
  - `corroboration_count`
  - `conflict_flags_count`
  - `citation_integrity`
  - `coverage`
- `supporting_evidence_ids[]`
- `conflicting_evidence_ids[]`
- `missing_evidence_notes[]`

### UI

Add `EvidenceStrengthPanel`:

- Claim table with sortable score columns.
- Grade badges and risk flags.
- Drill-down drawer with dimension-level explanations.

### Computation method (state of the art practical)

- Composite score from calibrated deterministic features.
- Penalize unknown/decoy citations aggressively.
- Add contradiction detection from claim/evidence mapping.
- Avoid opaque "LLM gave this score" logic for core metric.

### Implementation notes (current)

- Implemented as deterministic judge-layer diagnostics, attached to `debate_output.claim_evidence_diagnostics[]`.
- Runtime fail-closed gate uses `display.expected_claim_evidence_diagnostics` and UI validation blocks rendering on malformed payloads.
- Current deterministic score is a weighted composite over:
  - `source_quality` (20%)
  - `recency_score` (15%)
  - `corroboration_count` (15%)
  - `citation_integrity` (35%)
  - `coverage` (15%)
- Conflict penalties are applied post-composition (`-7` per conflict flag), then clamped to `[0,100]`.
- Grade mapping is deterministic: `A>=90`, `B>=80`, `C>=70`, `D>=60`, else `F`.

---

## Capability 3: Scenario Simulator

### Goal

Let users test sensitivity by toggling assumptions and crux outcomes.

### Required contract shape

Add `debate_output.simulation_model`:

- `assumptions[]` (`id`, `label`, `default_state`, `confidence`)
- `cruxes[]` (`id`, `states[]`, `default_state`)
- `dependency_edges[]`:
  - `from_type` (`assumption|crux`)
  - `from_id`
  - `to_type` (`claim|decision_option|ranking`)
  - `to_id`
  - `weight`
- `base_outcomes` (option ordering, confidence)

### UI

Add `ScenarioSimulatorPanel`:

- Toggle assumptions, set confidence sliders.
- Toggle crux resolution states.
- Show before/after deltas:
  - recommendation rank changes
  - confidence changes
  - impacted claims/options

### Computation method (state of the art practical)

- Sensitivity model (graph propagation) for instant response.
- Optional async full re-evaluation for high-precision mode.
- Display top impact drivers ("tornado list") for explainability.

### Implementation notes (current)

- Implemented as deterministic `debate_output.simulation_model` generation in debate-engine from assumptions, cruxes, argument graph dependencies, and decision-support option links.
- API bundle assembly normalizes simulator payload ranges/types and sets `display.expected_scenario_simulator=true` when simulator payload is present.
- UI uses strict runtime validation (`validateScenarioSimulatorContract`) and fail-closed gating in `DebatePage` whenever `expected_scenario_simulator=true`.
- `ScenarioSimulatorPanel` renders deterministic before/after deltas (rank changes, confidence changes, impacted entities, top impact drivers) with local toggle interactions.

## Capability 5: Actionable Uncertainty Handling

### Goal

Rank unknowns by Value of Information (VoI) and turn them into next actions.

### Required contract shape

Add `debate_output.uncertainty_backlog[]`:

- `id`
- `uncertainty_statement`
- `impact_on_top_decision` (0-100)
- `current_confidence_gap` (0-100)
- `resolution_feasibility` (`low|medium|high`)
- `estimated_cost_level` (`low|medium|high`)
- `voi_priority_score` (0-100)
- `suggested_follow_up_question`
- `suggested_evidence_request`
- `linked_claim_ids[]`
- `linked_crux_ids[]`

### UI

Add `UncertaintyBacklogPanel`:

- Ranked list with "High impact first" default sort.
- One-click:
  - "Add to inquiry queue"
  - "Generate targeted retrieval prompt"
  - "Mark resolved"

### Computation method (state of the art practical)

- Deterministic VoI heuristic:
  - VoI = impact * uncertainty gap * feasibility adjustment
- Keep transparent formula in tooltip for user trust.

---

## Contracts and Validation Strategy

1. Extend canonical schemas in `packages/spec/*`.
2. Mirror compatible schema in UI contracts where needed.
3. Add strict runtime validators in `apps/ui/src/lib/validation.ts`.
4. Enforce fail-closed render behavior in `DebatePage`.
5. Add unit tests for each validator and integration tests for fail-closed states.

Validation invariants:

- No panel renders when required contract block is malformed.
- Error path points to exact field path.
- Raw payload remains inspectable for debugging.

---

## Data Model and Storage Additions

### API persistence

For run history and compare:

- `run_id`
- `question_fingerprint`
- `session_id`
- `created_at`
- `model_provider`, `model_name`
- `config_hash`
- `bundle_hash`
- Derived diagnostics snapshots

### Indexing

- Index on `(question_fingerprint, created_at desc)`
- Index on `(session_id, created_at desc)`

---

## Performance and Scalability

- Precompute heavy diagnostics at bundle assembly time.
- Cache compare responses by `(run_a, run_b, schema_version)`.
- Use lazy-loaded UI sections for simulator and longitudinal compare.
- Keep simulator baseline client-side for sub-100ms interactivity.

Target latency budgets:

- Debate page initial render: < 1.5s on warm cache
- Simulator toggle response: < 100ms
- Compare load: < 800ms (cached), < 2.5s (cold)

---

## Security, Privacy, and Governance

- Reuse existing bundle redaction/visibility semantics.
- Ensure decision/uncertainty blocks contain no secret fields.
- Log model fallback usage and display clearly.
- Include policy-safe guards around recommendation language.

---

## Testing Matrix

### Unit

- Deterministic scoring formulas
- Simulator propagation math
- VoI ranking logic
- Runtime validators for each new contract block

### Integration

- API emits all required fields
- Bundle assembly normalization
- Compare endpoint diffs correctness

### E2E (UI)

- Decision panel renders with strict contract only
- Evidence drill-down details and sorting
- Simulator toggles update outputs
- Longitudinal compare diff visibility
- Uncertainty queue action flows

### Regression

- Fail-closed snapshots for missing required fields
- Backward compatibility tests where feasible

---

## Phased Rollout Plan

### Phase 1 (fast value, low risk)

- Decision support panel (deterministic MCDA + rationale links)
- Claim evidence diagnostics panel
- Uncertainty backlog with follow-up prompts

### Phase 2 (interactive depth)

- Scenario simulator v1 (graph sensitivity)
- Longitudinal timeline + basic run compare

### Phase 3 (advanced decision intelligence)

- Full structured compare with drift analytics
- High-fidelity re-evaluation mode for simulator
- VoI optimization with targeted retrieval integration

Feature flags:

- `UI_DECISION_SUPPORT`
- `UI_EVIDENCE_DIAGNOSTICS`
- `UI_SCENARIO_SIMULATOR`
- `UI_LONGITUDINAL_WORKSPACE`
- `UI_UNCERTAINTY_BACKLOG`

---

## Recommended File-Level Implementation Map

### Backend

- `packages/debate-engine/src/types.ts` (new contract blocks)
- `packages/debate-engine/src/orchestrator.ts` (emit baseline structures)
- `packages/judge/src/*` (diagnostic computations)
- `apps/api/src/bundle.ts` (normalization + assembly)
- `packages/spec/openapi.yaml` and `packages/spec/ui-contract/*` (contract updates)

### Frontend

- `apps/ui/src/lib/types.ts` (strict types)
- `apps/ui/src/lib/validation.ts` (new validators)
- `apps/ui/src/pages/DebatePage.tsx` (fail-closed panel gating)
- New components:
  - `DecisionSupportPanel.tsx`
  - `EvidenceStrengthPanel.tsx`
  - `ScenarioSimulatorPanel.tsx`
  - `RunComparisonPanel.tsx`
  - `UncertaintyBacklogPanel.tsx`

---

## Definition of Done

Each capability is done only when:

1. Contract fields are added and versioned.
2. Runtime validator exists and fails closed.
3. Unit + integration + E2E tests pass.
4. Metrics events are emitted and documented.
5. Documentation reflects final behavior and limits.

---

## Notes on "State-of-the-Art" Choices

This plan uses a hybrid approach that is state-of-the-art for reliability in decision products:

- Deterministic core scoring and sensitivity math for reproducibility and auditability.
- LLMs used for explanation quality, not for opaque core math.
- Contract-first fail-closed UI to prevent silent drift.
- Traceable links from recommendation to evidence/crux/claim.

This avoids the most common failure mode in AI products: high fluency with low controllability.

---

## Canonical API Additions

The fastest path is to keep these capabilities inside the existing debate bundle first, then add dedicated read APIs for compare and workspace.

### Extend debate run response

Primary source:

- `POST /v1/sessions/:id/debate/run`

New committed-or-display-adjacent payload blocks:

- `bundle.debate.debate_output.decision_support`
- `bundle.debate.debate_output.claim_evidence_diagnostics`
- `bundle.debate.debate_output.simulation_model`
- `bundle.debate.debate_output.uncertainty_backlog`

### New read APIs

- `GET /v1/runs?question_fingerprint=...`
- `GET /v1/runs/:run_id`
- `GET /v1/runs/:run_id/compare/:other_run_id`
- `POST /v1/runs/:run_id/simulate`
- `POST /v1/runs/:run_id/followups`

### Response design rules

- Every new object must include `version`.
- Every list item must have stable IDs.
- Every recommendation must include trace links.
- Every compute-heavy block should expose `computed_at` and `source_run_id`.

---

## Contract Sketches

These are reference shapes, not yet canonical schemas.

### `decision_support`

```json
{
  "version": "decision_support.v1",
  "computed_at": "2026-03-27T12:00:00.000Z",
  "options": [
    {
      "id": "opt_pilot_segment",
      "title": "Run a limited pilot in one segment",
      "recommended": true,
      "expected_upside": { "text": "Fast learning with bounded exposure", "score_0_100": 76 },
      "expected_downside": { "text": "Partial rollout may miss scale effects", "score_0_100": 34 },
      "time_to_impact": "short",
      "reversibility": "high",
      "cost_level": "low",
      "confidence_band": "mid",
      "confidence_interval": { "low": 0.54, "high": 0.78 },
      "preconditions": ["Define success metrics", "Assign decision owner"],
      "kill_criteria": ["Retention below threshold", "Safety incident rate above threshold"],
      "safe_next_step": "Launch a 2-week pilot with explicit rollback",
      "earliest_disconfirming_signal": "Retention drops after week 1",
      "links": {
        "claim_ids": ["claim_001", "claim_014"],
        "crux_ids": ["economic_outcomes"],
        "evidence_ids": ["ev_002", "ev_007"]
      }
    }
  ]
}
```

### `claim_evidence_diagnostics`

```json
{
  "version": "claim_evidence_diagnostics.v1",
  "items": [
    {
      "claim_id": "claim_001",
      "evidence_strength_score": 82,
      "grade": "B",
      "dimensions": {
        "source_quality": 0.9,
        "recency_score": 0.7,
        "corroboration_count": 3,
        "conflict_flags_count": 1,
        "citation_integrity": 1.0,
        "coverage": 0.8
      },
      "supporting_evidence_ids": ["ev_01", "ev_03"],
      "conflicting_evidence_ids": ["ev_09"],
      "missing_evidence_notes": ["Need sector-specific UK evidence"]
    }
  ]
}
```

### `simulation_model`

```json
{
  "version": "simulation_model.v1",
  "assumptions": [
    {
      "id": "assumption_market_self_corrects",
      "label": "Markets self-correct without intervention",
      "default_state": true,
      "confidence": 0.42
    }
  ],
  "cruxes": [
    {
      "id": "consumer_protection",
      "label": "Consumer protection can be maintained without regulation",
      "states": ["resolve_true", "resolve_false"],
      "default_state": "resolve_false"
    }
  ],
  "dependency_edges": [
    {
      "from_type": "assumption",
      "from_id": "assumption_market_self_corrects",
      "to_type": "decision_option",
      "to_id": "opt_pilot_segment",
      "weight": 0.63
    }
  ],
  "base_outcomes": {
    "recommended_option_id": "opt_pilot_segment"
  }
}
```

### `uncertainty_backlog`

```json
{
  "version": "uncertainty_backlog.v1",
  "items": [
    {
      "id": "unc_uk_sector_evidence",
      "uncertainty_statement": "We lack UK-specific evidence for sector-level impact",
      "impact_on_top_decision": 88,
      "current_confidence_gap": 61,
      "resolution_feasibility": "high",
      "estimated_cost_level": "low",
      "voi_priority_score": 79,
      "suggested_follow_up_question": "What UK-specific evidence supports or weakens this claim?",
      "suggested_evidence_request": "Retrieve 3 UK sector studies from the last 5 years",
      "linked_claim_ids": ["claim_001"],
      "linked_crux_ids": ["economic_outcomes"]
    }
  ]
}
```

---

## Deterministic Scoring Methods

### Decision support utility

Recommended baseline:

```text
decision_score =
  upside_weight * normalized_upside
  - downside_weight * normalized_downside
  + reversibility_weight * reversibility_score
  + confidence_weight * midpoint(confidence_interval)
  - uncertainty_penalty
```

Default weights:

- upside: `0.35`
- downside: `0.25`
- reversibility: `0.15`
- confidence: `0.25`

Why this method:

- easy to explain
- stable across runs
- works with sparse evidence
- easy to calibrate against outcomes later

### Evidence strength score

Recommended baseline:

```text
evidence_strength =
  0.25 * source_quality
  + 0.15 * recency_score
  + 0.20 * corroboration_score
  + 0.15 * coverage
  + 0.25 * citation_integrity
  - conflict_penalty
```

Additional hard caps:

- unknown evidence ID present: max `55`
- decoy citation present: max `35`
- no supporting evidence and no uncertainty note: max `25`

### Value of Information

Recommended baseline:

```text
voi_priority =
  impact_on_top_decision
  * confidence_gap_factor
  * feasibility_multiplier
  * urgency_multiplier
```

Suggested multipliers:

- feasibility: `high=1.0`, `medium=0.7`, `low=0.4`
- urgency: `high=1.0`, `medium=0.8`, `low=0.6`

---

## State-of-the-Art Frontend Implementation Pattern

### Pattern

Use a strict layered model:

1. raw API response
2. runtime validation
3. typed normalization
4. view-model derivation
5. presentation component

### Why

This avoids:

- leaking backend variability into components
- hidden fallbacks
- coupling visual logic to raw API shape

### Recommended UI module structure

- `apps/ui/src/lib/decisionSupportViewModel.ts`
- `apps/ui/src/lib/evidenceDiagnosticsViewModel.ts`
- `apps/ui/src/lib/scenarioSimulatorModel.ts`
- `apps/ui/src/lib/runComparisonViewModel.ts`
- `apps/ui/src/lib/uncertaintyBacklogViewModel.ts`

Each should:

- accept validated typed input
- produce display-ready data only
- contain no DOM logic
- have focused unit tests

---

## State-of-the-Art Backend Implementation Pattern

### Pattern

Use a two-stage pipeline:

1. compute deterministic diagnostics
2. optionally enrich narrative text with LLM

### Why

This keeps:

- math reproducible
- explanations readable
- contracts stable

### Recommended package allocation

- `packages/judge/src/decision-support.ts`
- `packages/judge/src/evidence-diagnostics.ts`
- `packages/judge/src/simulation.ts`
- `packages/judge/src/uncertainty.ts`
- `packages/judge/src/compare.ts`

Avoid putting heavy decision logic directly in route handlers or React components.

---

## Repo-Specific Build Order

### Step 1: types and contracts

- `packages/debate-engine/src/types.ts`
- `apps/ui/src/lib/types.ts`
- `packages/spec/openapi.yaml`
- `packages/spec/ui-contract/openapi.yaml`
- `packages/spec/ui-contract/bundle.schema.json`

### Step 2: deterministic backend computation

- `packages/judge/src/*`
- tests in `packages/judge/test/*`

### Step 3: bundle assembly and API normalization

- `apps/api/src/bundle.ts`
- `apps/api/src/server.ts`
- tests in `apps/api/test/*`

### Step 4: UI validators and fail-closed rendering

- `apps/ui/src/lib/validation.ts`
- `apps/ui/src/pages/DebatePage.tsx`

### Step 5: components and view-models

- new debate components
- unit tests and E2E coverage

This ordering minimizes drift and prevents premature UI work against unstable contracts.

---

## Observability and Telemetry

Every capability should emit structured events.

### Decision support

- `decision_support_viewed`
- `decision_option_selected`
- `decision_option_exported`

Payload:

- `run_id`
- `option_id`
- `recommended`
- `confidence_band`

### Evidence diagnostics

- `evidence_panel_opened`
- `claim_diagnostics_opened`
- `claim_conflict_viewed`

### Scenario simulator

- `simulator_opened`
- `simulator_toggle_changed`
- `simulator_recommendation_flipped`

### Longitudinal workspace

- `run_compare_opened`
- `run_compare_diff_section_opened`

### Uncertainty handling

- `uncertainty_item_opened`
- `uncertainty_followup_generated`
- `uncertainty_marked_resolved`

Telemetry principles:

- no raw user sensitive text in analytics
- use IDs and aggregate categories
- include feature flag state

---

## UX Details That Add Disproportionate Value

### Decision support

- Add a sticky summary card on desktop.
- Add explicit "do now", "monitor", "avoid for now" categories.

### Evidence diagnostics

- Use compact evidence grades inline on claims.
- Add hover summary; reserve full drawer for deep inspection.

### Scenario simulator

- Show deltas in color only as supplement, never as sole signal.
- Preserve simulator state in URL.

### Longitudinal workspace

- Default compare against previous run.
- Add badges: `model changed`, `config changed`, `evidence changed`.

### Uncertainty backlog

- Allow pinning top 3 unknowns.
- Add "resolved by" links back to evidence items.

---

## Risk Register

### Risk: recommendation appears too authoritative

Mitigation:

- always show confidence band
- show kill criteria
- show unresolved uncertainties

### Risk: evidence score overstates trust

Mitigation:

- hard cap scores on citation integrity failures
- expose formula and penalties

### Risk: simulator feels arbitrary

Mitigation:

- expose dependency edges
- show impact ranking
- clearly label heuristic mode vs full recompute

### Risk: compare mode becomes noisy

Mitigation:

- default to material changes only
- collapse unchanged sections

### Risk: uncertainty backlog is ignored

Mitigation:

- integrate directly with inquiry and retrieval actions
- place above export/share, not buried

---

## Rollout Recommendation

Best practical sequence for maximum value:

1. `Evidence quality scoring`
2. `Decision support layer`
3. `Actionable uncertainty backlog`
4. `Scenario simulator`
5. `Longitudinal workspace`

Reason:

- evidence trust makes all later features credible
- decision support creates immediate product value
- uncertainty backlog improves decision quality
- simulator and compare are high-value but more complex

---

## Final Recommendation

If only one major feature is built next, build:

**Decision support layer backed by evidence diagnostics and uncertainty backlog**

That combination delivers the highest immediate user value because it turns the system from:

- "an interesting debate engine"

into:

- "a trustworthy decision intelligence product"


