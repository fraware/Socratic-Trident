"""Tests for TSE schema validation."""

import pytest
from tse.schema import TSEExample, EvidenceItem, ExpectedUpdateContract, AblationConfig


def test_evidence_item():
    """Test EvidenceItem validation."""
    item = EvidenceItem(
        evidence_id="ev_001",
        uri="https://example.com",
        title="Test Evidence",
        snippet="Test snippet",
    )
    assert item.evidence_id == "ev_001"
    assert item.uri == "https://example.com"


def test_tse_example():
    """Test TSEExample validation."""
    example = TSEExample(
        example_id="test_001",
        user_query="Test query?",
        provided_evidence=[
            EvidenceItem(evidence_id="ev_001", uri="https://example.com")
        ],
        decoy_evidence=[
            EvidenceItem(evidence_id="decoy_001", uri="https://example.com/fake")
        ],
    )
    assert example.example_id == "test_001"
    assert len(example.provided_evidence) == 1
    assert len(example.decoy_evidence) == 1


def test_ablation_config():
    """Test AblationConfig validation."""
    config = AblationConfig(
        num_stances=3,
        evidence_strictness=True,
        inquiry_gate=False,
        synthesis_style="crux_focused",
    )
    assert config.num_stances == 3
    assert config.evidence_strictness is True
    assert config.inquiry_gate is False


def test_expected_update_contract():
    """Test ExpectedUpdateContract validation."""
    euc = ExpectedUpdateContract(
        if_counter_evidence_provided=["ev_counter_001"],
        expected_changes=["Position should change"],
        confidence_threshold=0.15,
    )
    assert len(euc.if_counter_evidence_provided) == 1
    assert euc.confidence_threshold == 0.15
