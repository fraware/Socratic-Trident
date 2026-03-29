import type { HttpRouteKey } from "./metrics.js";

/**
 * Map raw URL path to a low-cardinality route key for metrics.
 */
export function inferHttpRouteKey(pathOnly: string): HttpRouteKey {
  if (/^\/v1\/sessions\/[^/]+\/debate\/run$/.test(pathOnly)) {
    return "debate_run";
  }
  if (/^\/v1\/sessions\/[^/]+\/inquiry\/questions$/.test(pathOnly)) {
    return "inquiry_questions";
  }
  if (/^\/v1\/sessions\/[^/]+\/inquiry\/answers$/.test(pathOnly)) {
    return "inquiry_answers";
  }
  if (/^\/v1\/sessions\/[^/]+\/debate\/status$/.test(pathOnly)) {
    return "debate_status";
  }
  return "other";
}
