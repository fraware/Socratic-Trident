/**
 * Socratic Trident API Client
 * Centralized, typed API client with robust error handling
 */

import type {
  CreateSessionResponse,
  SessionResponse,
  InquiryQuestionsResponse,
  InquiryAnswer,
  DebateRunResponse,
  DebateRunStatusResponse,
  ApiError,
  EvidenceStrictFailResponse,
  InsufficientPositionsResponse,
  InsufficientPositionsTraceSummaryRow,
  SessionBundleByHashResponse,
  TransparencyRecordsResponse,
  RecordByBundleHashResponse,
  InclusionProofResponse,
  ConsistencyProofResponse,
  GroupedTransparencyRecordsResponse,
  TransparencyAnomaliesResponse,
  SthHistoryResponse,
} from "./types";
import { isApiError } from "./types";
import {
  TRIDENT_API_BASE_URL,
  TRIDENT_LEDGER_BASE_URL,
  REQUEST_TIMEOUT_MS,
  INQUIRY_TIMEOUT_MS,
  DEBATE_RUN_TIMEOUT_MS,
  TRIDENT_AUTH_TOKEN,
} from "./config";
import type { VersionHeaders } from "@/hooks/useDebugInfo";

// ============================================
// Configuration (from config.ts)
// ============================================

export function getApiBase(): string {
  return TRIDENT_API_BASE_URL;
}

export function getLedgerBase(): string {
  return TRIDENT_LEDGER_BASE_URL;
}

// ============================================
// Version Header Extraction
// ============================================

export function extractVersionHeaders(response: Response): VersionHeaders {
  return {
    apiVersion: response.headers.get("X-API-Version"),
    schemasVersion: response.headers.get("X-Schemas-Version"),
    requestId: response.headers.get("X-Request-ID"),
  };
}

// Store the last response headers for debugging
let lastVersionHeaders: VersionHeaders | null = null;
let lastRequestId: string | null = null;

export function getLastVersionHeaders(): VersionHeaders | null {
  return lastVersionHeaders;
}

export function getLastRequestId(): string | null {
  return lastRequestId;
}

// ============================================
// Error Handling
// ============================================

/** Exported for tests and advanced callers (e.g. custom fetch wrappers). */
export async function parseErrorResponse(response: Response): Promise<ApiError> {
  const defaultMessage = `Request failed with status ${response.status}`;
  let details: unknown;
  let message = defaultMessage;

  const requestIdHeader = response.headers.get("X-Request-ID");
  if (requestIdHeader) {
    lastRequestId = requestIdHeader;
  }

  const rawText = await response.text();
  let body: Record<string, unknown> | undefined;
  try {
    if (rawText) {
      body = JSON.parse(rawText) as Record<string, unknown>;
    }
  } catch {
    body = undefined;
  }

  function pickMessageFromJson(b: Record<string, unknown>): string | undefined {
    const m = b.message;
    if (typeof m === "string" && m.trim()) return m.trim();
    const e = b.error;
    if (typeof e === "string" && e.trim()) return e.trim();
    if (e && typeof e === "object" && "message" in e) {
      const em = (e as { message: unknown }).message;
      if (typeof em === "string" && em.trim()) return em.trim();
    }
    const d = b.details;
    if (typeof d === "string" && d.trim()) return d.trim();
    return undefined;
  }

  if (body) {
    if (body.code === "EVIDENCE_STRICT_FAIL") {
      const rid =
        requestIdHeader ||
        (typeof body.request_id === "string" ? body.request_id : null);
      let evRid = rid;
      if (!evRid && typeof crypto !== "undefined" && crypto.randomUUID) {
        evRid = `client-${crypto.randomUUID()}`;
        lastRequestId = evRid;
      }
      return {
        message: "Evidence validation failed",
        status: response.status,
        code: body.code,
        details: body.violations,
        requestId: evRid,
      };
    }
    if (body.code === "INSUFFICIENT_POSITIONS") {
      const rid =
        requestIdHeader ||
        (typeof body.request_id === "string" ? body.request_id : null);
      let insRid = rid;
      if (!insRid && typeof crypto !== "undefined" && crypto.randomUUID) {
        insRid = `client-${crypto.randomUUID()}`;
        lastRequestId = insRid;
      }
      const detailsArr = Array.isArray(body.details)
        ? body.details.filter((x): x is string => typeof x === "string")
        : [];
      const failed = Array.isArray(body.failed_positions)
        ? body.failed_positions.filter((x): x is string => typeof x === "string")
        : [];
      const traceSummary: InsufficientPositionsTraceSummaryRow[] = Array.isArray(body.trace_summary)
        ? body.trace_summary.map((row: Record<string, unknown>) => {
            const base: InsufficientPositionsTraceSummaryRow = {
              class: typeof row.class === "string" ? row.class : "UNKNOWN",
              stage: typeof row.stage === "string" ? row.stage : "",
              message_key: typeof row.message_key === "string" ? row.message_key : ""
            };
            if (typeof row.stance === "string") {
              base.stance = row.stance;
            }
            return base;
          })
        : [];
      return {
        message:
          (typeof body.message === "string" && body.message.trim() && body.message) ||
          (typeof body.error === "string" && body.error.trim() && body.error) ||
          "Insufficient valid positions. Retry the debate run or adjust time budget / provider settings.",
        status: response.status,
        code: "INSUFFICIENT_POSITIONS",
        details: {
          details: detailsArr,
          failed_positions: failed,
          trace_summary: traceSummary
        },
        requestId: insRid
      };
    }
    const picked = pickMessageFromJson(body);
    if (picked) message = picked;
    details = body;
  } else if (rawText) {
    const trimmed = rawText.trim();
    message = trimmed.length > 2000 ? `${trimmed.slice(0, 2000)}…` : trimmed;
  }

  if (message === defaultMessage) {
    const st = response.statusText?.trim();
    if (st) {
      message = `HTTP ${response.status}: ${st}`;
    }
  }

  // Empty/minimal proxy responses (e.g. API down while Vite proxies /v1) often have no JSON body.
  if (
    (!rawText || !rawText.trim()) &&
    response.status >= 500 &&
    (message === defaultMessage || message.startsWith("HTTP ") )
  ) {
    message = `${message} — empty response body. If you use the Vite dev server, ensure the API is running (e.g. http://localhost:4000) and DATABASE_URL matches your Postgres.`;
  }

  const requestIdFromBody =
    body && typeof body.request_id === "string" ? body.request_id : null;

  let requestId = requestIdHeader || requestIdFromBody || null;
  if (!requestId && typeof crypto !== "undefined" && crypto.randomUUID) {
    requestId = `client-${crypto.randomUUID()}`;
    lastRequestId = requestId;
  }

  return {
    message,
    status: response.status,
    details,
    requestId,
  };
}

