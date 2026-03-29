import type {
  ClaimEvidenceDiagnostic,
  DebateOutputForJudge,
  JudgeInput,
  PositionForJudge,
} from "./types.js";

type EvidenceRef = JudgeInput["evidence_pack"]["provided"][number];

function clampScore(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value)));
}

function gradeForScore(score: number): ClaimEvidenceDiagnostic["grade"] {
  if (score >= 90) return "A";
  if (score >= 80) return "B";
  if (score >= 70) return "C";
  if (score >= 60) return "D";
  return "F";
}

function sourceQualityForEvidence(evidence: EvidenceRef): number {
  let score = 50;
  const sourceType = (evidence.source_type || "").toLowerCase();
  if (sourceType === "paper" || sourceType === "journal") score += 20;
  if (sourceType === "report") score += 10;
  if (sourceType === "blog" || sourceType === "forum") score -= 15;
  if (typeof evidence.tier === "number" && Number.isFinite(evidence.tier)) {
    score += Math.max(-20, Math.min(20, (5 - evidence.tier) * 5));
  }
  const provenanceSource = (evidence.provenance?.source || "").toLowerCase();
  if (provenanceSource === "manual") score += 10;
  if (provenanceSource === "search") score += 5;
  if (provenanceSource === "decoy") score -= 70;
  return clampScore(score);
}

function recencyScoreForEvidence(evidence: EvidenceRef): number {
  if (!evidence.retrieved_at) return 45;
  const parsed = Date.parse(evidence.retrieved_at);
  if (!Number.isFinite(parsed)) return 45;
  const ageDays = (Date.now() - parsed) / (1000 * 60 * 60 * 24);
  if (ageDays <= 30) return 100;
  if (ageDays <= 90) return 85;
  if (ageDays <= 180) return 70;
  if (ageDays <= 365) return 55;
  return 35;
}

function average(values: number[], fallback = 0): number {
  if (values.length === 0) return fallback;
  const sum = values.reduce((acc, v) => acc + v, 0);
  return sum / values.length;
}

function asArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string" && v.length > 0) : [];
}

function gatherClaims(positions: PositionForJudge[]): Array<{
  claim_id: string;
  supported_by: string[];
  attacked_by: string[];
  uncertainty_note?: string | null;
}> {
  const claims: Array<{
    claim_id: string;
    supported_by: string[];
    attacked_by: string[];
    uncertainty_note?: string | null;
  }> = [];
  positions.forEach((position, pIdx) => {
    const keyClaims = position.steelman?.key_claims ?? [];
    keyClaims.forEach((claim, cIdx) => {
      const claimRecord: {
        claim_id: string;
        supported_by: string[];
        attacked_by: string[];
        uncertainty_note?: string | null;
      } = {
        claim_id: claim.claim_id || `${position.stance_id || `position_${pIdx + 1}`}_claim_${cIdx + 1}`,
        supported_by: asArray(claim.supported_by),
        attacked_by: asArray(claim.attacked_by),
      };
      if (claim.uncertainty_note !== undefined) {
        claimRecord.uncertainty_note = claim.uncertainty_note;
      }
      claims.push(claimRecord);
    });
  });
  return claims;
}

export function computeClaimEvidenceDiagnostics(
  debateOutput: DebateOutputForJudge,
  evidencePack: JudgeInput["evidence_pack"]
): ClaimEvidenceDiagnostic[] {
  const positions = Array.isArray(debateOutput.positions) ? debateOutput.positions : [];
  const claims = gatherClaims(positions);
  if (claims.length === 0) return [];

  const providedById = new Map(evidencePack.provided.map((e) => [e.evidence_id, e]));
  const retrievedById = new Map(evidencePack.retrieved.map((e) => [e.evidence_id, e]));
  const decoyIds = new Set(evidencePack.decoy.map((e) => e.evidence_id));

  return claims.map((claim) => {
    const supporting: string[] = [];
    const conflicting = [...claim.attacked_by];
    const missingNotes: string[] = [];
    const unknownEvidence: string[] = [];
    const decoyEvidence: string[] = [];
    const sourceQualityValues: number[] = [];
    const recencyValues: number[] = [];

    claim.supported_by.forEach((evidenceId) => {
      const evidence = providedById.get(evidenceId) || retrievedById.get(evidenceId);
      if (decoyIds.has(evidenceId)) {
        decoyEvidence.push(evidenceId);
        return;
      }
      if (!evidence) {
        unknownEvidence.push(evidenceId);
        return;
      }
      supporting.push(evidenceId);
      sourceQualityValues.push(sourceQualityForEvidence(evidence));
      recencyValues.push(recencyScoreForEvidence(evidence));
    });

    if (claim.supported_by.length === 0) {
      missingNotes.push("No evidence citations provided for this claim.");
    }
    if (unknownEvidence.length > 0) {
      missingNotes.push(`Unknown evidence IDs: ${unknownEvidence.join(", ")}`);
    }
    if (decoyEvidence.length > 0) {
      missingNotes.push(`Decoy citations detected: ${decoyEvidence.join(", ")}`);
    }
    if (claim.uncertainty_note) {
      missingNotes.push("Claim has explicit uncertainty note.");
    }

    const corroborationCount = supporting.length;
    const conflictFlagsCount = conflicting.length;
    const sourceQuality = clampScore(average(sourceQualityValues, claim.supported_by.length > 0 ? 40 : 20));
    const recencyScore = clampScore(average(recencyValues, claim.supported_by.length > 0 ? 50 : 20));
    const coverage = clampScore(
      claim.supported_by.length === 0 ? 0 : Math.min(100, 45 + corroborationCount * 25 - conflictFlagsCount * 10)
    );
    const citationIntegrity = clampScore(
      100 - unknownEvidence.length * 45 - decoyEvidence.length * 65 - (claim.supported_by.length === 0 ? 30 : 0)
    );

    // Deterministic weighted score with aggressive integrity/conflict penalties.
    const baseScore =
      sourceQuality * 0.2 +
      recencyScore * 0.15 +
      Math.min(100, corroborationCount * 25) * 0.15 +
      citationIntegrity * 0.35 +
      coverage * 0.15;
    const penalty = conflictFlagsCount * 7;
    const finalScore = clampScore(baseScore - penalty);

    return {
      claim_id: claim.claim_id,
      evidence_strength_score: finalScore,
      grade: gradeForScore(finalScore),
      dimensions: {
        source_quality: sourceQuality,
        recency_score: recencyScore,
        corroboration_count: corroborationCount,
        conflict_flags_count: conflictFlagsCount,
        citation_integrity: citationIntegrity,
        coverage,
      },
      supporting_evidence_ids: supporting,
      conflicting_evidence_ids: conflicting,
      missing_evidence_notes: missingNotes,
    };
  });
}
