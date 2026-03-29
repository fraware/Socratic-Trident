/**
 * Tournament Panel Component
 *
 * Upgraded for explainability, metric clarity, and audit-friendly workflows.
 */

import { useMemo, useState } from "react";
import {
  Trophy,
  TrendingUp,
  Users,
  Award,
  ChevronDown,
  ChevronRight,
  AlertTriangle,
  Download,
  Sparkles,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "./ui/card";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./ui/tabs";
import type { TournamentResult, TournamentRanking, TournamentMatch, DebateRound } from "@/lib/types";

interface TournamentPanelProps {
  tournament?: TournamentResult;
  positions?: Array<{
    stance_id: string;
    stance?: string;
    thesis?: string;
    key_claims?: Array<{ text?: string; supported_by?: string[] }>;
    claims?: Array<{ text?: string; supported_by?: string[] }>;
    vulnerabilities?: string[];
    what_would_change_mind?: string[];
  }>;
  rounds?: DebateRound[];
  /** When true and tournament output is missing, show an explicit empty state. */
  expectedTournament?: boolean;
}

export function TournamentPanel({
  tournament,
  positions = [],
  rounds = [],
  expectedTournament = false,
}: TournamentPanelProps) {
  const [expandedMatches, setExpandedMatches] = useState<Set<string>>(new Set());
  const [showRawIds, setShowRawIds] = useState(false);
  const [sortBy, setSortBy] = useState<"win_rate" | "score" | "wlt">("win_rate");
  const [stanceFilter, setStanceFilter] = useState<string>("all");
  const [methodFilter, setMethodFilter] = useState<string>("all");
  const [roundFilter, setRoundFilter] = useState<string>("all");

  if (!tournament) {
    if (!expectedTournament) {
      return null;
    }
    return (
      <div id="results-tournament" role="region" aria-labelledby="tournament-empty-heading">
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <Trophy className="h-5 w-5 text-muted-foreground" />
              <CardTitle id="tournament-empty-heading">Tournament Rankings</CardTitle>
            </div>
          </CardHeader>
          <CardContent>
            <p className="text-sm text-muted-foreground">
              Tournament output was expected for this run but is not present in the bundle. The
              debate still completed; rankings may be unavailable due to configuration or backend
              behavior.
            </p>
          </CardContent>
        </Card>
      </div>
    );
  }

  const toggleMatch = (matchId: string) => {
    const newExpanded = new Set(expandedMatches);
    if (newExpanded.has(matchId)) {
      newExpanded.delete(matchId);
    } else {
      newExpanded.add(matchId);
    }
    setExpandedMatches(newExpanded);
  };

  const getPositionLabel = (stanceId: string): string => {
    const position = positions.find((p) => p.stance_id === stanceId);
    const raw = position?.stance || position?.thesis || stanceId;
    const normalized = raw.replace(/_/g, " ").trim();
    if (/devils advocate/i.test(normalized)) return "Devil's Advocate";
    if (/proponent/i.test(normalized)) return "Proponent";
    return normalized;
  };

  const getWinnerBadge = (winner: "a" | "b" | "tie") => {
    if (winner === "tie") {
      return <Badge variant="secondary">Tie</Badge>;
    }
    return <Badge variant="default">{winner === "a" ? "A Wins" : "B Wins"}</Badge>;
  };

  const tieBreakOrder = tournament.metadata.tie_break_order;
  const isSmallN =
    tournament.method.includes("small_n") ||
    tournament.metadata.total_matches < tournament.metadata.min_recommended_matches;
  const minRecommendedMatches = tournament.metadata.min_recommended_matches;

  const sortedRankings = useMemo(() => {
    return [...tournament.rankings].sort((a, b) => {
      if (sortBy === "win_rate") return b.win_rate - a.win_rate;
      if (sortBy === "score") return b.total_score - a.total_score;
      const aWlt = a.wins - a.losses;
      const bWlt = b.wins - b.losses;
      return bWlt - aWlt;
    });
  }, [tournament.rankings, sortBy]);

  const roundOptions = useMemo(() => {
    const roundsSet = new Set<number>();
    tournament.matches.forEach((m) => {
      const r = m.judge_metadata.round;
      if (typeof r === "number") roundsSet.add(r);
    });
    return [...roundsSet].sort((a, b) => a - b);
  }, [tournament.matches]);

  const filteredMatches = useMemo(() => {
    return tournament.matches.filter((match) => {
      const matchesStance =
        stanceFilter === "all" ||
        match.position_a_id === stanceFilter ||
        match.position_b_id === stanceFilter;
      const matchesMethod =
        methodFilter === "all" || match.judge_metadata.method === methodFilter;
      const matchesRound =
        roundFilter === "all" || String(match.judge_metadata.round ?? "") === roundFilter;
      return matchesStance && matchesMethod && matchesRound;
    });
  }, [tournament.matches, stanceFilter, methodFilter, roundFilter]);

  const topTwo = sortedRankings.slice(0, 2);

  function getPositionStats(stanceId: string) {
    const p = positions.find((x) => x.stance_id === stanceId);
    const claims = p?.key_claims ?? p?.claims ?? [];
    const citedEvidence = new Set<string>();
    claims.forEach((c) => c.supported_by?.forEach((id) => citedEvidence.add(id)));
    const vulnerabilities = p?.vulnerabilities ?? p?.what_would_change_mind ?? [];
    return {
      claims: claims.length,
      citedEvidence: citedEvidence.size,
      vulnerabilities: vulnerabilities.length,
    };
  }

  function confidenceLabel(conf: number, totalMatches: number): string {
    if (totalMatches < 3) return "Low sample size";
    if (conf >= 0.8) return "High confidence";
    if (conf >= 0.6) return "Moderate confidence";
    return "Low confidence";
  }

  function exportRankings(format: "csv" | "json") {
    const data = {
      method: tournament.method,
      generated_at: tournament.metadata.timestamp,
      rankings: sortedRankings,
      matches: filteredMatches,
      tie_break_order: tieBreakOrder,
    };
    if (format === "json") {
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "tournament-rankings.json";
      a.click();
      URL.revokeObjectURL(url);
      return;
    }
    const rows = sortedRankings.map((r) =>
      [r.rank, getPositionLabel(r.stance_id), r.stance_id, r.wins, r.losses, r.ties, r.win_rate, r.total_score, r.average_confidence].join(",")
    );
    const csv =
      "rank,label,stance_id,wins,losses,ties,win_rate,total_score,average_confidence\n" +
      rows.join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "tournament-rankings.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  function sparklineForStance(stanceId: string): string | null {
    if (!rounds.length) return null;
    const values = rounds.map((round) =>
      round.outputs.filter((o) => o.stance_id === stanceId).length
    );
    const chars = ["▁", "▂", "▃", "▄", "▅", "▆", "▇"];
    const max = Math.max(...values, 1);
    return values.map((v) => chars[Math.min(chars.length - 1, Math.floor((v / max) * (chars.length - 1)))]).join("");
  }

  const isSingleMatchMode = tournament.matches.length === 1;
  const singleMatch = isSingleMatchMode ? tournament.matches[0] : null;
  const toneText = {
    verdictTitle: "Decision snapshot",
    rationaleTitle: "Why this decision led",
    flipTitle: "What could reverse the decision",
    confidenceSuffix: "decision confidence",
    emptyFlip: "No explicit reversal conditions were recorded.",
    note: "Single-match mode prioritizes decision clarity. Add more rounds or positions for stronger comparative confidence.",
  };

  function getVulnerabilityItems(stanceId: string): string[] {
    const position = positions.find((p) => p.stance_id === stanceId);
    const vulnerabilities = position?.vulnerabilities ?? position?.what_would_change_mind ?? [];
    return vulnerabilities
      .map((item) => (typeof item === "string" ? item.trim() : ""))
      .filter((item) => item.length > 0)
      .slice(0, 4);
  }

  return (
    <div id="results-tournament" role="region" aria-labelledby="tournament-heading">
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <Trophy className="h-5 w-5 text-primary" />
          <CardTitle id="tournament-heading">Tournament Rankings</CardTitle>
          <Badge variant="outline" className="ml-auto">
            {tournament.method}
          </Badge>
        </div>
      </CardHeader>
      <CardContent>
        {isSmallN && (
          <div className="mb-4 p-3 rounded-md border border-amber-300 bg-amber-50 text-amber-900 text-sm">
            <div className="flex items-center gap-2 font-medium">
              <AlertTriangle className="h-4 w-4" />
              Only {tournament.metadata.total_matches} match{tournament.metadata.total_matches === 1 ? "" : "es"}; rankings are preliminary.
            </div>
            <div className="mt-1 text-xs">
              Recommended minimum: {minRecommendedMatches} matches for stable ranking confidence.
            </div>
          </div>
        )}

        <div className="mb-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
          <div className="rounded-lg border border-border bg-muted/20 p-2.5">
            <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Tie-break</p>
            <p className="text-xs font-medium mt-1">{tieBreakOrder.join(" > ")}</p>
          </div>
          <div className="rounded-lg border border-border bg-muted/20 p-2.5">
            <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Calibration</p>
            <p className="text-xs font-medium mt-1">
              {tournament.matches.some((m) => m.judge_metadata.method === "heuristic")
                ? "deterministic fallback possible"
                : "model judged"}
            </p>
          </div>
          <div className="rounded-lg border border-border bg-muted/20 p-2.5">
            <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Diversity risk</p>
            <p className="text-xs font-medium mt-1">{tournament.metadata.stance_collapse_risk ?? "unknown"}</p>
          </div>
          <div className="rounded-lg border border-border bg-muted/20 p-2.5">
            <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Robustness</p>
            <p className="text-xs font-medium mt-1">
              {tournament.metadata.robustness_pass?.stable ? "stable" : "sensitive/unknown"}
            </p>
          </div>
        </div>

        {isSingleMatchMode && singleMatch ? (
          <div className="space-y-4">
            <div className="rounded-lg border border-border bg-muted/20 p-3.5">
              <p className="text-[11px] uppercase tracking-wide text-muted-foreground mb-2">
                {toneText.verdictTitle}
              </p>
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="font-medium">{getPositionLabel(singleMatch.position_a_id)}</span>
                <span className="text-muted-foreground">vs</span>
                <span className="font-medium">{getPositionLabel(singleMatch.position_b_id)}</span>
                <span className="text-muted-foreground">-</span>
                <span className="font-semibold">
                  {singleMatch.winner === "tie"
                    ? "Tie"
                    : singleMatch.winner === "a"
                      ? `${getPositionLabel(singleMatch.position_a_id)} wins`
                      : `${getPositionLabel(singleMatch.position_b_id)} wins`}
                </span>
                <Badge variant="outline">
                  {(singleMatch.confidence * 100).toFixed(0)}% {toneText.confidenceSuffix}
                </Badge>
              </div>
            </div>

            <div className="grid gap-3 md:grid-cols-2">
              <div className="rounded-lg border border-border p-3">
                <p className="text-[11px] uppercase tracking-wide text-muted-foreground mb-2">
                  {toneText.rationaleTitle}
                </p>
                <div className="flex flex-wrap gap-1.5 mb-2">
                  {[...new Set(singleMatch.judge_metadata.basis)].slice(0, 5).map((basis) => (
                    <Badge key={basis} variant="secondary">
                      {basis}
                    </Badge>
                  ))}
                </div>
                <p className="text-sm leading-relaxed text-foreground">{singleMatch.rationale}</p>
              </div>

              <div className="rounded-lg border border-border p-3">
                <p className="text-[11px] uppercase tracking-wide text-muted-foreground mb-2">
                  {toneText.flipTitle}
                </p>
                <ul className="space-y-1 text-sm text-foreground">
                  {getVulnerabilityItems(
                    singleMatch.winner === "a"
                      ? singleMatch.position_a_id
                      : singleMatch.winner === "b"
                        ? singleMatch.position_b_id
                        : singleMatch.position_a_id
                  ).map((item, idx) => (
                    <li key={idx}>- {item}</li>
                  ))}
                  {getVulnerabilityItems(
                    singleMatch.winner === "a"
                      ? singleMatch.position_a_id
                      : singleMatch.winner === "b"
                        ? singleMatch.position_b_id
                        : singleMatch.position_a_id
                  ).length === 0 && (
                    <li className="text-muted-foreground">{toneText.emptyFlip}</li>
                  )}
                </ul>
              </div>
            </div>

            <div className="rounded-lg border border-border bg-card p-3 text-xs text-muted-foreground">
              {toneText.note}
            </div>
          </div>
        ) : (
        <Tabs defaultValue="rankings" className="w-full">
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="rankings">
              <TrendingUp className="h-4 w-4 mr-2" />
              Rankings
            </TabsTrigger>
            <TabsTrigger value="matches">
              <Users className="h-4 w-4 mr-2" />
              Match Log ({tournament.matches.length})
            </TabsTrigger>
          </TabsList>

          <TabsContent value="rankings" className="space-y-3">
            <div className="flex items-center gap-2 text-xs">
              <span className="text-muted-foreground">Sort rankings by:</span>
              <Button size="sm" variant={sortBy === "win_rate" ? "default" : "outline"} onClick={() => setSortBy("win_rate")}>Win Rate</Button>
              <Button size="sm" variant={sortBy === "score" ? "default" : "outline"} onClick={() => setSortBy("score")}>Composite Score</Button>
              <Button size="sm" variant={sortBy === "wlt" ? "default" : "outline"} onClick={() => setSortBy("wlt")}>W-L-T</Button>
            </div>

            <div className="space-y-2">
              {sortedRankings.map((ranking, index) => (
                <div
                  key={ranking.stance_id}
                  className="flex items-center justify-between p-3 border rounded-lg bg-card"
                >
                  <div className="flex items-center gap-3">
                    <div className="flex items-center justify-center w-8 h-8 rounded-full bg-primary/10 text-primary font-semibold">
                      {ranking.rank}
                    </div>
                    <div>
                      <div className="font-medium">{getPositionLabel(ranking.stance_id)}</div>
                      {showRawIds && <div className="text-sm text-muted-foreground font-mono">{ranking.stance_id}</div>}
                    </div>
                  </div>
                  <div className="flex items-center gap-4 text-sm">
                    <div className="text-center">
                      <div className="font-semibold">{ranking.wins}-{ranking.losses}-{ranking.ties}</div>
                      <div className="text-xs text-muted-foreground">W-L-T</div>
                    </div>
                    <div className="text-center">
                      <div className="font-semibold">{(ranking.win_rate * 100).toFixed(0)}%</div>
                      <div className="text-xs text-muted-foreground">Win Rate</div>
                    </div>
                    <div className="text-center">
                      <div
                        className="font-semibold"
                        title="Composite Score = WinRate*0.6 + Quality*0.4 (quality uses judge confidence/sub-scores when available)"
                      >
                        {ranking.total_score.toFixed(1)}
                      </div>
                      <div className="text-xs text-muted-foreground">Composite Score</div>
                    </div>
                    <div className="text-center">
                      <div className="font-semibold">{confidenceLabel(ranking.average_confidence, tournament.metadata.total_matches)}</div>
                      <div className="text-xs text-muted-foreground">Stability</div>
                    </div>
                    {index === 0 && (
                      <Award className="h-5 w-5 text-yellow-500" title="Top Rank" />
                    )}
                  </div>
                </div>
              ))}
            </div>

            {topTwo.length === 2 && (
              <div className="mt-4 border rounded-lg p-3 bg-muted/30">
                <div className="text-sm font-medium mb-2">Top-2 Comparative Snapshot</div>
                <div className="grid md:grid-cols-2 gap-3 text-sm">
                  {topTwo.map((r) => {
                    const stats = getPositionStats(r.stance_id);
                    const trend = sparklineForStance(r.stance_id);
                    return (
                      <div key={r.stance_id} className="border rounded-md p-3 bg-card">
                        <div className="font-medium">{getPositionLabel(r.stance_id)}</div>
                        <div className="text-xs text-muted-foreground mt-1">
                          Claims: {stats.claims} · Cited evidence: {stats.citedEvidence} · Vulnerabilities: {stats.vulnerabilities}
                        </div>
                        {trend && (
                          <div className="mt-1 text-xs flex items-center gap-1 text-muted-foreground">
                            <Sparkles className="h-3 w-3" />
                            Trend: <span className="font-mono text-foreground">{trend}</span>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </TabsContent>

          <TabsContent value="matches" className="space-y-2">
            <div className="flex flex-wrap gap-2 mb-2">
              <select
                className="h-8 rounded-md border border-input bg-background px-2 text-xs"
                value={stanceFilter}
                onChange={(e) => setStanceFilter(e.target.value)}
                aria-label="Filter by stance"
              >
                <option value="all">All stances</option>
                {positions.map((p, idx) => {
                  const stanceKey = p.stance_id || p.stance || `stance_${idx}`;
                  return (
                  <option key={stanceKey} value={stanceKey}>
                    {getPositionLabel(stanceKey)}
                  </option>
                );
                })}
              </select>
              <select
                className="h-8 rounded-md border border-input bg-background px-2 text-xs"
                value={methodFilter}
                onChange={(e) => setMethodFilter(e.target.value)}
                aria-label="Filter by judge method"
              >
                <option value="all">All methods</option>
                <option value="llm">LLM</option>
                <option value="heuristic">Heuristic</option>
              </select>
              <select
                className="h-8 rounded-md border border-input bg-background px-2 text-xs"
                value={roundFilter}
                onChange={(e) => setRoundFilter(e.target.value)}
                aria-label="Filter by round"
              >
                <option value="all">All rounds</option>
                {roundOptions.map((r) => (
                  <option key={r} value={String(r)}>Round {r}</option>
                ))}
              </select>
            </div>

            {filteredMatches.map((match, index) => {
              const matchId = `${match.position_a_id}-${match.position_b_id}`;
              const isExpanded = expandedMatches.has(matchId);
              const winnerLabel =
                match.winner === "tie"
                  ? "tied"
                  : match.winner === "a"
                    ? `${getPositionLabel(match.position_a_id)} beat ${getPositionLabel(match.position_b_id)}`
                    : `${getPositionLabel(match.position_b_id)} beat ${getPositionLabel(match.position_a_id)}`;
              const judgeBasis = match.judge_metadata.basis;

              return (
                <div key={index} className="border rounded-lg p-3 bg-card">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 flex-1 min-w-0">
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-6 w-6 p-0"
                        onClick={() => toggleMatch(matchId)}
                        aria-expanded={isExpanded}
                      >
                        {isExpanded ? (
                          <ChevronDown className="h-4 w-4" />
                        ) : (
                          <ChevronRight className="h-4 w-4" />
                        )}
                      </Button>
                      <span className="font-medium text-sm truncate">{getPositionLabel(match.position_a_id)}</span>
                      <span className="text-muted-foreground">vs</span>
                      <span className="font-medium text-sm truncate">{getPositionLabel(match.position_b_id)}</span>
                      <span className="hidden md:inline text-xs text-muted-foreground">— {winnerLabel}</span>
                      {getWinnerBadge(match.winner)}
                    </div>
                    <Badge variant="outline" className="shrink-0">{(match.confidence * 100).toFixed(0)}% confidence</Badge>
                  </div>
                  {isExpanded && (
                    <div className="mt-3 pt-3 border-t space-y-2">
                      <div className="flex flex-wrap gap-1">
                        {[...new Set(judgeBasis)].map((basis) => (
                          <Badge key={basis} variant="secondary">{basis}</Badge>
                        ))}
                      </div>
                      <div>
                        <div className="text-xs font-semibold text-muted-foreground mb-1">
                          Judge Rationale:
                        </div>
                        <div className="text-sm leading-relaxed rounded-md border border-border bg-muted/20 p-2.5">
                          {match.rationale}
                        </div>
                      </div>
                      <div className="grid gap-2 text-xs text-muted-foreground sm:grid-cols-2 lg:grid-cols-3">
                        <span className="inline-flex items-center gap-1">
                          Method: <Badge variant="outline">{match.judge_metadata.method}</Badge>
                        </span>
                        {typeof match.judge_metadata.round === "number" && (
                          <span>Round: {match.judge_metadata.round}</span>
                        )}
                        {match.judge_metadata.model_used && (
                          <span>
                            Model: {match.judge_metadata.model_used.provider}/{match.judge_metadata.model_used.model}
                          </span>
                        )}
                        <span>
                          Calibration: {match.judge_metadata.calibration}
                        </span>
                        <span>
                          {new Date(match.judge_metadata.timestamp).toLocaleString()}
                        </span>
                      </div>
                      {showRawIds && (
                        <div className="text-xs font-mono text-muted-foreground">
                          IDs: {match.position_a_id} vs {match.position_b_id}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
            {filteredMatches.length === 0 && (
              <p className="text-sm text-muted-foreground">No matches match the selected filters.</p>
            )}
          </TabsContent>
        </Tabs>
        )}
      </CardContent>
    </Card>
    </div>
  );
}
