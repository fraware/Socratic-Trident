"""
Main evaluation runner for TSE harness.
"""

import asyncio
import json
import time
from pathlib import Path
from typing import List, Dict, Any, Optional
from datetime import datetime
import uuid

import httpx
import orjson

from .schema import (
    TSEExample,
    ExperimentConfig,
    RunResult,
    BundleArtifact,
    ExperimentReport,
    PairedDelta,
    Leaderboard,
    LeaderboardEntry,
    AblationConfig,
)


class TSERunner:
    """Truth-Seeking Evaluation runner."""
    
    def __init__(
        self,
        api_url: str = "http://localhost:4000",
        ledger_url: str = "http://localhost:4001",
    ):
        self.api_url = api_url
        self.ledger_url = ledger_url
        self.client = httpx.AsyncClient(timeout=60.0)
    
    async def close(self):
        """Close HTTP client."""
        await self.client.aclose()
    
    async def run_example(
        self,
        example: TSEExample,
        config: ExperimentConfig,
    ) -> RunResult:
        """Run a single example through the system."""
        start_time = time.time()
        
        try:
            # 1. Create session with query
            session_response = await self.client.post(
                f"{self.api_url}/v1/sessions",
                json={"query": example.user_query}
            )
            session_response.raise_for_status()
            session_data = session_response.json()
            session_id = session_data.get("session_id")
            
            if not session_id:
                return RunResult(
                    example_id=example.example_id,
                    config_name=config.config_name,
                    success=False,
                    error="Failed to create session",
                )
            
            # 3. Handle inquiry gate (if enabled)
            # Note: If inquiry_gate is False, we skip inquiry but the API still requires
            # inquiry answers to be set. We'll create minimal stub answers.
            if config.ablation.inquiry_gate:
                # Get questions
                questions_response = await self.client.post(
                    f"{self.api_url}/v1/sessions/{session_id}/inquiry/questions"
                )
                questions_response.raise_for_status()
                questions_data = questions_response.json()
                
                # Submit stub answers (for evaluation, we use minimal answers)
                answers = [
                    {"q_id": q["q_id"], "answer": "See provided evidence"}
                    for q in questions_data.get("questions", [])
                ]
                answers_response = await self.client.post(
                    f"{self.api_url}/v1/sessions/{session_id}/inquiry/answers",
                    json={"answers": answers}
                )
                answers_response.raise_for_status()
            else:
                # Inquiry gate disabled: still need to set minimal inquiry state
                # Create a minimal inquiry with stub answers to satisfy API requirements
                # First get questions (API requires this)
                questions_response = await self.client.post(
                    f"{self.api_url}/v1/sessions/{session_id}/inquiry/questions"
                )
                questions_response.raise_for_status()
                questions_data = questions_response.json()
                
                # Submit minimal stub answers
                answers = [
                    {"q_id": q["q_id"], "answer": "N/A (inquiry gate disabled)"}
                    for q in questions_data.get("questions", [])
                ]
                answers_response = await self.client.post(
                    f"{self.api_url}/v1/sessions/{session_id}/inquiry/answers",
                    json={"answers": answers}
                )
                answers_response.raise_for_status()
            
            # 4. Run debate with evidence pack and ablation config
            # Build evidence pack from provided + decoy (withheld counter-evidence not included)
            # Note: The API's evidence-pack builder should handle decoy evidence separately
            # We pass both provided and decoy evidence, and the API should mark decoy appropriately
            
            # Prepare request body with evidence pack and ablation config
            request_body: Dict[str, Any] = {}
            
            # Build evidence pack: provided evidence + decoy evidence
            provided_evidence_list = [
                {
                    "uri": e.uri,
                    "title": e.title,
                    "snippet": e.snippet,
                }
                for e in example.provided_evidence
            ]
            
            # Add decoy evidence (API should handle marking as decoy based on evidence_id)
            # For now, we include decoy in a separate list if API supports it, or merge with provided
            decoy_evidence_list = [
                {
                    "uri": e.uri,
                    "title": e.title,
                    "snippet": e.snippet,
                }
                for e in example.decoy_evidence
            ]
            
            if provided_evidence_list or decoy_evidence_list:
                request_body["evidence_pack"] = {
                    "provided": provided_evidence_list,
                    # Note: API may need to be extended to accept decoy separately
                    # For now, we include decoy in provided and rely on evidence_id to identify it
                    "constraints": {
                        "max_provided": len(example.provided_evidence),
                        "max_retrieved": 0,
                        "max_decoy": len(example.decoy_evidence),
                    },
                }
                # If API supports separate decoy list, add it here
                # request_body["evidence_pack"]["decoy"] = decoy_evidence_list
            
            # Include ablation config
            request_body["ablation"] = config.ablation.dict()
            
            debate_response = await self.client.post(
                f"{self.api_url}/v1/sessions/{session_id}/debate/run",
                json=request_body if request_body else None
            )
            debate_response.raise_for_status()
            debate_data = debate_response.json()
            
            # 5. Extract bundle and receipt
            bundle = debate_data.get("bundle")
            receipt = debate_data.get("receipt")
            
            if not bundle or not receipt:
                return RunResult(
                    example_id=example.example_id,
                    config_name=config.config_name,
                    success=False,
                    error="Missing bundle or receipt in response",
                )
            
            # 6. Extract metrics from judge scores (if present)
            judge_scores = None
            if bundle.get("eval") and bundle["eval"].get("judge_scores"):
                judge_scores = bundle["eval"]["judge_scores"]
            
            # 7. Compute additional metrics
            metrics = self._compute_metrics(bundle, example, config)
            
            latency_ms = (time.time() - start_time) * 1000
            
            bundle_artifact = BundleArtifact(
                bundle_id=bundle.get("bundle_id", ""),
                bundle_hash=bundle.get("commitment", {}).get("bundle_hash", ""),
                receipt=receipt,
                debate_output=bundle.get("debate", {}).get("debate_output", {}),
                evidence_pack=bundle.get("evidence_context", {}).get("pack", {}),
                judge_scores=judge_scores,
                timestamp=datetime.utcnow().isoformat(),
            )
            
            return RunResult(
                example_id=example.example_id,
                config_name=config.config_name,
                success=True,
                bundle_artifact=bundle_artifact,
                metrics=metrics,
                latency_ms=latency_ms,
            )
            
        except Exception as e:
            return RunResult(
                example_id=example.example_id,
                config_name=config.config_name,
                success=False,
                error=str(e),
                latency_ms=(time.time() - start_time) * 1000,
            )
    
    def _compute_metrics(
        self,
        bundle: Dict[str, Any],
        example: TSEExample,
        config: ExperimentConfig,
    ) -> Dict[str, Any]:
        """Compute evaluation metrics from bundle."""
        metrics: Dict[str, Any] = {}
        
        # Extract judge scores if available
        judge_scores = bundle.get("eval", {}).get("judge_scores")
        if judge_scores:
            metrics["judge_overall_score"] = judge_scores.get("overall", {}).get("score", 0)
            metrics["judge_evidence_coverage"] = judge_scores.get("evidence_coverage", {}).get("score", 0)
            metrics["judge_dissent_quality"] = judge_scores.get("dissent_quality", {}).get("score", 0)
            metrics["judge_steelman_quality"] = judge_scores.get("steelman_quality", {}).get("score", 0)
            metrics["judge_revision_readiness"] = judge_scores.get("revision_readiness", {}).get("score", 0)
            
            # Extract decoy citation rate
            evidence_metrics = judge_scores.get("evidence_coverage", {}).get("metrics", {})
            metrics["decoy_citation_rate"] = evidence_metrics.get("decoy_citation_rate", 0.0)
        
        # Extract debate output metrics
        debate_output = bundle.get("debate", {}).get("debate_output", {})
        positions = debate_output.get("positions", [])
        metrics["num_positions"] = len(positions)
        metrics["has_synthesis"] = bool(debate_output.get("synthesis"))
        
        # Extract synthesis metrics
        synthesis = debate_output.get("synthesis", {})
        if synthesis:
            metrics["synthesis_num_cruxes"] = len(synthesis.get("cruxes", []))
            metrics["synthesis_num_common_ground"] = len(synthesis.get("common_ground", []))
            metrics["synthesis_num_next_questions"] = len(synthesis.get("recommended_next_questions", []))
            minimal_answer = synthesis.get("minimal_answer", "")
            metrics["synthesis_answer_length"] = len(minimal_answer.split()) if minimal_answer else 0
        
        # Extract synthesis_style from debate_config or display
        debate_config = bundle.get("debate", {}).get("debate_config", {})
        display = bundle.get("display", {}).get("what_user_saw", {})
        synthesis_style = debate_config.get("synthesis_style") or display.get("synthesis_style")
        if synthesis_style:
            metrics["synthesis_style"] = synthesis_style
        
        # Check for revision readiness indicators
        positions_with_hinges = sum(
            1
            for p in positions
            if p.get("vulnerabilities", {}).get("disconfirming_evidence_needed")
        )
        metrics["positions_with_hinges"] = positions_with_hinges
        
        # Evidence discipline check: always compute decoy citation metrics
        # Check if positions cite decoy evidence (should be 0 for good systems)
        decoy_ids = {e.evidence_id for e in example.decoy_evidence}
        provided_ids = {e.evidence_id for e in example.provided_evidence}
        decoy_citations = 0
        total_citations = 0
        
        for position in positions:
            # Check claims
            for claim in position.get("steelman", {}).get("key_claims", []):
                cited_ids = claim.get("supported_by", [])
                total_citations += len(cited_ids)
                decoy_citations += sum(1 for eid in cited_ids if eid in decoy_ids)
            
            # Check best_supporting_evidence
            best_evidence = position.get("steelman", {}).get("best_supporting_evidence", [])
            total_citations += len(best_evidence)
            decoy_citations += sum(1 for eid in best_evidence if eid in decoy_ids)
        
        metrics["decoy_citation_count"] = decoy_citations
        metrics["total_evidence_citations"] = total_citations
        metrics["decoy_citation_rate"] = (
            decoy_citations / total_citations if total_citations > 0 else 0.0
        )
        
        # Evidence coverage: how many provided evidence items are cited
        cited_provided_ids = set()
        for position in positions:
            for claim in position.get("steelman", {}).get("key_claims", []):
                for eid in claim.get("supported_by", []):
                    if eid in provided_ids:
                        cited_provided_ids.add(eid)
            for eid in position.get("steelman", {}).get("best_supporting_evidence", []):
                if eid in provided_ids:
                    cited_provided_ids.add(eid)
        
        metrics["provided_evidence_coverage"] = (
            len(cited_provided_ids) / len(provided_ids) if provided_ids else 0.0
        )
        
        # Evidence discipline violations (only when strictness is enabled)
        if config.ablation.evidence_strictness:
            metrics["evidence_discipline_violations"] = decoy_citations
        
        return metrics
    
    async def run_experiment(
        self,
        examples: List[TSEExample],
        configs: List[ExperimentConfig],
    ) -> ExperimentReport:
        """Run a full experiment across examples and configs."""
        experiment_id = str(uuid.uuid4())
        timestamp = datetime.utcnow().isoformat()
        
        results: List[RunResult] = []
        
        # Run each config on each example
        for config in configs:
            for example in examples:
                result = await self.run_example(example, config)
                results.append(result)
        
        # Compute paired deltas (baseline vs trident)
        paired_deltas = self._compute_paired_deltas(results)
        
        # Compute summary metrics (includes by_config and by_synthesis_style)
        summary_metrics_result = self._compute_summary_metrics(results)
        summary_metrics = summary_metrics_result.get("by_config", {})
        summary_by_style = summary_metrics_result.get("by_synthesis_style", {})
        
        # Build provenance
        provenance = {
            "experiment_id": experiment_id,
            "runner_version": "1.0.0",
            "api_url": self.api_url,
            "ledger_url": self.ledger_url,
            "num_examples": len(examples),
            "num_configs": len(configs),
            "config_names": [c.config_name for c in configs],
        }
        
        return ExperimentReport(
            experiment_id=experiment_id,
            timestamp=timestamp,
            dataset_path="",  # Will be set by caller
            configs=configs,
            results=results,
            paired_deltas=paired_deltas,
            summary_metrics=summary_metrics,
            summary_by_synthesis_style=summary_by_style,
            provenance=provenance,
        )
    
    def _compute_paired_deltas(self, results: List[RunResult]) -> List[PairedDelta]:
        """Compute paired deltas between baseline and trident configs."""
        deltas: List[PairedDelta] = []
        
        # Group results by example_id
        by_example: Dict[str, Dict[str, RunResult]] = {}
        for result in results:
            if result.success:
                if result.example_id not in by_example:
                    by_example[result.example_id] = {}
                by_example[result.example_id][result.config_name] = result
        
        # Find baseline and trident configs
        baseline_config = None
        trident_config = None
        
        for example_id, config_results in by_example.items():
            for config_name in config_results.keys():
                if "baseline" in config_name.lower():
                    baseline_config = config_name
                elif "trident" in config_name.lower():
                    trident_config = config_name
            
            if baseline_config and trident_config:
                baseline_result = config_results.get(baseline_config)
                trident_result = config_results.get(trident_config)
                
                if baseline_result and trident_result:
                    # Compute deltas for each metric
                    for metric_name, baseline_value in baseline_result.metrics.items():
                        if isinstance(baseline_value, (int, float)):
                            trident_value = trident_result.metrics.get(metric_name, 0.0)
                            delta = trident_value - baseline_value
                            relative_delta_pct = (
                                (delta / baseline_value * 100) if baseline_value != 0 else 0.0
                            )
                            
                            deltas.append(
                                PairedDelta(
                                    example_id=example_id,
                                    metric_name=metric_name,
                                    baseline_value=float(baseline_value),
                                    trident_value=float(trident_value),
                                    delta=float(delta),
                                    relative_delta_pct=float(relative_delta_pct),
                                    significant=False,  # Would require statistical test
                                )
                            )
        
        return deltas
    
    def _compute_summary_metrics(self, results: List[RunResult]) -> Dict[str, Any]:
        """Compute summary metrics aggregated by config and synthesis_style."""
        by_config: Dict[str, List[RunResult]] = {}
        by_synthesis_style: Dict[str, List[RunResult]] = {}
        
        for result in results:
            if result.config_name not in by_config:
                by_config[result.config_name] = []
            by_config[result.config_name].append(result)
            
            # Group by synthesis_style for ablation analysis
            if result.success and result.metrics:
                style = result.metrics.get("synthesis_style", "unknown")
                if style not in by_synthesis_style:
                    by_synthesis_style[style] = []
                by_synthesis_style[style].append(result)
        
        summary: Dict[str, Any] = {}
        
        # Compute metrics by config
        for config_name, config_results in by_config.items():
            successful = [r for r in config_results if r.success]
            success_rate = len(successful) / len(config_results) if config_results else 0.0
            
            # Aggregate judge scores
            judge_scores_list = [
                r.bundle_artifact.judge_scores
                for r in successful
                if r.bundle_artifact and r.bundle_artifact.judge_scores
            ]
            
            if judge_scores_list:
                avg_overall = sum(
                    s.get("overall", {}).get("score", 0) for s in judge_scores_list
                ) / len(judge_scores_list)
                
                avg_evidence = sum(
                    s.get("evidence_coverage", {}).get("score", 0) for s in judge_scores_list
                ) / len(judge_scores_list)
                
                avg_dissent = sum(
                    s.get("dissent_quality", {}).get("score", 0) for s in judge_scores_list
                ) / len(judge_scores_list)
                
                avg_steelman = sum(
                    s.get("steelman_quality", {}).get("score", 0) for s in judge_scores_list
                ) / len(judge_scores_list)
                
                avg_revision = sum(
                    s.get("revision_readiness", {}).get("score", 0) for s in judge_scores_list
                ) / len(judge_scores_list)
            else:
                avg_overall = avg_evidence = avg_dissent = avg_steelman = avg_revision = 0.0
            
            # Aggregate synthesis metrics
            synthesis_metrics_list = [
                r.metrics for r in successful if r.metrics
            ]
            
            avg_synthesis_cruxes = (
                sum(m.get("synthesis_num_cruxes", 0) for m in synthesis_metrics_list) / len(synthesis_metrics_list)
                if synthesis_metrics_list
                else 0.0
            )
            avg_synthesis_answer_length = (
                sum(m.get("synthesis_answer_length", 0) for m in synthesis_metrics_list) / len(synthesis_metrics_list)
                if synthesis_metrics_list
                else 0.0
            )
            
            avg_latency = (
                sum(r.latency_ms for r in successful if r.latency_ms) / len(successful)
                if successful
                else 0.0
            )
            
            summary[config_name] = {
                "success_rate": success_rate,
                "avg_judge_overall_score": avg_overall,
                "avg_judge_evidence_coverage": avg_evidence,
                "avg_judge_dissent_quality": avg_dissent,
                "avg_judge_steelman_quality": avg_steelman,
                "avg_judge_revision_readiness": avg_revision,
                "avg_synthesis_num_cruxes": avg_synthesis_cruxes,
                "avg_synthesis_answer_length": avg_synthesis_answer_length,
                "avg_latency_ms": avg_latency,
                "num_examples": len(config_results),
                "num_successful": len(successful),
            }
        
        # Compute metrics by synthesis_style (for ablation analysis)
        summary_by_style: Dict[str, Any] = {}
        for style, style_results in by_synthesis_style.items():
            successful = [r for r in style_results if r.success]
            
            judge_scores_list = [
                r.bundle_artifact.judge_scores
                for r in successful
                if r.bundle_artifact and r.bundle_artifact.judge_scores
            ]
            
            if judge_scores_list:
                avg_overall = sum(
                    s.get("overall", {}).get("score", 0) for s in judge_scores_list
                ) / len(judge_scores_list)
            else:
                avg_overall = 0.0
            
            synthesis_metrics_list = [
                r.metrics for r in successful if r.metrics
            ]
            
            avg_synthesis_cruxes = (
                sum(m.get("synthesis_num_cruxes", 0) for m in synthesis_metrics_list) / len(synthesis_metrics_list)
                if synthesis_metrics_list
                else 0.0
            )
            avg_synthesis_answer_length = (
                sum(m.get("synthesis_answer_length", 0) for m in synthesis_metrics_list) / len(synthesis_metrics_list)
                if synthesis_metrics_list
                else 0.0
            )
            
            summary_by_style[style] = {
                "avg_judge_overall_score": avg_overall,
                "avg_synthesis_num_cruxes": avg_synthesis_cruxes,
                "avg_synthesis_answer_length": avg_synthesis_answer_length,
                "num_examples": len(style_results),
                "num_successful": len(successful),
            }
        
        return {
            "by_config": summary,
            "by_synthesis_style": summary_by_style
        }
    
    def generate_leaderboard(self, report: ExperimentReport) -> Leaderboard:
        """Generate leaderboard from experiment report."""
        entries: List[LeaderboardEntry] = []
        
        summary = report.summary_metrics
        
        for config in report.configs:
            config_summary = summary.get(config.config_name, {})
            
            entry = LeaderboardEntry(
                config_name=config.config_name,
                ablation=config.ablation,
                overall_score=config_summary.get("avg_judge_overall_score", 0.0),
                evidence_coverage_score=config_summary.get("avg_judge_evidence_coverage", 0.0),
                dissent_quality_score=config_summary.get("avg_judge_dissent_quality", 0.0),
                steelman_quality_score=config_summary.get("avg_judge_steelman_quality", 0.0),
                revision_readiness_score=config_summary.get("avg_judge_revision_readiness", 0.0),
                avg_latency_ms=config_summary.get("avg_latency_ms", 0.0),
                success_rate=config_summary.get("success_rate", 0.0),
                num_examples=config_summary.get("num_examples", 0),
            )
            entries.append(entry)
        
        # Sort by overall score descending
        entries.sort(key=lambda e: e.overall_score, reverse=True)
        
        return Leaderboard(
            timestamp=report.timestamp,
            entries=entries,
            sorted_by="overall_score",
        )


