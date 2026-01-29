/**
 * Socratic Trident API Client
 * Centralized, typed API client with robust error handling
 */

import type {
  CreateSessionResponse,
  InquiryQuestionsResponse,
  InquiryAnswer,
  DebateRunResponse,
  ApiError,
  EvidenceStrictFailResponse,
} from "./types";
import { TRIDENT_API_BASE_URL, REQUEST_TIMEOUT_MS, DEBATE_RUN_TIMEOUT_MS, TRIDENT_AUTH_TOKEN } from "./config";
import type { VersionHeaders } from "@/hooks/useDebugInfo";

// ============================================
// Configuration (from config.ts)
// ============================================

export function getApiBase(): string {
  return TRIDENT_API_BASE_URL;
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

async function parseErrorResponse(response: Response): Promise<ApiError> {
  let details: unknown;
  let message = `Request failed with status ${response.status}`;
  
  // Extract request ID from response headers for error reporting
  const requestId = response.headers.get("X-Request-ID");
  if (requestId) {
    lastRequestId = requestId;
  }

  try {
    const body = await response.json();
    if (body.message) {
      message = body.message;
    }
    if (body.code === "EVIDENCE_STRICT_FAIL") {
      return {
        message: "Evidence validation failed",
        status: response.status,
        code: body.code,
        details: body.violations,
        requestId: requestId || null,
      };
    }
    details = body;
  } catch {
    // Response body wasn't JSON
    try {
      const text = await response.text();
      if (text) {
        message = text;
      }
    } catch {
      // Ignore
    }
  }

  return {
    message,
    status: response.status,
    details,
    requestId: requestId || null,
  };
}

function createNetworkError(error: unknown): ApiError {
  if (error instanceof Error) {
    if (error.name === "AbortError") {
      return {
        message: "Request timed out. Please try again.",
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

    throw createNetworkError(error);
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
 * Get inquiry questions for a session
 */
export async function getInquiryQuestions(
  sessionId: string
): Promise<InquiryQuestionsResponse> {
  return apiFetch<InquiryQuestionsResponse>(
    `/v1/sessions/${sessionId}/inquiry/questions`,
    {
      method: "POST",
    }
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

/**
 * Run the debate for a session
 * May return 422 with EVIDENCE_STRICT_FAIL
 */
export async function runDebate(
  sessionId: string
): Promise<DebateRunResponse | EvidenceStrictFailResponse> {
  try {
    return await apiFetch<DebateRunResponse>(
      `/v1/sessions/${sessionId}/debate/run`,
      { method: "POST" },
      DEBATE_RUN_TIMEOUT_MS
    );
  } catch (error) {
    // Check if it's an evidence strict fail
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      (error as { code?: string }).code === "EVIDENCE_STRICT_FAIL"
    ) {
      return error as EvidenceStrictFailResponse;
    }
    throw error;
  }
}
