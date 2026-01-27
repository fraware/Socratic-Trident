/**
 * Unit tests for Ledger environment schema.
 */

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { validateEnv } from "@trident/common";
import { LEDGER_ENV_SCHEMA } from "./env-schema.js";

describe("LEDGER_ENV_SCHEMA", () => {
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

    it("requires LEDGER_PUBKEY_ED25519", () => {
      delete process.env.LEDGER_PUBKEY_ED25519;
      delete process.env.LEDGER_SECRETKEY_ED25519;
      delete process.env.ALLOWED_ORIGINS;
      const result = validateEnv(LEDGER_ENV_SCHEMA);
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.name === "LEDGER_PUBKEY_ED25519")).toBe(true);
    });

    it("requires LEDGER_SECRETKEY_ED25519", () => {
      process.env.LEDGER_PUBKEY_ED25519 = "AbCdEfGhIjKlMnOpQrStUvWxYz1234567890";
      delete process.env.LEDGER_SECRETKEY_ED25519;
      delete process.env.ALLOWED_ORIGINS;
      const result = validateEnv(LEDGER_ENV_SCHEMA);
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.name === "LEDGER_SECRETKEY_ED25519")).toBe(true);
    });

    it("requires ALLOWED_ORIGINS", () => {
      process.env.LEDGER_PUBKEY_ED25519 = "AbCdEfGhIjKlMnOpQrStUvWxYz1234567890";
      process.env.LEDGER_SECRETKEY_ED25519 = "XyZaBcDeFgHiJkLmNoPqRsTuVwXyZ1234567890";
      delete process.env.ALLOWED_ORIGINS;
      const result = validateEnv(LEDGER_ENV_SCHEMA);
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.name === "ALLOWED_ORIGINS")).toBe(true);
    });

    it("validates base64url format for keys", () => {
      process.env.LEDGER_PUBKEY_ED25519 = "invalid+key="; // Contains + and =
      process.env.LEDGER_SECRETKEY_ED25519 = "XyZaBcDeFgHiJkLmNoPqRsTuVwXyZ1234567890";
      process.env.ALLOWED_ORIGINS = "https://example.com";
      const result = validateEnv(LEDGER_ENV_SCHEMA);
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.name === "LEDGER_PUBKEY_ED25519" && e.message.includes("base64url"))).toBe(true);
    });

    it("rejects dev keys in production", () => {
      process.env.LEDGER_PUBKEY_ED25519 = "dev_something";
      process.env.LEDGER_SECRETKEY_ED25519 = "XyZaBcDeFgHiJkLmNoPqRsTuVwXyZ1234567890";
      process.env.ALLOWED_ORIGINS = "https://example.com";
      const result = validateEnv(LEDGER_ENV_SCHEMA);
      expect(result.valid).toBe(false);
      expect(result.errors.some((e) => e.name === "LEDGER_PUBKEY_ED25519" && e.message.includes("dev key"))).toBe(true);
    });

    it("passes with all required vars set", () => {
      process.env.LEDGER_PUBKEY_ED25519 = "AbCdEfGhIjKlMnOpQrStUvWxYz1234567890";
      process.env.LEDGER_SECRETKEY_ED25519 = "XyZaBcDeFgHiJkLmNoPqRsTuVwXyZ1234567890";
      process.env.ALLOWED_ORIGINS = "https://example.com";
      const result = validateEnv(LEDGER_ENV_SCHEMA);
      expect(result.valid).toBe(true);
    });

    it("aggregates multiple errors", () => {
      delete process.env.LEDGER_PUBKEY_ED25519;
      delete process.env.LEDGER_SECRETKEY_ED25519;
      delete process.env.ALLOWED_ORIGINS;
      const result = validateEnv(LEDGER_ENV_SCHEMA);
      expect(result.valid).toBe(false);
      expect(result.errors.length).toBe(3);
      expect(result.errors.some((e) => e.name === "LEDGER_PUBKEY_ED25519")).toBe(true);
      expect(result.errors.some((e) => e.name === "LEDGER_SECRETKEY_ED25519")).toBe(true);
      expect(result.errors.some((e) => e.name === "ALLOWED_ORIGINS")).toBe(true);
    });
  });

  describe("development mode", () => {
    beforeEach(() => {
      process.env.NODE_ENV = "development";
    });

    it("does not require ledger keys", () => {
      delete process.env.LEDGER_PUBKEY_ED25519;
      delete process.env.LEDGER_SECRETKEY_ED25519;
      delete process.env.ALLOWED_ORIGINS;
      const result = validateEnv(LEDGER_ENV_SCHEMA);
      expect(result.valid).toBe(true);
    });

    it("allows dev keys", () => {
      process.env.LEDGER_PUBKEY_ED25519 = "dev_something";
      process.env.LEDGER_SECRETKEY_ED25519 = "test_something";
      const result = validateEnv(LEDGER_ENV_SCHEMA);
      expect(result.valid).toBe(true);
    });
  });
});