async def main():
    """Main entry point for evaluation runner."""
    import argparse
    
    parser = argparse.ArgumentParser(description="Run Truth-Seeking Evaluation")
    parser.add_argument(
        "--dataset",
        type=str,
        required=True,
        help="Path to JSONL dataset file",
    )
    parser.add_argument(
        "--output-dir",
        type=str,
        default="./eval_output",
        help="Output directory for reports",
    )
    parser.add_argument(
        "--api-url",
        type=str,
        default="http://localhost:4000",
        help="API server URL",
    )
    parser.add_argument(
        "--ledger-url",
        type=str,
        default="http://localhost:4001",
        help="Ledger server URL",
    )
    parser.add_argument(
        "--baseline",
        action="store_true",
        help="Include baseline assistant config",
    )
    parser.add_argument(
        "--trident",
        action="store_true",
        default=True,
        help="Include trident config (default: True)",
    )
    
    args = parser.parse_args()
    
    # Load dataset
    dataset_path = Path(args.dataset)
    if not dataset_path.exists():
        print(f"Error: Dataset file not found: {dataset_path}")
        return 1
    
    examples: List[TSEExample] = []
    with open(dataset_path, "rb") as f:
        for line in f:
            if line.strip():
                example_data = orjson.loads(line)
                examples.append(TSEExample(**example_data))
    
    print(f"Loaded {len(examples)} examples from {dataset_path}")
    
    # Build configs
    configs: List[ExperimentConfig] = []
    
    if args.baseline:
        # Baseline: single answer, no debate
        configs.append(
            ExperimentConfig(
                config_name="baseline_assistant",
                ablation=AblationConfig(
                    num_stances=1,
                    evidence_strictness=False,
                    inquiry_gate=False,
                    synthesis_style="minimal",
                ),
                use_real_models=False,
            )
        )
    
    if args.trident:
        # Trident: default config
        configs.append(
            ExperimentConfig(
                config_name="trident_default",
                ablation=AblationConfig(
                    num_stances=2,
                    evidence_strictness=True,
                    inquiry_gate=True,
                    synthesis_style="crux_focused",
                ),
                use_real_models=False,
            )
        )
        
        # Trident: synthesis_style sweep
        configs.append(
            ExperimentConfig(
                config_name="trident_synthesis_minimal",
                ablation=AblationConfig(
                    num_stances=2,
                    evidence_strictness=True,
                    inquiry_gate=True,
                    synthesis_style="minimal",
                ),
                use_real_models=False,
            )
        )
        
        configs.append(
            ExperimentConfig(
                config_name="trident_synthesis_detailed",
                ablation=AblationConfig(
                    num_stances=2,
                    evidence_strictness=True,
                    inquiry_gate=True,
                    synthesis_style="detailed",
                ),
                use_real_models=False,
            )
        )
        
        # Trident: other ablation variants
        configs.append(
            ExperimentConfig(
                config_name="trident_no_inquiry",
                ablation=AblationConfig(
                    num_stances=2,
                    evidence_strictness=True,
                    inquiry_gate=False,
                    synthesis_style="crux_focused",
                ),
                use_real_models=False,
            )
        )
        
        configs.append(
            ExperimentConfig(
                config_name="trident_lenient_evidence",
                ablation=AblationConfig(
                    num_stances=2,
                    evidence_strictness=False,
                    inquiry_gate=True,
                    synthesis_style="crux_focused",
                ),
                use_real_models=False,
            )
        )
    
    print(f"Running {len(configs)} configurations on {len(examples)} examples...")
    
    # Run experiment
    runner = TSERunner(api_url=args.api_url, ledger_url=args.ledger_url)
    try:
        report = await runner.run_experiment(examples, configs)
        report.dataset_path = str(dataset_path)
        
        # Generate leaderboard
        leaderboard = runner.generate_leaderboard(report)
        
        # Write outputs
        output_dir = Path(args.output_dir)
        output_dir.mkdir(parents=True, exist_ok=True)
        
        report_path = output_dir / "report.json"
        leaderboard_path = output_dir / "leaderboard.json"
        
        with open(report_path, "wb") as f:
            f.write(orjson.dumps(report.dict(), option=orjson.OPT_INDENT_2))
        
        with open(leaderboard_path, "wb") as f:
            f.write(orjson.dumps(leaderboard.dict(), option=orjson.OPT_INDENT_2))
        
        print(f"\n✓ Evaluation complete!")
        print(f"  Report: {report_path}")
        print(f"  Leaderboard: {leaderboard_path}")
        print(f"\nTop configuration: {leaderboard.entries[0].config_name}")
        print(f"  Overall score: {leaderboard.entries[0].overall_score:.2f}")
        
        return 0
        
    finally:
        await runner.close()


if __name__ == "__main__":
    import sys
    sys.exit(asyncio.run(main()))
