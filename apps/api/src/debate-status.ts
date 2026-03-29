type DebateRunState = "idle" | "running" | "completed" | "failed";
type DebateStageState = "pending" | "running" | "completed" | "failed";

export type DebateStageId =
  | "debate_generate"
  | "bundle_assemble"
  | "ledger_submit"
  | "persist_session";

export interface DebateStageStatus {
  id: DebateStageId;
  label: string;
  state: DebateStageState;
  started_at: string | null;
  completed_at: string | null;
  duration_ms: number | null;
  error_message: string | null;
}

export interface DebateRunStatusSnapshot {
  session_id: string;
  request_id: string;
  state: DebateRunState;
  started_at: string;
  updated_at: string;
  completed_at: string | null;
  total_duration_ms: number | null;
  error_message: string | null;
  stages: DebateStageStatus[];
}

function nowIso(): string {
  return new Date().toISOString();
}

function stageLabel(id: DebateStageId): string {
  switch (id) {
    case "debate_generate":
      return "Generate debate positions and synthesis";
    case "bundle_assemble":
      return "Assemble response bundle";
    case "ledger_submit":
      return "Submit commitment to ledger";
    case "persist_session":
      return "Persist session artifacts";
    default:
      return id;
  }
}

const STAGE_ORDER: DebateStageId[] = [
  "debate_generate",
  "bundle_assemble",
  "ledger_submit",
  "persist_session"
];

function createDefaultStages(): DebateStageStatus[] {
  return STAGE_ORDER.map((id) => ({
    id,
    label: stageLabel(id),
    state: "pending",
    started_at: null,
    completed_at: null,
    duration_ms: null,
    error_message: null
  }));
}

const MAX_TRACKED_SESSIONS = 500;
const SESSION_TTL_MS = 2 * 60 * 60 * 1000;

type StoredStatus = DebateRunStatusSnapshot & {
  _last_touch_ms: number;
};

const runStatusBySession = new Map<string, StoredStatus>();

function cloneSnapshot(status: StoredStatus): DebateRunStatusSnapshot {
  return {
    session_id: status.session_id,
    request_id: status.request_id,
    state: status.state,
    started_at: status.started_at,
    updated_at: status.updated_at,
    completed_at: status.completed_at,
    total_duration_ms: status.total_duration_ms,
    error_message: status.error_message,
    stages: status.stages.map((s) => ({ ...s }))
  };
}

function touch(status: StoredStatus): void {
  status.updated_at = nowIso();
  status._last_touch_ms = Date.now();
}

function computeStageDurationMs(stage: DebateStageStatus): number | null {
  if (!stage.started_at || !stage.completed_at) return null;
  const start = Date.parse(stage.started_at);
  const end = Date.parse(stage.completed_at);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
  return Math.max(0, end - start);
}

function getStageMutable(status: StoredStatus, id: DebateStageId): DebateStageStatus {
  const stage = status.stages.find((s) => s.id === id);
  if (stage) return stage;
  const created: DebateStageStatus = {
    id,
    label: stageLabel(id),
    state: "pending",
    started_at: null,
    completed_at: null,
    duration_ms: null,
    error_message: null
  };
  status.stages.push(created);
  return created;
}

function pruneOldEntries(): void {
  const now = Date.now();
  for (const [sessionId, status] of runStatusBySession.entries()) {
    if (now - status._last_touch_ms > SESSION_TTL_MS) {
      runStatusBySession.delete(sessionId);
    }
  }
  if (runStatusBySession.size <= MAX_TRACKED_SESSIONS) {
    return;
  }
  const sortedByTouch = [...runStatusBySession.entries()].sort(
    (a, b) => a[1]._last_touch_ms - b[1]._last_touch_ms
  );
  const toDelete = runStatusBySession.size - MAX_TRACKED_SESSIONS;
  for (let i = 0; i < toDelete; i++) {
    const key = sortedByTouch[i]?.[0];
    if (!key) break;
    runStatusBySession.delete(key);
  }
}

export function startDebateRunStatus(sessionId: string, requestId: string): DebateRunStatusSnapshot {
  pruneOldEntries();
  const startedAt = nowIso();
  const status: StoredStatus = {
    session_id: sessionId,
    request_id: requestId,
    state: "running",
    started_at: startedAt,
    updated_at: startedAt,
    completed_at: null,
    total_duration_ms: null,
    error_message: null,
    stages: createDefaultStages(),
    _last_touch_ms: Date.now()
  };
  runStatusBySession.set(sessionId, status);
  return cloneSnapshot(status);
}

export function markDebateStageStart(sessionId: string, stageId: DebateStageId): void {
  const status = runStatusBySession.get(sessionId);
  if (!status || status.state !== "running") return;
  const stage = getStageMutable(status, stageId);
  if (!stage.started_at) {
    stage.started_at = nowIso();
  }
  stage.state = "running";
  stage.error_message = null;
  touch(status);
}

export function markDebateStageEnd(sessionId: string, stageId: DebateStageId): void {
  const status = runStatusBySession.get(sessionId);
  if (!status) return;
  const stage = getStageMutable(status, stageId);
  if (!stage.started_at) {
    stage.started_at = nowIso();
  }
  stage.completed_at = nowIso();
  stage.state = "completed";
  stage.error_message = null;
  stage.duration_ms = computeStageDurationMs(stage);
  touch(status);
}

export function markDebateStageError(sessionId: string, stageId: DebateStageId, message: string): void {
  const status = runStatusBySession.get(sessionId);
  if (!status) return;
  const stage = getStageMutable(status, stageId);
  if (!stage.started_at) {
    stage.started_at = nowIso();
  }
  stage.completed_at = nowIso();
  stage.state = "failed";
  stage.error_message = message;
  stage.duration_ms = computeStageDurationMs(stage);
  touch(status);
}

export function markDebateRunCompleted(sessionId: string): void {
  const status = runStatusBySession.get(sessionId);
  if (!status) return;
  status.state = "completed";
  status.error_message = null;
  status.completed_at = nowIso();
  const startMs = Date.parse(status.started_at);
  const endMs = Date.parse(status.completed_at);
  status.total_duration_ms =
    Number.isFinite(startMs) && Number.isFinite(endMs) ? Math.max(0, endMs - startMs) : null;
  touch(status);
}

export function markDebateRunFailed(sessionId: string, message: string): void {
  const status = runStatusBySession.get(sessionId);
  if (!status) return;
  status.state = "failed";
  status.error_message = message;
  status.completed_at = nowIso();
  const startMs = Date.parse(status.started_at);
  const endMs = Date.parse(status.completed_at);
  status.total_duration_ms =
    Number.isFinite(startMs) && Number.isFinite(endMs) ? Math.max(0, endMs - startMs) : null;
  touch(status);
}

export function getDebateRunStatus(sessionId: string): DebateRunStatusSnapshot | null {
  const status = runStatusBySession.get(sessionId);
  if (!status) return null;
  return cloneSnapshot(status);
}

export function createIdleDebateRunStatus(sessionId: string): {
  session_id: string;
  state: DebateRunState;
  request_id: null;
  started_at: null;
  updated_at: null;
  completed_at: null;
  total_duration_ms: null;
  error_message: null;
  stages: DebateStageStatus[];
} {
  return {
    session_id: sessionId,
    state: "idle",
    request_id: null,
    started_at: null,
    updated_at: null,
    completed_at: null,
    total_duration_ms: null,
    error_message: null,
    stages: createDefaultStages()
  };
}

