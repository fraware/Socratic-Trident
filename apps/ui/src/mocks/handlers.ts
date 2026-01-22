/**
 * MSW Request Handlers for Socratic Trident Mock API
 * Intercepts API requests with deterministic, schema-valid responses
 */

import { http, HttpResponse, delay } from "msw";
import { TRIDENT_API_BASE_URL } from "@/lib/config";
import {
  createSessionResponse,
  mockInquiryQuestions,
  createDebateResponse,
} from "./data";

// Simulate realistic network latency (100-300ms)
const MOCK_DELAY_MS = 150;

export const handlers = [
  // ============================================
  // POST /v1/sessions - Create new session
  // ============================================
  http.post(`${TRIDENT_API_BASE_URL}/v1/sessions`, async ({ request }) => {
    await delay(MOCK_DELAY_MS);

    const body = await request.json() as { query?: string };
    const query = body?.query || "default query";

    console.log("[Mock API] POST /v1/sessions", { query });

    return HttpResponse.json(createSessionResponse(query), { status: 201 });
  }),

  // ============================================
  // POST /v1/sessions/:id/inquiry/questions - Get inquiry questions
  // ============================================
  http.post(
    `${TRIDENT_API_BASE_URL}/v1/sessions/:sessionId/inquiry/questions`,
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
    `${TRIDENT_API_BASE_URL}/v1/sessions/:sessionId/inquiry/answers`,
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
  // POST /v1/sessions/:id/debate/run - Run debate
  // ============================================
  http.post(
    `${TRIDENT_API_BASE_URL}/v1/sessions/:sessionId/debate/run`,
    async ({ params }) => {
      // Longer delay for debate (simulates AI processing)
      await delay(MOCK_DELAY_MS * 3);

      const { sessionId } = params as { sessionId: string };
      console.log("[Mock API] POST /debate/run", { sessionId });

      return HttpResponse.json(createDebateResponse(sessionId));
    }
  ),
];
