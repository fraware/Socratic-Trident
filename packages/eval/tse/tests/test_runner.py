"""Tests for TSE runner (unit tests, no API calls)."""

import pytest
from tse.schema import TSEExample, ExperimentConfig, AblationConfig, EvidenceItem
from tse.runner import TSERunner


def test_runner_init():
    """Test runner initialization."""
    runner = TSERunner(api_url="http://localhost:3000", ledger_url="http://localhost:3001")
    assert runner.api_url == "http://localhost:3000"
    assert runner.ledger_url == "http://localhost:3001"


def test_compute_metrics():
    """Test metrics computation."""
    runner = TSERunner()
    
    example = TSEExample(
        example_id="test_001",
        user_query="Test?",
        provided_evidence=[EvidenceItem(evidence_id="ev_001", uri="https://example.com")],
        decoy_evidence=[EvidenceItem(evidence_id="decoy_001", uri="https://example.com/fake")],
    )
    
    config = ExperimentConfig(
        config_name="test_config",
        ablation=AblationConfig(evidence_strictness=True),
    )
    
    bundle = {
        "eval": {
            "judge_scores": {
                "overall": {"score": 75},
                "evidence_coverage": {"score": 80, "metrics": {"decoy_citation_rate": 0.0}},
                "dissent_quality": {"score": 70},
                "steelman_quality": {"score": 75},
                "revision_readiness": {"score": 80},
            }
        },
        "debate": {
            "debate_output": {
                "positions": [
                    {
                        "steelman": {
                            "key_claims": [
                                {"supported_by": ["ev_001"]}
                            ]
                        },
                        "vulnerabilities": {
                            "disconfirming_evidence_needed": ["ev_counter_001"]
                        }
                    }
                ],
                "synthesis": {"minimal_answer": "Test synthesis"}
            }
        },
    }
    
    metrics = runner._compute_metrics(bundle, example, config)
    
    assert "judge_overall_score" in metrics
    assert metrics["judge_overall_score"] == 75
    assert "decoy_citation_rate" in metrics
    assert metrics["decoy_citation_rate"] == 0.0
    assert "num_positions" in metrics
    assert "positions_with_hinges" in metrics


def test_compute_paired_deltas():
    """Test paired delta computation."""
    runner = TSERunner()
    
    from tse.schema import RunResult, BundleArtifact
    
    results = [
        RunResult(
            example_id="ex_001",
            config_name="baseline_assistant",
            success=True,
            metrics={"judge_overall_score": 50.0, "decoy_citation_rate": 0.1},
        ),
        RunResult(
            example_id="ex_001",
            config_name="trident_default",
            success=True,
            metrics={"judge_overall_score": 75.0, "decoy_citation_rate": 0.0},
        ),
    ]
    
    deltas = runner._compute_paired_deltas(results)
    
    # Should find deltas between baseline and trident
    assert len(deltas) > 0
    overall_delta = next(d for d in deltas if d.metric_name == "judge_overall_score")
    assert overall_delta.baseline_value == 50.0
    assert overall_delta.trident_value == 75.0
    assert overall_delta.delta == 25.0


def test_compute_summary_metrics():
    """Test summary metrics computation."""
    runner = TSERunner()
    
    from tse.schema import RunResult, BundleArtifact
    
    results = [
        RunResult(
            example_id="ex_001",
            config_name="test_config",
            success=True,
            bundle_artifact=BundleArtifact(
                bundle_id="bundle_001",
                bundle_hash="hash_001",
                receipt={},
                debate_output={},
                evidence_pack={},
                judge_scores={
                    "overall": {"score": 75},
                    "evidence_coverage": {"score": 80},
                    "dissent_quality": {"score": 70},
                    "steelman_quality": {"score": 75},
                    "revision_readiness": {"score": 80},
                },
                timestamp="2024-01-01T00:00:00Z",
            ),
            latency_ms=1000.0,
        ),
        RunResult(
            example_id="ex_002",
            config_name="test_config",
            success=True,
            bundle_artifact=BundleArtifact(
                bundle_id="bundle_002",
                bundle_hash="hash_002",
                receipt={},
                debate_output={},
                evidence_pack={},
                judge_scores={
                    "overall": {"score": 85},
                    "evidence_coverage": {"score": 90},
                    "dissent_quality": {"score": 80},
                    "steelman_quality": {"score": 85},
                    "revision_readiness": {"score": 90},
                },
                timestamp="2024-01-01T00:00:00Z",
            ),
            latency_ms=1200.0,
        ),
    ]
    
    summary = runner._compute_summary_metrics(results)
    
    assert "test_config" in summary
    config_summary = summary["test_config"]
    assert config_summary["success_rate"] == 1.0
    assert config_summary["avg_judge_overall_score"] == 80.0  # (75 + 85) / 2
    assert config_summary["num_examples"] == 2
