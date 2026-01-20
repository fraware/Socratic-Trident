/**
 * In-memory session storage.
 * TODO: Replace with Postgres persistence.
 */

import type { Bundle } from "@trident/verifier/src/types.js";

export interface Session {
  id: string;
  createdAt: string;
  query?: {
    user_query: string;
    context?: unknown;
  };
  inquiry?: {
    questions: Array<{
      q_id: string;
      text: string;
      category?: string;
    }>;
    answers?: Array<{
      q_id: string;
      answer: string;
      source: string;
    }>;
    gate?: {
      passed: boolean;
      required: boolean;
      failure_reason?: string | null;
    };
  };
  debateOutput?: unknown; // DebateOutput from fixture
  bundle?: Bundle;
  receipt?: unknown; // Receipt from ledger
}

const sessions = new Map<string, Session>();

/**
 * Create a new session.
 */
export function createSession(): Session {
  const id = `sess_${Date.now().toString().padStart(10, "0")}`;
  const session: Session = {
    id,
    createdAt: new Date().toISOString()
  };
  sessions.set(id, session);
  return session;
}

/**
 * Get a session by ID.
 */
export function getSession(id: string): Session | null {
  return sessions.get(id) || null;
}

/**
 * Update a session.
 */
export function updateSession(id: string, updates: Partial<Session>): Session | null {
  const session = sessions.get(id);
  if (!session) {
    return null;
  }
  const updated = { ...session, ...updates };
  sessions.set(id, updated);
  return updated;
}
