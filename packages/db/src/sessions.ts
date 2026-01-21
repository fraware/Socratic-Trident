/**
 * Database-backed session storage.
 * Replaces in-memory storage for production use.
 */

import { getPrismaClient } from "./index.js";
import type { Session, Artifact, Revision } from "@prisma/client";
import type { Bundle } from "@trident/verifier/src/types.js";

export interface SessionData {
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
  debateOutput?: unknown;
  bundle?: Bundle;
  receipt?: unknown;
  status?: string;
}

/**
 * Create a new session.
 */
export async function createSession(query?: { user_query: string; context?: unknown }): Promise<SessionData> {
  const prisma = getPrismaClient();

  const session = await prisma.session.create({
    data: {
      query: query || null,
      status: "active"
    }
  });

  return {
    id: session.id,
    createdAt: session.created_at.toISOString(),
    query: session.query as SessionData["query"] | undefined,
    status: session.status
  };
}

/**
 * Get a session by ID.
 */
export async function getSession(id: string): Promise<SessionData | null> {
  const prisma = getPrismaClient();

  const session = await prisma.session.findUnique({
    where: { id },
    include: {
      artifacts: {
        orderBy: { updated_at: "desc" },
        take: 1
      }
    }
  });

  if (!session) {
    return null;
  }

  const latestArtifact = session.artifacts[0];

  const inquiryQuestions = session.inquiry_questions as SessionData["inquiry"]["questions"] | null;
  const inquiryAnswers = session.inquiry_answers as SessionData["inquiry"]["answers"] | null;

  return {
    id: session.id,
    createdAt: session.created_at.toISOString(),
    query: session.query as SessionData["query"] | undefined,
    inquiry: inquiryQuestions || inquiryAnswers
      ? {
        questions: inquiryQuestions || [],
        answers: inquiryAnswers || undefined,
        gate: {
          passed: !!inquiryAnswers,
          required: true,
          failure_reason: null
        }
      }
      : undefined,
    bundle: latestArtifact?.latest_bundle as Bundle | undefined,
    receipt: latestArtifact?.latest_receipt as unknown | undefined,
    status: session.status
  };
}

/**
 * Update a session.
 */
export async function updateSession(
  id: string,
  updates: Partial<SessionData>
): Promise<SessionData | null> {
  const prisma = getPrismaClient();

  // Prepare update data
  const updateData: {
    query?: unknown;
    inquiry_questions?: unknown;
    inquiry_answers?: unknown;
    status?: string;
  } = {};

  if (updates.query !== undefined) {
    updateData.query = updates.query;
  }

  if (updates.inquiry?.questions !== undefined) {
    updateData.inquiry_questions = updates.inquiry.questions;
  }

  if (updates.inquiry?.answers !== undefined) {
    updateData.inquiry_answers = updates.inquiry.answers;
  }

  if (updates.status !== undefined) {
    updateData.status = updates.status;
  }

  // Update session
  const session = await prisma.session.update({
    where: { id },
    data: updateData,
    include: {
      artifacts: {
        orderBy: { updated_at: "desc" },
        take: 1
      }
    }
  });

  // Update artifacts if bundle/receipt provided
  if (updates.bundle || updates.receipt) {
    const latestArtifact = session.artifacts[0];
    const bundleHash = (updates.bundle as Bundle | undefined)?.commitment?.bundle_hash || null;

    if (latestArtifact) {
      // Update existing artifact
      await prisma.artifact.update({
        where: { id: latestArtifact.id },
        data: {
          latest_bundle: (updates.bundle || latestArtifact.latest_bundle) as unknown,
          latest_receipt: (updates.receipt || latestArtifact.latest_receipt) as unknown,
          latest_bundle_hash: bundleHash || latestArtifact.latest_bundle_hash,
          updated_at: new Date()
        }
      });
    } else {
      // Create new artifact
      await prisma.artifact.create({
        data: {
          session_id: id,
          latest_bundle: updates.bundle as unknown,
          latest_receipt: updates.receipt as unknown,
          latest_bundle_hash: bundleHash
        }
      });
    }
  }

  const updatedArtifact = await prisma.artifact.findFirst({
    where: { session_id: id },
    orderBy: { updated_at: "desc" }
  });

  const inquiryQuestions = session.inquiry_questions as SessionData["inquiry"]["questions"] | null;
  const inquiryAnswers = session.inquiry_answers as SessionData["inquiry"]["answers"] | null;

  return {
    id: session.id,
    createdAt: session.created_at.toISOString(),
    query: session.query as SessionData["query"] | undefined,
    inquiry: inquiryQuestions || inquiryAnswers
      ? {
        questions: inquiryQuestions || [],
        answers: inquiryAnswers || undefined,
        gate: {
          passed: !!inquiryAnswers,
          required: true,
          failure_reason: null
        }
      }
      : undefined,
    bundle: updatedArtifact?.latest_bundle as Bundle | undefined,
    receipt: updatedArtifact?.latest_receipt as unknown | undefined,
    status: session.status
  };
}

/**
 * Create a revision record.
 */
export async function createRevision(
  sessionId: string,
  parentBundleHash: string | null,
  childBundleHash: string,
  jsonPatch: unknown[]
): Promise<Revision> {
  const prisma = getPrismaClient();

  return await prisma.revision.create({
    data: {
      session_id: sessionId,
      parent_bundle_hash: parentBundleHash,
      child_bundle_hash: childBundleHash,
      json_patch: jsonPatch
    }
  });
}
