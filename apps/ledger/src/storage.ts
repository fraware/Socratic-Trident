/**
 * File-backed storage for the transparency log.
 * Stores commitment records in an append-only JSONL file.
 */

import { readFileSync, appendFileSync, existsSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import type { CommitmentRecord } from "@trident/verifier/src/types.js";

export interface LogEntry {
  commit_id: string;
  commitment_record: CommitmentRecord;
}

/**
 * Storage manager for the append-only log.
 */
export class LogStorage {
  private readonly logPath: string;

  constructor(logPath: string) {
    this.logPath = logPath;
    this.ensureLogDirectory();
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
  append(commitmentRecord: CommitmentRecord): void {
    const entry: LogEntry = {
      commit_id: commitmentRecord.commit_id,
      commitment_record: commitmentRecord
    };
    const line = JSON.stringify(entry) + "\n";
    appendFileSync(this.logPath, line, "utf8");
  }

  /**
   * Read all commitment records from the log.
   */
  readAll(): CommitmentRecord[] {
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

  /**
   * Get a commitment record by commit_id.
   */
  getByCommitId(commitId: string): CommitmentRecord | null {
    const records = this.readAll();
    return records.find((r) => r.commit_id === commitId) || null;
  }

  /**
   * Get the current tree size (number of records).
   */
  getTreeSize(): number {
    return this.readAll().length;
  }
}

/**
 * Create a storage instance with the default log path.
 */
export function createStorage(logPath?: string): LogStorage {
  const defaultPath = logPath || join(process.cwd(), "data", "log.jsonl");
  return new LogStorage(defaultPath);
}
