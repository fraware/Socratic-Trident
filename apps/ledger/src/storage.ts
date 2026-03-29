/**
 * File-backed storage for the transparency log.
 * Stores commitment records in an append-only JSONL file.
 */

import { readFileSync, existsSync, mkdirSync } from "node:fs";
import { appendFile } from "node:fs/promises";
import { join, dirname } from "node:path";
import type { CommitmentRecord } from "@trident/verifier";

export interface LogEntry {
  commit_id: string;
  commitment_record: CommitmentRecord;
}

export interface IndexedCommitmentRecord {
  commitment_record: CommitmentRecord;
  leaf_index: number;
}

export interface RecordsListParams {
  cursor?: string;
  limit: number;
  from?: string;
  to?: string;
  commit_id?: string;
  bundle_hash?: string;
  visibility?: string;
  publisher_id?: string;
  debate_id?: string;
}

export interface RecordsListResult {
  items: IndexedCommitmentRecord[];
  next_cursor: string | null;
  has_more: boolean;
}

export interface GroupedRecordItem {
  debate_id: string;
  commit_id: string;
  latest_submitted_at: string;
  latest_leaf_index: number;
  latest_bundle_hash: string;
  count: number;
}

export interface AnomalySummary {
  duplicate_commit_ids: Array<{ commit_id: string; bundle_hashes: string[] }>;
  suspicious_spikes: Array<{ hour: string; count: number }>;
  inactivity_gaps: Array<{ from: string; to: string; gap_hours: number }>;
  orphaned_patterns: Array<{ leaf_index: number; reason: string }>;
}

/**
 * Storage manager for the append-only log.
 */
export class LogStorage {
  private readonly logPath: string;
  private readonly records: CommitmentRecord[];
  private readonly commitIdToIndex: Map<string, number>;
  private readonly bundleHashToIndexes: Map<string, number[]>;

  constructor(logPath: string) {
    this.logPath = logPath;
    this.ensureLogDirectory();
    this.records = this.loadRecords();
    this.commitIdToIndex = new Map();
    this.bundleHashToIndexes = new Map();
    this.rebuildIndexes();
  }

  private ensureLogDirectory(): void {
    const dir = dirname(this.logPath);
    if (!existsSync(dir)) {
      mkdirSync(dir, { recursive: true });
    }
  }

  /**
   * Append a commitment record to the log.
   */
  async append(commitmentRecord: CommitmentRecord): Promise<number> {
    const entry: LogEntry = {
      commit_id: commitmentRecord.commit_id,
      commitment_record: commitmentRecord
    };
    const line = JSON.stringify(entry) + "\n";
    await appendFile(this.logPath, line, "utf8");
    this.records.push(commitmentRecord);
    const idx = this.records.length - 1;
    this.commitIdToIndex.set(commitmentRecord.commit_id, idx);
    const byHash = this.bundleHashToIndexes.get(commitmentRecord.bundle_hash) ?? [];
    byHash.push(idx);
    this.bundleHashToIndexes.set(commitmentRecord.bundle_hash, byHash);
    return idx;
  }

  /**
   * Read all commitment records from the log.
   */
  private loadRecords(): CommitmentRecord[] {
    if (!existsSync(this.logPath)) {
      return [];
    }

    const content = readFileSync(this.logPath, "utf8");
    const lines = content.trim().split("\n").filter((line) => line.length > 0);

    return lines.map((line) => {
      const entry: LogEntry = JSON.parse(line);
      return entry.commitment_record;
    });
  }

  readAll(): CommitmentRecord[] {
    return [...this.records];
  }

  readAllWithIndex(): IndexedCommitmentRecord[] {
    return this.records.map((commitment_record, leaf_index) => ({
      commitment_record,
      leaf_index,
    }));
  }

  /**
   * Get a commitment record by commit_id.
   */
  getByCommitId(commitId: string): CommitmentRecord | null {
    return this.records.find((r) => r.commit_id === commitId) || null;
  }

