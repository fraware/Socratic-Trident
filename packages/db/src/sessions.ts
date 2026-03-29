/**
 * Database-backed session storage.
 * Replaces in-memory storage for production use.
 */

import { getPrismaClient } from "./index.js";
import type { Session, Artifact, Revision } from "@prisma/client";
import { Prisma } from "@prisma/client";

type Bundle = {
  commitment?: {
    bundle_hash?: string;
  };
};

export interface SessionData {
  id: string;
  createdAt: string;
  query?: {
    user_query: string;
    context?: unknown;
  } | undefined;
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
  } | undefined;
  debateOutput?: unknown;
  bundle?: Bundle | undefined;
  receipt?: unknown;
  /** Archived bundles by commitment.bundle_hash (for parent lookup / revision diffs) */
  bundlesByHash?: Record<string, unknown> | undefined;
  status?: string;
}

/**
 * Create a new session.
 */
export async function createSession(query?: { user_query: string; context?: unknown }): Promise<SessionData> {
  const prisma = getPrismaClient();

  const session = await prisma.session.create({
    data: {
      query: query ? (query as Prisma.InputJsonValue) : Prisma.JsonNull,
      status: "active"
    }
  });

  return {
    id: session.id,
    createdAt: session.created_at.toISOString(),
    query: session.query ? (session.query as NonNullable<SessionData["query"]>) : undefined,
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

  const latestArtifact = session.artifacts?.[0];

  type InquiryQuestions = Array<{
    q_id: string;
    text: string;
    category?: string;
  }>;
  type InquiryAnswers = Array<{
    q_id: string;
    answer: string;
    source: string;
  }>;

  const inquiryQuestions = session.inquiry_questions ? (session.inquiry_questions as InquiryQuestions) : null;
  const inquiryAnswers = session.inquiry_answers ? (session.inquiry_answers as InquiryAnswers) : null;

  const rawArchive = session.bundles_by_hash;
  const bundlesByHash =
    rawArchive && typeof rawArchive === "object" && !Array.isArray(rawArchive)
      ? (rawArchive as Record<string, unknown>)
      : undefined;

  const result: SessionData = {
    id: session.id,
    createdAt: session.created_at.toISOString(),
    query: session.query ? (session.query as SessionData["query"]) : undefined,
    inquiry: (inquiryQuestions || inquiryAnswers)
      ? {
        questions: inquiryQuestions ?? [],
        ...(inquiryAnswers ? { answers: inquiryAnswers } : {}),
        gate: {
          passed: !!inquiryAnswers,
          required: true,
          failure_reason: null
        }
      }
      : undefined,
    status: session.status,
    ...(bundlesByHash ? { bundlesByHash } : {})
  };

  if (latestArtifact?.latest_bundle) {
    result.bundle = latestArtifact.latest_bundle as Bundle;
  }
  if (latestArtifact?.latest_receipt) {
    result.receipt = latestArtifact.latest_receipt as unknown;
  }

  return result;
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
    query?: Prisma.InputJsonValue | Prisma.NullableJsonNullValueInput;
    inquiry_questions?: Prisma.InputJsonValue | Prisma.NullableJsonNullValueInput;
    inquiry_answers?: Prisma.InputJsonValue | Prisma.NullableJsonNullValueInput;
    status?: string;
    bundles_by_hash?: Prisma.InputJsonValue | Prisma.NullableJsonNullValueInput;
  } = {};

  if (updates.query !== undefined) {
    updateData.query = updates.query ? (updates.query as Prisma.InputJsonValue) : Prisma.JsonNull;
  }

  if (updates.inquiry?.questions !== undefined) {
    updateData.inquiry_questions = updates.inquiry.questions as Prisma.InputJsonValue;
  }

  if (updates.inquiry?.answers !== undefined) {
    updateData.inquiry_answers = updates.inquiry.answers as Prisma.InputJsonValue;
  }

  if (updates.status !== undefined) {
    updateData.status = updates.status;
  }

  if (updates.bundlesByHash !== undefined) {
    updateData.bundles_by_hash =
      updates.bundlesByHash === null
        ? Prisma.JsonNull
        : (updates.bundlesByHash as Prisma.InputJsonValue);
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
    const latestArtifact = session.artifacts?.[0];
    const bundleHash = (updates.bundle as Bundle | undefined)?.commitment?.bundle_hash || null;

    if (latestArtifact) {
      // Update existing artifact
      await prisma.artifact.update({
        where: { id: latestArtifact.id },
        data: {
          latest_bundle: (updates.bundle || latestArtifact.latest_bundle) as Prisma.InputJsonValue,
          latest_receipt: (updates.receipt || latestArtifact.latest_receipt) as Prisma.InputJsonValue,
          latest_bundle_hash: bundleHash || latestArtifact.latest_bundle_hash,
          updated_at: new Date()
        }
      });
    } else {
      // Create new artifact
      await prisma.artifact.create({
        data: {
          session_id: id,
          latest_bundle: updates.bundle as Prisma.InputJsonValue,
          latest_receipt: updates.receipt as Prisma.InputJsonValue,
          latest_bundle_hash: bundleHash
        }
      });
    }
  }

  const updatedArtifact = await prisma.artifact.findFirst({
    where: { session_id: id },
    orderBy: { updated_at: "desc" }
  });

  type InquiryQuestions = Array<{
    q_id: string;
    text: string;
    category?: string;
  }>;
  type InquiryAnswers = Array<{
    q_id: string;
    answer: string;
    source: string;
  }>;

  const inquiryQuestions = session.inquiry_questions ? (session.inquiry_questions as InquiryQuestions) : null;
  const inquiryAnswers = session.inquiry_answers ? (session.inquiry_answers as InquiryAnswers) : null;

  const rawArchiveUpdated = session.bundles_by_hash;
  const bundlesByHashUpdated =
    rawArchiveUpdated && typeof rawArchiveUpdated === "object" && !Array.isArray(rawArchiveUpdated)
      ? (rawArchiveUpdated as Record<string, unknown>)
      : undefined;

  const result: SessionData = {
    id: session.id,
    createdAt: session.created_at.toISOString(),
    query: session.query ? (session.query as SessionData["query"]) : undefined,
    inquiry: (inquiryQuestions || inquiryAnswers)
      ? {
        questions: inquiryQuestions ?? [],
        ...(inquiryAnswers ? { answers: inquiryAnswers } : {}),
        gate: {
          passed: !!inquiryAnswers,
          required: true,
          failure_reason: null
        }
      }
      : undefined,
    status: session.status,
    ...(bundlesByHashUpdated ? { bundlesByHash: bundlesByHashUpdated } : {})
  };

  if (updatedArtifact?.latest_bundle) {
    result.bundle = updatedArtifact.latest_bundle as Bundle;
  }
  if (updatedArtifact?.latest_receipt) {
    result.receipt = updatedArtifact.latest_receipt as unknown;
  }

  return result;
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
      json_patch: jsonPatch as Prisma.InputJsonValue
    }
  });
}