function createNetworkError(error: unknown, timeoutMs: number): ApiError {
  if (error instanceof Error) {
    if (error.name === "AbortError") {
      return {
        message: `Request timed out (client budget ${timeoutMs}ms). Please retry or reduce request complexity.`,
        status: 0,
        code: "TIMEOUT",
      };
    }
    return {
      message: error.message || "Network error occurred",
      status: 0,
      code: "NETWORK_ERROR",
    };
  }
  return {
    message: "An unexpected error occurred",
    status: 0,
    code: "UNKNOWN_ERROR",
  };
}

// ============================================
// Fetch Wrapper
// ============================================

async function apiFetch<T>(
  endpoint: string,
  options: RequestInit = {},
  timeoutMs: number = REQUEST_TIMEOUT_MS
): Promise<T> {
  const controller = new AbortController();
  const effectiveTimeout = timeoutMs > 0 ? timeoutMs : REQUEST_TIMEOUT_MS;
  const timeoutId = setTimeout(() => controller.abort(), effectiveTimeout);

  // Build headers with optional auth token
  const headers: HeadersInit = {
    "Content-Type": "application/json",
    ...options.headers,
  };

  if (TRIDENT_AUTH_TOKEN) {
    (headers as Record<string, string>)["Authorization"] = `Bearer ${TRIDENT_AUTH_TOKEN}`;
  }

  try {
    const response = await fetch(`${TRIDENT_API_BASE_URL}${endpoint}`, {
      ...options,
      signal: controller.signal,
      headers,
    });

    clearTimeout(timeoutId);

    // Extract and store version headers for debugging
    lastVersionHeaders = extractVersionHeaders(response);
    lastRequestId = response.headers.get("X-Request-ID");
    
    // Store request ID even on error responses for debugging
    // This ensures request IDs are available in error handlers

    if (!response.ok) {
      throw await parseErrorResponse(response);
    }

    // Handle 204 No Content
    if (response.status === 204) {
      return undefined as T;
    }

    return await response.json();
  } catch (error) {
    clearTimeout(timeoutId);

    // If it's already an ApiError, rethrow
    if (
      typeof error === "object" &&
      error !== null &&
      "message" in error &&
      "status" in error
    ) {
      throw error;
    }

    throw createNetworkError(error, effectiveTimeout);
  }
}

