/**
 * Minimal argument graph visualization component (v1).
 * 
 * Displays an expandable list view of claims with their supports/attacks.
 * No heavy graph rendering required in v1.
 */

import { useState } from "react";
import { ChevronDown, ChevronRight, Link2, Shield, AlertTriangle, Lightbulb } from "lucide-react";
import { Button } from "./ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "./ui/card";
import { Badge } from "./ui/badge";
import type { ArgumentGraph, GraphNode, GraphEdge, EvidenceNode } from "@/lib/types";

function isPlaceholderEvidenceUri(uri: string | undefined | null): boolean {
  if (!uri || typeof uri !== "string") return true;
  const u = uri.trim().toLowerCase();
  return u === "" || u === "about:blank" || u === "about:srcdoc";
}

interface ArgumentGraphViewProps {
  graph: ArgumentGraph;
  /** When true, render graph body only (e.g. inside DebateResultsSection). */
  embedded?: boolean;
}

export function ArgumentGraphView({ graph, embedded = false }: ArgumentGraphViewProps) {
  const [expandedNodes, setExpandedNodes] = useState<Set<string>>(new Set());

  const toggleNode = (nodeId: string) => {
    const newExpanded = new Set(expandedNodes);
    if (newExpanded.has(nodeId)) {
      newExpanded.delete(nodeId);
    } else {
      newExpanded.add(nodeId);
    }
    setExpandedNodes(newExpanded);
  };

  // Build index of edges by node ID
  const edgesByNode = new Map<string, { incoming: GraphEdge[]; outgoing: GraphEdge[] }>();
  for (const edge of graph.edges) {
    if (!edgesByNode.has(edge.from)) {
      edgesByNode.set(edge.from, { incoming: [], outgoing: [] });
    }
    if (!edgesByNode.has(edge.to)) {
      edgesByNode.set(edge.to, { incoming: [], outgoing: [] });
    }
    edgesByNode.get(edge.from)!.outgoing.push(edge);
    edgesByNode.get(edge.to)!.incoming.push(edge);
  }

  // Group nodes by position
  const nodesByPosition = new Map<string, GraphNode[]>();
  for (const node of graph.nodes) {
    if (!nodesByPosition.has(node.position_id)) {
      nodesByPosition.set(node.position_id, []);
    }
    nodesByPosition.get(node.position_id)!.push(node);
  }

  // Get node by ID helper
  const getNodeById = (id: string): GraphNode | undefined => {
    return graph.nodes.find((n) => n.id === id);
  };

  const renderNode = (node: GraphNode) => {
    const edges = edgesByNode.get(node.id) || { incoming: [], outgoing: [] };
    const isExpanded = expandedNodes.has(node.id);

    let icon: React.ReactNode;
    let label: string;
    let details: React.ReactNode;

    if (node.kind === "claim") {
      icon = <Shield className="h-4 w-4" />;
      label = node.claim_text;
      details = (
        <div className="mt-2 space-y-1 text-sm text-muted-foreground">
          <div>
            <strong>Type:</strong> {node.claim_type} | <strong>Strength:</strong> {node.claim_strength}
          </div>
          {node.evidence_ids.length > 0 && (
            <div>
              <strong>Evidence:</strong> {node.evidence_ids.join(", ")}
            </div>
          )}
          {node.has_uncertainty_marker && node.uncertainty_note && (
            <div className="flex items-start gap-1">
              <AlertTriangle className="h-4 w-4 mt-0.5" />
              <span><strong>Uncertainty:</strong> {node.uncertainty_note}</span>
            </div>
          )}
        </div>
      );
    } else if (node.kind === "evidence") {
      const ev = node as EvidenceNode;
      icon = <Link2 className="h-4 w-4" />;
      const placeholder = isPlaceholderEvidenceUri(ev.uri);
      label =
        ev.title && ev.title.trim().length > 0
          ? ev.title
          : placeholder
            ? "No URI (placeholder citation)"
            : ev.uri || "Evidence";
      details = (
        <div className="mt-2 text-sm text-muted-foreground">
          <div>
            <strong>Source:</strong> {ev.source_type}
          </div>
          <div>
            <strong>URI:</strong>{" "}
            {placeholder ? (
              <span className="text-muted-foreground italic">
                No external link (model placeholder or uncited)
              </span>
            ) : (
              <a
                href={ev.uri}
                target="_blank"
                rel="noopener noreferrer"
                className="text-primary hover:underline"
              >
                {ev.uri}
              </a>
            )}
          </div>
        </div>
      );
    } else if (node.kind === "counterclaim") {
      icon = <AlertTriangle className="h-4 w-4" />;
      label = node.counterclaim_text;
      details = (
        <div className="mt-2 text-sm text-muted-foreground">
          <div><strong>Targets:</strong> {node.targets_claim_id}</div>
        </div>
      );
    } else if (node.kind === "assumption") {
      icon = <Lightbulb className="h-4 w-4" />;
      label = node.assumption_text;
      details = null;
    } else {
      icon = null;
      label = node.id;
      details = null;
    }

    return (
      <div key={node.id} className="border-l-2 border-border pl-3 py-2">
        <div className="flex items-start gap-2">
          <Button
            variant="ghost"
            size="sm"
            className="h-6 w-6 p-0"
            onClick={() => toggleNode(node.id)}
            aria-expanded={isExpanded}
            aria-label={isExpanded ? "Collapse" : "Expand"}
          >
            {isExpanded ? (
              <ChevronDown className="h-4 w-4" />
            ) : (
              <ChevronRight className="h-4 w-4" />
            )}
          </Button>
          <div className="flex-1">
            <div className="flex items-center gap-2">
              {icon}
              <span className="font-medium">{label}</span>
              <Badge variant="outline" className="text-xs">
                {node.kind}
              </Badge>
            </div>
            {isExpanded && (
              <>
                {details}
                {edges.outgoing.length > 0 && (
                  <div className="mt-2 space-y-1">
                    <div className="text-xs font-semibold text-muted-foreground">Connections:</div>
                    {edges.outgoing.map((edge) => {
                      const targetNode = getNodeById(edge.to);
                      return (
                        <div key={`${edge.from}-${edge.to}`} className="text-sm ml-4">
                          <Badge variant="secondary" className="text-xs mr-1">
                            {edge.kind}
                          </Badge>
                          {targetNode?.kind === "claim" && targetNode.claim_text}
                          {targetNode?.kind === "evidence" && (targetNode.title || targetNode.uri)}
                          {targetNode?.kind === "counterclaim" && targetNode.counterclaim_text}
                          {targetNode?.kind === "assumption" && targetNode.assumption_text}
                          {!targetNode && edge.to}
                        </div>
                      );
                    })}
                  </div>
                )}
                {edges.incoming.length > 0 && (
                  <div className="mt-2 space-y-1">
                    <div className="text-xs font-semibold text-muted-foreground">Supported by:</div>
                    {edges.incoming.map((edge) => {
                      const sourceNode = getNodeById(edge.from);
                      return (
                        <div key={`${edge.from}-${edge.to}`} className="text-sm ml-4">
                          <Badge variant="secondary" className="text-xs mr-1">
                            {edge.kind}
                          </Badge>
                          {sourceNode?.kind === "claim" && sourceNode.claim_text}
                          {sourceNode?.kind === "evidence" && (sourceNode.title || sourceNode.uri)}
                          {sourceNode?.kind === "counterclaim" && sourceNode.counterclaim_text}
                          {sourceNode?.kind === "assumption" && sourceNode.assumption_text}
                          {!sourceNode && edge.from}
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    );
  };

  const body = (
    <div className="space-y-4">
      {Array.from(nodesByPosition.entries()).map(([positionId, nodes]) => (
        <div key={positionId}>
          <h3 className="font-semibold mb-2">Position: {positionId}</h3>
          <div className="space-y-1">
            {nodes.map(renderNode)}
          </div>
        </div>
      ))}
    </div>
  );

  if (embedded) {
    return body;
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Argument Graph</CardTitle>
      </CardHeader>
      <CardContent>{body}</CardContent>
    </Card>
  );
}
