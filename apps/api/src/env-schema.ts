/**
 * Environment variable schema for API service.
 * Defines required variables by mode (dev vs prod).
 */

import type { EnvVarSchema } from "@trident/common";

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
    default: "false",
    description: "Use real model providers (requires API keys)"
  },
  {
    name: "MODEL_PROVIDER",
    type: "string",
    requiredIn: [],
    default: "stub",
    description: "Model provider (stub, openai, anthropic)"
  },
  {
    name: "MODEL_NAME",
    type: "string",
    requiredIn: [],
    default: "stub-model",
    description: "Model name"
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
  }
];
