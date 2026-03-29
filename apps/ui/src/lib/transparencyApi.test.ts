import { afterEach, describe, expect, it, vi } from "vitest";
import {
  getConsistencyProof,
  getInclusionProof,
  getRecordByBundleHash,
  getSthHistory,
  getTransparencyAnomalies,
  listGroupedTransparencyRecords,
  listTransparencyRecords,
} from "./api";

describe("transparency API client", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("lists records from ledger endpoint", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          items: [],
          page: { next_cursor: null, has_more: false, limit: 25 },
          latest_sth: null,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    const res = await listTransparencyRecords({ limit: 25 });
    expect(res.items).toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const url = String(fetchMock.mock.calls[0]?.[0]);
    expect(url).toContain("/v1/records");
  });

  it("fetches record by bundle hash", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ items: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    );

    const res = await getRecordByBundleHash("sha256:test");
    expect(Array.isArray(res.items)).toBe(true);
    const url = String(fetchMock.mock.calls[0]?.[0]);
    expect(url).toContain("/v1/record/by-bundle-hash/");
  });

  it("fetches inclusion and consistency proofs", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch");
    fetchMock
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            commitment_record: {
              bundle_hash: "sha256:a",
              commit_id: "cmt_1",
              commit_version: "log.v1",
              merkle_root: "sha256:b",
              publisher: { pubkey_ed25519: "p", publisher_id: "id", sig_ed25519: "s" },
              submitted_at: new Date().toISOString(),
              visibility: "public_full",
              dataset_tag: null,
              prev_bundle_hash: null,
            },
            inclusion_proof: {
              proof_version: "proof.v1",
              leaf_hash: "sha256:h",
              leaf_index: 0,
              tree_size: 1,
              audit_path: [],
            },
            sth: {
              pubkey_ed25519: "p",
              root_hash: "sha256:r",
              signature: "s",
              sth_version: "sth.v1",
              timestamp: new Date().toISOString(),
              tree_size: 1,
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            proof_version: "consistency.v1",
            from_tree_size: 1,
            to_tree_size: 2,
            path: [],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      );

    const inclusion = await getInclusionProof("cmt_1");
    const consistency = await getConsistencyProof(1, 2);
    expect(inclusion.inclusion_proof.proof_version).toBe("proof.v1");
    expect(consistency.proof_version).toBe("consistency.v1");
  });

  it("fetches grouped records, anomalies, and sth history", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch");
    fetchMock
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ items: [{ debate_id: "d1", commit_id: "c1", latest_submitted_at: new Date().toISOString(), latest_leaf_index: 1, latest_bundle_hash: "sha256:x", count: 2 }] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ policy: { max_sth_age_minutes: 30, max_gap_hours: 24, spike_threshold_per_hour: 8 }, duplicate_commit_ids: [], suspicious_spikes: [], inactivity_gaps: [], orphaned_patterns: [] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ items: [{ tree_size: 1, sth: { pubkey_ed25519: "p", root_hash: "sha256:r", signature: "s", sth_version: "sth.v1", timestamp: new Date().toISOString(), tree_size: 1 } }] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })
      );

    const grouped = await listGroupedTransparencyRecords({});
    const anomalies = await getTransparencyAnomalies();
    const history = await getSthHistory(10);
    expect(grouped.items[0]?.debate_id).toBe("d1");
    expect(anomalies.policy.spike_threshold_per_hour).toBe(8);
    expect(history.items[0]?.tree_size).toBe(1);
  });
});

