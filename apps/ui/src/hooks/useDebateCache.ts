import { useState, useEffect, useCallback } from "react";
import type { ResponseBundle, CommitReceipt } from "@/lib/types";

const CACHE_PREFIX = "st-debate-cache-";
const CACHE_TTL = 24 * 60 * 60 * 1000; // 24 hours

interface CachedDebateResult {
  bundle: ResponseBundle;
  receipt: CommitReceipt;
  cachedAt: number;
}

interface DebateCacheResult {
  bundle: ResponseBundle | null;
  receipt: CommitReceipt | null;
  isFromCache: boolean;
  cacheDebateResult: (bundle: ResponseBundle, receipt: CommitReceipt) => void;
  clearCache: () => void;
}

function getCacheKey(sessionId: string): string {
  return `${CACHE_PREFIX}${sessionId}`;
}

export function useDebateCache(sessionId: string | undefined): DebateCacheResult {
  const [bundle, setBundle] = useState<ResponseBundle | null>(null);
  const [receipt, setReceipt] = useState<CommitReceipt | null>(null);
  const [isFromCache, setIsFromCache] = useState(false);

  // Load from cache on mount
  useEffect(() => {
    if (!sessionId) return;

    try {
      const key = getCacheKey(sessionId);
      const stored = localStorage.getItem(key);
      if (stored) {
        const cached: CachedDebateResult = JSON.parse(stored);
        // Check TTL
        if (Date.now() - cached.cachedAt < CACHE_TTL) {
          setBundle(cached.bundle);
          setReceipt(cached.receipt);
          setIsFromCache(true);
        } else {
          // Expired, remove it
          localStorage.removeItem(key);
        }
      }
    } catch (e) {
      console.warn("Failed to load debate cache:", e);
    }
  }, [sessionId]);

  // Cache new results
  const cacheDebateResult = useCallback(
    (newBundle: ResponseBundle, newReceipt: CommitReceipt) => {
      if (!sessionId) return;

      setBundle(newBundle);
      setReceipt(newReceipt);
      setIsFromCache(false);

      try {
        const key = getCacheKey(sessionId);
        const cached: CachedDebateResult = {
          bundle: newBundle,
          receipt: newReceipt,
          cachedAt: Date.now(),
        };
        localStorage.setItem(key, JSON.stringify(cached));
      } catch (e) {
        console.warn("Failed to cache debate result:", e);
      }
    },
    [sessionId]
  );

  // Clear cache
  const clearCache = useCallback(() => {
    if (!sessionId) return;

    setBundle(null);
    setReceipt(null);
    setIsFromCache(false);

    try {
      localStorage.removeItem(getCacheKey(sessionId));
    } catch (e) {
      console.warn("Failed to clear debate cache:", e);
    }
  }, [sessionId]);

  return {
    bundle,
    receipt,
    isFromCache,
    cacheDebateResult,
    clearCache,
  };
}