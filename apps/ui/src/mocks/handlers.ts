/**
 * MSW Request Handlers for Socratic Trident Mock API
 * Intercepts API requests with deterministic, schema-valid responses
 */

import { http, HttpResponse, delay } from "msw";
import { TRIDENT_API_BASE_URL, TRIDENT_LEDGER_BASE_URL } from "@/lib/config";
import {
  createSessionResponse,
  mockInquiryQuestions,
  createDebateResponse,
  createDebateResponseWithRounds,
  createDebateResponseWithTournament,
} from "./data";
import type { DebateRunResponse, ResponseBundle } from "@/lib/types";

/** MSW match target: full URL or same-origin `/v1` when dev uses Vite proxy (empty API base). */
const apiV1 =
  TRIDENT_API_BASE_URL && TRIDENT_API_BASE_URL.trim() !== ""
    ? `${TRIDENT_API_BASE_URL.replace(/\/$/, "")}/v1`
    : "/v1";
const ledgerV1 = `${TRIDENT_LEDGER_BASE_URL.replace(/\/$/, "")}/v1`;

// Simulate realistic network latency (100-300ms)
const MOCK_DELAY_MS = 150;

/** sessionId -> user_query (for GET/PATCH session in mock mode) */
const mockSessionQueries = new Map<string, string>();

/** correlation id -> POST /v1/sessions attempt count (for 503-then-ok E2E) */
const sessionCreateAttempts = new Map<string, number>();

/** Last mock debate bundle per session (for synthetic re-run lineage + by-hash GET). */
const mockLastDebateBundleBySession = new Map<string, ResponseBundle>();
/** `${sessionId}:${bundle_hash}` -> archived parent snapshot */
const mockBundleArchiveByKey = new Map<string, ResponseBundle>();
/** sessionId -> lightweight debate run status for progress polling */
const mockDebateStatusBySession = new Map<
  string,
  {
    session_id: string;
    request_id: string | null;
    state: "idle" | "running" | "completed" | "failed";
    started_at: string | null;
    updated_at: string | null;
    completed_at: string | null;
    total_duration_ms: number | null;
    error_message: string | null;
    has_bundle: boolean;
    current_stage: {
      id: "debate_generate" | "bundle_assemble" | "ledger_submit" | "persist_session";
      label: string;
      state: "pending" | "running" | "completed" | "failed";
      started_at: string | null;
      completed_at: string | null;
      duration_ms: number | null;
      error_message: string | null;
    } | null;
    stages: Array<{
      id: "debate_generate" | "bundle_assemble" | "ledger_submit" | "persist_session";
      label: string;
      state: "pending" | "running" | "completed" | "failed";
      started_at: string | null;
      completed_at: string | null;
      duration_ms: number | null;
      error_message: string | null;
    }>;
  }
>();

function applyMockBundleLineage(sessionId: string, res: DebateRunResponse): DebateRunResponse {
  const prev = mockLastDebateBundleBySession.get(sessionId);
  const bundle = res.bundle;
  if (prev?.commitment?.bundle_hash && bundle.commitment) {
    const ph = prev.commitment.bundle_hash;
    mockBundleArchiveByKey.set(`${sessionId}:${ph}`, JSON.parse(JSON.stringify(prev)) as ResponseBundle);
    bundle.revision = {
      parent_bundle_hash: ph,
      description: "Mock re-run",
      json_patch_rfc6902: [],
    };
    bundle.commitment.bundle_hash = `${ph}-rerun`;
    res.receipt.bundle_hash = bundle.commitment.bundle_hash;
  }
  mockLastDebateBundleBySession.set(sessionId, bundle);
  return res;
}

