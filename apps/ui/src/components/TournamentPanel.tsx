/**
 * Tournament Panel Component
 * 
 * Displays tournament rankings, scores, and match log.
 * Degrades gracefully if tournament data is missing.
 */

import { useState } from "react";
import { Trophy, TrendingUp, Users, Award, ChevronDown, ChevronRight } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "./ui/card";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./ui/tabs";
import type { TournamentResult, TournamentRanking, TournamentMatch } from "@/lib/types";

interface TournamentPanelProps {
  tournament?: TournamentResult;
  positions?: Array<{ stance_id: string; stance?: string; thesis?: string }>;
}

export function TournamentPanel({ tournament, positions = [] }: TournamentPanelProps) {
  const [expandedMatches, setExpandedMatches] = useState<Set<string>>(new Set());

  if (!tournament) {
    return null; // Graceful degradation: don't render if tournament data missing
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
    return position?.stance || position?.thesis || stanceId;
  };

  const getWinnerBadge = (winner: "a" | "b" | "tie") => {
    if (winner === "tie") {
      return <Badge variant="secondary">Tie</Badge>;
    }
    return <Badge variant="default">{winner === "a" ? "A Wins" : "B Wins"}</Badge>;
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <Trophy className="h-5 w-5 text-primary" />
          <CardTitle>Tournament Rankings</CardTitle>
          <Badge variant="outline" className="ml-auto">
            {tournament.method}
          </Badge>
        </div>
      </CardHeader>
      <CardContent>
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
            <div className="space-y-2">
              {tournament.rankings.map((ranking, index) => (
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
                      <div className="text-sm text-muted-foreground">
                        {getPositionLabel(ranking.stance_id)}
                      </div>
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
                      <div className="font-semibold">{ranking.total_score.toFixed(1)}</div>
                      <div className="text-xs text-muted-foreground">Score</div>
                    </div>
                    {index === 0 && (
                      <Award className="h-5 w-5 text-yellow-500" title="Top Rank" />
                    )}
                  </div>
                </div>
              ))}
            </div>
          </TabsContent>

          <TabsContent value="matches" className="space-y-2">
            {tournament.matches.map((match, index) => {
              const matchId = `${match.position_a_id}-${match.position_b_id}`;
              const isExpanded = expandedMatches.has(matchId);

              return (
                <div key={index} className="border rounded-lg p-3 bg-card">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 flex-1">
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
                      <span className="font-medium text-sm">
                        {getPositionLabel(match.position_a_id)}
                      </span>
                      <span className="text-muted-foreground">vs</span>
                      <span className="font-medium text-sm">
                        {getPositionLabel(match.position_b_id)}
                      </span>
                      {getWinnerBadge(match.winner)}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {(match.confidence * 100).toFixed(0)}% confidence
                    </div>
                  </div>
                  {isExpanded && (
                    <div className="mt-3 pt-3 border-t space-y-2">
                      <div>
                        <div className="text-xs font-semibold text-muted-foreground mb-1">
                          Judge Rationale:
                        </div>
                        <div className="text-sm">{match.rationale}</div>
                      </div>
                      <div className="flex items-center gap-4 text-xs text-muted-foreground">
                        <span>
                          Method: <Badge variant="outline" className="ml-1">{match.judge_metadata.method}</Badge>
                        </span>
                        {match.judge_metadata.model_used && (
                          <span>
                            Model: {match.judge_metadata.model_used.provider}/{match.judge_metadata.model_used.model}
                          </span>
                        )}
                        <span>
                          {new Date(match.judge_metadata.timestamp).toLocaleString()}
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </TabsContent>
        </Tabs>
      </CardContent>
    </Card>
  );
}
