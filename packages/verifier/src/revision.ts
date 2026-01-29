/**
 * Revision chain verification utilities.
 */

import { formatHashString } from "./bundle.js";
import type { Bundle } from "./types.js";
import { jcs } from "@trident/canonical";

/**
 * Verify revision chain: child bundle references parent bundle hash correctly.
 */
export function verifyRevisionChain(
  parentBundle: Bundle,
  childBundle: Bundle
): { ok: boolean; errors: string[] } {
  const errors: string[] = [];

  // Extract parent bundle hash from parent bundle commitment
  if (!parentBundle.commitment?.bundle_hash) {
    errors.push("Parent bundle missing commitment.bundle_hash");
    return { ok: false, errors };
  }

  const parentBundleHash = parentBundle.commitment.bundle_hash;

  // Extract child revision parent_bundle_hash
  if (!childBundle.revision || typeof childBundle.revision !== "object") {
    errors.push("Child bundle missing revision object");
    return { ok: false, errors };
  }

  const revision = childBundle.revision as Record<string, unknown>;
  const childParentHash = revision.parent_bundle_hash;

  if (typeof childParentHash !== "string") {
    errors.push("Child bundle revision.parent_bundle_hash is not a string");
    return { ok: false, errors };
  }

  // Verify parent hash matches
  if (childParentHash !== parentBundleHash) {
    errors.push(
      `Parent bundle hash mismatch: child references ${childParentHash}, parent has ${parentBundleHash}`
    );
  }

  // Verify RFC6902 patch if present
  if (revision.json_patch_rfc6902) {
    const patches = revision.json_patch_rfc6902;
    if (!Array.isArray(patches)) {
      errors.push("revision.json_patch_rfc6902 must be an array");
    } else {
      // Validate patch structure
      for (let i = 0; i < patches.length; i++) {
        const patch = patches[i];
        if (typeof patch !== "object" || patch === null) {
          errors.push(`revision.json_patch_rfc6902[${i}] must be an object`);
          continue;
        }

        const patchObj = patch as Record<string, unknown>;
        if (typeof patchObj.op !== "string") {
          errors.push(`revision.json_patch_rfc6902[${i}].op must be a string`);
        } else if (!["add", "remove", "replace", "move", "copy", "test"].includes(patchObj.op)) {
          errors.push(`revision.json_patch_rfc6902[${i}].op must be one of: add, remove, replace, move, copy, test`);
        }

        if (typeof patchObj.path !== "string") {
          errors.push(`revision.json_patch_rfc6902[${i}].path must be a string`);
        }

        // Validate operation-specific fields
        if (["add", "replace", "test"].includes(patchObj.op as string)) {
          if (!("value" in patchObj)) {
            errors.push(`revision.json_patch_rfc6902[${i}] must have 'value' field for ${patchObj.op} operation`);
          }
        }

        if (["move", "copy"].includes(patchObj.op as string)) {
          if (typeof patchObj.from !== "string") {
            errors.push(`revision.json_patch_rfc6902[${i}] must have 'from' field for ${patchObj.op} operation`);
          }
        }
      }
    }
  }

  return {
    ok: errors.length === 0,
    errors
  };
}

/**
 * Verify revision chain across multiple rounds in a debate output.
 * Checks that patches correctly transform positions between rounds.
 */
