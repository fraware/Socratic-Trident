/**
 * Environment variable schema for Ledger service.
 * Defines required variables by mode (dev vs prod).
 */

import type { EnvVarSchema } from "@trident/common";

/**
 * Environment variable schema for Ledger service.
 */
export const LEDGER_ENV_SCHEMA: EnvVarSchema[] = [
  // Production-only requirements
  {
    name: "LEDGER_PUBKEY_ED25519",
    type: "base64url",
    requiredIn: ["production"],
    rejectDevMarkers: true,
    description: "Ed25519 public key for signing STH (base64url-encoded). Generate using: ./infra/scripts/gen_keys_ed25519.sh"
  },
  {
    name: "LEDGER_SECRETKEY_ED25519",
    type: "base64url",
    requiredIn: ["production"],
    rejectDevMarkers: true,
    description: "Ed25519 secret key for signing STH (base64url-encoded). Generate using: ./infra/scripts/gen_keys_ed25519.sh"
  },
  {
    name: "ALLOWED_ORIGINS",
    type: "comma-separated",
    requiredIn: ["production"],
    description: "Comma-separated list of allowed CORS origins (e.g., https://yourdomain.com)"
  },

  // Optional with defaults
  {
    name: "PORT",
    type: "number",
    requiredIn: [],
    default: "4001",
    description: "Ledger server port"
  },
  {
    name: "LEDGER_PORT",
    type: "number",
    requiredIn: [],
    default: "4001",
    description: "Ledger server port (alternative to PORT)"
  },
  {
    name: "TRIDENT_LEDGER_BASE_URL",
    type: "url",
    requiredIn: [],
    default: "http://localhost:4001",
    description: "Public Ledger base URL"
  },
  {
    name: "LEDGER_LOG_PATH",
    type: "string",
    requiredIn: [],
    default: "data/log.jsonl",
    description: "Path to ledger log file (JSONL format)"
  }
];
