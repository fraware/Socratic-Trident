/**
 * Unit tests for environment variable validation.
 */

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import {
  validateEnv,
  validateEnvOrThrow,
  formatValidationErrors,
  getEnvMode,
  type EnvVarSchema
} from "./env.js";

describe("env validation", () => {
  const originalEnv = process.env;
  const originalNodeEnv = process.env.NODE_ENV;

  beforeEach(() => {
    // Reset environment
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    process.env = originalEnv;
    if (originalNodeEnv) {
      process.env.NODE_ENV = originalNodeEnv;
    } else {
      delete process.env.NODE_ENV;
    }
  });

  describe("getEnvMode", () => {
    it("returns production when NODE_ENV=production", () => {
      process.env.NODE_ENV = "production";
      expect(getEnvMode()).toBe("production");
    });

    it("returns test when NODE_ENV=test", () => {
      process.env.NODE_ENV = "test";
      expect(getEnvMode()).toBe("test");
    });

    it("returns development when NODE_ENV=development", () => {
      process.env.NODE_ENV = "development";
      expect(getEnvMode()).toBe("development");
    });

    it("defaults to development when NODE_ENV is not set", () => {
      delete process.env.NODE_ENV;
      expect(getEnvMode()).toBe("development");
    });

    it("defaults to development when NODE_ENV is invalid", () => {
      process.env.NODE_ENV = "invalid";
      expect(getEnvMode()).toBe("development");
    });
  });

  describe("validateEnv", () => {
    it("passes when all required vars are set in production", () => {
      process.env.NODE_ENV = "production";
      const schema: EnvVarSchema[] = [
        {
          name: "REQUIRED_VAR",
          type: "string",
          requiredIn: ["production"]
        }
      ];
      process.env.REQUIRED_VAR = "value";

      const result = validateEnv(schema);
      expect(result.valid).toBe(true);
      expect(result.errors).toHaveLength(0);
    });

    it("fails when required var is missing in production", () => {
      process.env.NODE_ENV = "production";
      const schema: EnvVarSchema[] = [
        {
          name: "REQUIRED_VAR",
          type: "string",
          requiredIn: ["production"],
          description: "A required variable"
        }
      ];
      delete process.env.REQUIRED_VAR;

      const result = validateEnv(schema);
      expect(result.valid).toBe(false);
      expect(result.errors).toHaveLength(1);
      const firstError = result.errors[0];
      expect(firstError).toBeDefined();
      expect(firstError!.name).toBe("REQUIRED_VAR");
      expect(firstError!.message).toContain("required in production");
      expect(firstError!.description).toBe("A required variable");
    });

    it("allows missing vars in development when required only in production", () => {
      process.env.NODE_ENV = "development";
      const schema: EnvVarSchema[] = [
        {
          name: "REQUIRED_VAR",
          type: "string",
          requiredIn: ["production"]
        }
      ];
      delete process.env.REQUIRED_VAR;

      const result = validateEnv(schema);
      expect(result.valid).toBe(true);
      expect(result.errors).toHaveLength(0);
    });

    it("aggregates multiple errors", () => {
      process.env.NODE_ENV = "production";
      const schema: EnvVarSchema[] = [
        {
          name: "VAR1",
          type: "string",
          requiredIn: ["production"]
        },
        {
          name: "VAR2",
          type: "string",
          requiredIn: ["production"]
        },
        {
          name: "VAR3",
          type: "number",
          requiredIn: ["production"]
        }
      ];
      delete process.env.VAR1;
      delete process.env.VAR2;
      delete process.env.VAR3;

      const result = validateEnv(schema);
      expect(result.valid).toBe(false);
      expect(result.errors).toHaveLength(3);
      expect(result.errors.map((e) => e.name)).toEqual(["VAR1", "VAR2", "VAR3"]);
    });

    describe("type validation", () => {
      it("validates string type", () => {
        process.env.NODE_ENV = "production";
        const schema: EnvVarSchema[] = [
          {
            name: "STRING_VAR",
            type: "string",
            requiredIn: ["production"]
          }
        ];
        process.env.STRING_VAR = "valid string";

        const result = validateEnv(schema);
        expect(result.valid).toBe(true);
      });

      it("validates number type", () => {
        process.env.NODE_ENV = "production";
        const schema: EnvVarSchema[] = [
          {
            name: "NUMBER_VAR",
            type: "number",
            requiredIn: ["production"]
          }
        ];
        process.env.NUMBER_VAR = "123";

        const result = validateEnv(schema);
        expect(result.valid).toBe(true);
      });

      it("rejects invalid number", () => {
        process.env.NODE_ENV = "production";
        const schema: EnvVarSchema[] = [
          {
            name: "NUMBER_VAR",
            type: "number",
            requiredIn: ["production"]
          }
        ];
        process.env.NUMBER_VAR = "not-a-number";

        const result = validateEnv(schema);
        expect(result.valid).toBe(false);
        const firstError = result.errors[0];
        expect(firstError).toBeDefined();
        expect(firstError!.message).toContain("must be a number");
      });

      it("validates boolean type", () => {
        process.env.NODE_ENV = "production";
        const schema: EnvVarSchema[] = [
          {
            name: "BOOL_VAR",
            type: "boolean",
            requiredIn: ["production"]
          }
        ];
        process.env.BOOL_VAR = "true";

        const result = validateEnv(schema);
        expect(result.valid).toBe(true);
      });

      it("rejects invalid boolean", () => {
        process.env.NODE_ENV = "production";
        const schema: EnvVarSchema[] = [
          {
            name: "BOOL_VAR",
            type: "boolean",
            requiredIn: ["production"]
          }
        ];
        process.env.BOOL_VAR = "yes";

        const result = validateEnv(schema);
        expect(result.valid).toBe(false);
        const firstError = result.errors[0];
        expect(firstError).toBeDefined();
        expect(firstError!.message).toContain('must be "true" or "false"');
      });

      it("validates URL type", () => {
        process.env.NODE_ENV = "production";
        const schema: EnvVarSchema[] = [
          {
            name: "URL_VAR",
            type: "url",
            requiredIn: ["production"]
          }
        ];
        process.env.URL_VAR = "https://example.com";

        const result = validateEnv(schema);
        expect(result.valid).toBe(true);
      });

      it("rejects invalid URL", () => {
        process.env.NODE_ENV = "production";
        const schema: EnvVarSchema[] = [
          {
            name: "URL_VAR",
            type: "url",
            requiredIn: ["production"]
          }
        ];
        process.env.URL_VAR = "not-a-url";

        const result = validateEnv(schema);
        expect(result.valid).toBe(false);
        const firstError = result.errors[0];
        expect(firstError).toBeDefined();
        expect(firstError!.message).toContain("must be a valid URL");
      });

      it("validates base64url type", () => {
        process.env.NODE_ENV = "production";
        const schema: EnvVarSchema[] = [
          {
            name: "B64_VAR",
            type: "base64url",
            requiredIn: ["production"]
          }
        ];
        process.env.B64_VAR = "AbCdEfGhIjKlMnOpQrStUvWxYz1234567890";

        const result = validateEnv(schema);
        expect(result.valid).toBe(true);
      });

      it("rejects invalid base64url (contains padding)", () => {
        process.env.NODE_ENV = "production";
        const schema: EnvVarSchema[] = [
          {
            name: "B64_VAR",
            type: "base64url",
            requiredIn: ["production"]
          }
        ];
        process.env.B64_VAR = "AbCdEf="; // Contains padding

        const result = validateEnv(schema);
        expect(result.valid).toBe(false);
        const firstError = result.errors[0];
        expect(firstError).toBeDefined();
        expect(firstError!.message).toContain("base64url-encoded");
      });

      it("rejects invalid base64url (contains invalid chars)", () => {
        process.env.NODE_ENV = "production";
        const schema: EnvVarSchema[] = [
          {
            name: "B64_VAR",
            type: "base64url",
            requiredIn: ["production"]
          }
        ];
        process.env.B64_VAR = "AbCd+Ef"; // Contains +

        const result = validateEnv(schema);
        expect(result.valid).toBe(false);
        const firstError = result.errors[0];
        expect(firstError).toBeDefined();
        expect(firstError!.message).toContain("base64url-encoded");
      });

      it("validates comma-separated type", () => {
        process.env.NODE_ENV = "production";
        const schema: EnvVarSchema[] = [
          {
            name: "CS_VAR",
            type: "comma-separated",
            requiredIn: ["production"]
          }
        ];
        process.env.CS_VAR = "value1,value2,value3";

        const result = validateEnv(schema);
        expect(result.valid).toBe(true);
      });

      it("rejects empty comma-separated", () => {
        process.env.NODE_ENV = "production";
        const schema: EnvVarSchema[] = [
          {
            name: "CS_VAR",
            type: "comma-separated",
            requiredIn: ["production"]
          }
        ];
        process.env.CS_VAR = "";

        const result = validateEnv(schema);
        expect(result.valid).toBe(false);
        const firstError = result.errors[0];
        expect(firstError).toBeDefined();
        expect(firstError!.message).toContain("at least one comma-separated value");
      });
    });

    describe("dev key rejection", () => {
      it("rejects dev_ prefix in production", () => {
        process.env.NODE_ENV = "production";
        const schema: EnvVarSchema[] = [
          {
            name: "KEY_VAR",
            type: "string",
            requiredIn: ["production"],
            rejectDevMarkers: true
          }
        ];
        process.env.KEY_VAR = "dev_something";

        const result = validateEnv(schema);
        expect(result.valid).toBe(false);
        const firstError = result.errors[0];
        expect(firstError).toBeDefined();
        expect(firstError!.message).toContain("dev key marker");
      });

      it("rejects test_ prefix in production", () => {
        process.env.NODE_ENV = "production";
        const schema: EnvVarSchema[] = [
          {
            name: "KEY_VAR",
            type: "string",
            requiredIn: ["production"],
            rejectDevMarkers: true
          }
        ];
        process.env.KEY_VAR = "test_something";

        const result = validateEnv(schema);
        expect(result.valid).toBe(false);
        const firstError = result.errors[0];
        expect(firstError).toBeDefined();
        expect(firstError!.message).toContain("dev key marker");
      });

      it("allows dev keys in development", () => {
        process.env.NODE_ENV = "development";
        const schema: EnvVarSchema[] = [
          {
            name: "KEY_VAR",
            type: "string",
            requiredIn: [],
            rejectDevMarkers: true
          }
        ];
        process.env.KEY_VAR = "dev_something";

        const result = validateEnv(schema);
        expect(result.valid).toBe(true);
      });
    });

    describe("custom validation", () => {
      it("calls custom validate function", () => {
        process.env.NODE_ENV = "production";
        const schema: EnvVarSchema[] = [
          {
            name: "CUSTOM_VAR",
            type: "string",
            requiredIn: ["production"],
            validate: (value) => {
              if (value.length < 5) {
                return "must be at least 5 characters";
              }
              return null;
            }
          }
        ];
        process.env.CUSTOM_VAR = "abc"; // Too short

        const result = validateEnv(schema);
        expect(result.valid).toBe(false);
        const firstError = result.errors[0];
        expect(firstError).toBeDefined();
        expect(firstError!.message).toContain("at least 5 characters");
      });

      it("passes custom validation", () => {
        process.env.NODE_ENV = "production";
        const schema: EnvVarSchema[] = [
          {
            name: "CUSTOM_VAR",
            type: "string",
            requiredIn: ["production"],
            validate: (value) => {
              if (value.length < 5) {
                return "must be at least 5 characters";
              }
              return null;
            }
          }
        ];
        process.env.CUSTOM_VAR = "valid-long-value";

        const result = validateEnv(schema);
        expect(result.valid).toBe(true);
      });

      it("handles conditional requirements (empty value)", () => {
        process.env.NODE_ENV = "production";
        // Simulate AUTH_TOKENS: required only if AUTH_ENABLED=true
        const schema: EnvVarSchema[] = [
          {
            name: "CONDITIONAL_VAR",
            type: "string",
            requiredIn: [], // Not in requiredIn
            validate: (value) => {
              const condition = process.env.CONDITION === "true";
              if (condition && (!value || value.trim() === "")) {
                return "is required when CONDITION=true but not set";
              }
              return null;
            }
          }
        ];
        process.env.CONDITION = "true";
        delete process.env.CONDITIONAL_VAR;

        const result = validateEnv(schema);
        expect(result.valid).toBe(false);
        const firstError = result.errors[0];
        expect(firstError).toBeDefined();
        expect(firstError!.message).toContain("CONDITION=true");
      });

      it("allows empty value when condition is false", () => {
        process.env.NODE_ENV = "production";
        const schema: EnvVarSchema[] = [
          {
            name: "CONDITIONAL_VAR",
            type: "string",
            requiredIn: [],
            validate: (value) => {
              const condition = process.env.CONDITION === "true";
              if (condition && (!value || value.trim() === "")) {
                return "is required when CONDITION=true but not set";
              }
              return null;
            }
          }
        ];
        process.env.CONDITION = "false";
        delete process.env.CONDITIONAL_VAR;

        const result = validateEnv(schema);
        expect(result.valid).toBe(true);
      });
    });

    describe("default values", () => {
      it("uses default when var is not set", () => {
        process.env.NODE_ENV = "production";
        const schema: EnvVarSchema[] = [
          {
            name: "OPTIONAL_VAR",
            type: "string",
            requiredIn: [],
            default: "default-value"
          }
        ];
        delete process.env.OPTIONAL_VAR;

        const result = validateEnv(schema);
        expect(result.valid).toBe(true);
      });
    });
  });

  describe("formatValidationErrors", () => {
    it("returns empty string when valid", () => {
      const result = { valid: true, errors: [] };
      expect(formatValidationErrors(result)).toBe("");
    });

    it("formats single error", () => {
      const result = {
        valid: false,
        errors: [
          {
            name: "VAR1",
            message: "is required",
            description: "A required variable"
          }
        ]
      };
      const formatted = formatValidationErrors(result);
      expect(formatted).toContain("VAR1");
      expect(formatted).toContain("is required");
      expect(formatted).toContain("A required variable");
    });

    it("formats multiple errors", () => {
      const result = {
        valid: false,
        errors: [
          {
            name: "VAR1",
            message: "is required"
          },
          {
            name: "VAR2",
            message: "has invalid format"
          }
        ]
      };
      const formatted = formatValidationErrors(result);
      expect(formatted).toContain("VAR1");
      expect(formatted).toContain("VAR2");
      expect(formatted).toContain("Total errors: 2");
    });
  });

  describe("validateEnvOrThrow", () => {
    it("does not throw when valid", () => {
      process.env.NODE_ENV = "production";
      const schema: EnvVarSchema[] = [
        {
          name: "REQUIRED_VAR",
          type: "string",
          requiredIn: ["production"]
        }
      ];
      process.env.REQUIRED_VAR = "value";

      expect(() => validateEnvOrThrow(schema)).not.toThrow();
    });

    it("throws with formatted error message when invalid", () => {
      process.env.NODE_ENV = "production";
      const schema: EnvVarSchema[] = [
        {
          name: "REQUIRED_VAR",
          type: "string",
          requiredIn: ["production"]
        }
      ];
      delete process.env.REQUIRED_VAR;

      expect(() => validateEnvOrThrow(schema)).toThrow();
      try {
        validateEnvOrThrow(schema);
      } catch (error) {
        expect(error).toBeInstanceOf(Error);
        const err = error as Error;
        expect(err.message).toContain("REQUIRED_VAR");
        expect(err.message).toContain("required in production");
      }
    });

    it("aggregates all errors in throw message", () => {
      process.env.NODE_ENV = "production";
      const schema: EnvVarSchema[] = [
        {
          name: "VAR1",
          type: "string",
          requiredIn: ["production"]
        },
        {
          name: "VAR2",
          type: "number",
          requiredIn: ["production"]
        }
      ];
      delete process.env.VAR1;
      delete process.env.VAR2;

      expect(() => validateEnvOrThrow(schema)).toThrow();
      try {
        validateEnvOrThrow(schema);
      } catch (error) {
        const err = error as Error;
        expect(err.message).toContain("VAR1");
        expect(err.message).toContain("VAR2");
        expect(err.message).toContain("Total errors: 2");
      }
    });
  });
});