export function verifyDebateRoundChain(rounds: Array<{
  round_number: number;
  round_type: string;
  outputs: Array<{ stance_id: string; output_type: string; output: unknown }>;
  patches?: Array<{ op: string; path: string; value?: unknown; from?: string }>;
}>): { ok: boolean; errors: string[] } {
  const errors: string[] = [];

  // Group outputs by round type
  const positionRounds = rounds.filter((r) => r.round_type === "position_generation" || r.round_type === "revision");
  
  for (let i = 1; i < positionRounds.length; i++) {
    const prevRound = positionRounds[i - 1];
    const currRound = positionRounds[i];
    if (prevRound === undefined || currRound === undefined) continue;

    const prevDoc = buildPositionsDocument(prevRound.outputs);
    const currDoc = buildPositionsDocument(currRound.outputs);

    // Enforce that revision rounds carry an RFC6902 patch list (may be empty if no changes).
    if (!currRound.patches) {
      errors.push(`Round ${currRound.round_number} is a revision round but is missing patches[]`);
      continue;
    }

    // Validate patch structure and that paths target the canonical document shape.
    const patches = currRound.patches as Array<{ op: string; path: string; value?: unknown; from?: string }>;
    for (let p = 0; p < patches.length; p++) {
      const patch = patches[p];
      if (typeof patch !== "object" || patch === null) {
        errors.push(`Round ${currRound.round_number} patches[${p}] must be an object`);
        continue;
      }
      if (typeof patch.op !== "string" || typeof patch.path !== "string") {
        errors.push(`Round ${currRound.round_number} patches[${p}] must include op and path`);
        continue;
      }
      if (!patch.path.startsWith("/positions/")) {
        errors.push(`Round ${currRound.round_number} patch path must start with /positions/: ${patch.path}`);
      }
    }

    // Apply patch to previous doc and compare (JCS) to current doc for deterministic verification.
    try {
      const prevClone = JSON.parse(jcs(prevDoc)) as unknown;
      const applied = applyRfc6902(prevClone, patches);

      const appliedJcs = jcs(applied);
      const currJcs = jcs(currDoc);
      if (appliedJcs !== currJcs) {
        errors.push(
          `Round ${currRound.round_number} patches do not transform previous round into current round positions document`
        );
      }
    } catch (err) {
      errors.push(
        `Round ${currRound.round_number} patch application failed: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  return {
    ok: errors.length === 0,
    errors
  };
}

function buildPositionsDocument(outputs: Array<{ stance_id: string; output_type: string; output: unknown }>): {
  positions: Record<string, unknown>;
} {
  const entries = outputs
    .filter((o) => o.output_type === "position" || o.output_type === "revision")
    .map((o) => [o.stance_id, o.output] as const)
    .sort((a, b) => a[0].localeCompare(b[0]));

  const positions: Record<string, unknown> = {};
  for (const [stanceId, position] of entries) {
    positions[stanceId] = position;
  }
  return { positions };
}

type Rfc6902Op = { op: string; path: string; value?: unknown; from?: string };

/**
 * Minimal, strict RFC6902 patch applicator.
 *
 * Supported ops: add, remove, replace.
 * We intentionally do NOT support move/copy/test in v0.1.x verifier to keep the
 * implementation small and deterministic. Debate-engine currently emits add/remove/replace.
 */
function applyRfc6902(document: unknown, patches: Rfc6902Op[]): unknown {
  const doc = document as any;
  for (const patch of patches) {
    if (!patch || typeof patch !== "object") {
      throw new Error("Invalid patch: expected object");
    }
    const op = patch.op;
    const path = patch.path;
    if (typeof op !== "string" || typeof path !== "string" || !path.startsWith("/")) {
      throw new Error(`Invalid patch fields: op=${String(op)} path=${String(path)}`);
    }

    if (op === "add") {
      setByJsonPointer(doc, path, patch.value, /*create*/ true);
    } else if (op === "replace") {
      setByJsonPointer(doc, path, patch.value, /*create*/ false);
    } else if (op === "remove") {
      removeByJsonPointer(doc, path);
    } else {
      throw new Error(`Unsupported RFC6902 op in verifier: ${op}`);
    }
  }
  return doc;
}

function decodeJsonPointerToken(token: string): string {
  // RFC6901 decoding
  return token.replace(/~1/g, "/").replace(/~0/g, "~");
}

function splitJsonPointer(path: string): string[] {
  if (path === "/") return [];
  return path
    .slice(1)
    .split("/")
    .map(decodeJsonPointerToken);
}

function setByJsonPointer(root: any, path: string, value: unknown, create: boolean): void {
  const parts = splitJsonPointer(path);
  if (parts.length === 0) {
    throw new Error("Refusing to replace document root via patch");
  }

  let cur = root;
  for (let i = 0; i < parts.length - 1; i++) {
    const key = parts[i];
    if (key === undefined) throw new Error(`Invalid path segment at index ${i}: ${path}`);
    if (cur[key] === undefined) {
      if (!create) {
        throw new Error(`Path does not exist for replace: ${path}`);
      }
      cur[key] = {};
    }
    if (typeof cur[key] !== "object" || cur[key] === null) {
      throw new Error(`Non-object encountered while walking pointer: ${path}`);
    }
    cur = cur[key];
  }

  const leaf = parts[parts.length - 1];
  if (leaf === undefined) throw new Error(`Invalid path (empty leaf): ${path}`);
  if (!create && !(leaf in cur)) {
    throw new Error(`Path does not exist for replace: ${path}`);
  }
  cur[leaf] = value;
}

function removeByJsonPointer(root: any, path: string): void {
  const parts = splitJsonPointer(path);
  if (parts.length === 0) {
    throw new Error("Refusing to remove document root via patch");
  }
  let cur = root;
  for (let i = 0; i < parts.length - 1; i++) {
    const key = parts[i];
    if (key === undefined) throw new Error(`Invalid path segment at index ${i}: ${path}`);
    if (cur[key] === undefined) {
      throw new Error(`Path does not exist for remove: ${path}`);
    }
    cur = cur[key];
    if (typeof cur !== "object" || cur === null) {
      throw new Error(`Non-object encountered while walking pointer: ${path}`);
    }
  }
  const leaf = parts[parts.length - 1];
  if (leaf === undefined) throw new Error(`Invalid path (empty leaf): ${path}`);
  if (!(leaf in cur)) {
    throw new Error(`Path does not exist for remove: ${path}`);
  }
  delete cur[leaf];
}
