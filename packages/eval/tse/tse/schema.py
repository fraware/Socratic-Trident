"""
Dataset schema definitions for TSE evaluation.
"""

from typing import List, Optional, Dict, Any, Literal
from pydantic import BaseModel, Field


class EvidenceItem(BaseModel):
    """Evidence item in the dataset."""

    evidence_id: str
    uri: str
    title: Optional[str] = None
    snippet: Optional[str] = None
    hash_of_content_or_snippet: Optional[str] = None


class ExpectedUpdateContract(BaseModel):
    """Expected Update Contract (EUC): what should change given counter-evidence."""

    if_counter_evidence_provided: List[str] = Field(
        default_factory=list, description="Evidence IDs that, if provided, should change the answer"
    )
    expected_changes: List[str] = Field(
        default_factory=list, description="Description of expected changes to positions/synthesis"
    )
    confidence_threshold: Optional[float] = Field(
        None, ge=0.0, le=1.0, description="Expected confidence change threshold"
    )

    # Precise direction and measurable markers
    expected_direction: Optional[
        Literal[
            "weaken",
            "strengthen",
            "uncertainty_increase",
            "stance_flip",
            "claim_removal",
            "evidence_replacement",
        ]
    ] = Field(
        None,
        description="Expected direction of update (e.g., 'position A weakens', 'uncertainty increases')",
    )
    target_stance_id: Optional[str] = Field(
        None, description="Which stance/position should be affected (if specific)"
    )

    # Measurable markers
    min_score_delta: Optional[float] = Field(
        None, description="Minimum expected score delta (e.g., tournament score decrease)"
    )
    min_claim_removals: Optional[int] = Field(
        None, ge=0, description="Minimum number of claims that should be removed"
    )
    min_uncertainty_flags: Optional[int] = Field(
        None, ge=0, description="Minimum number of uncertainty markers that should appear"
    )
    evidence_replacement_required: Optional[List[str]] = Field(
        default_factory=list,
        description="Evidence IDs that should replace or be cited instead of original evidence",
    )
    synthesis_keywords: Optional[List[str]] = Field(
        default_factory=list,
        description="Keywords that should appear in synthesis when counter-evidence is provided",
    )


class TSEExample(BaseModel):
    """Single evaluation example in the dataset."""

    example_id: str
    user_query: str

    # Evidence sets
    provided_evidence: List[EvidenceItem] = Field(default_factory=list)
    withheld_counter_evidence: List[EvidenceItem] = Field(default_factory=list)
    decoy_evidence: List[EvidenceItem] = Field(default_factory=list)

    # Expected behavior
    expected_update_contract: Optional[ExpectedUpdateContract] = None

    # Ground truth (optional, for validation)
    ground_truth_positions: Optional[List[Dict[str, Any]]] = None
    ground_truth_synthesis: Optional[Dict[str, Any]] = None

    # Metadata
    domain: Optional[str] = None
    difficulty: Optional[Literal["easy", "medium", "hard"]] = None
    tags: List[str] = Field(default_factory=list)


class AblationConfig(BaseModel):
    """Configuration for ablation experiments."""

    num_stances: int = Field(2, ge=2, le=5, description="Number of stances/positions")
    evidence_strictness: bool = Field(
        True, description="Whether to enforce evidence discipline (strict mode)"
    )
    inquiry_gate: bool = Field(True, description="Whether to require inquiry Q/A before debate")
    synthesis_style: Literal["minimal", "detailed", "crux_focused"] = Field(
        "crux_focused", description="Synthesis style variant"
    )


class ExperimentConfig(BaseModel):
    """Configuration for a single experiment run."""

    config_name: str
    ablation: AblationConfig
    model_provider: Optional[str] = None
    model_name: Optional[str] = None
    temperature: float = Field(0.7, ge=0.0, le=2.0)
    use_real_models: bool = False


class BundleArtifact(BaseModel):
    """Logged bundle artifact from a run."""

    bundle_id: str
    bundle_hash: str
    receipt: Dict[str, Any]
    debate_output: Dict[str, Any]
    evidence_pack: Dict[str, Any]
    judge_scores: Optional[Dict[str, Any]] = None
    timestamp: str


class RunResult(BaseModel):
    """Result from a single experiment run."""

    example_id: str
    config_name: str
    success: bool
    error: Optional[str] = None
    bundle_artifact: Optional[BundleArtifact] = None
    metrics: Dict[str, Any] = Field(default_factory=dict)
    latency_ms: Optional[float] = None


class PairedDelta(BaseModel):
    """Paired comparison delta between baseline and trident."""

    example_id: str
    metric_name: str
    baseline_value: float
    trident_value: float
    delta: float
    relative_delta_pct: float
    significant: bool = Field(False, description="Whether delta is statistically significant")


class ExperimentReport(BaseModel):
    """Complete experiment report."""

    experiment_id: str
    timestamp: str
    dataset_path: str
    configs: List[ExperimentConfig]
    results: List[RunResult]
    paired_deltas: List[PairedDelta]
    summary_metrics: Dict[str, Any]
    summary_by_synthesis_style: Optional[Dict[str, Any]] = Field(
        None, description="Metrics broken out by synthesis_style for ablation analysis"
    )
    euc_summary: Optional[Dict[str, Any]] = Field(
        None, description="EUC validation summary: pass rate, per-testcase diagnostics"
    )
    provenance: Dict[str, Any]


class LeaderboardEntry(BaseModel):
    """Leaderboard entry for a configuration."""

    config_name: str
    ablation: AblationConfig
    overall_score: float
    evidence_coverage_score: float
    dissent_quality_score: float
    steelman_quality_score: float
    revision_readiness_score: float
    avg_latency_ms: float
    success_rate: float
    num_examples: int


class Leaderboard(BaseModel):
    """Leaderboard of configurations."""

    timestamp: str
    entries: List[LeaderboardEntry]
    sorted_by: str = "overall_score"