async function ledgerFetch<T>(
  endpoint: string,
  options: RequestInit = {},
  timeoutMs: number = REQUEST_TIMEOUT_MS
): Promise<T> {
  const controller = new AbortController();
  const effectiveTimeout = timeoutMs > 0 ? timeoutMs : REQUEST_TIMEOUT_MS;
  const timeoutId = setTimeout(() => controller.abort(), effectiveTimeout);

  const headers: HeadersInit = {
    "Content-Type": "application/json",
    ...options.headers,
  };
  if (TRIDENT_AUTH_TOKEN) {
    (headers as Record<string, string>)["Authorization"] = `Bearer ${TRIDENT_AUTH_TOKEN}`;
  }

  try {
    const response = await fetch(`${TRIDENT_LEDGER_BASE_URL}${endpoint}`, {
      ...options,
      signal: controller.signal,
      headers,
    });
    clearTimeout(timeoutId);
    lastRequestId = response.headers.get("X-Request-ID");
    if (!response.ok) {
      throw await parseErrorResponse(response);
    }
    if (response.status === 204) {
      return undefined as T;
    }
    return await response.json();
  } catch (error) {
    clearTimeout(timeoutId);
    if (
      typeof error === "object" &&
      error !== null &&
      "message" in error &&
      "status" in error
    ) {
      throw error;
    }
    throw createNetworkError(error, effectiveTimeout);
  }
}

// ============================================
// API Methods
// ============================================

/**
 * Create a new session with the given query
 */
export async function createSession(
  query: string
): Promise<CreateSessionResponse> {
  // Ensure query is not empty
  const trimmedQuery = query.trim();
  if (!trimmedQuery) {
    throw new Error("Query cannot be empty");
  }
  
  return apiFetch<CreateSessionResponse>("/v1/sessions", {
    method: "POST",
    body: JSON.stringify({ query: trimmedQuery }),
  });
}

/**
 * Load session (query, inquiry state) for UI.
 */
export async function getSession(sessionId: string): Promise<SessionResponse> {
  return apiFetch<SessionResponse>(`/v1/sessions/${sessionId}`, {
    method: "GET",
  });
}

/**
 * Load a bundle snapshot by commitment bundle_hash (current artifact or archived parent).
 */
export async function getSessionBundleByHash(
  sessionId: string,
  bundleHash: string
): Promise<SessionBundleByHashResponse> {
  const q = encodeURIComponent(bundleHash);
  return apiFetch<SessionBundleByHashResponse>(
    `/v1/sessions/${sessionId}/bundle/by-hash?hash=${q}`,
    { method: "GET" }
  );
}

/**
 * Update session query and reset inquiry (user edited topic on inquiry step).
 */
export async function patchSessionQuery(
  sessionId: string,
  query: string
): Promise<SessionResponse> {
  const trimmed = query.trim();
  if (!trimmed) {
    throw new Error("Query cannot be empty");
  }
  return apiFetch<SessionResponse>(`/v1/sessions/${sessionId}`, {
    method: "PATCH",
    body: JSON.stringify({ query: trimmed }),
  });
}

/**
 * Get inquiry questions for a session
 */
export async function getInquiryQuestions(
  sessionId: string
): Promise<InquiryQuestionsResponse> {
  return apiFetch<InquiryQuestionsResponse>(
    `/v1/sessions/${sessionId}/inquiry/questions`,
    {
      method: "POST",
    },
    INQUIRY_TIMEOUT_MS
  );
}

/**
 * Submit inquiry answers for a session
 */
export async function submitInquiryAnswers(
  sessionId: string,
  answers: InquiryAnswer[]
): Promise<void> {
  return apiFetch<void>(`/v1/sessions/${sessionId}/inquiry/answers`, {
    method: "POST",
    body: JSON.stringify({ answers }),
  });
}

/** Optional body for POST /v1/sessions/:id/debate/run (matches API contract). */
export type DebateRunRequestBody = {
  debate_config?: {
    evidence_strictness?: "log_only" | "warn" | "hard_fail";
    synthesis_style?: "minimal" | "detailed" | "crux_focused";
    min_positions?: number;
    target_positions?: number;
    fast_mode?: boolean;
    stance_provider_map?: Record<string, { provider: string; model: string }>;
  };
  retrieval_config?: {
    max_retrieved?: number;
    domain_allowlist?: string[];
    min_confidence?: number;
    recency_days?: number;
    max_evidence_items?: number;
    min_provider_diversity?: number;
  };
};

/**
 * Run the debate for a session
 * May return 422 with EVIDENCE_STRICT_FAIL or 424 with INSUFFICIENT_POSITIONS
 */
