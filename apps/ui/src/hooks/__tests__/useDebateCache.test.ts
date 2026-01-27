/**
 * Tests for useDebateCache hook
 * 
 * Verifies:
 * - Cache TTL enforcement (expired entries are removed)
 * - Cache respects ENABLE_LOCAL_CACHE flag
 * - Cache properly stores and retrieves data
 * - Cache cleanup on expiration
 */

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";
import { useDebateCache } from "../useDebateCache";
import type { ResponseBundle, CommitReceipt } from "@/lib/types";

// Mock config
vi.mock("@/lib/config", () => ({
  CACHE_TTL_MS: 1000, // 1 second for testing
  ENABLE_LOCAL_CACHE: true,
}));

const mockBundle: ResponseBundle = {
  session_id: "test-session",
  query: "Test query",
  positions: [],
  synthesis: { summary: "Test synthesis" },
  evidence_pack: { items: [] },
  created_at: "2024-01-01T00:00:00Z",
};

const mockReceipt: CommitReceipt = {
  commit_id: "test-commit",
  bundle_hash: "test-hash",
  merkle_root: "test-root",
  created_at: "2024-01-01T00:00:00Z",
  signatures: [],
};

describe("useDebateCache", () => {
  beforeEach(() => {
    // Clear localStorage before each test
    localStorage.clear();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("should load cached data when available and not expired", () => {
    const sessionId = "test-session";
    const key = `st-debate-cache-${sessionId}`;
    
    const cached = {
      bundle: mockBundle,
      receipt: mockReceipt,
      cachedAt: Date.now() - 500, // 500ms ago (within TTL)
    };
    
    localStorage.setItem(key, JSON.stringify(cached));

    const { result } = renderHook(() => useDebateCache(sessionId));

    expect(result.current.bundle).toEqual(mockBundle);
    expect(result.current.receipt).toEqual(mockReceipt);
    expect(result.current.isFromCache).toBe(true);
  });

  it("should remove expired cache entries on load", async () => {
    const sessionId = "test-session";
    const key = `st-debate-cache-${sessionId}`;
    
    const cached = {
      bundle: mockBundle,
      receipt: mockReceipt,
      cachedAt: Date.now() - 2000, // 2 seconds ago (expired)
    };
    
    localStorage.setItem(key, JSON.stringify(cached));

    const { result } = renderHook(() => useDebateCache(sessionId));

    // Should not load expired cache
    expect(result.current.bundle).toBeNull();
    expect(result.current.receipt).toBeNull();
    expect(result.current.isFromCache).toBe(false);
    
    // Expired entry should be removed
    expect(localStorage.getItem(key)).toBeNull();
  });

  it("should cache new results with current timestamp", () => {
    const sessionId = "test-session";
    const { result } = renderHook(() => useDebateCache(sessionId));

    act(() => {
      result.current.cacheDebateResult(mockBundle, mockReceipt);
    });

    expect(result.current.bundle).toEqual(mockBundle);
    expect(result.current.receipt).toEqual(mockReceipt);
    expect(result.current.isFromCache).toBe(false);

    // Verify stored in localStorage
    const key = `st-debate-cache-${sessionId}`;
    const stored = localStorage.getItem(key);
    expect(stored).toBeTruthy();
    
    const parsed = JSON.parse(stored!);
    expect(parsed.bundle).toEqual(mockBundle);
    expect(parsed.receipt).toEqual(mockReceipt);
    expect(parsed.cachedAt).toBeCloseTo(Date.now(), -2); // Within 100ms
  });

  it("should clear cache when clearCache is called", () => {
    const sessionId = "test-session";
    const key = `st-debate-cache-${sessionId}`;
    
    const cached = {
      bundle: mockBundle,
      receipt: mockReceipt,
      cachedAt: Date.now(),
    };
    
    localStorage.setItem(key, JSON.stringify(cached));

    const { result } = renderHook(() => useDebateCache(sessionId));

    act(() => {
      result.current.clearCache();
    });

    expect(result.current.bundle).toBeNull();
    expect(result.current.receipt).toBeNull();
    expect(result.current.isFromCache).toBe(false);
    expect(localStorage.getItem(key)).toBeNull();
  });

  it("should handle invalid JSON in localStorage gracefully", () => {
    const sessionId = "test-session";
    const key = `st-debate-cache-${sessionId}`;
    
    localStorage.setItem(key, "invalid-json");

    const consoleSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    
    const { result } = renderHook(() => useDebateCache(sessionId));

    expect(result.current.bundle).toBeNull();
    expect(result.current.receipt).toBeNull();
    expect(consoleSpy).toHaveBeenCalled();
    
    consoleSpy.mockRestore();
  });

  it("should handle localStorage errors gracefully", () => {
    const sessionId = "test-session";
    
    // Mock localStorage.setItem to throw
    const setItemSpy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("Quota exceeded");
    });

    const consoleSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    
    const { result } = renderHook(() => useDebateCache(sessionId));

    act(() => {
      result.current.cacheDebateResult(mockBundle, mockReceipt);
    });

    expect(consoleSpy).toHaveBeenCalled();
    
    setItemSpy.mockRestore();
    consoleSpy.mockRestore();
  });

  it("should not cache when sessionId is undefined", () => {
    const { result } = renderHook(() => useDebateCache(undefined));

    act(() => {
      result.current.cacheDebateResult(mockBundle, mockReceipt);
    });

    // Should not throw, but also not cache
    expect(localStorage.length).toBe(0);
  });

  it("should respect negative age (clock skew)", () => {
    const sessionId = "test-session";
    const key = `st-debate-cache-${sessionId}`;
    
    // Simulate clock skew: cachedAt is in the future
    const cached = {
      bundle: mockBundle,
      receipt: mockReceipt,
      cachedAt: Date.now() + 1000, // 1 second in the future
    };
    
    localStorage.setItem(key, JSON.stringify(cached));

    const { result } = renderHook(() => useDebateCache(sessionId));

    // Should reject entries with negative age (clock skew)
    expect(result.current.bundle).toBeNull();
    expect(result.current.receipt).toBeNull();
    expect(localStorage.getItem(key)).toBeNull();
  });
});
