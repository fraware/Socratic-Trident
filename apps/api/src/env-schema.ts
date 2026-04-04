/**
 * Environment variable schema for API service.
 * Defines required variables by mode (dev vs prod).
 */

import type { EnvVarSchema } from "@trident/common";
import { DEFAULT_MODEL_PROVIDER, DEFAULT_PRIME_INTELLECT_MODEL } from "@trident/model-providers";

/**
 * Environment variable schema for API service.
 */
export const API_ENV_SCHEMA: EnvVarSchema[] = [
  // Always required
  {
    name: "DATABASE_URL",
    type: "url",
    requiredIn: ["development", "test", "production"],
    description: "PostgreSQL connection URL (e.g., postgresql://user:pass@host:5432/db)"
  },

  // Production-only requirements
  {
    name: "ALLOWED_ORIGINS",
    type: "comma-separated",
    requiredIn: ["production"],
    description: "Comma-separated list of allowed CORS origins (e.g., https://yourdomain.com)"
  },

  // Conditional: required if AUTH_ENABLED=true
  {
    name: "AUTH_TOKENS",
    type: "comma-separated",
    requiredIn: [], // Conditionally required - validated via custom function
    validate: (value) => {
      // Check if AUTH_ENABLED is true
      const authEnabled = process.env.AUTH_ENABLED === "true";
      if (authEnabled) {
        if (!value || value.trim() === "") {
          return "is required when AUTH_ENABLED=true but not set";
        }
        const tokens = value.split(",").map((s) => s.trim()).filter((s) => s.length > 0);
        if (tokens.length === 0) {
          return "must contain at least one token when AUTH_ENABLED=true";
        }
      }
      return null;
    },
    description: "Comma-separated list of Bearer tokens (required if AUTH_ENABLED=true)"
  },

  // Optional with defaults
  {
    name: "PORT",
    type: "number",
    requiredIn: [],
    default: "4000",
    description: "API server port"
  },
  {
    name: "TRIDENT_API_BASE_URL",
    type: "url",
    requiredIn: [],
    default: "http://localhost:4000",
    description: "Public API base URL"
  },
  {
    name: "TRIDENT_LEDGER_BASE_URL",
    type: "url",
    requiredIn: [],
    default: "http://localhost:4001",
    description: "Ledger service base URL"
  },
  {
    name: "AUTH_ENABLED",
    type: "boolean",
    requiredIn: [],
    default: "false",
    description: "Enable Bearer token authentication"
  },
  {
    name: "RATE_LIMIT_ENABLED",
    type: "boolean",
    requiredIn: [],
    default: "true",
    description: "Enable rate limiting"
  },
  {
    name: "RATE_LIMIT_MAX_REQUESTS",
    type: "number",
    requiredIn: [],
    default: "100",
    description: "Maximum requests per rate limit window"
  },
  {
    name: "RATE_LIMIT_WINDOW_MS",
    type: "number",
    requiredIn: [],
    default: "60000",
    description: "Rate limit window in milliseconds"
  },
  {
    name: "USE_DEBATE_ENGINE",
    type: "boolean",
    requiredIn: [],
    default: "false",
    description: "Enable debate engine"
  },
  {
    name: "USE_REAL_MODELS",
    type: "boolean",
    requiredIn: [],
    default: "true",
    description: "Use real model providers by default (set false to force stub mode)"
  },
  {
    name: "TRIDENT_LIVE_FAST_MODE",
    type: "boolean",
    requiredIn: [],
    description:
      "When true, applies live-integration speed defaults at API bootstrap (deterministic judge, fewer retries, lower timeouts/budgets)"
  },
  {
    name: "INTEGRATION_PRIME_MODEL",
    type: "string",
    requiredIn: [],
    description:
      "Optional model override applied when TRIDENT_LIVE_FAST_MODE=true (e.g. faster Prime model for broad suites while keeping GPT-5 canaries)"
  },
  {
    name: "MODEL_PROVIDER",
    type: "string",
    requiredIn: [],
    default: DEFAULT_MODEL_PROVIDER,
    description: "Model provider (stub, openai, anthropic, prime_intellect)"
  },
  {
    name: "MODEL_NAME",
    type: "string",
    requiredIn: [],
    default: DEFAULT_PRIME_INTELLECT_MODEL,
    description:
      "Model id (e.g. claude-sonnet-4-6 for Anthropic, gpt-5 for OpenAI, openai/gpt-5 on Prime; defaults per MODEL_PROVIDER when unset)"
  },
  {
    name: "INQUIRY_MODEL",
    type: "string",
    requiredIn: [],
    description: "Optional model override specifically for inquiry question generation"
  },
  {
    name: "INQUIRY_TIMEOUT_MS",
    type: "number",
    requiredIn: [],
    default: "60000",
    description: "Inquiry generation timeout in ms"
  },
  {
    name: "INQUIRY_BUDGET_MS",
    type: "number",
    requiredIn: [],
    default: "480000",
    description:
      "API-side inquiry LLM budget in ms before fallback/retry (default 8m; align UI inquiryTimeoutMs / VITE_INQUIRY_TIMEOUT_MS)"
  },
  {
    name: "INQUIRY_PRIME_RETRY_BUDGET_MS",
    type: "number",
    requiredIn: [],
    default: "480000",
    description:
      "When MODEL_PROVIDER=prime_intellect and the first inquiry attempt falls back, retry once with at least this timeout (ms), capped by INQUIRY_PRIME_RETRY_CAP_MS"
  },
  {
    name: "INQUIRY_PRIME_RETRY_CAP_MS",
    type: "number",
    requiredIn: [],
    default: "900000",
    description:
      "Upper bound (ms) for the Prime inquiry retry timeout after first failure (default 15m)"
  },
  {
    name: "INQUIRY_ALLOW_PROVIDER_FALLBACK",
    type: "boolean",
    requiredIn: [],
    description:
      "When true, after Prime Intellect + extended retry still fall back, try Anthropic/OpenAI if API keys are set. Default false to avoid noisy 401s when only Prime is configured"
  },
  {
    name: "DEBATE_TIME_BUDGET_MS",
    type: "number",
    requiredIn: [],
    description:
      "Wall-clock budget for runDebate (ms). When unset, bundle.ts uses max(1800000, numStances*550000+450000) for prime_intellect (~30m floor + stance scaling for slow GPT-5-class runs), else 60000 (non-fast mode). Override if you need tighter caps."
  },
  {
    name: "SYNTHESIS_OVERRUN_ALLOWANCE_MS",
    type: "number",
    requiredIn: [],
    description:
      "When wall budget is exhausted after positions but synthesis has not run, grant this many ms for synthesis only (default 240000, max 1800000). Prevents silent deterministic synthesis when DEBATE_TIME_BUDGET_MS is too low."
  },
  {
    name: "JUDGE_TIMEOUT_MS",
    type: "number",
    requiredIn: [],
    description:
      "Timeout for judge generateJSON (ms). Defaults to min(45000, PRIME_INTELLECT_TIMEOUT_MS) for prime_intellect, else 90000."
  },
  {
    name: "JUDGE_USE_LLM",
    type: "boolean",
    requiredIn: [],
    description:
      "When false, skip judge LLM calls and use deterministic scoring only (useful for fast live integration runs)"
  },
  {
    name: "PRIME_INTELLECT_POSITION_TIMEOUT_MS",
    type: "number",
    requiredIn: [],
    default: "240000",
    description:
      "Debate-engine per-position timeout (ms) for Prime Intellect structured generation (default 240000 when unset in engine). Logs: [DEBATE_ENGINE] Model call failed … timeout"
  },
  {
    name: "DEBATE_POSITION_TIMEOUT_MS",
    type: "number",
    requiredIn: [],
    description:
      "Debate-engine per-position timeout (ms) for non-Prime providers (Anthropic/OpenAI). Default 120000 in engine when unset (was 50s hardcoded). Raise with DEBATE_TIME_BUDGET_MS for slow models."
  },
  {
    name: "PRIME_INTELLECT_POSITION_REPAIR_TIMEOUT_MS",
    type: "number",
    requiredIn: [],
    description:
      "Debate-engine timeout (ms) for Prime schema-repair generateText during position validation (default: align with position call, floor 90s, cap 300s). Raise if INSUFFICIENT_POSITIONS traces show validation/repair timeouts."
  },
  {
    name: "PRIME_INTELLECT_POSITION_USE_JSON_SCHEMA",
    type: "boolean",
    requiredIn: [],
    description:
      "When true, debate position calls use Prime json_schema response_format (large schema). Default false uses json_object only — better compatibility with many gateways (openai/gpt-5 on Prime)."
  },
  {
    name: "PRIME_INTELLECT_POSITION_TEMPERATURE",
    type: "number",
    requiredIn: [],
    description:
      "Temperature for debate position generateJSON on Prime (default falls back to PRIME_INTELLECT_TEMPERATURE then 0.2). Lower values reduce JSON format drift."
  },
  {
    name: "PRIME_INTELLECT_POSITION_FALLBACK_MODEL",
    type: "string",
    requiredIn: [],
    description:
      "Optional alternate Prime model id for one retry when primary position generateJSON fails (skipped on refusal). Empty/unset disables."
  },
  {
    name: "PRIME_INTELLECT_DUAL_POSITIONS_BATCH",
    type: "boolean",
    requiredIn: [],
    default: "true",
    description:
      "When true (default), default two-stance debates (PROPONENT+DEVILS_ADVOCATE) on Prime use one generateJSON envelope: optional working_notes + positions[2]. Improves reliability vs two sequential calls. Set false to force legacy per-stance calls."
  },
  {
    name: "PRIME_INTELLECT_DUAL_POSITION_JSON_MAX_TOKENS",
    type: "number",
    requiredIn: [],
    description:
      "Max output tokens for the dual-position batch call (default: 2× PRIME_INTELLECT_POSITION_JSON_MAX_TOKENS, capped at 65536). Raise if batch responses truncate."
  },
  {
    name: "PRIME_INTELLECT_DUAL_POSITION_TIMEOUT_MS",
    type: "number",
    requiredIn: [],
    description:
      "Wall timeout (ms) for the dual-position batch call when set and ≥5000; otherwise ~2× PRIME_INTELLECT_POSITION_TIMEOUT_MS capped by remaining debate generation budget."
  },
  {
    name: "PRIME_INTELLECT_REPAIR_MODEL",
    type: "string",
    requiredIn: [],
    description:
      "Optional Prime model id for schema-repair generateText calls only (defaults to stance model)."
  },
  {
    name: "PRIME_INTELLECT_TRUNCATION_RETRY",
    type: "boolean",
    requiredIn: [],
    description:
      "When true (default), json_object-only position responses with finish_reason=length retry once with higher max_tokens (see POSITION_TRUNCATION_RETRY_* caps)."
  },
  {
    name: "PRIME_INTELLECT_POSITION_TRUNCATION_RETRY_EXTRA_TOKENS",
    type: "number",
    requiredIn: [],
    description:
      "Extra max_tokens added on json_object truncation retry for positions (default 6144)."
  },
  {
    name: "PRIME_INTELLECT_POSITION_TRUNCATION_RETRY_MAX_TOKENS",
    type: "number",
    requiredIn: [],
    description:
      "Ceiling for max_tokens after truncation retry (default 65536)."
  },
  {
    name: "FAST_MODE",
    type: "boolean",
    requiredIn: [],
    default: "false",
    description: "Enable low-latency fast mode debate orchestration"
  },
  {
    name: "ALLOW_MODEL_FALLBACK",
    type: "boolean",
    requiredIn: [],
    description:
      "Debate engine: set true to inject placeholder stance outputs when position generation fails. If stances succeed but synthesis fails, the engine still completes using deterministic synthesis from those stances (no flag). Logs when stance placeholders are used: MODEL_FALLBACK …"
  },

  // Optional API keys (reject dev markers in production)
  {
    name: "OPENAI_API_KEY",
    type: "string",
    requiredIn: [],
    rejectDevMarkers: true,
    description: "OpenAI API key (optional, reject dev_ prefix in production)"
  },
  {
    name: "ANTHROPIC_API_KEY",
    type: "string",
    requiredIn: [],
    rejectDevMarkers: true,
    description: "Anthropic API key (optional, reject dev_ prefix in production)"
  },
  {
    name: "TAVILY_API_KEY",
    type: "string",
    requiredIn: [],
    rejectDevMarkers: true,
    description: "Tavily Search API key (optional, reject dev_ prefix in production)"
  },
  {
    name: "PRIME_INTELLECT_API_KEY",
    type: "string",
    requiredIn: [],
    rejectDevMarkers: true,
    description:
      "Prime Intellect API key (required when MODEL_PROVIDER=prime_intellect and USE_REAL_MODELS is not false)"
  },
  {
    name: "PRIME_INTELLECT_BASE_URL",
    type: "url",
    requiredIn: [],
    default: "https://api.pinference.ai/api/v1",
    description: "Prime Intellect base URL"
  },
  {
    name: "PRIME_INTELLECT_TEAM_ID",
    type: "string",
    requiredIn: [],
    description: "Optional Prime team ID for team-billed requests (X-Prime-Team-ID)"
  },
  {
    name: "PRIME_INTELLECT_MODEL",
    type: "string",
    requiredIn: [],
    default: "openai/gpt-5",
    description: "Prime Intellect model identifier"
  },
  {
    name: "PRIME_INTELLECT_TIMEOUT_MS",
    type: "number",
    requiredIn: [],
    default: "120000",
    description: "Prime Intellect per-call timeout in ms"
  },
  {
    name: "SYNTHESIS_TIMEOUT_MS",
    type: "number",
    requiredIn: [],
    description:
      "Debate synthesis generateJSON/text timeout cap in ms (default 180000 non–fast_mode, 8000 fast_mode). Capped by min(SYNTHESIS_TIMEOUT_MS, ~38% of DEBATE_TIME_BUDGET_MS, 10800000)."
  },
  {
    name: "PRIME_INTELLECT_SYNTHESIS_MAX_TOKENS",
    type: "number",
    requiredIn: [],
    description:
      "Max output tokens for debate synthesis generateJSON on Prime (default 4096). Uses json_object mode with automatic truncation retry; increase if synthesis JSON is cut off (finish_reason=length)."
  },
  {
    name: "PRIME_INTELLECT_SYNTHESIS_TEXT_MAX_TOKENS",
    type: "number",
    requiredIn: [],
    description:
      "Max output tokens for synthesis text fallback (json_mode) on Prime after structured attempts fail (default 4096)."
  },
  {
    name: "PRIME_INTELLECT_SYNTHESIS_USE_JSON_SCHEMA",
    type: "boolean",
    requiredIn: [],
    description:
      "When true, Prime synthesis uses response_format json_schema instead of json_object (default false). json_object avoids empty/truncated schema responses on some gateways and enables token bump retry on length."
  },
  {
    name: "PRIME_INTELLECT_MAX_RETRIES",
    type: "number",
    requiredIn: [],
    default: "1",
    description: "Prime Intellect max retry attempts"
  },
  {
    name: "PRIME_INTELLECT_MAX_TOKENS",
    type: "number",
    requiredIn: [],
    description:
      "Optional Prime Intellect max output tokens (generateText default when explicitly set). Leave unset for provider-side defaults."
  },
  {
    name: "PRIME_INTELLECT_JSON_MAX_TOKENS",
    type: "number",
    requiredIn: [],
    description:
      "Optional Prime Intellect max output tokens for generateJSON (structured positions, judge). Leave unset for provider-side defaults."
  },
  {
    name: "PRIME_INTELLECT_REPAIR_MAX_TOKENS",
    type: "number",
    requiredIn: [],
    description:
      "Max tokens for schema-repair generateText calls on Prime (positions/synthesis). Defaults to PRIME_INTELLECT_POSITION_TEXT_MAX_TOKENS or 4096; avoid low values that truncate JSON."
  },
  {
    name: "PRIME_INTELLECT_INCLUDE_USAGE",
    type: "boolean",
    requiredIn: [],
    default: "true",
    description:
      "When true, include Prime usage metadata request payload (usage.include=true) for token/cost visibility"
  },
  {
    name: "PRIME_INTELLECT_TEMPERATURE",
    type: "number",
    requiredIn: [],
    default: "0.2",
    description: "Prime Intellect temperature"
  },
  {
    name: "OBS_ALERT_5XX_WINDOW_COUNT",
    type: "number",
    requiredIn: [],
    description:
      "Min count of HTTP 5xx responses in a 5-minute sliding window before emitting ops.alert.candidate sustained_5xx (default 8)"
  },
  {
    name: "OBS_ALERT_DB_P1001_WINDOW_COUNT",
    type: "number",
    requiredIn: [],
    description:
      "Min Prisma P1001 events in 5m before ops.alert.candidate db_unreachable_p1001 (default 3)"
  },
  {
    name: "OBS_ALERT_PRIME_TIMEOUT_WINDOW_COUNT",
    type: "number",
    requiredIn: [],
    description:
      "Min Prime client timeouts in 5m before ops.alert.candidate prime_timeout_spike (default 6)"
  }
];