export async function runDebate(
  sessionId: string,
  body: DebateRunRequestBody = {}
): Promise<DebateRunResponse | EvidenceStrictFailResponse | InsufficientPositionsResponse> {
  try {
    return await apiFetch<DebateRunResponse>(
      `/v1/sessions/${sessionId}/debate/run`,
      {
        method: "POST",
        body: JSON.stringify(body)
      },
      DEBATE_RUN_TIMEOUT_MS
    );
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      (error as { code?: string }).code === "EVIDENCE_STRICT_FAIL"
    ) {
      const e = error as ApiError;
      const violations = Array.isArray(e.details)
        ? (e.details as EvidenceStrictFailResponse["violations"])
        : [];
      return {
        code: "EVIDENCE_STRICT_FAIL",
        violations,
      };
    }
    if (isApiError(error) && error.code === "INSUFFICIENT_POSITIONS") {
      const d = error.details as {
        details?: string[];
        failed_positions?: string[];
        trace_summary?: InsufficientPositionsResponse["trace_summary"];
      };
      return {
        code: "INSUFFICIENT_POSITIONS",
        message: error.message,
        details: d?.details ?? [],
        failed_positions: d?.failed_positions ?? [],
        trace_summary: d?.trace_summary ?? [],
        requestId: error.requestId
      };
    }
    throw error;
  }
}

export async function getDebateRunStatus(
  sessionId: string
): Promise<DebateRunStatusResponse> {
  return apiFetch<DebateRunStatusResponse>(
    `/v1/sessions/${sessionId}/debate/status`,
    { method: "GET" }
  );
}

export async function listTransparencyRecords(params: {
  cursor?: string;
  limit?: number;
  from?: string;
  to?: string;
  commit_id?: string;
  bundle_hash?: string;
  visibility?: string;
  publisher_id?: string;
  debate_id?: string;
}): Promise<TransparencyRecordsResponse> {
  const q = new URLSearchParams();
  if (params.cursor) q.set("cursor", params.cursor);
  if (params.limit !== undefined) q.set("limit", String(params.limit));
  if (params.from) q.set("from", params.from);
  if (params.to) q.set("to", params.to);
  if (params.commit_id) q.set("commit_id", params.commit_id);
  if (params.bundle_hash) q.set("bundle_hash", params.bundle_hash);
  if (params.visibility) q.set("visibility", params.visibility);
  if (params.publisher_id) q.set("publisher_id", params.publisher_id);
  if (params.debate_id) q.set("debate_id", params.debate_id);
  const suffix = q.toString() ? `?${q.toString()}` : "";
  return ledgerFetch<TransparencyRecordsResponse>(`/v1/records${suffix}`, { method: "GET" });
}

export async function listGroupedTransparencyRecords(params: {
  from?: string;
  to?: string;
  visibility?: string;
  publisher_id?: string;
  debate_id?: string;
}): Promise<GroupedTransparencyRecordsResponse> {
  const q = new URLSearchParams();
  if (params.from) q.set("from", params.from);
  if (params.to) q.set("to", params.to);
  if (params.visibility) q.set("visibility", params.visibility);
  if (params.publisher_id) q.set("publisher_id", params.publisher_id);
  if (params.debate_id) q.set("debate_id", params.debate_id);
  const suffix = q.toString() ? `?${q.toString()}` : "";
  return ledgerFetch<GroupedTransparencyRecordsResponse>(`/v1/records/grouped${suffix}`, { method: "GET" });
}

export async function getTransparencyAnomalies(): Promise<TransparencyAnomaliesResponse> {
  return ledgerFetch<TransparencyAnomaliesResponse>("/v1/anomalies", { method: "GET" });
}

export async function getSthHistory(limit = 30): Promise<SthHistoryResponse> {
  return ledgerFetch<SthHistoryResponse>(
    `/v1/sth/history?limit=${encodeURIComponent(String(limit))}`,
    { method: "GET" }
  );
}

export async function getRecordByBundleHash(
  bundleHash: string
): Promise<RecordByBundleHashResponse> {
  return ledgerFetch<RecordByBundleHashResponse>(
    `/v1/record/by-bundle-hash/${encodeURIComponent(bundleHash)}`,
    { method: "GET" }
  );
}

export async function getInclusionProof(commitId: string): Promise<InclusionProofResponse> {
  return ledgerFetch<InclusionProofResponse>(
    `/v1/proof/inclusion/${encodeURIComponent(commitId)}`,
    { method: "GET" }
  );
}

export async function getConsistencyProof(
  fromTreeSize: number,
  toTreeSize: number
): Promise<ConsistencyProofResponse> {
  return ledgerFetch<ConsistencyProofResponse>(
    `/v1/consistency?from=${encodeURIComponent(String(fromTreeSize))}&to=${encodeURIComponent(
      String(toTreeSize)
    )}`,
    { method: "GET" }
  );
}