  getByCommitIdWithIndex(commitId: string): IndexedCommitmentRecord | null {
    const idx = this.commitIdToIndex.get(commitId);
    if (idx === undefined) {
      return null;
    }
    const record = this.records[idx];
    if (!record) {
      return null;
    }
    return { commitment_record: record, leaf_index: idx };
  }

  getByBundleHash(bundleHash: string): IndexedCommitmentRecord[] {
    const indexes = this.bundleHashToIndexes.get(bundleHash) ?? [];
    return indexes
      .map((leaf_index) => {
        const commitment_record = this.records[leaf_index];
        return commitment_record ? { commitment_record, leaf_index } : null;
      })
      .filter((item): item is IndexedCommitmentRecord => item !== null);
  }

  listRecords(params: RecordsListParams): RecordsListResult {
    const fromTime = params.from ? Date.parse(params.from) : undefined;
    const toTime = params.to ? Date.parse(params.to) : undefined;
    const startOffset = decodeCursor(params.cursor);

    const filtered = this.readAllWithIndex()
      .filter((item) => {
        if (params.commit_id && item.commitment_record.commit_id !== params.commit_id) {
          return false;
        }
        if (params.bundle_hash && item.commitment_record.bundle_hash !== params.bundle_hash) {
          return false;
        }
        if (params.visibility && item.commitment_record.visibility !== params.visibility) {
          return false;
        }
        if (params.publisher_id && item.commitment_record.publisher.publisher_id !== params.publisher_id) {
          return false;
        }
        if (params.debate_id && item.commitment_record.debate_id !== params.debate_id) {
          return false;
        }
        const submittedAt = Date.parse(item.commitment_record.submitted_at);
        if (fromTime !== undefined && submittedAt < fromTime) {
          return false;
        }
        if (toTime !== undefined && submittedAt > toTime) {
          return false;
        }
        return true;
      })
      .sort((a, b) => b.leaf_index - a.leaf_index);

    const items = filtered.slice(startOffset, startOffset + params.limit);
    const has_more = startOffset + params.limit < filtered.length;
    const next_cursor = has_more ? encodeCursor(startOffset + params.limit) : null;

    return {
      items,
      next_cursor,
      has_more,
    };
  }

  listGroupedRecords(params: RecordsListParams): GroupedRecordItem[] {
    const query: RecordsListParams = { limit: Number.MAX_SAFE_INTEGER };
    if (params.from) query.from = params.from;
    if (params.to) query.to = params.to;
    if (params.commit_id) query.commit_id = params.commit_id;
    if (params.bundle_hash) query.bundle_hash = params.bundle_hash;
    if (params.visibility) query.visibility = params.visibility;
    if (params.publisher_id) query.publisher_id = params.publisher_id;
    if (params.debate_id) query.debate_id = params.debate_id;
    const filtered = this.listRecords(query).items;
    const byDebate = new Map<string, GroupedRecordItem>();
    for (const item of filtered) {
      const debateId = item.commitment_record.debate_id || item.commitment_record.commit_id;
      const existing = byDebate.get(debateId);
      if (!existing) {
        byDebate.set(debateId, {
          debate_id: debateId,
          commit_id: item.commitment_record.commit_id,
          latest_submitted_at: item.commitment_record.submitted_at,
          latest_leaf_index: item.leaf_index,
          latest_bundle_hash: item.commitment_record.bundle_hash,
          count: 1,
        });
        continue;
      }
      existing.count += 1;
      if (item.leaf_index > existing.latest_leaf_index) {
        existing.commit_id = item.commitment_record.commit_id;
        existing.latest_leaf_index = item.leaf_index;
        existing.latest_submitted_at = item.commitment_record.submitted_at;
        existing.latest_bundle_hash = item.commitment_record.bundle_hash;
      }
    }
    return [...byDebate.values()].sort((a, b) => b.latest_leaf_index - a.latest_leaf_index);
  }