export const handlers = [
  http.get(`${ledgerV1}/records`, async ({ request }) => {
    await delay(MOCK_DELAY_MS);
    const url = new URL(request.url);
    const limit = Math.max(1, Math.min(100, Number.parseInt(url.searchParams.get("limit") || "25", 10)));
    const cursor = url.searchParams.get("cursor");
    const offset = cursor ? Number.parseInt(cursor, 10) || 0 : 0;
    const all = Array.from({ length: 12 }).map((_, i) => ({
      commit_id: `cmt_mock_${String(i + 1).padStart(4, "0")}`,
      debate_id: `debate_${Math.floor(i / 3) + 1}`,
      bundle_hash: `sha256:mockbundle${String(i + 1).padStart(4, "0")}`,
      merkle_root: `sha256:mockroot${String(i + 1).padStart(4, "0")}`,
      commit_version: "log.v1",
      submitted_at: new Date(Date.now() - i * 60_000).toISOString(),
      visibility: "public_full",
      publisher_id: "mock_publisher",
      request_id: `req_mock_${String(i + 1).padStart(4, "0")}`,
      ingestion_source: "msw.mock",
      leaf_index: i,
    }));
    const sorted = [...all].sort((a, b) => b.leaf_index - a.leaf_index);
    const items = sorted.slice(offset, offset + limit);
    const hasMore = offset + limit < sorted.length;
    const nextCursor = hasMore ? String(offset + limit) : null;
    return HttpResponse.json({
      items,
      page: {
        next_cursor: nextCursor,
        has_more: hasMore,
        limit,
      },
      latest_sth: {
        pubkey_ed25519: "mock_pubkey",
        root_hash: "sha256:mocklatestroot",
        signature: "mock_signature",
        sth_version: "sth.v1",
        timestamp: new Date().toISOString(),
        tree_size: all.length,
      },
      trust_status: {
        level: "yellow",
        reasons: ["traffic_pattern_anomaly"],
        policy: {
          max_sth_age_minutes: 30,
          max_gap_hours: 24,
          spike_threshold_per_hour: 8,
        },
      },
    });
  }),

  http.get(`${ledgerV1}/anomalies`, async () => {
    await delay(MOCK_DELAY_MS);
    return HttpResponse.json({
      policy: {
        max_sth_age_minutes: 30,
        max_gap_hours: 24,
        spike_threshold_per_hour: 8,
      },
      duplicate_commit_ids: [],
      suspicious_spikes: [{ hour: new Date().toISOString().slice(0, 13), count: 12 }],
      inactivity_gaps: [],
      orphaned_patterns: [],
    });
  }),

  http.get(`${ledgerV1}/records/grouped`, async () => {
    await delay(MOCK_DELAY_MS);
    return HttpResponse.json({
      items: [
        {
          debate_id: "debate_1",
          commit_id: "cmt_mock_0003",
          latest_submitted_at: new Date().toISOString(),
          latest_leaf_index: 11,
          latest_bundle_hash: "sha256:mockbundle0003",
          count: 3,
        },
      ],
    });
  }),

  http.get(`${ledgerV1}/sth/history`, async () => {
    await delay(MOCK_DELAY_MS);
    const now = Date.now();
    return HttpResponse.json({
      items: Array.from({ length: 8 }).map((_, i) => ({
        tree_size: i + 1,
        sth: {
          pubkey_ed25519: "mock_pubkey",
          root_hash: `sha256:mockhistoryroot${i + 1}`,
          signature: "mock_sig",
          sth_version: "sth.v1",
          timestamp: new Date(now - (8 - i) * 60_000).toISOString(),
          tree_size: i + 1,
        },
      })),
    });
  }),

  http.get(`${ledgerV1}/record/by-bundle-hash/:bundleHash`, async ({ params }) => {
    await delay(MOCK_DELAY_MS);
    const bundleHash = decodeURIComponent(params.bundleHash as string);
    if (!bundleHash.startsWith("sha256:")) {
      return HttpResponse.json({ error: "Invalid bundle_hash" }, { status: 400 });
    }
    return HttpResponse.json({
      items: [
        {
          commitment_record: {
            bundle_hash: bundleHash,
            commit_id: "cmt_mock_lookup",
            commit_version: "log.v1",
            merkle_root: "sha256:mocklookuproot",
            submitted_at: new Date().toISOString(),
            visibility: "public_full",
            dataset_tag: null,
            prev_bundle_hash: null,
            publisher: {
              pubkey_ed25519: "mock_pubkey",
              publisher_id: "mock_publisher",
              sig_ed25519: "mock_sig",
            },
          },
          leaf_index: 3,
        },
      ],
    });
  }),

  http.get(`${ledgerV1}/proof/inclusion/:commitId`, async ({ params }) => {
    await delay(MOCK_DELAY_MS);
    const commitId = params.commitId as string;
    return HttpResponse.json({
      commitment_record: {
        bundle_hash: "sha256:mockbundleproof",
        commit_id: commitId,
        commit_version: "log.v1",
        merkle_root: "sha256:mockproofroot",
        submitted_at: new Date().toISOString(),
        visibility: "public_full",
        dataset_tag: null,
        prev_bundle_hash: null,
        publisher: {
          pubkey_ed25519: "mock_pubkey",
          publisher_id: "mock_publisher",
          sig_ed25519: "mock_sig",
        },
      },
      inclusion_proof: {
        proof_version: "proof.v1",
        leaf_hash: "sha256:mockleaf",
        leaf_index: 1,
        tree_size: 12,
        audit_path: ["sha256:a", "sha256:b"],
      },
      sth: {
        pubkey_ed25519: "mock_pubkey",
        root_hash: "sha256:mockroot",
        signature: "mock_sig",
        sth_version: "sth.v1",
        timestamp: new Date().toISOString(),
        tree_size: 12,
      },
    });
  }),

  http.get(`${ledgerV1}/consistency`, async ({ request }) => {
    await delay(MOCK_DELAY_MS);
    const url = new URL(request.url);
    const from = Number.parseInt(url.searchParams.get("from") || "0", 10);
    const to = Number.parseInt(url.searchParams.get("to") || "0", 10);
    if (!from || !to || to < from) {
      return HttpResponse.json({ error: "Invalid from/to parameters" }, { status: 400 });
    }
    return HttpResponse.json({
      proof_version: "consistency.v1",
      from_tree_size: from,
      to_tree_size: to,
      path: ["sha256:x", "sha256:y"],
    });
  }),

  // ============================================
  // POST /v1/sessions - Create new session
  // ============================================
  http.post(`${apiV1}/sessions`, async ({ request }) => {
    await delay(MOCK_DELAY_MS);

    const body = await request.json() as { query?: string };
    const query = body?.query || "default query";
    const behavior = request.headers.get("x-e2e-session-behavior") || "";
    const correlationId = request.headers.get("x-e2e-correlation-id") || "default";

    console.log("[Mock API] POST /v1/sessions", { query, behavior });

    if (behavior === "rate_limit_429" || behavior === "rate_limit_429_b") {
      const requestId =
        behavior === "rate_limit_429_b"
          ? "req-rate-limit-abc123"
          : "req-429-test-67890";
      return HttpResponse.json(
        {
          message:
            behavior === "rate_limit_429_b"
              ? "Too many requests"
              : "Rate limit exceeded",
          code: "RATE_LIMITED",
        },
        {
          status: 429,
          headers: {
            "Content-Type": "application/json",
            "X-Request-ID": requestId,
            ...(behavior === "rate_limit_429" ? { "Retry-After": "30" } : {}),
          },
        }
      );
    }

    if (behavior === "server_error_500") {
      return HttpResponse.json(
        {
          message: "Internal server error",
        },
        {
          status: 500,
          headers: {
            "Content-Type": "application/json",
            "X-Request-ID": "req-500-copy-test",
          },
        }
      );
    }

    if (behavior === "server_error_500_minimal") {
      return HttpResponse.json(
        { message: "Error" },
        { status: 500, headers: { "Content-Type": "application/json" } }
      );
    }

    if (behavior === "server_error_503_once") {
      const n = (sessionCreateAttempts.get(correlationId) ?? 0) + 1;
      sessionCreateAttempts.set(correlationId, n);
      if (n === 1) {
        return HttpResponse.json(
          { message: "Service temporarily unavailable" },
          { status: 503, headers: { "Content-Type": "application/json" } }
        );
      }
    }

    if (behavior === "network_abort") {
      return HttpResponse.error();
    }

    if (behavior === "connection_refused") {
      return HttpResponse.error();
    }

    const res = createSessionResponse(query);
    mockSessionQueries.set(res.session_id, query);

    return HttpResponse.json(res, { status: 201 });
  }),

  // ============================================
  // GET /v1/sessions/:id/bundle/by-hash?hash=...
  // ============================================
  http.get(`${apiV1}/sessions/:sessionId/bundle/by-hash`, async ({ params, request }) => {
    await delay(MOCK_DELAY_MS);
    const sessionId = params.sessionId as string;
    const url = new URL(request.url);
    const hash = url.searchParams.get("hash");
    if (!hash) {
      return HttpResponse.json({ error: "Missing required query parameter: hash" }, { status: 400 });
    }
    const decoded = decodeURIComponent(hash);
    const current = mockLastDebateBundleBySession.get(sessionId);
    if (current?.commitment?.bundle_hash === decoded) {
      return HttpResponse.json({ bundle: current });
    }
    const archived = mockBundleArchiveByKey.get(`${sessionId}:${decoded}`);
    if (archived) {
      return HttpResponse.json({ bundle: archived });
    }
    return HttpResponse.json(
      {
        error: "No bundle stored for this hash in this session",
        session_id: sessionId,
        hash: decoded,
      },
      { status: 404 }
    );
  }),

  // ============================================
  // GET /v1/sessions/:id
  // ============================================
  http.get(`${apiV1}/sessions/:sessionId`, async ({ params }) => {
    await delay(MOCK_DELAY_MS);
    const sessionId = params.sessionId as string;
    const user_query = mockSessionQueries.get(sessionId) || "Mock session query";
    return HttpResponse.json({
      session_id: sessionId,
      created_at: new Date().toISOString(),
      query: { user_query },
      inquiry: undefined,
      has_bundle: false,
      has_receipt: false,
    });
  }),

  // ============================================
  // PATCH /v1/sessions/:id
  // ============================================
  http.patch(`${apiV1}/sessions/:sessionId`, async ({ params, request }) => {
    await delay(MOCK_DELAY_MS);
    const sessionId = params.sessionId as string;
    const body = (await request.json()) as { query?: string };
    const q = body?.query?.trim();
    if (q) {
      mockSessionQueries.set(sessionId, q);
    }
    const user_query = mockSessionQueries.get(sessionId) || "";
    return HttpResponse.json({
      session_id: sessionId,
      created_at: new Date().toISOString(),
      query: { user_query },
      inquiry: undefined,
      has_bundle: false,
      has_receipt: false,
    });
  }),

  // ============================================
  // POST /v1/sessions/:id/inquiry/questions - Get inquiry questions
  // ============================================
  http.post(
    `${apiV1}/sessions/:sessionId/inquiry/questions`,
    async ({ params }) => {
      await delay(MOCK_DELAY_MS);

      const { sessionId } = params;
      console.log("[Mock API] POST /inquiry/questions", { sessionId });

      return HttpResponse.json(mockInquiryQuestions);
    }
  ),

  // ============================================
  // POST /v1/sessions/:id/inquiry/answers - Submit answers
  // ============================================
  http.post(
    `${apiV1}/sessions/:sessionId/inquiry/answers`,
    async ({ params, request }) => {
      await delay(MOCK_DELAY_MS);

      const { sessionId } = params;
      const body = await request.json() as { answers?: unknown[] };
      console.log("[Mock API] POST /inquiry/answers", {
        sessionId,
        answerCount: body?.answers?.length || 0,
      });

      // Return 204 No Content on success
      return new HttpResponse(null, { status: 204 });
    }
  ),

  // ============================================
  // GET /v1/sessions/:id/debate/status
  // ============================================
  http.get(`${apiV1}/sessions/:sessionId/debate/status`, async ({ params }) => {
    await delay(40);
    const sessionId = params.sessionId as string;
    const existing = mockDebateStatusBySession.get(sessionId);
    if (existing) {
      return HttpResponse.json(existing, {
        headers: {
          "X-API-Version": "1.0.0",
          "X-Schemas-Version": "rb.v1,receipt.v1"
        }
      });
    }
    return HttpResponse.json(
      {
        session_id: sessionId,
        request_id: null,
        state: "idle",
        started_at: null,
        updated_at: null,
        completed_at: null,
        total_duration_ms: null,
        error_message: null,
        has_bundle: false,
        current_stage: null,
        stages: [
          {
            id: "debate_generate",
            label: "Generate debate positions and synthesis",
            state: "pending",
            started_at: null,
            completed_at: null,
            duration_ms: null,
            error_message: null
          },
          {
            id: "bundle_assemble",
            label: "Assemble response bundle",
            state: "pending",
            started_at: null,
            completed_at: null,
            duration_ms: null,
            error_message: null
          },
          {
            id: "ledger_submit",
            label: "Submit commitment to ledger",
            state: "pending",
            started_at: null,
            completed_at: null,
            duration_ms: null,
            error_message: null
          },
          {
            id: "persist_session",
            label: "Persist session artifacts",
            state: "pending",
            started_at: null,
            completed_at: null,
            duration_ms: null,
            error_message: null
          }
        ]
      },
      {
        headers: {
          "X-API-Version": "1.0.0",
          "X-Schemas-Version": "rb.v1,receipt.v1"
        }
      }
    );
  }),

  // ============================================
  // POST /v1/sessions/:id/debate/run - Run debate
  // ============================================
  http.post(
    `${apiV1}/sessions/:sessionId/debate/run`,
    async ({ params, request }) => {
      const startedAt = new Date().toISOString();
      const sessionId = (params as { sessionId: string }).sessionId;
      mockDebateStatusBySession.set(sessionId, {
        session_id: sessionId,
        request_id: "req-mock-debate",
        state: "running",
        started_at: startedAt,
        updated_at: startedAt,
        completed_at: null,
        total_duration_ms: null,
        error_message: null,
        has_bundle: false,
        current_stage: {
          id: "debate_generate",
          label: "Generate debate positions and synthesis",
          state: "running",
          started_at: startedAt,
          completed_at: null,
          duration_ms: null,
          error_message: null
        },
        stages: [
          {
            id: "debate_generate",
            label: "Generate debate positions and synthesis",
            state: "running",
            started_at: startedAt,
            completed_at: null,
            duration_ms: null,
            error_message: null
          },
          {
            id: "bundle_assemble",
            label: "Assemble response bundle",
            state: "pending",
            started_at: null,
            completed_at: null,
            duration_ms: null,
            error_message: null
          },
          {
            id: "ledger_submit",
            label: "Submit commitment to ledger",
            state: "pending",
            started_at: null,
            completed_at: null,
            duration_ms: null,
            error_message: null
          },
          {
            id: "persist_session",
            label: "Persist session artifacts",
            state: "pending",
            started_at: null,
            completed_at: null,
            duration_ms: null,
            error_message: null
          }
        ]
      });

      // Longer delay for debate (simulates AI processing)
      await delay(MOCK_DELAY_MS * 3);

      const scenario = request.headers.get("x-e2e-debate-scenario") || "default";
      console.log("[Mock API] POST /debate/run", { sessionId, scenario });

      if (scenario === "evidence_strict_fail") {
        return HttpResponse.json(
          {
            code: "EVIDENCE_STRICT_FAIL",
            violations: [
              {
                type: "citation_missing",
                message: "Claim lacks supporting evidence",
                source_uri: "https://example.com/source1",
              },
              {
                type: "citation_missing",
                message: "Statistical claim unverified",
                source_uri: "https://example.com/source2",
              },
              {
                type: "factual_error",
                message: "Date inconsistency detected",
              },
            ],
          },
          { status: 422, headers: { "Content-Type": "application/json", "X-Request-ID": "req-422-test-12345" } }
        );
      }

      if (scenario === "strict_fail_remediation") {
        return HttpResponse.json(
          {
            code: "EVIDENCE_STRICT_FAIL",
            violations: [
              {
                type: "uncited_claim",
                message:
                  "Claim 'Global temperatures have risen by 1.1°C' lacks supporting evidence citation",
              },
              {
                type: "unknown_evidence",
                message: "Evidence ID 'ev-999' referenced but not found in evidence pack",
                source_uri: "https://example.org/missing-source",
              },
              {
                type: "decoy_citation",
                message: "Citation 'ev-fake' does not support the claim it is attached to",
              },
            ],
          },
          { status: 422, headers: { "Content-Type": "application/json" } }
        );
      }

      if (scenario === "multi_round") {
        return HttpResponse.json(createDebateResponseWithRounds(sessionId), {
          headers: { "Content-Type": "application/json" },
        });
      }

      if (scenario === "tournament") {
        return HttpResponse.json(createDebateResponseWithTournament(sessionId), {
          headers: { "Content-Type": "application/json" },
        });
      }

      if (scenario === "decision_support_contract_mismatch") {
        const response = createDebateResponse(sessionId);
        const debateOutput = response.bundle?.debate?.debate_output as Record<string, unknown> | undefined;
        if (debateOutput && debateOutput.decision_support && typeof debateOutput.decision_support === "object") {
          const ds = debateOutput.decision_support as Record<string, unknown>;
          if (Array.isArray(ds.options) && ds.options.length > 0 && typeof ds.options[0] === "object") {
            delete (ds.options[0] as Record<string, unknown>).links;
          }
        }
        return HttpResponse.json(response, {
          headers: { "Content-Type": "application/json" },
        });
      }

      if (scenario === "claim_evidence_diagnostics_contract_mismatch") {
        const response = createDebateResponse(sessionId);
        const debateOutput = response.bundle?.debate?.debate_output as Record<string, unknown> | undefined;
        if (
          debateOutput &&
          Array.isArray(debateOutput.claim_evidence_diagnostics) &&
          debateOutput.claim_evidence_diagnostics.length > 0
        ) {
          delete (debateOutput.claim_evidence_diagnostics[0] as Record<string, unknown>).dimensions;
        }
        return HttpResponse.json(response, {
          headers: { "Content-Type": "application/json" },
        });
      }

      if (scenario === "scenario_simulator_contract_mismatch") {
        const response = createDebateResponse(sessionId);
        const debateOutput = response.bundle?.debate?.debate_output as Record<string, unknown> | undefined;
        if (debateOutput && debateOutput.simulation_model && typeof debateOutput.simulation_model === "object") {
          const sim = debateOutput.simulation_model as Record<string, unknown>;
          delete sim.assumptions;
        }
        return HttpResponse.json(response, {
          headers: { "Content-Type": "application/json" },
        });
      }

      /**
       * Playwright cannot override MSW via `page.route` (service worker wins).
       * E2E compatibility tests set `x-e2e-debate-scenario` on the fetch (see e2e/compatibility.spec.ts).
       */
      const expectedVersionHeaders = {
        "X-API-Version": "1.5.2",
        "X-Schemas-Version": "rb.v1",
      };
      const scenarioHeaders: Record<string, Record<string, string>> = {
        default: {
          ...expectedVersionHeaders,
        },
        warn_missing: { "X-Request-ID": "req_test_no_version" },
        // Same as warn_missing: banner must show before dismiss; full version headers hide the warning.
        dismiss: { "X-Request-ID": "req_test_dismiss" },
        block_api_major: {
          "X-API-Version": "2.0.0",
          "X-Schemas-Version": "rb.v1",
          "X-Request-ID": "req_test_block",
        },
        block_schema_major: {
          "X-API-Version": "1.5.0",
          "X-Schemas-Version": "rb.v5",
          "X-Request-ID": "req_test_schema_block",
        },
        block_details: {
          "X-API-Version": "2.1.0",
          "X-Schemas-Version": "rb.3.0",
        },
        compatible_ok: {
          ...expectedVersionHeaders,
          "X-Request-ID": "req_test_ok",
        },
      };

      const extra = scenarioHeaders[scenario] ?? {};

      const response = applyMockBundleLineage(sessionId, createDebateResponse(sessionId));
      const completedAt = new Date().toISOString();
      mockDebateStatusBySession.set(sessionId, {
        session_id: sessionId,
        request_id: "req-mock-debate",
        state: "completed",
        started_at: startedAt,
        updated_at: completedAt,
        completed_at: completedAt,
        total_duration_ms: Math.max(0, Date.parse(completedAt) - Date.parse(startedAt)),
        error_message: null,
        has_bundle: true,
        current_stage: {
          id: "persist_session",
          label: "Persist session artifacts",
          state: "completed",
          started_at: startedAt,
          completed_at: completedAt,
          duration_ms: Math.max(0, Date.parse(completedAt) - Date.parse(startedAt)),
          error_message: null
        },
        stages: [
          {
            id: "debate_generate",
            label: "Generate debate positions and synthesis",
            state: "completed",
            started_at: startedAt,
            completed_at: completedAt,
            duration_ms: null,
            error_message: null
          },
          {
            id: "bundle_assemble",
            label: "Assemble response bundle",
            state: "completed",
            started_at: startedAt,
            completed_at: completedAt,
            duration_ms: null,
            error_message: null
          },
          {
            id: "ledger_submit",
            label: "Submit commitment to ledger",
            state: "completed",
            started_at: startedAt,
            completed_at: completedAt,
            duration_ms: null,
            error_message: null
          },
          {
            id: "persist_session",
            label: "Persist session artifacts",
            state: "completed",
            started_at: startedAt,
            completed_at: completedAt,
            duration_ms: null,
            error_message: null
          }
        ]
      });

      return HttpResponse.json(response, {
        headers: {
          "Content-Type": "application/json",
          ...extra,
        },
      });
    }
  ),
];
