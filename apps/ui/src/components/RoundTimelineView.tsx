/**
 * Round Timeline View Component
 * 
 * Displays multi-round debate structure:
 * - Round 1 positions
 * - Critique viewer
 * - Revisions with RFC6902 diff viewer
 * 
 * Degrades gracefully if rounds data is missing.
 */

import { useState } from "react";
import { Clock, MessageSquare, RotateCcw, ChevronDown, ChevronRight, GitCompare } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "./ui/card";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./ui/tabs";
import type { DebateRound, JsonPatchOperation } from "@/lib/types";

interface RoundTimelineViewProps {
  rounds?: DebateRound[];
  positions?: Array<{ stance_id: string; stance?: string; thesis?: string }>;
  /** When true and rounds are missing, show an explicit empty state. */
  expectedMultiRound?: boolean;
}

export function RoundTimelineView({
  rounds,
  positions = [],
  expectedMultiRound = false,
}: RoundTimelineViewProps) {
  const [expandedRounds, setExpandedRounds] = useState<Set<number>>(new Set());
  const [selectedPatchRound, setSelectedPatchRound] = useState<number | null>(null);

  if (!rounds || rounds.length === 0) {
    if (!expectedMultiRound) {
      return null;
    }
    return (
      <div id="results-rounds" role="region" aria-labelledby="rounds-empty-heading">
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <Clock className="h-5 w-5 text-muted-foreground" />
              <CardTitle id="rounds-empty-heading">Debate Rounds Timeline</CardTitle>
            </div>
          </CardHeader>
          <CardContent>
            <p className="text-sm text-muted-foreground">
              Multi-round outputs were expected for this run but are not present in the bundle. The
              debate may have completed in a single pass, or round metadata was omitted.
            </p>
          </CardContent>
        </Card>
      </div>
    );
  }

  const toggleRound = (roundNumber: number) => {
    const newExpanded = new Set(expandedRounds);
    if (newExpanded.has(roundNumber)) {
      newExpanded.delete(roundNumber);
    } else {
      newExpanded.add(roundNumber);
    }
    setExpandedRounds(newExpanded);
  };

  const getPositionLabel = (stanceId: string): string => {
    const position = positions.find((p) => p.stance_id === stanceId);
    return position?.stance || position?.thesis || stanceId;
  };

  const renderPatchDiff = (patches: JsonPatchOperation[]) => {
    if (!patches || patches.length === 0) {
      return <div className="text-sm text-muted-foreground italic">No changes (empty patch set)</div>;
    }

    return (
      <div className="space-y-2 font-mono text-sm">
        {patches.map((patch, idx) => (
          <div key={idx} className="border-l-2 pl-2 py-1">
            <div className="flex items-center gap-2 mb-1">
              <Badge variant={patch.op === "add" ? "default" : patch.op === "remove" ? "destructive" : "secondary"}>
                {patch.op}
              </Badge>
              <span className="text-muted-foreground">{patch.path}</span>
            </div>
            {patch.value !== undefined && (
              <div className="mt-1 pl-4 text-xs bg-muted/30 p-2 rounded">
                <div className="text-muted-foreground">Value:</div>
                <pre className="mt-1 overflow-x-auto">
                  {typeof patch.value === "string" ? patch.value : JSON.stringify(patch.value, null, 2)}
                </pre>
              </div>
            )}
            {patch.from && (
              <div className="mt-1 text-xs text-muted-foreground">
                From: {patch.from}
              </div>
            )}
          </div>
        ))}
      </div>
    );
  };

  const renderRoundOutput = (round: DebateRound) => {
    if (round.outputs.length === 0) {
      return <div className="text-sm text-muted-foreground italic">No outputs</div>;
    }

    return (
      <div className="space-y-2">
        {round.outputs.map((output, idx) => (
          <div key={idx} className="border rounded p-2 bg-card">
            <div className="flex items-center gap-2 mb-1">
              <Badge variant="outline">{output.output_type}</Badge>
              <span className="text-sm font-medium">{getPositionLabel(output.stance_id)}</span>
            </div>
            {output.output_type === "position" && (
              <div className="text-sm text-muted-foreground mt-1">
                Position generated
              </div>
            )}
            {output.output_type === "critique" && (
              <div className="text-sm text-muted-foreground mt-1">
                Critique provided
              </div>
            )}
            {output.output_type === "revision" && (
              <div className="text-sm text-muted-foreground mt-1">
                Position revised
              </div>
            )}
          </div>
        ))}
      </div>
    );
  };

  return (
    <div id="results-rounds" role="region" aria-labelledby="rounds-heading">
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <Clock className="h-5 w-5 text-primary" />
          <CardTitle id="rounds-heading">Debate Rounds Timeline</CardTitle>
          <Badge variant="outline" className="ml-auto">
            {rounds.length} round{rounds.length !== 1 ? "s" : ""}
          </Badge>
        </div>
      </CardHeader>
      <CardContent>
        <div className="space-y-4">
          {rounds.map((round) => {
            const isExpanded = expandedRounds.has(round.round_number);
            const hasPatches = round.patches && round.patches.length > 0;
            const isPatchView = selectedPatchRound === round.round_number;

            return (
              <div key={round.round_number} className="border rounded-lg p-4 bg-card">
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-3">
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-6 w-6 p-0"
                      onClick={() => toggleRound(round.round_number)}
                      aria-expanded={isExpanded}
                    >
                      {isExpanded ? (
                        <ChevronDown className="h-4 w-4" />
                      ) : (
                        <ChevronRight className="h-4 w-4" />
                      )}
                    </Button>
                    <div>
                      <div className="font-semibold">
                        Round {round.round_number}
                        {round.round_type === "position_generation" && (
                          <MessageSquare className="h-4 w-4 inline ml-2" />
                        )}
                        {round.round_type === "critique" && (
                          <MessageSquare className="h-4 w-4 inline ml-2" />
                        )}
                        {round.round_type === "revision" && (
                          <RotateCcw className="h-4 w-4 inline ml-2" />
                        )}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {new Date(round.timestamp).toLocaleString()}
                      </div>
                    </div>
                    <Badge variant="outline">{round.round_type}</Badge>
                    {round.stop_reason && (
                      <Badge variant="secondary">Stopped: {round.stop_reason}</Badge>
                    )}
                  </div>
                  {hasPatches && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setSelectedPatchRound(isPatchView ? null : round.round_number)}
                    >
                      <GitCompare className="h-4 w-4 mr-1" />
                      {isPatchView ? "Hide" : "Show"} Diff
                    </Button>
                  )}
                </div>

                {isExpanded && (
                  <div className="mt-3 pt-3 border-t space-y-3">
                    <div>
                      <div className="text-xs font-semibold text-muted-foreground mb-2">
                        Model: {round.model_run_lock.provider}/{round.model_run_lock.model}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        Prompt: {round.prompt_version}
                      </div>
                    </div>

                    <Tabs defaultValue="outputs" className="w-full">
                      <TabsList className="grid w-full grid-cols-2">
                        <TabsTrigger value="outputs">
                          Outputs ({round.outputs.length})
                        </TabsTrigger>
                        {hasPatches && (
                          <TabsTrigger value="patches">
                            RFC6902 Patches ({round.patches!.length})
                          </TabsTrigger>
                        )}
                      </TabsList>

                      <TabsContent value="outputs">
                        {renderRoundOutput(round)}
                      </TabsContent>

                      {hasPatches && (
                        <TabsContent value="patches">
                          {renderPatchDiff(round.patches!)}
                        </TabsContent>
                      )}
                    </Tabs>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </CardContent>
    </Card>
    </div>
  );
}