  summarizeAnomalies(spikeThresholdPerHour: number, maxGapHours: number): AnomalySummary {
    const all = this.readAllWithIndex();
    const commitToHashes = new Map<string, Set<string>>();
    const perHour = new Map<string, number>();
    const orphaned: Array<{ leaf_index: number; reason: string }> = [];

    for (const item of all) {
      const commitSet = commitToHashes.get(item.commitment_record.commit_id) ?? new Set<string>();
      commitSet.add(item.commitment_record.bundle_hash);
      commitToHashes.set(item.commitment_record.commit_id, commitSet);

      const hour = item.commitment_record.submitted_at.slice(0, 13);
      perHour.set(hour, (perHour.get(hour) ?? 0) + 1);

      if (!item.commitment_record.bundle_hash.startsWith("sha256:")) {
        orphaned.push({ leaf_index: item.leaf_index, reason: "bundle_hash_not_sha256_prefixed" });
      }
      if (!["public_full", "public_metadata", "private"].includes(item.commitment_record.visibility)) {
        orphaned.push({ leaf_index: item.leaf_index, reason: `unexpected_visibility:${item.commitment_record.visibility}` });
      }
    }

    const duplicate_commit_ids = [...commitToHashes.entries()]
      .filter(([, hashes]) => hashes.size > 1)
      .map(([commit_id, hashes]) => ({ commit_id, bundle_hashes: [...hashes] }));

    const suspicious_spikes = [...perHour.entries()]
      .filter(([, count]) => count >= spikeThresholdPerHour)
      .map(([hour, count]) => ({ hour, count }));

    const sortedByTime = [...all].sort(
      (a, b) => Date.parse(a.commitment_record.submitted_at) - Date.parse(b.commitment_record.submitted_at)
    );
    const inactivity_gaps: Array<{ from: string; to: string; gap_hours: number }> = [];
    for (let i = 1; i < sortedByTime.length; i++) {
      const prev = sortedByTime[i - 1];
      const curr = sortedByTime[i];
      if (!prev || !curr) {
        continue;
      }
      const gap = (Date.parse(curr.commitment_record.submitted_at) - Date.parse(prev.commitment_record.submitted_at)) / 3_600_000;
      if (gap > maxGapHours) {
        inactivity_gaps.push({
          from: prev.commitment_record.submitted_at,
          to: curr.commitment_record.submitted_at,
          gap_hours: Number(gap.toFixed(2)),
        });
      }
    }

    return {
      duplicate_commit_ids,
      suspicious_spikes,
      inactivity_gaps,
      orphaned_patterns: orphaned,
    };
  }

  /**
   * Get the current tree size (number of records).
   */
  getTreeSize(): number {
    return this.records.length;
  }

  private rebuildIndexes(): void {
    this.commitIdToIndex.clear();
    this.bundleHashToIndexes.clear();

    for (let i = 0; i < this.records.length; i++) {
      const record = this.records[i];
      if (!record) {
        continue;
      }
      this.commitIdToIndex.set(record.commit_id, i);
      const byHash = this.bundleHashToIndexes.get(record.bundle_hash) ?? [];
      byHash.push(i);
      this.bundleHashToIndexes.set(record.bundle_hash, byHash);
    }
  }
}

export function encodeCursor(offset: number): string {
  return Buffer.from(JSON.stringify({ offset }), "utf8").toString("base64url");
}

export function decodeCursor(cursor: string | undefined): number {
  if (!cursor) {
    return 0;
  }
  try {
    const parsed = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")) as {
      offset?: unknown;
    };
    if (typeof parsed.offset !== "number" || !Number.isInteger(parsed.offset) || parsed.offset < 0) {
      return 0;
    }
    return parsed.offset;
  } catch {
    return 0;
  }
}

/**
 * Create a storage instance with the default log path.
 */
export function createStorage(logPath?: string): LogStorage {
  const defaultPath = logPath || join(process.cwd(), "data", "log.jsonl");
  return new LogStorage(defaultPath);
}
