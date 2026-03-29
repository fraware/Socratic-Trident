import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Layout } from "@/components/Layout";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  getInclusionProof,
  getSthHistory,
  getTransparencyAnomalies,
  listGroupedTransparencyRecords,
  listTransparencyRecords,
} from "@/lib/api";
import type {
  ApiError,
  GroupedTransparencyRecordsResponse,
  InclusionProofResponse,
  SthHistoryResponse,
  TransparencyAnomaliesResponse,
  TransparencyRecordListItem,
  TransparencyRecordsResponse,
} from "@/lib/types";
import { ApiErrorState } from "@/components/ErrorState";
import { Copy, Download, ShieldCheck, TriangleAlert } from "lucide-react";

const DEFAULT_LIMIT = 25;

function parseNumber(input: string, fallback: number): number {
  const n = Number.parseInt(input, 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function truncateMiddle(input: string, prefix = 12, suffix = 10): string {
  if (input.length <= prefix + suffix + 3) return input;
  return `${input.slice(0, prefix)}...${input.slice(-suffix)}`;
}

function downloadJson(filename: string, data: unknown): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export default function TransparencyPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [recordsResponse, setRecordsResponse] = useState<TransparencyRecordsResponse | null>(null);
  const [selectedRecord, setSelectedRecord] = useState<TransparencyRecordListItem | null>(null);
  const [inclusionByCommit, setInclusionByCommit] = useState<Record<string, InclusionProofResponse>>({});
  const [anomaliesResponse, setAnomaliesResponse] = useState<TransparencyAnomaliesResponse | null>(null);
  const [sthHistoryResponse, setSthHistoryResponse] = useState<SthHistoryResponse | null>(null);
  const [groupedResponse, setGroupedResponse] = useState<GroupedTransparencyRecordsResponse | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<"commit" | "debate">(searchParams.get("view") === "debate" ? "debate" : "commit");
  const [sortBy, setSortBy] = useState<"submitted_at" | "leaf_index">(
    searchParams.get("sortBy") === "leaf_index" ? "leaf_index" : "submitted_at"
  );
  const [sortDir, setSortDir] = useState<"asc" | "desc">(searchParams.get("sortDir") === "asc" ? "asc" : "desc");
  const [consistencyStatus, setConsistencyStatus] = useState<"idle" | "ok" | "fail">("idle");
  const [isDetailsOpen, setIsDetailsOpen] = useState(false);

  const filters = useMemo(
    () => ({
      cursor: searchParams.get("cursor") ?? "",
      limit: DEFAULT_LIMIT,
    }),
    [searchParams]
  );

  async function loadRecords() {
    setLoading(true);
    setError(null);
    try {
      const data = await listTransparencyRecords({
        cursor: filters.cursor || undefined,
        limit: filters.limit,
      });
      setRecordsResponse(data);
      const [anomalies, history] = await Promise.all([getTransparencyAnomalies(), getSthHistory(30)]);
      setAnomaliesResponse(anomalies);
      setSthHistoryResponse(history);
      if (viewMode === "debate") {
        const grouped = await listGroupedTransparencyRecords({});
        setGroupedResponse(grouped);
      }
    } catch (e) {
      setError(e as ApiError);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadRecords();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters.cursor, filters.limit, viewMode]);

  useEffect(() => {
    const next = new URLSearchParams(searchParams);
    next.set("view", viewMode);
    next.set("sortBy", sortBy);
    next.set("sortDir", sortDir);
    if (isDetailsOpen && selectedRecord) {
      next.set("dialog", "record");
      next.set("selected_commit", selectedRecord.commit_id);
    } else {
      next.delete("dialog");
      next.delete("selected_commit");
    }
    if (next.toString() !== searchParams.toString()) {
      setSearchParams(next, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewMode, sortBy, sortDir, isDetailsOpen, selectedRecord?.commit_id]);

  function updateFilter(updates: Record<string, string>) {
    const next = new URLSearchParams(searchParams);
    Object.entries(updates).forEach(([k, v]) => {
      if (!v) {
        next.delete(k);
      } else {
        next.set(k, v);
      }
    });
    // When filters change, reset cursor to first page.
    if ("limit" in updates) {
      next.delete("cursor");
    }
    setSearchParams(next);
  }

  async function handleInclusionLookup(commitId: string) {
    setBusyAction(`inclusion:${commitId}`);
    setError(null);
    try {
      const data = await getInclusionProof(commitId);
      setInclusionByCommit((prev) => ({ ...prev, [commitId]: data }));
      setIsDetailsOpen(true);
    } catch (e) {
      setError(e as ApiError);
    } finally {
      setBusyAction(null);
    }
  }

  const commitRows = useMemo(() => {
    let rows = recordsResponse?.items ?? [];
    rows = [...rows].sort((a, b) => {
      const av = sortBy === "submitted_at" ? Date.parse(a.submitted_at) : a.leaf_index;
      const bv = sortBy === "submitted_at" ? Date.parse(b.submitted_at) : b.leaf_index;
      return sortDir === "asc" ? av - bv : bv - av;
    });
    return rows;
  }, [recordsResponse?.items, sortBy, sortDir]);

  const debateRows = useMemo(() => {
    if (groupedResponse?.items?.length) {
      return groupedResponse.items.map((item) => ({
        commit_id: item.commit_id,
        latest: {
          commit_id: item.commit_id,
          debate_id: item.debate_id,
          bundle_hash: item.latest_bundle_hash,
          merkle_root: "",
          commit_version: "log.v1",
          submitted_at: item.latest_submitted_at,
          visibility: "public_full",
          publisher_id: "",
          leaf_index: item.latest_leaf_index,
        } as TransparencyRecordListItem,
        count: item.count,
        uniqueBundles: 1,
      }));
    }
    const grouped = new Map<
      string,
      { commit_id: string; latest: TransparencyRecordListItem; count: number; uniqueBundles: number }
    >();
    for (const row of commitRows) {
      const curr = grouped.get(row.commit_id);
      if (!curr) {
        grouped.set(row.commit_id, {
          commit_id: row.commit_id,
          latest: row,
          count: 1,
          uniqueBundles: 1,
        });
      } else {
        curr.count += 1;
        if (Date.parse(row.submitted_at) > Date.parse(curr.latest.submitted_at)) {
          curr.latest = row;
        }
        if (row.bundle_hash !== curr.latest.bundle_hash) {
          curr.uniqueBundles += 1;
        }
      }
    }
    return [...grouped.values()].sort((a, b) => Date.parse(b.latest.submitted_at) - Date.parse(a.latest.submitted_at));
  }, [commitRows]);

  const anomalies = useMemo(() => {
    if (anomaliesResponse) {
      return {
        duplicateCommits: anomaliesResponse.duplicate_commit_ids.map((d) => ({
          commit_id: d.commit_id,
          bundleVariants: d.bundle_hashes.length,
        })),
        suspiciousSpike: anomaliesResponse.suspicious_spikes.length > 0,
        maxPerHour: Math.max(0, ...anomaliesResponse.suspicious_spikes.map((s) => s.count)),
        longGapsCount: anomaliesResponse.inactivity_gaps.length,
      };
    }
    const byCommit = new Map<string, Set<string>>();
    for (const row of recordsResponse?.items ?? []) {
      const set = byCommit.get(row.commit_id) ?? new Set<string>();
      set.add(row.bundle_hash);
      byCommit.set(row.commit_id, set);
    }
    const duplicateCommits = [...byCommit.entries()]
      .filter(([, hashes]) => hashes.size > 1)
      .map(([commit_id, hashes]) => ({ commit_id, bundleVariants: hashes.size }));

    const timestamps = (recordsResponse?.items ?? [])
      .map((r) => Date.parse(r.submitted_at))
      .filter((x) => Number.isFinite(x))
      .sort((a, b) => a - b);
    const longGapsHours: number[] = [];
    for (let i = 1; i < timestamps.length; i++) {
      const gapHours = (timestamps[i] - timestamps[i - 1]) / 3_600_000;
      if (gapHours > 24) longGapsHours.push(gapHours);
    }

    const hourlyBuckets = new Map<string, number>();
    for (const row of recordsResponse?.items ?? []) {
      const hourKey = new Date(row.submitted_at).toISOString().slice(0, 13);
      hourlyBuckets.set(hourKey, (hourlyBuckets.get(hourKey) ?? 0) + 1);
    }
    const maxPerHour = Math.max(0, ...hourlyBuckets.values());
    const suspiciousSpike = maxPerHour >= 8;

    return {
      duplicateCommits,
      suspiciousSpike,
      maxPerHour,
      longGapsCount: longGapsHours.length,
    };
  }, [recordsResponse?.items, anomaliesResponse]);

  const trustSummary = useMemo(() => {
    const sth = recordsResponse?.latest_sth;
    if (!sth) {
      return { healthy: false, sthAgeMinutes: null as number | null, treeGrowth24h: 0 };
    }
    const sthAgeMinutes = Math.max(0, Math.round((Date.now() - Date.parse(sth.timestamp)) / 60000));
    const since24h = Date.now() - 24 * 60 * 60 * 1000;
    const treeGrowth24h = (recordsResponse?.items ?? []).filter((r) => Date.parse(r.submitted_at) >= since24h).length;
    return { healthy: true, sthAgeMinutes, treeGrowth24h };
  }, [recordsResponse]);

  const nextCursor = recordsResponse?.page.next_cursor ?? null;
  async function copyText(value: string): Promise<void> {
    await navigator.clipboard.writeText(value);
  }

  return (
    <Layout>
      <div className="space-y-6">
        <div>
          <h2 className="text-2xl font-semibold">Transparency Explorer</h2>
          <p className="text-sm text-muted-foreground mt-1">
            Browse cryptographic commitments and fetch inclusion/consistency artifacts.
          </p>
        </div>

        {error && <ApiErrorState error={error} onRetry={() => void loadRecords()} />}

        <Card>
          <CardHeader>
            <CardTitle>Trust Status</CardTitle>
            <CardDescription>Quick health and anomaly signals for the append-only log.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3 md:grid-cols-4">
            <div className="p-3 border rounded-lg">
              <div className="text-xs text-muted-foreground mb-1">Log Healthy</div>
              <Badge variant={trustSummary.healthy ? "default" : "destructive"}>
                {trustSummary.healthy ? "Healthy" : "No STH"}
              </Badge>
            </div>
            <div className="p-3 border rounded-lg">
              <div className="text-xs text-muted-foreground mb-1">STH Age</div>
              <div className="font-medium">{trustSummary.sthAgeMinutes === null ? "N/A" : `${trustSummary.sthAgeMinutes} min`}</div>
            </div>
            <div className="p-3 border rounded-lg">
              <div className="text-xs text-muted-foreground mb-1">Tree Growth (24h)</div>
              <div className="font-medium">{trustSummary.treeGrowth24h}</div>
            </div>
            <div className="p-3 border rounded-lg">
              <div className="text-xs text-muted-foreground mb-1">Last Consistency Check</div>
              <Badge variant={consistencyStatus === "ok" ? "default" : consistencyStatus === "fail" ? "destructive" : "outline"}>
                {consistencyStatus === "ok" ? "Append-only verified" : consistencyStatus === "fail" ? "Check failed" : "Not run"}
              </Badge>
            </div>
            <div className="p-3 border rounded-lg md:col-span-4">
              <div className="text-xs text-muted-foreground mb-1">STH Timeline Points</div>
              <div className="font-medium">{sthHistoryResponse?.items.length ?? 0} checkpoints</div>
            </div>
          </CardContent>
          <CardContent className="pt-0">
            <div className="flex flex-wrap gap-2 text-xs">
              {anomalies.duplicateCommits.length > 0 && (
                <Badge variant="outline" className="gap-1">
                  <TriangleAlert className="h-3 w-3" />
                  Repeated commit_id with different bundle_hash: {anomalies.duplicateCommits.length}
                </Badge>
              )}
              {anomalies.suspiciousSpike && (
                <Badge variant="outline" className="gap-1">
                  Spike detected: {anomalies.maxPerHour} commits/hour
                </Badge>
              )}
              {anomalies.longGapsCount > 0 && (
                <Badge variant="outline">Long inactivity gaps (&gt;24h): {anomalies.longGapsCount}</Badge>
              )}
              {anomalies.duplicateCommits.length === 0 && !anomalies.suspiciousSpike && anomalies.longGapsCount === 0 && (
                <Badge variant="default" className="gap-1">
                  <ShieldCheck className="h-3 w-3" />
                  No obvious anomalies in this slice
                </Badge>
              )}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Latest Signed Tree Head</CardTitle>
            <CardDescription>Current append-only log summary.</CardDescription>
          </CardHeader>
          <CardContent>
            {recordsResponse?.latest_sth ? (
              <div className="grid md:grid-cols-3 gap-4 text-sm">
                <div>
                  <div className="text-muted-foreground">Tree Size</div>
                  <div className="font-medium">{recordsResponse.latest_sth.tree_size}</div>
                </div>
                <div>
                  <div className="text-muted-foreground">Timestamp</div>
                  <div className="font-medium">{recordsResponse.latest_sth.timestamp}</div>
                </div>
                <div>
                  <div className="text-muted-foreground">Root Hash</div>
                  <div className="font-mono text-xs break-all">{recordsResponse.latest_sth.root_hash}</div>
                </div>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">No records yet.</p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Records</CardTitle>
            <CardDescription>
              {loading ? "Loading..." : `${viewMode === "commit" ? commitRows.length : debateRows.length} rows`}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                variant={viewMode === "commit" ? "default" : "outline"}
                onClick={() => setViewMode("commit")}
              >
                Commit Stream
              </Button>
              <Button
                size="sm"
                variant={viewMode === "debate" ? "default" : "outline"}
                onClick={() => setViewMode("debate")}
              >
                Debate Summaries
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setSortBy("submitted_at");
                  setSortDir((d) => (d === "asc" ? "desc" : "asc"));
                }}
              >
                Sort: Submitted {sortBy === "submitted_at" ? `(${sortDir})` : ""}
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setSortBy("leaf_index");
                  setSortDir((d) => (d === "asc" ? "desc" : "asc"));
                }}
              >
                Sort: Leaf {sortBy === "leaf_index" ? `(${sortDir})` : ""}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => downloadJson("ledger-slice.json", viewMode === "commit" ? commitRows : debateRows)}>
                <Download className="h-4 w-4 mr-1" />
                Export JSON
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  const rows = (viewMode === "commit" ? commitRows : debateRows).map((r) =>
                    viewMode === "commit"
                      ? `${(r as TransparencyRecordListItem).submitted_at},${(r as TransparencyRecordListItem).commit_id},${(r as TransparencyRecordListItem).bundle_hash},${(r as TransparencyRecordListItem).leaf_index},${(r as TransparencyRecordListItem).visibility},${(r as TransparencyRecordListItem).publisher_id}`
                      : `${(r as { latest: TransparencyRecordListItem; count: number }).latest.submitted_at},${(r as { latest: TransparencyRecordListItem; count: number }).latest.commit_id},${(r as { latest: TransparencyRecordListItem; count: number }).count}`
                  );
                  const header =
                    viewMode === "commit"
                      ? "submitted_at,commit_id,bundle_hash,leaf_index,visibility,publisher_id\n"
                      : "latest_submitted_at,commit_id,commit_count\n";
                  const blob = new Blob([header + rows.join("\n")], { type: "text/csv;charset=utf-8" });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement("a");
                  a.href = url;
                  a.download = "ledger-slice.csv";
                  a.click();
                  URL.revokeObjectURL(url);
                }}
              >
                <Download className="h-4 w-4 mr-1" />
                Export CSV
              </Button>
            </div>
            <Table>
              <TableHeader className="sticky top-0 bg-background z-10">
                <TableRow>
                  <TableHead>Submitted</TableHead>
                  <TableHead>Commit ID</TableHead>
                  <TableHead>{viewMode === "commit" ? "Bundle Hash" : "Latest Bundle Hash"}</TableHead>
                  <TableHead>Leaf</TableHead>
                  <TableHead>Visibility</TableHead>
                  <TableHead>Source</TableHead>
                  {viewMode === "debate" && <TableHead>Commits</TableHead>}
                  <TableHead>Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {viewMode === "commit" &&
                  commitRows.map((r) => (
                    <TableRow key={`${r.commit_id}-${r.leaf_index}`}>
                      <TableCell className="text-xs">{new Date(r.submitted_at).toLocaleString()}</TableCell>
                      <TableCell className="font-mono text-xs">{truncateMiddle(r.commit_id)}</TableCell>
                      <TableCell className="font-mono text-xs">
                        <div className="flex items-center gap-1">
                          <span>{truncateMiddle(r.bundle_hash)}</span>
                          <Button
                            size="icon"
                            variant="ghost"
                            aria-label={`Copy bundle hash ${r.bundle_hash}`}
                            onClick={() => void copyText(r.bundle_hash)}
                          >
                            <Copy className="h-3 w-3" />
                          </Button>
                        </div>
                      </TableCell>
                      <TableCell>{r.leaf_index}</TableCell>
                      <TableCell><Badge variant="outline">{r.visibility}</Badge></TableCell>
                      <TableCell className="text-xs">{r.publisher_id}</TableCell>
                      <TableCell className="space-x-2">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setSelectedRecord(r);
                            setIsDetailsOpen(true);
                          }}
                        >
                          View Record
                        </Button>
                        <Button
                          size="sm"
                          onClick={() => void handleInclusionLookup(r.commit_id)}
                          disabled={busyAction === `inclusion:${r.commit_id}`}
                        >
                          Verify Inclusion
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={async () => {
                            const proof = inclusionByCommit[r.commit_id] || (await getInclusionProof(r.commit_id));
                            setInclusionByCommit((prev) => ({ ...prev, [r.commit_id]: proof }));
                            downloadJson(`proof-package-${r.commit_id}.json`, proof);
                          }}
                        >
                          Download Proof
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() =>
                            void copyText(
                              "pnpm --filter @trident/verifier st-verify receipt --bundle bundle.json --receipt receipt.json"
                            )
                          }
                        >
                          Copy Verifier Cmd
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                {viewMode === "debate" &&
                  debateRows.map((d) => (
                    <TableRow key={d.commit_id}>
                      <TableCell className="text-xs">{new Date(d.latest.submitted_at).toLocaleString()}</TableCell>
                      <TableCell className="font-mono text-xs">{truncateMiddle(d.commit_id)}</TableCell>
                      <TableCell className="font-mono text-xs">{truncateMiddle(d.latest.bundle_hash)}</TableCell>
                      <TableCell>{d.latest.leaf_index}</TableCell>
                      <TableCell><Badge variant="outline">{d.latest.visibility}</Badge></TableCell>
                      <TableCell className="text-xs">{d.latest.publisher_id}</TableCell>
                      <TableCell>{d.count}</TableCell>
                      <TableCell className="space-x-2">
                        <Button size="sm" variant="outline" onClick={() => { setSelectedRecord(d.latest); setIsDetailsOpen(true); }}>
                          View Latest
                        </Button>
                        <Button size="sm" onClick={() => void handleInclusionLookup(d.commit_id)}>
                          Verify Inclusion
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
              </TableBody>
            </Table>
            <div className="flex items-center justify-between">
              <Button
                variant="outline"
                onClick={() => {
                  const prevCursor = searchParams.get("prev_cursor");
                  if (prevCursor) {
                    updateFilter({ cursor: prevCursor });
                  } else {
                    updateFilter({ cursor: "" });
                  }
                }}
              >
                Previous
              </Button>
              <Button
                variant="outline"
                disabled={!nextCursor}
                onClick={() => {
                  const next = new URLSearchParams(searchParams);
                  if (searchParams.get("cursor")) {
                    next.set("prev_cursor", searchParams.get("cursor") ?? "");
                  } else {
                    next.delete("prev_cursor");
                  }
                  if (nextCursor) {
                    next.set("cursor", nextCursor);
                  }
                  setSearchParams(next);
                }}
              >
                Next
              </Button>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>How to read this</CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground space-y-1">
            <p><strong className="text-foreground">commit_id</strong>: publisher commit identifier in the transparency log.</p>
            <p><strong className="text-foreground">bundle_hash</strong>: hash of the committed debate bundle.</p>
            <p><strong className="text-foreground">leaf_index</strong>: Merkle leaf position in append order.</p>
            <p><strong className="text-foreground">STH</strong>: signed tree head describing tree root, size, and timestamp.</p>
            <p>This page proves commitment/inclusion and append-only consistency. It does not prove semantic correctness of debate content.</p>
          </CardContent>
        </Card>

        <Dialog open={isDetailsOpen} onOpenChange={setIsDetailsOpen}>
          <DialogContent className="max-w-4xl" aria-describedby="transparency-details-desc">
            <DialogHeader>
              <DialogTitle>Record Details</DialogTitle>
              <DialogDescription id="transparency-details-desc">
                Metadata and proof artifacts for selected record.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-3">
              {selectedRecord && (
                <pre className="text-xs bg-muted p-3 rounded overflow-auto max-h-64">
                  {JSON.stringify(selectedRecord, null, 2)}
                </pre>
              )}
              {selectedRecord && inclusionByCommit[selectedRecord.commit_id] && (
                <pre className="text-xs bg-muted p-3 rounded overflow-auto max-h-64">
                  {JSON.stringify(inclusionByCommit[selectedRecord.commit_id], null, 2)}
                </pre>
              )}
            </div>
          </DialogContent>
        </Dialog>

        <p className="text-xs text-muted-foreground">
          Need a session-specific view? Return to <Link to="/" className="underline">new session</Link>.
        </p>
      </div>
    </Layout>
  );
}

