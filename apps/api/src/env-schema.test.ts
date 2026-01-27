/**
 * Unit tests for API environment schema.
 */

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { validateEnv, getEnvMode } from "@trident/common";
import { API_ENV_SCHEMA } from "./env-schema.js";

describe("API_ENV_SCHEMA", () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  describe("production mode", () => {
    beforeEach(() => {
      process.env.NODE_ENV = "production";
    });

    it("requires DATABASE_URL", () => {
      delete process.env.DATABASE_URL;
      const result = validateEnv(API_ENV_SCHEMA);
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.name === "DATABASE_URL")).toBe(true);
    });

    it("requires ALLOWED_ORIGINS", () => {
      process.env.DATABASE_URL = "postgresql://user:pass@localhost:5432/db";
      delete process.env.ALLOWED_ORIGINS;
      const result = validateEnv(API_ENV_SCHEMA);
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.name === "ALLOWED_ORIGINS")).toBe(true);
    });

    it("requires AUTH_TOKENS when AUTH_ENABLED=true", () => {
      process.env.DATABASE_URL = "postgresql://user:pass@localhost:5432/db";
      process.env.ALLOWED_ORIGINS = "https://example.com";
      process.env.AUTH_ENABLED = "true";
      delete process.env.AUTH_TOKENS;
      const result = validateEnv(API_ENV_SCHEMA);
      expect(result.valid).toBe(false);
      const authTokensError = result.errors.find((e) => e.name === "AUTH_TOKENS");
      expect(authTokensError).toBeDefined();
      expect(authTokensError?.message).toContain("AUTH_ENABLED=true");
    });

    it("validates AUTH_TOKENS format when AUTH_ENABLED=true", () => {
      process.env.DATABASE_URL = "postgresql://user:pass@localhost:5432/db";
      process.env.ALLOWED_ORIGINS = "https://example.com";
      process.env.AUTH_ENABLED = "true";
      process.env.AUTH_TOKENS = ""; // Empty string
      const result = validateEnv(API_ENV_SCHEMA);
      expect(result.valid).toBe(false);
      const authTokensError = result.errors.find((e) => e.name === "AUTH_TOKENS");
      expect(authTokensError).toBeDefined();
    });

    it("does not require AUTH_TOKENS when AUTH_ENABLED=false", () => {
      process.env.DATABASE_URL = "postgresql://user:pass@localhost:5432/db";
      process.env.ALLOWED_ORIGINS = "https://example.com";
      process.env.AUTH_ENABLED = "false";
      delete process.env.AUTH_TOKENS;
      const result = validateEnv(API_ENV_SCHEMA);
      expect(result.valid).toBe(true);
    });

    it("validates DATABASE_URL format", () => {
      process.env.DATABASE_URL = "not-a-url";
      process.env.ALLOWED_ORIGINS = "https://example.com";
      const result = validateEnv(API_ENV_SCHEMA);
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.name === "DATABASE_URL" && e.message.includes("URL"))).toBe(true);
    });

    it("rejects dev keys in production", () => {
      process.env.DATABASE_URL = "postgresql://user:pass@localhost:5432/db";
      process.env.ALLOWED_ORIGINS = "https://example.com";
      process.env.OPENAI_API_KEY = "dev_something";
      const result = validateEnv(API_ENV_SCHEMA);
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.name === "OPENAI_API_KEY" && e.message.includes("dev key"))).toBe(true);
    });

    it("passes with all required vars set", () => {
      process.env.DATABASE_URL = "postgresql://user:pass@localhost:5432/db";
      process.env.ALLOWED_ORIGINS = "https://example.com";
      const result = validateEnv(API_ENV_SCHEMA);
      expect(result.valid).toBe(true);
    });

    it("aggregates multiple errors", () => {
      delete process.env.DATABASE_URL;
      delete process.env.ALLOWED_ORIGINS;
      const result = validateEnv(API_ENV_SCHEMA);
      expect(result.valid).toBe(false);
      expect(result.errors.length).toBeGreaterThanOrEqual(2);
      expect(result.errors.some((e) => e.name === "DATABASE_URL")).toBe(true);
      expect(result.errors.some((e) => e.name === "ALLOWED_ORIGINS")).toBe(true);
    });
  });

  describe("development mode", () => {
    beforeEach(() => {
      process.env.NODE_ENV = "development";
    });

    it("requires DATABASE_URL", () => {
      delete process.env.DATABASE_URL;
      const result = validateEnv(API_ENV_SCHEMA);
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.name === "DATABASE_URL")).toBe(true);
    });

    it("does not require ALLOWED_ORIGINS", () => {
      process.env.DATABASE_URL = "postgresql://user:pass@localhost:5432/db";
      delete process.env.ALLOWED_ORIGINS;
      const result = validateEnv(API_ENV_SCHEMA);
      expect(result.valid).toBe(true);
    });

    it("allows dev keys", () => {
      process.env.DATABASE_URL = "postgresql://user:pass@localhost:5432/db";
      process.env.OPENAI_API_KEY = "dev_something";
      const result = validateEnv(API_ENV_SCHEMA);
      expect(result.valid).toBe(true);
    });
  });
});
